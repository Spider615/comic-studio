/**
 * 管理后台 —— 每个用户花了多少钱。
 *
 * ── 谁能进 ────────────────────────────────────────────────────────────
 * `MENGXU_ADMINS` 里列的邮箱，**默认空 = 谁都进不去**。跟准入名单同一个
 * 姿态：一个拼错的变量名不该让后台悄悄对所有登录用户开放。
 *
 * 判定用的是网关自己签发的会话票据里的 `sub`，不是任何请求头——那一层已经
 * 在 server.mjs 的 authenticate 里做完了，这里只比对名单。
 *
 * ── uid 怎么翻回邮箱 ──────────────────────────────────────────────────
 * 翻不回来。uidFor 是掺了 secret 的单向哈希（users.mjs 专门解释过为什么不拿
 * 邮箱当目录名）。所以这里的做法是**正着算**：把这台部署知道的地址全取出来
 * （准入名单 ∪ 账号库），逐个算 uid，建一张反查表。
 *
 * 表里没有的 uid 照实显示 uid 本身并标一句「名单外」——那通常意味着这个人
 * 已经被从准入名单里删掉了，但他花过的钱还在账上。**不编一个地址出来。**
 */
import { uidFor, knownEmails } from './users.mjs'
import { formatMicros } from './meter/pricing.mjs'
import { PURPOSE_LABELS } from './meter/purpose.mjs'

/** 时间范围预设。边界按**本机时区**算——运营方看的是自己这边的「今天」。 */
function rangeBounds(name) {
  const now = Date.now()
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  switch (name) {
    case 'today': return { from: startOfToday.getTime(), to: now, label: '今天' }
    case '7d': return { from: now - 7 * 86400_000, to: now, label: '最近 7 天' }
    case '30d': return { from: now - 30 * 86400_000, to: now, label: '最近 30 天' }
    default: return { from: 0, to: now, label: '全部' }
  }
}

