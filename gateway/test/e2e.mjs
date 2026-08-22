/**
 * 端到端：起一个真网关（console 发信通道），把登录到代理这一整条路走完。
 * 包括真的 spawn 一个 dsh 实例并代理首页。
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { connect } from 'node:net'

import { resolve } from 'node:path'
const REPO = resolve(import.meta.dirname, '..', '..')
const PORT = 31777
const ORIGIN = `http://127.0.0.1:${PORT}`
const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const CAROL = 'carol@example.com'
const STRANGER = 'nobody@example.com'

const root = mkdtempSync(join(tmpdir(), 'mengxu-e2e-'))
const allowlist = join(root, 'allowlist.txt')
writeFileSync(allowlist, `# 测试名单\n${ALICE}   爱丽丝\n${BOB.toUpperCase()}  # 故意写成大写，验归一化\n${CAROL}  卡罗尔\n`)

let passed = 0
const results = []
async function t(name, fn) {
  try { await fn(); passed += 1; results.push(`  ok   ${name}`) }
  catch (error) { results.push(`  FAIL ${name}\n       ${(error.stack ?? error.message).split('\n').slice(0, 4).join('\n       ')}`); process.exitCode = 1 }
}

// ── 起网关 ──────────────────────────────────────────────────────────────
let log = ''
const gate = spawn(process.execPath, ['gateway/server.mjs'], {
  cwd: REPO,
  env: {
    ...process.env,
    MENGXU_GATE_HOST: '127.0.0.1',
    MENGXU_GATE_PORT: String(PORT),
    MENGXU_PUBLIC_ORIGIN: ORIGIN,
    MENGXU_SESSION_SECRET: 'e2e-secret-'.padEnd(48, 'x'),
    MENGXU_MAIL_TRANSPORT: 'console',
    MENGXU_MAIL_FROM: '梦序 <dev@mengxu.test>',
    MENGXU_SMTP_HOST: '', MENGXU_SMTP_USER: '', MENGXU_SMTP_PASS: '',
    MENGXU_USERS_ROOT: join(root, 'users'),
    MENGXU_ALLOWLIST: allowlist,
    MENGXU_TEMPLATE_HOME: join(process.env.HOME, '.dsh'),
    MENGXU_HARNESS_DIR: REPO,
    MENGXU_MAX_INSTANCES: '2',
    MENGXU_CODE_RESEND_MS: '5000',
    // 这份回归一轮要给同一个邮箱发十几次码，默认的 5 次/小时是给真人定的。
    // 配额本身还管不管用，由 unit.mjs 的「小时配额封顶」盯着，不在这里测。
    MENGXU_CODE_HOURLY_PER_EMAIL: '100',
    MENGXU_CODE_HOURLY_PER_IP: '1000',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
gate.stdout.on('data', (c) => { log += c })
gate.stderr.on('data', (c) => { log += c })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitForLog(re, deadlineMs = 20000) {
  const until = Date.now() + deadlineMs
  while (Date.now() < until) {
    const m = re.exec(log)
    if (m) return m
    await sleep(50)
  }
  throw new Error(`日志里没等到 ${re}\n--- 日志 ---\n${log}`)
}

await waitForLog(/网关就绪/)

// ── 小工具 ──────────────────────────────────────────────────────────────
const get = (path, headers = {}) => fetch(ORIGIN + path, { redirect: 'manual', headers })
const post = (path, fields, headers = {}) => fetch(ORIGIN + path, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN, ...headers },
  body: new URLSearchParams(fields).toString(),
})
const cookieOf = (res) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ')

/**
 * 发一次码，返回 { page, challenge, code }。
 *
 * 断言写在这里而不是散在各个用例里：没有它，一旦撞上限流，各处拿到的都是
 * 一个 `null.1` 的 TypeError，得回头翻半天才知道是配额用光了。
 */
