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
export type ShotStatus = 'pending' | 'image_ready' | 'video_ready' | 'failed'
export type RunStage = 'images' | 'videos' | 'bgm' | 'draft' | 'mp4' | 'repair'
/** paused 与 cancelled 的区别：paused 可用 runResume 从断点继续（流水线幂等，
 *  已完成的角色/分镜自动跳过），cancelled 不再继续。 */
export type RunStatus = 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'

/** 角色属于**项目**（全剧班底），不属于某一集。 */
export interface CharacterRow { id: string; projectId: string; name: string; appearance: string; refUrl: string | null; archiveUrl: string | null; status: string; error: string | null }
export interface ShotRow {
  id: string; episodeId: string; idx: number; characters: string[];
  imagePrompt: string; motionPrompt: string; duration: number;
  subtitleText: string; subtitleSize: number; subtitleColor: string;
  imageUrl: string | null; videoUrl: string | null; videoActualDuration: number | null;
  status: ShotStatus; error: string | null; retryCount: number; seed: string | null
}
/** 剧集不再有 stylePrefix：画风是全剧统一的，见 ProjectRow.stylePrefix。
 *  （SQLite 里 episodes.style_prefix 列作为 v1 遗留保留但不再读写。） */
export interface EpisodeRow { id: string; projectId: string; idx: number; title: string; logline: string; status: string; createdAt: number; updatedAt: number }
export interface ProjectRow { id: string; title: string; synopsis: string; stylePrefix: string; coverShotId: string | null; status: string; createdAt: number; updatedAt: number }
export interface RunRow { id: string; episodeId: string; stage: RunStage | null; status: RunStatus; progress: string; error: string | null; startedAt: number; finishedAt: number | null }
export interface DeliverableRow { id: string; episodeId: string; kind: 'draft' | 'mp4' | 'bgm'; value: string; createdAt: number }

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
  shots: { characters: string[]; imagePrompt: string; motionPrompt: string; duration: number; subtitleText: string }[]
}
