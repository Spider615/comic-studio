/**
 * RunningHub 客户端 —— 运营端试跑用的那一条最小路径。
 *
 * ── 为什么试跑要走网关而不是让浏览器直连 ──────────────────────────────
 * 因为 apiKey 在网关这边。跟方舟/DeepSeek 的密钥同一条规矩：运营方的 key
 * 不下发给任何一个前端，也不进任何一个用户的 $DSH_HOME。浏览器只发「用这
 * 个版本、这组参数跑一次」，网关替它去调。
 *
 * ── 契约要点（来自官方文档，2026-08 核对）────────────────────────────
 * · 发起：POST /task/openapi/create
 *     必填 apiKey；workflowId 与 workflow 二选一，**给了 workflow 就忽略
 *     workflowId** —— 所以资产库里那份 api_json 可以直接发过去，不需要先
 *     在对方平台上建一个工作流。这条决定了工作流的真相源在我们这边。
 * · 覆参：nodeInfoList = [{ nodeId, fieldName, fieldValue }]，fieldValue 一律字符串。
 * · **seed 会被强制重置**：文档原话是「API 调用会强制重置 seed，若需保留需在
 *   nodeInfoList 中指定」。所以想复现就必须每次显式传 seed，不能指望工作流里
 *   存的那个值。这正是 shotRetry 里 `seed: null` 那个坑的同一形态。
 * · 传图：POST /task/openapi/upload（multipart：apiKey / fileType / file）。
 *   回 { fileName: "api/<sha256>.png", fileType }。**内容寻址**——见 remoteFileName()。
 * · 查询：POST /task/openapi/status 拿状态，POST /task/openapi/outputs 拿结果。
 * · 响应统一是 { code, msg, data }，**code === 0 才是成功**——HTTP 200 不代表
 *   业务成功，这是国内 API 的通行形态，只看 res.ok 会把失败当成功。
 *
 * ── 一条硬规矩：这一层只负责调用，不写库 ──────────────────────────────
 * 试跑的结果不落资产库。试跑是「运营看一眼行不行」，不是产物。存下来只会
 * 让库里堆一堆没人再看的图，还得配一套清理。
 */

import { createHash } from 'node:crypto'

/** 试跑的总时限。一张图正常十几秒，排队久一点也够；超了就当它没戏。 */
const DEFAULT_TIMEOUT_MS = 180_000
/** 轮询间隔。对方是排队制，打太勤没意义还容易触发限流。 */
const POLL_INTERVAL_MS = 3000

/**
 * 上传的 fileName 是**内容寻址**的：`api/<文件字节的 sha256>.<后缀>`。
 *
 * 2026-08-30 拿真 key 实测得出，不是文档里写的：
 *   同样的字节、换一个文件名上传两次 → 拿回**完全相同**的 fileName；
 *   而且那串十六进制就是本地 `sha256(bytes)` 的逐字符相等。
 *
 * 这条性质值一整块设计：
 *   · **去重是免费的**。一张定妆图被十几个分镜引用，传一次和传十次在对方那边
 *     是同一个文件，不会堆垃圾，也不会因为传重了而串图。
 *   · 缓存表（「这张图在对方那边叫什么」）从**正确性必需**降级成**性能优化**：
 *     缓存丢了大不了多传一次，拿回来的还是同一个名字，引用它的工作流不受影响。
 *   · 反过来，**不能**靠本地算出名字就跳过上传。对方的文件保留期未知——名字算得
 *     出来不代表文件还在，而那种失败的表现是「工作流跑起来了但 LoadImage 找不到
 *     文件」，比多传一次贵得多。所以这个函数只用来当**缓存键**，不用来省调用。
 *
 * @returns {string} 预期的 fileName，可直接当缓存键
 */
export function remoteFileName(bytes, fileName = 'upload.png') {
  const ext = /\.([a-z0-9]+)$/i.exec(String(fileName))?.[1]?.toLowerCase() ?? 'png'
  return `api/${createHash('sha256').update(bytes).digest('hex')}.${ext}`
}

export class RunningHubError extends Error {
  constructor(message, { code, stage } = {}) {
    super(message)
    this.name = 'RunningHubError'
    this.code = code
    this.stage = stage
  }
}

