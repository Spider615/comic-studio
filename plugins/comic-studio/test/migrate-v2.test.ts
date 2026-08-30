import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ComicDb, LATEST_SCHEMA_VERSION } from '../src/db.ts'

/** 手工搭一个 v1 库（剧名/风格词/角色都还挂在剧集上），用来验证 v2 迁移。 */
function makeV1(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
CREATE TABLE schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE projects(id TEXT PRIMARY KEY, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE episodes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, idx INT NOT NULL, title TEXT NOT NULL DEFAULT '', logline TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE characters(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE TABLE shots(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, idx INT NOT NULL, characters TEXT NOT NULL DEFAULT '[]', image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL, duration REAL NOT NULL, subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15, subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF', image_url TEXT, video_url TEXT, video_actual_duration REAL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, retry_count INT NOT NULL DEFAULT 0, seed TEXT);
CREATE TABLE runs(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, stage TEXT, status TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', error TEXT, started_at INT NOT NULL, finished_at INT);
CREATE TABLE deliverables(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, created_at INT NOT NULL);
INSERT INTO schema_migrations(version, applied_at) VALUES (1, 0);
`)
  return db
}

test('v1 → v2：剧名/主线/风格词提到项目，班底跨集合并且保住定妆图', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comic-studio-mig-'))
  const path = join(dir, 'v1.db')
  try {
    const raw = makeV1(path)
    // 项目名还是占位符「新项目」，真正的剧名在第 1 集上——正是 v1 的典型形态
    raw.prepare('INSERT INTO projects(id,title,cover_shot_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run('p1', '新项目', null, 'idle', 1, 1)
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,logline,style_prefix,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('e1', 'p1', 1, '陆总的小秘书藏不住了', '小秘书被当众刁难', '现代都市言情剧画风', 'idle', 1, 1)
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,logline,style_prefix,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('e2', 'p1', 2, '第2集', '', '', 'idle', 1, 1)
    // 同一个角色在两集各有一行：第 1 集那行已经出过定妆图
    raw.prepare('INSERT INTO characters(id,episode_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
      .run('c1', 'e1', '陆景琛', '黑色利落背头', 'http://portrait/1', 'http://archive/1', 'ready', null)
    raw.prepare('INSERT INTO characters(id,episode_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
      .run('c2', 'e2', '陆景琛', '黑色利落背头', null, null, 'pending', null)
    raw.prepare('INSERT INTO characters(id,episode_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
      .run('c3', 'e1', '苏念', '浅棕色低马尾', null, null, 'pending', null)
    // 用户自己起过名的项目：迁移不该把剧集标题顶上去
    raw.prepare('INSERT INTO projects(id,title,cover_shot_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run('p2', '我起的名字', null, 'idle', 1, 1)
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,logline,style_prefix,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('e3', 'p2', 1, '某一集', '某梗概', '某风格', 'idle', 1, 1)
    raw.close()

    const db = new ComicDb(path)

    // 占位符项目名被第 1 集的剧名顶替，主线与风格词一并提上来
    const p1 = db.getProject('p1')!
    assert.equal(p1.title, '陆总的小秘书藏不住了')
    assert.equal(p1.synopsis, '小秘书被当众刁难')
    assert.equal(p1.stylePrefix, '现代都市言情剧画风')

    // 用户起过的项目名保留，但主线/风格词照样提上来
    const p2 = db.getProject('p2')!
    assert.equal(p2.title, '我起的名字')
    assert.equal(p2.stylePrefix, '某风格')

    // 班底跨集合并：陆景琛只剩一行，且留下的是**有定妆图**的那行
    const cast = db.listCharacters('p1')
    assert.deepEqual(cast.map((c) => c.name).sort(), ['苏念', '陆景琛'])
    const lu = cast.find((c) => c.name === '陆景琛')!
    assert.equal(lu.refUrl, 'http://portrait/1')
    assert.equal(lu.projectId, 'p1')

    // 两集都还在，且都能读到同一份班底
    assert.equal(db.listEpisodes('p1').length, 2)
    assert.equal(db.listCharacters(db.getEpisode('e2')!.projectId).length, 2)

    // 迁移版本落到最新，且再开一次不重复迁移
    assert.equal((db.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v, LATEST_SCHEMA_VERSION)
    db.db.close()
    const again = new ComicDb(path)
    assert.equal(again.listCharacters('p1').length, 2)
    assert.equal((again.db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get() as { c: number }).c, LATEST_SCHEMA_VERSION)
    again.db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
