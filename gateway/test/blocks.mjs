/**
 * 步骤块与编译器回归。
 *
 * 这一份的重点是**编译产出必须是一份能真跑的工作流**——节点不撞车、连线不
 * 断、用户填的值落到正确的位置。这三件事任何一件错了，表现都是「跑出来的
 * 图莫名其妙」，而不是报错，所以只能靠回归钉住。
 */
import assert from 'node:assert/strict'
import { inferPorts, compile, canConnect, BlockError } from '../assets/blocks.mjs'
import { parseWorkflow, buildManifest } from '../assets/parse.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

/** 块 A：文生图。出口是 VAEDecode 出来的图。 */
const TXT2IMG = JSON.stringify({
  4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'anime.safetensors' } },
  5: { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1472, batch_size: 1 } },
  6: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
  7: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
  3: { class_type: 'KSampler', inputs: { seed: 1, steps: 24, cfg: 6.5, denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
  8: { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
  9: { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'shot' } },
})

/** 块 B：图生视频。入口是一张图，注意它的节点 id 跟块 A **故意撞车**。 */
const IMG2VID = JSON.stringify({
  3: { class_type: 'WanImageToVideo', inputs: { start_image: 'placeholder.png', motion: '', length: 81 } },
  9: { class_type: 'SaveVideo', inputs: { video: ['3', 0] } },
})

const mkManifest = (raw, ports) => ({ ...buildManifest(parseWorkflow(raw).params), ports })

const PORTS_A = { outputs: [{ name: 'image', type: 'IMAGE', nodeId: '8', slot: 0 }], inputs: [] }
const PORTS_B = {
  outputs: [{ name: 'video', type: 'VIDEO', nodeId: '3', slot: 0 }],
  inputs: [{ name: 'image', type: 'IMAGE', nodeId: '3', fieldName: 'start_image' }],
}

console.log('端口推断')

t('终端节点不当出口，真正的出口是喂给它的那个节点', () => {
  const { outputs } = inferPorts(TXT2IMG)
  const img = outputs.find((o) => o.via === 'SaveImage')
  assert.equal(img.nodeId, '8')          // VAEDecode，不是 SaveImage
  assert.equal(img.type, 'IMAGE')
})

t('图片类字面量输入被认成入口候选', () => {
  const { inputs } = inferPorts(IMG2VID)
  assert.equal(inputs.length, 1)
  assert.equal(inputs[0].fieldName, 'start_image')
  assert.equal(inputs[0].type, 'IMAGE')
})

t('已经接了线的输入不算入口——那格没空着', () => {
  const { inputs } = inferPorts(TXT2IMG)
  assert.equal(inputs.find((i) => i.fieldName === 'samples'), undefined)
})

console.log('\n编译')

t('两个块的节点 id 撞车也不会互相覆盖', () => {
  const { workflow } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
    { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, PORTS_B), values: {} },
  ])
  // A 有 7 个节点、B 有 2 个，全部保留
  assert.equal(Object.keys(workflow).length, 9)
  assert.equal(Object.values(workflow).filter((n) => n.class_type === 'KSampler').length, 1)
  assert.equal(Object.values(workflow).filter((n) => n.class_type === 'WanImageToVideo').length, 1)
})

t('块内连线被重写到新 id，一条都不能断', () => {
  const { workflow, map } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
  ])
  const ks = workflow[map.a['3']]
  assert.deepEqual(ks.inputs.model, [map.a['4'], 0])
  assert.deepEqual(ks.inputs.positive, [map.a['6'], 0])
  assert.deepEqual(ks.inputs.latent_image, [map.a['5'], 0])
  // 所有连线指向的节点都真实存在
  for (const n of Object.values(workflow)) {
    for (const v of Object.values(n.inputs)) {
      if (Array.isArray(v)) assert.ok(workflow[v[0]], `断链：指向 #${v[0]}`)
    }
  }
})