/** token 数写成 12.3k / 4.5M，表格里一列塞得下。 */
function humanTokens(n) {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(2)}M`
}

function humanTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 建管理后台的处理器。
 * @param deps.config 网关配置。
 * @param deps.store MeterStore；计量关掉时为 null。
 * @param deps.getPricing 取当前价目表。
 */
export function createAdmin({ config, store, getPricing }) {
  /** uid → email 反查表。按已知地址集合的内容缓存，名单改了会自己失效。 */
  let cache = { key: '', map: new Map() }

  async function uidMap() {
    const emails = [...await knownEmails(config)].sort()
    const key = emails.join('\n')
    if (cache.key === key) return cache.map
    const map = new Map()
    for (const email of emails) map.set(uidFor(email, config.sessionSecret), email)
    cache = { key, map }
    return map
  }

  function isAdmin(session) {
    return Boolean(session) && config.admins.has(session.sub)
  }

  function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }

  /**
   * 处理一个 /admin* 请求。
   * @returns true 表示已接管。
   */
  async function handle(req, res, url, session) {
    const path = url.pathname
    if (path !== '/admin' && !path.startsWith('/admin/')) return false

    // 没登录的**不接管**，交回给 server.mjs 的未登录兜底去发登录页。
    // 自己回 404 的话，管理员从书签打开 /admin 会看到「没这个页面」，
    // 而不是「先登录」——那是个纯粹的自找麻烦。
    if (!session) return false

    if (!isAdmin(session)) {
      // 已登录但不在名单里：回 404 而不是 403。对一个不是管理员的用户，
      // 这个后台存在与否本身就没必要确认。
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return true
    }

    if (!store) {
      if (path === '/admin') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(DISABLED_HTML); return true }
      json(res, 503, { error: 'meter-disabled', message: '计量已关闭（MENGXU_METER=0），没有账可看' })
      return true
    }

    if (path === '/admin') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(PAGE_HTML)
      return true
    }

    if (path === '/admin/api/usage') {
      const range = rangeBounds(url.searchParams.get('range') ?? 'all')
      const map = await uidMap()
      const pricing = getPricing()
      const rows = store.summarizeByUid(range).map((r) => ({
        ...r,
        email: map.get(r.uid) ?? null,
        cost: formatMicros(r.costMicros, pricing.currency),
        pending: r.pendingMicros ? formatMicros(r.pendingMicros, pricing.currency) : null,
        tokensIn: humanTokens(r.inputTokens),
        tokensOut: humanTokens(r.outputTokens),
        lastSeen: humanTime(r.lastTs),
      }))
      const totals = store.totals(range)
      // 哪些「用途」是没配价的 —— 顶部提示要能直接说出「出片没配价」，
      // 而不是让运营方自己去一行行找。
      const unpricedPurposes = [...new Set(
        rows.filter((r) => r.unpriced > 0)
          .flatMap((r) => store.breakdownForUid(r.uid, range).filter((b) => !b.priced && b.calls > 0))
          .map((b) => PURPOSE_LABELS[b.purpose] ?? (b.purpose || b.kind)),
      )]
      json(res, 200, {
        range: { name: url.searchParams.get('range') ?? 'all', label: range.label },
        pricing: {
          version: pricing.version, verified: pricing.verified,
          source: pricing.source, problem: pricing.problem ?? null, currency: pricing.currency,
        },
        totals: {
          ...totals,
          cost: formatMicros(totals.costMicros, pricing.currency),
          pending: formatMicros(totals.pendingMicros, pricing.currency),
        },
        unpricedPurposes,
        rows,
      })
      return true
    }

    if (path === '/admin/api/user') {
      const uid = url.searchParams.get('uid') ?? ''
      if (!/^[0-9a-f]{16}$/.test(uid)) { json(res, 400, { error: 'bad-uid' }); return true }
      const range = rangeBounds(url.searchParams.get('range') ?? 'all')
      const pricing = getPricing()
      const map = await uidMap()
      json(res, 200, {
        uid,
        email: map.get(uid) ?? null,
        breakdown: store.breakdownForUid(uid, range).map((r) => ({
          ...r,
          purposeLabel: PURPOSE_LABELS[r.purpose] ?? (r.purpose || '—'),
          cost: formatMicros(r.costMicros, pricing.currency),
          tokens: humanTokens(r.inputTokens + r.outputTokens),
        })),
        // 200 条而不是 50：「每一次消耗花在哪」要能往回翻一段，
        // 一集短剧光出图出片就是二三十条。
        recent: store.recentForUid(uid, 200).map((r) => ({
          ...r,
          purposeLabel: PURPOSE_LABELS[r.purpose] ?? (r.purpose || '—'),
          cost: formatMicros(r.costMicros, pricing.currency),
          at: humanTime(r.ts),
        })),
      })
      return true
    }

    json(res, 404, { error: 'not-found' })
    return true
  }

  return { handle, isAdmin }
}

const SHARED_STYLE = `
  :root {
    --bg:#F7F9FD; --card:#FFFFFF; --ink:#1B2233; --muted:#6B7691;
    --line:#E3E9F5; --brand:#5E79D4; --warn-bg:#FFF6E5; --warn-ink:#8A5A00; --warn-line:#F0DDB5;
    --danger-ink:#A32B2B;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg:#10141F; --card:#171D2B; --ink:#E8EDF8; --muted:#97A2BC;
      --line:#26304A; --brand:#7B93E4; --warn-bg:#2C2415; --warn-ink:#E8C583; --warn-line:#4A3D20;
      --danger-ink:#F0A9A9;
    }
  }
  * { box-sizing:border-box; }
  body {
    margin:0; padding:24px; background:var(--bg); color:var(--ink);
    font:14px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
  }
  .wrap { max-width:1120px; margin:0 auto; }
  h1 { margin:0 0 4px; font-size:20px; font-weight:600; }
  .sub { color:var(--muted); font-size:13px; margin:0 0 20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:18px 20px; margin-bottom:16px; }
  .warn { background:var(--warn-bg); border-color:var(--warn-line); color:var(--warn-ink); }
  .warn b { font-weight:600; }
