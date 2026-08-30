# dsh-mengxu-brand

把 dsh 外壳上的 DeepSeek 品牌换成「梦序」。

## 它换掉了什么

| 位置 | 之前 | 之后 |
|---|---|---|
| 侧边栏左上角 / 收起态轨道 | 鲸鱼 | 梦序图形标 |
| 侧边栏字标 | deepseek 字标（SVG 路径） | 「梦序」 |
| 空会话首屏大标题左侧 | 鲸鱼 | 梦序图形标 |
| 空会话首屏大标题 | `探索未至之境` + `预览版` 角标 | `梦序AI`（角标隐藏） |
| 浏览器标签页 | `DeepSeek Harness` | `梦序`（有会话时 `会话标题 — 梦序`） |
| `/favicon.svg` | 鲸鱼 | 梦序图形标（纯色） |
| `/manifest.webmanifest` | `DeepSeek Harness` / `DSH` | `梦序` + 雾蓝底应用图标 |
| 开机画面 | `HARNESS` + 灰圈转 + `Loading plugins…` | `梦序` + 柔钴蓝品牌环（圆心嵌标）+ `正在唤醒…` |

**首屏大标题是唯一一处没有接缝的**：`探索未至之境` 和 `预览版` 在 HeroShell 里
直接写成 `t('hero.headline')` / `t('hero.preview')`，既没有插槽也没有配置；locale
那条路同样堵着——`register()` 对同一个 namespace + 语言重复注册是**抛错**而不是
覆盖（`locale namespace "conversation" already has locale "zh"`）。所以这一处是从
我们自己占的 mark 插槽出发，`closest()` 到同一行的 grid，改掉后面两个兄弟节点
（角标只 display:none 不摘除——那些节点归 React 管），并用 MutationObserver 顶住
重渲染。类名匹配不上就只打一条 warning，不动手。

代价写在这里：**这一处会随官方改版静默失效**（表现是首屏又出现「探索未至之境」，
控制台有 warning）。升级 rc 版本后记得看一眼首屏。

开机画面是第二处需要盯的：接缝本身是正式的（见下），但认元素靠的是 DOM 结构位置
——官方那块画面只留了 `[data-dsh-boot]`、`[data-dsh-boot-spinner]` 两个 data 钩子，
字标和提示语没有钩子，只能按「card 的第一个孩子」「圈的下一个兄弟」去认。官方一旦
调整 boot 的 DOM 顺序，这几处会静默退回英文。失效方向是挑过的：藏原文和补中文绑在
同一个基础选择器上，不会出现「藏了却没补上」的空白；字标那条还加了
`:not([data-dsh-boot-spinner])`，圈被挪到第一位也只是不生效，不会把圈换成两个字。
其余四处都走正式接缝，不受改版影响。

## 接缝

三个界面位置是官方插件 `@deepseek-ai/dsh-client-ui-brand-official` 占的插槽，
它存在的目的就是被替换。`cordis.patch.yml` 关掉它、插入本插件，客户端那半按
同样的三个槽名注册（single 槽同名注册两次是错误，所以必须先关后插）。

标签页标题、favicon、manifest 走宿主层的 `webServer`：`tapIndex()` 改
index.html 的 `<title>`，精确路由先于 frontend-static 的兜底位命中，接管
`/favicon.svg` 与 `/manifest.webmanifest`。页面跑起来后 `ui-renderer` 还会按
会话标题重写一次 `document.title`（那里的产品名是写死的），由 `lib/client.js`
的 MutationObserver 兜住。

开机画面走同一个 `webServer` 的另一条正式口子：`webserver/index-inject` 事件收一张
结构化行表，本插件 push 一行 `kind: 'style'`，渲染成 `<head>` 开头的 `<style>`。
必须走 index.html 是因为**那块画面在插件加载之前就渲染了**——它存在的意义就是盖住
「插件还没起来」的那段时间，客户端插件那半从根上够不着它。

一个容易踩的点：注入的 `<style>` 落在 `<head>` 开头，官方 CSS 在它后面加载，同特异性
时后来者赢。所以每条规则都靠 `[data-dsh-boot]` 前缀把特异性顶到 (0,2,x) 去压过官方的
单类 (0,1,x)。改选择器时别把这个前缀省掉。

还有一处别改坏：**那个圈不是装饰**。boot 类按「已激活插件数 / 总数」把 `--dsh-boot-arc`
从 72deg 推到 288deg，弧长就是真实加载进度。这里保留了这套机制，只把变量注册成
`@property` 的 `<angle>`，让它从跳变变成补间。

node_modules 一个字节都没改。

## 资产

`assets/` 里三份 SVG，都来自 `docs/superpowers/specs/2026-08-22-mengxu-logo-design.md`：

- `mengxu-logo.svg` —— 渐变主标母版（180 画板，透明底）
- `favicon.svg` —— 纯色 `#5E79D4` 派生版，留一倍线宽安全区裁成正方形（规范 3.2：小于 64px 用纯色）
- `app-icon.svg` —— 珍珠雾蓝 `#EDF3FF` 底 + 渐变，PWA 图标（≥64px，可以用渐变）

界面里的图形标为了不多发一次请求，把同一条路径内联在 `lib/client.js`（界面）和
`lib/boot-screen.js`（开机画面的 data URI）——改形状时这三处一起改。

## 安装

```sh
dsh plugin --profile web add link:/Users/jerry/Desktop/product/comic-studio/plugins/mengxu-brand
```

`dsh plugin` 会把它写进 profile 的依赖并追加到 `dsh.profile.bundles`。
验证：`npx dsh --profile web --dump-config | grep -A1 'mengxu-brand\|ui-brand-official'`。
