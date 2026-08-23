import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, MessageSource } from '@deepseek-ai/dsh-llm'
import type { AgentDefaultModelConfig } from '@deepseek-ai/dsh-agent-default-model'
import type { EpisodeScript, SeriesBible } from './types.js'

/**
 * 剧本生成分两步，对应「项目 = 一部剧 / 剧集 = 第 N 集」的分层：
 *
 *   1. 立项（SERIES_PROMPT）—— 一句话梗概 → 剧名、全剧主线、统一风格词、角色班底。
 *      一部剧只做一次，之后各集共用；定妆图也因此只出一次。
 *   2. 写集（EPISODE_PROMPT）—— 带着上面那份设定 + 前面各集的剧情摘要，
 *      只产出**这一集**的标题、梗概和分镜，角色只能从班底里挑。
 *
 * v1 只有一个提示词，输入是一句话、输出是一整份含角色和风格的剧本，所以每
 * 生成一集就等于新造一部剧——人物、画风、剧情全不搭。分成两步是这次修复的
 * 核心：连续性来自"第 2 步能看见第 1 步的产物和前几集演了什么"。
 */

/** 风格词的默认措辞。写实但避开「写实/照片级/逼真」——那些词会被视频侧风控误判成真人照片。 */
const DEFAULT_STYLE = '现代都市言情剧画风，电影剧照写实质感，数字CG电影光影，高细节，竖构图 9:16'

const SERIES_PROMPT = `你是竖屏AI短剧（漫剧）的总编剧。用户给一句话梗概，你要把它立项成一部**可以连着拍很多集**的剧。
严格遵守：
1. 输出纯 JSON（不要 markdown 代码块），结构：{"title","synopsis","stylePrefix","characters":[{"name","appearance"}]}
2. title 是**剧名**（不是某一集的标题），6~14 字，有钩子
3. synopsis 是全剧主线：交代人物关系、核心矛盾、以及这条线能往下走的方向，120~200 字。不要写成单集剧情
4. stylePrefix 统一写：${DEFAULT_STYLE}（用户题材明显不同时可替换风格词，但必须全片统一；**不要用「写实电影感/照片级/逼真」措辞**——会被视频侧风控误判真人照片，用「电影剧照质感」表达写实）
5. characters 是全剧班底，3~6 人，覆盖主角、对手、关键配角。appearance 只写可识别外貌锚点（发型发色、服装颜色、特征物），不写场景动作——它要在每一集里都成立，所以不能带剧情`

const EPISODE_PROMPT = `你是竖屏AI短剧（漫剧）的分集编剧。你会收到一部剧的设定、已经拍过的集数摘要，以及本集的要求。写出**这一集**的分镜。
严格遵守：
1. 输出纯 JSON（不要 markdown 代码块），结构：{"title","logline","shots":[{"characters":[],"imagePrompt","motionPrompt","duration","subtitleText"}]}
2. title 是**本集标题**（不是剧名），logline 是本集一句话梗概
3. 8~12 镜。剧情必须承接前几集的结尾，并在本集末尾留一个让人想看下一集的钩子（最后一集除外）
4. shots[].characters 只能填**角色班底里已有的名字**，一个字都不能改，也不许新造角色
5. shots[].imagePrompt 写画面本身（构图/光线/镜头/氛围）+ 用「位置+最显著特征」锚定每个出场角色；不写运镜；**有人物的镜头优先写中景、四分之三侧面或背影，减少正脸大特写**（降低真人照片误判，写实质感不变）
6. shots[].motionPrompt 写「首帧图中的人物怎么动起来」，自然连贯（用于首尾帧视频插值）
7. shots[].duration 为 5~9 的整数秒；shots[].subtitleText 为本镜台词或旁白，口语化、有爽感`

export type SeriesGenResult = { ok: true; bible: SeriesBible } | { ok: false; error: string }
export type EpisodeGenResult = { ok: true; script: EpisodeScript } | { ok: false; error: string }

/**
 * 解析运行环境配置的 provider/model：
 * COMIC_SCRIPT_PROVIDER / COMIC_SCRIPT_MODEL 成对覆盖，否则回落到
 * dsh-base 的 agent-default-model（默认 deepseek-official / deepseek-v4-flash）。
 */
