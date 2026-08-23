/**
 * 加载态小件：转圈、骨架屏、会等图真到齐的 <img>。
 *
 * 为什么单独收成一个文件：在这之前「正在加载」这件事没有统一说法——中栏
 * 手写了两处 `<div className="cs-skeleton">`，左栏和右栏干脆什么都不画，
 * 于是同一个产品里，等网络时有的地方转圈、有的地方一片空白、有的地方直接
 * 撒谎说「还没有剧目」。三种形态里最糟的是最后一种：**空态和未加载长得
 * 一样**，用户会当真，然后去做补救动作（再建一部剧、以为数据丢了）。
 *
 * 所以这里定了三条规矩，全客户端共用：
 *   1. 数据没到 → 画骨架（<Skeleton>），不画空态文案；
 *   2. 数据到了且确实为空 → 才画空态文案；
 *   3. 数据没到但**已经知道要不到了** → 画错误 + 重试，不要退化成空态。
 * 状态因此是三态（loading / ready / error），不是一个布尔量——这是
 * `AsyncState` 存在的全部理由。
 *
 * 无障碍：骨架不是装饰，它是"正在加载"这句话的视觉形式，所以带 role=status
 * 与 aria-busy，读屏用户才拿得到同一条信息。图片走 <Img> 而不是裸 <img>，
 * 是因为淡入必须挂在 onLoad 上——挂在 CSS animation 上等于一挂载就播，慢网
 * 下先淡入一个空框、图到了再硬跳，反而更难看。
 */
import * as React from 'react'
import { IconLoadingOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'

/** 异步数据的三态。布尔量分不开「还在等」和「要不到」，那正是空态说谎的根因。 */
export type AsyncState = 'loading' | 'ready' | 'error'

/** 转圈。所有"正在忙"的按钮和标签都用它，别再各处手写 className="cs-spin"。 */
export function Spinner({ size = 16 }: { size?: number }) {
  return <IconLoadingOutline16 size={size} className="cs-spin" />
}

export type SkeletonShape = 'card' | 'rail' | 'row' | 'line' | 'cells'

/**
 * 一组灰条，形状由 shape 决定、条数由 rows 决定。
 *
 * 条数要贴近真实内容的常见长度：给 1 条会让整块地方在数据到达时猛地长高，
 * 骨架屏的意义（先把版占住）就没了。
 */
export function Skeleton({ shape, rows = 3, label = '加载中' }: {
  shape: SkeletonShape
  rows?: number
  label?: string
}) {
  return (
    <div className="cs-skel" data-shape={shape} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <i key={i} />)}
    </div>
  )
}

/**
 * 等图真的解码完再淡入；失败则交给 fallback，而不是把破图图标露给用户。
 *
 * 缓存命中时 onLoad 可能赶在 React 挂上监听之前就烧掉了，那会把图片永久
 * 钉在 opacity:0 上——所以挂载后还要用 ref 补查一次 `img.complete`。这是
 * 用 onLoad 做淡入时绕不过去的一步，不是多余的保险。
 */
export function Img({ src, alt, className, fallback, lazy, onError }: {
  src: string
  alt: string
  className?: string
  /** 加载失败时改画这个（比如角色名首字、一句"图没取到"）。 */
  fallback?: React.ReactNode
  /** 滚出视口才下载。长列表（右栏那一网格分镜）该开，首屏可见的别开。 */
  lazy?: boolean
  onError?: () => void
}) {
  const [state, setState] = React.useState<AsyncState>('loading')
  const ref = React.useRef<HTMLImageElement | null>(null)

  // 换 src 就是一张新图，状态得跟着回到 loading，否则上一张的 ready 会让
  // 新图在还没到的时候就以为自己好了。
  React.useEffect(() => { setState('loading') }, [src])

  React.useEffect(() => {
    const el = ref.current
    if (el === null) return
    if (el.complete) setState(el.naturalWidth > 0 ? 'ready' : 'error')
  }, [src])

  if (state === 'error' && fallback !== undefined) return <>{fallback}</>

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      className={className}
      loading={lazy === true ? 'lazy' : undefined}
      data-load={state}
      onLoad={() => setState('ready')}
      onError={() => { setState('error'); onError?.() }}
    />
  )
}

/**
 * 「加载失败 + 重试」。
 *
 * 单独做一个是因为失败最容易被顺手写成空态：catch 里弹一条几秒后自己消失
 * 的 toast，界面留在那儿显示「还没有…」——用户错过 toast 就再也不知道
 * 出过错，只看见一个空账号。有重试按钮，这条路才是闭合的。
 */
export function LoadError({ what, onRetry, retrying = false, className }: {
  what: string
  onRetry: () => void
  retrying?: boolean
  className?: string
}) {
  return (
    <div className={className ?? 'cs-rail-empty'} data-tone="err" role="alert">
      {what}加载失败
      <br />
      <button type="button" className="cs-rail-retry" disabled={retrying} onClick={onRetry}>
        {retrying ? <><Spinner size={12} /> 重试中</> : '重试'}
      </button>
    </div>
  )
}
