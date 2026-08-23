// dsh-comic-studio 客户端插件入口。
//
// 本 bundle 由 __ModuleLoader__ 以 factory(require) 执行，需导出 cordis 插件
// 契约（name/inject/apply）供客户端 Loader 装载。React、react/jsx-runtime 与
// `@deepseek-ai/*` 都由 shell 提供（esbuild external）：前两个是 platform
// module，`@deepseek-ai/dsh-client-ui-primitives` 同样在 PLATFORM_MODULES 里
// 静态注册，所以官方的 Button/Menu/Modal/Tooltip/图标可以直接 require，样式
// 也跟 shell 完全一致——这是整套 UI 能"看起来是同一个产品"的前提。
//
// ── 三个注册点 ────────────────────────────────────────────────────────
// 1. conversation.session.header.utilities（order 100，"Session log" 右边）
//    → 排版内的模式切换。会话头在空白会话上整条隐藏，所以它不是永远在。
// 2. shell.overlay / comic-studio-switch
//    → 悬浮兜底的模式切换：只在 (1) 没挂载时出现（见 switchDock 的让位协议），
//      这样首页 / 新会话页也有切换入口，且不会跟 Session log 抢像素。
// 3. shell.overlay / comic-studio
//    → 整页工作台。
//
// ── 为什么工场挂 shell.overlay ────────────────────────────────────────
// 短剧工场是**与对话平级的独立模式**，不是某个会话内部的一个 tab。
// DSH 顶层只有四个 slot（见 dsh-client-ui-layout 的 SlotMap 契约）：
//   sidebar / conversation / details  → 全是 kind:'single' 且已被占据，
//                                        注册进去等于**整个替换**掉那一列
//   shell.overlay                     → kind:'list', scope:'root'，
//                                        契约原文：「Deliberately generic and
//                                        unowned by any feature … the additive
//                                        seat for a frame-wide surface of your own」
// 所以工场挂 shell.overlay：根作用域（不跟会话走）、叠加式（不破坏既有 UI）、
// 覆盖整个窗口。
//
// 早期版本错挂在 conversation.view（scope:'session' 的会话内 tab），后果是
// 它跟着会话走、且没有跨会话的切换手段——侧边栏按钮只好做成纯装饰，点击无反应。
//
// 注意 shell.overlay 这一层默认是 click-through 的（「entries opt back into
// pointer events」），所以打开时必须显式把 pointerEvents 打开，关闭时整个不渲染。
import * as React from 'react'
import { StudioView, type StudioApi } from './StudioView.js'
import { makeStudioApi } from './remoteClient.js'
import { ModeSwitch, useStudioOpen } from './ModeSwitch.js'
import { switchDock } from './switchDock.js'
import { installStyles } from './styles.js'
import { installHeroBoot } from './heroBoot.js'

export const name = 'dsh-comic-studio'

export const inject = ['slots', 'connection']

export function apply(ctx: any): void {
  console.log('[comic-studio client] loaded')

  // 样式表随插件生命周期挂载/卸载（HMR 重载时旧表会被撤掉，不会层层堆积）。
  ctx.effect(() => installStyles())

  // ⓪ 按住首屏那一下「选择工作区」。必须在这里同步打标记——它要抢在官方
  //    hero 首帧之前，插槽组件那条路来不及（见 heroBoot.ts）。
  ctx.effect(() => installHeroBoot(ctx))

  // ① 排版内的模式切换：会话头右上角，跟 Session log 并排（order 更大 = 更靠右）。
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities',
    id: 'comic-studio-mode',
    order: 100,
  }, function HeaderModeSwitch() {
    // 挂载即占位，卸载即让位——悬浮兜底据此决定自己出不出现。
    React.useEffect(() => {
      switchDock.acquire()
      return () => switchDock.release()
    }, [])
    return <ModeSwitch />
  }))

  // ② 悬浮兜底的模式切换：首页 / 空白会话（会话头隐藏）时的右上角入口。
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'comic-studio-switch',
    order: 10,
  }, function FloatingModeSwitch() {
    const open = useStudioOpen()
    const vacant = React.useSyncExternalStore(switchDock.subscribe, switchDock.isVacant, () => true)
    // 工场自己的顶栏已经有一个切换器了，别叠第二个。
    if (open || !vacant) return null
    return <ModeSwitch floating />
  }))

  // ③ 整页工作台：覆盖全窗口，与对话模式互斥显示。
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'comic-studio',
    order: 20,
  }, function StudioOverlay() {
    const open = useStudioOpen()
    // api 必须 memo：它是 StudioView 里每个 useCallback 的依赖，
    // 每次渲染新建一个对象会让「加载项目列表」的 effect 反复重跑。
    const api: StudioApi = React.useMemo(() => makeStudioApi(ctx), [])
    if (!open) return null
    return <StudioView api={api} />
  }))
}