t('跨块连线接上了：A 的图落到 B 的 start_image', () => {
  const { workflow, map } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
    { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, PORTS_B), values: {},
      from: { block: 'a', port: 'image', into: 'image' } },
  ])
  // 原来是字面量 'placeholder.png'，现在应该是一条指向 A 的 VAEDecode 的线
  assert.deepEqual(workflow[map.b['3']].inputs.start_image, [map.a['8'], 0])
})

t('用户填的值落到正确的节点字段上', () => {
  const m = mkManifest(TXT2IMG, PORTS_A)
  const { workflow, map } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: m, values: { text_positive: '深夜霓虹酒吧', seed: 88213 } },
  ])
  assert.equal(workflow[map.a['6']].inputs.text, '深夜霓虹酒吧')
  assert.equal(workflow[map.a['3']].inputs.seed, 88213)
  // 负向那一格没给值，保持工作流里的原样
  assert.equal(workflow[map.a['7']].inputs.text, '')
})

t('manifest 之外的值进不来——用户拼不坏块内部', () => {
  const { workflow, map } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A),
      values: { ckpt_name: '偷偷换个底模.safetensors', steps: 999 } },
  ])
  assert.equal(workflow[map.a['4']].inputs.ckpt_name, 'anime.safetensors')
  assert.equal(workflow[map.a['3']].inputs.steps, 24)
})

t('上游块排在后面也能连上——顺序由 from 决定，不由数组决定', () => {
  const { workflow, map } = compile([
    { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, PORTS_B), values: {},
      from: { block: 'a', port: 'image', into: 'image' } },
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
  ])
  assert.deepEqual(workflow[map.b['3']].inputs.start_image, [map.a['8'], 0])
})

/**
 * 首尾帧：一个块**两个入口**，各接一个上游。
 *
 * 这是 comic-studio 整条管线的核心手法（见 types.ts 的 shouldInterpolate），
 * 而画布上它一直是坏的：canvas.mjs 用 `edges.find` 只取一条入边，第二条被静默
 * 丢掉，end_image 保持工作流里的字面量——出来的是一段「首帧动一动」的视频，
 * 不报错、不警告，只是不对。
 */
const FLF = JSON.stringify({
  3: { class_type: 'WanFirstLastFrameToVideo', inputs: { start_image: 'a.png', end_image: 'b.png', length: 81 } },
  9: { class_type: 'SaveVideo', inputs: { video: ['3', 0] } },
})
const PORTS_FLF = {
  outputs: [{ name: 'video', type: 'VIDEO', nodeId: '3', slot: 0 }],
  inputs: [
    { name: 'first', type: 'IMAGE', nodeId: '3', fieldName: 'start_image' },
    { name: 'last', type: 'IMAGE', nodeId: '3', fieldName: 'end_image' },
  ],
}

t('首尾帧：两个入口各接一个上游，两条线都接上且指向不同的块', () => {
  const mA = mkManifest(TXT2IMG, PORTS_A)
  const { workflow, map } = compile([
    { id: 'a1', apiJson: TXT2IMG, manifest: mA, values: {} },
    { id: 'a2', apiJson: TXT2IMG, manifest: mA, values: {} },
    { id: 'v', apiJson: FLF, manifest: mkManifest(FLF, PORTS_FLF), values: {},
      from: [
        { block: 'a1', port: 'image', into: 'first' },
        { block: 'a2', port: 'image', into: 'last' },
      ] },
  ])
  const node = workflow[map.v['3']]
  assert.deepEqual(node.inputs.start_image, [map.a1['8'], 0], '首帧没接上')
  assert.deepEqual(node.inputs.end_image, [map.a2['8'], 0], '尾帧没接上')
  assert.notDeepEqual(node.inputs.start_image, node.inputs.end_image, '两帧接到了同一个块')
})

t('单个 from 对象仍然接得上——老形状不能因为支持数组就坏掉', () => {
  const { workflow, map } = compile([
    { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
    { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, PORTS_B), values: {},
      from: { block: 'a', port: 'image', into: 'image' } },
  ])
  assert.deepEqual(workflow[map.b['3']].inputs.start_image, [map.a['8'], 0])
})

