import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ComicDb } from '../src/db.ts'
import { planTargets, type AutopilotPlan } from '../src/autopilot-plan.ts'

const SHOTS = [1, 2, 3, 4].map((i) => ({
  characters: ['甲'], imagePrompt: `画面${i}`, motionPrompt: '运镜', duration: 5, subtitleText: `台词${i}`,
}))

/** 一部剧：第 1 集写好且出过片，第 2 集写好没出片，第 3 集全空。 */
function seed(db: ComicDb) {
  const p = db.createProject('测试剧')
  db.saveSeriesBible(p.id, { title: '测试剧', synopsis: '主线', stylePrefix: '风格', characters: [{ name: '甲', appearance: '红发' }] })
  const e1 = db.createEpisode(p.id, 1, '')
  const e2 = db.createEpisode(p.id, 2, '')
  const e3 = db.createEpisode(p.id, 3, '')
  db.saveEpisodeScript(e1.id, { title: '一', logline: 'l1', shots: SHOTS })
  db.saveEpisodeScript(e2.id, { title: '二', logline: 'l2', shots: SHOTS })
  db.putDeliverable(e1.id, 'mp4', '/tmp/final.mp4')
  return { p, e1, e2, e3 }
}

const plan = (over: Partial<AutopilotPlan> = {}): AutopilotPlan =>
  ({ targetCount: 3, scope: 'full', overwriteScript: false, ...over })

test('排期：空的写剧本，没出片的出片，出过片的整集跳过', () => {
  const db = new ComicDb(':memory:')
  const { p } = seed(db)
  const t = planTargets(db, p.id, plan())
  assert.deepEqual(t.map((x) => [x.idx, x.writeScript, x.makeMedia]), [
    [1, false, false],   // 剧本有、成片有 → 整集不动
    [2, false, true],    // 剧本有、成片无 → 只出片
    [3, true, true],     // 全空 → 写 + 出
  ])
})

test('排期：只写剧本时不排出片', () => {
  const db = new ComicDb(':memory:')
  const { p } = seed(db)
  const t = planTargets(db, p.id, plan({ scope: 'script' }))
  assert.deepEqual(t.map((x) => [x.idx, x.writeScript, x.makeMedia]), [
    [1, false, false], [2, false, false], [3, true, false],
  ])
})

test('排期：重写剧本的集必须连片一起重出——分镜换了旧成片就对不上了', () => {
  const db = new ComicDb(':memory:')
  const { p } = seed(db)
  const t = planTargets(db, p.id, plan({ overwriteScript: true }))
  assert.deepEqual(t.map((x) => [x.idx, x.writeScript, x.makeMedia]), [
    [1, true, true],     // 有成片，但剧本要重写 → 片也得重出
    [2, true, true],
    [3, true, true],
  ])
})

test('排期：只跑到第 N 集，后面的集不动', () => {
  const db = new ComicDb(':memory:')
  const { p } = seed(db)
  assert.deepEqual(planTargets(db, p.id, plan({ targetCount: 2 })).map((x) => x.idx), [1, 2])
})
