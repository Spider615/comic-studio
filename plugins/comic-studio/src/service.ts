import { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import { ComicDb } from './db.js'
import { generateSeriesBible, generateEpisodeScript, type EpisodeGenResult, type SeriesGenResult } from './llm-script.js'
import { runPipeline } from './pipeline.js'
import { beginRun, endRun, requestStop, isActive, RunAborted } from './runControl.js'
import { getAutopilotState, resumeAutopilot, startAutopilot, stopAutopilot, whenAutopilotSettled, type AutopilotScope, type AutopilotState } from './autopilot.js'
import { renderAutopilotReport, renderRunReport } from './report.js'
import { autopilotKey, runKey, startStudioJob, waitStudioJob, watchStudioJob, type AgentLike, type StudioWaitResult } from './jobs.js'
import { composeImagePrompt } from './types.ts'
import type { CharacterRow, DeliverableRow, EpisodeRow, EpisodeScript, ProjectMode, ProjectRow, RunRow, ShotRow } from './types.js'
import { isProjectMode, isVideoResolution } from './types.js'

/**
 * Comic-studio (AI 漫剧) platform service.
 *
 * The service key and wire namespace are both `comicStudio` (see
 * typert.remote-client.js / typert.host.js), and each method's endpoint is
 * `<comicStudio>/<method>`.  Every method's result shape must stay in lockstep
 * with the strict zod codecs in typert.remote-client.js; void methods return
 * `null` (codec z.null()).
 */
/** 剧集的显示名：没起过名就按集号叫「第N集」。 */
function episodeLabel(ep: { idx: number; title: string } | undefined): string {
  if (!ep) return '未命名'
  return ep.title.trim() !== '' ? ep.title : `第${ep.idx}集`
}

export class ComicStudioService extends TypertRemoteService {
  static inject = ['llm', 'agentDefaultModel']

  private readonly db = new ComicDb()

  constructor(ctx: Context) {
    super(ctx, 'comicStudio')
    console.log('[dsh-comic-studio] service up')
  }

  @Remote('envStatus')
  async envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }> {
    const ffBin = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
    return { arkKey: Boolean(process.env.ARK_API_KEY), ffmpeg: existsSync(ffBin) }
  }

  @Remote('projectList')
  async projectList(): Promise<{ id: string; title: string; status: string; mode: ProjectMode; episodeCount: number; updatedAt: number; episodes: { id: string; idx: number; title: string; status: string }[] }[]> {
    return this.db.listProjects().map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      // 剧目树要按它给每一行挂标：点进去是表单还是画布，列表上就该看得出来。
      mode: p.mode,
      episodeCount: this.db.listEpisodes(p.id).length,
      updatedAt: p.updatedAt,
      episodes: this.db.listEpisodes(p.id).map((e) => ({ id: e.id, idx: e.idx, title: e.title, status: e.status })),
    }))
  }

  /**
   * 建一部剧。`mode` 决定它走哪条生产线，**建完不可改**（见 types.ts 的 ProjectMode）。
   *
   * 不认识的 mode 一律落回 'studio' 而不是抛错：这个值来自前端，
   * 而「新建项目失败」对用户是个没有下一步的死胡同。落回默认至少他拿到一部
   * 能用的剧，模式不对可以删了重建。
   */
  @Remote('projectCreate')
  async projectCreate(request: { title: string; mode?: string }): Promise<{ id: string; episodeId: string; mode: ProjectMode }> {
    const mode: ProjectMode = isProjectMode(request.mode) ? request.mode : 'studio'
    const p = this.db.createProject(request.title || '未命名项目', mode)
    // 标题留空：它是"这一集叫什么"，不是集号。空标题时界面按 idx 显示
    // 「第N集」，删集重排后永远对得上，不会出现"第 2 集"标题写着"第3集"。
    const ep = this.db.createEpisode(p.id, 1, '')
    return { id: p.id, episodeId: ep.id, mode }
  }

  @Remote('projectRename')
  async projectRename(request: { id: string; title: string }): Promise<null> { this.db.renameProject(request.id, request.title); return null }

  @Remote('projectDelete')
  async projectDelete(request: { id: string }): Promise<null> { this.db.deleteProject(request.id); return null }

  @Remote('projectDuplicate')
  async projectDuplicate(request: { id: string }): Promise<{ id: string }> {
    const src = this.db.getProject(request.id)
    if (!src) throw new Error(`项目不存在：${request.id}`)
    const p = this.db.duplicateProject(request.id, `${src.title}（副本）`)
    return { id: p.id }
  }

  @Remote('episodeCreate')
  async episodeCreate(request: { projectId: string; title?: string }): Promise<{ id: string }> {
    const eps = this.db.listEpisodes(request.projectId)
    const ep = this.db.createEpisode(request.projectId, eps.length + 1, request.title ?? '')
    return { id: ep.id }
  }

  // ── 项目（= 一部剧）层 ──────────────────────────────────────────

  @Remote('projectGet')
  async projectGet(request: { id: string }): Promise<{ project: ProjectRow; characters: CharacterRow[]; episodes: { id: string; idx: number; title: string; logline: string; status: string; shotCount: number; imageReady: number; hasFilm: boolean }[] }> {
    const project = this.db.getProject(request.id)
    if (!project) throw new Error(`项目不存在：${request.id}`)
    return {
      project,
      characters: this.db.listCharacters(project.id),
      episodes: this.db.listEpisodes(project.id).map((e) => {
        const shots = this.db.listShots(e.id)
        return {
          id: e.id, idx: e.idx, title: e.title, logline: e.logline, status: e.status,
          shotCount: shots.length,
          imageReady: shots.filter((s) => s.imageUrl != null && s.imageUrl !== '').length,
          hasFilm: this.db.listDeliverables(e.id).some((d) => d.kind === 'mp4'),
        }
      }),
    }
  }

  /** 保存全剧设定（剧名 / 主线 / 统一风格词 / 班底）。 */
  @Remote('projectSave')
  async projectSave(request: { id: string; title: string; synopsis: string; stylePrefix: string; characters: { name: string; appearance: string }[] }): Promise<null> {
    this.db.updateProject(request.id, { title: request.title, synopsis: request.synopsis, stylePrefix: request.stylePrefix })
    this.db.syncCharacters(request.id, request.characters)
    return null
  }

  /** 立项：一句话 → 剧名 + 全剧主线 + 统一风格词 + 角色班底。一部剧只做一次。 */
  @Remote('projectBibleGenerate')
  async projectBibleGenerate(request: { projectId: string; oneSentence: string }, signal?: AbortSignal): Promise<SeriesGenResult> {
    const project = this.db.getProject(request.projectId)
    if (!project) throw new Error(`项目不存在：${request.projectId}`)
    const r = await generateSeriesBible(this.ctx, request.oneSentence, signal)
    if (r.ok) this.db.saveSeriesBible(request.projectId, r.bible)
    return r
  }

  /**
   * 一条龙：从这部剧的设定出发，补齐剧集 → 逐集写剧本 →（可选）逐集出图出片成片。
   *
   * 后台跑、前端轮询；两个阶段都必须顺序，理由见 autopilot.ts。
   */
  @Remote('autopilotStart')
  async autopilotStart(
    request: { projectId: string; targetCount: number; scope: AutopilotScope; overwriteScript: boolean },
    watcher?: AgentLike,
  ): Promise<AutopilotState> {
    const plan = {
      targetCount: Math.max(1, Math.floor(request.targetCount)),
      scope: request.scope,
      overwriteScript: request.overwriteScript,
    }
    const title = this.db.getProject(request.projectId)?.title ?? '未命名'
    return this.beginAutopilotJob(
      request.projectId,
      `一条龙：《${title}》跑到第 ${plan.targetCount} 集（${plan.scope === 'full' ? '写剧本+出片' : '只写剧本'}）`,
      () => startAutopilot(this.ctx, this.db, request.projectId, plan),
      watcher,
    )
  }

  /**
   * 起一趟一条龙，并把它登记成一份后台作业。start 与 resume 的差别只在「怎么起」。
   *
   * 起活儿交给注册表：它**同步**调 begin()，所以校验失败（项目不存在 / 没立项 /
   * 缺 ffmpeg / 已有任务在跑）会原样抛出去，注册表里不留半截作业；也因为是同步的，
   * state 一定在返回前被赋上。
   */
  private beginAutopilotJob(projectId: string, label: string, begin: () => AutopilotState, watcher?: AgentLike): AutopilotState {
    const key = autopilotKey(projectId)
    let state!: AutopilotState
    startStudioJob(this.ctx, key, label, () => {
      state = begin()
      return {
        cancel: () => { stopAutopilot(projectId, 'cancelled') },
        // 作业的最终产出就是那份成果汇总：任务面板读到的、跑完主动汇报送出去
        // 的、wait 工具返回的，全都是同一段文字。
        done: whenAutopilotSettled(projectId)!.then((s) => this.autopilotOutcome(s)),
      }
    })
    // 谁开的口，跑完就告诉谁。界面点起来的没有 watcher，走界面自己的轮询。
    watchStudioJob(key, watcher)
    return this.withStage(state)
  }

  /**
   * 把一条龙的终态翻译成作业结局。
   *
   * 注册表只有 completed / killed / failed 三档，没有「暂停」这个概念——暂停
   * 在它眼里就是这份活儿结束了（继续会是**新的一份**活儿）。所以 detail 里必须
   * 把真实去向写清楚，否则面板上一个光秃秃的 killed 看不出是谁停的、停在哪。
   */
  private autopilotOutcome(s: AutopilotState): { status: 'completed' | 'failed' | 'killed'; detail: string; output: string } {
    const counts = `剧本 ${s.scriptDone}/${s.scriptTotal}${s.plan.scope === 'full' ? `，出片 ${s.mediaDone}/${s.mediaTotal}` : ''}${s.failed > 0 ? `，失败 ${s.failed} 集` : ''}`
    return {
      status: s.status === 'completed' ? 'completed' : s.status === 'failed' ? 'failed' : 'killed',
      detail: s.status === 'paused' ? `已暂停（停在第 ${s.currentIdx ?? '?'} 集），${counts}` : s.error ?? counts,
      output: this.autopilotReport(s),
    }
  }

  /** 一条龙的成果汇总（每一集写成了什么）。作业产出与工具返回共用一份。 */
  autopilotReport(state: AutopilotState): string {
    const project = this.db.getProject(state.projectId)
    return renderAutopilotReport(state, {
      title: project?.title ?? '这部剧',
      episodes: this.db.listEpisodes(state.projectId).map((e) => ({
        id: e.id,
        title: e.title,
        logline: e.logline,
        shotCount: this.db.listShots(e.id).length,
        hasFilm: this.db.listDeliverables(e.id).some((d) => d.kind === 'mp4'),
      })),
    })
  }

  @Remote('autopilotStatus')
  async autopilotStatus(request: { projectId: string }): Promise<AutopilotState | null> {
    const s = getAutopilotState(request.projectId)
    return s === null ? null : this.withStage(s)
  }

  @Remote('autopilotPause')
  async autopilotPause(request: { projectId: string }): Promise<{ ok: boolean; note: string }> {
    return stopAutopilot(request.projectId, 'paused')
  }

  @Remote('autopilotCancel')
  async autopilotCancel(request: { projectId: string }): Promise<{ ok: boolean; note: string }> {
    return stopAutopilot(request.projectId, 'cancelled')
  }

  /** 继续：新起一趟，所以也是一份新的作业（旧那份早已落终态）。 */
  @Remote('autopilotResume')
  async autopilotResume(request: { projectId: string }, watcher?: AgentLike): Promise<AutopilotState> {
    const title = this.db.getProject(request.projectId)?.title ?? '未命名'
    return this.beginAutopilotJob(
      request.projectId,
      `一条龙（继续）：《${title}》`,
      () => resumeAutopilot(this.ctx, this.db, request.projectId),
      watcher,
    )
  }

  /**
   * 盯着一条龙跑完（阻塞到终态或超时）。
   *
   * **刻意没有 @Remote**：这是给宿主内的工具层（studio-tools.ts）用的，浏览器
   * 那半不需要——界面本来就在轮询，一条挂着几分钟不回的 HTTP 请求对它只有坏处
   * （代理超时、刷新即断、开两个标签页就是两条）。契约里不出现，网关的严格
   * 分发就不会放它上线。
   *
   * 等的语义（超时、abort、等的时候不动那份活）全部来自 `ctx.jobs.wait()`，
   * 工场不另造一套，理由见 jobs.ts。
   */
  async autopilotWait(request: { projectId: string; timeoutMs: number }, signal?: AbortSignal): Promise<StudioWaitResult> {
    return waitStudioJob(this.ctx, autopilotKey(request.projectId), request.timeoutMs, signal)
  }

  /** 盯着某一集的出片跑完。同样不上 RPC、同样走注册表，理由同上。 */
  async runWait(request: { runId: string; timeoutMs: number }, signal?: AbortSignal): Promise<StudioWaitResult> {
    return waitStudioJob(this.ctx, runKey(request.runId), request.timeoutMs, signal)
  }

  /**
   * 补上出片细分阶段（images/videos/bgm/…）。
   *
   * 它只存在于 runs 行里，而编排器不碰库——所以在这一层现读，编排器就不用
   * 为了一个展示字段去反复写库。
   */
  private withStage(s: AutopilotState): AutopilotState {
    if (s.currentRunId === null) return { ...s, stage: null }
    return { ...s, stage: this.db.getRun(s.currentRunId)?.stage ?? null }
  }

  // ── 剧集（= 第 N 集）层 ────────────────────────────────────────

  @Remote('episodeDelete')
  async episodeDelete(request: { id: string }): Promise<null> { this.db.deleteEpisode(request.id); return null }

  /** 只改本集标题。侧边栏的行内改名走这里——不必把整集分镜回传一遍。 */
  @Remote('episodeRename')
  async episodeRename(request: { id: string; title: string }): Promise<null> {
    this.db.updateEpisode(request.id, { title: request.title })
    return null
  }

  /**
   * 换本集的视频分辨率。
   *
   * 为什么是剧集级而不是「点生成时选一次」：成片走 concat + `-c copy` 流拷贝，
   * 一集里混着两种分辨率的段，拼出来的 mp4 会同时含两种尺寸的帧、容器头只声明
   * 其中一种（实测）。runResume 续跑和 shotRetry 单段重出都要读到同一个值。
   *
   * 因此换档必须连带作废本集已生成的视频段（分镜图保留，图跟分辨率无关）。
   * 调用方要先把 discardedVideos 摆给用户看——这是一笔要重新花的钱。
   */
  @Remote('episodeSetResolution')
  async episodeSetResolution(request: { episodeId: string; resolution: string }): Promise<{ changed: boolean; discardedVideos: number; resolution: string }> {
    if (!isVideoResolution(request.resolution)) throw new Error(`不支持的分辨率：${request.resolution}`)
    const ep = this.db.getEpisode(request.episodeId)
    if (!ep) throw new Error(`剧集不存在：${request.episodeId}`)

    // 跑到一半不许换档：这个方法会清 video_url，而在飞的流水线正要往同一批
    // shots 上写回结果——两边撞上会留下一集半新半旧的段，正好是拼坏片的形状。
    // 流水线自己在开跑时把档位读进了局部变量，所以改库也追不上它。
    const auto = getAutopilotState(ep.projectId)
    if (auto !== null && auto.status === 'running') {
      throw new Error('这部剧正在一条龙生成中。先在剧设定页暂停它，再改分辨率。')
    }
    const running = this.db.latestRun(request.episodeId)
    if (running && running.status === 'running' && isActive(running.id)) {
      throw new Error('该集正在生成中，先暂停或取消再改分辨率')
    }

    const r = this.db.setEpisodeResolution(request.episodeId, request.resolution)
    return { ...r, resolution: request.resolution }
  }

  /**
   * 写本集剧本。
   *
   * 带着**全剧设定 + 前面各集的剧情摘要**去写，所以第 2 集会接着第 1 集，
   * 人物也只能从班底里挑——这是「一个项目很多集」能成立的前提。
   *
   * 项目还没班底时（刚新建的项目）先用同一句话自动立项，再写第一集，
   * 保住「一句话 → 一集」的一步到位手感。
   */
  @Remote('episodeScriptGenerate')
  /**
   * 这一集正在出片时，任何**改动分镜**的写入都必须让开。
   *
   * 不拦的后果是流水线在自己脚下被抽走地板：saveEpisodeScript 会
   * `DELETE FROM shots` 再用**新 id** 重建，而跑着的 runPipeline 手里攥的是
   * 一批旧 ShotRow——出完图去写结果时 updateShot 找不到那一行，整集以
   * 一句莫名其妙的「shot not found」失败，而且前面出的图全白花。
   * （线上实测：run 00:09:45 开跑、00:12:23 用户重写剧本、00:12:45 报错。）
   *
   * 改分辨率和单集生成本来就有这道守卫（见 episodeSetResolution / runStart），
   * 唯独写剧本与存分镜这两条漏了——而它们恰恰是唯一会删行的路径。
   */
  private assertNotGenerating(episodeId: string, action: string): void {
    const running = this.db.latestRun(episodeId)
    if (running && running.status === 'running' && isActive(running.id)) {
      throw new Error(`该集正在生成中，先暂停或取消再${action}——生成过程中改分镜会让正在跑的那一轮作废，前面出的图也白花。`)
    }
  }

  async episodeScriptGenerate(request: { episodeId: string; hint: string }, signal?: AbortSignal): Promise<EpisodeGenResult & { bibleCreated?: boolean }> {
    const episode = this.db.getEpisode(request.episodeId)
    if (!episode) throw new Error(`剧集不存在：${request.episodeId}`)
    this.assertNotGenerating(request.episodeId, '重写本集')
    let project = this.db.getProject(episode.projectId)
    if (!project) throw new Error(`项目不存在：${episode.projectId}`)

    let bibleCreated = false
    if (this.db.listCharacters(project.id).length === 0) {
      if (request.hint.trim() === '') {
        return { ok: false, error: '这部剧还没有设定。先写一句话梗概，或到项目页生成全剧设定。' }
      }
      const seeded = await generateSeriesBible(this.ctx, request.hint, signal)
      if (!seeded.ok) return seeded
      this.db.saveSeriesBible(project.id, seeded.bible)
      project = this.db.getProject(project.id)!
      bibleCreated = true
    }

    const bible = {
      title: project.title,
      synopsis: project.synopsis,
      stylePrefix: project.stylePrefix,
      characters: this.db.listCharacters(project.id).map((c) => ({ name: c.name, appearance: c.appearance })),
    }
    const r = await generateEpisodeScript(this.ctx, {
      bible,
      idx: episode.idx,
      prior: this.db.priorEpisodes(project.id, episode.idx),
      // 第一集的一句话已经化进全剧设定了，再当本集要求传一遍会把模型往「把整部剧情塞进一集」带。
      hint: bibleCreated ? '' : request.hint,
    }, signal)
    if (r.ok) {
      this.db.saveEpisodeScript(request.episodeId, r.script)
      this.db.updateEpisode(request.episodeId, { status: 'storyboard_ready' })
    }
    return bibleCreated ? { ...r, bibleCreated } : r
  }

  @Remote('episodeStoryboardGet')
  async episodeStoryboardGet(request: { episodeId: string }): Promise<{ project: ProjectRow; episode: EpisodeRow; script: EpisodeScript; shots: ShotRow[]; characters: CharacterRow[]; latestRun: RunRow | null }> {
    const episode = this.db.getEpisode(request.episodeId)
    if (!episode) throw new Error(`剧集不存在：${request.episodeId}`)
    const project = this.db.getProject(episode.projectId)
    if (!project) throw new Error(`项目不存在：${episode.projectId}`)
    return {
      project,
      episode,
      script: this.db.loadEpisodeScript(request.episodeId),
      shots: this.db.listShots(request.episodeId),
      characters: this.db.listCharacters(project.id),
      latestRun: this.db.latestRun(request.episodeId) ?? null,
    }
  }

  /** 只存本集的东西：本集标题/梗概 + 分镜。剧名、风格词、班底归 projectSave。 */
  @Remote('episodeStoryboardSave')
  async episodeStoryboardSave(request: { episodeId: string; episode: { title?: string; logline?: string }; shots: { id?: string; subtitleText: string; subtitleSize: number; subtitleColor: string; duration: number; scene: string; blocking: string; anchor: string; motionPrompt: string; characters: string[] }[] }): Promise<null> {
    this.assertNotGenerating(request.episodeId, '保存分镜')
    const meta = request.episode
    if (meta) {
      this.db.updateEpisode(request.episodeId, {
        ...(meta.title != null ? { title: meta.title } : {}),
        ...(meta.logline != null ? { logline: meta.logline } : {}),
      })
    }

    // ── 分镜增删改 ────────────────────────────────────────────────
    // 前端传来的数组就是**期望的最终顺序与集合**：
    //   有 id 且库里存在 → 更新
    //   无 id 或库里没有 → 新增
    //   库里有但不在数组 → 删除
    const before = this.db.listShots(request.episodeId)          // 已按 idx 排序
    const beforeById = new Map(before.map((s) => [s.id, s]))
    const beforeSuccessor = new Map<string, string | null>()
    before.forEach((s, i) => beforeSuccessor.set(s.id, before[i + 1]?.id ?? null))

    const incoming = request.shots
    const keptIds = new Set(incoming.map((s) => s.id).filter((id): id is string => !!id && beforeById.has(id)))

    for (const s of before) if (!keptIds.has(s.id)) this.db.deleteShot(s.id)

    const finalIds: string[] = []
    incoming.forEach((s, i) => {
      const isExisting = !!s.id && beforeById.has(s.id)
      if (isExisting) {
        this.db.updateShot(s.id!, s)
        finalIds.push(s.id!)
      } else {
        const id = randomUUID()
        this.db.insertShot({
          id, episodeId: request.episodeId, idx: i + 1,
          characters: s.characters,
          // 三段是事实来源，imagePrompt 一律现拼——客户端根本不送它，
          // 免得出现「库里的 imagePrompt 和三段对不上、改了站位却没效果」。
          scene: s.scene, blocking: s.blocking, anchor: s.anchor,
          imagePrompt: composeImagePrompt(s), motionPrompt: s.motionPrompt,
          duration: s.duration, subtitleText: s.subtitleText, subtitleSize: s.subtitleSize, subtitleColor: s.subtitleColor,
          imageUrl: null, videoUrl: null, videoActualDuration: null,
          status: 'pending', error: null, retryCount: 0, seed: null,
        })
        finalIds.push(id)
      }
    })
    this.db.renumberShots(request.episodeId, finalIds)

    // ── 失效已生成的视频段 ────────────────────────────────────────
    // 视频段是首尾帧链式的：第 i 段 = image[i](首帧) → image[i+1](尾帧)。
    // 所以一镜的视频只要它的**后继换了人**就作废——插入、删除、重排都会触发。
    // 不清掉的话，拼片时会拿着尾帧对不上的旧视频段，画面会跳。
    let invalidated = 0
    finalIds.forEach((id, i) => {
      const prev = beforeById.get(id)
      if (!prev?.videoUrl) return
      const newSucc = finalIds[i + 1] ?? null
      if (beforeSuccessor.get(id) !== newSucc) {
        this.db.updateShot(id, { videoUrl: null, videoActualDuration: null, status: prev.imageUrl ? 'image_ready' : 'pending', error: null })
        invalidated++
      }
    })
    if (invalidated > 0) {
      console.log(`[comic-studio] 分镜结构变化，作废 ${invalidated} 段已生成视频（首尾帧链断裂）`)
    }

    this.db.updateEpisode(request.episodeId, { status: 'storyboard_ready' })
    return null
  }

  @Remote('runStart')
  async runStart(request: { episodeId: string }, watcher?: AgentLike): Promise<{ runId: string }> {
    // 一条龙在跑的时候不许再单独生成某一集：编排器随时可能重写这一集的分镜，
    // 两条流水线撞在同一批 shots 上会互相覆盖。UI 那边也锁了，这里是后手。
    const ep0 = this.db.getEpisode(request.episodeId)
    if (ep0) {
      const auto = getAutopilotState(ep0.projectId)
      if (auto !== null && auto.status === 'running') {
        throw new Error('这部剧正在一条龙生成中。先在剧设定页暂停它，再单独生成某一集。')
      }
    }
    const running = this.db.latestRun(request.episodeId)
    if (running && running.status === 'running' && isActive(running.id)) {
      throw new Error('该集已有生成任务进行中，请先暂停或取消')
    }
    const run = this.db.createRun(request.episodeId)
    const db = this.db
    const ctx = this.ctx
    const h = beginRun(run.id)

    /** 统一收尾：把 RunAborted 落成 paused/cancelled，其余落成 failed。 */
    const finish = async (): Promise<{ status: string; detail?: string }> => {
      try {
        await runPipeline(ctx, db, request.episodeId, run.id, h)
        return { status: 'completed', detail: '本集生成完成' }
      } catch (e) {
        if (e instanceof RunAborted) {
          db.updateRun(run.id, { status: e.outcome, finishedAt: Date.now() })
          return { status: 'cancelled', detail: e.message }
        }
        db.updateRun(run.id, { status: 'failed', error: (e as Error).message, finishedAt: Date.now() })
        return { status: 'failed', detail: (e as Error).message }
      } finally {
        endRun(run.id)
      }
    }

    const key = runKey(run.id)
    startStudioJob(this.ctx, key, `生成本集：${episodeLabel(this.db.getEpisode(request.episodeId))}`, () => ({
      // cancel 曾经是空实现，导致任务面板和 UI 都停不掉它——注册表要的是
      // 「同步、幂等、且最终会让 done 落地」的一手停止。
      cancel: () => { requestStop(run.id, 'cancelled') },
      done: finish().then((r) => ({
        status: r.status === 'completed' ? 'completed' as const : r.status === 'failed' ? 'failed' as const : 'killed' as const,
        ...r.detail === undefined ? {} : { detail: r.detail },
        output: this.runReport(run.id),
      })),
    }))
    watchStudioJob(key, watcher)
    return { runId: run.id }
  }

  /** 一次出片的结果明细。作业产出与工具返回共用一份。 */
  runReport(runId: string): string {
    const r = this.db.getRun(runId)
    if (!r) return `运行记录不存在：${runId}`
    return renderRunReport({ run: r, shots: this.db.listShots(r.episodeId), deliverables: this.db.listDeliverables(r.episodeId) })
  }

  @Remote('runCancel')
  async runCancel(request: { runId: string }): Promise<{ ok: boolean; note: string }> {
    return this.stopRun(request.runId, 'cancelled')
  }

  @Remote('runPause')
  async runPause(request: { runId: string }): Promise<{ ok: boolean; note: string }> {
    return this.stopRun(request.runId, 'paused')
  }

  /**
   * 恢复：直接再跑一次。流水线幂等——已有 refUrl/imageUrl/videoUrl 的
   * 角色和分镜会被跳过——所以不需要断点信息，进度本来就在库里。
   */
  @Remote('runResume')
  async runResume(request: { episodeId: string }, watcher?: AgentLike): Promise<{ runId: string }> {
    return this.runStart({ episodeId: request.episodeId }, watcher)
  }

  private stopRun(runId: string, outcome: 'paused' | 'cancelled'): { ok: boolean; note: string } {
    const r = this.db.getRun(runId)
    if (!r) throw new Error(`运行记录不存在：${runId}`)
    if (r.status !== 'running') return { ok: false, note: `该任务当前状态是 ${r.status}，无需停止` }

    const hit = requestStop(runId, outcome)
    if (!hit) {
      // 库里是 running 但进程里没有句柄——通常是上次进程被杀留下的僵尸记录，
      // 直接落终态，避免 UI 永远显示「生成中」。
      this.db.updateRun(runId, { status: outcome, finishedAt: Date.now() })
      return { ok: true, note: '未找到进行中的任务（可能是上次进程残留），已直接标记为终态' }
    }
    return {
      ok: true,
      note: outcome === 'paused'
        ? '已请求暂停：在飞的请求已中断，将在当前工作单元边界停下；已完成的分镜会保留，可点「继续生成」接着跑'
        : '已请求取消：在飞的请求已中断，将在当前工作单元边界停下',
    }
  }

  @Remote('runStatus')
  async runStatus(request: { runId: string }): Promise<{ run: RunRow; shots: ShotRow[]; deliverables: DeliverableRow[] }> {
    const r = this.db.getRun(request.runId)
    if (!r) throw new Error(`运行记录不存在：${request.runId}`)
    return { run: r, shots: this.db.listShots(r.episodeId), deliverables: this.db.listDeliverables(r.episodeId) }
  }

  /**
   * 标记这一镜重做。
   *
   * **默认只重出视频**：绝大多数失败发生在出片阶段（方舟风控拒了运动提示词、
   * 或等超时），这时候图是好的。连图一起清掉既白烧一次出图积分，重出的画面
   * 还跟前后镜对不上——视频段是首尾帧链式的，换了图相邻两段都得跟着重做。
   * 只有图本身就没出来（或调用方显式要求 scope:'all'）才连图一起清。
   *
   * retryCount 要 +1。清空之后它跟"从没生成过"的镜在库里长得一模一样，
   * 界面就没法把「我点过重试的」和「还没轮到的」分开——计数是唯一的痕迹。
   */
  @Remote('shotRetry')
  async shotRetry(request: { shotId: string; scope?: 'video' | 'all' }): Promise<{ scope: string; keptImage: boolean }> {
    const s = this.db.getShot(request.shotId)
    if (!s) throw new Error(`分镜不存在：${request.shotId}`)
    const hasImage = s.imageUrl != null && s.imageUrl !== ''
    const scope = request.scope ?? (hasImage ? 'video' : 'all')
    const keptImage = scope === 'video' && hasImage
    this.db.updateShot(s.id, {
      status: keptImage ? 'image_ready' : 'pending',
      error: null,
      ...(keptImage ? {} : { imageUrl: null }),
      videoUrl: null, videoActualDuration: null, seed: null,
      retryCount: s.retryCount + 1,
    })
    return { scope, keptImage }
  }
}
