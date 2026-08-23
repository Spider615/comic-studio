/**
 * 把短剧工场开给对话模式的 agent —— 「手脚接在工场上，不接在 Mac 上」。
 *
 * ── 为什么必须是这条路 ──────────────────────────────────────────────────
 * 官方文件沙箱只管写、不管读。`dsh-fs-sandbox` 源码原文：
 *
 *     Reads pass through untouched: every mode permits reading.
 *
 * 也就是说 `read_file` / `grep` / `bash` 这类「收路径」的通用工具，只要给出去
 * 一个，就等于把整台机器的读权限交出去，`read-only` 模式也拦不住。所以对话
 * 模式的能力不能从通用工具里挑，只能从**领域操作**里长出来。
 *
 * ── 三条注册原则 ────────────────────────────────────────────────────────
 * 1. **只收 id，不收路径。** 下面每个工具的入参都是 projectId / episodeId /
 *    shotId / runId，没有一个字段是文件路径。模型能碰到的东西被
 *    ComicStudioService 的 SQLite 和 $DSH_HOME/comic-studio/ 框死。
 * 2. **不给破坏性操作。** service 上有 projectDelete / episodeDelete /
 *    projectRename，这里**故意不注册**——删改名字留给人在界面上点，模型误删
 *    一部剧的代价远大于省下的那点操作。
 * 3. **返回压缩摘要，不返回原始行。** 整张分镜表 dump 进上下文既烧 token 又
 *    让模型抓不住重点，所以每个工具自己把结果收成人话。
 *
 * ── 为什么有两个「会等」的工具 ─────────────────────────────────────────
 * 写 12 集剧本、给一集出片，都是**启动即返回**的后台任务；界面靠轮询显示进度，
 * 而对话里的模型没有轮询循环，它只在被说话时醒一次。少了这两个工具，模型能做
 * 的只有回一句「你回来问我进度」——用户按下「写 12 集」之后就没人在等它了。
 *
 * `studio_autopilot_wait` / `studio_run_wait` 会一直阻塞到任务落终态再返回，
 * 于是那一轮对话就一直开着，等到了直接把成果汇总出去。它们返回的不是计数，
 * 是**每一集写成了什么**——「盯完了告诉我」要的是结果，不是进度条。
 *
 * 注册进的是**全局层**（宿主 `ctx.tools`），对每个 agent 可见。对话 preset 里
 * 那份 allow-list（agent-presets/chat/）再决定放行哪些——两边要一起改。
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { AutopilotState } from './autopilot.js'
import type { AgentLike, StudioWaitResult } from './jobs.js'
import { humanDuration } from './report.js'
import type { CharacterRow, EpisodeRow, EpisodeScript, ProjectRow, RunRow, ShotRow } from './types.js'

/** 工场服务的最小面：只列本文件真正调到的方法，避免把 service 的具体类耦合进来。 */
interface StudioLike {
  envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }>
  projectList(): Promise<{ id: string; title: string; status: string; episodeCount: number; updatedAt: number; episodes: { id: string; idx: number; title: string; status: string }[] }[]>
  projectCreate(r: { title: string }): Promise<{ id: string; episodeId: string }>
  projectGet(r: { id: string }): Promise<{ project: ProjectRow; characters: CharacterRow[]; episodes: { id: string; idx: number; title: string; logline: string; status: string; shotCount: number; imageReady: number; hasFilm: boolean }[] }>
  projectBibleGenerate(r: { projectId: string; oneSentence: string }, signal?: AbortSignal): Promise<{ ok: true; bible: { title: string; synopsis: string; stylePrefix: string; characters: { name: string; appearance: string }[] } } | { ok: false; error: string }>
  episodeCreate(r: { projectId: string; title?: string }): Promise<{ id: string }>
  episodeScriptGenerate(r: { episodeId: string; hint: string }, signal?: AbortSignal): Promise<({ ok: true; script: EpisodeScript } | { ok: false; error: string }) & { bibleCreated?: boolean }>
  episodeStoryboardGet(r: { episodeId: string }): Promise<{ project: ProjectRow; episode: EpisodeRow; script: EpisodeScript; shots: ShotRow[]; characters: CharacterRow[]; latestRun: RunRow | null }>
  runStart(r: { episodeId: string }, watcher?: AgentLike): Promise<{ runId: string }>
  runWait(r: { runId: string; timeoutMs: number }, signal?: AbortSignal): Promise<StudioWaitResult>
  runReport(runId: string): string
  runCancel(r: { runId: string }): Promise<{ ok: boolean; note: string }>
  shotRetry(r: { shotId: string; scope?: 'video' | 'all' }): Promise<{ scope: string; keptImage: boolean }>
  autopilotStart(r: { projectId: string; targetCount: number; scope: 'script' | 'full'; overwriteScript: boolean }, watcher?: AgentLike): Promise<AutopilotState>
  autopilotStatus(r: { projectId: string }): Promise<AutopilotState | null>
  autopilotWait(r: { projectId: string; timeoutMs: number }, signal?: AbortSignal): Promise<StudioWaitResult>
  autopilotReport(state: AutopilotState): string
  autopilotPause(r: { projectId: string }): Promise<{ ok: boolean; note: string }>
  autopilotCancel(r: { projectId: string }): Promise<{ ok: boolean; note: string }>
  autopilotResume(r: { projectId: string }, watcher?: AgentLike): Promise<AutopilotState>
}

