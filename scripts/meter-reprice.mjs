/**
 * 补算：给「有用量、但金额是 0」的历史行按**当前价目表**重新计价。
 *
 * ── 这跟「改写历史账」不是一回事 ──────────────────────────────────────
 * 记账的规矩是：算钱的那一刻定价，单价随行入库，以后调价不动历史（
 * gateway/meter/pricing.mjs 的文件头解释了为什么）。这个脚本**不违反**那条：
 * 它只碰 `cost_micros = 0` 且确实产生过用量的行——那些行不是「算出来是 0」，
 * 是「当时压根没有单价可算」。补上从未算过的账，跟修改算对过的账，是两件事。
 *
 * 典型场景：价目表填晚了。系统按设计把用量原样记下来了（张数、秒数、token
 * 数都是真的），只是金额那一栏空着。填好价之后跑一次这个，把那段时间补齐。
 *
 * ── 默认只看不改 ──────────────────────────────────────────────────────
 *   node scripts/meter-reprice.mjs            列出会改哪些行、改成多少
 *   node scripts/meter-reprice.mjs --apply    真的写回去
 *
 * 加 --apply 之前先看一眼输出：如果某一项本来就是免费的（比如运营方谈了
 * 零费率），它也会出现在名单里，那种就不该补。
 */
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { loadPricing, priceImage, priceVideo, priceText, formatMicros } from '../gateway/meter/pricing.mjs'

const APPLY = process.argv.includes('--apply')
const root = process.env.MENGXU_USERS_ROOT ?? join(homedir(), '.mengxu', 'users')
const dbPath = process.env.MENGXU_METER_DB ?? join(root, 'meter.db')
const pricingPath = process.env.MENGXU_PRICING_FILE ?? join(root, 'pricing.json')

const pricing = await loadPricing(pricingPath)
if (pricing.problem) {
  console.error(`价目表有问题，先修好再补算：${pricing.problem}`)
  process.exit(1)
}
console.log(`价目表：${pricing.version}（${pricing.verified ? '已核对' : '未核对'}）`)
console.log(`账本：  ${dbPath}\n`)

const db = new DatabaseSync(dbPath)

// 只挑「成功 + 有用量 + 金额为 0」的行。pending 不碰（它还没结账），
// failed 不碰（失败本来就不收费）。
const rows = db.prepare(`
  SELECT id, ts, uid, vendor, kind, model, variant, qty,
         input_tokens, cache_read_tokens, output_tokens, cost_micros, purpose
  FROM usage_events
  WHERE status = 'ok' AND cost_micros = 0
    AND (input_tokens > 0 OR output_tokens > 0 OR qty > 0)
  ORDER BY ts
`).all()

if (rows.length === 0) {
  console.log('没有需要补算的行。')
  process.exit(0)
}

/** 一行按当前价目表值多少钱。**用这一行自己的时间戳**判峰谷，不是现在。 */
function repriceRow(r) {
  const at = Number(r.ts)
  const usage = {
    input: Number(r.input_tokens ?? 0),
    cacheRead: Number(r.cache_read_tokens ?? 0),
    output: Number(r.output_tokens ?? 0),
  }
  if (r.vendor === 'ark' && r.kind === 'image') return priceImage(pricing, r.model, r.variant, Number(r.qty))
  if (r.vendor === 'ark' && r.kind === 'video') {
    // 老行里 qty 是秒数；token 口径的行 output_tokens 才是 token 数。
    return priceVideo(pricing, r.model, r.variant, Number(r.qty), usage.output)
  }
  if (r.vendor === 'ark' && r.kind === 'text') return priceText(pricing, r.model, usage, 'arkText', at)
  if (r.vendor === 'deepseek-search') return priceText(pricing, r.model, { ...usage, searches: Number(r.qty) }, 'search', at)
  if (r.vendor === 'deepseek') return priceText(pricing, r.model, usage, 'deepseek', at)
  return { costMicros: 0, priced: false, snapshot: {} }
}

let total = 0, changed = 0, stillUnpriced = 0
const update = db.prepare('UPDATE usage_events SET cost_micros = ?, priced = ?, price_snapshot = ? WHERE id = ?')

if (APPLY) db.exec('BEGIN')
try {
  for (const r of rows) {
    const { costMicros, priced, snapshot } = repriceRow(r)
    const when = new Date(Number(r.ts)).toLocaleString('zh-CN')
    if (!priced) {
      stillUnpriced += 1
      console.log(`  · ${when}  ${r.vendor}/${r.kind} ${r.model || '—'}  → 仍然没有单价，跳过`)
      continue
    }
    if (costMicros === 0) continue   // 明确配成 0 的，本来就不该动
    total += costMicros
    changed += 1
    console.log(`  ✓ ${when}  ${r.vendor}/${r.kind} ${r.model || '—'}  → ${formatMicros(costMicros, pricing.currency)}`
      + `${snapshot.tier ? `（${snapshot.tier === 'peak' ? '峰价' : '谷价'}）` : ''}`)
    if (APPLY) update.run(costMicros, priced ? 1 : 0, JSON.stringify({ ...snapshot, repricedAt: Date.now() }), r.id)
  }
  if (APPLY) db.exec('COMMIT')
} catch (error) {
  if (APPLY) db.exec('ROLLBACK')
  throw error
}

console.log(`\n共 ${rows.length} 行待查：${changed} 行可补算，合计 ${formatMicros(total, pricing.currency)}`
  + `${stillUnpriced ? `；${stillUnpriced} 行仍无单价` : ''}`)
console.log(APPLY ? '已写回。' : '这是预览，加 --apply 才会真的写回去。')
db.close()
