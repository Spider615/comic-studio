/**
 * 计量回归：价目表、账本、以及**计量代理**。
 *
 * 代理那一段是重点。它坐在出图/出片/对话的关键路径上，坏了的表现分两种，
 * 都很难从表面看出来：
 *   · 转发坏了 → 用户点生成没反应（这个至少会被投诉）；
 *   · 计量坏了 → 一切正常，账是错的（这个不会有人告诉你）。
 * 所以每个用例都同时断言**转发的字节**和**记下的账**。
 *
 * `node gateway/test/meter.mjs`。
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadPricing, priceImage, priceVideo, priceText, formatMicros, MICROS_PER_YUAN } from '../meter/pricing.mjs'
import { MeterStore } from '../meter/store.mjs'
import { createMeterProxy, METER_PREFIX } from '../meter/proxy.mjs'
import { classifyArkImage, classifyDeepSeekText, clip } from '../meter/purpose.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.stack?.split('\n').slice(0, 3).join('\n       ')}`); process.exitCode = 1 }
}
const ta = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.stack?.split('\n').slice(0, 3).join('\n       ')}`); process.exitCode = 1 }
}

const TMP = mkdtempSync(join(tmpdir(), 'mengxu-meter-'))
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }))

// ── 价目表 ──────────────────────────────────────────────────────────────
console.log('\n== pricing ==')

await ta('文件不存在：退回内置全 0，且带 problem', async () => {
  const p = await loadPricing(join(TMP, 'nope.json'))
  assert.equal(p.verified, false)
  assert.match(p.problem, /不存在/)
  assert.equal(priceImage(p, 'any-model', '2K', 3).costMicros, 0)
})

await ta('坏 JSON：不抛，退回内置并说明', async () => {
  const bad = join(TMP, 'bad.json')
  writeFileSync(bad, '{ this is not json')
  const p = await loadPricing(bad)
  assert.equal(p.verified, false)
  assert.match(p.problem, /不是合法 JSON/)
})

const PRICE_FILE = join(TMP, 'pricing.json')
writeFileSync(PRICE_FILE, JSON.stringify({
  version: 'test-v1', currency: 'CNY', verified: true,
  ark: {
    image: { 'seedream': { '2K': 0.2, '1440x2560': 0.35, default: 0.25 } },
    video: { 'seedance': { '720p': 0.1, '1080p': 0.3 } },
  },
  deepseek: {
    'deepseek-v4-pro': { input: 4, cacheRead: 0.4, output: 12 },
    default: { input: 1, cacheRead: 0.1, output: 2 },
  },
  arkText: { 'doubao-vision': { input: 3, cacheRead: 0.3, output: 9 }, default: { input: 0, cacheRead: 0, output: 0 } },
  search: { default: { input: 2, cacheRead: 0.2, output: 6, perSearch: 0.05 } },
}))
const pricing = await loadPricing(PRICE_FILE)

t('出图：按档位取价，按张数乘', () => {
  assert.equal(priceImage(pricing, 'seedream', '2K', 4).costMicros, Math.round(0.2 * MICROS_PER_YUAN * 4))
  assert.equal(priceImage(pricing, 'seedream', '1440x2560', 1).costMicros, Math.round(0.35 * MICROS_PER_YUAN))
})

t('出图：未知档位落到该模型的 default', () => {
  assert.equal(priceImage(pricing, 'seedream', '4K', 1).costMicros, Math.round(0.25 * MICROS_PER_YUAN))
})

t('出图：未知模型不抛，按 0 计', () => {
  assert.equal(priceImage(pricing, 'brand-new-model', '2K', 5).costMicros, 0)
})

t('出片：按秒乘，分辨率分档', () => {
  assert.equal(priceVideo(pricing, 'seedance', '1080p', 8).costMicros, Math.round(0.3 * MICROS_PER_YUAN * 8))
  assert.equal(priceVideo(pricing, 'seedance', '720p', 5).costMicros, Math.round(0.1 * MICROS_PER_YUAN * 5))
})

t('文本：三档单价分开算再相加', () => {
  // 100 万未命中输入 + 100 万命中 + 100 万输出 = 4 + 0.4 + 12 = 16.4 元
  const { costMicros } = priceText(pricing, 'deepseek-v4-pro', { input: 1_000_000, cacheRead: 1_000_000, output: 1_000_000 })
  assert.equal(costMicros, Math.round(16.4 * MICROS_PER_YUAN))
})

t('文本：未知模型走 default 行', () => {
  const { costMicros } = priceText(pricing, 'deepseek-v9-unknown', { input: 1_000_000, cacheRead: 0, output: 0 })
  assert.equal(costMicros, 1 * MICROS_PER_YUAN)
})

t('价目表快照跟着算出来的钱一起走', () => {
  const { snapshot } = priceImage(pricing, 'seedream', '2K', 1)
  assert.equal(snapshot.unit, 0.2)
  assert.equal(snapshot.version, 'test-v1')
  assert.equal(snapshot.verified, true)
})

t('verified 只认显式 true', async () => {
  const f = join(TMP, 'unverified.json')
  writeFileSync(f, JSON.stringify({ version: 'x', verified: 'yes', deepseek: {} }))
  const p = await loadPricing(f)
  assert.equal(p.verified, false)
})

t('金额格式化：大额两位，小额自动加精度', () => {
  assert.equal(formatMicros(0), '¥0.00')
  assert.equal(formatMicros(1_234_560_000), '¥1,234.56')
  assert.equal(formatMicros(-2_500_000), '-¥2.50')
  // 不到一分钱不能显示成 ¥0.00 —— 那跟「没算钱」分不出来，
  // 而这些模型的单次调用恰恰就是这个量级。
  assert.equal(formatMicros(214), '¥0.00021')
  assert.equal(formatMicros(5_000), '¥0.0050')
  assert.ok(!formatMicros(1).startsWith('¥0.00 '), '1 微元也要看得出不是 0')
  assert.notEqual(formatMicros(214), '¥0.00')
})

// ── 账本 ────────────────────────────────────────────────────────────────
console.log('\n== store ==')

const store = new MeterStore(join(TMP, 'meter.db'))

t('记一条出图并汇总', () => {
  store.record({ uid: 'aaaa000000000001', vendor: 'ark', kind: 'image', model: 'seedream', variant: '2K', qty: 3, costMicros: 600_000 })
  const [row] = store.summarizeByUid()
  assert.equal(row.uid, 'aaaa000000000001')
  assert.equal(row.images, 3)
  assert.equal(row.costMicros, 600_000)
})

t('视频：pending 的钱不算进已花，单独一档', () => {
  store.record({ uid: 'aaaa000000000001', vendor: 'ark', kind: 'video', model: 'seedance', variant: '1080p', status: 'pending', qty: 8, costMicros: 2_400_000, taskId: 'task-1' })
  const row = store.summarizeByUid().find((r) => r.uid === 'aaaa000000000001')
  assert.equal(row.costMicros, 600_000, 'pending 不该混进已花的钱')
  assert.equal(row.pendingMicros, 2_400_000)
})

t('视频：轮询到成功才结账', () => {
  assert.equal(store.settleTask('task-1', 'ok'), true)
  const row = store.summarizeByUid().find((r) => r.uid === 'aaaa000000000001')
  assert.equal(row.costMicros, 3_000_000)
  assert.equal(row.pendingMicros, 0)
  assert.equal(row.videoSeconds, 8)
  assert.equal(row.videoClips, 1)
})

t('视频：重复结账是空操作（轮询会打很多次）', () => {
  assert.equal(store.settleTask('task-1', 'ok'), false)
  const row = store.summarizeByUid().find((r) => r.uid === 'aaaa000000000001')
  assert.equal(row.costMicros, 3_000_000, '第二次结账不该再加一遍钱')
})

t('视频：失败的把钱清零，但行留着', () => {
  store.record({ uid: 'aaaa000000000001', vendor: 'ark', kind: 'video', status: 'pending', qty: 5, costMicros: 1_500_000, taskId: 'task-2' })
  store.settleTask('task-2', 'failed', '风控拒绝')
  const row = store.summarizeByUid().find((r) => r.uid === 'aaaa000000000001')
  assert.equal(row.costMicros, 3_000_000)
  assert.equal(row.failed, 1)
})

t('同一个 taskId 插两次只留一行', () => {
  const before = store.recentForUid('aaaa000000000001', 100).length
  store.record({ uid: 'aaaa000000000001', vendor: 'ark', kind: 'video', status: 'pending', qty: 9, costMicros: 999, taskId: 'task-1' })
  assert.equal(store.recentForUid('aaaa000000000001', 100).length, before)
})

t('文本 token 汇总：输入含缓存命中', () => {
  store.record({ uid: 'bbbb000000000002', vendor: 'deepseek', kind: 'text', model: 'deepseek-v4-pro', inputTokens: 1000, cacheReadTokens: 500, outputTokens: 200, costMicros: 4_600 })
  const row = store.summarizeByUid().find((r) => r.uid === 'bbbb000000000002')
  assert.equal(row.inputTokens, 1500)
  assert.equal(row.outputTokens, 200)
})

t('明细按 vendor/kind/model 分组', () => {
  const rows = store.breakdownForUid('aaaa000000000001')
  assert.ok(rows.some((r) => r.kind === 'image' && r.qty === 3))
  assert.ok(rows.some((r) => r.kind === 'video' && r.qty === 8))
})

t('总计', () => {
  const total = store.totals()
  assert.equal(total.users, 2)
  assert.equal(total.costMicros, 3_000_000 + 4_600)
})

t('时间窗过滤', () => {
  const future = store.totals({ from: Date.now() + 60_000 })
  assert.equal(future.calls, 0)
})

t('保留期清理', () => {
  const s2 = new MeterStore(join(TMP, 'prune.db'))
  s2.record({ uid: 'c'.repeat(16), vendor: 'ark', kind: 'image', ts: Date.now() - 10 * 86400_000, qty: 1, costMicros: 100 })
  s2.record({ uid: 'c'.repeat(16), vendor: 'ark', kind: 'image', ts: Date.now(), qty: 1, costMicros: 100 })
  assert.equal(s2.prune(Date.now() - 5 * 86400_000), 1)
  assert.equal(s2.totals().calls, 1)
  s2.close()
})

// ── 计量代理 ────────────────────────────────────────────────────────────
console.log('\n== proxy ==')

/** 假上游：记下收到的请求，按预设回内容。 */
const seen = []
let nextResponse = null
const upstream = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: Buffer.concat(chunks).toString('utf8') })
    const r = nextResponse ?? { status: 200, type: 'application/json', body: '{}' }
    res.writeHead(r.status, { 'content-type': r.type })
    res.end(r.body)
  })
})
await new Promise((r) => upstream.listen(0, '127.0.0.1', r))
const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`

const proxyStore = new MeterStore(join(TMP, 'proxy.db'))
const TOKEN = 'tok-instance-abc'
const UID = 'dddd000000000003'
const proxy = createMeterProxy({
  store: proxyStore,
  getPricing: () => pricing,
  resolveUid: (tok) => (tok === TOKEN ? UID : null),
  keys: { ark: 'REAL-ARK-KEY', deepseek: 'REAL-DS-KEY' },
  // 三个 vendor 都指到假上游。漏配 'deepseek-search' 的话它会走默认的真实
  // 地址 api.deepseek.com —— 那正是这条通道存在的理由，也是漏配时的表现。
  upstreams: { ark: upstreamUrl, deepseek: upstreamUrl, 'deepseek-search': upstreamUrl },
})

const gate = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  proxy.handle(req, res, path).then((taken) => {
    if (!taken) { res.writeHead(404); res.end('nope') }
  }).catch((e) => { res.writeHead(500); res.end(e.message) })
})
await new Promise((r) => gate.listen(0, '127.0.0.1', r))
const gateUrl = `http://127.0.0.1:${gate.address().port}${METER_PREFIX}`

