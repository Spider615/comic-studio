/**
 * 短剧工场的「模式开关」——一个模块级 observable，并持久化到 localStorage。
 *
 * 为什么不用 DSH 的 store：模式切换按钮（会话头右上角 / 悬浮兜底 / 工场顶栏
 * 共三处注册）和工场面板是彼此独立的 slot 注册，但同处一个客户端 bundle，
 * 模块级单例是它们之间最短、最不易错的通路。用 useSyncExternalStore 订阅，
 * 避免手写 forceUpdate。
 *
 * 为什么要持久化：不持久化的话，任何一次页面刷新都会把用户弹回对话页——
 * 而刷新是很常见的操作（改了插件要重载、或只是习惯性 F5）。
 */

const KEY = 'dsh-comic-studio.open'

function load(): boolean {
  try { return window.localStorage.getItem(KEY) === '1' } catch { return false }
}

function persist(v: boolean): void {
  try { window.localStorage.setItem(KEY, v ? '1' : '0') } catch { /* 隐私模式等写不进，忽略 */ }
}

let open = load()
const listeners = new Set<() => void>()

function set(v: boolean): void {
  if (open === v) return
  open = v
  persist(v)
  for (const l of listeners) l()
}

export const studioMode = {
  isOpen: (): boolean => open,
  set,
  toggle: (): void => set(!open),
  open: (): void => set(true),
  close: (): void => set(false),
  subscribe: (l: () => void): (() => void) => {
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
}
