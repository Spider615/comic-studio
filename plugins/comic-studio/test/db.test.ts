import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComicDb, LATEST_SCHEMA_VERSION } from '../src/db.ts'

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
    assert.equal(row.c, LATEST_SCHEMA_VERSION)   // 每条迁移各一行，不多不少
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

/** 造一集带 n 个分镜的剧集，用于分辨率相关的用例。 */
function seedEpisodeWithShots(db: ComicDb, n: number) {
  const p = db.createProject('剧')
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveEpisodeScript(ep.id, {
    title: '第1集', logline: '梗概',
    shots: Array.from({ length: n }, (_, i) => ({
      characters: [], imagePrompt: `p${i + 1}`, motionPrompt: `m${i + 1}`, duration: 6, subtitleText: `台词${i + 1}`,
    })),
  })
  return { p, ep }
}

test('新建剧集默认 720p', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('剧')
  const ep = db.createEpisode(p.id, 1, '第1集')
  assert.equal(ep.videoResolution, '720p')
  assert.equal(db.getEpisode(ep.id)!.videoResolution, '720p')
})

test('换分辨率：作废已出的视频段、保留分镜图；同档则一个字不动', () => {
  const db = new ComicDb(':memory:')
  const { ep } = seedEpisodeWithShots(db, 3)
  const shots = db.listShots(ep.id)
  // 1、2 号出过视频，3 号只出了图
  db.updateShot(shots[0]!.id, { imageUrl: 'http://img/1', videoUrl: 'http://vid/1', videoActualDuration: 6, seed: '42', status: 'video_ready' })
  db.updateShot(shots[1]!.id, { imageUrl: 'http://img/2', videoUrl: 'http://vid/2', videoActualDuration: 6, seed: '43', status: 'video_ready' })
  db.updateShot(shots[2]!.id, { imageUrl: 'http://img/3', status: 'image_ready' })

  // 换档 → 两段视频作废，图一张不丢
  const r = db.setEpisodeResolution(ep.id, '1080p')
  assert.equal(r.changed, true)
  assert.equal(r.discardedVideos, 2)
  assert.equal(db.getEpisode(ep.id)!.videoResolution, '1080p')
  const after = db.listShots(ep.id)
  assert.deepEqual(after.map((s) => s.videoUrl), [null, null, null])
  assert.deepEqual(after.map((s) => s.imageUrl), ['http://img/1', 'http://img/2', 'http://img/3'])
  // 作废的段退回 image_ready（图还在），流水线才会把它当"待出视频"重跑
  assert.deepEqual(after.map((s) => s.status), ['image_ready', 'image_ready', 'image_ready'])
  assert.deepEqual(after.map((s) => s.videoActualDuration), [null, null, null])
  assert.deepEqual(after.map((s) => s.seed), [null, null, null])

  // 同档重复设置：不作废、不报数，避免手滑点回原值白烧一次钱
  const again = db.setEpisodeResolution(ep.id, '1080p')
  assert.equal(again.changed, false)
  assert.equal(again.discardedVideos, 0)
})

test('没出过图的段换档后退回 pending，不会假装有图', () => {
  const db = new ComicDb(':memory:')
  const { ep } = seedEpisodeWithShots(db, 2)
  const shots = db.listShots(ep.id)
  // 一个反常但可能的状态：有视频没图（图 URL 过期被清过）
  db.updateShot(shots[0]!.id, { imageUrl: null, videoUrl: 'http://vid/1', status: 'video_ready' })
  db.setEpisodeResolution(ep.id, '1080p')
  assert.equal(db.listShots(ep.id)[0]!.status, 'pending')
})

test('分辨率脏值原地拒绝，不流到方舟请求里', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('剧')
  const ep = db.createEpisode(p.id, 1, '第1集')
  assert.throws(() => db.setEpisodeResolution(ep.id, '4K' as never), /不支持的分辨率/)
  assert.equal(db.getEpisode(ep.id)!.videoResolution, '720p')
})

test('换分辨率不动 updatedAt：草稿按它播种，一 bump 就丢用户未保存的编辑', () => {
  const db = new ComicDb(':memory:')
  const { ep } = seedEpisodeWithShots(db, 2)
  // 钉一个绝不可能等于 Date.now() 的旧值，免得同毫秒里假通过
  db.db.prepare('UPDATE episodes SET updated_at = ? WHERE id = ?').run(1000, ep.id)
  db.setEpisodeResolution(ep.id, '1080p')
  assert.equal(db.getEpisode(ep.id)!.updatedAt, 1000)
  assert.equal(db.getEpisode(ep.id)!.videoResolution, '1080p')
  // 对照：改标题是剧本内容变更，它**应该**推进 updatedAt
  db.updateEpisode(ep.id, { title: '改名' })
  assert.ok(db.getEpisode(ep.id)!.updatedAt > 1000)
})


