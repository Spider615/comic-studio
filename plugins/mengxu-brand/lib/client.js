// dsh-mengxu-brand 的浏览器那半：三个品牌插槽 + 标签页标题。
//
// ── 为什么是手写的 lib/client.js，没有 src + esbuild ────────────────────
// 客户端 bundle 的装载协议就是这一个调用：`window.__ModuleLoader__.load({ id,
// factory })`，factory 内部是一段 CJS（所以要自己声明 module/exports 并在
// 结尾 return）。dsh-comic-studio 那种带 React 组件树的插件值得上构建链；
// 这里只有两个 <svg> 和一段文字，一层 jsx() 调用写得完，多一条构建链只是
// 多一个会忘记跑的步骤。id 必须等于 package.json 的 name——宿主按包名把
// 这个文件挂到 /plugins/<id>/client.js。
//
// ── 图形为什么内联 ──────────────────────────────────────────────────────
// assets/mengxu-logo.svg 是母版，但界面里的标不该再发一次 HTTP 请求（侧边栏
// 是首屏元素），所以路径内联在下面。母版换形状时这里要跟着换。
//
// ── 颜色为什么写死 #5E79D4 而不是 currentColor ──────────────────────────
// 官方鲸鱼用 currentColor，在深色主题下会变成白色。梦序的规范里写着「禁止以
// 纯黑作为品牌主色」，且「小于 64px 统一使用纯色 #5E79D4」——这个蓝在浅色和
// 深色两套底上都站得住，所以两个主题都用它，不跟随文字色。
window.__ModuleLoader__.load({
  id: 'dsh-mengxu-brand',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const { jsx } = require('react/jsx-runtime')

    /** 产品名。字标用它，标签页兜底也用它。 */
    const PRODUCT_NAME = '梦序'

    /** 官方写死在 ui-renderer 里的产品名，document.title 里要把它换掉。 */
    const OFFICIAL_TITLE = 'DeepSeek Harness'

    /** 空会话首屏的大标题。官方那句是「探索未至之境」。 */
    const HERO_HEADLINE = '梦序AI'

    /** 主标中心路径（180 画板，线宽 22，圆头圆角）。见设计规范 2. */
    const MARK_PATH = 'M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79'

    /** 柔钴蓝：规范 3.2 的小尺寸单色。 */
    const MARK_COLOR = '#5E79D4'

    /** 图形四周留一倍线宽的安全区，再裁成正方形——与 assets 里两份派生资产同一个取景。 */
    const MARK_VIEW_BOX = '10 11 160 160'

    /**
     * 品牌图形标。宿主传 size（侧边栏 24、首屏 34）和可选的 className
     * （首屏那个类只管 transform-origin 和 hover 动画，不设颜色）。
     */
    function MengxuMark({ size = 24, className, svgRef }) {
      return jsx('svg', {
        ref: svgRef,
        width: size,
        height: size,
        viewBox: MARK_VIEW_BOX,
        fill: 'none',
        className,
        'aria-hidden': 'true',
        children: jsx('path', {
          d: MARK_PATH,
          stroke: MARK_COLOR,
          strokeWidth: 22,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      })
    }

    /**
     * 首屏大标题：把「探索未至之境 + 预览版」换成产品名。
     *
     * ── 为什么是 DOM 而不是插槽或 locale ────────────────────────────────
     * 这两段文字在 `@deepseek-ai/dsh-client-ui-conversation` 的 HeroShell 里
     * 直接写成 `t('hero.headline')` / `t('hero.preview')`，既没有插槽也没有配置。
     * locale 那条路也是堵的：`register()` 对同一个 namespace + 语言重复注册是
     * **抛错**而不是覆盖（`locale namespace "conversation" already has locale "zh"`），
     * 没有覆盖口。剩下的选择只有两个——改 node_modules 里的 bundle（`npm ci`
     * 一次就没了，且升级静默失效），或者从我们自己占的那个插槽出发去改同一行
     * 里的兄弟节点。这里选后者：改动留在本插件内，重装依赖不会把品牌打回原形。
     *
     * ── 锚点 ────────────────────────────────────────────────────────────
     * 首屏那一行的结构是（外层 grid，三列 34px auto auto）：
     *
     *     div.headline
     *     ├─ span.fishHitbox → div（插槽外壳）→ svg   ← 我们的标
     *     ├─ span.headlineText  "探索未至之境"
     *     └─ span.previewBadge  "预览版"
     *
     * 所以从自己的 <svg> 往上 closest 到那个 grid，再改后面两个兄弟。类名是
     * CSS module 的哈希（pXSMma_headline），但哈希里保留了源码里的类名，用
     * 子串匹配比写死整串稳；匹配不到就只警告不动手。
     *
     * 角标不删只 display:none —— 那几个节点归 React 管，摘掉会让它卸载时
     * 找不到子节点而抛错。三列的 grid 少了第三列还留着 10px 列间距，会把
     * 居中的标题往左推 5px，所以同时把列模板改成两列（这个 style 是我们写的，
     * React 不会来动它）。
     */
    function takeOverHeadline(svg) {
      const headline = svg?.closest('[class*="headline"]')
      const kids = headline === null || headline === undefined ? [] : [...headline.children]
      if (kids.length < 3) {
        console.warn('[mengxu-brand] 首屏标题结构变了，标题与角标保持官方原样')
        return undefined
      }
      const [, text, badge] = kids
      const apply = () => {
        if (text.textContent !== HERO_HEADLINE) text.textContent = HERO_HEADLINE
        if (badge.style.display !== 'none') badge.style.display = 'none'
        if (headline.style.gridTemplateColumns !== '34px auto') headline.style.gridTemplateColumns = '34px auto'
      }
      apply()
      // 语言切换等重渲染会把官方文案写回来，观察者负责再改一次。
      // 不会自激：apply 里三个判断在改完之后都不成立。
      const observer = new MutationObserver(apply)
      observer.observe(headline, { childList: true, characterData: true, subtree: true })
      return () => observer.disconnect()
    }

    /** 首屏那个标：图形跟侧边栏同一个，外加接管同一行的标题与角标。 */
    function HeroBrandMark({ size, className }) {
      const ref = React.useRef(null)
      React.useEffect(() => takeOverHeadline(ref.current), [])
      return jsx(MengxuMark, { size, className, svgRef: ref })
    }

    /**
     * 品牌字标。官方那份是一段 deepseek 的 SVG 路径；中文字标没有必要做成
     * 图形——外壳的 .brandName 已经给了 18px/600 和字距，直接用文字，主题
     * 切换和字体回退都不用管。
     */
    function MengxuName() {
      return jsx('span', {
        style: { whiteSpace: 'nowrap' },
        children: PRODUCT_NAME,
      })
    }

    /**
     * 标签页标题。
     *
     * `@deepseek-ai/dsh-client-ui-renderer` 的 DocumentTitle 里写死了
     * `productTitle = 'DeepSeek Harness'`，并在每次选中会话变化时重写
     * `document.title`（有会话时是 `${会话标题} — DeepSeek Harness`）。
     * 那段没有插槽也没有配置，所以只能在它写完之后改回来：监听 <head> 的
     * 变动，见到官方名就换成产品名。
     *
     * 不会自激：换完之后串里已经没有 OFFICIAL_TITLE，回调再进来什么也不做。
     */
    function retitle() {
      const current = document.title
      const next = current.includes(OFFICIAL_TITLE)
        ? current.split(OFFICIAL_TITLE).join(PRODUCT_NAME)
        : current
      if (next !== current) document.title = next
    }

    function documentTitle() {
      retitle()
      // 观察 <head> 而不是 <title> 本身：<title> 元素整个被替换掉时，挂在
      // 旧元素上的观察者会跟着失效。
      const observer = new MutationObserver(retitle)
      observer.observe(document.head, { childList: true, subtree: true, characterData: true })
      return () => observer.disconnect()
    }

    /** 需要插槽注册表。 */
    const inject = ['slots']

    /**
     * 占满官方腾出来的三个品牌槽。
     *
     * 嵌套的 slots.inject 是官方 brand-official 的写法：每个槽都要等它的
     * 声明方（sidebar / conversation）先到场，注册才成立。
     */
    function apply(ctx) {
      ctx.effect(() => documentTitle(), 'mengxu-brand.documentTitle()')

      ctx.slots.inject('sidebar.brand.mark', () =>
        ctx.slots.inject('sidebar.brand.name', () =>
          ctx.slots.inject('conversation.hero.brand.mark', function* () {
            yield ctx.slots.register({ name: 'sidebar.brand.mark' }, MengxuMark)
            yield ctx.slots.register({ name: 'sidebar.brand.name' }, MengxuName)
            yield ctx.slots.register({ name: 'conversation.hero.brand.mark' }, HeroBrandMark)
          })))
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = 'dsh-mengxu-brand'

    return module.exports
  },
})
