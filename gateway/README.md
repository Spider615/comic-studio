# 梦序网关

dsh 缺的那一层。微信扫码登录 + 一人一份独立的梦序。

dsh 自己在 `dsh-client-connection` 里写得很直白：

> `trustedHosts` is a DNS-rebinding fence, **explicitly not authentication**, so the whole
> configuration plane stays loopback-same-origin **until a real authentication layer exists**.

这个进程就是那一层。

```
       公网 :443（已备案域名 + TLS，nginx / Caddy）
                        │
                        ▼
        ┌───────────────────────────────────┐
        │  梦序网关  node gateway/server.mjs │  绑 127.0.0.1
        │                                   │
        │  /auth/login     → 微信扫码页      │
        │  /auth/callback  → code 换 openid  │
        │                    查准入名单       │
        │                    签会话 cookie    │
        │  其余一切        → 认票 → 找实例   │
        │                    → 改写 Host 转发 │
        └───────────────┬───────────────────┘
                        │  127.0.0.1:31000+
        ┌───────────────┼───────────────┐
        ▼               ▼               ▼
   dsh web 实例    dsh web 实例    dsh web 实例
   DSH_HOME=…/a   DSH_HOME=…/b   DSH_HOME=…/c
```

## 「每人独立」是怎么做到的

**一行 dsh 源码都没改。**

`$DSH_HOME` 是 harness 的**单根**——会话（`sessions/`）、工作区与投影
（`storages/`）、凭据（`.credentials.yaml`）、设置（`settings.yaml`）、以及短剧
工场的整个世界（`comic-studio/` 下的 SQLite 库、成片、分镜图）全都挂在它下面。
所以给每个人一个 `DSH_HOME`，就等于给每个人一份完整的梦序。

在单实例里按 openid 分片是走不通的那条路：dsh 的 `/api` 只有一道 Host 围栏，
**没有任何 principal 的概念**，身份要一路穿过 session / storage / workspace /
工场四层服务才能落到数据上——那等于 fork 掉 harness，而官方架构文档明确写着
「不要 fork，在旁边挂插件」。

代价是每个在线用户占一个 Node 进程。实测常驻 RSS 约 40MB（跑 agent 时更高，
ffmpeg 另算），所以 `supervisor.mjs` 里有三样东西缺一不可：并发上限、空闲回收、
超限时**明确的拒绝**而不是无声排队。

## 三个非知道不可的实现细节

### ① Host 必须改写成回环，`--trusted-host` 救不了

这是最容易踩、也最难自己发现的一条。

`isTrustedApiRequest` 有两种调用姿势。普通 `/api` 请求带着配置里的
`trustedHosts` 去过围栏——那个 `--trusted-host mengxu.example.com` 确实管用。
但同一个文件里还有这一行：

```js
if (method !== undefined && PRIVILEGED_METHODS.has(method)
    && !isTrustedApiRequest(request, [])) return 403
```

注意那个**空数组**。`settings.*`、`credentials.*`、`agentPreset.*`、
`host.pickDirectory` / `openPath`、`llm.discoverModels` 这 15 个方法是拿**空信任
表**过围栏的，被钉死在回环上，`--trusted-host` 对它们**完全无效**。

透传公网 Host 的症状：界面能打开、会话能建、聊天能聊，但一点设置页就整片 403，
错误信息只有 `forbidden` 三个字。

所以 `proxy.mjs` 把 Host 改写成 `127.0.0.1:<port>`。实测三条对照：

| 场景 | 结果 |
|---|---|
| 经网关调 `settings.describe` | 过围栏（只剩 RPC 体格式校验报错） |
| 直连实例 + `Host: mengxu.example.com` | **403 forbidden** |
| 直连实例 + 回环 Host | 过围栏 |

### ② CSRF 防线是搬家，不是拆除

改写 Host 之后 Origin 也得跟着改成回环（否则跟新 Host 对不上，照样 403），
于是 dsh 那半的同源检查一并失效。**替代品在网关这边**，两件事顶上：

1. 会话 cookie 是 `SameSite=Lax`（HTTPS 下还带 `__Host-` 前缀），跨站发起的写
   请求带不上票据；
2. `server.mjs` 的 `assertSameOrigin()`：非幂等方法（POST/PUT/PATCH/DELETE）的
   `Origin` 必须等于 `MENGXU_PUBLIC_ORIGIN`，不匹配直接 403，根本走不到代理。

动这两处任何一处之前，先回来读这段。

### ③ profile 目录既不能共享也不能整个复制

profile（插件清单 + `cordis.patch.yml`）是**运营方的**，所有人应该跑同一套。
但它躺在 `DSH_HOME` 里。

- 整个软链过去 → dsh 在 profile 目录里有写入可能，多实例共享就有竞争；
- `cp -R` 整个目录 → profile 的 `node_modules` 里全是**相对路径软链**
  （`dsh-ark -> ../../../../Desktop/product/comic-studio/plugins/ark`），换个
  目录深度就全指空。

