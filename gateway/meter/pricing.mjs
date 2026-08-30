/**
 * 价目表 —— 用量换算成钱的那一步。
 *
 * ── 为什么单价要跟每一条记录一起存下来 ──────────────────────────────
 * 直觉做法是只存用量（几张图、几秒视频、多少 token），查询的时候乘当前单价。
 * 那样做的后果很具体：**你哪天调价，历史账单会跟着一起变**。八月的账在九月
 * 打开会是另一个数字，而且没有任何痕迹说明它变过。
 *
 * 所以记账的时刻就是定价的时刻：store.mjs 把算出来的钱和**当时用的那几个
 * 单价**一起写进行里，之后再改这个文件不会动到已经记下的账。
 *
 * ── 为什么内置默认价是 0 ────────────────────────────────────────────
 * 因为我不知道你的真实价格。方舟和 DeepSeek 的单价随模型、档位、你谈的折扣
 * 变，写一个"看起来对"的数字进来，比不写危险得多——你会拿它当账用。
 *
 * 于是默认全 0，并且 `verified: false` 一路带到管理页顶部。**用量是真的**
 * （张数、秒数、token 数都从真实响应里读出来），只有金额需要你先填价。
 * 填法见 gateway/README.md 的「价目表」一节。
 *
 * ── 单位 ──────────────────────────────────────────────────────────────
 * 文件里写的是**元**（人民币）：图片按元/张，视频按元/秒，文本按元/百万 token。
 * 存进库里的是**微元**（1 元 = 1e6 微元）的整数——按元存浮点，几万条累加之后
 * 的和会带上肉眼可见的尾巴。
 */
import { readFile, stat } from 'node:fs/promises'

/** 1 元 = 多少微元。金额一律以微元的整数在库里流转。 */
export const MICROS_PER_YUAN = 1_000_000

/**
 * 内置默认价目表：**全 0，且未核对**。
 *
 * 这里的模型 id 跟 plugins/ark/src/index.ts 的默认值对齐，改了那边记得对一下
 * 这边——对不上不会报错，只会让那个模型走 `default` 档（也是 0）。
 */
const BUILTIN = {
  version: 'builtin-zero',
  currency: 'CNY',
  baseCurrency: 'CNY',
  fx: {},
  verified: false,
  ark: {
    /** 元/张。键是请求里的 size，`default` 兜底。 */
    image: {
      'doubao-seedream-4-0-250828': { default: 0 },
      default: { default: 0 },
    },
    /** 元/秒。键是 resolution，`default` 兜底。 */
    video: {
      'doubao-seedance-2-0-mini-260615': { default: 0 },
      default: { default: 0 },
    },
  },
  /**
   * 方舟的**文本/视觉**模型（`/chat/completions`）。元/百万 token。
   * image-reader 插件的 image_describe 走这条——它不是出图，是拿视觉模型读图。
   */
  arkText: {
    default: { input: 0, cacheRead: 0, output: 0 },
  },
  /** 元/百万 token。三档分开：未命中缓存的输入、命中缓存的输入、输出。 */
  deepseek: {
    default: { input: 0, cacheRead: 0, output: 0 },
  },
  /**
   * 联网搜索（`dsh-web-search-deepseek`，Anthropic 格式的 /messages）。
   * 除了 token，这类接口通常还按**搜索次数**单独收一笔，所以多一个
   * perSearch（元/次）。
   */
  search: {
    default: { input: 0, cacheRead: 0, output: 0, perSearch: 0 },
  },
}

