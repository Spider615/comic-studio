# AI 短剧工场（comic-studio）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH Web GUI 中新增「AI 短剧工场」插件（`dsh-comic-studio`）：一句话生成可编辑剧本 → 确认后一键生成整部竖屏短剧（分镜图→视频段→BGM→剪映草稿→本地成片 MP4），原有对话/设置等 UI 全部保留。

**Architecture:** DSH Cordis 插件，服务端 `ComicStudioService extends TypertRemoteService`（确定性流水线：`ctx.llm` 写剧本、复用 `ctx.ark.client` / `ctx.jcaigc.client`、spawn python3 合成 BGM、ffmpeg 渲染成片、SQLite 持久化），客户端 React UI 注册进 `sidebar.footer.action`（侧边栏入口）与 `conversation.view`（整页工作台视图），经 Typert Remote RPC 调用服务端。

**Tech Stack:** TypeScript（tsc 构建服务端）、esbuild（wrap 客户端 bundle）、React（shell 提供）、node:sqlite、node:test、python3（BGM）、ffmpeg 完整版（drawtext 中文）。

**重要说明：**
- 本 checkout 不是 git 仓库（无 .git），所有"Commit"步骤替换为"构建/测试通过"验证步骤；如执行者需要版本管理可先 `git init`。
- 本 checkout 是 npm 安装版（无 tsdown、无 `dev:web`），客户端构建用自建 esbuild 脚本 + 常驻 `dsh-client-hmr` 轮询热重载。
- 设计文档：`docs/superpowers/specs/2026-08-20-comic-studio-design.md`。本计划与该 spec 一一对应（spec 3.4 改动边界：只新增插件 + 修 ark 一行 bug，不改官方包）。

---

## 已验证的技术事实（写计划的依据，执行时无需重验）

1. **UI 挂载点**：侧边栏入口 → `sidebar.footer.action`（list slot）；整页视图 → `conversation.view`（list slot，`id`+`label`，`only: <id>` 选中，参照 `dsh-client-ui-trajectory` 注册方式）。
2. **RPC**：服务端 `extends TypertRemoteService` + `@Remote('method')`（来自 `@deepseek-ai/dsh-typert-protocol`）；客户端 `await ctx.remote.$mount(TYPERT_REMOTE)` 后 `ctx.remote.<namespace>.<method>()`。官方产物格式见 `node_modules/@deepseek-ai/dsh-message-feedback/lib/typert.remote-client.js`（客户端贡献）与 `typert.host.js`（host facemodel）；**无 host 产物时 gateway 走 SRC 宽松模式**（参数名解析，JSON-safe 参数即可跑通）。
3. **服务端复用**：`ctx.ark.client` public（`generateImage` / `submitVideoTask` / `getVideoTask` / `waitVideoTask`）；`ctx.jcaigc.client` public（`createDraft(w,h)` → `addVideos(draftUrl, VideoInfo[])` → `addCaptions(draftUrl, CaptionInfo[])` → `addAudios(draftUrl, AudioInfo[])` → `saveDraft(draftUrl)`；**时间单位微秒**（`US = 1_000_000`）；`CaptionInfo = {text,start,end,font_size?,keyword?,keyword_color?}`——**字幕字号可传 font_size，颜色无独立字段（验证点 A：若 addCaptions 不支持字幕主色，草稿端保持默认白字，颜色仅在本地成片 drawtext 生效，UI 上注明）**）。
4. **ark bug 修复**：`plugins/ark/src/index.ts` 的 `mirror()` 里 `this.ctx.objectStorage` 直接属性访问在缺插件时抛错；改为 `this.ctx.get('objectStorage')`（未安装返回 undefined，类型已声明为可选）。
5. **ctx.jobs**：`dsh-jobs-local` 提供 `ctx.jobs`（内存实现）。`JobStart {kind,label,outputLimitBytes?,owner?,run(): JobHooks}`；`JobOutcome.detail` 只在终态显示，运行期无进度字段 → 平台自建进度（runs 表 + `getRunStatus` RPC 轮询），jobs 只做「运行中/完成」徽标。启动前需 `ctx.jobs.attachController('comic-studio')`。
6. **ffmpeg**：默认 `/opt/homebrew/bin/ffmpeg` 8.1.1 **无 drawtext**；完整版（evermeet 9.0.1，含 freetype/harfbuzz）已实测下载到 `/tmp/ffmpeg-evermeet/ffmpeg`，中文 drawtext 验证通过：`fontfile='/System/Library/Fonts/Hiragino Sans GB.ttc'`（本机无 PingFang）。**不要用 ASS**（libass 在该静态包下渲染失败）。前置任务把完整版固定到持久路径。
7. **BGM**：spawn python3（本机 3.14.5）跑参数化后的 `gen_bgm_modern.py`（纯标准库、确定性 seed、75s 约 42 秒）；脚本需改成「输出路径 + 时长」参数（原脚本硬编码输出 `音频/酒吧ep1_bgm.wav`）。
8. **onlyfiles**：Node 22 原生 fetch/FormData/Blob 上传+抓直链全链路实测通过（字段名 `file`，页面 URL 取 `data.file.url.full`，直链正则 `href="(https:\/\/onlyfiles\.com\/dl\/[^"]+)"`）；当前直链实测 200 直出 audio/mpeg（历史上曾 302）。**BGM 修复步骤仍保留为防护性措施**（检查后覆盖，不假设一定坏/一定不坏）。
9. **SQLite**：`node:sqlite` 的 `DatabaseSync` 在本机 Node v22.23.1 可用（experimental 警告可忽略）；库路径用 `@deepseek-ai/dsh-home-paths` 的 `dshHomePath('comic-studio', 'comic-studio.db')`（尊重 `DSH_HOME`，默认 `~/.dsh`）；WAL。
10. **构建**：服务端 `tsc -p .`（照 `plugins/ark`）；客户端 esbuild `--format=cjs --external:react --external:react/jsx-runtime --external:@deepseek-ai/*` 后 wrap 成 `window.__ModuleLoader__.load({id, factory})`（官方 bundle 同格式）；`esbuild --watch` 重写 bundle 后常驻 `dsh-client-hmr` 自动热重载（无需另起服务器，改完后刷新 http://127.0.0.1:3080）。

---

## 文件结构总览

```
plugins/comic-studio/
  package.json               # dsh.bundle + dsh.client + exports（含 ./client、./typert、./remote）
  cordis.patch.yml           # 服务端 bundle：insert id: comic-studio, name: dsh-comic-studio
  tsconfig.json              # tsc 服务端构建（照 plugins/ark/tsconfig.json）
  build-client.mjs           # esbuild wrap 脚本（build / watch 两个模式）
  typert.host.js             # 手工编写的 host facemodel（导出 TYPERT）
  typert.remote-client.js    # 手工编写的客户端贡献（导出 TYPERT_REMOTE）
  assets/gen_bgm.py          # 参数化的 BGM 合成脚本（从用户工作区复制改造）
  src/
    index.ts                 # 插件入口：export name/inject/apply，创建 ComicStudioService
    service.ts               # ComicStudioService extends TypertRemoteService，@Remote 方法
    db.ts                    # SQLite 打开/迁移/DAO
    llm-script.ts            # 一句话 → 剧本 JSON（ctx.llm.stream + zod 校验）
    ark-adapter.ts           # 定妆图/分镜图/视频/等待/镜像/审核重试（包装 ctx.ark.client）
    jcaigc-adapter.ts        # 草稿装配（包装 ctx.jcaigc.client，微秒时间轴）
    bgm.ts                   # spawn python3 合成 + onlyfiles 上传
    ffmpeg-render.ts         # concat + drawtext 烧字幕 + BGM 混音 → final.mp4
    repair.ts                # 剪映本地草稿 BGM 覆盖修复
    pipeline.ts              # 阶段编排（images→videos→bgm→draft→mp4→repair），runs 状态机
    types.ts                 # 领域类型（Project/Episode/Shot/Run 等）与 RPC 请求/响应类型
  src/client/
    index.tsx                # 客户端入口：ctx.slots.register 侧边栏入口 + conversation.view
    remotes.ts               # TYPERT_REMOTE 的 TS 侧类型（配合根目录 typert.remote-client.js）
    StudioView.tsx           # 工作台整页视图（双栏布局 + 顶部条）
    ProjectListView.tsx      # 项目列表/集归组/重命名/删除/复制/续作
    ScriptEditor.tsx         # 左栏：分镜卡片编辑器 + 角色面板
    PreviewPane.tsx          # 右栏：预览 + 进度 + 交付
  test/
    db.test.ts               # SQLite 迁移 + DAO 测试
    ffmpeg-render.test.ts    # 命令构造测试
    llm-script.test.ts       # 剧本 JSON 校验测试
    repair.test.ts           # HTML 假 mp3 检测测试
```

---

### Task 0: 环境前置（完整版 ffmpeg + BGM 脚本参数化）

**Files:**
- Create: `plugins/comic-studio/assets/gen_bgm.py`（复制自 `/Users/jerry/Desktop/AI短剧/scripts/gen_bgm_modern.py` 并参数化）
- Create: `~/.dsh/comic-studio/bin/ffmpeg`（完整版 ffmpeg 固定路径）

- [ ] **Step 1: 把完整版 ffmpeg 固定到持久路径**

Run:
```bash
mkdir -p ~/.dsh/comic-studio/bin ~/.dsh/comic-studio/assets
cp /tmp/ffmpeg-evermeet/ffmpeg ~/.dsh/comic-studio/bin/ffmpeg
chmod +x ~/.dsh/comic-studio/bin/ffmpeg
~/.dsh/comic-studio/bin/ffmpeg -version | head -1
```
Expected: `ffmpeg version 9.0.1-tessus ...`。若 `/tmp/ffmpeg-evermeet` 已不存在，重新下载：
```bash
curl -sL -o /tmp/ffmpeg-evermeet.zip "https://evermeet.cx/ffmpeg/getrelease/zip"
unzip -o /tmp/ffmpeg-evermeet.zip -d /tmp/ffmpeg-evermeet
```

- [ ] **Step 2: 验证 drawtext 中文烧录（冒烟测试）**

Run:
```bash
~/.dsh/comic-studio/bin/ffmpeg -f lavfi -i color=c=black:s=1080x1920:d=1 -y /tmp/dt_smoke_base.mp4 && \
~/.dsh/comic-studio/bin/ffmpeg -y -i /tmp/dt_smoke_base.mp4 \
  -vf "drawtext=fontfile='/System/Library/Fonts/Hiragino Sans GB.ttc':text='测试':fontsize=52:fontcolor=white:x=(w-text_w)/2:y=h*0.85" \
  -c:v libx264 -pix_fmt yuv420p /tmp/dt_smoke.mp4 && \
~/.dsh/comic-studio/bin/ffmpeg -i /tmp/dt_smoke.mp4 -vf signalstats -f null - 2>&1 | grep -m1 YMAX
```
Expected: exit 0，YMAX 明显大于 16（有白字）。

- [ ] **Step 3: 复制并参数化 BGM 脚本**

复制 `/Users/jerry/Desktop/AI短剧/scripts/gen_bgm_modern.py` 为 `plugins/comic-studio/assets/gen_bgm.py`，做两处修改：
1. 文件头部 docstring 与常量区替换为：
```python
"""本地合成现代都市言情氛围BGM（纯标准库，确定性 seed）
用法: python3 gen_bgm.py <输出wav路径> [时长秒=75]
节奏点按比例对齐：crash1 在 36% 处（打脸1）、crash2 在 77% 处（打脸2）、告白琶音 78% 起。
"""
import math, random, wave, os, array, sys

SR = 44100
DUR = float(sys.argv[2]) if len(sys.argv) > 2 else 75.0
OUT = sys.argv[1]
N = int(SR * DUR)
```
2. 所有硬编码节奏常量按比例改写：
```python
CRASH1 = DUR * 0.36
CRASH2 = DUR * 0.77
BEAT_START = DUR * 0.185     # 原 13/70
PIANO_START = DUR * 0.785    # 原 55/70
FADE_END = DUR - 5.0
```
并同步替换以下行中的原常量（13.0/25.5/54.5/55.0/70.0）：`bass()` 与 `kick()` 的起始 `t = 13.0` 和结束 `t < 70.0` → `t = BEAT_START` / `t < FADE_END`；`crash(25.5, 0.9)` → `crash(CRASH1, 0.9)`；`crash(54.5, 1.0)` → `crash(CRASH2, 1.0)`；`piano()` 的 `t = 55.0`、`t < 70.0` → `t = PIANO_START`、`t < FADE_END`；`sh_env` 的 `55.0` → `PIANO_START`；`global_fade` 的 `70.0` → `FADE_END`；和弦表最后一段 `(64, 75, C)` → `(DUR*0.853, DUR, C)` 且 `(56, 64, G)` → `(DUR*0.747, DUR*0.853, G)`。文件末尾输出行改为：
```python
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
with wave.open(OUT, "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(SR)
    wf.writeframes(arr.tobytes())
print("已生成", OUT, "时长", DUR, "秒")
```

- [ ] **Step 4: 验证参数化脚本**

Run:
```bash
cd /Users/jerry/Desktop/product/duanju-dreamfactory && python3 plugins/comic-studio/assets/gen_bgm.py /tmp/test_bgm.wav 12
file /tmp/test_bgm.wav
```
Expected: exit 0，输出 `RIFF WAVE ... 12.0 秒` 相关字样（约 6 秒内完成）。

