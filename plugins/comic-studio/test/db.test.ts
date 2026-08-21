import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComicDb } from '../src/db.ts'

/** 建一个「有设定 + 有一集」的项目。班底归项目，分镜归剧集。 */
function seedSeries(db: ComicDb, title = '测试剧') {
  const p = db.createProject(title)
  db.saveSeriesBible(p.id, {
    title, synopsis: '全剧主线', stylePrefix: '风格',
    characters: [{ name: '甲', appearance: '红发' }],
  })
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: '第一集标题', logline: '本集梗概',
    shots: [{ characters: ['甲'], imagePrompt: '画面', motionPrompt: '运镜', duration: 5, subtitleText: '台词' }],
  })
  return { p, ep }
}

test('迁移 + 项目/剧集/分镜 CRUD', () => {
  const db = new ComicDb(':memory:')
  const { p, ep } = seedSeries(db)
  assert.equal(db.listProjects().length, 1)
  const script = db.loadEpisodeScript(ep.id)
  assert.equal(script.shots.length, 1)
  assert.equal(script.title, '第一集标题')
  assert.equal(db.listCharacters(p.id)[0]!.name, '甲')
  const shots = db.listShots(ep.id)
  db.updateShot(shots[0]!.id, { subtitleText: '改过的台词', subtitleSize: 20 })
  assert.equal(db.listShots(ep.id)[0]!.subtitleText, '改过的台词')
  const run = db.createRun(ep.id)
  db.updateRun(run.id, { stage: 'images', progress: JSON.stringify({ done: 1 }) })
  assert.equal(db.getRun(run.id)!.stage, 'images')
  db.putDeliverable(ep.id, 'draft', 'https://example.com/draft')
  assert.equal(db.listDeliverables(ep.id).length, 1)
  const dup = db.duplicateProject(p.id, '副本')
  assert.equal(db.listEpisodes(dup.id).length, 1)
  db.deleteProject(dup.id)
  assert.equal(db.getProject(dup.id), undefined)
})

test('剧的身份挂在项目上：剧名/主线/风格词/班底全剧共用', () => {
  const db = new ComicDb(':memory:')
  const { p } = seedSeries(db, '霸总剧')
  const project = db.getProject(p.id)!
  assert.equal(project.title, '霸总剧')
  assert.equal(project.synopsis, '全剧主线')
  assert.equal(project.stylePrefix, '风格')

  // 新开一集：不带自己的班底和画风，直接沿用项目的
  const ep2 = db.createEpisode(p.id, 2, '第2集')
  assert.deepEqual(db.listCharacters(p.id).map((c) => c.name), ['甲'])
  assert.equal(db.getProject(ep2.projectId)!.stylePrefix, '风格')

  // 第 2 集写完剧本，班底一个不动（定妆图因此能跨集复用）
  const jia = db.listCharacters(p.id)[0]!
  db.updateCharacter(jia.id, { refUrl: 'http://portrait', status: 'ready' })
  db.saveEpisodeScript(ep2.id, {
    title: '第二集标题', logline: '接着演',
    shots: [{ characters: ['甲'], imagePrompt: 'p', motionPrompt: 'm', duration: 5, subtitleText: 's' }],
  })
  const after = db.listCharacters(p.id)
  assert.equal(after.length, 1)
  assert.equal(after[0]!.refUrl, 'http://portrait')
})

test('priorEpisodes 给出本集之前的剧情摘要（连续性的输入）', () => {
  const db = new ComicDb(':memory:')
  const { p } = seedSeries(db)
  const ep2 = db.createEpisode(p.id, 2, '第2集')
  db.saveEpisodeScript(ep2.id, {
    title: '二', logline: '第二集梗概',
    shots: [{ characters: ['甲'], imagePrompt: 'p', motionPrompt: 'm', duration: 5, subtitleText: '第二集末镜' }],
  })
  const ep3 = db.createEpisode(p.id, 3, '第3集')

  const prior = db.priorEpisodes(p.id, ep3.idx)
  assert.deepEqual(prior.map((e) => e.idx), [1, 2])
  assert.equal(prior[0]!.title, '第一集标题')
  assert.equal(prior[0]!.lastLine, '台词')
  assert.equal(prior[1]!.lastLine, '第二集末镜')

  // 第 1 集没有前情
  assert.deepEqual(db.priorEpisodes(p.id, 1), [])
})

