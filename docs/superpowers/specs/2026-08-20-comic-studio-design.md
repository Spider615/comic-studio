# AI 短剧工场（comic-studio）设计文档

- 日期：2026-08-20
- 状态：已与用户确认
- 宿主：DeepSeek Harness（DSH）Web GUI，`/Users/jerry/Desktop/product/duanju-dreamfactory/`

## 1. 背景与目标

把 DSH Web GUI 扩展为「一句话生成一部 AI 短剧」的平台：用户输入一句话 → AI 生成完整剧本 → 人工编辑（剧本全字段 + 字幕位置/字样）→ 确认后一键生成整部短剧。内核仍以 DSH 为主（插件、服务、模型调用全部运行在 DSH 内），UI 换成漫剧工作台；日常对话 Agent 原样保留。

生成流程完全复用 `ai-comic-drama-pipeline` skill：分镜脚本 → Seedream 生图（9:16）→ Seedance 首尾帧视频（图N→图N+1 链式）→ BGM → 剪映草稿装配 + BGM 本地覆盖修复；并新增本地 ffmpeg 渲染，交付可直接观看的成片 MP4。

## 2. 需求决策回顾（用户已确认）

| 项 | 决定 |
|---|---|
| 页面布局 | 双栏工作台：左=剧本编辑表，右=分镜预览/进度/交付 |
| 内核 | DSH 插件体系；确定性流水线服务驱动；对话 Agent 保留 |
| 字幕编辑 | 固定底部位置；可编辑：台词文字、字号、颜色 |
| 剧本编辑 | 完整可编辑：台词、画面描述、运镜、时长、角色设定 |
| 执行方式 | 方案 A：插件内确定性 Node 流水线服务（ctx.llm 生成剧本，复用 ark/jcaigc 客户端，挂 DSH jobs 进度） |
| 交付物 | 双产物：本地成片 MP4（可直接观看）+ 剪映草稿（可精修，BGM 自动修复） |
| 项目管理 | 完整：项目列表、重命名、删除、复制、多集归组、续作第 2 集 |
| 数据存储 | SQLite（`node:sqlite` 内置驱动，与 dsh-session-query-sqlite 一致） |

## 3. 总体架构

在 `plugins/comic-studio/` 新建 DSH 插件 `dsh-comic-studio`，分 server / client 两半：

### 3.1 服务端（确定性流水线内核）

`ComicStudioService extends Service`（ctx key: `comicStudio`），依赖与职责：

- **剧本生成**：`ctx.llm`（LlmRuntime.stream）调用 DeepSeek 模型，严格 JSON schema 输出 8~12 镜剧本，复用 skill 的分镜规则（统一风格词前缀、角色外貌锚点、首尾帧链式、台词按镜分配）；每个角色自动生成定妆图（ark 客户端 `generateImage`，白底正面半身模板）并镜像到对象存储。
- **分镜图**：`ctx.ark` 的 `ArkClient`（`generateImage`，带角色定妆图参考 URL，`doubao-seedream-5-0-pro-260628`，1440x2560）。
- **视频段**：`ctx.ark.client`（`submitVideoTask` + `waitVideoTask`，`doubao-seedance-2-5-260628`，首尾帧、`generate_audio=true`）；全部并行提交后统一轮询；用 `readMp4Duration` 实测时长排时间轴。
- **BGM**：本地合成氛围垫乐（移植 `gen_bgm_modern.py` 的合成逻辑为 Node 实现或内置 Python 脚本由服务 spawn 调用，实现期验证后定），爽点节奏按分镜时间轴对齐；上传 onlyfiles 取直链（`/dl/` 302 重定向——草稿服务器能下载，客户端不能，见 5.8 修复步骤）。
- **剪映草稿**：`ctx.jcaigc.client`（createDraft → easy_create_material ×N → set BGM → build → draft_url），字幕按 shot 的字幕文本/字号/颜色写入。
- **本地成片**：ffmpeg 直接拼接 N−1 段视频 + drawtext 烧字幕（底部、按用户字号/颜色）+ BGM 混音（音量 0.3），输出 `~/.dsh/comic-studio/assets/<project>/<episode>/final.mp4`；drawtext 字体路径实现期验证（macOS PingFang）。
- **进度**：一次「一键生成」对应一条 `runs` 记录，阶段推进与每镜状态实时写库；客户端通过订阅/轮询展示。
- **对外接口**：Typert Remote（`@Remote` 方法，经 `ctx.typertGateway`/client `ctx.remote` 走 `/api` RPC），供客户端调用：`listProjects`、`createProject`、`generateScript`、`saveStoryboard`、`startRun`、`getRunStatus`、`retryShot`、`renameProject`、`deleteProject`、`duplicateProject`、`createEpisode`（续作）等。

### 3.2 顺带修复的既有 bug

