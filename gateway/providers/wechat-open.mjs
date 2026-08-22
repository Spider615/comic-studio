/**
 * 微信开放平台「网站应用」扫码登录（OAuth2, scope=snsapi_login）。
 *
 * 三步：
 *   1. 把浏览器送到 open.weixin.qq.com 的扫码页，带上 appid / redirect_uri /
 *      state；
 *   2. 用户手机扫码确认后，微信把浏览器打回 redirect_uri?code=..&state=..；
 *   3. 拿 code 去换 access_token，响应里带 openid / unionid，那才是身份。
 *
 * ── 部署前提（拿不到就跑不通，没有变通） ──────────────────────────────
 *   · 微信开放平台账号（企业主体，300 元/年认证），且「网站应用」审核通过，
 *     拿到 AppID / AppSecret；
 *   · 「授权回调域」里填的域名，必须覆盖 MENGXU_PUBLIC_ORIGIN 的 host；
 *     填的是**域名**，不带 scheme、不带端口、不带路径；
 *   · 该域名要能公网访问（微信服务器不需要回连，但用户浏览器要跳得过去），
 *     实践上意味着已 ICP 备案。
 *
 * ── 几个容易被坑的点 ──────────────────────────────────────────────────
 *   · 微信的接口出错时**照样回 HTTP 200**，错误在 body 的 errcode 里。只看
 *     状态码等于不检查。
 *   · 跳转 URL 末尾的 `#wechat_redirect` 是必需的，缺了微信会拒绝渲染。
 *   · redirect_uri 必须整体 urlEncode 一次。
 *   · code 只能用一次，5 分钟过期。
 */

const AUTHORIZE = 'https://open.weixin.qq.com/connect/qrconnect'
const ACCESS_TOKEN = 'https://api.weixin.qq.com/sns/oauth2/access_token'
const USERINFO = 'https://api.weixin.qq.com/sns/userinfo'

/** 微信接口超时。它偶尔会很慢，但挂着不返回比报错更糟。 */
const TIMEOUT_MS = 8_000

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`微信接口 HTTP ${response.status}`)
  const body = await response.json()
  // 微信出错时状态码仍是 200，错误只在 body 里。
  if (body?.errcode) throw new Error(`微信接口报错 errcode=${body.errcode} errmsg=${body.errmsg ?? ''}`)
  return body
}

export const id = 'wechat-open'

/** 登录页上按钮的文案。 */
export const label = '微信扫码登录'

/**
 * 拼扫码页地址。
 * @param config 网关配置。
 * @param state 已签名的 state 令牌。
 */
export function authorizeUrl(config, state) {
  const query = new URLSearchParams({
    appid: config.wechat.appId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'snsapi_login',
    state,
  })
  // URLSearchParams 已经把 redirect_uri 编码好了；`#wechat_redirect` 必须在最后。
  return `${AUTHORIZE}?${query}#wechat_redirect`
}

/**
 * 用回调里的 code 换身份。
 * @param config 网关配置。
 * @param query 回调 URL 的查询参数。
 * @returns { sub, name } —— sub 是稳定标识，用来算 uid。
 * @throws 用户取消授权、code 失效、appsecret 不对等一切情况。
 */
export async function exchange(config, query) {
  const code = query.get('code')
  if (!code) {
    // 用户在扫码页点了取消时，微信只回一个不带 code 的跳转。
    throw new Error('微信没有返回 code —— 通常是用户取消了授权')
  }

  const token = await getJson(`${ACCESS_TOKEN}?${new URLSearchParams({
    appid: config.wechat.appId,
    secret: config.wechat.appSecret,
    code,
    grant_type: 'authorization_code',
  })}`)

  // 选哪个字段当身份，是**一次性**决定：换一个字段 = 所有人的 uid 全变 =
  // 每个人都拿到一份空的梦序。所以缺了就直接失败，绝不悄悄回退到另一个。
  const field = config.wechat.subject
  const sub = token[field]
  if (typeof sub !== 'string' || !sub) {
    throw new Error(`微信没有返回 ${field}（MENGXU_WECHAT_SUBJECT）。返回字段：${Object.keys(token).join(', ')}`)
  }

  // 昵称纯装饰，拉不到就算了，不该因此挡住登录。
  let name = ''
  try {
    const profile = await getJson(`${USERINFO}?${new URLSearchParams({
      access_token: token.access_token,
      openid: token.openid,
      lang: 'zh_CN',
    })}`)
    if (typeof profile.nickname === 'string') name = profile.nickname
  } catch (error) {
    console.warn(`[gate] 拉取微信昵称失败（不影响登录）：${error.message}`)
  }

  return { sub, name }
}
