/**
 * 语义意图契约回归。
 *
 * 这一份钉的不是「函数返回值对不对」，而是**契约有没有被悄悄改掉**。
 *
 * 理由跟 blocks.mjs 那一份一样：这一层的错基本都不报错。改一个档位 id、给某个
 * kind 少推出一个意图、把一个 required 意外改成非必填——表现都是「界面上少了
 * 一个旋钮」或者「用户存过的选择落空了」，没有任何一处会抛异常。所以只能靠
 * 快照和不变量把它们变成会红的测试。
 */
import assert from 'node:assert/strict'
import {
  INTENTS, INTENT_IDS, CONTROLS, UNBOUND_REASONS, BIND_HOWS,
  FAMILY_RULES, FAMILY_IDS, MAIN_MAX,
  isIntent, isFamily, sniffFamily, intentsFor, intentSkeleton,
  labelFor, executorFor, panelLayout, unansweredIntents, hiddenAtoms, intentMatrix,
} from '../assets/intents.mjs'
import { KIND_IDS, splitKind } from '../assets/kinds.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

// ── 词表自洽 ────────────────────────────────────────────────────────────

t('每个意图的 control 都在闭合表里', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    assert.ok(CONTROLS.includes(def.control), `${id} 的 control「${def.control}」不认识`)
  }
})

t('order 不重复——面板行序必须是全序，不能靠 Object 键序兜底', () => {
  const orders = Object.values(INTENTS).map((d) => d.order)
  assert.equal(new Set(orders).size, orders.length, 'order 有重复')
})

t('INTENT_IDS 按 order 升序，且覆盖全部意图', () => {
  assert.equal(INTENT_IDS.length, Object.keys(INTENTS).length)
  const orders = INTENT_IDS.map((id) => INTENTS[id].order)
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b))
})

t('default 必须落在 options 里——否则新建节点一上来就是非法值', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    if (!def.options) continue
    assert.ok(def.default !== undefined, `${id} 有 options 却没有 default`)
    assert.ok(def.options.includes(def.default), `${id} 的 default「${def.default}」不在 options 里`)
  }
})

t('optionLabels 的键集必须等于 options——多一个是死配置，少一个界面上就是裸 id', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    if (!def.optionLabels) continue
    assert.deepEqual(Object.keys(def.optionLabels).sort(), [...def.options].sort(), `${id} 的 optionLabels 对不上 options`)
  }
})

t('select 型必须有 options 或声明 optionsFrom，slider 型必须有 range', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    if (def.control === 'select') {
      assert.ok(def.options?.length || def.optionsFrom, `${id} 是 select 却既没有 options 也没声明 optionsFrom`)
    }
    if (def.control === 'slider') assert.ok(def.range, `${id} 是 slider 却没有 range`)
  }
})

t('选项来自运行时数据的只有画风一个——别处「select 没 options」一律是漏填', () => {
  const runtime = Object.entries(INTENTS).filter(([, d]) => d.optionsFrom).map(([id]) => id)
  assert.deepEqual(runtime, ['style'])
  assert.equal(INTENTS.style.optionsFrom, 'presets')
})

t('每个意图都写清了 why —— 这一层的全部价值就是「为什么它该在用户面前」', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    assert.ok(String(def.why ?? '').length > 20, `${id} 的 why 太短或缺失`)
  }
})

t('hidden 控件不该 required —— 用户看不见的东西没法「答」', () => {
  for (const [id, def] of Object.entries(INTENTS)) {
    if (def.control === 'hidden') assert.equal(def.required, false, `${id} 既隐藏又必填`)
  }
})

// ── 推导 ────────────────────────────────────────────────────────────────

t('14 个 kind 全部推得出非空意图集', () => {
  assert.equal(KIND_IDS.length, 14, 'kinds.mjs 的 kind 数量变了，这份快照要跟着改')
  for (const k of KIND_IDS) {
    assert.ok(intentsFor(k).length > 0, `${k} 推出来是空的`)
  }
})

