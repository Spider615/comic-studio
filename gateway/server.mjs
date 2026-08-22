/**
 * 梦序网关 —— dsh 缺的那一层。
 *
 * dsh 自己写得很清楚：`trustedHosts` 是一道防 DNS rebinding 的围栏，
 * **explicitly not authentication**，「until a real authentication layer
 * exists」。这个进程就是那一层。它做三件事：
 *
 *   1. **认人**：微信开放平台扫码登录，换到一个稳定标识，签成会话 cookie；
 *   2. **分身**：一个人一个 `dsh web` 进程、一个 `$DSH_HOME`，所以每个人的
 *      会话、剧集、素材、SQLite 库都是自己的（见 users.mjs）；
 *   3. **转发**：带着改写过的 Host 把请求送进去（见 proxy.mjs，那里有为什么
 *      非改不可的完整说明）。
 *
 * 部署姿态：网关默认绑 127.0.0.1，前面套 nginx/Caddy 管 TLS 和证书；dsh 实例
 * 只在 127.0.0.1 的高位端口上，永远不对外。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig } from './config.mjs'
import { Supervisor } from './supervisor.mjs'
import { proxyHttp, proxyUpgrade } from './proxy.mjs'
import {
  SESSION_COOKIE, SESSION_COOKIE_INSECURE, SESSION_TTL_MS,
  issueSession, readSession, shouldRenew, issueState, consumeState,
  parseCookies, setCookie, clearCookie,
} from './session.mjs'
import { uidFor, isAdmitted, allowlistSize } from './users.mjs'

const HERE = import.meta.dirname

const config = loadConfig()
const secure = config.publicOrigin.startsWith('https:')
const cookieName = secure ? SESSION_COOKIE : SESSION_COOKIE_INSECURE
const provider = await import(`./providers/${config.provider}.mjs`)
const supervisor = new Supervisor(config)

const loginTemplate = await readFile(join(HERE, 'public', 'login.html'), 'utf8')
const faviconSvg = await readFile(
  join(config.harnessDir, 'plugins', 'mengxu-brand', 'assets', 'favicon.svg'),
).catch(() => null)

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
))

/**
 * 渲染登录页。
 * @param options.error 顶部红条里的文字，可选。
 * @param options.returnTo 登录成功后回哪。
 */
function renderLogin({ error = '', returnTo = '/' } = {}) {
  const loginHref = `/auth/login?returnTo=${encodeURIComponent(returnTo)}`
  const action = config.provider === 'dev-stub'
    ? `<form method="GET" action="/auth/login">
         <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}">
         <input class="field" name="name" placeholder="随便起个名字" required autofocus maxlength="64">
         <button class="btn" type="submit">${escapeHtml(provider.label)}</button>
       </form>`
    : `<a class="btn" href="${escapeHtml(loginHref)}">${escapeHtml(provider.label)}</a>`
  const note = config.provider === 'dev-stub'
    ? '开发桩：不做任何身份校验，同一个名字对应同一份数据。'
    : '扫码即表示你同意由梦序为你创建一份独立的工作空间。'
  return loginTemplate
    .replace('<!--ERROR-->', error ? `<p class="error">${escapeHtml(error)}</p>` : '')
    .replace('<!--ACTION-->', action)
    .replace('<!--NOTE-->', escapeHtml(note))
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(html)
}

function redirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { location, 'cache-control': 'no-store', ...extraHeaders })
  res.end()
}

/**
 * 非幂等请求的 Origin 校验 —— 搬到网关的那半道 CSRF 防线。
 *
 * proxy.mjs 会把 Origin 改写成回环，dsh 那边的同源检查因此形同虚设；这里是
 * 它的替代品。配合 SameSite=Lax 的会话 cookie，跨站发起的写请求既带不上票据
 * 也过不了这一关。
 */
function assertSameOrigin(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true
  const origin = req.headers.origin
  // 没有 Origin 的非幂等请求：不是浏览器发的（curl / 服务端脚本）。这类请求
  // 本来就带不上 SameSite cookie，走到这里说明它拿到了票据，放行。
  if (origin === undefined) return true
  return origin === config.publicOrigin
}

