// 与 spec 4.2 表结构一一对应
//
// ── 项目 / 剧集的分层（v2 起）────────────────────────────────────────
// 项目 = **一部剧**：剧名、全剧设定、统一风格词、角色班底（含定妆图）。
// 剧集 = 这部剧的**第 N 集**：本集标题、本集梗概、本集分镜与产物。
//
// v1 把剧名 / 风格词 / 角色全挂在剧集上，等于"一集就是一部独立的剧"——
// 新开一集是白纸一张，角色要重新定妆，第 2 集跟第 1 集毫无关系。
// v2 把这三样提到项目层：一部剧的班底与画风只定一次，各集共用；
// 定妆图也只出一次，跨集人物才可能长得一样。
/**
 * 视频分辨率档。**一集之内必须全段一致**——成片是 concat + `-c copy` 流拷贝
 * 拼起来的（ffmpeg-render.ts），混着拼出来的 mp4 里会同时存在两种尺寸的帧，
 * 容器头却只声明其中一种，播放器和平台转码器的行为都不可预测。
 * 所以这个值挂在**剧集**上，而不是"点一次生成选一次"的临时参数：
 * runResume 断点续跑和 shotRetry 单段重出都要读到同一个值。
 */
export const VIDEO_RESOLUTIONS = ['720p', '1080p'] as const
export type VideoResolution = typeof VIDEO_RESOLUTIONS[number]
export function isVideoResolution(v: string): v is VideoResolution {
  return (VIDEO_RESOLUTIONS as readonly string[]).includes(v)
}

/**
 * 新建剧集的默认档。720p 是成本考量：方舟视频按分辨率档计价，1080p 的像素量
 * 是它的 2.25 倍，而竖屏漫剧发短视频平台 720x1280 足够。
 * 已存在的剧集不受这个值影响——它们各自记着自己那一档。
 *
 * ⚠️ ARK_VIDEO_RESOLUTION 只在单实例直跑（`npm run web`）时有效：网关是按
 * 白名单拼子进程环境的，这个名字不在 gateway/config.mjs 的 PASSTHROUGH_ENV_NAMES
 * 里，所以网关后面恒为下面的字面量。
 */
export const DEFAULT_VIDEO_RESOLUTION: VideoResolution =
  isVideoResolution(process.env.ARK_VIDEO_RESOLUTION ?? '') ? process.env.ARK_VIDEO_RESOLUTION as VideoResolution : '720p'

export type ShotStatus = 'pending' | 'image_ready' | 'video_ready' | 'failed'
export type RunStage = 'images' | 'videos' | 'bgm' | 'draft' | 'mp4' | 'repair'
/** paused 与 cancelled 的区别：paused 可用 runResume 从断点继续（流水线幂等，
 *  已完成的角色/分镜自动跳过），cancelled 不再继续。 */
export type RunStatus = 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'

/** 角色属于**项目**（全剧班底），不属于某一集。 */
export interface CharacterRow { id: string; projectId: string; name: string; appearance: string; refUrl: string | null; archiveUrl: string | null; status: string; error: string | null }
export interface ShotRow {
  id: string; episodeId: string; idx: number; characters: string[];
  /** 场景：地点、时段、光线、陈设。 */
  scene: string;
  /** 人物与人物之间：谁在画框哪侧、相距多远、朝向、谁在前景谁在纵深处。 */
  blocking: string;
  /** 人物与场景之间：把人锚在具体物件上（坐在沙发左端 / 背抵窗框）。 */
  anchor: string;
  /** 上面三段拼起来的成品，喂给出图模型的就是它。**派生值**，别手改——
   *  改三段、由 composeImagePrompt 重拼。v4 之前的老数据整段留在 scene 里。 */
  imagePrompt: string; motionPrompt: string; duration: number;
  subtitleText: string; subtitleSize: number; subtitleColor: string;
  imageUrl: string | null; videoUrl: string | null; videoActualDuration: number | null;
  status: ShotStatus; error: string | null; retryCount: number; seed: string | null
}
/** 剧集不再有 stylePrefix：画风是全剧统一的，见 ProjectRow.stylePrefix。
 *  （SQLite 里 episodes.style_prefix 列作为 v1 遗留保留但不再读写。） */
export interface EpisodeRow { id: string; projectId: string; idx: number; title: string; logline: string; videoResolution: VideoResolution; status: string; createdAt: number; updatedAt: number }
/**
 * 一部剧走哪条生产线。**建剧时选定，此后不可改。**
 *
 *   studio —— 表单式短剧工场：剧设定 → 角色班底 → 一键成片。
 *             引擎是火山方舟（Seedream 出图 + Seedance 出视频）。
 *   canvas —— 节点画布：剧集 / 分镜 / 视频段 / 成片 摆成一张图，可局部插手。
 *             引擎全程是 ComfyUI（经 RunningHub）。
 *
 * ── 为什么是「剧的属性」而不是一个模式开关 ────────────────────────────
 * 两条线的执行引擎、参数含义、失败模式、产物存法都不一样。做成开关的话，
 * 「我现在在哪条线上」就变成一个用户要自己记住的隐藏状态，而记错的表现是
 * 「点了生成，产物不知道去哪了」。挂在剧上，这个问题在结构上不存在：
 * 点开哪部剧，就是哪条线，左边剧目树上还带着标。
 *
 * ── 为什么不可改 ──────────────────────────────────────────────────────
 * 中途换线等于把已有的定妆图和分镜全作废——两条线的角色一致性手段不一样，
 * 方舟的定妆图喂不进 ComfyUI 的身份注入链路，反之亦然。允许改的话，
 * 「改完之后这些图还算不算数」没有一个说得通的答案。
 */
