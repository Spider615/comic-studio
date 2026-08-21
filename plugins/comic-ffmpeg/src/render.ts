/**
 * 漫剧渲染流水线：分镜素材 → 逐镜片段 → 拼接 → 烧字幕。
 *
 * 为什么分三段而不是一条 filter_complex 打天下：
 * 一集漫剧几十个分镜，单条 filter_complex 要同时打开几十路输入，
 * 内存和出错定位都很糟；而分镜片段可以并行渲、失败能定位到具体某一镜、
 * 还能增量重渲。代价是多一次编码，可接受。
 */

import { mkdir, writeFile, rm } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { run, probeDuration, hasFilter, type FfmpegBinaries } from './ffmpeg.js'
import { buildAss, DEFAULT_STYLE, type SubtitleCue, type SubtitleStyle } from './ass.js'

export interface Scene {
  imageUrl?: string
  /** 视频段（Seedance 出的自带音轨），给了就走「拼接模式」 */
  videoUrl?: string
  /**
   * 配音 URL。
   * 图片分镜必填（决定本镜时长）；视频段分镜可省略——它自己带音轨，
   * 时长也由视频本身决定。
   */
  audioUrl?: string
  text?: string
}

export interface Episode {
  width: number
  height: number
  fps: number
  /** 图片填充画布的方式：cover 裁切满屏（漫剧默认），contain 留黑边不裁 */
  fit: 'cover' | 'contain'
  /** 缓慢推镜，避免静帧显得死板 */
  kenBurns: boolean
  scenes: Scene[]
}

export function newEpisode(partial: Partial<Episode> = {}): Episode {
  return {
    width: partial.width ?? 1080,
    height: partial.height ?? 1920,
    fps: partial.fps ?? 30,
    fit: partial.fit ?? 'cover',
    kenBurns: partial.kenBurns ?? true,
    scenes: [],
  }
}

export interface RenderResult {
  outputPath: string
  durationSeconds: number
  sceneCount: number
  /** 字幕是否真的烧进画面了 */
  subtitlesBurned: boolean
  /** 未能烧录时同时产出的 .ass 边车文件路径 */
  assSidecar?: string
  warnings: string[]
}

/** 有界并发的 map，避免几十个分镜同时下载/编码把机器打爆。 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await fn(items[index]!, index)
    }
  })
  await Promise.all(workers)
  return results
}

async function download(url: string, dest: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(url, { signal, redirect: 'follow' })
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}: ${url}`)
  if (!res.body) throw new Error(`响应无 body: ${url}`)
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(dest))
}

/** 从 URL 猜扩展名；拿不到就给个通用后缀，交给 ffmpeg 按内容探测。 */
function extFromUrl(url: string, fallback: string): string {
  try {
    const ext = path.extname(new URL(url).pathname)
    return /^\.[a-z0-9]{2,5}$/i.test(ext) ? ext : fallback
  } catch {
    return fallback
  }
}

/** 单个分镜的视频滤镜链。 */
function buildSceneFilter(ep: Episode, frames: number): string {
  const { width: W, height: H, fps } = ep

  if (!ep.kenBurns) {
    const fill = ep.fit === 'cover'
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`
      : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`
    return `${fill},setsar=1,fps=${fps},format=yuv420p`
  }

  // 推镜：先放大到 1.4 倍再让 zoompan 在其中游走，避免放大后糊。
  // zoompan 的 d = 该输入帧要展开成多少输出帧；因此图片输入必须是「单帧」
  // （不能配 -loop 1，否则每来一帧就重新起一次推镜，画面会一跳一跳）。
  const big = { w: Math.round(W * 1.4), h: Math.round(H * 1.4) }
  const fill = ep.fit === 'cover'
    ? `scale=${big.w}:${big.h}:force_original_aspect_ratio=increase,crop=${big.w}:${big.h}`
    : `scale=${big.w}:${big.h}:force_original_aspect_ratio=decrease,pad=${big.w}:${big.h}:(ow-iw)/2:(oh-ih)/2:color=black`

  // on = 当前输出帧序号，线性推到 1.12 倍
  const zoom = `min(1+0.12*on/${Math.max(frames - 1, 1)},1.12)`
  const zoompan = `zoompan=z='${zoom}':d=${frames}`
    + `:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`
    + `:s=${W}x${H}:fps=${fps}`

  return `${fill},${zoompan},setsar=1,format=yuv420p`
}

