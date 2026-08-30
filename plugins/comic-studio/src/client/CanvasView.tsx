/**
 * 画布（胶片台）—— 短剧的第二种做法。
 *
 * ── 为什么是网格而不是自由拖的 DAG ────────────────────────────────────
 * 短剧本质是**线性序列**：第 7 镜就是第 7 镜。纯 DAG 对它是过度表达——用户
 * 90% 的动作是「找到第 7 镜、改它、只重跑它」，而在一张自由布局的图里，
 * 「第 7 镜在哪」本身就是个要花时间的问题。
 *
 * 所以主视图是**一镜一列 × 一类产物一泳道**：位置即语义，定位成本为零。
 * 顺带白送两件事：
 *   · 「N 镜出 N-1 段视频」这条规则在网格上是自明的——末镜那一列的视频段
 *     格子根本不画，不需要任何文字解释。
 *   · 「卡在哪一步」是一眼看见的，不需要读日志。
 *
 * ── 它跟表单模式共用同一批数据 ────────────────────────────────────────
 * 剧设定、班底、分镜都还是 projects / characters / shots 那几张表。画布不是
 * 另一套存储，是**另一种看法**。所以「生成剧本」这类跟生成引擎无关的步骤
 * 两边完全一样，一行代码都不用重写。
 *
 * ── 现在哪些格子是活的 ────────────────────────────────────────────────
 * 剧设定、剧本、分镜的文字内容都是活的（走 DeepSeek，跟引擎无关）。
 * **出图和出视频还没接**——画布这条线的执行引擎是 ComfyUI（经 RunningHub），
 * 而网关的 /comfy 路由和三份工作流都还没建。所以那两排格子显示的是
 * 「等 ComfyUI」，不是转圈假装在跑。一个点了什么都不发生的按钮，比一个
 * 明说还没好的灰格子差得多。
 */
import * as React from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ScriptDraft } from './scriptDraft.js'
import type { SeriesDraft } from './seriesDraft.js'

/** 一格的四种状态。颜色和文案都由它定，各处不再自己判。 */
type CellState = 'done' | 'running' | 'failed' | 'todo' | 'blocked'

const CELL_LABEL: Record<CellState, string> = {
  done: '已完成',
  running: '生成中',
  failed: '失败',
  todo: '待生成',
  blocked: '等 ComfyUI',
}

export interface CanvasViewProps {
  seriesDraft: SeriesDraft
  draft: ScriptDraft
  /** 本集在这部剧里是第几集，以及这部剧一共几集。 */
  episodeIdx: number | null
  episodeCount: number
  /** 正在跑别的东西时整块禁用，跟表单模式共用同一把锁。 */
  locked: boolean
  genBusy: boolean
  /** 剧本这条路跟生成引擎无关，两种模式共用同一个实现。 */
  onGenerateScript(): void
  onOpenMedia(url: string, kind: 'image' | 'video'): void
}