/**
 * 全量快照。改动这张表的每一行都要有理由——它就是用户在每种节点上能看到的
 * 全部旋钮。少一行 = 某个能力用户够不着；多一行 = 一个拧了没用的旋钮。
 */
t('意图矩阵快照（family=unknown）', () => {
  assert.deepEqual(intentMatrix('unknown'), {
    'image.t2i': ['style', 'prompt', 'aspect', 'resolution_tier', 'count', 'quality', 'variation', 'face_fix', 'style_prefix', 'negative'],
    'image.i2i': ['style', 'prompt', 'aspect', 'resolution_tier', 'count', 'quality', 'variation', 'change_amount', 'compose_strength', 'face_fix', 'style_prefix', 'negative'],
    'image.ref': ['style', 'prompt', 'aspect', 'resolution_tier', 'count', 'quality', 'variation', 'compose_strength', 'ref_fidelity', 'face_fix', 'style_prefix', 'negative'],
    'image.inpaint': ['style', 'prompt', 'aspect', 'resolution_tier', 'count', 'quality', 'variation', 'change_amount', 'compose_strength', 'face_fix', 'paint_area', 'style_prefix', 'negative'],
    'image.upscale': ['style', 'resolution_tier', 'quality', 'variation', 'change_amount', 'face_fix'],
    'video.t2v': ['style', 'prompt', 'aspect', 'resolution_tier', 'duration_sec', 'quality', 'variation', 'motion', 'camera', 'audio_track', 'negative'],
    'video.i2v': ['style', 'prompt', 'aspect', 'resolution_tier', 'duration_sec', 'quality', 'variation', 'motion', 'camera', 'audio_track', 'negative'],
    'video.flf': ['style', 'prompt', 'aspect', 'resolution_tier', 'duration_sec', 'quality', 'variation', 'motion', 'audio_track', 'negative'],
    'video.extend': ['style', 'prompt', 'aspect', 'resolution_tier', 'duration_sec', 'quality', 'variation', 'motion', 'camera', 'audio_track', 'negative'],
    'video.edit': ['style', 'prompt', 'aspect', 'resolution_tier', 'duration_sec', 'quality', 'variation', 'change_amount', 'motion', 'camera', 'audio_track', 'negative'],
    'text.write': ['style', 'prompt', 'count', 'quality', 'variation', 'length_hint', 'tone'],
    'text.rewrite': ['style', 'instruction', 'count', 'quality', 'variation', 'change_amount', 'length_hint', 'tone'],
    'audio.tts': ['style', 'lines', 'quality', 'variation', 'voice', 'speak_rate', 'emotion'],
    'audio.bgm': ['style', 'prompt', 'duration_sec', 'quality', 'variation', 'emotion'],
  })
})

t('每个 kind 的意图都按平台顺序返回——面板行序跟工作流长什么样无关', () => {
  for (const k of KIND_IDS) {
    const got = intentsFor(k)
    const want = INTENT_IDS.filter((id) => got.includes(id))
    assert.deepEqual(got, want, `${k} 的顺序不是平台顺序`)
  }
})

t('「同类型进同类型出」才有改动幅度，且 ref/extend 是例外', () => {
  // 参考生图是全新生成（参考图是条件不是底图），接着往下演不是在原视频上改。
  assert.ok(!intentsFor('image.ref').includes('change_amount'))
  assert.ok(!intentsFor('video.extend').includes('change_amount'))
  // 真正「在已有东西上改」的三个模式必须有。
  for (const k of ['image.i2i', 'image.inpaint', 'video.edit']) {
    assert.ok(intentsFor(k).includes('change_amount'), `${k} 少了改动幅度`)
  }
  // 无输入口的模式一定没有。
  for (const k of KIND_IDS) {
    if (splitKind(k).modeDef.inputs.length === 0) {
      assert.ok(!intentsFor(k).includes('change_amount'), `${k} 没有输入口却有改动幅度`)
    }
  }
})

t('首尾帧没有运镜——镜头由两张图决定，再给一个下拉就是让用户跟自己打架', () => {
  assert.ok(!intentsFor('video.flf').includes('camera'))
  assert.ok(intentsFor('video.i2v').includes('camera'))
})

