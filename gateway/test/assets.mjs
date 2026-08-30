/**
 * 资产库回归：版本不可变、状态机、一个 workflow 只能有一个发布版、预设。
 *
 * `node gateway/test/assets.mjs`，或者 `npm run gate:test` 一起跑。
 *
 * 为什么单独一份而不并进 unit.mjs：这里每个用例都要落一个真的 SQLite 文件。
 * 跟纯函数的单测混在一起，一个没删掉的临时目录就能让另一份的结果变得可疑。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AssetStore, WORKFLOW_KINDS } from '../assets/store.mjs'
import { loadConfig } from '../config.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

const dirs = []
function freshStore() {
  const dir = mkdtempSync(join(tmpdir(), 'mengxu-assets-'))
  dirs.push(dir)
  return new AssetStore(join(dir, 'nested', 'assets.db'))
}

const BASE = {
  MENGXU_PUBLIC_ORIGIN: 'https://mengxu.example.com',
  MENGXU_SESSION_SECRET: 'x'.repeat(48),
  MENGXU_SMTP_HOST: 'smtp.exmail.qq.com',
  MENGXU_SMTP_USER: 'no-reply@example.com',
  MENGXU_SMTP_PASS: 'secret',
}

console.log('资产库')

// ── 建库 ────────────────────────────────────────────────────────────────

t('父目录不存在时会自己建出来', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mengxu-assets-'))
  dirs.push(dir)
  const path = join(dir, 'a', 'b', 'assets.db')
  new AssetStore(path).close()
  assert.ok(existsSync(path))
})

t('迁移可重入——同一个文件开两次不报错', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mengxu-assets-'))
  dirs.push(dir)
  const path = join(dir, 'assets.db')
  const a = new AssetStore(path); a.close()
  const b = new AssetStore(path)
  assert.equal(b.listWorkflows().length, 0)
  b.close()
})

// ── workflow ────────────────────────────────────────────────────────────

t('未知 kind 被拒', () => {
  const s = freshStore()
  assert.throws(() => s.createWorkflow({ kind: 'nope', name: 'x' }), /未知的 kind/)
  s.close()
})

t('空名字被拒', () => {
  const s = freshStore()
  assert.throws(() => s.createWorkflow({ kind: 'image.ref', name: '   ' }), /name 不能为空/)
  s.close()
})

t('列表带版本计数和当前发布版号', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: '漫剧首帧' })
  s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  const v2 = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.setStatus(v2.id, 'validated')
  s.setStatus(v2.id, 'published')
  const [row] = s.listWorkflows()
  assert.equal(row.version_count, 2)
  assert.equal(row.published_version, 2)
  s.close()
})

// ── 版本 ────────────────────────────────────────────────────────────────

t('版本号从 1 自增', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  assert.equal(s.addVersion({ workflowId: wf.id, apiJson: '{"a":1}' }).version, 1)
  assert.equal(s.addVersion({ workflowId: wf.id, apiJson: '{"a":2}' }).version, 2)
  s.close()
})

t('api_json 逐字保留，不重新序列化——键序要能 diff', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const raw = '{"9":{"class_type":"SaveImage"},"3":{"class_type":"KSampler"}}'
  const v = s.addVersion({ workflowId: wf.id, apiJson: raw })
  assert.equal(s.getVersion(v.id).api_json, raw)
  s.close()
})

t('列版本时不带 api_json（列表页不需要几十 KB）', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  s.addVersion({ workflowId: wf.id, apiJson: '{"big":1}' })
  assert.equal(s.listVersions(wf.id)[0].api_json, undefined)
  s.close()
})

t('往不存在的 workflow 上加版本会抛', () => {
  const s = freshStore()
  assert.throws(() => s.addVersion({ workflowId: 'nope', apiJson: '{}' }), /workflow 不存在/)
  s.close()
})

// ── 状态机 ──────────────────────────────────────────────────────────────

t('新版本默认是 draft', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  assert.equal(s.addVersion({ workflowId: wf.id, apiJson: '{}' }).status, 'draft')
  s.close()
})

t('draft 不能直接发布——必须先过校验', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  assert.throws(() => s.setStatus(v.id, 'published'), /不允许的状态迁移/)
  s.close()
})

t('published 不能回退到 draft——下游 shots 已经引用了它', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.setStatus(v.id, 'validated')
  s.setStatus(v.id, 'published')
  assert.throws(() => s.setStatus(v.id, 'draft'), /不允许的状态迁移/)
  s.close()
})

t('deprecated 是终态', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.setStatus(v.id, 'deprecated')
  assert.throws(() => s.setStatus(v.id, 'validated'), /不允许的状态迁移/)
  s.close()
})

t('发布新版会把旧发布版降为 deprecated（同一事务，不会撞唯一索引）', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: 'x' })
  const v1 = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.setStatus(v1.id, 'validated'); s.setStatus(v1.id, 'published')
  const v2 = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.setStatus(v2.id, 'validated'); s.setStatus(v2.id, 'published')
  assert.equal(s.getVersion(v1.id).status, 'deprecated')
  assert.equal(s.getVersion(v2.id).status, 'published')
  assert.equal(s.listVersions(wf.id).filter((v) => v.status === 'published').length, 1)
  s.close()
})

t('setStatus 到同一个状态是空操作，不抛', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  assert.equal(s.setStatus(v.id, 'draft').status, 'draft')
  s.close()
})

/**
 * 这一条钉的是**渲染路径的确定性**，不是「发布」这个动作本身。
 *
 * 唯一索引一度建在 workflow_id 上（名字却叫 uniq_published_per_kind），于是
 * 同一个 kind 下两个不同的 workflow 可以同时 published。而 publishedVersionForKind
 * 是 LIMIT 1 且没有 ORDER BY —— 取到哪一个由 SQLite 的查询计划决定。
 * 症状正是那句注释里说要防的：「有些镜用新版有些用旧版」。
 */
