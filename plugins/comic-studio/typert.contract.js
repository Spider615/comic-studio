/* dsh-comic-studio 的线上契约（schemas + invocation descriptors），Host 与
 * Client 两半共用。
 *
 * 以前 typert.host.js 与 typert.remote-client.js 各自抄了一份一模一样的
 * 380 行 schema，靠人肉保持同步。这次「项目/剧集分层」几乎动了每一个 schema，
 * 两份手抄稿走岔的概率太高——所以抽成一个模块，两边只保留各自的外壳
 * （Host 还要一份 FaceModel，Client 只要 descriptors）。
 *
 * 契约要点：
 *   - package   = dsh-comic-studio
 *   - service   = namespace = comicStudio
 *   - method    = camelCase TS 方法名（不能带斜杠：网关把端点切成
 *                 `<namespace>/<method>` 两段，段内有斜杠会被注册表拒绝）
 *   - 有入参的方法一律只收一个名为 `request` 的对象参数
 *   - void 方法返回 `null`（结果 codec 为 z.null()）
 */
import { z } from 'zod'

export const PKG = 'dsh-comic-studio'
export const SERVICE = 'comicStudio'

// ---- 行 schema -----------------------------------------------------------

/**
 * 一部剧走哪条生产线（见 src/types.ts 的 ProjectMode）。
 *
 * 契约是**白名单**：schema 里没有的字段在传输层会被直接剥掉，两端都不报错。
 * 漏了这一条的表现是「选了画布，建出来却是表单剧」——服务端收到的 request
 * 里压根没有 mode，于是走了默认分支。加字段时四处都要跟上：
 * 入参 schema、出参 schema、service 的类型、以及 db 的列。
 */
const projectMode$schema = z.enum(['studio', 'canvas'])

const projectListItem$schema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  mode: projectMode$schema,
  episodeCount: z.number(),
  updatedAt: z.number(),
  episodes: z.array(z.object({
    id: z.string(),
    idx: z.number(),
    title: z.string(),
    status: z.string(),
  })),
})

