/**
 * 模式切换按钮该"停"在哪里——两个注册点之间的让位协议。
 *
 * 用户要的是「右上角一个切换模式的按钮」。DSH 的右上角有两种形态：
 *
 *   1. 会话头右上角 `conversation.session.header.utilities`（"Session log"
 *      就坐在这里）。这是**排版内**的位置，跟 Session log 并排、随中栏宽度
 *      走，最贴原生。但它是 session 作用域，而且会话头在空白会话上会整条
 *      隐藏（ConversationSessionHeader 的 hideChrome），所以新会话页、无
 *      会话的首页统统看不到它。
 *   2. `shell.overlay` 里一个 absolute 定位的悬浮胶囊。全局可见，但会跟
 *      Session log 抢同一块像素。
 *
 * 两个都注册、彼此让位就能兼得：会话头里的那个挂载时占位（acquire），
 * 悬浮那个只在没人占位时才渲染。切换会话的瞬间会话头会先卸载再挂载，
 * 若直接按引用计数渲染，悬浮胶囊会闪一下——所以 release 走一个短延时，
 * 期间的重新 acquire 会取消它。
 */

/** 让位延时：跨过 React 卸载→挂载的那一帧，避免切会话时悬浮胶囊闪现。 */
const RELEASE_GRACE_MS = 160

let count = 0
let pending: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const l of listeners) l()
}

export const switchDock = {
  /** 排版内的切换按钮已挂载：悬浮兜底让位。 */
  acquire(): void {
    if (pending !== null) { clearTimeout(pending); pending = null }
    count += 1
    if (count === 1) emit()
  },
  /** 排版内的切换按钮已卸载：延时后交还给悬浮兜底。 */
  release(): void {
    count = Math.max(0, count - 1)
    if (count > 0) return
    if (pending !== null) clearTimeout(pending)
    pending = setTimeout(() => { pending = null; emit() }, RELEASE_GRACE_MS)
  },
  /** 悬浮兜底是否该出现（无人占位且没有正在等待的让位）。 */
  isVacant: (): boolean => count === 0 && pending === null,
  subscribe(l: () => void): () => void {
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
}
