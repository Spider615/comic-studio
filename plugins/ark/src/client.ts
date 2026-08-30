/**
 * 火山方舟（Ark）客户端：文生图 + 图生视频。
 *
 * 契约来源（重要，排查问题时先看这里）：
 * - 文生图 `POST /images/generations`：来自用户提供的 pipeline 文档里的完整 curl，权威。
 * - 视频任务 `POST /contents/generations/tasks` + 轮询：火山官方文档页抓不到正文，
 *   契约取自声明「与火山官方格式严格对齐」的兼容网关文档。**首次真实调用需验证**，
 *   若字段对不上，优先以真实响应为准并回来订正这里。
 */

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'

export interface ArkConfig {
  baseUrl: string
  apiKey: string
  timeoutMs: number
}

export class ArkError extends Error {
  constructor(readonly status: number, readonly endpoint: string, detail: string) {
    super(`Ark ${endpoint} 失败 (HTTP ${status}): ${detail}`)
    this.name = 'ArkError'
  }
}

/** 视频任务状态。succeeded 时才有 video_url。 */
export type VideoTaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | string

export interface VideoTask {
  id: string
  status: VideoTaskStatus
  /** 成功时的成片地址。⚠️ 带签名且 24h 过期、最多下载 100 次，必须尽早镜像 */
  videoUrl?: string
  error?: string
  /** 服务端回报的参数（注意 duration 是**请求值**，非实际时长） */
  requestedDuration?: number
  resolution?: string
  fps?: number
  /** 生成种子，可用于复现同一段结果 */
  seed?: number
  raw: unknown
}

/** content 数组条目的 role；首尾帧模式用 first_frame/last_frame。 */
export type ContentRole = 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video'

export interface VideoRequest {
  model: string
  prompt: string
  /** 首帧图 URL —— 首尾帧模式的起点 */
  firstFrameUrl?: string
  /** 尾帧图 URL —— 给了就是首尾帧插值，不给就是单图生视频 */
  lastFrameUrl?: string
  /** 参考图（另一种模式，与首尾帧互斥使用） */
  referenceImageUrls?: string[]
  ratio?: string
  duration?: number
  resolution?: string
  /** 让模型自己生成音轨——漫剧 pipeline 依赖这个，所以默认开 */
  generateAudio?: boolean
}

export class ArkClient {
  constructor(private readonly cfg: ArkConfig) {}