- **ark 插件 `objectStorage` 注入 bug**：`ArkService` 访问 `this.ctx.objectStorage` 但未声明 inject，导致原生工具链报 `cannot get property "objectStorage" without inject`。修复：改用 `ctx.reflect.get('objectStorage', false)` 软依赖取用（无对象存储插件时返回 undefined，mirror 已有守卫），保留现有软依赖语义。修复后原生 `ark_character_create`/`ark_image_generate` 的角色定妆体系可用，对话 Agent 路径与平台路径共用同一套角色一致性机制。

### 3.3 客户端（React UI）

- 注册进 Web GUI：侧边栏新增「短剧工场」入口 + 项目列表；主区域新增工作台视图（与对话视图并列切换）。slot 名称与挂载方式实现期先验证（参考 `dsh-client-ui-sidebar` 与 `dsh-client-ui-layout` 的注册模式）。
- 客户端通过 Typert Remote（`ctx.remote.$mount`）调用服务端，不直连 Ark/jcaigc。
- 打包：`exports["./client"]` + `"dsh": {"client": {"inject": [...], "platform": "web"}}`（参照官方客户端 UI 插件）；HMR 走 `dsh-client-hmr`（需 `pnpm run dev:web` 重建 watcher，实现期验证）。

### 3.4 改动边界：原有前端与内核全部保留（只做加法）

- **DSH 原有前端交互页面一个不动**：对话页、设置、jobs 面板、goal/plan、subagent 视图等官方 UI 全部原样保留——用户随时切回对话页做插件开发、调试 DSH、人工干预生成任务。
- **短剧工场是新增入口**：只在侧边栏加一个「短剧工场」项，点开进入独立工作台视图；对话视图与工作台视图并列切换，互不替换。
- **不修改任何官方包**：不改 `@deepseek-ai/*` 源码、不 fork 官方 bundle、不动 profile 里官方插件的配置。本次对既有代码的唯一改动是修复本仓库自有插件 `dsh-ark` 的 objectStorage 软依赖 bug（见 3.2）。
- **服务端互不干扰**：comic-studio 服务与对话 Agent 各自独立运行；平台流水线不占用对话会话，对话 Agent 也无法误改平台项目数据（数据库仅 comic-studio 服务读写）。

## 4. 数据模型与数据库设计

### 4.1 库文件与驱动

- 驱动：Node 内置 `node:sqlite`（`DatabaseSync`，与 `dsh-session-query-sqlite` 同款；Node v22.23.1 实测可用，仅打印 experimental 警告）。
- 库文件：`~/.dsh/comic-studio/comic-studio.db`，WAL 模式。
- 迁移：`schema_migrations` 表 + 启动时按版本顺序自动迁移。

### 4.2 表结构

```sql
projects(id TEXT PK, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT, created_at INT, updated_at INT)
episodes(id TEXT PK, project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
         idx INT NOT NULL, title TEXT, logline TEXT, style_prefix TEXT, status TEXT,
         created_at INT, updated_at INT)
characters(id TEXT PK, episode_id TEXT NOT NULL REFERENCES episodes ON DELETE CASCADE,
           name TEXT NOT NULL, appearance TEXT NOT NULL,
           ref_url TEXT, archive_url TEXT, status TEXT, error TEXT)
shots(id TEXT PK, episode_id TEXT NOT NULL REFERENCES episodes ON DELETE CASCADE,
      idx INT NOT NULL, characters TEXT,           -- JSON 数组（角色名）
      image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL,
      duration REAL NOT NULL,                       -- 请求时长（秒）
      subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15,
      subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF',
      image_url TEXT, video_url TEXT, video_actual_duration REAL,
      status TEXT NOT NULL, error TEXT, retry_count INT DEFAULT 0, seed TEXT)
runs(id TEXT PK, episode_id TEXT NOT NULL REFERENCES episodes ON DELETE CASCADE,
     stage TEXT, status TEXT, progress TEXT,        -- JSON 进度 payload（每镜状态）
     error TEXT, started_at INT, finished_at INT)
deliverables(id TEXT PK, episode_id TEXT NOT NULL REFERENCES episodes ON DELETE CASCADE,
             kind TEXT NOT NULL,                    -- 'draft' | 'mp4' | 'bgm'
             value TEXT NOT NULL, created_at INT)
schema_migrations(version INT PK, applied_at INT)
```

### 4.3 大文件策略

- 分镜图/视频段/BGM/成片 MP4 落磁盘：`~/.dsh/comic-studio/assets/<project_id>/<episode_id>/`（`shot_01.png`、`v01.mp4`、`bgm.mp3`、`final.mp4`）。
- 数据库只存元数据与 URL 引用；磁盘文件是唯一权威副本（TOS 链接 24h 过期后，重试/重新生成从磁盘或重新拉取恢复）。
- 剪映草稿 BGM 修复读取本地 `bgm.mp3`。

## 5. 一键生成流水线（runs 状态机）

