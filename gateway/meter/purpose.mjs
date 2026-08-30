/**
 * 「这笔钱花在哪」—— 从请求内容判定用途，并留一段摘要。
 *
 * ── 判定的原则：认得出才归类，认不出**留空**  ────────────────────────
 * 每一条规则都对应一处**读过的源码**，不是猜的措辞：
 *   · 定妆图的模板在 plugins/comic-studio/src/ark-adapter.ts 的
 *     createCharacterPortrait 里写死；
 *   · 立项 / 写集的两段 system 在 src/llm-script.ts 的 SERIES_PROMPT 和
 *     EPISODE_PROMPT 里写死。
 * 除此之外的 LLM 调用（对话、会话标题、上下文压缩、subagent……）共用同一条
 * 通道、system 各不相同，硬编一堆特征串去分它们，迟早会把 A 认成 B。所以
 * 一律归到「对话/其他」，**用摘要说话**——summary 里就是那次请求的 system
 * 开头和最后一句用户输入，看一眼就知道是什么。
 *
 * 宁可显示「对话（system: You are an AI agent…）」，也不要显示一个错的分类。
 */

/** 用途码 → 中文名。管理页直接用这张表，不在前端另写一份。 */
export const PURPOSE_LABELS = {
  portrait: '角色定妆图',
  'shot-image': '分镜图',
  'shot-video': '分镜视频',
  vision: '看图（视觉模型）',
  'series-bible': '立项（全剧设定）',
  'episode-script': '写剧本（分集）',
  chat: '对话/其他',
  search: '联网搜索',
  unknown: '未识别的调用',
}

/** 摘要留多长。够看出是什么，又不至于把整段提示词搬进账本。 */
const SUMMARY_LIMIT = 140

/** 压成一行，去掉换行和多余空白，截断。 */
export function clip(text, limit = SUMMARY_LIMIT) {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim()
  return one.length <= limit ? one : `${one.slice(0, limit)}…`
}

/**
 * 从一段 JSON 文本里抠出某个字符串字段的值。
 *
 * 为什么不 JSON.parse：这个函数也要用在**被截断的**请求体上（大请求只读了
 * 前 64KB），那种文本 parse 不了。所以是逐字符扫，遇到未转义的引号收尾。
 * @param text 原始 JSON 文本（可以是不完整的）。
 * @param from 从哪个下标开始找。
 * @returns 解好转义的字符串；找不到返回 ''。
 */
function readStringField(text, key, from = 0) {
  const needle = `"${key}":`
  let i = text.indexOf(needle, from)
  if (i === -1) return ''
  i += needle.length
  while (i < text.length && (text[i] === ' ' || text[i] === '\n')) i += 1
  if (text[i] !== '"') return ''
  i += 1
  let out = ''
  while (i < text.length && out.length < SUMMARY_LIMIT * 3) {
    const ch = text[i]
    if (ch === '\\') {
      const next = text[i + 1]
      if (next === 'n' || next === 'r' || next === 't') out += ' '
      else if (next === 'u') { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16) || 32); i += 4 }
      else out += next ?? ''
      i += 2
      continue
    }
    if (ch === '"') return out
    out += ch
    i += 1
  }
  return out
}

/**
 * 从某个下标之后读出这条消息的文字。
 *
 * content 有**两种**形状，都得认：
 *   · 纯文本消息是字符串   —— `"content":"你好"`
 *   · 带图 / Anthropic 块格式是数组 —— `"content":[{"type":"text","text":"你好"},…]`
 * 只认第一种的话，带图的对话和联网搜索（它的 content 一定是数组）会拿到空
 * 摘要——而那恰恰是最需要摘要的两种。
 */
function messageText(text, from) {
  const direct = readStringField(text, 'content', from)
  if (direct) return direct
  // 数组形状：取块里的第一段 text。
  return readStringField(text, 'text', from)
}

/** 找 `"role":"<role>"` 之后最近的那条消息文字。 */
function contentOfRole(text, role) {
  const at = text.indexOf(`"role":"${role}"`)
  if (at === -1) return ''
  return messageText(text, at)
}

/** 最后一条 user 消息的文字。 */
function lastUserContent(text) {
  const at = text.lastIndexOf('"role":"user"')
  if (at === -1) return ''
  return messageText(text, at)
}

/**
 * 方舟出图：定妆图还是分镜图。
 *
 * 判据是 ark-adapter.ts 的 createCharacterPortrait 写死的那段模板措辞；
 * 分镜图走 generateShotImage，提示词是模型写的，没有固定特征——所以是
 * 「不是定妆图就是分镜图」，不是两边各认各的。
 */
export function classifyArkImage(request) {
  const prompt = String(request?.prompt ?? '')
  const isPortrait = prompt.includes('四分之三侧面半身像') && prompt.includes('虚构角色设定')
  return { purpose: isPortrait ? 'portrait' : 'shot-image', summary: clip(prompt) }
}

/** 方舟出片。提示词就是运镜描述，直接当摘要。 */
export function classifyArkVideo(request) {
  return { purpose: 'shot-video', summary: clip(request?.prompt ?? '') }
}

/**
 * 方舟 `/chat/completions`（视觉模型）。
 * 目前只有 plugins/image-reader 会走这条：把图交给模型转成文字。
 */
export function classifyArkChat(request) {
  const first = request?.messages?.[0]?.content
  const text = Array.isArray(first) ? (first.find((b) => b?.type === 'text')?.text ?? '') : String(first ?? '')
  return { purpose: 'vision', summary: clip(text) }
}

/**
 * DeepSeek 文本。
 * @param head 请求体的前若干字节（可能是截断的 JSON）。
 */
export function classifyDeepSeekText(head) {
  const system = contentOfRole(head, 'system')
  const user = lastUserContent(head)

  // 这两条对应 llm-script.ts 里写死的两段 system，认得准。
  let purpose = 'chat'
  if (system.includes('总编剧')) purpose = 'series-bible'
  else if (system.includes('分集编剧')) purpose = 'episode-script'

  // 归到「对话/其他」的那些，摘要要顶事：system 开头说明是哪种内部调用
  // （会话标题、上下文压缩、subagent 各有各的 system），最后一句 user
  // 说明用户当时在问什么。
  const parts = []
  if (purpose === 'chat' && system) parts.push(`system: ${clip(system, 60)}`)
  if (user) parts.push(clip(user, purpose === 'chat' ? 70 : 120))
  return { purpose, summary: clip(parts.join(' / ')) }
}

/** 联网搜索。请求体里 user 那句就是 `Perform a web search for the query: …`。 */
export function classifySearch(head) {
  const user = lastUserContent(head)
  const q = /web search for the query:\s*(.*)$/i.exec(user)?.[1] ?? user
  return { purpose: 'search', summary: clip(q) }
}
