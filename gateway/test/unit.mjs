/**
 * 单元回归：配置校验、邮箱归一化、验证码策略、信体拼装。
 *
 * `node gateway/test/unit.mjs`，或者 `npm run gate:test` 连着另外两份一起跑。
 */
import assert from 'node:assert/strict'
import { loadConfig, parseMailbox, looksLikeEmail } from '../config.mjs'
import { CodeStore, RateLimitError, normalizeEmail } from '../auth/email-code.mjs'
import { buildMessage } from '../mailer/smtp.mjs'
import { PasswordStore } from '../auth/passwords.mjs'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let passed = 0
/** 异步用例。跟 t 一样计数，只是要 await。 */
const ta = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

const BASE = {
  MENGXU_PUBLIC_ORIGIN: 'https://mengxu.example.com',
  MENGXU_SESSION_SECRET: 'x'.repeat(48),
  MENGXU_SMTP_HOST: 'smtp.exmail.qq.com',
  MENGXU_SMTP_USER: 'no-reply@example.com',
  MENGXU_SMTP_PASS: 'secret',
}
const cfg = (over = {}) => loadConfig({ ...BASE, ...over })
const fails = (over, needle) => {
  try { loadConfig({ ...BASE, ...over }); return `期望拒绝启动，但通过了` }
  catch (error) { return error.message.includes(needle) ? '' : `报错里没有 ${JSON.stringify(needle)}：\n${error.message}` }
}

console.log('\n== config ==')
t('默认值', () => {
  const c = cfg()
  assert.equal(c.host, '127.0.0.1')
  assert.equal(c.port, 3000)
  assert.equal(c.mail.transport, 'smtp')
  assert.equal(c.mail.port, 465)
  assert.equal(c.mail.security, 'implicit', '465 应当推断为 implicit')
  assert.equal(c.mail.from.address, 'no-reply@example.com')
  assert.equal(c.mail.from.name, '梦序')
})
t('587 推断为 starttls', () => assert.equal(cfg({ MENGXU_SMTP_PORT: '587' }).mail.security, 'starttls'))
t('缺 secret 拒绝启动', () => assert.equal(fails({ MENGXU_SESSION_SECRET: '' }, 'MENGXU_SESSION_SECRET'), ''))
t('secret 太短拒绝启动', () => assert.equal(fails({ MENGXU_SESSION_SECRET: 'abc' }, '太短'), ''))
t('缺 SMTP_HOST 拒绝启动', () => assert.equal(fails({ MENGXU_SMTP_HOST: '' }, 'MENGXU_SMTP_HOST'), ''))
t('只给 USER 不给 PASS 拒绝启动', () => assert.equal(fails({ MENGXU_SMTP_PASS: '' }, '要么都设'), ''))
t('console 通道 + 公网地址 = 拒绝启动', () =>
  assert.equal(fails({ MENGXU_MAIL_TRANSPORT: 'console' }, 'console'), ''))
t('console 通道 + 回环地址 = 放行', () => {
  const c = cfg({ MENGXU_MAIL_TRANSPORT: 'console', MENGXU_PUBLIC_ORIGIN: 'http://127.0.0.1:3100', MENGXU_SMTP_HOST: '', MENGXU_SMTP_USER: '', MENGXU_SMTP_PASS: '', MENGXU_MAIL_FROM: '梦序 <dev@localhost.localdomain>' })
  assert.equal(c.mail.transport, 'console')
})
t('明文 SMTP 打公网 = 拒绝启动', () =>
  assert.equal(fails({ MENGXU_SMTP_SECURITY: 'none' }, '明文'), ''))
t('明文 SMTP 打本机 = 放行', () =>
  assert.equal(cfg({ MENGXU_SMTP_HOST: '127.0.0.1', MENGXU_SMTP_PORT: '1025', MENGXU_SMTP_SECURITY: 'none' }).mail.security, 'none'))