const call = (path, init = {}) => fetch(`${gateUrl}${path}`, {
  ...init,
  headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
})

await ta('认不出的 token → 401，不碰上游', async () => {
  const before = seen.length
  const res = await fetch(`${gateUrl}/ark/images/generations`, {
    method: 'POST', headers: { authorization: 'Bearer wrong' }, body: '{}',
  })
  assert.equal(res.status, 401)
  assert.equal(seen.length, before, '认证失败不该转发出去')
})

await ta('未知 vendor → 404', async () => {
  const res = await fetch(`${gateUrl}/openai/v1/chat`, { headers: { authorization: `Bearer ${TOKEN}` } })
  assert.equal(res.status, 404)
})

await ta('出图：真密钥换上、响应原样、按张数记账', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ data: [{ url: 'https://x/1.png' }, { url: 'https://x/2.png' }] }) }
  const res = await call('/ark/images/generations', {
    method: 'POST',
    body: JSON.stringify({ model: 'seedream', prompt: '一个镜头', size: '1440x2560' }),
  })
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual(body.data.map((d) => d.url), ['https://x/1.png', 'https://x/2.png'], '响应必须原样透传')

  const last = seen.at(-1)
  assert.equal(last.auth, 'Bearer REAL-ARK-KEY', '发给上游的必须是真密钥，不是计量 token')
  assert.equal(JSON.parse(last.body).prompt, '一个镜头', '请求体必须原样转发')

  const rows = proxyStore.recentForUid(UID)
  assert.equal(rows[0].kind, 'image')
  assert.equal(rows[0].qty, 2, '按响应里实际返回的张数计')
  assert.equal(rows[0].costMicros, Math.round(0.35 * MICROS_PER_YUAN * 2))
})

