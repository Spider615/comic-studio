/**
 * 步骤块与编译器 —— 梦序画布的地基。
 *
 * ── 为什么要这一层 ────────────────────────────────────────────────────
 * ComfyUI 画布门槛高，不是因为界面丑，是因为**画布上的原子单位是技术概念**：
 * CLIPTextEncode / KSampler / VAEDecode 这些名字对写剧本的人没有意义，而且
 * 五种连线类型接错了不报错、只出错图。一条最简单的出图管线要 7 个节点，其中
 * 用户真正关心的只有 1 个，其余 6 个是恒定不变的样板。
 *
 * 所以这一层把原子单位换掉：**一个「块」= 一组已经接好的节点 + 少数几个
 * 暴露参数**。用户在画布上拼的是「出一张图 → 放个角色进去 → 让它动起来」，
 * 不是节点和连线。
 *
 * 块的内部由运营在 /ops 里造好并验证过，用户只能组合、不能破坏——所以
 * **用户拼不坏东西**，这是低门槛的真正来源，不是 UI 上的简化。
 *
 * ── 用户不接线，块自动吸附 ────────────────────────────────────────────
 * 块之间的类型只有几种（图/视频/音频/文字/角色），所以「这两个块能不能接」
 * 是确定的、没有歧义的。界面据此自动连线，接不上的块直接不让放。
 * 从「用户负责接线」变成「用户负责排序」——排序所有人都会，接线不会。
 *
 * ── 编译器做什么 ──────────────────────────────────────────────────────
 * 把块序列拼成一份完整的 ComfyUI API 格式工作流：给每个块的节点重新编号
 * （多块拼在一起 id 会撞）、重写块内所有连线、把跨块的线接上、把用户填的
 * 值写进去。产出可以直接扔给 RunningHub 的 `workflow` 字段。
 */

/**
 * 端口类型。故意保持得很少——类型越少，「能不能接」越没有歧义，自动连线
 * 才成立。这不是 ComfyUI 的类型系统（那个有几十种），是给用户看的那一层。
 */
export const PORT_TYPES = Object.freeze(['IMAGE', 'VIDEO', 'AUDIO', 'TEXT', 'CHARACTER'])

/** 终端节点：只存不输出。中间块带着它无害（多一张中间图可看），不剔除。 */
const TERMINAL_CLASSES = new Set([
  'SaveImage', 'PreviewImage', 'SaveAnimatedWEBP', 'SaveAnimatedPNG',
  'SaveVideo', 'VHS_VideoCombine', 'SaveAudio', 'PreviewAudio',
])

/** 常见节点的输出类型，用来给端口推断一个默认值。推不出就留空让运营填。 */
const OUTPUT_TYPE_HINTS = Object.freeze({
  VAEDecode: 'IMAGE',
  VAEDecodeTiled: 'IMAGE',
  LoadImage: 'IMAGE',
  ImageScale: 'IMAGE',
  ImageUpscaleWithModel: 'IMAGE',
  EmptyLatentImage: 'LATENT',
  CLIPTextEncode: 'CONDITIONING',
})

/** 常见的图片类输入字段名，用来推断入口。 */
const IMAGE_INPUT_FIELDS = new Set(['image', 'images', 'pixels', 'start_image', 'end_image', 'reference_image'])

export class BlockError extends Error {
  constructor(message, hint) { super(message); this.name = 'BlockError'; this.hint = hint ?? '' }
}

/**
 * 从一份工作流里推断候选端口，供运营在 /ops 里挑。
 *
 * 只是**建议**——真正的端口声明由运营确认后存进 manifest.ports。自动推断做
 * 不到全对（class_type 有几百种，第三方节点更是无穷），但能把 90% 的常见
 * 情况先填好，运营只需要确认。
 *
 * @returns {{outputs: Array, inputs: Array}}
 */
