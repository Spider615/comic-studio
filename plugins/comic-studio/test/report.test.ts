import { test } from 'node:test'
import assert from 'node:assert/strict'
import { humanDuration, renderAutopilotReport, type ReportEpisode } from '../src/report.ts'
import type { AutopilotState } from '../src/autopilot.ts'

/** 一趟一条龙的进度表。默认是「三集剧本全写完了」。 */
function state(over: Partial<AutopilotState> = {}): AutopilotState {
  return {
    projectId: 'p1',
    status: 'completed',
    phase: null,
    currentIdx: null,
    currentRunId: null,
    stage: null,
    episodes: [
      { id: 'e1', idx: 1, title: '一', script: 'done', media: 'pending', note: null },
      { id: 'e2', idx: 2, title: '二', script: 'done', media: 'pending', note: null },
      { id: 'e3', idx: 3, title: '三', script: 'done', media: 'pending', note: null },
    ],
    scriptDone: 3,
    scriptTotal: 3,
    mediaDone: 0,
    mediaTotal: 0,
    failed: 0,
    error: null,
    startedAt: 1_000,
    finishedAt: 1_000 + 125_000,
    plan: { targetCount: 3, scope: 'script', overwriteScript: false },
    ...over,
  }
}

const eps = (over: Partial<ReportEpisode>[] = []): ReportEpisode[] =>
  [1, 2, 3].map((i, n) => ({
    id: `e${i}`, title: `第${i}集的名字`, logline: `第${i}集讲的事`, shotCount: 12, hasFilm: false, ...over[n],
  }))

test('汇总报的是成果不是计数：每一集都带集名、镜数和梗概', () => {
  const text = renderAutopilotReport(state(), { title: '暗河', episodes: eps() })
  assert.match(text, /✅ 一条龙跑完了/)
  assert.match(text, /用时 2 分 5 秒/)
  assert.match(text, /《暗河》各集成果/)
  assert.match(text, /第1集《第1集的名字》 12 镜/)
  assert.match(text, /梗概：第1集讲的事/)
  assert.match(text, /第3集《第3集的名字》/)
  // 只写剧本这一趟不该扯出片
  assert.doesNotMatch(text, /出片/)
})

test('集名和梗概以库为准——进度表里那份只在写完那一刻记过标题', () => {
  const text = renderAutopilotReport(
    state({ episodes: [{ id: 'e1', idx: 1, title: '写作时的旧名', script: 'done', media: 'skipped', note: null }] }),
    { title: '暗河', episodes: [{ id: 'e1', title: '库里的新名', logline: '库里的梗概', shotCount: 9, hasFilm: false }] },
  )
  assert.match(text, /第1集《库里的新名》 9 镜/)
  assert.match(text, /梗概：库里的梗概/)
  assert.doesNotMatch(text, /旧名/)
})

test('失败的集要点名、给原因，并说清还能怎么补', () => {
  const text = renderAutopilotReport(state({
    status: 'failed',
    error: '第 2 集写作失败：模型超时',
    scriptDone: 1,
    failed: 1,
    episodes: [
      { id: 'e1', idx: 1, title: '一', script: 'done', media: 'pending', note: null },
      { id: 'e2', idx: 2, title: '二', script: 'failed', media: 'pending', note: '模型超时' },
      { id: 'e3', idx: 3, title: '三', script: 'pending', media: 'pending', note: null },
    ],
  }), { title: '暗河', episodes: eps([{}, { logline: '', shotCount: 0 }, { logline: '', shotCount: 0 }]) })

  assert.match(text, /❌ 一条龙中途停了：第 2 集写作失败：模型超时/)
  assert.match(text, /❌ 第2集/)
  assert.match(text, /⚠️ 模型超时/)
  assert.match(text, /studio_autopilot_resume/)
})

test('暂停要说停在第几集，并指向「继续」', () => {
  const text = renderAutopilotReport(state({ status: 'paused', currentIdx: 2, finishedAt: 61_000, startedAt: 1_000 }), { title: '暗河', episodes: eps() })
  assert.match(text, /⏸ 一条龙被暂停了，停在第 2 集/)
  assert.match(text, /用时 1 分 0 秒/)
  assert.match(text, /studio_autopilot_resume/)
})

test('出片那一趟要报每集有没有成片', () => {
  const text = renderAutopilotReport(
    state({ plan: { targetCount: 3, scope: 'full', overwriteScript: false }, mediaDone: 2, mediaTotal: 3,
      episodes: [
        { id: 'e1', idx: 1, title: '一', script: 'done', media: 'done', note: null },
        { id: 'e2', idx: 2, title: '二', script: 'done', media: 'done', note: null },
        { id: 'e3', idx: 3, title: '三', script: 'done', media: 'skipped', note: '这一集正在单独生成中，已跳过' },
      ] }),
    { title: '暗河', episodes: eps([{ hasFilm: true }, { hasFilm: true }, { hasFilm: false }]) },
  )
  assert.match(text, /出片 2\/3/)
  assert.match(text, /第1集《第1集的名字》 12 镜，已出成片/)
  assert.match(text, /第3集.*出片=skipped/)
  assert.match(text, /⚠️ 这一集正在单独生成中，已跳过/)
})

test('库里查不到那一集时降级成进度表里的名字，不炸', () => {
  const text = renderAutopilotReport(state(), { title: '暗河', episodes: [] })
  assert.match(text, /第1集《一》/)
  assert.match(text, /第3集《三》/)
})

test('没起过名的集按集号叫，不出现空书名号', () => {
  const text = renderAutopilotReport(
    state({ episodes: [{ id: 'e1', idx: 1, title: '', script: 'done', media: 'pending', note: null }] }),
    { title: '暗河', episodes: [{ id: 'e1', title: '  ', logline: '', shotCount: 0, hasFilm: false }] },
  )
  assert.match(text, /第1集（未命名）/)
  assert.doesNotMatch(text, /《》/)
})

test('时长：秒 / 分秒 / 小时分', () => {
  assert.equal(humanDuration(0), '0 秒')
  assert.equal(humanDuration(59_400), '59 秒')
  assert.equal(humanDuration(125_000), '2 分 5 秒')
  assert.equal(humanDuration(3_720_000), '1 小时 2 分')
})
