import { Context } from '@deepseek-ai/cordis'
import type { CharacterRow, ShotRow, VideoResolution } from './types.js'

export const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL ?? 'doubao-seedream-4-0-250828'
export const VIDEO_MODEL = process.env.ARK_VIDEO_MODEL ?? 'doubao-seedance-2-0-mini-260615'


interface ArkLike { client: { generateImage(o: { model: string; prompt: string; referenceImageUrls?: string[]; size?: string; signal?: AbortSignal }): Promise<string[]>; submitVideoTask(r: { model: string; prompt: string; firstFrameUrl?: string; lastFrameUrl?: string; duration?: number; resolution?: string; generateAudio?: boolean }, signal?: AbortSignal): Promise<string>; waitVideoTask(id: string, o?: { timeoutMs?: number; signal?: AbortSignal }): Promise<{ status: string; videoUrl?: string; error?: string; requestedDuration?: number; seed?: number }> } }

export function arkClient(ctx: Context): ArkLike['client'] {
  const svc = ctx.get('ark') as ArkLike | undefined
  if (!svc) throw new Error('未加载 dsh-ark 插件')
  return svc.client
}

/**
 * 角色定妆图：四分之三侧面半身模板。返回方舟可引用的 URL。
 *
 * 两个坑（实测）：
 * - 必须带 stylePrefix，否则 Seedream 默认出照片级写实人像；
 * - 「纯白背景 + 正面半身」是证件照构图，最容易被 Seedance 输入图风控
 *   判「疑似真人照片」。改成深色电影布光 + 四分之三侧面 + 剧照质感，
 *   写实观感不变、脸不再像证件照。
 */
export async function createCharacterPortrait(ctx: Context, c: CharacterRow, stylePrefix: string, signal?: AbortSignal): Promise<string> {
  const urls = await arkClient(ctx).generateImage({
    model: IMAGE_MODEL,
    prompt: `${stylePrefix}${c.appearance}，四分之三侧面半身像，深色电影布光背景，电影剧照质感，虚构角色设定，五官清晰可辨。`,
    size: '2K', signal,
  })
  return urls[0]!
}

/** 分镜图：带出场角色定妆参考。 */
export async function generateShotImage(ctx: Context, shot: ShotRow, portraitUrls: Map<string, string>, stylePrefix: string, signal?: AbortSignal): Promise<string> {
  const refs = shot.characters.map((n) => {
    const u = portraitUrls.get(n)
    if (!u) throw new Error(`角色「${n}」缺定妆图`)
    return u
  })
  const urls = await arkClient(ctx).generateImage({
    model: IMAGE_MODEL,
    prompt: stylePrefix + shot.imagePrompt,
    referenceImageUrls: refs,
    size: '1440x2560', signal,
  })
  return urls[0]!
}

/** 审核误杀时把攻击性动作词改写为温和版（重投一次用，只对文字类敏感内容有效）。 */
export function softenMotionPrompt(p: string): string {
  return p
    .replace(/泼|扇|打|踹|拳打|殴打|掐/g, '抬手')
    .replace(/拍桌|摔/g, '放下')
    .replace(/冷笑|狞笑|威胁/g, '皱眉')
}

/**
 * 风格词「写实保真降级」（自愈第一层）：去掉照片类措辞、追加剧照/CG 措辞，
 * 观感仍是写实电影风，但远离「真人照片」判定。
 */
export function cinematicPrefix(stylePrefix: string): string {
  return stylePrefix
    .replace(/照片级|逼真|真实照片|证件照/g, '')
    + '，电影剧照质感，数字CG电影光影，虚构角色，非证件照构图'
}

/**
 * 风格词「动漫化降级」（自愈第二层兜底）：写实保真版仍被拒时，
 * 用强动漫/数字绘画措辞重出分镜图（问题在图不在提示词，软化 motion 无效）。
 * 把写实词整体替换为动漫词，并追加二次元质感收尾（Seedream 对靠后文本权重更高）。
 */
export function animeStylePrefix(stylePrefix: string): string {
  return stylePrefix
    .replace(/写实/g, '数字绘画')
    .replace(/电影感/g, '动漫插画感')
    .replace(/照片级|逼真/g, '')
    + '，赛璐璐平涂二次元角色，动漫插画质感，非真实照片'
}

/** 真人照片类拒审（图片触发的风控）的判别。 */
export function isRealPersonRejection(msg: string): boolean {
  return /may contain real person|InputImageSensitiveContentDetected/i.test(msg)
}

/**
 * **出图**侧的风控判别。跟 isRealPersonRejection 不是一回事，别混：
 *   · isRealPersonRejection → `InputImageSensitiveContentDetected`，
 *     是把**已生成的图**喂给视频模型时被判"疑似真人照片"，问题在图、改画风有救；
 *   · 这一个 → `OutputImageSensitiveContentDetected`，是文生图这一步**输出的图**
 *     本身不合规，由提示词里的外貌/装束描述触发，改画风**没用**。
 * 两者的自愈手段相反，所以必须分开判。
 */
export function isImagePolicyRejection(msg: string): boolean {
  return /OutputImageSensitiveContentDetected/i.test(msg)
}

