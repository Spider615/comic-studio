/**
 * 简创AIGC / capcut-mate 剪映草稿 API 客户端。
 *
 * 契约核实自 https://docs.jcaigc.cn/docs/*.zh.html（2026-08-17）。
 * 上游开源实现：https://github.com/Hommy-master/capcut-mate
 *
 * 全部接口都是 POST + JSON，错误统一是 `{ "detail": "..." }`。
 * 文档中所有 cURL 示例都只带 Content-Type，**未出现任何鉴权字段**；
 * 这里仍把鉴权头做成可配置，以便服务端将来要求时无需改代码。
 */

export interface JcaigcClientConfig {
  /** API 基址，默认官方托管服务 */
  baseUrl: string
  /** 鉴权头名，例如 'Authorization'。留空则不发鉴权头。 */
  authHeader?: string
  /** 鉴权头的值，例如 'Bearer xxx'。 */
  authToken?: string
  /**
   * gen_video 的 apiKey（UUID 格式），从 https://jcaigc.cn 获取。
   *
   * 注意：公开的 API 文档**没有提到这个参数**，但上游源码里它是
   * `GenVideoRequest.apiKey`（请求体字段，非请求头），且服务端
   * `ENABLE_APIKEY` 默认为 true —— 也就是托管服务上不传就会被拒，
   * 并且渲染按积分计费。
   */
  apiKey?: string
  /** 单次请求超时（毫秒） */
  timeoutMs: number
}

/** create_draft 响应 */
export interface CreateDraftResult {
  draft_url: string
  tip_url?: string
}

/** save_draft / easy_create_material 响应 */
export interface DraftUrlResult {
  draft_url: string
}

/** gen_video 响应（仅提交，不含结果） */
export interface GenVideoResult {
  message: string
}

/** gen_video_status 响应 */
export interface GenVideoStatusResult {
  draft_url: string
  status: 'pending' | 'processing' | 'completed' | 'failed' | string
  progress: number
  video_url: string
  error_message: string
  created_at: string | null
  started_at: string | null
  completed_at: string | null
}

/** 时间单位换算：上游全部用微秒 */
export const US = 1_000_000

export interface ImageInfo {
  image_url: string
  /** 显示开始时间（微秒） */
  start: number
  /** 显示结束时间（微秒） */
  end: number
  width?: number
  height?: number
  in_animation?: string
  out_animation?: string
}

export interface AudioInfo {
  audio_url: string
  start: number
  end: number
  duration?: number
  volume?: number
}

export interface CaptionInfo {
  text: string
  start: number
  end: number
  font_size?: number
  /** 关键词高亮，多个用 | 分隔 */
  keyword?: string
  keyword_color?: string
}

export interface VideoInfo {
  video_url: string
  start: number
  end: number
  duration?: number
  width?: number
  height?: number
  volume?: number
  transition?: string
}

/** easy_create_material 入参：audio_url 必填，其余可选 */
export interface EasyCreateMaterialInput {
  draft_url: string
  audio_url: string
  text?: string
  img_url?: string
  video_url?: string
  text_color?: string
  font_size?: number
  text_transform_y?: number
}

/**
 * 上游业务错误。`code` 是信封里的业务码（见 exceptions.py），
 * 不是 HTTP 状态码 —— 业务失败时 HTTP 仍是 200。
 */
export class JcaigcApiError extends Error {
  constructor(
    readonly code: number,
    readonly endpoint: string,
    detail: string,
  ) {
    super(`jcaigc ${endpoint} 失败 (code=${code}): ${detail}`)
    this.name = 'JcaigcApiError'
  }
}