t('放大不是创作：没有提示词 / 画幅 / 出几张', () => {
  const got = intentsFor('image.upscale')
  for (const id of ['prompt', 'aspect', 'count', 'negative', 'style_prefix']) {
    assert.ok(!got.includes(id), `image.upscale 不该有 ${id}`)
  }
})

t('风格前缀只进图片节点，不进视频节点', () => {
  for (const k of KIND_IDS) {
    const has = intentsFor(k).includes('style_prefix')
    if (k.startsWith('video.')) assert.ok(!has, `${k} 不该有风格前缀`)
  }
  assert.ok(intentsFor('image.t2i').includes('style_prefix'))
})

t('族级静音：SVD 没有文本条件，CogVideoX 尺寸被模型钉死', () => {
  const svd = intentsFor('video.i2v', 'svd')
  assert.ok(!svd.includes('prompt'), 'SVD 不吃文本条件，不该有提示词')
  assert.ok(!svd.includes('negative'))
  assert.ok(!intentsFor('video.t2v', 'cogvideox').includes('aspect'), 'CogVideoX 尺寸固定，不该有画幅')
  // 但同一个 kind 在别的族上必须还在——静音是族级的，不能漏成全局的。
  assert.ok(intentsFor('video.i2v', 'wan22').includes('prompt'))
  assert.ok(intentsFor('video.t2v', 'wan22').includes('aspect'))
})

t('不认识的 kind 返回空数组，不抛', () => {
  assert.deepEqual(intentsFor('image.nope'), [])
  assert.deepEqual(intentsFor(''), [])
  assert.deepEqual(intentsFor(undefined), [])
})

// ── 嗅族 ────────────────────────────────────────────────────────────────

const wf = (nodes) => JSON.stringify(nodes)

t('嗅族：图片族', () => {
  assert.equal(sniffFamily(wf({
    4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' } },
    6: { class_type: 'CLIPTextEncodeSDXL', inputs: { text_g: '', text_l: '' } },
  })).family, 'sdxl')

  assert.equal(sniffFamily(wf({
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'v1-5-pruned.ckpt' } },
  })).family, 'sd15')

  assert.equal(sniffFamily(wf({
    1: { class_type: 'TripleCLIPLoader', inputs: {} },
    2: { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024 } },
  })).family, 'sd3')
})

t('嗅族：flux dev 与 schnell 只能靠文件名分——class_type 集合完全相同', () => {
  const base = { 3: { class_type: 'FluxGuidance', inputs: { guidance: 3.5 } } }
  assert.equal(sniffFamily(wf({ ...base, 1: { class_type: 'UNETLoader', inputs: { unet_name: 'flux1-dev.safetensors' } } })).family, 'flux-dev')
  assert.equal(sniffFamily(wf({ ...base, 1: { class_type: 'UNETLoader', inputs: { unet_name: 'flux1-schnell.safetensors' } } })).family, 'flux-schnell')
  // 分不出来时必须要求人工确认，而不是猜一个。
  const vague = sniffFamily(wf({ ...base, 1: { class_type: 'UNETLoader', inputs: { unet_name: 'myflux.safetensors' } } }))
  assert.equal(vague.confident, false, '分不出 dev/schnell 时必须 confident=false')
})

t('嗅族：Wan 挂没挂蒸馏 LoRA 是两个族——合法 steps 差 5 倍', () => {
  const wan = {
    10: { class_type: 'WanImageToVideo', inputs: { length: 81, width: 480, height: 832 } },
    11: { class_type: 'KSamplerAdvanced', inputs: { steps: 20 } },
    12: { class_type: 'KSamplerAdvanced', inputs: { steps: 20 } },
  }
  assert.equal(sniffFamily(wf(wan)).family, 'wan22')
  assert.equal(sniffFamily(wf({ ...wan, 13: { class_type: 'LoraLoaderModelOnly', inputs: { lora_name: 'lightx2v_4step.safetensors' } } })).family, 'wan22-light')
  // 单段采样 = 2.1
  assert.equal(sniffFamily(wf({ 10: wan[10], 11: wan[11] })).family, 'wan21')
})

