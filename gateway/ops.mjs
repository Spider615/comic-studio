/**
 * 运营端 —— 配 workflow 的地方。
 *
 * ── 为什么挂在网关而不是插件里 ────────────────────────────────────────
 * 因为它配的东西是**全站共用**的。网关的形态是一人一份独立的梦序（各自的
 * $DSH_HOME、各自的 SQLite），运营在自己那份实例里传一个 workflow，只有他
 * 自己看得见。所以运营端必须站在分身之前的那一层，和 /admin 平级，读写
 * gateway/assets/store.mjs 那个共用库。
 *
 * ── 谁能进 ────────────────────────────────────────────────────────────
 * 跟 /admin 同一份名单（`MENGXU_ADMINS`），同一个姿态：判定用网关自己签发
 * 的会话票据里的 `sub`，不看任何请求头；已登录但不在名单里回 **404 不是
 * 403** —— 对一个不是运营的人，这个后台存在与否没必要确认。
 *
 * 之所以复用管理员名单而不是新开一个「运营」角色：这台部署上「能看别人花
 * 了多少钱」和「能改全站的出图管线」是同一批人，多一个名单只多一处会忘记
 * 同步的地方。真要分权时再拆，那时候拆的是 config.admins。
 *
 * ── 这一层不碰渲染路径 ────────────────────────────────────────────────
 * 运营端挂了，正在跑的渲染一点不受影响：渲染读的是同一个库的
 * `publishedVersionForKind()`，跟这些 HTTP 处理器没有共享状态。
 *
 * ── 一条线走到底 ──────────────────────────────────────────────────────
 * 建 workflow → 传一份 API 格式 JSON → 自动解析出可调参数 → 勾选并起中文名
 * → 试跑一次看效果 → 标记校验通过 → 发布。发布之后渲染路径才会用它
 * （publishedVersionForKind）。
 *
 * 试跑走的是跟渲染路径同一个 toNodeInfoList()。两条路一旦分叉，试跑就没有
 * 意义了——「运营试出来的效果」必须等于「用户跑出来的效果」。
 */
import { AssetStore, WORKFLOW_KINDS } from './assets/store.mjs'
import { parseWorkflow, buildManifest, toNodeInfoList, checkPresetFit, WorkflowFormatError } from './assets/parse.mjs'
import { createRunningHub, RunningHubError } from './assets/runninghub.mjs'
import { inferPorts, PORT_TYPES } from './assets/blocks.mjs'
import { NODE_TYPES, KIND_IDS, kindLabel, portSkeleton, requiredInputs, outputType } from './assets/kinds.mjs'

/**
 * 请求体上限。登录表单那个 8KB 在这里完全不够——一份 ComfyUI 的 API 格式
 * 工作流动辄几十上百 KB（Wan/Flux 那种带一堆 LoRA 和 ControlNet 的更大）。
 * 2MB 是很宽的余量，同时仍然挡得住「往这个口灌一个 G」。
 */
const BODY_LIMIT = 2 * 1024 * 1024



function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('not found')
}

/**
 * 读 JSON 体。超限直接断连接而不是读完再拒——读完等于已经替对方把内存吃了。
 */
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try { resolve(JSON.parse(raw)) } catch { reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })) }
    })
    req.on('error', reject)
  })
}

/**
 * 建运营端处理器。
 * @param {{config: object, storePath: string}} deps
 *   config 用来读管理员名单；storePath 是资产库文件路径（见 config.assets.dbPath）。
 */
