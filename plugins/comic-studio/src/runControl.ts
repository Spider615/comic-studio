/**
 * 运行控制：取消 / 暂停 / 恢复。
 *
 * 两层机制缺一不可：
 *  1) **AbortSignal** —— 中断正在飞的 HTTP 请求（方舟出图/等视频可能挂几分钟，
 *     只靠协作式检查点的话，得等这一发请求自己回来才停得下来）。
 *  2) **协作式检查点** —— 在每个工作单元之间检查状态，保证停在干净的边界上，
 *     而不是把某个分镜停在「图生成了但没写库」的半截状态。
 *
 * 暂停与取消的区别只在**落库的终态**：
 *  - paused    → 可恢复。恢复就是再跑一次 runPipeline，流水线本身幂等
 *                （有 refUrl/imageUrl/videoUrl 的自动跳过），已完成的不会重做。
 *  - cancelled → 不恢复。
 * 所以这里不需要保存任何断点信息——进度本来就落在库里。
 */

export type RunMode = 'running' | 'pausing' | 'cancelling'

/** 因暂停/取消而中断流水线时抛出，与真正的失败区分开。 */
export class RunAborted extends Error {
  constructor(readonly outcome: 'paused' | 'cancelled') {
    super(outcome === 'paused' ? '生成已暂停' : '生成已取消')
    this.name = 'RunAborted'
  }
}

export interface RunHandle {
  readonly runId: string
  readonly signal: AbortSignal
  mode: RunMode
}

const handles = new Map<string, RunHandle & { ac: AbortController }>()

export function beginRun(runId: string): RunHandle {
  const ac = new AbortController()
  const h = { runId, ac, mode: 'running' as RunMode, get signal() { return ac.signal } }
  handles.set(runId, h)
  return h
}

export function endRun(runId: string): void { handles.delete(runId) }

/** 请求停止；返回是否找到了进行中的运行。 */
export function requestStop(runId: string, outcome: 'paused' | 'cancelled'): boolean {
  const h = handles.get(runId)
  if (!h) return false
  h.mode = outcome === 'paused' ? 'pausing' : 'cancelling'
  h.ac.abort(new RunAborted(outcome))   // 中断在飞的请求
  return true
}

export function isActive(runId: string): boolean { return handles.has(runId) }

/**
 * 工作单元之间的检查点。命中就抛 RunAborted，让流水线在干净边界退出。
 * 每完成一个分镜/一个阶段就调一次。
 */
export function checkpoint(h: RunHandle): void {
  if (h.mode === 'pausing') throw new RunAborted('paused')
  if (h.mode === 'cancelling') throw new RunAborted('cancelled')
}