await ta('出图：上游 4xx → 记 failed，不计钱', async () => {
  nextResponse = { status: 400, type: 'application/json', body: JSON.stringify({ error: { code: 'OutputImageSensitiveContentDetected', message: 'nope' } }) }
  const res = await call('/ark/images/generations', { method: 'POST', body: JSON.stringify({ model: 'seedream', size: '2K' }) })
  assert.equal(res.status, 400, '上游状态码要透传，否则实例侧的自愈逻辑判不出风控')
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.status, 'failed')
  assert.equal(row.costMicros, 0)
  assert.match(row.detail, /OutputImageSensitiveContentDetected/)
})

await ta('出片：提交记 pending', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'cgt-777' }) }
  await call('/ark/contents/generations/tasks', {
    method: 'POST',
    body: JSON.stringify({ model: 'seedance', duration: 8, resolution: '1080p' }),
  })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.status, 'pending')
  assert.equal(row.qty, 8)
  assert.equal(row.costMicros, Math.round(0.3 * MICROS_PER_YUAN * 8))
})

await ta('出片：轮询到 running 什么都不动', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'cgt-777', status: 'running' }) }
  await call('/ark/contents/generations/tasks/cgt-777')
  assert.equal(proxyStore.recentForUid(UID)[0].status, 'pending')
})