  private async request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(this.cfg.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout

    const res = await fetch(`${this.cfg.baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: combined,
    })

    const raw = await res.text()
    if (!res.ok) {
      // Ark 的错误体形如 {"error":{"code":...,"message":...}}
      let detail = raw.slice(0, 400)
      try {
        const p = JSON.parse(raw) as { error?: { message?: string; code?: string } }
        if (p.error?.message) detail = `${p.error.code ?? ''} ${p.error.message}`.trim()
      } catch { /* 非 JSON 错误体，用原文 */ }
      throw new ArkError(res.status, path, detail)
    }

    try {
      return JSON.parse(raw) as T
    } catch {
      throw new Error(`Ark ${path} 返回非 JSON: ${raw.slice(0, 200)}`)
    }
  }

  /**
   * 文生图。
   * 提示词必须是 UTF-8——JSON.stringify + fetch 默认就是 UTF-8，这里不需要额外处理，
   * 但如果换成 shell curl 拼接，中文提示词就得显式注意编码（pipeline 文档特别强调过）。
   */
  async generateImage(opts: {
    model: string
    prompt: string
    /**
     * 参考图 URL。传了就走 ImageToImage —— 这是压住角色一致性的唯一有效手段。
     *
     * 实测结论：只靠文字描述外貌（发型/发夹/泪痣/校服）**压不住**，
     * 跨分镜会变成"同一设定下的另一个人"；带上定妆图当参考才能保住同一张脸。
     * 单张传字符串、多张传数组，官方称最多 10 张。
     */
    referenceImageUrls?: string[]
    size?: string
    /** 仅支持它的模型（seedream 5.0+）才能传；不传就不发这个字段。 */
    outputFormat?: string
    watermark?: boolean
    signal?: AbortSignal
  }): Promise<string[]> {
    const refs = opts.referenceImageUrls ?? []
    const body: Record<string, unknown> = {
      model: opts.model,
      prompt: opts.prompt,
      size: opts.size ?? '2K',
      // ⚠️ 默认是**加水印**的，漏传这个字段成片右下角会有「AI生成」角标。
      watermark: opts.watermark ?? false,
    }
    // 只在调用方显式指定时才发。写死一个默认值会把模型锁死：
    // seedream 5.0 才有 output_format，4.0 只认 response_format，无条件带上
    // 整条请求直接被打回（HTTP 400 InvalidParameter: the parameter
    // `output_format` is not supported by the current model）——换代一次就踩一次。
    // 不传时方舟默认返回 url，正是下面要的；若哪个模型默认返 base64，
    // 下面那条兜底会把「该改哪个字段」直接说出来。
    if (opts.outputFormat) body.output_format = opts.outputFormat
    if (refs.length === 1) body.image = refs[0]
    else if (refs.length > 1) body.image = refs

    const r = await this.request<{ data?: { url?: string; b64_json?: string }[] }>(
      'POST', '/images/generations', body, opts.signal,
    )

    const urls = (r.data ?? []).map((d) => d.url).filter((u): u is string => Boolean(u))
    if (urls.length === 0) {
      const hasB64 = (r.data ?? []).some((d) => d.b64_json)
      throw new Error(hasB64
        ? 'Ark 返回的是 base64 图片而非 URL；请把 output_format/response_format 调整为返回 URL，或在此处补 base64 落盘逻辑。'
        : `Ark 未返回图片，原始响应：${JSON.stringify(r).slice(0, 300)}`)
    }
    return urls
  }

  /** 提交视频生成任务（异步，立即返回任务 id）。 */
  async submitVideoTask(req: VideoRequest, signal?: AbortSignal): Promise<string> {
    const content: unknown[] = [{ type: 'text', text: req.prompt }]

    const pushImage = (url: string, role: ContentRole) =>
      content.push({ type: 'image_url', image_url: { url }, role })

    if (req.firstFrameUrl) pushImage(req.firstFrameUrl, 'first_frame')
    if (req.lastFrameUrl) pushImage(req.lastFrameUrl, 'last_frame')
    for (const u of req.referenceImageUrls ?? []) pushImage(u, 'reference_image')

    const body: Record<string, unknown> = { model: req.model, content }

    // ⚠️ 首尾帧模式下**不能**传 ratio，画幅由首帧图决定；传了直接被拒：
    //   InvalidParameter.TaskTypeConstraint: For first-frame or first-last-frame
    //   generation, the output ratio follows the first-frame image.
    // 所以竖屏漫剧的画幅要在**生成首帧图那一步**定死，而不是在这里。
    if (req.ratio && !req.firstFrameUrl) body.ratio = req.ratio

    if (req.duration) body.duration = req.duration
    // 不指定时服务端默认 720p（实测）。竖屏漫剧要发短视频平台，1080p 更稳妥。
    body.resolution = req.resolution ?? '1080p'
    body.generate_audio = req.generateAudio ?? true

    const r = await this.request<{ id?: string }>('POST', '/contents/generations/tasks', body, signal)
    if (!r.id) throw new Error(`Ark 未返回任务 id，原始响应：${JSON.stringify(r).slice(0, 300)}`)
    return r.id
  }

  /** 查询单个视频任务。 */
  async getVideoTask(taskId: string, signal?: AbortSignal): Promise<VideoTask> {
    const r = await this.request<{
      id?: string
      status?: string
      content?: { video_url?: string }
      error?: { message?: string; code?: string }
      duration?: number
      resolution?: string
      framespersecond?: number
      seed?: number
    }>('GET', `/contents/generations/tasks/${encodeURIComponent(taskId)}`, undefined, signal)

    return {
      id: r.id ?? taskId,
      status: r.status ?? 'unknown',
      videoUrl: r.content?.video_url,
      error: r.error ? `${r.error.code ?? ''} ${r.error.message ?? ''}`.trim() : undefined,
      requestedDuration: r.duration,
      resolution: r.resolution,
      fps: r.framespersecond,
      seed: r.seed,
      raw: r,
    }
  }

  /**
   * 轮询到终态。
   *
   * 间隔取 pipeline 文档里的 10 秒；视频生成本来就要分钟级，
   * 轮太密只会浪费配额且可能触发限流。
   */
  async waitVideoTask(taskId: string, opts: {
    intervalMs?: number
    timeoutMs?: number
    signal?: AbortSignal
    onTick?: (t: VideoTask) => void
  } = {}): Promise<VideoTask> {
    const interval = opts.intervalMs ?? 10_000
    const deadline = Date.now() + (opts.timeoutMs ?? 20 * 60_000)

    while (true) {
      const t = await this.getVideoTask(taskId, opts.signal)
      opts.onTick?.(t)

      if (t.status === 'succeeded') {
        if (!t.videoUrl) throw new Error(`任务 ${taskId} 报成功但没有 video_url：${JSON.stringify(t.raw).slice(0, 300)}`)
        return t
      }
      if (t.status === 'failed') throw new Error(`任务 ${taskId} 失败：${t.error ?? '未提供原因'}`)

      if (Date.now() > deadline) {
        throw new Error(`任务 ${taskId} 等待超时（最后状态 ${t.status}）。任务仍在服务端跑，可稍后用 ark_video_status 再查。`)
      }

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, interval)
        opts.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('已取消')) }, { once: true })
      })
    }
  }
}

export { DEFAULT_BASE_URL }