`

/** 计量关掉时的那一页。写清楚怎么打开，别只说"不可用"。 */
const DISABLED_HTML = `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>梦序 · 用量</title>
<link rel="icon" href="/favicon.svg"><style>${SHARED_STYLE}</style></head>
<body><div class="wrap"><h1>用量后台</h1>
<div class="card warn"><b>计量当前是关的。</b><br>
网关启动时 <code>MENGXU_METER=0</code>，实例直连上游、不经过计量代理，所以没有账可看。
去掉那个变量（或设成 1）再重启网关即可开始记账。已经发生过的调用补不回来。</div>
</div></body></html>`

/**
 * 主页面。数据全部走 fetch 拿 JSON，DOM 用 textContent 填 —— 邮箱、模型名、
 * 错误详情都是外部输入，不拼 HTML 串就没有转义这回事。
 */
const PAGE_HTML = `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>梦序 · 用量</title>
<link rel="icon" href="/favicon.svg">
<style>${SHARED_STYLE}
  .tabs { display:flex; gap:6px; margin-bottom:16px; flex-wrap:wrap; }
  .tab {
    padding:6px 14px; border:1px solid var(--line); border-radius:999px;
    background:var(--card); color:var(--muted); cursor:pointer; font:inherit; font-size:13px;
  }
  .tab[aria-selected="true"] { background:var(--brand); border-color:var(--brand); color:#fff; }
  .totals { display:flex; gap:28px; flex-wrap:wrap; }
  .stat .k { color:var(--muted); font-size:12px; }
  .stat .v { font-size:22px; font-weight:600; font-variant-numeric:tabular-nums; }
  table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; }
  th, td { text-align:left; padding:9px 10px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:500; font-size:12px; white-space:nowrap; }
  td.num, th.num { text-align:right; }
  tbody tr { cursor:pointer; }
  tbody tr:hover { background:var(--bg); }
  .who { font-weight:500; }
  .anon { color:var(--muted); font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
  .tag { font-size:11px; color:var(--muted); border:1px solid var(--line); border-radius:5px; padding:0 5px; margin-left:6px; }
  .fail { color:var(--danger-ink); }
  .detail { padding:0; }
  .detail-inner { padding:14px 16px; background:var(--bg); border-bottom:1px solid var(--line); }
  .detail h3 { margin:0 0 8px; font-size:13px; font-weight:600; }
  .detail table { font-size:12.5px; }
  .empty { color:var(--muted); padding:20px 0; text-align:center; }
  .nowrap { white-space:nowrap; }
  /* 模型 id 很长（doubao-seedance-2-0-mini-260615）。不截的话每条记录要占
     四行高，一屏看不了几条。截断 + 悬停看全名。 */
  .model { white-space:nowrap; max-width:15em; overflow:hidden; text-overflow:ellipsis; font-size:12px; color:var(--muted); }
  /* 摘要可能很长。让它占住剩余宽度并截断，鼠标悬停看全文（title）。 */
  .summary { max-width:1px; width:99%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--muted); }
  code { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
</style></head>
<body><div class="wrap">
<h1>用量后台</h1>
<p class="sub">每个用户在方舟出图出片、DeepSeek 文本上的消耗。点一行看明细。</p>
<div class="tabs" id="tabs">
  <button class="tab" data-range="today">今天</button>
  <button class="tab" data-range="7d">最近 7 天</button>
  <button class="tab" data-range="30d">最近 30 天</button>
  <button class="tab" data-range="all" aria-selected="true">全部</button>
</div>
<div id="notice"></div>
<div class="card"><div class="totals" id="totals"></div></div>
<div class="card"><div id="table"></div></div>
</div>
<script>
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n }
let range = 'all', openUid = null

async function load() {
  const data = await (await fetch('/admin/api/usage?range=' + range, { headers: { accept: 'application/json' } })).json()
  renderNotice(data.pricing, data.totals, data.unpricedPurposes)
  renderTotals(data.totals, data.range)
  renderTable(data.rows)
}