t('嗅族：其余视频族各认各的专用节点', () => {
  assert.equal(sniffFamily(wf({ 1: { class_type: 'SVD_img2vid_Conditioning', inputs: { video_frames: 25 } } })).family, 'svd')
  assert.equal(sniffFamily(wf({ 1: { class_type: 'EmptyLTXVLatentVideo', inputs: { length: 97 } } })).family, 'ltxv')
  assert.equal(sniffFamily(wf({ 1: { class_type: 'CogVideoSampler', inputs: { num_frames: 49 } } })).family, 'cogvideox')
  assert.equal(sniffFamily(wf({ 1: { class_type: 'EmptyHunyuanLatentVideo', inputs: { length: 73 } } })).family, 'hunyuan')
})

t('嗅族：没有 catch-all —— 认不出就是 unknown，且 confident=false', () => {
  const r = sniffFamily(wf({ 1: { class_type: 'SomeRandomCustomNode', inputs: { x: 1 } } }))
  assert.equal(r.family, 'unknown')
  assert.equal(r.confident, false)
  // 「其余 → sd15」这一行会让这道保险丝永远不熔断，所以必须没有。
  assert.notEqual(r.family, 'sd15')
})

t('嗅族：坏输入不抛异常', () => {
  for (const bad of ['{{{', null, undefined, '[]', '"str"', 42]) {
    const r = sniffFamily(bad)
    assert.equal(r.family, 'unknown', `${JSON.stringify(bad)} 应当判成 unknown`)
  }
})

t('每个族 id 都有规则，且视频族必须有 fps', () => {
  for (const f of FAMILY_IDS) {
    assert.ok(FAMILY_RULES[f].label, `${f} 缺 label`)
    assert.ok(isFamily(f))
  }
  for (const f of ['wan21', 'wan22', 'wan22-light', 'hunyuan', 'ltxv', 'cogvideox', 'svd']) {
    assert.ok(FAMILY_RULES[f].fps > 0, `${f} 缺 fps —— 秒换帧算不出来`)
  }
  assert.equal(isFamily('nope'), false)
})

// ── 填空表骨架 ──────────────────────────────────────────────────────────

t('骨架跟 portSkeleton 同构：题目由平台给，默认答案是未答', () => {
  const sk = intentSkeleton('image.t2i', 'sdxl')
  assert.equal(sk.v, 2)
  assert.equal(sk.kind, 'image.t2i')
  assert.equal(sk.family, 'sdxl')
  assert.equal(sk.executor, 'comfy')
  assert.deepEqual(Object.keys(sk.bind), intentsFor('image.t2i', 'sdxl'))
  for (const b of Object.values(sk.bind)) {
    assert.ok(BIND_HOWS.includes(b.how), `how「${b.how}」不认识`)
    if (b.how === 'unbound') assert.ok(UNBOUND_REASONS.includes(b.reason), `reason「${b.reason}」不认识`)
  }
  // 端口骨架一起带出来，运营那张表只有一处入口。
  assert.ok(Array.isArray(sk.ports.outputs) && sk.ports.outputs.length === 1)
})

t('有输入口的模式，画幅只能继承——不是建议，是预填好的答案', () => {
  const flf = intentSkeleton('video.flf', 'wan22')
  assert.equal(flf.bind.aspect.reason, 'inherit')
  assert.equal(flf.bind.aspect.from, 'first')
  assert.equal(flf.bind.aspect.required, false, '继承来的画幅不该是必答题')
  // 无输入口的模式仍是必答题。
  const t2v = intentSkeleton('video.t2v', 'wan22')
  assert.equal(t2v.bind.aspect.reason, 'todo')
  assert.equal(t2v.bind.aspect.required, true)
})

t('尺寸被模型钉死的族，画幅答 model_fixed', () => {
  const svd = intentSkeleton('video.t2v', 'svd')
  assert.equal(svd.bind.aspect.reason, 'model_fixed')
  assert.equal(svd.bind.aspect.required, false)
})