test('deleteEpisode 删完把集号重排成连续 1..N', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('多集')
  const a = db.createEpisode(p.id, 1, '一')
  const b = db.createEpisode(p.id, 2, '二')
  const c = db.createEpisode(p.id, 3, '三')
  db.deleteEpisode(b.id)
  const eps = db.listEpisodes(p.id)
  assert.deepEqual(eps.map((e) => e.idx), [1, 2])
  assert.deepEqual(eps.map((e) => e.id), [a.id, c.id])
  // 用户起过的名字不该被重排动到
  assert.deepEqual(eps.map((e) => e.title), ['一', '三'])
})

test('deleteEpisode 重排时同步「第N集」这类派生标题，不动真名字', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('多集')
  db.createEpisode(p.id, 1, '第1集')
  const b = db.createEpisode(p.id, 2, '第2集')
  db.createEpisode(p.id, 3, '第3集')
  db.createEpisode(p.id, 4, '大结局')
  db.deleteEpisode(b.id)
  const eps = db.listEpisodes(p.id)
  assert.deepEqual(eps.map((e) => e.idx), [1, 2, 3])
  // 「第3集」跟着变成「第2集」；用户起的「大结局」保持原样
  assert.deepEqual(eps.map((e) => e.title), ['第1集', '第2集', '大结局'])
})

test('camelCase 映射正确：characters/shots 落库读回', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('映射')
  db.saveSeriesBible(p.id, {
    title: '剧', synopsis: '主线', stylePrefix: '风格',
    characters: [{ name: '甲', appearance: '红发' }, { name: '乙', appearance: '黑发' }],
  })
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: '集', logline: '梗',
    shots: [{ characters: ['甲', '乙'], imagePrompt: '画面', motionPrompt: '运镜', duration: 6.5, subtitleText: '台词' }],
  })
  const shot = db.listShots(ep.id)[0]!
  // snake_case 列必须映射为 camelCase 字段，characters JSON 需还原为数组
  assert.equal(shot.imagePrompt, '画面')
  assert.equal(shot.motionPrompt, '运镜')
  assert.equal(shot.duration, 6.5)
  assert.deepEqual(shot.characters, ['甲', '乙'])
  assert.equal(shot.imageUrl, null)
  assert.equal(shot.videoUrl, null)
  assert.equal(shot.videoActualDuration, null)
  assert.equal(shot.retryCount, 0)
  assert.equal(shot.status, 'pending')
  assert.deepEqual(db.listCharacters(p.id).map(c => c.name), ['甲', '乙'])
  assert.equal(db.listCharacters(p.id)[0]!.appearance, '红发')
  assert.equal(db.listCharacters(p.id)[0]!.projectId, p.id)
  const ep2 = db.getEpisode(ep.id)!
  assert.equal(ep2.projectId, p.id)
})