await ta('出片：轮询到 succeeded 才结账', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'cgt-777', status: 'succeeded', content: { video_url: 'https://x/v.mp4' } }) }
  await call('/ark/contents/generations/tasks/cgt-777')
  assert.equal(proxyStore.recentForUid(UID)[0].status, 'ok')
})

await ta('出片：轮询 N 次不会重复计钱', async () => {
  const before = proxyStore.summarizeByUid().find((r) => r.uid === UID).costMicros
  for (let i = 0; i < 3; i++) await call('/ark/contents/generations/tasks/cgt-777')
  const after = proxyStore.summarizeByUid().find((r) => r.uid === UID).costMicros
  assert.equal(after, before)
})

await ta('出片：轮询到 failed → 清零 + 标记', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'cgt-888' }) }
  await call('/ark/contents/generations/tasks', { method: 'POST', body: JSON.stringify({ model: 'seedance', duration: 5, resolution: '720p' }) })
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'cgt-888', status: 'failed', error: { code: 'InputImageSensitiveContentDetected', message: 'real person' } }) }
  await call('/ark/contents/generations/tasks/cgt-888')
  const row = proxyStore.recentForUid(UID).find((r) => r.detail?.includes('InputImage'))
  assert.equal(row.status, 'failed')
  assert.equal(row.costMicros, 0)
})

await ta('DeepSeek SSE：字节原样透传 + usage 计价', async () => {
  const sse = [
    'data: {"model":"deepseek-v4-pro","choices":[{"delta":{"content":"你"}}]}',
    '',
    'data: {"model":"deepseek-v4-pro","choices":[{"delta":{"content":"好"}}]}',
    '',
    'data: {"model":"deepseek-v4-pro","choices":[],"usage":{"prompt_tokens":1500,"completion_tokens":200,"prompt_cache_hit_tokens":500,"completion_tokens_details":{"reasoning_tokens":80}}}',
    '',
    'data: [DONE]',
    '',
  ].join('\n')
  nextResponse = { status: 200, type: 'text/event-stream', body: sse }

  const res = await call('/deepseek/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'deepseek-v4-pro', stream: true }) })
  assert.equal(await res.text(), sse, 'SSE 必须逐字节原样转发')

  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.kind, 'text')
  assert.equal(row.model, 'deepseek-v4-pro')
  // prompt_tokens 含缓存命中，未命中的那部分 = 1500 - 500 = 1000
  assert.equal(row.inputTokens, 1000)
  assert.equal(row.cacheReadTokens, 500)
  assert.equal(row.outputTokens, 200)
  // 1000×4/1e6 + 500×0.4/1e6 + 200×12/1e6 元
  const want = Math.round((1000 * 4 + 500 * 0.4 + 200 * 12) / 1_000_000 * MICROS_PER_YUAN)
  assert.equal(row.costMicros, want)
})

