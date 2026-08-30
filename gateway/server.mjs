/**
 * 梦序网关 —— dsh 缺的那一层。
 *
 * dsh 自己写得很清楚：`trustedHosts` 是一道防 DNS rebinding 的围栏，
 * **explicitly not authentication**，「until a real authentication layer
 * exists」。这个进程就是那一层。它做三件事：
 *
 *   1. **认人**：邮箱验证码登录——「你能收到发到这个地址的信」就是身份
 *      （见 auth/email-code.mjs 和 mailer/）；
 *   2. **分身**：一个人一个 `dsh web` 进程、一个 `$DSH_HOME`，所以每个人的
 *      会话、剧集、素材、SQLite 库都是自己的（见 users.mjs）；
 *   3. **转发**：带着改写过的 Host 把请求送进去（见 proxy.mjs，那里有为什么
 *      非改不可的完整说明）。
 *
 * 部署姿态：网关默认绑 127.0.0.1，前面套 nginx/Caddy 管 TLS 和证书；dsh 实例
 * 只在 127.0.0.1 的高位端口上，永远不对外。
 *
 * 自检：`node gateway/server.mjs --mail-test you@example.com` 只发一封信就退出，
 * 用来在第一个用户之前确认 SMTP 配置是通的。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig } from './config.mjs'
import { Supervisor } from './supervisor.mjs'
import { proxyHttp, proxyUpgrade } from './proxy.mjs'
import { createMailer } from './mailer/index.mjs'
import { CodeStore, RateLimitError, normalizeEmail } from './auth/email-code.mjs'
import { PasswordStore } from './auth/passwords.mjs'
import {
  SESSION_COOKIE, SESSION_COOKIE_INSECURE, SESSION_TTL_MS,
  issueSession, readSession, shouldRenew, issueGrant, readGrant,
  parseCookies, setCookie, clearCookie,
} from './session.mjs'
import { uidFor, isAdmitted, allowlistSize } from './users.mjs'
import { MeterStore } from './meter/store.mjs'
import { loadPricing } from './meter/pricing.mjs'
import { createMeterProxy, METER_PREFIX } from './meter/proxy.mjs'
import { createAdmin } from './admin.mjs'
import { createOps } from './ops.mjs'
import { createCanvas } from './canvas.mjs'

const HERE = import.meta.dirname

/** 表单体的上限。登录表单最长的字段是邮箱（254），8KB 是很宽的余量。 */
const FORM_LIMIT = 8 * 1024

const config = loadConfig()
const secure = config.publicOrigin.startsWith('https:')
const cookieName = secure ? SESSION_COOKIE : SESSION_COOKIE_INSECURE
const mailer = createMailer(config)

const loginTemplate = await readFile(join(HERE, 'public', 'login.html'), 'utf8')
const faviconSvg = await readFile(
  join(config.harnessDir, 'plugins', 'mengxu-brand', 'assets', 'favicon.svg'),
).catch(() => null)

// ── 自检模式 ────────────────────────────────────────────────────────────
// 发信配置错了的表现是「用户点发送、页面转一下、说失败」，那时候才发现太晚。
// 这条路径不起服务器、不建实例，只把一封信发出去。
const mailTestAt = process.argv.indexOf('--mail-test')
if (mailTestAt >= 0) {
  const target = normalizeEmail(process.argv[mailTestAt + 1])
  if (!target) {
    console.error('用法：node gateway/server.mjs --mail-test you@example.com')
    process.exit(2)
  }
  console.log(`[gate] 发信通道 ${mailer.describe()}`)
  console.log(`[gate] 正在发一封自检信到 ${target} ……`)
  try {
    await mailer.sendTest(target)
    console.log('[gate] ✓ 发出去了。去收件箱（和垃圾邮件箱）确认一下。')
    process.exit(0)
  } catch (error) {
    console.error(`[gate] ✗ 发送失败：${error.message}`)
    if (error.reply) console.error(`[gate]   服务器原话：${error.reply}`)
    process.exit(1)
  }
}

const supervisor = new Supervisor(config)

// ── 计量 ────────────────────────────────────────────────────────────────
// 关掉时这三样全是 null，/_meter 不挂载、/admin 显示一页说明，supervisor 也
// 不注 token（实例照旧拿真密钥直连）。见 config.mjs 的 loadMeter。
const meterStore = config.meter.enabled ? new MeterStore(config.meter.dbPath) : null

/**
 * 当前价目表。**同步**读取（计量代理在转发路径上调它），所以在后台定时刷新
 * 到这个变量里，而不是每次去读文件。改价最多 30 秒生效，不用重启。
 */
