/**
 * 最小 SMTP 客户端 —— 够发一封验证码信，不多不少。
 *
 * 为什么不装 nodemailer：这个仓库现在的依赖是 `@deepseek-ai/dsh` 和一个
 * sharp 的平台包，两个。发信这件事在这里的形状非常窄——一个收件人、一封纯
 * 结构的信、不要附件、不要连接池、不要重试队列——窄到值得自己写，换来
 * 「依赖树里没有第三方代码碰得到发信口令」。
 *
 * 支持的姿势，覆盖国内外常见服务商：
 *   · 465  implicit TLS（腾讯企业邮 / 163 / 阿里云企业邮的默认口）
 *   · 587  STARTTLS（Gmail 应用专用密码 / SendGrid / Mailgun）
 *   · 25   none —— **只允许打本机**，给 mailpit 这类开发收信器用（config.mjs 拦着）
 *   · AUTH PLAIN / AUTH LOGIN，或者不认证（内网 relay）
 *
 * 不支持、也不打算支持的：多收件人、附件、连接复用、DSN、8BITMIME 协商、
 * XOAUTH2。真需要了再说，别在这里长出一个半成品的邮件库。
 *
 * ── 一处安全细节 ──────────────────────────────────────────────────────
 * STARTTLS 之前必须确认**接收缓冲区是空的**。中间人可以在 `220 Ready to
 * start TLS` 后面追加明文字节，客户端如果把它们留到 TLS 之后再解析，那些
 * 字节就会被当成已加密链路上的服务器响应处理（CVE-2011-0411 那一类）。
 * 这里的做法是发现残留就直接断开，见 upgradeToTls()。
 */
import { connect as netConnect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { randomBytes } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'

const CRLF = '\r\n'

/** 一次会话总时长的兜底。单条命令的等待另有超时，见 Conversation#next。 */
const OVERALL_GRACE = 2

/** QUIT 落盘最多等这么久。等不到也不影响结果。 */
const QUIT_FLUSH_MS = 500

/**
 * SMTP 层面的失败。带上服务器原话——排查发信问题时，服务商的 errmsg 往往是
 * 唯一有用的东西（"550 User not found" / "535 Login fail, please using
 * authorization code to login"）。
 */
export class SmtpError extends Error {
  constructor(message, { code = 0, reply = '', stage = '' } = {}) {
    super(message)
    this.name = 'SmtpError'
    this.code = code
    this.reply = reply
    this.stage = stage
  }
}

/**
 * 把 socket 上的字节流切成一条条 SMTP 应答。
 *
 * SMTP 的应答可以多行：前几行是 `250-XXX`（短横线 = 还有），最后一行是
 * `250 XXX`（空格 = 完）。只看第一行就往下走，会在 EHLO 之后把剩下的能力
 * 行当成下一条命令的应答，症状是「每条命令的回应都晚一拍」。
 */
function createConversation(socket, timeoutMs) {
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  let lines = []
  const ready = []
  let waiter = null
  let failure = null

  const settle = () => {
    if (!waiter) return
    if (ready.length) { const w = waiter; waiter = null; w.resolve(ready.shift()); return }
    if (failure) { const w = waiter; waiter = null; w.reject(failure) }
  }

  const onData = (chunk) => {
    buffer += decoder.write(chunk)
    let cut
    while ((cut = buffer.indexOf(CRLF)) >= 0) {
      const line = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      lines.push(line)
      // 最后一行的判据：第 4 个字符是空格，或者整行就是三位状态码。
      if (line.length === 3 || line[3] === ' ') {
        const all = lines
        lines = []
        ready.push({
          code: Number.parseInt(all[0].slice(0, 3), 10),
          text: all.map((l) => l.slice(4)).join('\n'),
          raw: all.join('\n'),
        })
      }
    }
    settle()
  }
  const onError = (error) => { failure ??= error; settle() }
  const onClose = () => { failure ??= new SmtpError('SMTP 连接被对方关闭'); settle() }

  const attach = (s) => { s.on('data', onData); s.on('error', onError); s.on('close', onClose) }
  const detach = (s) => { s.off('data', onData); s.off('error', onError); s.off('close', onClose) }

  attach(socket)
  let current = socket

  return {
    /** 换到升级后的 TLS socket 上继续听。 */
    rebind(next) { detach(current); current = next; attach(next) },
    /**
     * 升级前还有没有没被消费掉的东西。非零 = 有人在 `220 Ready to start TLS`
     * 后面塞了字节。
     *
     * 三样都要数：已经解析成完整应答排在队里的（ready）、攒了一半的多行应答
     * （lines）、连一行都没凑齐的裸字节（buffer）。只数后两样是不够的——注入
     * 的那一行如果格式正确（`250 injected`），它会被**解析成功**并静静躺进
     * ready，检查就漏了。这个洞是回归测试打出来的。
     */
    pendingItems() { return ready.length + lines.length + buffer.length },
    /** 下一条完整应答。 */
    next(stage) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiter = null
          reject(new SmtpError(`SMTP 等 ${stage} 的应答超过 ${timeoutMs}ms`, { stage }))
        }, timeoutMs)
        const done = (fn) => (value) => { clearTimeout(timer); fn(value) }
        waiter = { resolve: done(resolve), reject: done(reject) }
        settle()
      })
    },
    dispose() { detach(current) },
  }
}

