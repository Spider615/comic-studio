import { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import { ComicDb } from './db.js'
import { generateSeriesBible, generateEpisodeScript, type EpisodeGenResult, type SeriesGenResult } from './llm-script.js'
import { runPipeline } from './pipeline.js'
import { beginRun, endRun, requestStop, isActive, RunAborted } from './runControl.js'
import { getAutopilotState, resumeAutopilot, startAutopilot, stopAutopilot, type AutopilotScope, type AutopilotState } from './autopilot.js'
import type { CharacterRow, DeliverableRow, EpisodeRow, EpisodeScript, ProjectRow, RunRow, ShotRow } from './types.js'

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
  async projectList(): Promise<{ id: string; title: string; status: string; episodeCount: number; updatedAt: number; episodes: { id: string; idx: number; title: string; status: string }[] }[]> {
    return this.db.listProjects().map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      episodeCount: this.db.listEpisodes(p.id).length,
      updatedAt: p.updatedAt,
      episodes: this.db.listEpisodes(p.id).map((e) => ({ id: e.id, idx: e.idx, title: e.title, status: e.status })),
    }))
  }

  @Remote('projectCreate')
  async projectCreate(request: { title: string }): Promise<{ id: string; episodeId: string }> {
    const p = this.db.createProject(request.title || '未命名项目')
    // 标题留空：它是"这一集叫什么"，不是集号。空标题时界面按 idx 显示
    // 「第N集」，删集重排后永远对得上，不会出现"第 2 集"标题写着"第3集"。
    const ep = this.db.createEpisode(p.id, 1, '')
    return { id: p.id, episodeId: ep.id }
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
  async autopilotStart(request: { projectId: string; targetCount: number; scope: AutopilotScope; overwriteScript: boolean }): Promise<AutopilotState> {
    return this.withStage(startAutopilot(this.ctx, this.db, request.projectId, {
      targetCount: Math.max(1, Math.floor(request.targetCount)),
      scope: request.scope,
      overwriteScript: request.overwriteScript,
    }))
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

  @Remote('autopilotResume')
  async autopilotResume(request: { projectId: string }): Promise<AutopilotState> {
    return this.withStage(resumeAutopilot(this.ctx, this.db, request.projectId))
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
   * 写本集剧本。
   *
   * 带着**全剧设定 + 前面各集的剧情摘要**去写，所以第 2 集会接着第 1 集，
   * 人物也只能从班底里挑——这是「一个项目很多集」能成立的前提。
   *
   * 项目还没班底时（刚新建的项目）先用同一句话自动立项，再写第一集，
   * 保住「一句话 → 一集」的一步到位手感。
   */
  @Remote('episodeScriptGenerate')
  async episodeScriptGenerate(request: { episodeId: string; hint: string }, signal?: AbortSignal): Promise<EpisodeGenResult & { bibleCreated?: boolean }> {
    const episode = this.db.getEpisode(request.episodeId)
    if (!episode) throw new Error(`剧集不存在：${request.episodeId}`)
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
  async episodeStoryboardSave(request: { episodeId: string; episode: { title?: string; logline?: string }; shots: { id?: string; subtitleText: string; subtitleSize: number; subtitleColor: string; duration: number; imagePrompt: string; motionPrompt: string; characters: string[] }[] }): Promise<null> {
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
          characters: s.characters, imagePrompt: s.imagePrompt, motionPrompt: s.motionPrompt,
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
  async runStart(request: { episodeId: string }): Promise<{ runId: string }> {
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

    const jobs = this.ctx.get('jobs') as { attachController(n: string): void; start(s: { kind: string; label: string; run(): { cancel(): void; done: Promise<{ status: string; detail?: string }> } }): string } | undefined
    jobs?.attachController('comic-studio')
    if (jobs) {
      jobs.start({
        kind: 'comic-studio',
        label: `生成本集：${episodeLabel(this.db.getEpisode(request.episodeId))}`,
        run() {
          // 之前这里是 `cancel() {}`——空实现，导致任务面板和 UI 都停不掉它。
          return { cancel() { requestStop(run.id, 'cancelled') }, done: finish() }
        },
      })
    } else {
      void finish()
    }
    return { runId: run.id }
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
  async runResume(request: { episodeId: string }): Promise<{ runId: string }> {
    return this.runStart({ episodeId: request.episodeId })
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
