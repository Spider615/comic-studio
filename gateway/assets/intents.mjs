/**
 * 语义意图 —— 用户面板上到底有哪几个旋钮。
 *
 * ── 为什么要这一层 ────────────────────────────────────────────────────
 * kinds.mjs 对**端口**做过一件事：口的数量和类型由模式定死，运营只回答「哪个
 * 节点的哪个字段承载它」。结果是端口配不错——错报在声明的那一刻，而不是等
 * 用户在画布上拖了半天才发现接不上。
 *
 * 参数侧一直是反过来的。ops.mjs 里 renderPorts() 和 renderParams() 是相邻的
 * 两个函数，用的却是相反的哲学：
 *
 *   renderPorts()   运营从下拉框里选一个**真实存在**的节点字段，口名和类型由
 *                   portSkeleton(kind) 定死           → 配不错
 *   renderParams()  运营对着全部原子参数的表，自己勾 exposed、自己起 key、
 *                   自己起 label、自己填 min/max      → 处处能错，错了没症状
 *
 * 一份 40 参数的工作流，后者是两百多个自由文本决定，**没有任何一处会因为填错
 * 而报错**。填错的表现是用户拧了旋钮出图不变，或者出图不对但查不出原因。
 *
 * 所以这里把端口那套原样搬到参数上：**意图集合是平台常量**（跟端口骨架一样由
 * kind 推导，运营不能增删、不能改 id、不能改档位 id），运营只剩一件事——把题
 * 连到这份工作流的槽位上。运营从「挑旋钮」变成「做填空题」。
 *
 * ── 为什么不写进 kinds.mjs ────────────────────────────────────────────
 * kinds.mjs 被前端的吸附判断当**纯查表**用：connectableInto() 不加载 manifest，
 * 这是「接错在交互上不存在」的地基。意图词表要带族规则、会随平台演进增删，
 * 跟端口契约的变更节奏完全不同，不该住同一个文件。
 *
 * ── 为什么 cfg / shift / sampler_name 不在这张表里 ────────────────────
 * 因为它们的正确值取决于**模型**，不取决于用户想要什么。同一个字段名在不同族
 * 里是不同的量：cfg 在 SD/SDXL 是提示词贴合度、在 Flux/Hunyuan 必须恒为 1、在
 * Wan+蒸馏 LoRA 必须恒为 1、在 SVD 是 CFG 斜坡的上端点——四种含义。shift 在
 * ModelSamplingSD3 是一个标量（SD3≈3 / Hunyuan≈7 / Wan≈8），在 ModelSamplingFlux
 * 根本没有这个字段（是 base_shift + max_shift + width + height 四个按分辨率插值）。
 * 做成语义键就必须回答「同名不同义时归一到哪一侧」，而这个问题没有答案。
 *
 * 处置是让它**在语义层根本不存在**：只能作为某个档位表里的一个格子出现，绑死
 * 在某一版的某个 nodeId 上。于是没有任何路径能让一份 Wan 的 shift=8.0 被复用到
 * 一份 SD3 工作流上——「同名不同义」在结构上不可表达。
 *
 * ── 进这张表的两条判据 ────────────────────────────────────────────────
 * 一、这个旋钮的正确值取决于模型，还是取决于用户想要什么？取决于模型的下沉进
 *     档位表。这一句能裁决 90% 的争议。
 * 二、能不能用一句用户听得懂的话说清「往右拧会发生什么」，且这句话在所有已接入
 *     的族上都成立？说不清的不许进表——暴露一个用户无法预测方向的旋钮，只会
 *     制造迷信和投诉，最后还是要删。
 */
import { splitKind, portSkeleton, KIND_IDS } from './kinds.mjs'

/**
 * 控件形态。渲染层**没有选择余地**。
 *
 * 今天用户端把所有非提示词参数塞进同一个 74px 裸 input（canvas.html 的 knobs
 * 那一段），manifest 里明明采到的 min/max/step/hint 全被丢掉——就是因为「怎么
 * 渲染」没有写进契约。写进来它就不再是前端的自由发挥。
 */
export const CONTROLS = Object.freeze(['text', 'select', 'slider', 'action', 'hidden', 'mask'])

/**
 * 绑不上时的四选一。前三个是**合法答案**，第四个是未答题。
 *
 *   inherit        值由上游连线决定 → 只读一行「9:16 · 继承自首帧」
 *   model_fixed    这一族里它是常量 → 只读说明文字
 *   not_supported  这份工作流做不到 → 折进「做不了的几件事」，绝不静默丢值
 *   todo           运营还没填       → **阻止发布**
 *
 * 关键在于「绑不上」必须是一个**要被显式回答的选项**，而不是不填。不填和
 * 「这一族没有这个概念」在数据上长得一样，就没法在发布前把前者拦下来。
 */
export const UNBOUND_REASONS = Object.freeze(['inherit', 'model_fixed', 'not_supported', 'todo'])