/**
 * SNI 只在主机名是**域名**时才该带。
 *
 * RFC 6066 不允许把 IP 字面量放进 server_name，Node 现在只是打一条 DEP0123
 * 警告，将来会直接忽略。真实部署里 MENGXU_SMTP_HOST 都是域名，这一条只在
 * 打本机收信器时生效，但留着比留一条将来会变的行为好。
 */
function sniFor(host) {
  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')
  return isIpLiteral ? undefined : host
}

/**
 * 建立连接。implicit 直接上 TLS，其余先明文。
 *
 * 连上之后**摘掉**这里装的 error / timeout 监听：它们只为「连接阶段」服务，
 * 留着会在会话中途去 reject 一个早就 settle 的 promise（无声无息），真正的
 * 错误反而落不到调用方手上。会话期的失败由 createConversation 接管。
 */
function openSocket({ host, port, security, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const socket = security === 'implicit'
      ? tlsConnect({ host, port, servername: sniFor(host) })
      : netConnect({ host, port })
    const settled = (fn) => (arg) => {
      socket.setTimeout(0)
      socket.off('error', onError)
      socket.off('timeout', onTimeout)
      fn(arg)
    }
    const onError = (error) => settled(reject)(new SmtpError(`连不上 SMTP ${host}:${port} —— ${error.message}`, { stage: 'connect' }))
    const onTimeout = () => {
      socket.destroy()
      settled(reject)(new SmtpError(`连 SMTP ${host}:${port} 超过 ${timeoutMs}ms`, { stage: 'connect' }))
    }
    socket.setTimeout(timeoutMs)
    socket.on('error', onError)
    socket.on('timeout', onTimeout)
    socket.once(security === 'implicit' ? 'secureConnect' : 'connect', () => settled(resolve)(socket))
  })
}

/** 明文连接升到 TLS。见文件头那段关于残留字节的说明。 */
function upgradeToTls(socket, host, timeoutMs) {
  return new Promise((resolve, reject) => {
    // `host` 不能省：它是证书主体名校验的依据。只给 servername 的话，SNI 被
    // sniFor 判成 IP 而省掉时，Node 会退回默认的 'localhost' 去比对证书，
    // 于是打 IP 的 STARTTLS 一律报 "does not match certificate's altnames"。
    const tls = tlsConnect({ socket, host, servername: sniFor(host) })
    const settled = (fn) => (arg) => {
      tls.setTimeout(0)
      tls.off('error', onError)
      tls.off('timeout', onTimeout)
      fn(arg)
    }
    const onError = (error) => settled(reject)(new SmtpError(`STARTTLS 握手失败：${error.message}`, { stage: 'starttls' }))
    const onTimeout = () => { tls.destroy(); settled(reject)(new SmtpError('STARTTLS 握手超时', { stage: 'starttls' })) }
    tls.setTimeout(timeoutMs)
    tls.on('error', onError)
    tls.on('timeout', onTimeout)
    tls.once('secureConnect', () => settled(resolve)(tls))
  })
}

/**
 * 发一封信。
 *
 * @param mail 配置里的 mail 段（host / port / security / user / pass / from / timeoutMs）。
 * @param message { to, subject, text, html } —— to 是单个地址。
 * @throws SmtpError 任何一步不如意。上层要把它转成「发送失败，稍后再试」，
 *         **不要**把服务器原话喂给终端用户（里面可能有账号信息）。
 */
