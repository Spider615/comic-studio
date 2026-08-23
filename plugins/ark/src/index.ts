/**
 * dsh-ark —— 火山方舟生成能力（文生图 Seedream + 图生视频 Seedance）。
 *
 * 对应 pipeline 文档的第 2、3 步：
 *   剧本 → **分镜图(Seedream)** → **视频段(Seedance 首尾帧, generate_audio=true)** → 剪映草稿
 *
 * 工具切分刻意做成「提交」与「等待」两步，而不是一个阻塞到底的大工具：
 * pipeline 文档要求「所有视频并行一口气做」，分开后 agent 可以先把 N 个任务全提交，
 * 再用一次 ark_video_wait 等全部完成——一次工具调用等 N 个任务，不浪费对话轮次。
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ArkClient, ArkError, DEFAULT_BASE_URL } from './client.js'
import { readMp4Duration } from './mp4.js'

/** 只声明用到的那部分存储能力，不 import dsh-object-storage（保持软依赖，缺它照常工作）。 */
interface StorageLike {
  publishBytes(key: string, body: Buffer, contentType?: string): Promise<string>
  /** 对外基址能否被外部服务拉到；决定镜像 URL 能不能回传给方舟 */
  readonly publiclyReachable: boolean
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    ark: ArkService
    objectStorage?: StorageLike
  }
}

const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL ?? 'doubao-seedream-4-0-250828'
const VIDEO_MODEL = process.env.ARK_VIDEO_MODEL ?? 'doubao-seedance-2-0-mini-260615'

/** 一个角色的定妆档案。 */
interface CharacterProfile {
  name: string
  /** 交给方舟当参考图的地址——必须是方舟服务端能拉到的 */
  refUrl: string
  /** 镜像副本，用于留存；存储不公网可达时与 refUrl 不同 */
  archiveUrl: string
  appearance: string
}

export default class ArkService extends Service {
  static inject = ['tools']

  readonly client: ArkClient
  private readonly hasKey: boolean
  /**
   * SessionId → 角色名 → 定妆档案。
   *
   * 为什么要有这个：角色一致性靠的是每个分镜都带上定妆图当参考，
   * 但如果指望模型自己记住并逐次贴 URL，几十个分镜里必然会漏。
   * 所以模型只负责说「这一镜有谁」（这是它本来就知道的判断），
   * 由代码负责把名字翻译成参考图 URL（这是不该占它注意力的记账）。
   */
  private readonly casts = new Map<string, Map<string, CharacterProfile>>()

  constructor(ctx: Context) {
    super(ctx, 'ark')

    const apiKey = process.env.ARK_API_KEY ?? ''
    this.hasKey = Boolean(apiKey)
    this.client = new ArkClient({
      baseUrl: process.env.ARK_BASE_URL ?? DEFAULT_BASE_URL,
      apiKey,
      // 实测文生图单次要 ~87 秒，120s 太贴边；留足余量避免误判超时。
      timeoutMs: Number(process.env.ARK_TIMEOUT_MS ?? 300_000),
    })

    const names = this.registerTools(ctx)
    console.log(`[dsh-ark] 已注册 ${names.length} 个工具: ${names.join(', ')}（图=${IMAGE_MODEL} 视频=${VIDEO_MODEL}）`)

    if (!this.hasKey) {
      console.warn('[dsh-ark] 未设置 ARK_API_KEY —— 所有生成调用都会失败。到火山方舟控制台取密钥后 export 即可。')
    }
  }

  private assertKey() {
    if (!this.hasKey) {
      throw new Error('未配置 ARK_API_KEY，无法调用火山方舟。请设置该环境变量后重启 dsh。')
    }
  }