/**
 * 绑定形态。闭合八个。
 *
 *   text       文本直写，可带 template 前后缀     → N 条 writes
 *   broadcast  一个值 → N 个同语义槽（种子广播）  → N 条 writes
 *   group      这个意图是某个绑定组的一根轴        → 由组整体解算
 *   quantize   用户单位 → 按族规则解算（秒→帧）   → N 条 writes + 一条回显
 *   phrase     档位 → 一段措辞，并进某个 text 意图 → 0 条 writes
 *   fanout     只改提交次数                        → 0 条 writes
 *   fixed      平台承认它存在，本版恒定不可见      → 0 或 N 条 writes
 *   unbound    绑不上，带四选一的 reason           → 0 条
 *
 * 「档位 → 一组值」由 group 承担，而不是给每个意图配一张一维表：耦合量往往
 * 同时随两根轴变（Wan 的 shift 既随画质档也随分辨率档变），两张一维表必然抢
 * 同一个槽位，而先写后写取决于 JSON 的键序——一个手写 JSON 的顺序。组独占一批
 * 槽位、别人一个都不许写，这一条是硬校验。
 */
export const BIND_HOWS = Object.freeze(['text', 'broadcast', 'group', 'quantize', 'phrase', 'fanout', 'fixed', 'unbound'])

/**
 * 意图词表。字段含义：
 *
 *   order     面板固定顺序。用户在工作流之间切换时行序不变——这是「面板不跳」
 *             的全部实现。今天哪 3 个旋钮露出来由工作流 JSON 的节点编号决定。
 *   scope     node / chain（整条链共享，运行开始时冻结）/ board（整块画布共享）
 *   required  发布前必须给出**非 todo** 的答案
 *   tail      只在链路末端出现（中间节点扇出，下游不知道该接哪一个）
 *   options   档位 id 是平台常量；label 可改、id 不许——预设和用户已选的值都按
 *             id 存，改 id 等于让线上所有人的选择落空
 *   hides     它替用户挡掉的 ComfyUI 原子字段。这一列是文档也是校验依据：
 *             发布前要检查这些字段没有被别的途径直接暴露出去。
 *   why       一句话。为什么它该在（或不该在）用户面前。
 */