export function createOps({ config, storePath, fetchImpl }) {
  /**
   * 懒建库。理由跟 /admin 一样：一台没有运营在用的部署不该因为这个功能多出
   * 一个文件、多占一个文件句柄。第一次有人打开 /ops 才落盘。
   */
  let store = null
  const getStore = () => (store ??= new AssetStore(storePath))

  const rh = createRunningHub({
    apiKey: config.assets.runninghub.apiKey,
    baseUrl: config.assets.runninghub.baseUrl,
    ...(fetchImpl ? { fetchImpl } : {}),
  })

  /**
   * 上传时先按推断填一份端口，运营再确认。
   *
   * 出口默认开**第一个**——绝大多数块只有一个有意义的产出（一张图、一段
   * 视频），全开会让画布上冒出一堆没人接的口。入口默认全关：多数块是链路
   * 起点，需要外部输入的是少数（i2i、局部重绘那几种），让运营显式打开。
   */
  function suggestPorts(raw, kind) {
    const skel = portSkeleton(kind)
    let c
    try { c = inferPorts(raw) } catch { return skel }

    // 出口：骨架已经定死了类型，只差指出哪个节点。挑一个类型对得上的候选。
    const outType = outputType(kind)
    const hit = c.outputs.find((o) => o.type === outType) ?? c.outputs[0]
    if (hit && skel.outputs[0]) Object.assign(skel.outputs[0], { nodeId: hit.nodeId, slot: hit.slot })

    // 入口：按顺序认领候选。首尾帧那种要两个的，候选里通常正好有 start/end
    // 两个字段——按字段名里的关键词优先匹配，匹配不上再按顺序。
    const HINTS = { first: ['start', 'first', 'begin'], last: ['end', 'last', 'tail'], image: ['image', 'pixels'], ref: ['ref'], video: ['video'] }
    const pool = [...c.inputs]
    for (const port of skel.inputs) {
      const words = HINTS[port.name] ?? [port.name]
      let idx = pool.findIndex((cand) => words.some((w) => cand.fieldName.toLowerCase().includes(w)))
      if (idx < 0) idx = pool.findIndex((cand) => cand.type === port.type)
      if (idx < 0) continue
      const [cand] = pool.splice(idx, 1)
      Object.assign(port, { nodeId: cand.nodeId, fieldName: cand.fieldName })
    }
    return skel
  }

  function isAdmin(session) {
    return Boolean(session) && config.admins.has(session.sub)
  }

  // ── API ───────────────────────────────────────────────────────────────

  async function listWorkflows(_req, res) {
    json(res, 200, {
      kinds: KIND_IDS.map((k) => ({ kind: k, label: kindLabel(k) })),
      nodeTypes: NODE_TYPES,
      workflows: getStore().listWorkflows(),
    })
  }

  async function createWorkflow(req, res, session) {
    const body = await readJson(req)
    try {
      const wf = getStore().createWorkflow({
        kind: String(body.kind ?? ''),
        name: String(body.name ?? ''),
        note: String(body.note ?? ''),
      })
      console.log(`[ops] ${session.sub} 新建 workflow ${wf.kind}/${wf.name}`)
      json(res, 200, { workflow: wf })
    } catch (error) {
      json(res, 400, { error: 'invalid', message: error.message })
    }
  }

  async function getWorkflow(_req, res, _session, id) {
    const s = getStore()
    const wf = s.getWorkflow(id)
    if (!wf) return json(res, 404, { error: 'not-found' })
    json(res, 200, {
      workflow: wf,
      versions: s.listVersions(id),
      presets: s.listPresets(id),
    })
  }

  async function renameWorkflow(req, res, _session, id) {
    const body = await readJson(req)
    if (!getStore().getWorkflow(id)) return json(res, 404, { error: 'not-found' })
    try {
      json(res, 200, { workflow: getStore().renameWorkflow(id, String(body.name ?? ''), String(body.note ?? '')) })
    } catch (error) {
      json(res, 400, { error: 'invalid', message: error.message })
    }
  }

  async function deleteWorkflow(_req, res, session, id) {
    const s = getStore()
    const wf = s.getWorkflow(id)
    if (!wf) return json(res, 404, { error: 'not-found' })
    // 级联删掉所有版本和预设。已经引用了这些版本的历史 shots 会变成悬空引用——
    // 那是可以接受的（它们的产物 URL 还在），但「这一镜是哪一版出的」就查不到了。
    // 所以这里留一行日志，出问题时至少知道是谁什么时候删的。
    s.deleteWorkflow(id)
    console.warn(`[ops] ${session.sub} 删除 workflow ${wf.kind}/${wf.name}（${wf.id}）`)
    json(res, 200, { ok: true })
  }

  // ── 版本：上传 / 解析 / manifest / 状态 ────────────────────────────────

  /**
   * 上传一个新版本。
   *
   * 解析在**写库之前**做：形状不对的工作流根本不该落进库里，否则运营列表
   * 里会躺着一堆点开就报错的版本，而且没人记得哪个能用。
   */
  async function addVersion(req, res, session, id) {
    const body = await readJson(req)
    const raw = typeof body.apiJson === 'string' ? body.apiJson : JSON.stringify(body.apiJson ?? null)
    if (!getStore().getWorkflow(id)) return json(res, 404, { error: 'not-found' })

    let parsed
    try {
      parsed = parseWorkflow(raw)
    } catch (error) {
      if (error instanceof WorkflowFormatError) {
        return json(res, 400, { error: 'bad-workflow', message: error.message, hint: error.hint })
      }
      throw error
    }

    const v = getStore().addVersion({
      workflowId: id,
      apiJson: raw,
      // manifest 先按解析出的默认勾选建一份，运营再去调。这样上传完就能试跑，
      // 不用先做一遍勾选——第一次用的人最容易卡在「传完了然后呢」。
      manifest: buildManifest(parsed.params, suggestPorts(raw, getStore().getWorkflow(id).kind)),
      note: String(body.note ?? ''),
      createdBy: session.sub,
    })
    console.log(`[ops] ${session.sub} 上传 ${id} v${v.version}（${parsed.stats.nodeCount} 节点 / ${parsed.stats.paramCount} 个可调参数）`)
    json(res, 200, { version: { ...v, api_json: undefined }, parsed })
  }

  /** 取某版本的解析结果 + 当前 manifest，供勾选界面渲染。 */
  async function getVersion(_req, res, _session, id, versionId) {
    const wf = getStore().getWorkflow(id)
    if (!wf) return json(res, 404, { error: 'not-found' })
    const v = getStore().getVersion(versionId)
    if (!v || v.workflow_id !== id) return json(res, 404, { error: 'not-found' })
    let parsed = null
    let parseError = null
    try { parsed = parseWorkflow(v.api_json) } catch (error) { parseError = error.message }
    const manifest = JSON.parse(v.manifest)
    // 按**物理槽位**合并，不按语义键——运营可能把 key 改过名，改完还得能认出
    // 这是同一行。槽位在版本内是恒定的（版本不可变），所以它是可靠的锚点。
    const chosen = new Map(manifest.params.map((p) => [`${p.nodeId}.${p.fieldName}`, p]))
    for (const p of parsed?.params ?? []) {
      const hit = chosen.get(p.slot)
      p.exposed = Boolean(hit)
      if (hit) Object.assign(p, { key: hit.key, label: hit.label, hint: hit.hint, min: hit.min, max: hit.max, step: hit.step })
    }
    const presets = getStore().listPresets(id).map((p) => ({
      ...p,
      values: JSON.parse(p.values_json),
      fit: checkPresetFit(manifest, JSON.parse(p.values_json)),
    }))
    let portCandidates = null
    try { portCandidates = inferPorts(v.api_json) } catch { /* 解析已经失败过了，这里不重复报 */ }
    json(res, 200, {
      version: { ...v, api_json: undefined }, manifest, parsed, parseError, presets,
      portCandidates,
      // 端口契约由 kind 决定，前端据此出「必答题」而不是自由勾选
      kind: wf.kind, kindLabel: kindLabel(wf.kind),
      requiredInputs: requiredInputs(wf.kind), outputType: outputType(wf.kind),
      skeleton: portSkeleton(wf.kind),
    })
  }

  /** 保存勾选结果。manifest 可改，工作流内容不可改——要改内容就发新版本。 */
  async function saveManifest(req, res, session, id, versionId) {
    const body = await readJson(req)
    const v = getStore().getVersion(versionId)
    if (!v || v.workflow_id !== id) return json(res, 404, { error: 'not-found' })
    try {
      const manifest = buildManifest(body.params ?? [], body.ports)
      const saved = getStore().setManifest(versionId, manifest)
      console.log(`[ops] ${session.sub} 保存 ${id} v${v.version}：${manifest.params.length} 个参数、`
        + `${manifest.ports.inputs.length} 入口 / ${manifest.ports.outputs.length} 出口`)
      json(res, 200, { version: { ...saved, api_json: undefined }, manifest })
    } catch (error) {
      json(res, 400, { error: 'invalid', message: error.message })
    }
  }

  async function setStatus(req, res, session, id, versionId) {
    const body = await readJson(req)
    const v = getStore().getVersion(versionId)
    if (!v || v.workflow_id !== id) return json(res, 404, { error: 'not-found' })
    try {
      const saved = getStore().setStatus(versionId, String(body.status ?? ''))
      console.log(`[ops] ${session.sub} 把 ${id} v${v.version} 置为 ${saved.status}`)
      json(res, 200, { version: { ...saved, api_json: undefined } })
    } catch (error) {
      json(res, 400, { error: 'invalid', message: error.message })
    }
  }

  /**
   * 试跑。
   *
   * 跑完**不落库**——试跑是「运营看一眼行不行」，不是产物。存下来只会让库里
   * 堆一堆没人再看的图，还得配一套清理。
   *
   * 走的是跟渲染路径同一个 toNodeInfoList()，保证「运营试出来的效果」和「用户
   * 跑出来的效果」是同一条路。两条路一旦分叉，试跑就没有意义了。
   */
  async function testRun(req, res, session, id, versionId) {
    const body = await readJson(req)
    const v = getStore().getVersion(versionId)
    if (!v || v.workflow_id !== id) return json(res, 404, { error: 'not-found' })
    if (!rh.configured) {
      return json(res, 503, {
        error: 'no-backend',
        message: '没配 MENGXU_RUNNINGHUB_API_KEY，试跑用不了。工作流管理不受影响。',
      })
    }
    const manifest = JSON.parse(v.manifest)
    // 预设打底，页面上临时改的值覆盖它——这样「拿这个预设试一下、顺手动一个
    // 参数」是一步操作，而不是先存预设再试跑。
    let values = { ...(body.values ?? {}) }
    if (body.presetId) {
      const preset = getStore().listPresets(id).find((p) => p.id === body.presetId)
      if (preset) values = { ...JSON.parse(preset.values_json), ...values }
    }
    const nodeInfoList = toNodeInfoList(manifest, values)
    const started = Date.now()
    try {
      const out = await rh.run(
        { workflowJson: v.api_json, nodeInfoList, retainSeconds: 60 },
        { timeoutMs: 180_000 },
      )
      console.log(`[ops] ${session.sub} 试跑 ${id} v${v.version} 成功，用时 ${Math.round((Date.now() - started) / 1000)}s`)
      json(res, 200, { ok: true, elapsedMs: Date.now() - started, nodeInfoList, ...out })
    } catch (error) {
      if (error instanceof RunningHubError) {
        console.warn(`[ops] ${session.sub} 试跑 ${id} v${v.version} 失败（${error.stage}）：${error.message}`)
        return json(res, 200, { ok: false, elapsedMs: Date.now() - started, nodeInfoList, stage: error.stage, message: error.message })
      }
      throw error
    }
  }

// ── 预设 ──────────────────────────────────────────────────────────────

  /**
   * 存一组调好的参数。这是用户端唯一会看到的东西——用户选「都市漫剧」，
   * 背后就是这一行。
   */
  async function savePreset(req, res, session, id) {
    const body = await readJson(req)
    if (!getStore().getWorkflow(id)) return json(res, 404, { error: 'not-found' })
    try {
      const preset = getStore().upsertPreset({
        workflowId: id,
        name: String(body.name ?? ''),
        values: body.values ?? {},
        isDefault: Boolean(body.isDefault),
      })
      console.log(`[ops] ${session.sub} 保存预设「${preset.name}」（${Object.keys(body.values ?? {}).length} 个参数）`)
      json(res, 200, { preset: { ...preset, values: JSON.parse(preset.values_json) } })
    } catch (error) {
      json(res, 400, { error: 'invalid', message: error.message })
    }
  }

  async function deletePreset(req, res, session, id) {
    const body = await readJson(req)
    const hit = getStore().listPresets(id).find((p) => p.id === body.presetId)
    if (!hit) return json(res, 404, { error: 'not-found' })
    getStore().deletePreset(hit.id)
    console.warn(`[ops] ${session.sub} 删除预设「${hit.name}」`)
    json(res, 200, { ok: true })
  }

  /**
   * 路由表。键是 `METHOD 路径模式`，`:id` / `:vid` 是支持的占位。
   * 用 Map 而不是普通对象——路径完全由请求方控制，对象查表会把 `__proto__`
   * 这种键当成命中。
   */
  const ROUTES = new Map([
    ['GET /ops/api/workflows', listWorkflows],
    ['POST /ops/api/workflows', createWorkflow],
    ['GET /ops/api/workflows/:id', getWorkflow],
    ['POST /ops/api/workflows/:id/rename', renameWorkflow],
    ['POST /ops/api/workflows/:id/delete', deleteWorkflow],
    ['POST /ops/api/workflows/:id/versions', addVersion],
    ['GET /ops/api/workflows/:id/versions/:vid', getVersion],
    ['POST /ops/api/workflows/:id/versions/:vid/manifest', saveManifest],
    ['POST /ops/api/workflows/:id/versions/:vid/status', setStatus],
    ['POST /ops/api/workflows/:id/versions/:vid/test', testRun],
    ['POST /ops/api/workflows/:id/presets', savePreset],
    ['POST /ops/api/workflows/:id/presets/delete', deletePreset],
  ])

  /**
   * 把具体路径归一成路由表里的模式，返回 [handler, id, vid]。
   *
   *   /ops/api/workflows/W                      → :id
   *   /ops/api/workflows/W/rename               → :id/rename
   *   /ops/api/workflows/W/versions             → :id/versions
   *   /ops/api/workflows/W/versions/V           → :id/versions/:vid
   *   /ops/api/workflows/W/versions/V/test      → :id/versions/:vid/test
   */
  function match(method, path) {
    const direct = ROUTES.get(`${method} ${path}`)
    if (direct) return [direct, null, null]
    const segs = path.split('/')
    // /ops/api/workflows/:id[/…] → 至少 5 段（首段是空串）
    if (segs.length < 5 || segs[1] !== 'ops' || segs[2] !== 'api' || segs[3] !== 'workflows') return [null, null, null]
    const id = segs[4]
    if (!id) return [null, null, null]

    const rest = segs.slice(5)
    let vid = null
    if (rest[0] === 'versions' && rest[1]) {
      vid = rest[1]
      rest[1] = ':vid'
    }
    const tail = rest.join('/')
    const pattern = tail ? `${method} /ops/api/workflows/:id/${tail}` : `${method} /ops/api/workflows/:id`
    return [ROUTES.get(pattern) ?? null, id, vid]
  }

  // ── 入口 ──────────────────────────────────────────────────────────────

  /**
   * @returns {Promise<boolean>} true = 已接管这个请求；false = 交回给 server.mjs。
   */
  async function handle(req, res, url, session) {
    const path = url.pathname
    if (path !== '/ops' && !path.startsWith('/ops/')) return false

    // 没登录的**不接管**，交回去发登录页。跟 /admin 同一条理由：运营从书签
    // 打开 /ops 该看到「先登录」，不是「没这个页面」。
    if (!session) return false

    if (!isAdmin(session)) { notFound(res); return true }

    if (path === '/ops') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(PAGE_HTML)
      return true
    }

    const [handler, id, vid] = match(req.method, path)
    if (!handler) { notFound(res); return true }

    try {
      await handler(req, res, session, id, vid)
    } catch (error) {
      const status = error.status ?? 500
      if (status >= 500) console.error(`[ops] ${req.method} ${path} 失败：${error.message}`)
      json(res, status, { error: status >= 500 ? 'internal' : 'bad-request', message: error.message })
    }
    return true
  }

  return { handle, getStore }
}

