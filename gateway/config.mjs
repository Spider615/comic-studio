/**
 * 网关配置 —— 全部来自环境变量，启动时一次性校验完。
 *
 * 为什么把校验放在启动而不是用到时才报错：这一层是**门禁**。一个拼错的
 * MENGXU_SESSION_SECRET 或者忘了设的 MENGXU_PUBLIC_ORIGIN，不会让服务起不来，
 * 只会让门禁悄悄失效——那是最糟的失败方向。所以这里的姿态是：缺一样就拒绝
 * 启动，并把缺的那样的名字打出来。
 */
import { resolve, join } from 'node:path'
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

function integer(env, name, fallback, problems) {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) { problems.push(`${name} 必须是正整数，收到 ${JSON.stringify(raw)}`); return fallback }
  return n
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
  const port = integer(env, 'MENGXU_GATE_PORT', 3000, problems)

  // ── 公开身份 ──────────────────────────────────────────────────────────
  // 两处用它：拼微信的 redirect_uri，以及校验请求的 Origin/Referer。
  // 必须带 scheme、不带尾斜杠，例如 https://mengxu.example.com
  const publicOriginRaw = required(env, 'MENGXU_PUBLIC_ORIGIN', problems,
    '形如 https://mengxu.example.com，微信回调和 CSRF 校验都要用它')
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

  // ── 身份提供方 ────────────────────────────────────────────────────────
  const provider = optional(env, 'MENGXU_AUTH_PROVIDER', 'wechat-open')
  if (!['wechat-open', 'dev-stub'].includes(provider)) {
    problems.push(`MENGXU_AUTH_PROVIDER 只能是 wechat-open 或 dev-stub，收到 ${JSON.stringify(provider)}`)
  }

  // subject：拿微信返回的哪个字段当身份。这是**一次性**决定——它是 uid 的
  // 输入，换一个字段等于所有人的目录名全变，每个人都会拿到一份空的梦序。
  // 默认 openid：网站应用下它必然返回。unionid 只在你还有别的微信应用、要
  // 跨应用认人时才值得换，而且要在第一个用户登录之前换。
  const wechat = { appId: '', appSecret: '', subject: optional(env, 'MENGXU_WECHAT_SUBJECT', 'openid') }
  if (!['openid', 'unionid'].includes(wechat.subject)) {
    problems.push(`MENGXU_WECHAT_SUBJECT 只能是 openid 或 unionid，收到 ${JSON.stringify(wechat.subject)}`)
  }
  if (provider === 'wechat-open') {
    wechat.appId = required(env, 'WECHAT_OPEN_APPID', problems, '微信开放平台「网站应用」的 AppID')
    wechat.appSecret = required(env, 'WECHAT_OPEN_SECRET', problems, '微信开放平台「网站应用」的 AppSecret')
  }

  // dev-stub 是个**没有认证**的后门：输入昵称就进。它只在两个条件同时成立时
  // 才允许启用——显式选了它，且网关绑在回环上。否则等于把门拆了还挂个牌子。
  if (provider === 'dev-stub' && host !== '127.0.0.1' && host !== 'localhost') {
    problems.push('MENGXU_AUTH_PROVIDER=dev-stub 只能配 MENGXU_GATE_HOST=127.0.0.1 —— 它不做任何身份校验，不能对外')
  }

  // ── 每用户实例 ────────────────────────────────────────────────────────
  const usersRoot = resolve(optional(env, 'MENGXU_USERS_ROOT', join(homedir(), '.mengxu', 'users')))
  const templateHome = resolve(optional(env, 'MENGXU_TEMPLATE_HOME', join(homedir(), '.dsh')))
  // dsh 的启动目录。它决定 launcher 读哪个 node_modules/.bin/dsh，也是实例的
  // 默认工作区根。就是本仓库。
  const harnessDir = resolve(optional(env, 'MENGXU_HARNESS_DIR', resolve(import.meta.dirname, '..')))

  const maxInstances = integer(env, 'MENGXU_MAX_INSTANCES', 8, problems)
  const idleTimeoutMs = integer(env, 'MENGXU_IDLE_TIMEOUT_MS', 30 * 60_000, problems)
  const bootTimeoutMs = integer(env, 'MENGXU_BOOT_TIMEOUT_MS', 90_000, problems)
  const portBase = integer(env, 'MENGXU_PORT_BASE', 31000, problems)

  // ── 准入白名单 ────────────────────────────────────────────────────────
  // 默认**关闭准入**：名单文件不存在或为空 = 谁都进不来。跟 chat-lockdown 一个
  // 姿态。理由不是洁癖——出图出片按张按秒计费，"扫码即用" 等于把方舟额度开放
  // 给任何拿到链接的人。要开放注册，显式设 MENGXU_OPEN_REGISTRATION=1。
  const allowlistPath = resolve(optional(env, 'MENGXU_ALLOWLIST', join(usersRoot, 'allowlist.txt')))
  const openRegistration = optional(env, 'MENGXU_OPEN_REGISTRATION', '') === '1'

  // ── 透传给每个实例的密钥 ──────────────────────────────────────────────
  // credentials-local 的 env 层优先级**最高**且 writable:false，所以在这里注入
  // 等于：全员共用运营方的 key，用户在 Settings 里既看不到明文也改不掉。
  const passthroughEnv = {}
  for (const name of PASSTHROUGH_ENV_NAMES) {
    const value = env[name]
    if (value !== undefined && value !== '') passthroughEnv[name] = value
  }

  if (problems.length) {
    throw new Error(`网关配置有 ${problems.length} 处问题：\n  - ${problems.join('\n  - ')}`)
  }

  return Object.freeze({
    host, port, publicOrigin, sessionSecret, provider, wechat,
    usersRoot, templateHome, harnessDir,
    maxInstances, idleTimeoutMs, bootTimeoutMs, portBase,
    allowlistPath, openRegistration,
    passthroughEnv: Object.freeze(passthroughEnv),
    // 回调地址。开放平台后台的「授权回调域」必须覆盖它的 host。
    redirectUri: `${publicOrigin}/auth/callback`,
  })
}

/**
 * 转发给每个 dsh 实例的环境变量名单。
 *
 * 是**白名单**不是黑名单：网关进程自己的环境里可能有别的东西（部署密钥、
 * 数据库口令），不该随手漏进一个会跑 agent 的子进程。加了新的生成能力，
 * 记得往这里加一行。
 */
export const PASSTHROUGH_ENV_NAMES = [
  'DEEPSEEK_API_KEY',
  'ARK_API_KEY',
  'JCAIGC_API_KEY',
  'S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKET', 'S3_PUBLIC_BASE_URL',
  'COMIC_SCRIPT_PROVIDER', 'COMIC_SCRIPT_MODEL',
]