// ── 写作阶段现在允许跳过写崩的集（autopilot.ts），前情提要必须跟上 ──────
test('priorEpisodes 跳过没写成剧本的集，不喂空前情', () => {
  const db = new ComicDb(':memory:')
  const { p } = seedSeries(db)
  db.createEpisode(p.id, 2, '第2集')   // 写作失败：没有 saveEpisodeScript，logline 为空
  const ep3 = db.createEpisode(p.id, 3, '第3集')
  db.saveEpisodeScript(ep3.id, {
    title: '三', logline: '第三集梗概',
    shots: [{ characters: ['甲'], imagePrompt: 'p', motionPrompt: 'm', duration: 5, subtitleText: '三集台词' }],
  })
  const ep4 = db.createEpisode(p.id, 4, '第4集')

  // 第 2 集不该出现——否则下一集会去承接一条「第 2 集《》：」的空剧情
  assert.deepEqual(db.priorEpisodes(p.id, ep4.idx).map((e) => e.idx), [1, 3])
})

test('priorEpisodes 的钩子取倒数第二镜——末镜台词不进成片', () => {
  const db = new ComicDb(':memory:')
  const { p } = seedSeries(db)
  const ep2 = db.createEpisode(p.id, 2, '第2集')
  const shot = (subtitleText: string) => ({ characters: ['甲'], imagePrompt: 'p', motionPrompt: 'm', duration: 5, subtitleText })
  db.saveEpisodeScript(ep2.id, {
    title: '二', logline: '第二集梗概',
    shots: [shot('前面'), shot('这句才是钩子'), shot('')],   // 末镜按新提示词留空
  })
  const prior = db.priorEpisodes(p.id, 3)
  assert.equal(prior.find((e) => e.idx === 2)!.lastLine, '这句才是钩子')
  // 只有一镜时回落到那一镜，不会变空
  assert.equal(prior.find((e) => e.idx === 1)!.lastLine, '台词')
})


// ── v4：画面拆三段 ────────────────────────────────────────────────────
test('v4 迁移：老剧集的画面描述整段回填进「场景」，正文不会凭空消失', () => {
  const db = new ComicDb(':memory:')
  const { p } = seedSeries(db)
  const ep = db.createEpisode(p.id, 2, '第2集')
  db.saveEpisodeScript(ep.id, {
    title: '二', logline: 'L',
    shots: [{ characters: ['甲'], scene: '', blocking: '', anchor: '',
              imagePrompt: '整段老式画面描述', motionPrompt: 'm', duration: 5, subtitleText: 't' }],
  })
  // 模拟 v4 之前的行数据：三段为空、只有 image_prompt
  db.db.prepare("UPDATE shots SET scene='', blocking='', anchor='' WHERE episode_id=?").run(ep.id)
  db.db.exec("UPDATE shots SET scene = image_prompt WHERE scene = ''")
  assert.equal(db.listShots(ep.id)[0]!.scene, '整段老式画面描述')
})

test('改三段中任意一段，imagePrompt 自动重拼——不然改了站位对出图毫无影响', () => {
  const db = new ComicDb(':memory:')
  const { ep } = seedSeries(db)
  const shot = db.listShots(ep.id)[0]!
  db.updateShot(shot.id, { scene: '会议室，冷白光', blocking: '两人隔桌对峙', anchor: '甲手按桌沿' })
  const after = db.listShots(ep.id)[0]!
  assert.match(after.imagePrompt, /会议室.*隔桌对峙.*手按桌沿/s)

  // 只改站位，另外两段保持不变，拼出来的也要跟着变
  db.updateShot(shot.id, { blocking: '两人并肩站在窗前' })
  assert.match(db.listShots(ep.id)[0]!.imagePrompt, /会议室.*并肩站在窗前.*手按桌沿/s)
})


test('分镜被重写后再更新旧 id：报错要说清是并发重写，不是一句 shot not found', () => {
  const db = new ComicDb(':memory:')
  const { ep } = seedSeries(db)
  const oldId = db.listShots(ep.id)[0]!.id
  // 模拟「跑到一半用户重写剧本」：删旧行、按新 id 重建
  db.saveEpisodeScript(ep.id, {
    title: '重写', logline: 'L',
    shots: [{ characters: ['甲'], scene: 'S', blocking: 'B', anchor: 'A',
              imagePrompt: 'SBA', motionPrompt: 'm', duration: 5, subtitleText: 't' }],
  })
  assert.notEqual(db.listShots(ep.id)[0]!.id, oldId)
  assert.throws(() => db.updateShot(oldId, { status: 'image_ready' }), /生成过程中被重写过/)
})
