/**
 * 首屏那一下「选择工作区」的遮罩。
 *
 * ── 问题 ────────────────────────────────────────────────────────────────
 * 页面打开时，官方 hero 会先画出「选择工作区」和一个禁用的输入框
 * （placeholder「选择一个工作区开始」），零点几秒后自己变成正确的工作区名、
 * 输入框自己可用。那一下不是「等你操作」，是「等数据」——但它长得**完全像**
 * 在等你操作。这是它唯一的毛病：一个只会自己好的加载态，被画成了一个需要
 * 用户动手的空态。用户于是去找那个按钮，而按钮在他找到之前就消失了。
 *
 * ── 官方为什么这么画 ────────────────────────────────────────────────────
 * `dsh-client-ui-conversation` 的 ConversationRoot 里就这两行：
 *
 *     chipTitle = pendingWorkspace?.title
 *       ?? (sessionId === undefined ? undefined : sessionWorkspace?.title ?? …)
 *     inert = sessionId === undefined || (hero && chipTitle === undefined)
 *
 * `sessionId` 来自 `sessions.list` 的 `current`，而 current 要等
 * `WorkspaceRuntime.startInitialSelection()` 跑完才有值；它自己又要等
 * workspace 与 session 两份 baseline 都从宿主拉回来（`baselinesReady`）。
 * 所以 React 的第一帧必然落在「还没有会话」上——占位是那一刻的默认形态，
 * 不是错误状态。
 *
 * 这跟 chat-workspace.ts 是两件事，别混：那边保证服务端**有**工作区可选
 * （没有的话这里会永久停在占位态，那才是真要用户动手）；这边管的是
 * 「数据还没到的这零点几秒画什么」。两个都需要。
 *
 * ── 为什么是 CSS 开关，不是插槽组件 ────────────────────────────────────
 * 占位比我们的组件先上屏。插件 bundle 的 apply 跑在 UI 首次渲染之前
 * （本机实测：apply 1447ms，hero 首帧 1480ms），所以标记在 apply 里**同步**
 * 打上、用 CSS 按住那两处来得及；插槽组件要等 React 挂载，来不及——那会变成
 * 「先看到占位，再被盖住，再露出正确的」，比不改还差。
 *
 * 类名用 `[class*="…"]` 子串匹配：那些是 CSS module 的哈希
 * （`wSkVaW_heroWorkspaceRow`），但哈希里保留了源码类名，子串比写死整串稳
 * ——跟 mengxu-brand 接管首屏标题时是同一个取舍。
 *
 * ── 三秒兜底 ────────────────────────────────────────────────────────────
 * 遮罩必须有「我放弃」的出口，否则它会把两种**真实**情况也一起按住：
 *   · baseline 拉不回来（断网、宿主没起来）——用户该看见那个按钮；
 *   · 用户主动清空了当前会话。官方注释写得很清楚：「Later explicit clears
 *     stay cleared instead of retriggering this startup policy」——那种情况
 *     current 会一直是 undefined，而这时「选择工作区」是实话。
 * 超时就把官方原样露出来。宁可闪一下，也不要把唯一的出口焊死。
 *
 * 撤掉之后不再挂回去：只按住开机那一次。
 */

/** 遮罩打开时挂在 <html> 上的标记；样式表按它生效（见 styles.ts）。 */
const FLAG = 'data-cs-hero-boot'

/**
 * 兜底时限。参照实测：本机热实例这个窗口是 85ms，每请求 +300ms 的慢网是
 * 343ms。3 秒不是「慢」，是「不对劲」，该把控制权交还给用户。
 */
const GIVE_UP_MS = 3000

/**
 * 打开遮罩，并在会话就位、或三秒兜底到点时撤掉。
 *
 * @param ctx - 客户端插件根 ctx。
 * @returns 卸载器（HMR 重载时保证标记不会留在 DOM 上）。
 */
export function installHeroBoot(ctx: any): () => void {
  if (typeof document === 'undefined') return () => {}

  const root = document.documentElement
  root.setAttribute(FLAG, '')

  let lifted = false
  const lift = () => {
    if (lifted) return
    lifted = true
    root.removeAttribute(FLAG)
  }

  const timer = setTimeout(lift, GIVE_UP_MS)

  // `sessions` 是 dsh-client-runtime 的核心服务，正常一定在。用局部 inject
  // 而不是加进插件的 inject 清单：不想让一个纯视觉的补丁有能力把整个工场
  // 拖着不加载——真拿不到这个服务时，兜底会照常撤掉遮罩。
  const fork = ctx.inject(['sessions'], (scope: any) => {
    const settle = () => {
      if (scope.sessions.list.getSnapshot().current === undefined) return
      lift()
    }
    // subscribe 只报变化，所以订阅完要自己先读一次——会话有可能在我们挂上
    // 之前就已经就位了（本机热实例就常常如此）。
    scope.effect(() => scope.sessions.list.subscribe(settle), 'comic-studio: heroBoot')
    settle()
  })

  return () => {
    clearTimeout(timer)
    fork?.dispose?.()
    lift()
  }
}
