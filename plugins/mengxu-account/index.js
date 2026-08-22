/**
 * dsh-mengxu-account —— 侧边栏底部那个「退出登录」。
 *
 * ── 为什么这件事要做成插件 ──────────────────────────────────────────────
 * 登录是**网关**的事（`comic-studio/gateway/`），dsh 自己没有身份概念。但退出
 * 的入口必须长在 dsh 的界面里，而 dsh 的界面是一个 SPA——网关只能在它外面转发
 * 请求，往代理回来的 HTML 里塞一个浮层是能做，但那是贴上去的，不是长上去的。
 *
 * 官方给这种东西留了座位：`sidebar.footer.action`，契约原文
 * 「Optional actions beside Settings at the sidebar foot」，list 型槽，正好。
 * 所以这一半走 dsh 的接缝，不碰 node_modules，也不改网关的代理逻辑。
 *
 * ── 服务端这一半只做一件事 ──────────────────────────────────────────────
 * 告诉浏览器「你在网关后面，这几个地址是干什么的」。判据是环境变量
 * `MENGXU_LOGOUT_PATH`，由网关 spawn 实例时注入（见 gateway/supervisor.mjs）。
 * 没有它 = 这是 `npm run web` 那种单人本地跑法，根本没有登录这回事，于是
 * 什么都不注册，界面上也不会出现一个点了会 404 的按钮。
 *
 * ── 传的全是路径，一个字节的账号信息都没有 ──────────────────────────────
 * 邮箱**刻意不下发到实例**：`gateway/users.mjs` 的 uidFor 专门解释过，不让真实
 * 地址出现在文件路径、日志和 `ps` 的输出里。
 *
 * 所以界面上那个「账号」浮层里的邮箱不是从这里来的——是浏览器拿着同一个会话
 * cookie **直接问网关**（`/auth/whoami`）。那个请求在网关就被接下来了，压根
 * 到不了这个实例。为了少一次请求而把邮箱塞进子进程环境，是拿一条既定的性质
 * 换一点方便，不划算。
 */

export const name = 'dsh-mengxu-account'

// tapIndex 挂在 webServer 上；没有它这一半没有意义。
export const inject = ['webServer']

/** 网关注入的三个地址。退出那个为空 = 不在网关后面。 */
const PATHS = {
  logoutPath: process.env.MENGXU_LOGOUT_PATH?.trim() ?? '',
  whoamiPath: process.env.MENGXU_WHOAMI_PATH?.trim() ?? '',
  passwordPath: process.env.MENGXU_PASSWORD_PATH?.trim() ?? '',
}

/**
 * 把配置塞进 index.html 的一个全局，而不是让客户端再发一次请求去问。
 *
 * 少一次往返，也少一个「按钮先渲染出来、配置后到」的闪烁窗口。`<head>` 里的
 * 同步 script 一定在插件 bundle 之前执行完。
 */
function inlineConfig(paths) {
  // JSON 里的 `<` 全部转义：`</script>` 出现在字符串里会把这个 script 标签
  // 提前闭掉。这里的值来自运营方的环境变量而不是用户输入，但这一行的代价是
  // 零，而漏掉它的后果是整页 JS 崩掉。
  const payload = JSON.stringify(paths).replace(/</g, '\\u003c')
  return `<script>window.__MENGXU_ACCOUNT__=${payload}</script>`
}

export function apply(ctx) {
  if (!PATHS.logoutPath) {
    ctx.logger?.info?.('未设置 MENGXU_LOGOUT_PATH，不在网关后面，跳过账号入口')
    return
  }

  ctx.effect(
    () => ctx.webServer.tapIndex((html) =>
      html.replace('</head>', `${inlineConfig(PATHS)}</head>`)),
    'mengxu-account.tapIndex()',
  )
}