export const INTENTS = Object.freeze({
  // ── 内容 ──────────────────────────────────────────────────────────────
  style: {
    order: 5, control: 'select', scope: 'board', required: false, label: '画风',
    /**
     * 唯一一个选项**不是平台常量**的意图：画风是运营建的预设，选项就是预设列表。
     * 显式写出来，是因为「select 却没有 options」在别处一律是配置漏填——不标出来
     * 就只能靠人记得这一个是例外，而人记不住。
     */
    optionsFrom: 'presets',
    hides: [],
    why: '一组意图值的具名包（今天的 preset 换了个位置）。按意图 id 存值，所以跨 workflow / 版本 / 模式可解析。',
  },
  prompt: {
    order: 10, control: 'text', scope: 'node', required: true, label: '画面描述',
    labelBy: { video: '这一段要演什么', 'text.write': '写什么', 'audio.bgm': '想要什么样的音乐' },
    hides: ['CLIPTextEncode.text(positive)', 'CLIPTextEncodeSDXL.text_g', 'CLIPTextEncodeSDXL.text_l', 'CogVideoTextEncode.prompt'],
    why: '用户唯一无限维的表达。今天靠中文 label 字符串匹配挑出来，挑不中就退化成「第一个 string 参数」——而 params 是按节点编号排的，CheckpointLoaderSimple(#4) 排在 CLIPTextEncode(#6) 前面，于是整段描述被写进 ckpt_name，界面全程正常。',
  },
  instruction: {
    order: 11, control: 'text', scope: 'node', required: true, label: '改写要求',
    hides: [],
    why: '改写有两段文本：原文从 TEXT 口连线进来，要求由用户写。合成一个 prompt，用户不知道该往里写哪个。',
  },
  lines: {
    order: 12, control: 'text', scope: 'node', required: false, label: '台词',
    hides: ['TTS 节点的 text 字段'],
    why: '正常来源是上游 TEXT 连线；链头直接放配音节点时需要这一格，否则无路可走。有上游连线时这一行自动隐藏。',
  },

  // ── 规格（决定成本，必须留在主面板）──────────────────────────────────
  aspect: {
    order: 20, control: 'select', scope: 'chain', required: true, label: '画幅',
    options: ['9:16', '16:9', '1:1', '4:3', '2.35:1'], default: '9:16',
    hides: ['EmptyLatentImage.width/height', 'EmptySD3LatentImage.width/height', 'ModelSamplingFlux.width/height',
      'WanImageToVideo.width/height', 'CLIPTextEncodeSDXL 的六个美学条件字段'],
    why: '短剧最要紧的选择，今天默认对用户不可见（DEFAULT_EXPOSED 只有 text/seed），勾上也只是两个抢位置的裸数字框。必须一对多：Flux 要同时写 EmptySD3LatentImage 和 ModelSamplingFlux 两处 width/height，只写一处就按错误分辨率插值、构图发飘且零报错。',
  },
  resolution_tier: {
    order: 21, control: 'select', scope: 'chain', required: true, label: '清晰度',
    options: ['preview', 'final', 'hd'],
    optionLabels: { preview: '预览', final: '成片', hd: '高清' }, default: 'final',
    hides: ['视频族的 width/height', 'upscale_by', 'scale_by', 'megapixels', 'ImageUpscaleWithModel 的倍率',
      'UltimateSDUpscale.tile_size/seam_fix_mode/mask_blur', 'VAEDecodeTiled.tile_size'],
    why: '买的是「多快多贵」，是跨异构底模唯一可比的量。scope 必须是 chain：下游 concat + -c copy 是流拷贝不重编码，混档产出的 mp4 同时含两种尺寸的帧、而容器头只声明一种（见 types.ts VIDEO_RESOLUTIONS 的注释）。',
  },
  duration_sec: {
    order: 22, control: 'slider', scope: 'node', required: true, label: '时长',
    range: { min: 2, max: 12, step: 0.5, unit: '秒' }, default: 5,
    hides: ['WanImageToVideo.length', 'EmptyHunyuanLatentVideo.length', 'EmptyLTXVLatentVideo.length',
      'LTXVConditioning.frame_rate', 'SVD_img2vid_Conditioning.video_frames', 'CogVideoSampler.num_frames',
      'VHS_VideoCombine.frame_rate', 'SaveAnimatedWEBP.fps'],
    why: '秒不是任何一个字段，是 length ÷ 训练帧率的商，而 length 有族约束（Wan/Hunyuan 4n+1、LTXV 8n+1、CogVideoX 只有 49/81、SVD 只有 14/25）。给自由帧数框用户填的 60/100 全非法；给自由秒数框就是在假装秒数精确，而剪辑对 ±0.5 秒敏感。所以必须量化并回显实际值。',
  },
  count: {
    order: 23, control: 'select', scope: 'node', required: false, tail: true, label: '出几个',
    options: ['1', '2', '4'], default: '1',
    hides: ['EmptyLatentImage.batch_size', 'WanImageToVideo.batch_size', 'EmptyHunyuanLatentVideo.batch_size'],
    why: '隐藏参数之后必须补的配套：没有便宜的重掷，隐藏参数就等于剥夺控制权。但**绝不映射到 batch_size**——视频族它是「一次出几条视频」，调到 4 直接 OOM，而 parse.mjs 现有的全局建议给的是 max:8。实现是提交 N 次不同种子。只在链尾出现：中间节点出 4 个，下游不知道该接哪一个。',
  },

  // ── 出片档与随机性 ────────────────────────────────────────────────────
  quality: {
    order: 30, control: 'select', scope: 'node', required: true, label: '出片档',
    options: ['draft', 'standard', 'fine'],
    optionLabels: { draft: '草稿', standard: '标准', fine: '精修' }, default: 'standard',
    hides: ['KSampler.steps/cfg/sampler_name/scheduler', 'KSamplerAdvanced.add_noise/start_at_step/end_at_step/return_with_leftover_noise',
      'FluxGuidance.guidance', 'ModelSamplingSD3.shift', 'ModelSamplingFlux.base_shift/max_shift',
      'BasicScheduler.steps', 'KSamplerSelect.sampler_name', 'VideoLinearCFGGuidance.min_cfg', '蒸馏 LoRA 的 strength_model'],
    why: '整个抽象层存在的理由。steps × cfg × sampler_name × scheduler（Flux 再加 guidance 与两个 shift，Wan2.2 再加 boundary 与 LoRA 强度）是不可分割的四到七元组：单独把 steps 降到 8 画面残缺，换 lcm 不同时降 cfg 画面同样崩。文案围绕成本与时间（「草稿 · 约 8 秒」），画质差异作副说明。',
  },
  variation: {
    order: 31, control: 'action', scope: 'node', required: true, label: '换一版',
    hides: ['KSampler.seed', 'RandomNoise.noise_seed', 'FaceDetailer.seed', 'seed_2 之类的重复种子键'],
    why: '种子不是高级参数，是可复现。必须广播到**全部**种子槽——只改一个的表现是「主体变了但脸没变」。且它是唯一永不允许 unset 的意图：RunningHub 文档原话「API 调用会强制重置 seed，若需保留需在 nodeInfoList 中指定」。',
  },

  // ── 在已有东西上改 ────────────────────────────────────────────────────
  change_amount: {
    order: 40, control: 'select', scope: 'node', required: true, label: '改动幅度',
    options: ['subtle', 'medium', 'heavy'],
    optionLabels: { subtle: '微调', medium: '中改', heavy: '重画' }, default: 'medium',
    qualifiers: ['main', 'face'],
    hides: ['KSampler.denoise', 'CogVideoSampler.denoise_strength', 'KSamplerAdvanced.start_at_step 的重绘用法',
      'LatentUpscale.upscale_method', 'UltimateSDUpscale 的 tile_size/seam_fix_mode'],
    why: 'denoise 的实现是截断 sigma 序列，实际步数 ≈ steps × denoise：从 1.0 调到 0.4 不只是改动变小，步数也从 30 掉到 12——用户要「只改一点」，拿到的是「小改且变糊」。所以每一档必须同时改 denoise 与 steps，保持有效步数恒定。',
  },
  compose_strength: {
    order: 41, control: 'select', scope: 'node', required: false, label: '构图跟随',
    options: ['strict', 'reference', 'pose_only'],
    optionLabels: { strict: '构图严格', reference: '构图参考', pose_only: '只借姿势' }, default: 'reference',
    hides: ['ControlNetApplyAdvanced.strength/start_percent/end_percent', 'T2IAdapter 的等价三元组'],
    why: 'strength / start_percent / end_percent 必须一起给：单独暴露 strength 会出现「调到 1.2 反而画面崩」这种不可解释现象。工作流里没有 ControlNet 就是 not_supported，这一行不出现。',
  },
  ref_fidelity: {
    order: 42, control: 'select', scope: 'node', required: true, label: '参考方式',
    options: ['character', 'style', 'composition'],
    optionLabels: { character: '像这个人', style: '像这个画风', composition: '像这个构图' }, default: 'character',
    qualifiers: ['identity', 'compose'],
    hides: ['IPAdapterAdvanced.weight/weight_type/combine_embeds/start_at/end_at/embeds_scaling',
      'LoraLoader.strength_model', 'LoraLoader.strength_clip', 'CLIPVisionEncode.crop'],
    why: '同一个 weight=1.0 在 linear / style transfer / composition 下是三件事。角色是用户意图，强度是模型常量。只绑 strength_model 不绑 strength_clip——后者影响远小于 model 侧，摆出来只会让用户以为有两个强度要调。',
  },
  face_fix: {
    order: 43, control: 'select', scope: 'node', required: false, label: '修脸',
    options: ['off', 'light', 'heavy'],
    optionLabels: { off: '关', light: '轻', heavy: '重' }, default: 'light',
    hides: ['FaceDetailer 除 denoise 外的二十余个字段', '第二段采样器的 steps/cfg/seed', 'UltralyticsDetectorProvider'],
    why: '挂了它的工作流里同时有两个 steps、两个 cfg、两个 seed，而 parse.mjs 现有的去重只做 key 加后缀（steps_2）、不做角色区分，运营极易勾错那一组。',
  },
  paint_area: {
    order: 44, control: 'mask', scope: 'node', required: true, label: '重绘区域',
    hides: ['LoadImageMask.channel', 'VAEEncodeForInpaint.grow_mask_by', 'SetLatentNoiseMask'],
    why: '空间控制不是数值。而上传链路四样一个都没有（无 file input、无拖放、网关无 multipart、runninghub.mjs 无 upload），所以它只能答 todo —— 于是 image.inpaint 在链路补齐前发布不了、调色板里是灰的。显式登记而不是省略，是为了让「这个模式为什么用不了」有一个可查的答案。',
  },

  // ── 视频 ──────────────────────────────────────────────────────────────
  motion: {
    order: 50, control: 'select', scope: 'node', required: false, label: '运动幅度',
    options: ['still', 'mild', 'strong'],
    optionLabels: { still: '几乎不动', mild: '小幅', strong: '大幅' }, default: 'mild',
    hides: ['SVD_img2vid_Conditioning.motion_bucket_id/fps/augmentation_level', 'WanVaceToVideo.strength'],
    why: '同一个意图两种绑定形态的最干净例子：SVD 族落到 motion_bucket_id（group），Wan/Hunyuan 族没有对应字段、只能落成并进提示词的措辞（phrase）。',
  },
  camera: {
    order: 51, control: 'select', scope: 'node', required: false, label: '运镜',
    options: ['none', 'push', 'pull', 'pan', 'orbit', 'handheld'],
    optionLabels: { none: '不动', push: '推进', pull: '拉远', pan: '横移', orbit: '环绕', handheld: '手持' }, default: 'none',
    hides: [],
    why: '恒为 phrase：生态里没有通用的运镜字段。首尾帧上刻意排除——那里的镜头由两张图决定，再给一个下拉就是让用户跟自己打架。本层只做到词汇级，空间控制（运动笔刷 / 多轴 camera control）是明确的边界外。',
  },
  audio_track: {
    order: 52, control: 'hidden', scope: 'node', required: false, label: '出片带声',
    hides: ['generateAudio', 'VHS_VideoCombine.audio'],
    why: '「漫剧要音轨」是恒真的产品决策，不是用户旋钮。登记它是治理：写成一道有明确答案的填空题，好过某天以一个裸 boolean 出现在用户面板上。',
  },

  // ── 文本 / 配音 ───────────────────────────────────────────────────────
  length_hint: {
    order: 60, control: 'select', scope: 'node', required: false, label: '篇幅',
    options: ['short', 'medium', 'long'],
    optionLabels: { short: '短（一段）', medium: '中（一场戏）', long: '长（整集）' }, default: 'medium',
    hides: ['max_tokens', 'max_new_tokens', 'stop 序列'],
    why: '同一个 800 在不同模型下是不同的中文字数。跟时长一样要回显（「大约 300 字」）且不假装精确。',
  },
  tone: {
    order: 61, control: 'select', scope: 'node', required: false, label: '语气',
    options: ['neutral', 'spoken', 'dramatic', 'cold'],
    optionLabels: { neutral: '中性', spoken: '口语', dramatic: '戏剧化', cold: '冷硬' }, default: 'neutral',
    hides: ['system_prompt', 'temperature', 'top_p'],
    why: '恒为 phrase，并进 prompt。它和风格前缀是同一个东西的两种作用域形态。',
  },
  voice: {
    order: 62, control: 'select', scope: 'node', required: true, label: '音色',
    options: ['m_young', 'm_mature', 'f_young', 'f_mature', 'narrator'],
    optionLabels: { m_young: '男声·青年', m_mature: '男声·成熟', f_young: '女声·青年', f_mature: '女声·成熟', narrator: '旁白' },
    default: 'narrator',
    hides: ['voice_id', 'speaker', 'speaker_wav', 'reference_audio'],
    why: '剧本里写「这句是女主说的」要的是稳定身份，不是模型侧的音色名；换一份 TTS 工作流时角色分配不该失效。现有 manifest 完全没有 enum 这一格，音色只能是自由文本框，敲错就是运行时失败。',
  },
  speak_rate: {
    order: 63, control: 'select', scope: 'node', required: false, label: '语速',
    options: ['slow', 'normal', 'fast'],
    optionLabels: { slow: '慢', normal: '正常', fast: '快' }, default: 'normal',
    hides: ['speed', 'length_scale', 'rate'],
    why: '不同 TTS 后端的 1.0 基准不同（倍率 / length_scale 倒数 / 每分钟字数），量纲互不通约，只有档位跨实现稳定。',
  },
  emotion: {
    order: 64, control: 'select', scope: 'node', required: false, label: '情绪',
    options: ['neutral', 'tense', 'warm', 'sad', 'bright', 'suspense'],
    optionLabels: { neutral: '平静', tense: '紧张', warm: '温暖', sad: '悲伤', bright: '明快', suspense: '悬疑' },
    default: 'neutral',
    hides: ['emotion_scale', 'style_id', 'genre', 'tempo'],
    why: '配乐没有画面可参照，情绪是唯一的语义轴；TTS 上它与音色正交。跨 tts / bgm 共用一个 id，为将来「整集统一情绪」留路。',
  },

  // ── 用户永远看不到的（登记在册，才管得住）────────────────────────────
  style_prefix: {
    order: 90, control: 'hidden', scope: 'board', required: false, label: '风格前缀',
    hides: ['无条件前置到出图 prompt 的那一大段风格词'],
    why: '它是 prompt 的 template 前缀，不是独立参数，且**从不进视频节点**（见 ark-adapter.ts：视频段喂的是首尾帧图，风格已经在图里）。它承载可运行性知识，取值直接决定下游风控成功率。',
  },
  negative: {
    order: 91, control: 'hidden', scope: 'node', required: false, label: '负向词',
    hides: ['CLIPTextEncode.text(negative)', 'ConditioningZeroOut'],
    why: '画风的一部分，该由运营固化——parse.mjs 现有的「负向默认不勾」判断是对的，这里只是把它从建议升级成契约。Flux 族没有负向概念，那时必须答 model_fixed。',
  },
})