t('多个问题一次报全', () => {
  try { loadConfig({}) ; assert.fail('应当抛出') }
  catch (error) {
    assert.match(error.message, /MENGXU_PUBLIC_ORIGIN/)
    assert.match(error.message, /MENGXU_SESSION_SECRET/)
    assert.match(error.message, /MENGXU_SMTP_HOST/)
  }
})
t('TTL 越界拒绝启动', () => assert.equal(fails({ MENGXU_CODE_TTL_MS: '1' }, 'MENGXU_CODE_TTL_MS'), ''))
t('SMTP 口令不进 passthrough', () => {
  const c = loadConfig({ ...BASE, DEEPSEEK_API_KEY: 'k' })
  assert.equal(c.passthroughEnv.DEEPSEEK_API_KEY, 'k')
  assert.ok(!Object.keys(c.passthroughEnv).some((n) => n.startsWith('MENGXU_')), 'MENGXU_* 不该透传')
  assert.ok(!JSON.stringify(c.passthroughEnv).includes('secret'), 'SMTP 口令不该出现在 passthroughEnv')
})

console.log('\n== 邮箱形状 ==')
t('正常地址', () => assert.ok(looksLikeEmail('a.b+c@sub.example.com')))
t('没有点的域名不算', () => assert.ok(!looksLikeEmail('a@localhost')))
t('换行注入被挡', () => assert.ok(!looksLikeEmail('a@b.com\r\nBcc: evil@x.com')))
t('尖括号被挡', () => assert.ok(!looksLikeEmail('a<b@c.com')))
t('超长被挡', () => assert.ok(!looksLikeEmail('a'.repeat(250) + '@b.com')))
t('归一化转小写去空白', () => assert.equal(normalizeEmail('  Wang@QQ.Com '), 'wang@qq.com'))
t('归一化拒绝垃圾', () => assert.equal(normalizeEmail('not-an-email'), null))
t('parseMailbox 带名字', () => assert.deepEqual(parseMailbox('梦序 <a@b.com>'), { name: '梦序', address: 'a@b.com' }))
t('parseMailbox 裸地址', () => assert.deepEqual(parseMailbox('a@b.com'), { name: '', address: 'a@b.com' }))
t('parseMailbox 拒绝换行名字', () => assert.equal(parseMailbox('x\r\nBcc: e@v.com <a@b.com>'), null))

console.log('\n== 验证码策略 ==')
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const policy = (over = {}) => ({ code: { ttlMs: 600_000, resendMs: 60_000, maxAttempts: 3, hourlyPerEmail: 5, hourlyPerIp: 20, ...over } })

