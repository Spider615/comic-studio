/**
 * 工作流解析与 RunningHub 契约回归。
 *
 * `node gateway/test/workflow.mjs`，或者 `npm run gate:test` 一起跑。
 *
 * RunningHub 那部分用假 fetch，不打真网络：回归不该依赖别人家的服务在不在、
 * 额度够不够。要验的是**我们发出去的请求体形状对不对**——尤其是 seed，
 * 文档明说 API 调用会强制重置它，漏传就复现不了。
 */
import assert from 'node:assert/strict'
import { parseWorkflow, buildManifest, toNodeInfoList, checkPresetFit, WorkflowFormatError } from '../assets/parse.mjs'
import { createRunningHub, RunningHubError, remoteFileName } from '../assets/runninghub.mjs'

let passed = 0
const t = (name, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}
const ta = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`  ok   ${name}`) }
  catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1 }
}

/** 一份最小但真实的 API 格式工作流：文本编码 + 采样 + LoRA + 保存。 */
const WF = JSON.stringify({
  4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'anime.safetensors' } },
  10: { class_type: 'LoraLoader', _meta: { title: '__CHAR_A__' },
        inputs: { lora_name: 'gu_yanshen.safetensors', strength_model: 0.85, strength_clip: 0.85, model: ['4', 0], clip: ['4', 1] } },
  6: { class_type: 'CLIPTextEncode', _meta: { title: '__PROMPT__' }, inputs: { text: '深夜霓虹酒吧', clip: ['10', 1] } },
  7: { class_type: 'CLIPTextEncode', _meta: { title: '__NEGATIVE__' }, inputs: { text: '真人写实, 照片', clip: ['10', 1] } },
  3: { class_type: 'KSampler', _meta: { title: '__SAMPLER__' },
       inputs: { seed: 88213, steps: 24, cfg: 6.5, sampler_name: 'dpmpp_2m', denoise: 1,
                 control_after_generate: 'randomize', model: ['10', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
  9: { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
})

console.log('工作流解析')

// ── 格式校验 ────────────────────────────────────────────────────────────

t('UI 格式被明确指出来，不是含糊的解析失败', () => {
  const ui = JSON.stringify({ nodes: [{ id: 1 }], links: [], groups: [] })
  const e = (() => { try { parseWorkflow(ui) } catch (err) { return err } })()
  assert.ok(e instanceof WorkflowFormatError)
  assert.match(e.message, /UI 格式/)
  assert.match(e.hint, /导出（API）/)
})

t('非 JSON 被拒', () => {
  assert.throws(() => parseWorkflow('{不是 json'), /不是合法的 JSON/)
})

t('顶层是数组被拒', () => {
  assert.throws(() => parseWorkflow('[]'), /顶层不是一个对象/)
})

t('空工作流被拒', () => {
  assert.throws(() => parseWorkflow('{}'), /一个节点都没有/)
})

t('缺 class_type 的节点被拒，并提示可能是 UI 格式', () => {
  const e = (() => { try { parseWorkflow('{"1":{"inputs":{}}}') } catch (err) { return err } })()
  assert.match(e.message, /缺少 class_type/)
  assert.match(e.hint, /UI 格式/)
})

// ── 参数提取 ────────────────────────────────────────────────────────────

t('连线（数组值）不算参数', () => {
  const { params } = parseWorkflow(WF)
  assert.equal(params.find((p) => p.fieldName === 'model'), undefined)
  assert.equal(params.find((p) => p.fieldName === 'clip'), undefined)
  assert.equal(params.find((p) => p.fieldName === 'images'), undefined)
})

t('control_after_generate 被排除——纯前端逻辑，改了没用', () => {
  const { params } = parseWorkflow(WF)
  assert.equal(params.find((p) => p.fieldName === 'control_after_generate'), undefined)
})

t('slot 在一个版本内唯一', () => {
  const { params } = parseWorkflow(WF)
  assert.equal(new Set(params.map((p) => p.slot)).size, params.length)
  assert.ok(params.some((p) => p.slot === '3.seed'))
})

t('类型推断：整数 / 小数 / 字符串分得开', () => {
  const { params } = parseWorkflow(WF)
  const by = (k) => params.find((p) => p.slot === k)
  assert.equal(by('3.steps').type, 'int')
  assert.equal(by('3.cfg').type, 'float')
  assert.equal(by('6.text').type, 'string')
})

t('节点 title 被带出来，运营勾选时看得懂是哪个节点', () => {
  const { params } = parseWorkflow(WF)
  assert.equal(params.find((p) => p.slot === '6.text').nodeTitle, '__PROMPT__')
  assert.equal(params.find((p) => p.slot === '10.strength_model').nodeTitle, '__CHAR_A__')
})

t('常见参数带中文建议名和范围', () => {
  const { params } = parseWorkflow(WF)
  const s = params.find((p) => p.slot === '3.steps')
  assert.equal(s.label, '画面精细度')
  assert.equal(s.min, 10)
  assert.equal(s.max, 50)
})

t('默认只勾用户能理解的：画面描述 + 种子。数值参数一律不勾', () => {
  const { params } = parseWorkflow(WF)
  const on = params.filter((p) => p.exposed)
  assert.deepEqual(on.map((p) => p.label).sort(), ['画面描述', '随机种子'])
  // cfg / steps 是技术上最常调的，但对写剧本的人没有意义——归运营调进预设。
  for (const f of ['cfg', 'steps', 'denoise', 'sampler_name']) {
    assert.ok(params.some((p) => p.fieldName === f && !p.exposed), `${f} 不该默认勾上`)
  }
})

t('正向/负向提示词靠连线分开，且负向默认不勾', () => {
  const { params } = parseWorkflow(WF)
  const texts = params.filter((p) => p.fieldName === 'text')
  assert.equal(texts.length, 2)
  const pos = texts.find((p) => p.nodeId === '6')
  const neg = texts.find((p) => p.nodeId === '7')
  assert.equal(pos.label, '画面描述')
  assert.equal(neg.label, '负向提示词')
  assert.equal(pos.exposed, true)
  assert.equal(neg.exposed, false)
})

t('cfg / denoise 一律是 float，不靠字面量猜——存 8 也不能判成 int', () => {
  const { params } = parseWorkflow(WF)
  // WF 里 denoise = 1、cfg = 6.5；denoise 是整数字面量，仍必须是 float，
  // 否则运营填 0.6 会被 Math.round 成 1，界面上还看不出异常。
  assert.equal(params.find((p) => p.slot === '3.denoise').type, 'float')
  assert.equal(params.find((p) => p.slot === '3.cfg').type, 'float')
  assert.equal(params.find((p) => p.slot === '10.strength_model').type, 'float')
})

t('stats 报节点数和类型清单', () => {
  const { stats } = parseWorkflow(WF)
  assert.equal(stats.nodeCount, 6)
  assert.ok(stats.classTypes.includes('KSampler'))
})

// ── manifest ────────────────────────────────────────────────────────────

t('manifest 只收勾上的，且不存 current——当前值在工作流里，别存三份', () => {
  const { params } = parseWorkflow(WF)
  const m = buildManifest(params)
  assert.equal(m.params.length, params.filter((p) => p.exposed).length)
  assert.equal(m.params[0].current, undefined)
  assert.ok(m.params.every((p) => p.nodeId && p.fieldName && p.label))
})

t('重复 key 被拒', () => {
  assert.throws(
    () => buildManifest([
      { key: 'a', nodeId: '1', fieldName: 'x', exposed: true },
      { key: 'a', nodeId: '2', fieldName: 'y', exposed: true },
    ]),
    /key 重复/,
  )
})

t('缺 nodeId 的参数被拒——nodeInfoList 没它就定位不到', () => {
  assert.throws(() => buildManifest([{ key: 'a', fieldName: 'x', exposed: true }]), /缺 nodeId/)
})

// ── nodeInfoList ────────────────────────────────────────────────────────

t('按 manifest 生成 nodeInfoList，字段名和结构对得上 RunningHub 契约', () => {
  const m = buildManifest(parseWorkflow(WF).params)
  const list = toNodeInfoList(m, { text_positive: '雨夜的街', seed: 42 })
  const text = list.find((x) => x.nodeId === '6')
  assert.deepEqual(Object.keys(text).sort(), ['fieldName', 'fieldValue', 'nodeId'])
  assert.equal(text.fieldName, 'text')
  assert.equal(text.fieldValue, '雨夜的街')
})

t('fieldValue 一律字符串——数字也是', () => {
  const m = manifestOf('seed', 'steps')
  const list = toNodeInfoList(m, { seed: 42, steps: 30 })
  assert.ok(list.every((x) => typeof x.fieldValue === 'string'))
  assert.equal(list.find((x) => x.fieldName === 'seed').fieldValue, '42')
})

t('manifest 是白名单，不在里面的值被忽略', () => {
  const m = manifestOf('text', 'seed')
  const list = toNodeInfoList(m, { 'sampler_name': 'euler', '999.hack': 'x' })
  assert.equal(list.length, 0)
})

/** 显式勾上要测的那几个——clamp 和取整是通用逻辑，不该跟「默认勾什么」耦合。 */
function manifestOf(...fields) {
  const params = parseWorkflow(WF).params
  for (const p of params) p.exposed = fields.includes(p.fieldName)
  return buildManifest(params)
}

t('超出 min/max 会被夹住，运营调不坏', () => {
  const list = toNodeInfoList(manifestOf('steps'), { steps: 9999 })
  assert.equal(list.find((x) => x.fieldName === 'steps').fieldValue, '50')
})

t('int 参数会取整', () => {
  assert.equal(toNodeInfoList(manifestOf('steps'), { 'steps': 24.7 }).find((x) => x.fieldName === 'steps').fieldValue, '25')
})

t('float 参数保留小数——cfg 6.5 不能变成 7', () => {
  assert.equal(toNodeInfoList(manifestOf('cfg'), { 'cfg': 6.5 }).find((x) => x.fieldName === 'cfg').fieldValue, '6.5')
})

t('没给的值不出现在 nodeInfoList 里，工作流里那份保持原样', () => {
  const m = manifestOf('text', 'seed')
  assert.equal(toNodeInfoList(m, {}).length, 0)
})

// ── RunningHub 契约 ─────────────────────────────────────────────────────

console.log('\nRunningHub 客户端')

/** 假 fetch：记下最后一次请求体，按队列回响应。 */
function fakeFetch(queue) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    const next = queue.shift() ?? { code: 0, data: {} }
    return { ok: true, status: 200, text: async () => JSON.stringify(next) }
  }
  fn.calls = calls
  return fn
}

