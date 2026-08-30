/**
 * 端到端计量：真网关 + 真 dsh 实例 + 假上游，验证**账真的记下来了**。
 *
 * 为什么必须有这一份：meter.mjs 测的是代理自己（喂给它什么就记什么），
 * 证明不了最关键的那一环——**dsh 实例真的把请求发到了代理上**。那一环靠的是
 * 一串环境变量注入，链条有四段，任何一段断掉的表现都一样：
 *
 *     一切正常，就是一条账都没有。
 *
 * 这是最糟的失败方向（不会有人来投诉），所以要用真实例跑一次。链条是：
 *   1. supervisor 注入 DEEPSEEK_BASE_URL / DEEPSEEK_API_KEY（排在 passthroughEnv 后面）
 *   2. dsh app-boot 的 .env 层只填**未定义**的变量，覆盖不掉第 1 步
 *   3. dsh-llm-deepseek 的 baseURL = config.baseURL ?? environment.get('DEEPSEEK_BASE_URL')
 *   4. launch-environment 的 process 层信任度最高
 *
 * 触发点用 comicStudio/projectBibleGenerate —— 它走 llm-script 的 complete()，
 * 是这个产品里最短的一条真实 LLM 调用路径。
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const REPO = resolve(import.meta.dirname, '..', '..')
const PORT = 31788
const ORIGIN = `http://127.0.0.1:${PORT}`
const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const REAL_KEY = 'sk-REAL-KEY-ONLY-THE-GATEWAY-SHOULD-HAVE'

const root = mkdtempSync(join(tmpdir(), 'mengxu-meter-e2e-'))
const allowlist = join(root, 'allowlist.txt')
writeFileSync(allowlist, `${ALICE}\n${BOB}\n`)

let passed = 0
const results = []
const t = async (name, fn) => {
  try { await fn(); passed += 1; results.push(`  ok   ${name}`) }
  catch (error) { results.push(`  FAIL ${name}\n       ${(error.stack ?? error.message).split('\n').slice(0, 4).join('\n       ')}`); process.exitCode = 1 }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── 假 DeepSeek ─────────────────────────────────────────────────────────
const upstreamHits = []
const BIBLE = {
  title: '测试剧名', synopsis: '一句用来跑通链路的全剧梗概。'.repeat(6),
  stylePrefix: '现代都市言情剧画风，电影剧照写实质感，竖构图 9:16',
  characters: [{ name: '甲', appearance: '黑色短发，灰色风衣' }, { name: '乙', appearance: '棕色长发，米色毛衣' }, { name: '丙', appearance: '寸头，深蓝夹克' }],
}
const fakeDeepSeek = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    upstreamHits.push({ url: req.url, auth: req.headers.authorization, body: Buffer.concat(chunks).toString('utf8') })
    const model = 'deepseek-v4-flash-vision-exp'
    const frame = (o) => `data: ${JSON.stringify(o)}\n\n`
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    // 内容切成两块发，顺带覆盖「一个 JSON 事件跨 TCP 包」的情形。
    const text = JSON.stringify(BIBLE)
    res.write(frame({ id: 'c1', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta: { role: 'assistant', content: text.slice(0, 40) }, finish_reason: null }] }))
    res.write(frame({ id: 'c1', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta: { content: text.slice(40) }, finish_reason: null }] }))
    res.write(frame({
      id: 'c1', object: 'chat.completion.chunk', created: 1, model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1200, completion_tokens: 300, prompt_cache_hit_tokens: 400, completion_tokens_details: { reasoning_tokens: 50 } },
    }))
    res.write('data: [DONE]\n\n')
    res.end()
  })
})
await new Promise((r) => fakeDeepSeek.listen(0, '127.0.0.1', r))
const FAKE_UPSTREAM = `http://127.0.0.1:${fakeDeepSeek.address().port}`

// 价目表：给一个非零的价，这样"金额算出来是 0"和"根本没记账"能区分开。
const pricingFile = join(root, 'pricing.json')
writeFileSync(pricingFile, JSON.stringify({
  version: 'e2e', verified: true, currency: 'CNY',
  deepseek: { default: { input: 4, cacheRead: 0.4, output: 12 } },
}))

// ── 起网关 ──────────────────────────────────────────────────────────────
let log = ''
const gate = spawn(process.execPath, ['gateway/server.mjs'], {
  cwd: REPO,
  env: {
    ...process.env,
    MENGXU_GATE_HOST: '127.0.0.1', MENGXU_GATE_PORT: String(PORT), MENGXU_PUBLIC_ORIGIN: ORIGIN,
    MENGXU_SESSION_SECRET: 'meter-e2e-'.padEnd(48, 'y'),
    MENGXU_MAIL_TRANSPORT: 'console', MENGXU_MAIL_FROM: '梦序 <dev@mengxu.test>',
    MENGXU_SMTP_HOST: '', MENGXU_SMTP_USER: '', MENGXU_SMTP_PASS: '',
    MENGXU_USERS_ROOT: join(root, 'users'), MENGXU_ALLOWLIST: allowlist,
    MENGXU_TEMPLATE_HOME: join(process.env.HOME, '.dsh'), MENGXU_HARNESS_DIR: REPO,
    MENGXU_MAX_INSTANCES: '2',
    MENGXU_CODE_HOURLY_PER_EMAIL: '100', MENGXU_CODE_HOURLY_PER_IP: '1000',
    // ↓ 这次回归的主角
    MENGXU_METER: '1',
    MENGXU_DEEPSEEK_UPSTREAM: FAKE_UPSTREAM,
    MENGXU_PRICING_FILE: pricingFile,
    MENGXU_ADMINS: ALICE,
    DEEPSEEK_API_KEY: REAL_KEY,
    ARK_API_KEY: 'ark-fake-for-e2e',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
gate.stdout.on('data', (c) => { log += c })
gate.stderr.on('data', (c) => { log += c })

const ready = async () => {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(ORIGIN + '/healthz'); if (r.ok) return } catch { /* 还没起 */ }
    await sleep(200)
  }
  throw new Error(`网关没起来：\n${log}`)
}