let pricing = await loadPricing(config.meter.pricingFile)
if (config.meter.enabled) {
  const reload = async () => { pricing = await loadPricing(config.meter.pricingFile) }
  setInterval(() => { reload().catch((e) => console.error(`[meter] 价目表重载失败：${e.message}`)) }, 30_000).unref?.()
}
const getPricing = () => pricing

const meterProxy = meterStore
  ? createMeterProxy({
      store: meterStore,
      getPricing,
      resolveUid: (token) => supervisor.resolveMeterUid(token),
      keys: config.meter.keys,
      upstreams: config.meter.upstreams,
      summaries: config.meter.summaries,
    })
  : null

const admin = createAdmin({ config, store: meterStore, getPricing })

// 运营端。库是懒建的——没人打开 /ops 就不会落盘，所以这里只是装配，不产生
// 任何文件句柄。
const ops = createOps({ config, storePath: config.assets.dbPath })

// 画布。跟 /ops 不同：它对**所有登录用户**开放——这是产品本身，不是后台。
const canvas = createCanvas({ config, storePath: config.assets.dbPath })
const codes = new CodeStore(config)
const passwords = new PasswordStore(config)

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
))

/**
 * 登录成功后回哪。
 *
 * 必须以单个 `/` 开头：`//evil.com` 在浏览器眼里是协议相对 URL，放行它等于
 * 送用户一个开放重定向。这个值从表单的隐藏字段来，也就是完全由请求方控制，
 * 所以每次用之前都要过这一道，不能只在写进表单时过一次。
 */
function safePath(value) {
  return typeof value === 'string' && /^\/(?!\/)/.test(value) ? value : '/'
}

/** 秒数说人话。 */
function humanSeconds(ms) {
  const seconds = Math.ceil(ms / 1000)
  if (seconds < 60) return `${seconds} 秒`
  return `${Math.ceil(seconds / 60)} 分钟`
}

// ── 登录页 ──────────────────────────────────────────────────────────────

/**
 * 四个页面状态。
 *
 *   password  邮箱 + 密码。**默认首屏**——老用户绝大多数时候走这条，它不用等信。
 *   email     填邮箱，准备收验证码。
 *   code      填验证码。
 *   setpw     设置 / 修改密码。
 *
 * 验证码那条路没有被密码取代，它同时是三件事的出口：第一次进来（还没有密码）、
 * 忘了密码、以及不想在别人的电脑上敲密码。
 */

/** 走验证码是为了什么。决定验完之后去哪。 */
const INTENTS = new Set(['login', 'password'])
const intentOf = (value) => (INTENTS.has(value) ? value : 'login')

/**
 * 渲染登录页。四个状态共用一个模板，差别只在中间那块表单。
 *
 * 全部走原生表单提交，**没有一行 JavaScript 是必需的**：这是登录页，它必须在
 * dsh 那堆前端资源还没加载、或者根本加载失败的时候照样能把人放进去。页面底部
 * 那段脚本只管两个倒计时，是渐进增强（见 public/login.html 的说明）。
 *
 * @param options.step 上面四个之一。
 * @param options.intent 'login' | 'password'，只在 email/code 两步有意义。
 * @param options.error 顶部红条里的文字。
 * @param options.returnTo 成功后回哪。
 * @param options.email 已知的邮箱：回填输入框，或在第二步显示收件地址。
 * @param options.challenge 第二步的挑战 id。
 * @param options.grant setpw 步的短时授权票（刚验过码那条路）。
 * @param options.needCurrent setpw 步要不要填当前密码。
 * @param options.cooldownMs 还要等多久才能重发；渲染进 data 属性给倒计时用。
 * @param options.expiresInMs 验证码还有多久失效；同上。
 */
