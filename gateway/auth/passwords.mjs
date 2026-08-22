/**
 * 密码 —— 「你知道这个口令」是身份的第二种证明。
 *
 * 邮箱验证码那条路（auth/email-code.mjs）证明的是「你能收到发到这个地址的
 * 信」。密码这条路快得多，但它需要一件验证码不需要的东西：**持久化**。
 *
 * ── 存在哪，以及为什么不能存在用户 home 里 ──────────────────────────────
 * 直觉位置是 `$MENGXU_USERS_ROOT/<uid>/`，跟那个人的其他东西放一起。**不行**：
 * 那个目录就是他那个 dsh 实例的 `$DSH_HOME`，实例进程对它有完整读写权。
 * 把口令哈希放进去 = 租户自己就能把它捞出来慢慢爆破，还能改掉。
 *
 * 所以账号库是一个**在所有 home 之外**的单独文件（默认
 * `$MENGXU_USERS_ROOT/accounts.json`，注意是 homes 的**同级**，不在任何一个
 * home 里面），权限 0600，只有网关进程碰得到。
 *
 * ── 为什么是 scrypt 而不是 sha256 ───────────────────────────────────────
 * 口令是人选的，熵很低。普通哈希在 GPU 上一秒能算几十亿次，加盐也只是让攻击
 * 者不能预计算，挡不住逐个爆破。scrypt 是**内存硬**的：这里的参数一次要占
 * 32MB、算约 100ms，同样的硬件预算下攻击速度掉几个数量级。
 *
 * Node 内置 `crypto.scrypt`，不用装任何东西——这跟自己写 SMTP 客户端是同一个
 * 取舍：范围窄到值得用标准库，换来依赖树里没有第三方代码碰得到凭据。
 *
 * 参数**逐条记录存**（不是写死在代码里读取时假定），所以以后调高 N 不会让老
 * 记录全部失效：老的按老参数验，下次改密码时自然升级。
 *
 * ── 一个必须知道的限制 ──────────────────────────────────────────────────
 * 改了密码**不会**让已经发出去的会话票据失效——票据是无状态签名的，网关没有
 * 一张表可以去删（见 session.mjs 的说明）。「改密码即踢掉其他设备」需要一个
 * 会话表，或者在票据里加一个每人一份、改密码时轮换的版本号。现在没有，
 * README 的「已知限制」里记着这一条。
 */
