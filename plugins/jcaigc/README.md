# dsh-jcaigc

把[简创AIGC / capcut-mate](https://docs.jcaigc.cn/) 的剪映草稿 API 接成 DSH 工具，让 agent 能自己编排剪辑。

上游开源实现：[Hommy-master/capcut-mate](https://github.com/Hommy-master/capcut-mate)

## 已注册工具

| 工具 | 对应接口 | 说明 |
|---|---|---|
| `draft_create` | `POST /create_draft` | 建草稿并设为当前会话活动草稿。默认 1080×1920 竖屏 |
| `draft_add_scene` | 无（本地排队） | 登记一个分镜；不立刻写草稿，等 `draft_build` 批量落盘 |
| `draft_build` | `get_audio_duration` + `add_images` + `add_audios` + `add_captions` + `save_draft` | **按真实配音时长排时间轴**并批量落盘 |
| `draft_import_video` | `create_draft` + `add_videos` + `save_draft` | 把已做好的成片整条导入新草稿，供人工精修 |
| `draft_save` | `POST /save_draft` | 持久化草稿（上面两个已自动保存） |
| `render_queue_depth` | `GET /gen_video_active_count` | 查渲染队列深度 |
| `draft_render` | `POST /gen_video` | 提交渲染任务（异步，立即返回） |
| `draft_render_status` | `POST /gen_video_status` | 轮询进度，completed 时才有 `video_url` |

基址 `https://capcut-mate.jcaigc.cn/openapi/capcut-mate/v1`。

## 关键设计一：draft_url 不交给模型记

上游 API 有状态，`draft_url` 要贯穿建草稿→加素材→保存→渲染→轮询全流程。
做成每个工具的必填参数是错的：长 URL 在多轮对话里容易被模型截断改写（报错却是「草稿不存在」，
极难排查），多会话并发还会互相覆盖。所以按 `SessionId`（`exec.agent?.id`）存在服务里，
模型只说「加一个分镜」；跨草稿操作时仍可显式传 `draft_url` 覆盖。

## 关键设计二：分镜先排队，再批量落盘

`draft_add_scene` 只在本地登记，`draft_build` 才真正写草稿。因为要算出正确时间轴：
每镜的 `start`/`end` 必须由**真实配音时长**累加得出，而这要先把所有配音探测一遍。

落盘时是三次批量调用（`add_images` / `add_audios` / `add_captions`），
而不是每镜若干次——50 镜就是 3 次而非 200 次。

## 读源码才发现的五件事（公开文档都没写）

上游源码：[Hommy-master/capcut-mate](https://github.com/Hommy-master/capcut-mate)（Apache 2.0，FastAPI）。以下都**核对过源码**，其中 1、2 在真实接口上验证过，且都与只读公开文档得出的结论相反。

### 1. 业务错误返回 HTTP 200，必须看信封里的 `code`

`ResponseMiddleware._handle_custom_exception` 里写死了 `JSONResponse(status_code=200, ...)`。实测：

```
POST /save_draft {"draft_url": "not-a-valid-draft-url"}
→ HTTP 200
→ {"code":2001,"message":"无效的草稿URL"}
```

成功响应是 `{code:0, message:"成功", ...业务字段平铺}`。**按 HTTP 状态码判错会把每个业务失败都当成成功**，然后读出 `undefined` 的 draft_url，错误在好几步之后才以莫名其妙的形式爆出来。客户端因此改成按 `code !== 0` 判错（错误码表见上游 `exceptions.py`：0 成功 / 1001+ 通用 / 2001+ 草稿素材类）。

### 2. `gen_video` 有 `apiKey` 参数，且按积分计费

公开文档只写了 `draft_url`。源码里是 `GenVideoRequest.apiKey`，**请求体字段**（不是请求头），必须是合法 UUID，从 https://jcaigc.cn 获取。服务端 `ENABLE_APIKEY` **默认 true**，且会调 `jcaigc.cn/openapi/v1/user/points` 查积分、积分 ≤1 直接拒绝。未配置 `JCAIGC_API_KEY` 时插件启动会告警。

### 3. `easy_create_material` 把时长写死了，漫剧不能用

看着最顺手的那个「一次加齐素材」接口，源码里三种素材的时长全是常量：

| 素材 | 硬编码 |
|---|---|
| 图片 | 3 秒，尺寸 1024×1024 |
| 音频 | **5 秒** |
| 视频 | **5 秒**，尺寸 1920×1080 |

也就是说不管你的配音多长，音频都被截成 5 秒、图片只显示 3 秒。它更像一个 demo 接口。
漫剧要求画面时长严格等于配音时长，所以必须改用 `add_images` / `add_audios` / `add_captions`，
它们的 `start`/`end`（微秒）是必填且可控的。导入整条成片同理必须用 `add_videos`。

### 4. 渲染是 RPA 驱动剪映桌面版，且全局串行

`gen_video` 不是云端转码，是在一台 **Windows** 机器上用 `uiautomation` + `pyautogui` + `pywin32` 操作剪映 GUI 导出（草稿写进 `C:/Users/.../JianyingPro/User Data/Projects/com.lveditor.draft`）。并发参数：

| 阶段 | 并发 |
|---|---|
| 草稿素材下载 | 3 |
| **剪映导出** | **1（`export_video_lock` 全局串行）** |
| 上传对象存储 | 2 |

意味着**一台渲染机同时只能导一个视频**，托管服务上所有用户共享这个队列。`render_queue_depth` 工具就是查这个（对应文档里没有的 `gen_video_active_count`）。

另外 Docker 镜像是 `python:3.11-slim`（Linux），**能建草稿但导不了视频** —— 导出路径有 `sys.platform != "win32"` 硬判，会报「剪映自动导出功能仅在Windows平台可用」。

### 5. 素材在「添加时」就下载到服务端，不是渲染时

`add_video_to_draft` 里是 `download(url=..., save_dir=draft_video_dir)` 后
`VideoMaterial(video_path)`——草稿 JSON 存的是**服务端本地路径**，不是 URL。

所以素材 URL 只需要在 `draft_build` 那一刻可用；渲染排队多久都不影响，
因为那时素材早已落在服务端。（此前我按「渲染时才下载」的假设做过一个渲染前 URL 探活，
前提是错的，已移除。）

## 配置（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `JCAIGC_BASE_URL` | 官方托管地址 | 自建 capcut-mate 时改这里 |
| `JCAIGC_API_KEY` | 无 | **渲染必需**，UUID 格式，https://jcaigc.cn 获取 |
| `JCAIGC_AUTH_HEADER` | 无 | 预留：若将来加了鉴权头 |
| `JCAIGC_AUTH_TOKEN` | 无 | 同上 |
| `JCAIGC_TIMEOUT_MS` | `120000` | 单次请求超时 |

## 开发

```sh
cd plugins/jcaigc
../../node_modules/.bin/tsc -p .        # 编译到 dist/
# 或 watch：../../node_modules/.bin/tsc -p . --watch
```

改完重启 `npx dsh web`，启动日志会打印已注册工具数。

## 已知缺口（做平台前必须解决）

**这套 API 只做剪辑，不做生成，也不做托管。** `add_*` / `easy_create_material` 吃的都是**服务端可访问的公网 URL**，而：

1. **没有上传接口** —— `get_url` 是个字符串工具（从文本提取链接），不是对象存储。AI 生成的漫画图和 TTS 音频需要你自己托管（OSS/COS/S3 + CDN），拿到公网 URL 再喂进来。
2. **没有文生图** —— 漫剧分镜图要另外接（即梦/Midjourney/SD/…）。
3. **没有 TTS** —— 配音要另外接，而且 `audio_url` 是**必填**的，没有音频就加不了分镜。

也就是说完整漫剧流水线至少还缺三个能力，都适合各做成一个 DSH 插件（或一个三角色 seam，便于换供应商）。

## 验证状态

| 项 | 状态 |
|---|---|
| TypeScript 编译 | ✅ 零错误 |
| 8 个工具注册 | ✅ 启动日志确认 |
| 对上游 API 的真实请求 | ✅ `gen_video_active_count` 实际调通（返回 `{code:0,count:0}`） |
| 信封错误检测 | ✅ 实际触发 code=2001 并被正确抛出 |
| `draft_build` 时间轴落盘 | ❌ **未验证** —— 需要可访问的音频 URL |
| `draft_import_video` | ❌ **未验证** —— 需要把成片放到公网 URL |
| `draft_render` | ❌ **未验证** —— 需要 `JCAIGC_API_KEY` 且会消耗积分 |
| 模型实际调用这些工具 | ❌ **未验证** —— 需要在 Web UI 填 DeepSeek key |
