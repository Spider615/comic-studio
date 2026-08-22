// dsh-mengxu-account 的浏览器那半：侧边栏底部、「设置」旁边的账号入口。
//
// ── 装载协议 ────────────────────────────────────────────────────────────
// 跟 dsh-mengxu-brand 一样是手写的 lib/client.js，没有 src + esbuild：
// 客户端 bundle 的装载协议就是 `window.__ModuleLoader__.load({ id, factory })`，
// factory 内部是一段 CJS。id 必须等于 package.json 的 name。
//
// ── 账号信息从哪来 ──────────────────────────────────────────────────────
// **不是**从这个实例来的。邮箱刻意不下发到实例（理由见 index.js 和
// gateway/users.mjs 的 uidFor），所以这里是浏览器拿着同一个会话 cookie 直接
// 问网关的 `/auth/whoami`——那个请求在网关就被接下来了，压根到不了实例。
//
// ── 图标为什么是内联 SVG ────────────────────────────────────────────────
// 官方的 `@deepseek-ai/dsh-client-ui-primitives` 是 shell 的 platform module，
// 可以直接 require，但它那 70 枚图标里**没有**退出/登出这一枚（找过：exit /
// logout / signout / power / door / arrow 全部落空）。所以照 mengxu-brand 内联
// 主标路径的做法，自己画，按同样的 16px 画板、1.5 线宽、outline 风格。
//
// ── 颜色为什么全用 --dsw-alias-* ────────────────────────────────────────
// 那是官方的设计令牌，亮暗主题自动跟随，不用写两套。这里用的每一个都是侧边栏
// 自己的 CSS 里在用的（`--dsw-alias-label-primary` / `-secondary` /
// `-interactive-bg-hover` / `-border-l2` / `-button-elevated-fill`），所以不会
// 出现「我以为有这个令牌、其实拼错了、于是颜色悄悄退化成透明」。
window.__ModuleLoader__.load({
  id: 'dsh-mengxu-account',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const { jsx, jsxs } = require('react/jsx-runtime')
    const { useState, useEffect, useRef, useCallback } = React

    /** 服务端 tapIndex 注入的那几个地址。没有它就说明不在网关后面。 */
    const PATHS = window.__MENGXU_ACCOUNT__

    /**
     * 样式。
     *
     * 触发行的每个数字都是**在浏览器里量「设置」那一行量出来的**，不是估的：
     * 高 42、圆角 12、padding `0 10px 0 8px`、gap 8、字号 14、颜色 label-primary。
     * 目标是让这两行看起来是同一组东西，而不是一个贴上去的按钮。
     *
     * `margin: 0 -2px` 那条最容易漏：侧边栏根有 12px 的横向内边距，而设置那一
     * 行用负边距**溢出**回去（实测它 x=10 宽 260，而内容盒是 x=12 宽 256）。
     * 不跟着溢出的话，两行会差 2px，看着像没对齐——因为确实没对齐。
     */
    const CSS = `
.mengxu-account { position: relative; flex: 1; min-width: 0; }
.mengxu-account.is-rail { flex: none; }

.mengxu-account-trigger {
  display: flex; align-items: center; gap: 8px;
  /* 宽度要把两边各 2px 的负边距补回来，否则右边会短 4px——外面多包了一层
     定位容器之后，width:100% 量的是容器的内容盒，不含负边距溢出的那部分。 */
  box-sizing: border-box; width: calc(100% + 4px); height: 42px;
  margin: 0 -2px; padding: 0 10px 0 8px;
  border: 0; border-radius: 12px; background: none;
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 14px; line-height: 22px;
  text-align: left; cursor: pointer;
}
.mengxu-account-trigger:hover,
.mengxu-account-trigger[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover); }
.is-rail .mengxu-account-trigger {
  justify-content: center; width: 36px; height: 36px;
  margin: 0; padding: 0; border-radius: 50%;
}
.mengxu-account-icon { flex: none; }
.mengxu-account-label {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

/* 浮层。往上开，因为它挂在侧边栏最底下——往下开会被窗口边缘裁掉。 */
.mengxu-account-pop {
  position: absolute; bottom: calc(100% + 6px); left: -2px;
  z-index: 40; width: 248px; padding: 6px;
  background: var(--dsw-alias-button-elevated-fill);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px;
  box-shadow: 0 2px 8px rgba(16, 20, 31, .08), 0 12px 32px rgba(16, 20, 31, .12);
  text-align: left;
}
.is-rail .mengxu-account-pop { bottom: 0; left: calc(100% + 8px); }

.mengxu-account-who {
  margin: 0; padding: 8px 10px 10px;
  color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 600;
  word-break: break-all;
}
.mengxu-account-meta {
  margin: 0; padding: 0 10px 10px;
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6;
}
.mengxu-account-rule {
  height: 1px; margin: 0 0 6px; border: 0;
  background: var(--dsw-alias-border-l2);
}
.mengxu-account-item {
  display: block; width: 100%; height: 34px;
  margin: 0; padding: 0 10px;
  border: 0; border-radius: 8px; background: none;
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 14px; text-align: left; cursor: pointer;
}
.mengxu-account-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
`

    /**
     * 把插件自己的 CSS 挂进 <head>。官方插件（ui-sidebar 等）也是这么做的。
     * @returns 清理函数，交给 ctx.effect 收口。
     */
    function mountStyle() {
      const style = document.createElement('style')
      style.dataset.pluginCss = 'dsh-mengxu-account'
      style.textContent = CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    /**
     * 「我是谁」。整个页面只问一次——侧边栏一收一放会把组件卸载重建，每次都
     * 重新拉一遍是白费的往返。
     */
    let whoamiPromise = null
    function whoami() {
      whoamiPromise ??= fetch(PATHS.whoamiPath, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
      return whoamiPromise
    }

    /** 人头。primitives 里有 IconUserOutline16，但这里连它一起内联，免得两枚图标的线宽对不上。 */
    function AccountIcon({ size = 16 }) {
      return jsxs('svg', {
        className: 'mengxu-account-icon', width: size, height: size,
        viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
        children: [
          jsx('circle', { cx: 8, cy: 5.5, r: 2.75, stroke: 'currentColor', strokeWidth: 1.5 }, 'head'),
          jsx('path', {
            d: 'M2.75 13.5c0-2.35 2.35-3.75 5.25-3.75s5.25 1.4 5.25 3.75',
            stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
          }, 'body'),
        ],
      })
    }

    /** 会话到期时刻，说人话。 */
    function until(timestamp) {
      if (!Number.isFinite(timestamp)) return ''
      return new Date(timestamp).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    }

    /**
     * 侧边栏底部的账号入口。
     *
     * @param wide 宿主给的列宽状态：false 是 56px 的收起轨道，只放得下图标。
     *
     * 退出和改密码都是**整页跳转**而不是 fetch：它们的语义就是「离开当前这个
     * 应用状态」，跳过去之后网关那边该清票据清票据、该换页面换页面，SPA 里残留
     * 的会话状态、WebSocket、缓存也跟着页面一起丢掉——这正是想要的。
     */
    function AccountAction({ wide }) {
      const [me, setMe] = useState(null)
      const [open, setOpen] = useState(false)
      const box = useRef(null)

      useEffect(() => {
        let alive = true
        whoami().then((data) => { if (alive) setMe(data) })
        return () => { alive = false }
      }, [])

      // 点到别处、或者按 Esc，就收起来。两个都要：只做其中一个的浮层用起来
      // 都会让人觉得"关不掉"。
      useEffect(() => {
        if (!open) return undefined
        const onDown = (event) => { if (!box.current?.contains(event.target)) setOpen(false) }
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open])

      const go = useCallback((path) => () => { window.location.assign(path) }, [])

      const label = me?.email ?? '账号'
      const pop = open ? jsxs('div', {
        className: 'mengxu-account-pop', role: 'menu',
        children: [
          jsx('p', { className: 'mengxu-account-who', children: me?.email ?? '账号' }, 'who'),
          me?.expiresAt
            ? jsx('p', { className: 'mengxu-account-meta', children: `登录状态保持到 ${until(me.expiresAt)}` }, 'meta')
            : null,
          jsx('hr', { className: 'mengxu-account-rule' }, 'rule'),
          jsx('button', {
            type: 'button', className: 'mengxu-account-item', role: 'menuitem',
            onClick: go(PATHS.passwordPath),
            children: me?.hasPassword ? '修改密码' : '设置密码',
          }, 'password'),
          jsx('button', {
            type: 'button', className: 'mengxu-account-item', role: 'menuitem',
            onClick: go(PATHS.logoutPath),
            children: '退出登录',
          }, 'logout'),
        ],
      }) : null

      return jsxs('div', {
        className: wide ? 'mengxu-account' : 'mengxu-account is-rail',
        ref: box,
        children: [
          jsxs('button', {
            type: 'button',
            className: 'mengxu-account-trigger',
            title: me?.email ? `已登录：${me.email}` : '账号',
            'aria-haspopup': 'menu',
            'aria-expanded': open ? 'true' : 'false',
            onClick: () => setOpen((was) => !was),
            children: [
              jsx(AccountIcon, { size: wide ? 16 : 18 }, 'icon'),
              wide ? jsx('span', { className: 'mengxu-account-label', children: label }, 'label') : null,
            ],
          }, 'trigger'),
          pop,
        ],
      })
    }

    /** 需要插槽注册表。 */
    const inject = ['slots']

    function apply(ctx) {
      // 没有网关就没有登录，也就没有账号这回事。服务端那半不注入全局时走这条
      // 路，界面上不会出现一个点了会 404 的入口。
      if (!PATHS || typeof PATHS.logoutPath !== 'string' || !PATHS.logoutPath) return

      ctx.effect(() => mountStyle(), 'mengxu-account.mountStyle()')

      // 嵌套的 slots.inject 是官方的写法：槽的声明方（sidebar）要先到场，
      // 注册才成立。footer.action 是 list 型槽，所以要给一个稳定的 id。
      ctx.slots.inject('sidebar.footer.action', () =>
        ctx.slots.register({ name: 'sidebar.footer.action', id: 'mengxu-account' }, AccountAction))
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = 'dsh-mengxu-account'

    return module.exports
  },
})
