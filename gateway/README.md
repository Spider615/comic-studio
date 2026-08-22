# 梦序网关

dsh 缺的那一层。邮箱登录（密码 / 验证码两条路）+ 一人一份独立的梦序。

dsh 自己在 `dsh-client-connection` 里写得很直白：

> `trustedHosts` is a DNS-rebinding fence, **explicitly not authentication**, so the whole
> configuration plane stays loopback-same-origin **until a real authentication layer exists**.

这个进程就是那一层。

```
       公网 :443（已备案域名 + TLS，nginx / Caddy）
                        │
                        ▼
        ┌────────────────────────────────────────┐
        │  梦序网关  node gateway/server.mjs      │  绑 127.0.0.1
        │                                        │
        │  /auth/password/login → 查名单 → 验口令 │
        │  /auth/email/code     → 查名单 → 发验证码│
        │  /auth/email/verify   → 验码            │
        │  /auth/password       → 设 / 改密码      │
        │  /auth/whoami         → 我是谁（给界面） │
        │  /auth/logout         → 清票据           │
        │  其余一切             → 认票 → 找实例    │
        │                         → 改写 Host 转发 │
        └───────────────┬────────────────────────┘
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

在单实例里按用户分片是走不通的那条路：dsh 的 `/api` 只有一道 Host 围栏，
**没有任何 principal 的概念**，身份要一路穿过 session / storage / workspace /
工场四层服务才能落到数据上——那等于 fork 掉 harness，而官方架构文档明确写着
「不要 fork，在旁边挂插件」。

代价是每个在线用户占一个 Node 进程。实测常驻 RSS 约 40MB（跑 agent 时更高，
ffmpeg 另算），所以 `supervisor.mjs` 里有三样东西缺一不可：并发上限、空闲回收、
超限时**明确的拒绝**而不是无声排队。

## 两条登录路径

```
              ┌─ 邮箱 + 密码 ──────────────────► 进去
              │
  登录页 ─────┤
              │                    intent=login ─► 进去
              └─ 邮箱 → 收验证码 ──┤
                                   intent=password ─► 设密码 ─► 进去