  /**
   * 把远端素材镜像进对象存储，做归档。
   *
   * ⚠️ 实测踩过的坑：**镜像 URL 不能无条件回传给方舟**。
   * 参考图和首帧图都是方舟**服务端**去下载的，本机 MinIO 的
   * `127.0.0.1:9000` 对它而言是它自己，报 `connection refused`。
   * 所以这里返回两个地址，调用方按用途选：
   *   - `archiveUrl`：镜像副本，用于长期留存和本机流程
   *   - `feedbackUrl`：可以安全交回给方舟的地址（存储不公网可达时就是原始 URL）
   */
  private async mirror(url: string, key: string): Promise<{
    archiveUrl: string
    feedbackUrl: string
    mirrored: boolean
    /** 下载到的原始字节；调用方可据此解析真实时长，避免二次下载 */
    bytes?: Buffer
    error?: string
  }> {
    const storage = this.ctx.get('objectStorage')
    if (!storage) return { archiveUrl: url, feedbackUrl: url, mirrored: false, error: '未挂载对象存储插件' }
    try {
      const res = await fetch(url)
      if (!res.ok) return { archiveUrl: url, feedbackUrl: url, mirrored: false, error: `源地址 HTTP ${res.status}` }
      const buf = Buffer.from(await res.arrayBuffer())
      const mirroredUrl = await storage.publishBytes(key, buf, res.headers.get('content-type') ?? undefined)
      return {
        archiveUrl: mirroredUrl,
        feedbackUrl: storage.publiclyReachable ? mirroredUrl : url,
        mirrored: true,
        bytes: buf,
      }
    } catch (cause) {
      return { archiveUrl: url, feedbackUrl: url, mirrored: false, error: (cause as Error).message }
    }
  }

  private cast(sessionId: string | undefined): Map<string, CharacterProfile> {
    const key = sessionId ?? '__default__'
    let m = this.casts.get(key)
    if (!m) { m = new Map(); this.casts.set(key, m) }
    return m
  }

  /** 把角色名解析成定妆图 URL；名字不存在时报错并列出已有的，避免模型瞎猜。 */
  private resolveCharacters(sessionId: string | undefined, names: string[]): string[] {
    const cast = this.cast(sessionId)
    return names.map((n) => {
      const p = cast.get(n)
      if (!p) {
        const known = [...cast.keys()]
        throw new Error(
          `角色「${n}」还没建档。`
          + (known.length ? `已建档的有：${known.join('、')}。` : '当前一个角色都没建档。')
          + '先用 ark_character_create 建档再引用。',
        )
      }
      return p.refUrl
    })
  }