// ── 页面 ────────────────────────────────────────────────────────────────
// 三段式：workflow 列表 → 版本列表与上传 → 参数勾选、试跑、发布。
// 刻意不引任何外部资源——这个页面跑在网关进程里，CSP 和离线部署都不该因为
// 它出问题。样式和逻辑都尽量短：这是内部工具，不是产品界面。

const PAGE_HTML = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>梦序 · 运营端</title>
<style>
  :root { color-scheme: light dark;
    --bg:#f6f7f8; --card:#fff; --sunk:#eff1f3; --ink:#1b1f26; --soft:#59616d;
    --faint:#8a929e; --line:#dee2e7; --accent:#24645f; --warn:#9e5217; --bad:#8c3a3a; }
  @media (prefers-color-scheme: dark) { :root {
    --bg:#11141a; --card:#191d24; --sunk:#20252d; --ink:#e7eaef; --soft:#9aa3af;
    --faint:#6e7784; --line:#282e38; --accent:#6bc2bb; --warn:#dfa269; --bad:#d98a8a; } }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink);
    font:14px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",system-ui,sans-serif; }
  .wrap { max-width:1080px; margin:0 auto; padding:32px 20px 80px; }
  h1 { font-size:22px; margin:0 0 2px; }
  h2 { font-size:15px; margin:26px 0 10px; display:flex; gap:8px; align-items:baseline; }
  h2 small { color:var(--faint); font-weight:400; font-size:12px; }
  .sub { color:var(--soft); font-size:13px; margin:0 0 22px; }
  .bar { display:flex; gap:8px; align-items:center; margin-bottom:12px; flex-wrap:wrap; }
  select,input,button,textarea { font:inherit; padding:6px 10px; border:1px solid var(--line);
    border-radius:6px; background:var(--card); color:var(--ink); }
  textarea { width:100%; min-height:120px; font-family:ui-monospace,Menlo,monospace; font-size:12px; }
  button { cursor:pointer; border-color:var(--accent); color:var(--accent); font-weight:600; }
  button:hover:not(:disabled) { background:var(--accent); color:var(--card); }
  button:disabled { opacity:.45; cursor:default; }
  button.ghost { border-color:var(--line); color:var(--soft); font-weight:400; }
  table { width:100%; border-collapse:collapse; background:var(--card);
    border:1px solid var(--line); border-radius:8px; overflow:hidden; }
  th { text-align:left; font-size:11px; letter-spacing:.06em; text-transform:uppercase;
    color:var(--faint); padding:8px 12px; border-bottom:1px solid var(--line); font-weight:600; }
  td { padding:9px 12px; border-bottom:1px solid var(--line); color:var(--soft); vertical-align:middle; }
  tr:last-child td { border-bottom:none; }
  tr.sel td { background:var(--sunk); }
  td.k { color:var(--ink); font-weight:600; }
  tbody tr[data-pick] { cursor:pointer; }
  .pill { font-size:11px; padding:1px 7px; border-radius:20px; border:1px solid var(--line); color:var(--faint); }
  .pill.on { color:var(--accent); border-color:var(--accent); }
  .pill.warn { color:var(--warn); border-color:var(--warn); }
  .msg { font-size:13px; margin:8px 0; }
  .msg.err { color:var(--bad); }
  .msg.ok { color:var(--accent); }
  .hint { color:var(--faint); font-size:12px; }
  .mini { width:74px; }
  .mid { width:130px; }
  .empty { padding:28px 12px; text-align:center; color:var(--faint); font-size:13px;
    background:var(--card); border:1px solid var(--line); border-radius:8px; }
  .res { background:var(--sunk); border-radius:8px; padding:12px; margin-top:10px;
    font-family:ui-monospace,Menlo,monospace; font-size:12px; white-space:pre-wrap;
    word-break:break-all; max-height:240px; overflow:auto; }
  .res img { max-width:260px; border-radius:6px; display:block; margin-top:8px; }
  section[hidden] { display:none; }
</style></head><body>
<div class="wrap">
  <h1>运营端</h1>
  <p class="sub">workflow 与参数配置，全站共用。改这里会影响所有用户的出图。</p>

  <div class="bar">
    <select id="kind"></select>
    <input id="name" placeholder="workflow 名称，例如「漫剧首帧 v1」" size="28">
    <button id="add">新建</button>
    <span id="m0" class="msg err"></span>
  </div>
  <table><thead><tr><th>名称</th><th>用途</th><th>版本</th><th>已发布</th></tr></thead>
    <tbody id="rows"></tbody></table>
  <div id="empty" class="empty" hidden>还没有 workflow。先建一个，再往里传 API 格式的 JSON。</div>

  <section id="wfPane" hidden>
    <h2>版本 <small id="wfName"></small></h2>
    <table><thead><tr><th>版本</th><th>状态</th><th>参数</th><th>上传者</th><th>备注</th></tr></thead>
      <tbody id="vrows"></tbody></table>
    <div class="bar" style="margin-top:12px">
      <input type="file" id="file" accept=".json,application/json">
      <input id="vnote" placeholder="备注（可选）" size="24">
      <button id="upload">上传新版本</button>
    </div>
    <textarea id="paste" placeholder="或者直接把 API 格式的工作流 JSON 粘在这里"></textarea>
    <div id="m1" class="msg err"></div>
  </section>

  <section id="vPane" hidden>
    <h2>参数面板 <small id="vName"></small></h2>
    <p class="hint">勾上的才会出现在用户端。只暴露运营真正要调的那几个——给三十个滑块等于没给。</p>
    <table><thead><tr>
      <th style="width:38px">露出</th><th>节点</th><th>字段</th><th>参数键</th><th>显示名</th>
      <th>下限</th><th>上限</th><th>当前值</th>
    </tr></thead><tbody id="prows"></tbody></table>
    <h2>端口 <small id="kindNote"></small></h2>
    <p class="hint">口的<b>数量和类型由用途决定</b>，你不用选——只要指出这份工作流里
      哪个节点的哪个字段承载它。填不错，也就配不错。</p>
    <table><thead><tr>
      <th>口</th><th>类型</th><th>接哪个节点字段</th>
    </tr></thead><tbody id="orows"></tbody></table>

    <div class="bar" style="margin-top:12px">
      <button id="saveM">保存参数与端口</button>
      <button id="test" class="ghost">试跑一次</button>
      <button id="validate" class="ghost">标记校验通过</button>
      <button id="publish" class="ghost">发布</button>
      <span id="m2" class="msg"></span>
    </div>
    <div id="out" class="res" hidden></div>

    <h2>预设 <small>用户端只看得到这些名字，看不到任何数值</small></h2>
    <p class="hint">把调好的一组值存成一个名字。用户选「都市漫剧」，背后就是这一行。
      预设按<b>参数键</b>存值，所以换一版工作流只要键名不变，预设照样能用。</p>
    <table><thead><tr><th>名称</th><th>参数</th><th>默认</th><th>兼容</th><th></th></tr></thead>
      <tbody id="srows"></tbody></table>
    <div class="bar" style="margin-top:12px">
      <input id="pname" placeholder="预设名，例如「都市漫剧」" size="22">
      <label class="hint"><input type="checkbox" id="pdef"> 设为默认</label>
      <button id="savep">把当前值存成预设</button>
      <span id="m3" class="msg"></span>
    </div>
  </section>
</div>
<script>
const $ = (id) => document.getElementById(id)
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]))
let KINDS = [], WF = null, VER = null, PARAMS = [], PORTS = { inputs: [], outputs: [] }, CAND = { inputs: [], outputs: [] }