/**
 * 走验证码登录，拿 cookie。
 * 验码那一步认的是**挑战票**（第二步页面里的隐藏字段），不是邮箱——
 * 直接传邮箱会被判成伪造的挑战，回 400。
 */
async function login(email) {
  const before = log.length
  const sent = await fetch(ORIGIN + '/auth/email/code', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
    body: new URLSearchParams({ email, returnTo: '/' }).toString(),
  })
  const page = await sent.text()
  assert.equal(sent.status, 200, `发码失败 ${sent.status}：${/class="error">([^<]*)/.exec(page)?.[1] ?? page.slice(0, 200)}`)
  const challenge = /name="challenge" value="([^"]+)"/.exec(page)?.[1]
  assert.ok(challenge, '第二步页面里应当有 challenge')
  const code = /验证码 (\d{6})/.exec(log.slice(before))?.[1]
  assert.ok(code, `日志里没找到验证码：\n${log.slice(before).slice(-600)}`)

  const done = await fetch(ORIGIN + '/auth/email/verify', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
    body: new URLSearchParams({ challenge, code, returnTo: '/' }).toString(),
  })
  assert.equal(done.status, 302, `验码应当 302，实际 ${done.status}`)
  const cookie = (done.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('mengxu_sid'))
  assert.ok(cookie, '应当种下会话 cookie')
  return cookie
}

/** 打一次实例里的 typert RPC。端点形如 comicStudio/projectCreate。 */
async function rpc(cookie, endpoint, request) {
  const res = await fetch(`${ORIGIN}/api/${endpoint}`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
    body: JSON.stringify({
      type: 'client-request', rpcId: randomUUID(), method: endpoint,
      payload: request === undefined ? { args: {} } : { args: { request } },
    }),
  })
  const text = await res.text()
  let body
  try { body = JSON.parse(text) } catch { throw new Error(`RPC ${endpoint} 回的不是 JSON（${res.status}）：${text.slice(0, 300)}`) }
  return { status: res.status, body }
}

