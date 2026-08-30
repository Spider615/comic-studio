/**
 * 工作流解析 —— 把一份 ComfyUI 的 API 格式 JSON 拆成「有哪些参数可以调」。
 *
 * 运营端拿它做两件事：上传时校验形状、以及列出候选参数让运营勾选。勾完的
 * 结果存成 manifest，用户端的参数面板就照着 manifest 渲染。
 *
 * ── 为什么只认 API 格式 ───────────────────────────────────────────────
 * ComfyUI 的工作流有两种 JSON。UI 格式是画布的存档，长这样：
 *   { "nodes": [...], "links": [...], "groups": [...] }
 * API 格式是喂给 /prompt 的，长这样：
 *   { "3": { "class_type": "KSampler", "inputs": {...} } }
 *
 * 只有后者能跑。而「导出的时候点错了菜单」是新手最常犯的错，症状是任务提交
 * 上去直接失败、错误信息还看不懂。所以这里专门认一下 UI 格式，当场说清楚
 * 「你导错了，去点 导出（API）」，而不是让它漏到运行时。
 *
 * ── 什么算「可调参数」 ────────────────────────────────────────────────
 * 节点的 inputs 里有两种值：
 *   · 连线   —— `["4", 0]`，表示「这个输入接的是 4 号节点的第 0 个输出」
 *   · 字面量 —— 数字、字符串、布尔
 * 只有字面量能调。连线是图的结构，改它等于改接线，nodeInfoList 也明说
 * 「使用方括号包裹的连线关系」不能改。
 *
 * ── nodeId 为什么可以放心存进 manifest ────────────────────────────────
 * RunningHub 的 nodeInfoList 用数字 nodeId 定位，不认节点 title。nodeId 会
 * 随画布编辑变化——但资产库里的**版本内容是不可变的**，所以在一个版本内
 * nodeId 永远不变。换句话说 manifest 只对它所属的那个版本有效，这正是它
 * 存在 workflow_versions 行上而不是 workflows 行上的原因。
 */

/** 纯前端逻辑，改了没用。文档明确列为不可修改。 */
const FRONTEND_ONLY_FIELDS = new Set(['control_after_generate'])

/**
 * 常见参数的中文名与建议范围。勾选时直接填好，省得运营一个个想怎么叫。
 * 只是**建议**——运营可以改掉，manifest 以他填的为准。
 */
const SUGGESTED = Object.freeze({
  seed: { label: '随机种子', hint: '固定它才能「只改一点点」地重出' },
  noise_seed: { label: '随机种子', hint: '固定它才能「只改一点点」地重出' },
  steps: { label: '画面精细度', min: 10, max: 50, hint: '越高越细，耗时线性上升' },
  cfg: { label: '提示词贴合度', min: 1, max: 15, step: 0.5, hint: '太高会僵硬失真' },
  denoise: { label: '重绘幅度', min: 0, max: 1, step: 0.05, hint: '图生图时用；1 = 完全重画' },
  text: { label: '提示词', hint: '' },
  strength_model: { label: '角色/风格强度', min: 0, max: 1.5, step: 0.05, hint: '太高会僵硬，太低会不像' },
  strength_clip: { label: '强度(CLIP)', min: 0, max: 1.5, step: 0.05, hint: '' },
  strength: { label: '强度', min: 0, max: 2, step: 0.05, hint: '' },
  width: { label: '宽', min: 256, max: 2048, step: 64, hint: '' },
  height: { label: '高', min: 256, max: 2048, step: 64, hint: '' },
  batch_size: { label: '出图张数', min: 1, max: 8, hint: '' },
  lora_name: { label: 'LoRA 文件', hint: '换角色/换画风就是换它' },
  ckpt_name: { label: '底模', hint: '' },
  sampler_name: { label: '采样器', hint: '' },
  scheduler: { label: '调度器', hint: '' },
})

/**
 * 这些字段**永远是小数**，不能靠字面量猜类型。
 *
 * 踩过的坑：一份工作流里 cfg 存的是 `8`、denoise 存的是 `1`，都是整数字面量，
 * 于是被推断成 int，运营填 6.5 会被 Math.round 成 7 —— 小数根本调不了，而且
 * 界面上看不出任何异常。类型该由**字段语义**决定，不由这一份工作流恰好存了
 * 什么值决定。
 */
