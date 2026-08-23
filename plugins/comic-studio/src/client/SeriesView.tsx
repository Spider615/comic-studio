/**
 * 中栏（项目页）：一部剧的设定 + 分集列表。
 *
 * 这一页是「一个项目里有很多集」这件事在界面上的落点：剧名、全剧主线、
 * 统一风格词、角色班底都在这里定一次，各集共用；下面是分集列表，点进去
 * 才是写某一集的分镜。v1 没有这一层，剧的身份被塞在第 1 集里，于是第 2 集
 * 天然是另一部剧。
 */
import * as React from 'react'
import {
  Button,
  Tooltip,
  IconPlusOutline16,
  IconTrashOutline16,
  IconChevronRightOutline14,
  IconLoadingOutline16,
  IconWarningOutline16,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, Field } from './ui.js'
import { GlyphEye } from './icons.js'
import { Skeleton, Spinner, Img } from './Loading.js'
import type { SeriesDraft } from './seriesDraft.js'
import { autopilotPausedWhere, stageLabel, type AutopilotState } from './autopilotState.js'

export interface EpisodeSummary {
  id: string
  idx: number
  title: string
  logline: string
  status: string
  shotCount: number
  imageReady: number
  /** 已经出过成片。 */
  hasFilm: boolean
}

export interface SeriesViewProps {
  draft: SeriesDraft
  /**
   * 班底的**生成态**（定妆图出没出、失败原因），按角色名索引。
   *
   * 不从 draft 里读：草稿只在播种时更新，定妆图失败后 series 刷新了、草稿还是旧的，
   * 卡片就一直不显示错误——跟分镜那边 liveById 是同一个坑。
   */
  castLive: Map<string, { status?: string; error?: string | null; refUrl?: string | null }>
  episodes: EpisodeSummary[]
  disabled: boolean
  onOpenEpisode(episodeId: string): void
  onAddEpisode(): void
  requestRemoveEpisode(episode: EpisodeSummary): void
  requestRemoveCastMember(index: number): void
  requestRemoveSeries(): void
  /** 点定妆图看大图。 */
  onViewPortrait(name: string, src: string): void
  /** 一条龙进度；用来给分集列表逐行标出"写作中 / 出片中 / 已出片 / 失败"。 */
  auto: AutopilotState | null
  /** 正在立项（写剧名、主线、班底），几十秒起。 */
  generating: boolean
  /** 正在新增一集。 */
  addBusy: boolean
}