async function api(path, opts) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts })
  const b = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(b.message ? b.message + (b.hint ? ' —— ' + b.hint : '') : 'HTTP ' + r.status)
  return b
}
const post = (p, body) => api(p, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body ?? {}) })
function say(el, text, ok) { const n = $(el); n.textContent = text; n.className = 'msg ' + (ok ? 'ok' : 'err') }

// ── workflow 列表 ──
async function loadList() {
  const { kinds, workflows } = await api('/ops/api/workflows')
  KINDS = kinds
  if (!$('kind').options.length) for (const k of kinds) $('kind').add(new Option(k.label, k.kind))
  $('rows').innerHTML = workflows.map((w) => \`<tr data-pick="\${w.id}" class="\${WF?.id===w.id?'sel':''}">
    <td class="k">\${esc(w.name)}</td>
    <td>\${esc(kinds.find((k) => k.kind === w.kind)?.label ?? w.kind)}</td>
    <td>\${w.version_count}</td>
    <td>\${w.published_version ? '<span class="pill on">v'+w.published_version+'</span>' : '<span class="pill">未发布</span>'}</td>
  </tr>\`).join('')
  $('empty').hidden = workflows.length > 0
  for (const tr of $('rows').querySelectorAll('[data-pick]')) tr.onclick = () => openWorkflow(tr.dataset.pick)
}

$('add').onclick = async () => {
  say('m0', '')
  try { await post('/ops/api/workflows', { kind: $('kind').value, name: $('name').value }); $('name').value = ''; await loadList() }
  catch (e) { say('m0', e.message) }
}

// ── 版本列表 ──
async function openWorkflow(id) {
  const d = await api('/ops/api/workflows/' + id)
  WF = d.workflow; VER = null
  $('wfPane').hidden = false; $('vPane').hidden = true
  $('wfName').textContent = WF.name
  $('vrows').innerHTML = d.versions.length ? d.versions.map((v) => \`<tr data-v="\${v.id}">
    <td class="k">v\${v.version}</td>
    <td><span class="pill \${v.status==='published'?'on':v.status==='draft'?'warn':''}">\${v.status}</span></td>
    <td>\${(JSON.parse(v.manifest).params||[]).length}</td>
    <td>\${esc(v.created_by||'—')}</td><td>\${esc(v.note||'')}</td>
  </tr>\`).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--faint)">还没有版本，传一份 JSON 上来</td></tr>'
  for (const tr of $('vrows').querySelectorAll('[data-v]')) tr.onclick = () => openVersion(tr.dataset.v)
  await loadList()
}

$('upload').onclick = async () => {
  say('m1', '')
  try {
    const f = $('file').files[0]
    const raw = f ? await f.text() : $('paste').value.trim()
    if (!raw) throw new Error('先选个文件，或者把 JSON 粘进来')
    const d = await post('/ops/api/workflows/' + WF.id + '/versions', { apiJson: raw, note: $('vnote').value })
    $('paste').value = ''; $('file').value = ''; $('vnote').value = ''
    say('m1', \`v\${d.version.version} 上传成功：\${d.parsed.stats.nodeCount} 个节点，解析出 \${d.parsed.stats.paramCount} 个可调参数\`, true)
    await openWorkflow(WF.id)
    await openVersion(d.version.id)
  } catch (e) { say('m1', e.message) }
}

// ── 参数勾选 ──
async function openVersion(vid) {
  const d = await api('/ops/api/workflows/' + WF.id + '/versions/' + vid)
  VER = d.version
  $('vPane').hidden = false
  $('vName').textContent = WF.name + ' · v' + VER.version + ' · ' + VER.status
  if (d.parseError) { say('m2', '解析失败：' + d.parseError); PARAMS = []; $('prows').innerHTML = ''; return }
  PARAMS = d.parsed.params
  CAND = d.portCandidates ?? { inputs: [], outputs: [] }
  // 骨架来自 kind（口名和类型定死），已存的值填回去。运营只需要选节点字段。
  const on = d.manifest.ports ?? { inputs: [], outputs: [] }
  const fill = (skel, saved) => skel.map((p) => ({ ...p, ...(saved.find((x) => x.name === p.name) ?? {}) }))
  PORTS = {
    outputs: fill(d.skeleton.outputs, on.outputs),
    inputs: fill(d.skeleton.inputs, on.inputs),
  }
  $('kindNote').textContent = d.kindLabel + '：'
    + (d.requiredInputs.length ? '需要 ' + d.requiredInputs.map((i) => i.label).join(' + ') : '不需要输入')
    + '，产出 ' + d.outputType
  renderParams()
  renderPorts()
  renderPresets(d.presets ?? [])
  say('m2', '')
}

function renderParams() {
  $('prows').innerHTML = PARAMS.map((p, i) => \`<tr>
    <td><input type="checkbox" data-i="\${i}" data-f="exposed" \${p.exposed?'checked':''}></td>
    <td class="hint">\${esc(p.nodeTitle)} <span class="pill">#\${p.nodeId}</span></td>
    <td class="hint">\${esc(p.fieldName)} · \${p.type}</td>
    <td><input class="mini" style="width:96px" data-i="\${i}" data-f="key" value="\${esc(p.key)}"></td>
    <td><input class="mid" data-i="\${i}" data-f="label" value="\${esc(p.label)}"></td>
    <td><input class="mini" data-i="\${i}" data-f="min" value="\${p.min ?? ''}"></td>
    <td><input class="mini" data-i="\${i}" data-f="max" value="\${p.max ?? ''}"></td>
    <td><input class="mid" data-i="\${i}" data-f="_v" value="\${esc(String(p._v ?? p.current).slice(0,60))}"></td>
  </tr>\`).join('')
  for (const el of $('prows').querySelectorAll('[data-i]')) {
    el.onchange = () => {
      const p = PARAMS[+el.dataset.i], f = el.dataset.f
      p[f] = f === 'exposed' ? el.checked : (f === 'min' || f === 'max' ? (el.value === '' ? undefined : Number(el.value)) : el.value)
    }
  }
}

// ── 端口 ──
// 候选来自 inferPorts()，已启用的从 manifest.ports 合并回来。用 节点+字段/槽位
// 做匹配键，跟参数表用 slot 匹配是同一个道理：口名可以被运营改，位置不会变。
function renderPorts() {
  const rows = [
    ...PORTS.outputs.map((p) => ({ side: 'outputs', ...p })),
    ...PORTS.inputs.map((p) => ({ side: 'inputs', ...p })),
  ]
  // 出口选的是「哪个节点」，入口选的是「哪个节点的哪个字段」——候选来自
  // inferPorts()，所以下拉里只会出现真实存在的位置，填不出不存在的东西。
  const optFor = (r) => {
    if (r.side === 'outputs') {
      return (CAND.outputs ?? []).map((c) =>
        \`<option value="\${c.nodeId}|\${c.slot ?? 0}" \${String(c.nodeId)===String(r.nodeId)?'selected':''}>#\${c.nodeId} \${esc(c.via||'')}</option>\`).join('')
    }
    return '<option value="">（未指定）</option>' + (CAND.inputs ?? []).map((c) =>
      \`<option value="\${c.nodeId}|\${c.fieldName}" \${String(c.nodeId)===String(r.nodeId)&&c.fieldName===r.fieldName?'selected':''}>#\${c.nodeId} \${esc(c.ofClass||'')} · \${esc(c.fieldName)}</option>\`).join('')
  }
  $('orows').innerHTML = rows.map((r, i) => \`<tr>
    <td class="k">\${r.side==='outputs' ? '产出 →' : '← '+esc(r.label||r.name)}</td>
    <td><span class="pill \${r.nodeId?'on':'warn'}">\${r.type}</span></td>
    <td><select data-o="\${i}" style="min-width:260px">\${optFor(r)}</select></td>
  </tr>\`).join('')
  for (const el of $('orows').querySelectorAll('[data-o]')) {
    el.onchange = () => {
      const r = rows[+el.dataset.o]
      const list = r.side === 'outputs' ? PORTS.outputs : PORTS.inputs
      const target = list.find((x) => x.name === r.name)
      const [nodeId, rest] = el.value.split('|')
      if (!nodeId) { target.nodeId = ''; target.fieldName = ''; renderPorts(); return }
      target.nodeId = nodeId
      if (r.side === 'outputs') target.slot = Number(rest ?? 0)
      else target.fieldName = rest ?? ''
      renderPorts()
    }
  }
}

// ── 预设 ──
function renderPresets(presets) {
  $('srows').innerHTML = presets.length ? presets.map((p) => \`<tr>
    <td class="k" data-load="\${p.id}" style="cursor:pointer">\${esc(p.name)}</td>
    <td class="hint">\${Object.keys(p.values).length} 项</td>
    <td>\${p.is_default ? '<span class="pill on">默认</span>' : ''}</td>
    <td>\${p.fit.extra.length ? '<span class="pill warn">有 '+p.fit.extra.length+' 个键对不上</span>' : '<span class="pill on">OK</span>'}</td>
    <td><button class="ghost" data-del="\${p.id}">删</button></td>
  </tr>\`).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--faint)">还没有预设。调好参数后存一个。</td></tr>'
  for (const el of $('srows').querySelectorAll('[data-load]')) el.onclick = () => {
    const p = presets.find((x) => x.id === el.dataset.load)
    // 把预设的值填回参数表的「当前值」，并自动勾上这些参数
    for (const row of PARAMS) if (p.values[row.key] !== undefined) { row._v = p.values[row.key]; row.exposed = true }
    renderParams()
    say('m3', \`已载入「\${p.name}」，点「试跑一次」看效果\`, true)
  }
  for (const el of $('srows').querySelectorAll('[data-del]')) el.onclick = async (e) => {
    e.stopPropagation()
    if (!confirm('删掉这个预设？用户端选过它的地方会退回默认。')) return
    await post(\`/ops/api/workflows/\${WF.id}/presets/delete\`, { presetId: el.dataset.del })
    await openVersion(VER.id)
  }
}

$('savep').onclick = async () => {
  say('m3', '')
  try {
    const values = {}
    for (const p of PARAMS) if (p.exposed) values[p.key] = p._v ?? p.current
    const d = await post(\`/ops/api/workflows/\${WF.id}/presets\`, {
      name: $('pname').value, values, isDefault: $('pdef').checked,
    })
    $('pname').value = ''; $('pdef').checked = false
    say('m3', \`已存「\${d.preset.name}」\`, true)
    await openVersion(VER.id)
  } catch (e) { say('m3', e.message) }
}

$('saveM').onclick = async () => {
  try {
    const ports = {
      outputs: PORTS.outputs.filter((p) => p.nodeId),
      inputs: PORTS.inputs.filter((p) => p.nodeId && p.fieldName),
    }
    const d = await post(\`/ops/api/workflows/\${WF.id}/versions/\${VER.id}/manifest\`, { params: PARAMS, ports })
    say('m2', \`已保存：\${d.manifest.params.length} 个参数、\${d.manifest.ports.outputs.length} 出口 / \${d.manifest.ports.inputs.length} 入口\`, true)
    await openWorkflow(WF.id) }
  catch (e) { say('m2', e.message) }
}

// 试跑用「当前值」那一列作为入参——运营改了值就是拿改后的值去跑。
$('test').onclick = async () => {
  $('test').disabled = true; say('m2', '跑起来了，最长等 3 分钟…', true); $('out').hidden = true
  try {
    const values = {}
    for (const p of PARAMS) if (p.exposed) values[p.key] = p._v ?? p.current
    const d = await post(\`/ops/api/workflows/\${WF.id}/versions/\${VER.id}/test\`, { values })
    $('out').hidden = false
    $('out').innerHTML = esc(JSON.stringify(d.ok ? d.outputs : { stage: d.stage, message: d.message }, null, 2))
    const urls = JSON.stringify(d.outputs ?? '').match(/https?:\\/\\/[^"\\\\]+\\.(?:png|jpg|jpeg|webp)/gi) ?? []
    for (const u of urls.slice(0, 4)) $('out').innerHTML += \`<img src="\${esc(u)}">\`
    say('m2', d.ok ? \`成功，用时 \${Math.round(d.elapsedMs/1000)}s\` : '失败：' + d.message, d.ok)
  } catch (e) { say('m2', e.message) } finally { $('test').disabled = false }
}

const setStatus = (s) => async () => {
  try { await post(\`/ops/api/workflows/\${WF.id}/versions/\${VER.id}/status\`, { status: s })
    say('m2', '状态已改为 ' + s, true); await openWorkflow(WF.id); await openVersion(VER.id) }
  catch (e) { say('m2', e.message) }
}
$('validate').onclick = setStatus('validated')
$('publish').onclick = setStatus('published')

loadList().catch((e) => say('m0', e.message))
</script>
</body></html>`