await ta('给了 workflowJson 就只发 workflow，不再发 workflowId', async () => {
  const f = fakeFetch([{ code: 0, data: { taskId: '1', taskStatus: 'QUEUED' } }])
  const rh = createRunningHub({ apiKey: 'k', baseUrl: 'https://www.runninghub.cn', fetchImpl: f })
  await rh.createTask({ workflowJson: WF, workflowId: 'should-be-ignored' })
  const body = f.calls[0].body
  assert.equal(body.workflow, WF)
  assert.equal(body.workflowId, undefined)
  assert.equal(body.apiKey, 'k')
})

await ta('seed 必须显式进 nodeInfoList——API 会强制重置它', async () => {
  const f = fakeFetch([{ code: 0, data: { taskId: '1' } }])
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: f })
  const m = buildManifest(parseWorkflow(WF).params)
  await rh.createTask({ workflowJson: WF, nodeInfoList: toNodeInfoList(m, { seed: 88213 }) })
  const seed = f.calls[0].body.nodeInfoList.find((x) => x.fieldName === 'seed')
  assert.equal(seed.fieldValue, '88213')
})

await ta('code !== 0 当失败，不看 HTTP 200', async () => {
  const f = fakeFetch([{ code: 805, msg: 'workflow not exists' }])
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: f })
  await assert.rejects(
    () => rh.createTask({ workflowId: 'x' }),
    (e) => e instanceof RunningHubError && e.code === 805 && /workflow not exists/.test(e.message),
  )
})

