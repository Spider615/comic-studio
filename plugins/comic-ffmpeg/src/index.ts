/**
 * dsh-comic-ffmpeg —— 本地 ffmpeg 漫剧渲染路径。
 *
 * 与 dsh-jcaigc（剪映草稿）并存的第二条出片路径：
 *   - 剪映路线：能拿到可人工精修的工程文件，但要 Windows 渲染机、全局串行、按积分计费
 *   - 本路线  ：纯 ffmpeg，Linux 可跑、可并行、无外部计费，但特效要自己实现
 * agent 按需选：快出片走这条，需要人工精修走 draft_*。
 */

import os from 'node:os'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { Service, type Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolveBinaries, hasFilter, type FfmpegBinaries } from './ffmpeg.js'
import { newEpisode, renderEpisode, type Episode } from './render.js'

/**
 * 只声明本插件用到的那部分对象存储能力，**不 import dsh-object-storage**。
 *
 * 这样两个插件之间没有编译期依赖：没挂 dsh-object-storage 时本插件照常加载、照常出片，
 * 只是拿不到 URL。软依赖就该长这样——若写成硬 inject，对象存储缺失会让
 * 渲染器永远等不到依赖而静默不加载。
 */
interface StorageLike {
  publishFile(filePath: string, key?: string): Promise<string>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    comicFfmpeg: ComicFfmpegService
    objectStorage?: StorageLike
  }
}

export default class ComicFfmpegService extends Service {
  static inject = ['tools']

  readonly bins: FfmpegBinaries
  /** SessionId → 正在编排的剧集。与 jcaigc 插件同样按会话隔离。 */
  private readonly episodes = new Map<string, Episode>()
  private readonly outputDir: string

  constructor(ctx: Context) {
    super(ctx, 'comicFfmpeg')

    this.bins = resolveBinaries()
    this.outputDir = process.env.COMIC_OUTPUT_DIR ?? path.join(os.homedir(), '.dsh', 'comic-output')

    const names = this.registerTools(ctx)
    console.log(`[dsh-comic-ffmpeg] 已注册 ${names.length} 个工具: ${names.join(', ')}`)

    // 启动时探一次能力，把问题暴露在启动阶段而不是渲染到最后一步才炸。
    void hasFilter(this.bins.ffmpeg, 'subtitles').then((ok) => {
      if (!ok) {
        console.warn(
          '[dsh-comic-ffmpeg] 当前 ffmpeg 不含 libass（无 subtitles filter），字幕将无法烧进画面，'
          + '渲染仍会出片并附 .ass 边车文件。换带 libass 的构建或设 FFMPEG_BIN 指向它即可。',
        )
      }
    }).catch(() => {
      console.warn('[dsh-comic-ffmpeg] 未能探测到 ffmpeg，请确认已安装或设置 FFMPEG_BIN。')
    })
  }

  private episode(sessionId: string | undefined): Episode {
    const ep = sessionId ? this.episodes.get(sessionId) : undefined
    if (!ep) throw new Error('当前会话还没有剧集。先调用 video_new_episode 新建一集。')
    return ep
  }

