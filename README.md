# 梦序

一句话立项，量产 AI 短剧的本机平台：定下剧名 / 主线 / 角色班底 → 按集顺序写剧本（每集接着上一集）→ 逐镜出图、出片、配乐 → 交付剪映草稿或成片 MP4。立项之后可以「一键成片」，把后面整条流程交给它顺序跑完，中途随时暂停 / 继续 / 停止。入口是 dsh web UI 右上角的「短剧工场」。

底座是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（CLI 名 `dsh`）—— DeepSeek 官方于 2026-08-13 开源的 agent 运行框架（MIT），架构上「一切皆插件」，底层是 [Cordis](https://github.com/cordiverse/cordis)。本目录 = 版本锁 + 启动脚本 + 一组自研插件。

> ⚠️ 官方标注为 **developer preview**，README 原文明确写着「THERE WILL BE COMPATIBILITY-BREAKING CHANGES」。本目录锁死了具体 rc 版本，避免升级把配置跑挂。

## 环境要求

| 项 | 值 |
|---|---|
| Node | `^22.19 \|\| >=24`（官方 `AGENTS.md` 声明）——本机默认的 v18 **跑不了** |
| 本项目使用 | v22.23.1（见 `.nvmrc`，nvm 已装） |
| 锁定版本 | `@deepseek-ai/dsh@0.1.1-rc.2` |

> `0.1.1-rc.2` 的 `dsh-attachment-local` 把 **`sharp` 作为硬依赖**（不是 optional），
> 加载不了会直接 boot 失败。npm 在 npmmirror 上有时只装到 `@img/sharp-libvips-darwin-arm64`
> 而漏掉绑定包，遇到 "Could not load the sharp module" 时补一句：
>
> ```sh
> npm i --include=optional --os=darwin --cpu=arm64 @img/sharp-darwin-arm64
> ```

## 启动

```sh
cd /Users/jerry/Desktop/product/comic-studio
nvm use          # 读 .nvmrc → 22.23.1，这步不能省
npm run web      # 等价于 dsh web
```

Web UI: http://127.0.0.1:3080

换端口：`npx dsh web --port 8080`（`--port` 是 web app 自己的参数，要放在 `web` 之后）。

## 首次使用两步

1. **填 API key** — Settings → Models → DeepSeek 卡片，粘贴 [platform.deepseek.com](https://platform.deepseek.com/) 的 key，保存。改完立即生效，不用重启。
2. **直接说话** — 例如「帮我开一部都市悬疑短剧」。

> 不用再选工作区了：`plugins/comic-studio/src/chat-workspace.ts` 会在启动时把
> `$DSH_HOME/comic-studio/workspace/` 备好并登记成工作区。原版 dsh 在没选工作区
> 时输入框是只读的（placeholder 就是 "Choose a workspace to start"），而且这不只是
> 前端的事——官方注释写着「the Host refuses a prompt it cannot route」，所以只能
> 替用户把工作区准备好，藏按钮没用。

### 密钥存在哪

写入 `$DSH_HOME/.credentials.yaml`（本机 `$DSH_HOME` = `~/.dsh`），settings 里只留一个凭据引用。UI 是**只写**的：保存后页面只拿得到脱敏描述符，拿不到明文。

## 对话模式的能力边界

这台机器是给别人用的，所以对话模式**不能**变成一条探索本机文件系统的通道。原版 dsh web 的默认组合恰恰是可以的，因此本目录做了一层收口。

### 前提：dsh web 没有认证

`packages/client/connection/src/index.ts` 原文：

> `trustedHosts` is a DNS-rebinding fence, **explicitly not authentication**, so the whole configuration plane stays loopback-same-origin **until a real authentication layer exists**.

Host fence 只防 DNS rebinding。**能连上端口的人就能直接打 `/api` 建会话、发提示词、指定 preset。** 所以在前端藏按钮、隐藏入口，一点安全意义都没有 —— 边界必须落在服务端组合上。

### 两条反直觉的事实

**① 官方沙箱只管写，不管读。** `packages/fs/fs-sandbox/src/index.ts`：

> Reads pass through untouched: **every mode permits reading.**

`DSH_PERMISSION_MODE=read-only` 挡的是修改，不是读取。所以 `read_file` / `grep` / `bash` 这类**收路径**的通用工具，只要给出去一个，就等于交出整台机器的读权限。没有「只给一点点」的档位。

**② agent preset 锁不住能力。** web 这层把所有模型可见工具都挪进了 preset，看起来「换个只带无害工具的 preset」就行。实测不行 —— `apps/cli` 的 `composeProfile` 在**所有补丁之后**无条件覆写 roots：

```js
if (rows.has("agent-presets")) composedOverlays.push({
  id: "agent-presets",
  config: { ...rows.get("agent-presets")?.config ?? {},
            roots: [{ path: SHIPPED_PRESET_ROOT, trust: "system" }] }
});
```

自己的 preset 根加不进、官方的 `standard`（带全套 shell + 文件工具）删不掉，而 `presetId` 是建会话请求里的参数。

### 于是本部署这么做

| 做法 | 在哪 |
|---|---|
| **整个关掉 preset 名册**（没有名册就没有东西可选，任何会话都拿不到 shell 和文件工具） | `deploy/profile.cordis.patch.yml` §1 |
| 能力在宿主层重建：persona、`ask_user_question`、上下文压缩 | 同上 §2–4 |
| **全局工具白名单**（不依赖任何 preset，名单外一律拒绝执行） | `plugins/chat-lockdown/` |
| 手脚接在**工场**上：19 个 `studio_*` 工具，全部按 id 寻址、不收路径 | `plugins/comic-studio/src/studio-tools.ts` |
| 工作区选择器钉死在 `native` 后端（`browse` 后端有 `list(path)`，是远程列目录） | §7 |
| 关掉 `@` 文件引用（它会给浏览器一份宿主文件名索引） | §8 |
| 不让本机路径写进 system prompt | §5 + `chat-lockdown` 的 `suppressRuntimeContext()` |

装配置：

```sh
cp deploy/profile.cordis.patch.yml "$HOME/.dsh/profiles/web/cordis.patch.yml"
```

### 加了新工具怎么办

`chat-lockdown` 是**白名单**，默认拒绝。往 `studio-tools.ts` 加了工具，必须同步加进 `deploy/profile.cordis.patch.yml` 的 `chat-lockdown.allow`，否则新工具会被挡在门外（这是刻意的失败方向）。

### 谁能访问：走网关

上面这些限制的是**这个 agent 能干什么**，不是**谁能访问**。后者由 `gateway/` 负责——
邮箱登录（密码 / 验证码两条路）+ **一人一份独立的梦序**，见
[gateway/README.md](gateway/README.md)。界面上的账号入口在侧边栏底部，由
[`plugins/mengxu-account/`](plugins/mengxu-account/README.md) 提供。

```sh
npm run gate                                    # 网关绑 127.0.0.1，前面再套 nginx 管 TLS
node gateway/server.mjs --mail-test you@x.com   # 上线前先自检发信配置
npm run gate:test                               # 五份回归：单元 / 计量 / SMTP / 端到端 ×2
```

网关还管**账**：所有模型调用（方舟出图出片、DeepSeek 对话与写剧本、视觉模型、
联网搜索）都从实例回到网关再出网，按用户记下用量、按价目表算钱，`/admin` 一张
表看每个人花了多少、花在哪。计量点放在出网口而不是业务代码里，所以插件一行没
改，以后加新的生成能力自动过账；真密钥也因此不再下发到用户实例。
细节、价目表怎么填、以及「这是估算不是账单」那句话的分量，见
[gateway/README.md](gateway/README.md#计量每个用户花了多少钱花在哪)。

它按登录身份给每个人起一个自己的 `dsh web` 进程、自己的 `$DSH_HOME`，所以会话、
剧集、素材、SQLite 库互相看不见。**dsh 一行源码都没改**——`$DSH_HOME` 本来就是单根，
换根即换世界。

准入是**名单制，默认谁都进不来**：`~/.mengxu/users/allowlist.txt` 里一行一个邮箱。
验证码只发给名单上的地址，所以网关不会被人拿去当发信机。

⚠️ **模型密钥必须在 `.env` 里，光放在 `~/.dsh/.credentials.yaml` 不够。**
走网关之后每个人是一个全新的空 `DSH_HOME`，里面没有凭据文件，新用户进去会被
dsh 弹「Add an API key to get started」。放进 `.env` 则是全员共用运营方那一把，
而且用户看不到明文也改不掉（继承的进程环境在 credentials-local 里优先级最高且
只读）。详见 [gateway/README.md](gateway/README.md#模型密钥必须在网关的环境里)。

`npm run web` 起的裸 `dsh web` 是**另一条没有门禁的路**——另一个进程、另一个端口、
你自己那份 `~/.dsh`，网关管不着它。对外提供服务的时候机器上不该同时躺着一个：

```sh
ps aux | grep '[d]sh web'      # 有漏网的就 kill 掉
```

直接 `npm run web --host 0.0.0.0` 更是等于把一个无认证的控制面挂到局域网上。

## 其他入口模式

```sh
npx dsh --profile headless "run the tests"   # 跑单个任务，打印结果后退出（需 DEEPSEEK_API_KEY 环境变量）
npx dsh --profile web --dump-config          # 打印合成后的插件树，不启动
npx dsh plugin --profile web add <package>   # 给 profile 装插件（转发给 pnpm）
npx dsh --help                               # launcher 自己的帮助
npx dsh web --help                           # web app 的帮助（跟上面不是一套）
```

## 目录说明

- `gateway/` = 认证与多租户外层（不是插件，是独立进程），见 [gateway/README.md](gateway/README.md)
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
| `plugins/comic-studio/` | **短剧工场**（TS + 客户端 UI）：项目=一部剧、剧集=第 N 集的两级工作台，写剧本 / 出图 / 出片 / 拼成片，含「一键成片」编排器。另注册 19 个 `studio_*` 工具给对话模式指挥；后台任务挂在官方作业注册表 `ctx.jobs` 上，跑完主动把成果汇总送回发起它的会话 |
| `plugins/chat-lockdown/` | **能力闸门**（JS）：宿主层的全局工具白名单，名单外一律拒绝执行。见上文「对话模式的能力边界」 |
| `plugins/ark/` | 火山方舟生成能力（TS）：文生图 + 图生视频，工场通过 `ctx.get('ark')` 用它的**服务** |
| `plugins/jcaigc/` | **剪映路线**（TS）：接简创AIGC 草稿 API。可人工精修，但要 Windows 渲染机且全局串行。见 [README](plugins/jcaigc/README.md) |
| `plugins/object-storage/` | S3 兼容对象存储（TS），供 ark 镜像素材 |
| `plugins/comic-ffmpeg/` | **ffmpeg 路线**（TS）：本地渲染。见 [README](plugins/comic-ffmpeg/README.md) |
| `plugins/mengxu-brand/` | **品牌**（JS）：把外壳的 DeepSeek 鲸鱼和字标换成梦序的标与名，连带标签页标题、favicon、PWA 清单。走官方留的品牌插槽和 `webServer` 钩子，没改 node_modules。见 [README](plugins/mengxu-brand/README.md) |
| `plugins/mengxu-account/` | **账号入口**（JS）：侧边栏底部显示当前登录邮箱，点开是设置/修改密码与退出登录。占官方的 `sidebar.footer.action` 槽；不在网关后面跑时自动不出现。见 [README](plugins/mengxu-account/README.md) |
| `plugins/hello/` | 最小样例（JS），注册一个 `greet` 工具，用来验证链路 |

除 `comic-ffmpeg` 和 `hello` 外都在 profile 的 bundles 里；这两个**不再挂载** —— 工场自己 spawn ffmpeg（`ffmpeg-render.ts`），而它们注册的工具会进全局层、被对话 agent 看见，挂着只是白白扩大攻击面。要用回来 `dsh plugin add` 一句就行。

> ⚠️ `ark` 和 `jcaigc` **不能**摘：`ark-adapter.ts:10` 和 `jcaigc-adapter.ts:21` 是 `ctx.get('ark')` / `ctx.get('jcaigc')`，工场用的是这两个插件提供的服务。它们注册的 15 个模型可见工具由 `chat-lockdown` 挡住。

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
| 换品牌（标 / 产品名 / favicon） | 客户端 `sidebar.brand.mark` / `sidebar.brand.name` / `conversation.hero.brand.mark` 三个插槽，加宿主的 `webServer.tapIndex()` 与精确路由。见 `plugins/mengxu-brand/` |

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