await ta('没配 apiKey 时报得清楚，而不是空指针', async () => {
  const rh = createRunningHub({ apiKey: '', fetchImpl: fakeFetch([]) })
  assert.equal(rh.configured, false)
  await assert.rejects(() => rh.createTask({ workflowId: 'x' }), /没有配 RunningHub 的 apiKey/)
})

await ta('workflowJson 和 workflowId 都不给会被拦在本地', async () => {
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: fakeFetch([]) })
  await assert.rejects(() => rh.createTask({}), /至少要给一个/)
})

await ta('非 JSON 响应给出可读错误', async () => {
  const rh = createRunningHub({
    apiKey: 'k',
    fetchImpl: async () => ({ ok: true, status: 502, text: async () => '<html>bad gateway</html>' }),
  })
  await assert.rejects(() => rh.createTask({ workflowId: 'x' }), /回了非 JSON/)
})

// ── 传图 ────────────────────────────────────────────────────────────────
//
// 分镜图工作流要拿角色定妆图当参考图，而定妆图是我们自己的产物。工作流里的
// LoadImage 吃的是**对方文件系统里的文件名**，所以中间必须有这一次上传。
// 这条路不通，整个短剧画布就不成立。

/** 假 fetch（multipart 版）：上传发的是 FormData，不能像别处那样 JSON.parse。 */
function fakeUploadFetch(next) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, form: init.body, headers: init.headers })
    return { ok: true, status: 200, text: async () => JSON.stringify(next) }
  }
  fn.calls = calls
  return fn
}

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')   // 只要非空即可，不解析内容