t('两条线接同一个口 = 后一条静默盖掉前一条，必须当场拒绝', () => {
  const mA = mkManifest(TXT2IMG, PORTS_A)
  const e = (() => {
    try {
      compile([
        { id: 'a1', apiJson: TXT2IMG, manifest: mA, values: {} },
        { id: 'a2', apiJson: TXT2IMG, manifest: mA, values: {} },
        { id: 'v', apiJson: FLF, manifest: mkManifest(FLF, PORTS_FLF), values: {},
          from: [
            { block: 'a1', port: 'image', into: 'first' },
            { block: 'a2', port: 'image', into: 'first' },
          ] },
      ])
    } catch (err) { return err }
  })()
  assert.ok(e instanceof BlockError, '重复入口应当报 BlockError')
  assert.match(e.message, /first/)
})

console.log('\n错误处理')

t('空画布报得清楚', () => {
  assert.throws(() => compile([]), /一个块都没有/)
})

t('实例 id 重复被拦', () => {
  const m = mkManifest(TXT2IMG, PORTS_A)
  assert.throws(() => compile([
    { id: 'a', apiJson: TXT2IMG, manifest: m, values: {} },
    { id: 'a', apiJson: TXT2IMG, manifest: m, values: {} },
  ]), /实例 id 重复/)
})

t('块里有指向块外的连线 = 块切错了，当场报错', () => {
  const broken = JSON.stringify({ 1: { class_type: 'X', inputs: { a: ['999', 0] } } })
  const e = (() => { try { compile([{ id: 'a', apiJson: broken, manifest: { params: [] }, values: {} }]) } catch (err) { return err } })()
  assert.ok(e instanceof BlockError)
  assert.match(e.message, /指向不存在的节点/)
  assert.match(e.hint, /自包含/)
})

t('类型对不上时拒绝编译，并指出是前端吸附规则漏了', () => {
  const badPorts = { inputs: [{ name: 'audio', type: 'AUDIO', nodeId: '3', fieldName: 'start_image' }], outputs: [] }
  const e = (() => {
    try {
      compile([
        { id: 'a', apiJson: TXT2IMG, manifest: mkManifest(TXT2IMG, PORTS_A), values: {} },
        { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, badPorts), values: {},
          from: { block: 'a', port: 'image', into: 'audio' } },
      ])
    } catch (err) { return err }
  })()
  assert.match(e.message, /类型对不上/)
  assert.match(e.hint, /吸附规则/)
})

t('接一个不在画布上的上游会报错', () => {
  assert.throws(() => compile([
    { id: 'b', apiJson: IMG2VID, manifest: mkManifest(IMG2VID, PORTS_B), values: {},
      from: { block: '不存在', port: 'image', into: 'image' } },
  ]), /不在画布上/)
})

console.log('\n吸附规则')

t('canConnect 只返回类型对得上的配对', () => {
  const pairs = canConnect(mkManifest(TXT2IMG, PORTS_A), mkManifest(IMG2VID, PORTS_B))
  assert.deepEqual(pairs, [{ port: 'image', into: 'image', type: 'IMAGE' }])
})

t('接不上的两个块返回空——界面据此禁止拖放', () => {
  // B 的输出是 VIDEO，A 没有输入口
  assert.deepEqual(canConnect(mkManifest(IMG2VID, PORTS_B), mkManifest(TXT2IMG, PORTS_A)), [])
})

// ── 端口声明的校验（buildManifest 那一侧）────────────────────────────────

console.log('\n端口声明')

const { buildManifest: bm } = await import('../assets/parse.mjs')
const mini = JSON.stringify({ 1: { class_type: 'VAEDecode', inputs: { samples: 1 } } })
const pOf = (ports) => bm(parseWorkflow(mini).params, ports)

t('没起名字的端口被拒', () => {
  assert.throws(() => pOf({ outputs: [{ name: '  ', type: 'IMAGE', nodeId: '1' }] }), /没起名字/)
})

t('端口重名被拒', () => {
  assert.throws(() => pOf({ outputs: [
    { name: 'image', type: 'IMAGE', nodeId: '1' },
    { name: 'image', type: 'IMAGE', nodeId: '1', slot: 1 },
  ] }), /重名/)
})

