/**
 * 一条龙：从剧设定一路跑到成片。
 *
 * 立项（剧名/主线/风格/班底）之后，这里把剩下的全流程串起来：
 *   补齐剧集 → 逐集写剧本 → 逐集出图 → 逐集出片 → 拼成片。
 * 前者是 series-write.ts 原本做的事（只写剧本），后者是每一集手动点
 * 「生成本集」跑的 runPipeline。合成一个编排器而不是两个，是因为两个
 * 编排器同时改同一批剧集必然打架：批量写作正在重写第 3 集的分镜，出片
 * 那边却已经拿着旧分镜在出图。一个入口、一份状态，才停得干净。
 *
 * ── 为什么两个阶段都必须**顺序** ────────────────────────────────
 * 剧本：第 N+1 集的提示词里带着第 N 集的剧情摘要（db.priorEpisodes），
 *       并发跑的话后面几集看到的前情全是空的，又变回一堆互不相干的故事。
 * 出片：同一部剧的角色定妆图是**项目级**的，第一集跑的时候才现生成。
 *       并发跑，几集会同时发现「没有 refUrl」，同一个角色出好几张脸，
 *       既烧积分又破坏跨集一致性。何况出图/出片本身就限流。
 *
 * ── 失败策略 ────────────────────────────────────────────────────
 * 两个阶段同一个口径：单集失败**不阻断**后面的集，**连续两集**才停。
 * 连挂两集通常是系统性问题（key 失效、ffmpeg 没了、余额耗尽、模型格式崩），
 * 这时候继续跑只是烧钱；单集失败则落在它自己那一行上，回头单独重试即可。
 *
 * 写作阶段原先是「遇错即停」，理由是后面的集会拿着空洞的前情越编越偏。但那个
 * 代价是**一集写崩、十二集一个成片都拿不到**——而写作恰恰是格式最容易崩的一步
 * （请求侧没有 JSON 模式，全靠提示词自觉）。失败率最高的阶段配上零容忍，方向是反的。
 * 现在跳过写崩的那一集接着写：连续性会缺一环，但 priorEpisodes 已经把没写成的集
 * 滤掉了，不会喂一条「第 3 集《》：」的空前情进去，比整条作废划算得多。
 *
 * ── 暂停 / 取消 / 继续 ──────────────────────────────────────────
 * 编排器自己持有一个 runControl 句柄，出片时**另外**为每一集建一个 run 行
 * （和手动点「生成本集」建的完全一样，所以剧集页照常显示阶段进度）。
 * 停止时两个句柄都要停：只停自己的话，正在飞的那一发出图请求还得跑完；
 * 只停子任务的话，编排器会以为"这一集失败了"接着往下跑。
 *
 * 「继续」不需要断点信息：进度本来就落在库里，全流程幂等——有剧本的集跳过
 * （除非勾了重写），有 refUrl/imageUrl/videoUrl 的跳过，出过成片的整集跳过。
 * 所以恢复就是拿同一份 plan 再跑一遍。
 */
