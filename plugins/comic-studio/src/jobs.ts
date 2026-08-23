/**
 * 把工场的后台活儿挂进官方的作业注册表 `ctx.jobs`。
 *
 * ── 为什么是 ctx.jobs，而不是自己搞一套 ────────────────────────────────
 * dsh 已经有「长时间后台工作」这个座（`@deepseek-ai/dsh-jobs`），bash 的
 * `run_in_background`、子 agent 都挂在上面，它管四件事：稳定的 job id、
 * 统一的生命周期状态、`wait()`、以及落终态时的监听回调。界面那半
 * （`dsh-client-ui-jobs`）也是读它。工场自己再造一个轮询器，等于把这四样
 * 各写一遍，还换不来任何东西——所以工场只当**生产者**：出活、给 cancel 钩子，
 * 身份和生命周期交给注册表。
 *
 * 逐集出片（service 的 runStart）本来就是这么挂的；漏掉的是「一条龙」——
 * 它跑得最久（十几集剧本 + 出片），却是唯一一件注册表看不见的活儿。
 *
 * ── 为什么作业不挂 owner ────────────────────────────────────────────────
 * `JobStart.owner` 是「哪个 agent 的活儿」，而 owner 一挂，**agent 被销毁就会
 * 连带取消这份活**（jobs 契约：owner disposal cancels live work）。工场的任务
 * 属于**这部剧**：界面上点「一键成片」和对话里说「写 12 集」启动的是同一件事，
 * 没有道理后者跟着一轮会话一起死。所以一律不挂 owner（= unowned job，任何
 * 调用方都能读能等，活到进程结束）。
 *
 * 代价是官方 `dsh-tool-jobs` 那套「跑完自动叫醒 owner」用不上了（它只给有
 * owner 的作业发通知）。所以**谁想被通知**在这里单独记一份（watch），
 * 跟「谁拥有这份活」解耦：生命周期归项目，通知归那个开口问的 agent。
 *
 * ── 为什么控制器要自己 attach ──────────────────────────────────────────
 * `jobs.start()` 会拒绝「没有控制器负责的」活儿（原文：no job controller serves
 * this agent），而官方唯一的控制器是 `dsh-tool-jobs`，本部署把它连同 bash /
 * 文件工具一起关掉了。工场自己有 studio_autopilot_status / _cancel / _wait，
 * 本来就在读和停这些活，所以由它 attach 一个控制器名正言顺——也让插件在没装
 * tool-jobs 的组合里照样能用。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { JobId, JobSnapshot } from '@deepseek-ai/dsh-jobs'
import { boundContextSummary, createUserMessage, type UserMessage } from '@deepseek-ai/dsh-llm'

declare module '@deepseek-ai/dsh-jobs' { interface JobKindMap { 'comic-studio': 'comic-studio' } }

/** 工场所有后台活儿共用的 job kind，也是 job id 前缀（comic-studio-1、-2…）。 */
export const STUDIO_JOB_KIND = 'comic-studio'

/**
 * 注册表的最小面：只列本文件用到的方法。
 * 不 import 具体类是因为 `jobs` 在某些组合里可能根本没挂（见 studioJobs）。
 */
interface JobsLike {
  start(spec: {
    kind: typeof STUDIO_JOB_KIND
    label: string
    run(): { cancel(reason?: string): void; done: Promise<{ status: 'completed' | 'killed' | 'failed'; detail?: string; output?: string }> }
  }): JobId
  get(id: JobId): JobSnapshot
  read(id: JobId): { text: string; snapshot: JobSnapshot }
  wait(id: JobId, timeoutMs: number, caller?: undefined, signal?: AbortSignal): Promise<JobSnapshot>
  onJobDone(listener: (snapshot: JobSnapshot) => void): () => void
  attachController(name: string): () => void
}

/**
 * agent 的最小面：只用到「忙不忙」和两种送信方式。
 * 跟 StudioLike 一样是结构类型——插件不该为了一个通知去依赖 agent 运行时。
 */
export interface AgentLike {
  readonly status: string
  followup(message: UserMessage): void
  inject(message: UserMessage): void
}

/** 领域 id → job id。工具按 project_id / run_id 寻址，注册表按 job id。 */
const jobIds = new Map<string, JobId>()
/** job id → 等着被告知结果的 agent。见文件头「为什么作业不挂 owner」。 */
const watchers = new Map<JobId, Set<AgentLike>>()
/** 已经 attach 过控制器的 ctx（一个进程通常只有一个）。 */
const controlled = new WeakSet<object>()

/** 领域 key：跟 runControl 的句柄 id 分开命名空间，含义一样。 */
export const autopilotKey = (projectId: string) => `autopilot:${projectId}`
export const runKey = (runId: string) => `run:${runId}`

/**
 * 拿到注册表并确保控制器已挂上。
 * 拿不到就返回 undefined——`jobs` 是可选能力，缺了只是没有作业面板可看，
 * 不该让「生成一集」这种核心功能跟着挂掉。
 */
export function studioJobs(ctx: Context): JobsLike | undefined {
  const jobs = ctx.get('jobs') as JobsLike | undefined
  if (!jobs) return undefined
  if (!controlled.has(jobs)) {
    controlled.add(jobs)
    jobs.attachController('comic-studio')
  }
  return jobs
}

/**
 * 起一份工场作业，并把它记在领域 key 上。
 *
 * `run()` 是**同步**的：注册表在它返回之前不会登记任何东西，所以启动器抛错
 * （项目不存在、缺 ffmpeg、已有任务在跑）会原样冒出去，注册表里不留半截活儿。
 *
 * @returns job id；注册表没挂时返回 null（调用方自己 void 掉那份 promise）。
 */
