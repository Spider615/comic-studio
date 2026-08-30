/**
 * SMTP 客户端回归：起一个假 SMTP 服务器，把四条链路各跑一遍。
 * 覆盖 implicit TLS / STARTTLS / AUTH PLAIN / AUTH LOGIN / 多行 EHLO /
 * 各种拒绝，以及 STARTTLS 后的明文注入检测。
 */
import assert from 'node:assert/strict'
import { createServer as createNetServer } from 'node:net'
import { createServer as createTlsServer, TLSSocket } from 'node:tls'
import { execFileSync, execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
const execFileAsync = promisify(execFile)
import { readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sendMail, SmtpError } from '../mailer/smtp.mjs'

/**
 * 自签证书，只给这个测试用。带 `SAN=IP:127.0.0.1`，这样它能通过**正常的**
 * TLS 校验（挂在 NODE_EXTRA_CA_CERTS 上），而不用去关掉校验——把校验关掉的
 * 测试证明不了客户端在生产里会验证书，等于把最要紧的那条性质测没了。
 *
 * NODE_EXTRA_CA_CERTS 只在**进程启动时**读一次，所以这里先造证书，再把自己
 * 重新拉起来一次。这样 `node gateway/test/smtp.mjs` 直接跑就行，不用记环境变量。
 */
const CERT = join(tmpdir(), 'mengxu-test-cert.pem')
const KEY = join(tmpdir(), 'mengxu-test-key.pem')
/**
 * 证书**过期了也要重签**，不能只判文件在不在。
 *
 * 只判存在的版本是个每两天准时响一次的闹钟：`-days 2` 的自签证书缓存在
 * $TMPDIR 里，两天后所有 TLS 用例一起变红，报的是 `certificate has expired`
 * ——一条跟被测代码毫无关系的错。踩过一次，现象是「上午跑全绿，下午同一份
 * 代码九条失败」，而中间什么都没改。
 *
 * 判据留 1 小时余量：跑到一半才过期比一开始就过期更难看懂。
 */
const certUsable = () => {
  if (!existsSync(CERT) || !existsSync(KEY)) return false
  try {
    const out = execFileSync('openssl', ['x509', '-in', CERT, '-noout', '-enddate'], { encoding: 'utf8' })
    const at = Date.parse(out.replace(/^notAfter=/, '').trim())
    return Number.isFinite(at) && at - Date.now() > 3600_000
  } catch { return false }   // 读不出来就当它不能用，重签一次很便宜
}

if (!certUsable()) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', KEY, '-out', CERT, '-days', '2',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' })
}
if (process.env.NODE_EXTRA_CA_CERTS !== CERT) {
  const again = spawnSync(process.execPath, [fileURLToPath(import.meta.url)],
    { stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: CERT } })
  process.exit(again.status ?? 1)
}
const TLS_OPTS = { key: readFileSync(KEY), cert: readFileSync(CERT) }

/** 等服务端日志里出现某个动词，最多等 deadline 毫秒。 */
async function waitFor(log, verb, deadline = 1000) {
  const until = Date.now() + deadline
  while (Date.now() < until) {
    if (log.some((e) => e.verb === verb)) return true
    await new Promise((r) => setTimeout(r, 10))
  }
  return false
}