import type { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { ComicDb } from './db.js'
import { planTargets, type AutopilotPlan, type AutopilotScope, type StepState } from './autopilot-plan.js'
import { generateEpisodeScript } from './llm-script.js'
import { runPipeline } from './pipeline.js'
import { beginRun, endRun, requestStop, isActive, checkpoint, RunAborted } from './runControl.js'

/** 出片阶段连续挂几集就判定为系统性故障并停下。 */
const MAX_CONSECUTIVE_MEDIA_FAILURES = 2

/** 写作阶段同上。跟出片用同一个口径——见文件头「失败策略」。 */
const MAX_CONSECUTIVE_SCRIPT_FAILURES = 2

/** 与 pipeline.ts 的下限一致：少于这些镜头拼不出一集。 */
const MIN_SHOTS = 4

// 排期是纯函数，拆在 autopilot-plan.ts 里单测；这里原样转出，调用方只认一个模块。
export { planTargets } from './autopilot-plan.js'
export type { AutopilotPlan, AutopilotScope, AutopilotTarget, StepState } from './autopilot-plan.js'

export interface AutopilotEpisodeState {
  id: string
  idx: number
  title: string
  script: StepState
  media: StepState
  /** 这一集失败/跳过的原因。 */
  note: string | null
}

export interface AutopilotState {
  projectId: string
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
  /** 当前在哪个阶段；不在运行中时为 null。 */
  phase: 'script' | 'media' | null
  /** 当前在跑第几集；不在运行中时为 null。 */
  currentIdx: number | null
  /** 当前这一集的 run id（出片阶段才有），前端据此取细分阶段进度。 */
  currentRunId: string | null
  /** 出片细分阶段（images/videos/bgm/draft/mp4/repair），由 service 落地时补。 */
  stage: string | null
  episodes: AutopilotEpisodeState[]
  scriptDone: number
  scriptTotal: number
  mediaDone: number
  mediaTotal: number
  /** 出片失败的集数。整条跑完也可能非 0——单集失败不阻断后面的集。 */
  failed: number
  error: string | null
  startedAt: number
  finishedAt: number | null
  plan: AutopilotPlan
}

/** 进程内的进度表。服务端重启会丢，但每一步都已落库，重跑即续。 */
const states = new Map<string, AutopilotState>()

/** runControl 的句柄 id，与逐集出片的 run id 分开命名空间。 */
const handleId = (projectId: string) => `autopilot:${projectId}`

export function getAutopilotState(projectId: string): AutopilotState | null {
  return states.get(projectId) ?? null
}

/**
 * projectId → 这一趟跑完的 promise（永远 resolve，不 reject——落终态本身就是
 * 结果，失败也是）。作业注册表的 `done` 钩子要的就是它：有了它，「一条龙跑完
 * 了」这件事才有一个可以被 await 的时刻，而不是只能轮询进度表。
 *
 * 「继续」会覆盖这一项：resume 是新起一趟，旧的那份已经 resolve 过了。
 */
const settlements = new Map<string, Promise<AutopilotState>>()

/** 等这部剧当前这一趟跑完。没有在跑（或进程重启过）时返回 null。 */
export function whenAutopilotSettled(projectId: string): Promise<AutopilotState> | null {
  return settlements.get(projectId) ?? null
}

/** 暂停/取消：编排器和它当前的子任务都要停。 */
export function stopAutopilot(projectId: string, outcome: 'paused' | 'cancelled'): { ok: boolean; note: string } {
  const s = states.get(projectId)
  if (!s) return { ok: false, note: '当前没有一条龙任务' }
  // 已暂停的可以「结束」——它没在跑，没有句柄可停，直接落终态就是了。
  if (s.status === 'paused' && outcome === 'cancelled') {
    s.status = 'cancelled'
    s.finishedAt = Date.now()
    return { ok: true, note: '已结束这一趟。已完成的都保留，重新点「一键成片」会自动跳过它们。' }
  }
  if (s.status !== 'running') return { ok: false, note: '当前没有进行中的一条龙任务' }

  // 先停子任务：它握着在飞的出图/出片请求，不中断的话编排器还得干等一发。
  if (s.currentRunId !== null) requestStop(s.currentRunId, outcome)

  if (!requestStop(handleId(projectId), outcome)) {
    // 库里/内存里是 running 但进程里没句柄——上次进程被杀留下的僵尸态。
    s.status = outcome
    s.phase = null
    s.currentIdx = null
    s.currentRunId = null
    s.finishedAt = Date.now()
    return { ok: true, note: '未找到进行中的任务（可能是上次进程残留），已直接标记为终态' }
  }
  return {
    ok: true,
    note: outcome === 'paused'
      ? '已请求暂停：当前这一步做完就停，已完成的都保留，可点「继续」接着跑'
      : '已请求停止：当前这一步做完就停，已完成的都保留',
  }
}

/** 继续：拿上次那份 plan 原样再跑一遍，全流程幂等，已完成的自动跳过。 */
export function resumeAutopilot(ctx: Context, db: ComicDb, projectId: string): AutopilotState {
  const s = states.get(projectId)
  if (!s) throw new Error('没有可继续的任务。服务端重启后进度表会清空——重新点一次「一键成片」即可，已完成的会自动跳过。')
  if (s.status === 'running') throw new Error('任务正在跑')
  return startAutopilot(ctx, db, projectId, s.plan)
}

/**
 * 启动一条龙（不等它跑完）。
 * @throws 项目不存在、还没立项、缺出片依赖、或已有任务在跑时同步抛出。
 */
export function startAutopilot(ctx: Context, db: ComicDb, projectId: string, plan: AutopilotPlan): AutopilotState {
  const existing = states.get(projectId)
  if (existing && existing.status === 'running' && isActive(handleId(projectId))) {
    throw new Error('这部剧已有一条龙任务在进行中，请先停止')
  }
  const project = db.getProject(projectId)
  if (!project) throw new Error(`项目不存在：${projectId}`)
  if (db.listCharacters(projectId).length === 0) {
    throw new Error('这部剧还没有设定。先在上面写一句话梗概立项，定下剧名、主线与角色班底。')
  }
  // 出片的依赖在这里就查，别等跑了二十分钟剧本才在第一集出图时才炸。
  if (plan.scope === 'full') {
    if (!process.env.ARK_API_KEY) throw new Error('缺少 ARK_API_KEY，出不了图也出不了片。补上环境变量后重启服务，或先只写剧本。')
    const ffBin = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
    if (!existsSync(ffBin)) throw new Error(`找不到 ffmpeg（${ffBin}），拼不出成片。装好后重试，或先只写剧本。`)
  }

  // 先补齐到目标集数，再排期——这样"跑到第 10 集"能一次把集也建出来。
  const have = db.listEpisodes(projectId).length
  for (let i = have; i < plan.targetCount; i++) db.createEpisode(projectId, i + 1, '')

  const targets = planTargets(db, projectId, plan)
  if (!targets.some((t) => t.writeScript || t.makeMedia)) {
    throw new Error(plan.scope === 'full'
      ? '这些集的剧本和成片都齐了，没有要做的事。'
      : '每一集都已经有剧本了。想重写的话，勾上「重写已有剧本的集」。')
  }

  const state: AutopilotState = {
    projectId,
    status: 'running',
    phase: 'script',
    currentIdx: null,
    currentRunId: null,
    stage: null,
    episodes: targets.map((t) => ({
      id: t.id, idx: t.idx, title: t.title,
      script: t.writeScript ? 'pending' : 'skipped',
      media: plan.scope !== 'full' ? 'pending' : t.makeMedia ? 'pending' : 'skipped',
      note: null,
    })),
    scriptDone: 0,
    scriptTotal: targets.filter((t) => t.writeScript).length,
    mediaDone: 0,
    mediaTotal: targets.filter((t) => t.makeMedia).length,
    failed: 0,
    error: null,
    startedAt: Date.now(),
    finishedAt: null,
    plan,
  }
  states.set(projectId, state)

  const h = beginRun(handleId(projectId))
  const at = (idx: number) => state.episodes.find((e) => e.idx === idx)!

  const settled = (async () => {
    try {
      // ── 阶段一：逐集写剧本（遇错即停）──────────────────────────
      state.phase = 'script'
      let scriptFailures = 0
      for (const t of targets) {
        if (!t.writeScript) continue
        checkpoint(h)
        state.currentIdx = t.idx
        at(t.idx).script = 'running'

        // 每一集都现读一次设定与前情：上一集刚写完就落库了，这里必须拿最新的。
        const p = db.getProject(projectId)
        if (!p) throw new Error('项目在生成过程中被删除了')
        const r = await generateEpisodeScript(ctx, {
          bible: {
            title: p.title,
            synopsis: p.synopsis,
            stylePrefix: p.stylePrefix,
            characters: db.listCharacters(projectId).map((c) => ({ name: c.name, appearance: c.appearance })),
          },
          idx: t.idx,
          prior: db.priorEpisodes(projectId, t.idx),
          hint: '',
        }, h.signal)

        if (!r.ok) {
          // 暂停/取消会中断在飞的请求，LLM 适配器把它当成一次失败回报回来——
          // 那不是这一集写坏了，别给它挂上"写作失败"的牌子。checkpoint 会在
          // 正在停的时候直接抛 RunAborted，把这一路让开。
          checkpoint(h)
          at(t.idx).script = 'failed'
          at(t.idx).note = r.error
          state.failed += 1
          scriptFailures += 1
          if (scriptFailures >= MAX_CONSECUTIVE_SCRIPT_FAILURES) {
            throw new Error(`连续 ${scriptFailures} 集写作失败，已停下——通常是共同原因（模型输出格式、额度、网络），逐集重试只会继续烧。最后一次：${r.error}`)
          }
          continue
        }
        scriptFailures = 0
        db.saveEpisodeScript(t.id, r.script)
        db.updateEpisode(t.id, { status: 'storyboard_ready' })
        at(t.idx).script = 'done'
        at(t.idx).title = r.script.title
        state.scriptDone += 1
      }

      // ── 阶段二：逐集出片（单集失败不阻断，连挂两集才停）──────────
      if (plan.scope === 'full') {
        state.phase = 'media'
        let consecutiveFailures = 0
        for (const t of targets) {
          if (!t.makeMedia) continue
          checkpoint(h)
          state.currentIdx = t.idx
          at(t.idx).media = 'running'

          const shots = db.listShots(t.id)
          if (shots.length < MIN_SHOTS) {
            at(t.idx).media = 'failed'
            at(t.idx).note = `只有 ${shots.length} 镜，至少要 ${MIN_SHOTS} 镜才能出片`
            state.failed += 1
            consecutiveFailures += 1
            if (consecutiveFailures >= MAX_CONSECUTIVE_MEDIA_FAILURES) {
              throw new Error(`连续 ${consecutiveFailures} 集出片失败，已停下——通常是共同原因（额度、风控、环境），逐集重试只会继续烧`)
            }
            continue
          }

          // 这一集正被单独生成（用户在剧集页点了「生成本集」）：让开，
          // 两条流水线同时写同一批分镜会互相覆盖。
          const live = db.latestRun(t.id)
          if (live && live.status === 'running' && isActive(live.id)) {
            at(t.idx).media = 'skipped'
            at(t.idx).note = '这一集正在单独生成中，已跳过'
            continue
          }

          const run = db.createRun(t.id)
          const child = beginRun(run.id)
          state.currentRunId = run.id
          try {
            await runPipeline(ctx, db, t.id, run.id, child)
            at(t.idx).media = 'done'
            state.mediaDone += 1
            consecutiveFailures = 0
          } catch (e) {
            // 子任务被停 = 整条一条龙被停（stopAutopilot 两个句柄一起停）。
            // 中断在飞的请求也可能以 AbortError 之类冒出来，同样不算这一集失败。
            if (e instanceof RunAborted || h.mode !== 'running') {
              const outcome = e instanceof RunAborted ? e.outcome : h.mode === 'pausing' ? 'paused' : 'cancelled'
              db.updateRun(run.id, { status: outcome, finishedAt: Date.now() })
              throw e instanceof RunAborted ? e : new RunAborted(outcome)
            }
            db.updateRun(run.id, { status: 'failed', error: (e as Error).message, finishedAt: Date.now() })
            at(t.idx).media = 'failed'
            at(t.idx).note = (e as Error).message
            state.failed += 1
            consecutiveFailures += 1
            if (consecutiveFailures >= MAX_CONSECUTIVE_MEDIA_FAILURES) {
              throw new Error(`连续 ${consecutiveFailures} 集出片失败，已停下——通常是共同原因（额度、风控、环境），逐集重试只会继续烧`)
            }
          } finally {
            endRun(run.id)
            state.currentRunId = null
          }
        }
      }

      state.status = 'completed'
    } catch (e) {
      // 中断在飞的请求会以 AbortError 冒出来，也算停止而不是失败。
      const aborted = e instanceof RunAborted || (e as Error)?.name === 'AbortError' || h.mode !== 'running'
      const outcome = e instanceof RunAborted ? e.outcome : h.mode === 'pausing' ? 'paused' : 'cancelled'
      state.status = aborted ? outcome : 'failed'
      state.error = aborted ? null : (e as Error).message
      // 停在半路的那一集要落回 pending，否则界面永远显示它"正在写/正在出片"。
      for (const ep of state.episodes) {
        if (ep.script === 'running') ep.script = 'pending'
        if (ep.media === 'running') ep.media = 'pending'
      }
    } finally {
      // 暂停要留住"停在哪儿"：这是唯一可继续的终态，用户回来第一眼就想知道
      // 它停在第几集、停在哪一步。其余终态没有下一步，清干净免得界面还挂着
      // 一个"当前集"。
      if (state.status !== 'paused') { state.phase = null; state.currentIdx = null }
      state.currentRunId = null
      state.finishedAt = Date.now()
      endRun(handleId(projectId))
    }
    return state
  })()
  settlements.set(projectId, settled)

  return state
}
