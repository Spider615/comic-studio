/**
 * 网关配置 —— 全部来自环境变量，启动时一次性校验完。
 *
 * 为什么把校验放在启动而不是用到时才报错：这一层是**门禁**。一个拼错的
 * MENGXU_SESSION_SECRET 或者忘了设的 MENGXU_PUBLIC_ORIGIN，不会让服务起不来，
 * 只会让门禁悄悄失效——那是最糟的失败方向。所以这里的姿态是：缺一样就拒绝
 * 启动，并把缺的那样的名字打出来。
 *
 * 发信配置也一样：SMTP 口令拼错的表现是「用户点了发送验证码，页面转一下，
 * 说发送失败」——等到那时候才发现，比启动就拒绝糟得多。所以能在启动期校验
 * 的（主机名、端口、加密方式、From 的格式）一律在启动期校验。真连得上连不上
 * 只有发第一封信才知道，那一层靠 `npm run gate -- --mail-test you@example.com`。
 */
import { resolve, join, sep } from 'node:path'
import { homedir } from 'node:os'

/** 读一个必填变量，缺了就攒进 problems。 */
function required(env, name, problems, hint) {
  const value = env[name]?.trim()
  if (!value) { problems.push(`${name} 未设置 —— ${hint}`); return '' }
  return value
}

function optional(env, name, fallback) {
  const value = env[name]?.trim()
  return value ? value : fallback
}

/**
 * 读一个正整数。
 * @param bounds 可选的 { min, max }；越界跟非整数一样算配置错误，不是悄悄夹紧。
 */
function integer(env, name, fallback, problems, bounds = {}) {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) { problems.push(`${name} 必须是正整数，收到 ${JSON.stringify(raw)}`); return fallback }
  if (bounds.min !== undefined && n < bounds.min) { problems.push(`${name} 不能小于 ${bounds.min}，收到 ${n}`); return fallback }
  if (bounds.max !== undefined && n > bounds.max) { problems.push(`${name} 不能大于 ${bounds.max}，收到 ${n}`); return fallback }
  return n
}

function choice(env, name, allowed, fallback, problems) {
  const raw = optional(env, name, fallback)
  if (!allowed.includes(raw)) {
    problems.push(`${name} 只能是 ${allowed.join(' / ')}，收到 ${JSON.stringify(raw)}`)
    return fallback
  }
  return raw
}

/**
 * 邮箱地址的合法形状。
 *
 * 故意宽松（不追 RFC 5322 那套注释和引号语法），但有两条是**硬的**：
 *   · 不许出现空白字符 —— \r 和 \n 混进来就是邮件头注入，能给同一封信塞进
 *     额外的 Bcc/Subject；
 *   · 不许出现 , < > " —— 它们是 From/To 头里的结构字符。
 * 这两条在这里挡掉，比在拼头的时候再想起来靠谱。
 */
const EMAIL_SHAPE = /^[^\s@,<>"]+@[^\s@,<>".]+(\.[^\s@,<>".]+)+$/

/** 邮箱形状合法吗。长度上限按 RFC 5321 的 254。 */
export function looksLikeEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL_SHAPE.test(value)
}

/**
 * 拆 `名字 <addr@host>` 或者裸 `addr@host`。
 * @returns { name, address } —— name 可能是空串。address 非法时返回 null。
 */
export function parseMailbox(raw) {
  const text = String(raw ?? '').trim()
  const angled = /^(.*)<([^<>]+)>$/.exec(text)
  const name = angled ? angled[1].trim().replace(/^"(.*)"$/, '$1') : ''
  const address = (angled ? angled[2] : text).trim()
  if (!looksLikeEmail(address)) return null
  // 名字里的换行同样是注入面，直接判非法而不是偷偷剥掉。
  if (/[\r\n]/.test(name)) return null
  return { name, address }
}

/** publicOrigin 指着本机吗。console 发信通道靠这一条判「这是开发机」。 */
function isLoopbackOrigin(origin) {
  try {
    const { hostname } = new URL(origin)
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]' || hostname === '::1'
  } catch { return false }
}

/**
 * 解析并校验配置。
 * @param env 环境变量映射，默认 process.env。
 * @returns 冻结的配置对象。
 * @throws 任何一项不合法时抛出，消息里列全所有问题（不是只报第一个）。
 */