await ta('上传发的是 multipart，apiKey/fileType/file 三个字段都在', async () => {
  const f = fakeUploadFetch({ code: 0, data: { fileName: 'api/abc.png', fileType: 'image' } })
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: f })
  await rh.upload(PNG, 'a.png')
  const { url, form, headers } = f.calls[0]
  assert.match(url, /\/task\/openapi\/upload$/)
  assert.ok(form instanceof FormData)
  assert.equal(form.get('apiKey'), 'k')
  assert.equal(form.get('fileType'), 'image')
  assert.ok(form.get('file'), 'file 字段缺失')
  // 手写 content-type 会顶掉 fetch 自己生成的 boundary，multipart 就废了。
  assert.ok(!('content-type' in headers), '不该手写 content-type')
})

await ta('回的 fileName 就是 LoadImage 那一格要填的值', async () => {
  const rh = createRunningHub({
    apiKey: 'k',
    fetchImpl: fakeUploadFetch({ code: 0, data: { fileName: 'api/abc.png', fileType: 'image' } }),
  })
  assert.deepEqual(await rh.upload(PNG, 'a.png'), { fileName: 'api/abc.png', fileType: 'image' })
})

await ta('data 直接回字符串的形态也接得住', async () => {
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: fakeUploadFetch({ code: 0, data: 'api/xyz.png' }) })
  assert.equal((await rh.upload(PNG, 'a.png')).fileName, 'api/xyz.png')
})

await ta('code!==0 是失败，哪怕 HTTP 200', async () => {
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: fakeUploadFetch({ code: 415, msg: '不支持的文件类型' }) })
  await assert.rejects(() => rh.upload(PNG, 'a.bmp'), /上传被拒.*不支持的文件类型/)
})

await ta('拿不到 fileName 时当场报错，不返回半个结果', async () => {
  // 静默返回 undefined 的表现是「工作流跑起来了但 LoadImage 找不到文件」。
  const rh = createRunningHub({ apiKey: 'k', fetchImpl: fakeUploadFetch({ code: 0, data: { ok: true } }) })
  await assert.rejects(() => rh.upload(PNG, 'a.png'), /没拿到 fileName/)
})

await ta('空内容和没配 key 都在发请求之前就拦下来', async () => {
  const f = fakeUploadFetch({ code: 0, data: { fileName: 'x' } })
  await assert.rejects(() => createRunningHub({ apiKey: 'k', fetchImpl: f }).upload(Buffer.alloc(0), 'a.png'), /是空的/)
  await assert.rejects(() => createRunningHub({ apiKey: '', fetchImpl: f }).upload(PNG, 'a.png'), /apiKey/)
  assert.equal(f.calls.length, 0, '不该发出任何请求')
})

await ta('按后缀判 fileType：视频和音频不会被当成图片', async () => {
  for (const [name, want] of [['a.mp4', 'video'], ['a.mov', 'video'], ['a.mp3', 'audio'], ['a.png', 'image'], ['a.jpg', 'image']]) {
    const f = fakeUploadFetch({ code: 0, data: { fileName: 'x', fileType: want } })
    await createRunningHub({ apiKey: 'k', fetchImpl: f }).upload(PNG, name)
    assert.equal(f.calls[0].form.get('fileType'), want, `${name} 判成了别的类型`)
  }
})

