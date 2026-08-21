/**
 * dsh-image-reader —— 让纯文本对话模型也能「看图」。
 *
 * 注册 image_describe 工具：把本地图片文件或 http(s) 图片 URL 交给
 * 火山方舟的豆包视觉模型（chat/completions），返回详细文字描述。
 * 挂在宿主组合里，部署内所有会话共享。
 */

import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'dsh-image-reader'

// inject 必须把用到的服务全列上：本插件除了 tools 还要用 ctx.fs 读本地图片。
// 只写 ['tools'] 时 Cordis 不会等 fs 就绪就调用 apply，导致 ctx.get('fs')
// 拿到 undefined、工具被永久跳过（且不会重试）。
export const inject = ['tools', 'fs']

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'
const DEFAULT_MODEL = 'doubao-seed-2-1-turbo-260628'
const MAX_IMAGE_BYTES = 15 * 1024 * 1024

const DEFAULT_PROMPT = [
  '请仔细查看这张图片并给出详细描述，用中文回答，结构如下：',
  '1. 画面整体内容与主题',
  '2. 主要对象/人物：外貌、表情、动作、服饰（如有）',
  '3. 场景与环境细节',
  '4. 构图、光线与色调',
  '5. 画面中的文字（如有，请逐字转录，注明位置）',
  '6. 其它值得注意的细节',
  '请写得具体、直观，让看不到图片的人也能在脑中还原画面。',
].join('\n')

function sniffMediaType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif'
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return undefined
}

function bytesToBase64(bytes) {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return Buffer.from(bin, 'binary').toString('base64')
}

function imageSize(bytes, mediaType) {
  try {
    if (mediaType === 'image/png' && bytes.length >= 24) {
      return {
        width: ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0,
        height: ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0,
      }
    }
    if (mediaType === 'image/gif' && bytes.length >= 10) {
      return {
        width: bytes[6] | (bytes[7] << 8),
        height: bytes[8] | (bytes[9] << 8),
      }
    }
  } catch (e) { /* 尺寸解析失败不影响主流程 */ }
  return {}
}

async function readLocalBytes(fs, source, signal) {
  const target = await fs.resolve(source, { signal })
  const info = await fs.stat(target, signal)
  if (info === undefined) throw new Error('本地文件不存在: ' + source)
  if (info.type !== 'file') throw new Error('目标不是普通文件: ' + source)
  if (info.size !== undefined && info.size > MAX_IMAGE_BYTES) {
    throw new Error('图片超过 15MB 上限（实际约 ' + Math.round(info.size / 1024 / 1024 * 10) / 10 + 'MB）')
  }
  return fs.readBytes(target, signal, MAX_IMAGE_BYTES)
}

async function readUrlBytes(url, signal) {
  const res = await fetch(url, {
    signal,
    redirect: 'follow',
    headers: { 'user-agent': 'dsh-image-reader' },
  })
  if (!res.ok) throw new Error('下载图片失败 (HTTP ' + res.status + '): ' + url)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.length === 0) throw new Error('下载内容为空，URL 可能不是图片或需要鉴权')
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('图片超过 15MB 上限，无法处理')
  return bytes
}

async function askVision(bytes, mediaType, prompt, model, baseUrl, signal) {
  const apiKey = process.env.ARK_API_KEY ?? ''
  if (!apiKey) {
    throw new Error('未配置 ARK_API_KEY：请在 .env 或环境中为 dsh 进程导出 ARK_API_KEY（与 ark 图像/视频插件共用同一把密钥）后重启')
  }
  const res = await fetch(baseUrl + '/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: 'data:' + mediaType + ';base64,' + bytesToBase64(bytes) } },
        ],
      }],
      max_tokens: 4096,
      temperature: 0.3,
    }),
  })
  if (!res.ok) {
    const raw = await res.text()
    let detail = raw.slice(0, 300)
    try {
      const p = JSON.parse(raw)
      if (p.error?.message) detail = `${p.error.code ?? ''} ${p.error.message}`.trim()
    } catch (e) { /* 非 JSON 错误体，用原文 */ }
    throw new Error('视觉模型接口失败 (HTTP ' + res.status + '): ' + detail)
  }
  const data = await res.json()
  const message = data?.choices?.[0]?.message
  let text = ''
  if (message && typeof message.content === 'string') text = message.content
  else if (message && Array.isArray(message.content)) {
    text = message.content.filter((p) => p && p.type === 'text').map((p) => p.text).join('')
  }
  if (!text) {
    throw new Error('视觉模型没有返回文本: ' + JSON.stringify(data).slice(0, 300))
  }
  return text
}