  private registerTools(ctx: Context): string[] {
    ctx.tools.register(defineTool({
      name: 'video_new_episode',
      description:
        '新建一集漫剧（本地 ffmpeg 渲染路径），设为当前会话的活动剧集。'
        + '后续 video_* 工具作用于它。默认竖屏 1080x1920 / 30fps / 开启缓慢推镜。',
      parameters: {
        width: { type: 'integer', description: '画布宽，默认 1080' },
        height: { type: 'integer', description: '画布高，默认 1920' },
        fps: { type: 'integer', description: '帧率，默认 30' },
        fit: { type: 'string', description: "图片填充方式：cover 裁切满屏(默认) / contain 留黑边不裁" },
        ken_burns: { type: 'boolean', description: '是否缓慢推镜，默认 true。静帧漫剧不推镜会显得很死板' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.comicFfmpeg
        const fit = args.fit === 'contain' ? 'contain' : 'cover'
        const ep = newEpisode({
          width: args.width, height: args.height, fps: args.fps,
          fit, kenBurns: args.ken_burns,
        })
        const sessionId = exec.agent?.id
        if (sessionId) self.episodes.set(sessionId, ep)
        return `已新建剧集：${ep.width}x${ep.height} @${ep.fps}fps，填充=${ep.fit}，推镜=${ep.kenBurns ? '开' : '关'}。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'video_add_scene',
      description:
        '给当前剧集追加一个分镜。**时长自动探测，不用指定**：'
        + '视频段看视频本身，图片分镜看配音。字幕会在渲染时统一烧进画面。\n'
        + '两种分镜形态：① Seedance 视频段（给 video_url，自带音轨，推荐）'
        + '② 静态图 + 配音（给 image_url + audio_url，会自动加缓慢推镜）。',
      parameters: {
        video_url: { type: 'string', description: 'Seedance 生成的视频段 URL（自带音轨，时长由它本身决定）' },
        image_url: { type: 'string', description: '静态分镜图 URL，与 video_url 二选一；用它时必须同时给 audio_url' },
        audio_url: { type: 'string', description: '配音 URL。图片分镜必填（决定时长）；视频段分镜可省略' },
        text: { type: 'string', description: '本镜台词/字幕' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.comicFfmpeg
        const ep = self.episode(exec.agent?.id)
        if (!args.image_url && !args.video_url) {
          throw new Error('必须给 image_url 或 video_url 之一作为本镜画面。')
        }
        if (args.image_url && !args.video_url && !args.audio_url) {
          throw new Error('图片分镜必须给 audio_url——图片本身没有时长，无法确定这一镜播多久。')
        }
        ep.scenes.push({
          audioUrl: args.audio_url,
          imageUrl: args.image_url,
          videoUrl: args.video_url,
          text: args.text,
        })
        return `已追加第 ${ep.scenes.length} 镜${args.text ? `（台词：${args.text.slice(0, 24)}）` : ''}。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'video_list_scenes',
      description: '列出当前剧集已编排的分镜，用于渲染前复核。',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(_args, exec) {
        const ep = ctx.comicFfmpeg.episode(exec.agent?.id)
        if (ep.scenes.length === 0) return '当前剧集还没有分镜。'
        const lines = ep.scenes.map((s, i) =>
          `${String(i + 1).padStart(2)}. ${s.videoUrl ? '视频' : '图片'} + 配音${s.text ? ` | ${s.text.slice(0, 30)}` : ' | (无字幕)'}`)
        return `${ep.width}x${ep.height} @${ep.fps}fps，共 ${ep.scenes.length} 镜：\n${lines.join('\n')}`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'video_render',
      description:
        '把当前剧集渲染成 MP4。分镜并行渲染后拼接，最后烧字幕。'
        + '耗时随分镜数增长，几十镜可能要数分钟。返回本地成片路径。',
      parameters: {
        filename: { type: 'string', description: '输出文件名（不含目录），默认按时间戳生成' },
        concurrency: { type: 'integer', description: '并行渲染的分镜数，默认 4' },
        publish: { type: 'boolean', description: '渲染后发布到对象存储并返回 URL，默认 true' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.comicFfmpeg
        const ep = self.episode(exec.agent?.id)

        await mkdir(self.outputDir, { recursive: true })
        const safeName = (args.filename ?? `episode-${ep.scenes.length}scenes.mp4`)
          .replace(/[/\\]/g, '_')
        const outPath = path.join(self.outputDir, safeName.endsWith('.mp4') ? safeName : `${safeName}.mp4`)

        const result = await renderEpisode(
          self.bins, ep, os.tmpdir(), outPath,
          { concurrency: args.concurrency ?? 4 },
          exec.signal,
        )

        const mins = Math.floor(result.durationSeconds / 60)
        const secs = Math.round(result.durationSeconds % 60)
        const lines = [
          `渲染完成：${result.outputPath}`,
          `${result.sceneCount} 镜，总时长 ${mins}分${secs}秒，字幕${result.subtitlesBurned ? '已烧录' : '未烧录'}。`,
        ]

        // 软检测对象存储：没挂 dsh-object-storage 也能正常出片，只是拿不到 URL。
        if (args.publish !== false) {
          const storage = ctx.objectStorage
          if (storage) {
            try {
              const url = await storage.publishFile(result.outputPath, `episodes/${path.basename(result.outputPath)}`)
              lines.push(`已发布：${url}`)
            } catch (cause) {
              // 发布失败不能让整次渲染算失败——成片已经在本地了。
              lines.push(`⚠️ 发布到对象存储失败（成片仍在本地）：${(cause as Error).message}`)
            }
          } else {
            lines.push('（未挂载对象存储插件，仅本地文件）')
          }
        }

        if (result.warnings.length) lines.push(...result.warnings.map((w) => `⚠️ ${w}`))
        return lines.join('\n')
      },
    }))

    return ['video_new_episode', 'video_add_scene', 'video_list_scenes', 'video_render']
  }
}