所以是组合拳：**文本配置逐份复制**（约 30KB，各写各的），**`node_modules` 用一条
绝对软链指回模板**。软链解析相对于链接所在的**物理**目录，模板里那些相对链接
照样解析得对。重的 `@deepseek-ai/*` 包本来就在 `comic-studio/node_modules` 里
共享，不参与复制。

副作用是好的：改 `cordis.patch.yml` 或加插件只改模板一处，下次实例启动时逐份
同步过去（`syncProfile()` 每次启动都跑）。

## 配置

全部来自环境变量，**启动时一次性校验完**——门禁悄悄失效是最糟的失败方向，所以
缺一样就拒绝启动，并把缺的名字打出来。

| 变量 | 默认 | 说明 |
|---|---|---|
| `MENGXU_PUBLIC_ORIGIN` | **必填** | `https://mengxu.example.com`。拼微信 `redirect_uri` + 校验 Origin |
| `MENGXU_SESSION_SECRET` | **必填** | ≥32 字符随机串。换掉它 = 所有人重新登录，是紧急下线开关 |
| `WECHAT_OPEN_APPID` / `WECHAT_OPEN_SECRET` | **必填** | 开放平台「网站应用」的凭据（`dev-stub` 下不需要） |
| `MENGXU_AUTH_PROVIDER` | `wechat-open` | 或 `dev-stub`（本地开发桩，见下） |
| `MENGXU_WECHAT_SUBJECT` | `openid` | 或 `unionid`。**一次性决定**——它是 uid 的输入，换字段等于所有人拿到一份空的梦序，必须在第一个用户登录之前定 |
| `MENGXU_GATE_HOST` | `127.0.0.1` | 前面套反代时保持回环 |
| `MENGXU_GATE_PORT` | `3000` | |
| `MENGXU_USERS_ROOT` | `~/.mengxu/users` | 每用户 `DSH_HOME` 的父目录 |
| `MENGXU_TEMPLATE_HOME` | `~/.dsh` | 模板 profile 从这里取 |
| `MENGXU_HARNESS_DIR` | 本仓库 | 实例的 cwd，也是 `@deepseek-ai/dsh` 的解析根 |
| `MENGXU_ALLOWLIST` | `$MENGXU_USERS_ROOT/allowlist.txt` | 准入名单 |
| `MENGXU_OPEN_REGISTRATION` | 未设 | 设成 `1` = 开放注册（**慎用**，见下） |
| `MENGXU_MAX_INSTANCES` | `8` | 并发实例上限 |
| `MENGXU_IDLE_TIMEOUT_MS` | `1800000` | 空闲多久回收（30 分钟） |
| `MENGXU_BOOT_TIMEOUT_MS` | `90000` | 实例起不来算超时 |
| `MENGXU_PORT_BASE` | `31000` | 实例端口段起点 |

透传给实例的密钥（`DEEPSEEK_API_KEY` / `ARK_API_KEY` / `S3_*` / …）是
`config.mjs` 里的 `PASSTHROUGH_ENV_NAMES` **白名单**——网关自己的环境里可能有
部署密钥，不该随手漏进一个会跑 agent、会 spawn ffmpeg 的子进程。加了新的生成
能力记得往那里加一行。

> credentials-local 的四层来源里，**继承的进程环境永远优先且 `writable: false`**。
> 所以在这里注入 = 全员共用运营方的 key，用户在 Settings 里既看不到明文也改不掉。

## 准入名单

**默认关闭准入**：名单文件不存在或为空 = 谁都进不来。跟 `chat-lockdown` 是同一个
姿态、同一个理由——出图出片按张按秒计费，「扫码即用」等于把方舟额度开放给任何
拿到链接的人。

```
# ~/.mengxu/users/allowlist.txt
# 一行一个 openid，# 起头是注释，openid 后面可以跟备注
oX1a2b3c4d5e6f7g8h9i0jKlMnOp   老王
oY9z8y7x6w5v4u3t2s1r0qPoNmLk   小李
```

名单是**每次请求都查**，不是只在登录时查。所以把人从名单里删掉，他手上那张还没
过期的 cookie 会在下一次请求时失效——不用等 7 天。

没在名单里的人扫码后会看到自己的 openid，让他发给你，你加进去即可。

## 本地验证（拿到微信资质之前）

微信开放平台「网站应用」要企业主体 + 300 元/年认证 + 审核，拿到之前整条链路一行
都验证不了。`dev-stub` 让「网关 → 会话 → 每用户实例 → 反代」这四层能先跑通并回归；
微信那半只是把 `exchange()` 换个实现。

```sh
export MENGXU_AUTH_PROVIDER=dev-stub
export MENGXU_GATE_HOST=127.0.0.1
export MENGXU_GATE_PORT=3100
export MENGXU_PUBLIC_ORIGIN=http://127.0.0.1:3100
export MENGXU_SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
export MENGXU_OPEN_REGISTRATION=1
npm run gate
```