import { scrypt as scryptCallback, randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { readFile, writeFile, rename, chmod, mkdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { RateLimitError } from './email-code.mjs'

const scrypt = promisify(scryptCallback)

/**
 * scrypt 参数。
 *
 * N=32768 时一次占用 128*N*r = 32MB，正好顶到 Node 的默认 maxmem 上限，所以
 * 必须显式把 maxmem 抬上去，否则直接抛 "Invalid scrypt params"。
 */
const SCRYPT = Object.freeze({ algo: 'scrypt', N: 32768, r: 8, p: 1, keylen: 32, maxmem: 96 * 1024 * 1024 })

/** 登录失败的计数窗口。 */
const FAILURE_WINDOW_MS = 15 * 60_000

/** 口令长度上限。scrypt 的开销跟口令长度基本无关，这一条纯粹是别让人塞 1MB 进来。 */
const MAX_PASSWORD_BYTES = 256

/**
 * 账号库。
 *
 * 全量读进内存、整份写回：这是一个**按名单邀请**的小服务，账号数量是几十到
 * 几百的量级，为它上一个数据库是给自己找运维负担。真到了需要分页的规模，
 * 换掉的是这一个文件，接口不用动。
 */
export class PasswordStore {
  #file
  #policy
  /** email → 记录。null 表示还没从磁盘读过。 */
  #accounts = null
  /** 磁盘上那份的 mtime+size，用来判断要不要重读。 */
  #stamp = null
  /** 写入串行化。同一时刻只允许一个读-改-写在跑，否则后写的会吃掉先写的。 */
  #writing = Promise.resolve()
  /** email → 最近的失败时间戳，用于登录限速。 */
  #failures = new Map()

  constructor(config) {
    this.#file = config.accountsFile
    this.#policy = config.password
  }

  /** 这个邮箱设过密码吗。 */
  async has(email) {
    const accounts = await this.#load()
    return accounts.has(email)
  }

  /**
   * 设置或更改密码。
   * @throws Error 口令不满足策略时抛出，message 是给用户看的话。
   */
  async set(email, password) {
    const problem = this.check(password)
    if (problem) throw new Error(problem)

    const salt = randomBytes(16)
    const hash = await scrypt(password.normalize('NFKC'), salt, SCRYPT.keylen, SCRYPT)
    const now = Date.now()

    await this.#mutate((accounts) => {
      const previous = accounts.get(email)
      accounts.set(email, {
        algo: SCRYPT.algo, N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, keylen: SCRYPT.keylen,
        salt: salt.toString('base64'),
        hash: hash.toString('base64'),
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      })
    })
    // 改密码成功后清掉失败计数：本人刚证明过自己，不该还背着之前猜错的账。
    this.#failures.delete(email)
  }

  /** 删掉一个账号的密码（此后只能走验证码）。 */
  async remove(email) {
    await this.#mutate((accounts) => { accounts.delete(email) })
    this.#failures.delete(email)
  }

  /**
   * 验一个密码。
   *
   * @returns { ok: true } 或 { ok: false, reason }，reason 是 'no-password' | 'wrong'
   * @throws RateLimitError 失败次数过多。
   *
   * 注意 'no-password' 和 'wrong' 是分开的：调用方**可以**选择对用户含糊其辞，
   * 但这一层不该替它决定。本部署里是明说的——名单制的准入本来就已经暴露了
   * 「这个邮箱在不在」，再藏「有没有设过密码」只会让人对着一个永远失败的表单
   * 反复试。
   */
  async verify(email, password) {
    this.#assertNotThrottled(email)

    const accounts = await this.#load()
    const record = accounts.get(email)
    if (!record) {
      // 不记失败：没有密码的账号不存在"猜对"的可能，把它算进限速只会让
      // 一个还没注册的人被自己的手误锁住。
      return { ok: false, reason: 'no-password' }
    }

    let derived
    try {
      derived = await scrypt(String(password).normalize('NFKC'), Buffer.from(record.salt, 'base64'),
        record.keylen ?? SCRYPT.keylen, { N: record.N, r: record.r, p: record.p, maxmem: SCRYPT.maxmem })
    } catch (error) {
      // 记录里的参数坏了（手改过文件、或者是未来版本写的）。当作验证失败，
      // 但要留下痕迹——静默失败会让人以为是密码记错了。
      console.error(`[gate] 账号记录的 scrypt 参数无法使用 ${email}：${error.message}`)
      return { ok: false, reason: 'wrong' }
    }

    const expected = Buffer.from(record.hash, 'base64')
    if (derived.length !== expected.length || !timingSafeEqual(derived, expected)) {
      this.#recordFailure(email)
      return { ok: false, reason: 'wrong' }
    }

    this.#failures.delete(email)
    return { ok: true }
  }

  /**
   * 口令合不合规。
   * @returns 不合规时返回给用户看的那句话，合规返回空串。
   */
  check(password) {
    const value = String(password ?? '')
    if (Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_BYTES) return '密码太长了。'
    // 按**码点**数而不是字节数：中文密码按字节算会虚高三倍，让「八个字」这种
    // 直觉失效。
    const length = [...value].length
    if (length < this.#policy.minLength) return `密码至少 ${this.#policy.minLength} 位。`
    if (/^\s|\s$/.test(value)) return '密码开头或结尾有空格，多半是粘贴时带进来的。'
    // 纯数字的口令抗不住字典，而六位纯数字恰好跟验证码长得一样，容易被当成
    // 验证码填错位置。
    if (/^\d+$/.test(value)) return '别用纯数字，混一点字母或符号。'
    return ''
  }

  /** 给 /healthz 的一行概览。不含任何邮箱。 */
  async describe() {
    const accounts = await this.#load().catch(() => new Map())
    return { accounts: accounts.size }
  }

  // ── 限速 ──────────────────────────────────────────────────────────────

  #assertNotThrottled(email) {
    const now = Date.now()
    const recent = (this.#failures.get(email) ?? []).filter((t) => now - t < FAILURE_WINDOW_MS)
    if (recent.length) this.#failures.set(email, recent)
    else this.#failures.delete(email)

    if (recent.length >= this.#policy.maxFailures) {
      throw new RateLimitError(
        '密码错太多次了。等一会儿，或者改用验证码登录。',
        FAILURE_WINDOW_MS - (now - recent[0]),
      )
    }
  }

  #recordFailure(email) {
    const list = this.#failures.get(email) ?? []
    list.push(Date.now())
    this.#failures.set(email, list)
  }

  // ── 落盘 ──────────────────────────────────────────────────────────────

  /** 读账号库。文件不存在 = 空库，不是错误（第一个人注册之前就是这样）。 */
  async #load() {
    let info = null
    try { info = await stat(this.#file) } catch { this.#accounts = new Map(); this.#stamp = null; return this.#accounts }

    if (this.#accounts && this.#stamp
      && this.#stamp.mtimeMs === info.mtimeMs && this.#stamp.size === info.size) {
      return this.#accounts
    }

    const text = await readFile(this.#file, 'utf8')
    let parsed
    try { parsed = JSON.parse(text) } catch (error) {
      // 这个文件坏了就等于所有人都登不进来。宁可整个拒绝服务，也不要静默地
      // 当作空库——那会让「所有人的密码都没了」看起来像「大家还没注册」。
      throw new Error(`账号库不是合法 JSON：${this.#file}（${error.message}）`)
    }
    const rows = parsed?.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {}
    this.#accounts = new Map(Object.entries(rows))
    this.#stamp = { mtimeMs: info.mtimeMs, size: info.size }
    return this.#accounts
  }

  /**
   * 读-改-写一次，串行。
   *
   * 串行不能省：两个人同时改密码时，各自读到同一份、各自加自己那条、后写的
   * 那份没有前一条——于是一个人的密码静默消失。用一条 promise 链把它们排队。
   */
  async #mutate(change) {
    const run = this.#writing.then(async () => {
      const accounts = await this.#load()
      change(accounts)
      await this.#persist(accounts)
    })
    // 链子不能被一次失败掐断，否则后面排队的全都跟着挂。
    this.#writing = run.catch(() => {})
    return run
  }

  /** 原子写：先写临时文件再 rename，避免半截文件把整个账号库废掉。 */
  async #persist(accounts) {
    await mkdir(dirname(this.#file), { recursive: true })
    const body = JSON.stringify({
      version: 1,
      // 这份文件是人可能会去看一眼的（"某某注册了没"），排个序省得每次写
      // 都把整份文件的行序打乱。
      accounts: Object.fromEntries([...accounts.entries()].sort(([a], [b]) => (a < b ? -1 : 1))),
    }, null, 2)

    const temp = join(dirname(this.#file), `.accounts.${randomBytes(6).toString('hex')}.tmp`)
    await writeFile(temp, body, { mode: 0o600 })
    await rename(temp, this.#file)
    // rename 保留的是临时文件的权限，但文件已存在时权限来自旧文件，所以再钉一次。
    await chmod(this.#file, 0o600).catch(() => {})

    this.#accounts = accounts
    const info = await stat(this.#file)
    this.#stamp = { mtimeMs: info.mtimeMs, size: info.size }
  }
}

/**
 * 口令的指纹，只用于日志。
 *
 * 不是给验证用的——只是让「同一个人反复用同一个错口令」和「有人在逐个试」
 * 在日志里能区分开，而不用把口令本身写进去。
 */
export function passwordFingerprint(password) {
  return createHash('sha256').update(String(password)).digest('hex').slice(0, 8)
}