const ALWAYS_FLOAT = new Set([
  'cfg', 'cfg_scale', 'denoise', 'strength', 'strength_model', 'strength_clip',
  'guidance', 'guidance_scale', 'shift', 'weight', 'start_percent', 'end_percent',
  'min_cfg', 'lora_strength', 'noise_augmentation',
])

/**
 * 默认勾上的。
 *
 * 挑选标准是**「做短剧的人能不能理解」**，不是「技术上常不常调」。
 * 这两个标准会给出完全不同的答案：cfg / denoise / steps 是技术上最常调的
 * 三个，但对一个写剧本的人毫无意义——它们该由运营调进预设里，而不是摆到
 * 用户面前。所以默认只勾提示词和种子：一个是内容，一个躲在「重新生成」
 * 按钮后面，都不需要用户理解数值。
 *
 * 运营当然可以再勾更多——这只是默认值，不是限制。
 */
const DEFAULT_EXPOSED = new Set(['text', 'seed', 'noise_seed'])

/** 端口类型。跟 blocks.mjs 共用一份定义，避免两处漂移。 */
export { PORT_TYPES } from './blocks.mjs'
import { PORT_TYPES } from './blocks.mjs'

export class WorkflowFormatError extends Error {
  constructor(message, hint) {
    super(message)
    this.name = 'WorkflowFormatError'
    this.hint = hint ?? ''
  }
}

/**
 * 解析并校验一份 API 格式工作流。
 * @param {string} raw 原始 JSON 文本（逐字保存的那份）
 * @returns {{nodes: Array, params: Array, stats: object}}
 * @throws {WorkflowFormatError} 形状不对时抛，message 是给运营看的中文
 */