await ta('DeepSeek SSE：usage 跨 TCP 分块也认得出', async () => {
  // 真实的流里，一个 JSON 事件被切成两个 TCP 包是常态。行缓冲处理不对的话，
  // 这条 usage 会被整条丢掉——表现是「有的对话记了账，有的没记」。
  const chunkServer = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"model":"deepseek-v4-flash","choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"usa')
      setTimeout(() => { res.write('ge":{"prompt_tokens":100,"completion_tokens":10}}\n\ndata: [DONE]\n\n'); res.end() }, 15)
    })
  })
  await new Promise((r) => chunkServer.listen(0, '127.0.0.1', r))
  const splitProxy = createMeterProxy({
    store: proxyStore, getPricing: () => pricing,
    resolveUid: () => 'eeee000000000004', keys: { deepseek: 'k' },
    upstreams: { deepseek: `http://127.0.0.1:${chunkServer.address().port}` },
  })
  const g2 = createServer((req, res) => {
    splitProxy.handle(req, res, new URL(req.url, 'http://x').pathname).catch(() => { res.writeHead(500); res.end() })
  })
  await new Promise((r) => g2.listen(0, '127.0.0.1', r))
  const res = await fetch(`http://127.0.0.1:${g2.address().port}${METER_PREFIX}/deepseek/chat/completions`, {
    method: 'POST', headers: { authorization: 'Bearer any' }, body: '{}',
  })
  await res.text()
  const row = proxyStore.recentForUid('eeee000000000004')[0]
  assert.ok(row, '跨块的 usage 没被认出来')
  assert.equal(row.inputTokens, 100)
  assert.equal(row.outputTokens, 10)
  g2.close(); chunkServer.close()
})

await ta('DeepSeek 非流式 JSON：也能计价', async () => {
  nextResponse = {
    status: 200, type: 'application/json',
    body: JSON.stringify({ model: 'deepseek-v4-pro', choices: [], usage: { prompt_tokens: 300, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 100 } } }),
  }
  await call('/deepseek/chat/completions', { method: 'POST', body: '{}' })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.inputTokens, 200)
  assert.equal(row.cacheReadTokens, 100)
})

await ta('DeepSeek 没有 usage 的调用（files API）不记 token', async () => {
  nextResponse = { status: 200, type: 'application/json', body: JSON.stringify({ id: 'file-1', bytes: 1234 }) }
  const before = proxyStore.recentForUid(UID).length
  await call('/deepseek/files', { method: 'POST', body: '{}' })
  assert.equal(proxyStore.recentForUid(UID).length, before, '没有 usage 就不该凭空记一条')
})

await ta('网关没配上游密钥 → 503，说人话', async () => {
  const nokey = createMeterProxy({ store: proxyStore, getPricing: () => pricing, resolveUid: () => UID, keys: {}, upstreams: {} })
  const g = createServer((req, res) => { nokey.handle(req, res, new URL(req.url, 'http://x').pathname) })
  await new Promise((r) => g.listen(0, '127.0.0.1', r))
  const res = await fetch(`http://127.0.0.1:${g.address().port}${METER_PREFIX}/ark/images/generations`, {
    method: 'POST', headers: { authorization: 'Bearer x' }, body: '{}',
  })
  assert.equal(res.status, 503)
  assert.match((await res.json()).error.message, /未配置/)
  g.close()
})

// ── 用途识别 ────────────────────────────────────────────────────────────
console.log('\n== purpose ==')

t('定妆图认得出（模板措辞来自 ark-adapter.ts）', () => {
  const r = classifyArkImage({ prompt: '现代都市剧画风，黑色短发女性，四分之三侧面半身像，深色电影布光背景，电影剧照质感，虚构角色设定，五官清晰可辨。' })
  assert.equal(r.purpose, 'portrait')
  assert.match(r.summary, /黑色短发/)
})

t('分镜图 = 不是定妆图的那些（不硬认特征）', () => {
  assert.equal(classifyArkImage({ prompt: '雨夜天台，女主背影，中景' }).purpose, 'shot-image')
})