/** 面板顺序 = 平台常量，跟工作流长什么样无关。 */
export const INTENT_IDS = Object.freeze(Object.keys(INTENTS).sort((a, b) => INTENTS[a].order - INTENTS[b].order))

export function isIntent(id) { return Object.prototype.hasOwnProperty.call(INTENTS, String(id ?? '')) }

/**
 * 模型族。
 *
 * ── 为什么必须有、且不许缺省 ──────────────────────────────────────────
 * 没有族就无法判定 cfg 是否恒为 1、length 步长是 4 还是 8、分辨率步长是 8/16/32、
 * 模型帧率是 16 还是 24。这些规则**由平台持有**——让运营手填是最容易算错、也最
 * 难自查的东西。
 *
 * ── 为什么没有 catch-all ──────────────────────────────────────────────
 * 「其余 → sd15」这一行看着无害，实际是最贵的一个 bug：它保证 unknown 永远不
 * 出现，于是「嗅不出来就只放行最小意图集」这道保险丝永远不熔断。一份 Flux
 * schnell 被判成 sd15，运营按 sd15 的常识配一档 steps=25 / cfg=7 的「精修」，
 * 出一堆糊图，分辨率步长还按 8 给。
 *
 * ── 为什么要看模型文件名 ──────────────────────────────────────────────
 * flux-dev 与 flux-schnell 的 class_type 集合**完全相同**，唯一区别是
 * UNETLoader.unet_name 那个字符串字面量；而两者的合法 steps 差 5 倍、guidance
 * 一个有效一个被完全忽略。Wan 挂没挂蒸馏 LoRA 同理。所以嗅探必须是
 * 「class_type 集合 + 模型文件名正则」的双条件白名单。
 */