function renderNotice(p, totals, unpricedPurposes) {
  const box = document.getElementById('notice'); box.textContent = ''
  if (p.problem) {
    const d = el('div', 'card warn')
    d.appendChild(el('b', null, '价目表没读到。'))
    d.appendChild(el('div', null, p.problem))
    box.appendChild(d); return
  }
  // 未配价排在「未核对」前面：它说的是「有一部分钱根本没算进总额」，
  // 比「算了但没对过账」严重一档。
  if (totals && totals.unpriced > 0) {
    const d = el('div', 'card warn')
    d.appendChild(el('b', null, '有 ' + totals.unpriced + ' 次调用没有单价，金额没算进总额。'))
    const what = unpricedPurposes && unpricedPurposes.length ? '涉及：' + unpricedPurposes.join('、') + '。' : ''
    d.appendChild(el('div', null, what + '去价目表里给它们配上单价，否则下面的合计是偏低的。'))
    box.appendChild(d)
  }
  if (!p.verified) {
    const d = el('div', 'card warn')
    d.appendChild(el('b', null, '金额还不能当账用。'))
    d.appendChild(el('div', null, '当前价目表（' + p.version + '）没有标记为已核对，未配价的项按 0 计。下面的用量数字是真实的，金额只在你填好单价并跟平台账单对过之后才有意义。'))
    box.appendChild(d)
  }
}

function renderTotals(t, r) {
  const box = document.getElementById('totals'); box.textContent = ''
  const add = (k, v) => { const s = el('div', 'stat'); s.appendChild(el('div', 'k', k)); s.appendChild(el('div', 'v', v)); box.appendChild(s) }
  add(r.label + ' · 合计', t.cost)
  add('用户数', String(t.users))
  add('调用次数', String(t.calls))
  if (t.pendingMicros > 0) add('出片中（未结）', t.pending)
}

function renderTable(rows) {
  const box = document.getElementById('table'); box.textContent = ''
  if (!rows.length) { box.appendChild(el('div', 'empty', '这段时间没有任何调用。')); return }
  const table = el('table')
  const head = el('tr')
  for (const [label, cls] of [['用户',''],['金额','num'],['出图','num'],['出片','num'],['输入token','num'],['输出token','num'],['失败','num'],['未识别','num'],['最后活动','']]) {
    head.appendChild(el('th', cls, label))
  }
  table.appendChild(el('thead')).appendChild(head)
  const body = el('tbody')
  for (const r of rows) {
    const tr = el('tr')
    const who = el('td')
    if (r.email) { who.appendChild(el('span', 'who', r.email)) }
    else { who.appendChild(el('span', 'anon', r.uid)); who.appendChild(el('span', 'tag', '名单外')) }
    tr.appendChild(who)
    const cost = el('td', 'num', r.cost)
    if (r.pending) cost.appendChild(el('span', 'tag', '+' + r.pending + ' 未结'))
    tr.appendChild(cost)
    tr.appendChild(el('td', 'num', r.images ? String(r.images) + ' 张' : '—'))
    tr.appendChild(el('td', 'num', r.videoSeconds ? r.videoClips + ' 段 / ' + r.videoSeconds + ' 秒' : '—'))
    tr.appendChild(el('td', 'num', r.tokensIn))
    tr.appendChild(el('td', 'num', r.tokensOut))
    const fail = el('td', 'num', r.failed ? String(r.failed) : '—')
    if (r.failed) fail.classList.add('fail')
    tr.appendChild(fail)
    // 「未识别」= 确实打了模型接口、但代理算不出价的调用。非零就是漏计，
    // 该去看看是不是上游换了形状 —— 所以它必须在主表上，不能藏在明细里。
    const unk = el('td', 'num', r.unknown ? String(r.unknown) : '—')
    if (r.unknown) unk.classList.add('fail')
    tr.appendChild(unk)
    tr.appendChild(el('td', null, r.lastSeen))
    tr.onclick = () => toggle(r.uid, tr)
    body.appendChild(tr)
    if (openUid === r.uid) toggle(r.uid, tr)
  }
  table.appendChild(body)
  box.appendChild(table)
}