- [ ] **Step 5: 验证通过检查点**（本仓库非 git，以此替代 commit）

Run: `ls -la ~/.dsh/comic-studio/bin/ffmpeg plugins/comic-studio/assets/gen_bgm.py`
Expected: 两文件存在，ffmpeg 有执行权限。

---

### Task 1: 插件骨架与 profile 注册（服务端可加载）

**Files:**
- Create: `plugins/comic-studio/package.json`
- Create: `plugins/comic-studio/cordis.patch.yml`
- Create: `plugins/comic-studio/tsconfig.json`
- Create: `plugins/comic-studio/src/index.ts`
- Modify: `/Users/jerry/.dsh/profiles/web/package.json`（link 依赖 + bundles）
- Modify: `/Users/jerry/.dsh/profiles/web/cordis.patch.yml`（客户端 row，先注册空客户端占位，客户端产物 Task 12 再补——本任务先不加 row 也行；**本任务只做服务端**）

- [ ] **Step 1: 写 package.json**

```json
{
  "name": "dsh-comic-studio",
  "version": "0.1.0",
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
    "./client": "./lib/client.js",
    "./typert": "./typert.host.js",
    "./remote": "./typert.remote-client.js"
  },
  "files": ["dist", "lib", "typert.host.js", "typert.remote-client.js", "cordis.patch.yml"],
  "scripts": {
    "build": "tsc -p . && node build-client.mjs build",
    "dev": "tsc -p . && node build-client.mjs watch",
    "test": "node --experimental-strip-types --test test/"
  },
  "dependencies": {
    "@deepseek-ai/schemastery": "^3.18.1"
  },
  "devDependencies": {
    "esbuild": "^0.25.0",
    "typescript": "^7.0.2"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "inject": [
        "@deepseek-ai/dsh-client-runtime",
        "@deepseek-ai/dsh-client-ui-layout",
        "@deepseek-ai/dsh-client-ui-sidebar",
        "@deepseek-ai/dsh-client-ui-conversation",
        "@deepseek-ai/dsh-client-locale"
      ],
      "platform": "web"
    }
  }
}
```
（schemastery 为 typert 产物 codec 依赖；esbuild 仅构建客户端用。若 `npm install` 在插件目录报 peer 冲突，把 esbuild 装到插件目录自己的 node_modules 即可。）

- [ ] **Step 2: 写 cordis.patch.yml**

```yaml
# dsh-comic-studio：一句话生成 AI 短剧平台（服务端 bundle + 客户端 row 二合一）。
# 服务端 row：
- insert:
    - id: comic-studio
      name: dsh-comic-studio
```

- [ ] **Step 3: 写 tsconfig.json（照 plugins/ark 抄）**

Run first: `cat /Users/jerry/Desktop/product/duanju-dreamfactory/plugins/ark/tsconfig.json`
Then create `plugins/comic-studio/tsconfig.json` 内容同 ark（仅改 `rootDir: "src"` 不变、`outDir: "dist"` 不变；`include: ["src"]`；compilerOptions 加 `"types": ["node"]`）。

- [ ] **Step 4: 写最小 src/index.ts（先验证能被 cordis 加载）**

```ts
import { Context } from '@deepseek-ai/cordis'

export const name = 'comic-studio'

export const inject = ['llm']

export function apply(ctx: Context) {
  console.log('[dsh-comic-studio] plugin loaded (skeleton)')
}
```

- [ ] **Step 5: 把插件 link 进 web profile**

编辑 `/Users/jerry/.dsh/profiles/web/package.json`：
```json
"dependencies": {
  "dsh-comic-studio": "link:/Users/jerry/Desktop/product/duanju-dreamfactory/plugins/comic-studio",
  ...其余不动
},
"dsh": { "profile": { "bundles": [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app",
  "dsh-hello-plugin",
  "dsh-jcaigc",
  "dsh-comic-ffmpeg",
  "dsh-ark",
  "dsh-object-storage",
  "dsh-comic-studio"
] } }
```
然后安装 link（profile 是 pnpm workspace，npm 不认 link: 协议，必须用 pnpm）：
```bash
cd ~/.dsh/profiles/web && corepack pnpm install
```

- [ ] **Step 6: 构建并重启验证加载**

Run:
```bash
cd /Users/jerry/Desktop/product/duanju-dreamfactory/plugins/comic-studio && npm install --no-audit --no-fund && npx tsc -p .
```
Expected: dist/index.js 生成，无类型错误。
重启 `dsh web`（用户当前 3080 端口的服务由既有进程提供；执行者需与用户协调重启，或让用户执行 `npm run web`）。启动日志 Expected 出现：`[dsh-comic-studio] plugin loaded (skeleton)`。

---

### Task 2: SQLite 存储层（db.ts：迁移 + DAO）

**Files:**
- Create: `plugins/comic-studio/src/types.ts`
- Create: `plugins/comic-studio/src/db.ts`
- Test: `plugins/comic-studio/test/db.test.ts`

- [ ] **Step 1: 写领域类型 types.ts**

```ts
// 与 spec 4.2 表结构一一对应
export type ShotStatus = 'pending' | 'image_ready' | 'video_ready' | 'failed'
export type RunStage = 'images' | 'videos' | 'bgm' | 'draft' | 'mp4' | 'repair'
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled'

export interface CharacterRow { id: string; episodeId: string; name: string; appearance: string; refUrl: string | null; archiveUrl: string | null; status: string; error: string | null }
export interface ShotRow {
  id: string; episodeId: string; idx: number; characters: string[];
  imagePrompt: string; motionPrompt: string; duration: number;
  subtitleText: string; subtitleSize: number; subtitleColor: string;
  imageUrl: string | null; videoUrl: string | null; videoActualDuration: number | null;
  status: ShotStatus; error: string | null; retryCount: number; seed: string | null
}
export interface EpisodeRow { id: string; projectId: string; idx: number; title: string; logline: string; stylePrefix: string; status: string; createdAt: number; updatedAt: number }
export interface ProjectRow { id: string; title: string; coverShotId: string | null; status: string; createdAt: number; updatedAt: number }
export interface RunRow { id: string; episodeId: string; stage: RunStage | null; status: RunStatus; progress: string; error: string | null; startedAt: number; finishedAt: number | null }
export interface DeliverableRow { id: string; episodeId: string; kind: 'draft' | 'mp4' | 'bgm'; value: string; createdAt: number }

export interface StoryboardJson {
  title: string; logline: string; stylePrefix: string
  characters: { name: string; appearance: string }[]
  shots: { characters: string[]; imagePrompt: string; motionPrompt: string; duration: number; subtitleText: string }[]
}
```

- [ ] **Step 2: 写 db.ts（打开 + 迁移 + DAO）**

```ts
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { CharacterRow, DeliverableRow, EpisodeRow, ProjectRow, RunRow, ShotRow, StoryboardJson } from './types.js'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS schema_migrations(version INT PRIMARY KEY, applied_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, title TEXT NOT NULL, cover_shot_id TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS episodes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, idx INT NOT NULL, title TEXT NOT NULL DEFAULT '', logline TEXT NOT NULL DEFAULT '', style_prefix TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', created_at INT NOT NULL, updated_at INT NOT NULL);
CREATE TABLE IF NOT EXISTS characters(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, name TEXT NOT NULL, appearance TEXT NOT NULL, ref_url TEXT, archive_url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE TABLE IF NOT EXISTS shots(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, idx INT NOT NULL, characters TEXT NOT NULL DEFAULT '[]', image_prompt TEXT NOT NULL, motion_prompt TEXT NOT NULL, duration REAL NOT NULL, subtitle_text TEXT NOT NULL, subtitle_size INT NOT NULL DEFAULT 15, subtitle_color TEXT NOT NULL DEFAULT '#FFFFFF', image_url TEXT, video_url TEXT, video_actual_duration REAL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, retry_count INT NOT NULL DEFAULT 0, seed TEXT);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, stage TEXT, status TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', error TEXT, started_at INT NOT NULL, finished_at INT);
CREATE TABLE IF NOT EXISTS deliverables(id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, created_at INT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_shots_episode ON shots(episode_id, idx);
CREATE INDEX IF NOT EXISTS idx_episodes_project ON episodes(project_id, idx);
`