打开 <http://127.0.0.1:3100>，填个名字就进。同一个名字 → 同一个 uid → 同一份梦序，
换个名字就是另一份，用来验隔离。

`dev-stub` 被两道**启动期**闸挡着（不是运行期判断）：必须显式选它，且网关必须绑
回环。**不要为了「临时演示一下」去松第二条**——松掉它，梦序就是一个填个名字就能
进、进去就能烧方舟额度的服务。

## 上线还缺的（微信侧）

- [ ] 微信开放平台账号，**企业主体**，300 元/年认证
- [ ] 建「网站应用」并通过审核，拿 AppID / AppSecret
- [ ] 「授权回调域」填 `MENGXU_PUBLIC_ORIGIN` 的 host——填的是**域名**，不带
      scheme、不带端口、不带路径
- [ ] 该域名已 ICP 备案、解析到服务器、配好 TLS

微信侧的三个坑，代码里都挡了，但排查时值得知道：接口出错**照样回 HTTP 200**
（错误在 body 的 `errcode` 里）；跳转 URL 末尾的 `#wechat_redirect` 缺了微信会
拒绝渲染；`code` 只能用一次、5 分钟过期。

## 生产部署

nginx 那一层要转发 upgrade，不然事件流连不上：

```nginx
server {
  listen 443 ssl http2;
  server_name mengxu.example.com;
  # ssl_certificate / ssl_certificate_key ...

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade    $http_upgrade;   # ← 少了这两行事件流就废
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host       $host;
    proxy_read_timeout 3600s;                    # ← 长连接，别按默认 60s 掐
    proxy_buffering off;                         # ← SSE / 流式输出要关缓冲
  }
}
```

systemd：

```ini
[Service]
WorkingDirectory=/srv/comic-studio
ExecStart=/usr/bin/node gateway/server.mjs
EnvironmentFile=/etc/mengxu/gateway.env
Restart=always
KillSignal=SIGINT          # SIGINT 走优雅关闭，会把所有实例一起收掉
TimeoutStopSec=60
```

## 已知限制

- **空闲回收会杀掉后台作业。** 「空闲」= 没有活着的 WebSocket **且** 距上次
  HTTP 请求超过 `MENGXU_IDLE_TIMEOUT_MS`。网关看不见实例内部的作业状态，所以
  用户开着「一键成片」把浏览器关掉、超过时限之后，那次 run 会跟着进程被回收。
  调大超时是目前唯一的缓解手段；真要「后台跑完」，得让工场把作业状态暴露成一个
  网关能探的端点。
- **对象存储是共享的。** `plugins/object-storage/` 那个 MinIO bucket 所有实例共用，
  素材靠随机 id 区分，不是按用户隔离的。要真隔离得给 key 加 uid 前缀。
- **没有配额。** 网关管得住「谁能进」和「同时几个」，管不住「一个人烧多少钱」。
  按用户计费/限额是另一件事。
- **会话票据不能单独吊销。** 无状态签名令牌换来的是「换 secret 即全员下线」这个
  可靠开关，代价是踢单个人得走名单（把 openid 删掉，下次请求即失效）。

## 实测记录

`dev-stub` 下跑通的（2026-08-22，Node v22.23.1）：

| 项 | 结果 |
|---|---|
| 未登录访问 `/` | 200 登录页 |
| 未登录 `/api/*` | 401 JSON（不喂 HTML 给 SPA） |
| 登录 → 建实例 → 代理首页 | 200，`<title>梦序</title>`（品牌插件生效） |
| 特权方法 `settings.describe` 经网关 | 过围栏 |
| 同一方法 + 伪造公网 Host 直连实例 | 403 —— Host 改写的必要性 |
| `/api/events.host` 升级 | 101 |
| `/api/events.mux` 升级 | 101 + 真实下行帧 |
| 无票据升级 | 401 |
| 三个用户 | 三份独立 `comic-studio.db` / `sessions/` / `storages/` |
| 超并发上限 | 回收最久空闲的实例让位 |
| 跨站 POST | 403 |
| 篡改 cookie | 回登录页 |
| 名单外登录 | 403，页面显示自己的 openid |
| 登录后从名单删除 | 下一个请求即失效 |
| 三人**并发**登录、上限 2 | 起 2 个、端口不重复、第三个 503 |
| 同一人重复请求 | 合流到同一实例，不重复 spawn |
| SIGINT | 实例全部回收，无残留进程 |

并发那两行是补出来的：第一版 `acquire()` 先 `await` 再入册，三个人同时登录时
各自都看到"还没满"，上限 2 起了 3 个；端口分配也有同一类竞态（两边都探到同一个
号空着）。现在两处都是**先同步登记再开工**，注释写在 `supervisor.mjs` 的
`acquire()` 和 `#allocatePort()` 上。