```

**密码是首屏**，因为老用户绝大多数时候走它，它不用等信。

**验证码那条没有被取代**，它同时是三件事的唯一出口：第一次进来（还没有密码）、
忘了密码、以及不想在别人的电脑上敲密码。所以「注册」和「忘记密码」在实现上是
同一条路——都是「验一次邮箱所有权，然后定一个密码」，代码里只有 `intent` 一个
参数的差别。

验完码去设密码那一步靠一张**短时授权票**（`session.mjs` 的 `issueGrant`，15 分钟、
单一用途）。三种候选里选它的理由写在那个函数上面：让挑战多活一会儿等于毁掉验证码
「用一次就废」的性质；给会话票据加一个声明则是让一个描述「刚才那一秒」的事实跟着
票据活七天。

已经登录的人从账号浮层进 `/auth/password` 改密码时，**必须先给当前密码**。少了
这一条，任何拿到一个已登录浏览器的人（借用三十秒的笔记本）就能把密码改掉、把
真正的主人锁在外面。走验证码那条路则不需要——他刚证明过邮箱所有权，那正是
「忘了密码」的出口。

## 密码存在哪，以及为什么不能存在用户 home 里

直觉位置是 `$MENGXU_USERS_ROOT/<uid>/`，跟那个人的其他东西放一起。**不行**：
那个目录就是他那个 dsh 实例的 `$DSH_HOME`，实例进程对它有完整读写权。把口令
哈希放进去 = 租户自己就能把它捞出来慢慢爆破，还能改掉。

所以账号库是一个在所有 home **之外**的单独文件，默认
`$MENGXU_USERS_ROOT/accounts.json`——注意是 homes 的**同级**，不在任何一个里面。
权限 0600，配置校验会拦住把它设进某个 home 的写法。

哈希用 Node 内置的 **scrypt**（N=32768 / r=8 / p=1，一次占 32MB、约 100ms）。
口令是人选的、熵很低，普通哈希在 GPU 上一秒几十亿次，加盐只是让人不能预计算，
挡不住逐个爆破；scrypt 是内存硬的，同样硬件预算下攻击速度掉几个数量级。
参数**逐条记录存**，所以以后调高 N 不会让老记录失效。

在线爆破由失败计数挡：同一邮箱 15 分钟内错 `MENGXU_LOGIN_MAX_FAILURES` 次
（默认 10）之后连**正确的密码也一起拒**——不这么做的话，限速可以靠"猜一个再试
一次真的"绕过去。

## 六位数字凭什么够

一百万种可能，单看熵撑不住暴力猜。撑得住是靠四条一起，**缺一条就漏**：

| | 默认 | 变量 |
|---|---|---|
| ① 短有效期 | 10 分钟 | `MENGXU_CODE_TTL_MS` |
| ② 错几次就整个挑战作废（不是"这次错了再试"） | 5 次 | `MENGXU_CODE_MAX_ATTEMPTS` |
| ③ 一个邮箱同时只有**一份**活的挑战，重发顶掉上一份 | — | 写死 |
| ④ 发送有冷却 + 小时配额 | 60 秒 / 5 次 | `MENGXU_CODE_RESEND_MS` / `MENGXU_CODE_HOURLY_PER_EMAIL` |

四条合起来的上界是「每小时最多 5 × 5 = 25 次猜测」，对着一百万的空间。
**改任何一条之前，回来把这个乘法重算一遍。**

③ 最容易被当成多余的：没有它，攻击者可以在一小时里攒 5 份还活着的挑战并行猜，
②的「5 次」就变成了 25 次，整整乘了一档。`auth/email-code.mjs` 里有一条专门
盯着这件事的回归（「攒码并行猜这条路被堵死」）。

验证码**不能**做成无状态签名令牌塞给客户端——六位数字的哈希到了客户端手上，
离线枚举一百万次就破了，上面四条闸门一条都拦不住。所以挑战是服务端内存态，
网关重启会让正在输码的人重发一次，这是接受的代价。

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

所以 `proxy.mjs` 把 Host 改写成 `127.0.0.1:<port>`。

### ② CSRF 防线是搬家，不是拆除

改写 Host 之后 Origin 也得跟着改成回环（否则跟新 Host 对不上，照样 403），
于是 dsh 那半的同源检查一并失效。**替代品在网关这边**，两件事顶上：

1. 会话 cookie 是 `SameSite=Lax`（HTTPS 下还带 `__Host-` 前缀），跨站发起的写
   请求带不上票据；
2. `server.mjs` 的 `assertSameOrigin()`：非幂等方法（POST/PUT/PATCH/DELETE）的
   `Origin` 必须等于 `MENGXU_PUBLIC_ORIGIN`，不匹配直接 403。

**这一道在路由表里的位置跟微信那版不同**：它现在排在 `/auth/*` **前面**。因为
邮箱登录的两步都是 POST，而且都是需要防跨站发起的写操作——发验证码会真的发一
封信出去，验码会种 cookie。排在后面等于把这两条漏在防线外。

动这三处任何一处之前，先回来读这段。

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
缺一样就拒绝启动，并把缺的名字**一次列全**（不是只报第一个）。

| 变量 | 默认 | 说明 |
|---|---|---|
| `MENGXU_PUBLIC_ORIGIN` | **必填** | `https://mengxu.example.com`。校验 Origin，也写进验证码邮件 |
| `MENGXU_SESSION_SECRET` | **必填** | ≥32 字符随机串。换掉它 = 所有人重新登录，是紧急下线开关 |
| `MENGXU_GATE_HOST` | `127.0.0.1` | 前面套反代时保持回环 |
| `MENGXU_GATE_PORT` | `3000` | |
| `MENGXU_USERS_ROOT` | `~/.mengxu/users` | 每用户 `DSH_HOME` 的父目录 |
| `MENGXU_TEMPLATE_HOME` | `~/.dsh` | 模板 profile 从这里取 |
| `MENGXU_HARNESS_DIR` | 本仓库 | 实例的 cwd，也是 `@deepseek-ai/dsh` 的解析根 |
| `MENGXU_ALLOWLIST` | `$MENGXU_USERS_ROOT/allowlist.txt` | 准入名单 |
| `MENGXU_ACCOUNTS_FILE` | `$MENGXU_USERS_ROOT/accounts.json` | 密码库。**不能**放进任何用户 home |
| `MENGXU_PASSWORD_MIN` | `8` | 密码最短长度（按码点算，中文一个字算一位） |
| `MENGXU_LOGIN_MAX_FAILURES` | `10` | 同一邮箱 15 分钟内错几次就锁 |
| `MENGXU_OPEN_REGISTRATION` | 未设 | 设成 `1` = 开放注册（**慎用**，见下） |
| `MENGXU_MAX_INSTANCES` | `8` | 并发实例上限 |
| `MENGXU_IDLE_TIMEOUT_MS` | `1800000` | 空闲多久回收（30 分钟） |
| `MENGXU_BOOT_TIMEOUT_MS` | `90000` | 实例起不来算超时 |
| `MENGXU_PORT_BASE` | `31000` | 实例端口段起点 |

发信：

| 变量 | 默认 | 说明 |
|---|---|---|
| `MENGXU_MAIL_TRANSPORT` | `smtp` | 或 `console`（本地开发，见下） |
| `MENGXU_SMTP_HOST` | **必填** | `smtp.exmail.qq.com` / `smtp.qq.com` / `smtp.163.com` … |
| `MENGXU_SMTP_PORT` | `465` | |
| `MENGXU_SMTP_SECURITY` | 按端口推断 | `465→implicit`，其余 `→starttls`；`none` 只允许打本机 |
| `MENGXU_SMTP_USER` / `MENGXU_SMTP_PASS` | 要么都给要么都不给 | **口令通常是「授权码」，不是邮箱登录密码** |
| `MENGXU_MAIL_FROM` | `梦序 <$MENGXU_SMTP_USER>` | 多数服务商要求发件人 = 账号 |
| `MENGXU_SMTP_TIMEOUT_MS` | `20000` | |

验证码策略：`MENGXU_CODE_TTL_MS`、`MENGXU_CODE_RESEND_MS`、
`MENGXU_CODE_MAX_ATTEMPTS`、`MENGXU_CODE_HOURLY_PER_EMAIL`、
`MENGXU_CODE_HOURLY_PER_IP`。默认值和它们之间的关系见上面「六位数字凭什么够」。

## 模型密钥必须在网关的环境里

**这一条踩过，值得单独一节。**

`npm run web` 那种单人用法，密钥躺在 `~/.dsh/.credentials.yaml` 里就够了。
走网关之后**不行**：每个用户是一个**全新的空 `DSH_HOME`**，里面没有
`.credentials.yaml`，于是新用户进去第一眼看到的是 dsh 的
「Add an API key to get started」。

正确的做法是把密钥放进**网关进程的环境**（也就是 `.env`）：

```sh
DEEPSEEK_API_KEY=sk-…      # 对话与写剧本
ARK_API_KEY=…              # 出图出片
S3_ENDPOINT=… S3_ACCESS_KEY=… S3_SECRET_KEY=… S3_BUCKET=…
```

`config.mjs` 的 `PASSTHROUGH_ENV_NAMES` 是**白名单**，只有列在里面的名字会被
透给实例。加了新的生成能力记得往那里加一行。

为什么是环境而不是往每个人家里塞一份 `.credentials.yaml`——`dsh-credentials-local`
自己的注释写得很清楚（`lib/index.js:17`）：

```
inherited process environment      (read-only, wins)
> $DSH_HOME/.credentials.yaml      (provider-managed, writable)
```

继承的进程环境**优先级最高且 `writable: false`**。所以在这里注入 =
全员共用运营方那一把，用户在 Settings 里既看不到明文、也改不掉、也删不了。
塞文件则是可写的明文，每个人都能改成自己的、或者读出来。

**`MENGXU_SMTP_*` 不在白名单里，也不该加进去**——实例会跑 agent、会 spawn
ffmpeg，没有任何理由让它够得着运营方的发信口令。

## 用户 home 里的两条道

`prepareHome()` 往新用户的 `DSH_HOME` 里放两样东西，**处理方式刻意不同**，
因为归属不同：

| | 归属 | 同步时机 | 改了模板之后 |
|---|---|---|---|
| `profiles/web/`（插件清单 + `cordis.patch.yml`） | 运营方 | **每次实例启动** | 全员下次启动生效 |
| `settings.yaml`（语言 / 主题 / 默认模型 / 权限预设） | 用户 | **只在首次创建时播一次** | 只影响新用户 |

设置只播一次，是因为它是用户自己的东西：每次覆盖的话，用户把主题改成暗色，
下次实例重启就被打回去了。反过来，不播种的后果也很具体（也是踩过的）：新用户
拿到一份空设置，**界面是英文**（模板里的 `locale.preference: zh` 没跟过来）、
没有默认模型。

所以运营方真要强制某项设置对全员生效、且改了立刻生效，那件事属于 profile
那条道（`cordis.patch.yml`），不属于 `settings.yaml`。

> 模板 `settings.yaml` 里有什么就播什么，包括 `permission.defaultPreset`。
> 本部署里三档权限预设是零差异的（见 `3be9f8c`），所以那一行是个 no-op；
> 换了别的部署要重新想。

`.credentials.yaml` **不**在播种范围内，理由见上一节。

## 发信通道

没有装 nodemailer。`mailer/smtp.mjs` 是一个约 380 行的最小 SMTP 客户端，
零依赖，支持 465 implicit TLS / 587 STARTTLS / AUTH PLAIN / AUTH LOGIN / 不认证。
理由是这件事在这里的形状非常窄（一个收件人、一封纯结构的信、不要附件、不要连接
池），窄到值得自己写，换来「依赖树里没有第三方代码碰得到发信口令」。

代价是协议细节要自己扛，所以它**有回归**（`gateway/test/smtp.mjs`，12 项，
用一台假 SMTP 服务器跑完四条链路 + 各种拒绝路径）。

配好之后先自检，别等第一个用户来告诉你：

```sh
node gateway/server.mjs --mail-test you@example.com
```

它只发一封信就退出，不起服务器、不建实例。失败时会把服务器原话打出来——
那句话通常就是答案（`535 Login fail, please using authorization code to login`
= 你填的是登录密码不是授权码）。

几个常见服务商：

| | host | port | 口令填什么 |
|---|---|---|---|
| 腾讯企业邮 | `smtp.exmail.qq.com` | 465 | 邮箱密码或客户端专用密码 |
| QQ 邮箱 | `smtp.qq.com` | 465 | 设置 → 账号 → 开启 SMTP 后生成的**授权码** |
| 163 邮箱 | `smtp.163.com` | 465 | 客户端**授权码** |
| 阿里云邮件推送 | `smtpdm.aliyun.com` | 465 | 发信地址的 SMTP 密码 |
| Gmail | `smtp.gmail.com` | 587 | **应用专用密码**（需先开两步验证） |

## 登录页只有 30 行 JS，而且是可以不跑的

登录页上有两个倒计时：重发冷却、验证码有效期。它们是**渐进增强**，不是功能。

服务端把两个数渲染进 `data-cooldown-ms` / `data-expires-ms`，页面底部那段内联
脚本把它们变成走字的数字，并在冷却期内禁用「重新发送」。脚本不跑（被禁、被拦、
报错）的话：重发按钮就是可点的（点早了服务端回 429 并明确告诉你还要等多久），
有效期是服务端渲染好的一行静态文字（「10 分钟内有效」）。

**别把登录页做成要靠 JS 才能用的东西。** 它是整个服务的入口，必须在什么都没
加载成功的时候也能把人放进去——这是它跟 dsh 那个 SPA 最大的区别。

倒计时按**绝对时刻**算，不是每秒减一：标签页切到后台时 `setInterval` 会被浏览器
节流到几十秒一次，递减法会越走越慢，显示的数字比真实剩余时间大一截。

被冷却挡住时，服务端**让你留在第二步**（表单里带着 `challenge`），不会把你踢回
填邮箱那一步。踢回去等于「手滑点了一下重发」的代价是「刚收到的码作废、重来」，
而那恰恰是最容易发生的一次误操作。

## 准入名单

**默认关闭准入**：名单文件不存在或为空 = 谁都进不来。跟 `chat-lockdown` 是同一个
姿态、同一个理由——出图出片按张按秒计费，「填个邮箱即用」等于把方舟额度开放给
任何拿到链接的人。

```
# ~/.mengxu/users/allowlist.txt
# 一行一个邮箱，# 起头是注释，邮箱后面可以跟备注
wang@example.com    老王
li@example.com      小李
```

条目**一律按小写比较**（登录时输入的地址也归一化成小写），所以名单里写成
`Wang@Example.com` 照样认得出来。

名单是**每次请求都查**，不是只在登录时查。所以把人从名单里删掉，他手上那张还没
过期的 cookie 会在下一次请求时失效——不用等 7 天。

换成邮箱登录之后，这份名单还多了一重身份：**发信收件人的白名单**。
`handleSendCode` 的顺序是先查准入、再发信，反过来就是一台任何人都能驱动的
开放发信机——用你的域名、烧你的发信额度、脏你的发信信誉。

代价是这构成一个「某个邮箱在不在名单里」的探测面。接受它：不接受就得给未授权
地址也发信，那是个大得多的问题。

## 只有网关这一条路

网关保护的是**它自己转发的那些请求**。`npm run web` 起的裸 `dsh web` 是另一个
进程、另一个端口、另一份 `~/.dsh`——它**没有任何认证**，网关管不着它。所以对外
提供服务的时候，机器上不该同时躺着一个裸 `dsh web`：

```sh
# 看看有没有漏网的
ps aux | grep '[d]sh web'
lsof -nP -iTCP -sTCP:LISTEN | grep node
```

裸实例默认绑 `127.0.0.1`，所以它不是一个远程可达的洞；但它是一个「以为已经上了
门禁、其实旁边还开着一扇门」的洞，尤其是在同一台机器上还跑着别的东西的时候。

`/healthz` 分两档，档位由**有没有票据**决定：

| | 返回 |
|---|---|
| 不带票据（systemd / 负载均衡 / uptime 监控） | `{"ok": true}` |
| 带票据 | 加上发信通道、待验证挑战数、实例清单（uid / 端口 / 空闲时长） |

实例清单是运营信息。套上 nginx 之后 `/healthz` 是**公网可读的**，在线人数、
每个人的 uid、内部端口不该白送给任何人。

## 本地验证（还没配好邮箱的时候）

`MENGXU_MAIL_TRANSPORT=console` 把验证码打进网关日志而不是发出去，让
「网关 → 验证码 → 每用户实例 → 反代」这四层能先跑通并回归。

```sh
export MENGXU_MAIL_TRANSPORT=console
export MENGXU_GATE_HOST=127.0.0.1
export MENGXU_GATE_PORT=3100
export MENGXU_PUBLIC_ORIGIN=http://127.0.0.1:3100
export MENGXU_SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
export MENGXU_MAIL_FROM='梦序 <dev@mengxu.test>'
echo "you@example.com" >> ~/.mengxu/users/allowlist.txt
npm run gate
```

打开 <http://127.0.0.1:3100>，填名单里的邮箱，验证码在终端里。同一个邮箱 →
同一个 uid → 同一份梦序，换个邮箱就是另一份，用来验隔离。

console 通道被一道**启动期**闸挡着：`MENGXU_PUBLIC_ORIGIN` 必须指向回环。
挑这个条件而不是「网关绑回环」，是因为正式部署里网关**本来就**绑回环（前面是
nginx），拿绑定地址当判据等于没判；公开地址是不是 `127.0.0.1`，才真的能区分
开发机和线上。

## 回归

```sh
npm run gate:test
```

三份，分三个进程跑（e2e 那份会 spawn 真实例、绑端口、写临时目录，不该跟纯函数
的单测共用一个进程）：

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `test/unit.mjs` | 58 | 配置校验、邮箱形状与归一化、验证码四条闸门、RFC 5322 信体、scrypt 存取与限速 |
| `test/smtp.mjs` | 12 | 假 SMTP 服务器：implicit / STARTTLS / 两种 AUTH / 多行 EHLO / 拒绝路径 / 超时 / **TLS 证书校验没被关掉** |
| `test/e2e.mjs` | 38 | 真网关 + 真 dsh 实例：完整登录、准入、限流、CSRF、开放重定向、代理、隔离、踢人、`/healthz` 分档、倒计时的两个数、密码登录 / 注册 / 改密码 / 忘记密码 |

## 生产部署

nginx 那一层要转发 upgrade，不然事件流连不上；还要传 `X-Forwarded-For`，
不然按来源限流在反代后面等于失效（所有请求看起来都来自 `127.0.0.1`）：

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
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;   # ← 少了它按来源限流失效
    proxy_read_timeout 3600s;                    # ← 长连接，别按默认 60s 掐
    proxy_buffering off;                         # ← SSE / 流式输出要关缓冲
  }
}
```

网关**只在直连对端是回环时**才信 `X-Forwarded-For`，并且取**最右边**那一跳
（`$proxy_add_x_forwarded_for` 把 nginx 亲眼所见的对端追加在最后，左边的部分
完全由客户端提供、伪造不了任何东西）。这也意味着反代必须跟网关同机。

systemd：

```ini
[Service]
WorkingDirectory=/srv/comic-studio
ExecStart=/usr/bin/node gateway/server.mjs
EnvironmentFile=/etc/mengxu/gateway.env    # SMTP 口令在这里，chmod 600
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
- **会话票据不能单独吊销，改密码也不例外。** 无状态签名令牌换来的是「换 secret
  即全员下线」这个可靠开关，代价是没有一张表可以去删单个票据。所以**改了密码不会
  把其他设备踢下线**——真要这个行为，得加一张会话表，或者在票据里放一个每人一份、
  改密码时轮换的版本号。眼下的替代手段是把人从名单里删一下再加回来（名单每次请求
  都查），或者换掉 `MENGXU_SESSION_SECRET`（全员下线）。
- **验证码挑战是单进程内存态。** 网关重启，正在输码的人要重发一次。真要多进程了，
  这里是第一处需要换成共享存储的——但那时候 `session.mjs` 的 secret 分发和
  `supervisor.mjs` 的端口分配也都得一起想，不是单独换一个文件的事。
- **邮箱本身的安全性就是账号的安全性。** 谁控制了那个邮箱谁就是那个人。这对
  一个按名单邀请的小范围服务是合适的取舍；要更强的，下一步是加第二因素，
  而不是把验证码位数从 6 调到 8。