/**
 * 解开上游的统一响应信封，并按 `code` 判成败。
 *
 * ⚠️ 这里不能用 HTTP 状态码判错。上游 `ResponseMiddleware._handle_custom_exception`
 * 把**业务异常也以 `status_code=200` 返回**，只在信封里带非零 `code`：
 *
 *   成功 → { code: 0, message: "成功", ...业务字段 }   // 业务字段被平铺到顶层
 *   失败 → { code: 2001, message: "无效的草稿URL", ... }  // 同样是 HTTP 200
 *
 * 若按 `response.ok` 判断，所有业务失败都会被当成成功，然后读出 undefined 的
 * draft_url，错误在几步之后才以莫名其妙的形式爆出来。
 * 错误码表见上游 exceptions.py：0 成功，1001+ 通用，2001+ 草稿/素材类。
 */
function unwrap<T>(raw: string, httpStatus: number, endpoint: string): T {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`jcaigc ${endpoint} 返回了非 JSON 响应 (HTTP ${httpStatus}): ${raw.slice(0, 200)}`)
  }

  const envelope = parsed as { code?: number; message?: string; detail?: string }

  if (typeof envelope.code === 'number' && envelope.code !== 0) {
    const detail = [envelope.message, envelope.detail].filter(Boolean).join(' — ')
    throw new JcaigcApiError(envelope.code, endpoint, detail || '未知业务错误')
  }

  // 没有信封但 HTTP 非 2xx（网关层错误、FastAPI 的 {detail} 等）。
  if (envelope.code === undefined && httpStatus >= 400) {
    throw new JcaigcApiError(httpStatus, endpoint, envelope.detail ?? raw.slice(0, 300))
  }

  return parsed as T
}

export class JcaigcClient {
  constructor(private readonly config: JcaigcClientConfig) {}