export function parseWorkflow(raw) {
  let doc
  try {
    doc = JSON.parse(raw)
  } catch (error) {
    throw new WorkflowFormatError('不是合法的 JSON', error.message)
  }

  if (Array.isArray(doc) || doc === null || typeof doc !== 'object') {
    throw new WorkflowFormatError('顶层不是一个对象')
  }

  // 最常见的错：导成了 UI 格式。UI 格式有 nodes 数组，API 格式没有。
  if (Array.isArray(doc.nodes) || Array.isArray(doc.links)) {
    throw new WorkflowFormatError(
      '这是 UI 格式的工作流，不能直接跑',
      '在 ComfyUI 里用「工作流 → 导出（API）」重新导一份。UI 格式带画布坐标和连线，是给画布用的；API 格式才是提交给引擎的那份。',
    )
  }

  const entries = Object.entries(doc)
  if (entries.length === 0) throw new WorkflowFormatError('工作流里一个节点都没有')

  const nodes = []
  const params = []

  /**
   * 先反推每个文本编码节点是正向还是负向。
   *
   * 一份工作流里通常有两个 CLIPTextEncode，节点 title 一模一样（都是
   * "CLIP Text Encode (Prompt)"），只看节点本身分不出来。但**连线知道**：
   * 采样器的 positive 输入接的那个就是正向，negative 接的就是负向。
   *
   * 不分出来的后果是运营端出现两行一样的「提示词」，填错了就是把负向词
   * 当正向用——出图全崩，而且看不出哪错了。
   */
  const roleByNode = new Map()
  for (const node of Object.values(doc)) {
    for (const [key, value] of Object.entries(node?.inputs ?? {})) {
      if (!Array.isArray(value) || value.length === 0) continue
      if (key === 'positive' || key === 'negative') roleByNode.set(String(value[0]), key)
    }
  }

  for (const [nodeId, node] of entries) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new WorkflowFormatError(`节点 ${nodeId} 不是一个对象`)
    }
    if (typeof node.class_type !== 'string' || !node.class_type) {
      throw new WorkflowFormatError(
        `节点 ${nodeId} 缺少 class_type`,
        '这通常也意味着导出的是 UI 格式。',
      )
    }
    const inputs = node.inputs
    if (inputs !== undefined && (typeof inputs !== 'object' || inputs === null || Array.isArray(inputs))) {
      throw new WorkflowFormatError(`节点 ${nodeId} 的 inputs 不是一个对象`)
    }

    const title = node._meta?.title ?? node.class_type
    nodes.push({ nodeId, classType: node.class_type, title })

    for (const [fieldName, value] of Object.entries(inputs ?? {})) {
      // 连线：`["4", 0]`。是图的结构，不是参数。
      if (Array.isArray(value)) continue
      if (FRONTEND_ONLY_FIELDS.has(fieldName)) continue
      if (value === null || typeof value === 'object') continue

      const type = typeof value === 'number'
        ? (ALWAYS_FLOAT.has(fieldName) ? 'float' : Number.isInteger(value) ? 'int' : 'float')
        : typeof value === 'boolean' ? 'bool' : 'string'

      const s = { ...(SUGGESTED[fieldName] ?? {}) }
      // 正向/负向提示词分开命名。负向默认不勾——它属于画风的一部分，该由
      // 运营固定在预设里，不该让用户去填「不要什么」。
      const role = fieldName === 'text' ? roleByNode.get(nodeId) : undefined
      if (role === 'positive') s.label = '画面描述'
      if (role === 'negative') s.label = '负向提示词'

      params.push({
        /**
         * 物理槽位：这个参数在**这一版**工作流里的位置。界面拿它当行 id。
         * 版本不可变，所以 slot 在版本内恒定；但换一版就可能变。
         */
        slot: `${nodeId}.${fieldName}`,
        /**
         * 语义键：**跨版本稳定**的名字，预设按它存值。
         *
         * 这是预设能活过版本升级的唯一原因。预设挂在 workflow 上而不是版本上
         * （运营调出「都市漫剧」这一组参数，是为了长期用，不是为了用一次），
         * 而版本一升 nodeId 就可能变——所以预设不能按 nodeId 存。
         *
         * 默认取字段名；同名字段（比如两个 CLIPTextEncode 都叫 text）自动
         * 加后缀区分。运营可以改成更有意义的名字，改完在新版本里沿用同一个
         * key，预设就自动接得上。
         */
        key: fieldName,
        nodeId,
        fieldName,
        classType: node.class_type,
        nodeTitle: title,
        type,
        current: value,
        // 以下是**建议值**，运营可改
        label: s.label ?? fieldName,
        hint: s.hint ?? '',
        min: s.min,
        max: s.max,
        step: s.step,
        exposed: role === 'negative' ? false : DEFAULT_EXPOSED.has(fieldName),
      })
    }
  }

  // 语义键去重。两个 CLIPTextEncode 都叫 text，正负向已经在 label 上分开了，
  // key 也得分开——否则预设里只存得下一个。用角色后缀而不是流水号，读得懂。
  const used = new Map()
  for (const p of params) {
    if (!used.has(p.key)) { used.set(p.key, 1); continue }
    const role = p.label === '画面描述' ? 'positive' : p.label === '负向提示词' ? 'negative' : null
    let candidate = role ? `${p.key}_${role}` : `${p.key}_${used.get(p.key) + 1}`
    while (used.has(candidate)) candidate = `${candidate}_x`
    used.set(p.key, used.get(p.key) + 1)
    used.set(candidate, 1)
    p.key = candidate
  }
  // 第一个同名的也要带后缀，否则 text 和 text_negative 并列，前者看不出是正向。
  for (const p of params) {
    if (p.label === '画面描述' && p.key === 'text') p.key = 'text_positive'
  }

  return {
    nodes,
    params,
    stats: {
      nodeCount: nodes.length,
      paramCount: params.length,
      classTypes: [...new Set(nodes.map((n) => n.classType))].sort(),
    },
  }
}

/**
 * 把运营勾选后的结果收成 manifest。
 *
 * 只留勾上的，并且**丢掉 current** —— manifest 是「暴露哪些旋钮」的声明，
 * 不是「当前值是多少」。当前值在工作流 JSON 里，默认值在预设里，两者都不该
 * 在这里再存一份，否则三处会各自漂移。
 *
 * @param {Array} params parseWorkflow 出来的候选参数，带运营改过的 label/范围/exposed
 */
export function buildManifest(params, ports) {
  const out = []
  const seen = new Set()
  for (const p of params ?? []) {
    if (!p?.exposed) continue
    const key = String(p.key ?? p.fieldName ?? '').trim()
    if (!key) throw new WorkflowFormatError(`参数 ${p.slot ?? '?'} 没有 key`)
    // key 是预设存值用的名字，重复就意味着一个预设里两个参数抢同一个格子。
    if (seen.has(key)) throw new WorkflowFormatError(`参数 key 重复：${key}`)
    seen.add(key)
    if (!p.nodeId || !p.fieldName) throw new WorkflowFormatError(`参数 ${key} 缺 nodeId 或 fieldName`)
    const item = {
      key,
      nodeId: String(p.nodeId),
      fieldName: String(p.fieldName),
      label: String(p.label ?? p.fieldName).trim() || String(p.fieldName),
      type: p.type ?? 'string',
      hint: String(p.hint ?? ''),
    }
    for (const k of ['min', 'max', 'step']) {
      if (p[k] !== undefined && p[k] !== null && p[k] !== '') item[k] = Number(p[k])
    }
    out.push(item)
  }
  return { params: out, ports: buildPorts(ports) }
}

