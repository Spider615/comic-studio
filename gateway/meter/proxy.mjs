/**
 * 计量代理 —— 把实例的出网调用接过来，记账之后再转给真正的上游。
 *
 * ── 为什么计量点在这里，而不是在 ark/client.ts 里埋点 ──────────────────
 * 因为这里是**收费边界**。埋点埋在业务代码里，账的完整性就取决于"每一条
 * 调用路径都记得埋"——而这个项目里恰恰全是分支：风控拒绝要重投、写实降级
 * 要重出图、动漫化兜底再出一次、JSON 解析失败要重跑三次。每一条都在花钱，
 * 每一条都容易漏。放在出网口上，漏不掉，而且以后加新的生成能力自动过账。
 *
 * 附带两个不是顺带的好处：
 *   · 真密钥不再进用户实例的进程环境（原来 PASSTHROUGH_ENV_NAMES 是直接
 *     把 ARK_API_KEY 塞进每个人的 dsh 子进程的）；
 *   · 谁花的钱由**网关**判定，不由被计量的一方自报。
 *
 * ── 用户身份怎么认出来 ────────────────────────────────────────────────
 * 实例拿到的 `ARK_API_KEY` / `DEEPSEEK_API_KEY` 不是真钥匙，是 supervisor 给
 * 每个实例现发的一次性 token。网关从 `Authorization: Bearer <token>` 认出
 * uid，换成真钥匙再转发出去。
 *
 * 这么做而不是另开一个 `X-Mengxu-Uid` 头，因为两个客户端（ArkClient 和
 * dsh-llm-deepseek）的请求头都是写死的，加不了自定义头；而 Authorization
 * 它们本来就在发。身份和凭据合成一个字段，没有"忘记带身份"的分支。
 *
 * ── 一条硬规矩 ────────────────────────────────────────────────────────
 * **记账绝不能把转发搞挂。** 每一处计量都包在 try 里，失败只打日志。
 * 丢一条账 < 掉一次生成。
 */
import { Buffer } from 'node:buffer'
import { priceImage, priceVideo, priceText } from './pricing.mjs'
import { classifyArkImage, classifyArkVideo, classifyArkChat, classifyDeepSeekText, classifySearch, clip } from './purpose.mjs'

/** 方舟请求体上限。提示词 + 几个图片 URL，8MB 绰绰有余，防的是异常情况撑爆内存。 */
const ARK_BODY_LIMIT = 8 * 1024 * 1024

/** 逐跳首部，不转发。跟 proxy.mjs 同一份名单。 */
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

/**
 * 上游默认地址。跟 plugins/ark/src/client.ts 的 DEFAULT_BASE_URL 和
 * dsh-llm-deepseek 的 PUBLIC_BASE_URL 对齐。
 */
export const DEFAULT_UPSTREAMS = {
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
  deepseek: 'https://api.deepseek.com',
  // 联网搜索走的是 **Anthropic 格式**的另一个基址，环境变量也是另一个
  // （DEEPSEEK_SEARCH_BASE_URL）。少注入这一条，web_search 工具就会绕过
  // 计量直连——所以它必须在这张表里，哪怕当前 chat-lockdown 没放行那个工具。
  'deepseek-search': 'https://api.deepseek.com/anthropic/v1',
}

/** 认得的 vendor。路径 /_meter/<vendor>/… 的第一段。 */
const VENDORS = new Set(Object.keys(DEFAULT_UPSTREAMS))

/** 请求体最多抠多少字节来判用途。固定开销，跟请求体本身多大无关。 */
const HEAD_LIMIT = 64 * 1024

/** 代理挂载的路径前缀。supervisor 拼 base URL 时用同一个常量。 */
export const METER_PREFIX = '/_meter'

/**
 * 把上游响应首部整理成能直接回给实例的形式。
 *
 * 必须删掉 content-encoding 和 content-length：fetch 已经替我们解过压了，
 * 原样转发这两个头，实例侧会拿解压后的字节去按 gzip 解一遍，然后报一个
 * 跟内容毫无关系的解析错误。
 */
function responseHeaders(upstream) {
  const out = {}
  for (const [name, value] of upstream.headers.entries()) {
    const key = name.toLowerCase()
    if (HOP_BY_HOP.has(key) || key === 'content-encoding' || key === 'content-length') continue
    out[key] = value
  }
  return out
}