  private registerTools(ctx: Context): string[] {
    ctx.tools.register(defineTool({
      name: 'ark_character_create',
      description:
        '为一个角色生成定妆图并建档。**开拍前必须先给每个出场角色建档。**'
        + '之后 ark_image_generate 只要点名这个角色，就会自动带上定妆图当参考，保证跨分镜是同一张脸。'
        + '外貌描述要写死可识别的特征（发型、发色、特殊标记、服装），不要写场景和动作。'
        + '也可以用 from_image_url 直接把已有的角色图建档，跳过生成。',
      parameters: {
        name: { type: 'string', required: true, description: '角色名，后续分镜用它点名，如「林小雨」' },
        appearance: { type: 'string', required: true, description: '外貌特征描述，越具体越好' },
        from_image_url: { type: 'string', description: '已有角色图 URL；给了就不再生成' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.ark
        const cast = self.cast(exec.agent?.id)

        let sourceUrl: string
        if (args.from_image_url) {
          sourceUrl = args.from_image_url
        } else {
          self.assertKey()
          // 定妆图模板：白底 + 正面 + 半身，特征最容易被后续参考提取。
          const urls = await self.client.generateImage({
            model: IMAGE_MODEL,
            prompt: `${args.appearance} 正面半身像，纯白背景，角色设定图，光线均匀，五官清晰可辨。`,
            size: '2K',
            signal: exec.signal,
          })
          sourceUrl = urls[0]!
        }

        // 必须镜像：方舟返回的 URL 带时效，而定妆图要被后续每个分镜反复引用。
        const safe = args.name.replace(/[^\w一-龥-]/g, '_')
        const m = await self.mirror(sourceUrl, `characters/${encodeURIComponent(safe)}.png`)

        cast.set(args.name, {
          name: args.name,
          refUrl: m.feedbackUrl,      // 方舟要能拉到
          archiveUrl: m.archiveUrl,   // 我们自己留存
          appearance: args.appearance,
        })

        const note = !m.mirrored
          ? '（⚠️ 未镜像，原链接过期后角色参考会失效）'
          : m.feedbackUrl === m.archiveUrl
            ? '（已镜像，参考图走镜像地址）'
            : '（已镜像留存；但对象存储非公网可达，参考图仍用方舟原链接——原链接过期后需重新建档）'
        return `角色「${args.name}」已建档${note}\n  留存：${m.archiveUrl}\n`
          + `后续 ark_image_generate 用 characters: ["${args.name}"] 点名即可，无需重复描述外貌。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'ark_character_list',
      description: '列出本会话已建档的角色，用于开拍前核对。',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(_args, exec) {
        const cast = ctx.ark.cast(exec.agent?.id)
        if (cast.size === 0) return '还没有任何角色建档。用 ark_character_create 建档。'
        return [...cast.values()]
          .map((p, i) => `${i + 1}. ${p.name} —— ${p.appearance.slice(0, 40)}\n   ${p.refUrl}`)
          .join('\n')
      },
    }))

    ctx.tools.register(defineTool({
      name: 'ark_image_generate',
      description:
        '生成一张分镜图。提示词描述画面本身（构图、光线、镜头、氛围），'
        + '不要写运镜——运镜属于后面生成视频那一步。'
        + '**有角色出场时必须用 characters 点名**，会自动带上各自定妆图当参考。'
        + '实测证明只靠文字描述外貌压不住一致性，跨分镜会变成另一个人。\n'
        + '写提示词的规则随出场人数而变（实测结论）：\n'
        + '· 只有一个角色时：**不要**描述外貌，只写在做什么、在哪、什么氛围，'
        + '避免文字描述和参考图互相打架。\n'
        + '· 两个及以上角色时：**必须**用「位置 + 最显著特征」把每个人锚定，'
        + '否则模型不知道哪张参考图对应画面里的哪个人。'
        + '例：「左侧是短黑发别红发夹的女孩，右侧是浅棕长发戴眼镜的女孩，两人面对面坐着」。\n'
        + '返回图片 URL，可直接作为 ark_video_submit 的首帧/尾帧。',
      parameters: {
        prompt: { type: 'string', required: true, description: '画面提示词；角色外貌交给 characters，这里只写在做什么、在哪、什么氛围' },
        characters: {
          type: 'array', items: { type: 'string' },
          description: '本镜出场角色名（须已用 ark_character_create 建档），会自动附上各自定妆图',
        },
        reference_image_urls: {
          type: 'array', items: { type: 'string' },
          description: '额外参考图 URL（场景参考、构图参考等），与 characters 合并使用',
        },
        size: { type: 'string', description: '尺寸，默认 2K' },
        watermark: { type: 'boolean', description: '是否加水印，默认 false。成片不要开' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      isConcurrencySafe: () => true,   // 允许同一轮并行出多张分镜图
      async execute(args, exec) {
        const self = ctx.ark
        self.assertKey()

        const charRefs = self.resolveCharacters(exec.agent?.id, args.characters ?? [])
        const refs = [...charRefs, ...(args.reference_image_urls ?? [])]

        const urls = await self.client.generateImage({
          model: IMAGE_MODEL,
          prompt: args.prompt,
          referenceImageUrls: refs,
          size: args.size,
          watermark: args.watermark,
          signal: exec.signal,
        })
        const stamped = `${exec.callId}`.replace(/[^\w-]/g, '').slice(0, 24)
        // 分镜图之后要当 ark_video_submit 的首帧交回方舟，所以给 feedbackUrl。
        const m = await self.mirror(urls[0]!, `frames/${stamped}.png`)

        const refNote = args.characters?.length
          ? `（已带 ${args.characters.join('、')} 的定妆图作参考）`
          : refs.length ? `（带了 ${refs.length} 张参考图）`
          : '（⚠️ 无参考图——若画面有角色，跨分镜大概率不是同一张脸）'
        return `分镜图已生成${refNote}：${m.feedbackUrl}`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'ark_video_submit',
      description:
        '提交一段图生视频任务（豆包 Seedance，首尾帧模式），立即返回任务 id，不等待。'
        + '要并行生成多段就连续多次调用本工具，最后用 ark_video_wait 一次性等全部完成。'
        + '提示词写"画面里的人/物怎么动起来"，要自然连贯，参照首帧图的实际内容来写。'
        + '注意：**画幅由首帧图决定，这里不能指定**——竖屏漫剧要在生成首帧图那步就定成竖构图。',
      parameters: {
        prompt: { type: 'string', required: true, description: '运动描述，例如「首帧图中的人物起身走向左侧，一镜到底」' },
        first_frame_url: { type: 'string', required: true, description: '首帧图 URL（通常来自 ark_image_generate）' },
        last_frame_url: { type: 'string', description: '尾帧图 URL；给了才是真正的首尾帧插值' },
        duration: { type: 'integer', description: '时长(秒)。分镜时长在这里定死，后面拼时间轴要用' },
        resolution: { type: 'string', description: '分辨率，默认 1080p（不指定时服务端只给 720p）' },
        generate_audio: { type: 'boolean', description: '让模型同时生成音轨，默认 true' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const self = ctx.ark
        self.assertKey()
        const id = await self.client.submitVideoTask({
          model: VIDEO_MODEL,
          prompt: args.prompt,
          firstFrameUrl: args.first_frame_url,
          lastFrameUrl: args.last_frame_url,
          duration: args.duration,
          // 画幅不在这里定——首尾帧模式下服务端会拒绝 ratio，画幅随首帧图。
          resolution: args.resolution,
          generateAudio: args.generate_audio ?? true,
        }, exec.signal)
        return `视频任务已提交：${id}（时长 ${args.duration ?? '默认'}秒）。全部提交完后用 ark_video_wait 等待。`
      },
    }))

    ctx.tools.register(defineTool({
      name: 'ark_video_wait',
      description:
        '等待一批视频任务全部完成，返回各自的成片 URL（按传入顺序）。'
        + '内部每 10 秒轮询一次，视频生成通常要几分钟。'
        + '部分失败不会中断其余任务，会在结果里逐条标明。',
      parameters: {
        task_ids: {
          type: 'array', required: true,
          description: 'ark_video_submit 返回的任务 id 列表',
          items: { type: 'string' },
        },
        timeout_minutes: { type: 'integer', description: '单个任务最长等待分钟数，默认 20' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.ark
        self.assertKey()
        const timeoutMs = (args.timeout_minutes ?? 20) * 60_000

        // 全部并行等待：单个失败不拖垮其余，逐条报告。
        const results = await Promise.all(args.task_ids.map(async (id, i) => {
          try {
            const t = await self.client.waitVideoTask(id, { timeoutMs, signal: exec.signal })
            // 镜像在这里是**必须**而非可选：方舟成片 URL 带 X-Tos-Expires=86400（24h）
            // 且 X-Tos-Max-Requests=100（最多下载 100 次），草稿反复引用必然失效。
            const m = await self.mirror(t.videoUrl!, `clips/${id}.mp4`)
            // 真实时长 ≠ 请求时长（实测请求 5s 得到 5.056s）。排时间轴必须用实际值，
            // 否则十几个分镜累积下来字幕会和画面明显错位。
            const realDuration = m.bytes ? readMp4Duration(m.bytes) : null
            return {
              i, ok: true as const,
              url: m.archiveUrl,
              mirrored: m.mirrored,
              mirrorError: m.error,
              requested: t.requestedDuration,
              duration: realDuration,
              seed: t.seed,
            }
          } catch (cause) {
            return { i, ok: false as const, error: (cause as Error).message }
          }
        }))

        const ok = results.filter((r) => r.ok)
        const bad = results.filter((r) => !r.ok)

        const lines = [`${ok.length}/${results.length} 段视频完成。`]
        for (const r of results) {
          if (!r.ok) { lines.push(`  ${r.i + 1}. ✗ ${r.error}`); continue }
          const dur = r.duration != null ? `${r.duration.toFixed(3)}s` : '时长未知'
          const drift = (r.duration != null && r.requested != null && Math.abs(r.duration - r.requested) > 0.01)
            ? `（请求 ${r.requested}s，实际偏差 ${((r.duration - r.requested) * 1000).toFixed(0)}ms）` : ''
          lines.push(`  ${r.i + 1}. ${dur}${drift} seed=${r.seed ?? '?'}\n     ${r.url}`)
          if (!r.mirrored) {
            lines.push(`     ⚠️ 未镜像（${r.mirrorError ?? '未知原因'}）——此链接 24 小时后失效、且最多下载 100 次`)
          }
        }
        lines.push('把上面的**实际时长**原样传给 draft_add_scene，不要用请求时长，否则时间轴会累积漂移。')
        if (bad.length) lines.push('失败的分镜需要重新 ark_video_submit；成功的不用重做。')
        return lines.join('\n')
      },
    }))

    ctx.tools.register(defineTool({
      name: 'ark_video_status',
      description: '查单个视频任务的当前状态，不等待。用于排查卡住的任务或超时后回查。',
      parameters: {
        task_id: { type: 'string', required: true, description: '任务 id' },
      },
      output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
      async execute(args, exec) {
        const self = ctx.ark
        self.assertKey()
        const t = await self.client.getVideoTask(args.task_id, exec.signal)
        if (t.status === 'succeeded') return `已完成：${t.videoUrl}`
        if (t.status === 'failed') return `已失败：${t.error ?? '未提供原因'}`
        return `进行中：status=${t.status}`
      },
    }))

    return [
      'ark_character_create', 'ark_character_list', 'ark_image_generate',
      'ark_video_submit', 'ark_video_wait', 'ark_video_status',
    ]
  }
}

export { ArkError }