/** 把定妆图失败翻译成「改哪里」而不是一串错误码。 */
export function explainPortraitError(name: string, msg: string): string {
  if (isImagePolicyRejection(msg)) {
    return `角色「${name}」的定妆图被方舟风控拒绝：输出图不合规。`
      + '这类拒绝是**外貌描述**触发的，换画风没用——请到剧设定页改这位角色的外貌，'
      + '把可能撞上受限形象的词换掉（特定年代的制服/装束、职务标志物、名人特征最容易中招），'
      + '再重新生成本集。原始错误：' + msg
  }
  if (/SensitiveContentDetected|PolicyViolation/i.test(msg)) {
    return `角色「${name}」的定妆图被方舟风控拒绝。请到剧设定页调整这位角色的外貌描述后重试。原始错误：` + msg
  }
  return `角色「${name}」的定妆图生成失败：${msg}`
}

/**
 * 失败分支带风控标志，形状跟 VideoWaitResult 的失败分支**刻意一致**：
 * 同一批风控码既可能在提交时当场 HTTP 400 打回，也可能等任务跑完才报，
 * 上层的自愈逻辑必须能一视同仁地接住两者（见 pipeline.ts 视频段）。
 */
export type VideoSubmitResult = { ok: true; taskId: string } | VideoFailure

/**
 * 提交一段分镜视频。
 *
 * `resolution` 由**剧集**给定，不取全局默认——一集之内所有段必须同档，
 * 混档拼出来的成片是坏的（见 types.ts 的 VIDEO_RESOLUTIONS 注释）。
 * 而且必须显式传：dsh-ark 的 client 在漏传时会主动补 '1080p'
 * （plugins/ark/src/client.ts submitVideoTask），不是服务端默认值。
 */
export async function submitShotVideo(ctx: Context, firstFrameUrl: string, lastFrameUrl: string | undefined, motionPrompt: string, duration: number, resolution: VideoResolution, signal?: AbortSignal): Promise<VideoSubmitResult> {
  try {
    const id = await arkClient(ctx).submitVideoTask({ model: VIDEO_MODEL, prompt: motionPrompt, firstFrameUrl, lastFrameUrl, duration, resolution, generateAudio: true }, signal)
    return { ok: true, taskId: id }
  } catch (e) { return videoFailure((e as Error).message) }
}

/**
 * 把方舟的风控错误翻译成可操作的中文提示。
 *
 * 实测最常见的一种：Seedream 把「写实电影感」风格画得太真，
 * 结果被 Seedance 自家风控判成真人照片而拒绝生成视频：
 *   InputImageSensitiveContentDetected.PrivacyInformation
 *   The request failed because the input image 'content[1]' 'content[2]' may contain real person.
 * 注意 content[1]/content[2] 指的是**首帧图和尾帧图**，问题在图不在提示词——
 * 所以软化 motionPrompt 那条自动重投路径对它无效，只能改画风重出图。
 */
export function explainVideoError(msg: string): string {
  if (isRealPersonRejection(msg)) {
    return '方舟风控拒绝：分镜图被判定为「疑似真人照片」，无法用于生成视频。'
      + '平台会自动改用动漫插画画风重出这两张分镜图并重投一次；'
      + '若仍失败，请把剧集的「风格词」往动漫/插画方向调整（例如把「写实电影感」改成'
      + '「日系赛璐璐动漫画风，清晰线稿」）后重新生成分镜图。原始错误：' + msg
  }
  if (/SensitiveContentDetected|PolicyViolation/i.test(msg)) {
    return '方舟风控拒绝：内容涉及敏感信息。可调整该镜的画面/运镜描述后重试。原始错误：' + msg
  }
  return msg
}

/** 两类风控失败：policyViolation = 文字触发（软化运镜可救）；
 *  imagePolicyViolation = 首尾帧图被判真人照片（只能换画风重出图）。 */
export interface VideoFailure { ok: false; error: string; policyViolation?: boolean; imagePolicyViolation?: boolean }

/**
 * 把上游错误翻译成失败结果：可读文案 + 两类风控标志。
 *
 * 提交期和等待期共用这一份判别。分开写过一次，结果提交期只回了 error、
 * 没回标志，而自愈只认标志——于是"改画风重出图"那条路在**提交即被拒**
 * 的情况下永远走不到，尽管 explainVideoError 已经向用户承诺了它会发生。
 */
export function videoFailure(msg: string): VideoFailure {
  const imagePolicyViolation = isRealPersonRejection(msg)
  return {
    ok: false,
    error: explainVideoError(msg),
    policyViolation: !imagePolicyViolation && /SensitiveContentDetected|PolicyViolation/i.test(msg),
    imagePolicyViolation,
  }
}

export type VideoWaitResult = { ok: true; videoUrl: string; requestedDuration?: number; seed?: number } | VideoFailure

export async function waitShotVideo(ctx: Context, taskId: string, timeoutMs: number, signal?: AbortSignal): Promise<VideoWaitResult> {
  try {
    const t = await arkClient(ctx).waitVideoTask(taskId, { timeoutMs, signal })
    if (!t.videoUrl) return { ok: false, error: '无视频地址' }
    return { ok: true, videoUrl: t.videoUrl, requestedDuration: t.requestedDuration, seed: t.seed }
  } catch (e) {
    return videoFailure((e as Error).message)
  }
}

/** 下载到本地留存（TOS 24h 过期后的唯一副本）。 */
export async function downloadTo(ctx: Context, url: string, localPath: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
  const { writeFile, mkdir } = await import('node:fs/promises')
  const { dirname } = await import('node:path')
  await mkdir(dirname(localPath), { recursive: true })
  await writeFile(localPath, Buffer.from(await res.arrayBuffer()))
}