async function renderScene(
  bins: FfmpegBinaries,
  ep: Episode,
  scene: Scene,
  imageFile: string,
  audioFile: string | undefined,
  duration: number,
  outFile: string,
  signal?: AbortSignal,
): Promise<void> {
  const frames = Math.max(1, Math.ceil(duration * ep.fps))

  const args = ['-y', '-hide_banner', '-loglevel', 'error']

  // 视频段分镜：画面归一到画布尺寸即可，**不套推镜**——素材本身已有运动，
  // 再叠 zoompan 会画面乱晃。音轨用素材自带的，除非显式另给了配音。
  if (scene.videoUrl) {
    const fill = ep.fit === 'cover'
      ? `scale=${ep.width}:${ep.height}:force_original_aspect_ratio=increase,crop=${ep.width}:${ep.height}`
      : `scale=${ep.width}:${ep.height}:force_original_aspect_ratio=decrease,`
        + `pad=${ep.width}:${ep.height}:(ow-iw)/2:(oh-ih)/2:color=black`
    args.push('-i', imageFile)
    if (audioFile) args.push('-i', audioFile)
    args.push(
      '-filter_complex', `[0:v]${fill},setsar=1,fps=${ep.fps},format=yuv420p[v]`,
      '-map', '[v]', '-map', audioFile ? '1:a' : '0:a?',
      '-t', duration.toFixed(3),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '128k',
      '-video_track_timescale', '90000',
      outFile,
    )
    await run(bins.ffmpeg, args, signal)
    return
  }

  const filter = buildSceneFilter(ep, frames)
  if (ep.kenBurns) {
    args.push('-i', imageFile)          // 单帧输入，交给 zoompan 展开
  } else {
    args.push('-loop', '1', '-i', imageFile)
  }

  args.push(
    '-i', audioFile!,
    '-filter_complex', `[0:v]${filter}[v]`,
    '-map', '[v]', '-map', '1:a',
    '-t', duration.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '128k',
    // 所有片段参数完全一致，拼接才能走 -c copy 不重编码。
    '-video_track_timescale', '90000',
    outFile,
  )

  await run(bins.ffmpeg, args, signal)
}