/** 数字读取：非有限数或负数一律当成"没配"，回 fallback。 */
function num(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

/**
 * 换算成记账币种。
 *
 * ── 为什么必须有这一层 ────────────────────────────────────────────────
 * DeepSeek 按 **USD** 计价，方舟按 **CNY**。把两边的数字直接相加，账会错 7 倍，
 * 而且错得很安静——一个「¥3.00」和一个「$3.00」在表格里长得一模一样。
 *
 * 汇率跟单价一样进快照：以后汇率变了，历史账不会跟着变。
 * @returns 换算系数；缺汇率时返回 null（调用方据此判为「未配价」）。
 */
function fxRate(pricing, from) {
  const base = pricing.baseCurrency ?? 'CNY'
  if (!from || from === base) return 1
  const rate = pricing.fx?.[from]
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null
}

/**
 * 这一刻是不是高峰时段。
 *
 * DeepSeek 的峰价是谷价的**两倍**（官方文档 api-docs.deepseek.com/quick_start/pricing），
 * 忽略这件事，账要么高一倍要么低一倍。判定用 **UTC**，因为官方就是按 UTC 定义的；
 * 用本地时区判会在跨时区部署上错开几小时。
 *
 * @param spec { hoursUtc: [[起,止],…], daysUtc: [1..5] }；缺任一项就当「不分时」。
 * @param at 请求时刻（毫秒）。
 */
function inPeak(spec, at) {
  if (!spec || !Array.isArray(spec.hoursUtc) || spec.hoursUtc.length === 0) return false
  const d = new Date(at)
  const days = Array.isArray(spec.daysUtc) ? spec.daysUtc : null
  if (days && !days.includes(d.getUTCDay())) return false
  const h = d.getUTCHours() + d.getUTCMinutes() / 60
  return spec.hoursUtc.some(([from, to]) => h >= from && h < to)
}

/**
 * 取一个模型的 token 三档单价，并说明**配没配**。
 *
 * 「配了 0」和「没配」必须分开：前者是运营方明确说这项不要钱，后者是漏了。
 * 两者都算出 0 元，但后者要在管理页上显出来——出片是最大的成本项，
 * 它悄悄按 0 计的话，总额会低到让人放心，那是最坏的方向。
 */
function lookupTokenRates(table, model, at) {
  const row = table?.[model] ?? table?.default
  if (!row || typeof row !== 'object') return { rates: null, priced: false, tier: null }
  // 分时：模型行里给了 peak/offPeak 就按时段选，没给就是单一价。
  if (row.peak || row.offPeak) {
    const peak = inPeak(table.peakWindow, at)
    const picked = peak ? row.peak : row.offPeak
    if (!picked) return { rates: null, priced: false, tier: null }
    return {
      rates: { input: num(picked.input), cacheRead: num(picked.cacheRead), output: num(picked.output), perSearch: num(picked.perSearch) },
      priced: true,
      tier: peak ? 'peak' : 'offPeak',
    }
  }
  return {
    rates: { input: num(row.input), cacheRead: num(row.cacheRead), output: num(row.output), perSearch: num(row.perSearch) },
    priced: true,
    tier: null,
  }
}

/**
 * 从 `{ [model]: { [variant]: 元 } }` 这种两层表里取单价。
 *
 * 两级兜底：先找该模型下的该档位，再找该模型的 default，再找表的 default。
 * 找不到返回 0——**不是报错**：一个没在价目表里的新模型不该让记账整条失败，
 * 那会把"账少算了"变成"账没记"，后者更糟（用量数据也一起丢了）。
 */
function lookupTwoLevel(table, model, variant) {
  const row = table?.[model] ?? table?.default
  if (!row || typeof row !== 'object') return 0
  return num(row[variant] ?? row.default)
}

/**
 * 载入价目表。
 * @param path 文件路径。不存在 / 读不动 / 不是合法 JSON 都退回内置默认，
 *             并把原因放进 `problem` —— 管理页会把它显示出来。**不抛异常**：
 *             价目表配坏了不该让计量代理跟着停摆，那会连用量都记不下来。
 */
export async function loadPricing(path) {
  if (!path) return { ...BUILTIN, source: 'builtin' }
  try { await stat(path) } catch {
    return { ...BUILTIN, source: 'builtin', problem: `价目表文件不存在：${path}（金额按 0 计，用量照常记）` }
  }
  let parsed
  try { parsed = JSON.parse(await readFile(path, 'utf8')) }
  catch (error) {
    return { ...BUILTIN, source: 'builtin', problem: `价目表不是合法 JSON：${path}（${error.message}）` }
  }
  return {
    version: typeof parsed.version === 'string' && parsed.version ? parsed.version : 'unnamed',
    currency: typeof parsed.currency === 'string' && parsed.currency ? parsed.currency : 'CNY',
    // 记账币种：所有金额最终换算成它。跟 currency 分开是因为 currency 只管
    // 显示符号，baseCurrency 管的是「加法在哪个币种里做」。
    baseCurrency: typeof parsed.baseCurrency === 'string' && parsed.baseCurrency ? parsed.baseCurrency : 'CNY',
    fx: parsed.fx && typeof parsed.fx === 'object' ? parsed.fx : {},
    // 只有文件里**显式**写了 verified: true 才算核对过。默认 false，
    // 这样"填了价但还没跟平台账单对过"的中间状态不会被说成已核对。
    verified: parsed.verified === true,
    ark: {
      image: parsed.ark?.image ?? BUILTIN.ark.image,
      video: parsed.ark?.video ?? BUILTIN.ark.video,
    },
    arkText: parsed.arkText ?? BUILTIN.arkText,
    deepseek: parsed.deepseek ?? BUILTIN.deepseek,
    search: parsed.search ?? BUILTIN.search,
    source: path,
  }
}

/**
 * 出图计价。
 * @param count 张数（从响应的 data 数组长度来，不是请求里要的张数——被风控
 *              砍掉的那几张不该收钱）。
 * @param size 请求里的 size 档位，例如 '2K' / '1440x2560'。
 * @returns { costMicros, snapshot } —— snapshot 是写进库里的单价快照。
 */
export function priceImage(pricing, model, size, count) {
  const table = pricing.ark?.image
  const row = table?.[model] ?? table?.default
  const raw = row && typeof row === 'object' ? (row[size] ?? row.default) : undefined
  const priced = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
  const currency = table?.currency ?? pricing.baseCurrency ?? 'CNY'
  const fx = fxRate(pricing, currency)
  if (!priced || fx === null) {
    return { costMicros: 0, priced: false, snapshot: { kind: 'image', priced: false, size, currency, version: pricing.version, verified: pricing.verified } }
  }
  return {
    costMicros: Math.round(raw * fx * MICROS_PER_YUAN * count),
    priced: true,
    snapshot: { kind: 'image', unit: raw, unitOf: `${currency}/张`, currency, fx, size, version: pricing.version, verified: pricing.verified },
  }
}

/**
 * 出片计价。
 * @param seconds 秒数。注意这里用的是**请求时长**，不是成片实测时长——方舟按
 *                请求的时长收费，实测时长会因为编码有零点几秒出入。
 * @param resolution '720p' / '1080p'。
 */
export function priceVideo(pricing, model, resolution, seconds, tokens = 0) {
  const table = pricing.ark?.video
  const row = table?.[model] ?? table?.default
  const currency = table?.currency ?? pricing.baseCurrency ?? 'CNY'
  const fx = fxRate(pricing, currency)
  if (!row || typeof row !== 'object' || fx === null) {
    return { costMicros: 0, priced: false, snapshot: { kind: 'video', priced: false, resolution, currency, version: pricing.version, verified: pricing.verified } }
  }

  // 口径一：**按 token**。方舟的 Seedance 2.0 就是这么收的，只要响应里回了
  // usage，这条就是准的，不用去猜「一秒等于多少 token」。
  const perMillion = row.perMillionTokens ?? row.default?.perMillionTokens
  if (tokens > 0 && typeof perMillion === 'number' && Number.isFinite(perMillion)) {
    return {
      costMicros: Math.round(tokens * perMillion * fx * MICROS_PER_YUAN / 1_000_000),
      priced: true,
      snapshot: { kind: 'video', unit: perMillion, unitOf: `${currency}/百万token`, currency, fx, resolution, basis: 'tokens', version: pricing.version, verified: pricing.verified },
    }
  }

  // 口径二：**按秒**的估算。响应里没有 usage 时的退路——标 basis:'seconds'
  // 写进快照，事后对账时一眼能认出哪些行是估的。
  const perSecond = row[resolution] ?? row.perSecond ?? row.default
  if (typeof perSecond === 'number' && Number.isFinite(perSecond) && perSecond >= 0) {
    return {
      costMicros: Math.round(perSecond * fx * MICROS_PER_YUAN * seconds),
      priced: true,
      snapshot: { kind: 'video', unit: perSecond, unitOf: `${currency}/秒`, currency, fx, resolution, basis: 'seconds', version: pricing.version, verified: pricing.verified },
    }
  }
  return { costMicros: 0, priced: false, snapshot: { kind: 'video', priced: false, resolution, currency, version: pricing.version, verified: pricing.verified } }
}

/**
 * 文本计价。三档单价分开算，然后相加。
 *
 * 入参的 input 必须是**未命中缓存**的那部分。DeepSeek 线上返回的
 * `prompt_tokens` 是含缓存命中的总数（`prompt_tokens = cache_hit + cache_miss`），
 * 换算在 proxy.mjs 的 readDeepSeekUsage 里做掉了，这里只管乘。
 */
export function priceText(pricing, model, { input = 0, cacheRead = 0, output = 0, searches = 0 }, section = 'deepseek', at = Date.now()) {
  const table = pricing[section] ?? {}
  const { rates, priced, tier } = lookupTokenRates(table, model, at)
  const currency = table.currency ?? pricing.baseCurrency ?? 'CNY'
  const fx = fxRate(pricing, currency)
  if (!priced || fx === null) {
    return { costMicros: 0, priced: false, snapshot: { kind: 'text', section, priced: false, currency, version: pricing.version, verified: pricing.verified } }
  }
  const perToken = (perMillion) => perMillion * fx * MICROS_PER_YUAN / 1_000_000
  const costMicros = Math.round(
    input * perToken(rates.input) + cacheRead * perToken(rates.cacheRead) + output * perToken(rates.output)
    + searches * rates.perSearch * fx * MICROS_PER_YUAN,
  )
  return {
    costMicros,
    priced: true,
    // tier 一起进快照：以后核对账单时，「这一笔按谷价算的」是能复查的。
    snapshot: { kind: 'text', section, rates, tier, currency, fx, unitOf: `${currency}/百万token`, version: pricing.version, verified: pricing.verified },
  }
}

/**
 * 微元 → 人类可读的金额字符串。管理页和 CLI 共用，保证两处口径一致。
 *
 * ── 为什么不是固定两位小数 ────────────────────────────────────────────
 * 因为这些模型太便宜了。一次对话 89 输入 + 16 输出，按官网价算出来是
 * **214 微元 = ¥0.000214**；固定两位就是 `¥0.00`，跟「没算」长得一模一样。
 * 而「金额显示为 0」恰恰是这套东西最容易被误判的失败方向。
 *
 * 所以小额自动加精度：**保证至少两位有效数字**，一眼能看出量级。
 * 大额仍是两位小数（合计那一栏要能对齐着读）。
 */
export function formatMicros(micros, currency = 'CNY') {
  const symbol = currency === 'CNY' ? '¥' : `${currency} `
  const sign = micros < 0 ? '-' : ''
  const abs = Math.abs(micros)
  if (abs === 0) return `${sign}${symbol}0.00`

  const yuan = abs / MICROS_PER_YUAN
  if (yuan >= 0.01) {
    const whole = Math.floor(yuan)
    const frac = String(Math.floor((abs % MICROS_PER_YUAN) / 10_000)).padStart(2, '0')
    return `${sign}${symbol}${whole.toLocaleString('zh-CN')}.${frac}`
  }

  // 不到一分钱：从第一个非零数字起留两位，最多到微元这一级（6 位小数）。
  const digits = Math.min(6, Math.max(2, -Math.floor(Math.log10(yuan)) + 1))
  return `${sign}${symbol}${yuan.toFixed(digits)}`
}