export const PROJECT_MODES = ['studio', 'canvas'] as const
export type ProjectMode = typeof PROJECT_MODES[number]
export function isProjectMode(v: unknown): v is ProjectMode {
  return typeof v === 'string' && (PROJECT_MODES as readonly string[]).includes(v)
}

export interface ProjectRow { id: string; title: string; synopsis: string; stylePrefix: string; coverShotId: string | null; status: string; mode: ProjectMode; createdAt: number; updatedAt: number }
export interface RunRow { id: string; episodeId: string; stage: RunStage | null; status: RunStatus; progress: string; error: string | null; startedAt: number; finishedAt: number | null }
export interface DeliverableRow { id: string; episodeId: string; kind: 'draft' | 'mp4' | 'bgm'; value: string; createdAt: number }

/**
 * 这一段该不该做首尾帧插值：**两端装着同一批人**才做。
 *
 * 集合比较，不看顺序——characters 的顺序表达的是画面左右站位，不是"换人"。
 * 导出只为单测：它是一条会直接决定每一段视频怎么生成的规则，值得钉住。
 */
export function shouldInterpolate(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((n) => b.includes(n))
}

/**
 * 方舟返回的图片 URL 是 TOS **签名链接，有效期只有 24 小时**——过期之后再拿它当
 * 参考图/首帧图交给方舟，对方下载会拿到 403，报成 `InvalidParameter Error while
 * downloading … status code: 403`，而错误文案里一个字都不提"过期"。
 *
 * 症状是「隔一天再跑同一部剧，全部出图失败」：定妆图是**项目级**的、只生成一次，
 * 所以第二天所有分镜图都拿着一条死链去要图。分镜图自己也一样，隔天出视频段会踩。
 *
 * 好在过期时间就写在签名参数里（X-Tos-Date + X-Tos-Expires），能**直接算**，
 * 不必先打一次网络请求去撞 403。判不出来的链接一律当作没过期——宁可让它去试，
 * 也不要把一条好链接误杀成"要重新花钱生成"。
 *
 * @param skewMs - 提前量。链接要经历"我们提交 → 方舟排队 → 方舟去下载"，
 *   卡在临界点上会随机失败，所以默认提前 10 分钟就判它过期。
 */
export function isSignedUrlExpired(url: string, now = Date.now(), skewMs = 10 * 60_000): boolean {
  const m = /[?&]X-Tos-Date=(\d{8}T\d{6}Z)/.exec(url)
  const e = /[?&]X-Tos-Expires=(\d+)/.exec(url)
  if (!m || !e) return false
  const d = m[1]!
  const issued = Date.UTC(
    Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)),
    Number(d.slice(9, 11)), Number(d.slice(11, 13)), Number(d.slice(13, 15)),
  )
  if (!Number.isFinite(issued)) return false
  return now + skewMs >= issued + Number(e[1]) * 1000
}

/** 全剧设定（"剧本圣经"）：一部剧只生成一次，各集共用。 */
export interface SeriesBible {
  title: string
  synopsis: string
  stylePrefix: string
  characters: { name: string; appearance: string }[]
}

/** 单集剧本：只有本集的标题、梗概与分镜；角色只能引用班底里已有的名字。 */
export interface EpisodeScript {
  title: string
  logline: string
  /** imagePrompt 由 scene/blocking/anchor 拼出来，模型不写它（见 composeImagePrompt）。 */
  shots: { characters: string[]; scene: string; blocking: string; anchor: string; imagePrompt: string; motionPrompt: string; duration: number; subtitleText: string }[]
}

/**
 * 把画面的三段拼成给出图模型的那一句。顺序固定：场景 → 人物站位 → 人景锚点。
 *
 * 为什么拆开存、拼起来用：出图接口只吃**一个字符串**，所以生成侧必须拼回去；
 * 但编辑侧不该让人在一大段话里找"站位写在哪儿"——要改站位就只改站位那一格。
 * 拼接放在这里而不是各调用点，是为了保证「库里存的 imagePrompt」和「重新拼出来的」
 * 永远一致；三段是唯一事实来源，imagePrompt 是它的投影。
 *
 * 空段直接跳过（老数据只有 scene 有内容），相邻两段之间缺句读时补一个句号。
 */
export function composeImagePrompt(p: { scene?: string; blocking?: string; anchor?: string }): string {
  const parts = [p.scene, p.blocking, p.anchor].map((x) => (x ?? '').trim()).filter(Boolean)
  return parts.reduce((acc, part) => {
    if (acc === '') return part
    return /[。！？，、；：]$/.test(acc) ? acc + part : `${acc}。${part}`
  }, '')
}
