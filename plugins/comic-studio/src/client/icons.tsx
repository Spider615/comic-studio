/**
 * 工场自己的图形：对话气泡、场记板，以及梦序的品牌标。
 *
 * shell 的 `@deepseek-ai/dsh-client-ui-primitives` 已经提供了一整套 ic_ds_*
 * 图标（播放/暂停/停止/删除/复制/加号/刷新…），能用官方的一律用官方的——
 * 这里只补它没有的：模式切换需要一对语义对立的图形（"对话" vs "短剧"），
 * 官方图标集里没有场记板。这两个都用 currentColor 填充，跟随主题；
 * GlyphMengxu 是品牌标，按品牌规范固定颜色，不跟随主题（见函数上的说明）。
 */
import * as React from 'react'

export interface GlyphProps { size?: number; className?: string }

/** 对话气泡（模式切换左半边）。 */
export function GlyphChat({ size = 15, className }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 2.4c3.2 0 5.6 2 5.6 4.7 0 2.7-2.4 4.7-5.6 4.7-.53 0-1.05-.05-1.53-.15l-2.4 1.3a.4.4 0 0 1-.59-.42l.33-1.86C2.99 9.85 2.4 8.6 2.4 7.1 2.4 4.4 4.8 2.4 8 2.4Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * 场记板（模式切换右半边 + 工场品牌标 / 空态大图）。
 *
 * 画法：上方一条独立的拍板条 + 下方机身，拍板条内三道斜杠。早先把拍板条
 * 画成一条斜置的封口线，缩到 15px 时整体只剩一个圆角方块——跟"文件夹"
 * 撞形。拆成上下两个矩形后，即使在 13px 也还认得出是场记板。
 */
export function GlyphClapper({ size = 15, className }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <rect x="1.6" y="6.1" width="12.8" height="7.6" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <rect x="1.6" y="2.6" width="12.8" height="3.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <path d="m5.6 2.6-1.6 3.5M9.9 2.6 8.3 6.1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

/**
 * 眼睛：图片"可以点开看大图"的悬浮提示。
 *
 * primitives 的 ic_ds_* 里没有眼睛（最接近的 IconInspectOutline12 是放大镜，
 * 语义偏"检查"而不是"预览"），所以自己画一个。线宽给到 1.4——它经常压在
 * 半透明黑底上，太细会糊。
 */
export function GlyphEye({ size = 16, className }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M1.6 8s2.5-4.2 6.4-4.2S14.4 8 14.4 8s-2.5 4.2-6.4 4.2S1.6 8 1.6 8Z"
        stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="1.9" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

/**
 * 梦序品牌标（工场顶栏的品牌位）。
 *
 * 母版是 plugins/mengxu-brand/assets/mengxu-logo.svg，规范见
 * docs/superpowers/specs/2026-08-22-mengxu-logo-design.md：180 画板、线宽 22、
 * 圆头圆角，图形四周留一倍线宽的安全区后裁成正方形 viewBox。
 *
 * 颜色写死柔钴蓝而不是 currentColor：规范里小于 64px 一律用纯色 #5E79D4，
 * 且明确禁止以纯黑作为品牌主色——跟随文字色会让它在浅色主题下变成黑标。
 * 外壳侧边栏那个标（dsh-mengxu-brand 插件）用的是同一条路径和同一个颜色，
 * 两处要一起改。
 */
export function GlyphMengxu({ size = 24, className }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="10 11 160 160" fill="none" className={className} aria-hidden="true">
      <path
        d="M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79"
        stroke="#5E79D4"
        strokeWidth="22"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
