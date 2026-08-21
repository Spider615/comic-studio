import { Context } from '@deepseek-ai/cordis'

// 深 import 核实结论：node_modules/dsh-jcaigc 未安装（无 dist/client.d.ts），
// `dsh-jcaigc/dist/client.js` 无法解析。故按 plugins/jcaigc/src/client.ts 的实际
// 字段在本地声明最小类型（US 与 VideoInfo/CaptionInfo/AudioInfo），契约对齐上游；
// VideoInfo 省略了上游可选字段 volume/transition（assembleDraft 从不写入）。
const US = 1_000_000
interface VideoInfo { video_url: string; start: number; end: number; duration?: number; width?: number; height?: number }
interface CaptionInfo { text: string; start: number; end: number; font_size?: number; keyword?: string; keyword_color?: string }
interface AudioInfo { audio_url: string; start: number; end: number; duration?: number; volume?: number }

interface JcaigcLike { client: {
  createDraft(w: number, h: number, signal?: AbortSignal): Promise<{ draft_url: string }>
  addVideos(d: string, videos: VideoInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  addCaptions(d: string, captions: CaptionInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  addAudios(d: string, audios: AudioInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  saveDraft(d: string, signal?: AbortSignal): Promise<{ draft_url: string }>
} }

function jcaigcClient(ctx: Context): JcaigcLike['client'] {
  const svc = ctx.get('jcaigc') as JcaigcLike | undefined
  if (!svc) throw new Error('未加载 dsh-jcaigc 插件')
  return svc.client
}

export interface DraftAssembleInput {
  width?: number; height?: number
  /** videoUrl 按分镜顺序；videoActualDuration 为该镜实测时长（秒） */
  shots: { videoUrl: string; videoActualDuration: number; subtitleText: string; subtitleSize: number }[]
  bgmUrl: string
}

export async function assembleDraft(ctx: Context, input: DraftAssembleInput, signal?: AbortSignal): Promise<string> {
  const c = jcaigcClient(ctx)
  const w = input.width ?? 1080, h = input.height ?? 1920
  const { draft_url } = await c.createDraft(w, h, signal)
  let t = 0
  const videos: VideoInfo[] = []
  const captions: CaptionInfo[] = []
  for (const s of input.shots) {
    const durUs = Math.round(s.videoActualDuration * US)
    videos.push({ video_url: s.videoUrl, start: t, end: t + durUs, duration: durUs, width: w, height: h })
    captions.push({ text: s.subtitleText, start: t, end: t + durUs, font_size: s.subtitleSize })
    t += durUs
  }
  await c.addVideos(draft_url, videos, signal)
  await c.addCaptions(draft_url, captions, signal)
  await c.addAudios(draft_url, [{ audio_url: input.bgmUrl, start: 0, end: t, duration: t, volume: 0.3 }], signal)
  const saved = await c.saveDraft(draft_url, signal)
  return saved.draft_url
}

/** 从最终 draft_url 提取 draft_id（get_draft?draft_id=xxx）。 */
export function extractDraftId(draftUrl: string): string {
  const m = draftUrl.match(/draft_id=([0-9a-f]+)/i)
  if (!m) throw new Error('draft_url 中找不到 draft_id')
  return m[1]!
}