export const FAMILY_RULES = Object.freeze({
  sd15: { label: 'SD 1.5', dimStep: 8, cfgLocked: false, stepsMax: 60 },
  sdxl: { label: 'SDXL', dimStep: 8, cfgLocked: false, stepsMax: 60 },
  sd3: { label: 'SD3', dimStep: 16, cfgLocked: false, stepsMax: 60 },
  'flux-dev': { label: 'Flux dev', dimStep: 16, cfgLocked: true, stepsMax: 50 },
  'flux-schnell': { label: 'Flux schnell', dimStep: 16, cfgLocked: true, stepsMax: 8, singleTier: true },
  wan21: { label: 'Wan 2.1', dimStep: 16, cfgLocked: false, stepsMax: 40, fps: 16, frameMod: 4, frameOffset: 1 },
  wan22: { label: 'Wan 2.2', dimStep: 16, cfgLocked: false, stepsMax: 40, fps: 16, frameMod: 4, frameOffset: 1 },
  'wan22-light': { label: 'Wan 2.2 蒸馏', dimStep: 16, cfgLocked: true, stepsMax: 8, fps: 16, frameMod: 4, frameOffset: 1 },
  hunyuan: { label: 'HunyuanVideo', dimStep: 16, cfgLocked: true, stepsMax: 40, fps: 24, frameMod: 4, frameOffset: 1 },
  ltxv: { label: 'LTX-Video', dimStep: 32, cfgLocked: false, stepsMax: 40, fps: 24, frameMod: 8, frameOffset: 1 },
  cogvideox: { label: 'CogVideoX', dimFixed: true, cfgLocked: false, stepsMax: 50, fps: 8, fixedFrames: [49, 81] },
  svd: { label: 'SVD', dimFixed: true, cfgLocked: false, stepsMax: 40, fps: 6, fixedFrames: [14, 25] },
  unknown: { label: '认不出来', dimStep: 8, cfgLocked: false, stepsMax: 60, minimal: true },
})