export async function sendMail(mail, message) {
  const { host, port, security, user, pass, from, timeoutMs } = mail
  const socket = await openSocket({ host, port, security, timeoutMs })
  const chat = createConversation(socket, timeoutMs)
  // STARTTLS 之后写和读都要换到升级后的那条流上。用一个可变指针盯着"当前
  // 该往哪写"，比事后去改 socket.write 直白，也不会在只升级了一半的时候把
  // 命令写进明文链路。
  let wire = socket
  // 兜底：会话卡在半路时别把 socket 泄在那儿。
  const guard = setTimeout(() => socket.destroy(), timeoutMs * OVERALL_GRACE)

  /** 发一条命令并检查状态码。secret=true 的不进日志、不进报错。 */
  const say = async (line, expect, stage, { secret = false } = {}) => {
    wire.write(line + CRLF)
    const reply = await chat.next(stage)
    if (!expect.includes(Math.floor(reply.code / 100)) && !expect.includes(reply.code)) {
      throw new SmtpError(
        `SMTP ${stage} 被拒：${reply.code} ${reply.text.split('\n')[0]}`,
        { code: reply.code, reply: secret ? '' : reply.raw, stage },
      )
    }
    return reply
  }

  try {
    const greeting = await chat.next('greeting')
    if (greeting.code !== 220) {
      throw new SmtpError(`SMTP 服务器不欢迎：${greeting.code} ${greeting.text}`, { code: greeting.code, stage: 'greeting' })
    }

    // EHLO 报的名字用发件域。有些服务商会拒绝非 FQDN 的 EHLO（"helo command
    // rejected: need fully-qualified hostname"），拿 os.hostname() 就会栽在这。
    const ehloName = from.address.split('@')[1]
    let hello = await say(`EHLO ${ehloName}`, [250], 'EHLO')

    if (security === 'starttls') {
      if (!/\bSTARTTLS\b/i.test(hello.raw)) {
        throw new SmtpError(`SMTP ${host}:${port} 不支持 STARTTLS —— 端口或 MENGXU_SMTP_SECURITY 配错了`, { stage: 'starttls' })
      }
      await say('STARTTLS', [220], 'STARTTLS')
      // ↓ 这一条是安全检查，不是洁癖。见文件头。
      if (chat.pendingItems() > 0) {
        throw new SmtpError('STARTTLS 之后仍有明文残留字节 —— 疑似中间人注入，已断开', { stage: 'starttls' })
      }
      // 先摘监听再交给 tls.connect —— 让它独占底层 socket 的数据流。
      chat.dispose()
      const tls = await upgradeToTls(socket, host, timeoutMs)
      chat.rebind(tls)
      wire = tls
      // 升级后必须重新 EHLO：能力集（尤其 AUTH）在 TLS 前后是两码事，很多
      // 服务商在明文阶段根本不宣告 AUTH。
      hello = await say(`EHLO ${ehloName}`, [250], 'EHLO(TLS)')
    }

    if (user) await authenticate(say, hello.raw, user, pass)

    await say(`MAIL FROM:<${from.address}>`, [250], 'MAIL FROM')
    await say(`RCPT TO:<${message.to}>`, [250, 251], 'RCPT TO')
    await say('DATA', [354], 'DATA')

    wire.write(dotStuff(buildMessage(from, message)) + CRLF + '.' + CRLF)
    const accepted = await chat.next('信体')
    if (accepted.code !== 250) {
      throw new SmtpError(`SMTP 拒收信体：${accepted.code} ${accepted.text.split('\n')[0]}`, { code: accepted.code, reply: accepted.raw, stage: 'BODY' })
    }

    // QUIT 的应答没人在乎——信已经被 250 收下了。但**写出去**这件事得等一下：
    // 紧接着的 finally 会 destroy socket，而 destroy 会把还在缓冲区里的字节
    // 一起丢掉，服务器那边看到的就是一个没打招呼的断连。等它落盘，等不到也
    // 不影响结果（信已经收下了），所以给一个很短的上限。
    await new Promise((done) => {
      const bail = setTimeout(done, QUIT_FLUSH_MS)
      bail.unref?.()
      wire.end(`QUIT${CRLF}`, () => { clearTimeout(bail); done() })
    })
    return { messageId: message.messageId }
  } finally {
    clearTimeout(guard)
    chat.dispose()
    if (wire !== socket) wire.destroy()
    socket.destroy()
  }
}

/**
 * AUTH。优先 PLAIN（一个来回），服务商只宣告 LOGIN 时退回 LOGIN（三个来回）。
 * @param advertised EHLO 的完整应答，用来看支持哪些机制。
 */