async function toggle(uid, tr) {
  const next = tr.nextElementSibling
  if (next && next.classList.contains('detail-row')) { next.remove(); openUid = null; return }
  document.querySelectorAll('.detail-row').forEach((n) => n.remove())
  openUid = uid
  const data = await (await fetch('/admin/api/user?uid=' + uid + '&range=' + range, { headers: { accept: 'application/json' } })).json()
  const row = el('tr', 'detail-row')
  const cell = el('td', 'detail'); cell.colSpan = 9
  const inner = el('div', 'detail-inner')

  inner.appendChild(el('h3', null, '按模型'))
  if (!data.breakdown.length) inner.appendChild(el('div', 'empty', '没有记录'))
  else {
    const t = el('table'); const h = el('tr')
    for (const [l, c] of [['用途',''],['来源',''],['模型',''],['档位',''],['用量','num'],['金额','num'],['失败','num']]) h.appendChild(el('th', c, l))
    t.appendChild(el('thead')).appendChild(h)
    const b = el('tbody')
    for (const d of data.breakdown) {
      const r = el('tr')
      const p = el('td', 'nowrap', d.purposeLabel)
      if (d.purpose === 'unknown') p.classList.add('fail')
      r.appendChild(p)
      r.appendChild(el('td', 'nowrap', d.vendor))
      const m = el('td', 'model', d.model || '—'); m.title = d.model || ''
      r.appendChild(m)
      r.appendChild(el('td', null, d.variant || '—'))
      r.appendChild(el('td', 'num', d.kind === 'text' ? d.tokens + ' token' : d.kind === 'video' ? d.qty + ' 秒' : d.kind === 'image' ? d.qty + ' 张' : String(d.calls) + ' 次'))
      const c = el('td', 'num', d.priced ? d.cost : '未配价')
      if (!d.priced) c.classList.add('fail')
      r.appendChild(c)
      r.appendChild(el('td', 'num', d.failed ? String(d.failed) : '—'))
      b.appendChild(r)
    }
    t.appendChild(b); inner.appendChild(t)
  }

  inner.appendChild(el('h3', null, '每一次调用（最近 ' + data.recent.length + ' 条）'))
  const t2 = el('table'); const h2 = el('tr')
  for (const [l, c] of [['时间',''],['用途',''],['内容',''],['模型',''],['状态',''],['用量','num'],['金额','num']]) h2.appendChild(el('th', c, l))
  t2.appendChild(el('thead')).appendChild(h2)
  const b2 = el('tbody')
  for (const e of data.recent) {
    const r = el('tr')
    r.appendChild(el('td', 'nowrap', e.at))
    const p = el('td', 'nowrap', e.purposeLabel)
    if (e.purpose === 'unknown') p.classList.add('fail')
    r.appendChild(p)
    // 摘要是这张表的重点：用途只说「出了一张分镜图」，摘要说「出的是哪一张」。
    const sum = el('td', 'summary', e.summary || e.detail || '—')
    if (e.summary) sum.title = e.summary
    r.appendChild(sum)
    const m2 = el('td', 'model', e.model || '—'); m2.title = e.model || ''
    r.appendChild(m2)
    const st = el('td', 'nowrap', { ok: '成功', pending: '出片中', failed: '失败' }[e.status] || e.status)
    if (e.status === 'failed') { st.classList.add('fail'); if (e.detail) st.title = e.detail }
    r.appendChild(st)
    r.appendChild(el('td', 'num nowrap', e.kind === 'text' ? (e.inputTokens + e.cacheReadTokens) + '/' + e.outputTokens
      : e.kind === 'video' ? e.qty + ' 秒' : e.kind === 'image' ? e.qty + ' 张' : '—'))
    const c2 = el('td', 'num nowrap', e.priced ? e.cost : '未配价')
    if (!e.priced) c2.classList.add('fail')
    r.appendChild(c2)
    b2.appendChild(r)
  }
  t2.appendChild(b2); inner.appendChild(t2)

  cell.appendChild(inner); row.appendChild(cell); tr.after(row)
}

document.getElementById('tabs').onclick = (ev) => {
  const btn = ev.target.closest('.tab'); if (!btn) return
  range = btn.dataset.range; openUid = null
  document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b === btn)))
  load()
}
load()
setInterval(load, 30000)
</script></body></html>`