export const FAMILY_IDS = Object.freeze(Object.keys(FAMILY_RULES))

export function isFamily(f) { return Object.prototype.hasOwnProperty.call(FAMILY_RULES, String(f ?? '')) }

/**
 * 嗅族。返回 { family, evidence, confident }。
 *
 * confident=false 时运营必须在下拉里手动确认——嗅探是**省事，不是权威**。
 * 判错族的代价（整档参数按错误常识配）远大于多点一次下拉。
 */
export function sniffFamily(apiJson) {
  let g
  try {
    g = typeof apiJson === 'string' ? JSON.parse(apiJson) : apiJson
  } catch { g = null }
  if (!g || typeof g !== 'object' || Array.isArray(g)) g = {}

  const classes = new Set()
  const files = []
  for (const node of Object.values(g)) {
    if (node?.class_type) classes.add(node.class_type)
    for (const [field, v] of Object.entries(node?.inputs ?? {})) {
      if (typeof v === 'string' && /\.(safetensors|ckpt|gguf|pt|pth|sft)$/i.test(v)) files.push(`${field}=${v}`)
    }
  }
  const ev = (why) => ({ classTypes: [...classes].sort(), files, why })
  const hit = (family, why) => ({ family, evidence: ev(why), confident: true })
  const ask = (family, why) => ({ family, evidence: ev(why), confident: false })
  const has = (...names) => names.some((n) => classes.has(n))
  const file = (re) => files.some((f) => re.test(f))

  // 视频族先判：判据最专一，误判代价最大（帧数与帧率会全错）。
  if (has('SVD_img2vid_Conditioning')) return hit('svd', 'SVD_img2vid_Conditioning')
  if (has('EmptyLTXVLatentVideo', 'LTXVConditioning', 'LTXVScheduler')) return hit('ltxv', 'LTXV 专用节点')
  if (has('CogVideoSampler', 'DownloadAndLoadCogVideoModel')) return hit('cogvideox', 'CogVideo 包装器')
  if (has('EmptyHunyuanLatentVideo')) return hit('hunyuan', 'EmptyHunyuanLatentVideo')
  if (has('WanImageToVideo', 'WanFirstLastFrameToVideo', 'WanVaceToVideo')) {
    if (file(/lightn|lightx2v|hyper|lcm/i)) return hit('wan22-light', 'Wan 节点 + 蒸馏 LoRA 文件名')
    const twoStage = Object.values(g).filter((n) => n?.class_type === 'KSamplerAdvanced').length >= 2
    return hit(twoStage ? 'wan22' : 'wan21', twoStage ? 'Wan 节点 + 两段 KSamplerAdvanced' : 'Wan 节点，单段采样')
  }
  // 图片族。
  if (has('FluxGuidance') || file(/flux/i)) {
    if (file(/schnell/i)) return hit('flux-schnell', '模型文件名含 schnell')
    if (file(/dev/i)) return hit('flux-dev', '模型文件名含 dev')
    return ask('flux-dev', 'Flux 节点，但文件名分不出 dev / schnell —— 必须手动确认')
  }
  if (has('EmptySD3LatentImage', 'TripleCLIPLoader')) return hit('sd3', 'SD3 专用节点')
  if (has('CLIPTextEncodeSDXL', 'CLIPTextEncodeSDXLRefiner')) return hit('sdxl', 'SDXL 专用文本编码器')
  if (file(/sdxl|xl[-_.]/i)) return hit('sdxl', '模型文件名含 sdxl')
  if (file(/v1-5|sd15|sd[-_]1\.5/i)) return hit('sd15', '模型文件名含 sd15')
  // 没有 catch-all。认不出就是认不出。
  return { family: 'unknown', evidence: ev('没有命中任何一条判据'), confident: false }
}