function resolveTarget(ctx: Context): { provider: string; model: string } {
  const provider = process.env.COMIC_SCRIPT_PROVIDER
  const model = process.env.COMIC_SCRIPT_MODEL
  if (provider && model) return { provider, model }
  if (provider || model) {
    console.warn('[comic-studio] COMIC_SCRIPT_PROVIDER 与 COMIC_SCRIPT_MODEL 必须成对设置，已忽略半设值并使用默认模型')
  }
  const cfg: AgentDefaultModelConfig = ctx.agentDefaultModel
  const sel = cfg.currentSelection()
  return { provider: sel.provider, model: sel.model }
}

/** 跑一次补全，返回拼好的纯文本。 */
async function complete(ctx: Context, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const llm = ctx.llm
  let text = ''
  const { provider, model } = resolveTarget(ctx)
  const content: ContentBlock[] = [{ type: 'text', text: user }]
  const source: MessageSource = { kind: 'plugin', plugin: 'dsh-comic-studio' }
  const messages = [createUserMessage({ content, source })]
  const chunks = llm.stream({ provider, model, system, messages, signal })
  for await (const chunk of chunks) {
    if (chunk.type === 'text-delta') {
      text += chunk.text
    } else if (chunk.type === 'finish') {
      if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
        throw new Error(chunk.reason.failure.message)
      } else if (chunk.reason.kind === 'max-tokens') {
        throw new Error('输出被截断(max-tokens)，请稍后重试')
      }
    }
  }
  return text
}

/** JSON 解析/校验失败时最多跑几次（含首次）。 */
const MAX_JSON_ATTEMPTS = 3

/** 重来时喂回去的纠正说明。把**上一次的具体错误**摆出来，模型才知道改哪。 */
function retryNote(err: Error): string {
  return [
    '【重要：你上一次的输出无法使用】',
    `失败原因：${err.message}`,
    '请重新输出一份**完整、严格合法**的 JSON，特别注意：',
    '- 只输出 JSON 本身，不要 markdown 代码块，不要任何解释文字',
    '- 结构标点必须是**半角**：冒号 `:`、逗号 `,`、引号 `"`；中文标点只允许出现在字段的**值**里面',
    '- 每个属性名后面必须紧跟一个半角冒号',
    '- 值里面出现的双引号要转义成 \\"',
    '- 不要有多余的尾逗号，所有括号要配对闭合',
  ].join('\n')
}

/**
 * 跑一次补全并解析成结构化结果，**解析失败就带着错误原因重来**。
 *
 * 为什么必须自己重试：请求侧压根没有 JSON 模式可开——dsh-llm 的 GenerateOptions
 * 里没有 response_format 字段，格式全靠提示词自觉。模型在长输出的后段偶尔会手滑
 * （全角冒号、漏逗号、引号没转义）。单集看是小概率，但一条龙要连写十几集：按单集
 * 5% 估，12 集里至少崩一次的概率就有 46%——而写作阶段一集失败会掀掉整条一条龙
 * （autopilot.ts 阶段一是直接 throw，跟出片阶段"连挂两集才停"的策略并不一致）。
 *
 * 只有 **parse 抛的错**才重来：那些都是"输出不合要求"，把原因喂回去有救。
 * complete() 抛的错（网络失败、被暂停、max-tokens 截断）原样上抛——重试它们
 * 没有意义，被用户暂停时还接着重试更是错的。
 */
async function completeJson<T>(
  ctx: Context, system: string, user: string,
  parse: (text: string) => T,
  signal?: AbortSignal,
): Promise<T> {
  let lastError: Error | undefined
  for (let attempt = 1; attempt <= MAX_JSON_ATTEMPTS; attempt++) {
    // 上一轮解析失败之后用户可能已经点了暂停，别再白跑一次。
    signal?.throwIfAborted()
    const prompt = lastError === undefined ? user : `${user}\n\n${retryNote(lastError)}`
    const text = await complete(ctx, system, prompt, signal)
    try {
      return parse(text)
    } catch (e) {
      lastError = e as Error
      console.warn(`[comic-studio] 第 ${attempt}/${MAX_JSON_ATTEMPTS} 次输出解析失败：${lastError.message}`)
    }
  }
  throw new Error(`模型连续 ${MAX_JSON_ATTEMPTS} 次输出都无法解析，最后一次：${lastError!.message}`)
}

