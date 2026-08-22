/**
 * 会话与 OAuth state —— 两种签名令牌，一套 HMAC。
 *
 * 为什么不用服务端会话表：网关是单进程，重启就该让所有人重新握手一次；而
 * 无状态签名令牌让「换掉 MENGXU_SESSION_SECRET」成为一个可靠的紧急下线开关
 * （所有已发出的 cookie 立刻全部失效，不用去哪张表里删）。代价是不能单独踢
 * 掉某一个人——那由白名单负责：把 openid 从名单里去掉，下一次请求就进不来了
 * （见 users.mjs 的 isAdmitted，每次请求都查，不是只在登录时查）。
 *
 * state 令牌多一样东西：一次性。签名能证明 state 是我们发的，但证明不了它没
 * 被重放，所以 nonce 进一个带过期的集合，用掉即删。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** cookie 名。带 __Host- 前缀：浏览器强制要求 Secure + Path=/ + 无 Domain，
 *  等于把「别人的子域能不能给我种 cookie」这件事交给浏览器强制执行。 */
export const SESSION_COOKIE = '__Host-mengxu_sid'
/** 明文 HTTP 下 __Host- 前缀不被接受（它要求 Secure），本地开发退回普通名字。 */
export const SESSION_COOKIE_INSECURE = 'mengxu_sid'

const SESSION_TTL_MS = 7 * 24 * 3600_000
/** 剩余寿命低于这个值就顺手续签，让活跃用户不会在用着用着的时候掉线。 */
const SESSION_RENEW_BELOW_MS = 6 * 24 * 3600_000
const STATE_TTL_MS = 10 * 60_000

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function sign(secret, body) {
  return createHmac('sha256', secret).update(body).digest()
}

/** 定长比较。长度不同时 timingSafeEqual 会抛，所以先挡一道。 */
function sameSig(a, b) {
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * 签一个令牌：`v1.<payload>.<sig>`。
 * @param secret HMAC 密钥。
 * @param claims 任意 JSON 可序列化对象；会补上 exp。
 * @param ttlMs 有效期。
 */
function issue(secret, claims, ttlMs) {
  const payload = b64url(JSON.stringify({ ...claims, exp: Date.now() + ttlMs }))
  return `v1.${payload}.${b64url(sign(secret, payload))}`
}

/**
 * 验一个令牌。
 * @returns claims 对象；签名不对、格式不对或已过期都返回 null（不区分——
 *          区分了只会给攻击方多一个信息位）。
 */
function verify(secret, token) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const [, payload, sig] = parts
  let given
  try { given = Buffer.from(sig, 'base64url') } catch { return null }
  if (!sameSig(given, sign(secret, payload))) return null
  let claims
  try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) } catch { return null }
  if (typeof claims?.exp !== 'number' || claims.exp < Date.now()) return null
  return claims
}

/** 会话令牌：sub = 身份提供方给的稳定标识（微信是 openid/unionid）。 */
export function issueSession(secret, { sub, uid, name }) {
  return issue(secret, { sub, uid, name }, SESSION_TTL_MS)
}

export function readSession(secret, token) {
  const claims = verify(secret, token)
  if (!claims || typeof claims.sub !== 'string' || typeof claims.uid !== 'string') return null
  return claims
}

/** 该续签了吗。 */
export function shouldRenew(claims) {
  return claims.exp - Date.now() < SESSION_RENEW_BELOW_MS
}

/**
 * OAuth state。除了防 CSRF，还顺带把「登录前想去哪」带一圈回来。
 * @param returnTo 站内路径（必须以 / 开头且不是 //，否则会变成开放重定向）。
 */
export function issueState(secret, returnTo) {
  const safe = typeof returnTo === 'string' && /^\/(?!\/)/.test(returnTo) ? returnTo : '/'
  return issue(secret, { nonce: randomBytes(16).toString('base64url'), returnTo: safe }, STATE_TTL_MS)
}

/** 用过的 state nonce → 过期时刻。定期清扫，不然它会一直涨。 */
const spentNonces = new Map()

/**
 * 验并**消费**一个 state。同一个 state 第二次来必然失败。
 * @returns { returnTo } 或 null。
 */
export function consumeState(secret, token) {
  const claims = verify(secret, token)
  if (!claims || typeof claims.nonce !== 'string') return null
  if (spentNonces.has(claims.nonce)) return null
  spentNonces.set(claims.nonce, claims.exp)
  if (spentNonces.size > 64) {
    const now = Date.now()
    for (const [nonce, exp] of spentNonces) if (exp < now) spentNonces.delete(nonce)
  }
  return { returnTo: typeof claims.returnTo === 'string' ? claims.returnTo : '/' }
}

/** 解析 Cookie 头。只取第一个同名值，跟浏览器发送顺序一致。 */
export function parseCookies(header) {
  const out = {}
  if (!header) return out
  for (const chunk of header.split(';')) {
    const eq = chunk.indexOf('=')
    if (eq < 0) continue
    const key = chunk.slice(0, eq).trim()
    if (!key || key in out) continue
    const raw = chunk.slice(eq + 1).trim()
    // 畸形的百分号转义（`%zz`）会让 decodeURIComponent 抛。这是任何人都能构造的
    // 请求头，不能让它把请求处理打断——原样收下，签名那一关自会拒掉。
    try { out[key] = decodeURIComponent(raw) } catch { out[key] = raw }
  }
  return out
}

/**
 * 拼 Set-Cookie。
 *
 * SameSite=Lax 是关键的一环：dsh 那半的 CSRF 防线（Origin/sec-fetch-site 检查）
 * 会被网关改写掉（见 proxy.mjs 的说明），防线搬到这里，靠的就是 Lax + 网关
 * 自己的 Origin 校验两件事。改成 None 等于把防线拆了。
 */
export function setCookie(name, value, { secure, maxAgeMs }) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax']
  if (secure) bits.push('Secure')
  bits.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`)
  return bits.join('; ')
}

export function clearCookie(name, { secure }) {
  const bits = [`${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (secure) bits.push('Secure')
  return bits.join('; ')
}

export { SESSION_TTL_MS }