t('同一个 kind 下，第二个 workflow 发布会顶掉第一个——约束是按 kind，不是按 workflow', () => {
  const s = freshStore()
  const a = s.createWorkflow({ kind: 'image.t2i', name: '甲' })
  const b = s.createWorkflow({ kind: 'image.t2i', name: '乙' })
  const va = s.addVersion({ workflowId: a.id, apiJson: '{"a":1}' })
  s.setStatus(va.id, 'validated'); s.setStatus(va.id, 'published')
  const vb = s.addVersion({ workflowId: b.id, apiJson: '{"b":1}' })
  s.setStatus(vb.id, 'validated'); s.setStatus(vb.id, 'published')

  assert.equal(s.getVersion(va.id).status, 'deprecated', '同 kind 的旧发布版该被降级')
  assert.equal(s.getVersion(vb.id).status, 'published')
  assert.equal(s.publishedVersionForKind('image.t2i').api_json, '{"b":1}')
  s.close()
})

t('别的 kind 不受牵连——降级只扫同一个 kind', () => {
  const s = freshStore()
  const a = s.createWorkflow({ kind: 'image.t2i', name: '甲' })
  const b = s.createWorkflow({ kind: 'video.i2v', name: '乙' })
  const va = s.addVersion({ workflowId: a.id, apiJson: '{}' })
  s.setStatus(va.id, 'validated'); s.setStatus(va.id, 'published')
  const vb = s.addVersion({ workflowId: b.id, apiJson: '{}' })
  s.setStatus(vb.id, 'validated'); s.setStatus(vb.id, 'published')
  assert.equal(s.getVersion(va.id).status, 'published', '不同 kind 各自独立')
  assert.equal(s.getVersion(vb.id).status, 'published')
  s.close()
})

/**
 * 这一条是这次修复里**唯一会在生产上炸**的路径。
 *
 * V2 的索引没拦住「同 kind 两个发布版」，所以线上的库里可能已经有了。V3 要在
 * 这张表上建唯一索引——带着重复数据建会直接失败，而失败点在 AssetStore 的
 * 构造函数里，也就是**网关起不来**。
 *
 * 所以这里手工造一个「只跑过 V1+V2、且已经有两个同 kind 发布版」的老库，再让
 * AssetStore 去开它。测的是迁移，不是 API。
 */
t('老库升级：两个同 kind 的发布版会被去重，只留最新的，网关起得来', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mengxu-assets-'))
  dirs.push(dir)
  const path = join(dir, 'legacy.db')

  // ① 造一个 V2 形态的库（没有 kind 列，唯一索引建在 workflow_id 上）
  const raw = new DatabaseSync(path)
  raw.exec(`
    CREATE TABLE asset_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
    CREATE TABLE workflows(
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', created_at INT NOT NULL, updated_at INT NOT NULL);
    CREATE TABLE workflow_versions(
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
      version INT NOT NULL, api_json TEXT NOT NULL,
      manifest TEXT NOT NULL DEFAULT '{"params":[]}',
      status TEXT NOT NULL DEFAULT 'draft', validation TEXT,
      note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '',
      created_at INT NOT NULL, UNIQUE(workflow_id, version));
    CREATE TABLE presets(
      id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
      name TEXT NOT NULL, values_json TEXT NOT NULL DEFAULT '{}',
      is_default INT NOT NULL DEFAULT 0, created_at INT NOT NULL, updated_at INT NOT NULL,
      UNIQUE(workflow_id, name));
    CREATE UNIQUE INDEX uniq_published_per_kind
      ON workflow_versions(workflow_id) WHERE status = 'published';
    INSERT INTO asset_migrations VALUES(1, 0), (2, 0);
    INSERT INTO workflows VALUES('w1','image.t2i','甲','',1,1), ('w2','image.t2i','乙','',2,2),
                                ('w3','video.i2v','丙','',3,3);
    -- 旧索引拦不住的：两个 workflow、同一个 kind、都 published
    INSERT INTO workflow_versions(id, workflow_id, version, api_json, status, created_at)
      VALUES('v1','w1',1,'{"old":1}','published',1000),
            ('v2','w2',1,'{"new":1}','published',2000),
            ('v3','w3',1,'{"vid":1}','published',3000);
  `)
  raw.close()

  // ② 用现在的代码去开它 —— V3 必须能跑完，不能抛
  const s = new AssetStore(path)

  assert.equal(s.getVersion('v1').status, 'deprecated', '旧的那个该被降级')
  assert.equal(s.getVersion('v2').status, 'published', '最新的那个留下')
  assert.equal(s.getVersion('v3').status, 'published', '别的 kind 不受牵连')
  // kind 回填到了每一行
  assert.equal(s.getVersion('v1').kind, 'image.t2i')
  assert.equal(s.getVersion('v3').kind, 'video.i2v')
  // 去重之后渲染路径是确定的
  assert.equal(s.publishedVersionForKind('image.t2i').api_json, '{"new":1}')
  // 索引真的建到 kind 上了：再插一条同 kind 的 published 会被库层拒绝
  assert.throws(
    () => s.db.prepare(
      "INSERT INTO workflow_versions(id, workflow_id, kind, version, api_json, status, created_at) VALUES('v4','w1','image.t2i',2,'{}','published',9000)",
    ).run(),
    /UNIQUE|constraint/i,
    '唯一索引没建在 kind 上',
  )
  s.close()

  // ③ 再开一次：迁移可重入
  const again = new AssetStore(path)
  assert.equal(again.getVersion('v2').status, 'published')
  again.close()
})

