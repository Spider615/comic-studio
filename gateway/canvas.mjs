/**
 * 梦序画布 —— 用户拼东西的地方。
 *
 * ── 跟 /ops 的分工 ────────────────────────────────────────────────────
 * /ops 是**块工厂**：运营传 workflow、勾参数、指端口、存预设、发布。
 * /canvas 是**装配线**：用户把已发布的块拖成一条链，填几个字，点生成。
 *
 * 用户在这里做不了运营的事——他看不到节点、看不到 workflow、看不到技术参数。
 * 他能改的只有 manifest 白名单里那几项，而那是运营挑过的。**拼不坏。**
 *
 * ── 为什么画布上只有四种节点 ──────────────────────────────────────────
 * 见 assets/kinds.mjs。一句话：节点 = 产出物类型（图片/视频/文本/配音），
 * 而「文生图 / 图生图 / 首帧 / 首尾帧」这些是节点**内部的模式 tab**。
 * 用户先想「我要一段视频」，再想「从哪儿开始」，不用在十几种节点里找。
 *
 * ── 用户不拖线 ────────────────────────────────────────────────────────
 * 节点左右各有一个 (+)：点右边加下游、点左边加上游。能加什么由
 * connectableInto() 算出来，所以列表里只会出现接得上的东西——**接错这件事
 * 在交互上不存在**，而不是靠报错拦住。
 *
 * ── 整条链一次提交 ────────────────────────────────────────────────────
 * 不是一个节点跑一次再把结果喂给下一个。compile() 把整条链拼成**一份**
 * ComfyUI 工作流，一次交给 RunningHub —— 中间产物留在对方的执行图里，不用
 * 来回传图片，也就没有中间态要管。代价是链路里不能混入非 ComfyUI 的步骤
 * （文本走 LLM、配音走 TTS），那些节点当前不参与编译。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AssetStore } from './assets/store.mjs'
import { compile, BlockError } from './assets/blocks.mjs'
import { toNodeInfoList } from './assets/parse.mjs'
import { createRunningHub, RunningHubError } from './assets/runninghub.mjs'
import { NODE_TYPES, KIND_IDS, kindLabel, connectableInto, requiredInputs, outputType, splitKind } from './assets/kinds.mjs'

const HERE = import.meta.dirname
const BODY_LIMIT = 4 * 1024 * 1024

/** 这些 kind 当前不走 ComfyUI（文本走 LLM、配音走 TTS），编译时跳过。 */
const NON_COMFY = new Set(['text', 'audio'])

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > BODY_LIMIT) { reject(Object.assign(new Error('请求体过大'), { status: 413 })); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try { resolve(JSON.parse(raw)) } catch { reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })) }
    })
    req.on('error', reject)
  })
}

