/**
 * 媒体查看器：图和视频共用的一个大图弹窗。
 *
 * 为什么做成"一组 + 下标"而不是"一张"：分镜缩略图小到 18×32，点开只看一张
 * 还得关掉再点下一张。传一整组进来，左右键就能连着翻，顺带把"这是第几张"
 * 也说清楚了。
 *
 * 状态提到 StudioView，是因为中栏（分镜卡片）和右栏（分镜画面 / 视频段 /
 * 交付物）都要能打开它——放在任一侧都会变成兄弟组件之间传状态。
 */
import * as React from 'react'
import { Modal, IconChevronLeftOutline14, IconChevronRightOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import { Spinner, type AsyncState } from './Loading.js'

export interface ViewerItem {
  kind: 'image' | 'video'
  src: string
  /** 弹窗标题，如「镜 3」「第 2 段（镜2 → 镜3）」。 */
  title: string
  /** 标题下的一行说明，通常是这一镜的台词。 */
  caption?: string
}

export interface ViewerRequest {
  items: ViewerItem[]
  index: number
}

export function MediaViewer({ request, onClose, onIndex }: {
  request: ViewerRequest | null
  onClose(): void
  onIndex(next: number): void
}) {
  const total = request?.items.length ?? 0
  const index = request?.index ?? 0
  const item = request?.items[index]

  // 大图/成片是原图原片，不是刚才点的那张缩略图。慢网或本机 media 路由取
  // 文件时，弹窗里原来是一片空——没有转圈，也没有"取不到"，只有一个塌下去
  // 的框。这一位就是把那段时间说出来。
  const [media, setMedia] = React.useState<AsyncState>('loading')
  React.useEffect(() => { setMedia('loading') }, [item?.src])

  // 左右键翻页。Modal 自己处理 Esc，这里只管方向键。
  React.useEffect(() => {
    if (request === null || total <= 1) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); onIndex((index - 1 + total) % total) }
      if (e.key === 'ArrowRight') { e.preventDefault(); onIndex((index + 1) % total) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [request, index, total, onIndex])

  if (request === null || item === undefined) return null

  return (
    <Modal
      open
      onClose={onClose}
      title={item.title}
      closeLabel="关闭"
      className="cs-viewer-dialog"
      footer={total > 1 ? (
        <div className="cs-viewer-nav">
          <button type="button" className="cs-iconbtn" aria-label="上一张"
            onClick={() => onIndex((index - 1 + total) % total)}>
            <IconChevronLeftOutline14 size={16} />
          </button>
          <span className="cs-viewer-count">{index + 1} / {total}</span>
          <button type="button" className="cs-iconbtn" aria-label="下一张"
            onClick={() => onIndex((index + 1) % total)}>
            <IconChevronRightOutline14 size={16} />
          </button>
        </div>
      ) : undefined}
    >
      <div className="cs-viewer">
        <div className="cs-viewer-stage">
          {item.kind === 'video'
            // key 让换一段时重建 <video>，否则 src 变了还会接着放上一段
            ? <video key={item.src} src={item.src} controls autoPlay preload="metadata"
              onLoadedMetadata={() => setMedia('ready')} onError={() => setMedia('error')} />
            : <img key={item.src} src={item.src} alt={item.title}
              onLoad={() => setMedia('ready')} onError={() => setMedia('error')} />}
          {media !== 'ready' && (
            <div className="cs-viewer-busy" role="status">
              {media === 'loading'
                ? <><Spinner size={20} />{item.kind === 'video' ? '正在载入这一段…' : '正在载入大图…'}</>
                : <>{item.kind === 'video' ? '这一段取不到了' : '这张图取不到了'}</>}
            </div>
          )}
        </div>
        {item.caption !== undefined && item.caption !== '' && (
          <div className="cs-viewer-caption">{item.caption}</div>
        )}
      </div>
    </Modal>
  )
}
