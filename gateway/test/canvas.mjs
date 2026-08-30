/**
 * 画布运行路径回归。
 *
 * 这一份钉的是 `/canvas/api/run` 那条从「画布上的节点和边」到「一份 ComfyUI
 * 工作流」的翻译。之前它一条测试都没有，而它恰好是最容易出**静默错**的地方：
 * 多接的边被丢掉、必填口空着照跑、提交顺序不同结果不同——三种都不报错。
 *
 * 全部走 dryRun：不碰 RunningHub，产出的工作流直接检查。
 */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AssetStore } from '../assets/store.mjs'
import { createCanvas } from '../canvas.mjs'

let passed = 0
const t = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

console.log('画布运行路径')

// ── 脚手架 ──────────────────────────────────────────────────────────────

const T2I = JSON.stringify({
  4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'anime.safetensors' } },
  6: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
  8: { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['4', 2] } },
  9: { class_type: 'SaveImage', inputs: { images: ['8', 0] } },
})
const T2I_PORTS = { outputs: [{ name: 'out', type: 'IMAGE', nodeId: '8', slot: 0 }], inputs: [] }

const FLF = JSON.stringify({
  3: { class_type: 'WanFirstLastFrameToVideo', inputs: { start_image: '首帧占位.png', end_image: '尾帧占位.png', length: 81 } },
  9: { class_type: 'SaveVideo', inputs: { video: ['3', 0] } },
})
const FLF_PORTS = {
  outputs: [{ name: 'out', type: 'VIDEO', nodeId: '3', slot: 0 }],
  inputs: [
    { name: 'first', type: 'IMAGE', nodeId: '3', fieldName: 'start_image' },
    { name: 'last', type: 'IMAGE', nodeId: '3', fieldName: 'end_image' },
  ],
}

const I2V = JSON.stringify({
  3: { class_type: 'WanImageToVideo', inputs: { start_image: '占位.png', length: 81 } },
  9: { class_type: 'SaveVideo', inputs: { video: ['3', 0] } },
})
const I2V_PORTS = {
  outputs: [{ name: 'out', type: 'VIDEO', nodeId: '3', slot: 0 }],
  inputs: [{ name: 'first', type: 'IMAGE', nodeId: '3', fieldName: 'start_image' }],
}

/** 建一个装好了几个已发布 workflow 的画布。 */
function freshCanvas(published) {
  const dir = mkdtempSync(join(tmpdir(), 'mengxu-canvas-'))
  const storePath = join(dir, 'assets.db')
  const s = new AssetStore(storePath)
  for (const [kind, apiJson, ports] of published) {
    const wf = s.createWorkflow({ kind, name: kind })
    const v = s.addVersion({ workflowId: wf.id, apiJson, manifest: { params: [], ports } })
    s.setStatus(v.id, 'validated'); s.setStatus(v.id, 'published')
  }
  s.close()
  return createCanvas({
    config: { assets: { runninghub: { apiKey: '', baseUrl: 'https://example.invalid' } } },
    storePath,
  })
}

/** 打一发 POST /canvas/api/run，回 { status, body }。 */
function post(canvas, body) {
  return new Promise((resolve, reject) => {
    const chunks = [Buffer.from(JSON.stringify(body))]
    const req = {
      method: 'POST',
      on(ev, cb) {
        if (ev === 'data') for (const c of chunks) cb(c)
        if (ev === 'end') cb()
        return req
      },
      destroy() {},
    }
    let status = 0
    const res = {
      writeHead(s) { status = s },
      end(text) { try { resolve({ status, body: JSON.parse(text) }) } catch (e) { reject(e) } },
    }
    canvas.handle(req, res, new URL('https://x/canvas/api/run'), { sub: 'tester' }).catch(reject)
  })
}

// ── 首尾帧：这次修复的主角 ──────────────────────────────────────────────

await t('首尾帧的两条入边都接上了，且指向不同的上游', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS], ['video.flf', FLF, FLF_PORTS]])
  const { status, body } = await post(c, {
    dryRun: true,
    nodes: [
      { id: 'n1', kind: 'image.t2i', values: {} },
      { id: 'n2', kind: 'image.t2i', values: {} },
      { id: 'n3', kind: 'video.flf', values: {} },
    ],
    edges: [
      { from: 'n1', to: 'n3', toPort: 'first' },
      { from: 'n2', to: 'n3', toPort: 'last' },
    ],
  })
  assert.equal(status, 200, JSON.stringify(body))
  const flf = Object.values(body.workflow).find((n) => n.class_type === 'WanFirstLastFrameToVideo')
  assert.ok(Array.isArray(flf.inputs.start_image), '首帧还是字面量，没接上')
  assert.ok(Array.isArray(flf.inputs.end_image), '尾帧还是字面量，没接上——这就是修之前的症状')
  assert.notDeepEqual(flf.inputs.start_image, flf.inputs.end_image, '两帧接到了同一个上游')
})

