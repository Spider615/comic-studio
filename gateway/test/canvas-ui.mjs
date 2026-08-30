/**
 * 画布前端逻辑回归。
 *
 * ── 为什么值得单独测前端 ──────────────────────────────────────────────
 * 「一个节点只有一条入边」这个假设**同时写死在前后端两处**：后端是
 * `edges.find`，前端是 `it.ports?.[0]?.into`。只修后端的话，首尾帧在界面上
 * 依然拼不出来——点两次左边的 (+)，两条边都接到首帧上。
 *
 * ── 怎么测一个 <script> 里的逻辑 ──────────────────────────────────────
 * 把 canvas.html 里的脚本原样抠出来，配一套最小 DOM 桩跑起来，然后直接调
 * 里面的函数。不复制一份逻辑到测试里——复制出来的那份永远是对的，测的是
 * 复制品，不是线上跑的那份。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { KIND_IDS, NODE_TYPES, requiredInputs, kindLabel, outputType } from '../assets/kinds.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

console.log('画布前端')

// ── 把 canvas.html 的脚本跑起来 ─────────────────────────────────────────

const HERE = import.meta.dirname
const html = readFileSync(join(HERE, '..', 'public', 'canvas.html'), 'utf8')
const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1]
assert.ok(script, '没能从 canvas.html 里抠出脚本')

/** 最小 DOM 桩：只够让脚本的顶层语句跑完，不模拟渲染。 */
function stubElement() {
  const el = {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, contains: () => false },
    hidden: false, innerHTML: '', textContent: '', value: '',
    querySelectorAll: () => [], appendChild() {}, remove() {},
    setAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 0, right: 0 }),
    addEventListener() {},
  }
  return el
}

/**
 * 脚本顶层的 `const` / `let` 是**词法绑定**，不会挂到 vm 的全局对象上，所以
 * 从外面拿不到。在脚本末尾追一段同作用域的代码，把要测的绑定透出来——这样
 * 测到的仍然是线上那份代码本身，而不是它的副本。
 */
const PROBE = `
;globalThis.__probe = {
  get PAL() { return PAL }, set PAL(v) { PAL = v },
  get NODES() { return NODES }, set NODES(v) { NODES = v },
  get EDGES() { return EDGES }, set EDGES(v) { EDGES = v },
  inputsOf, freePorts, addNode, nodeHtml, drawWires, menuItems,
};`

function loadCanvasScript() {
  const sandbox = {
    document: {
      getElementById: () => stubElement(),
      createElement: () => stubElement(),
      addEventListener() {},
      body: stubElement(),
    },
    addEventListener() {},
    fetch: async () => ({ json: async () => ({}) }),
    innerWidth: 1440, innerHeight: 900,
    console,
    setTimeout, clearTimeout,
  }
  sandbox.window = sandbox
  vm.createContext(sandbox)
  vm.runInContext(script + PROBE, sandbox)
  const w = sandbox.__probe
  w.PAL = palette()
  w.NODES = []
  w.EDGES = []
  return w
}

/** 照着真实契约造调色板——不手写假数据，直接从 kinds.mjs 生成。 */
function palette() {
  return {
    kinds: KIND_IDS.map((k) => ({
      kind: k, label: kindLabel(k), inputs: requiredInputs(k), output: outputType(k), ready: true,
    })),
    nodeTypes: NODE_TYPES, available: {},
  }
}

// ── 空口计算：整个修复的地基 ────────────────────────────────────────────

t('首尾帧新建时两个口都空着', () => {
  const w = loadCanvasScript()
  w.EDGES = []
  const free = w.freePorts('v1', 'video.flf')
  assert.deepEqual(free.map((i) => i.name), ['first', 'last'])
})

t('接了首帧之后只剩尾帧——第二次点 (+) 才会去填它', () => {
  const w = loadCanvasScript()
  w.EDGES = [{ from: 'a', to: 'v1', toPort: 'first' }]
  assert.deepEqual(w.freePorts('v1', 'video.flf').map((i) => i.name), ['last'])
})

t('两个口都接满之后没有空口', () => {
  const w = loadCanvasScript()
  w.EDGES = [
    { from: 'a', to: 'v1', toPort: 'first' },
    { from: 'b', to: 'v1', toPort: 'last' },
  ]
  assert.deepEqual(w.freePorts('v1', 'video.flf'), [])
})

t('别的节点的边不算在这个节点头上', () => {
  const w = loadCanvasScript()
  w.EDGES = [{ from: 'a', to: '别人', toPort: 'first' }]
  assert.deepEqual(w.freePorts('v1', 'video.flf').map((i) => i.name), ['first', 'last'])
})

t('无输入口的模式永远没有空口，也就不会挂缺口徽标', () => {
  const w = loadCanvasScript()
  w.EDGES = []
  for (const k of ['image.t2i', 'video.t2v', 'text.write', 'audio.bgm']) {
    assert.deepEqual(w.freePorts('x', k), [], `${k} 不该有空口`)
  }
})

// ── addNode：连出来的边打到哪个口 ───────────────────────────────────────

/**
 * 模拟用户点一次左边的 (+) 再选中某一项：口名**由菜单自己算**，测试不代劳。
 *
 * 代劳过一版，结果是把旧逻辑（菜单恒取全部入口的第 0 个）换回去测试照样绿——
 * 因为真正被测的那段根本没跑到。
 */
