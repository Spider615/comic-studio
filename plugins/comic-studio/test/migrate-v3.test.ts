import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ComicDb, LATEST_SCHEMA_VERSION } from '../src/db.ts'

/**
 * 手工搭一个 v2 库（还没有 episodes.video_resolution 这一列），用来验证 v3 回填。
 *
 * v3 的回填不是"给所有集刷上默认值"——这一列出现之前生成的视频段**全都是 1080p**
 * （旧代码在漏传 resolution 时由 dsh-ark 的 client 补 '1080p'）。若把这些集也标成
 * 720p，用户下一次 runResume 续跑就会拿 720p 的新段去接 1080p 的老段，
 * concat `-c copy` 拼出来的 mp4 里会同时存在两种尺寸的帧。这个测试守的就是这条。
 */
function makeV2(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
CREATE TABLE schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE projects(id TEXT PRIMARY KEY, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL, synopsis TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '');
CREATE TABLE episodes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, idx INT NOT NULL, title TEXT NOT NULL DEFAULT '', logline TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE characters(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE TABLE shots(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, idx INT NOT NULL, characters TEXT NOT NULL DEFAULT '[]', image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL, duration REAL NOT NULL, subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15, subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF', image_url TEXT, video_url TEXT, video_actual_duration REAL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, retry_count INT NOT NULL DEFAULT 0, seed TEXT);
CREATE TABLE runs(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, stage TEXT, status TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', error TEXT, started_at INT NOT NULL, finished_at INT);
CREATE TABLE deliverables(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, created_at INT NOT NULL);
INSERT INTO schema_migrations(version, applied_at) VALUES (1, 0), (2, 0);
`)
  return db
}

function addShot(raw: DatabaseSync, id: string, epId: string, idx: number, imageUrl: string | null, videoUrl: string | null) {
  raw.prepare('INSERT INTO shots(id,episode_id,idx,image_prompt,motion_prompt,duration,subtitle_text,image_url,video_url,status) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, epId, idx, 'p', 'm', 6, '台词', imageUrl, videoUrl, videoUrl ? 'video_ready' : 'image_ready')
}

test('v2 → v3：出过片的集回填 1080p，没出过片的才吃 720p 默认', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comic-studio-mig3-'))
  const path = join(dir, 'v2.db')
  try {
    const raw = makeV2(path)
    raw.prepare('INSERT INTO projects(id,title,created_at,updated_at) VALUES (?,?,?,?)').run('p1', '一部剧', 0, 0)
    // e1：已经出过视频段 —— 那些段是 1080p 的
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('e1', 'p1', 1, '第1集', 0, 0)
    addShot(raw, 's1', 'e1', 1, 'http://img/1', 'http://vid/1')
    addShot(raw, 's2', 'e1', 2, 'http://img/2', null)
    // e2：只出了图，没出过视频 —— 没有历史包袱，可以吃新默认档
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('e2', 'p1', 2, '第2集', 0, 0)
    addShot(raw, 's3', 'e2', 1, 'http://img/3', null)
    // e3：空集
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('e3', 'p1', 3, '第3集', 0, 0)
    // 空串也算"没出过片"：库里历史上出现过 video_url='' 的写法
    raw.prepare('INSERT INTO episodes(id,project_id,idx,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('e4', 'p1', 4, '第4集', 0, 0)
    addShot(raw, 's4', 'e4', 1, 'http://img/4', '')
    raw.close()

    const db = new ComicDb(path)
    assert.equal(db.getEpisode('e1')!.videoResolution, '1080p')  // ← 守住不拼坏片
    assert.equal(db.getEpisode('e2')!.videoResolution, '720p')
    assert.equal(db.getEpisode('e3')!.videoResolution, '720p')
    assert.equal(db.getEpisode('e4')!.videoResolution, '720p')
    assert.equal((db.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v, LATEST_SCHEMA_VERSION)
    db.db.close()

    // 再开一次不重复迁移，也不把 e1 刷回默认值
    const again = new ComicDb(path)
    assert.equal(again.getEpisode('e1')!.videoResolution, '1080p')
    assert.equal((again.db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get() as { c: number }).c, LATEST_SCHEMA_VERSION)
    again.db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
