import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComicDb } from '../src/db.ts'

function seed(db: ComicDb, n: number) {
  const p = db.createProject('t')
  db.saveSeriesBible(p.id, { title: 't', synopsis: '', stylePrefix: '', characters: [{ name: 'A', appearance: 'a' }] })
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: 't', logline: '',
    shots: Array.from({ length: n }, (_, i) => ({
      characters: ['A'], imagePrompt: 'p' + i, motionPrompt: 'm' + i, duration: 5,
      subtitleText: 's' + i,
    })),
  })
  return ep.id
}

test('删除中间镜后 idx 重排为连续 1..N', () => {
  const db = new ComicDb(join(mkdtempSync(join(tmpdir(), 'cs-')), 'x.db'))
  const ep = seed(db, 5)
  const shots = db.listShots(ep)
  const keep = shots.filter((_, i) => i !== 2).map((s) => s.id)
  db.deleteShot(shots[2]!.id)
  db.renumberShots(ep, keep)
  const after = db.listShots(ep)
  assert.equal(after.length, 4)
  assert.deepEqual(after.map((s) => s.idx), [1, 2, 3, 4], 'idx 必须连号，否则首尾帧索引错位')
})

test('后继不变的镜头保留视频，后继改变的作废', () => {
  const db = new ComicDb(join(mkdtempSync(join(tmpdir(), 'cs-')), 'x.db'))
  const ep = seed(db, 5)
  const before = db.listShots(ep)
  for (const s of before) db.updateShot(s.id, { videoUrl: 'http://v/' + s.idx, status: 'video_ready' })

  // 删第 4 镜(idx=4)：镜3 的后继由 镜4 变成 镜5 → 镜3 作废；镜1/2 后继未变 → 保留
  const removed = before[3]!
  const finalIds = before.filter((s) => s.id !== removed.id).map((s) => s.id)
  const beforeSucc = new Map(before.map((s, i) => [s.id, before[i + 1]?.id ?? null]))

  db.deleteShot(removed.id)
  db.renumberShots(ep, finalIds)
  finalIds.forEach((id, i) => {
    if (beforeSucc.get(id) !== (finalIds[i + 1] ?? null)) {
      db.updateShot(id, { videoUrl: null, videoActualDuration: null, status: 'image_ready' })
    }
  })

  const after = db.listShots(ep)
  assert.equal(after[0]!.videoUrl, 'http://v/1', '镜1 后继未变，视频应保留')
  assert.equal(after[1]!.videoUrl, 'http://v/2', '镜2 后继未变，视频应保留')
  assert.equal(after[2]!.videoUrl, null, '镜3 后继由镜4变镜5，视频必须作废')
  assert.equal(after[3]!.videoUrl, 'http://v/5', '末镜后继本就是 null，未变，保留')
})