/** 读完请求体，超限就抛。 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) { reject(new Error(`请求体超过 ${limit} 字节`)); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function parseJson(text) {
  try { return JSON.parse(text) } catch { return null }
}

/**
 * 写一块并在背压时等 drain。
 *
 * `for await (chunk) res.write(chunk)` 不看返回值的话，上游比下游快时会把
 * 整条流堆在 Node 的内部缓冲里。SSE 的量通常不大，但"通常"不是理由——
 * 一次长对话的推理流足够把它撑得很难看。
 */
function writeChunk(res, chunk) {
  if (res.write(chunk)) return undefined
  return new Promise((resolve) => res.once('drain', resolve))
}

/**
 * OpenAI 兼容格式的 usage 换算成本地口径。DeepSeek 和方舟的
 * `/chat/completions` 用的是同一套字段名，所以共用这一个。
 *
 * 线上返回的 `prompt_tokens` **含**缓存命中数
 * （`prompt_tokens = prompt_cache_hit_tokens + prompt_cache_miss_tokens`），
 * 而两档单价不同，所以必须把命中的那部分减出去再计价。这跟
 * dsh-llm-deepseek 自己的换算是同一条（见其 lib/index.js 的 usage 映射）。
 */
function readOpenAiUsage(usage) {
  if (!usage || typeof usage !== 'object') return null
  const prompt = Number(usage.prompt_tokens ?? 0)
  const cacheRead = Number(usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0)
  return {
    input: Math.max(0, prompt - cacheRead),
    cacheRead,
    output: Number(usage.completion_tokens ?? 0),
    reasoning: Number(usage.completion_tokens_details?.reasoning_tokens ?? 0),
  }
}

/**
 * Anthropic 格式（联网搜索走的 /messages）的 usage。字段名跟 OpenAI 那套
 * 完全不同，所以单独一份，别想着合并。
 *
 * `server_tool_use.web_search_requests` 是**搜索次数**——这类接口除了 token
 * 通常还按次单收一笔，价目表里的 perSearch 对应它。
 */
function readAnthropicUsage(usage) {
  if (!usage || typeof usage !== 'object') return null
  return {
    input: Number(usage.input_tokens ?? 0),
    cacheRead: Number(usage.cache_read_input_tokens ?? 0),
    output: Number(usage.output_tokens ?? 0),
    reasoning: 0,
    searches: Number(usage.server_tool_use?.web_search_requests ?? 0),
  }
}

/**
 * 一边把请求体转发出去，一边留下开头的一小段用于判用途。
 *
 * 为什么不整个 buffer：带图对话的请求体可以到几十 MB（dsh-llm-deepseek 的
 * maxInlineRequestImageBytes 默认 20MiB），每个并发请求都存一份就是拿内存
 * 换一行摘要。只留前 HEAD_LIMIT 字节，开销是固定的。
 *
 * 代价写清楚：system 如果被排在一大堆图片之后（超过 64KB），就抠不到了，
 * 那次调用的 purpose 会落到「对话/其他」。宁可少认，不要为此吃下几十 MB。
 */
async function* teeBody(req, sink) {
  const head = []
  let taken = 0
  for await (const chunk of req) {
    if (taken < HEAD_LIMIT) {
      const room = HEAD_LIMIT - taken
      head.push(chunk.length <= room ? chunk : chunk.subarray(0, room))
      taken += Math.min(chunk.length, room)
    }
    yield chunk
  }
  sink(Buffer.concat(head).toString('utf8'))
}

/**
 * 从 SSE 文本片段里找 usage 和 model。
 *
 * 只认 `data: ` 开头的行，逐行 JSON.parse 试。解析不了就跳过——流里混着
 * 心跳注释行和 `[DONE]`，它们不是 JSON，这是正常的。
 * @param carry 上一块留下的不完整行。
 * @returns { found, model, carry }
 */
