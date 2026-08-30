/**
 * 记账库 —— 一条调用一行，钱和用量都在里面。
 *
 * ── 放在哪、谁能改 ────────────────────────────────────────────────────
 * 库文件跟 accounts.json 一样住在**网关这一侧**（usersRoot 的同级），不在任何
 * 一个用户的 DSH_HOME 里。理由跟 accounts.json 是同一条：那些目录是各人 dsh
 * 实例的家，实例读得到也写得了。**被计量的一方不该握着账本。**
 *
 * ── 为什么金额存整数 ──────────────────────────────────────────────────
 * cost_micros 是微元（1 元 = 1e6）。按元存浮点，几万行 SUM 出来会带小数尾巴，
 * 而且是那种"看着对、加起来差一分"的尾巴。整数没有这个问题。
 *
 * ── 视频为什么要两步记 ────────────────────────────────────────────────
 * 方舟出片是异步的：提交拿到 taskId，之后轮询。提交的那一刻还不知道会不会
 * 成功（风控拒绝很常见，见 ark-adapter.ts 的一堆 explain* 函数），所以：
 *
 *   提交 → 记一行 status='pending'，钱先算好但不算数；
 *   轮询到 succeeded → 同一行改成 'ok'；
 *   轮询到 failed    → 同一行改成 'failed'，钱清零。
 *
 * 落在 taskId 上而不是新插一行，因为轮询会打很多次，每次都插就是重复记账。
 *
 * ── 一条硬规矩：记账失败不许影响转发 ──────────────────────────────────
 * 这一层的每个写入口都自己吞异常。账本写不进去是运营方的问题，不该表现成
 * "用户点生成没反应"。丢一条账 < 掉一次生成。
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS meter_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS usage_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  uid TEXT NOT NULL,
  vendor TEXT NOT NULL,
  kind TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  variant TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ok',
  qty REAL NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros INTEGER NOT NULL DEFAULT 0,
  price_snapshot TEXT NOT NULL DEFAULT '{}',
  task_id TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_usage_uid_ts ON usage_events(uid, ts);
CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage_events(ts);
CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_task ON usage_events(task_id) WHERE task_id IS NOT NULL;
`

/**
 * v2：这笔钱**花在哪**。
 *
 * 只有 vendor/kind/model 的话，账单读起来是「deepseek text 3.2 元」——知道花了
 * 多少，不知道花在什么上。加两列：
 *
 *   · purpose —— 归类（立项 / 写剧本 / 定妆图 / 分镜图 / 出片 / 看图 / 对话 /
 *     搜索）。由计量代理从请求特征判定，判不出的留空，**不猜**。
 *   · summary —— 请求内容的头一小段（出图是画面描述，文本是 system 开头 +
 *     最后一句用户输入）。purpose 判不出来的时候，这一段是唯一的线索。
 */
const SCHEMA_V2 = `
ALTER TABLE usage_events ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
ALTER TABLE usage_events ADD COLUMN summary TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_usage_purpose ON usage_events(uid, purpose);
`

/**
 * v3：这一笔**有没有单价**。
 *
 * 「配了 0」和「没配价」算出来都是 0 元，但意思完全相反：前者是运营方明确说
 * 这项不要钱，后者是价目表漏了。不区分的话，最大的成本项（出片）悄悄按 0 计，
 * 总额会低到让人放心 —— 那是最坏的失败方向。
 *
 * 默认 1（已配价）是给**历史行**的：v3 之前的行都是在「有价就算、没价按 0」
 * 的规则下写的，把它们一律标成未配价会凭空造出一堆假警报。
 */
const SCHEMA_V3 = `
ALTER TABLE usage_events ADD COLUMN priced INT NOT NULL DEFAULT 1;
`

export class MeterStore {
  #db

  /**
   * @param path 库文件位置。目录会自动建。
   */
  constructor(path) {
    mkdirSync(dirname(path), { recursive: true })
    this.#db = new DatabaseSync(path)
    this.#db.exec('PRAGMA journal_mode = WAL')
    this.#migrate()
  }

