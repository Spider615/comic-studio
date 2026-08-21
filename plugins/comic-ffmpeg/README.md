# dsh-comic-ffmpeg

漫剧的**本地 ffmpeg 渲染路径**，与 [`dsh-jcaigc`](../jcaigc/README.md)（剪映草稿）并存的第二条出片路线。

| | 剪映路线（`draft_*`） | 本路线（`video_*`） |
|---|---|---|
| 平台 | 必须 Windows + 装剪映 | Linux / macOS 容器均可 |
| 并发 | **全局 1 个**（`export_video_lock`） | 想开多少开多少 |
| 计费 | 按积分，与所有用户共享队列 | 自己的机器成本 |
| 特效 | 剪映全套花字/转场/滤镜（4146 条场景特效等） | 要什么自己实现 |
| 稳定性 | 剪映升级改 UI 就可能崩 | 无 GUI 依赖 |
| 人工接管 | ✅ 草稿可用剪映打开继续精修 | ❌ 无工程文件 |

**选择原则**：全自动批量出片走这条；需要「AI 出初稿 → 人工精修」的走剪映草稿。

## 工具

| 工具 | 说明 |
|---|---|
| `video_new_episode` | 新建一集，设为当前会话活动剧集。默认 1080×1920 / 30fps / 开推镜 |
| `video_add_scene` | 追加分镜：配音(必填) + 图片或视频 + 台词。**时长自动等于配音长度** |
| `video_list_scenes` | 列出已编排分镜，渲染前复核 |
| `video_render` | 渲染成 MP4，返回本地路径 |

## 流水线

```
下载素材(并发4) → ffprobe 读配音时长 → 逐镜渲染(并发) → concat 流拷贝 → 烧字幕
```

**为什么分段而不是一条 filter_complex**：一集几十个分镜，单条 filter_complex 要同时打开几十路输入，内存和排错都很糟；分段后可并行渲、失败能定位到具体某一镜、还能增量重渲。代价是多一次编码。

拼接走 `-c copy` 不重编码 —— 前提是所有片段参数完全一致，所以片段渲染里固定了 `-video_track_timescale 90000` 等参数。

## 三个实现细节（都是踩过的坑）

### 1. zoompan 的图片输入不能配 `-loop 1`

`zoompan` 的 `d` 是「每个输入帧展开成多少输出帧」。若用 `-loop 1` 喂无限帧，每来一帧就重新起一次推镜，画面会一跳一跳。所以开推镜时用**单帧输入**（`-i img`）让 zoompan 自己展开；关推镜时才用 `-loop 1 -t`。

### 2. 字幕用 ASS 文件，不用 SRT + force_style

filtergraph 里逗号是 filter 分隔符，`force_style='FontName=X,FontSize=42'` 会被截断报 `No option name near ...`，转义规则还随版本变。把样式写进 ASS 文件，filter 参数就只剩一个文件名，彻底躲开转义，而且能控制描边/阴影/边距/换行。

`ScaledBorderAndShadow: yes` 是必须的 —— 否则竖屏高分辨率下描边会细到看不见。

### 3. 检测 filter 是否存在，不能用 `ffmpeg -h filter=X`

那条命令对**未知 filter 也返回退出码 0**，只在 stdout 打印 "Unknown filter"。必须解析 `-filters` 列表。（我一开始就是这么误判的，以为 libass 可用。）

## ⚠️ 本机限制：字幕烧不了

这台 Mac 的 Homebrew ffmpeg 8.1.1 是**精简构建，不含 libass/libfreetype**，所以 `subtitles`、`ass`、`drawtext` 三个 filter 全缺。ffmpeg 还是**作为其他包的依赖**装上的，直接改装有风险。

插件的处理是优雅降级而非哑失败：照常出片，同时产出 `.ass` 边车文件，并在启动和渲染结果里都明确告警。

**修复选项**（三选一）：

1. **不修** —— 生产在 Linux/Docker，那边 ffmpeg 带 libass 是标配，代码无需改动
2. **静态构建** —— 下个带 libass 的 macOS ARM 静态 ffmpeg，`export FFMPEG_BIN=/path/to/ffmpeg`，零系统改动、不冲突
3. **重装** —— `brew tap homebrew-ffmpeg/ffmpeg && brew install homebrew-ffmpeg/ffmpeg/ffmpeg --with-libass`，源码编译较慢且与现有 ffmpeg 冲突

## 配置（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `FFMPEG_BIN` | `ffmpeg` | 指定 ffmpeg 路径（用带 libass 的构建时必填） |
| `FFPROBE_BIN` | `ffprobe` | 同上 |
| `COMIC_OUTPUT_DIR` | `~/.dsh/comic-output` | 成片输出目录 |

## 验证状态

| 项 | 状态 |
|---|---|
| TypeScript 编译 | ✅ 零错误 |
| 4 个工具注册 | ✅ 启动日志确认 |
| 端到端渲染 | ✅ 3 镜 / 三种不同宽高比素材 / 0.8s 渲完 |
| 画布归一 | ✅ 1000×1000、1920×1080、800×1400 三种输入均正确填充到 1080×1920 |
| 时长精度 | ✅ 视频轨 7.000s，恰为 2.0+3.5+1.5 之和 |
| 音频完整 | ✅ 全程有声（mean_volume −24.2 dB），跨镜边界连续 |
| 推镜生效 | ✅ 同镜内 t=0.1 与 t=1.8 帧哈希不同 |
| 场景切换 | ✅ 跨镜边界帧完全不同 |
| **字幕烧录** | ❌ **本机无法验证** —— 缺 libass（见上） |
| 模型实际调用 | ❌ 未验证 —— Web UI 里还没填 DeepSeek key |