t('画风不绑槽位，所以永远不是未答题', () => {
  const sk = intentSkeleton('image.t2i', 'sdxl')
  assert.equal(sk.bind.style.how, 'fixed')
  assert.equal(sk.bind.style.required, false)
  assert.ok(!('reason' in sk.bind.style), 'fixed 的条目不该还留着 unbound 的 reason')
})

t('族认不出来时只强制最小集——宁可少给旋钮，也不要让错的族规则生效', () => {
  const unk = intentSkeleton('video.t2v', 'unknown')
  const req = Object.entries(unk.bind).filter(([, b]) => b.required).map(([id]) => id).sort()
  assert.deepEqual(req, ['prompt', 'quality', 'variation'])
  // 认得出族时，规格类的必答题回来。
  const wan = intentSkeleton('video.t2v', 'wan22')
  const req2 = Object.entries(wan.bind).filter(([, b]) => b.required).map(([id]) => id)
  for (const id of ['aspect', 'resolution_tier', 'duration_sec']) {
    assert.ok(req2.includes(id), `wan22 下 ${id} 应当是必答题`)
  }
})

t('骨架能 JSON 往返——它要整个存进 workflow_versions.manifest', () => {
  for (const k of KIND_IDS) {
    const sk = intentSkeleton(k, 'unknown')
    assert.deepEqual(JSON.parse(JSON.stringify(sk)), sk, `${k} 的骨架 JSON 往返不一致`)
  }
})

t('未知 kind 的骨架直接抛，不返回半个对象', () => {
  assert.throws(() => intentSkeleton('image.nope'), /未知的 kind/)
})

t('还差几项：required 且停在 todo 的才算', () => {
  const sk = intentSkeleton('image.t2i', 'sdxl')
  const before = unansweredIntents(sk)
  assert.ok(before.includes('prompt') && before.includes('aspect'))
  assert.ok(!before.includes('face_fix'), '非必填项不该算进「还差几项」')
  sk.bind.prompt = { ...sk.bind.prompt, how: 'text', targets: [{ nodeId: '6', fieldName: 'text' }] }
  assert.ok(!unansweredIntents(sk).includes('prompt'))
  // not_supported 是合法答案，不是未答。
  sk.bind.aspect = { ...sk.bind.aspect, reason: 'not_supported' }
  assert.ok(!unansweredIntents(sk).includes('aspect'))
})

// ── 面板 ────────────────────────────────────────────────────────────────

t('主面板不超过 MAIN_MAX 行，超出的落抽屉', () => {
  for (const k of KIND_IDS) {
    const sk = intentSkeleton(k, 'unknown')
    // 全部绑上，制造最拥挤的情况
    for (const id of Object.keys(sk.bind)) sk.bind[id] = { ...sk.bind[id], how: 'text', targets: [] }
    const p = panelLayout(k, 'unknown', sk.bind)
    assert.ok(p.main.length <= MAIN_MAX, `${k} 主面板 ${p.main.length} 行，超了 ${MAIN_MAX}`)
  }
})

t('hidden 不上面板，action 单独放，board 作用域单独放', () => {
  const sk = intentSkeleton('image.t2i', 'sdxl')
  for (const id of Object.keys(sk.bind)) sk.bind[id] = { ...sk.bind[id], how: 'text', targets: [] }
  const p = panelLayout('image.t2i', 'sdxl', sk.bind)
  const all = [...p.actions, ...p.board, ...p.main, ...p.drawer, ...p.muted]
  assert.ok(!all.includes('negative'), '负向词是 hidden，不该出现在任何分区')
  assert.ok(!all.includes('style_prefix'), '风格前缀是 hidden')
  assert.deepEqual(p.actions, ['variation'])
  assert.deepEqual(p.board, ['style'])
})