export function inferPorts(apiJson) {
  const g = typeof apiJson === 'string' ? JSON.parse(apiJson) : apiJson

  // 被别人引用过的节点 id。没被引用的就是链路末端，是出口候选。
  const referenced = new Set()
  for (const node of Object.values(g)) {
    for (const v of Object.values(node?.inputs ?? {})) {
      if (Array.isArray(v) && v.length) referenced.add(String(v[0]))
    }
  }

  const outputs = []
  for (const [nodeId, node] of Object.entries(g)) {
    if (referenced.has(nodeId)) continue
    // 终端节点本身没有输出，真正的出口是喂给它的那个节点。
    if (TERMINAL_CLASSES.has(node.class_type)) {
      for (const [field, v] of Object.entries(node.inputs ?? {})) {
        if (!Array.isArray(v) || !v.length) continue
        const src = g[String(v[0])]
        outputs.push({
          name: field,
          type: OUTPUT_TYPE_HINTS[src?.class_type] ?? 'IMAGE',
          nodeId: String(v[0]),
          slot: Number(v[1] ?? 0),
          via: node.class_type,
        })
      }
      continue
    }
    outputs.push({
      name: 'out',
      type: OUTPUT_TYPE_HINTS[node.class_type] ?? '',
      nodeId,
      slot: 0,
      via: node.class_type,
    })
  }

  // 入口候选：某个节点的图片类输入，但它现在是个字面量（没接线）——说明
  // 这一格空着等外部喂。典型是 i2i 块里的 LoadImage 被换成外部输入。
  const inputs = []
  for (const [nodeId, node] of Object.entries(g)) {
    for (const [field, v] of Object.entries(node.inputs ?? {})) {
      if (Array.isArray(v)) continue
      if (!IMAGE_INPUT_FIELDS.has(field)) continue
      inputs.push({ name: field, type: 'IMAGE', nodeId, fieldName: field, ofClass: node.class_type })
    }
  }

  return { outputs, inputs }
}

/**
 * 一个块在画布上的实例。
 * @typedef {{block: string, port: string, into: string}} BlockLink
 * @typedef {{
 *   id: string,              // 画布上的实例 id
 *   apiJson: string,         // 这个块的工作流（来自某个 workflow_version）
 *   manifest: object,        // 参数白名单 + ports
 *   values: object,          // 用户填的值，按 manifest 的语义键
 *   from?: BlockLink | BlockLink[]   // 上游连接。多入口的块（首尾帧）给数组
 * }} BlockInstance
 */

/**
 * `from` 收成数组。
 *
 * 单个对象的老形状继续认——不是为了兼容外部调用方（只有 canvas.mjs 一个），
 * 是因为单入口的块占绝大多数，让它们写 `from: {…}` 比 `from: [{…}]` 读起来
 * 更像那么回事。两种形状在这里合流，后面的代码就只需要认一种。
 */
function normalizeFrom(from) {
  if (!from) return []
  return Array.isArray(from) ? from.filter(Boolean) : [from]
}

/**
 * 把块序列编译成一份完整的 ComfyUI API 工作流。
 *
 * ── 为什么要重新编号 ──────────────────────────────────────────────────
 * 每个块的 api_json 里节点 id 是各自独立的（都可能有 "3"、"6"）。拼在一起
 * 必然撞车，撞车的表现是**后一个块把前一个块的节点覆盖掉**，产出一份看起来
 * 合法、跑起来结果莫名其妙的工作流。所以全局重编号，并同步重写所有连线。
 *
 * @param {BlockInstance[]} blocks 按执行顺序排好的块
 * @returns {{workflow: object, map: object, warnings: string[]}}
 */