阶段：`script → images → videos → bgm → draft → mp4 → repair`，每阶段推进前落库；断点续跑 = 读 runs + shots 状态跳过已完成项。其中 `script`（生成剧本）与后续阶段是两次独立触发：先生成剧本供人工编辑（编辑不入 runs），用户确认后「一键生成」才创建 run 跑 `images → … → repair`。

1. **script**（一键生成前的独立动作）：一句话 → `ctx.llm` 严格 JSON 剧本（剧名/梗概/风格词/角色/8~12 镜）→ 写 episodes/characters/shots → 每个角色生成定妆图并镜像。之后进入人工编辑，不创建 run。
2. **edit（人工，不入 runs）**：UI 编辑剧本任意字段与字幕（文本/字号/颜色），保存回库。
3. **images**：并行生成每镜分镜图（带出场角色定妆参考）；单镜失败自动重试 1 次。
4. **videos**：并行提交 N−1 段首尾帧视频（图N→图N+1）→ 统一轮询 → 实测时长落库。**内容审核误杀（OutputVideoSensitiveContentDetected.PolicyViolation）自动改写运镜提示词（去掉攻击性动作词）重投 1 次**。
5. **bgm**：合成 → 上传 onlyfiles 取直链 → 验证 `audio/mpeg` 与字节数。
6. **draft**：createDraft(1080x1920) → add_scene ×(N−1)（video_url、实测时长、字幕文本）→ set_bgm → build → draft_url 入库。
7. **mp4**：ffmpeg 拼接 + drawtext 烧字幕 + BGM 混音 → `final.mp4`。
8. **repair**：自动定位 `~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft/<draft_id>/assets/audios/`，若为 HTML 假 mp3 则用本地 `bgm.mp3` 覆盖（备份 `.html.bak`、md5 校验）；若草稿目录不存在（用户尚未导入）→ 交付提示里明确提醒用户导入后再自动修复一次。

## 6. UI 结构（双栏工作台）

- **侧边栏**：「短剧工场」入口 + 项目列表（新建/重命名/删除/复制/多集归组/续作第 2 集）。
- **顶部条**：一句话输入框 →「生成剧本」→ 编辑完成 →「一键生成整剧」（阶段进度 chips：剧本/分镜图/视频/BGM/草稿/成片）。
- **左栏**：分镜卡片列表（每镜：画面描述、运镜、时长、字幕文本、字号、颜色，全部可编辑）+ 角色设定面板（姓名/外貌，可改）。
- **右栏**：选中分镜预览（已生成则显示图/视频 + 底部字幕示意框）→ 生成进度（每镜状态 chip：待生成/生成中/成功/失败+重试按钮）→ 交付区（成片 MP4 播放器 + 草稿链接 + 剪映导入与 BGM 修复提示）。
- 对话 Agent 页面及 DSH 其余原有页面保持不变（见 3.4 改动边界），可随时切回人工干预。

## 7. 错误处理

- 单镜失败不中断整跑：失败镜标红 +「重试该镜」按钮；`retry_count` 防无限重试。
- 缺少 ARK_API_KEY / JCAIGC_API_KEY 时，UI 首屏给出配置指引（.env 与重启提示），不静默失败。
- runs 记录每次运行：失败原因、进度快照，支持从失败阶段续跑。
- 所有外部调用带 AbortSignal，用户可「取消生成」。

## 8. 测试

- 单元：剧本 JSON 校验、SQLite 迁移、BGM 合成输出、ffmpeg 拼接命令构造、onlyfiles 直链解析。
- 集成：用上一部《酒吧小妹是总裁的心尖宠》的现有 11 图/10 视频数据做端到端回归（草稿装配 + 字幕参数 + BGM 修复路径）。
- 手动验收：一句话 → 编辑 → 一键生成 → 成片 MP4 可播放 + 草稿可导入 + BGM 正常。

## 9. 实现期需先验证的技术点（写实施计划前完成）

1. 客户端页面挂载：`dsh-client-ui-layout`/`sidebar` 的 slot 注册 API 与新视图插法。
2. Typert Remote 定义生成方式（`@Remote` 装饰器 + client `$mount`）在本仓库插件的用法。
3. `ctx.jobs` JobRegistry 的注册/进度上报 API（若重，则用自有 runs 轮询）。
4. ffmpeg drawtext 可用字体路径（macOS PingFang）与中文渲染。
5. BGM 合成移植方案（Node 移植 vs spawn Python，按本机环境选）。
6. `node:sqlite` 在 DSH 插件运行环境（dsh 启动的 Node 进程）中的可用性确认。
7. `pnpm run dev:web` 客户端构建/HMR 工作流在本 checkout 的可用性。

## 10. 范围分期

- **MVP（本设计）**：单机单用户；一句话 → 剧本（可编辑）→ 一键生成 → MP4 + 草稿 + BGM 修复；项目管理全套；固定底部字幕（文本/字号/颜色）。
- **后续可选**：字幕顶部/自由拖动、更多字幕样式（字体/描边/气泡）、多用户/鉴权、任务队列并发限制、续集自动复用角色定妆。