/** 这个模块注册的全部工具名。对话 preset 的 allow-list 直接引它，免得两边抄岔。 */
export const STUDIO_TOOL_NAMES = [
  'studio_env_status',
  'studio_project_list',
  'studio_project_get',
  'studio_project_create',
  'studio_bible_generate',
  'studio_episode_create',
  'studio_script_generate',
  'studio_storyboard_get',
  'studio_run_start',
  'studio_run_status',
  'studio_run_wait',
  'studio_run_cancel',
  'studio_shot_retry',
  'studio_autopilot_start',
  'studio_autopilot_status',
  'studio_autopilot_wait',
  'studio_autopilot_pause',
  'studio_autopilot_resume',
  'studio_autopilot_cancel',
] as const

/** 纯文本工具的公共外壳：本模块每个工具的产出都是给模型看的一段人话。 */
const TEXT_OUTPUT = {
  schema: { type: 'string' },
  render: (_a: unknown, v: string) => [{ type: 'text' as const, text: v }],
} as const

/** 剧集的显示名：没起过名就按集号叫「第N集」（跟 service 里的口径一致）。 */
function epLabel(ep: { idx: number; title: string }): string {
  return ep.title.trim() !== '' ? ep.title : `第${ep.idx}集`
}

/** 一集在列表里的一行摘要。 */
function epLine(ep: { id: string; idx: number; title: string; status: string; shotCount?: number; imageReady?: number; hasFilm?: boolean }): string {
  const bits = [`  第${ep.idx}集 ${epLabel(ep)} [${ep.status}] id=${ep.id}`]
  if (ep.shotCount !== undefined) {
    bits.push(`    ${ep.shotCount} 镜`)
    if (ep.imageReady !== undefined) bits.push(`已出图 ${ep.imageReady}`)
    if (ep.hasFilm) bits.push('已有成片')
  }
  return bits.join('，')
}

/** 一键成片的状态摘要。 */
function autopilotLine(s: AutopilotState): string {
  const where = s.currentIdx === null ? '' : `，当前第 ${s.currentIdx} 集${s.phase === null ? '' : `（${s.phase === 'script' ? '写剧本' : '出片'}${s.stage === null ? '' : `/${s.stage}`}）`}`
  return `一键成片 [${s.status}]${where}\n`
    + `  剧本 ${s.scriptDone}/${s.scriptTotal}，出片 ${s.mediaDone}/${s.mediaTotal}${s.failed > 0 ? `，失败 ${s.failed} 集` : ''}\n`
    + (s.error === null ? '' : `  错误：${s.error}\n`)
}

/**
 * wait 类工具单次最多盯多久。
 *
 * 一次工具调用不能没有边界：scope=full 的一条龙可能跑几个小时，中途网关的
 * 空闲回收、浏览器断线、模型侧重试都可能插进来。到点先带着当前进度回一趟，
 * 要接着盯就再调一次——每一次返回都是一个检查点。默认 15 分钟：够写完十几集
 * 剧本，又不至于长到中间毫无动静。
 */
