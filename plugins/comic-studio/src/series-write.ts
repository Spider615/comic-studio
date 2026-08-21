/**
 * 一键写全部剧集：顺序把一部剧的每一集剧本都写出来。
 *
 * 为什么必须**顺序**而不是并发：第 N+1 集的提示词里带着第 N 集的剧情摘要
 * （db.priorEpisodes），并发跑的话后面几集看到的前情全是空的，写出来就又
 * 变成一堆互不相干的独立故事——正是这次重构要解掉的病。顺序跑虽然慢，
 * 但每写完一集就落库，下一集立刻能读到它。
 *
 * 为什么放服务端而不是在前端循环调用：写十集要十几分钟，前端循环一旦被
 * 切模式/关标签打断就断了。放服务端后，浏览器只是轮询进度，来去自如。
 *
 * 失败策略是**遇错即停**。继续往下写没有意义：后面的集会拿着一个空洞的
 * 前情去编，越编越偏。停下来报清楚是第几集挂了，用户修完重跑即可——
 * 已写好的集会自动跳过（见 pickTargets 的 overwrite=false 分支）。
 */
import type { Context } from '@deepseek-ai/cordis'
import { ComicDb } from './db.js'
import { generateEpisodeScript } from './llm-script.js'
import { beginRun, endRun, requestStop, isActive, checkpoint, RunAborted } from './runControl.js'

export interface SeriesWriteResult {
  idx: number
  title: string
  ok: boolean
  error: string | null
}

export interface SeriesWriteState {
  projectId: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  /** 计划要写的集数。 */
  total: number
  /** 已写完的集数。 */
  done: number
  /** 正在写第几集；不在运行中时为 null。 */
  currentIdx: number | null
  error: string | null
  results: SeriesWriteResult[]
  startedAt: number
  finishedAt: number | null
}

export interface SeriesWritePlan {
  /** 写到第几集：大于现有集数时先自动补齐空集。 */
  targetCount: number
  /** 已有剧本的集是否也重写。 */
  overwrite: boolean
}

/** 进程内的进度表。服务端重启会丢，但每一集都已落库，重跑即续。 */
const states = new Map<string, SeriesWriteState>()

/** runControl 的句柄 id，与逐集出片的 run id 分开命名空间。 */
const handleId = (projectId: string) => `series-write:${projectId}`

export function getSeriesWriteState(projectId: string): SeriesWriteState | null {
  return states.get(projectId) ?? null
}

export function cancelSeriesWrite(projectId: string): { ok: boolean; note: string } {
  const s = states.get(projectId)
  if (!s || s.status !== 'running') return { ok: false, note: '当前没有进行中的批量写作' }
  if (!requestStop(handleId(projectId), 'cancelled')) {
    // 库里是 running 但进程里没句柄——上次进程被杀留下的僵尸态，直接落终态。
    s.status = 'cancelled'
    s.currentIdx = null
    s.finishedAt = Date.now()
    return { ok: true, note: '未找到进行中的任务（可能是上次进程残留），已直接标记为终态' }
  }
  return { ok: true, note: '已请求停止：当前这一集写完就停，已写好的都保留' }
}

/**
 * 挑出这次要写的剧集。
 * @returns 按集号升序的剧集 id 列表。
 */
function pickTargets(db: ComicDb, projectId: string, overwrite: boolean): { id: string; idx: number }[] {
  return db.listEpisodes(projectId)
    .filter((e) => overwrite || db.listShots(e.id).length === 0)
    .map((e) => ({ id: e.id, idx: e.idx }))
}

/**
 * 启动批量写作（不等它跑完）。
 * @throws 项目不存在、还没立项、或已有任务在跑时同步抛出。
 */
export function startSeriesWrite(ctx: Context, db: ComicDb, projectId: string, plan: SeriesWritePlan): SeriesWriteState {
  const existing = states.get(projectId)
  if (existing && existing.status === 'running' && isActive(handleId(projectId))) {
    throw new Error('这部剧已有批量写作在进行中，请先停止')
  }
  const project = db.getProject(projectId)
  if (!project) throw new Error(`项目不存在：${projectId}`)
  const cast = db.listCharacters(projectId)
  if (cast.length === 0) {
    throw new Error('这部剧还没有设定。先在上面写一句话梗概立项，定下剧名、主线与角色班底。')
  }

  // 先补齐到目标集数，再挑要写的——这样"写到第 10 集"能一次把集也建出来。
  const have = db.listEpisodes(projectId).length
  for (let i = have; i < plan.targetCount; i++) {
    db.createEpisode(projectId, i + 1, '')
  }

  const targets = pickTargets(db, projectId, plan.overwrite)
  if (targets.length === 0) {
    throw new Error('每一集都已经有剧本了。想重写的话，勾上「重写已有剧本的集」。')
  }

  const state: SeriesWriteState = {
    projectId,
    status: 'running',
    total: targets.length,
    done: 0,
    currentIdx: targets[0]!.idx,
    error: null,
    results: [],
    startedAt: Date.now(),
    finishedAt: null,
  }
  states.set(projectId, state)

  const h = beginRun(handleId(projectId))
  void (async () => {
    try {
      for (const target of targets) {
        checkpoint(h)
        state.currentIdx = target.idx

        // 每一集都现读一次设定与前情：上一集刚写完就落库了，这里必须拿最新的。
        const p = db.getProject(projectId)
        if (!p) throw new Error('项目在写作过程中被删除了')
        const bible = {
          title: p.title,
          synopsis: p.synopsis,
          stylePrefix: p.stylePrefix,
          characters: db.listCharacters(projectId).map((c) => ({ name: c.name, appearance: c.appearance })),
        }
        const r = await generateEpisodeScript(ctx, {
          bible,
          idx: target.idx,
          prior: db.priorEpisodes(projectId, target.idx),
          hint: '',
        }, h.signal)

        if (!r.ok) {
          state.results.push({ idx: target.idx, title: '', ok: false, error: r.error })
          throw new Error(`第 ${target.idx} 集写作失败：${r.error}`)
        }
        db.saveEpisodeScript(target.id, r.script)
        db.updateEpisode(target.id, { status: 'storyboard_ready' })
        state.results.push({ idx: target.idx, title: r.script.title, ok: true, error: null })
        state.done += 1
      }
      state.status = 'completed'
      state.currentIdx = null
      state.finishedAt = Date.now()
    } catch (e) {
      // 中断在飞的 LLM 请求会以 AbortError 冒出来，也算取消而不是失败。
      const aborted = e instanceof RunAborted || (e as Error)?.name === 'AbortError' || h.mode !== 'running'
      state.status = aborted ? 'cancelled' : 'failed'
      state.error = aborted ? null : (e as Error).message
      state.currentIdx = null
      state.finishedAt = Date.now()
    } finally {
      endRun(handleId(projectId))
    }
  })()

  return state
}