t('不认识的类型被拒，并列出合法值', () => {
  const e = (() => { try { pOf({ outputs: [{ name: 'x', type: 'LATENT', nodeId: '1' }] }) } catch (err) { return err } })()
  assert.match(e.message, /类型.*不认识/)
  assert.match(e.hint, /IMAGE/)
})

t('输入口缺 fieldName 被拒——编译时才发现就晚了', () => {
  assert.throws(() => pOf({ inputs: [{ name: 'img', type: 'IMAGE', nodeId: '1' }] }), /没有指定字段/)
})

t('enabled=false 的端口不进 manifest', () => {
  const m = pOf({ outputs: [
    { name: 'a', type: 'IMAGE', nodeId: '1', enabled: false },
    { name: 'b', type: 'IMAGE', nodeId: '1', slot: 1 },
  ] })
  assert.deepEqual(m.ports.outputs.map((p) => p.name), ['b'])
})

t('不给 ports 时 manifest 里是空端口，不是 undefined', () => {
  const m = bm(parseWorkflow(mini).params)
  assert.deepEqual(m.ports, { inputs: [], outputs: [] })
})


// ── kind 契约（画布上到底有几种节点）──────────────────────────────────────

console.log('\nkind 契约')

const K = await import('../assets/kinds.mjs')

t('画布上只有四种节点——用户一眼看完，不用学', () => {
  assert.deepEqual(Object.keys(K.NODE_TYPES), ['image', 'video', 'text', 'audio'])
})

t('「首帧/首尾帧/视频延长」是视频节点的模式，不是独立节点', () => {
  const modes = Object.keys(K.NODE_TYPES.video.modes)
  assert.ok(modes.includes('i2v') && modes.includes('flf') && modes.includes('extend'))
  // 它们都属于 video 这一个节点类型
  for (const m of modes) assert.equal(K.splitKind(`video.${m}`).type, 'video')
})

t('端口契约由模式决定，运营不用声明数量和类型', () => {
  assert.deepEqual(K.requiredInputs('image.t2i'), [])
  assert.deepEqual(K.requiredInputs('video.i2v').map((i) => [i.name, i.type]), [['first', 'IMAGE']])
  assert.deepEqual(K.requiredInputs('video.flf').map((i) => i.name), ['first', 'last'])
  assert.equal(K.outputType('video.flf'), 'VIDEO')
  assert.equal(K.outputType('audio.tts'), 'AUDIO')
})

t('吸附规则是纯查表，前端不用问后端', () => {
  // 图片 → 视频首帧：接得上
  assert.deepEqual(K.connectableInto('image.t2i', 'video.i2v'), [{ into: 'first', type: 'IMAGE', label: '首帧' }])
  // 图片 → 首尾帧：两个口都能接，前端让用户选或按顺序填
  assert.deepEqual(K.connectableInto('image.t2i', 'video.flf').map((x) => x.into), ['first', 'last'])
  // 视频 → 图片：接不上，界面禁止拖放
  assert.deepEqual(K.connectableInto('video.t2v', 'image.i2i'), [])
  // 文本 → 配音：接得上
  assert.deepEqual(K.connectableInto('text.write', 'audio.tts').map((x) => x.into), ['text'])
})

t('骨架把口名和类型定死，只留节点字段要填', () => {
  const sk = K.portSkeleton('video.flf')
  assert.deepEqual(sk.inputs.map((i) => [i.name, i.type, i.nodeId]), [['first', 'IMAGE', ''], ['last', 'IMAGE', '']])
  assert.equal(sk.outputs[0].type, 'VIDEO')
})

t('不认识的 kind 不会静默返回空契约', () => {
  assert.equal(K.splitKind('video.不存在'), null)
  assert.equal(K.outputType('乱写'), null)
  assert.equal(K.isKind('video.i2v'), true)
  assert.equal(K.isKind('shot_image'), false)   // 老的扁平 kind 已经废弃
})

console.log(`\n${passed} 个用例通过`)