t('版本行上记着 kind —— 唯一索引要靠它，而 kind 建完就不变', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'video.flf', name: 'x' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  assert.equal(s.getVersion(v.id).kind, 'video.flf')
  s.close()
})

// ── 渲染路径的入口 ──────────────────────────────────────────────────────

t('按 kind 取发布版；没有发布版就是 null，不回退到草稿', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: 'x' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{"k":1}' })
  assert.equal(s.publishedVersionForKind('image.t2i'), null)
  s.setStatus(v.id, 'validated'); s.setStatus(v.id, 'published')
  const got = s.publishedVersionForKind('image.t2i')
  assert.equal(got.api_json, '{"k":1}')
  assert.equal(got.workflow_name, 'x')
  assert.equal(s.publishedVersionForKind('image.ref'), null)
  s.close()
})

// ── manifest ────────────────────────────────────────────────────────────

t('manifest 可改，废弃版本不能改', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.ref', name: 'p' })
  const v = s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  const m = { params: [{ key: 'steps', label: '画面精细度', min: 15, max: 40 }] }
  assert.deepEqual(JSON.parse(s.setManifest(v.id, m).manifest), m)
  s.setStatus(v.id, 'deprecated')
  assert.throws(() => s.setManifest(v.id, m), /已废弃/)
  s.close()
})

// ── 预设 ────────────────────────────────────────────────────────────────

t('同名预设是覆盖不是新增', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: 'x' })
  s.upsertPreset({ workflowId: wf.id, name: '夜戏-柔光', values: { steps: 20 } })
  s.upsertPreset({ workflowId: wf.id, name: '夜戏-柔光', values: { steps: 28 } })
  const list = s.listPresets(wf.id)
  assert.equal(list.length, 1)
  assert.equal(JSON.parse(list[0].values_json).steps, 28)
  s.close()
})

t('默认预设唯一，设新的会顶掉旧的', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: 'x' })
  s.upsertPreset({ workflowId: wf.id, name: 'a', values: {}, isDefault: true })
  s.upsertPreset({ workflowId: wf.id, name: 'b', values: {}, isDefault: true })
  const defaults = s.listPresets(wf.id).filter((p) => p.is_default === 1)
  assert.equal(defaults.length, 1)
  assert.equal(defaults[0].name, 'b')
  s.close()
})

t('删 workflow 级联删掉版本和预设', () => {
  const s = freshStore()
  const wf = s.createWorkflow({ kind: 'image.t2i', name: 'x' })
  s.addVersion({ workflowId: wf.id, apiJson: '{}' })
  s.upsertPreset({ workflowId: wf.id, name: 'a', values: {} })
  s.deleteWorkflow(wf.id)
  assert.equal(s.listVersions(wf.id).length, 0)
  assert.equal(s.listPresets(wf.id).length, 0)
  s.close()
})

// ── 配置 ────────────────────────────────────────────────────────────────

t('资产库默认跟 accounts.json 同目录', () => {
  const c = loadConfig({ ...BASE, MENGXU_USERS_ROOT: '/tmp/mengxu-users' })
  assert.equal(c.assets.dbPath, '/tmp/mengxu-users/assets.db')
})

t('资产库不许放进某个用户的 home', () => {
  assert.throws(
    () => loadConfig({
      ...BASE,
      MENGXU_USERS_ROOT: '/tmp/mengxu-users',
      MENGXU_ASSETS_DB: '/tmp/mengxu-users/someone/assets.db',
    }),
    /不能放在某个用户的 home 里/,
  )
})

t('WORKFLOW_KINDS 是冻结的——渲染路径按它找版本，不该被运行时改掉', () => {
  assert.ok(Object.isFrozen(WORKFLOW_KINDS))
  assert.ok(WORKFLOW_KINDS.includes('image.t2i'))
})

for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} 个用例通过`)