function renderLogin({
  step = 'password', intent = 'login', error = '', returnTo = '/',
  email = '', challenge = '', grant = '', needCurrent = false,
  cooldownMs = 0, expiresInMs = 0,
} = {}) {
  const back = escapeHtml(safePath(returnTo))
  const backQuery = encodeURIComponent(safePath(returnTo))
  const ms = (value) => Math.max(0, Math.round(value))
  const value = escapeHtml(email)
  const minLength = config.password.minLength

  let form
  let note

  if (step === 'password') {
    form = `<form method="POST" action="/auth/password/login">
         <input type="hidden" name="returnTo" value="${back}">
         <input class="field" type="email" name="email" placeholder="邮箱" value="${value}"
                autocomplete="username" maxlength="254" required ${email ? '' : 'autofocus'}
                aria-label="邮箱">
         <input class="field" type="password" name="password" placeholder="密码"
                autocomplete="current-password" maxlength="256" required ${email ? 'autofocus' : ''}
                aria-label="密码">
         <button class="btn" type="submit" data-busy-label="正在登录…">登录</button>
       </form>
       <div class="aside">
         <a class="linkish" href="/auth/login?step=email&intent=login&returnTo=${backQuery}">用验证码登录</a>
         <a class="linkish" href="/auth/login?step=email&intent=password&returnTo=${backQuery}">设置 / 忘记密码</a>
       </div>`
    note = '第一次来？点右下角「设置 / 忘记密码」，验证邮箱后就能定下密码。'
  } else if (step === 'email') {
    const action = intent === 'password' ? '设置密码' : '登录'
    form = `<form method="POST" action="/auth/email/code">
         <input type="hidden" name="returnTo" value="${back}">
         <input type="hidden" name="intent" value="${escapeHtml(intent)}">
         <input class="field" type="email" name="email" placeholder="你的邮箱" value="${value}"
                autocomplete="email" maxlength="254" required autofocus aria-label="邮箱地址">
         <button class="btn" type="submit" data-busy-label="正在发送…">发送验证码</button>
       </form>
       <div class="aside">
         <a class="linkish" href="/auth/login?returnTo=${backQuery}">用密码登录</a>
       </div>`
    note = `验证码只发给已授权的邮箱。收到码后填进来，就能继续${action}。`
  } else if (step === 'code') {
    form = `<p class="sent-to">验证码已发往 <strong>${value}</strong></p>
       <form method="POST" action="/auth/email/verify">
         <input type="hidden" name="returnTo" value="${back}">
         <input type="hidden" name="intent" value="${escapeHtml(intent)}">
         <input type="hidden" name="challenge" value="${escapeHtml(challenge)}">
         <input class="field code" name="code" inputmode="numeric" pattern="[0-9]*"
                autocomplete="one-time-code" maxlength="6" required autofocus
                aria-label="六位验证码" placeholder="------">
         <button class="btn" type="submit" data-busy-label="正在校验…">${intent === 'password' ? '下一步' : '进入梦序'}</button>
       </form>
       <div class="aside">
         <form method="POST" action="/auth/email/code">
           <input type="hidden" name="returnTo" value="${back}">
           <input type="hidden" name="intent" value="${escapeHtml(intent)}">
           <input type="hidden" name="email" value="${value}">
           <input type="hidden" name="challenge" value="${escapeHtml(challenge)}">
           <button class="linkish" type="submit" data-cooldown-ms="${ms(cooldownMs)}" data-busy-label="发送中…" data-idle-label="重新发送">重新发送</button>
         </form>
         <a class="linkish" href="/auth/login?step=email&intent=${escapeHtml(intent)}&returnTo=${backQuery}">换个邮箱</a>
       </div>
       <p class="expiry" data-expires-ms="${ms(expiresInMs)}">${Math.ceil(ms(expiresInMs) / 60_000)} 分钟内有效</p>`
    note = '没收到就翻一下垃圾邮件箱。'
  } else {
    // setpw
    form = `<p class="sent-to">给 <strong>${value}</strong> ${needCurrent ? '换一个密码' : '设置密码'}</p>
       <form method="POST" action="/auth/password">
         <input type="hidden" name="returnTo" value="${back}">
         ${grant ? `<input type="hidden" name="grant" value="${escapeHtml(grant)}">` : ''}
         ${needCurrent ? `<input class="field" type="password" name="current" placeholder="当前密码"
                autocomplete="current-password" maxlength="256" required autofocus aria-label="当前密码">` : ''}
         <input class="field" type="password" name="password" placeholder="新密码（至少 ${minLength} 位）"
                autocomplete="new-password" maxlength="256" required ${needCurrent ? '' : 'autofocus'}
                aria-label="新密码">
         <input class="field" type="password" name="confirm" placeholder="再输一次"
                autocomplete="new-password" maxlength="256" required aria-label="确认新密码">
         <button class="btn" type="submit" data-busy-label="正在保存…">保存并进入梦序</button>
       </form>
       <div class="aside">
         <span></span>
         <a class="linkish" href="${escapeHtml(safePath(returnTo))}">${grant ? '先不设，直接进去' : '算了，返回'}</a>
       </div>`
    note = `密码只用来登录梦序，别跟邮箱密码用同一个。`
  }

  return loginTemplate
    .replace('<!--ERROR-->', error ? `<p class="error">${escapeHtml(error)}</p>` : '')
    .replace('<!--FORM-->', form)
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

// ── 请求解析 ────────────────────────────────────────────────────────────

/**
 * 读一个 application/x-www-form-urlencoded 的表单体。
 * @throws 超过 FORM_LIMIT 或 content-type 不对时抛出。
 */
async function readForm(req) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/x-www-form-urlencoded') {
    throw Object.assign(new Error('表单格式不对'), { status: 415 })
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > FORM_LIMIT) throw Object.assign(new Error('请求体过大'), { status: 413 })
    chunks.push(chunk)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * 请求方的地址，用于按来源限流。
 *
 * 只有**直连对端是回环**时才信 `X-Forwarded-For`——否则任何人换个头就能
 * 把自己伪装成一千个来源，按来源限流当场作废。这也意味着反代必须跟网关同机
 * （README 里的 nginx 配置就是 `proxy_pass http://127.0.0.1:3000`）。
 *
 * 取**最后一跳**：nginx 的 `$proxy_add_x_forwarded_for` 是「原有的值 + 它自己
 * 看到的对端」，所以最右边那个才是反代亲眼所见、伪造不了的；左边的部分完全
 * 由客户端提供。
 */