async function sendCode(email, returnTo = '/', extra = {}) {
  const before = log.length
  const sent = await post('/auth/email/code', { email, returnTo, ...extra })
  const page = await sent.text()
  assert.equal(sent.status, 200,
    `发码应当 200，实际 ${sent.status}。页面上的话：${/class="error">([^<]*)/.exec(page)?.[1] ?? '（无）'}`)
  const challenge = /name="challenge" value="([^"]+)"/.exec(page)?.[1]
  assert.ok(challenge, `第二步页面里应当有 challenge，实际拿到的是第一步的页面`)
  const code = /验证码 (\d{6})/.exec(log.slice(before))?.[1]
  assert.ok(code, `日志里应当有六位码，实际日志尾部：\n${log.slice(before)}`)
  return { page, challenge, code }
}

/** 走完「发码 -> 从日志里捞码 -> 验码」，返回会话 cookie。 */
async function login(email) {
  const { challenge, code } = await sendCode(email)
  const done = await post('/auth/email/verify', { challenge, code, returnTo: '/' })
  assert.equal(done.status, 302, `验码应当 302，实际 ${done.status}`)
  const cookie = cookieOf(done)
  assert.match(cookie, /^mengxu_sid=/, '应当种下会话 cookie')
  return { cookie, challenge, code }
}