const WAIT_DEFAULT_SECONDS = 900
const WAIT_MAX_SECONDS = 3600

/** 把模型给的 timeout_seconds 收进合法区间。 */
function waitMs(seconds: number | undefined): number {
  const s = seconds === undefined || !Number.isFinite(seconds) ? WAIT_DEFAULT_SECONDS : Math.floor(seconds)
  return Math.min(WAIT_MAX_SECONDS, Math.max(5, s)) * 1000
}

/** 进度表是进程内的，服务端重启就没了——这句话要把"重启过"这个可能说出来。 */
const NO_AUTOPILOT = '这部剧没有在跑一键成片（服务端重启过的话进度表也会清空）。'
  + '用 studio_project_get 看每一集现在到哪了。'

export function installStudioTools(ctx: Context): void {
  const studio = ctx.get('comicStudio') as StudioLike | undefined
  if (!studio) throw new Error('installStudioTools: comicStudio 服务未就绪')

  ctx.tools.register(defineTool({
    name: 'studio_env_status',
    description: '检查短剧工场的出片环境：方舟 API key 是否配好、本机 ffmpeg 是否就位。用户抱怨出不了片时先查这个。',
    parameters: {},
    output: TEXT_OUTPUT,
    async execute() {
      const s = await studio.envStatus()
      return `方舟 API key：${s.arkKey ? '已配置' : '❌ 未配置（ARK_API_KEY）——出图出片都会失败'}\n`
        + `本机 ffmpeg：${s.ffmpeg ? '已就位' : '❌ 缺失——拼不出成片 MP4'}`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_project_list',
    description: '列出工场里所有的剧，以及每部剧下面的集。想知道「现在有哪些剧」「第几集到哪一步了」先用它拿 id。',
    parameters: {},
    output: TEXT_OUTPUT,
    async execute() {
      const rows = await studio.projectList()
      if (rows.length === 0) return '工场里还没有任何剧。用 studio_project_create 立项，或者用 studio_bible_generate 一句话生成设定。'
      return rows.map(p =>
        `《${p.title}》[${p.status}] id=${p.id}，共 ${p.episodeCount} 集\n`
        + (p.episodes.length === 0 ? '  （还没有集）' : p.episodes.map(epLine).join('\n')),
      ).join('\n\n')
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_project_get',
    description: '看一部剧的完整设定：主线梗概、统一画风词、角色班底，以及每一集的进度（多少镜、出了几张图、有没有成片）。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id，从 studio_project_list 拿' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const d = await studio.projectGet({ id: args.project_id })
      const cast = d.characters.length === 0
        ? '  （还没有角色班底）'
        : d.characters.map(c => `  ${c.name}[${c.status}]：${c.appearance}`).join('\n')
      return `《${d.project.title}》[${d.project.status}] id=${d.project.id}\n`
        + `主线：${d.project.synopsis || '（未填）'}\n`
        + `画风词：${d.project.stylePrefix || '（未填）'}\n`
        + `角色班底：\n${cast}\n`
        + `剧集：\n${d.episodes.length === 0 ? '  （还没有集）' : d.episodes.map(epLine).join('\n')}`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_project_create',
    description: '开一部新剧，只需要剧名；会自动带一个空的第 1 集。设定（主线/画风/角色）之后用 studio_bible_generate 生成。',
    parameters: {
      title: { type: 'string', required: true, description: '剧名' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.projectCreate({ title: args.title })
      return `已立项《${args.title}》\n  剧 id=${r.id}\n  第 1 集 id=${r.episodeId}\n`
        + '下一步：用 studio_bible_generate 一句话生成主线、画风和角色班底。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_bible_generate',
    description:
      '用一句话给整部剧生成设定（"剧本圣经"）：主线梗概、统一画风词、角色班底。'
      + '一部剧只需要跑一次，后面每一集的剧本都基于它写，这是跨集连续性的来源。'
      + '会调用大模型，需要几十秒。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
      one_sentence: { type: 'string', required: true, description: '一句话说清这部剧讲什么，例如「都市悬疑：外卖员送错一单，卷进十年前的旧案」' },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const r = await studio.projectBibleGenerate(
        { projectId: args.project_id, oneSentence: args.one_sentence },
        exec.signal,
      )
      if (!r.ok) return `❌ 生成失败：${r.error}`
      const b = r.bible
      return `《${b.title}》设定已生成\n`
        + `主线：${b.synopsis}\n`
        + `画风词：${b.stylePrefix}\n`
        + `角色班底：\n${b.characters.map(c => `  ${c.name}：${c.appearance}`).join('\n')}\n`
        + '下一步：用 studio_script_generate 写第 1 集剧本。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_episode_create',
    description: '给一部剧加一集（追加到最后）。集号自动排。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
      title: { type: 'string', description: '集名；不给就先留空，写完剧本会自动填' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.episodeCreate({
        projectId: args.project_id,
        ...args.title === undefined ? {} : { title: args.title },
      })
      return `已加一集，id=${r.id}。下一步：studio_script_generate 写这一集的剧本。`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_script_generate',
    description:
      '给某一集写剧本并拆分镜。会自动接着上一集写，保持剧情连续。'
      + '写完这一集就有了分镜表（每镜的画面提示词、运动提示词、字幕、时长）。'
      + '会调用大模型，需要几十秒。**这一步会覆盖该集已有的剧本。**',
    parameters: {
      episode_id: { type: 'string', required: true, description: '集的 id，从 studio_project_list / studio_project_get 拿' },
      hint: { type: 'string', description: '这一集想写什么的额外提示；留空则完全交给模型顺着主线写' },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const r = await studio.episodeScriptGenerate(
        { episodeId: args.episode_id, hint: args.hint ?? '' },
        exec.signal,
      )
      if (!r.ok) return `❌ 生成失败：${r.error}`
      const s = r.script
      const head = r.bibleCreated === true ? '（这部剧还没有设定，已顺手补生成了一份）\n' : ''
      return `${head}《${s.title}》剧本已生成\n`
        + `本集梗概：${s.logline}\n`
        + `共 ${s.shots.length} 镜：\n`
        + s.shots.map((sh, i) => `  ${i + 1}. [${sh.duration}s] ${sh.subtitleText || '（无字幕）'}`).join('\n')
        + '\n下一步：studio_run_start 出片，或 studio_storyboard_get 先看分镜细节。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_storyboard_get',
    description: '看某一集的分镜表细节：每镜的画面提示词、运动提示词、字幕、时长、出图出片状态。要改某一镜之前先用它看清楚。',
    parameters: {
      episode_id: { type: 'string', required: true, description: '集的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const d = await studio.episodeStoryboardGet({ episodeId: args.episode_id })
      if (d.shots.length === 0) return `《${epLabel(d.episode)}》还没有分镜。先用 studio_script_generate 写剧本。`
      return `《${d.project.title}》第${d.episode.idx}集 ${epLabel(d.episode)}\n`
        + `本集梗概：${d.episode.logline}\n`
        + `全剧画风词：${d.project.stylePrefix}\n\n`
        + d.shots.map(sh =>
          `第${sh.idx}镜 [${sh.status}] shot_id=${sh.id}\n`
          + `  字幕：${sh.subtitleText || '（无）'}（${sh.duration}s）\n`
          + `  出场：${sh.characters.length === 0 ? '（无）' : sh.characters.join('、')}\n`
          + `  画面：${sh.imagePrompt}\n`
          + `  运动：${sh.motionPrompt}\n`
          + (sh.error === null ? '' : `  ❌ ${sh.error}\n`),
        ).join('\n')
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_run_start',
    description:
      '给某一集出片：逐镜出图 → 出视频段 → 配乐 → 拼成片 MP4。这是**花钱**的一步（方舟按图片和视频计费），'
      + '一集十几镜通常要跑几分钟。启动后用 studio_run_status 看进度。',
    parameters: {
      episode_id: { type: 'string', required: true, description: '集的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const r = await studio.runStart({ episodeId: args.episode_id }, exec.agent)
      return `已开始出片，run_id=${r.runId}。\n`
        + '这一集跑完我会主动把结果送到这个会话里，不用你盯着轮询——'
        + '先接着聊别的就行。想立刻看一眼进度用 studio_run_status；'
        + '用户明确说"就在这儿等"再用 studio_run_wait。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_run_status',
    description: '看一次出片跑到哪了：当前阶段、每镜状态、已产出的交付物（成片 MP4 / 剪映草稿 / 配乐）。',
    parameters: {
      run_id: { type: 'string', required: true, description: '出片任务 id，从 studio_run_start 拿' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      return studio.runReport(args.run_id)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_run_wait',
    description:
      '**在这儿等着**某一集出片跑完：一直阻塞到它结束（成了/失败了/被停了）才返回，返回时带上完整结果和交付物。'
      + '注意：出片跑完本来就会主动把结果送进这个会话，所以**默认不要用它**——'
      + '只有用户明确说「就在这儿等着，别的先别干」时才用。'
      + '如果它回的是「还没跑完」（等待超时），不用回复用户，直接再调一次接着等。',
    parameters: {
      run_id: { type: 'string', required: true, description: '出片任务 id，从 studio_run_start 拿' },
      timeout_seconds: { type: 'number', description: `这一次最多等多久，默认 ${WAIT_DEFAULT_SECONDS} 秒，最大 ${WAIT_MAX_SECONDS}；到点会先带着当前进度返回` },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const w = await studio.runWait({ runId: args.run_id, timeoutMs: waitMs(args.timeout_seconds) }, exec.signal)
      if (w.outcome === 'absent') return `盯不到这次出片（run_id=${args.run_id}）——它不是这个进程起的（服务端重启过），或者 id 不对。用 studio_run_status 查一眼。`
      if (w.outcome === 'timeout') {
        return `已经盯了 ${humanDuration(w.waitedMs)}，还没跑完：\n${studio.runReport(args.run_id)}\n\n`
          + '再调一次 studio_run_wait 接着等（不用先回复用户）。'
      }
      return `${w.output}\n\n把结果讲给用户听：成片在不在、哪几镜没成、为什么。`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_run_cancel',
    description: '停掉正在跑的出片任务。已经出好的图和视频段会保留，下次可以接着跑。',
    parameters: {
      run_id: { type: 'string', required: true, description: '出片任务 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.runCancel({ runId: args.run_id })
      return `${r.ok ? '已请求停止' : '停不掉'}：${r.note}`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_shot_retry',
    description:
      '重出某一个分镜。scope=video 只重出视频段（保留已有的图，便宜）；scope=all 连图一起重出（贵）。'
      + '用户说「第 3 镜那个画面不对」时用这个。',
    parameters: {
      shot_id: { type: 'string', required: true, description: '分镜 id，从 studio_storyboard_get 拿' },
      scope: { type: 'string', enum: ['video', 'all'], description: '重出范围，默认 video' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.shotRetry({
        shotId: args.shot_id,
        ...args.scope === undefined ? {} : { scope: args.scope },
      })
      return `已排重出，范围=${r.scope}，${r.keptImage ? '保留了原图' : '连图一起重出'}。`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_start',
    description:
      '一键成片：从当前设定一路顺序跑到第 N 集。scope=script 只写剧本（便宜，用来先看剧情走向）；'
      + 'scope=full 写完剧本继续出片（**很贵**，一集几分钟、按镜计费）。'
      + '跑之前建议先跟用户确认集数和 scope。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
      target_count: { type: 'number', required: true, description: '跑到第几集；大于现有集数时会自动补齐空集' },
      scope: { type: 'string', enum: ['script', 'full'], required: true, description: 'script=只写剧本，full=写完继续出片' },
      overwrite_script: { type: 'boolean', description: '已有剧本的集是否重写，默认 false（跳过）' },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const s = await studio.autopilotStart({
        projectId: args.project_id,
        targetCount: args.target_count,
        scope: args.scope,
        overwriteScript: args.overwrite_script ?? false,
      }, exec.agent)
      return `${autopilotLine(s)}`
        + '全部跑完我会主动把每一集的成果送到这个会话里，不用你反复轮询，也不要让用户回来问进度——'
        + '直接告诉他「我盯着，写完就汇总给你」，然后接着聊别的。\n'
        + '想立刻看一眼进度用 studio_autopilot_status；用户明确说"就在这儿等着"再用 studio_autopilot_wait。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_status',
    description:
      '看一键成片跑到哪了：当前第几集、在写剧本还是在出片、成了几集失败几集。'
      + '任务已经结束的话，直接给出每一集的成果汇总。'
      + '这是**查一眼就返回**的，用户问「跑到哪了」用它。'
      + '（任务跑完会自己把成果送进会话，不需要靠反复调它来轮询。）',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const s = await studio.autopilotStatus({ projectId: args.project_id })
      if (s === null) return NO_AUTOPILOT
      // 已经落终态的，问的其实是「结果呢」，直接给成果汇总；还在跑的才报进度。
      if (s.status !== 'running') return studio.autopilotReport(s)
      return autopilotLine(s)
        + s.episodes.map(e => `  第${e.idx}集 ${epLabel(e)}：剧本=${e.script} 出片=${e.media}${e.note === null ? '' : ` ⚠️${e.note}`}`).join('\n')
        + '\n跑完会自动把成果送进这个会话，不用反复查；用户要求「就在这儿等」才用 studio_autopilot_wait。'
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_wait',
    description:
      '**在这儿等着**一键成片跑完：一直阻塞到任务结束（全部跑完 / 出错 / 被暂停或停止）才返回，'
      + '返回时带上每一集的成果汇总（集名、梗概、几镜、有没有出片、哪集没成）。'
      + '注意：任务跑完本来就会主动把这份汇总送进这个会话，所以**默认不要用它**——'
      + '只有用户明确说「就在这儿等着，别的先别干」时才用；平时启动完直接告诉用户「写完我告诉你」就行。'
      + '如果它回的是「还在跑」（等待超时），不用回复用户，直接再调一次接着等。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
      timeout_seconds: { type: 'number', description: `这一次最多等多久，默认 ${WAIT_DEFAULT_SECONDS} 秒，最大 ${WAIT_MAX_SECONDS}；到点会先带着当前进度返回` },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const w = await studio.autopilotWait(
        { projectId: args.project_id, timeoutMs: waitMs(args.timeout_seconds) },
        exec.signal,
      )
      if (w.outcome === 'absent') return NO_AUTOPILOT
      if (w.outcome === 'timeout') {
        const s = await studio.autopilotStatus({ projectId: args.project_id })
        return `已经盯了 ${humanDuration(w.waitedMs)}，还在跑：\n${s === null ? '' : autopilotLine(s)}`
          + '再调一次 studio_autopilot_wait 接着等（不用先回复用户）。'
      }
      return `${w.output}\n\n把这份汇总讲给用户听：哪几集写好了、各集讲什么、有没有失败以及为什么。`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_pause',
    description: '暂停一键成片。当前这一集会跑完再停，之后可以用 studio_autopilot_resume 接着跑。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.autopilotPause({ projectId: args.project_id })
      return `${r.ok ? '已请求暂停' : '暂停不了'}：${r.note}`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_resume',
    description: '从暂停/中断的地方接着跑一键成片。已经跑完的集不会重跑。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args, exec) {
      const s = await studio.autopilotResume({ projectId: args.project_id }, exec.agent)
      return `${autopilotLine(s)}跑完同样会主动汇报，不用轮询。`
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_autopilot_cancel',
    description: '彻底停掉一键成片（不是暂停）。已经产出的剧本和成片都保留。',
    parameters: {
      project_id: { type: 'string', required: true, description: '剧的 id' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const r = await studio.autopilotCancel({ projectId: args.project_id })
      return `${r.ok ? '已请求停止' : '停不掉'}：${r.note}`
    },
  }))

  console.log(`[dsh-comic-studio] 已注册 ${STUDIO_TOOL_NAMES.length} 个模型可见工具（全部按 id 寻址，不收文件路径）`)
}