async function authenticate(say, advertised, user, pass) {
  const mechanisms = /^250[- ]AUTH (.+)$/im.exec(advertised)?.[1]?.toUpperCase() ?? ''
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64')

  if (mechanisms.includes('PLAIN') || !mechanisms) {
    // RFC 4616：authzid \0 authcid \0 passwd，authzid 留空。
    await say(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, [235], 'AUTH PLAIN', { secret: true })
    return
  }
  if (mechanisms.includes('LOGIN')) {
    await say('AUTH LOGIN', [334], 'AUTH LOGIN', { secret: true })
    await say(b64(user), [334], 'AUTH LOGIN(用户名)', { secret: true })
    await say(b64(pass), [235], 'AUTH LOGIN(口令)', { secret: true })
    return
  }
  throw new SmtpError(`SMTP 服务器不支持 PLAIN / LOGIN，只宣告了：${mechanisms}`, { stage: 'AUTH' })
}

// ── 信体 ────────────────────────────────────────────────────────────────

/**
 * RFC 2047 encoded-word。中文主题和中文发件人名字都要过这一道，否则收到的
 * 是一串 mojibake。
 *
 * 每个 encoded-word 不能超过 75 字符，所以长文本要切段——**按码点切**，
 * 从字节中间切开会把一个汉字劈成两半。
 */
function encodeWord(text) {
  if (/^[\x20-\x7E]*$/.test(text)) return text
  const chunks = []
  let current = ''
  for (const ch of text) {
    // 75 - len('=?UTF-8?B?') - len('?=') = 63 个 base64 字符 ≈ 45 字节原文。
    if (Buffer.byteLength(current + ch, 'utf8') > 45) { chunks.push(current); current = '' }
    current += ch
  }
  if (current) chunks.push(current)
  // 折行处的空白按 RFC 2047 会被丢弃，所以用 CRLF + 一个空格续行是安全的。
  return chunks.map((c) => `=?UTF-8?B?${Buffer.from(c, 'utf8').toString('base64')}?=`).join(CRLF + ' ')
}

/** 发件人一栏：`=?UTF-8?B?..?= <addr>` 或者裸地址。 */
function formatMailbox({ name, address }) {
  return name ? `${encodeWord(name)} <${address}>` : `<${address}>`
}

/** RFC 5322 的日期。Date.prototype.toUTCString() 给的是 `GMT`，不是 `+0000`。 */
function rfc5322Date(when = new Date()) {
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const pad = (n) => String(n).padStart(2, '0')
  const offset = -when.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return `${DAY[when.getDay()]}, ${pad(when.getDate())} ${MON[when.getMonth()]} ${when.getFullYear()} `
    + `${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())} `
    + `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`
}

/** base64 按 76 列折行（RFC 2045 的上限是 76）。 */
function base64Body(text) {
  return (Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g) ?? ['']).join(CRLF)
}

/**
 * 拼出完整的 RFC 5322 报文。
 *
 * 正文两份（纯文本 + HTML）走 multipart/alternative：客户端挑它能显示的那份。
 * 两份都用 base64 —— 中文用 quoted-printable 会把每个汉字拆成三段 `=XX`，
 * 又长又要处理软折行，base64 省事且字符集里没有点号，天然躲开 dot-stuffing。
 */
export function buildMessage(from, { to, subject, text, html, messageId }) {
  const boundary = `--=_mengxu_${randomBytes(12).toString('hex')}`
  const id = messageId ?? `<${randomBytes(16).toString('hex')}@${from.address.split('@')[1]}>`

  const headers = [
    `From: ${formatMailbox(from)}`,
    `To: <${to}>`,
    `Subject: ${encodeWord(subject)}`,
    `Date: ${rfc5322Date()}`,
    `Message-ID: ${id}`,
    // 验证码信没有讨论的余地，收件人按回复键应该被拦住。
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ]

  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Body(text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Body(html),
    `--${boundary}--`,
  ]

  return [...headers, '', ...parts].join(CRLF)
}

/**
 * dot-stuffing（RFC 5321 §4.5.2）：正文里行首的 `.` 要写成 `..`，否则一行
 * 单独的 `.` 会被当成信体结束。
 *
 * 现在的正文全是 base64，字符集里没有点号，所以这一步实际上不会改动任何
 * 字节。留着是因为下一个改信体模板的人不一定记得这条规则。
 */
function dotStuff(body) {
  return body.replace(/^\./gm, '..')
}