/** 项目 = 一部剧：剧名 / 全剧主线 / 统一风格词。 */
const projectRow$schema = z.object({
  id: z.string(),
  title: z.string(),
  synopsis: z.string(),
  stylePrefix: z.string(),
  coverShotId: z.string().nullable(),
  status: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

/** 剧集 = 第 N 集：没有 stylePrefix（画风归项目），但有自己的视频分辨率档。 */
const episodeRow$schema = z.object({
  id: z.string(),
  projectId: z.string(),
  idx: z.number(),
  title: z.string(),
  logline: z.string(),
  videoResolution: z.enum(['720p', '1080p']),
  status: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

/** 角色属于项目（全剧班底），所以外键是 projectId。 */
const characterRow$schema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  appearance: z.string(),
  refUrl: z.string().nullable(),
  archiveUrl: z.string().nullable(),
  status: z.string(),
  error: z.string().nullable(),
})

const shotRow$schema = z.object({
  id: z.string(),
  episodeId: z.string(),
  idx: z.number(),
  characters: z.array(z.string()),
  scene: z.string(),
  blocking: z.string(),
  anchor: z.string(),
  imagePrompt: z.string(),
  motionPrompt: z.string(),
  duration: z.number(),
  subtitleText: z.string(),
  subtitleSize: z.number(),
  subtitleColor: z.string(),
  imageUrl: z.string().nullable(),
  videoUrl: z.string().nullable(),
  videoActualDuration: z.number().nullable(),
  status: z.string(),
  error: z.string().nullable(),
  retryCount: z.number(),
  seed: z.string().nullable(),
})

const runRow$schema = z.object({
  id: z.string(),
  episodeId: z.string(),
  stage: z.string().nullable(),
  status: z.string(),
  progress: z.string(),
  error: z.string().nullable(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
})

const deliverableRow$schema = z.object({
  id: z.string(),
  episodeId: z.string(),
  kind: z.string(),
  value: z.string(),
  createdAt: z.number(),
})

const castMember$schema = z.object({ name: z.string(), appearance: z.string() })

/** 全剧设定（立项产物）。 */
const seriesBible$schema = z.object({
  title: z.string(),
  synopsis: z.string(),
  stylePrefix: z.string(),
  characters: z.array(castMember$schema),
})

/** 单集剧本：只有本集的标题、梗概与分镜。 */
const episodeScript$schema = z.object({
  title: z.string(),
  logline: z.string(),
  shots: z.array(z.object({
    characters: z.array(z.string()),
    scene: z.string(),
    blocking: z.string(),
    anchor: z.string(),
    imagePrompt: z.string(),
    motionPrompt: z.string(),
    duration: z.number(),
    subtitleText: z.string(),
  })),
})

const episodeSummary$schema = z.object({
  id: z.string(),
  idx: z.number(),
  title: z.string(),
  logline: z.string(),
  status: z.string(),
  shotCount: z.number(),
  imageReady: z.number(),
  /** 已经出过成片。剧集列表据此标「已出片」，一条龙据此决定跳不跳这一集。 */
  hasFilm: z.boolean(),
})

// ---- 入参 schema ---------------------------------------------------------

const projectCreateParameter$schema = z.object({ title: z.string(), mode: projectMode$schema.optional() })
const projectRenameParameter$schema = z.object({ id: z.string(), title: z.string() })
const projectDeleteParameter$schema = z.object({ id: z.string() })
const projectDuplicateParameter$schema = z.object({ id: z.string() })
const projectGetParameter$schema = z.object({ id: z.string() })
const projectSaveParameter$schema = z.object({
  id: z.string(),
  title: z.string(),
  synopsis: z.string(),
  stylePrefix: z.string(),
  characters: z.array(castMember$schema),
})
const projectBibleGenerateParameter$schema = z.object({ projectId: z.string(), oneSentence: z.string() })
const autopilotStartParameter$schema = z.object({
  projectId: z.string(),
  targetCount: z.number(),
  scope: z.enum(['script', 'full']),
  overwriteScript: z.boolean(),
})
const autopilotProjectParameter$schema = z.object({ projectId: z.string() })
const episodeCreateParameter$schema = z.object({ projectId: z.string(), title: z.string().optional() })
const episodeDeleteParameter$schema = z.object({ id: z.string() })
const episodeRenameParameter$schema = z.object({ id: z.string(), title: z.string() })
const episodeSetResolutionParameter$schema = z.object({ episodeId: z.string(), resolution: z.enum(['720p', '1080p']) })
const episodeSetResolutionResult$schema = z.object({
  changed: z.boolean(),
  /** 换档时被作废、需要重新生成的视频段数——UI 要把它摆给用户看，这是要重花的钱。 */
  discardedVideos: z.number(),
  resolution: z.enum(['720p', '1080p']),
})
const episodeScriptGenerateParameter$schema = z.object({ episodeId: z.string(), hint: z.string() })
const episodeStoryboardGetParameter$schema = z.object({ episodeId: z.string() })
const episodeStoryboardSaveParameter$schema = z.object({
  episodeId: z.string(),
  episode: z.object({
    title: z.string().optional(),
    logline: z.string().optional(),
  }),
  shots: z.array(z.object({
    // 新增的分镜还没有 id（保存时由服务端建行），所以这里必须是 optional：
    // 写成必填会让「插入一镜」在网关校验就被打回。
    id: z.string().optional(),
    characters: z.array(z.string()),
    scene: z.string(),
    blocking: z.string(),
    anchor: z.string(),
      motionPrompt: z.string(),
    duration: z.number(),
    subtitleText: z.string(),
    subtitleSize: z.number(),
    subtitleColor: z.string(),
  })),
})
const runStartParameter$schema = z.object({ episodeId: z.string() })
const runStatusParameter$schema = z.object({ runId: z.string() })
const shotRetryParameter$schema = z.object({ shotId: z.string(), scope: z.enum(['video', 'all']).optional() })

// ---- 结果 schema ---------------------------------------------------------

const envStatusResult$schema = z.object({ arkKey: z.boolean(), ffmpeg: z.boolean() })
const projectListResult$schema = z.array(projectListItem$schema)
const idResult$schema = z.object({ id: z.string() })
const projectCreateResult$schema = z.object({ id: z.string(), episodeId: z.string(), mode: projectMode$schema })
const runStartResult$schema = z.object({ runId: z.string() })
const voidResult$schema = z.null()

const projectGetResult$schema = z.object({
  project: projectRow$schema,
  characters: z.array(characterRow$schema),
  episodes: z.array(episodeSummary$schema),
})

const projectBibleGenerateResult$schema = z.union([
  z.object({ ok: z.literal(true), bible: seriesBible$schema }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

const episodeScriptGenerateResult$schema = z.union([
  // bibleCreated：这一次顺带把全剧设定也立了（新项目的第一集），前端据此刷项目页。
  z.object({ ok: z.literal(true), script: episodeScript$schema, bibleCreated: z.boolean().optional() }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

/** 一条龙的进度快照（服务端 autopilot.ts 的镜像）。 */
const autopilotState$schema = z.object({
  projectId: z.string(),
  status: z.string(),
  phase: z.string().nullable(),
  currentIdx: z.number().nullable(),
  currentRunId: z.string().nullable(),
  stage: z.string().nullable(),
  episodes: z.array(z.object({
    id: z.string(),
    idx: z.number(),
    title: z.string(),
    script: z.string(),
    media: z.string(),
    note: z.string().nullable(),
  })),
  scriptDone: z.number(),
  scriptTotal: z.number(),
  mediaDone: z.number(),
  mediaTotal: z.number(),
  failed: z.number(),
  error: z.string().nullable(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  plan: z.object({
    targetCount: z.number(),
    scope: z.string(),
    overwriteScript: z.boolean(),
  }),
})

const noteResult$schema = z.object({ ok: z.boolean(), note: z.string() })
const shotRetryResult$schema = z.object({ scope: z.string(), keptImage: z.boolean() })

const episodeStoryboardGetResult$schema = z.object({
  project: projectRow$schema,
  episode: episodeRow$schema,
  script: episodeScript$schema,
  shots: z.array(shotRow$schema),
  characters: z.array(characterRow$schema),
  latestRun: runRow$schema.nullable(),
})

const runStatusResult$schema = z.object({
  run: runRow$schema,
  shots: z.array(shotRow$schema),
  deliverables: z.array(deliverableRow$schema),
})

// ---- descriptor 组装 -----------------------------------------------------

const id = (method) => `${PKG}#${SERVICE}/${method}`
const typeSymbol = (name) => `${PKG}/types#${name}`

function jsonParameter(typeName, schema) {
  return {
    name: 'request',
    wire: 'request',
    source: 'json',
    codec: { mode: 'strict', typeSymbol: typeSymbol(typeName), schema },
  }
}

function strictResult(typeName, schema) {
  return { mode: 'strict', typeSymbol: typeSymbol(typeName), schema }
}

function direct(method, parameters, result) {
  return { id: id(method), service: SERVICE, namespace: SERVICE, method, invocation: { kind: 'direct' }, parameters, result }
}

export const INVOCATIONS = [
  direct('envStatus', [], strictResult('EnvStatusResult', envStatusResult$schema)),
  direct('projectList', [], strictResult('ProjectListResult', projectListResult$schema)),
  direct('projectCreate', [jsonParameter('ProjectCreateRequest', projectCreateParameter$schema)], strictResult('ProjectCreateResult', projectCreateResult$schema)),
  direct('projectRename', [jsonParameter('ProjectRenameRequest', projectRenameParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('projectDelete', [jsonParameter('ProjectDeleteRequest', projectDeleteParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('projectDuplicate', [jsonParameter('ProjectDuplicateRequest', projectDuplicateParameter$schema)], strictResult('ProjectDuplicateResult', idResult$schema)),
  direct('projectGet', [jsonParameter('ProjectGetRequest', projectGetParameter$schema)], strictResult('ProjectGetResult', projectGetResult$schema)),
  direct('projectSave', [jsonParameter('ProjectSaveRequest', projectSaveParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('projectBibleGenerate', [jsonParameter('ProjectBibleGenerateRequest', projectBibleGenerateParameter$schema)], strictResult('ProjectBibleGenerateResult', projectBibleGenerateResult$schema)),
  direct('autopilotStart', [jsonParameter('AutopilotStartRequest', autopilotStartParameter$schema)], strictResult('AutopilotState', autopilotState$schema)),
  direct('autopilotStatus', [jsonParameter('AutopilotProjectRequest', autopilotProjectParameter$schema)], strictResult('AutopilotStateOrNull', autopilotState$schema.nullable())),
  direct('autopilotPause', [jsonParameter('AutopilotProjectRequest', autopilotProjectParameter$schema)], strictResult('NoteResult', noteResult$schema)),
  direct('autopilotResume', [jsonParameter('AutopilotProjectRequest', autopilotProjectParameter$schema)], strictResult('AutopilotState', autopilotState$schema)),
  direct('autopilotCancel', [jsonParameter('AutopilotProjectRequest', autopilotProjectParameter$schema)], strictResult('NoteResult', noteResult$schema)),
  direct('episodeCreate', [jsonParameter('EpisodeCreateRequest', episodeCreateParameter$schema)], strictResult('EpisodeCreateResult', idResult$schema)),
  direct('episodeDelete', [jsonParameter('EpisodeDeleteRequest', episodeDeleteParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('episodeRename', [jsonParameter('EpisodeRenameRequest', episodeRenameParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('episodeSetResolution', [jsonParameter('EpisodeSetResolutionRequest', episodeSetResolutionParameter$schema)], strictResult('EpisodeSetResolutionResult', episodeSetResolutionResult$schema)),
  direct('episodeScriptGenerate', [jsonParameter('EpisodeScriptGenerateRequest', episodeScriptGenerateParameter$schema)], strictResult('EpisodeScriptGenerateResult', episodeScriptGenerateResult$schema)),
  direct('episodeStoryboardGet', [jsonParameter('EpisodeStoryboardGetRequest', episodeStoryboardGetParameter$schema)], strictResult('EpisodeStoryboardGetResult', episodeStoryboardGetResult$schema)),
  direct('episodeStoryboardSave', [jsonParameter('EpisodeStoryboardSaveRequest', episodeStoryboardSaveParameter$schema)], strictResult('Void', voidResult$schema)),
  direct('runStart', [jsonParameter('RunStartRequest', runStartParameter$schema)], strictResult('RunStartResult', runStartResult$schema)),
  direct('runStatus', [jsonParameter('RunStatusRequest', runStatusParameter$schema)], strictResult('RunStatusResult', runStatusResult$schema)),
  direct('shotRetry', [jsonParameter('ShotRetryRequest', shotRetryParameter$schema)], strictResult('ShotRetryResult', shotRetryResult$schema)),
]

// ---- Host FaceModel（只有 Host 半边用）-----------------------------------

const member = (name, signature) => ({ kind: 'method', name, signature })
const type = (name, declaration) => ({ name, declaration })

export const MODEL = {
  services: [
    {
      description: 'Comic-studio (AI 漫剧) platform service: series (projects), episodes, storyboards, and render runs.',
      summary: 'AI 漫剧 platform service.',
      tags: [],
      jsDoc: '/**\n * Comic-studio platform service (dsh-comic-studio).\n */',
      key: SERVICE,
      exportName: 'ComicStudioService',
      members: [
        member('envStatus', "@Remote('envStatus') envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }>"),
        member('projectList', "@Remote('projectList') projectList(): Promise<ProjectListItem[]>"),
        member('projectCreate', "@Remote('projectCreate') projectCreate(request: ProjectCreateRequest): Promise<ProjectCreateResult>"),
        member('projectRename', "@Remote('projectRename') projectRename(request: ProjectRenameRequest): Promise<null>"),
        member('projectDelete', "@Remote('projectDelete') projectDelete(request: ProjectDeleteRequest): Promise<null>"),
        member('projectDuplicate', "@Remote('projectDuplicate') projectDuplicate(request: ProjectDuplicateRequest): Promise<ProjectDuplicateResult>"),
        member('projectGet', "@Remote('projectGet') projectGet(request: ProjectGetRequest): Promise<ProjectGetResult>"),
        member('projectSave', "@Remote('projectSave') projectSave(request: ProjectSaveRequest): Promise<null>"),
        member('projectBibleGenerate', "@Remote('projectBibleGenerate') projectBibleGenerate(request: ProjectBibleGenerateRequest): Promise<ProjectBibleGenerateResult>"),
        member('autopilotStart', "@Remote('autopilotStart') autopilotStart(request: AutopilotStartRequest): Promise<AutopilotState>"),
        member('autopilotStatus', "@Remote('autopilotStatus') autopilotStatus(request: AutopilotProjectRequest): Promise<AutopilotState | null>"),
        member('autopilotPause', "@Remote('autopilotPause') autopilotPause(request: AutopilotProjectRequest): Promise<NoteResult>"),
        member('autopilotResume', "@Remote('autopilotResume') autopilotResume(request: AutopilotProjectRequest): Promise<AutopilotState>"),
        member('autopilotCancel', "@Remote('autopilotCancel') autopilotCancel(request: AutopilotProjectRequest): Promise<NoteResult>"),
        member('episodeCreate', "@Remote('episodeCreate') episodeCreate(request: EpisodeCreateRequest): Promise<EpisodeCreateResult>"),
        member('episodeDelete', "@Remote('episodeDelete') episodeDelete(request: EpisodeDeleteRequest): Promise<null>"),
        member('episodeRename', "@Remote('episodeRename') episodeRename(request: EpisodeRenameRequest): Promise<null>"),
        member('episodeSetResolution', "@Remote('episodeSetResolution') episodeSetResolution(request: EpisodeSetResolutionRequest): Promise<EpisodeSetResolutionResult>"),
        member('episodeScriptGenerate', "@Remote('episodeScriptGenerate') episodeScriptGenerate(request: EpisodeScriptGenerateRequest): Promise<EpisodeScriptGenerateResult>"),
        member('episodeStoryboardGet', "@Remote('episodeStoryboardGet') episodeStoryboardGet(request: EpisodeStoryboardGetRequest): Promise<EpisodeStoryboardGetResult>"),
        member('episodeStoryboardSave', "@Remote('episodeStoryboardSave') episodeStoryboardSave(request: EpisodeStoryboardSaveRequest): Promise<null>"),
        member('runStart', "@Remote('runStart') runStart(request: RunStartRequest): Promise<RunStartResult>"),
        member('runStatus', "@Remote('runStatus') runStatus(request: RunStatusRequest): Promise<RunStatusResult>"),
        member('shotRetry', "@Remote('shotRetry') shotRetry(request: ShotRetryRequest): Promise<ShotRetryResult>"),
      ],
      types: [
        type('ProjectListItem', 'export interface ProjectListItem { readonly id: string; readonly title: string; readonly status: string; readonly episodeCount: number; readonly updatedAt: number; readonly episodes: readonly { readonly id: string; readonly idx: number; readonly title: string; readonly status: string }[] }'),
        type('ProjectCreateRequest', 'export interface ProjectCreateRequest { readonly title: string }'),
        type('ProjectCreateResult', 'export interface ProjectCreateResult { readonly id: string; readonly episodeId: string }'),
        type('ProjectRenameRequest', 'export interface ProjectRenameRequest { readonly id: string; readonly title: string }'),
        type('ProjectDeleteRequest', 'export interface ProjectDeleteRequest { readonly id: string }'),
        type('ProjectDuplicateRequest', 'export interface ProjectDuplicateRequest { readonly id: string }'),
        type('ProjectDuplicateResult', 'export interface ProjectDuplicateResult { readonly id: string }'),
        type('ProjectGetRequest', 'export interface ProjectGetRequest { readonly id: string }'),
        type('ProjectGetResult', 'export interface ProjectGetResult { readonly project: ProjectRow; readonly characters: readonly CharacterRow[]; readonly episodes: readonly EpisodeSummary[] }'),
        type('ProjectSaveRequest', 'export interface ProjectSaveRequest { readonly id: string; readonly title: string; readonly synopsis: string; readonly stylePrefix: string; readonly characters: readonly CastMember[] }'),
        type('ProjectBibleGenerateRequest', 'export interface ProjectBibleGenerateRequest { readonly projectId: string; readonly oneSentence: string }'),
        type('ProjectBibleGenerateResult', 'export type ProjectBibleGenerateResult = { readonly ok: true; readonly bible: SeriesBible } | { readonly ok: false; readonly error: string }'),
        type('AutopilotStartRequest', "export interface AutopilotStartRequest { readonly projectId: string; readonly targetCount: number; readonly scope: 'script' | 'full'; readonly overwriteScript: boolean }"),
        type('AutopilotProjectRequest', 'export interface AutopilotProjectRequest { readonly projectId: string }'),
        type('AutopilotState', 'export interface AutopilotState { readonly projectId: string; readonly status: string; readonly phase: string | null; readonly currentIdx: number | null; readonly currentRunId: string | null; readonly stage: string | null; readonly episodes: readonly AutopilotEpisodeState[]; readonly scriptDone: number; readonly scriptTotal: number; readonly mediaDone: number; readonly mediaTotal: number; readonly failed: number; readonly error: string | null; readonly startedAt: number; readonly finishedAt: number | null; readonly plan: AutopilotPlan }'),
        type('AutopilotStateOrNull', 'export type AutopilotStateOrNull = AutopilotState | null'),
        type('AutopilotEpisodeState', 'export interface AutopilotEpisodeState { readonly id: string; readonly idx: number; readonly title: string; readonly script: string; readonly media: string; readonly note: string | null }'),
        type('AutopilotPlan', 'export interface AutopilotPlan { readonly targetCount: number; readonly scope: string; readonly overwriteScript: boolean }'),
        type('NoteResult', 'export interface NoteResult { readonly ok: boolean; readonly note: string }'),
        type('EpisodeCreateRequest', 'export interface EpisodeCreateRequest { readonly projectId: string; readonly title?: string }'),
        type('EpisodeCreateResult', 'export interface EpisodeCreateResult { readonly id: string }'),
        type('EpisodeDeleteRequest', 'export interface EpisodeDeleteRequest { readonly id: string }'),
        type('EpisodeRenameRequest', 'export interface EpisodeRenameRequest { readonly id: string; readonly title: string }'),
        type('EpisodeScriptGenerateRequest', 'export interface EpisodeScriptGenerateRequest { readonly episodeId: string; readonly hint: string }'),
        type('EpisodeScriptGenerateResult', "export type EpisodeScriptGenerateResult = { readonly ok: true; readonly script: EpisodeScript; readonly bibleCreated?: boolean } | { readonly ok: false; readonly error: string }"),
        type('EpisodeStoryboardGetRequest', 'export interface EpisodeStoryboardGetRequest { readonly episodeId: string }'),
        type('EpisodeStoryboardGetResult', 'export interface EpisodeStoryboardGetResult { readonly project: ProjectRow; readonly episode: EpisodeRow; readonly script: EpisodeScript; readonly shots: readonly ShotRow[]; readonly characters: readonly CharacterRow[]; readonly latestRun: RunRow | null }'),
        type('EpisodeStoryboardSaveRequest', 'export interface EpisodeStoryboardSaveRequest { readonly episodeId: string; readonly episode: { readonly title?: string; readonly logline?: string }; readonly shots: readonly ShotRow[] }'),
        type('RunStartRequest', 'export interface RunStartRequest { readonly episodeId: string }'),
        type('RunStartResult', 'export interface RunStartResult { readonly runId: string }'),
        type('RunStatusRequest', 'export interface RunStatusRequest { readonly runId: string }'),
        type('RunStatusResult', 'export interface RunStatusResult { readonly run: RunRow; readonly shots: readonly ShotRow[]; readonly deliverables: readonly DeliverableRow[] }'),
        type('ShotRetryRequest', "export interface ShotRetryRequest { readonly shotId: string; readonly scope?: 'video' | 'all' }"),
        type('ShotRetryResult', 'export interface ShotRetryResult { readonly scope: string; readonly keptImage: boolean }'),
        type('CastMember', 'export interface CastMember { readonly name: string; readonly appearance: string }'),
        type('SeriesBible', 'export interface SeriesBible { readonly title: string; readonly synopsis: string; readonly stylePrefix: string; readonly characters: readonly CastMember[] }'),
        type('EpisodeScript', 'export interface EpisodeScript { readonly title: string; readonly logline: string; readonly shots: readonly EpisodeScriptShot[] }'),
        type('EpisodeScriptShot', 'export interface EpisodeScriptShot { readonly characters: readonly string[]; readonly scene: string; readonly blocking: string; readonly anchor: string; readonly imagePrompt: string; readonly motionPrompt: string; readonly duration: number; readonly subtitleText: string }'),
        type('EpisodeSummary', 'export interface EpisodeSummary { readonly id: string; readonly idx: number; readonly title: string; readonly logline: string; readonly status: string; readonly shotCount: number; readonly imageReady: number; readonly hasFilm: boolean }'),
        type('ProjectRow', 'export interface ProjectRow { readonly id: string; readonly title: string; readonly synopsis: string; readonly stylePrefix: string; readonly coverShotId: string | null; readonly status: string; readonly createdAt: number; readonly updatedAt: number }'),
        type('EpisodeRow', "export interface EpisodeRow { readonly id: string; readonly projectId: string; readonly idx: number; readonly title: string; readonly logline: string; readonly videoResolution: '720p' | '1080p'; readonly status: string; readonly createdAt: number; readonly updatedAt: number }"),
        type('EpisodeSetResolutionRequest', "export interface EpisodeSetResolutionRequest { readonly episodeId: string; readonly resolution: '720p' | '1080p' }"),
        type('EpisodeSetResolutionResult', "export interface EpisodeSetResolutionResult { readonly changed: boolean; readonly discardedVideos: number; readonly resolution: '720p' | '1080p' }"),
        type('CharacterRow', 'export interface CharacterRow { readonly id: string; readonly projectId: string; readonly name: string; readonly appearance: string; readonly refUrl: string | null; readonly archiveUrl: string | null; readonly status: string; readonly error: string | null }'),
        type('ShotRow', 'export interface ShotRow { readonly id: string; readonly episodeId: string; readonly idx: number; readonly characters: readonly string[]; readonly scene: string; readonly blocking: string; readonly anchor: string; readonly imagePrompt: string; readonly motionPrompt: string; readonly duration: number; readonly subtitleText: string; readonly subtitleSize: number; readonly subtitleColor: string; readonly imageUrl: string | null; readonly videoUrl: string | null; readonly videoActualDuration: number | null; readonly status: string; readonly error: string | null; readonly retryCount: number; readonly seed: string | null }'),
        type('RunRow', 'export interface RunRow { readonly id: string; readonly episodeId: string; readonly stage: string | null; readonly status: string; readonly progress: string; readonly error: string | null; readonly startedAt: number; readonly finishedAt: number | null }'),
        type('DeliverableRow', 'export interface DeliverableRow { readonly id: string; readonly episodeId: string; readonly kind: string; readonly value: string; readonly createdAt: number }'),
        type('Void', 'export type Void = null'),
        type('EnvStatusResult', 'export interface EnvStatusResult { readonly arkKey: boolean; readonly ffmpeg: boolean }'),
        type('ProjectListResult', 'export type ProjectListResult = ProjectListItem[]'),
      ],
    },
  ],
  events: [],
  objects: [],
}
