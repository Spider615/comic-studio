/**
 * 工作流资产库 —— 运营侧配的东西，全站共用一份。
 *
 * ── 为什么不能放进用户的 DSH_HOME ──────────────────────────────────────
 * 网关的形态是「一人一份独立的梦序」：每人一个 `$DSH_HOME`、一个 dsh web
 * 实例、一份自己的 SQLite。而运营上传一个 workflow 是要给**所有人**用的，
 * 落进任何一个人的 home 都只有那个人看得见。所以它跟 accounts.json /
 * meter.db 同级，住在网关这一侧——跟账本同一条理由：被配置的一方不该握着
 * 配置。
 *
 * 反过来也成立：用户库（各自的 comic-studio.db）里只存**引用**——哪一镜
 * 用了哪个 workflow 版本、哪个预设——实体永远在这边。这样运营发一个新版
 * 本，所有实例下一次渲染就吃到，不用往每个 home 里同步文件。
 *
 * ── 版本是不可变的 ────────────────────────────────────────────────────
 * `workflow_versions` 一旦写进去，`api_json` / `manifest` 就不再改。要改就
 * 发新版本。理由是可追溯：`shots` 表记着 workflow_version_id，如果版本内容
 * 可变，「这一镜是哪一版出的」就答不了——而那正是这套东西存在的意义：让
 * 效果能一版一版收敛，而不是每次重新赌。
 *
 * 可变的只有 `status`（草稿 → 校验通过 → 发布 → 废弃）和 `note`。内容不行。
 *
 * ── 为什么存的是 API 格式而不是 UI 格式 ───────────────────────────────
 * ComfyUI 的工作流有两种 JSON：UI 格式带画布坐标和连线，用来拖回画布；API
 * 格式是 `{"节点id": {class_type, inputs}}`，是 `/prompt` 唯一吃的东西。
 * 渲染路径要的是后者，所以库里存后者。运营在画布上编辑完，用「导出（API）」
 * 拿到的就是它。上传时会校验形状，UI 格式会被当场打回。
 *
 * ── 一条硬规矩：这一层不碰渲染路径 ────────────────────────────────────
 * 这个库只被运营端（写）和 comfy-adapter（读）用。它挂了，正在跑的方舟渲染
 * 一点不受影响——这也是为什么它是独立的库文件而不是塞进 meter.db。
 */
import { DatabaseSync } from 'node:sqlite'
import { KIND_IDS, isKind } from './kinds.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * workflow 的用途。渲染路径按 kind 找「当前发布版」，所以这是 pipeline 和
 * 运营端之间的契约，不是随便的标签。新增用途要同时改 comfy-adapter。
 */
export const WORKFLOW_KINDS = KIND_IDS

/**
 * 版本状态机。只允许沿着这个方向走，不能回头——回头等于「已经发出去的版本
 * 又变回草稿」，而下游的 shots 已经引用了它。
 *
 *   draft ──→ validated ──→ published ──→ deprecated
 *     └──────────────────────────────────────┘
 *
 * deprecated 之后不再被渲染路径选中，但历史 shots 仍能追溯到它。
 */
export const VERSION_STATUSES = Object.freeze(['draft', 'validated', 'published', 'deprecated'])

const TRANSITIONS = Object.freeze({
  draft: ['validated', 'deprecated'],
  validated: ['published', 'draft', 'deprecated'],
  published: ['deprecated'],
  deprecated: [],
})

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS asset_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);

