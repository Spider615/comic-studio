/**
 * 反向代理 —— 把已鉴权的请求转给该用户的 dsh 实例。
 *
 * ── 为什么必须改写 Host ────────────────────────────────────────────────
 * 这是整个网关最容易踩、也最难自己发现的一件事。
 *
 * dsh 的 `/api` 有一道浏览器信任围栏（`dsh-client-connection` 的
 * `isTrustedApiRequest`）：Host 必须是回环地址，或者在 `trustedHosts` 名单里。
 * 看起来配一句 `--trusted-host mengxu.example.com` 就完事了。**不行**——同一个
 * 文件里还有这一行：
 *
 *     if (method !== undefined && PRIVILEGED_METHODS.has(method)
 *         && !isTrustedApiRequest(request, [])) return 403
 *
 * 注意那个 **空数组**。`settings.*`、`credentials.*`、`agentPreset.*`、
 * `host.pickDirectory/openPath`、`llm.discoverModels` 这 15 个方法是拿**空信任
 * 表**去过围栏的，也就是说它们被钉死在回环上，`--trusted-host` 对它们完全
 * 无效。透传公网 Host 的后果是：界面能打开、会话能建，但一点开设置页就整片
 * 403，而且报错只有 "forbidden" 三个字。
 *
 * 所以这里把 Host 改写成 `127.0.0.1:<port>`：对 dsh 而言，每一个请求都长得
 * 像是从本机浏览器直接来的。
 *
 * ── 那 CSRF 防线呢 ────────────────────────────────────────────────────
 * 围栏的另一半（Origin 同源、`sec-fetch-site: cross-site` 拒绝）也会被这次
 * 改写一并绕过——Origin 得跟着改成回环，否则它跟新 Host 对不上，照样 403。
 *
 * 这不是把防线拆了，是**把它搬到网关**。搬过来之后由两件事顶上，见
 * server.mjs 的 `assertSameOrigin`：
 *   1. 会话 cookie 是 SameSite=Lax，跨站发起的写请求带不上它；
 *   2. 非幂等方法（POST/PUT/PATCH/DELETE）在网关这一层校验 Origin 必须等于
 *      MENGXU_PUBLIC_ORIGIN，不匹配直接 403，根本不会走到这里。
 * 改这两处任何一处之前，先回来读这段。
 */
import { request as httpRequest } from 'node:http'

/**
 * 逐跳首部：按 RFC 7230 §6.1，这些描述的是**这一跳连接**本身，不能原样转发。
 * `transfer-encoding` 也在内——由 Node 按有没有 content-length 自己重新决定。
 */
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

/**
 * 把浏览器来的首部整理成发给 dsh 的首部。
 * @param headers 原始首部。
 * @param port 目标实例端口。
 * @param forUpgrade 是不是 WebSocket 升级请求（那两个逐跳首部要留着）。
 */
function rewriteHeaders(headers, port, { forUpgrade = false } = {}) {
  const authority = `127.0.0.1:${port}`
  const out = {}
  for (const [name, value] of Object.entries(headers)) {
    if (HOP_BY_HOP.has(name)) continue
    // cookie 里有网关自己的会话票据，没有任何理由让 dsh 看见它。
    if (name === 'cookie') continue
    out[name] = value
  }

  out.host = authority
  // Origin 必须跟改写后的 Host 同源，否则围栏的同源检查会拒。
  if (headers.origin !== undefined) out.origin = `http://${authority}`
  // 这个头是浏览器盖的，值是相对**真实**站点算的；改写 Host 之后它的语义已经
  // 不成立了。删掉而不是伪造成 same-origin：围栏对"头不存在"的处理是放行，
  // 语义上更诚实。
  delete out['sec-fetch-site']

  // 给实例侧日志留一点线索。dsh 不读这些头，纯粹是可观测性。
  if (headers.host) out['x-forwarded-host'] = headers.host
  out['x-forwarded-proto'] = 'https'

  if (forUpgrade) {
    out.connection = 'Upgrade'
    if (headers.upgrade) out.upgrade = headers.upgrade
  }
  return out
}

/**
 * 转发一个普通 HTTP 请求。
 * @param req 来自浏览器的请求。
 * @param res 回给浏览器的响应。
 * @param port 目标实例端口。
 */
export function proxyHttp(req, res, port) {
  const upstream = httpRequest({
    host: '127.0.0.1',
    port,
    method: req.method,
    path: req.url,
    headers: rewriteHeaders(req.headers, port),
  }, (upstreamRes) => {
    const headers = {}
    for (const [name, value] of Object.entries(upstreamRes.headers)) {
      if (!HOP_BY_HOP.has(name)) headers[name] = value
    }
    res.writeHead(upstreamRes.statusCode ?? 502, headers)
    upstreamRes.pipe(res)
  })

  upstream.on('error', (error) => {
    // 实例可能刚被回收、或者正在崩。给浏览器一个明确的 502，别让它挂着。
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(`梦序实例不可用：${error.message}`)
  })
  // 浏览器中途断开时别把上游连接留着。
  res.on('close', () => { if (!res.writableEnded) upstream.destroy() })

  req.pipe(upstream)
}

/**
 * 转发一次 WebSocket 升级。
 *
 * dsh 有两条：`/api/events.mux`（会话事件流）和 `/api/events.host`（宿主事件
 * 流）。少转一条，界面就会一直转圈。
 *
 * @param req 升级请求。
 * @param clientSocket 浏览器侧的裸 socket。
 * @param head 已经从浏览器 socket 上多读出来的字节。
 * @param port 目标实例端口。
 * @param onClose 连接彻底结束时回调一次（用来给实例的 socket 计数减一）。
 */
export function proxyUpgrade(req, clientSocket, head, port, onClose) {
  let closed = false
  const finish = () => { if (!closed) { closed = true; onClose?.() } }

  clientSocket.on('error', finish)
  clientSocket.on('close', finish)

  const upstream = httpRequest({
    host: '127.0.0.1',
    port,
    method: req.method,
    path: req.url,
    headers: rewriteHeaders(req.headers, port, { forUpgrade: true }),
  })

  upstream.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
    const lines = [`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}`]
    for (const [name, value] of Object.entries(upstreamRes.headers)) {
      // 同名首部（Sec-WebSocket-Extensions 之类）会是数组，逐条写出去。
      for (const one of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${one}`)
    }
    clientSocket.write(`${lines.join('\r\n')}\r\n\r\n`)

    // 两侧都可能有"握手时多读出来的字节"，先补回各自的流再对接，
    // 漏掉任何一边都会表现为第一帧丢失。
    if (upstreamHead?.length) clientSocket.write(upstreamHead)
    if (head?.length) upstreamSocket.write(head)

    upstreamSocket.on('error', finish)
    upstreamSocket.on('close', finish)
    clientSocket.setNoDelay(true)
    upstreamSocket.setNoDelay(true)
    upstreamSocket.pipe(clientSocket)
    clientSocket.pipe(upstreamSocket)
  })

  // 上游没走升级路径（比如实例刚好在重启，回了个 502），照实转成 HTTP 响应
  // 再关掉——比默默断开好排查。
  upstream.on('response', (upstreamRes) => {
    clientSocket.write(`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}\r\n\r\n`)
    upstreamRes.pipe(clientSocket)
    upstreamRes.on('end', finish)
  })

  upstream.on('error', () => {
    clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
    finish()
  })

  upstream.end()
}