export function compile(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) throw new BlockError('画布上一个块都没有')

  const out = {}
  const warnings = []
  /** 实例 id → { 原节点 id → 新节点 id }，跨块连线要靠它定位。 */
  const map = {}
  let next = 1

  for (const b of blocks) {
    if (!b?.id) throw new BlockError('块缺少实例 id')
    if (map[b.id]) throw new BlockError(`块实例 id 重复：${b.id}`)

    let g
    try {
      g = typeof b.apiJson === 'string' ? JSON.parse(b.apiJson) : b.apiJson
    } catch {
      throw new BlockError(`块 ${b.id} 的工作流不是合法 JSON`)
    }
    if (!g || typeof g !== 'object' || Array.isArray(g)) throw new BlockError(`块 ${b.id} 的工作流形状不对`)

    // 先分配新 id，再重写——两遍，因为连线可能指向后面才遍历到的节点。
    const local = {}
    for (const nodeId of Object.keys(g)) local[nodeId] = String(next++)
    map[b.id] = local

    for (const [nodeId, node] of Object.entries(g)) {
      const inputs = {}
      for (const [field, v] of Object.entries(node.inputs ?? {})) {
        if (Array.isArray(v) && v.length) {
          const target = local[String(v[0])]
          if (!target) {
            // 指向块外的连线。块应该是自包含的，出现这种情况说明块切错了。
            throw new BlockError(
              `块 ${b.id} 里有一条连线指向不存在的节点 #${v[0]}`,
              '块必须是自包含的：它引用的每个节点都得在这个块里面。',
            )
          }
          inputs[field] = [target, v[1] ?? 0]
        } else {
          inputs[field] = v
        }
      }
      out[local[nodeId]] = { ...node, inputs }
    }

    // 用户填的值。走 manifest 白名单，绕不过去。
    for (const p of b.manifest?.params ?? []) {
      if (!Object.prototype.hasOwnProperty.call(b.values ?? {}, p.key)) continue
      const target = local[String(p.nodeId)]
      if (!target) { warnings.push(`块 ${b.id} 的参数 ${p.key} 指向的节点 #${p.nodeId} 不在这个块里，已跳过`); continue }
      out[target].inputs[p.fieldName] = b.values[p.key]
    }
  }

  // 跨块连线。放在所有块都编号完之后——上游块不一定排在前面（用户可以把
  // 一个块拖到别处），先全部编号再连，顺序就不重要了。
  for (const b of blocks) {
    // 一个块可以有**多个入口**：首尾帧要两张图，各接一个上游。
    // 曾经这里只认一个 from 对象，于是「首尾帧」这个模式在画布上根本拼不出来
    // ——第二条边被丢在上游，end_image 保持工作流里的字面量，出来的是一段
    // 「首帧动一动」的视频，不报错。
    const links = normalizeFrom(b.from)
    const takenPorts = new Set()

    for (const link of links) {
      const { block: fromId, port, into } = link
      const upstream = blocks.find((x) => x.id === fromId)
      if (!upstream) throw new BlockError(`块 ${b.id} 接的上游 ${fromId} 不在画布上`)

      // 两条线接同一个口，后一条会静默盖掉前一条——产出一份看着合法、少了一个
      // 上游的工作流。这种错必须报在编译期，因为运行期它什么症状都没有。
      if (takenPorts.has(into)) {
        throw new BlockError(
          `块 ${b.id} 的输入口「${into}」被接了两次`,
          '一个口只能有一个上游。界面上该在连第二条时就把前一条替换掉，而不是两条都留着。',
        )
      }
      takenPorts.add(into)

      const outPort = (upstream.manifest?.ports?.outputs ?? []).find((p) => p.name === port)
      if (!outPort) throw new BlockError(`上游块 ${fromId} 没有名为「${port}」的输出口`)
      const inPort = (b.manifest?.ports?.inputs ?? []).find((p) => p.name === into)
      if (!inPort) throw new BlockError(`块 ${b.id} 没有名为「${into}」的输入口`)
      if (outPort.type && inPort.type && outPort.type !== inPort.type) {
        throw new BlockError(
          `类型对不上：${fromId}.${port} 是 ${outPort.type}，${b.id}.${into} 要 ${inPort.type}`,
          '界面上不该让这两个块接起来——这条报错说明前端的吸附规则漏了一种情况。',
        )
      }

      const srcNode = map[fromId][String(outPort.nodeId)]
      const dstNode = map[b.id][String(inPort.nodeId)]
      if (!srcNode || !dstNode) throw new BlockError(`连线端点找不到（${fromId}.${port} → ${b.id}.${into}）`)
      out[dstNode].inputs[inPort.fieldName] = [srcNode, Number(outPort.slot ?? 0)]
    }
  }

  return { workflow: out, map, warnings }
}

/**
 * 画布能不能接：给前端判断「这个块能不能拖到那个块后面」。
 *
 * 前端不该自己实现一遍这套规则——两处实现总会漂移，漂移的表现是「界面允许
 * 连，编译时报错」，而那对用户是最难理解的一类错。
 */
export function canConnect(fromManifest, toManifest) {
  const outs = fromManifest?.ports?.outputs ?? []
  const ins = toManifest?.ports?.inputs ?? []
  const pairs = []
  for (const o of outs) {
    for (const i of ins) {
      if (o.type && i.type && o.type !== i.type) continue
      pairs.push({ port: o.name, into: i.name, type: o.type || i.type })
    }
  }
  return pairs
}