let passed = 0
const results = []
async function t(name, fn) {
  try { await fn(); passed += 1; results.push(`  ok   ${name}`) }
  catch (error) { results.push(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

/**
 * 一台假 SMTP。
 * @param options.mode 'implicit' | 'starttls' | 'plain'
 * @param options.auth 'PLAIN LOGIN' | 'LOGIN' | '' （EHLO 里宣告什么）
 * @param options.reject { at, reply } 在某一步回一个拒绝
 * @param options.injectAfterStarttls 在 220 后面追加明文字节（模拟中间人）
 */
function fakeSmtp(options = {}) {
  const { mode = 'implicit', auth = 'PLAIN LOGIN', reject = null, injectAfterStarttls = false } = options
  const log = []
  const handle = (incoming) => {
    let socket = incoming
    let inData = false
    let body = ''
    let buffer = ''
    const say = (line) => socket.write(line + '\r\n')

    const onLine = (line) => {
      if (inData) {
        if (line === '.') {
          inData = false
          log.push({ verb: 'BODY', body })
          say(reject?.at === 'BODY' ? reject.reply : '250 2.0.0 OK: queued')
          return
        }
        body += (line.startsWith('..') ? line.slice(1) : line) + '\r\n'
        return
      }
      const verb = line.split(' ')[0].toUpperCase()
      log.push({ verb, line })
      if (reject?.at === verb) { say(reject.reply); return }
      switch (verb) {
        case 'EHLO':
          // 故意多行，验证客户端不会只读第一行。
          say('250-fake.local hello')
          say('250-SIZE 10485760')
          say('250-8BITMIME')
          if (mode === 'starttls' && !socket.encrypted) say('250-STARTTLS')
          if (auth) say(`250-AUTH ${auth}`)
          say('250 PIPELINING')
          return
        case 'STARTTLS': {
          const raw = socket
          say('220 2.0.0 Ready to start TLS')
          // 中间人模拟：在 220 后面追加一行格式完全正确的明文应答。
          if (injectAfterStarttls) raw.write('250 injected\r\n')
          raw.removeAllListeners('data')
          const secured = new TLSSocket(raw, { isServer: true, ...TLS_OPTS })
          secured.on('data', pump)
          secured.on('error', () => {})
          socket = secured
          return
        }
        case 'AUTH':
          if (/^AUTH LOGIN$/i.test(line)) { say('334 VXNlcm5hbWU6'); pendingLogin = 'user'; return }
          say('235 2.7.0 Authentication successful')
          return
        case 'MAIL': case 'RCPT': say('250 2.1.0 OK'); return
        case 'DATA': inData = true; say('354 End data with <CR><LF>.<CR><LF>'); return
        case 'QUIT': say('221 2.0.0 Bye'); socket.end(); return
        default:
          // AUTH LOGIN 的两段 base64 走这里。
          if (pendingLogin === 'user') { pendingLogin = 'pass'; say('334 UGFzc3dvcmQ6'); return }
          if (pendingLogin === 'pass') { pendingLogin = null; say('235 2.7.0 Authentication successful'); return }
          say('500 5.5.2 Unrecognized command')
      }
    }
    let pendingLogin = null

    const pump = (chunk) => {
      buffer += chunk.toString('utf8')
      let cut
      while ((cut = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        onLine(line)
      }
    }
    socket.on('data', pump)
    socket.on('error', () => {})
    say('220 fake.local ESMTP ready')
  }

  const server = mode === 'implicit'
    ? createTlsServer(TLS_OPTS, handle)
    : createNetServer(handle)
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      log,
      close: () => new Promise((r) => server.close(r)),
    }))
  })
}

const MAIL = (port, over = {}) => ({
  host: '127.0.0.1', port, security: 'implicit',
  user: 'no-reply@example.com', pass: 'p@ss w0rd',
  from: { name: '梦序', address: 'no-reply@mengxu.example.com' },
  timeoutMs: 5000, ...over,
})
const MESSAGE = { to: 'someone@example.com', subject: '梦序登录验证码 402913', text: '402913', html: '<p>402913</p>' }

