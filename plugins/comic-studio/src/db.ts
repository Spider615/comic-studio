import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { CharacterRow, DeliverableRow, EpisodeRow, EpisodeScript, ProjectMode, ProjectRow, RunRow, SeriesBible, ShotRow, VideoResolution } from './types.js'
import { composeImagePrompt, DEFAULT_VIDEO_RESOLUTION, isVideoResolution } from './types.ts'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS episodes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, idx INT NOT NULL, title TEXT NOT NULL DEFAULT '', logline TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS characters(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE TABLE IF NOT EXISTS shots(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, idx INT NOT NULL, characters TEXT NOT NULL DEFAULT '[]', image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL, duration REAL NOT NULL, subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15, subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF', image_url TEXT, video_url TEXT, video_actual_duration REAL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, retry_count INT NOT NULL DEFAULT 0, seed TEXT);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, stage TEXT, status TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', error TEXT, started_at INT NOT NULL, finished_at INT);
CREATE TABLE IF NOT EXISTS deliverables(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, created_at INT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_shots_episode ON shots(episode_id, idx);
CREATE INDEX IF NOT EXISTS idx_episodes_project ON episodes(project_id, idx);
`

/**
 * v2：把「剧」的身份从剧集提到项目。
 *
 * 三件事：
 *   1. projects 增加 synopsis（全剧梗概）与 style_prefix（统一风格词）；
 *   2. characters 从 episode_id 改挂 project_id——角色班底与定妆图全剧共用；
 *   3. 回填：项目标题/梗概/风格词从第 1 集借过来（项目名还是占位符时），
 *      角色按名字跨集合并，优先保留已经有定妆图的那一行。
 *
 * characters 要换外键只能重建表（SQLite 不支持改 FK），所以走
 * 建新表 → 灌数据 → 换名 的老套路。episodes.style_prefix 留着不删：
 * 删列有 SQLite 版本门槛，而留一个没人读的列是零风险的。
 */
const SCHEMA_V2 = `
ALTER TABLE projects ADD COLUMN synopsis TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN style_prefix TEXT NOT NULL DEFAULT '';
CREATE TABLE characters_v2(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE UNIQUE INDEX idx_characters_project_name ON characters_v2(project_id, name);
`

/**
 * v3：分辨率落到剧集上。
 *
 * 为什么不是"生成时选一次"的临时参数：成片靠 concat + `-c copy` 流拷贝拼接，
 * 一集里混着 720p 和 1080p 的段，拼出来的 mp4 会同时含两种尺寸的帧、容器头只
 * 声明其中一种（实测）。runResume 与 shotRetry 都得读到同一个值才不会拼坏。
 *
 * 回填不能一刀切成默认值：**这一列加上去之前生成的视频段全是 1080p**
 * （旧代码里 dsh-ark 的 client 在漏传 resolution 时补 '1080p'）。把这些集
 * 标成 720p，用户下一次 runResume 续跑就正好踩中上面那个坑。所以凡是已经
 * 出过视频段的集一律回填 '1080p'，只有没出过片的才吃新默认值。
 */
const SCHEMA_V4 = `
ALTER TABLE shots ADD COLUMN scene TEXT NOT NULL DEFAULT '';
ALTER TABLE shots ADD COLUMN blocking TEXT NOT NULL DEFAULT '';
ALTER TABLE shots ADD COLUMN anchor TEXT NOT NULL DEFAULT '';
-- 老数据整段回填进「场景」：三段是新的事实来源，image_prompt 变成它们的投影，
-- 不回填的话老剧集打开会是三个空框、正文凭空消失。分不开就分不开，至少不丢。
UPDATE shots SET scene = image_prompt WHERE scene = '';
`

/**
 * v5：一部剧生下来是哪种，就一直是哪种。
 *
 * `mode` 记的是这部剧用哪条生产线做：
 *   'studio' —— 表单式短剧工场，方舟（Seedream + Seedance）。**现有的全部剧**。
 *   'canvas' —— 节点画布，全程 ComfyUI（经 RunningHub）。
 *
 * ── 为什么挂在项目上，而不是做成一个全局开关 ──────────────────────────
 * 两条线的数据形状、执行引擎、失败模式都不一样，一部剧中途换线等于把已有的
 * 定妆图和分镜全作废。做成全局开关的话，"我现在处在哪条线上"就成了一个用户
 * 要自己记住的隐藏状态——而他记错的表现是点了生成之后产物不知道去了哪。
 * 挂在项目上，这个问题就不存在：点开哪部剧，就是哪条线。
 *
 * ── 为什么默认 'studio' 而不是留空 ────────────────────────────────────
 * 这一列加上去之前的每一部剧都是表单式的，这是**事实**不是猜测。留空再让读取
 * 侧兜底，等于把同一个事实写在两处，而其中一处迟早会漏。
 */
const SCHEMA_V5 = `
ALTER TABLE projects ADD COLUMN mode TEXT NOT NULL DEFAULT 'studio';
`

/**
 * 当前最高迁移版本。**加迁移时改这一处**，回归自己会跟上。
 *
 * 以前三份测试各自硬写着 `4`，于是每加一条迁移就有三个用例变红——红的原因
 * 跟被改的东西毫无关系，纯粹是"版本号前进了"。那种红看多了就会被当成噪声
 * 顺手改掉，而真正该被这几条测试拦住的东西（迁移没跑、跑了两遍）就此失守。
 */
export const LATEST_SCHEMA_VERSION = 5

const SCHEMA_V3 = `
ALTER TABLE episodes ADD COLUMN video_resolution TEXT NOT NULL DEFAULT '720p';
UPDATE episodes SET video_resolution = '1080p' WHERE id IN (
  SELECT DISTINCT episode_id FROM shots WHERE video_url IS NOT NULL AND video_url != ''
);
`

// SQLite 行字段是 snake_case，接口是 camelCase；所有 SELECT 返回处都要经过这些映射函数。
type RawRow = Record<string, any>

/**
 * `mode` 这里内联判定，不调 types.ts 的 isProjectMode —— 那是个**值导入**，
 * 而本文件对 types.js 只有 type-only 导入（会被 --experimental-strip-types
 * 整行擦掉）。加一条值导入会让 `npm test` 直接 ERR_MODULE_NOT_FOUND：
 * src/ 下只有 types.ts，没有 types.js。
 *
 * 判据写成「不是 canvas 就是 studio」而不是查表，跟 SCHEMA_V5 的
 * `DEFAULT 'studio'` 是同一句话：这一列加上去之前的每一部剧都是表单式的。
 */
function mapProjectRow(r: RawRow): ProjectRow {
  return { id: r.id, title: r.title, synopsis: r.synopsis ?? '', stylePrefix: r.style_prefix ?? '', coverShotId: r.cover_shot_id, status: r.status, mode: r.mode === 'canvas' ? 'canvas' : 'studio', createdAt: r.created_at, updatedAt: r.updated_at }
}

function mapEpisodeRow(r: RawRow): EpisodeRow {
  // style_prefix 列是 v1 遗留，不再映射：画风统一在项目层。
  // video_resolution 认不出来的值一律当默认档：库里存了脏值也不能让整行读不出来。
  return { id: r.id, projectId: r.project_id, idx: r.idx, title: r.title, logline: r.logline, videoResolution: isVideoResolution(r.video_resolution) ? r.video_resolution : DEFAULT_VIDEO_RESOLUTION, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at }
}

function mapCharacterRow(r: RawRow): CharacterRow {
  return { id: r.id, projectId: r.project_id, name: r.name, appearance: r.appearance, refUrl: r.ref_url, archiveUrl: r.archive_url, status: r.status, error: r.error }
}

function mapShotRow(r: RawRow): ShotRow {
  return {
    id: r.id, episodeId: r.episode_id, idx: r.idx, characters: JSON.parse(r.characters) as string[],
    scene: r.scene ?? '', blocking: r.blocking ?? '', anchor: r.anchor ?? '',
    imagePrompt: r.image_prompt, motionPrompt: r.motion_prompt, duration: r.duration,
    subtitleText: r.subtitle_text, subtitleSize: r.subtitle_size, subtitleColor: r.subtitle_color,
    imageUrl: r.image_url, videoUrl: r.video_url, videoActualDuration: r.video_actual_duration,
    status: r.status, error: r.error, retryCount: r.retry_count, seed: r.seed,
  }
}

function mapRunRow(r: RawRow): RunRow {
  return { id: r.id, episodeId: r.episode_id, stage: r.stage, status: r.status, progress: r.progress, error: r.error, startedAt: r.started_at, finishedAt: r.finished_at }
}

function mapDeliverableRow(r: RawRow): DeliverableRow {
  return { id: r.id, episodeId: r.episode_id, kind: r.kind, value: r.value, createdAt: r.created_at }
}

export class ComicDb {
  readonly db: DatabaseSync
  /**
   * @param path - 库文件位置。默认 `$DSH_HOME/comic-studio/comic-studio.db`；
   *   设 `COMIC_STUDIO_DB` 可指到别处——跑端到端验证时用它开一个一次性的库，
   *   免得把测试用的项目建到真实数据里。
   */
  constructor(path = process.env.COMIC_STUDIO_DB || dshHomePath('comic-studio', 'comic-studio.db')) {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
  }
  private migrate() {
    // 首次打开时 schema_migrations 尚未创建，先建表再读版本，保证迁移幂等且不报错。
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL)')
    const row = this.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
    const current = row.v ?? 0
    if (current < 1) {
      this.db.exec('BEGIN'); try { this.db.exec(SCHEMA_V1)
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (1, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
    if (current < 2) {
      this.db.exec('BEGIN'); try {
        this.db.exec(SCHEMA_V2)
        this.liftSeriesFieldsToProject()
        this.db.exec('DROP TABLE characters; ALTER TABLE characters_v2 RENAME TO characters;')
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (2, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
    if (current < 3) {
      this.db.exec('BEGIN'); try {
        this.db.exec(SCHEMA_V3)
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (3, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
    if (current < 4) {
      this.db.exec('BEGIN'); try {
        this.db.exec(SCHEMA_V4)
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (4, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
    if (current < 5) {
      this.db.exec('BEGIN'); try {
        this.db.exec(SCHEMA_V5)
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (5, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
  }

  /**
   * v2 回填：把每个项目第 1 集里的"剧"信息搬到项目上，并把各集角色按名字
   * 合并成一份全剧班底。
   *
   * 项目名只在还是占位符（新项目/未命名项目/空）时才覆盖——用户手动起过名
   * 的项目不该被剧集标题顶掉。角色合并优先保留**已有定妆图**的那一行，
   * 这样迁移完不用重出图。
   */
  private liftSeriesFieldsToProject(): void {
    const PLACEHOLDERS = new Set(['', '新项目', '未命名项目'])
    const projects = this.db.prepare('SELECT id, title FROM projects').all() as RawRow[]
    for (const p of projects) {
      const eps = this.db.prepare('SELECT * FROM episodes WHERE project_id = ? ORDER BY idx').all(p.id) as RawRow[]
      const first = eps[0]
      if (first) {
        const title = PLACEHOLDERS.has(String(p.title ?? '').trim()) && String(first.title ?? '').trim() !== ''
          ? String(first.title)
          : String(p.title)
        this.db.prepare('UPDATE projects SET title = ?, synopsis = ?, style_prefix = ? WHERE id = ?')
          .run(title, String(first.logline ?? ''), String(first.style_prefix ?? ''), p.id)
      }
      // 跨集合并角色：同名只留一行，有定妆图的优先。
      const merged = new Map<string, RawRow>()
      for (const ep of eps) {
        const rows = this.db.prepare('SELECT * FROM characters WHERE episode_id = ?').all(ep.id) as RawRow[]
        for (const c of rows) {
          const prev = merged.get(c.name)
          if (!prev || (!prev.ref_url && c.ref_url)) merged.set(c.name, c)
        }
      }
      for (const c of merged.values()) {
        this.db.prepare('INSERT INTO characters_v2(id,project_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
          .run(c.id, p.id, c.name, c.appearance, c.ref_url, c.archive_url, c.status, c.error)
      }
    }
  }
  // ---- projects ----
  listProjects(): ProjectRow[] { return this.db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all().map(mapProjectRow) }
  getProject(id: string): ProjectRow | undefined { const r = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id); return r ? mapProjectRow(r) : undefined }
  /**
   * 建一部剧。`mode` 定了它走哪条生产线，**建完不可改**——见 SCHEMA_V5。
   * 不传按表单式算：这个默认值只服务于内部调用点（比如复制项目），
   * 用户那条路一定是显式选过的。
   */
  createProject(title: string, mode: ProjectMode = 'studio'): ProjectRow {
    const p: ProjectRow = { id: randomUUID(), title, synopsis: '', stylePrefix: '', coverShotId: null, status: 'idle', mode, createdAt: Date.now(), updatedAt: Date.now() }
    this.db.prepare('INSERT INTO projects(id,title,synopsis,style_prefix,cover_shot_id,status,mode,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(p.id, p.title, p.synopsis, p.stylePrefix, p.coverShotId, p.status, p.mode, p.createdAt, p.updatedAt)
    return p
  }
  renameProject(id: string, title: string): void { this.db.prepare('UPDATE projects SET title = ?, updated_at = ? WHERE id = ?').run(title, Date.now(), id) }
  /** 更新项目层的「剧」信息（剧名 / 全剧梗概 / 统一风格词）。 */
  updateProject(id: string, patch: Partial<Pick<ProjectRow, 'title' | 'synopsis' | 'stylePrefix' | 'status'>>): void {
    const p = this.getProject(id); if (!p) throw new Error('project not found')
    const n = { ...p, ...patch }
    this.db.prepare('UPDATE projects SET title=?, synopsis=?, style_prefix=?, status=?, updated_at=? WHERE id=?')
      .run(n.title, n.synopsis, n.stylePrefix, n.status, Date.now(), id)
  }
  deleteProject(id: string): void { this.db.prepare('DELETE FROM projects WHERE id = ?').run(id) }
  duplicateProject(id: string, newTitle: string): ProjectRow {
    this.db.exec('BEGIN'); try {
      const src = this.getProject(id); if (!src) throw new Error('project not found')
      const p = this.createProject(newTitle, src.mode)   // 模式跟着源剧走
      this.updateProject(p.id, { synopsis: src.synopsis, stylePrefix: src.stylePrefix })
      // 班底属于项目，复制一次即可（v1 是每集一份，复制时会重复 N 遍）。
      for (const c of this.listCharacters(id)) {
        this.insertCharacter({ ...c, id: randomUUID(), projectId: p.id, status: 'pending', refUrl: c.refUrl, archiveUrl: c.archiveUrl, error: null })
      }
      for (const ep of this.listEpisodes(id)) {
        const nep = this.createEpisode(p.id, ep.idx, ep.title)
        this.updateEpisode(nep.id, { title: ep.title, logline: ep.logline })
        for (const s of this.listShots(ep.id)) {
          this.insertShot({ ...s, id: randomUUID(), episodeId: nep.id, imageUrl: null, videoUrl: null, videoActualDuration: null, status: 'pending', error: null, retryCount: 0, seed: null })
        }
      }
      this.db.exec('COMMIT')
      return p
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  // ---- episodes ----
  listEpisodes(projectId: string): EpisodeRow[] { return this.db.prepare('SELECT * FROM episodes WHERE project_id = ? ORDER BY idx').all(projectId).map(mapEpisodeRow) }
  getEpisode(id: string): EpisodeRow | undefined { const r = this.db.prepare('SELECT * FROM episodes WHERE id = ?').get(id); return r ? mapEpisodeRow(r) : undefined }
  createEpisode(projectId: string, idx: number, title: string): EpisodeRow {
    const ep: EpisodeRow = { id: randomUUID(), projectId, idx, title, logline: '', videoResolution: DEFAULT_VIDEO_RESOLUTION, status: 'idle', createdAt: Date.now(), updatedAt: Date.now() }
    this.db.prepare('INSERT INTO episodes(id,project_id,idx,title,logline,style_prefix,video_resolution,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(ep.id, ep.projectId, ep.idx, ep.title, ep.logline, '', ep.videoResolution, ep.status, ep.createdAt, ep.updatedAt)
    return ep
  }
  /** 改分辨率不走这里——那要连带作废已出的视频段，见 setEpisodeResolution。 */
  updateEpisode(id: string, patch: Partial<Pick<EpisodeRow, 'title' | 'logline' | 'status'>>): void {
    const ep = this.getEpisode(id); if (!ep) throw new Error('episode not found')
    const next = { ...ep, ...patch }
    this.db.prepare('UPDATE episodes SET title=?, logline=?, status=?, updated_at=? WHERE id=?')
      .run(next.title, next.logline, next.status, Date.now(), id)
  }

  /**
   * 换分辨率：作废本集已生成的视频段，返回被作废的段数。
   *
   * 必须连带作废——一集里混着两种分辨率的段，concat `-c copy` 会拼出一个
   * 同时含两种尺寸帧的坏 mp4（实测）。分镜图保留：图是 1440x2560 出的，
   * 跟视频分辨率无关，重出视频不需要重出图，省一笔。
   * 分辨率没变则一个字都不动，也不返回作废数——避免手滑点回原值白烧钱。
   */
  setEpisodeResolution(id: string, resolution: VideoResolution): { changed: boolean; discardedVideos: number } {
    // 白名单校验放在最底层：脏值宁可原地拒绝，也不能流到方舟请求里。
    if (!isVideoResolution(resolution)) throw new Error(`不支持的分辨率：${resolution}`)
    const ep = this.getEpisode(id); if (!ep) throw new Error('episode not found')
    if (ep.videoResolution === resolution) return { changed: false, discardedVideos: 0 }
    this.db.exec('BEGIN'); try {
      const affected = this.db.prepare(
        "SELECT COUNT(*) AS n FROM shots WHERE episode_id = ? AND video_url IS NOT NULL AND video_url != ''",
      ).get(id) as RawRow
      this.db.prepare(
        "UPDATE shots SET video_url = NULL, video_actual_duration = NULL, seed = NULL,"
        + " status = CASE WHEN image_url IS NOT NULL AND image_url != '' THEN 'image_ready' ELSE 'pending' END"
        + " WHERE episode_id = ? AND video_url IS NOT NULL AND video_url != ''",
      ).run(id)
      // ⚠️ 故意**不**碰 updated_at。前端的剧本草稿是按 episode.updatedAt 播种的
      // （client/scriptDraft.ts 的 seedOf），一 bump 就地重置——用户改了台词还没保存
      // 时切一下清晰度，编辑就没了。分辨率不是剧本内容，本来也不该算作剧本被改写。
      this.db.prepare('UPDATE episodes SET video_resolution = ? WHERE id = ?').run(resolution, id)
      this.db.exec('COMMIT')
      return { changed: true, discardedVideos: Number(affected?.n ?? 0) }
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  deleteEpisode(id: string): void {
    const ep = this.getEpisode(id); if (!ep) return
    this.db.exec('BEGIN'); try {
      this.db.prepare('DELETE FROM episodes WHERE id = ?').run(id)
      // 集号必须连续：删掉第 2 集后，第 3 集要变成第 2 集，否则侧边栏会
      // 出现 1、3、4 这种断号，"第几集"也不再等于它在剧里的位置。
      //
      // 标题若恰好就是「第<旧集号>集」，说明它是派生出来的占位名而不是用户
      // 起的名字，一并跟着重排——否则会出现"第 2 集"这一行标题写着"第3集"。
      const rest = this.db.prepare('SELECT id, idx, title FROM episodes WHERE project_id = ? ORDER BY idx').all(ep.projectId) as RawRow[]
      const stmt = this.db.prepare('UPDATE episodes SET idx = ?, title = ? WHERE id = ?')
      rest.forEach((r, i) => {
        const next = i + 1
        const title = String(r.title ?? '') === `第${r.idx}集` ? `第${next}集` : String(r.title ?? '')
        stmt.run(next, title, r.id)
      })
      this.db.exec('COMMIT')
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  // ---- characters（项目级班底）----
  listCharacters(projectId: string): CharacterRow[] { return this.db.prepare('SELECT * FROM characters WHERE project_id = ? ORDER BY rowid').all(projectId).map(mapCharacterRow) }
  getCharacter(projectId: string, name: string): CharacterRow | undefined { const r = this.db.prepare('SELECT * FROM characters WHERE project_id = ? AND name = ?').get(projectId, name); return r ? mapCharacterRow(r) : undefined }
  insertCharacter(c: CharacterRow): void {
    this.db.prepare('INSERT INTO characters(id,project_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
      .run(c.id, c.projectId, c.name, c.appearance, c.refUrl, c.archiveUrl, c.status, c.error)
  }
  updateCharacter(id: string, patch: Partial<Pick<CharacterRow, 'name' | 'appearance' | 'refUrl' | 'archiveUrl' | 'status' | 'error'>>): void {
    const raw = this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id); if (!raw) throw new Error('character not found')
    const c = mapCharacterRow(raw)
    const n = { ...c, ...patch }
    this.db.prepare('UPDATE characters SET name=?, appearance=?, ref_url=?, archive_url=?, status=?, error=? WHERE id=?')
      .run(n.name, n.appearance, n.refUrl, n.archiveUrl, n.status, n.error, id)
  }
  /** 按名字对齐全剧班底：同名更新 appearance（保留定妆图），新增插入，缺失删除。 */
  syncCharacters(projectId: string, characters: { name: string; appearance: string }[]): void {
    this.db.exec('BEGIN'); try {
      const existing = this.listCharacters(projectId)
      const want = new Set(characters.map((c) => c.name))
      for (const c of existing) {
        if (!want.has(c.name)) this.db.prepare('DELETE FROM characters WHERE id = ?').run(c.id)
      }
      for (const c of characters) {
        const found = this.getCharacter(projectId, c.name)
        if (found) this.updateCharacter(found.id, { appearance: c.appearance })
        else this.insertCharacter({ id: randomUUID(), projectId, name: c.name, appearance: c.appearance, refUrl: null, archiveUrl: null, status: 'pending', error: null })
      }
      this.db.exec('COMMIT')
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  /** 追加班底成员：已存在的名字原样保留（连同定妆图），只补新人。 */
  addCharacters(projectId: string, characters: { name: string; appearance: string }[]): void {
    this.db.exec('BEGIN'); try {
      for (const c of characters) {
        if (this.getCharacter(projectId, c.name)) continue
        this.insertCharacter({ id: randomUUID(), projectId, name: c.name, appearance: c.appearance, refUrl: null, archiveUrl: null, status: 'pending', error: null })
      }
      this.db.exec('COMMIT')
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  // ---- shots ----
  listShots(episodeId: string): ShotRow[] { return this.db.prepare('SELECT * FROM shots WHERE episode_id = ? ORDER BY idx').all(episodeId).map(mapShotRow) }
  getShot(id: string): ShotRow | undefined { const r = this.db.prepare('SELECT * FROM shots WHERE id = ?').get(id); return r ? mapShotRow(r) : undefined }
  insertShot(s: ShotRow): void {
    this.db.prepare('INSERT INTO shots(id,episode_id,idx,characters,scene,blocking,anchor,image_prompt,motion_prompt,duration,subtitle_text,subtitle_size,subtitle_color,image_url,video_url,video_actual_duration,status,error,retry_count,seed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      // 三段兜 ?? ''：v4 之前构造的 ShotRow（老调用点、测试夹具）没有这三个字段，
    // 直接绑 undefined 会被 node:sqlite 拒收。读出侧 mapShotRow 也是同样的兜法。
    .run(s.id, s.episodeId, s.idx, JSON.stringify(s.characters), s.scene ?? '', s.blocking ?? '', s.anchor ?? '', s.imagePrompt, s.motionPrompt, s.duration, s.subtitleText, s.subtitleSize, s.subtitleColor, s.imageUrl, s.videoUrl, s.videoActualDuration, s.status, s.error, s.retryCount, s.seed)
  }
  deleteShot(id: string): void { this.db.prepare('DELETE FROM shots WHERE id=?').run(id) }

  /** 重排 idx 为连续的 1..N。分镜必须连号——视频段是首尾帧链式的，
   *  中间断号会让 imageUrls[idx-1] 索引错位。 */
  renumberShots(episodeId: string, orderedIds: string[]): void {
    const stmt = this.db.prepare('UPDATE shots SET idx=? WHERE id=?')
    orderedIds.forEach((id, i) => stmt.run(i + 1, id))
  }

  updateShot(id: string, patch: Partial<Pick<ShotRow, 'characters' | 'scene' | 'blocking' | 'anchor' | 'imagePrompt' | 'motionPrompt' | 'duration' | 'subtitleText' | 'subtitleSize' | 'subtitleColor' | 'imageUrl' | 'videoUrl' | 'videoActualDuration' | 'status' | 'error' | 'retryCount' | 'seed'>>): void {
    // 「这一行不见了」在流水线里只有一种成因：跑到一半分镜被重写过
    // （saveEpisodeScript 删旧行、建新 id）。原来的 'shot not found' 让用户
    // 完全无从下手——服务端现在拦住了这种并发（assertNotGenerating），
    // 万一还是漏进来，起码把话说清楚。
    const s = this.getShot(id)
    if (!s) throw new Error(`分镜 ${id.slice(0, 8)} 已不存在——这一集在生成过程中被重写过，本轮作废。请重新点「生成本集」。`)
    const n = { ...s, ...patch }
    // 三段是事实来源，imagePrompt 是投影：动了任何一段就重拼，免得库里两者对不上
    // ——真正喂给出图模型的是 imagePrompt，不重拼的话用户改了站位却毫无效果。
    // 显式传 imagePrompt（老调用点、以及 parse 时已经拼好的）则以传入的为准。
    if (patch.imagePrompt === undefined && (patch.scene !== undefined || patch.blocking !== undefined || patch.anchor !== undefined)) {
      n.imagePrompt = composeImagePrompt(n)
    }
    this.db.prepare('UPDATE shots SET characters=?, scene=?, blocking=?, anchor=?, image_prompt=?, motion_prompt=?, duration=?, subtitle_text=?, subtitle_size=?, subtitle_color=?, image_url=?, video_url=?, video_actual_duration=?, status=?, error=?, retry_count=?, seed=? WHERE id=?')
      .run(JSON.stringify(n.characters), n.scene, n.blocking, n.anchor, n.imagePrompt, n.motionPrompt, n.duration, n.subtitleText, n.subtitleSize, n.subtitleColor, n.imageUrl, n.videoUrl, n.videoActualDuration, n.status, n.error, n.retryCount, n.seed, id)
  }
  // ---- runs ----
  createRun(episodeId: string): RunRow {
    const r: RunRow = { id: randomUUID(), episodeId, stage: null, status: 'running', progress: '{}', error: null, startedAt: Date.now(), finishedAt: null }
    this.db.prepare('INSERT INTO runs(id,episode_id,stage,status,progress,error,started_at,finished_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(r.id, r.episodeId, r.stage, r.status, r.progress, r.error, r.startedAt, r.finishedAt)
    return r
  }
  updateRun(id: string, patch: Partial<Pick<RunRow, 'stage' | 'status' | 'progress' | 'error' | 'finishedAt'>>): void {
    const raw = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id); if (!raw) throw new Error('run not found')
    const r = mapRunRow(raw)
    const n = { ...r, ...patch }
    this.db.prepare('UPDATE runs SET stage=?, status=?, progress=?, error=?, finished_at=? WHERE id=?')
      .run(n.stage, n.status, n.progress, n.error, n.finishedAt, id)
  }
  getRun(id: string): RunRow | undefined { const r = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id); return r ? mapRunRow(r) : undefined }
  latestRun(episodeId: string): RunRow | undefined { const r = this.db.prepare('SELECT * FROM runs WHERE episode_id = ? ORDER BY started_at DESC LIMIT 1').get(episodeId); return r ? mapRunRow(r) : undefined }
  // ---- deliverables ----
  putDeliverable(episodeId: string, kind: DeliverableRow['kind'], value: string): void {
    this.db.prepare('INSERT INTO deliverables(id,episode_id,kind,value,created_at) VALUES (?,?,?,?,?)').run(randomUUID(), episodeId, kind, value, Date.now())
  }
  listDeliverables(episodeId: string): DeliverableRow[] { return this.db.prepare('SELECT * FROM deliverables WHERE episode_id = ? ORDER BY created_at').all(episodeId).map(mapDeliverableRow) }
  // ---- 剧本生成的批量写入 ----

  /**
   * 落全剧设定。班底走 syncCharacters 而不是「删了重建」：重建会连同已生成的
   * 定妆图一起丢掉，重新出图既费积分、又会让已经出过片的旧集人物换脸。
   */
  saveSeriesBible(projectId: string, bible: SeriesBible): void {
    this.updateProject(projectId, { title: bible.title, synopsis: bible.synopsis, stylePrefix: bible.stylePrefix })
    this.syncCharacters(projectId, bible.characters)
  }

  /** 落单集剧本：整集分镜替换，班底不动（班底归项目）。 */
  saveEpisodeScript(episodeId: string, script: EpisodeScript): void {
    this.db.exec('BEGIN'); try {
      this.db.prepare('DELETE FROM shots WHERE episode_id = ?').run(episodeId)
      script.shots.forEach((s, i) => this.insertShot({
        id: randomUUID(), episodeId, idx: i + 1, characters: s.characters,
        scene: s.scene, blocking: s.blocking, anchor: s.anchor, imagePrompt: s.imagePrompt, motionPrompt: s.motionPrompt,
        duration: s.duration, subtitleText: s.subtitleText, subtitleSize: 15, subtitleColor: '#FFFFFF',
        imageUrl: null, videoUrl: null, videoActualDuration: null, status: 'pending', error: null, retryCount: 0, seed: null,
      }))
      this.updateEpisode(episodeId, { title: script.title, logline: script.logline })
      this.db.exec('COMMIT')
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  loadEpisodeScript(episodeId: string): EpisodeScript {
    const ep = this.getEpisode(episodeId); if (!ep) throw new Error('episode not found')
    return {
      title: ep.title, logline: ep.logline,
      shots: this.listShots(episodeId).map(s => ({ characters: s.characters, scene: s.scene, blocking: s.blocking, anchor: s.anchor, imagePrompt: s.imagePrompt, motionPrompt: s.motionPrompt, duration: s.duration, subtitleText: s.subtitleText })),
    }
  }

  /**
   * 写这一集剧本时喂给模型的"前情提要"：本集之前每一集的集号、标题、梗概
   * 与末镜台词。没有它，第 2 集就只是另一个独立故事——这正是 v1 的病根。
   */
  priorEpisodes(projectId: string, beforeIdx: number): { idx: number; title: string; logline: string; lastLine: string }[] {
    return this.listEpisodes(projectId)
      .filter((e) => e.idx < beforeIdx)
      // 没写成剧本的集要滤掉。写作阶段现在允许跳过失败的集（autopilot.ts），
      // 不滤的话下一集会收到一条「第 3 集《》：」的空前情——比缺这一环更糟，
      // 模型会当真去承接一个不存在的剧情。
      .filter((e) => e.logline.trim() !== '')
      .map((e) => {
        const shots = this.listShots(e.id)
        // 钩子台词在**倒数第二镜**：末镜只当最后一段的终点画面，它的台词不进成片
        // （pipeline 的 subtitles 是 okShots.slice(0,-1)），拿它当「上集结尾」会让
        // 下一集去承接一句观众根本没听到的话。末镜台词为空时这里也自然回落。
        const tail = shots.at(-2)?.subtitleText || shots.at(-1)?.subtitleText || ''
        return { idx: e.idx, title: e.title, logline: e.logline, lastLine: tail }
      })
  }
}