/**
 * 某个 kind + 某个族该有哪几个意图 —— 按平台顺序返回 id 列表。
 *
 * 跟 connectableInto() 一样是**纯推导**，输入只有三样：产出类型、有没有输入口、
 * 输入口类型跟产出类型是不是同一种。推导而不是手写一张 14 行的表，是因为手写
 * 的表会漂：新增一个模式时忘记加一行，表现是那个模式在画布上没有画幅可选，而
 * 没人会想到去查一张表。
 */
export function intentsFor(kind, family = 'unknown') {
  const s = splitKind(kind)
  if (!s) return []
  const out = s.typeDef.output
  const ins = s.modeDef.inputs
  const ids = new Set(['style', 'quality', 'variation'])            // 与产出物无关 → 全 kind 通用

  if (out !== 'AUDIO') ids.add('prompt')
  if (out === 'IMAGE' || out === 'VIDEO') { ids.add('resolution_tier'); ids.add('aspect'); ids.add('negative') }
  if (ins.some((i) => i.type === out)) ids.add('change_amount')     // 同类型进同类型出 = 在已有东西上改
  if (out === 'IMAGE') { ids.add('count'); ids.add('face_fix'); ids.add('style_prefix') }
  if (out === 'VIDEO') { ids.add('duration_sec'); ids.add('motion'); ids.add('camera'); ids.add('audio_track') }
  if (out === 'TEXT') { ids.add('count'); ids.add('length_hint'); ids.add('tone') }
  if (out === 'AUDIO') ids.add('emotion')

  for (const id of EXTRA[kind] ?? []) ids.add(id)
  for (const id of MUTE[kind] ?? []) ids.delete(id)
  for (const id of FAMILY_MUTE[family] ?? []) ids.delete(id)
  return INTENT_IDS.filter((id) => ids.has(id))
}

/** 推导补不出来的。每多一条都要说清为什么推不出来——例外表是会长胖的东西。 */
const EXTRA = Object.freeze({
  'image.i2i': ['compose_strength'],
  'image.ref': ['ref_fidelity', 'compose_strength'],
  'image.inpaint': ['paint_area', 'compose_strength'],
  'text.rewrite': ['instruction'],
  'audio.tts': ['lines', 'voice', 'speak_rate'],
  // 配乐没有输入口、产出 AUDIO，所以推导既不给它 prompt 也不给它时长，但这两个
  // 恰恰是配乐仅有的两个旋钮。
  'audio.bgm': ['prompt', 'duration_sec'],
})

const MUTE = Object.freeze({
  'image.upscale': ['prompt', 'count', 'aspect', 'negative', 'style_prefix'],  // 放大不是创作
  // 「照着参考图出新图」是全新生成（IPAdapter 条件注入，denoise 恒为 1），不是
  // 在原图上改。推导规则「同类型进同类型出 = 在已有东西上改」在这里误报——参考
  // 图是条件，不是底图。给了 change_amount 就是给一个拧了没用的旋钮。
  'image.ref': ['change_amount'],
  'text.rewrite': ['prompt'],                                                  // 要的是 instruction
  'video.flf': ['camera'],                                                     // 镜头由两张图决定
  'video.extend': ['change_amount'],                                           // 接着往下演，不是在已有视频上改
})

/** 族级静音：这一族里这个概念根本不存在，给了就是给一个拧了没用的旋钮。 */
const FAMILY_MUTE = Object.freeze({
  svd: ['prompt', 'negative', 'style_prefix'],   // 该族无文本条件
  cogvideox: ['aspect'],                          // 尺寸被模型钉死
})

/** 族认不出来时仍然必答的三个。 */
const MINIMAL_REQUIRED = new Set(['prompt', 'variation', 'quality'])

/**
 * 生成填空表骨架 —— 运营看到的那张表。
 *
 * 跟 portSkeleton() 完全同构：题目与顺序由平台给，默认答案是 unbound/todo，
 * required 的题不答完不许发布。运营的自由度是零——他能做的只有「把这道题连到
 * 哪个槽位」，连不上时从四个理由里挑一个。
 */