/** 从 cookie 里取出并校验会话；顺带查一次准入名单。 */
async function authenticate(req) {
  const token = parseCookies(req.headers.cookie)[cookieName]
  const claims = readSession(config.sessionSecret, token)
  if (!claims) return null
  // 每次请求都查名单：把人从名单里删掉，下一次请求就进不来，不用等 cookie 过期。
  if (!await isAdmitted(config, claims.sub)) return null
  return claims
}

// ── 路由 ────────────────────────────────────────────────────────────────

/** GET /auth/login —— 发 state，把浏览器送去身份提供方。 */
function handleLogin(req, res, url) {
  const state = issueState(config.sessionSecret, url.searchParams.get('returnTo') ?? '/')
  redirect(res, provider.authorizeUrl(config, state, url.searchParams))
}

/** GET /auth/callback —— 验 state、换身份、查名单、发 cookie。 */
async function handleCallback(req, res, url) {
  const state = consumeState(config.sessionSecret, url.searchParams.get('state'))
  if (!state) {
    // state 过期（登录页开了十分钟以上）或被重放。让用户重来一次即可。
    sendHtml(res, 400, renderLogin({ error: '登录链接已失效，请重新点一次。' }))
    return
  }

  let identity
  try {
    identity = await provider.exchange(config, url.searchParams)
  } catch (error) {
    console.warn(`[gate] 登录失败：${error.message}`)
    sendHtml(res, 400, renderLogin({ error: `登录没有完成：${error.message}`, returnTo: state.returnTo }))
    return
  }

  if (!await isAdmitted(config, identity.sub)) {
    // 把标识显示出来 —— 用户需要把它发给运营方，运营方加进 allowlist.txt。
    // 这是他自己的标识，给他看没有泄露问题。
    console.log(`[gate] 拒绝未授权登录 sub=${identity.sub} name=${identity.name}`)
    sendHtml(res, 403, renderLogin({
      error: `这个微信号还没有被授权使用梦序。\n把下面这串发给管理员：\n${identity.sub}`,
      returnTo: state.returnTo,
    }))
    return
  }

  const uid = uidFor(identity.sub, config.sessionSecret)
  const token = issueSession(config.sessionSecret, { sub: identity.sub, uid, name: identity.name })
  console.log(`[gate] 登录成功 uid=${uid} name=${identity.name}`)
  redirect(res, state.returnTo, {
    'set-cookie': setCookie(cookieName, token, { secure, maxAgeMs: SESSION_TTL_MS }),
  })
}

/** /auth/logout —— 清票据。实例不动，留给空闲回收去收。 */
function handleLogout(req, res) {
  redirect(res, '/', { 'set-cookie': clearCookie(cookieName, { secure }) })
}