t('立项 / 写剧本认得出（system 来自 llm-script.ts）', () => {
  const bible = classifyDeepSeekText('{"messages":[{"role":"system","content":"你是竖屏AI短剧（漫剧）的总编剧。用户给一句话梗概"},{"role":"user","content":"一个都市悬疑故事"}]}')
  assert.equal(bible.purpose, 'series-bible')
  assert.match(bible.summary, /都市悬疑/)
  const ep = classifyDeepSeekText('{"messages":[{"role":"system","content":"你是竖屏AI短剧（漫剧）的分集编剧。"},{"role":"user","content":"写第3集"}]}')
  assert.equal(ep.purpose, 'episode-script')
})

t('认不出的归「对话/其他」，并把 system 开头摆出来', () => {
  const r = classifyDeepSeekText('{"messages":[{"role":"system","content":"You are an AI agent powered by DeepSeek Harness."},{"role":"user","content":"帮我看看这段代码"}]}')
  assert.equal(r.purpose, 'chat')
  assert.match(r.summary, /system: You are an AI agent/)
  assert.match(r.summary, /帮我看看这段代码/)
})

t('摘要处理转义和换行，不把原文整段搬进来', () => {
  const r = classifyDeepSeekText('{"messages":[{"role":"user","content":"第一行\\n第二行 \\"引号\\""}]}')
  assert.ok(!r.summary.includes('\n'))
  assert.match(r.summary, /第一行 第二行/)
  assert.ok(clip('x'.repeat(500)).length <= 141)
})

t('截断的 JSON 也能抠出 system（大请求只读前 64KB）', () => {
  const r = classifyDeepSeekText('{"model":"x","messages":[{"role":"system","content":"你是竖屏AI短剧（漫剧）的总编剧。"},{"role":"user","content":"半截就断了')
  assert.equal(r.purpose, 'series-bible')
})

// ── 覆盖所有大模型出口 ──────────────────────────────────────────────────
console.log('\n== 所有出口 ==')

await ta('方舟视觉模型 /chat/completions：按 token 计，不按张数', async () => {
  nextResponse = {
    status: 200, type: 'application/json',
    body: JSON.stringify({ model: 'doubao-vision', usage: { prompt_tokens: 5000, completion_tokens: 800 }, choices: [{ message: { content: '图里是一个雨夜天台' } }] }),
  }
  await call('/ark/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'doubao-vision', messages: [{ role: 'user', content: [{ type: 'text', text: '描述这张分镜图' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }] }] }),
  })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.kind, 'text', '视觉模型是按 token 计的文本调用，不是出图')
  assert.equal(row.purpose, 'vision')
  assert.match(row.summary, /描述这张分镜图/)
  assert.equal(row.inputTokens, 5000)
  assert.equal(row.costMicros, Math.round((5000 * 3 + 800 * 9) / 1_000_000 * MICROS_PER_YUAN))
})

await ta('联网搜索：Anthropic 格式的 usage + 按次收费', async () => {
  nextResponse = {
    status: 200, type: 'application/json',
    body: JSON.stringify({
      model: 'deepseek-chat', content: [],
      usage: { input_tokens: 2000, output_tokens: 500, cache_read_input_tokens: 300, server_tool_use: { web_search_requests: 2 } },
    }),
  }
  const res = await call('/deepseek-search/messages', {
    method: 'POST',
    headers: { 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: [{ type: 'text', text: 'Perform a web search for the query: 短剧市场规模' }] }] }),
  })
  assert.equal(res.status, 200)
  const hit = seen.at(-1)
  assert.equal(hit.auth, 'Bearer REAL-DS-KEY', '搜索复用 DeepSeek 的钥匙')
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.vendor, 'deepseek-search')
  assert.equal(row.purpose, 'search')
  assert.match(row.summary, /短剧市场规模/)
  assert.equal(row.inputTokens, 2000)
  assert.equal(row.qty, 2, '搜索次数')
  // (2000-0)×2 + 300×0.2 + 500×6 = 4000+60+3000 微元/百万 → 元，再加 2×0.05 元
  const want = Math.round((2000 * 2 + 300 * 0.2 + 500 * 6) / 1_000_000 * MICROS_PER_YUAN + 2 * 0.05 * MICROS_PER_YUAN)
  assert.equal(row.costMicros, want)
})

await ta('不认识的方舟接口：留一条 unknown，而不是静默透传', async () => {
  nextResponse = { status: 200, type: 'application/json', body: '{"whatever":1}' }
  await call('/ark/some/brand/new/endpoint', { method: 'POST', body: '{}' })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.kind, 'unknown')
  assert.equal(row.costMicros, 0)
  assert.match(row.summary, /some\/brand\/new/)
  assert.match(row.detail, /不认识/)
})

