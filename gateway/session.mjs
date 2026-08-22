/**
 * 会话票据 —— 一个 HMAC 签名的无状态令牌。
 *
 * 为什么不用服务端会话表：网关是单进程，而无状态签名令牌让「换掉
 * MENGXU_SESSION_SECRET」成为一个可靠的紧急下线开关（所有已发出的 cookie
 * 立刻全部失效，不用去哪张表里删，也不用担心漏了哪一份）。代价是不能单独
 * 踢掉某一个人——那由白名单负责：把邮箱从名单里去掉，下一次请求就进不来了
 * （见 users.mjs 的 isAdmitted，**每次请求都查**，不是只在登录时查）。
 *
 * 登录那一步的一次性状态（验证码挑战）不在这里，在 auth/email-code.mjs：
 * 它必须是服务端状态，理由写在那个文件的头上。
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

/** cookie 名。带 __Host- 前缀：浏览器强制要求 Secure + Path=/ + 无 Domain，
 *  等于把「别人的子域能不能给我种 cookie」这件事交给浏览器强制执行。 */
export const SESSION_COOKIE = '__Host-mengxu_sid'
/** 明文 HTTP 下 __Host- 前缀不被接受（它要求 Secure），本地开发退回普通名字。 */
export const SESSION_COOKIE_INSECURE = 'mengxu_sid'

const SESSION_TTL_MS = 7 * 24 * 3600_000
/** 剩余寿命低于这个值就顺手续签，让活跃用户不会在用着用着的时候掉线。 */
const SESSION_RENEW_BELOW_MS = 6 * 24 * 3600_000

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

/**
 * 会话令牌。
 * @param sub 稳定标识。邮箱登录下就是归一化后的邮箱地址——准入名单里写的
 *            也是它，所以「把某人从名单里删掉」和「他的票据失效」说的是
 *            同一件事。
 */
export function issueSession(secret, { sub, uid }) {
  return issue(secret, { sub, uid }, SESSION_TTL_MS)
}

export function readSession(secret, token) {
  const claims = verify(secret, token)
  if (!claims || typeof claims.sub !== 'string' || typeof claims.uid !== 'string') return null
  return claims
}

/**
 * 短时授权令牌 —— 「这个人刚刚证明过自己拥有这个邮箱」。
 *
 * 设密码那一步需要一个证据。三种候选，选了第三种：
 *
 *   · 让挑战活到设密码之后 —— 那等于把一次性的验证码变成十分钟内可重放的
 *     东西，验证码的「用一次就废」是它安全性的一部分；
 *   · 直接给会话票据加个 `可以改密码` 的声明 —— 那个声明会跟着票据活七天，
 *     而它描述的是「刚才那一秒发生的事」；
 *   · 单独签一张**短命、单一用途**的票，放在表单的隐藏字段里。
 *
 * 用途写进 claims 并在读取时核对，所以它换不成会话票据，会话票据也当不了它。
 */
const GRANT_TTL_MS = 15 * 60_000

export function issueGrant(secret, { sub, purpose }) {
  return issue(secret, { sub, purpose }, GRANT_TTL_MS)
}

/**
 * 验一张授权票。
 * @param purpose 期望的用途；对不上一律当作无效。
 * @returns { sub } 或 null。
 */
export function readGrant(secret, token, purpose) {
  const claims = verify(secret, token)
  if (!claims || claims.purpose !== purpose || typeof claims.sub !== 'string') return null
  return { sub: claims.sub }
}

/** 该续签了吗。 */
export function shouldRenew(claims) {
  return claims.exp - Date.now() < SESSION_RENEW_BELOW_MS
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
 * SameSite=Lax 是关键的一环：dsh 那半的 CSRF 防线（Origin / sec-fetch-site
 * 检查）会被网关改写掉（见 proxy.mjs 的说明），防线搬到这里，靠的就是 Lax
 * 加网关自己的 Origin 校验两件事。改成 None 等于把防线拆了。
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