function clickPlusLeft(w, targetNode, kind) {
  const items = w.menuItems(targetNode, 'in', [])
  const it = items.find((x) => x.kind === kind)
  assert.ok(it, `菜单里没有「${kind}」这一项`)
  w.addNode(kind, targetNode, 'in', it.ports?.[0]?.into ?? '')   // 跟 openMenu 里的取法一字不差
  return it
}

t('连着点两次左侧 (+)，两条边分别落在首帧和尾帧上', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'v1', kind: 'video.flf', values: {}, x: 0, y: 0 }]
  w.EDGES = []
  const flf = w.NODES[0]

  const first = clickPlusLeft(w, flf, 'image.t2i')
  assert.equal(first.ports[0].into, 'first', '第一次该填首帧')
  const second = clickPlusLeft(w, flf, 'image.t2i')
  assert.equal(second.ports[0].into, 'last', '第二次该填尾帧——恒取第 0 个的话这里还是 first')

  const into = w.EDGES.filter((e) => e.to === 'v1').map((e) => e.toPort).sort()
  assert.deepEqual(into, ['first', 'last'], '两条边没有落到不同的口上')
  assert.equal(new Set(w.EDGES.map((e) => e.from)).size, 2, '两条边的上游应当是两个不同的节点')
})

t('两个口都接满后，左侧菜单空了——不再给出会被后端拒的选项', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'v1', kind: 'video.flf', values: {}, x: 0, y: 0 }]
  w.EDGES = [
    { from: 'a', to: 'v1', toPort: 'first' },
    { from: 'b', to: 'v1', toPort: 'last' },
  ]
  assert.equal(w.menuItems(w.NODES[0], 'in', []).length, 0)
})

t('单入口的模式接满后同理', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'v1', kind: 'video.i2v', values: {}, x: 0, y: 0 }]
  w.EDGES = []
  assert.ok(w.menuItems(w.NODES[0], 'in', []).length > 0, '空着时该有得选')
  w.EDGES = [{ from: 'a', to: 'v1', toPort: 'first' }]
  assert.equal(w.menuItems(w.NODES[0], 'in', []).length, 0, '接满了就不该还有得选')
})

t('菜单只给类型接得上的——图片填不进「视频延长」的视频口', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'v1', kind: 'video.extend', values: {}, x: 0, y: 0 }]
  w.EDGES = []
  const kinds = w.menuItems(w.NODES[0], 'in', []).map((i) => i.kind)
  assert.ok(kinds.every((k) => k.startsWith('video.')), `视频口只能接视频，却给出了 ${kinds.join(',')}`)
  assert.ok(!kinds.includes('image.t2i'))
})

t('空画布上只给没有输入口的模式——第一个节点不能是「等着别人喂」的那种', () => {
  const w = loadCanvasScript()
  const kinds = w.menuItems(null, 'out', []).map((i) => i.kind)
  assert.ok(kinds.includes('image.t2i') && kinds.includes('video.t2v'))
  assert.ok(!kinds.includes('video.flf'), '首尾帧要两张图，不能当链头')
  assert.ok(!kinds.includes('image.i2i'))
})

t('兜底口名取契约里的第一个入口，不是写死的 image', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'v1', kind: 'video.flf', values: {}, x: 0, y: 0 }]
  w.EDGES = []
  // port 传空 —— 走兜底分支
  w.addNode('image.t2i', w.NODES[0], 'in', '')
  assert.equal(w.EDGES[0].toPort, 'first', "兜底成了 'image' 的话后端会报「没有名为 image 的输入口」")
  assert.ok(requiredInputs('video.flf').some((i) => i.name === w.EDGES[0].toPort))
})

t('往后加节点时，边落在新节点自己的第一个入口上', () => {
  const w = loadCanvasScript()
  w.NODES = [{ id: 'a', kind: 'image.t2i', values: {}, x: 0, y: 0 }]
  w.EDGES = []
  w.addNode('video.flf', w.NODES[0], 'out', '')
  const e = w.EDGES[0]
  assert.equal(e.from, 'a')
  assert.equal(e.toPort, 'first')
  // 新节点的尾帧还空着，界面要挂缺口徽标提醒用户
  assert.deepEqual(w.freePorts(e.to, 'video.flf').map((i) => i.name), ['last'])
})

// ── 契约一致性 ──────────────────────────────────────────────────────────

t('前端的入口列表跟 kinds.mjs 是同一份——前端不重实现契约', () => {
  const w = loadCanvasScript()
  for (const k of KIND_IDS) {
    assert.deepEqual(w.inputsOf(k), requiredInputs(k), `${k} 的入口列表对不上`)
  }
})

t('调色板里没有的 kind 返回空数组，不抛', () => {
  const w = loadCanvasScript()
  w.PAL = { kinds: [] }
  // 比长度不比 deepEqual：兜底的 `[]` 是在 vm 那个 realm 里造的，原型跟这边的
  // Array 不是同一个，deepStrictEqual 会因此判不等——那是测试台的事，不是代码的事。
  assert.equal(w.inputsOf('image.t2i').length, 0)
  assert.equal(w.freePorts('x', 'image.t2i').length, 0)
})

console.log(`\n  ${passed} 条通过`)
