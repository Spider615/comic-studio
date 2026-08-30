/**
 * 开机画面的梦序化 —— **宿主侧**模块（跟同目录的 client.js 不是一回事：
 * 那份是浏览器 bundle，这份只被 index.js import）。
 *
 * ── 为什么这一处不能走插件 ──────────────────────────────────────────────
 * 这块画面是 dsh 前端 bundle 里的 boot overlay（`dist/assets/index-*.js`），
 * 在**插件加载之前**就已经渲染在页面上了——它存在的意义就是盖住"插件还没
 * 起来"的那段时间。所以客户端插件那条路从根上够不着：等我们的 client.js
 * 被 load 进来，这块画面已经快要 dispose 了。剩下的接缝只有一个：往
 * index.html 的 <head> 里塞样式，赶在 bundle 之前落地。
 *
 * 官方给了正式的口子：`webserver/index-inject` 事件收一张结构化行表，
 * `kind: 'style'` 就是"往 head 里加一个 <style>"。index.js 里订阅它。
 * （另一条 `tapIndex()` 是字符串变换的逃生口，标题那处在用；样式有正式行
 * 表达，就不该再走逃生口。）
 *
 * ── 官方那块画面长什么样 ────────────────────────────────────────────────
 *   div[data-dsh-boot]              高 100%、grid 居中
 *     div.card                      flex column，gap 16
 *       div.wordmark                "HARNESS"
 *       div.spinner[data-dsh-boot-spinner]
 *       div.hint                    "Loading plugins…"
 * 失败时 card 的后两个换成一个 .failed 容器（标题 + 每个失败插件一行）：
 *     div.card > [div.wordmark, div.failed > [div.failedTitle, div.failedItem…]]
 *
 * **那个圈不是装饰**：boot 类的 updateProgress() 按"已激活插件数 / 总数"把
 * `--dsh-boot-arc` 从 72deg 推到 288deg，弧长就是真实加载进度，用内联样式设
 * 在 spinner 元素上。所以这里保留这套机制，只换观感——把圈放大、换成柔钴蓝、
 * 圆心嵌进梦序标，并给这个变量注册 @property 让它能补间（官方是跳变的）。
 *
 * ── 选择器为什么这么写（这是本文件唯一的脆弱处）────────────────────────
 * 类名 `._spinner_1ionb_47` 这种带构建哈希，升一次版就变，一个都不能用。
 * 可用的稳定钩子只有两个 data 属性：`[data-dsh-boot]`、`[data-dsh-boot-spinner]`。
 * 字标和提示语没有钩子，只能靠**结构位置**认：
 *   字标 = card 的第一个子元素（正常态、失败态都是它）
 *   提示 = spinner 的下一个兄弟（失败态没有 spinner，自然不匹配，安全）
 *   失败标题 = card 的第二个子元素里、不是 spinner 的那个，的第一个孩子
 *
 * 代价写在这里：**官方一旦调整 boot 的 DOM 顺序，这三处会静默失效**。
 * 失效方向是有讲究的——"藏原文"和"补新文"绑在同一个基础选择器上，要么一起
 * 生效要么一起不生效，不会出现"字被藏了但没补上"的空白。字标那条还额外加了
 * `:not([data-dsh-boot-spinner])`，万一官方把圈挪到第一位，也只是不生效，
 * 不会把圈藏掉换成两个字。升级 rc 版本后刷一次首屏看一眼即可。
 *
 * 失败态只换标题，**每个失败插件那几行原样保留**：那是诊断信息，翻译它没有
 * 收益，盖错了却会让排查瞎掉。
 *
 * ── 特异性 ──────────────────────────────────────────────────────────────
 * 这个 <style> 落在 <head> 开头，官方 CSS 在它后面加载。同特异性时后来者赢，
 * 所以每条规则都靠 `[data-dsh-boot]` 前缀把特异性顶到 (0,2,x)，压过官方的
 * 单类 (0,1,x)。改选择器时别把这个前缀省掉。
 */

/** 开机画面上的三段文字。产品名跟 index.js / client.js 是同一个词，各自持有。 */
const WORDMARK = '梦序'
const HINT = '正在唤醒…'
const FAILED_TITLE = '插件加载失败'