try {
  await ready()

  let alice = ''
  await t('登录并起实例', async () => {
    alice = await login(ALICE)
    const res = await fetch(ORIGIN + '/', { headers: { accept: 'text/html', cookie: alice }, redirect: 'manual' })
    assert.equal(res.status, 200)
  })

  let projectId = ''
  await t('建一个项目（不碰 LLM，先确认 RPC 通路）', async () => {
    const { status, body } = await rpc(alice, 'comicStudio/projectCreate', { title: '计量回归' })
    assert.equal(status, 200, `RPC 不通：${JSON.stringify(body).slice(0, 300)}`)
    assert.ok(body.result?.ok, `projectCreate 失败：${JSON.stringify(body).slice(0, 400)}`)
    projectId = body.result.value.id
    assert.ok(projectId)
  })

  await t('立项走一次真 LLM 调用 → 打到假上游，且带的是网关的真密钥', async () => {
    const before = upstreamHits.length
    const { body } = await rpc(alice, 'comicStudio/projectBibleGenerate', { projectId, oneSentence: '一个用来跑通计量链路的故事' })
    assert.ok(upstreamHits.length > before,
      `实例没把请求发到计量代理上 —— 环境变量注入这条链断了。RPC 回的是：${JSON.stringify(body).slice(0, 400)}`)
    const hit = upstreamHits.at(-1)
    assert.match(hit.url, /\/chat\/completions/)
    assert.equal(hit.auth, `Bearer ${REAL_KEY}`,
      '发给上游的必须是网关持有的真密钥；实例手上那个是一次性计量 token')
    assert.ok(!hit.body.includes(REAL_KEY))
  })

  await t('账记在 alice 头上，token 数和金额都对', async () => {
    const res = await fetch(ORIGIN + '/admin/api/usage?range=all', { headers: { accept: 'application/json', cookie: alice } })
    assert.equal(res.status, 200, '管理员应该能读 /admin/api/usage')
    const data = await res.json()
    const row = data.rows.find((r) => r.email === ALICE)
    assert.ok(row, `账本里没有 alice：${JSON.stringify(data.rows)}`)
    // 一次调用：prompt 1200（含 400 缓存命中）+ output 300
    assert.equal(row.inputTokens, 1200, '输入 token（含缓存命中）')
    assert.equal(row.outputTokens, 300)
    // (1200-400)×4 + 400×0.4 + 300×12 = 3200 + 160 + 3600 = 6960 微元/百万 → 元
    const want = Math.round((800 * 4 + 400 * 0.4 + 300 * 12) / 1_000_000 * 1_000_000)
    assert.equal(row.costMicros, want, `金额不对：${row.cost}`)
    assert.equal(data.pricing.verified, true)
  })

  await t('这笔钱花在哪：真实流量下用途被认出来了', async () => {
    const list = await (await fetch(ORIGIN + '/admin/api/usage', { headers: { cookie: alice } })).json()
    const uid = list.rows.find((r) => r.email === ALICE).uid
    const detail = await (await fetch(`${ORIGIN}/admin/api/user?uid=${uid}`, { headers: { cookie: alice } })).json()
    const call = detail.recent[0]
    // projectBibleGenerate 走的是 llm-script.ts 的 SERIES_PROMPT，system 里有
    // 「总编剧」——请求体是**流式**转发的，能认出来说明 tee 那条路真的在工作。
    assert.equal(call.purpose, 'series-bible', `用途应当是立项，实际 ${call.purpose}（摘要：${call.summary}）`)
    assert.equal(call.purposeLabel, '立项（全剧设定）')
    assert.match(call.summary, /计量链路/, `摘要里应当有用户那句话，实际：${call.summary}`)
    assert.equal(list.rows.find((r) => r.email === ALICE).unknown, 0, '不该有算不出价的调用')
  })

  await t('uid 被翻回了邮箱（不是一串哈希）', async () => {
    const data = await (await fetch(ORIGIN + '/admin/api/usage', { headers: { accept: 'application/json', cookie: alice } })).json()
    assert.ok(data.rows.every((r) => r.email !== undefined))
    assert.ok(data.rows.some((r) => r.email === ALICE))
  })

  await t('非管理员看不到后台（404，不是 403）', async () => {
    const bob = await login(BOB)
    const page = await fetch(ORIGIN + '/admin', { headers: { accept: 'text/html', cookie: bob }, redirect: 'manual' })
    assert.equal(page.status, 404)
    const api = await fetch(ORIGIN + '/admin/api/usage', { headers: { accept: 'application/json', cookie: bob } })
    assert.equal(api.status, 404)
  })

  await t('没登录访问 /admin → 登录页，不是 404', async () => {
    const res = await fetch(ORIGIN + '/admin', { headers: { accept: 'text/html' }, redirect: 'manual' })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /发送验证码/)
  })

  await t('管理页本体打得开', async () => {
    const res = await fetch(ORIGIN + '/admin', { headers: { accept: 'text/html', cookie: alice }, redirect: 'manual' })
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.match(html, /用量后台/)
    assert.ok(!html.includes(REAL_KEY), '页面里绝不能出现密钥')
  })

  await t('单用户明细读得到', async () => {
    const list = await (await fetch(ORIGIN + '/admin/api/usage', { headers: { cookie: alice } })).json()
    const uid = list.rows.find((r) => r.email === ALICE).uid
    const detail = await (await fetch(`${ORIGIN}/admin/api/user?uid=${uid}`, { headers: { cookie: alice } })).json()
    assert.equal(detail.email, ALICE)
    assert.ok(detail.breakdown.some((b) => b.vendor === 'deepseek' && b.kind === 'text'))
    assert.ok(detail.recent.length >= 1)
  })

  await t('伪造的 uid 被挡（不是拿去拼 SQL）', async () => {
    const res = await fetch(`${ORIGIN}/admin/api/user?uid=' OR 1=1--`, { headers: { cookie: alice } })
    assert.equal(res.status, 400)
  })

  await t('计量端点不接受外部凭据', async () => {
    const res = await fetch(`${ORIGIN}/_meter/deepseek/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${REAL_KEY}`, 'content-type': 'application/json' }, body: '{}',
    })
    assert.equal(res.status, 401, '拿真密钥来打计量端点也不该放行 —— 它只认一次性 token')
  })
} finally {
  console.log(results.join('\n'))
  console.log(`\n${passed} 项通过`)
  gate.kill('SIGTERM')
  await sleep(1500)
  gate.kill('SIGKILL')
  fakeDeepSeek.close()
  rmSync(root, { recursive: true, force: true })
}
