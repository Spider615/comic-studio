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
import type { SeriesDraft } from './seriesDraft.js'
import type { SeriesWriteState } from './StudioView.js'

export interface EpisodeSummary {
  id: string
  idx: number
  title: string
  logline: string
  status: string
  shotCount: number
  imageReady: number
}

export interface SeriesViewProps {
  draft: SeriesDraft
  episodes: EpisodeSummary[]
  disabled: boolean
  onOpenEpisode(episodeId: string): void
  onAddEpisode(): void
  requestRemoveEpisode(episode: EpisodeSummary): void
  requestRemoveCastMember(index: number): void
  requestRemoveSeries(): void
  /** 点定妆图看大图。 */
  onViewPortrait(name: string, src: string): void
  /** 批量写作进度；用来给分集列表逐行标出"写作中 / 已写好 / 失败"。 */
  batch: SeriesWriteState | null
}

export function SeriesView({
  draft, episodes, disabled, onOpenEpisode, onAddEpisode,
  requestRemoveEpisode, requestRemoveCastMember, requestRemoveSeries, batch, onViewPortrait,
}: SeriesViewProps) {
  const batchRunning = batch !== null && batch.status === 'running'
  const byIdx = new Map((batch?.results ?? []).map((r) => [r.idx, r]))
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
        {draft.cast.length === 0 && (
          <div className="cs-card-note">还没有班底。在上面写一句话梗概生成剧设定，或手动加一位。</div>
        )}
        {draft.cast.map((c, i) => (
          <div className="cs-char" key={c.id ?? `new-${i}`}>
            {c.refUrl != null && c.refUrl !== '' ? (
              <button type="button" className="cs-char-face cs-char-face-btn" title={`看${c.name}的定妆图`}
                onClick={() => onViewPortrait(c.name, c.refUrl!)}>
                <img src={c.refUrl} alt={c.name} />
                <span className="cs-eye"><GlyphEye size={14} /></span>
              </button>
            ) : (
              <span className="cs-char-face">{c.name.slice(0, 1) || '?'}</span>
            )}
            <input className="cs-in cs-char-name" value={c.name} disabled={disabled}
              onChange={(e) => draft.renameMember(i, e.target.value)} placeholder="角色名" />
            <input className="cs-in cs-char-look" value={c.appearance} disabled={disabled}
              onChange={(e) => draft.setAppearance(i, e.target.value)} placeholder="外形描述：年龄、发型、服装、气质…" />
            <span className="cs-tag" data-tone={c.refUrl != null && c.refUrl !== '' ? 'ok' : undefined}>
              {c.refUrl != null && c.refUrl !== '' ? '已定妆' : '待定妆'}
            </span>
            <Tooltip label="从班底移除" side="top">
              <button type="button" className="cs-iconbtn cs-btn-danger" disabled={disabled} aria-label="从班底移除"
                onClick={() => requestRemoveCastMember(i)}>
                <IconTrashOutline16 size={16} />
              </button>
            </Tooltip>
          </div>
        ))}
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
          <Button size="sm" variant="outline" disabled={disabled} icon={<IconPlusOutline16 size={14} />} onClick={onAddEpisode}>
            新增一集
          </Button>
        }
      >
        {batch !== null && (batchRunning || batch.status === 'failed') && (
          <div className="cs-batchbar" data-tone={batch.status === 'failed' ? 'err' : 'run'}>
            {batchRunning ? (
              <>
                <IconLoadingOutline16 size={14} className="cs-spin" />
                正在写第 {batch.currentIdx} 集…（{batch.done}/{batch.total}）每集约 1~2 分钟，可在底栏停止
              </>
            ) : (
              <>
                <IconWarningOutline16 size={14} />
                {batch.error ?? '批量写作失败'}
              </>
            )}
          </div>
        )}
        {episodes.length === 0 ? (
          <div className="cs-card-note">还没有剧集。</div>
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
                    {batchRunning && batch?.currentIdx === e.idx
                      ? <span className="cs-tag" data-tone="run">
                        <IconLoadingOutline16 size={12} className="cs-spin" />写作中
                      </span>
                      : byIdx.get(e.idx)?.ok === false
                      ? <span className="cs-tag" data-tone="err" title={byIdx.get(e.idx)?.error ?? ''}>写作失败</span>
                      : e.shotCount === 0
                      ? <span className="cs-tag">未开写</span>
                      : <span className="cs-tag" data-tone={e.imageReady >= e.shotCount ? 'ok' : undefined}>
                        {e.imageReady}/{e.shotCount} 镜出图
                      </span>}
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
