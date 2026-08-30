/**
 * v5：一部剧生下来是哪种，就一直是哪种。
 *
 * 这一份钉的是**表单那条线一个字节没动**。画布是第二条生产线，而用户明确要求
 * 现有的短剧工场原样保留——所以 v5 只能是「加一列、给老数据一个正确的默认值」，
 * 任何别的动静都是越界。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ComicDb, LATEST_SCHEMA_VERSION } from '../src/db.ts'

/** 搭一个 v4 库（还没有 mode 列），塞两部剧进去。 */
function makeV4(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
CREATE TABLE schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE projects(id TEXT PRIMARY KEY, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL, synopsis TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '');
CREATE TABLE episodes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, idx INT NOT NULL, title TEXT NOT NULL DEFAULT '', logline TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL, video_resolution TEXT NOT NULL DEFAULT '720p');
CREATE TABLE characters(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE TABLE shots(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, idx INT NOT NULL, characters TEXT NOT NULL DEFAULT '[]', image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL, duration REAL NOT NULL, subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15, subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF', image_url TEXT, video_url TEXT, video_actual_duration REAL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, retry_count INT NOT NULL DEFAULT 0, seed TEXT, scene TEXT NOT NULL DEFAULT '', blocking TEXT NOT NULL DEFAULT '', anchor TEXT NOT NULL DEFAULT '');
CREATE TABLE runs(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, stage TEXT, status TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', error TEXT, started_at INT NOT NULL, finished_at INT);
CREATE TABLE deliverables(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, created_at INT NOT NULL);
INSERT INTO schema_migrations VALUES (1,0),(2,0),(3,0),(4,0);
INSERT INTO projects(id,title,synopsis,style_prefix,cover_shot_id,status,created_at,updated_at)
  VALUES ('p1','豪门弃女','梗概一','写实电影感',NULL,'idle',1,1),
         ('p2','玉佩觉醒','梗概二','国漫风',NULL,'idle',2,2);
INSERT INTO episodes(id,project_id,idx,title,status,created_at,updated_at) VALUES ('e1','p1',1,'雨夜弃女','idle',1,1);
INSERT INTO characters(id,project_id,name,appearance,ref_url,status) VALUES ('c1','p1','沈念','乌黑微卷长发','https://x/portrait.png','ready');
`)
  db.close()
}

test('v4 → v5：老剧一律算表单式，其余数据一个字节不动', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-v5-'))
  try {
    const path = join(dir, 'comic-studio.db')
    makeV4(path)

    const db = new ComicDb(path)

    // 迁移跑到了最新
    assert.equal(
      (db.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v,
      LATEST_SCHEMA_VERSION,
    )

    // 老剧全部落 studio —— 这一列加上去之前的每一部剧都是表单式的，是事实不是猜测
    const ps = db.listProjects()
    assert.equal(ps.length, 2)
    for (const p of ps) assert.equal(p.mode, 'studio', `${p.title} 不该是 ${p.mode}`)

    // 表单那条线的数据原样还在
    const p1 = ps.find((p) => p.id === 'p1')!
    assert.equal(p1.title, '豪门弃女')
    assert.equal(p1.synopsis, '梗概一')
    assert.equal(p1.stylePrefix, '写实电影感')
    assert.equal(db.listEpisodes('p1').length, 1)
    // 定妆图尤其不能丢：丢了就要重新花钱出图
    const cs = db.listCharacters('p1')
    assert.equal(cs.length, 1)
    assert.equal(cs[0]!.refUrl, 'https://x/portrait.png')

    db.db.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('新建时选画布，存下来就是画布；不传按表单算', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-v5-'))
  try {
    const db = new ComicDb(join(dir, 'comic-studio.db'))
    assert.equal(db.createProject('画布剧', 'canvas').mode, 'canvas')
    assert.equal(db.createProject('表单剧', 'studio').mode, 'studio')
    db.createProject('没说')
    assert.equal(db.listProjects().find((p) => p.title === '没说')!.mode, 'studio')
    // 存进去再读出来还是那个值（不是只活在内存里）
    assert.equal(db.listProjects().find((p) => p.title === '画布剧')!.mode, 'canvas')
    db.db.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('复制一部画布剧，得到的还是画布剧', () => {
  // 复制出一部表单剧是最不该有的惊喜：模式不可改，复制错了只能删了重来。
  const dir = mkdtempSync(join(tmpdir(), 'cs-v5-'))
  try {
    const db = new ComicDb(join(dir, 'comic-studio.db'))
    const src = db.createProject('画布原剧', 'canvas')
    db.createEpisode(src.id, 1, '第一集')
    assert.equal(db.duplicateProject(src.id, '画布副本').mode, 'canvas')

    const s2 = db.createProject('表单原剧', 'studio')
    db.createEpisode(s2.id, 1, '第一集')
    assert.equal(db.duplicateProject(s2.id, '表单副本').mode, 'studio')
    db.db.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('迁移可重入：同一个库开两次，不会重复加列', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-v5-'))
  try {
    const path = join(dir, 'comic-studio.db')
    makeV4(path)
    const a = new ComicDb(path); a.db.close()
    const b = new ComicDb(path)
    assert.equal(
      (b.db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get() as { c: number }).c,
      LATEST_SCHEMA_VERSION,
    )
    assert.equal(b.listProjects().length, 2)
    b.db.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