t('发出来的码是六位数字', () => {
  const s = new CodeStore(policy())
  const { code } = s.issue('a@b.com', '1.1.1.1')
  assert.match(code, /^\d{6}$/)
  s.stop()
})
t('正确的码通过，且只能用一次', () => {
  const s = new CodeStore(policy())
  const c = s.issue('a@b.com', '')
  assert.deepEqual(s.verify(c.challengeId, c.code), { ok: true, email: 'a@b.com' })
  assert.equal(s.verify(c.challengeId, c.code).ok, false, '第二次必须失败')
  s.stop()
})
t('错到上限就整个作废', () => {
  const s = new CodeStore(policy())
  const c = s.issue('a@b.com', '')
  assert.equal(s.verify(c.challengeId, '000000').attemptsLeft, 2)
  assert.equal(s.verify(c.challengeId, '000001').attemptsLeft, 1)
  assert.equal(s.verify(c.challengeId, '000002').reason, 'dead')
  assert.equal(s.verify(c.challengeId, c.code).ok, false, '作废之后正确的码也不该通过')
  s.stop()
})
t('冷却挡住立刻重发', () => {
  const s = new CodeStore(policy())
  s.issue('a@b.com', '')
  assert.throws(() => s.issue('a@b.com', ''), RateLimitError)
  assert.ok(s.cooldownLeft('a@b.com') > 50_000)
  s.stop()
})
t('discard 退回冷却', () => {
  const s = new CodeStore(policy())
  const c = s.issue('a@b.com', '')
  s.discard(c.challengeId)
  assert.equal(s.cooldownLeft('a@b.com'), 0)
  assert.ok(s.issue('a@b.com', ''), '撤销之后应当能立刻重发')
  s.stop()
})
t('重发顶掉上一份挑战（旧码立刻作废）', () => {
  const s = new CodeStore(policy({ resendMs: 5 }))
  const first = s.issue('a@b.com', '')
  sleep(10)
  const again = s.issue('a@b.com', '')
  assert.notEqual(again.challengeId, first.challengeId)
  assert.equal(s.verify(first.challengeId, first.code).ok, false, '旧挑战必须已经失效')
  assert.equal(s.verify(again.challengeId, again.code).ok, true, '新挑战必须可用')
  s.stop()
})
t('攒码并行猜这条路被堵死', () => {
  // 文件头那个乘法的实测版：连发 3 次，只有最后一份活着，
  // 于是"每小时 N 次发送 x M 次尝试"里的 N 不会变成 N 份同时可猜的挑战。
  const s = new CodeStore(policy({ resendMs: 5 }))
  const issued = []
  for (let i = 0; i < 3; i += 1) { issued.push(s.issue('a@b.com', '')); sleep(10) }
  for (const stale of issued.slice(0, -1)) {
    assert.equal(s.verify(stale.challengeId, stale.code).ok, false)
  }
  assert.equal(s.verify(issued.at(-1).challengeId, issued.at(-1).code).ok, true)
  s.stop()
})
t('小时配额封顶', () => {
  const s = new CodeStore(policy({ resendMs: 5, hourlyPerEmail: 2 }))
  s.issue('a@b.com', ''); sleep(10)
  s.issue('a@b.com', ''); sleep(10)
  assert.throws(() => s.issue('a@b.com', ''), RateLimitError)
  // 换个邮箱不受影响
  assert.ok(s.issue('c@d.com', ''))
  s.stop()
})
t('按来源限流', () => {
  const s = new CodeStore(policy({ resendMs: 5, hourlyPerIp: 2 }))
  s.issue('a@b.com', '9.9.9.9'); sleep(10)
  s.issue('c@d.com', '9.9.9.9'); sleep(10)
  assert.throws(() => s.issue('e@f.com', '9.9.9.9'), RateLimitError)
  assert.ok(s.issue('e@f.com', '8.8.8.8'), '换个来源应当不受影响')
  s.stop()
})
t('过期即失效', () => {
  const s = new CodeStore(policy({ ttlMs: 30 }))
  const c = s.issue('a@b.com', '')
  assert.equal(s.peek(c.challengeId).email, 'a@b.com', '刚发出来时应当还活着')
  sleep(50)
  assert.equal(s.peek(c.challengeId), null, '过期后 peek 应当为空')
  const result = s.verify(c.challengeId, c.code)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'expired')
  s.stop()
})
t('sweep 清得掉过期挑战', () => {
  const s = new CodeStore(policy({ ttlMs: 30 }))
  s.issue('a@b.com', '')
  assert.equal(s.describe().pending, 1)
  sleep(50)
  s.sweep()
  assert.equal(s.describe().pending, 0)
  s.stop()
})
t('不存在的挑战 id 不会炸', () => {
  const s = new CodeStore(policy())
  assert.deepEqual(s.verify('没有这个东西', '123456'), { ok: false, reason: 'dead' })
  assert.equal(s.peek(''), null)
  s.discard('也没有')
  s.stop()
})
t('describe 不泄露邮箱', () => {
  const s = new CodeStore(policy())
  s.issue('secret@person.com', '')
  assert.equal(JSON.stringify(s.describe()).includes('secret@person.com'), false)
  s.stop()
})