try {
  // ── 未登录 ────────────────────────────────────────────────────────────
  await t('未登录访问 / → 登录页第一步', async () => {
    const res = await get('/', { accept: 'text/html' })
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.match(html, /name="email"/)
    assert.match(html, /发送验证码/)
    assert.ok(!html.includes('name="code"'), '第一步不该出现验证码输入框')
  })

  await t('未登录 /api/* → 401 JSON 而不是 HTML', async () => {
    const res = await get('/api/anything')
    assert.equal(res.status, 401)
    assert.match(res.headers.get('content-type'), /application\/json/)
    assert.deepEqual(await res.json(), { error: 'unauthenticated', loginUrl: '/auth/login' })
  })

  await t('GET /auth/email/code → 405', async () => {
    const res = await get('/auth/email/code')
    assert.equal(res.status, 405)
    assert.equal(res.headers.get('allow'), 'POST')
  })

  // ── 准入 ──────────────────────────────────────────────────────────────
  await t('名单外的邮箱 → 403，且一封信都没发', async () => {
    const before = log.length
    const res = await post('/auth/email/code', { email: STRANGER, returnTo: '/' })
    assert.equal(res.status, 403)
    assert.match(await res.text(), /还没有被授权/)
    assert.ok(!log.slice(before).includes('验证码'), '未授权地址绝不能收到信')
    assert.ok(!log.slice(before).includes(STRANGER + '\n      主题'), '不该走到发信')
  })

  await t('畸形邮箱 → 400，不进限流账本', async () => {
    const res = await post('/auth/email/code', { email: 'not an email', returnTo: '/' })
    assert.equal(res.status, 400)
    assert.match(await res.text(), /看着不太对/)
  })

  await t('名单里写成大写也认（归一化）', async () => {
    const res = await post('/auth/email/code', { email: BOB, returnTo: '/' })
    assert.equal(res.status, 200, '名单里是 BOB@EXAMPLE.COM，小写登录应当认')
  })

  // ── 验证码 ────────────────────────────────────────────────────────────
  let alice
  await t('完整登录：发码 → 验码 → 拿到票据', async () => {
    alice = await login(ALICE)
  })

  await t('验证码不能用第二次', async () => {
    const res = await post('/auth/email/verify', { challenge: alice.challenge, code: alice.code, returnTo: '/' })
    assert.equal(res.status, 400)
    assert.match(await res.text(), /已失效/)
  })

  await t('错码 → 400 并显示剩余次数，挑战还活着', async () => {
    await sleep(5100)   // 等过冷却
    const { challenge, code } = await sendCode(ALICE)

    const bad = await post('/auth/email/verify', { challenge, code: '000000', returnTo: '/' })
    assert.equal(bad.status, 400)
    const html = await bad.text()
    assert.match(html, /还能再试 4 次/)
    assert.match(html, /name="code"/, '错码之后应当停在第二步')
    assert.ok(html.includes(ALICE), '第二步应当还显示收件地址')

    // 正确的码仍然可用
    const good = await post('/auth/email/verify', { challenge, code, returnTo: '/' })
    assert.equal(good.status, 302)
  })

  await t('冷却期内重发 → 429，并说还要等多久', async () => {
    const res = await post('/auth/email/code', { email: ALICE, returnTo: '/' })
    assert.equal(res.status, 429)
    assert.match(await res.text(), /还要等 \d+ 秒/)
  })

  await t('第二步页面带着两个倒计时的数', async () => {
    await sleep(5100)
    const { page } = await sendCode(ALICE)
    const cooldown = Number(/data-cooldown-ms="(\d+)"/.exec(page)?.[1])
    const expires = Number(/data-expires-ms="(\d+)"/.exec(page)?.[1])
    assert.ok(cooldown > 3000 && cooldown <= 5000, `重发冷却应当接近 5000ms，实际 ${cooldown}`)
    assert.ok(expires > 9 * 60_000 && expires <= 10 * 60_000, `有效期应当接近 10 分钟，实际 ${expires}`)
    // 脚本没跑时也得有话说，不能是一片空白。
    assert.match(page, /分钟内有效/)
  })

  await t('冷却期内点重发：留在第二步，不丢挑战', async () => {
    await sleep(5100)
    const { challenge } = await sendCode(ALICE)

    // 立刻再点一次「重新发送」——表单里带着 challenge，就像页面上那个按钮一样。
    const again = await post('/auth/email/code', { email: ALICE, challenge, returnTo: '/' })
    assert.equal(again.status, 429)
    const page = await again.text()
    assert.match(page, /name="code"/, '应当留在第二步，而不是被踢回填邮箱')
    assert.ok(page.includes(`value="${challenge}"`), '手上那个挑战不该被丢掉')
    assert.match(page, /还要等 \d+ 秒/)
    assert.match(page, /data-cooldown-ms="[1-9]/, '倒计时应当接着走，不是从 0 开始')
  })

  await t('重发会顶掉上一份码', async () => {
    await sleep(5100)
    const { challenge: c1, code: k1 } = await sendCode(ALICE)
    await sleep(5100)
    const { challenge: c2, code: k2 } = await sendCode(ALICE)

    const stale = await post('/auth/email/verify', { challenge: c1, code: k1, returnTo: '/' })
    assert.equal(stale.status, 400, '旧码必须已经作废')
    const fresh = await post('/auth/email/verify', { challenge: c2, code: k2, returnTo: '/' })
    assert.equal(fresh.status, 302, '新码必须可用')
  })

  // ── 密码 ──────────────────────────────────────────────────────────────
  //
  // 顺序是有讲究的：限速那条会把 CAROL 锁进失败窗口，所以它必须排在所有还要
  // 用 CAROL 验密码的用例**后面**。踩过一次——被锁住之后「改密码要当前密码」
  // 那条拿到的是 429 而不是 400，看起来像功能坏了。
  const PASSWORD = 'correct horse battery'
  const NEW_PASSWORD = 'a different secret'

  /** 验邮箱换一张设密码的短票。短票 15 分钟有效，且**失败不消耗**。 */
  async function grantFor(email) {
    const { challenge, code } = await sendCode(email, '/', { intent: 'password' })
    const verified = await post('/auth/email/verify', { challenge, code, intent: 'password', returnTo: '/' })
    assert.equal(verified.status, 200, `验码应当停在设密码那一步，实际 ${verified.status}`)
    const page = await verified.text()
    const grant = /name="grant" value="([^"]+)"/.exec(page)?.[1]
    assert.ok(grant, '验完码应当发一张设密码的短票')
    assert.ok(!/name="current"/.test(page), '刚验过邮箱不该再要当前密码')
    return grant
  }

  const savePassword = (grant, password, confirm = password) =>
    post('/auth/password', { grant, password, confirm, returnTo: '/' })

  await t('首屏是密码登录，不是验证码', async () => {
    const html = await (await get('/auth/login', { accept: 'text/html' })).text()
    assert.match(html, /name="password"/)
    assert.match(html, /用验证码登录/)
    assert.match(html, /设置 \/ 忘记密码/)
  })

  await t('没设过密码就登录 → 说清楚去哪设，不是含糊的失败', async () => {
    const res = await post('/auth/password/login', { email: CAROL, password: 'whatever123', returnTo: '/' })
    assert.equal(res.status, 400)
    assert.match(await res.text(), /还没有设过密码/)
  })

  await t('名单外的邮箱走密码登录 → 403', async () => {
    const res = await post('/auth/password/login', { email: STRANGER, password: 'whatever123', returnTo: '/' })
    assert.equal(res.status, 403)
    assert.match(await res.text(), /还没有被授权/)
  })

  await t('口令策略：一张短票挡下三种写法，且票还活着', async () => {
    await sleep(5100)
    const grant = await grantFor(BOB)
    assert.match(await (await savePassword(grant, 'good password', 'other password')).text(), /两次输入的新密码不一样/)
    assert.match(await (await savePassword(grant, 'abc')).text(), /至少 8 位/)
    assert.match(await (await savePassword(grant, '12345678')).text(), /纯数字/)
    // 被拒三次之后同一张票仍然可用：拒绝不该消耗授权，否则每错一次都要重收信
    assert.equal((await savePassword(grant, 'finally a good one')).status, 302)
  })

  let carolCookie = ''
  await t('设置密码：验邮箱 → 定密码 → 顺手就登进去了', async () => {
    await sleep(5100)
    const saved = await savePassword(await grantFor(CAROL), PASSWORD)
    assert.equal(saved.status, 302, '设完密码应当直接发票据，不该让人再登一次')
    carolCookie = cookieOf(saved)
    assert.match(carolCookie, /^mengxu_sid=/)
  })

  await t('用刚设的密码登录', async () => {
    const res = await post('/auth/password/login', { email: CAROL, password: PASSWORD, returnTo: '/' })
    assert.equal(res.status, 302)
    assert.match(cookieOf(res), /^mengxu_sid=/)
  })

  await t('大小写不同的同一个邮箱也认（归一化到同一个账号）', async () => {
    const res = await post('/auth/password/login', { email: CAROL.toUpperCase(), password: PASSWORD, returnTo: '/' })
    assert.equal(res.status, 302)
  })

  await t('密码错 → 400，且不回显密码', async () => {
    const res = await post('/auth/password/login', { email: CAROL, password: 'wrong password', returnTo: '/' })
    assert.equal(res.status, 400)
    const html = await res.text()
    assert.match(html, /邮箱或密码不对/)
    assert.ok(!html.includes(PASSWORD), '页面上绝不能回显密码')
  })

  await t('没有短票也没有会话就想设密码 → 401', async () => {
    const res = await post('/auth/password', { password: PASSWORD, confirm: PASSWORD, returnTo: '/' })
    assert.equal(res.status, 401)
    assert.match(await res.text(), /授权已经过期/)
  })

  await t('伪造的短票不管用', async () => {
    const res = await post('/auth/password', {
      grant: 'v1.eyJzdWIiOiJhQGIuY29tIiwicHVycG9zZSI6InNldC1wYXNzd29yZCIsImV4cCI6OTk5OTk5OTk5OTk5OX0.zzzz',
      password: PASSWORD, confirm: PASSWORD, returnTo: '/',
    })
    assert.equal(res.status, 401)
  })

  await t('已登录改密码：必须先给当前密码', async () => {
    const page = await (await get('/auth/password', { accept: 'text/html', cookie: carolCookie })).text()
    assert.match(page, /name="current"/, '已经有密码的人改密码，必须要当前密码')

    const wrong = await post('/auth/password',
      { current: 'not the password', password: 'brand new pass', confirm: 'brand new pass', returnTo: '/' },
      { cookie: carolCookie })
    assert.equal(wrong.status, 400)
    assert.match(await wrong.text(), /当前密码不对/)
  })

  await t('忘记密码：走验证码重设，不用当前密码；旧密码当场作废', async () => {
    await sleep(5100)
    const saved = await savePassword(await grantFor(CAROL), NEW_PASSWORD)
    assert.equal(saved.status, 302)
    assert.equal((await post('/auth/password/login', { email: CAROL, password: PASSWORD, returnTo: '/' })).status, 400)
    assert.equal((await post('/auth/password/login', { email: CAROL, password: NEW_PASSWORD, returnTo: '/' })).status, 302)
  })

  await t('whoami：未登录 401，登录后给邮箱和有没有密码', async () => {
    assert.equal((await get('/auth/whoami')).status, 401)
    const me = await (await get('/auth/whoami', { cookie: carolCookie })).json()
    assert.equal(me.email, CAROL)
    assert.equal(me.hasPassword, true)
    assert.equal(me.admitted, true)
    assert.ok(me.expiresAt > Date.now())
  })

  await t('账号库落在所有 home 之外，权限 0600，没有明文', async () => {
    const { statSync, readFileSync } = await import('node:fs')
    const usersRoot = join(root, 'users')
    const file = join(usersRoot, 'accounts.json')
    assert.equal(statSync(file).mode & 0o777, 0o600)
    const text = readFileSync(file, 'utf8')
    assert.ok(!text.includes(PASSWORD) && !text.includes(NEW_PASSWORD), '明文口令不该出现在库里')
    // 真正要守的不变式：账号库是 usersRoot 的**直接子项**。用户 home 是
    // usersRoot/<uid>/，所以只要它在这一层，就永远进不了任何一个 home。
    assert.equal(dirname(file), usersRoot)
  })

  // 限速这条放最后：它会把 CAROL 锁进失败窗口，前面任何还要验她密码的用例
  // 排在它后面都会拿到 429。
  await t('密码连错到上限 → 429，正确的密码也一起被挡', async () => {
    for (let i = 0; i < 12; i += 1) await post('/auth/password/login', { email: CAROL, password: `bad${i}`, returnTo: '/' })
    const res = await post('/auth/password/login', { email: CAROL, password: NEW_PASSWORD, returnTo: '/' })
    assert.equal(res.status, 429, '限速必须连正确密码一起挡，否则在线爆破绕得过去')
    assert.match(await res.text(), /改用验证码登录/)
  })

  // ── CSRF / 开放重定向 ─────────────────────────────────────────────────
  await t('跨站 POST → 403', async () => {
    const res = await post('/auth/email/code', { email: ALICE }, { origin: 'https://evil.example' })
    assert.equal(res.status, 403)
    assert.match(await res.text(), /cross-origin/)
  })

  await t('returnTo=//evil.com 不会变成开放重定向', async () => {
    await sleep(5100)
    const { page, challenge, code } = await sendCode(ALICE, '//evil.example/x')
    assert.ok(!page.includes('//evil.example'), `第二步的隐藏字段里不该留下 //evil.example：${/value="[^"]*evil[^"]*"/.exec(page)}`)
    const done = await post('/auth/email/verify', { challenge, code, returnTo: '//evil.example/x' })
    assert.equal(done.status, 302)
    assert.equal(done.headers.get('location'), '/', '必须回到站内根路径')
  })

  await t('篡改 cookie → 回登录页而不是放行', async () => {
    const res = await get('/', { accept: 'text/html', cookie: 'mengxu_sid=v1.aaaa.bbbb' })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /发送验证码/)
  })

  await t('无票据的 WebSocket 升级 → 401', async () => {
    const raw = await new Promise((resolve, reject) => {
      const socket = connect({ host: '127.0.0.1', port: PORT }, () => {
        socket.write('GET /api/events.mux HTTP/1.1\r\nHost: 127.0.0.1\r\n'
          + 'Upgrade: websocket\r\nConnection: Upgrade\r\n'
          + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
      })
      let buf = ''
      socket.on('data', (c) => { buf += c })
      socket.on('close', () => resolve(buf))
      socket.on('error', reject)
      setTimeout(() => { socket.destroy(); resolve(buf) }, 3000)
    })
    assert.match(raw, /^HTTP\/1\.1 401/)
  })

  // ── 代理 + 实例 ───────────────────────────────────────────────────────
  await t('登录后代理到自己的 dsh 实例（真起进程）', async () => {
    const res = await fetch(ORIGIN + '/', { redirect: 'manual', headers: { accept: 'text/html', cookie: alice.cookie } })
    assert.equal(res.status, 200, `实际 ${res.status}`)
    const html = await res.text()
    assert.match(html, /<title>[^<]*梦序[^<]*<\/title>/, `代理回来的应当是 dsh 外壳，实际开头：${html.slice(0, 200)}`)
    assert.ok(!html.includes('发送验证码'), '不该还是登录页')
  })

  await t('特权方法经网关能过 dsh 的回环围栏', async () => {
    const res = await fetch(ORIGIN + '/api/settings.describe', {
      method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: alice.cookie },
      body: JSON.stringify({}),
    })
    const body = await res.text()
    // 关键是**不是 403 forbidden**（那说明 Host 没改写）。RPC 体格式报错无所谓。
    assert.ok(!/forbidden/i.test(body), `Host 改写失效了：${res.status} ${body.slice(0, 200)}`)
  })

  let bobCookie = ''
  await t('两个人拿到两份独立的梦序', async () => {
    await sleep(5100)
    const bob = await login(BOB)
    bobCookie = bob.cookie
    const res = await fetch(ORIGIN + '/', { redirect: 'manual', headers: { accept: 'text/html', cookie: bob.cookie } })
    assert.equal(res.status, 200)
    const health = await (await get('/healthz', { cookie: bob.cookie })).json()
    assert.equal(health.instances.length, 2, `应当有两个实例，实际 ${JSON.stringify(health.instances)}`)
    assert.notEqual(health.instances[0].uid, health.instances[1].uid)
    assert.notEqual(health.instances[0].port, health.instances[1].port)
  })

  await t('从名单里删掉 → 下一个请求即失效', async () => {
    writeFileSync(allowlist, `# 只剩 bob\n${BOB}\n`)
    await sleep(50)
    const res = await get('/', { accept: 'text/html', cookie: alice.cookie })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /发送验证码/, '被删掉的人应当被弹回登录页')
  })

  await t('healthz 未登录时只回 ok，不泄露实例清单', async () => {
    const body = await (await get('/healthz')).json()
    assert.deepEqual(body, { ok: true }, `未认证的 /healthz 不该带运营信息：${JSON.stringify(body)}`)
  })

  await t('healthz 带票据才给详情，且详情里没有邮箱', async () => {
    const res = await get('/healthz', { cookie: bobCookie })
    const text = await res.text()
    const health = JSON.parse(text)
    assert.ok(Array.isArray(health.instances), '带票据时应当有实例清单')
    assert.equal(typeof health.codes.pending, 'number')
    assert.ok(!text.includes(ALICE) && !text.includes(BOB.toLowerCase()), `healthz 里出现了邮箱：${text}`)
  })
} finally {
  console.log(results.join('\n'))
  console.log(`\n${passed} 项通过${process.exitCode ? '，有失败' : ''}\n`)
  gate.kill('SIGINT')
  await new Promise((r) => { gate.once('exit', r); setTimeout(r, 12000) })
  if (process.exitCode) console.log('--- 网关日志 ---\n' + log)
  rmSync(root, { recursive: true, force: true })
  process.exit(process.exitCode ?? 0)
}