export function createCanvas({ config, storePath, fetchImpl }) {
  let store = null
  const getStore = () => (store ??= new AssetStore(storePath))

  const rh = createRunningHub({
    apiKey: config.assets.runninghub.apiKey,
    baseUrl: config.assets.runninghub.baseUrl,
    ...(fetchImpl ? { fetchImpl } : {}),
  })

  let pageHtml = null

  /**
   * 调色板：画布上能放什么。
   *
   * 只列**已发布**的——草稿和校验中的不该出现在用户面前。一个 kind 下没有
   * 已发布 workflow，那个模式在画布上就是灰的，点不了。这比让用户点进去
   * 才发现「这个模式还没配」要好。
   */
  async function palette(_req, res) {
    const s = getStore()
    const available = {}
    for (const kind of KIND_IDS) {
      const v = s.publishedVersionForKind(kind)
      if (!v) continue
      available[kind] = {
        workflowId: v.workflow_id,
        versionId: v.id,
        version: v.version,
        name: v.workflow_name,
        manifest: JSON.parse(v.manifest),
        presets: s.listPresets(v.workflow_id).map((p) => ({ id: p.id, name: p.name, isDefault: p.is_default === 1, values: JSON.parse(p.values_json) })),
      }
    }
    json(res, 200, {
      nodeTypes: NODE_TYPES,
      kinds: KIND_IDS.map((k) => ({
        kind: k,
        label: kindLabel(k),
        inputs: requiredInputs(k),
        output: outputType(k),
        ready: Boolean(available[k]),
      })),
      available,
    })
  }

  /** 画布问「这个节点后面能加什么」——规则在后端，前端不重实现一遍。 */
  async function connectable(req, res) {
    const body = await readJson(req)
    const from = String(body.from ?? '')
    const out = []
    for (const to of KIND_IDS) {
      const pairs = connectableInto(from, to)
      if (pairs.length) out.push({ kind: to, label: kindLabel(to), ports: pairs })
    }
    json(res, 200, { targets: out })
  }

  /**
   * 把画布编译成一份工作流并跑掉。
   *
   * 数组顺序不影响结果：compile() 靠 from 字段连线，不靠顺序。
   */
  async function run(req, res, session) {
    const body = await readJson(req)
    const nodes = Array.isArray(body.nodes) ? body.nodes : []
    const edges = Array.isArray(body.edges) ? body.edges : []
    if (!nodes.length) return json(res, 400, { error: 'empty', message: '画布上还没有节点' })

    const s = getStore()

    /**
     * 先整体过一遍，算出哪些节点不走 ComfyUI。
     *
     * 必须是**独立的一遍**：下面判断「这条边的上游是不是被跳过了」要用它，而
     * 原来是边建块边往 skipped 里塞——于是结果取决于 nodes 数组的顺序。上游排
     * 在下游后面时，轮到下游那一刻 skipped 里还没有它，那条边就被当成有效的接
     * 了上去，编译时再报「上游不在画布上」。同一张画布，节点换个顺序提交，一次
     * 成一次不成。
     */
    const skipped = []
    for (const n of nodes) {
      const type = splitKind(n.kind)?.type
      if (!type) return json(res, 400, { error: 'bad-kind', message: `不认识的节点类型：${n.kind}` })
      if (NON_COMFY.has(type)) skipped.push(n.id)
    }
    const skippedSet = new Set(skipped)

    const blocks = []
    for (const n of nodes) {
      if (skippedSet.has(n.id)) continue

      const v = s.publishedVersionForKind(n.kind)
      if (!v) return json(res, 400, { error: 'not-ready', message: `「${kindLabel(n.kind)}」还没有发布的工作流` })

      const manifest = JSON.parse(v.manifest)
      // 预设打底、节点上填的值覆盖。用户改一个字不需要先存预设。
      const preset = n.presetId ? s.listPresets(v.workflow_id).find((p) => p.id === n.presetId) : null
      const values = { ...(preset ? JSON.parse(preset.values_json) : {}), ...(n.values ?? {}) }

      // 一个节点可以有**多条**入边——首尾帧要两张图。原来这里是 edges.find，
      // 只取一条，第二条被静默丢掉：end_image 保持工作流里的字面量，跑出来是
      // 一段「首帧动一动」的视频，不报错、不警告，只是不对。
      const links = edges
        .filter((e) => e.to === n.id && !skippedSet.has(e.from))
        .map((e) => ({ block: e.from, port: 'out', into: e.toPort }))

      /**
       * 必填口没接东西，在这里就拦下来。
       *
       * 不拦的话它会一路走到 RunningHub：那个口保持工作流里的占位字面量，任务
       * 照跑、照计费，产出一个「看起来生成了但不是你要的」结果。错要报在用户还
       * 看着画布的时候，而且要指名是哪个口——「首帧没接东西」比「任务失败」有用。
       */
      const missing = requiredInputs(n.kind).filter(
        (i) => !i.optional && !links.some((l) => l.into === i.name),
      )
      if (missing.length) {
        return json(res, 400, {
          error: 'unconnected',
          nodeId: n.id,
          message: `「${kindLabel(n.kind)}」的${missing.map((i) => `「${i.label}」`).join('、')}还没有接东西`,
        })
      }

      blocks.push({
        id: n.id,
        apiJson: v.api_json,
        manifest,
        values,
        ...(links.length ? { from: links } : {}),
      })
    }

    if (!blocks.length) return json(res, 400, { error: 'no-comfy', message: '这条链上没有需要 ComfyUI 执行的节点' })

    let compiled
    try {
      compiled = compile(blocks)
    } catch (error) {
      if (error instanceof BlockError) return json(res, 400, { error: 'compile', message: error.message, hint: error.hint })
      throw error
    }

    if (body.dryRun) {
      return json(res, 200, {
        ok: true, dryRun: true,
        nodeCount: Object.keys(compiled.workflow).length,
        skipped, warnings: compiled.warnings,
        workflow: compiled.workflow,
      })
    }

    if (!rh.configured) {
      return json(res, 503, { error: 'no-backend', message: '没配 MENGXU_RUNNINGHUB_API_KEY，跑不了' })
    }

    const started = Date.now()
    try {
      // 值已经在编译时写进工作流了，所以这里不再传 nodeInfoList——传了等于
      // 同一个值走两条路，将来改一处忘一处就会不一致。
      const out = await rh.run({ workflowJson: JSON.stringify(compiled.workflow), retainSeconds: 60 }, { timeoutMs: 300_000 })
      console.log(`[canvas] ${session.sub} 跑了 ${blocks.length} 个节点，${Math.round((Date.now() - started) / 1000)}s`)
      json(res, 200, { ok: true, elapsedMs: Date.now() - started, skipped, warnings: compiled.warnings, ...out })
    } catch (error) {
      if (error instanceof RunningHubError) {
        console.warn(`[canvas] ${session.sub} 运行失败（${error.stage}）：${error.message}`)
        return json(res, 200, { ok: false, elapsedMs: Date.now() - started, stage: error.stage, message: error.message })
      }
      throw error
    }
  }

  const ROUTES = new Map([
    ['GET /canvas/api/palette', palette],
    ['POST /canvas/api/connectable', connectable],
    ['POST /canvas/api/run', run],
  ])

  /**
   * 画布对**所有登录用户**开放——它是产品本身，不是后台。这跟 /ops 和
   * /admin 不一样，那两个只给管理员。
   */
  async function handle(req, res, url, session) {
    const path = url.pathname
    if (path !== '/canvas' && !path.startsWith('/canvas/')) return false
    if (!session) return false   // 交回去发登录页

    if (path === '/canvas') {
      pageHtml ??= await readFile(join(HERE, 'public', 'canvas.html'), 'utf8')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(pageHtml)
      return true
    }

    const handler = ROUTES.get(`${req.method} ${path}`)
    if (!handler) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('not found'); return true }

    try {
      await handler(req, res, session)
    } catch (error) {
      const status = error.status ?? 500
      if (status >= 500) console.error(`[canvas] ${req.method} ${path} 失败：${error.message}`)
      json(res, status, { error: status >= 500 ? 'internal' : 'bad-request', message: error.message })
    }
    return true
  }

  return { handle }
}