/** 主处理器。 */
async function onRequest(req, res) {
  let url
  try { url = new URL(req.url, config.publicOrigin) }
  catch { res.writeHead(400).end('bad request'); return }

  const path = url.pathname

  if (path === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ ok: true, provider: config.provider, instances: supervisor.describe() }, null, 2))
    return
  }

  // 登录页要有图标，而它跑在鉴权之前，所以这一条自己接。
  if (path === '/favicon.svg' && faviconSvg) {
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' })
    res.end(faviconSvg)
    return
  }

  if (path === '/auth/login') { handleLogin(req, res, url); return }
  if (path === '/auth/callback') { await handleCallback(req, res, url); return }
  if (path === '/auth/logout') { handleLogout(req, res); return }

  if (!assertSameOrigin(req)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('cross-origin request refused')
    return
  }

  const session = await authenticate(req)
  if (!session) {
    // 三种未登录的回法，取决于谁在问：
    //   · SPA 的 RPC → 401 JSON，让前端自己去处理，别喂它一坨 HTML；
    //   · 浏览器导航 → 登录页；
    //   · 其余 → 401 纯文本。
    if (path === '/api' || path.startsWith('/api/')) {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ error: 'unauthenticated', loginUrl: '/auth/login' }))
      return
    }
    if (req.method === 'GET' && (req.headers.accept ?? '').includes('text/html')) {
      sendHtml(res, 200, renderLogin({ returnTo: url.pathname + url.search }))
      return
    }
    res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('unauthenticated')
    return
  }

  let instance
  try {
    instance = await supervisor.acquire(session.uid)
  } catch (error) {
    if (error.code === 'CAPACITY') {
      console.warn(`[gate] 容量已满，拒绝 uid=${session.uid}`)
      sendHtml(res, 503, renderLogin({ error: '梦序现在满负荷了，过几分钟再试一次。' }))
      return
    }
    console.error(`[gate] 实例启动失败 uid=${session.uid}：${error.message}`)
    sendHtml(res, 502, renderLogin({ error: `你的梦序没能启动起来。\n${error.message}` }))
    return
  }

  supervisor.touch(session.uid)

  // 会话快到期了就顺手续一张，让长期活跃的人不会用着用着被踢回登录页。
  if (shouldRenew(session)) {
    res.setHeader('set-cookie', setCookie(
      cookieName,
      issueSession(config.sessionSecret, session),
      { secure, maxAgeMs: SESSION_TTL_MS },
    ))
  }

  proxyHttp(req, res, instance.port)
}

/**
 * WebSocket 升级。dsh 有两条（`/api/events.mux`、`/api/events.host`），少转
 * 一条界面就一直转圈。
 */
async function onUpgrade(req, socket, head) {
  // WebSocket 握手不受 CORS 管，浏览器会照发；SameSite=Lax 已经让跨站握手带不上
  // 票据，这里再挡一道，理由跟 assertSameOrigin 一样。
  const origin = req.headers.origin
  if (origin !== undefined && origin !== config.publicOrigin) {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    return
  }

  const session = await authenticate(req).catch(() => null)
  if (!session) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return }

  let instance
  try { instance = await supervisor.acquire(session.uid) }
  catch { socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n'); return }

  // 活着的 WebSocket 让实例免于被空闲回收 —— 页面开着就不该被收掉。
  supervisor.addSocket(session.uid)
  proxyUpgrade(req, socket, head, instance.port, () => supervisor.removeSocket(session.uid))
}

// ── 启动 ────────────────────────────────────────────────────────────────

const server = createServer((req, res) => {
  onRequest(req, res).catch((error) => {
    console.error('[gate] 未捕获的请求错误：', error)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('internal error')
  })
})
server.on('upgrade', (req, socket, head) => {
  onUpgrade(req, socket, head).catch(() => socket.destroy())
})
// dsh 的事件流是长连接，默认 5s 的 headers timeout 对慢客户端偏紧。
server.headersTimeout = 60_000
server.requestTimeout = 0

server.listen(config.port, config.host, async () => {
  const size = await allowlistSize(config)
  console.log(`[gate] 梦序网关就绪 http://${config.host}:${config.port}  →  公开地址 ${config.publicOrigin}`)
  console.log(`[gate] 身份提供方=${config.provider}  最大并发实例=${config.maxInstances}  空闲回收=${Math.round(config.idleTimeoutMs / 60000)} 分钟`)
  console.log(`[gate] 用户目录=${config.usersRoot}  模板 profile=${config.templateHome}/profiles/web`)
  if (config.openRegistration) {
    console.warn('[gate] ⚠️  MENGXU_OPEN_REGISTRATION=1 —— 任何扫码的人都能进，并且能消耗你的方舟额度')
  } else if (size === 0) {
    console.warn(`[gate] ⚠️  准入名单为空，现在谁都进不来。往 ${config.allowlistPath} 里一行一个 ${config.wechat.subject} 加人。`)
  } else {
    console.log(`[gate] 准入名单 ${size} 人（${config.allowlistPath}）`)
  }
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n[gate] 收到 ${signal}，正在关闭全部实例……`)
    server.close()
    supervisor.shutdown().then(() => process.exit(0), () => process.exit(1))
  })
}
