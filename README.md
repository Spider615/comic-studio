# 短剧梦工厂

一句话立项，量产 AI 短剧的本机平台：定下剧名 / 主线 / 角色班底 → 按集顺序写剧本（每集接着上一集）→ 逐镜出图、出片、配乐 → 交付剪映草稿或成片 MP4。立项之后可以「一键成片」，把后面整条流程交给它顺序跑完，中途随时暂停 / 继续 / 停止。入口是 dsh web UI 右上角的「短剧工场」。

底座是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（CLI 名 `dsh`）—— DeepSeek 官方于 2026-08-13 开源的 agent 运行框架（MIT），架构上「一切皆插件」，底层是 [Cordis](https://github.com/cordiverse/cordis)。本目录 = 版本锁 + 启动脚本 + 一组自研插件。

> ⚠️ 官方标注为 **developer preview**，README 原文明确写着「THERE WILL BE COMPATIBILITY-BREAKING CHANGES」。本目录锁死了具体 rc 版本，避免升级把配置跑挂。

## 环境要求

| 项 | 值 |
|---|---|
| Node | `^22.19 \|\| >=24`（官方 `AGENTS.md` 声明）——本机默认的 v18 **跑不了** |
| 本项目使用 | v22.23.1（见 `.nvmrc`，nvm 已装） |
| 锁定版本 | `@deepseek-ai/dsh@0.1.0-rc.7` |

## 启动

```sh
cd /Users/jerry/Desktop/product/comic-studio
nvm use          # 读 .nvmrc → 22.23.1，这步不能省
npm run web      # 等价于 dsh web
```

Web UI: http://127.0.0.1:3080

换端口：`npx dsh web --port 8080`（`--port` 是 web app 自己的参数，要放在 `web` 之后）。

## 首次使用三步

1. **填 API key** — Settings → Models → DeepSeek 卡片，粘贴 [platform.deepseek.com](https://platform.deepseek.com/) 的 key，保存。改完立即生效，不用重启。
2. **选工作区** — 点 Choose workspace，加一个项目目录。没选工作区之前对话框是禁用的。
3. **发任务** — 例如「Summarize this repository and identify its main packages.」

### 密钥存在哪

写入 `$DSH_HOME/.credentials.yaml`（本机 `$DSH_HOME` = `~/.dsh`），settings 里只留一个凭据引用。UI 是**只写**的：保存后页面只拿得到脱敏描述符，拿不到明文。

## 其他入口模式

```sh
npx dsh --profile headless "run the tests"   # 跑单个任务，打印结果后退出（需 DEEPSEEK_API_KEY 环境变量）
npx dsh --profile web --dump-config          # 打印合成后的插件树，不启动
npx dsh plugin --profile web add <package>   # 给 profile 装插件（转发给 pnpm）
npx dsh --help                               # launcher 自己的帮助
npx dsh web --help                           # web app 的帮助（跟上面不是一套）
```

## 目录说明

- 本目录 = 版本锁 + 启动脚本，`$DSH_HOME`（`~/.dsh`）才是运行时状态所在：
  - `~/.dsh/profiles/web/` — web profile，首次启动自动从模板生成（bundles: `dsh-base` + `dsh-web-app`）
  - `~/.dsh/storages/` — 会话与工作区状态
  - `~/.dsh/.credentials.yaml` — 密钥（填了才会出现）
- `dsh` 把**调用时所在目录**当默认工作区根目录。

## 二开

**不要 fork 改源码。** 官方架构文档原话：

> There is no privileged core to patch: you extend dsh by mounting a plugin beside the others, and registrations are effects that unwind when their plugin unloads.

模型适配器、工具注册表、会话日志、agent loop 本身全是插件，都能从配置替换。加上仓库 `AGENTS.md` 声明的预发布策略（"rename or repackage freely and update every reference together"），fork 出去 rebase 会非常痛。**正确做法是在旁边挂插件。**

### 插件清单

| 插件 | 说明 |
|---|---|
| `plugins/hello/` | 最小样例（JS），注册一个 `greet` 工具，用来验证链路 |
| `plugins/jcaigc/` | **剪映路线**（TS）：接简创AIGC 草稿 API，7 个工具。可人工精修，但要 Windows 渲染机且全局串行。见 [README](plugins/jcaigc/README.md) |
| `plugins/comic-studio/` | **短剧工场**（TS + 客户端 UI）：项目=一部剧、剧集=第 N 集的两级工作台，写剧本 / 出图 / 出片 / 拼成片，含「一键成片」编排器 |
| `plugins/comic-ffmpeg/` | **ffmpeg 路线**（TS）：本地渲染，4 个工具。Linux 可跑、可并行、无外部计费。见 [README](plugins/comic-ffmpeg/README.md) |

两条出片路径并存，agent 按需选：全自动批量出片走 `video_*`，需要人工精修走 `draft_*`。

### 已验证的开发链路

以 `plugins/hello/` 为例，三个文件构成一个 **bundle**：

```
plugins/hello/
├── package.json       # 声明 dsh.bundle.patch
├── cordis.patch.yml   # 被 profile 列入时应用的配置层
└── index.js           # 插件本体，导出 name / inject / apply
```

装进 profile：

```sh
nvm use
npx dsh plugin --profile web add -w "link:$PWD/plugins/hello"
```

> `-w` 不能省 —— profile 目录带 `pnpm-workspace.yaml`，是个 workspace root，不加 `-w` 会报 `ERR_PNPM_ADDING_TO_ROOT`。官方文档没提这点。

`dsh plugin add` 会自动把包名追加到 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles`，无需手改。

验证 / 重启：

```sh
npx dsh --profile web --dump-config | tail -5   # 确认补丁行进了合成树（不启动）
npx dsh web                                      # 启动时应打印 [hello-plugin] plugin loaded!
```

### 注意：官方插件教程假设你有源码 checkout

`docs/user/develop/basic/index.md` 用的是 `pnpm dsh web --patch ./scratch-plugin/cordis.yml` 直接加载 `.ts`，前提是 run-from-source。**本目录是 npm 安装版**，所以走 `publish.md` 的 bundle 路径 + 纯 ESM `.js`（已实测可行）。要写 TypeScript 就自己编译到 `.js` 再指 `main`。

两种挂载方式的取舍：

| 方式 | 命令 | 适用 |
|---|---|---|
| `--patch` 覆盖层 | `dsh web --patch ./x.yml`，行内写模块**绝对路径** | 快速迭代、临时试验 |
| bundle 安装 | `dsh plugin add` | 要长期启用、要分发给别人 |

### 插件长什么样

```js
export const name = 'my-plugin'
export const inject = ['tools']        // Cordis 等这些服务就绪后才加载

export function apply(ctx) {
  ctx.tools.register(/* ... */)         // 注册即 effect，插件卸载自动回收
  ctx.on('tools/pre-execute', (exec, next) => next())  // 拦截点
  ctx.effect(() => { /* ... */; return () => {/* 卸载时跑 */} })
}
```

### 改什么 → 挂哪个扩展点

官方 `docs/cookbook/extension-cookbook.md` 有完整的「feature → mechanism」映射表，且声称 **"No row modifies the loop"**。常用几行：

| 你想做的事 | 机制 |
|---|---|
| 加工具 | `ctx.tools.register()` |
| 权限门 / 拦截工具调用 | `tools/pre-execute` waterfall，返回 `{kind:'deny'}` 或 `ask` |
| 工具超时 / 重试 / 埋点 | `tools/execute` 包裹分发 |
| 审计最终结果 | `tools/result`（只观察）；要改结果才用 `tools/post-execute` |
| 改系统提示词 | `ctx.systemPrompt.section()`，支持排序和作用域覆盖 |
| 控制模型每步看到什么 | `agent/pre-step`（可重写或拒绝） |
| 接自己的模型 / 网关 | LLM 适配器，见 `docs/cookbook/adding-an-llm-adapter.md` |
| 上下文压缩策略 | `ctx.compaction` seam |
| Web UI 加业务卡片 | `ConversationNodeDefinition`，见 `docs/cookbook/adding-a-conversation-node.md` |
| 接外部协议 / 自动化客户端 | protocol driver 适配到 `ctx.agents`，参考 `packages/acp/acp` |

### 三角色能力接缝（seam）

要加的是**可替换的能力**（而非单个工具）时，官方要求拆三个角色，缺一不成 seam：

- **Service Definition** — 接口定义（如 `dsh-shell`）
- **Service Provider** — 实现（如 `dsh-bash-local`）
- **Consumer** — 暴露给模型的工具（如 `dsh-tool-bash`）

Provider 和 Consumer **互不依赖**，都只依赖 Definition，所以换 provider 只改 `cordis.yml` 一行。详见 `docs/user/develop/practice/index.md`。

## 参考

- 官方仓库：https://github.com/deepseek-ai/deepseek-harness
- Web UI 指南：`docs/user/guide/index.md`
- 模型/供应商配置：`docs/user/guide/providers.md`（含自定义 OpenAI 兼容端点、vision 模型的 `input` 字段）
- 架构总览：`docs/architecture.md`（profiles/bundles、事件域、turn flow、会话日志、capability seams）
- 二开索引：`docs/cookbook/extension-cookbook.md`
- 插件入门：`docs/user/develop/basic/`（index → tool → config → publish 四篇）