CREATE TABLE IF NOT EXISTS workflows(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INT NOT NULL,
  updated_at INT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_versions(
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  version INT NOT NULL,
  api_json TEXT NOT NULL,
  manifest TEXT NOT NULL DEFAULT '{"params":[]}',
  status TEXT NOT NULL DEFAULT 'draft',
  validation TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INT NOT NULL,
  UNIQUE(workflow_id, version)
);

CREATE TABLE IF NOT EXISTS presets(
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  values_json TEXT NOT NULL DEFAULT '{}',
  is_default INT NOT NULL DEFAULT 0,
  created_at INT NOT NULL,
  updated_at INT NOT NULL,
  UNIQUE(workflow_id, name)
);

CREATE INDEX IF NOT EXISTS idx_versions_workflow ON workflow_versions(workflow_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_versions_status ON workflow_versions(status);
CREATE INDEX IF NOT EXISTS idx_workflows_kind ON workflows(kind);
`

/**
 * 一个 kind 同时只能有一个「已发布」版本 —— 渲染路径按 kind 取当前版本，
 * 两个就没法确定取哪个。用**部分唯一索引**在库层面钉死，而不是靠应用层
 * 记得先降级旧版：应用层总有忘的时候，而这个约束一旦破了，表现是「有些
 * 镜用新版有些用旧版」这种极难定位的错。
 *
 * ⚠️ 这一版**名不副实**：索引名叫 per_kind，建的却是 workflow_id。它钉住的是
 * 「一个 workflow 只有一个发布版」，而同一个 kind 下的两个不同 workflow 可以
 * 同时 published——正好是上面那段注释说要防的那件事。V3 修。
 * 保留原文不改：迁移是按版本号只跑一次的，改了它对已经跑过 V2 的库没有任何
 * 作用，只会让「库里到底是什么形状」跟这份代码对不上。
 */
const SCHEMA_V2 = `
CREATE UNIQUE INDEX IF NOT EXISTS uniq_published_per_kind
  ON workflow_versions(workflow_id)
  WHERE status = 'published';
`

/**
 * 把唯一索引真正建到 kind 上。
 *
 * ── 为什么要把 kind 抄一份到版本行上 ──────────────────────────────────
 * SQLite 的部分唯一索引只能引用**本表**的列，而 kind 住在 workflows 上。
 * 要在库层面钉死这条约束，就只能把它反规范化过来。代价是多一处要同步的
 * 数据——但 `kind` 建完就再也不改（没有任何一条 UPDATE 碰它，renameWorkflow
 * 只动 name/note），所以这份副本不会漂。
 *
 * 换个做法（触发器、或者干脆只靠应用层扫）都比这个差：触发器把约束藏进了
 * 一个没人会去读的地方，而应用层的检查正是这条注释一开始就说了不能指望的东西。
 *
 * ── 顺序不能换：先去重，再建索引 ──────────────────────────────────────
 * 旧索引没拦住的事，库里可能已经发生了。带着重复数据建唯一索引会直接失败，
 * 而失败点在**构造函数**里——那意味着网关起不来。所以先把同一个 kind 下多出来
 * 的发布版降级，只留最新的一个。
 *
 * 「最新」按 created_at 排，同一毫秒用 rowid 兜底——两个版本在同一毫秒发布是
 * 极小概率，但把它留成不确定的，就等于把这次修复变成下一个「有些镜用新版」。
 */
const SCHEMA_V3 = `
ALTER TABLE workflow_versions ADD COLUMN kind TEXT NOT NULL DEFAULT '';

UPDATE workflow_versions
   SET kind = COALESCE((SELECT w.kind FROM workflows w WHERE w.id = workflow_id), '');

UPDATE workflow_versions SET status = 'deprecated'
 WHERE status = 'published'
   AND EXISTS (
     SELECT 1 FROM workflow_versions o
      WHERE o.status = 'published'
        AND o.kind = workflow_versions.kind
        AND (o.created_at > workflow_versions.created_at
             OR (o.created_at = workflow_versions.created_at AND o.rowid > workflow_versions.rowid))
   );

DROP INDEX IF EXISTS uniq_published_per_kind;

CREATE UNIQUE INDEX uniq_published_per_kind
  ON workflow_versions(kind)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_versions_kind ON workflow_versions(kind);
`

export class AssetStore {
  /** @param {string} dbPath 库文件路径。父目录不存在会建。 */
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec('PRAGMA foreign_keys = ON')
    this.#migrate()
  }

  #migrate() {
    this.db.exec('CREATE TABLE IF NOT EXISTS asset_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL)')
    const applied = new Set(
      this.db.prepare('SELECT version FROM asset_migrations').all().map((r) => r.version),
    )
    for (const [version, sql] of [[1, SCHEMA_V1], [2, SCHEMA_V2], [3, SCHEMA_V3]]) {
      if (applied.has(version)) continue
      this.db.exec(sql)
      this.db.prepare('INSERT INTO asset_migrations(version, applied_at) VALUES(?, ?)')
        .run(version, Date.now())
    }
  }

  close() { this.db.close() }

  // ── workflow ──────────────────────────────────────────────────────────

  /**
   * 建一个 workflow（还没有任何版本）。
   * @param {{kind: string, name: string, note?: string}} input
   */
  createWorkflow({ kind, name, note = '' }) {
    if (!isKind(kind)) throw new Error(`未知的 kind：${kind}`)
    const trimmed = String(name ?? '').trim()
    if (!trimmed) throw new Error('name 不能为空')
    const id = randomUUID()
    const now = Date.now()
    this.db.prepare(
      'INSERT INTO workflows(id, kind, name, note, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
    ).run(id, kind, trimmed, note, now, now)
    return this.getWorkflow(id)
  }

  getWorkflow(id) {
    return this.db.prepare('SELECT * FROM workflows WHERE id = ?').get(id) ?? null
  }

  /** 列出所有 workflow，附带版本计数和当前发布版号。运营端首页就是这个。 */
  listWorkflows() {
    return this.db.prepare(`
      SELECT w.*,
             (SELECT COUNT(*) FROM workflow_versions v WHERE v.workflow_id = w.id) AS version_count,
             (SELECT v.version FROM workflow_versions v
               WHERE v.workflow_id = w.id AND v.status = 'published') AS published_version
        FROM workflows w
       ORDER BY w.kind, w.name
    `).all()
  }

  renameWorkflow(id, name, note) {
    const trimmed = String(name ?? '').trim()
    if (!trimmed) throw new Error('name 不能为空')
    this.db.prepare('UPDATE workflows SET name = ?, note = ?, updated_at = ? WHERE id = ?')
      .run(trimmed, note ?? '', Date.now(), id)
    return this.getWorkflow(id)
  }

  /** 删 workflow 会级联删掉它的所有版本和预设。运营端要二次确认。 */
  deleteWorkflow(id) {
    this.db.prepare('DELETE FROM workflows WHERE id = ?').run(id)
  }

  // ── version ───────────────────────────────────────────────────────────

  /**
   * 上一个新版本。版本号自增，内容此后不可变。
   *
   * `apiJson` 存成字符串而不是解析后再序列化：**逐字保留运营上传的那份**。
   * 重新序列化会丢掉键序，而 ComfyUI 的节点 id 是字符串键，键序变了之后
   * 「跟上一版 diff 一下」就没法看了。
   *
   * @param {{workflowId: string, apiJson: string, manifest?: object,
   *          note?: string, createdBy?: string}} input
   */
  addVersion({ workflowId, apiJson, manifest, note = '', createdBy = '' }) {
    const wf = this.getWorkflow(workflowId)
    if (!wf) throw new Error('workflow 不存在')
    const next = (this.db.prepare(
      'SELECT COALESCE(MAX(version), 0) AS v FROM workflow_versions WHERE workflow_id = ?',
    ).get(workflowId).v ?? 0) + 1
    const id = randomUUID()
    // kind 抄一份到版本行上：唯一索引要靠它（见 SCHEMA_V3）。这份副本不会漂——
    // kind 建完就不再改。
    this.db.prepare(`
      INSERT INTO workflow_versions(id, workflow_id, kind, version, api_json, manifest, status, note, created_by, created_at)
      VALUES(?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)
    `).run(
      id, workflowId, wf.kind, next, apiJson,
      JSON.stringify(manifest ?? { params: [] }),
      note, createdBy, Date.now(),
    )
    return this.getVersion(id)
  }

  getVersion(id) {
    return this.db.prepare('SELECT * FROM workflow_versions WHERE id = ?').get(id) ?? null
  }

  /** 列版本时**不带 api_json** —— 一份工作流几十上百 KB，列表页不需要。 */
  listVersions(workflowId) {
    return this.db.prepare(`
      SELECT id, workflow_id, version, manifest, status, validation, note, created_by, created_at
        FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC
    `).all(workflowId)
  }

  /**
   * 渲染路径唯一的入口：按 kind 取当前发布版。
   * 取不到就该让调用方明确失败，而不是悄悄回退到某个草稿版。
   *
   * ORDER BY 在唯一索引成立时是多余的——但 `LIMIT 1` 配上一个**没有排序的**
   * 查询，等于把「取哪一个」交给查询计划。约束万一因为哪次迁移出岔子没建上，
   * 症状就是「同一天两次渲染用了不同的版本」，而那种错查不出来。排一下不要钱。
   */
  publishedVersionForKind(kind) {
    return this.db.prepare(`
      SELECT v.*, w.name AS workflow_name
        FROM workflow_versions v JOIN workflows w ON w.id = v.workflow_id
       WHERE v.kind = ? AND v.status = 'published'
       ORDER BY v.created_at DESC, v.rowid DESC
       LIMIT 1
    `).get(kind) ?? null
  }

  /** manifest 可改——它是「暴露哪些参数」的声明，改它不改渲染结果。 */
  setManifest(versionId, manifest) {
    const v = this.getVersion(versionId)
    if (!v) throw new Error('版本不存在')
    if (v.status === 'deprecated') throw new Error('已废弃的版本不能再改 manifest')
    this.db.prepare('UPDATE workflow_versions SET manifest = ? WHERE id = ?')
      .run(JSON.stringify(manifest ?? { params: [] }), versionId)
    return this.getVersion(versionId)
  }

  /** 依赖校验的结果，原样存下来给运营看「缺什么」。 */
  setValidation(versionId, validation) {
    this.db.prepare('UPDATE workflow_versions SET validation = ? WHERE id = ?')
      .run(validation == null ? null : JSON.stringify(validation), versionId)
    return this.getVersion(versionId)
  }

  /**
   * 改状态。走状态机，非法迁移直接抛。
   *
   * 发布时会先把同一个 **kind** 的旧发布版降为 deprecated ——**在一个事务里**，
   * 否则中间那一瞬有两个 published，正好撞上库层的唯一索引。
   *
   * 按 kind 扫而不是按 workflow_id 扫：渲染路径是拿 kind 去要版本的
   * （publishedVersionForKind），所以「同时只有一个」这件事必须在 kind 这一层
   * 成立。只扫 workflow_id 的话，运营给同一个 kind 建第二个 workflow 再发布，
   * 库里就有两个 published——而这正是 V3 之前的行为。
   */
  setStatus(versionId, status) {
    if (!VERSION_STATUSES.includes(status)) throw new Error(`未知状态：${status}`)
    const v = this.getVersion(versionId)
    if (!v) throw new Error('版本不存在')
    if (v.status === status) return v
    if (!TRANSITIONS[v.status].includes(status)) {
      throw new Error(`不允许的状态迁移：${v.status} → ${status}`)
    }
    if (status === 'published') {
      this.db.exec('BEGIN')
      try {
        this.db.prepare(
          "UPDATE workflow_versions SET status = 'deprecated' WHERE kind = ? AND status = 'published'",
        ).run(v.kind)
        this.db.prepare('UPDATE workflow_versions SET status = ? WHERE id = ?').run(status, versionId)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    } else {
      this.db.prepare('UPDATE workflow_versions SET status = ? WHERE id = ?').run(status, versionId)
    }
    this.db.prepare('UPDATE workflows SET updated_at = ? WHERE id = ?').run(Date.now(), v.workflow_id)
    return this.getVersion(versionId)
  }

  // ── preset ────────────────────────────────────────────────────────────

  /**
   * 预设是**运营调出来的一组参数值**，用户端只看得到它的名字（"夜戏-柔光"）。
   * 没有预设，调参结果就无法沉淀——下周又从头调一遍。
   */
  upsertPreset({ workflowId, name, values, isDefault = false }) {
    const trimmed = String(name ?? '').trim()
    if (!trimmed) throw new Error('预设名不能为空')
    if (!this.getWorkflow(workflowId)) throw new Error('workflow 不存在')
    const now = Date.now()
    const existing = this.db.prepare('SELECT id FROM presets WHERE workflow_id = ? AND name = ?')
      .get(workflowId, trimmed)
    const id = existing?.id ?? randomUUID()
    this.db.exec('BEGIN')
    try {
      if (existing) {
        this.db.prepare('UPDATE presets SET values_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(values ?? {}), now, id)
      } else {
        this.db.prepare(
          'INSERT INTO presets(id, workflow_id, name, values_json, is_default, created_at, updated_at) VALUES(?, ?, ?, ?, 0, ?, ?)',
        ).run(id, workflowId, trimmed, JSON.stringify(values ?? {}), now, now)
      }
      if (isDefault) {
        this.db.prepare('UPDATE presets SET is_default = 0 WHERE workflow_id = ?').run(workflowId)
        this.db.prepare('UPDATE presets SET is_default = 1 WHERE id = ?').run(id)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return this.db.prepare('SELECT * FROM presets WHERE id = ?').get(id)
  }

  listPresets(workflowId) {
    return this.db.prepare(
      'SELECT * FROM presets WHERE workflow_id = ? ORDER BY is_default DESC, name',
    ).all(workflowId)
  }

  deletePreset(id) {
    this.db.prepare('DELETE FROM presets WHERE id = ?').run(id)
  }
}