export function SeriesView({
  draft, castLive, episodes, disabled, onOpenEpisode, onAddEpisode,
  requestRemoveEpisode, requestRemoveCastMember, requestRemoveSeries, auto, onViewPortrait,
  generating, addBusy,
}: SeriesViewProps) {
  const autoRunning = auto !== null && auto.status === 'running'
  const byIdx = new Map((auto?.episodes ?? []).map((r) => [r.idx, r]))
  return (
    <>
      <Card title="剧设定" note="这一部剧共用这一份设定，每一集都按它来写">
        <div className="cs-grid2">
          <Field label="剧名">
            <input className="cs-in" value={draft.title} disabled={disabled}
              onChange={(e) => draft.setTitle(e.target.value)} placeholder="这部剧叫什么" />
          </Field>
          <Field label="统一风格词（拼在每张分镜图提示词最前面）">
            <input className="cs-in" value={draft.stylePrefix} disabled={disabled}
              onChange={(e) => draft.setStylePrefix(e.target.value)} placeholder="电影剧照写实质感，数字CG电影光影，竖构图 9:16" />
          </Field>
          <Field label="全剧主线（人物关系、核心矛盾、往下能怎么走）" wide>
            <textarea className="cs-in" rows={3} value={draft.synopsis} disabled={disabled}
              onChange={(e) => draft.setSynopsis(e.target.value)}
              placeholder="写完这一段，后面每一集都会顺着它往下编" />
          </Field>
        </div>
      </Card>

      <Card
        title="角色班底"
        note={draft.cast.length > 0 ? `${draft.cast.length} 位 · 定妆图全剧共用` : undefined}
        actions={
          <Button size="sm" variant="ghost" disabled={disabled} icon={<IconPlusOutline16 size={14} />} onClick={() => draft.addMember()}>
            加一位
          </Button>
        }
      >
        {/* 立项要几十秒，这段时间里这张卡如果一直写着「还没有班底」，看着
            就是"点了没反应"。骨架屏在这里的作用不是好看，是把"正在往这里填
            东西"这件事说出来。 */}
        {draft.cast.length === 0 && (
          generating
            ? <Skeleton shape="row" rows={3} label="正在生成角色班底" />
            : <div className="cs-card-note">还没有班底。在上面写一句话梗概生成剧设定，或手动加一位。</div>
        )}
        {draft.cast.map((c, i) => {
          const live = castLive.get(c.name)
          const hasFace = c.refUrl != null && c.refUrl !== ''
          // 「失败」只在**没出图**时才算数：出过图的角色带着旧错误不该显示成红的。
          const failed = !hasFace && live?.status === 'failed'
          return (
          <React.Fragment key={c.id ?? `new-${i}`}>
          <div className="cs-char">
            {c.refUrl != null && c.refUrl !== '' ? (
              <button type="button" className="cs-char-face cs-char-face-btn" title={`看${c.name}的定妆图`}
                onClick={() => onViewPortrait(c.name, c.refUrl!)}>
                {/* 链接失效时退回名字首字，而不是露一个破图图标——首字兜底
                    这套本来就有（下面那个分支），只是从没在失败时用上。 */}
                <Img src={c.refUrl} alt={c.name}
                  fallback={<span className="cs-char-face">{c.name.slice(0, 1) || '?'}</span>} />
                <span className="cs-eye"><GlyphEye size={14} /></span>
              </button>
            ) : (
              <span className="cs-char-face">{c.name.slice(0, 1) || '?'}</span>
            )}
            <input className="cs-in cs-char-name" value={c.name} disabled={disabled}
              onChange={(e) => draft.renameMember(i, e.target.value)} placeholder="角色名" />
            <input className="cs-in cs-char-look" value={c.appearance} disabled={disabled}
              onChange={(e) => draft.setAppearance(i, e.target.value)} placeholder="外形描述：年龄、发型、服装、气质…" />
            <span className="cs-tag" data-tone={hasFace ? 'ok' : failed ? 'err' : undefined}>
              {hasFace ? '已定妆' : failed ? '定妆失败' : '待定妆'}
            </span>
            <Tooltip label="从班底移除" side="top">
              <button type="button" className="cs-iconbtn cs-btn-danger" disabled={disabled} aria-label="从班底移除"
                onClick={() => requestRemoveCastMember(i)}>
                <IconTrashOutline16 size={16} />
              </button>
            </Tooltip>
          </div>
          {/* 失败原因写全，别只挂在 title 上——用户要照着它改外貌描述。 */}
          {failed && (live?.error ?? '') !== '' && (
            <div className="cs-char-err">{live!.error}</div>
          )}
          </React.Fragment>
          )
        })}
        {draft.cast.length > 0 && (
          <div className="cs-card-note" style={{ marginTop: 8 }}>
            定妆图只出一次，所有剧集共用同一张——这是跨集人物长得一样的前提。
            改角色名或换外形后需要重新生成定妆图。
          </div>
        )}
      </Card>

      <Card
        title="剧集"
        note={episodes.length > 0 ? `共 ${episodes.length} 集` : undefined}
        actions={
          <Button size="sm" variant="outline" disabled={disabled || addBusy} onClick={onAddEpisode}
            icon={addBusy ? <Spinner size={14} /> : <IconPlusOutline16 size={14} />}>
            {addBusy ? '新增中' : '新增一集'}
          </Button>
        }
      >
        {auto !== null && (autoRunning || auto.status === 'paused' || auto.status === 'failed') && (
          <div className="cs-batchbar" data-tone={auto.status === 'failed' ? 'err' : auto.status === 'paused' ? 'warn' : 'run'}>
            {autoRunning ? (
              <>
                <IconLoadingOutline16 size={14} className="cs-spin" />
                {auto.phase === 'media'
                  ? `正在给第 ${auto.currentIdx} 集${stageLabel(auto.stage) ?? '出片'}…（${auto.mediaDone}/${auto.mediaTotal} 集）出片一集十几分钟起`
                  : `正在写第 ${auto.currentIdx} 集…（${auto.scriptDone}/${auto.scriptTotal} 集）每集约 1~2 分钟`}
                ，可在底栏暂停或停止
              </>
            ) : auto.status === 'paused' ? (
              <>
                <IconWarningOutline16 size={14} />
                {autopilotPausedWhere(auto)}。已完成的都保留，点底栏「继续」接着跑。
              </>
            ) : (
              <>
                <IconWarningOutline16 size={14} />
                {auto.error ?? '一条龙失败'}
              </>
            )}
          </div>
        )}
        {episodes.length === 0 ? (
          (generating || addBusy)
            ? <Skeleton shape="row" rows={2} label={addBusy ? '正在新增剧集' : '正在生成剧集'} />
            : <div className="cs-card-note">还没有剧集。</div>
        ) : (
          <div className="cs-eplist">
            {episodes.map((e) => (
              <div className="cs-eprow" key={e.id}>
                <button type="button" className="cs-eprow-main" onClick={() => onOpenEpisode(e.id)}>
                  <span className="cs-eprow-idx">第 {e.idx} 集</span>
                  <span className="cs-eprow-body">
                    <span className="cs-eprow-title">{e.title || `第${e.idx}集`}</span>
                    <span className="cs-eprow-log">{e.logline || '还没写这一集'}</span>
                  </span>
                  <span className="cs-eprow-meta">
                    <EpisodeTag episode={e} state={byIdx.get(e.idx) ?? null}
                      live={autoRunning && auto?.currentIdx === e.idx ? (auto?.phase ?? null) : null}
                      stage={auto?.stage ?? null} />
                  </span>
                  <IconChevronRightOutline14 size={14} />
                </button>
                <Tooltip label="删除这一集" side="top">
                  <button type="button" className="cs-iconbtn cs-btn-danger" disabled={disabled} aria-label="删除这一集"
                    onClick={() => requestRemoveEpisode(e)}>
                    <IconTrashOutline16 size={16} />
                  </button>
                </Tooltip>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 危险区：删整部剧原本只藏在侧边栏 hover 才出现的 ⋯ 菜单里，找不到。
          放一张明写出来的卡片，是这类不可逆操作的常规位置。 */}
      <Card title="危险区">
        <div className="cs-danger">
          <div className="cs-danger-body">
            <div className="cs-danger-title">删除整部剧</div>
            <div className="cs-card-note">
              「{draft.title || '这部剧'}」的全部剧集、班底、分镜与已生成的素材记录都会一并删除，无法恢复。
            </div>
          </div>
          <Button variant="outline" className="cs-btn-danger" disabled={disabled}
            icon={<IconTrashOutline16 size={16} />} onClick={requestRemoveSeries}>
            删除整部剧
          </Button>
        </div>
      </Card>
    </>
  )
}

/**
 * 分集行右侧那枚状态标签。
 *
 * 优先级从"此刻正在发生"往回退：正在跑 → 这一趟挂了 → 已经出片 → 还没写 →
 * 出图进度。一条龙跑起来之后，用户盯的就是这一列在一行行往前走。
 */
function EpisodeTag({ episode, state, live, stage }: {
  episode: EpisodeSummary
  state: { script: string; media: string; note: string | null } | null
  /** 一条龙此刻正在这一集上做什么；不是这一集就是 null。 */
  live: 'script' | 'media' | null
  stage: string | null
}) {
  if (live === 'script') {
    return <span className="cs-tag" data-tone="run"><IconLoadingOutline16 size={12} className="cs-spin" />写作中</span>
  }
  if (live === 'media') {
    return <span className="cs-tag" data-tone="run"><IconLoadingOutline16 size={12} className="cs-spin" />{stageLabel(stage) ?? '出片'}中</span>
  }
  if (state?.script === 'failed') {
    return <span className="cs-tag" data-tone="err" title={state.note ?? ''}>写作失败</span>
  }
  if (state?.media === 'failed') {
    return <span className="cs-tag" data-tone="err" title={state.note ?? ''}>出片失败</span>
  }
  if (episode.hasFilm) return <span className="cs-tag" data-tone="ok">已出片</span>
  if (episode.shotCount === 0) return <span className="cs-tag">未开写</span>
  return (
    <span className="cs-tag" data-tone={episode.imageReady >= episode.shotCount ? 'ok' : undefined}>
      {episode.imageReady}/{episode.shotCount} 镜出图
    </span>
  )
}