export function loadConfig(env = process.env) {
  const problems = []

  // ── 门禁自己的监听地址 ────────────────────────────────────────────────
  // 默认绑回环：正式部署时前面还应该有 nginx/Caddy 管 TLS。真要让网关直接
  // 对外，显式设 MENGXU_GATE_HOST=0.0.0.0，别让它成为默认。
  const host = optional(env, 'MENGXU_GATE_HOST', '127.0.0.1')
  const port = integer(env, 'MENGXU_GATE_PORT', 3000, problems, { max: 65535 })

  // ── 公开身份 ──────────────────────────────────────────────────────────
  // 两处用它：验证码邮件里写的站点地址，以及校验请求的 Origin。
  // 必须带 scheme、不带尾斜杠，例如 https://mengxu.example.com
  const publicOriginRaw = required(env, 'MENGXU_PUBLIC_ORIGIN', problems,
    '形如 https://mengxu.example.com，CSRF 校验和验证码邮件里的站点地址都要用它')
  let publicOrigin = ''
  if (publicOriginRaw) {
    try {
      const u = new URL(publicOriginRaw)
      if (u.pathname !== '/' || u.search || u.hash) problems.push('MENGXU_PUBLIC_ORIGIN 只能是 scheme://host[:port]，不要带路径或查询串')
      publicOrigin = u.origin
    } catch { problems.push(`MENGXU_PUBLIC_ORIGIN 不是合法 URL：${JSON.stringify(publicOriginRaw)}`) }
  }

  // ── 会话签名密钥 ──────────────────────────────────────────────────────
  // 32 字节起。换掉它 = 让所有人重新登录，这是刻意的：它同时也是紧急下线开关。
  const sessionSecret = required(env, 'MENGXU_SESSION_SECRET', problems,
    "至少 32 字符的随机串（node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"）")
  if (sessionSecret && sessionSecret.length < 32) problems.push('MENGXU_SESSION_SECRET 太短，至少 32 字符')

  // ── 发信通道 ──────────────────────────────────────────────────────────
  // 身份来自「你能收到发到这个邮箱的信」，所以发信通道是认证链路的一环，不是
  // 周边设施：它挂了 = 谁都登不进来。
  const mail = loadMailConfig(env, problems, publicOrigin)

  // ── 验证码策略 ────────────────────────────────────────────────────────
  // 六位数字 = 一百万种可能。单看熵不算高，撑得住是靠三条一起：短有效期、
  // 错几次就作废整个挑战、同一邮箱有发送冷却和小时配额。改任何一条之前先想
  // 清楚剩下两条还够不够。
  const code = Object.freeze({
    ttlMs: integer(env, 'MENGXU_CODE_TTL_MS', 10 * 60_000, problems, { min: 60_000, max: 30 * 60_000 }),
    resendMs: integer(env, 'MENGXU_CODE_RESEND_MS', 60_000, problems, { min: 5_000, max: 10 * 60_000 }),
    maxAttempts: integer(env, 'MENGXU_CODE_MAX_ATTEMPTS', 5, problems, { min: 1, max: 20 }),
    hourlyPerEmail: integer(env, 'MENGXU_CODE_HOURLY_PER_EMAIL', 5, problems, { min: 1, max: 100 }),
    hourlyPerIp: integer(env, 'MENGXU_CODE_HOURLY_PER_IP', 20, problems, { min: 1, max: 1000 }),
  })

  // ── 密码 ──────────────────────────────────────────────────────────────
  // 密码是第二条登录路径，验证码那条永远在（它同时也是「忘了密码」的出口）。
  const password = Object.freeze({
    minLength: integer(env, 'MENGXU_PASSWORD_MIN', 8, problems, { min: 6, max: 64 }),
    maxFailures: integer(env, 'MENGXU_LOGIN_MAX_FAILURES', 10, problems, { min: 3, max: 100 }),
  })

  // ── 每用户实例 ────────────────────────────────────────────────────────
  const usersRoot = resolve(optional(env, 'MENGXU_USERS_ROOT', join(homedir(), '.mengxu', 'users')))
  const templateHome = resolve(optional(env, 'MENGXU_TEMPLATE_HOME', join(homedir(), '.dsh')))
  // dsh 的启动目录。它决定 launcher 读哪个 node_modules/.bin/dsh，也是实例的
  // 默认工作区根。就是本仓库。
  const harnessDir = resolve(optional(env, 'MENGXU_HARNESS_DIR', resolve(import.meta.dirname, '..')))

  const maxInstances = integer(env, 'MENGXU_MAX_INSTANCES', 8, problems)
  const idleTimeoutMs = integer(env, 'MENGXU_IDLE_TIMEOUT_MS', 30 * 60_000, problems)
  const bootTimeoutMs = integer(env, 'MENGXU_BOOT_TIMEOUT_MS', 90_000, problems)
  const portBase = integer(env, 'MENGXU_PORT_BASE', 31000, problems, { max: 64000 })

  // ── 准入白名单 ────────────────────────────────────────────────────────
  // 默认**关闭准入**：名单文件不存在或为空 = 谁都进不来。跟 chat-lockdown 一个
  // 姿态。理由不是洁癖——出图出片按张按秒计费，"填个邮箱即用" 等于把方舟额度
  // 开放给任何拿到链接的人。要开放注册，显式设 MENGXU_OPEN_REGISTRATION=1。
  //
  // 换成邮箱登录之后名单还多了一重身份：**发信收件人的白名单**。验证码只发
  // 给名单上的地址，所以网关不会被人拿去往任意邮箱发信（见 server.mjs 的
  // handleSendCode：先查准入，再发信，顺序不能反）。
  const allowlistPath = resolve(optional(env, 'MENGXU_ALLOWLIST', join(usersRoot, 'allowlist.txt')))
  const openRegistration = optional(env, 'MENGXU_OPEN_REGISTRATION', '') === '1'

  // ── 账号库（密码哈希）────────────────────────────────────────────────
  // 默认落在 usersRoot **下面**、但在所有 home **外面**（home 是
  // usersRoot/<uid>/）。这个位置不是随便挑的：放进任何一个 home 就等于把口令
  // 哈希交给那个人的 dsh 实例，理由见 auth/passwords.mjs 的文件头。
  const accountsFile = resolve(optional(env, 'MENGXU_ACCOUNTS_FILE', join(usersRoot, 'accounts.json')))
  if (accountsFile.startsWith(join(usersRoot, '')) && accountsFile.split(sep).length > usersRoot.split(sep).length + 1) {
    problems.push(`MENGXU_ACCOUNTS_FILE 不能放在某个用户的 home 里（${accountsFile}）—— 那个目录是那个人 dsh 实例的 $DSH_HOME，实例读得到也改得了`)
  }

  // ── 透传给每个实例的密钥 ──────────────────────────────────────────────
  // credentials-local 的 env 层优先级**最高**且 writable:false，所以在这里注入
  // 等于：全员共用运营方的 key，用户在 Settings 里既看不到明文也改不掉。
  //
  // 注意 SMTP 那几个变量**不在**这份名单里，也不该加进去：dsh 实例会跑 agent、
  // 会 spawn ffmpeg，没有任何理由让它够得着运营方的发信口令。
  const passthroughEnv = {}
  for (const name of PASSTHROUGH_ENV_NAMES) {
    const value = env[name]
    if (value !== undefined && value !== '') passthroughEnv[name] = value
  }

  if (problems.length) {
    throw new Error(`网关配置有 ${problems.length} 处问题：\n  - ${problems.join('\n  - ')}`)
  }

  return Object.freeze({
    host, port, publicOrigin, sessionSecret,
    mail, code,
    usersRoot, templateHome, harnessDir, accountsFile, password,
    maxInstances, idleTimeoutMs, bootTimeoutMs, portBase,
    allowlistPath, openRegistration,
    passthroughEnv: Object.freeze(passthroughEnv),
  })
}

/**
 * 发信那一段的配置。
 *
 * 两个 transport：
 *   · `smtp`   —— 真发。见 mailer/smtp.mjs（自己写的最小客户端，零依赖）。
 *   · `console` —— 把验证码打进网关日志。用来在还没配好邮箱的时候先跑通
 *                 「填邮箱 → 验码 → 起实例 → 隔离」这四层。
 *
 * console 被一道**启动期**闸挡着：MENGXU_PUBLIC_ORIGIN 必须指向回环。
 * 挑这个条件而不是「网关绑回环」，是因为正式部署里网关**本来就**绑回环
 * （前面是 nginx），拿绑定地址当判据等于没判。公开地址是不是 127.0.0.1，
 * 才真的能区分开发机和线上。
 */
function loadMailConfig(env, problems, publicOrigin) {
  const transport = choice(env, 'MENGXU_MAIL_TRANSPORT', ['smtp', 'console'], 'smtp', problems)

  if (transport === 'console' && publicOrigin && !isLoopbackOrigin(publicOrigin)) {
    problems.push('MENGXU_MAIL_TRANSPORT=console 只能配回环的 MENGXU_PUBLIC_ORIGIN —— '
      + '它把验证码打进日志而不是发出去，线上用等于所有人都登不进来')
  }

  const smtpPort = integer(env, 'MENGXU_SMTP_PORT', 465, problems, { max: 65535 })
  // 加密方式默认按端口猜，猜得对的时候没人需要知道有这个变量：
  //   465 = 一连上就是 TLS（implicit / SMTPS）
  //   587 / 25 = 先明文握手，再 STARTTLS 升级
  const secureDefault = smtpPort === 465 ? 'implicit' : 'starttls'
  const security = choice(env, 'MENGXU_SMTP_SECURITY', ['implicit', 'starttls', 'none'], secureDefault, problems)

  const smtpHost = transport === 'smtp'
    ? required(env, 'MENGXU_SMTP_HOST', problems, '形如 smtp.exmail.qq.com')
    : optional(env, 'MENGXU_SMTP_HOST', '')

  // 明文 SMTP 只允许打到本机（mailhog / mailpit 这类开发用的收信器）。
  // 往公网明文发 = 口令和验证码在链路上裸奔。
  if (security === 'none' && smtpHost && !['127.0.0.1', 'localhost', '::1'].includes(smtpHost)) {
    problems.push(`MENGXU_SMTP_SECURITY=none 只能配本机的 SMTP（收到 ${smtpHost}）—— 明文发信会把口令和验证码一起裸奔出去`)
  }

  const user = optional(env, 'MENGXU_SMTP_USER', '')
  const pass = optional(env, 'MENGXU_SMTP_PASS', '')
  // 要么都给（走 AUTH），要么都不给（内网 relay 常见）。只给一半必然是配漏了。
  if (transport === 'smtp' && Boolean(user) !== Boolean(pass)) {
    problems.push('MENGXU_SMTP_USER 和 MENGXU_SMTP_PASS 要么都设、要么都不设（不设 = 不做 AUTH，只适合本机/内网 relay）')
  }

  // From 默认就是登录用的那个账号——绝大多数服务商也只允许发件人等于账号。
  const fromRaw = optional(env, 'MENGXU_MAIL_FROM', user ? `梦序 <${user}>` : '')
  let from = null
  if (transport === 'smtp' || fromRaw) {
    if (!fromRaw) {
      problems.push('MENGXU_MAIL_FROM 未设置 —— 形如 `梦序 <no-reply@example.com>`（设了 MENGXU_SMTP_USER 的话默认取它）')
    } else {
      from = parseMailbox(fromRaw)
      if (!from) problems.push(`MENGXU_MAIL_FROM 不是合法的发件人：${JSON.stringify(fromRaw)}（形如 \`梦序 <no-reply@example.com>\`）`)
    }
  }
  if (!from) from = { name: '梦序', address: 'no-reply@localhost' }

  return Object.freeze({
    transport,
    host: smtpHost,
    port: smtpPort,
    security,
    user,
    pass,
    from: Object.freeze(from),
    timeoutMs: integer(env, 'MENGXU_SMTP_TIMEOUT_MS', 20_000, problems, { min: 1_000, max: 120_000 }),
  })
}

/**
 * 转发给每个 dsh 实例的环境变量名单。
 *
 * 是**白名单**不是黑名单：网关进程自己的环境里可能有别的东西（部署密钥、
 * 发信口令），不该随手漏进一个会跑 agent 的子进程。加了新的生成能力，
 * 记得往这里加一行。
 */
export const PASSTHROUGH_ENV_NAMES = [
  'DEEPSEEK_API_KEY',
  'ARK_API_KEY',
  'JCAIGC_API_KEY',
  'S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKET', 'S3_REGION', 'S3_PUBLIC_BASE_URL',
  'COMIC_SCRIPT_PROVIDER', 'COMIC_SCRIPT_MODEL',
  // ffmpeg 的四条绝对路径。**靠 PATH 兜不住**，两条独立的理由：
  //   · 本机的 /opt/homebrew/bin/ffmpeg 是常规版，没编 libass/libfreetype，
  //     subtitles / ass / drawtext 三个 filter 全缺；能用的是 keg-only 的
  //     ffmpeg-full，它按设计就不在 PATH 上（不能顶掉别的服务在用的那个）。
  //   · comic-studio 那套的默认值是 $DSH_HOME/comic-studio/bin/ffmpeg —— 一个
  //     每个用户 home 里都不存在的路径，根本不查 PATH。
  // 漏了这四条的症状是「出图出片都正常，最后烧字幕那一步失败」，而且只在
  // 网关后面出现（`npm run web` 是继承整个 .env 的，看不出来）。
  'FFMPEG_BIN', 'FFPROBE_BIN', 'COMIC_FFMPEG_BIN', 'COMIC_FFPROBE_BIN',
]