export function startStudioJob(
  ctx: Context,
  key: string,
  label: string,
  run: () => { cancel(reason?: string): void; done: Promise<{ status: 'completed' | 'killed' | 'failed'; detail?: string; output?: string }> },
): JobId | null {
  const jobs = studioJobs(ctx)
  if (!jobs) { void run().done; return null }
  const id = jobs.start({ kind: STUDIO_JOB_KIND, label, run })
  jobIds.set(key, id)
  return id
}

/**
 * 这个领域 key 当前对应的 job（跑完之后仍然查得到，注册表要到进程结束才清）。
 *
 * 停任务**不**走这里：暂停/取消都由领域侧的 stopAutopilot / stopRun 发起，
 * 作业的 cancel 钩子只是注册表那一侧的入口（面板上点「停止」时用）。两边都
 * 往注册表打的话，「暂停」会被 cancel 钩子翻译成「取消」——那是不可恢复的。
 */
function jobIdOf(key: string): JobId | null {
  return jobIds.get(key) ?? null
}

/** 盯梢结果。absent = 这件事压根没登记过（进程重启会清空）。 */
export interface StudioWaitResult {
  outcome: 'settled' | 'timeout' | 'absent'
  snapshot: JobSnapshot | null
  /** 落终态的作业的最终产出（就是那份成果汇总）；没跑完时为空。 */
  output: string
  waitedMs: number
}

/**
 * 盯着某件工场后台活儿跑完。
 *
 * 直接用注册表的 `wait()`：超时语义、abort 语义、以及「等的时候不许把活停掉」
 * 都是它定义的，工场不该有第二套。作业是 unowned 的，所以 caller 传 undefined
 * 也能等——界面点起来的任务，对话里照样盯得住。
 */
export async function waitStudioJob(
  ctx: Context,
  key: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<StudioWaitResult> {
  const jobs = studioJobs(ctx)
  const id = jobIdOf(key)
  if (!jobs || id === null) return { outcome: 'absent', snapshot: null, output: '', waitedMs: 0 }

  const startedAt = Date.now()
  const snapshot = await jobs.wait(id, timeoutMs, undefined, signal)
  const settled = snapshot.status !== 'running' && snapshot.status !== 'stopping'
  return {
    outcome: settled ? 'settled' : 'timeout',
    snapshot,
    // read() 顺手把作业标成"已汇报"——我们确实要拿去汇报了，别让通知再发一遍。
    output: settled ? jobs.read(id).text : '',
    waitedMs: Date.now() - startedAt,
  }
}

/**
 * 记下「这个 agent 想知道这件活的结果」。
 *
 * 对话里启动任务时调一次；跑完由 installJobNotices 主动送信过去。这就是那句
 * 「我盯着，写完告诉你」能兑现的地方——不靠用户回来问。
 */
export function watchStudioJob(key: string, agent: AgentLike | undefined): void {
  const id = jobIdOf(key)
  if (id === null || agent === undefined) return
  const set = watchers.get(id) ?? new Set<AgentLike>()
  set.add(agent)
  watchers.set(id, set)
}

/**
 * 装上「跑完主动汇报」。
 *
 * 送信方式抄官方 `dsh-tool-jobs` 的做法：agent 闲着就开一轮新对话
 * （followup），正忙就塞进它下一步（inject）——同一段代码在 bash 后台任务
 * 上用了很久，行为可预期。
 *
 * 只对 completed / failed 发：killed 意味着刚刚有人（用户点了停、或对话里让
 * 停的）亲手把它停下，他就在现场，再弹一条只是噪音。
 */
export function installJobNotices(ctx: Context): void {
  const jobs = studioJobs(ctx)
  if (!jobs) {
    console.warn('[dsh-comic-studio] 没有 ctx.jobs，后台任务不会主动汇报结果（只能靠 studio_*_status 查）')
    return
  }
  ctx.effect(() => jobs.onJobDone((snapshot) => {
    const set = watchers.get(snapshot.id)
    watchers.delete(snapshot.id)
    if (!set || set.size === 0) return
    if (snapshot.reported) return                       // 别人已经汇报过了（first-wins）
    if (snapshot.status !== 'completed' && snapshot.status !== 'failed') return

    const report = jobs.read(snapshot.id).text          // 顺带标记已汇报
    const message = createUserMessage({
      content: [{ type: 'text', text: notice(snapshot, report) }],
      source: {
        kind: 'plugin',
        plugin: 'comic-studio',
        form: 'notice',
        summary: boundContextSummary(`短剧工场任务结束：${snapshot.label}（${snapshot.status}）`),
      },
    })
    for (const agent of set) {
      try {
        if (agent.status === 'idle') agent.followup(message)
        else agent.inject(message)
      } catch (e) {
        // agent 可能已经销毁（会话关了）。汇报不到就算了——结果都在库里，
        // 用户下次问一句 studio_autopilot_status 照样拿得到完整汇总。
        console.warn('[dsh-comic-studio] 后台任务结果送不到发起它的会话：', e)
      }
    }
  }), 'comic-studio.jobNotices()')
  console.log('[dsh-comic-studio] 后台任务已挂上作业注册表：跑完会主动把成果汇总送回发起它的会话')
}

/** 送进会话的那条通知。要说清三件事：这是系统通知、结果是什么、接下来干什么。 */
function notice(snapshot: JobSnapshot, report: string): string {
  return `[短剧工场] 后台任务结束：${snapshot.label}\n\n${report}\n\n`
    + '（这是系统通知，不是用户发的话。请主动把上面的结果用中文汇总给用户：'
    + '完成了什么、每一集讲什么、有没有失败以及原因。不要再问用户要不要看。）'
}