/**
 * 端口声明。画布的吸附规则和编译器都读它，所以在这里就把形状钉死——
 * 一个缺 fieldName 的输入口，表现是编译时连线接不上，而那时候用户已经在
 * 画布上拖了半天了。错要报在声明的那一刻。
 */
function buildPorts(ports) {
  const clean = { inputs: [], outputs: [] }
  for (const side of ['inputs', 'outputs']) {
    const names = new Set()
    for (const p of ports?.[side] ?? []) {
      if (p?.enabled === false) continue
      const name = String(p?.name ?? '').trim()
      if (!name) throw new WorkflowFormatError(`有一个${side === 'inputs' ? '输入' : '输出'}口没起名字`)
      if (names.has(name)) throw new WorkflowFormatError(`${side === 'inputs' ? '输入' : '输出'}口重名：${name}`)
      names.add(name)
      const type = String(p?.type ?? '').trim()
      if (!PORT_TYPES.includes(type)) {
        throw new WorkflowFormatError(`端口「${name}」的类型 ${JSON.stringify(type)} 不认识`, `只能是 ${PORT_TYPES.join(' / ')}`)
      }
      if (!p?.nodeId) throw new WorkflowFormatError(`端口「${name}」没有指定节点`)
      if (side === 'inputs') {
        if (!p?.fieldName) throw new WorkflowFormatError(`输入口「${name}」没有指定字段`)
        clean.inputs.push({ name, type, nodeId: String(p.nodeId), fieldName: String(p.fieldName) })
      } else {
        clean.outputs.push({ name, type, nodeId: String(p.nodeId), slot: Number(p.slot ?? 0) })
      }
    }
  }
  return clean
}

/**
 * 预设跟某一版 manifest 对不对得上。
 *
 * 版本升级后调一次：预设按语义键存值，而新版本的 manifest 可能少了某个键
 * （运营把那个参数取消勾选了，或者换了个 workflow 结构）。少了就得让运营
 * 知道——**默默丢掉一个参数，表现是「同一个预设出的图跟上次不一样」，
 * 而这正是这套东西要消灭的那种不可解释性。**
 *
 * @returns {{missing: string[], extra: string[], ok: boolean}}
 *   missing = manifest 有、预设没给（会用工作流里的原值，通常无害）
 *   extra   = 预设有、manifest 没有（会被静默忽略，这个才是要报警的）
 */
export function checkPresetFit(manifest, values) {
  const keys = new Set((manifest?.params ?? []).map((p) => p.key))
  const given = Object.keys(values ?? {})
  return {
    missing: [...keys].filter((k) => !given.includes(k)),
    extra: given.filter((k) => !keys.has(k)),
    get ok() { return this.extra.length === 0 },
  }
}

/**
 * 按 manifest + 一组值，生成 RunningHub 要的 nodeInfoList。
 *
 * 这是运营端和渲染路径共用的一步——试跑走它，将来 comfy-adapter 也走它，
 * 保证「运营试出来的效果」和「用户跑出来的效果」是同一条路。
 *
 * 值不在 manifest 里的一律忽略：manifest 是白名单，绕过它就等于把没审过的
 * 参数塞进渲染路径。
 */
export function toNodeInfoList(manifest, values) {
  const list = []
  for (const p of manifest?.params ?? []) {
    if (!Object.prototype.hasOwnProperty.call(values ?? {}, p.key)) continue
    const raw = values[p.key]
    if (raw === undefined || raw === null || raw === '') continue
    let v = raw
    if (p.type === 'int') v = Math.round(Number(raw))
    else if (p.type === 'float') v = Number(raw)
    else if (p.type === 'bool') v = Boolean(raw)
    else v = String(raw)
    if ((p.type === 'int' || p.type === 'float') && !Number.isFinite(v)) continue
    if (p.min !== undefined && typeof v === 'number' && v < p.min) v = p.min
    if (p.max !== undefined && typeof v === 'number' && v > p.max) v = p.max
    // RunningHub 的 fieldValue 一律按字符串传，数字也是。
    list.push({ nodeId: p.nodeId, fieldName: p.fieldName, fieldValue: String(v) })
  }
  return list
}