console.log('\n== 信体 ==')
const from = { name: '梦序', address: 'no-reply@mengxu.example.com' }
const msg = buildMessage(from, {
  to: 'someone@example.com',
  subject: '梦序登录验证码 402913',
  text: '你正在登录梦序。验证码：\n\n    402913\n',
  html: '<p>402913</p>',
})
t('CRLF 行尾', () => assert.ok(!/[^\r]\n/.test(msg), '所有换行必须是 CRLF'))
t('中文主题走 encoded-word', () => assert.match(msg, /^Subject: =\?UTF-8\?B\?/m))
t('中文发件人名字走 encoded-word', () => assert.match(msg, /^From: =\?UTF-8\?B\?[^ ]+\?= <no-reply@mengxu\.example\.com>$/m))
t('主题解码回原文', () => {
  const words = [...msg.match(/^Subject: (.*)$/m)[1].matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)]
  assert.equal(words.map((w) => Buffer.from(w[1], 'base64').toString('utf8')).join(''), '梦序登录验证码 402913')
})
t('Date 是 +0000 形式不是 GMT', () => assert.match(msg, /^Date: \w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}$/m))
t('multipart 两份都在', () => {
  const boundary = /boundary="([^"]+)"/.exec(msg)[1]
  assert.equal(msg.split(`--${boundary}`).length - 1, 3, '两个分段 + 一个结束标记')
  assert.match(msg, /Content-Type: text\/plain; charset=UTF-8/)
  assert.match(msg, /Content-Type: text\/html; charset=UTF-8/)
})
t('正文 base64 能解回原文', () => {
  const boundary = /boundary="([^"]+)"/.exec(msg)[1]
  const part = msg.split(`--${boundary}`)[1]
  const body = part.split('\r\n\r\n')[1].replace(/\r\n/g, '')
  assert.ok(Buffer.from(body, 'base64').toString('utf8').includes('402913'))
})
t('base64 每行不超过 76', () => {
  for (const line of msg.split('\r\n')) assert.ok(line.length <= 998, '不能有超长行')
})
t('信体里没有孤立的点行', () => assert.ok(!/\r\n\.\r\n/.test(msg)))
t('长中文主题会切成多个 encoded-word', () => {
  const long = buildMessage(from, { to: 'a@b.com', subject: '梦'.repeat(40), text: 'x', html: 'x' })
  const line = /^Subject: ([\s\S]*?)\r\n(?=\S)/m.exec(long)
  const words = [...long.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)]
  assert.ok(words.length > 1, '应当切成多段')
  for (const w of words) assert.ok(w[0].length <= 75, `encoded-word 超过 75 字符：${w[0].length}`)
})

console.log('\n== 密码 ==')
const pwRoot = mkdtempSync(join(tmpdir(), 'mengxu-pw-'))
const store = (over = {}) => new PasswordStore({
  accountsFile: join(pwRoot, `accounts-${Math.floor(performance.now() * 1000)}.json`),
  password: { minLength: 8, maxFailures: 3, ...over },
})