function clientIp(req) {
  const peer = req.socket.remoteAddress ?? ''
  if (LOOPBACK.has(peer)) {
    const forwarded = req.headers['x-forwarded-for']
    const hops = String(forwarded ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (hops.length) return hops[hops.length - 1]
  }
  return peer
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
  // 本来就带不上 SameSite cookie；能走到代理那一步说明它自己拿到了票据，放行。
  // 登录那两条路由另有限流兜着，见 auth/email-code.mjs。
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

// ── 登录路由 ────────────────────────────────────────────────────────────

/**
 * 发一张会话票并跳转。三条登录路径的共同终点。
 * @param how 只进日志，用来分辨大家实际在走哪条路。
 */
function grantSession(res, email, returnTo, how) {
  const uid = uidFor(email, config.sessionSecret)
  const token = issueSession(config.sessionSecret, { sub: email, uid })
  console.log(`[gate] 登录成功 uid=${uid} ${email}（${how}）`)
  redirect(res, safePath(returnTo), {
    'set-cookie': setCookie(cookieName, token, { secure, maxAgeMs: SESSION_TTL_MS }),
  })
}

/** GET /auth/login —— 登录页。已登录的人不该看见它。 */
function handleLoginPage(req, res, url, session) {
  const returnTo = safePath(url.searchParams.get('returnTo'))
  if (session) { redirect(res, returnTo); return }
  const step = url.searchParams.get('step') === 'email' ? 'email' : 'password'
  sendHtml(res, 200, renderLogin({ step, intent: intentOf(url.searchParams.get('intent')), returnTo }))
}

/**
 * POST /auth/password/login —— 邮箱 + 密码。
 *
 * 顺序：先查准入，再验密码。反过来的话，名单外的人也能拿这个口去做密码探测，
 * 而且会白白吃掉 scrypt 那 100ms —— 那正好是一个现成的放大攻击面。
 *
 * 「密码不对」和「还没设过密码」分开说。这确实多暴露了一位信息，但本部署的
 * 准入是名单制、上一步已经明说了「这个邮箱在不在名单里」，再藏这一位没有意义，
 * 只会让一个还没设过密码的人对着一个永远失败的表单反复试。
 */
async function handlePasswordLogin(req, res) {
  const form = await readForm(req)
  const returnTo = safePath(form.get('returnTo'))
  const raw = (form.get('email') ?? '').trim()
  const email = normalizeEmail(raw)

  const fail = (error, status = 400) => sendHtml(res, status,
    renderLogin({ step: 'password', returnTo, email: email ?? raw, error }))

  if (!email) { fail('这个邮箱地址看着不太对，检查一下。'); return }
  if (!await isAdmitted(config, email)) {
    console.log(`[gate] 拒绝未授权邮箱 ${email}`)
    fail(`${raw} 还没有被授权使用梦序。\n把这个地址发给管理员，加进名单后再来。`, 403)
    return
  }

  let result
  try {
    result = await passwords.verify(email, form.get('password') ?? '')
  } catch (error) {
    if (error instanceof RateLimitError) {
      fail(`${error.message}（还要等 ${humanSeconds(error.retryAfterMs)}）`, 429)
      return
    }
    throw error
  }

  if (!result.ok) {
    if (result.reason === 'no-password') {
      fail('这个邮箱还没有设过密码。点下面「设置 / 忘记密码」，验一下邮箱就能定一个。')
      return
    }
    console.warn(`[gate] 密码不对 ${email}`)
    fail('邮箱或密码不对。')
    return
  }

  grantSession(res, email, returnTo, '密码')
}

/**
 * POST /auth/email/code —— 发验证码。
 *
 * 顺序是死的：**先查准入，再发信**。反过来的话，任何人都能让网关往任意
 * 邮箱发信，也就是拿你的域名和 SMTP 额度当免费发信机。
 */
async function handleSendCode(req, res) {
  const form = await readForm(req)
  const returnTo = safePath(form.get('returnTo'))
  const intent = intentOf(form.get('intent'))
  const raw = (form.get('email') ?? '').trim()
  const email = normalizeEmail(raw)

  if (!email) {
    sendHtml(res, 400, renderLogin({ step: 'email', intent, returnTo, error: '这个邮箱地址看着不太对，检查一下。' }))
    return
  }

  if (!await isAdmitted(config, email)) {
    // 说清楚是「没被授权」而不是含糊其辞：名单是运营方手工维护的小名单，
    // 用户看到这句话之后的动作很明确——把地址发给管理员。含糊的错误只会
    // 让人反复重试。
    //
    // 这确实构成一个「这个邮箱在不在名单里」的探测面。接受它：不接受的话
    // 就得给未授权地址也发信，那是个大得多的问题（开放发信机）。
    console.log(`[gate] 拒绝未授权邮箱 ${email}`)
    sendHtml(res, 403, renderLogin({
      step: 'email', intent, returnTo, email,
      error: `${raw} 还没有被授权使用梦序。\n把这个地址发给管理员，加进名单后再来。`,
    }))
    return
  }

  let challenge
  try {
    // 只造码、扣配额，不发信。
    challenge = codes.issue(email, clientIp(req))
  } catch (error) {
    if (error instanceof RateLimitError) {
      // 被冷却挡住时**留在第二步**。踢回第一步会顺手丢掉手上那个还活着的挑战，
      // 于是「点早了一下重发」的代价变成「刚收到的那个码作废、重填邮箱」——
      // 而这恰恰是最容易发生的一次误操作。
      const alive = codes.peek(form.get('challenge') ?? '')
      const message = `${error.message}（还要等 ${humanSeconds(error.retryAfterMs)}）`
      sendHtml(res, 429, alive && alive.email === email
        ? renderLogin({
          step: 'code', intent, returnTo, email, challenge: form.get('challenge'),
          cooldownMs: error.retryAfterMs, expiresInMs: alive.expiresAt - Date.now(),
          error: message,
        })
        : renderLogin({ step: 'email', intent, returnTo, email, error: message }))
      return
    }
    throw error
  }

  try {
    await mailer.sendLoginCode(email, challenge.code, config.code.ttlMs)
  } catch (error) {
    // 发信失败是**我们**的问题，不该扣用户的冷却。撤掉这次挑战，让他能立刻
    // 重试。给用户的话要模糊——SMTP 的原话里可能有账号信息，只进日志。
    codes.discard(challenge.challengeId)
    console.error(`[gate] 发送验证码失败 → ${email}：${error.message}`)
    if (error.reply) console.error(`[gate]   服务器原话：${error.reply}`)
    sendHtml(res, 502, renderLogin({
      step: 'email', intent, returnTo, email,
      error: '验证码没能发出去，稍等一下再试。如果一直这样，联系管理员。',
    }))
    return
  }

  console.log(`[gate] 验证码已发往 ${email}（intent=${intent}）`)
  sendHtml(res, 200, renderLogin({
    step: 'code', intent, returnTo, email, challenge: challenge.challengeId,
    cooldownMs: codes.cooldownLeft(email),
    expiresInMs: challenge.expiresAt - Date.now(),
  }))
}

/**
 * POST /auth/email/verify —— 验码。
 *
 * 验完之后去哪由 intent 决定：`login` 直接发票据进去，`password` 换一张**短时
 * 授权票**去设密码那一步（见 session.mjs 的 issueGrant，那里写了为什么不是
 * 直接复用会话票据或者让挑战多活一会儿）。
 */
async function handleVerifyCode(req, res) {
  const form = await readForm(req)
  const returnTo = safePath(form.get('returnTo'))
  const intent = intentOf(form.get('intent'))
  const challengeId = form.get('challenge') ?? ''

  const result = codes.verify(challengeId, form.get('code'))
  if (!result.ok) {
    if (result.reason === 'wrong') {
      // 挑战还活着，停在第二步让他再输一次。
      const alive = codes.peek(challengeId)
      sendHtml(res, 400, renderLogin({
        step: 'code', intent, returnTo, challenge: challengeId, email: alive?.email ?? '',
        cooldownMs: alive ? codes.cooldownLeft(alive.email) : 0,
        expiresInMs: alive ? alive.expiresAt - Date.now() : 0,
        error: `验证码不对，还能再试 ${result.attemptsLeft} 次。`,
      }))
      return
    }
    // expired / dead：挑战没了，只能从第一步重来。
    sendHtml(res, 400, renderLogin({
      step: 'email', intent, returnTo,
      error: '验证码已失效（过期、用过，或者错的次数太多），重新发一个。',
    }))
    return
  }

  // 从发码到验码之间管理员可能刚好把人从名单里划掉。这里再查一次，好让他
  // 当场看到明确的话，而不是拿着票据在下一个请求上被静默弹回登录页。
  if (!await isAdmitted(config, result.email)) {
    sendHtml(res, 403, renderLogin({
      step: 'email', intent, returnTo,
      error: `${result.email} 的授权已经被取消了。`,
    }))
    return
  }

  if (intent === 'password') {
    sendHtml(res, 200, renderLogin({
      step: 'setpw', returnTo, email: result.email,
      grant: issueGrant(config.sessionSecret, { sub: result.email, purpose: 'set-password' }),
      needCurrent: false,   // 刚证明过邮箱所有权，这就是「忘了密码」的出口
    }))
    return
  }

  grantSession(res, result.email, returnTo, '验证码')
}

/**
 * GET /auth/password —— 设置 / 修改密码页。
 *
 * 已登录的人从账号浮层进来走这条。没登录就先去验邮箱（那条路会带一张短票
 * 回到同一个表单）。
 */
async function handlePasswordPage(req, res, url, session) {
  const returnTo = safePath(url.searchParams.get('returnTo'))
  if (!session) {
    redirect(res, `/auth/login?step=email&intent=password&returnTo=${encodeURIComponent(returnTo)}`)
    return
  }
  sendHtml(res, 200, renderLogin({
    step: 'setpw', returnTo, email: session.sub,
    needCurrent: await passwords.has(session.sub),
  }))
}

/**
 * POST /auth/password —— 落定新密码。
 *
 * 两条授权来源，缺一条这个口就有洞：
 *
 *   · **短时授权票**（刚走完验证码那条路）——它本身就是「我拥有这个邮箱」的
 *     证明，所以不再要当前密码，这正是「忘了密码」的出口；
 *   · **会话票据**（已经登录着）——这时候如果已经设过密码，**必须**验当前
 *     密码。少了这一条，任何拿到一个已登录浏览器的人（借用三十秒的笔记本）
 *     就能把密码改成自己的，把真正的主人锁在外面。
 */
async function handleSetPassword(req, res, session) {
  const form = await readForm(req)
  const returnTo = safePath(form.get('returnTo'))
  const grantToken = form.get('grant') ?? ''
  const grant = grantToken ? readGrant(config.sessionSecret, grantToken, 'set-password') : null

  // 两张票同时在、指的却不是同一个人：不猜谁对，直接拒。正常流程里出不来。
  if (grant && session && grant.sub !== session.sub) {
    sendHtml(res, 400, renderLogin({ step: 'password', returnTo, error: '这个链接和当前登录的账号对不上，重新来一次。' }))
    return
  }

  const email = grant?.sub ?? session?.sub ?? ''
  if (!email) {
    // 短票过期了（十五分钟）或者会话没了。
    sendHtml(res, 401, renderLogin({
      step: 'email', intent: 'password', returnTo,
      error: '这一步的授权已经过期了，重新验一次邮箱。',
    }))
    return
  }
  if (!await isAdmitted(config, email)) {
    sendHtml(res, 403, renderLogin({ step: 'password', returnTo, error: `${email} 的授权已经被取消了。` }))
    return
  }

  const hasPassword = await passwords.has(email)
  const needCurrent = !grant && hasPassword
  const again = (error, status = 400) => sendHtml(res, status, renderLogin({
    step: 'setpw', returnTo, email, grant: grantToken, needCurrent, error,
  }))

  if (needCurrent) {
    let check
    try {
      check = await passwords.verify(email, form.get('current') ?? '')
    } catch (error) {
      if (error instanceof RateLimitError) {
        again(`${error.message}（还要等 ${humanSeconds(error.retryAfterMs)}）`, 429)
        return
      }
      throw error
    }
    if (!check.ok) { again('当前密码不对。'); return }
  }

  const password = form.get('password') ?? ''
  if (password !== (form.get('confirm') ?? '')) { again('两次输入的新密码不一样。'); return }
  const problem = passwords.check(password)
  if (problem) { again(problem); return }

  await passwords.set(email, password)
  console.log(`[gate] ${hasPassword ? '修改' : '设置'}密码 ${email}`)

  // 走短票那条路进来的人此刻还没有会话，顺手把他放进去——他刚证明了两件事，
  // 再让他回去登录一次是没有道理的。已经登录着的人保持原票据。
  if (session) { redirect(res, returnTo); return }
  grantSession(res, email, returnTo, '设密码')
}

/**
 * GET /auth/whoami —— 「我是谁」。
 *
 * 存在的理由是一条刻意的取舍：**邮箱不下发到实例**。`users.mjs` 的 uidFor
 * 解释过为什么——不让真实地址出现在文件路径、日志和 `ps` 的输出里。所以界面上
 * 那个「账号」入口不能靠环境变量把邮箱传进 dsh 实例，只能让浏览器**直接问网关**：
 * 请求带着同一个会话 cookie，网关在代理之前就把它接下来了，实例全程看不到。
 *
 * 未登录回 401 而不是空对象：调用方是脚本，含糊的成功比明确的失败难处理。
 * 没有 CORS 头，所以跨站页面发得出请求也读不到响应。
 */
async function handleWhoami(req, res, session) {
  if (!session) {
    res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ error: 'unauthenticated' }))
    return
  }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({
    email: session.sub,
    // 票据什么时候到期。界面上写「登录状态保持到 X」比写「7 天」准确——活跃
    // 用户会被续签，这个数字是会往后走的。
    expiresAt: session.exp,
    // 有没有设过密码。界面据此在「设置密码」和「修改密码」之间选词。
    hasPassword: await passwords.has(session.sub),
    // 名单是每次请求都查的，能走到这里就说明还在名单上。给界面一个明确的字段，
    // 省得它去猜。
    admitted: true,
  }))
}