await ta('模型接口没解析到 usage → 也记 unknown（漏计要看得见）', async () => {
  nextResponse = { status: 200, type: 'text/event-stream', body: 'data: {"model":"deepseek-v4-pro","choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n' }
  await call('/deepseek/chat/completions', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }) })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.kind, 'unknown')
  assert.match(row.detail, /没解析到 usage/)
})

await ta('unknown 在汇总里是单独一列，运营方看得见', async () => {
  const row = proxyStore.summarizeByUid().find((r) => r.uid === UID)
  assert.ok(row.unknown >= 2, `未识别调用数应当被统计，实际 ${row.unknown}`)
})

await ta('DeepSeek 计价路径带上了用途（真的走了一遍代理）', async () => {
  nextResponse = {
    status: 200, type: 'text/event-stream',
    body: 'data: {"model":"deepseek-v4-pro","choices":[]}\n\n'
      + 'data: {"model":"deepseek-v4-pro","choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\ndata: [DONE]\n\n',
  }
  await call('/deepseek/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'deepseek-v4-pro', messages: [{ role: 'system', content: '你是竖屏AI短剧（漫剧）的总编剧。' }, { role: 'user', content: '一个关于外卖员的故事' }] }),
  })
  const row = proxyStore.recentForUid(UID)[0]
  assert.equal(row.purpose, 'series-bible', '用途要从请求体里判出来（请求体是流式转发的，靠 tee）')
  assert.match(row.summary, /外卖员/)
})

await ta('明细能按用途分组', async () => {
  const rows = proxyStore.breakdownForUid(UID)
  const purposes = new Set(rows.map((r) => r.purpose))
  assert.ok(purposes.has('vision'), '看图')
  assert.ok(purposes.has('search'), '搜索')
  assert.ok(purposes.has('series-bible'), '立项')
  assert.ok(purposes.has('shot-video'), '出片')
})

// ── 币种 / 分时 / 未配价 ────────────────────────────────────────────────
console.log('\n== 币种与分时 ==')

const FX_FILE = join(TMP, 'fx.json')
writeFileSync(FX_FILE, JSON.stringify({
  version: 'fx-v1', verified: true, baseCurrency: 'CNY', fx: { USD: 7 },
  deepseek: {
    currency: 'USD',
    peakWindow: { hoursUtc: [[1, 4], [6, 10]], daysUtc: [1, 2, 3, 4, 5] },
    'ds-tiered': {
      peak: { input: 1, cacheRead: 0.1, output: 2 },
      offPeak: { input: 0.5, cacheRead: 0.05, output: 1 },
    },
  },
  ark: {
    currency: 'CNY',
    image: { 'img-a': { default: 0.2 } },
    video: { 'vid-a': { perMillionTokens: 23 } },
  },
}))
const fxPricing = await loadPricing(FX_FILE)

t('USD 价按汇率换算成记账币种', () => {
  // 周日 → 谷时。100 万未命中输入 × $0.5 × 7 = ¥3.50
  const at = Date.UTC(2026, 7, 23, 15, 0)
  const r = priceText(fxPricing, 'ds-tiered', { input: 1_000_000 }, 'deepseek', at)
  assert.equal(r.costMicros, Math.round(0.5 * 7 * MICROS_PER_YUAN))
  assert.equal(r.snapshot.fx, 7, '汇率要进快照，否则改汇率会改写历史账')
  assert.equal(r.snapshot.currency, 'USD')
})

t('峰时按峰价，谷时按谷价（差一倍）', () => {
  const peak = Date.UTC(2026, 7, 24, 7, 0)   // 周一 UTC 07:00
  const off = Date.UTC(2026, 7, 24, 12, 0)   // 周一 UTC 12:00
  const a = priceText(fxPricing, 'ds-tiered', { input: 1_000_000 }, 'deepseek', peak)
  const b = priceText(fxPricing, 'ds-tiered', { input: 1_000_000 }, 'deepseek', off)
  assert.equal(a.snapshot.tier, 'peak')
  assert.equal(b.snapshot.tier, 'offPeak')
  assert.equal(a.costMicros, b.costMicros * 2)
})

t('周末不算峰时（峰窗限定周一到周五）', () => {
  const sat = Date.UTC(2026, 7, 22, 7, 0)    // 周六 UTC 07:00，落在峰时段内
  assert.equal(priceText(fxPricing, 'ds-tiered', { input: 1000 }, 'deepseek', sat).snapshot.tier, 'offPeak')
})