/**
 * 圆心的图形标。与 assets/favicon.svg 同一条路径的内联版——开机画面是首屏里
 * 最早的一帧，不值得为一个 20px 的标再发一次 HTTP 请求（同理见 client.js）。
 * 改形状时三处一起改：assets/、client.js 的 MARK_PATH、这里。
 *
 * `#` 在 data URI 里必须转义成 %23，否则被当成片段标识符，整个 url() 静默失效。
 */
const MARK = "url(\"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='10 11 160 160' fill='none'><path d='M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79' stroke='%235E79D4' stroke-width='22' stroke-linecap='round' stroke-linejoin='round'/></svg>\")"

/** 柔钴蓝。规范 3.2：小于 64px 用纯色，两个主题共用（见 client.js 的 MARK_COLOR）。 */
const BRAND = '#5E79D4'

/**
 * 字距补偿：letter-spacing 会在**最后一个字后面也加一份**，于是墨迹在文本框里
 * 整体偏左半格。把内容右推半格才是视觉居中——伪元素默认 inline，text-indent
 * 不生效，所以下面那条同时设了 display:block。
 */
const TRACKING = '0.2em'
const TRACKING_FIX = '0.1em'

/** 注入 <head> 的样式表。`kind: 'style'` 行要求正文不含 `</style`。 */
export const BOOT_STYLE = `
/* 进度弧的角度。官方是直接 setProperty 跳变的；注册成 <angle> 之后它才能补间，
   下面 spinner 上那条 transition 才有意义。initial-value 跟官方的 var() 兜底
   值一致，注册前后行为不变。 */
@property --dsh-boot-arc {
  syntax: '<angle>';
  inherits: true;
  initial-value: 72deg;
}

@keyframes mengxu-boot-arc { to { transform: rotate(360deg); } }

[data-dsh-boot] > * { gap: 18px; }

/* ── 字标：HARNESS → 梦序 ─────────────────────────────────────────── */
[data-dsh-boot] > * > :first-child:not([data-dsh-boot-spinner]) {
  font-size: 0;
  line-height: 0;
}
[data-dsh-boot] > * > :first-child:not([data-dsh-boot-spinner])::after {
  content: '${WORDMARK}';
  display: block;
  font-size: 17px;
  line-height: 26px;
  font-weight: 600;
  letter-spacing: ${TRACKING};
  text-indent: ${TRACKING_FIX};
}

/* ── 圈：20px 的默认转圈 → 46px 的品牌环，圆心嵌标 ─────────────────── */
[data-dsh-boot] [data-dsh-boot-spinner] {
  --mengxu-ring: 3px;
  width: 46px;
  height: 46px;
  border: var(--mengxu-ring) solid var(--dsw-alias-border-l2, var(--dsh-boot-border));
  /* 外壳不再自转，只有下面那条弧转——否则圆心的标会被一起甩着转。 */
  animation: none;
  transition: --dsh-boot-arc 0.45s ease-out;
}
[data-dsh-boot] [data-dsh-boot-spinner]::before {
  content: '';
  position: absolute;
  inset: 0;
  background: ${MARK} center / 22px 22px no-repeat;
}
[data-dsh-boot] [data-dsh-boot-spinner]::after {
  inset: calc(-1 * var(--mengxu-ring));
  background: conic-gradient(${BRAND} var(--dsh-boot-arc), transparent 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - var(--mengxu-ring)), #000 0);
  mask: radial-gradient(farthest-side, transparent calc(100% - var(--mengxu-ring)), #000 0);
  animation: mengxu-boot-arc 1.5s linear infinite;
}

/* ── 提示语：Loading plugins… → 正在唤醒… ──────────────────────────── */
[data-dsh-boot] [data-dsh-boot-spinner] + * {
  font-size: 0;
  line-height: 0;
}
[data-dsh-boot] [data-dsh-boot-spinner] + *::after {
  content: '${HINT}';
  display: block;
  font-size: 12px;
  line-height: 18px;
  letter-spacing: 0.04em;
}

/* ── 失败态：只换标题，下面每个失败插件那几行是诊断信息，原样留着 ──── */
[data-dsh-boot] > * > :nth-child(2):not([data-dsh-boot-spinner]) > :first-child {
  font-size: 0;
  line-height: 0;
}
[data-dsh-boot] > * > :nth-child(2):not([data-dsh-boot-spinner]) > :first-child::after {
  content: '${FAILED_TITLE}';
  display: block;
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}
`