  private async post<T>(endpoint: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (this.config.authHeader && this.config.authToken) {
      headers[this.config.authHeader] = this.config.authToken
    }

    // 把调用方的取消信号与本地超时合并：任一触发都中断请求。
    const timeout = AbortSignal.timeout(this.config.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout

    let response: Response
    try {
      response = await fetch(`${this.config.baseUrl}/${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: combined,
      })
    } catch (cause) {
      // 调用方主动取消时原样抛出，让上层区分「用户取消」和「超时/网络故障」。
      if (signal?.aborted) throw cause
      throw new Error(`jcaigc ${endpoint} 网络请求失败: ${(cause as Error).message}`, { cause })
    }

    const raw = await response.text()
    return unwrap<T>(raw, response.status, endpoint)
  }

  /** 建草稿。返回的 draft_url 是后续所有操作的状态句柄。 */
  createDraft(width: number, height: number, signal?: AbortSignal): Promise<CreateDraftResult> {
    return this.post<CreateDraftResult>('create_draft', { width, height }, signal)
  }

  /** 往草稿追加一组素材（音频必填，图/视频/文字可选）——一次调用 = 一个分镜。 */
  easyCreateMaterial(input: EasyCreateMaterialInput, signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('easy_create_material', input, signal)
  }

  /** 持久化草稿。 */
  saveDraft(draftUrl: string, signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('save_draft', { draft_url: draftUrl }, signal)
  }

  /**
   * 读媒体时长，返回**微秒**。
   * 服务端会把文件下载下来再探测，所以每调一次都有一次完整下载开销。
   */
  async getAudioDuration(url: string, signal?: AbortSignal): Promise<number> {
    const r = await this.post<{ duration: number }>('get_audio_duration', { mp3_url: url }, signal)
    return r.duration
  }

  /**
   * 批量加图片。start/end 单位微秒，必填 —— 这是与 easy_create_material
   * 的关键区别：那个接口把图片时长写死 3 秒，漫剧用不了。
   */
  addImages(draftUrl: string, images: ImageInfo[], signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('add_images', {
      draft_url: draftUrl,
      image_infos: JSON.stringify(images),
    }, signal)
  }

  /** 批量加音频。start/end 单位微秒。 */
  addAudios(draftUrl: string, audios: AudioInfo[], signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('add_audios', {
      draft_url: draftUrl,
      audio_infos: JSON.stringify(audios),
    }, signal)
  }

  /** 批量加字幕。start/end 单位微秒。 */
  addCaptions(draftUrl: string, captions: CaptionInfo[], signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('add_captions', {
      draft_url: draftUrl,
      captions: JSON.stringify(captions),
    }, signal)
  }

  /**
   * 批量加视频。start/end/duration 单位微秒，可精确控制 —— 导入整条成片时必须用它，
   * 不能用 easy_create_material（那个把视频截成固定 5 秒）。
   */
  addVideos(draftUrl: string, videos: VideoInfo[], signal?: AbortSignal): Promise<DraftUrlResult> {
    return this.post<DraftUrlResult>('add_videos', {
      draft_url: draftUrl,
      video_infos: JSON.stringify(videos),
    }, signal)
  }

  /**
   * 提交渲染任务。异步接口——立即返回，不含成片地址。
   * apiKey 走请求体（上游 `GenVideoRequest.apiKey`），未配置时省略该字段。
   */
  genVideo(draftUrl: string, signal?: AbortSignal): Promise<GenVideoResult> {
    const body: Record<string, unknown> = { draft_url: draftUrl }
    if (this.config.apiKey) body.apiKey = this.config.apiKey
    return this.post<GenVideoResult>('gen_video', body, signal)
  }

  /**
   * 查询当前排队中 + 渲染中的任务数。
   *
   * 这个接口在公开文档里没有，但对排产很关键：上游用一把全局锁
   * (`export_video_lock`) 串行执行剪映导出，**同一台渲染机同时只能导一个视频**。
   */
  async genVideoActiveCount(signal?: AbortSignal): Promise<{ count: number }> {
    const timeout = AbortSignal.timeout(this.config.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const res = await fetch(`${this.config.baseUrl}/gen_video_active_count`, {
      method: 'GET',
      signal: combined,
    })
    const raw = await res.text()
    return unwrap<{ count: number }>(raw, res.status, 'gen_video_active_count')
  }

  /** 轮询渲染进度。completed 时 video_url 才有值。 */
  genVideoStatus(draftUrl: string, signal?: AbortSignal): Promise<GenVideoStatusResult> {
    return this.post<GenVideoStatusResult>('gen_video_status', { draft_url: draftUrl }, signal)
  }

  /**
   * 探测素材 URL 是否仍可下载。
   *
   * 存在意义：gen_video 是异步排队的，渲染服务可能在提交后几十分钟才真正去拉素材。
   * 若素材 URL 带时效（生成类服务的返回 URL 常见），到那时已过期，
   * 上游会以 `400 素材无法访问` 失败——白白浪费整轮渲染时间。
   * 所以在提交渲染前先探一遍。
   *
   * 先试 HEAD；部分对象存储/CDN 不支持 HEAD，回退到 Range GET 只取首字节。
   */
  async probeUrl(url: string, signal?: AbortSignal): Promise<{ ok: boolean; status: number; reason?: string }> {
    const timeout = AbortSignal.timeout(15_000)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout

    const attempt = async (init: RequestInit): Promise<{ ok: boolean; status: number }> => {
      const res = await fetch(url, { ...init, signal: combined, redirect: 'follow' })
      // 消费掉响应体，避免连接悬挂。
      await res.body?.cancel().catch(() => {})
      return { ok: res.ok, status: res.status }
    }

    try {
      const head = await attempt({ method: 'HEAD' })
      if (head.ok) return head
      // 405/501 = 不支持 HEAD，换 Range GET 再判一次。
      if (head.status === 405 || head.status === 501 || head.status === 403) {
        const ranged = await attempt({ method: 'GET', headers: { Range: 'bytes=0-0' } })
        return ranged.ok ? ranged : { ...ranged, reason: `HTTP ${ranged.status}` }
      }
      return { ...head, reason: `HTTP ${head.status}` }
    } catch (cause) {
      return { ok: false, status: 0, reason: (cause as Error).message }
    }
  }
}