export function createRunningHub({ apiKey, baseUrl, fetchImpl = globalThis.fetch }) {
  const base = String(baseUrl ?? 'https://www.runninghub.cn').replace(/\/+$/, '')

  if (!apiKey) {
    // 不在这里抛——没配 key 的部署照样该能开 /ops 管工作流，只是试跑按钮点不动。
    // 把失败推迟到真正调用的那一刻，错误信息才说得清是缺什么。
  }

  async function call(path, body, stage) {
    if (!apiKey) {
      throw new RunningHubError('没有配 RunningHub 的 apiKey（MENGXU_RUNNINGHUB_API_KEY），试跑用不了', { stage })
    }
    let res
    try {
      res = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', host: new URL(base).host },
        body: JSON.stringify({ apiKey, ...body }),
      })
    } catch (error) {
      throw new RunningHubError(`连不上 RunningHub：${error.message}`, { stage })
    }
    const text = await res.text()
    let json
    try { json = JSON.parse(text) } catch {
      throw new RunningHubError(`RunningHub 回了非 JSON（HTTP ${res.status}）：${text.slice(0, 200)}`, { stage })
    }
    // HTTP 200 不代表业务成功。
    if (json.code !== 0) {
      throw new RunningHubError(`RunningHub 拒绝了请求：${json.msg ?? '未知错误'}`, { code: json.code, stage })
    }
    return json.data
  }

  /**
   * 发起一次任务。
   * @param {{workflowJson?: string, workflowId?: string, nodeInfoList?: Array,
   *          instanceType?: string, retainSeconds?: number, webhookUrl?: string}} input
   */
  async function createTask({ workflowJson, workflowId, nodeInfoList, instanceType, retainSeconds, webhookUrl }) {
    if (!workflowJson && !workflowId) {
      throw new RunningHubError('workflowJson 和 workflowId 至少要给一个', { stage: 'create' })
    }
    const body = { addMetadata: false }
    // 给了完整 JSON 就用它——对方会忽略 workflowId，这里也就不再传，免得
    // 日志里看起来像是同时指定了两个来源。
    if (workflowJson) body.workflow = workflowJson
    else body.workflowId = String(workflowId)
    if (nodeInfoList?.length) body.nodeInfoList = nodeInfoList
    if (instanceType) body.instanceType = instanceType
    if (retainSeconds) body.retainSeconds = retainSeconds
    if (webhookUrl) body.webhookUrl = webhookUrl
    return call('/task/openapi/create', body, 'create')
  }

  const status = (taskId) => call('/task/openapi/status', { taskId: String(taskId) }, 'status')
  const outputs = (taskId) => call('/task/openapi/outputs', { taskId: String(taskId) }, 'outputs')
  const cancel = (taskId) => call('/task/openapi/cancel', { taskId: String(taskId) }, 'cancel')

  /**
   * 把一张图传到对方，换一个 fileName —— **短剧画布能不能成立的支点**。
   *
   * ── 为什么必须有这一步 ────────────────────────────────────────────────
   * 分镜图工作流要拿角色定妆图当参考图，而定妆图是**我们自己的产物**（上一步
   * 在对方那边生成、我们下载留存的）。工作流里那个 LoadImage 节点吃的是
   * **对方文件系统里的一个文件名**，不是 URL，也不是一坨 base64。所以中间必须
   * 有一次上传，把我们这边的字节变成对方认得的名字。
   *
   * 另一条路是让工作流用 LoadImageFromUrl 类的自定义节点、我们给一个公网可读的
   * 签名 URL。那条路有两个不受我们控制的前提：对方装了那个节点、以及对方的机器
   * 能解析并访问我们的域名。两个都不保证，所以它只能当副腿，主腿是这里。
   *
   * ── 为什么不走 call() ─────────────────────────────────────────────────
   * call() 发的是 JSON，而这个口子吃 multipart。共用一个函数就得在里面分叉，
   * 而分叉点两侧连 content-type 都不一样——那不是同一件事，只是碰巧都叫「发请求」。
   * 响应形状倒是一样的（{code,msg,data} 且 code===0 才算成功），所以那段判断照抄。
   *
   * @param {Uint8Array|Buffer} bytes 图片字节
   * @param {string} fileName 文件名，只用来给对方一个后缀判类型
   * @param {string} [fileType] 'image' | 'video' | 'audio'，默认按后缀猜
   * @returns {Promise<{fileName: string, fileType: string}>} fileName 就是 LoadImage 那一格要填的值
   */
  async function upload(bytes, fileName, fileType) {
    if (!apiKey) throw new RunningHubError('没有配 RunningHub 的 apiKey，传不了图', { stage: 'upload' })
    if (!bytes?.length) throw new RunningHubError('要上传的内容是空的', { stage: 'upload' })

    const name = String(fileName ?? 'upload.png')
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? 'png'
    const type = fileType ?? (
      ['mp4', 'webm', 'mov'].includes(ext) ? 'video'
        : ['mp3', 'wav', 'flac', 'm4a'].includes(ext) ? 'audio'
          : 'image'
    )
    const mime = type === 'video' ? `video/${ext === 'mov' ? 'quicktime' : ext}`
      : type === 'audio' ? `audio/${ext}`
        : `image/${ext === 'jpg' ? 'jpeg' : ext}`

    const form = new FormData()
    form.set('apiKey', apiKey)
    form.set('fileType', type)
    form.set('file', new Blob([bytes], { type: mime }), name)

    let res
    try {
      // 不设 content-type：fetch 要自己带 multipart 的 boundary，手写会把它顶掉。
      res = await fetchImpl(`${base}/task/openapi/upload`, {
        method: 'POST',
        headers: { host: new URL(base).host },
        body: form,
      })
    } catch (error) {
      throw new RunningHubError(`连不上 RunningHub：${error.message}`, { stage: 'upload' })
    }

    const text = await res.text()
    let json
    try { json = JSON.parse(text) } catch {
      throw new RunningHubError(`上传后回了非 JSON（HTTP ${res.status}）：${text.slice(0, 200)}`, { stage: 'upload' })
    }
    if (json.code !== 0) {
      throw new RunningHubError(`上传被拒：${json.msg ?? '未知错误'}`, { code: json.code, stage: 'upload' })
    }
    // data 在文档里是对象，但同类接口见过直接回字符串的，两种都接住——
    // 这里判错了的表现是「上传成功但 LoadImage 找不到文件」，最难查的一类。
    const d = json.data
    const got = typeof d === 'string' ? { fileName: d, fileType: type } : { fileName: d?.fileName ?? d?.file_name, fileType: d?.fileType ?? type }
    if (!got.fileName) {
      throw new RunningHubError(`上传成功但没拿到 fileName，对方回的是：${JSON.stringify(d).slice(0, 200)}`, { stage: 'upload' })
    }
    return got
  }

  /**
   * 发起 + 轮询到终态 + 取结果。运营端的「试跑」就是这一个调用。
   *
   * 只给试跑用。渲染路径不该这么写——那边应该用 webhookUrl 回调，把 worker
   * 从等待里解放出来（见流程图里 webhook 那一步）。
   */
  async function run(input, { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
    const created = await createTask(input)
    const taskId = created.taskId
    const deadline = Date.now() + timeoutMs
    let last = created.taskStatus ?? 'QUEUED'

    while (Date.now() < deadline) {
      if (signal?.aborted) {
        await cancel(taskId).catch(() => {})
        throw new RunningHubError('已取消', { stage: 'poll' })
      }
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS))
      // status 接口在部分实现里直接回一个状态字符串，兼容两种形态。
      const d = await status(taskId)
      last = typeof d === 'string' ? d : (d?.taskStatus ?? d?.status ?? last)
      if (last === 'SUCCESS') {
        return { taskId, status: last, outputs: await outputs(taskId) }
      }
      if (last === 'FAILED') {
        // 失败原因通常在 outputs 里，取不到也不要紧——别让取原因的失败盖掉真正的失败。
        const detail = await outputs(taskId).catch(() => null)
        throw new RunningHubError(
          `任务失败${detail ? `：${JSON.stringify(detail).slice(0, 300)}` : ''}`,
          { stage: 'poll' },
        )
      }
    }
    await cancel(taskId).catch(() => {})
    throw new RunningHubError(`等了 ${Math.round(timeoutMs / 1000)} 秒还没跑完（最后状态 ${last}），已取消`, { stage: 'poll' })
  }

  return { createTask, status, outputs, cancel, run, upload, configured: Boolean(apiKey) }
}
