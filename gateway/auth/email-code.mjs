/**
 * 邮箱验证码 —— 「你能收到发到这个地址的信」就是身份。
 *
 * ── 六位数字凭什么够 ──────────────────────────────────────────────────
 * 一百万种可能，单看熵撑不住暴力猜。撑得住是靠四条一起，缺一条就漏：
 *
 *   1. **短有效期**（默认 10 分钟）——过期即作废；
 *   2. **错几次就整个作废**（默认 5 次）——不是"这次错了再试"，是挑战本身
 *      死掉，要重新发码；
 *   3. **一个邮箱同时只有一份活的挑战** —— 重发会把上一份顶掉（见 issue）。
 *      没有这一条，攻击者可以攒一把码并行猜，把第 2 条的效果乘掉；
 *   4. **发送有冷却和小时配额** —— 默认一分钟一次、一小时五次。
 *
 * 四条合起来的上界是「每小时最多 5 x 5 = 25 次猜测」，对着一百万的空间。
 * 改任何一条之前，回来把这个乘法重算一遍。
 *
 * ── 为什么挑战放在内存里 ──────────────────────────────────────────────
 * 网关是单进程，重启让所有人重新握手一次是可以接受的（会话 cookie 那半是
 * 无状态签名的，重启不掉线，只有正在输码的人要重发）。真要多进程了，这里
 * 是需要换成共享存储的第一处——但那时候 session.mjs 的 secret 和
 * supervisor.mjs 的端口分配也都要一起想，不是单独换这一个文件的事。
 *
 * 反过来，验证码**不能**做成无状态签名令牌塞给客户端：六位数字的哈希在
 * 客户端手上，离线枚举一百万次就破了，上面那四条闸门一条都拦不住。
 */
import { randomInt, createHash, timingSafeEqual, randomBytes } from 'node:crypto'
import { looksLikeEmail } from '../config.mjs'

/** 限流窗口。「小时配额」就是这个窗口。 */
const WINDOW_MS = 3600_000

/** 过期挑战的清扫周期。 */
const SWEEP_INTERVAL_MS = 60_000

/**
 * 被限流。带上还要等多久，好让页面说人话（「请 42 秒后再试」）而不是
 * 「操作太频繁」。
 */
export class RateLimitError extends Error {
  constructor(message, retryAfterMs) {
    super(message)
    this.name = 'RateLimitError'
    this.retryAfterMs = Math.max(0, retryAfterMs)
  }
}

/**
 * 归一化邮箱：去空白、转小写。
 *
 * 严格说 RFC 5321 里 local-part 是区分大小写的，但现实里没有服务商这么干，
 * 而不归一化的代价很具体：`Wang@qq.com` 和 `wang@qq.com` 会算出两个 uid，
 * 于是同一个人换个大小写登录就拿到一份空的梦序。准入名单也按同样的规则
 * 归一化（见 users.mjs），两边必须一致。
 *
 * @returns 归一化后的地址；形状不合法时返回 null。
 */
export function normalizeEmail(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  return looksLikeEmail(value) ? value : null
}

/** 六位数字。randomInt 是密码学随机，别换成 Math.random。 */
function generateCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

/**
 * 滑动窗口计数器：key 到时间戳数组。
 *
 * 用数组而不是「计数 + 整点重置」，是为了避免重置带来的双倍突发（窗口末尾
 * 发满，窗口开头再发满）。量很小，几十个条目而已。
 */
class SlidingWindow {
  #hits = new Map()

  /** 这个 key 在窗口内已经用掉几次。顺带清掉过期的。 */
  count(key, now) {
    const times = this.#hits.get(key)
    if (!times) return 0
    const alive = times.filter((t) => now - t < WINDOW_MS)
    if (alive.length) this.#hits.set(key, alive)
    else this.#hits.delete(key)
    return alive.length
  }

  add(key, now) {
    const times = this.#hits.get(key) ?? []
    times.push(now)
    this.#hits.set(key, times)
  }

  /** 窗口内最早那次的时间，用来算「还要等多久才能再发」。 */
  oldest(key, now) {
    const times = this.#hits.get(key)?.filter((t) => now - t < WINDOW_MS) ?? []
    return times.length ? times[0] : 0
  }

  sweep(now) {
    for (const [key, times] of this.#hits) {
      const alive = times.filter((t) => now - t < WINDOW_MS)
      if (alive.length) this.#hits.set(key, alive)
      else this.#hits.delete(key)
    }
  }
}

export class CodeStore {
  /** challengeId 到 { email, digest, expiresAt, attempts } */
  #challenges = new Map()
  /** email 到 challengeId。保证「一个邮箱同时只有一份活的挑战」。 */
  #liveByEmail = new Map()
  /** email 到上次发码时刻，用来做冷却。 */
  #lastSent = new Map()
  #perEmail = new SlidingWindow()
  #perIp = new SlidingWindow()
  #policy
  #sweeper

  constructor(config) {
    this.#policy = config.code
    this.#sweeper = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS)
    this.#sweeper.unref?.()
  }