export function apply(ctx) {
  // 声明了 inject 后这里必定就绪；保留兜底判断，但降级为「只支持 URL」
  // 而不是整个工具不注册——读 URL 那条分支本来就不依赖 fs。
  const fs = ctx.get('fs')
  if (fs === undefined) {
    console.warn('[dsh-image-reader] fs 服务不可用，image_describe 仅支持 http(s) URL，本地路径会报错')
  }

  // ctx.tools.register 的注册是可回收的 effect——插件卸载时自动注销。
  ctx.tools.register(defineTool({
    name: 'image_describe',
    description:
      '把一张图片交给视觉模型，返回详细的文字描述。当前对话模型是纯文本模型、无法直接查看图片，凡是需要「看图」的任务'
      + '（本地图片文件、http(s) 图片 URL，如分镜图、截图、照片）都先用本工具转成文字。'
      + 'source 支持本地路径（绝对路径或相对工作区的路径）和 URL；prompt 可提出具体问题，例如「图片里的文字是什么」「描述这个人物的外貌」。'
      + '默认使用豆包视觉模型（需 ARK_API_KEY），可用 model 参数覆盖模型 id。',
    parameters: {
      source: { type: 'string', required: true, description: '图片的本地路径（绝对路径或相对工作区的路径）或 http(s) URL' },
      prompt: { type: 'string', description: '希望视觉模型回答的具体问题或描述要求；缺省时返回结构化全面描述' },
      model: {
        type: 'string',
        description: '覆盖默认视觉模型 id：默认 doubao-seed-2-1-turbo-260628（快），doubao-seed-2-1-pro-260628 更细致但更慢',
      },
      baseUrl: { type: 'string', description: '覆盖方舟 API 基址，默认 https://ark.cn-beijing.volces.com/api/v3' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          description: { type: 'string', description: '视觉模型生成的图片文字描述' },
          model: { type: 'string', description: '实际使用的视觉模型 id' },
          mediaType: { type: 'string', description: '识别的图片格式' },
          bytes: { type: 'integer', description: '图片字节数' },
          width: { type: 'integer', description: '图片宽度（像素，可解析时）' },
          height: { type: 'integer', description: '图片高度（像素，可解析时）' },
          source: { type: 'string', description: '图片来源' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.description }],
    },
    timeoutMs: 300000,
    async execute(args, exec) {
      const source = String(args.source ?? '').trim()
      if (source.length === 0) throw new Error('source 不能为空')
      const prompt = args.prompt ? String(args.prompt) : DEFAULT_PROMPT
      const model = args.model ? String(args.model) : DEFAULT_MODEL
      const baseUrl = (args.baseUrl ? String(args.baseUrl) : process.env.ARK_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
      const isUrl = /^https?:\/\//i.test(source)
      if (!isUrl && fs === undefined) {
        throw new Error('fs 服务不可用，无法读取本地图片；请改用 http(s) URL')
      }
      const bytes = isUrl ? await readUrlBytes(source, exec.signal) : await readLocalBytes(fs, source, exec.signal)
      if (bytes.length === 0) throw new Error('图片内容为空')
      const mediaType = sniffMediaType(bytes)
      if (mediaType === undefined) {
        throw new Error('无法识别的图片格式（支持 png/jpeg/gif/webp），该文件可能不是图片')
      }
      const size = imageSize(bytes, mediaType)
      const description = await askVision(bytes, mediaType, prompt, model, baseUrl, exec.signal)
      const result = { description, model, mediaType, bytes: bytes.length, source }
      if (size.width !== undefined) {
        result.width = size.width
        result.height = size.height
      }
      return result
    },
  }))

  console.log('[dsh-image-reader] 工具已注册: image_describe（默认视觉模型 ' + DEFAULT_MODEL + '）')
}
