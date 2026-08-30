import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildEpisodePrompt, parseEpisodeScript, parseSeriesBible } from '../src/llm-script.ts'

const validShot = (over: Record<string, unknown> = {}) => ({
  characters: [] as string[],
  scene: '拍卖会前排，暗金色灯光',
  blocking: '两人相距半臂，面对面，A 在前景',
  anchor: 'A 手搭在椅背上',
  motionPrompt: 'm',
  duration: 6,
  subtitleText: 't',
  ...over,
})

/** 首镜自定义、其余补足到 8 镜——校验下限是 8（对齐提示词的 8~12）。 */
const headShots = (first: unknown) => [first, ...Array.from({ length: 7 }, () => validShot())]

const validScript = (opts: { shots?: unknown[] } = {}) =>
  JSON.stringify({
    title: 'T',
    logline: 'L',
    shots: opts.shots ?? Array.from({ length: 8 }, () => validShot()),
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
  assert.equal(s.shots.length, 8)
})

test('拒绝非法输出', () => {
  assert.throws(() => parseEpisodeScript('没有JSON'), /找不到 JSON/)
  assert.throws(() => parseEpisodeScript(validScript({ shots: [validShot()] })), /分镜数须在 8~13 之间/)
})

test('截断 JSON 报解析失败', () => {
  assert.throws(() => parseEpisodeScript('{"shots":[{"imagePrompt":"p"'), /解析失败|找不到 JSON/)
})

test('分镜字段缺失报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: headShots(validShot({ motionPrompt: 1 })) })), /第 1 镜字段缺失/)
})

// ── 画面三段 ──────────────────────────────────────────────────────────
test('三段拼成 imagePrompt，三段本身也留着', () => {
  const s = parseEpisodeScript(validScript())
  assert.equal(s.shots[0]!.scene, '拍卖会前排，暗金色灯光')
  assert.equal(s.shots[0]!.blocking, '两人相距半臂，面对面，A 在前景')
  assert.match(s.shots[0]!.imagePrompt, /拍卖会前排.*相距半臂.*手搭在椅背/s)
})

// 模型偶尔会退回老格式只吐一个 imagePrompt。写作阶段崩一集的代价远大于
// 「这一集三段没分开」——收下它，整段落进 scene，一样出得了图。
test('模型退回老格式（只给 imagePrompt）也收下，整段落进场景', () => {
  const legacy = JSON.stringify({ title: 't', logline: 'l', shots: Array.from({ length: 8 }, () => ({
    characters: [] as string[], imagePrompt: '一整段老式画面描述', motionPrompt: 'm', duration: 6, subtitleText: 't',
  })) })
  const s = parseEpisodeScript(legacy)
  assert.equal(s.shots[0]!.scene, '一整段老式画面描述')
  assert.equal(s.shots[0]!.blocking, '')
  assert.equal(s.shots[0]!.imagePrompt, '一整段老式画面描述')
})

test('三段全空时报错，不放一个空画面进流水线', () => {
  const empty = JSON.stringify({ title: 't', logline: 'l', shots: Array.from({ length: 8 }, () => ({
    characters: [] as string[], scene: '  ', blocking: '', anchor: '', motionPrompt: 'm', duration: 6, subtitleText: 't',
  })) })
  assert.throws(() => parseEpisodeScript(empty), /画面描述是空的/)
})

test('时长非法报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: headShots(validShot({ duration: 0 })) })), /第 1 镜时长非法：0/)
})

test('分镜 characters 缺失报错', () => {
  assert.throws(() => parseEpisodeScript(validScript({ shots: headShots({ ...validShot(), characters: undefined }) })), /第 1 镜 characters 缺失/)
})

test('分镜引用班底之外的角色报错', () => {
  const text = validScript({ shots: headShots(validShot({ characters: ['B'] })) })
  assert.throws(() => parseEpisodeScript(text, ['A']), /第 1 镜引用了班底之外的角色「B」/)
  // 班底里有就放行
  assert.equal(parseEpisodeScript(text, ['A', 'B']).shots.length, 8)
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


// ── 画风词必须进提示词 ──────────────────────────────────────────────────
// bible 里一直带着 stylePrefix，两个调用方也都传了，却从没拼进提示词——
// 结果从第 2 集起模型不知道这是什么题材的剧，只能从剧名猜。
test('buildEpisodePrompt 必须带上全片统一画风', () => {
  const prompt = buildEpisodePrompt({
    bible: { title: '剑影孤城', synopsis: '主线', stylePrefix: '水墨武侠画风，竖构图 9:16', characters: [{ name: '沈砚', appearance: '青衫' }] },
    idx: 2,
    prior: [{ idx: 1, title: '初入江湖', logline: '第一集', lastLine: '' }],
    hint: '',
  })
  assert.match(prompt, /水墨武侠画风/)
  // 同时要告诉模型别把画风词重抄进 imagePrompt（出图时会自动前置）
  assert.match(prompt, /不要.*抄进 imagePrompt/s)
})


// ── 下限对齐提示词 ────────────────────────────────────────────────────
// 校验原先放行 4~13 镜、提示词只要求 8~12。模型少写两镜是**完全合法**地通过的，
// 用户拿到一集短了一半而系统全程报成功。只约束模型输出——手工编辑走
// episodeStoryboardSave，不经过 parseEpisodeScript。
test('parseEpisodeScript：7 镜不够，8 镜刚好', () => {
  const seven = JSON.stringify({ title: 't', logline: 'l', shots: Array.from({ length: 7 }, () => validShot()) })
  assert.throws(() => parseEpisodeScript(seven), /分镜数须在 8~13 之间/)
  assert.equal(parseEpisodeScript(validScript()).shots.length, 8)
})