t('缺汇率 → 判为未配价，而不是按 1:1 硬算', () => {
  const noFx = { ...fxPricing, fx: {} }
  const r = priceText(noFx, 'ds-tiered', { input: 1_000_000 }, 'deepseek', Date.UTC(2026, 7, 23, 15, 0))
  assert.equal(r.priced, false)
  assert.equal(r.costMicros, 0)
})

console.log('\n== 配了 0 vs 没配价 ==')

t('配了 0 = 已配价；表里没有 = 未配价', () => {
  // 显式写成 0：运营方说了这项不要钱，算已配价。
  const explicitZero = { ...fxPricing, ark: { image: { currency: 'CNY', default: { default: 0 } } } }
  const z = priceImage(explicitZero, '随便什么模型', '2K', 5)
  assert.equal(z.priced, true, '显式的 0 是「不要钱」，不是「没配」')
  assert.equal(z.costMicros, 0)

  // 表里既没有这个模型也没有 default：漏了。
  const none = priceImage({ ...fxPricing, ark: { image: { currency: 'CNY' } } }, 'x', '2K', 1)
  assert.equal(none.priced, false, '找不到任何单价才算未配价')
  assert.equal(none.costMicros, 0)
})

t('视频：有 token 就按 token 算（方舟按 token 收费）', () => {
  const r = priceVideo(fxPricing, 'vid-a', '1080p', 8, 150_000)
  assert.equal(r.snapshot.basis, 'tokens')
  assert.equal(r.costMicros, Math.round(150_000 * 23 / 1_000_000 * MICROS_PER_YUAN))
})

t('视频：没有 token 又没配按秒价 → 未配价，不静默按 0', () => {
  const r = priceVideo(fxPricing, 'vid-a', '1080p', 8, 0)
  assert.equal(r.priced, false)
  assert.equal(r.costMicros, 0)
})

t('视频：配了按秒价就用它，并标明是估算', () => {
  const withSec = { ...fxPricing, ark: { ...fxPricing.ark, video: { currency: 'CNY', 'vid-b': { '1080p': 0.5 } } } }
  const r = priceVideo(withSec, 'vid-b', '1080p', 8, 0)
  assert.equal(r.snapshot.basis, 'seconds')
  assert.equal(r.costMicros, Math.round(0.5 * MICROS_PER_YUAN * 8))
})

await ta('未配价的调用被单独统计出来', async () => {
  const s3 = new MeterStore(join(TMP, 'unpriced.db'))
  const u = 'f'.repeat(16)
  s3.record({ uid: u, vendor: 'ark', kind: 'video', purpose: 'shot-video', qty: 8, costMicros: 0, priced: false })
  s3.record({ uid: u, vendor: 'ark', kind: 'image', purpose: 'shot-image', qty: 1, costMicros: 200_000 })
  // 失败的调用不该被算成「未配价」——它本来就不收费
  s3.record({ uid: u, vendor: 'ark', kind: 'image', status: 'failed', priced: false })
  const row = s3.summarizeByUid().find((r) => r.uid === u)
  assert.equal(row.unpriced, 1, '只有成功但没单价的才算')
  assert.equal(s3.totals().unpriced, 1)
  assert.equal(s3.breakdownForUid(u).find((b) => b.kind === 'video').priced, false)
  s3.close()
})

await ta('结账时拿到 token → 改写提交时按秒估的那一笔', async () => {
  const s4 = new MeterStore(join(TMP, 'reprice.db'))
  const u = '0'.repeat(16)
  s4.record({ uid: u, vendor: 'ark', kind: 'video', status: 'pending', qty: 8, costMicros: 0, priced: false, taskId: 'cgt-rp' })
  assert.equal(s4.summarizeByUid()[0].pendingMicros, 0)
  s4.settleTask('cgt-rp', 'ok', null, { costMicros: 3_450_000, priced: true, priceSnapshot: { basis: 'tokens' }, tokens: 150_000 })
  const row = s4.recentForUid(u)[0]
  assert.equal(row.status, 'ok')
  assert.equal(row.costMicros, 3_450_000)
  assert.equal(row.priced, true)
  assert.equal(row.outputTokens, 150_000)
  s4.close()
})

upstream.close(); gate.close(); proxyStore.close(); store.close()
console.log(`\n${passed} 个用例通过`)