function scanSseChunk(text, carry, state) {
  const lines = (carry + text).split('\n')
  const nextCarry = lines.pop() ?? ''
  for (const line of lines) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    const obj = parseJson(payload)
    if (!obj) continue
    if (typeof obj.model === 'string' && obj.model) state.model = obj.model
    // usage 在流的末尾出现一次；后面不会再有，但即便重复出现也只保留最后一份。
    const u = readOpenAiUsage(obj.usage)
    if (u) state.usage = u
  }
  return nextCarry
}

/**
 * 建一个计量代理。
 * @param deps.store MeterStore 实例。
 * @param deps.getPricing 取当前价目表的函数（每次调用现取，改价不用重启）。
 * @param deps.resolveUid token → uid；认不出返回 null。
 * @param deps.keys 真密钥 { ark, deepseek }。
 * @param deps.upstreams 上游地址，缺省用 DEFAULT_UPSTREAMS。
 */
export function createMeterProxy({ store, getPricing, resolveUid, keys, upstreams = {}, summaries = true }) {
  const base = { ...DEFAULT_UPSTREAMS, ...upstreams }

  /**
   * 关掉摘要时，用途分类照留、内容一个字不落库。
   * 在**写库之前**过一道，而不是在分类函数里判——那样每个调用点都要记得判，
   * 迟早漏一个。
   */
  const keep = (c) => (summaries ? c : { purpose: c.purpose, summary: '' })

  /**
   * 处理一个 /_meter/* 请求。
   * @returns true 表示已经接管（不管成败）；false 表示这条路径不归它管。
   */
  async function handle(req, res, pathname) {
    if (!pathname.startsWith(`${METER_PREFIX}/`)) return false

    const rest = pathname.slice(METER_PREFIX.length + 1)
    const slash = rest.indexOf('/')
    const vendor = slash === -1 ? rest : rest.slice(0, slash)
    const upstreamPath = slash === -1 ? '' : rest.slice(slash)

    if (!VENDORS.has(vendor)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('unknown meter vendor')
      return true
    }

    // 身份 = Authorization 里的那个 token。认不出来一律 401：这个端点只服务
    // 网关自己起的实例，外面来的请求没有任何理由能命中一个有效 token。
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')
    const uid = bearer ? resolveUid(bearer[1].trim()) : null
    if (!uid) {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { code: 'MeterUnauthorized', message: '计量代理不认识这个凭据' } }))
      return true
    }

    // 搜索用的是 DeepSeek 同一把钥匙（见 dsh-web-search-deepseek 的
    // apiKeyEnv 默认值 DEEPSEEK_API_KEY），所以这里回落过去。
    const realKey = keys[vendor] ?? (vendor === 'deepseek-search' ? keys.deepseek : '')
    if (!realKey) {
      // 运营方没配密钥。给一个说人话的错误，别让它表现成上游 401。
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { code: 'MeterNoUpstreamKey', message: `网关未配置 ${vendor} 的 API key` } }))
      return true
    }

    // query 原样带过去（方舟的轮询没有 query，但 files API 之类有分页参数）。
    const q = req.url.indexOf('?')
    const search = q === -1 ? '' : req.url.slice(q)
    const target = `${base[vendor]}${upstreamPath}${search}`

    try {
      if (vendor === 'ark') await forwardArk(req, res, { uid, target, upstreamPath, realKey })
      else if (vendor === 'deepseek-search') await forwardSearch(req, res, { uid, target, upstreamPath, realKey })
      else await forwardDeepSeek(req, res, { uid, target, upstreamPath, realKey })
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: { code: 'MeterUpstreamFailed', message: error.message } }))
      } else if (!res.writableEnded) {
        res.end()
      }
    }
    return true
  }

  /**
   * 方舟：请求体和响应体都完整读进来。
   *
   * 之所以敢 buffer：方舟的请求体是提示词加几个图片 URL（参考图走 URL 不走
   * base64，见 ArkClient.generateImage），响应体是几个 URL 和状态。都很小。
   * 而计价必须知道请求里的 size / duration / resolution——那些只在请求体里。
   */
  async function forwardArk(req, res, { uid, target, upstreamPath, realKey }) {
    const raw = req.method === 'GET' || req.method === 'HEAD' ? Buffer.alloc(0) : await readBody(req, ARK_BODY_LIMIT)
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })

    const upstream = await fetch(target, {
      method: req.method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${realKey}` },
      body: raw.length ? raw : undefined,
      signal: controller.signal,
    })

    const text = await upstream.text()
    res.writeHead(upstream.status, responseHeaders(upstream))
    res.end(text)

    try { meterArk({ uid, upstreamPath, method: req.method, status: upstream.status, request: parseJson(raw.toString('utf8')), response: parseJson(text) }) }
    catch (error) { console.error(`[meter] ark 计量失败：${error.message}`) }
  }

  /**
   * 方舟各条路径的计量分派。上游非 2xx 一律不计钱（失败的调用不收费）。
   *
   * 最后那条 `unknown` 兜底是刻意的：一个不认识的方舟接口如果**静默透传**，
   * 表现就是「有大模型调用，但账上什么都没有」——而那正是这套东西要防的
   * 事。记一条 kind='unknown' 的零元行，漏计就从「消失」变成「管理页上
   * 一个显眼的计数」。
   */
  function meterArk({ uid, upstreamPath, method, status, request, response }) {
    const pricing = getPricing()
    const ok = status >= 200 && status < 300

    if (upstreamPath.startsWith('/images/generations')) {
      const { purpose, summary } = keep(classifyArkImage(request))
      if (!ok) {
        store.record({ uid, vendor: 'ark', kind: 'image', model: request?.model ?? '', variant: request?.size ?? '', status: 'failed', purpose, summary, detail: errorDetail(response, status) })
        return
      }
      // 按**实际返回的张数**计，不按请求里要的张数：被砍掉的那几张不该收钱。
      const count = Array.isArray(response?.data) ? response.data.length : 0
      if (count === 0) return
      const { costMicros, priced, snapshot } = priceImage(pricing, request?.model ?? '', request?.size ?? '', count)
      store.record({ uid, vendor: 'ark', kind: 'image', model: request?.model ?? '', variant: request?.size ?? '', status: 'ok', qty: count, costMicros, priced, priceSnapshot: snapshot, purpose, summary })
      return
    }

    if (upstreamPath.startsWith('/contents/generations/tasks')) {
      // 提交：记一行 pending，钱先算好但不算数。
      if (method === 'POST') {
        const { purpose, summary } = keep(classifyArkVideo(request))
        if (!ok) {
          store.record({ uid, vendor: 'ark', kind: 'video', model: request?.model ?? '', variant: request?.resolution ?? '', status: 'failed', purpose, summary, detail: errorDetail(response, status) })
          return
        }
        const taskId = response?.id
        if (!taskId) return
        const seconds = Number(request?.duration ?? 0)
        const resolution = request?.resolution ?? ''
        // 提交这一刻还没有 usage（任务是异步的），所以先按秒估；等轮询到
        // succeeded、响应里带回 token 数时再用真数字改写这一行。
        const { costMicros, priced, snapshot } = priceVideo(pricing, request?.model ?? '', resolution, seconds)
        store.record({ uid, vendor: 'ark', kind: 'video', model: request?.model ?? '', variant: resolution, status: 'pending', qty: seconds, costMicros, priced, priceSnapshot: snapshot, taskId, purpose, summary })
        return
      }
      // 轮询：只有终态才结账，queued/running 什么都不做。
      if (method === 'GET' && ok) {
        const taskId = response?.id ?? upstreamPath.split('/').pop()
        if (!taskId) return
        if (response?.status === 'succeeded') {
          // 方舟的 Seedance 2.0 是**按 token** 收费的（不是按秒）。任务响应里
          // 如果带回了 usage，那就是权威数字，用它改写提交时按秒估的那一笔；
          // 没带的话保留估算值，快照里的 basis:'seconds' 会说明这一行是估的。
          const tokens = Number(response?.usage?.total_tokens ?? response?.usage?.completion_tokens ?? 0)
          if (tokens > 0) {
            const repriced = priceVideo(pricing, response?.model ?? '', response?.resolution ?? '', 0, tokens)
            if (repriced.priced) {
              store.settleTask(taskId, 'ok', null, { costMicros: repriced.costMicros, priced: true, priceSnapshot: repriced.snapshot, tokens })
              return
            }
          }
          store.settleTask(taskId, 'ok')
        } else if (response?.status === 'failed') store.settleTask(taskId, 'failed', errorDetail(response, status))
      }
      return
    }

    // 方舟的**视觉/文本**模型。plugins/image-reader 的 image_describe 走这条
    // （它读 process.env.ARK_BASE_URL，所以自动经过这里）。跟出图不是一回事：
    // 按 token 计，不按张数。
    if (upstreamPath.startsWith('/chat/completions')) {
      const { purpose, summary } = keep(classifyArkChat(request))
      const model = response?.model ?? request?.model ?? ''
      if (!ok) {
        store.record({ uid, vendor: 'ark', kind: 'text', model, status: 'failed', purpose, summary, detail: errorDetail(response, status) })
        return
      }
      const usage = readOpenAiUsage(response?.usage)
      if (!usage) {
        store.record({ uid, vendor: 'ark', kind: 'unknown', model, status: 'ok', purpose, summary, detail: '响应里没有 usage，无法计价' })
        return
      }
      const { costMicros, priced, snapshot } = priceText(pricing, model, usage, 'arkText')
      store.record({
        uid, vendor: 'ark', kind: 'text', model, status: 'ok',
        inputTokens: usage.input, cacheReadTokens: usage.cacheRead,
        outputTokens: usage.output, reasoningTokens: usage.reasoning,
        costMicros, priced, priceSnapshot: snapshot, purpose, summary,
      })
      return
    }

    // 不认识的方舟接口。**不静默放过**——见本函数开头的说明。
    store.record({
      uid, vendor: 'ark', kind: 'unknown', status: ok ? 'ok' : 'failed',
      purpose: 'unknown', summary: clip(`${method} ${upstreamPath}`),  // 路径不是用户内容，开关关着也留
      detail: '计量代理不认识这个接口，没有计价规则',
    })
  }

  /**
   * DeepSeek：请求体**流式**转发，同时抠前 64KB 判用途。
   *
   * 跟方舟相反的处理，理由是体积：带图对话的请求体可以到几十 MB，整个
   * buffer 等于给每个并发请求配一份同样大的内存。计价需要的 model 和 usage
   * **响应里都有**，请求体只用来判「这次是在干什么」。
   */
  async function forwardDeepSeek(req, res, { uid, target, upstreamPath, realKey }) {
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })

    const headers = { authorization: `Bearer ${realKey}` }
    if (req.headers['content-type']) headers['content-type'] = req.headers['content-type']
    if (req.headers.accept) headers.accept = req.headers.accept

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const captured = { head: '' }
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      // Node 的 fetch 上传流必须声明 half duplex，否则直接抛。
      ...(hasBody ? { body: teeBody(req, (head) => { captured.head = head }), duplex: 'half' } : {}),
      signal: controller.signal,
    })

    res.writeHead(upstream.status, responseHeaders(upstream))
    // SSE 的首部必须立刻发出去，否则实例侧要等到第一块数据才知道流开始了，
    // 首字延迟凭空多一截。
    res.flushHeaders?.()

    const contentType = upstream.headers.get('content-type') ?? ''
    const state = { model: '', usage: null }

    if (!upstream.body) { res.end(); return }

    if (contentType.includes('text/event-stream')) {
      // 边转边扫。**先 write 再解析**：解析是旁路，任何一步都不该拖慢
      // 首字延迟，更不该因为解析抛异常而中断这条流。
      const decoder = new TextDecoder()
      let carry = ''
      for await (const chunk of upstream.body) {
        await writeChunk(res, chunk)
        try { carry = scanSseChunk(decoder.decode(chunk, { stream: true }), carry, state) }
        catch { /* 解析出错就不记这一条，流照走 */ }
      }
      res.end()
    } else {
      // 非流式（错误响应、files API 之类）。整体读出来再看有没有 usage。
      const buf = Buffer.from(await upstream.arrayBuffer())
      res.end(buf)
      if (contentType.includes('application/json')) {
        const obj = parseJson(buf.toString('utf8'))
        if (obj?.model) state.model = obj.model
        const u = readOpenAiUsage(obj?.usage)
        if (u) state.usage = u
      }
    }

    try {
      const isChat = upstreamPath.startsWith('/chat/completions')
      const { purpose, summary } = isChat ? keep(classifyDeepSeekText(captured.head)) : { purpose: '', summary: '' }

      if (state.usage) {
        const { costMicros, priced, snapshot } = priceText(getPricing(), state.model, state.usage)
        store.record({
          uid, vendor: 'deepseek', kind: 'text', model: state.model, status: 'ok',
          inputTokens: state.usage.input, cacheReadTokens: state.usage.cacheRead,
          outputTokens: state.usage.output, reasoningTokens: state.usage.reasoning,
          costMicros, priced, priceSnapshot: snapshot, purpose, summary,
        })
      } else if (upstream.status >= 400) {
        store.record({ uid, vendor: 'deepseek', kind: 'text', model: state.model, status: 'failed', purpose, summary, detail: `HTTP ${upstream.status}` })
      } else if (isChat) {
        // 走的是模型接口，却一个 usage 都没解析出来 —— 这是**漏计**，
        // 必须留痕。最可能的原因是上游改了流的形状。
        store.record({
          uid, vendor: 'deepseek', kind: 'unknown', model: state.model, status: 'ok',
          purpose: 'unknown', summary, detail: '模型调用成功但没解析到 usage，无法计价',
        })
      }
      // 剩下的是 files API 那类非模型调用，本来就不该计 token。
    } catch (error) { console.error(`[meter] deepseek 计量失败：${error.message}`) }
  }

  /**
   * 联网搜索（`dsh-web-search-deepseek`）。
   *
   * 单独一条通道，三处跟上面那条不同，混在一起写迟早出错：
   *   · 基址不同（DEEPSEEK_SEARCH_BASE_URL，Anthropic 兼容层）；
   *   · 认证头多一个 `x-api-key`，而且 `anthropic-version` 必须原样带过去；
   *   · usage 是 Anthropic 字段名，而且带**搜索次数**。
   * 请求是非流式的（见其 search() 实现），所以整体读，不用 tee。
   */
  async function forwardSearch(req, res, { uid, target, upstreamPath, realKey }) {
    const raw = req.method === 'GET' || req.method === 'HEAD' ? Buffer.alloc(0) : await readBody(req, ARK_BODY_LIMIT)
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })

    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${realKey}`,
      // 两个头都要：客户端两个都发，上游按哪个认由它决定，我们不猜。
      'x-api-key': realKey,
    }
    if (req.headers['anthropic-version']) headers['anthropic-version'] = req.headers['anthropic-version']
    if (req.headers.accept) headers.accept = req.headers.accept

    const upstream = await fetch(target, {
      method: req.method, headers,
      body: raw.length ? raw : undefined,
      signal: controller.signal,
    })
    const text = await upstream.text()
    res.writeHead(upstream.status, responseHeaders(upstream))
    res.end(text)

    try {
      const { purpose, summary } = keep(classifySearch(raw.toString('utf8')))
      const response = parseJson(text)
      const model = response?.model ?? parseJson(raw.toString('utf8'))?.model ?? ''
      if (upstream.status < 200 || upstream.status >= 300) {
        store.record({ uid, vendor: 'deepseek-search', kind: 'text', model, status: 'failed', purpose, summary, detail: errorDetail(response, upstream.status) })
        return
      }
      const usage = readAnthropicUsage(response?.usage)
      if (!usage) {
        store.record({ uid, vendor: 'deepseek-search', kind: 'unknown', model, status: 'ok', purpose: 'unknown', summary, detail: '搜索响应里没有 usage，无法计价' })
        return
      }
      const { costMicros, priced, snapshot } = priceText(getPricing(), model, usage, 'search')
      store.record({
        uid, vendor: 'deepseek-search', kind: 'text', model, status: 'ok',
        qty: usage.searches,
        inputTokens: usage.input, cacheReadTokens: usage.cacheRead, outputTokens: usage.output,
        costMicros, priced, priceSnapshot: snapshot, purpose, summary,
      })
    } catch (error) { console.error(`[meter] search 计量失败：${error.message}`) }
  }

  return { handle }
}

/** 把上游错误体压成一行，够排查就行——库里不留大段原文。 */
function errorDetail(response, status) {
  const message = response?.error?.message ?? response?.message
  const code = response?.error?.code ?? response?.code
  return `HTTP ${status}${code ? ` ${code}` : ''}${message ? ` ${String(message).slice(0, 200)}` : ''}`
}
