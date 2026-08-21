/**
 * dsh-jcaigc —— 把简创AIGC（capcut-mate）剪映草稿 API 接成 DSH 工具。
 *
 * 设计要点一：draft_url 是贯穿全流程的状态句柄。**不让模型自己记它** ——
 * 长 URL 在多轮对话里极易被截断或串改，而且并发会话会互相覆盖草稿。
 * 这里把「当前草稿」按 SessionId 存在服务里，模型只需说「加一个分镜」。
 *
 * 设计要点二：分镜先在本地累积，`draft_build` 时一次性批量落盘。
 * 原因见下方 easy_create_material 的说明——必须自己算时间轴。
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { JcaigcClient, JcaigcApiError, US, type VideoInfo, type CaptionInfo } from './client.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    jcaigc: JcaigcService
  }
}

const DEFAULT_BASE_URL = 'https://capcut-mate.jcaigc.cn/openapi/capcut-mate/v1'

/**
 * 一个待落盘的分镜。
 *
 * 形态跟着 pipeline 文档走：Seedance 出的是**自带音轨的视频段**，
 * 不是「图片 + 逐镜配音」。所以这里存 videoUrl + 真实时长，
 * 音频轨只在整集层面加一条 BGM。
 */
interface PendingScene {
  videoUrl: string
  /** 真实时长（秒）。必须是探测值——方舟返回的是请求值，实测有 ~56ms 偏差 */
  durationSeconds: number
  text?: string
}

export default class JcaigcService extends Service {
  static inject = ['tools']

  readonly client: JcaigcClient
  /** SessionId → 当前草稿 URL。会话级隔离，避免并发对话互相踩草稿。 */
  private readonly currentDraft = new Map<string, string>()
  /** SessionId → 尚未落盘的分镜。 */
  private readonly pending = new Map<string, PendingScene[]>()
  /** SessionId → 整集背景音乐 URL（pipeline 第 3 步） */
  private readonly bgm = new Map<string, string>()

  constructor(ctx: Context) {
    super(ctx, 'jcaigc')

    this.client = new JcaigcClient({
      baseUrl: process.env.JCAIGC_BASE_URL ?? DEFAULT_BASE_URL,
      authHeader: process.env.JCAIGC_AUTH_HEADER,
      authToken: process.env.JCAIGC_AUTH_TOKEN,
      apiKey: process.env.JCAIGC_API_KEY,
      timeoutMs: Number(process.env.JCAIGC_TIMEOUT_MS ?? 120_000),
    })

    if (!process.env.JCAIGC_API_KEY) {
      console.warn(
        '[dsh-jcaigc] 未设置 JCAIGC_API_KEY —— draft_render 在托管服务上会被拒绝'
        + '（上游 ENABLE_APIKEY 默认为 true，渲染按积分计费）。到 https://jcaigc.cn 取 UUID 格式的 apiKey。',
      )
    }

    const names = this.registerTools(ctx)
    console.log(`[dsh-jcaigc] 已注册 ${names.length} 个工具: ${names.join(', ')}`)
  }

  private resolveDraft(sessionId: string | undefined, explicit?: string): string {
    const url = explicit ?? (sessionId ? this.currentDraft.get(sessionId) : undefined)
    if (!url) throw new Error('当前会话还没有草稿。先调用 draft_create 建一个，或显式传入 draft_url。')
    return url
  }