export function intentSkeleton(kind, family = 'unknown') {
  const rules = FAMILY_RULES[family] ?? FAMILY_RULES.unknown
  const s = splitKind(kind)
  if (!s) throw new Error(`未知的 kind：${kind}`)

  const bind = {}
  for (const id of intentsFor(kind, family)) {
    const def = INTENTS[id]
    bind[id] = {
      how: 'unbound', reason: 'todo',
      control: def.control,
      label: labelFor(id, kind),
      // 认不出族时只强制最小集：prompt + variation + quality。其余可以答
      // not_supported 先发出去——宁可少给几个旋钮，也不要让一个错的族规则生效。
      required: Boolean(def.required) && (!rules.minimal || MINIMAL_REQUIRED.has(id)),
      ...(def.options ? { options: [...def.options], default: def.default } : {}),
      ...(def.optionLabels ? { optionLabels: { ...def.optionLabels } } : {}),
      ...(def.range ? { range: { ...def.range } } : {}),
      ...(def.scope !== 'node' ? { scope: def.scope } : {}),
      ...(def.tail ? { tail: true } : {}),
    }
    // 有输入口的模式，画幅只能继承——画幅由上游那张图决定。这不是建议，是预填好
    // 的答案，运营改不了：首尾帧模式再传一份画幅，两个值对不上时下游直接拒。
    if (id === 'aspect' && s.modeDef.inputs.length) {
      bind[id] = { ...bind[id], reason: 'inherit', from: s.modeDef.inputs[0].name, required: false }
    } else if (id === 'aspect' && rules.dimFixed) {
      bind[id] = { ...bind[id], reason: 'model_fixed', required: false }
    }
    // 画风是**一组意图值的具名包**，它不绑任何槽位，所以永远不是未答题。
    if (id === 'style') {
      const { reason, ...rest } = bind[id]
      bind[id] = { ...rest, how: 'fixed', targets: [], required: false }
    }
  }

  return {
    v: 2, kind, family,
    executor: executorFor(kind),
    ports: portSkeleton(kind),
    groups: [], bind, constants: [],
    seedControl: 'unverified',
  }
}

/** 「这一段要演什么」这类按 kind 变的文案。id 恒定，只有 label 变。 */
export function labelFor(id, kind) {
  const def = INTENTS[id]
  if (!def) return id
  const type = String(kind ?? '').split('.')[0]
  return def.labelBy?.[kind] ?? def.labelBy?.[type] ?? def.label
}

/**
 * 这个 kind 归哪个执行器。调色板按它决定可放置性。
 *
 * 今天「能放」和「能跑」是两套判据，而前端只知道前者：用户在画布上放一个文本
 * 节点、填完字、点生成，canvas.mjs 的 NON_COMFY 把它静默跳过——用户看到的是
 * 一个什么都没发生的节点，没有任何一处告诉他为什么。
 */
export function executorFor(kind) {
  const t = String(kind ?? '').split('.')[0]
  return t === 'text' ? 'llm' : t === 'audio' ? 'tts' : 'comfy'
}

/**
 * 主面板行数上限。
 *
 * 写在这里而不是前端，理由跟端口一样：**它是契约不是建议**。今天前端是
 * knobs.slice(0, 3)，哪 3 个露出来由节点编号决定、跟重要性无关，第 4 个起在
 * 界面上根本不存在——而用户不知道它不存在。
 */
export const MAIN_MAX = 5

/**
 * 面板分区 —— 这张卡片上到底显示哪几行、各在什么位置。
 *
 * 灰行不摆主面板：变体越多灰得越多，用户看到的是一堆用不了的东西，只会觉得是
 * 自己哪里买错了。可解释性靠卡片背面那一行「这张卡做不了的几件事」，而不是把
 * 十个灰控件摊在脸上。
 *
 * @returns {{actions: string[], board: string[], main: string[], drawer: string[], muted: string[]}}
 */
export function panelLayout(kind, family, bind) {
  const out = { actions: [], board: [], main: [], drawer: [], muted: [] }
  for (const id of intentsFor(kind, family)) {
    const def = INTENTS[id]
    const b = bind?.[id]
    if (def.control === 'hidden') continue
    if (def.control === 'action') { out.actions.push(id); continue }
    if (def.scope === 'board') { out.board.push(id); continue }
    if (b?.how === 'unbound' && (b.reason === 'not_supported' || b.reason === 'todo')) { out.muted.push(id); continue }
    if (b?.how === 'unbound' || b?.how === 'fixed') { out.drawer.push(id); continue }   // 只读继承 / 族内固定
    ;(out.main.length < MAIN_MAX ? out.main : out.drawer).push(id)
  }
  return out
}

/**
 * 发布前的必答题体检：哪些 required 的意图还停在 todo。
 *
 * 单独导出而不是塞进 assertBindable()，是因为运营端要在**填的过程中**实时显示
 * 「还差 2 项」——错要在他还看着这张表的时候报，不是等他点发布。
 *
 * @returns {string[]} 还没答的意图 id
 */
export function unansweredIntents(manifest) {
  const bind = manifest?.bind ?? {}
  const out = []
  for (const [id, b] of Object.entries(bind)) {
    if (!b?.required) continue
    if (b.how === 'unbound' && b.reason === 'todo') out.push(id.split('@')[0])
  }
  return out
}

/**
 * 这个 kind 在这一族下，哪些 ComfyUI 原子字段本该被挡掉。
 *
 * 用途是发布前的**反向校验**：manifest 里如果有任何一条 bind 把这些字段当成
 * 用户可填的东西暴露出去，就等于绕过了整个抽象层——而那正是这一层要消灭的事。
 */
export function hiddenAtoms(kind, family = 'unknown') {
  const out = new Set()
  for (const id of intentsFor(kind, family)) {
    for (const a of INTENTS[id].hides ?? []) out.add(a)
  }
  return [...out]
}

/** 全部 kind 的意图快照。运营端/文档/回归共用一份，避免三处各算一遍。 */
export function intentMatrix(family = 'unknown') {
  return Object.fromEntries(KIND_IDS.map((k) => [k, intentsFor(k, family)]))
}
