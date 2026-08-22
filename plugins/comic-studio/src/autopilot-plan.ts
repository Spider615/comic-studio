/**
 * 一条龙的**排期**：算出这次要动哪些集、每集动哪几步。
 *
 * 从 autopilot.ts 拆出来单独一个模块，只为一件事——能单测。编排主体整个是
 * LLM 调用 + 出图出片，测不动；而"按下去到底会动哪几集"恰恰是最容易算错、
 * 也最贵的一处判断（多排一集就是多烧一集的图和片）。这里只依赖 ComicDb 的
 * 只读查询，是个纯函数。
 */
import type { ComicDb } from './db.js'

/** 只写剧本，还是一路写到成片。 */
export type AutopilotScope = 'script' | 'full'

/** 单集单步的状态。skipped = 本来就有了，这次没动它。 */
export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'failed'

export interface AutopilotPlan {
  /** 跑到第几集：大于现有集数时先自动补齐空集。 */
  targetCount: number
  scope: AutopilotScope
  /** 已有剧本的集是否重写。出片没有对应开关——重出整集太贵，留给单集页。 */
  overwriteScript: boolean
}

/** 这次要动哪些集、每集动哪几步。 */
export interface AutopilotTarget {
  id: string
  idx: number
  title: string
  /** 要写剧本（本来就空，或勾了重写）。 */
  writeScript: boolean
  /** 要出片（scope=full 且还没出过成片）。 */
  makeMedia: boolean
}

/**
 * 排期：算出这次要动哪些集、每集动哪几步。
 *
 * 独立成纯函数是为了两件事：能单测（编排主体全是 LLM/出图调用，测不动），
 * 以及和弹窗里那句"这次会写 X 集、出片 Y 集"的口径完全一致——批量操作最怕
 * 的是按下去才知道动了什么。
 */
export function planTargets(db: ComicDb, projectId: string, plan: AutopilotPlan): AutopilotTarget[] {
  return db.listEpisodes(projectId)
    .filter((e) => e.idx <= plan.targetCount)
    .map((e) => {
      const hasScript = db.listShots(e.id).length > 0
      // 出过成片就算这一集完工了。只看 episode.status==='done' 不够稳：
      // 手动改过分镜会把状态推回 storyboard_ready，但成片其实还在。
      const hasFilm = db.listDeliverables(e.id).some((d) => d.kind === 'mp4')
      const writeScript = plan.overwriteScript || !hasScript
      return {
        id: e.id,
        idx: e.idx,
        title: e.title,
        writeScript,
        // 重写了剧本的集必须连片一起重出：分镜换了，旧成片就对不上了
        // （saveEpisodeScript 是整集替换，连 imageUrl 都一并作废）。
        makeMedia: plan.scope === 'full' && (writeScript || !hasFilm),
      }
    })
}