export async function renderEpisode(
  bins: FfmpegBinaries,
  ep: Episode,
  workRoot: string,
  outputPath: string,
  options: { style?: SubtitleStyle; concurrency?: number; keepWorkDir?: boolean } = {},
  signal?: AbortSignal,
): Promise<RenderResult> {
  if (ep.scenes.length === 0) throw new Error('这一集还没有任何分镜，先用 video_add_scene 添加。')

  const warnings: string[] = []
  const workDir = path.join(workRoot, `render-${ep.scenes.length}scenes-${outputPath.length}-${Math.floor(process.uptime() * 1000)}`)
  await mkdir(workDir, { recursive: true })

  try {
    // 1. 下载素材（有界并发）
    const assets = await mapLimit(ep.scenes, options.concurrency ?? 4, async (scene, i) => {
      const mediaUrl = scene.videoUrl ?? scene.imageUrl
      if (!mediaUrl) throw new Error(`第 ${i + 1} 镜既没有 image_url 也没有 video_url`)

      const mediaFile = path.join(workDir, `m${i}${extFromUrl(mediaUrl, scene.videoUrl ? '.mp4' : '.jpg')}`)
      const jobs: Promise<void>[] = [download(mediaUrl, mediaFile, signal)]

      let audioFile: string | undefined
      if (scene.audioUrl) {
        audioFile = path.join(workDir, `a${i}${extFromUrl(scene.audioUrl, '.mp3')}`)
        jobs.push(download(scene.audioUrl, audioFile, signal))
      } else if (!scene.videoUrl) {
        throw new Error(`第 ${i + 1} 镜是图片分镜，必须给 audio_url（图片本身没有时长）`)
      }

      await Promise.all(jobs)
      return { mediaFile, audioFile }
    })

    // 2. 读配音时长——分镜时长以配音为准
    // 时长基准：图片分镜看配音，视频段看视频本身。
    const durations = await mapLimit(assets, options.concurrency ?? 4,
      (a) => probeDuration(bins.ffprobe, a.audioFile ?? a.mediaFile, signal))

    // 3. 逐镜渲染（并行）
    const clips = await mapLimit(ep.scenes, options.concurrency ?? 4, async (scene, i) => {
      const clip = path.join(workDir, `clip${String(i).padStart(4, '0')}.mp4`)
      try {
        await renderScene(bins, ep, scene, assets[i]!.mediaFile, assets[i]!.audioFile, durations[i]!, clip, signal)
      } catch (cause) {
        throw new Error(`第 ${i + 1} 镜渲染失败：${(cause as Error).message}`, { cause })
      }
      return clip
    })

    // 4. 拼接（参数一致，直接流拷贝，不二次编码）
    const listFile = path.join(workDir, 'concat.txt')
    await writeFile(listFile, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join('\n'), 'utf-8')

    const concatOut = path.join(workDir, 'concat.mp4')
    await run(bins.ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c', 'copy', concatOut,
    ], signal)

    // 5. 烧字幕（需要 libass）
    const cues: SubtitleCue[] = []
    let clock = 0
    for (let i = 0; i < ep.scenes.length; i++) {
      const dur = durations[i]!
      const text = ep.scenes[i]!.text
      if (text?.trim()) cues.push({ start: clock, end: clock + dur, text })
      clock += dur
    }

    let subtitlesBurned = false
    let assSidecar: string | undefined

    if (cues.length === 0) {
      await run(bins.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', concatOut, '-c', 'copy', outputPath], signal)
    } else {
      const assPath = path.join(workDir, 'subs.ass')
      await writeFile(assPath, buildAss(cues, ep.width, ep.height, options.style ?? DEFAULT_STYLE), 'utf-8')

      if (await hasFilter(bins.ffmpeg, 'subtitles')) {
        // filter 参数里只有文件名，无逗号，故无需转义样式。
        await run(bins.ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', concatOut,
          '-vf', `subtitles=${assPath}`,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
          '-c:a', 'copy',
          outputPath,
        ], signal)
        subtitlesBurned = true
      } else {
        // 优雅降级：出片 + 边车字幕，并明确告警，不做哑失败。
        await run(bins.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', concatOut, '-c', 'copy', outputPath], signal)
        assSidecar = outputPath.replace(/\.mp4$/i, '.ass')
        await writeFile(assSidecar, buildAss(cues, ep.width, ep.height, options.style ?? DEFAULT_STYLE), 'utf-8')
        warnings.push(
          '当前 ffmpeg 构建不含 libass（无 subtitles filter），字幕未烧进画面。'
          + `已输出 .ass 边车文件：${assSidecar}。`
          + '换一个带 libass 的 ffmpeg（Linux 发行版/Docker 镜像通常自带），或用 FFMPEG_BIN 指向它，即可自动烧录。',
        )
      }
    }

    return {
      outputPath,
      durationSeconds: clock,
      sceneCount: ep.scenes.length,
      subtitlesBurned,
      assSidecar,
      warnings,
    }
  } finally {
    if (!options.keepWorkDir) await rm(workDir, { recursive: true, force: true }).catch(() => {})
  }
}