await t('implicit TLS + AUTH PLAIN 全程', async () => {
  const s = await fakeSmtp({ mode: 'implicit', auth: 'PLAIN LOGIN' })
  await sendMail(MAIL(s.port), MESSAGE)
  assert.ok(await waitFor(s.log, 'QUIT'), 'QUIT 应当真的送达服务端，而不是被 destroy 丢掉')
  const verbs = s.log.map((e) => e.verb)
  assert.deepEqual(verbs, ['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'BODY', 'QUIT'])
  const authLine = s.log.find((e) => e.verb === 'AUTH').line
  const decoded = Buffer.from(authLine.split(' ')[2], 'base64').toString('utf8')
  assert.equal(decoded, '\0no-reply@example.com\0p@ss w0rd', 'AUTH PLAIN 的载荷不对')
  assert.match(s.log.find((e) => e.verb === 'EHLO').line, /^EHLO mengxu\.example\.com$/, 'EHLO 要报发件域')
  assert.match(s.log.find((e) => e.verb === 'MAIL').line, /^MAIL FROM:<no-reply@mengxu\.example\.com>$/)
  assert.match(s.log.find((e) => e.verb === 'RCPT').line, /^RCPT TO:<someone@example\.com>$/)
  const body = s.log.find((e) => e.verb === 'BODY').body
  assert.match(body, /^Subject: =\?UTF-8\?B\?/m)
  assert.ok(body.includes('someone@example.com'))
  await s.close()
})

await t('只宣告 LOGIN 时退回三段式 AUTH LOGIN', async () => {
  const s = await fakeSmtp({ mode: 'implicit', auth: 'LOGIN' })
  await sendMail(MAIL(s.port), MESSAGE)
  const user = Buffer.from(s.log[2].line, 'base64').toString('utf8')
  const pass = Buffer.from(s.log[3].line, 'base64').toString('utf8')
  assert.equal(s.log[1].line, 'AUTH LOGIN')
  assert.equal(user, 'no-reply@example.com')
  assert.equal(pass, 'p@ss w0rd')
  await s.close()
})

await t('不配账号就不发 AUTH', async () => {
  const s = await fakeSmtp({ mode: 'implicit', auth: '' })
  await sendMail(MAIL(s.port, { user: '', pass: '' }), MESSAGE)
  assert.ok(!s.log.some((e) => e.verb === 'AUTH'), '没有账号时不该出现 AUTH')
  await s.close()
})

await t('STARTTLS 升级后重新 EHLO 再认证', async () => {
  const s = await fakeSmtp({ mode: 'starttls' })
  await sendMail(MAIL(s.port, { security: 'starttls' }), MESSAGE)
  await waitFor(s.log, 'QUIT')
  const verbs = s.log.map((e) => e.verb)
  assert.deepEqual(verbs, ['EHLO', 'STARTTLS', 'EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'BODY', 'QUIT'],
    `实际是 ${verbs.join(' ')}`)
  await s.close()
})

await t('STARTTLS 之后有明文残留 = 断开', async () => {
  const s = await fakeSmtp({ mode: 'starttls', injectAfterStarttls: true })
  await assert.rejects(
    () => sendMail(MAIL(s.port, { security: 'starttls' }), MESSAGE),
    (error) => error instanceof SmtpError && /明文残留|中间人/.test(error.message),
  )
  await s.close()
})

await t('服务器不支持 STARTTLS 时明确报错，不降级', async () => {
  const s = await fakeSmtp({ mode: 'plain' })   // EHLO 里没有 STARTTLS
  await assert.rejects(
    () => sendMail(MAIL(s.port, { security: 'starttls' }), MESSAGE),
    (error) => /不支持 STARTTLS/.test(error.message),
  )
  // 关键：认证信息一个字节都没发出去
  assert.ok(!s.log.some((e) => e.verb === 'AUTH'), '不支持 STARTTLS 时不该继续发 AUTH')
  await s.close()
})

await t('认证失败带出服务器原话', async () => {
  const s = await fakeSmtp({ reject: { at: 'AUTH', reply: '535 Login fail. Please use authorization code' } })
  await assert.rejects(
    () => sendMail(MAIL(s.port), MESSAGE),
    (error) => error.code === 535 && /authorization code/.test(error.message),
  )
  await s.close()
})

await t('收件人被拒 = 明确失败', async () => {
  const s = await fakeSmtp({ reject: { at: 'RCPT', reply: '550 5.1.1 User unknown' } })
  await assert.rejects(
    () => sendMail(MAIL(s.port), MESSAGE),
    (error) => error.code === 550 && error.stage === 'RCPT TO',
  )
  await s.close()
})

await t('信体被拒 = 明确失败', async () => {
  const s = await fakeSmtp({ reject: { at: 'BODY', reply: '554 5.7.1 Spam detected' } })
  await assert.rejects(
    () => sendMail(MAIL(s.port), MESSAGE),
    (error) => error.code === 554,
  )
  await s.close()
})

await t('连不上 = 明确失败，不挂着', async () => {
  await assert.rejects(
    () => sendMail(MAIL(1, { timeoutMs: 2000 }), MESSAGE),
    (error) => error instanceof SmtpError && /连不上/.test(error.message),
  )
})

await t('服务器不吭声 = 超时而不是永久挂起', async () => {
  const server = createTlsServer(TLS_OPTS, () => { /* 一句话都不说 */ })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const started = Date.now()
  await assert.rejects(
    () => sendMail(MAIL(server.address().port, { timeoutMs: 600 }), MESSAGE),
    (error) => /超过 600ms/.test(error.message),
  )
  assert.ok(Date.now() - started < 4000, '不该等太久')
  await new Promise((r) => server.close(r))
})

await t('不认识的证书 = 拒绝连接（TLS 校验没被关掉）', async () => {
  const s = await fakeSmtp({ mode: 'implicit' })
  // 同一个测试文件，但子进程里不挂 CA。能连上就说明客户端根本没验证书。
  // 子进程用 --eval 跑，它的相对路径是相对 cwd 而不是这个文件，所以必须给绝对 URL。
  const probe = `
    import { sendMail } from ${JSON.stringify(new URL('../mailer/smtp.mjs', import.meta.url).href)}
    try {
      await sendMail(${JSON.stringify(MAIL(s.port))}, ${JSON.stringify(MESSAGE)})
      console.log('CONNECTED')
    } catch (error) { console.log('REFUSED:' + error.message) }
  `
  // 必须是**异步**的 execFile：execFileSync 会锁死父进程的事件循环，
  // 假服务器连 TLS 握手都回不了，子进程只会等到超时——那样这条测试就变成
  // 在测超时，而不是在测证书校验。
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '--eval', probe],
    { encoding: 'utf8', env: { ...process.env, NODE_EXTRA_CA_CERTS: '' } })
  assert.match(stdout, /REFUSED:.*(self-signed|unable to verify)/i, `子进程实际输出：${stdout.trim()}`)
  await s.close()
})

console.log(results.join('\n'))
console.log(`\n${passed} 项通过${process.exitCode ? '，有失败' : ''}\n`)
process.exit(process.exitCode ?? 0)
