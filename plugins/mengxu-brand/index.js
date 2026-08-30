/**
 * dsh-mengxu-brand —— 把 dsh 外壳上的 DeepSeek 品牌换成「梦序」。
 *
 * ── 官方到底把品牌露在哪 ────────────────────────────────────────────────
 * 全站只有六处，其余地方一个字都没写死（在 node_modules/@deepseek-ai 里 grep 一遍 DeepSeek，
 * 除了包名之外只剩下面这几条）：
 *
 *   1. `sidebar.brand.mark`            侧边栏左上角的鲸鱼（收起态的轨道上也是它）
 *   2. `sidebar.brand.name`            鲸鱼右边的 deepseek 字标（一段 SVG 路径，不是文字）
 *   3. `conversation.hero.brand.mark`  空会话首屏大标题左边的鲸鱼
 *   4. `dist/index.html` 的 `<title>` 与 `/favicon.svg`、`/manifest.webmanifest`
 *   5. `dsh-client-ui-renderer` 里写死的 `productTitle = 'DeepSeek Harness'`
 *   6. 开机画面：前端 bundle 里的 boot overlay，`HARNESS` + 转圈 + `Loading plugins…`
 *
 * 1~3 是官方插件 `@deepseek-ai/dsh-client-ui-brand-official` 占的插槽——它存在的
 * 唯一目的就是「让人换掉」（包描述原文：official brand occupants for the Web
 * client's sidebar and conversation Hero slots）。所以本插件是它的同形替身：
 * cordis.patch.yml 关掉官方那行，客户端那半按同样的三个槽注册自己的。
 *
 * 4 走宿主层：`webServer` 服务本身提供了 `tapIndex()`（index.html 的原始文本
 * 变换钩子）和精确路由表——精确路由先于 frontend-static 的兜底位命中，所以
 * `/favicon.svg` 和 `/manifest.webmanifest` 在这里直接接管，dist 里那两个文件
 * 原样留着但永远轮不到。
 *
 * 5 只能在浏览器端兜：见 lib/client.js 的 documentTitle()。
 *
 * 6 比 5 更早：那块画面在**插件加载之前**就渲染了，客户端插件根本够不着，只能
 * 赶在前端 bundle 之前往 <head> 里塞样式。官方给了正式的行表（`webserver/
 * index-inject` 的 `kind: 'style'`），细节和它的脆弱处都写在 lib/boot-screen.js。
 *
 * ── 为什么不去改 node_modules ───────────────────────────────────────────
 * dist 和各个 client bundle 都是锁版本装进来的产物，改一次 `npm ci` 就没了，
 * 而且会让「本部署改了什么」变成一件不可复查的事。这里所有改动都落在官方
 * 明确留出的接缝上：插槽、tapIndex、路由表。升级 rc 版本不用重做。
 *
 * 资产在 assets/：mengxu-logo.svg 是设计规范里的渐变主标（母版），favicon.svg
 * 与 app-icon.svg 是按规范派生的两份（小尺寸纯色 / 应用版雾蓝底）。客户端那半
 * 为了不额外发一次请求，把同一条路径内联在 lib/client.js 里——改图形时两边
 * 一起改。
 */

import { readFile } from 'node:fs/promises'

import { BOOT_STYLE } from './lib/boot-screen.js'

export const name = 'dsh-mengxu-brand'

// tapIndex / register 都挂在 webServer 上；没有它这一半没有意义。
export const inject = ['webServer']

/** 产品名。字标、标签页标题、PWA 名称共用这一个常量。 */
const PRODUCT_NAME = '梦序'

const ASSETS = new URL('./assets/', import.meta.url)

/** 直接接管的静态资源：路径 → 文件名 + content-type。 */
const ASSET_ROUTES = [
  ['/favicon.svg', 'favicon.svg', 'image/svg+xml'],
  ['/brand/mengxu-app-icon.svg', 'app-icon.svg', 'image/svg+xml'],
]

/**
 * PWA 清单。除了名字和图标，其余字段与官方 dist 里那份保持一致
 * （id/scope/display 决定「添加到主屏」之后的行为，不是品牌的事）。
 */
const MANIFEST = JSON.stringify({
  id: '/',
  name: PRODUCT_NAME,
  short_name: PRODUCT_NAME,
  start_url: '/',
  scope: '/',
  display: 'fullscreen',
  icons: [{
    src: '/brand/mengxu-app-icon.svg',
    sizes: 'any',
    type: 'image/svg+xml',
    purpose: 'any',
  }],
}, null, 2)

/** 只回 GET/HEAD，其余 405——跟 frontend-static 的兜底位一个姿态。 */
function serve(body, type) {
  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      res.end()
      return
    }
    const payload = typeof body === 'function' ? await body() : body
    res.writeHead(200, { 'content-type': type })
    res.end(req.method === 'HEAD' ? undefined : payload)
  }
}

export function apply(ctx) {
  // ① 标签页标题的首帧。页面加载后 ui-renderer 会再按会话标题重写一次
  //    document.title，那一次在浏览器端拦（lib/client.js）——这里管的是
  //    HTML 里的初值，也是不跑 JS 的抓取方（分享卡片、书签）看到的那一个。
  ctx.effect(
    () => ctx.webServer.tapIndex((html) =>
      html.replace(/<title>[^<]*<\/title>/i, `<title>${PRODUCT_NAME}</title>`)),
    'mengxu-brand.tapIndex()',
  )

  // ② 开机画面。这一张 <style> 行赶在前端 bundle 之前落进 <head>，把官方那块
  //    `HARNESS` + 转圈 + `Loading plugins…` 换成梦序的品牌环。行表是每次
  //    index 响应现收的，所以订阅本身没有状态；样式和它的脆弱处见
  //    lib/boot-screen.js。
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'style', text: BOOT_STYLE })
  })

  // ③ favicon 与应用图标。精确路由先于 dist 兜底命中，dist 里的鲸鱼再也不会被请求到。
  for (const [path, file, type] of ASSET_ROUTES) {
    ctx.effect(
      () => ctx.webServer.register({
        kind: 'exact',
        path,
        handler: serve(() => readFile(new URL(file, ASSETS)), type),
      }),
      `mengxu-brand.register(${path})`,
    )
  }

  // ④ PWA 清单：装到桌面/主屏之后的名字和图标。
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: '/manifest.webmanifest',
      handler: serve(MANIFEST, 'application/manifest+json'),
    }),
    'mengxu-brand.register(/manifest.webmanifest)',
  )
}