  /**
   * 发一个新的挑战。
   *
   * **只算配额和造码，不负责发信**——发信可能失败，失败了这一次不该白白扣掉
   * 用户的配额。所以调用方的顺序是：先 issue，再发信，发信抛了就 discard
   * （见 server.mjs 的 handleSendCode）。
   *
   * @param email 已归一化的地址。
   * @param ip 请求来源，用于按来源限流；拿不到就传空串。
   * @returns { challengeId, code, expiresAt }
   * @throws RateLimitError 冷却中或超出小时配额。
   */
  issue(email, ip) {
    const now = Date.now()
    const { resendMs, hourlyPerEmail, hourlyPerIp, ttlMs } = this.#policy

    const since = now - (this.#lastSent.get(email) ?? 0)
    if (since < resendMs) {
      throw new RateLimitError('刚发过一次，等一下再发。', resendMs - since)
    }
    if (this.#perEmail.count(email, now) >= hourlyPerEmail) {
      throw new RateLimitError('这个邮箱这一小时要的验证码太多了。',
        WINDOW_MS - (now - this.#perEmail.oldest(email, now)))
    }
    if (ip && this.#perIp.count(ip, now) >= hourlyPerIp) {
      throw new RateLimitError('请求太频繁了，过一会儿再来。',
        WINDOW_MS - (now - this.#perIp.oldest(ip, now)))
    }

    // 顶掉这个邮箱上一份还活着的挑战。见文件头第 3 条：不顶掉的话，攒一把
    // 码并行猜，「错 5 次就作废」就形同虚设。
    const previous = this.#liveByEmail.get(email)
    if (previous) this.#challenges.delete(previous)

    const code = generateCode()
    const challengeId = randomBytes(18).toString('base64url')
    this.#challenges.set(challengeId, {
      email,
      digest: digestOf(email, code),
      expiresAt: now + ttlMs,
      attempts: 0,
    })
    this.#liveByEmail.set(email, challengeId)

    this.#lastSent.set(email, now)
    this.#perEmail.add(email, now)
    if (ip) this.#perIp.add(ip, now)

    return { challengeId, code, expiresAt: now + ttlMs }
  }

  /**
   * 撤掉一个刚发出来的挑战，并把冷却退回去。
   * 只在**信没发出去**的时候调用。
   */
  discard(challengeId) {
    const record = this.#challenges.get(challengeId)
    if (!record) return
    this.#challenges.delete(challengeId)
    if (this.#liveByEmail.get(record.email) === challengeId) this.#liveByEmail.delete(record.email)
    // 冷却退回，让用户能立刻重试，而不是因为服务端自己发信失败被罚站一分钟。
    // 小时配额那本账**不退**——它防的是「拿网关当发信机」，而"尝试发送"这个
    // 动作本身就已经打到 SMTP 服务商那边了。
    this.#lastSent.delete(record.email)
  }

  /**
   * 验一个码。
   *
   * @returns { ok: true, email } —— 挑战随即被消费掉，同一个码用不了第二次。
   * @returns { ok: false, reason, attemptsLeft } —— reason 是 expired / wrong / dead
   */
  verify(challengeId, rawCode) {
    const record = this.#challenges.get(challengeId)
    // 不区分「没这个挑战」和「已经作废」：区分了只是给攻击方多一个信息位，
    // 对正常用户来说两种情况的下一步动作是同一个——重新发码。
    if (!record) return { ok: false, reason: 'dead' }
    if (record.expiresAt < Date.now()) {
      this.#drop(challengeId, record)
      return { ok: false, reason: 'expired' }
    }

    const code = String(rawCode ?? '').trim()
    if (!equalDigest(record.digest, digestOf(record.email, code))) {
      record.attempts += 1
      const attemptsLeft = this.#policy.maxAttempts - record.attempts
      if (attemptsLeft <= 0) {
        this.#drop(challengeId, record)
        return { ok: false, reason: 'dead' }
      }
      return { ok: false, reason: 'wrong', attemptsLeft }
    }

    this.#drop(challengeId, record)
    return { ok: true, email: record.email }
  }

  /** 挑战还活着吗（页面要不要继续显示输码那一步）。 */
  peek(challengeId) {
    const record = this.#challenges.get(challengeId)
    if (!record || record.expiresAt < Date.now()) return null
    return { email: record.email, expiresAt: record.expiresAt }
  }

  /** 这个邮箱还要等多久才能再发。0 = 现在就能发。 */
  cooldownLeft(email) {
    const since = Date.now() - (this.#lastSent.get(email) ?? 0)
    return Math.max(0, this.#policy.resendMs - since)
  }

  #drop(challengeId, record) {
    this.#challenges.delete(challengeId)
    if (this.#liveByEmail.get(record.email) === challengeId) this.#liveByEmail.delete(record.email)
  }

  /** 清掉过期的挑战和用不上的计数。定期跑，也在测试里手动跑。 */
  sweep() {
    const now = Date.now()
    for (const [id, record] of this.#challenges) {
      if (record.expiresAt < now) this.#drop(id, record)
    }
    for (const [email, at] of this.#lastSent) {
      if (now - at > WINDOW_MS) this.#lastSent.delete(email)
    }
    this.#perEmail.sweep(now)
    this.#perIp.sweep(now)
  }

  stop() { clearInterval(this.#sweeper) }

  /** 给 /healthz 的一行概览。刻意不含任何邮箱地址。 */
  describe() {
    return { pending: this.#challenges.size }
  }
}

/**
 * 存哈希而不是明文。
 *
 * 网关自己就能发码，所以「防止运维看到码」不是理由——理由是崩溃转储、堆快照
 * 这类顺手就能捞到的地方不该躺着一批可用的凭据。掺 email 进去，让两个人碰巧
 * 拿到同一个码时哈希也不同。
 */
function digestOf(email, code) {
  return createHash('sha256').update(`${email} ${code}`).digest()
}

/** 定长比较。长度总是 32，但还是挡一道，免得以后换算法时忘了。 */
function equalDigest(a, b) {
  return a.length === b.length && timingSafeEqual(a, b)
}