/** /auth/logout —— 清票据。实例不动，留给空闲回收去收。 */
function handleLogout(req, res) {
  redirect(res, '/', { 'set-cookie': clearCookie(cookieName, { secure }) })
}

// ── 主处理器 ────────────────────────────────────────────────────────────

/** 只接受 POST 的那几条登录路由。 */
const POST_ROUTES = new Map([
  ['/auth/email/code', (req, res) => handleSendCode(req, res)],
  ['/auth/email/verify', (req, res) => handleVerifyCode(req, res)],
  ['/auth/password/login', (req, res) => handlePasswordLogin(req, res)],
  ['/auth/password', (req, res, session) => handleSetPassword(req, res, session)],
])

async function onRequest(req, res) {
  let url
  try { url = new URL(req.url, config.publicOrigin) }
  catch { res.writeHead(400).end('bad request'); return }

  const path = url.pathname

  // 登录页要有图标，而它跑在鉴权之前，所以这一条自己接。
  if (path === '/favicon.svg' && faviconSvg) {
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' })
    res.end(faviconSvg)
    return
  }

  // 计量代理排在**所有**鉴权之前。它的调用方是网关自己 spawn 的 dsh 实例，
  // 不是浏览器：没有 cookie、没有 Origin，走不了下面任何一道。身份由
  // Authorization 里的一次性 token 认定（见 meter/proxy.mjs）。
  //
  // 另外钉一道回环围栏：这个端点只服务本机的实例，公网来的请求连试 token 的
  // 机会都不该有。反代同机部署，所以真实用户的请求对端也是回环——这一道挡的
  // 是「网关自己被直接暴露到公网」的情形，不是替代 token 校验。
  if (path === METER_PREFIX || path.startsWith(`${METER_PREFIX}/`)) {
    if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    if (meterProxy && await meterProxy.handle(req, res, path)) return
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('metering is off')
    return
  }

  // Origin 校验挪到了登录路由**前面**（微信那版是在后面）。理由：现在的登录
  // 是两个 POST，它们本身就是需要防跨站发起的写操作——发验证码会真的发一封
  // 信出去，验码会种 cookie。放在后面等于把这两条漏在防线外。
  if (!assertSameOrigin(req)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('cross-origin request refused')
    return
  }

  const session = await authenticate(req)

  // `/healthz` 分两档，档位由**有没有票据**决定。
  //
  // 探活的那一档（systemd / 负载均衡 / uptime 监控）不需要登录，也不该需要，
  // 但它只回 `{ ok: true }`。详情那一档里有在线人数、每个人的 uid 和实例的
  // 内部端口——那是运营信息，而套上 nginx 之后 `/healthz` 是**公网可读的**，
  // 不该白送给任何人。
  if (path === '/healthz') {
    const body = session
      ? {
        ok: true,
        mail: config.mail.transport,
        codes: codes.describe(),
        accounts: await passwords.describe(),
        instances: supervisor.describe(),
        meter: config.meter.enabled
          ? { enabled: true, pricing: pricing.version, verified: pricing.verified }
          : { enabled: false },
      }
      : { ok: true }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body, null, 2))
    return
  }

  // 登录相关的路由排在鉴权兜底**之前**——没登录的人要走的正是这几条。
  if (path === '/auth/login') { handleLoginPage(req, res, url, session); return }
  if (path === '/auth/logout') { handleLogout(req, res); return }
  if (path === '/auth/whoami') { await handleWhoami(req, res, session); return }
  if (path === '/auth/password' && req.method === 'GET') {
    await handlePasswordPage(req, res, url, session)
    return
  }

  // 用量后台。必须排在下面的实例代理**前面**，否则 /admin 会被当成普通页面
  // 转给用户自己的 dsh 实例（那边只会回一个 404，看起来像后台没做出来）。
  // 非管理员一律 404，见 admin.mjs 里为什么不用 403。
  if (path === '/admin' || path.startsWith('/admin/')) {
    if (await admin.handle(req, res, url, session)) return
  }

  // 运营端。同样必须排在实例代理前面，同样对非管理员回 404（见 ops.mjs）。
  if (path === '/ops' || path.startsWith('/ops/')) {
    if (await ops.handle(req, res, url, session)) return
  }

  // 画布。所有登录用户可用。
  if (path === '/canvas' || path.startsWith('/canvas/')) {
    if (await canvas.handle(req, res, url, session)) return
  }

  // 非幂等的那几条。用 Map 而不是普通对象：`path` 完全由请求方控制，对象查表
  // 会把 `__proto__` / `constructor` 这种键当成命中。
  const handler = POST_ROUTES.get(path)
  if (handler) {
    if (req.method !== 'POST') {
      res.writeHead(405, {
        'content-type': 'text/plain; charset=utf-8',
        allow: path === '/auth/password' ? 'GET, POST' : 'POST',
      })
      res.end('method not allowed')
      return
    }
    try {
      await handler(req, res, session)
    } catch (error) {
      if (error.status) { res.writeHead(error.status, { 'content-type': 'text/plain; charset=utf-8' }); res.end(error.message); return }
      throw error
    }
    return
  }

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
      sendHtml(res, 200, renderLogin({ step: 'email', returnTo: url.pathname + url.search }))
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
  console.log(`[gate] 发信通道 ${mailer.describe()}`)
  console.log(`[gate] 验证码 ${Math.round(config.code.ttlMs / 60_000)} 分钟有效，最多错 ${config.code.maxAttempts} 次；`
    + `同一邮箱 ${Math.round(config.code.resendMs / 1000)} 秒一次、每小时 ${config.code.hourlyPerEmail} 次`)
  console.log(`[gate] 最大并发实例=${config.maxInstances}  空闲回收=${Math.round(config.idleTimeoutMs / 60000)} 分钟`)
  console.log(`[gate] 用户目录=${config.usersRoot}  模板 profile=${config.templateHome}/profiles/web`)
  if (config.mail.transport === 'console') {
    console.warn('[gate] ⚠️  MENGXU_MAIL_TRANSPORT=console —— 验证码只打进这里的日志，不会真的发出去')
  }
  if (config.openRegistration) {
    console.warn('[gate] ⚠️  MENGXU_OPEN_REGISTRATION=1 —— 任何人填任何邮箱都能收到码、都能进，'
      + '并且能消耗你的方舟额度和发信额度')
  } else if (size === 0) {
    console.warn(`[gate] ⚠️  准入名单为空，现在谁都进不来。往 ${config.allowlistPath} 里一行一个邮箱加人。`)
  } else {
    console.log(`[gate] 准入名单 ${size} 人（${config.allowlistPath}）`)
  }

  // 运营端跟计量无关，所以这条不放进下面那个 meter.enabled 分支里。
  if (config.admins.size > 0) {
    console.log(`[gate] 运营端 ${config.publicOrigin}/ops （资产库=${config.assets.dbPath}，首次打开才落盘）`)
  }
  console.log(`[gate] 画布 ${config.publicOrigin}/canvas （所有登录用户可用）`)

  if (!config.meter.enabled) {
    console.warn('[gate] ⚠️  MENGXU_METER=0 —— 不记账，/admin 打不开东西，密钥直接下发给实例')
  } else {
    console.log(`[gate] 计量已开：账本=${config.meter.dbPath}  价目表=${config.meter.pricingFile}`)
    if (!pricing.verified) {
      console.warn(`[gate] ⚠️  价目表「${pricing.version}」未标记 verified —— 用量照记，`
        + `金额按 0 或未核对的单价算。${pricing.problem ?? ''}`.trim())
    }
    if (config.admins.size === 0) {
      console.warn('[gate] ⚠️  MENGXU_ADMINS 为空 —— /admin 谁都进不去。设成你自己的登录邮箱。')
    } else {
      console.log(`[gate] 用量后台 ${config.publicOrigin}/admin （${config.admins.size} 个管理员）`)
    }
    // 保留期清理：只在启动时跑一次。什么时候清是运营决定，不该有个定时器
    // 在后台悄悄删账。
    if (config.meter.retentionDays > 0 && meterStore) {
      const cut = Date.now() - config.meter.retentionDays * 86400_000
      const removed = meterStore.prune(cut)
      if (removed) console.log(`[gate] 清掉 ${removed} 条超过 ${config.meter.retentionDays} 天的账`)
    }
  }
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n[gate] 收到 ${signal}，正在关闭全部实例……`)
    server.close()
    codes.stop()
    supervisor.shutdown().then(() => { meterStore?.close(); process.exit(0) }, () => process.exit(1))
  })
}