/**
 * 内容寻址是 2026-08-30 拿真 key 实测出来的性质（见 runninghub.mjs 的
 * remoteFileName 注释）。钉住它，是因为整个「定妆图缓存」的设计建立在它上面：
 * 它要是哪天变了，缓存键就会失效，而表现是悄悄多传几次——没人会发现，直到
 * 有人去查为什么对方那边堆了一堆重复文件。
 */
await ta('remoteFileName 本地就能算出对方会给的名字', async () => {
  const { createHash } = await import('node:crypto')
  const want = `api/${createHash('sha256').update(PNG).digest('hex')}.png`
  assert.equal(remoteFileName(PNG, 'randomname.png'), want)
  // 文件名不参与，只有字节和后缀参与
  assert.equal(remoteFileName(PNG, 'a.png'), remoteFileName(PNG, '完全不同.png'))
  assert.notEqual(remoteFileName(PNG, 'a.png'), remoteFileName(PNG, 'a.jpg'))
  assert.notEqual(remoteFileName(PNG, 'a.png'), remoteFileName(Buffer.from('别的字节'), 'a.png'))
})

console.log(`\n${passed} 个用例通过`)

// ── 语义键与预设兼容 ────────────────────────────────────────────────────

console.log('\n语义键与预设')

t('slot 是物理槽位，key 是跨版本稳定的语义键——两者分开', () => {
  const { params } = parseWorkflow(WF)
  const seed = params.find((p) => p.slot === '3.seed')
  assert.equal(seed.key, 'seed')
  assert.equal(seed.nodeId, '3')
})

t('同名字段的语义键自动分开：正向 text_positive、负向 text_negative', () => {
  const keys = parseWorkflow(WF).params.filter((p) => p.fieldName === 'text').map((p) => p.key).sort()
  assert.deepEqual(keys, ['text_negative', 'text_positive'])
})

t('语义键在一份工作流里唯一', () => {
  const { params } = parseWorkflow(WF)
  assert.equal(new Set(params.map((p) => p.key)).size, params.length)
})

t('nodeId 变了但 key 没变，预设照样对得上——这是预设能活过版本升级的原因', () => {
  // 模拟运营重新导出：同一条管线，节点 id 全变了。
  const moved = JSON.stringify({
    104: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'anime.safetensors' } },
    110: { class_type: 'LoraLoader', inputs: { lora_name: 'x.safetensors', strength_model: 0.85, strength_clip: 0.85, model: ['104', 0], clip: ['104', 1] } },
    106: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['110', 1] } },
    107: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['110', 1] } },
    103: { class_type: 'KSampler', inputs: { seed: 1, steps: 24, cfg: 6.5, denoise: 1, model: ['110', 0], positive: ['106', 0], negative: ['107', 0], latent_image: ['105', 0] } },
    109: { class_type: 'SaveImage', inputs: { images: ['103', 0] } },
  })
  const preset = { text_positive: '深夜霓虹酒吧', seed: 88213 }
  const m = buildManifest(parseWorkflow(moved).params)
  const list = toNodeInfoList(m, preset)
  // 值落到了新的 nodeId 上，预设本身一个字没改
  assert.equal(list.find((x) => x.fieldName === 'text').nodeId, '106')
  assert.equal(list.find((x) => x.fieldName === 'seed').nodeId, '103')
  assert.equal(list.find((x) => x.fieldName === 'text').fieldValue, '深夜霓虹酒吧')
})

t('checkPresetFit 报出预设里 manifest 不认的键——静默丢弃才是真正的坑', () => {
  const m = buildManifest(parseWorkflow(WF).params)
  const fit = checkPresetFit(m, { text_positive: 'a', 早就删掉的参数: 1 })
  assert.deepEqual(fit.extra, ['早就删掉的参数'])
  assert.equal(fit.ok, false)
})

t('预设给全了 manifest 的键就是 ok', () => {
  const m = buildManifest(parseWorkflow(WF).params)
  const values = Object.fromEntries(m.params.map((p) => [p.key, 'x']))
  assert.equal(checkPresetFit(m, values).ok, true)
})