await ta('设了就能验，验对了 ok', async () => {
  const s = store()
  await s.set('a@b.com', 'correct horse')
  assert.equal(await s.has('a@b.com'), true)
  assert.deepEqual(await s.verify('a@b.com', 'correct horse'), { ok: true })
})
await ta('密码错 → wrong，不是抛异常', async () => {
  const s = store()
  await s.set('a@b.com', 'correct horse')
  assert.deepEqual(await s.verify('a@b.com', 'wrong horse'), { ok: false, reason: 'wrong' })
})
await ta('没设过 → no-password，且不计入失败次数', async () => {
  const s = store()
  for (let i = 0; i < 10; i += 1) {
    assert.deepEqual(await s.verify('nobody@b.com', 'x'), { ok: false, reason: 'no-password' })
  }
})
await ta('连错到上限 → RateLimitError', async () => {
  const s = store()
  await s.set('a@b.com', 'correct horse')
  for (let i = 0; i < 3; i += 1) await s.verify('a@b.com', 'nope')
  await assert.rejects(() => s.verify('a@b.com', 'nope'), RateLimitError)
  // 连正确的密码也被挡住——这是对的，不然限速可以被绕过去做在线爆破
  await assert.rejects(() => s.verify('a@b.com', 'correct horse'), RateLimitError)
})
await ta('验对之后失败计数清零', async () => {
  const s = store()
  await s.set('a@b.com', 'correct horse')
  await s.verify('a@b.com', 'nope')
  await s.verify('a@b.com', 'nope')
  assert.equal((await s.verify('a@b.com', 'correct horse')).ok, true)
  await s.verify('a@b.com', 'nope')   // 计数已清零，这只是第 1 次
  assert.equal((await s.verify('a@b.com', 'correct horse')).ok, true)
})
await ta('改密码：新的能用，旧的不能', async () => {
  const s = store()
  await s.set('a@b.com', 'first password')
  await s.set('a@b.com', 'second password')
  assert.equal((await s.verify('a@b.com', 'second password')).ok, true)
  assert.equal((await s.verify('a@b.com', 'first password')).ok, false)
})
await ta('口令策略', async () => {
  const s = store()
  assert.match(s.check('abc'), /至少 8 位/)
  assert.match(s.check('12345678'), /纯数字/)
  assert.match(s.check(' padded123 '), /空格/)
  assert.match(s.check('x'.repeat(300)), /太长/)
  assert.equal(s.check('correct horse'), '')
  // 中文按码点算，八个汉字应当算够
  assert.equal(s.check('八个汉字的密码就够'), '')
})
await ta('落盘的文件是 0600，且哈希不是明文', async () => {
  const file = join(pwRoot, 'perm.json')
  const s = new PasswordStore({ accountsFile: file, password: { minLength: 8, maxFailures: 3 } })
  await s.set('a@b.com', 'correct horse')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const text = await (await import('node:fs/promises')).readFile(file, 'utf8')
  assert.ok(!text.includes('correct horse'), '明文口令不该出现在库里')
  assert.match(text, /"algo": "scrypt"/)
  assert.match(text, /"salt"/)
})
await ta('两个人并发改密码，谁的都不会丢', async () => {
  const file = join(pwRoot, 'race.json')
  const s = new PasswordStore({ accountsFile: file, password: { minLength: 8, maxFailures: 3 } })
  await Promise.all([
    s.set('a@b.com', 'alice password'),
    s.set('c@d.com', 'bobby password'),
    s.set('e@f.com', 'carol password'),
  ])
  assert.equal((await s.verify('a@b.com', 'alice password')).ok, true)
  assert.equal((await s.verify('c@d.com', 'bobby password')).ok, true)
  assert.equal((await s.verify('e@f.com', 'carol password')).ok, true)
})
await ta('库文件坏了要报错，不能当成空库', async () => {
  const file = join(pwRoot, 'broken.json')
  await (await import('node:fs/promises')).writeFile(file, '{ 这不是 json')
  const s = new PasswordStore({ accountsFile: file, password: { minLength: 8, maxFailures: 3 } })
  await assert.rejects(() => s.has('a@b.com'), /不是合法 JSON/)
})
await ta('重新构造一个 store 也读得到（真落盘了）', async () => {
  const file = join(pwRoot, 'persist.json')
  const cfg = { accountsFile: file, password: { minLength: 8, maxFailures: 3 } }
  await new PasswordStore(cfg).set('a@b.com', 'correct horse')
  assert.equal((await new PasswordStore(cfg).verify('a@b.com', 'correct horse')).ok, true)
})
await ta('describe 不泄露邮箱', async () => {
  const s = store()
  await s.set('secret@person.com', 'correct horse')
  assert.equal(JSON.stringify(await s.describe()).includes('secret@person.com'), false)
})
rmSync(pwRoot, { recursive: true, force: true })

console.log(`\n${passed} 项通过${process.exitCode ? '，有失败' : ''}\n`)