  #migrate() {
    this.#db.exec('CREATE TABLE IF NOT EXISTS meter_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL)')
    const row = this.#db.prepare('SELECT MAX(version) AS v FROM meter_migrations').get()
    const current = row?.v ?? 0
    if (current < 1) {
      this.#db.exec('BEGIN')
      try {
        this.#db.exec(SCHEMA_V1)
        this.#db.prepare('INSERT INTO meter_migrations(version, applied_at) VALUES (1, ?)').run(Date.now())
        this.#db.exec('COMMIT')
      } catch (error) { this.#db.exec('ROLLBACK'); throw error }
    }
    if (current < 2) {
      this.#db.exec('BEGIN')
      try {
        this.#db.exec(SCHEMA_V2)
        this.#db.prepare('INSERT INTO meter_migrations(version, applied_at) VALUES (2, ?)').run(Date.now())
        this.#db.exec('COMMIT')
      } catch (error) { this.#db.exec('ROLLBACK'); throw error }
    }
    if (current < 3) {
      this.#db.exec('BEGIN')
      try {
        this.#db.exec(SCHEMA_V3)
        this.#db.prepare('INSERT INTO meter_migrations(version, applied_at) VALUES (3, ?)').run(Date.now())
        this.#db.exec('COMMIT')
      } catch (error) { this.#db.exec('ROLLBACK'); throw error }
    }
  }

  close() { try { this.#db.close() } catch { /* 关两次不算错 */ } }

  /**
   * 记一条。所有字段都有默认值，调用方只填它知道的那几个。
   * @returns 行 id；写失败返回 null（并打一条 error 日志）。
   */
  record(event) {
    try {
      const r = this.#db.prepare(`
        INSERT INTO usage_events(ts, uid, vendor, kind, model, variant, status, qty,
          input_tokens, cache_read_tokens, output_tokens, reasoning_tokens,
          cost_micros, price_snapshot, task_id, detail, purpose, summary, priced)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        event.ts ?? Date.now(), event.uid, event.vendor, event.kind,
        event.model ?? '', event.variant ?? '', event.status ?? 'ok', event.qty ?? 0,
        event.inputTokens ?? 0, event.cacheReadTokens ?? 0,
        event.outputTokens ?? 0, event.reasoningTokens ?? 0,
        event.costMicros ?? 0, JSON.stringify(event.priceSnapshot ?? {}),
        event.taskId ?? null, event.detail ?? null,
        event.purpose ?? '', event.summary ?? '',
        // 只有**显式**传 false 才算未配价：失败的调用、非模型调用本来就不该
        // 因为「没算钱」被当成价目表的漏洞。
        event.priced === false ? 0 : 1,
      )
      return Number(r.lastInsertRowid)
    } catch (error) {
      // UNIQUE(task_id) 撞车是**预期内**的：同一个视频任务被提交两次（重投）
      // 只该有一行。其余错误才值得吵。
      if (!/UNIQUE constraint/.test(error.message)) {
        console.error(`[meter] 记账写入失败：${error.message}`)
      }
      return null
    }
  }

  /**
   * 把一条 pending 的视频任务结账。
   *
   * 只动还是 pending 的行——轮询会重复看到 succeeded，第二次起必须是空操作，
   * 否则同一段视频会被反复算钱。这个"只改 pending"的条件写在 SQL 的 WHERE 里
   * 而不是先查后改，省掉一个竞态窗口。
   * @param status 'ok' 或 'failed'。failed 一并把钱清零。
   */
  settleTask(taskId, status, detail, reprice) {
    try {
      // 结账时拿到了权威用量（方舟按 token 计费，任务响应里可能带 usage）就
      // 一并改写金额——提交那一刻是按秒估的，这里是把估算换成真数。
      if (status === 'ok' && reprice) {
        const r = this.#db.prepare(
          `UPDATE usage_events SET status='ok', detail=?, cost_micros=?, priced=?, price_snapshot=?, output_tokens=?
           WHERE task_id=? AND status='pending'`,
        ).run(detail ?? null, reprice.costMicros, reprice.priced ? 1 : 0,
          JSON.stringify(reprice.priceSnapshot ?? {}), reprice.tokens ?? 0, taskId)
        return r.changes > 0
      }
      const sql = status === 'ok'
        ? `UPDATE usage_events SET status='ok', detail=? WHERE task_id=? AND status='pending'`
        : `UPDATE usage_events SET status='failed', cost_micros=0, detail=? WHERE task_id=? AND status='pending'`
      const r = this.#db.prepare(sql).run(detail ?? null, taskId)
      return r.changes > 0
    } catch (error) {
      console.error(`[meter] 结账失败 task=${taskId}：${error.message}`)
      return false
    }
  }

  /**
   * 按用户汇总。
   *
   * `status='failed'` 的行**留在库里但不计钱**（cost 已清零），这样管理页能
   * 显示"这个人有多少次生成是失败的"——那本身是个有用的信号：失败率高通常
   * 意味着他的角色外貌描述一直在撞风控，在烧掉的是重试的钱。
   *
   * pending 的钱算进 `pendingMicros` 单独一列，不混进 costMicros。一段视频
   * 提交了还没轮询到结果时就在这一档里，它可能会变成 0（失败），所以不该
   * 混进"已经花掉的钱"。
   */
  summarizeByUid({ from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
    const rows = this.#db.prepare(`
      SELECT uid,
        SUM(CASE WHEN status='ok' THEN cost_micros ELSE 0 END) AS cost_micros,
        SUM(CASE WHEN status='pending' THEN cost_micros ELSE 0 END) AS pending_micros,
        SUM(CASE WHEN status='ok' AND kind='image' THEN qty ELSE 0 END) AS images,
        SUM(CASE WHEN status='ok' AND kind='video' THEN qty ELSE 0 END) AS video_seconds,
        SUM(CASE WHEN status='ok' AND kind='video' THEN 1 ELSE 0 END) AS video_clips,
        SUM(CASE WHEN status='ok' THEN input_tokens + cache_read_tokens ELSE 0 END) AS input_tokens,
        SUM(CASE WHEN status='ok' THEN output_tokens ELSE 0 END) AS output_tokens,
        SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN kind='unknown' THEN 1 ELSE 0 END) AS unknown,
        SUM(CASE WHEN priced=0 AND status!='failed' THEN 1 ELSE 0 END) AS unpriced,
        COUNT(*) AS calls,
        MAX(ts) AS last_ts
      FROM usage_events WHERE ts >= ? AND ts <= ?
      GROUP BY uid ORDER BY cost_micros DESC
    `).all(from, to)
    return rows.map(mapSummary)
  }

  /** 单个用户的明细，按 用途/vendor/kind/model 分组 —— 「钱花在哪」的那张表。 */
  breakdownForUid(uid, { from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
    return this.#db.prepare(`
      SELECT purpose, vendor, kind, model, variant, MIN(priced) AS priced,
        SUM(CASE WHEN status='ok' THEN cost_micros ELSE 0 END) AS cost_micros,
        SUM(CASE WHEN status='ok' THEN qty ELSE 0 END) AS qty,
        SUM(CASE WHEN status='ok' THEN input_tokens + cache_read_tokens ELSE 0 END) AS input_tokens,
        SUM(CASE WHEN status='ok' THEN output_tokens ELSE 0 END) AS output_tokens,
        SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
        COUNT(*) AS calls
      FROM usage_events WHERE uid = ? AND ts >= ? AND ts <= ?
      GROUP BY purpose, vendor, kind, model, variant ORDER BY cost_micros DESC
    `).all(uid, from, to).map((r) => ({
      purpose: r.purpose, vendor: r.vendor, kind: r.kind, model: r.model, variant: r.variant,
      priced: Number(r.priced ?? 1) === 1,
      costMicros: Number(r.cost_micros ?? 0), qty: Number(r.qty ?? 0),
      inputTokens: Number(r.input_tokens ?? 0), outputTokens: Number(r.output_tokens ?? 0),
      failed: Number(r.failed ?? 0), calls: Number(r.calls ?? 0),
    }))
  }

  /** 全体合计。管理页顶部那一行。 */
  totals({ from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
    const r = this.#db.prepare(`
      SELECT
        SUM(CASE WHEN status='ok' THEN cost_micros ELSE 0 END) AS cost_micros,
        SUM(CASE WHEN status='pending' THEN cost_micros ELSE 0 END) AS pending_micros,
        SUM(CASE WHEN kind='unknown' THEN 1 ELSE 0 END) AS unknown,
        SUM(CASE WHEN priced=0 AND status!='failed' THEN 1 ELSE 0 END) AS unpriced,
        COUNT(*) AS calls,
        COUNT(DISTINCT uid) AS users
      FROM usage_events WHERE ts >= ? AND ts <= ?
    `).get(from, to) ?? {}
    return {
      costMicros: Number(r.cost_micros ?? 0),
      pendingMicros: Number(r.pending_micros ?? 0),
      unknown: Number(r.unknown ?? 0),
      unpriced: Number(r.unpriced ?? 0),
      calls: Number(r.calls ?? 0),
      users: Number(r.users ?? 0),
    }
  }

  /** 某人最近的原始调用，用来看"他刚才在干嘛"。 */
  recentForUid(uid, limit = 50) {
    return this.#db.prepare(`
      SELECT ts, vendor, kind, model, variant, status, qty,
             input_tokens, cache_read_tokens, output_tokens, cost_micros, detail,
             purpose, summary
      FROM usage_events WHERE uid = ? ORDER BY ts DESC LIMIT ?
    `).all(uid, Math.min(500, Math.max(1, limit))).map((r) => ({
      ts: Number(r.ts), vendor: r.vendor, kind: r.kind, model: r.model, variant: r.variant,
      status: r.status, qty: Number(r.qty ?? 0),
      inputTokens: Number(r.input_tokens ?? 0), cacheReadTokens: Number(r.cache_read_tokens ?? 0),
      outputTokens: Number(r.output_tokens ?? 0), costMicros: Number(r.cost_micros ?? 0),
      detail: r.detail, purpose: r.purpose ?? '', summary: r.summary ?? '',
      priced: Number(r.priced ?? 1) === 1,
    }))
  }

  /**
   * 把超过保留期的行删掉。
   *
   * 不设自动调用——什么时候清、留多久是运营决定，不该由代码替你定。
   * 网关启动时按 MENGXU_METER_RETENTION_DAYS 调一次（不设就不清）。
   */
  prune(beforeTs) {
    try {
      const r = this.#db.prepare('DELETE FROM usage_events WHERE ts < ?').run(beforeTs)
      return r.changes
    } catch (error) {
      console.error(`[meter] 清理失败：${error.message}`)
      return 0
    }
  }
}

function mapSummary(r) {
  return {
    uid: r.uid,
    costMicros: Number(r.cost_micros ?? 0),
    pendingMicros: Number(r.pending_micros ?? 0),
    images: Number(r.images ?? 0),
    videoSeconds: Number(r.video_seconds ?? 0),
    videoClips: Number(r.video_clips ?? 0),
    inputTokens: Number(r.input_tokens ?? 0),
    outputTokens: Number(r.output_tokens ?? 0),
    failed: Number(r.failed ?? 0),
    unknown: Number(r.unknown ?? 0),
    unpriced: Number(r.unpriced ?? 0),
    calls: Number(r.calls ?? 0),
    lastTs: Number(r.last_ts ?? 0),
  }
}