export class ComicDb {
  readonly db: DatabaseSync
  constructor(path = dshHomePath('comic-studio', 'comic-studio.db')) {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
  }
  private migrate() {
    const row = this.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
    const current = row.v ?? 0
    if (current < 1) {
      this.db.exec('BEGIN'); try { this.db.exec(SCHEMA_V1)
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (1, ?)').run(Date.now())
        this.db.exec('COMMIT')
      } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
  }
  // ---- projects ----
  listProjects(): ProjectRow[] { return this.db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as ProjectRow[] }
  getProject(id: string): ProjectRow | undefined { return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined }
  createProject(title: string): ProjectRow {
    const p: ProjectRow = { id: randomUUID(), title, coverShotId: null, status: 'idle', createdAt: Date.now(), updatedAt: Date.now() }
    this.db.prepare('INSERT INTO projects(id,title,cover_shot_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run(p.id, p.title, p.coverShotId, p.status, p.createdAt, p.updatedAt)
    return p
  }
  renameProject(id: string, title: string): void { this.db.prepare('UPDATE projects SET title = ?, updated_at = ? WHERE id = ?').run(title, Date.now(), id) }
  deleteProject(id: string): void { this.db.prepare('DELETE FROM projects WHERE id = ?').run(id) }
  duplicateProject(id: string, newTitle: string): ProjectRow {
    const src = this.getProject(id); if (!src) throw new Error('project not found')
    const p = this.createProject(newTitle)
    for (const ep of this.listEpisodes(id)) {
      const nep = this.createEpisode(p.id, ep.idx, ep.title)
      this.updateEpisode(nep.id, { title: ep.title, logline: ep.logline, stylePrefix: ep.stylePrefix })
      for (const c of this.listCharacters(ep.id)) this.insertCharacter({ ...c, id: randomUUID(), episodeId: nep.id, status: 'pending', refUrl: c.refUrl, archiveUrl: c.archiveUrl })
      for (const s of this.listShots(ep.id)) {
        this.insertShot({ ...s, id: randomUUID(), episodeId: nep.id, imageUrl: null, videoUrl: null, videoActualDuration: null, status: 'pending', error: null, retryCount: 0, seed: null })
      }
    }
    return p
  }
  // ---- episodes ----
  listEpisodes(projectId: string): EpisodeRow[] { return this.db.prepare('SELECT * FROM episodes WHERE project_id = ? ORDER BY idx').all(projectId) as EpisodeRow[] }
  getEpisode(id: string): EpisodeRow | undefined { return this.db.prepare('SELECT * FROM episodes WHERE id = ?').get(id) as EpisodeRow | undefined }
  createEpisode(projectId: string, idx: number, title: string): EpisodeRow {
    const ep: EpisodeRow = { id: randomUUID(), projectId, idx, title, logline: '', stylePrefix: '', status: 'idle', createdAt: Date.now(), updatedAt: Date.now() }
    this.db.prepare('INSERT INTO episodes(id,project_id,idx,title,logline,style_prefix,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(ep.id, ep.projectId, ep.idx, ep.title, ep.logline, ep.stylePrefix, ep.status, ep.createdAt, ep.updatedAt)
    return ep
  }
  updateEpisode(id: string, patch: Partial<Pick<EpisodeRow, 'title' | 'logline' | 'stylePrefix' | 'status'>>): void {
    const ep = this.getEpisode(id); if (!ep) throw new Error('episode not found')
    const next = { ...ep, ...patch }
    this.db.prepare('UPDATE episodes SET title=?, logline=?, style_prefix=?, status=?, updated_at=? WHERE id=?')
      .run(next.title, next.logline, next.stylePrefix, next.status, Date.now(), id)
  }
  // ---- characters ----
  listCharacters(episodeId: string): CharacterRow[] { return this.db.prepare('SELECT * FROM characters WHERE episode_id = ?').all(episodeId) as CharacterRow[] }
  getCharacter(episodeId: string, name: string): CharacterRow | undefined { return this.db.prepare('SELECT * FROM characters WHERE episode_id = ? AND name = ?').get(episodeId, name) as CharacterRow | undefined }
  insertCharacter(c: CharacterRow): void {
    this.db.prepare('INSERT INTO characters(id,episode_id,name,appearance,ref_url,archive_url,status,error) VALUES (?,?,?,?,?,?,?,?)')
      .run(c.id, c.episodeId, c.name, c.appearance, c.refUrl, c.archiveUrl, c.status, c.error)
  }
  updateCharacter(id: string, patch: Partial<Pick<CharacterRow, 'name' | 'appearance' | 'refUrl' | 'archiveUrl' | 'status' | 'error'>>): void {
    const c = this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as CharacterRow | undefined; if (!c) throw new Error('character not found')
    const n = { ...c, ...patch }
    this.db.prepare('UPDATE characters SET name=?, appearance=?, ref_url=?, archive_url=?, status=?, error=? WHERE id=?')
      .run(n.name, n.appearance, n.refUrl, n.archiveUrl, n.status, n.error, id)
  }
  // ---- shots ----
  listShots(episodeId: string): ShotRow[] { return this.db.prepare('SELECT * FROM shots WHERE episode_id = ? ORDER BY idx').all(episodeId) as ShotRow[] }
  getShot(id: string): ShotRow | undefined { return this.db.prepare('SELECT * FROM shots WHERE id = ?').get(id) as ShotRow | undefined }
  insertShot(s: ShotRow): void {
    this.db.prepare('INSERT INTO shots(id,episode_id,idx,characters,image_prompt,motion_prompt,duration,subtitle_text,subtitle_size,subtitle_color,image_url,video_url,video_actual_duration,status,error,retry_count,seed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.id, s.episodeId, s.idx, JSON.stringify(s.characters), s.imagePrompt, s.motionPrompt, s.duration, s.subtitleText, s.subtitleSize, s.subtitleColor, s.imageUrl, s.videoUrl, s.videoActualDuration, s.status, s.error, s.retryCount, s.seed)
  }
  updateShot(id: string, patch: Partial<Pick<ShotRow, 'characters' | 'imagePrompt' | 'motionPrompt' | 'duration' | 'subtitleText' | 'subtitleSize' | 'subtitleColor' | 'imageUrl' | 'videoUrl' | 'videoActualDuration' | 'status' | 'error' | 'retryCount' | 'seed'>>): void {
    const s = this.getShot(id); if (!s) throw new Error('shot not found')
    const n = { ...s, ...patch }
    this.db.prepare('UPDATE shots SET characters=?, image_prompt=?, motion_prompt=?, duration=?, subtitle_text=?, subtitle_size=?, subtitle_color=?, image_url=?, video_url=?, video_actual_duration=?, status=?, error=?, retry_count=?, seed=? WHERE id=?')
      .run(JSON.stringify(n.characters), n.imagePrompt, n.motionPrompt, n.duration, n.subtitleText, n.subtitleSize, n.subtitleColor, n.imageUrl, n.videoUrl, n.videoActualDuration, n.status, n.error, n.retryCount, n.seed, id)
  }
  // ---- runs ----
  createRun(episodeId: string): RunRow {
    const r: RunRow = { id: randomUUID(), episodeId, stage: null, status: 'running', progress: '{}', error: null, startedAt: Date.now(), finishedAt: null }
    this.db.prepare('INSERT INTO runs(id,episode_id,stage,status,progress,error,started_at,finished_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(r.id, r.episodeId, r.stage, r.status, r.progress, r.error, r.startedAt, r.finishedAt)
    return r
  }
  updateRun(id: string, patch: Partial<Pick<RunRow, 'stage' | 'status' | 'progress' | 'error' | 'finishedAt'>>): void {
    const r = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined; if (!r) throw new Error('run not found')
    const n = { ...r, ...patch }
    this.db.prepare('UPDATE runs SET stage=?, status=?, progress=?, error=?, finished_at=? WHERE id=?')
      .run(n.stage, n.status, n.progress, n.error, n.finishedAt, id)
  }
  getRun(id: string): RunRow | undefined { return this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined }
  latestRun(episodeId: string): RunRow | undefined { return this.db.prepare('SELECT * FROM runs WHERE episode_id = ? ORDER BY started_at DESC LIMIT 1').get(episodeId) as RunRow | undefined }
  // ---- deliverables ----
  putDeliverable(episodeId: string, kind: DeliverableRow['kind'], value: string): void {
    this.db.prepare('INSERT INTO deliverables(id,episode_id,kind,value,created_at) VALUES (?,?,?,?,?)').run(randomUUID(), episodeId, kind, value, Date.now())
  }
  listDeliverables(episodeId: string): DeliverableRow[] { return this.db.prepare('SELECT * FROM deliverables WHERE episode_id = ? ORDER BY created_at').all(episodeId) as DeliverableRow[] }
  // ---- storyboard 批量写入（剧本生成用） ----
  saveStoryboard(episodeId: string, sb: StoryboardJson): void {
    this.db.prepare('DELETE FROM characters WHERE episode_id = ?').run(episodeId)
    this.db.prepare('DELETE FROM shots WHERE episode_id = ?').run(episodeId)
    for (const c of sb.characters) this.insertCharacter({ id: randomUUID(), episodeId, name: c.name, appearance: c.appearance, refUrl: null, archiveUrl: null, status: 'pending', error: null })
    sb.shots.forEach((s, i) => this.insertShot({
      id: randomUUID(), episodeId, idx: i + 1, characters: s.characters, imagePrompt: s.imagePrompt, motionPrompt: s.motionPrompt,
      duration: s.duration, subtitleText: s.subtitleText, subtitleSize: 15, subtitleColor: '#FFFFFF',
      imageUrl: null, videoUrl: null, videoActualDuration: null, status: 'pending', error: null, retryCount: 0, seed: null,
    }))
    this.updateEpisode(episodeId, { title: sb.title, logline: sb.logline, stylePrefix: sb.stylePrefix })
  }
  loadStoryboard(episodeId: string): StoryboardJson {
    const ep = this.getEpisode(episodeId); if (!ep) throw new Error('episode not found')
    return {
      title: ep.title, logline: ep.logline, stylePrefix: ep.stylePrefix,
      characters: this.listCharacters(episodeId).map(c => ({ name: c.name, appearance: c.appearance })),
      shots: this.listShots(episodeId).map(s => ({ characters: s.characters, imagePrompt: s.imagePrompt, motionPrompt: s.motionPrompt, duration: s.duration, subtitleText: s.subtitleText })),
    }
  }
}
```

- [ ] **Step 3: 写测试 test/db.test.ts**

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ComicDb } from '../src/db.ts'

test('迁移 + 项目/剧集/分镜 CRUD', () => {
  const db = new ComicDb(':memory:')
  const p = db.createProject('测试项目')
  assert.equal(db.listProjects().length, 1)
  const ep = db.createEpisode(p.id, 1, '第1集')
  db.saveStoryboard(ep.id, {
    title: '测试剧', logline: '梗概', stylePrefix: '风格',
    characters: [{ name: '甲', appearance: '红发' }],
    shots: [{ characters: ['甲'], imagePrompt: '画面', motionPrompt: '运镜', duration: 5, subtitleText: '台词' }],
  })
  const sb = db.loadStoryboard(ep.id)
  assert.equal(sb.shots.length, 1)
  assert.equal(sb.characters[0]!.name, '甲')
  const shots = db.listShots(ep.id)
  db.updateShot(shots[0]!.id, { subtitleText: '改过的台词', subtitleSize: 20 })
  assert.equal(db.listShots(ep.id)[0]!.subtitleText, '改过的台词')
  const run = db.createRun(ep.id)
  db.updateRun(run.id, { stage: 'images', progress: JSON.stringify({ done: 1 }) })
  assert.equal(db.getRun(run.id)!.stage, 'images')
  db.putDeliverable(ep.id, 'draft', 'https://example.com/draft')
  assert.equal(db.listDeliverables(ep.id).length, 1)
  const dup = db.duplicateProject(p.id, '副本')
  assert.equal(db.listEpisodes(dup.id).length, 1)
  db.deleteProject(dup.id)
  assert.equal(db.getProject(dup.id), undefined)
})
```

- [ ] **Step 4: 跑测试**

Run: `cd /Users/jerry/Desktop/product/duanju-dreamfactory/plugins/comic-studio && node --experimental-strip-types --test test/`
Expected: `# pass 1`（如 strip-types 报错则改用 `npx tsc -p . && node --test dist-test/`，先把 test 目录 tsc 到 dist-test，命令写进 package.json 再跑）。

---

### Task 3: 修复 ark 插件 objectStorage 软依赖 bug

**Files:**
- Modify: `plugins/ark/src/index.ts:103`

- [ ] **Step 1: 一行修复**

在 `plugins/ark/src/index.ts` 的 `mirror()` 方法中：
```diff
-    const storage = this.ctx.objectStorage
+    const storage = this.ctx.get('objectStorage')
```

- [ ] **Step 2: 重建 ark 并验证**

Run: `cd /Users/jerry/Desktop/product/duanju-dreamfactory/plugins/ark && npx tsc -p .`
Expected: 无类型错误（`ctx.get` 返回类型已由 ark 的 `declare module` 覆盖）。
重启 dsh web 后，在对话 Agent 里调用 `ark_character_create`（任意角色名+外貌），Expected：正常建档，不再报 `cannot get property "objectStorage" without inject`。

---

### Task 4: 服务端 RPC 层（Typert Remote）

**Files:**
- Create: `plugins/comic-studio/src/service.ts`（本任务先只写服务类骨架 + 2 个简单方法验证 RPC 通，其余方法在后续任务补）
- Create: `plugins/comic-studio/typert.remote-client.js`
- Create: `plugins/comic-studio/typert.host.js`
- Modify: `plugins/comic-studio/src/index.ts`（创建 service）

- [ ] **Step 1: 先读官方产物确定 codec 结构**

Run: `cat /Users/jerry/Desktop/product/duanju-dreamfactory/node_modules/@deepseek-ai/dsh-message-feedback/lib/typert.remote-client.js`
读完全文，记录：`TYPERT_REMOTE` 的 descriptors 字段（id 格式 `<pkg>#<service>/<method>`、service、namespace、method、invocation、parameters 的 `{name, wire, source, codec}` 中 codec 具体结构、result 结构）。本任务按其格式手写我们自己的版本（codec 用 `schemastery` 的 `Schema.toJSON()` 输出或照抄官方 codec 对象结构）。

- [ ] **Step 2: 写 typert.remote-client.js（客户端贡献，方法清单见 Step 3）**

照官方格式（`export const TYPERT_REMOTE = { package: 'dsh-comic-studio', descriptors: [...] }`），descriptors 覆盖以下 13 个方法（参数/结果类型见 service.ts 签名；**wire 方法名为 camelCase**——`env/status` 等斜杠写法只是计划分组记法，`@Remote` 名不允许斜杠）：
`envStatus`、`projectList`、`projectCreate`、`projectRename`、`projectDelete`、`projectDuplicate`、`episodeCreate`、`episodeScriptGenerate`、`episodeStoryboardGet`、`episodeStoryboardSave`、`runStart`、`runStatus`、`shotRetry`。
每个 descriptor 结构**严格照抄** Step 1 读到的官方字段名（id 格式 `<pkg>#<service>/<method>`、service、namespace、method、invocation、parameters 的 `{name, wire, source, codec}`、result）——字段名一个都不能改，只替换方法名与参数列表。

**Task 4 实测确定的硬约束（后续任务必须遵守）：**
- codec 库是 **zod v4**（官方产物以 `import { z } from 'zod'` 开头，runtime 校验 `codec.schema` 必须带 zod 品牌 + `parse` 函数；schemastery 过不了校验）→ 插件 dependencies 加 `"zod": "^4.4.3"`。
- 带参方法统一单参数 `{ name: 'request', wire: 'request', source: 'json', codec }`（SRC 模式按字面参数名解析 wire 字段，服务端方法签名参数名必须叫 `request`）。
- **void 方法 result 用 `z.null()`，服务端实现必须 `return null`**（strict 模式下 gateway 对结果仍做 decode，`z.null().parse(undefined)` 会抛错）。
- 服务端 `@Remote` 导出名 = wire 方法名（camelCase，无斜杠）。

- [ ] **Step 3: 写 typert.host.js（host facemodel；SRC 兜底可后补）**

照 `node_modules/@deepseek-ai/dsh-message-feedback/lib/typert.host.js` 的格式写（先 cat 阅读再照抄骨架），导出 `TYPERT`，为 13 个方法标注 `@Remote('方法名')`、参数名与返回 schema。若时间紧，本文件可先导出空骨架让 gateway 走 SRC 模式（README：`SRC mode is a development fallback for endpoints that have never had a strict definition`），**但客户端贡献 typert.remote-client.js 必须有**。

- [ ] **Step 4: 写 service.ts 骨架**

```ts
import { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'

export class ComicStudioService extends TypertRemoteService {
  static inject = ['llm']
  constructor(ctx: Context) {
    super(ctx, 'comicStudio')
    console.log('[dsh-comic-studio] service up')
  }

  @Remote('project/list')
  async projectList(): Promise<{ id: string; title: string; episodeCount: number }[]> {
    return []
  }

  @Remote('run/status')
  async runStatus(_args: { runId: string }): Promise<{ status: string }> {
    return { status: 'running' }
  }

  @Remote('env/status')
  async envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }> {
    return { arkKey: Boolean(process.env.ARK_API_KEY), ffmpeg: Boolean(process.env.COMIC_FFMPEG_BIN) }
  }
}
```
（后续任务逐步替换/补充其余 10 个方法与真实实现。）

- [ ] **Step 5: 更新 src/index.ts 创建服务**

```ts
import { Context } from '@deepseek-ai/cordis'
import { ComicStudioService } from './service.js'

export const name = 'comic-studio'
export const inject = ['llm']
export function apply(ctx: Context) {
  ctx.plugin(ComicStudioService)
  console.log('[dsh-comic-studio] plugin loaded')
}
```

- [ ] **Step 6: 构建 + 重启 + 客户端侧冒烟（临时页）**

Run: `cd plugins/comic-studio && npx tsc -p .`，重启 dsh web。
客户端冒烟：在浏览器控制台（http://127.0.0.1:3080）执行：
```js
const c = await window.__DSH_BOOT__ // 仅检查 boot 存在
```
Expected: 服务启动日志出现 `[dsh-comic-studio] service up`；`curl -s http://127.0.0.1:3080/plugins/comic-studio/client.js` 返回 404（客户端产物 Task 12 才有，属预期）。

---

### Task 5: 剧本生成（llm-script.ts）

**Files:**
- Create: `plugins/comic-studio/src/llm-script.ts`
- Test: `plugins/comic-studio/test/llm-script.test.ts`
- Modify: `plugins/comic-studio/src/service.ts`（接入 `episode/scriptGenerate`）

- [ ] **Step 1: 写 llm-script.ts**

```ts
import { Context } from '@deepseek-ai/cordis'
import type { StoryboardJson } from './types.js'

const SYSTEM_PROMPT = `你是竖屏AI短剧（漫剧）的剧本导演。把用户的一句话梗概扩写成 8~12 镜的一集剧本。
严格遵守：
1. 输出纯 JSON（不要 markdown 代码块），结构：{"title","logline","stylePrefix","characters":[{"name","appearance"}],"shots":[{"characters":[],"imagePrompt","motionPrompt","duration","subtitleText"}]}
2. stylePrefix 统一写：现代都市言情剧画风，写实电影感，霓虹夜色与奢华都市质感，电影级光影，高细节，竖构图 9:16，（用户题材明显不同时可替换风格词，但必须全片统一）
3. characters[].appearance 只写可识别外貌锚点（发型发色、服装颜色、特征物），不写场景动作
4. shots[].imagePrompt 写画面本身（构图/光线/镜头/氛围）+ 用「位置+最显著特征」锚定每个出场角色；不写运镜
5. shots[].motionPrompt 写「首帧图中的人物怎么动起来」，自然连贯（用于首尾帧视频插值）
6. shots[].duration 为 5~9 的整数秒；shots[].subtitleText 为本镜台词或旁白，口语化、有爽感
7. 末镜为全片大结局定格。`

export interface ScriptGenResult { ok: true; storyboard: StoryboardJson } | { ok: false; error: string }

export async function generateScript(ctx: Context, oneSentence: string, signal?: AbortSignal): Promise<ScriptGenResult> {
  const llm = ctx.llm
  try {
    let text = ''
    const chunks = llm.stream({
      provider: process.env.COMIC_SCRIPT_PROVIDER ?? undefined,
      model: process.env.COMIC_SCRIPT_MODEL ?? undefined,
      system: SYSTEM_PROMPT,
      prompt: oneSentence,
      signal,
    })
    for await (const chunk of chunks) {
      if (chunk.kind === 'text-delta') text += chunk.text
      else if (chunk.kind === 'finish' && chunk.failure) throw new Error(String(chunk.failure))
    }
    return { ok: true, storyboard: parseStoryboard(text) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export function parseStoryboard(text: string): StoryboardJson {
  const cleaned = text.replace(/```json|```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型输出中找不到 JSON')
  const data = JSON.parse(cleaned.slice(start, end + 1))
  if (!data || !Array.isArray(data.shots) || data.shots.length < 4 || data.shots.length > 13) throw new Error('分镜数须在 4~13 之间')
  if (!Array.isArray(data.characters)) throw new Error('缺少 characters')
  for (const s of data.shots) {
    if (typeof s.imagePrompt !== 'string' || typeof s.motionPrompt !== 'string' || typeof s.subtitleText !== 'string') throw new Error('分镜字段缺失')
    if (typeof s.duration !== 'number' || s.duration < 1 || s.duration > 30) throw new Error('时长非法')
    if (!Array.isArray(s.characters)) throw new Error('分镜 characters 缺失')
  }
  return { title: String(data.title ?? '未命名短剧'), logline: String(data.logline ?? ''), stylePrefix: String(data.stylePrefix ?? ''), characters: data.characters, shots: data.shots }
}
```
（`chunk.kind === 'text-delta'` 与 `finish` 的准确 chunk 形态以 `node_modules/@deepseek-ai/dsh-llm/lib/types` 里 StreamChunk 定义为准——执行者先 `grep -n "text-delta\|interface StreamChunk" node_modules/@deepseek-ai/dsh-llm/lib/types/*.d.ts` 核对后再定稿，若字段名不同按实际改。）

- [ ] **Step 2: 写 parseStoryboard 单测**

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseStoryboard } from '../src/llm-script.ts'

test('解析合法剧本 JSON', () => {
  const sb = parseStoryboard('```json\n{"title":"T","logline":"L","stylePrefix":"S","characters":[{"name":"A","appearance":"红发"}],"shots":[{"characters":["A"],"imagePrompt":"p","motionPrompt":"m","duration":6,"subtitleText":"t"},{"characters":[],"imagePrompt":"p2","motionPrompt":"m2","duration":5,"subtitleText":"t2"},{"characters":[],"imagePrompt":"p3","motionPrompt":"m3","duration":5,"subtitleText":"t3"},{"characters":[],"imagePrompt":"p4","motionPrompt":"m4","duration":5,"subtitleText":"t4"}]}\n```')
  assert.equal(sb.title, 'T')
  assert.equal(sb.shots.length, 4)
})
test('拒绝非法输出', () => {
  assert.throws(() => parseStoryboard('没有JSON'))
  assert.throws(() => parseStoryboard('{"shots":[{"imagePrompt":"p"}],"characters":[]}'))
})
```

- [ ] **Step 3: 跑测试**

Run: `cd plugins/comic-studio && node --experimental-strip-types --test test/llm-script.test.ts`
Expected: 2 pass。

- [ ] **Step 4: service.ts 接入 scriptGenerate**

在 `ComicStudioService` 中加：
```ts
import { generateScript } from './llm-script.js'
import { ComicDb } from './db.js'

  private readonly db = new ComicDb()

  @Remote('episode/scriptGenerate')
  async episodeScriptGenerate(args: { episodeId: string; oneSentence: string }, signal?: AbortSignal): Promise<ScriptGenResult & { storyboard?: unknown }> {
    const r = await generateScript(this.ctx, args.oneSentence, signal)
    if (r.ok) {
      this.db.saveStoryboard(args.episodeId, r.storyboard)
      this.db.updateEpisode(args.episodeId, { status: 'storyboard_ready' })
    }
    return r
  }
```
（`@Remote` 方法的 AbortSignal 为最后一个参数、不进 wire args，与官方模式一致。参数形态 `{...}` 单对象在 SRC 模式下按参数名解析——实现期以实际行为为准，必要时改为平铺参数。）

---

### Task 6: ark 适配器（定妆图 + 分镜图 + 视频 + 审核重试）

**Files:**
- Create: `plugins/comic-studio/src/ark-adapter.ts`
- Modify: `plugins/comic-studio/src/pipeline.ts`（本任务先占位空文件，Task 11 编排）

- [ ] **Step 1: 写 ark-adapter.ts**

```ts
import { Context } from '@deepseek-ai/cordis'
import type { CharacterRow, ShotRow } from './types.js'

export const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL ?? 'doubao-seedream-5-0-pro-260628'
export const VIDEO_MODEL = process.env.ARK_VIDEO_MODEL ?? 'doubao-seedance-2-5-260628'

interface ArkLike { client: { generateImage(o: { model: string; prompt: string; referenceImageUrls?: string[]; size?: string; signal?: AbortSignal }): Promise<string[]>; submitVideoTask(r: { model: string; prompt: string; firstFrameUrl?: string; lastFrameUrl?: string; duration?: number; generateAudio?: boolean }, signal?: AbortSignal): Promise<string>; waitVideoTask(id: string, o?: { timeoutMs?: number; signal?: AbortSignal }): Promise<{ status: string; videoUrl?: string; error?: string; requestedDuration?: number; seed?: number }> } }

export function arkClient(ctx: Context): ArkLike['client'] {
  const svc = ctx.get('ark') as ArkLike | undefined
  if (!svc) throw new Error('未加载 dsh-ark 插件')
  return svc.client
}

/** 角色定妆图：白底正面半身模板。返回方舟可引用的 URL。 */
export async function createCharacterPortrait(ctx: Context, c: CharacterRow, signal?: AbortSignal): Promise<string> {
  const urls = await arkClient(ctx).generateImage({
    model: IMAGE_MODEL,
    prompt: `${c.appearance} 正面半身像，纯白背景，角色设定图，光线均匀，五官清晰可辨。`,
    size: '2K', signal,
  })
  return urls[0]!
}

/** 分镜图：带出场角色定妆参考。 */
export async function generateShotImage(ctx: Context, shot: ShotRow, portraitUrls: Map<string, string>, stylePrefix: string, signal?: AbortSignal): Promise<string> {
  const refs = shot.characters.map((n) => {
    const u = portraitUrls.get(n)
    if (!u) throw new Error(`角色「${n}」缺定妆图`)
    return u
  })
  const urls = await arkClient(ctx).generateImage({
    model: IMAGE_MODEL,
    prompt: stylePrefix + shot.imagePrompt,
    referenceImageUrls: refs,
    size: '1440x2560', signal,
  })
  return urls[0]!
}

/** 审核误杀时把攻击性动作词改写为温和版（重投一次用）。 */
export function softenMotionPrompt(p: string): string {
  return p
    .replace(/泼|扇|打|踹|拳打|殴打|掐/g, '抬手')
    .replace(/拍桌|摔/g, '放下')
    .replace(/冷笑|狞笑|威胁/g, '皱眉')
}

export interface VideoSubmitResult { ok: true; taskId: string } | { ok: false; error: string }

export async function submitShotVideo(ctx: Context, firstFrameUrl: string, lastFrameUrl: string | undefined, motionPrompt: string, duration: number, signal?: AbortSignal): Promise<VideoSubmitResult> {
  try {
    const id = await arkClient(ctx).submitVideoTask({ model: VIDEO_MODEL, prompt: motionPrompt, firstFrameUrl, lastFrameUrl, duration, generateAudio: true }, signal)
    return { ok: true, taskId: id }
  } catch (e) { return { ok: false, error: (e as Error).message } }
}

export interface VideoWaitResult { ok: true; videoUrl: string; requestedDuration?: number; seed?: number } | { ok: false; error: string; policyViolation?: boolean }

export async function waitShotVideo(ctx: Context, taskId: string, timeoutMs: number, signal?: AbortSignal): Promise<VideoWaitResult> {
  try {
    const t = await arkClient(ctx).waitVideoTask(taskId, { timeoutMs, signal })
    if (t.status !== 'succeeded') {
      const pv = /SensitiveContentDetected|PolicyViolation/i.test(t.error ?? '')
      return { ok: false, error: t.error ?? t.status, policyViolation: pv }
    }
    if (!t.videoUrl) return { ok: false, error: '无视频地址' }
    return { ok: true, videoUrl: t.videoUrl, requestedDuration: t.requestedDuration, seed: t.seed }
  } catch (e) { return { ok: false, error: (e as Error).message } }
}

/** 下载到本地留存（TOS 24h 过期后的唯一副本）。 */
export async function downloadTo(ctx: Context, url: string, localPath: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
  const { writeFile, mkdir } = await import('node:fs/promises')
  const { dirname } = await import('node:path')
  await mkdir(dirname(localPath), { recursive: true })
  await writeFile(localPath, Buffer.from(await res.arrayBuffer()))
}
```

- [ ] **Step 2: 构建验证**

Run: `cd plugins/comic-studio && npx tsc -p .`
Expected: 无类型错误。

---

### Task 7: BGM 模块（spawn python3 + onlyfiles 上传）

**Files:**
- Create: `plugins/comic-studio/src/bgm.ts`
- Test: `plugins/comic-studio/test/bgm.test.ts`（仅测直链解析纯函数）

- [ ] **Step 1: 写 bgm.ts**

```ts
import { spawn } from 'node:child_process'
import { readFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PY = fileURLToPath(new URL('./assets/gen_bgm.py', import.meta.url))

export async function synthBgm(durationSeconds: number, outWav: string): Promise<void> {
  await mkdir(dirname(outWav), { recursive: true })
  await new Promise<void>((resolve, reject) => {
    const p = spawn('python3', [PY, outWav, String(durationSeconds)], { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', (code) => { code === 0 ? resolve() : reject(new Error(`BGM 合成失败(${code}): ${err}`)) })
  })
}

/** 从 onlyfiles 页面 HTML 提取 /dl/ 直链（绝对 URL）。 */
export function extractDirectUrl(html: string): string | null {
  const m = html.match(/href="(https:\/\/onlyfiles\.com\/dl\/[^"]+)"/)
  return m ? m[1] : null
}

/** 上传 mp3 到 onlyfiles 并返回验证过的直链。 */
export async function uploadBgm(localMp3Path: string, filename: string): Promise<string> {
  const buf = await readFile(localMp3Path)
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type: 'audio/mpeg' }), filename)
  const up = await fetch('https://api.onlyfiles.com/v1/upload', { method: 'POST', body: fd })
  if (!up.ok) throw new Error(`onlyfiles 上传失败 HTTP ${up.status}`)
  const json = await up.json() as { data?: { file?: { url?: { full?: string } } } }
  const pageUrl = json?.data?.file?.url?.full
  if (!pageUrl) throw new Error('onlyfiles 响应缺页面 URL: ' + JSON.stringify(json))
  const html = await (await fetch(pageUrl)).text()
  const direct = extractDirectUrl(html)
  if (!direct) throw new Error('页面中找不到 /dl/ 直链')
  const res = await fetch(direct)
  const body = new Uint8Array(await res.arrayBuffer())
  if (res.headers.get('content-type') !== 'audio/mpeg') throw new Error('直链非 audio/mpeg')
  if (body.length !== buf.length) throw new Error(`字节数不符 ${body.length} != ${buf.length}`)
  return direct
}
```

- [ ] **Step 2: 写 extractDirectUrl 单测**

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractDirectUrl } from '../src/bgm.ts'

test('提取绝对直链', () => {
  const html = '<a href="https://onlyfiles.com/dl/1787154740.1bbfc0d6cc02deda/wDwzwyA2LOnk/ep1_bgm.mp3">x</a>'
  assert.equal(extractDirectUrl(html), 'https://onlyfiles.com/dl/1787154740.1bbfc0d6cc02deda/wDwzwyA2LOnk/ep1_bgm.mp3')
  assert.equal(extractDirectUrl('<a href="/other">x</a>'), null)
})
```

- [ ] **Step 3: 跑测试**

Run: `cd plugins/comic-studio && node --experimental-strip-types --test test/bgm.test.ts`
Expected: 1 pass。

---

### Task 8: jcaigc 适配器（剪映草稿装配）

**Files:**
- Create: `plugins/comic-studio/src/jcaigc-adapter.ts`

- [ ] **Step 1: 写 jcaigc-adapter.ts（微秒时间轴）**

```ts
import { Context } from '@deepseek-ai/cordis'
import { US, type VideoInfo, type CaptionInfo, type AudioInfo } from 'dsh-jcaigc/dist/client.js'
import type { ShotRow } from './types.js'

interface JcaigcLike { client: {
  createDraft(w: number, h: number, signal?: AbortSignal): Promise<{ draft_url: string }>
  addVideos(d: string, videos: VideoInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  addCaptions(d: string, captions: CaptionInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  addAudios(d: string, audios: AudioInfo[], signal?: AbortSignal): Promise<{ draft_url: string }>
  saveDraft(d: string, signal?: AbortSignal): Promise<{ draft_url: string }>
} }

function jcaigcClient(ctx: Context): JcaigcLike['client'] {
  const svc = ctx.get('jcaigc') as JcaigcLike | undefined
  if (!svc) throw new Error('未加载 dsh-jcaigc 插件')
  return svc.client
}

export interface DraftAssembleInput {
  width?: number; height?: number
  /** videoUrl 按分镜顺序；videoActualDuration 为该镜实测时长（秒） */
  shots: { videoUrl: string; videoActualDuration: number; subtitleText: string; subtitleSize: number }[]
  bgmUrl: string
}

export async function assembleDraft(ctx: Context, input: DraftAssembleInput, signal?: AbortSignal): Promise<string> {
  const c = jcaigcClient(ctx)
  const w = input.width ?? 1080, h = input.height ?? 1920
  const { draft_url } = await c.createDraft(w, h, signal)
  let t = 0
  const videos: VideoInfo[] = []
  const captions: CaptionInfo[] = []
  for (const s of input.shots) {
    const durUs = Math.round(s.videoActualDuration * US)
    videos.push({ video_url: s.videoUrl, start: t, end: t + durUs, duration: durUs, width: w, height: h })
    captions.push({ text: s.subtitleText, start: t, end: t + durUs, font_size: s.subtitleSize })
    t += durUs
  }
  await c.addVideos(draft_url, videos, signal)
  await c.addCaptions(draft_url, captions, signal)
  await c.addAudios(draft_url, [{ audio_url: input.bgmUrl, start: 0, end: t, duration: t, volume: 0.3 }], signal)
  const saved = await c.saveDraft(draft_url, signal)
  return saved.draft_url
}

/** 从最终 draft_url 提取 draft_id（get_draft?draft_id=xxx）。 */
export function extractDraftId(draftUrl: string): string {
  const m = draftUrl.match(/draft_id=([0-9a-f]+)/i)
  if (!m) throw new Error('draft_url 中找不到 draft_id')
  return m[1]!
}
```

- [ ] **Step 2: 构建验证 + 注意点**

Run: `cd plugins/comic-studio && npx tsc -p .`
Expected: 无类型错误。
注意：`dsh-jcaigc` 无 exports 字段，深 import `dsh-jcaigc/dist/client.js` 合法（已核实 main=dist/index.js、无 exports 限制）；`US` 与类型从 `dist/client.js`/类型文件导入，路径按 `node_modules/dsh-jcaigc/dist/client.d.ts` 实际存在性核对，若 d.ts 不导出类型则在 jcaigc-adapter.ts 内自行声明最小接口（本文件 interface JcaigcLike 已覆盖，import 只取 `US` 与类型时按需调整）。

---

### Task 9: ffmpeg 渲染模块（本地成片 MP4）

**Files:**
- Create: `plugins/comic-studio/src/ffmpeg-render.ts`
- Test: `plugins/comic-studio/test/ffmpeg-render.test.ts`（命令构造 + 小样片实测）

- [ ] **Step 1: 写 ffmpeg-render.ts**

```ts
import { spawn } from 'node:child_process'
import { mkdir, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'

const FFMPEG = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
const FONT = '/System/Library/Fonts/Hiragino Sans GB.ttc'

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', (code) => { code === 0 ? resolve() : reject(new Error(`${bin} 失败(${code}): ${err.slice(-500)}`)) })
  })
}

/** 单镜烧字幕（drawtext 已验证参数）。subtitleText 含换行时用 textfile 兜底由调用方决定。 */
export async function burnSubtitle(input: string, output: string, text: string, fontSize: number, color: string): Promise<void> {
  const vf = `drawtext=fontfile='${FONT}':text='${text.replace(/'/g, '')}':fontsize=${fontSize * 3.5}:fontcolor=${color}:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h*0.85`
  await run(FFMPEG, ['-y', '-i', input, '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'copy', output])
}

/** 按文件列表顺序拼接（-c copy 流拷贝）。 */
export async function concatVideos(files: string[], output: string, listFile: string): Promise<void> {
  const { writeFile } = await import('node:fs/promises')
  await writeFile(listFile, files.map((f) => `file '${f}'`).join('\n'))
  await run(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', output])
}

/** 混入 BGM（0.3 音量，成片视频长度为上限）。 */
export async function mixBgm(video: string, bgmMp3: string, output: string): Promise<void> {
  await run(FFMPEG, ['-y', '-i', video, '-i', bgmMp3, '-filter_complex', '[1:a]volume=0.3[bg];[0:a][bg]amix=inputs=2:duration=first[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', output])
}

/** 探测本地视频实际时长（秒）；失败返回 null。 */
export async function probeDuration(file: string): Promise<number | null> {
  const ffprobe = process.env.COMIC_FFPROBE_BIN ?? '/opt/homebrew/bin/ffprobe'
  return new Promise((resolve) => {
    const p = spawn(ffprobe, ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += String(d) })
    p.on('error', () => resolve(null))
    p.on('close', (code) => {
      const v = Number.parseFloat(out.trim())
      resolve(code === 0 && Number.isFinite(v) ? v : null)
    })
  })
}

export interface RenderInput { localVideoFiles: string[]; subtitles: { text: string; size: number; color: string }[]; bgmMp3Path: string; workDir: string }

/** 完整渲染：逐镜烧字幕 → 拼接 → 混 BGM → final.mp4。 */
export async function renderFinalMp4(input: RenderInput, outPath: string): Promise<string> {
  await mkdir(workDirOf(outPath), { recursive: true })
  const burned: string[] = []
  for (let i = 0; i < input.localVideoFiles.length; i++) {
    const s = input.subtitles[i]!
    const out = join(input.workDir, `burn_${i}.mp4`)
    await burnSubtitle(input.localVideoFiles[i]!, out, s.text, s.size, s.color)
    burned.push(out)
  }
  const merged = join(input.workDir, 'merged.mp4')
  await concatVideos(burned, merged, join(input.workDir, 'concat.txt'))
  await mixBgm(merged, input.bgmMp3Path, outPath)
  return outPath
}

function workDirOf(p: string) { return dirname(p) }
```

- [ ] **Step 2: 写命令构造 + 小样片实测测试**

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { burnSubtitle, concatVideos, mixBgm } from '../src/ffmpeg-render.ts'

test('烧字幕 + 拼接 + 混音 端到端小样', { timeout: 120_000 }, async () => {
  const dir = '/tmp/comic-studio-test'
  const { mkdirSync } = await import('node:fs')
  mkdirSync(dir, { recursive: true })
  const { spawn } = await import('node:child_process')
  const ff = process.env.COMIC_FFMPEG_BIN ?? `${process.env.HOME}/.dsh/comic-studio/bin/ffmpeg`
  for (const n of [1, 2]) {
    await new Promise<void>((res, rej) => {
      const p = spawn(ff, ['-f', 'lavfi', '-i', `color=c=black:s=1080x1920:d=1:r=30`, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-shortest', '-y', `${dir}/v${n}.mp4`])
      p.on('close', (c) => c === 0 ? res() : rej(new Error('gen fail')))
    })
  }
  await burnSubtitle(`${dir}/v1.mp4`, `${dir}/b1.mp4`, '你好世界', 15, 'white')
  await burnSubtitle(`${dir}/v2.mp4`, `${dir}/b2.mp4`, '第二镜', 15, 'white')
  await concatVideos([`${dir}/b1.mp4`, `${dir}/b2.mp4`], `${dir}/merged.mp4`, `${dir}/concat.txt`)
  // 用两段视频自身音轨当 bgm 占位（此处只验证命令可执行）
  await mixBgm(`${dir}/merged.mp4`, `${dir}/b1.mp4`, `${dir}/final.mp4`)
  assert.ok(statSync(`${dir}/final.mp4`).size > 1000)
})
```

- [ ] **Step 3: 跑测试**

Run: `cd plugins/comic-studio && node --experimental-strip-types --test test/ffmpeg-render.test.ts`
Expected: 1 pass（约 10 秒内）。

---

### Task 10: repair 模块（剪映本地草稿 BGM 覆盖修复）

**Files:**
- Create: `plugins/comic-studio/src/repair.ts`
- Test: `plugins/comic-studio/test/repair.test.ts`

- [ ] **Step 1: 写 repair.ts**

```ts
import { readFile, readdir, copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { extractDraftId } from './jcaigc-adapter.js'

export function draftAssetsDir(draftId: string): string {
  return join(homedir(), 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft', draftId, 'assets')
}

/** 读文件头 256 字节判断是否 HTML 假 mp3。 */
export async function looksLikeHtml(path: string): Promise<boolean> {
  const head = (await readFile(path)).subarray(0, 256).toString('latin1').toLowerCase()
  return head.includes('<!doctype') || head.includes('<html')
}

export interface RepairResult { repaired: string[]; missing: boolean; errors: string[] }

/** 检查草稿 audios 目录：凡 HTML 假 mp3 用本地正确文件覆盖（备份 .html.bak）。baseDir 供测试注入。 */
export async function repairDraftBgm(draftUrl: string, correctMp3Path: string, baseDir = draftAssetsDir(extractDraftId(draftUrl))): Promise<RepairResult> {
  const audios = join(baseDir, 'audios')
  const repaired: string[] = []
  const errors: string[] = []
  let entries: string[] = []
  try { entries = await readdir(audios) } catch { return { repaired, missing: true, errors: [] } }
  for (const name of entries) {
    if (!name.endsWith('.mp3')) continue
    const p = join(audios, name)
    try {
      if (await looksLikeHtml(p)) {
        await copyFile(p, p + '.html.bak')
        await copyFile(correctMp3Path, p)
        repaired.push(name)
      }
    } catch (e) { errors.push(`${name}: ${(e as Error).message}`) }
  }
  return { repaired, missing: false, errors }
}
```

- [ ] **Step 2: 写单测（用 /tmp 假目录 + 注入路径）**

先把 `draftAssetsDir` 与 audios 目录改为可注入：`repairDraftBgm(draftUrl, correctMp3Path, baseDir = draftAssetsDir(extractDraftId(draftUrl)))`，测试传入 `/tmp/repair-test`：
```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { repairDraftBgm, looksLikeHtml } from '../src/repair.ts'

test('HTML 假 mp3 被覆盖并备份', async () => {
  const dir = '/tmp/repair-test/com.lveditor.draft/abc/assets/audios'
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'fake.mp3'), '<!DOCTYPE html><html></html>')
  await writeFile('/tmp/repair-test/good.mp3', Buffer.from('ID3GOOD'))
  const r = await repairDraftBgm('https://x/get_draft?draft_id=abc', '/tmp/repair-test/good.mp3', '/tmp/repair-test/com.lveditor.draft/abc/assets')
  assert.deepEqual(r.repaired, ['fake.mp3'])
  assert.equal(await looksLikeHtml(join(dir, 'fake.mp3')), false)
  assert.equal((await readFile(join(dir, 'fake.mp3'))).toString(), 'ID3GOOD')
  assert.ok(await looksLikeHtml(join(dir, 'fake.mp3.html.bak')))
})

test('目录不存在返回 missing', async () => {
  const r = await repairDraftBgm('https://x/get_draft?draft_id=nope', '/tmp/x.mp3', '/tmp/repair-test/nope/assets')
  assert.equal(r.missing, true)
})
```
（相应地 repair.ts 的 `repairDraftBgm` 签名加第三个参数 `baseDir`。）

- [ ] **Step 3: 跑测试**

Run: `cd plugins/comic-studio && node --experimental-strip-types --test test/repair.test.ts`
Expected: 2 pass。

---

### Task 11: pipeline 编排器（runs 状态机 + jobs 徽标）

**Files:**
- Create: `plugins/comic-studio/src/pipeline.ts`
- Modify: `plugins/comic-studio/src/service.ts`（`run/start`、`run/status`、`shot/retry` + 其余项目/剧集方法）

- [ ] **Step 1: 写 pipeline.ts**

```ts
import { Context } from '@deepseek-ai/cordis'
import { join } from 'node:path'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { ComicDb } from './db.js'
import { arkClient, createCharacterPortrait, generateShotImage, submitShotVideo, waitShotVideo, softenMotionPrompt, downloadTo, type VideoWaitResult } from './ark-adapter.js'
import { synthBgm, uploadBgm } from './bgm.js'
import { assembleDraft } from './jcaigc-adapter.js'
import { renderFinalMp4, probeDuration } from './ffmpeg-render.js'
import { repairDraftBgm } from './repair.js'
import type { ShotRow } from './types.js'

declare module '@deepseek-ai/dsh-jobs' { interface JobKindMap { 'comic-studio': 'comic-studio' } }

export const VIDEO_TIMEOUT_MIN = Number(process.env.COMIC_VIDEO_TIMEOUT_MIN ?? 20)

function assetsDir(episodeId: string) { return dshHomePath('comic-studio', 'assets', episodeId) }

/** 阶段进度写入 runs.progress：{"stage":"videos","done":3,"total":9,"shotStatus":{...}} */
function progress(db: ComicDb, runId: string, stage: string, shotStatus: Record<number, string>) {
  db.updateRun(runId, { stage: stage as never, progress: JSON.stringify({ stage, shotStatus }) })
}

export async function runPipeline(ctx: Context, db: ComicDb, episodeId: string, runId: string): Promise<string> {
  const ep = db.getEpisode(episodeId); if (!ep) throw new Error('episode not found')
  const shots = db.listShots(episodeId)
  if (shots.length < 4) throw new Error('分镜数不足')
  const dir = assetsDir(episodeId)
  arkClient(ctx) // 提前校验 dsh-ark 已加载

  // 1) 角色定妆图（已就绪的跳过）
  progress(db, runId, 'images', {})
  const portraits = new Map<string, string>()
  for (const c of db.listCharacters(episodeId)) {
    let url = c.refUrl
    if (!url) {
      url = await createCharacterPortrait(ctx, c)
      db.updateCharacter(c.id, { refUrl: url, archiveUrl: url, status: 'ready' })
    }
    portraits.set(c.name, url)
  }
  // 2) 分镜图（并下载留存）
  const imageUrls: string[] = []
  let done = 0
  for (const s of shots) {
    if (s.imageUrl) { imageUrls[s.idx - 1] = s.imageUrl; done++; continue }
    try {
      const url = await generateShotImage(ctx, s, portraits, ep.stylePrefix)
      const local = join(dir, `shot_${String(s.idx).padStart(2, '0')}.png`)
      await downloadTo(ctx, url, local)
      db.updateShot(s.id, { imageUrl: url, status: 'image_ready', error: null })
      imageUrls[s.idx - 1] = url; done++
    } catch (e) {
      db.updateShot(s.id, { status: 'failed', error: (e as Error).message })
    }
    progress(db, runId, 'images', { ...Object.fromEntries(imageUrls.map((_, i) => [i + 1, imageUrls[i] ? 'image_ready' : 'failed'])), done })
  }
  const missingImage = shots.some((s) => !imageUrls[s.idx - 1])
  if (missingImage) throw new Error('有分镜图生成失败，请用「重试该镜」后重新一键生成')

  // 3) 视频段（首尾帧链式，全并行提交后统一等待；已就绪跳过）
  progress(db, runId, 'videos', {})
  const videoPairs = shots.slice(0, -1).map((s) => ({ shot: s, first: imageUrls[s.idx - 1]!, last: imageUrls[s.idx]! }))
  const waiters: Promise<{ shot: ShotRow; r: VideoWaitResult }>[] = []
  const taskIds: string[] = []
  for (const { shot, first, last } of videoPairs) {
    if (shot.videoUrl) { waiters.push(Promise.resolve({ shot, r: { ok: true as const, videoUrl: shot.videoUrl } })); continue }
    const sub = await submitShotVideo(ctx, first, last, shot.motionPrompt, shot.duration)
    if (!sub.ok) { db.updateShot(shot.id, { status: 'failed', error: sub.error }); continue }
    taskIds.push(sub.taskId)
    waiters.push(waitShotVideo(ctx, sub.taskId, VIDEO_TIMEOUT_MIN * 60_000).then((r) => ({ shot, r })))
  }
  const results = await Promise.all(waiters)
  for (const { shot, r } of results) {
    if (!r.ok && r.policyViolation) {
      const softened = softenMotionPrompt(shot.motionPrompt)
      if (softened !== shot.motionPrompt) {
        const { first, last } = videoPairs.find((v) => v.shot.id === shot.id)!
        const retry = await (async () => {
          const sub2 = await submitShotVideo(ctx, first, last, softened, shot.duration)
          if (!sub2.ok) return { ok: false as const, error: sub2.error }
          return await waitShotVideo(ctx, sub2.taskId, VIDEO_TIMEOUT_MIN * 60_000)
        })()
        if (retry.ok) {
          const local = join(dir, `v${String(shot.idx).padStart(2, '0')}.mp4`)
          await downloadTo(ctx, retry.videoUrl, local)
          db.updateShot(shot.id, { videoUrl: retry.videoUrl, videoActualDuration: null, status: 'video_ready', seed: retry.seed ?? null, error: null, retryCount: shot.retryCount + 1 })
          continue
        }
      }
      db.updateShot(shot.id, { status: 'failed', error: r.error })
      continue
    }
    if (!r.ok) { db.updateShot(shot.id, { status: 'failed', error: r.error }); continue }
    const local = join(dir, `v${String(shot.idx).padStart(2, '0')}.mp4`)
    await downloadTo(ctx, r.videoUrl, local)
    db.updateShot(shot.id, { videoUrl: r.videoUrl, videoActualDuration: null, status: 'video_ready', seed: r.seed ?? null, error: null })
  }
  const readyVideos = db.listShots(episodeId).filter((s) => s.status === 'video_ready')
  if (readyVideos.length < shots.length - 1) throw new Error('有视频段失败，请「重试该镜」后重新一键生成')

  // 4) BGM：合成（总时长≈各镜请求时长和 + 5s 余量）→ 转 mp3 → 上传
  progress(db, runId, 'bgm', {})
  const totalDur = shots.reduce((a, s) => a + s.duration, 0)
  const bgmWav = join(dir, 'bgm.wav'), bgmMp3 = join(dir, 'bgm.mp3')
  await synthBgm(Math.min(totalDur + 5, 300), bgmWav)
  await ffmpegToMp3(bgmWav, bgmMp3)
  const bgmDirect = await uploadBgm(bgmMp3, 'bgm.mp3')
  db.putDeliverable(episodeId, 'bgm', bgmDirect)

  // 5) 剪映草稿（视频 URL 必须是方舟原链——capcut-mate 服务端下载；实际时长用本地探测值回填）
  progress(db, runId, 'draft', {})
  const okShots = db.listShots(episodeId)
  const draftShots = okShots.slice(0, -1).map((s) => {
    const dur = await probeDuration(join(dir, `v${String(s.idx).padStart(2, '0')}.mp4`)) ?? s.duration
    db.updateShot(s.id, { videoActualDuration: dur })
    return { videoUrl: s.videoUrl!, videoActualDuration: dur, subtitleText: s.subtitleText, subtitleSize: s.subtitleSize }
  })
  const draftUrl = await assembleDraft(ctx, { shots: draftShots, bgmUrl: bgmDirect })
  db.putDeliverable(episodeId, 'draft', draftUrl)

  // 6) 本地成片 MP4（逐镜烧字幕 → 拼接 → 混 BGM）
  progress(db, runId, 'mp4', {})
  const localFiles = okShots.slice(0, -1).map((s) => join(dir, `v${String(s.idx).padStart(2, '0')}.mp4`))
  const finalPath = join(dir, 'final.mp4')
  await renderFinalMp4({ localVideoFiles: localFiles, subtitles: okShots.slice(0, -1).map((s) => ({ text: s.subtitleText, size: s.subtitleSize, color: s.subtitleColor })), bgmMp3Path: bgmMp3, workDir: join(dir, 'work') }, finalPath)
  db.putDeliverable(episodeId, 'mp4', finalPath)

  // 7) 草稿 BGM 修复（草稿目录不存在则仅提示）
  progress(db, runId, 'repair', {})
  const repair = await repairDraftBgm(draftUrl, bgmMp3)
  db.updateRun(runId, { stage: 'repair', progress: JSON.stringify({ stage: 'repair', repaired: repair.repaired, missing: repair.missing }) })
  db.updateEpisode(episodeId, { status: 'done' })
  return draftUrl
}

async function ffmpegToMp3(wav: string, mp3: string): Promise<void> {
  const { spawn } = await import('node:child_process')
  const ff = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
  await new Promise<void>((resolve, reject) => {
    const p = spawn(ff, ['-y', '-i', wav, '-b:a', '192k', mp3])
    p.on('error', reject); p.on('close', (c) => c === 0 ? resolve() : reject(new Error('mp3 转换失败')))
  })
}
```
**注意**：draftShots 的 map 回调现在包含 `await probeDuration(...)`，该回调必须改写成 `for...of` 循环或 `Promise.all`（`Array.map` 不支持 await）；执行者按以下形式落地：
```ts
  const draftShots = []
  for (const s of okShots.slice(0, -1)) {
    const dur = await probeDuration(join(dir, `v${String(s.idx).padStart(2, '0')}.mp4`)) ?? s.duration
    db.updateShot(s.id, { videoActualDuration: dur })
    draftShots.push({ videoUrl: s.videoUrl!, videoActualDuration: dur, subtitleText: s.subtitleText, subtitleSize: s.subtitleSize })
  }
```

- [ ] **Step 2: service.ts 补全所有 Remote 方法**

```ts
import { ComicDb } from './db.js'
import { runPipeline } from './pipeline.js'
import { JobId } from '@deepseek-ai/dsh-jobs'

  @Remote('project/list')
  async projectList(): Promise<{ id: string; title: string; status: string; episodeCount: number; updatedAt: number }[]> {
    return this.db.listProjects().map((p) => ({ id: p.id, title: p.title, status: p.status, episodeCount: this.db.listEpisodes(p.id).length, updatedAt: p.updatedAt }))
  }
  @Remote('project/create')
  async projectCreate(args: { title: string }): Promise<{ id: string }> {
    const p = this.db.createProject(args.title || '未命名项目')
    const ep = this.db.createEpisode(p.id, 1, '第1集')
    return { id: p.id }
  }
  @Remote('project/rename')
  async projectRename(args: { id: string; title: string }): Promise<void> { this.db.renameProject(args.id, args.title) }
  @Remote('project/delete')
  async projectDelete(args: { id: string }): Promise<void> { this.db.deleteProject(args.id) }
  @Remote('project/duplicate')
  async projectDuplicate(args: { id: string }): Promise<{ id: string }> { const p = this.db.duplicateProject(args.id, `${this.db.getProject(args.id)!.title}（副本）`); return { id: p.id } }
  @Remote('episode/create')
  async episodeCreate(args: { projectId: string; title?: string }): Promise<{ id: string }> {
    const eps = this.db.listEpisodes(args.projectId)
    const ep = this.db.createEpisode(args.projectId, eps.length + 1, args.title ?? `第${eps.length + 1}集`)
    return { id: ep.id }
  }
  @Remote('episode/storyboardGet')
  async episodeStoryboardGet(args: { episodeId: string }): Promise<unknown> { return { episode: this.db.getEpisode(args.episodeId), storyboard: this.db.loadStoryboard(args.episodeId), shots: this.db.listShots(args.episodeId), characters: this.db.listCharacters(args.episodeId) } }
  @Remote('episode/storyboardSave')
  async episodeStoryboardSave(args: { episodeId: string; storyboard: unknown; shots: { id: string; subtitleText: string; subtitleSize: number; subtitleColor: string; duration: number; imagePrompt: string; motionPrompt: string; characters: string[] }[] }): Promise<void> {
    for (const s of args.shots) this.db.updateShot(s.id, s)
    this.db.updateEpisode(args.episodeId, { status: 'storyboard_ready' })
  }
  @Remote('run/start')
  async runStart(args: { episodeId: string }): Promise<{ runId: string }> {
    const run = this.db.createRun(args.episodeId)
    const db = this.db
    const ctx = this.ctx
    const jobs = this.ctx.get('jobs') as { attachController(n: string): void; start(s: { kind: string; label: string; run(): { cancel(): void; done: Promise<{ status: string; detail?: string }> } }): JobId } | undefined
    jobs?.attachController('comic-studio')
    if (jobs) {
      jobs.start({
        kind: 'comic-studio',
        label: `一键生成：${this.db.getEpisode(args.episodeId)?.title ?? '未命名'}`,
        run() {
          const done = (async () => {
            try { await runPipeline(ctx, db, args.episodeId, run.id); return { status: 'completed', detail: '整剧生成完成' } }
            catch (e) { db.updateRun(run.id, { status: 'failed', error: (e as Error).message, finishedAt: Date.now() }); return { status: 'failed', detail: (e as Error).message } }
          })()
          return { cancel() {}, done }
        },
      })
    } else {
      // 无 jobs 服务时直接异步跑（UI 进度仍走 run/status 轮询）
      runPipeline(ctx, db, args.episodeId, run.id).catch((e) => db.updateRun(run.id, { status: 'failed', error: (e as Error).message, finishedAt: Date.now() }))
    }
    return { runId: run.id }
  }
  @Remote('run/status')
  async runStatus(args: { runId: string }): Promise<unknown> {
    const r = this.db.getRun(args.runId)
    if (!r) throw new Error('run not found')
    const shots = this.db.listShots(r.episodeId).map((s) => ({ idx: s.idx, status: s.status, error: s.error }))
    const deliverables = this.db.listDeliverables(r.episodeId)
    return { ...r, shots, deliverables }
  }
  @Remote('shot/retry')
  async shotRetry(args: { shotId: string }): Promise<void> {
    const s = this.db.getShot(args.shotId)
    if (!s) throw new Error('shot not found')
    this.db.updateShot(s.id, { status: 'pending', error: null, imageUrl: null, videoUrl: null, videoActualDuration: null, seed: null })
  }
```
（service.ts 顶部补 `private readonly db = new ComicDb()`。**runStart 里 jobs.start 与 runPipeline 的 db 实例必须一致**——统一用 `this.db`，删掉 `new ComicDb()` 的两处临时写法；执行者注意。）

- [ ] **Step 3: 构建验证**

Run: `cd plugins/comic-studio && npx tsc -p .`
Expected: 无类型错误（JobId import 若报类型路径问题，改从 `@deepseek-ai/dsh-jobs` 的 types 导出导入或内联类型）。

---

### Task 12: 客户端构建链 + 骨架注册

**Files:**
- Create: `plugins/comic-studio/build-client.mjs`
- Create: `plugins/comic-studio/src/client/index.tsx`（骨架：注册侧边栏入口 + conversation.view 占位视图）
- Create: `plugins/comic-studio/src/client/remotes.ts`
- Modify: `/Users/jerry/.dsh/profiles/web/cordis.patch.yml`（客户端 row）

- [ ] **Step 1: 写 build-client.mjs（esbuild wrap）**

```js
import { build, context } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const ID = 'dsh-comic-studio'
const outfile = 'lib/client.js'

async function make() {
  const result = await build({
    entryPoints: ['src/client/index.tsx'],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    outfile: 'lib/client.raw.js',
    external: ['react', 'react/jsx-runtime', 'react-dom', /^@deepseek-ai\//],
    jsx: 'automatic',
    minify: false,
    sourcemap: true,
    logLevel: 'info',
  })
  const code = readFileSync('lib/client.raw.js', 'utf8')
  writeFileSync(outfile, `window.__ModuleLoader__.load({\n  id: ${JSON.stringify(ID)},\n  factory: (require) => {\n${indent(code, 2)}\n  },\n});\n`)
  console.log('built', outfile)
  return result
}
function indent(s, n) { const pad = ' '.repeat(n); return s.split('\n').map((l) => (l ? pad + l : l)).join('\n') }

mkdirSync('lib', { recursive: true })
if (process.argv.includes('watch')) {
  const ctx = await context({ entryPoints: ['src/client/index.tsx'], bundle: true, format: 'cjs', platform: 'browser', outfile: 'lib/client.raw.js', external: ['react', 'react/jsx-runtime', 'react-dom', /^@deepseek-ai\//], jsx: 'automatic', sourcemap: true, logLevel: 'info' })
  await ctx.watch()
  const rebuild = async () => { const r = await ctx.rebuild(); const code = readFileSync('lib/client.raw.js', 'utf8'); writeFileSync(outfile, `window.__ModuleLoader__.load({\n  id: ${JSON.stringify(ID)},\n  factory: (require) => {\n${indent(code, 2)}\n  },\n});\n`); console.log('rebuilt', outfile); return r }
  // esbuild watch 重建后重写 wrap：用 onRebuild 不可用（context.watch 无 onRebuild），改用轮询重写
  setInterval(() => rebuild().catch((e) => console.error(e)), 1500)
} else {
  await make()
}
```
（watch 模式的 wrap 重写用 1.5s 轮询 rebuild 是简化实现；client-hmr 只 poll 最终 `lib/client.js` 的 hash，轮询重写可工作。）

- [ ] **Step 2: 写 remotes.ts（客户端类型层）**

```ts
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
declare const TYPERT_REMOTE: TypertRemoteContribution
export { TYPERT_REMOTE }
```
（实际运行时 `typert.remote-client.js` 由 `dsh.client` 包解析 `exports["./remote"]` 提供；类型层这里只是占位声明，客户端入口从 `dsh-comic-studio/remote` import 真值。执行者若发现客户端包内 import 自己包名的路径解析问题，改从全局：`ctx.remote.$mount(await import('dsh-comic-studio/remote').then(m => m.TYPERT_REMOTE))`。）

- [ ] **Step 3: 写客户端入口骨架 index.tsx**

```tsx
import * as React from 'react'

declare const window: any
// 官方客户端插件工厂形态：本 bundle 由 __ModuleLoader__ 以 factory(require) 执行，
// 需要导出 cordis 插件契约（name/inject/apply）供客户端 Loader 装载。
export const name = 'dsh-comic-studio'

export function apply(ctx: any): void {
  console.log('[comic-studio client] loaded')

  ctx.effect(() => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'comic-studio',
    order: 20,
    label: () => '短剧工场',
  }, function StudioEntry(props: any) {
    const open = () => { props.dispatch?.({ type: 'comic-studio/open' }) }
    return React.createElement('button', { onClick: open, style: { cursor: 'pointer' } }, '🎬 短剧工场')
  }), 'comic-studio sidebar entry')

  ctx.effect(() => ctx.slots.register({
    name: 'conversation.view',
    id: 'comic-studio',
    order: 20,
    label: () => '短剧工场',
  }, function StudioView(props: any) {
    return React.createElement('div', { style: { padding: 24 } },
      React.createElement('h2', null, 'AI 短剧工场'),
      React.createElement('p', null, '骨架视图：一句话 → 剧本 → 一键生成（Task 13 实现完整 UI）'))
  }), 'comic-studio studio view')
}
```
（`sidebar.footer.action` 的 list entry 点击行为与 `conversation.view` 的选中联动：Task 13 里通过 conversation 视图的 active 状态切换——若 slot 契约不支持跨 slot 指令，退路是侧边栏按钮直接 `ctx.remote` 切视图或让用户点 conversation 顶部视图 tab。执行者以实际 slot props 为准实现，并在 UI 完成时验证。）

- [ ] **Step 4: 客户端 row 注册进 web profile**

编辑 `/Users/jerry/.dsh/profiles/web/cordis.patch.yml`：
```yaml
- insert:
    - id: comic-studio
      name: dsh-comic-studio
```
（同一 id 已在服务端 bundle 用过；客户端 row 的 id 用 `comic-studio-client` 避免冲突——以 `dsh-web-app/cordis.patch.yml` 的实际段名为准，客户端 row 应插在 `dsh.client` 段。执行者先读该文件确认段结构，再按格式插入。）

- [ ] **Step 5: 构建 + 重启 + 冒烟**

Run: `cd plugins/comic-studio && npm install --no-audit --no-fund && npm run build`
Expected: `lib/client.js` 生成且开头为 `window.__ModuleLoader__.load({`。
重启 dsh web 后：
Run: `curl -s http://127.0.0.1:3080/plugins/comic-studio/client.js | head -c 120`
Expected: 返回 bundle 内容（200）。刷新 http://127.0.0.1:3080 页面，Expected：侧边栏底部出现「🎬 短剧工场」，点击/切视图可见占位工作台。

---

### Task 13: 客户端完整工作台 UI

**Files:**
- Modify: `plugins/comic-studio/src/client/index.tsx`（挂 Remote、注入数据）
- Create: `plugins/comic-studio/src/client/StudioView.tsx`
- Create: `plugins/comic-studio/src/client/ProjectListView.tsx`
- Create: `plugins/comic-studio/src/client/ScriptEditor.tsx`
- Create: `plugins/comic-studio/src/client/PreviewPane.tsx`

- [ ] **Step 1: index.tsx 挂载 TYPERT_REMOTE 并传 ctx 给视图**

在 `apply(ctx)` 顶部加：
```tsx
  ctx.effect(async () => {
    const { TYPERT_REMOTE } = await import('dsh-comic-studio/remote')
    await ctx.remote.$mount(TYPERT_REMOTE)
  }, 'comic-studio remotes mount')
```
并把 `StudioView` 改为接收 `ctx`（把 `ctx.remote.comicStudio` 传给组件）。若 `import('dsh-comic-studio/remote')` 在客户端模块解析器里解析不到，改从 `ctx.remote` 已有机制或直接内联贡献对象（把 `typert.remote-client.js` 的内容复制进 bundle——最稳，见 Task 12 Step 2 备注；执行者选通的那条路并保持）。

- [ ] **Step 2: StudioView.tsx（双栏骨架 + 轮询）**

```tsx
import * as React from 'react'

export interface StudioApi {
  envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }>
  projectList(): Promise<any[]>
  projectCreate(args: { title: string }): Promise<{ id: string }>
  projectRename(args: { id: string; title: string }): Promise<void>
  projectDelete(args: { id: string }): Promise<void>
  projectDuplicate(args: { id: string }): Promise<{ id: string }>
  episodeCreate(args: { projectId: string; title?: string }): Promise<{ id: string }>
  episodeScriptGenerate(args: { episodeId: string; oneSentence: string }): Promise<any>
  episodeStoryboardGet(args: { episodeId: string }): Promise<any>
  episodeStoryboardSave(args: { episodeId: string; storyboard: unknown; shots: any[] }): Promise<void>
  runStart(args: { episodeId: string }): Promise<{ runId: string }>
  runStatus(args: { runId: string }): Promise<any>
  shotRetry(args: { shotId: string }): Promise<void>
}

export function StudioView({ api }: { api: StudioApi }) {
  const [projects, setProjects] = React.useState<any[]>([])
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [episodeId, setEpisodeId] = React.useState<string | null>(null)
  const [sentence, setSentence] = React.useState('')
  const [genBusy, setGenBusy] = React.useState(false)
  const [story, setStory] = React.useState<any>(null)
  const [run, setRun] = React.useState<any>(null)
  const [log, setLog] = React.useState('')

  const refreshProjects = React.useCallback(async () => {
    setProjects(await api.projectList())
  }, [api])
  React.useEffect(() => { void refreshProjects() }, [refreshProjects])

  // 首屏环境提示（spec 7：缺 key 不静默失败）
  const [env, setEnv] = React.useState<{ arkKey: boolean; ffmpeg: boolean } | null>(null)
  React.useEffect(() => { void api.envStatus().then(setEnv).catch(() => setEnv({ arkKey: true, ffmpeg: true })) }, [api])
  if (env && !env.arkKey) {
    return <div style={{ padding: 24, color: '#b45309' }}>
      <h2>⚠️ 缺少 ARK_API_KEY</h2>
      <p>请在 <code>/Users/jerry/Desktop/product/duanju-dreamfactory/.env</code> 配置火山方舟密钥后重启 dsh web（<code>npm run web</code>）。生成分镜图/视频都需要它。</p>
    </div>
  }

  // 一键生成后每 2s 轮询 run/status
  React.useEffect(() => {
    if (!run || !run.id) return
    const t = setInterval(async () => {
      const s = await api.runStatus({ runId: run.id })
      setRun(s)
      if (['completed', 'failed'].includes(s.status)) clearInterval(t)
    }, 2000)
    return () => clearInterval(t)
  }, [run?.id])

  const doGenerateScript = async () => {
    setGenBusy(true); setLog('正在生成剧本…')
    try {
      const r = await api.episodeScriptGenerate({ episodeId: episodeId!, oneSentence: sentence })
      if (!r.ok) { setLog('剧本生成失败：' + r.error); return }
      setStory(await api.episodeStoryboardGet({ episodeId: episodeId! }))
      setLog('剧本已生成，可编辑后一键生成')
    } finally { setGenBusy(false) }
  }
  const doRun = async () => {
    setLog('一键生成已启动…')
    const { runId } = await api.runStart({ episodeId: episodeId! })
    setRun({ id: runId, status: 'running' })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 16, gap: 12 }}>
      <ProjectListView api={api} projects={projects} refresh={refreshProjects} selected={projectId} onSelect={(p) => { setProjectId(p.id); setEpisodeId(p.episodes[0]?.id ?? null) }} />
      <div style={{ display: 'flex', gap: 12, flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1.2, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={sentence} onChange={(e) => setSentence(e.target.value)} placeholder="一句话梗概，例如：霸道总裁爱上酒吧小妹的爽剧" style={{ flex: 1, padding: 8 }} />
            <button disabled={!episodeId || genBusy} onClick={doGenerateScript}>生成剧本</button>
            <button disabled={!story} onClick={doRun}>▶ 一键生成整剧</button>
          </div>
          <div style={{ fontSize: 12, color: '#666' }}>{log}</div>
          {story && <ScriptEditor story={story} onSave={async (storyboard, shots) => { await api.episodeStoryboardSave({ episodeId: episodeId!, storyboard, shots }); setLog('剧本已保存') }} />}
        </div>
        <PreviewPane story={story} run={run} api={api} />
      </div>
    </div>
  )
}
```
（`ProjectListView` 返回列表同时把 `episodes` 挂在项目对象上；见 Step 3。）

- [ ] **Step 3: ProjectListView.tsx（项目 CRUD + 集归组 + 续作）**

```tsx
import * as React from 'react'
import type { StudioApi } from './StudioView'

export function ProjectListView({ api, projects, refresh, selected, onSelect }: { api: StudioApi; projects: any[]; refresh(): Promise<void>; selected: string | null; onSelect(p: any): void }) {
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <b>项目</b>
        <button onClick={async () => { const p = await api.projectCreate({ title: '新项目' }); await refresh(); onSelect({ ...p, episodes: [] }) }}>＋ 新建</button>
      </div>
      {projects.map((p) => (
        <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 4, background: p.id === selected ? '#eef2ff' : undefined }}>
          <button style={{ flex: 1, textAlign: 'left' }} onClick={() => onSelect(p)}>🎬 {p.title}（{p.episodeCount}集）</button>
          <button onClick={async () => { const t = prompt('新标题', p.title); if (t) { await api.projectRename({ id: p.id, title: t }); await refresh() } }}>改名</button>
          <button onClick={async () => { await api.projectDuplicate({ id: p.id }); await refresh() }}>复制</button>
          <button onClick={async () => { const ep = await api.episodeCreate({ projectId: p.id }); await refresh(); onSelect(p) }}>＋集</button>
          <button onClick={async () => { if (confirm('删除项目及其所有剧集？')) { await api.projectDelete({ id: p.id }); await refresh() } }}>删除</button>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 4: ScriptEditor.tsx（左栏：分镜卡片 + 角色面板，全字段可编辑）**

```tsx
import * as React from 'react'

export function ScriptEditor({ story, onSave }: { story: any; onSave(storyboard: any, shots: any[]): Promise<void> }) {
  const [shots, setShots] = React.useState<any[]>(story.shots)
  const [characters, setCharacters] = React.useState<any[]>(story.characters)
  const patchShot = (i: number, k: string, v: unknown) => setShots((s) => s.map((x, j) => j === i ? { ...x, [k]: v } : x))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'auto' }}>
      <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8 }}>
        <b>角色设定</b>
        {characters.map((c, i) => (
          <div key={c.id ?? c.name} style={{ display: 'flex', gap: 6, padding: 2 }}>
            <input value={c.name} style={{ width: 100 }} onChange={(e) => setCharacters((cs) => cs.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
            <input value={c.appearance} style={{ flex: 1 }} onChange={(e) => setCharacters((cs) => cs.map((x, j) => j === i ? { ...x, appearance: e.target.value } : x))} />
          </div>
        ))}
      </div>
      {shots.map((s, i) => (
        <div key={s.id} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <b>镜{i + 1}</b>
            <label>时长<input type="number" value={s.duration} style={{ width: 60 }} onChange={(e) => patchShot(i, 'duration', Number(e.target.value))} />s</label>
            <label>字号<input type="number" value={s.subtitle_size ?? 15} style={{ width: 60 }} onChange={(e) => patchShot(i, 'subtitle_size', Number(e.target.value))} /></label>
            <label>颜色<input type="color" value={s.subtitle_color ?? '#FFFFFF'} onChange={(e) => patchShot(i, 'subtitle_color', e.target.value)} /></label>
            <span style={{ fontSize: 11, color: s.status === 'failed' ? '#dc2626' : '#666' }}>{s.status === 'failed' ? '⚠️ ' + (s.error ?? '失败') : s.status}</span>
          </div>
          <textarea rows={2} style={{ width: '100%' }} value={s.subtitle_text} placeholder="台词/字幕" onChange={(e) => patchShot(i, 'subtitle_text', e.target.value)} />
          <textarea rows={2} style={{ width: '100%' }} value={s.image_prompt} placeholder="画面描述" onChange={(e) => patchShot(i, 'image_prompt', e.target.value)} />
          <textarea rows={2} style={{ width: '100%' }} value={s.motion_prompt} placeholder="运镜/动效" onChange={(e) => patchShot(i, 'motion_prompt', e.target.value)} />
        </div>
      ))}
      <button onClick={() => onSave({ ...story, characters }, shots.map((s) => ({ id: s.id, characters: s.characters, imagePrompt: s.image_prompt, motionPrompt: s.motion_prompt, duration: s.duration, subtitleText: s.subtitle_text, subtitleSize: s.subtitle_size ?? 15, subtitleColor: s.subtitle_color ?? '#FFFFFF' })))}>💾 保存剧本</button>
    </div>
  )
}
```
（字段名 snake_case 来自 DB 行直出：`subtitle_text/subtitle_size/subtitle_color/image_prompt/motion_prompt`。storyboardGet 返回的 shots 就是 DB 行，含这些字段与 `id/status/error/image_url/video_url`。）

- [ ] **Step 5: PreviewPane.tsx（右栏：预览 + 进度 + 交付 + 重试）**

```tsx
import * as React from 'react'
import type { StudioApi } from './StudioView'