await t('必填口没接东西，当场 400 并指名是哪个口', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS], ['video.flf', FLF, FLF_PORTS]])
  const { status, body } = await post(c, {
    dryRun: true,
    nodes: [
      { id: 'n1', kind: 'image.t2i', values: {} },
      { id: 'n3', kind: 'video.flf', values: {} },
    ],
    edges: [{ from: 'n1', to: 'n3', toPort: 'first' }],   // 尾帧空着
  })
  assert.equal(status, 400)
  assert.equal(body.error, 'unconnected')
  assert.equal(body.nodeId, 'n3')
  assert.match(body.message, /尾帧/, '报错必须指名是哪个口，不能只说「失败」')
})

await t('单入口的模式照旧接得上', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS], ['video.i2v', I2V, I2V_PORTS]])
  const { status, body } = await post(c, {
    dryRun: true,
    nodes: [{ id: 'a', kind: 'image.t2i', values: {} }, { id: 'b', kind: 'video.i2v', values: {} }],
    edges: [{ from: 'a', to: 'b', toPort: 'first' }],
  })
  assert.equal(status, 200, JSON.stringify(body))
  const v = Object.values(body.workflow).find((n) => n.class_type === 'WanImageToVideo')
  assert.ok(Array.isArray(v.inputs.start_image))
})

// ── 顺序无关 ────────────────────────────────────────────────────────────

await t('上游排在下游后面，结果不变——提交顺序不该影响成不成', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS], ['video.i2v', I2V, I2V_PORTS]])
  const mk = (nodes) => post(c, {
    dryRun: true, nodes,
    edges: [{ from: 'a', to: 'b', toPort: 'first' }],
  })
  const fwd = await mk([{ id: 'a', kind: 'image.t2i', values: {} }, { id: 'b', kind: 'video.i2v', values: {} }])
  const rev = await mk([{ id: 'b', kind: 'video.i2v', values: {} }, { id: 'a', kind: 'image.t2i', values: {} }])
  assert.equal(fwd.status, 200, JSON.stringify(fwd.body))
  assert.equal(rev.status, 200, JSON.stringify(rev.body))
  assert.equal(fwd.body.nodeCount, rev.body.nodeCount)
})

/**
 * 非 ComfyUI 的节点（文本 / 配音）排在下游后面时，原来的实现在轮到下游那一刻
 * 还没把它记进 skipped，于是那条边被当成有效的接上去，编译时报「上游不在画布上」。
 * 同一张画布换个顺序提交，一次成一次不成。
 */
await t('被跳过的节点排在后面也算跳过——skipped 不能边算边用', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS]])
  const { status, body } = await post(c, {
    dryRun: true,
    nodes: [
      { id: 'img', kind: 'image.t2i', values: {} },
      { id: 'txt', kind: 'text.write', values: {} },   // 走 LLM，编译时跳过
    ],
    edges: [{ from: 'txt', to: 'img', toPort: 'ref' }],
  })
  assert.equal(status, 200, JSON.stringify(body))
  assert.deepEqual(body.skipped, ['txt'])
})

// ── 既有行为不能坏 ──────────────────────────────────────────────────────

await t('空画布 400', async () => {
  const c = freshCanvas([])
  assert.equal((await post(c, { nodes: [] })).status, 400)
})

await t('不认识的 kind 400', async () => {
  const c = freshCanvas([])
  const { status, body } = await post(c, { nodes: [{ id: 'x', kind: '乱写' }] })
  assert.equal(status, 400)
  assert.equal(body.error, 'bad-kind')
})

await t('这个 kind 还没发布工作流时 400，说清是哪个模式', async () => {
  const c = freshCanvas([])
  const { status, body } = await post(c, { dryRun: true, nodes: [{ id: 'x', kind: 'image.t2i' }] })
  assert.equal(status, 400)
  assert.equal(body.error, 'not-ready')
  assert.match(body.message, /文生图/)
})

await t('整条链都是非 ComfyUI 节点时 400，而不是提交一份空工作流', async () => {
  const c = freshCanvas([])
  const { status, body } = await post(c, { dryRun: true, nodes: [{ id: 't', kind: 'text.write' }] })
  assert.equal(status, 400)
  assert.equal(body.error, 'no-comfy')
})

await t('节点 id 撞车的两个块编译后不互相覆盖', async () => {
  const c = freshCanvas([['image.t2i', T2I, T2I_PORTS]])
  const { status, body } = await post(c, {
    dryRun: true,
    nodes: [{ id: 'a', kind: 'image.t2i' }, { id: 'b', kind: 'image.t2i' }],
    edges: [],
  })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.nodeCount, 8, '两个块各 4 个节点，应当是 8 个')
})

console.log(`\n  ${passed} 条通过`)
