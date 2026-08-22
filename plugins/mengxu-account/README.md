# dsh-mengxu-account

侧边栏底部那个账号入口：显示当前登录的邮箱，点开是「设置 / 修改密码」和「退出登录」。

登录本身是[梦序网关](../../gateway/README.md)的事，dsh 自己没有身份概念。这个插件
只负责把入口长在界面里。

## 为什么是插件，不是网关往 HTML 里塞

网关只能在 dsh 外面转发请求。往代理回来的 HTML 里注入一个浮层是做得到的，但那是
**贴上去**的：位置靠猜、样式跟主题脱节、dsh 换个版本就可能错位。

官方给这种东西留了座位——`sidebar.footer.action`，契约原文「Optional actions
beside Settings at the sidebar foot」，list 型槽，可以多家共存。走这个接缝，
按钮跟「设置」那一行是同一套几何和同一批设计令牌。

## 两半各做什么

| | 做的事 |
|---|---|
| `index.js`（宿主） | 读三个环境变量，用 `webServer.tapIndex()` 把它们写进 `index.html` 的一个全局 |
| `lib/client.js`（浏览器） | 占 `sidebar.footer.action`，渲染触发行和浮层 |

环境变量由网关 spawn 实例时注入（`gateway/supervisor.mjs`）：

```
MENGXU_LOGOUT_PATH=/auth/logout
MENGXU_WHOAMI_PATH=/auth/whoami
MENGXU_PASSWORD_PATH=/auth/password
```

**没有 `MENGXU_LOGOUT_PATH` 时两半都直接返回**，界面上不会多出任何东西。所以
`npm run web` 那种单人本地跑法不受影响，也不会出现一个点了会 404 的按钮。

## 邮箱是从网关拿的，不经过实例

浮层里显示的邮箱**不是**从上面那些环境变量来的——传下来的全是路径，一个字节的
账号信息都没有。

浏览器拿着同一个会话 cookie 直接请求 `/auth/whoami`，那条路由在**网关**就被接下
来了（登录相关的路由排在代理之前），压根到不了这个 dsh 实例。

这么绕一圈是为了守住一条既定的性质：`gateway/users.mjs` 的 `uidFor()` 专门解释
过，真实邮箱不该出现在文件路径、日志和 `ps` 的输出里。为了少一次往返而把它塞进
子进程环境，是拿一条性质换一点方便。

## 几个实现细节

- **图标是内联 SVG。** 官方的 `@deepseek-ai/dsh-client-ui-primitives` 是 shell 的
  platform module（可以直接 `require`），但那 70 枚图标里没有退出/登出那一枚
  （exit / logout / signout / power / door / arrow 全部落空）。所以照
  `dsh-mengxu-brand` 内联主标路径的做法自己画，同样的 16px 画板、1.5 线宽。
- **颜色全用 `--dsw-alias-*` 设计令牌**，亮暗主题自动跟随。用的每一个都是侧边栏
  自己 CSS 里在用的，不会出现「拼错了、于是颜色悄悄退化成透明」。这些令牌是主题
  插件**运行时**注入的，在 `dist/assets/*.css` 里 grep 不到——要确认拼对没有，
  只能在浏览器里 `getComputedStyle(document.body).getPropertyValue(...)`。
- **触发行的几何是量出来的，不是估的**：高 42、圆角 12、padding `0 10px 0 8px`、
  gap 8、字号 14。其中 `margin: 0 -2px` 加 `width: calc(100% + 4px)` 那一对最容易
  漏——侧边栏根有 12px 横向内边距，而「设置」那一行用负边距溢出回去，不跟着溢出
  就会差 4px。
- **浮层往上开。** 它挂在侧边栏最底下，往下开会被窗口下沿裁掉。收起态（56px 轨道）
  改成往右开。
- **Esc 和点击外部都能收起。** 只做其中一个，用起来都会让人觉得「关不掉」。

## 改完怎么验

`lib/client.js` 改完不用重启服务，`dsh-client-hmr` 会推 `rebuilt`，浏览器自动热
重载。要眼见为实（含设计令牌有没有解析、浮层有没有越界），用 playwright 跑一遍，
方法见仓库的验证脚本。
