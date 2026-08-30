/**
 * 节点类型与模式 —— 画布上到底有几种东西。
 *
 * ── 为什么只有四种节点 ────────────────────────────────────────────────
 * 成熟的创作画布（即梦那类）给出的答案是：**节点 = 产出物类型，不是操作**。
 * 画布上只有「图片」「视频」「文本」「配音」，用户一眼看完，不用学。
 *
 * 而「文生视频 / 首帧 / 首尾帧 / 视频延长」这些变体不是四个节点，是**视频
 * 节点内部的四个 tab**。这是整个设计里最省认知的一处：用户先想"我要一段
 * 视频"，再想"从哪儿开始",而不是在十几种节点里找哪个是自己要的。
 *
 * ── 模式定义端口，运营不用声明 ────────────────────────────────────────
 * 一个模式需要几个输入、什么类型，是**语义决定的**：首尾帧就是要两张图，
 * 视频延长就是要一段视频。所以端口契约写在这里，运营只需要回答一个问题：
 * 「这份工作流里，哪个节点的哪个字段接首帧？」
 *
 * 让运营自由声明端口的做法（本文件出现之前的做法）多了两处能配错的地方：
 * 口的数量和口的类型。而这两处配错的表现都是「画布上这个块接不上别人」，
 * 一个非常难自查的症状。契约固定下来，就只剩一个必答题，配不错。
 *
 * ── 出口为什么不用声明 ────────────────────────────────────────────────
 * 一个图片节点必然产出图片，视频节点必然产出视频。出口类型由节点类型决定，
 * 运营只要指出「哪个节点是产出物」——而这一条 inferPorts() 已经能猜得很准
 * （终端节点不算，喂给 SaveImage 的那个才算）。
 */

/**
 * @typedef {{ name: string, type: string, label: string, optional?: boolean }} PortSpec
 */

export const NODE_TYPES = Object.freeze({
  image: {
    label: '图片',
    icon: '🖼',
    output: 'IMAGE',
    modes: {
      t2i: { label: '文生图', inputs: [], hint: '从一句描述直接出图' },
      i2i: { label: '图生图', inputs: [{ name: 'image', type: 'IMAGE', label: '原图' }], hint: '在一张图的基础上改' },
      ref: {
        label: '参考生图',
        inputs: [{ name: 'ref', type: 'IMAGE', label: '参考图' }],
        hint: '照着参考图的人物/风格出新图——角色一致性走这条',
      },
      inpaint: { label: '局部重绘', inputs: [{ name: 'image', type: 'IMAGE', label: '原图' }], hint: '只改画面的一部分，比如修脸' },
      upscale: { label: '放大', inputs: [{ name: 'image', type: 'IMAGE', label: '原图' }], hint: '出成片分辨率' },
    },
  },
  video: {
    label: '视频',
    icon: '🎬',
    output: 'VIDEO',
    modes: {
      t2v: { label: '文生视频', inputs: [], hint: '从一句描述直接出片' },
      i2v: { label: '首帧', inputs: [{ name: 'first', type: 'IMAGE', label: '首帧' }], hint: '给一张图，让它动起来' },
      flf: {
        label: '首尾帧',
        inputs: [
          { name: 'first', type: 'IMAGE', label: '首帧' },
          { name: 'last', type: 'IMAGE', label: '尾帧' },
        ],
        hint: '给起点和终点，中间自动补——比用文字描述运动准得多',
      },
      extend: { label: '视频延长', inputs: [{ name: 'video', type: 'VIDEO', label: '原视频' }], hint: '接着往下演' },
      edit: { label: '视频编辑', inputs: [{ name: 'video', type: 'VIDEO', label: '原视频' }], hint: '在已有视频上改' },
    },
  },
  text: {
    label: '文本',
    icon: '📝',
    output: 'TEXT',
    modes: {
      write: { label: '写文本', inputs: [], hint: '写剧本、分镜、提示词' },
      rewrite: { label: '改写', inputs: [{ name: 'text', type: 'TEXT', label: '原文' }], hint: '在已有文本上改' },
    },
  },
  audio: {
    label: '配音',
    icon: '🔊',
    output: 'AUDIO',
    modes: {
      tts: { label: '文字转语音', inputs: [{ name: 'text', type: 'TEXT', label: '台词' }], hint: '把台词读出来' },
      bgm: { label: '配乐', inputs: [], hint: '按情绪生成背景音乐' },
    },
  },
})

/** `image.i2i` 这种字符串，是资产库里 workflow.kind 存的值。 */
export const KIND_IDS = Object.freeze(
  Object.entries(NODE_TYPES).flatMap(([t, def]) => Object.keys(def.modes).map((m) => `${t}.${m}`)),
)

export function isKind(kind) { return KIND_IDS.includes(kind) }

/** 拆成 { type, mode, typeDef, modeDef }。不认识的 kind 返回 null。 */
export function splitKind(kind) {
  const [type, mode] = String(kind ?? '').split('.')
  const typeDef = NODE_TYPES[type]
  const modeDef = typeDef?.modes?.[mode]
  return typeDef && modeDef ? { type, mode, typeDef, modeDef } : null
}

/**
 * 这个 kind 要求几个输入口、什么类型。运营端据此出必答题，编译器据此校验。
 * @returns {PortSpec[]}
 */
export function requiredInputs(kind) {
  return splitKind(kind)?.modeDef.inputs ?? []
}

/** 这个 kind 产出什么类型。 */
export function outputType(kind) {
  return splitKind(kind)?.typeDef.output ?? null
}

/** 「视频 · 首尾帧」这种给人看的名字。 */
export function kindLabel(kind) {
  const s = splitKind(kind)
  return s ? `${s.typeDef.label} · ${s.modeDef.label}` : kind
}

/**
 * 画布用：某个 kind 的节点能不能接到另一个后面，能接的话接哪个口。
 *
 * 只看类型，不看具体 workflow——因为端口契约由模式定，同一个模式的不同
 * workflow 端口一定一致。这让前端的吸附判断变成一次纯查表，不用等后端。
 */
export function connectableInto(fromKind, toKind) {
  const out = outputType(fromKind)
  if (!out) return []
  return requiredInputs(toKind).filter((i) => i.type === out).map((i) => ({ into: i.name, type: i.type, label: i.label }))
}

/**
 * 给一个 kind 生成默认的端口声明骨架，运营只需要填 nodeId/fieldName。
 * 类型和口名都是定死的，所以填不错。
 */
export function portSkeleton(kind) {
  const s = splitKind(kind)
  if (!s) return { inputs: [], outputs: [] }
  return {
    inputs: s.modeDef.inputs.map((i) => ({ name: i.name, type: i.type, label: i.label, nodeId: '', fieldName: '' })),
    outputs: [{ name: 'out', type: s.typeDef.output, label: s.typeDef.label, nodeId: '', slot: 0 }],
  }
}