t('未答 / 做不到的意图落 muted，不占主面板——灰控件摊一脸只会让用户以为买错了', () => {
  const sk = intentSkeleton('image.t2i', 'sdxl')
  const p = panelLayout('image.t2i', 'sdxl', sk.bind)   // 全是 todo
  assert.equal(p.main.length, 0)
  assert.ok(p.muted.includes('prompt'))
  sk.bind.aspect = { ...sk.bind.aspect, reason: 'not_supported' }
  assert.ok(panelLayout('image.t2i', 'sdxl', sk.bind).muted.includes('aspect'))
})

t('继承 / 族内固定的落抽屉（只读一行），不是 muted', () => {
  const sk = intentSkeleton('video.flf', 'wan22')
  const p = panelLayout('video.flf', 'wan22', sk.bind)
  assert.ok(p.drawer.includes('aspect'), '继承来的画幅该是只读一行，不该被灰掉')
})

// ── 杂项契约 ────────────────────────────────────────────────────────────

t('执行器：文本走 llm、配音走 tts、其余走 comfy', () => {
  assert.equal(executorFor('image.t2i'), 'comfy')
  assert.equal(executorFor('video.flf'), 'comfy')
  assert.equal(executorFor('text.write'), 'llm')
  assert.equal(executorFor('audio.tts'), 'tts')
})

t('文案按 kind 变，id 恒定', () => {
  assert.equal(labelFor('prompt', 'image.t2i'), '画面描述')
  assert.equal(labelFor('prompt', 'video.i2v'), '这一段要演什么')
  assert.equal(labelFor('prompt', 'text.write'), '写什么')
  assert.equal(labelFor('prompt', 'audio.bgm'), '想要什么样的音乐')
  assert.equal(labelFor('nope', 'image.t2i'), 'nope')
})

t('isIntent 只认表里的', () => {
  assert.ok(isIntent('prompt'))
  assert.ok(!isIntent('steps'))
  assert.ok(!isIntent('cfg'))
  assert.ok(!isIntent(''))
})

t('cfg / steps / sampler_name / shift 在语义层根本不存在', () => {
  // 这一条是整层的立身之本：这些名字只能作为某个档位表里的一个格子出现，
  // 绑死在某一版的某个 nodeId 上，不能成为跨工作流可复用的语义键。
  for (const atom of ['cfg', 'steps', 'sampler_name', 'scheduler', 'shift', 'denoise', 'seed', 'width', 'height', 'batch_size', 'guidance']) {
    assert.ok(!isIntent(atom), `${atom} 不该是一个语义意图`)
  }
})

t('出图那几个原子字段确实被某个意图认领了——没人认领就是漏网', () => {
  const atoms = hiddenAtoms('image.t2i', 'sdxl').join(' | ')
  for (const must of ['KSampler.steps', 'EmptyLatentImage.width', 'seed', 'batch_size']) {
    assert.ok(atoms.includes(must), `没有任何意图声称挡掉了 ${must}`)
  }
})

t('出几个绝不映射到 batch_size —— 视频族调到 4 直接 OOM', () => {
  assert.ok(INTENTS.count.hides.some((h) => h.includes('batch_size')))
  assert.ok(INTENTS.count.why.includes('batch_size'), 'count 的 why 必须写明它不走 batch_size')
  assert.deepEqual(INTENTS.count.options, ['1', '2', '4'])
  assert.equal(INTENTS.count.tail, true, '出几个只能在链尾——中间节点扇出，下游不知道接哪一个')
})

t('换一版是 action 且必答——后端会强制重置 seed，不广播就永远不可复现', () => {
  assert.equal(INTENTS.variation.control, 'action')
  assert.equal(INTENTS.variation.required, true)
  for (const k of KIND_IDS) {
    assert.ok(intentsFor(k).includes('variation'), `${k} 少了换一版`)
  }
})

t('跨节点必须一致的两项，作用域是 chain 而不是 node', () => {
  // 混档拼出来的 mp4 里同时有两种尺寸的帧，容器头却只声明一种。
  assert.equal(INTENTS.aspect.scope, 'chain')
  assert.equal(INTENTS.resolution_tier.scope, 'chain')
  assert.equal(INTENTS.style.scope, 'board')
})

console.log(`\n  ${passed} 条通过`)