export function CanvasView({
  seriesDraft, draft, episodeIdx, episodeCount, locked, genBusy,
  onGenerateScript, onOpenMedia,
}: CanvasViewProps) {
  const shots = draft.shots
  const n = shots.length

  /**
   * 分镜图那一格的状态。
   *
   * 有图就是完成——**以产物为准，不以 status 字段为准**。两者不一致时
   * （比如上一次跑到一半被打断）应当相信看得见的那个，否则用户对着一张
   * 明明在的图，被告知「待生成」。
   */
  const frameState = (s: typeof shots[number]): CellState => {
    if (s.imageUrl) return 'done'
    if (s.status === 'failed') return 'failed'
    return 'blocked'
  }
  const clipState = (s: typeof shots[number]): CellState => {
    if (s.videoUrl) return 'done'
    if (s.status === 'failed') return 'failed'
    return 'blocked'
  }

  const doneFrames = shots.filter((s) => s.imageUrl).length
  const doneClips = shots.slice(0, Math.max(0, n - 1)).filter((s) => s.videoUrl).length

  return (
    <div className="cs-film">
      {/* ── 头：这一集是什么 ───────────────────────────────────────── */}
      <div className="cs-film-head">
        <div className="cs-film-title">
          {seriesDraft.title || '未命名剧'}
          {episodeIdx !== null && <span className="cs-film-ep">第 {episodeIdx} 集</span>}
        </div>
        <div className="cs-film-stat">
          {n > 0
            ? `${n} 镜 · ${Math.max(0, n - 1)} 段 · 图 ${doneFrames}/${n} · 片 ${doneClips}/${Math.max(0, n - 1)}`
            : `${episodeCount} 集 · 本集还没有分镜`}
        </div>
      </div>

      {/* ── 班底泳道：定妆图全剧共用，所以横在最上面，不属于任何一列 ── */}
      <div className="cs-film-cast">
        <span className="cs-film-lane-name">班底</span>
        {seriesDraft.cast.length === 0
          ? <span className="cs-film-empty-inline">还没有角色 —— 先生成剧设定</span>
          : seriesDraft.cast.map((c) => (
            <div key={c.name} className="cs-film-chip" title={c.appearance}>
              {c.refUrl
                ? <img src={c.refUrl} alt={c.name} onClick={() => onOpenMedia(c.refUrl!, 'image')} />
                : <span className="cs-film-chip-blank">?</span>}
              <span className="cs-film-chip-name">{c.name}</span>
            </div>
          ))}
      </div>

      {/* ── 网格本体 ─────────────────────────────────────────────── */}
      {n === 0 ? (
        <div className="cs-film-blank">
          <b>这一集还没有分镜</b>
          <p>
            先在上面写一句「这一集想演什么」，生成本集剧本。
            剧本落下来之后，这里会横着摆出每一镜。
          </p>
          <Button variant="primary" disabled={locked || genBusy} onClick={onGenerateScript}>
            {genBusy ? '生成中…' : '生成本集剧本'}
          </Button>
        </div>
      ) : (
        <div className="cs-film-scroll">
          <div className="cs-film-grid" style={{ ['--cs-film-cols' as any]: n }}>
            {/* 列号 */}
            <span className="cs-film-lane-name">镜号</span>
            {shots.map((_, i) => (
              <div key={`h${i}`} className="cs-film-colhead">{i + 1}</div>
            ))}

            {/* 分镜图 */}
            <span className="cs-film-lane-name">分镜图</span>
            {shots.map((s, i) => (
              <Cell
                key={`f${i}`}
                state={frameState(s)}
                url={s.imageUrl ?? null}
                kind="image"
                caption={s.characters.join('、') || '空镜'}
                onOpen={onOpenMedia}
              />
            ))}

            {/* 视频段：N 镜出 N-1 段，末列那一格**不画**——
                规则在网格上是自明的，不需要一句说明文字。 */}
            <span className="cs-film-lane-name">视频段</span>
            {shots.map((s, i) => (
              i === n - 1
                ? <div key={`c${i}`} className="cs-film-cell cs-film-cell-none" aria-hidden="true" />
                : <Cell
                    key={`c${i}`}
                    state={clipState(s)}
                    url={s.videoUrl ?? null}
                    kind="video"
                    caption={`${s.duration}s`}
                    onOpen={onOpenMedia}
                  />
            ))}

            {/* 台词 */}
            <span className="cs-film-lane-name">台词</span>
            {shots.map((s, i) => (
              <div key={`s${i}`} className="cs-film-sub" title={s.subtitleText}>
                {s.subtitleText || <span className="cs-film-dim">—</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── 底：诚实说明现在到哪一步了 ─────────────────────────────── */}
      <div className="cs-film-foot">
        <span className="cs-film-note">
          剧设定与剧本已经能用（走 DeepSeek，跟生成引擎无关）。
          <b> 出图与出视频还没接</b> —— 画布这条线跑在 ComfyUI 上，
          网关的 <code>/comfy</code> 路由和三份工作流（定妆图 / 分镜图 / 视频段）还没建。
        </span>
        <span className="cs-film-grow" />
        <Button variant="ghost" disabled title="ComfyUI 执行链路还没建">生成整集</Button>
      </div>
    </div>
  )
}

/** 一个产物格子。有产物就画产物，没有就画状态。 */
function Cell({ state, url, kind, caption, onOpen }: {
  state: CellState
  url: string | null
  kind: 'image' | 'video'
  caption: string
  onOpen(url: string, kind: 'image' | 'video'): void
}) {
  return (
    <div className="cs-film-cell" data-state={state}>
      <div className="cs-film-thumb" onClick={() => { if (url) onOpen(url, kind) }} data-clickable={Boolean(url)}>
        {url
          ? (kind === 'image'
              ? <img src={url} alt={caption} />
              : <video src={url} muted playsInline preload="metadata" />)
          : <span className="cs-film-state">{CELL_LABEL[state]}</span>}
      </div>
      <span className="cs-film-cap" title={caption}>{caption}</span>
    </div>
  )
}