/** 第一步：一句话 → 全剧设定。 */
export async function generateSeriesBible(ctx: Context, oneSentence: string, signal?: AbortSignal): Promise<SeriesGenResult> {
  try {
    return { ok: true, bible: await completeJson(ctx, SERIES_PROMPT, oneSentence, parseSeriesBible, signal) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export interface EpisodeContext {
  bible: SeriesBible
  /** 本集是第几集。 */
  idx: number
  /** 本集之前每一集的摘要，按集号升序。 */
  prior: { idx: number; title: string; logline: string; lastLine: string }[]
  /** 用户对本集的额外要求，可为空（空 = 顺着前情自然往下写）。 */
  hint: string
}

/** 第二步：全剧设定 + 前情 → 本集分镜。 */
export async function generateEpisodeScript(ctx: Context, input: EpisodeContext, signal?: AbortSignal): Promise<EpisodeGenResult> {
  try {
    const names = input.bible.characters.map((c) => c.name)
    const script = await completeJson(ctx, EPISODE_PROMPT, buildEpisodePrompt(input), (t) => parseEpisodeScript(t, names), signal)
    return { ok: true, script }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** 把设定 + 前情 + 本集要求拼成一段人类可读的提示词（模型对结构化中文比 JSON 更稳）。 */
export function buildEpisodePrompt(input: EpisodeContext): string {
  const { bible, idx, prior, hint } = input
  const cast = bible.characters.map((c) => `- ${c.name}：${c.appearance}`).join('\n')
  const history = prior.length === 0
    ? '（本集是第 1 集，没有前情）'
    : prior.map((e) => `第${e.idx}集《${e.title}》：${e.logline}${e.lastLine ? `　末镜台词：「${e.lastLine}」` : ''}`).join('\n')
  return [
    `【剧名】${bible.title}`,
    `【全剧主线】${bible.synopsis}`,
    `【角色班底】\n${cast}`,
    `【前情提要】\n${history}`,
    `【本集】第 ${idx} 集`,
    `【本集要求】${hint.trim() === '' ? '顺着前情自然往下写，推进主线。' : hint.trim()}`,
  ].join('\n\n')
}

export function parseSeriesBible(text: string): SeriesBible {
  const data = extractJson(text)
  if (!Array.isArray(data.characters) || data.characters.length === 0) throw new Error('缺少角色班底 characters')
  for (const c of data.characters) {
    if (!c || typeof c.name !== 'string' || typeof c.appearance !== 'string') throw new Error('角色设定缺少 name/appearance')
  }
  const names = data.characters.map((c: { name: string }) => c.name)
  if (new Set(names).size !== names.length) throw new Error('角色班底里有重名')
  return {
    title: String(data.title ?? '未命名短剧'),
    synopsis: String(data.synopsis ?? ''),
    stylePrefix: String(data.stylePrefix ?? '') || DEFAULT_STYLE,
    characters: data.characters,
  }
}

/**
 * @param castNames - 全剧班底的名字；分镜引用班底以外的角色一律拒绝。
 *   传空数组表示不校验（仅供单元测试构造边界用例）。
 */
export function parseEpisodeScript(text: string, castNames: string[] = []): EpisodeScript {
  const data = extractJson(text)
  if (!Array.isArray(data.shots) || data.shots.length < 4 || data.shots.length > 13) throw new Error('分镜数须在 4~13 之间')
  const cast = new Set(castNames)
  for (let i = 0; i < data.shots.length; i++) {
    const s = data.shots[i]
    if (typeof s.imagePrompt !== 'string' || typeof s.motionPrompt !== 'string' || typeof s.subtitleText !== 'string') throw new Error(`第 ${i + 1} 镜字段缺失（需要 imagePrompt/motionPrompt/subtitleText 字符串）`)
    if (typeof s.duration !== 'number' || s.duration < 1 || s.duration > 30) throw new Error(`第 ${i + 1} 镜时长非法：${s.duration}`)
    if (!Array.isArray(s.characters)) throw new Error(`第 ${i + 1} 镜 characters 缺失`)
    if (cast.size > 0) {
      for (const name of s.characters) {
        if (!cast.has(name)) throw new Error(`第 ${i + 1} 镜引用了班底之外的角色「${name}」`)
      }
    }
  }
  return {
    title: String(data.title ?? '未命名'),
    logline: String(data.logline ?? ''),
    shots: data.shots,
  }
}

function extractJson(text: string): any {
  const cleaned = text.replace(/```json|```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型输出中找不到 JSON')
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch (e) {
    throw new Error('模型输出 JSON 解析失败: ' + (e as Error).message)
  }
}