export function PreviewPane({ story, run, api }: { story: any; run: any; api: StudioApi }) {
  const shots = story?.shots ?? []
  const running = run && ['running'].includes(run.status)
  const progress = run ? safeJson(run.progress) : null
  return (
    <div style={{ flex: 1, border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, overflow: 'auto' }}>
      <b>预览与进度</b>
      {running && <div style={{ color: '#2563eb', fontSize: 12 }}>生成中：{progress?.stage ?? '…'}</div>}
      {run && !running && <div style={{ fontSize: 12, color: run.status === 'failed' ? '#dc2626' : '#16a34a' }}>{run.status === 'failed' ? '失败：' + run.error : '已完成'}</div>}
      {shots.map((s: any) => (
        <div key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 4 }}>
          <span style={{ width: 40 }}>镜{s.idx}</span>
          {s.image_url
            ? <img src={s.image_url} style={{ width: 64, height: 113, objectFit: 'cover', borderRadius: 4 }} />
            : <span style={{ width: 64, height: 113, border: '1px dashed #cbd5e1', borderRadius: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 11 }}>待生成</span>}
          <span style={{ fontSize: 11, flex: 1 }}>{s.status === 'failed' ? s.error : s.status}</span>
          {s.status === 'failed' && <button onClick={() => api.shotRetry({ shotId: s.id }).then(() => location.reload())}>重试</button>}
        </div>
      ))}
      {run?.deliverables?.length > 0 && (
        <div style={{ marginTop: 8, borderTop: '1px solid #e2e8f0', paddingTop: 8 }}>
          <b>交付</b>
          {run.deliverables.map((d: any) => (
            <div key={d.id}>{d.kind === 'draft'
              ? <>剪映草稿：<a href={d.value} target="_blank">{d.value}</a>（粘贴进「剪映小助手」导入）</>
              : d.kind === 'mp4' ? <>成片 MP4：{d.value}</> : <>BGM：<a href={d.value} target="_blank">直链</a></>}</div>
          ))}
          <div style={{ fontSize: 11, color: '#666' }}>提示：草稿导入剪映后若 BGM 损坏，重启本页会显示修复结果（平台已自动执行本地覆盖修复）。</div>
        </div>
      )}
    </div>
  )
}
function safeJson(s: string): any { try { return JSON.parse(s) } catch { return null } }
```

- [ ] **Step 6: 构建 + 浏览器验证交互**

Run: `cd plugins/comic-studio && npm run build`
然后刷新 http://127.0.0.1:3080，逐项验证：新建项目 → 输入一句话 → 生成剧本 → 编辑（改台词/字号/颜色/时长/画面/运镜）→ 保存 → 一键生成 → 轮询进度 → 交付区出现草稿链接与成片路径。Expected 全部可用。

---

### Task 14: 端到端联调与手动验收

**Files:** 无新文件（修 bug 为主）

- [ ] **Step 1: 用现有数据回归（走 RPC 之外先直测服务端模块）**

Run:
```bash
cd /Users/jerry/Desktop/product/duanju-dreamfactory/plugins/comic-studio && node --experimental-strip-types --test test/
```
Expected: 全部 pass。

- [ ] **Step 2: 全流程手动验收清单（对照 spec 逐项打勾）**

1. 原对话页/设置/jobs 面板正常，未受插件影响（spec 3.4）。
2. 侧边栏出现「短剧工场」入口，工作台视图与对话视图并列切换。
3. 一句话（"霸道总裁爱上酒吧小妹的爽剧"）→ 生成剧本：8~12 镜、角色定妆自动生成。
4. 编辑：台词/字号/颜色/时长/画面/运镜/角色设定 全部可改、可保存、刷新后仍在（SQLite）。
5. 一键生成：分镜图→视频段→BGM→草稿→成片→修复，进度实时可见；jobs 面板有 comic-studio 任务徽标。
6. 成片 `final.mp4` 可播放、字幕在底部、字号颜色与编辑值一致。
7. 草稿链接可导入剪映；BGM 正常（或已自动修复）；`assets/audios/*.mp3` 非 HTML。
8. 故意制造单镜失败（如填超长 motion_prompt 触发审核）→ 失败标红 → 点重试 → 重新一键生成成功。
9. 项目改名/删除/复制/加集（续作第2集）全部可用。
10. 重启 dsh 后项目数据仍在（SQLite 持久化）。

- [ ] **Step 3: 与 spec 的交付物核对**

对照 `docs/superpowers/specs/2026-08-20-comic-studio-design.md` 第 2 节决策表逐项确认；第 9 节验证点全部闭环（本计划 Task 0/4/8/9/11/12 已覆盖）。

---

## 实现期验证记录（2026-08-20 端到端验收，已全部落实）

以下发现与计划/spec 不一致或计划未覆盖，均已修复并验证：

1. **客户端 RPC 不走 typert $mount**：单包内自挂载 + inject 声明 `remote.comicStudio` 会与 boot 激活等待自锁（官方解法是独立 api-remotes 包挂载）。最终采用**裸 `ctx.connection.rpc.call('/api', 'comicStudio/<method>', { args: { request } })`**（官方 RemoteNamespace 内部同款调用），服务端严格模式（typert.host.js）负责校验。inject 只需 `['slots', 'connection']`。
2. **exports 必须含 `"./package.json"`**：dsh-client-modules 用 `require.resolve('<包名>/package.json')` 扫描 dsh.client 元数据，缺失时静默跳过（客户端 404 且无报错）。官方客户端包都有此导出。
3. **服务端 inject 需 `'agentDefaultModel'`**（llm-script resolveTarget 回退模型选择），以及 `'llm'`。
4. **projectCreate 返回 `{id, episodeId}`** 且新建后自动选中项目与第 1 集（否则「生成剧本」按钮一直 disabled）。
5. **客户端构建 wrap**：esbuild CJS 产物需在 factory 内补 `var module/exports` 前导与 `return module.exports` 结尾（官方 bundle 同构），否则浏览器装载抛 ReferenceError。
6. **测试运行器**：`node --experimental-strip-types` 不重写 `.js`→`.ts`，repair.ts 的值导入用 `.ts` 扩展名 + tsconfig `allowImportingTsExtensions`/`rewriteRelativeImportExtensions`（TS 5.7+）。
7. **验收方式**：3080 主服务是承载会话的进程，不能从内部 kill；用 `--port 3090` 临时实例完成全链路验证（插件加载/客户端 bundle/UI 渲染/新建项目/一句话生成剧本均通过），主服务由用户自行重启后生效。
8. **@Remote 名不允许斜杠**、wire 参数名统一 `request`、void 方法 `return null`、codec 库为 zod v4（详见 Task 4 节）。

## 已知风险与兜底（执行时按序尝试）| 风险 | 兜底 |
|---|---|
| typert 客户端贡献产物格式细节（codec 结构） | Task 4 Step 1 先读官方产物照抄；host 侧可空走 SRC 模式 |
| `conversation.view` 的 session scope 与项目级 UI 的匹配问题 | 视图不依赖 sessionId；若切换会话导致视图卸载，改为注册 `shell.overlay` 全屏面板兜底 |
| 草稿端字幕颜色不支持（验证点 A） | 草稿保持默认白字、字号生效；颜色仅在本地成片生效，UI 提示 |
| `episode/scriptGenerate` 的 SRC 参数解析 | 若单对象参数解析失败，改为平铺参数（episodeId, oneSentence）并同步改 typert.remote-client.js |
| watch 模式 wrap 轮询的瞬时不一致 | 正式构建用 `npm run build` 单次输出；watch 仅供开发热重载 |
| evermeet ffmpeg 是 x86_64（Rosetta） | 已实测可跑；生产可选 `brew install ffmpeg-full` 原生版，路径经 `COMIC_FFMPEG_BIN` 覆盖 |