  private registerTools(ctx: Context): string[] {
    ctx.tools.register(defineTool({
      name: 'draft_create',
      description:
        '创建一个新的剪映草稿，并设为当前会话的活动草稿。'
        + '漫剧竖屏用 1080x1920，横屏成片用 1920x1080。',
      parameters: {
        width: { type: 'integer', description: '画布宽度(像素)，默认 1080（竖屏漫剧）' },
        height: { type: 'integer', description: '画布高度(像素)，默认 1920（竖屏漫剧）' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const r = await self.client.createDraft(args.width ?? 1080, args.height ?? 1920, exec.signal)
        const sid = exec.agent?.id
        if (sid) { self.currentDraft.set(sid, r.draft_url); self.pending.set(sid, []) }
        return `草稿已创建并设为当前活动草稿。\ndraft_url: ${r.draft_url}`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_add_scene',
      description:
        '登记一个分镜（Seedance 生成的视频段 + 字幕）。只在本地排队，不立刻写草稿；'
        + '全部登记完后调用 draft_build 一次性落盘。\n'
        + '**duration_seconds 必须填 ark_video_wait 报告的「实际时长」**，'
        + '不要填当初请求的时长——实测两者有几十毫秒偏差，十几个分镜累积后字幕会明显错位。',
      parameters: {
        video_url: { type: 'string', required: true, description: '本镜视频段的公网 URL（服务端要能下载）' },
        duration_seconds: { type: 'number', required: true, description: '本镜**实际**时长(秒)，取自 ark_video_wait' },
        text: { type: 'string', description: '本镜字幕/台词' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const sid = exec.agent?.id
        if (!sid) throw new Error('缺少会话标识，无法登记分镜。')
        self.resolveDraft(sid)
        if (!(args.duration_seconds > 0)) throw new Error('duration_seconds 必须是正数。')

        const list = self.pending.get(sid) ?? []
        list.push({ videoUrl: args.video_url, durationSeconds: args.duration_seconds, text: args.text })
        self.pending.set(sid, list)
        const total = list.reduce((a, x) => a + x.durationSeconds, 0)
        return `已登记第 ${list.length} 镜（${args.duration_seconds.toFixed(3)}s`
          + `${args.text ? `，字幕：${args.text.slice(0, 20)}` : ''}），累计 ${total.toFixed(2)}s。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_set_bgm',
      description:
        '给整集设置一条背景音乐（pipeline 第 3 步）。时间轴会自动铺满整集总长，无需手算。'
        + '不设也可以——视频段本身自带 Seedance 生成的音轨。',
      parameters: {
        audio_url: { type: 'string', required: true, description: '背景音乐的公网 URL' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const sid = exec.agent?.id
        if (!sid) throw new Error('缺少会话标识。')
        ctx.jcaigc.bgm.set(sid, args.audio_url)
        return '背景音乐已登记，draft_build 时会铺满整集时长。'
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_build',
      description:
        '把已登记的分镜按实际时长排成时间轴，批量写入草稿并保存。'
        + '视频段顺序拼接（第 N 段紧接第 N-1 段结束），字幕与各自分镜对齐，'
        + '背景音乐（若已设）铺满整集。完成后给出草稿链接。',
      parameters: {
        font_size: { type: 'integer', description: '字幕字号，默认 15' },
        bgm_volume: { type: 'number', description: '背景音乐音量 0-10，默认 0.3（压低以免盖过原声）' },
        draft_url: { type: 'string', description: '仅在需要操作非当前草稿时传' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const sid = exec.agent?.id
        const draftUrl = self.resolveDraft(sid, args.draft_url)
        const scenes = (sid ? self.pending.get(sid) : undefined) ?? []
        if (scenes.length === 0) throw new Error('没有待落盘的分镜，先用 draft_add_scene 登记。')

        // 按实际时长累计排时间轴（微秒）。这是 pipeline 文档强调的那一步：
        // 「7 段每段 5 秒，连起来就是 35 秒」——每段的 start 必须接上一段的 end。
        const videos: VideoInfo[] = []
        const captions: CaptionInfo[] = []
        let cursor = 0
        for (const sc of scenes) {
          const dur = Math.round(sc.durationSeconds * US)
          const start = cursor
          const end = cursor + dur
          videos.push({ video_url: sc.videoUrl, start, end, duration: dur })
          if (sc.text?.trim()) {
            captions.push({ text: sc.text, start, end, font_size: args.font_size ?? 15 })
          }
          cursor = end
        }

        // 批量写入：一次 add_videos + 一次 add_captions，而不是每镜若干次调用。
        await self.client.addVideos(draftUrl, videos, exec.signal)
        if (captions.length) await self.client.addCaptions(draftUrl, captions, exec.signal)

        // 背景音乐铺满整集
        const bgmUrl = sid ? self.bgm.get(sid) : undefined
        if (bgmUrl) {
          await self.client.addAudios(draftUrl, [{
            audio_url: bgmUrl, start: 0, end: cursor, duration: cursor,
            volume: args.bgm_volume ?? 0.3,
          }], exec.signal)
        }

        await self.client.saveDraft(draftUrl, exec.signal)
        if (sid) { self.pending.set(sid, []); self.bgm.delete(sid) }

        const secs = (cursor / US).toFixed(2)
        return [
          `已落盘 ${scenes.length} 段视频，总时长 ${secs} 秒。`,
          `字幕 ${captions.length} 条${bgmUrl ? '，背景音乐已铺满整集' : '，未加背景音乐（视频段自带音轨）'}。`,
          `draft_url: ${draftUrl}`,
          '用「剪映小助手」桌面客户端把草稿下载到本地剪映即可打开精修。',
        ].join('\n')
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_import_video',
      description:
        '把一条已经做好的成片（例如 ffmpeg 渲染出的漫剧）整条导入一个新剪映草稿，'
        + '供人工在剪映里继续精修。视频必须是**服务端可下载的公网 URL**，本地路径不行。'
        + '导入后不需要再调 draft_render——草稿本身就是交付物。',
      parameters: {
        video_url: { type: 'string', required: true, description: '成片的公网 URL' },
        duration_seconds: { type: 'number', description: '成片时长(秒)。不传则由服务端下载探测，较慢' },
        width: { type: 'integer', description: '画布宽，默认 1080' },
        height: { type: 'integer', description: '画布高，默认 1920' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const W = args.width ?? 1080
        const H = args.height ?? 1920

        const durUs = args.duration_seconds
          ? Math.round(args.duration_seconds * US)
          : await self.client.getAudioDuration(args.video_url, exec.signal)

        const draft = await self.client.createDraft(W, H, exec.signal)
        // 必须走 add_videos：easy_create_material 会把视频截成固定 5 秒。
        await self.client.addVideos(draft.draft_url, [{
          video_url: args.video_url,
          start: 0,
          end: durUs,
          duration: durUs,
          width: W,
          height: H,
        }], exec.signal)
        await self.client.saveDraft(draft.draft_url, exec.signal)

        const sid = exec.agent?.id
        if (sid) { self.currentDraft.set(sid, draft.draft_url); self.pending.set(sid, []) }

        return [
          `成片已导入新草稿（时长 ${(durUs / US).toFixed(1)} 秒，画布 ${W}x${H}）。`,
          `draft_url: ${draft.draft_url}`,
          '在剪映里打开：用「剪映小助手」桌面客户端把该草稿下载到本地剪映，再打开精修。',
        ].join('\n')
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_save',
      description: '保存当前草稿。draft_build / draft_import_video 已自动保存，一般不用单独调。',
      parameters: { draft_url: { type: 'string', description: '仅在需要操作非当前草稿时传' } },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const r = await self.client.saveDraft(self.resolveDraft(exec.agent?.id, args.draft_url), exec.signal)
        return `草稿已保存。\ndraft_url: ${r.draft_url}`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'render_queue_depth',
      description:
        '查询渲染服务当前排队中+渲染中的任务数。'
        + '上游用全局锁串行执行剪映导出，同一台渲染机同时只导一个视频，'
        + '所以队列深度直接决定还要等多久。给用户预期时间前先查这个。',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(_args, exec) {
        const { count } = await ctx.jcaigc.client.genVideoActiveCount(exec.signal)
        return count === 0
          ? '渲染队列空闲，提交后可立即开始。'
          : `当前有 ${count} 个任务在排队/渲染中。导出是全局串行的，需要依次等待。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_render',
      description:
        '让剪映把当前草稿导出成视频（异步，立即返回）。'
        + '注意这会占用全局串行的渲染队列并消耗积分；'
        + '若只是要交给人工精修，用 draft_import_video 出草稿即可，不必渲染。',
      parameters: { draft_url: { type: 'string', description: '仅在需要操作非当前草稿时传' } },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const r = await self.client.genVideo(self.resolveDraft(exec.agent?.id, args.draft_url), exec.signal)
        return `${r.message}\n用 draft_render_status 查询进度（间隔 10 秒以上）。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'draft_render_status',
      description: '查询渲染进度。status 为 completed 时 video_url 才是成片地址。',
      parameters: { draft_url: { type: 'string', description: '仅在需要操作非当前草稿时传' } },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.jcaigc
        const s = await self.client.genVideoStatus(self.resolveDraft(exec.agent?.id, args.draft_url), exec.signal)
        if (s.status === 'completed' && s.video_url) return `渲染完成（100%）。\n成片地址: ${s.video_url}`
        if (s.error_message) return `渲染失败：${s.error_message}（status=${s.status}）`
        return `渲染中：status=${s.status}, progress=${s.progress}%。稍等片刻再查。`
      },
    }))

    return [
      'draft_create', 'draft_add_scene', 'draft_set_bgm', 'draft_build', 'draft_import_video',
      'draft_save', 'render_queue_depth', 'draft_render', 'draft_render_status',
    ]
  }
}

export { JcaigcApiError }
