import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildEpisodePrompt, parseEpisodeScript, parseSeriesBible } from '../src/llm-script.ts'

const validShot = (over: Record<string, unknown> = {}) => ({
  characters: [] as string[],
  imagePrompt: 'p',
  motionPrompt: 'm',
  duration: 6,
  subtitleText: 't',
  ...over,
})

const validScript = (opts: { shots?: unknown[] } = {}) =>
  JSON.stringify({
    title: 'T',
    logline: 'L',
    shots: opts.shots ?? [validShot(), validShot(), validShot(), validShot()],
  })

const validBible = (opts: { characters?: unknown[] } = {}) =>
  JSON.stringify({
    title: '剧名',
    synopsis: '全剧主线',
    stylePrefix: 'S',
    characters: opts.characters ?? [{ name: 'A', appearance: '红发' }],
  })

// ── 全剧设定 ──────────────────────────────────────────────

test('解析合法全剧设定 JSON', () => {
  const b = parseSeriesBible('```json\n' + validBible() + '\n```')
  assert.equal(b.title, '剧名')
  assert.equal(b.synopsis, '全剧主线')
  assert.equal(b.characters.length, 1)
})

test('全剧设定：角色缺少 appearance 报错', () => {
  assert.throws(() => parseSeriesBible(validBible({ characters: [{ name: 'A' }] })), /缺少 name\/appearance/)
})

test('全剧设定：班底为空或重名报错', () => {
  assert.throws(() => parseSeriesBible(validBible({ characters: [] })), /缺少角色班底/)
  assert.throws(() => parseSeriesBible(validBible({ characters: [{ name: 'A', appearance: 'x' }, { name: 'A', appearance: 'y' }] })), /重名/)
})

test('全剧设定：stylePrefix 缺失时回落到默认风格词', () => {
  const b = parseSeriesBible(JSON.stringify({ title: 'T', synopsis: 'S', characters: [{ name: 'A', appearance: 'a' }] }))
  assert.match(b.stylePrefix, /竖构图 9:16/)
})

// ── 单集剧本 ──────────────────────────────────────────────

test('解析合法单集剧本 JSON', () => {
  const s = parseEpisodeScript('```json\n' + validScript() + '\n```')
  assert.equal(s.title, 'T')
  assert.equal(s.logline, 'L')
  assert.equal(s.shots.length, 4)
})

test('拒绝非法输出', () => {
  assert.throws(() => parseEpisodeScript('没有JSON'), /找不到 JSON/)
  assert.throws(() => parseEpisodeScript(validScript({ shots: [validShot()] })), /分镜数须在 4~13 之间/)
})

test('截断 JSON 报解析失败', () => {
  assert.throws(() => parseEpisodeScript('{"shots":[{"imagePrompt":"p"'), /解析失败|找不到 JSON/)
})

test('分镜字段缺失报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: [validShot({ imagePrompt: 1 }), validShot(), validShot(), validShot()] })), /第 1 镜字段缺失/)
})

test('时长非法报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: [validShot({ duration: 0 }), validShot(), validShot(), validShot()] })), /第 1 镜时长非法：0/)
})

test('分镜 characters 缺失报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: [{ ...validShot(), characters: undefined }, validShot(), validShot(), validShot()] })), /第 1 镜 characters 缺失/)
})

test('分镜引用班底之外的角色报错', () => {
  const text = validScript({ shots: [validShot({ characters: ['B'] }), validShot(), validShot(), validShot()] })
  assert.throws(() => parseEpisodeScript(text, ['A']), /第 1 镜引用了班底之外的角色「B」/)
  // 班底里有就放行
  assert.equal(parseEpisodeScript(text, ['A', 'B']).shots.length, 4)
})

// ── 连续性：写第 N 集时模型看得见前情 ──────────────────────

test('buildEpisodePrompt 带上设定、班底与前情提要', () => {
  const prompt = buildEpisodePrompt({
    bible: { title: '霸总剧', synopsis: '主线设定', stylePrefix: 'S', characters: [{ name: '陆总', appearance: '黑西装' }] },
    idx: 3,
    prior: [
      { idx: 1, title: '初遇', logline: '第一集梗概', lastLine: '你等着' },
      { idx: 2, title: '反击', logline: '第二集梗概', lastLine: '' },
    ],
    hint: '',
  })
  assert.match(prompt, /霸总剧/)
  assert.match(prompt, /主线设定/)
  assert.match(prompt, /陆总：黑西装/)
  assert.match(prompt, /第1集《初遇》：第一集梗概/)
  assert.match(prompt, /末镜台词：「你等着」/)
  assert.match(prompt, /第 3 集/)
  // 没给要求时给模型一个"顺着往下写"的默认指令，而不是留空
  assert.match(prompt, /顺着前情自然往下写/)
})

test('buildEpisodePrompt：第 1 集明说没有前情', () => {
  const prompt = buildEpisodePrompt({
    bible: { title: 'T', synopsis: 'S', stylePrefix: 'P', characters: [{ name: 'A', appearance: 'a' }] },
    idx: 1, prior: [], hint: '开场要抓人',
  })
  assert.match(prompt, /没有前情/)
  assert.match(prompt, /开场要抓人/)
})