test('迁移幂等：同一文件路径重复打开不重复建表', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comic-studio-db-'))
  const path = join(dir, 'test.db')
  try {
    const a = new ComicDb(path)
    a.createProject('p1')
    a.db.close()
    const b = new ComicDb(path)
    assert.equal(b.listProjects().length, 1)
    const row = b.db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get() as { c: number }
    assert.equal(row.c, 2)   // v1 + v2
    b.db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('duplicateProject 复制设定、班底与各集分镜', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('原项目')
  db.saveSeriesBible(p.id, {
    title: '原项目', synopsis: '主线', stylePrefix: '风格',
    characters: [{ name: '甲', appearance: '红发' }],
  })
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: '集一', logline: '梗',
    shots: [
      { characters: ['甲'], imagePrompt: '画面1', motionPrompt: '运镜1', duration: 3, subtitleText: '台词1' },
      { characters: ['甲'], imagePrompt: '画面2', motionPrompt: '运镜2', duration: 4, subtitleText: '台词2' },
    ],
  })
  const ep2 = db.createEpisode(p.id, 2, '第2集')
  db.saveEpisodeScript(ep2.id, {
    title: '集二', logline: '梗二',
    shots: [{ characters: ['甲'], imagePrompt: '画面3', motionPrompt: '运镜3', duration: 5, subtitleText: '台词3' }],
  })

  const dup = db.duplicateProject(p.id, '副本')
  assert.notEqual(dup.id, p.id)
  assert.equal(db.getProject(dup.id)!.synopsis, '主线')
  assert.equal(db.getProject(dup.id)!.stylePrefix, '风格')
  const eps = db.listEpisodes(dup.id)
  assert.equal(eps.length, 2)
  const shots = db.listShots(eps[0]!.id)
  assert.deepEqual(shots.map(s => s.imagePrompt), ['画面1', '画面2'])
  assert.deepEqual(shots.map(s => s.subtitleText), ['台词1', '台词2'])
  // 班底是项目级的：两集共用一份，不该被复制两遍
  const cast = db.listCharacters(dup.id)
  assert.equal(cast.length, 1)
  assert.equal(cast[0]!.name, '甲')
  assert.equal(cast[0]!.error, null)
  // 删除项目后级联清空其 episodes/shots/characters
  db.deleteProject(dup.id)
  assert.equal((db.db.prepare('SELECT COUNT(*) AS n FROM episodes WHERE project_id = ?').get(dup.id) as { n: number }).n, 0)
  assert.equal((db.db.prepare('SELECT COUNT(*) AS n FROM shots WHERE episode_id = ?').get(eps[0]!.id) as { n: number }).n, 0)
  assert.equal((db.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE project_id = ?').get(dup.id) as { n: number }).n, 0)
})

test('syncCharacters 按名字对齐班底：改名/改 appearance/删除/新增，且不动 shots', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('角色对齐')
  db.saveSeriesBible(p.id, {
    title: '剧', synopsis: '主线', stylePrefix: '风格',
    characters: [{ name: '甲', appearance: '红发' }, { name: '乙', appearance: '黑发' }],
  })
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: '集', logline: '梗概',
    shots: [{ characters: ['甲', '乙'], imagePrompt: '画面', motionPrompt: '运镜', duration: 5, subtitleText: '台词' }],
  })
  const shotsBefore = db.listShots(ep.id)
  // 改名 甲→甲2（同时改 appearance）、删除 乙、新增 丙
  db.syncCharacters(p.id, [
    { name: '甲2', appearance: '金发' },
    { name: '丙', appearance: '蓝发' },
  ])
  const chars = db.listCharacters(p.id)
  assert.deepEqual(chars.map((c) => c.name).sort(), ['丙', '甲2'])
  assert.equal(chars.find((c) => c.name === '甲2')?.appearance, '金发')
  assert.equal(chars.find((c) => c.name === '甲'), undefined)
  assert.equal(chars.find((c) => c.name === '乙'), undefined)
  assert.equal(chars.find((c) => c.name === '丙')?.appearance, '蓝发')
  // 原有 shots 没被动
  assert.equal(db.listShots(ep.id).length, shotsBefore.length)

  // (a) 同名角色 appearance 更新后 refUrl/archiveUrl 保留（定妆图不丢）
  const jia2 = db.listCharacters(p.id).find((c) => c.name === '甲2')!
  db.updateCharacter(jia2.id, { refUrl: 'http://x', archiveUrl: 'http://archive' })
  db.syncCharacters(p.id, [
    { name: '甲2', appearance: '银发' },
    { name: '丙', appearance: '蓝发' },
  ])
  const jia2After = db.listCharacters(p.id).find((c) => c.name === '甲2')!
  assert.equal(jia2After.appearance, '银发')
  assert.equal(jia2After.refUrl, 'http://x')
  assert.equal(jia2After.archiveUrl, 'http://archive')

  // (b) 幂等：相同入参连续两次 syncCharacters，数量与内容不变
  const snapshot = (rows: { name: string; appearance: string; refUrl: string | null; archiveUrl: string | null }[]) =>
    rows.map((c) => ({ name: c.name, appearance: c.appearance, refUrl: c.refUrl, archiveUrl: c.archiveUrl })).sort((a, b) => a.name.localeCompare(b.name))
  const input = [
    { name: '甲2', appearance: '银发' },
    { name: '丙', appearance: '蓝发' },
  ]
  const before = snapshot(db.listCharacters(p.id))
  db.syncCharacters(p.id, input)
  const after = snapshot(db.listCharacters(p.id))
  assert.equal(after.length, before.length)
  assert.deepEqual(after, before)

  // (c) saveSeriesBible 重新立项也走 sync：已有定妆图的同名角色不该被推倒重来
  db.saveSeriesBible(p.id, {
    title: '剧', synopsis: '新主线', stylePrefix: '风格',
    characters: [{ name: '甲2', appearance: '银发' }],
  })
  const kept = db.listCharacters(p.id)
  assert.deepEqual(kept.map((c) => c.name), ['甲2'])
  assert.equal(kept[0]!.refUrl, 'http://x')
})
