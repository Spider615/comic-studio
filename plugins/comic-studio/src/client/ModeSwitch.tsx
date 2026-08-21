/**
 * 模式切换：对话 ⟷ 短剧工场。
 *
 * 形态是分段控件（segmented control）而不是单个 toggle 按钮——两个模式都
 * 常驻可见、当前态一眼可辨，比"一个会变字的按钮"少一次心智转换。选中段
 * 用 shell 的 button-floating-fill + lv1 阴影做浮起的滑块，未选中段是纯
 * 文字，整体坐在 bg-module-platform 的轨道里。
 */
import * as React from 'react'
import { GlyphChat, GlyphClapper } from './icons.js'
import { studioMode } from './studioMode.js'

/** 订阅模式开关。 */
export function useStudioOpen(): boolean {
  return React.useSyncExternalStore(studioMode.subscribe, studioMode.isOpen, () => false)
}

/**
 * @param floating - 悬浮兜底形态（absolute 定位到窗口右上角，多一圈描边和阴影）。
 */
export function ModeSwitch({ floating = false }: { floating?: boolean }) {
  const open = useStudioOpen()
  return (
    <div
      className={floating ? 'cs-seg cs-seg-float' : 'cs-seg'}
      role="group"
      aria-label="工作模式"
    >
      <button
        type="button"
        className="cs-seg-btn"
        data-on={!open}
        aria-pressed={!open}
        title={open ? '回到 DeepSeek 对话' : '当前：对话模式'}
        onClick={() => studioMode.close()}
      >
        <GlyphChat />
        对话
      </button>
      <button
        type="button"
        className="cs-seg-btn"
        data-on={open}
        aria-pressed={open}
        title={open ? '当前：短剧工场' : '打开短剧工场'}
        onClick={() => studioMode.open()}
      >
        <GlyphClapper />
        短剧工场
      </button>
    </div>
  )
}
