/**
 * 本地开发桩 —— **不做任何身份校验**：填个名字就当你是那个人。
 *
 * 存在的理由：微信开放平台的「网站应用」要企业资质 + 300 元/年认证 + 审核，
 * 拿到之前整条链路一行都验证不了。这个桩让「网关 → 会话 → 每用户实例 → 反代」
 * 这四层能先在本机跑通并回归，微信那半只是把 exchange() 换个实现。
 *
 * 它被两道闸挡着，两道都在 config.mjs 里，是**启动期**拒绝而不是运行期判断：
 *   1. 必须显式设 MENGXU_AUTH_PROVIDER=dev-stub（默认是 wechat-open）；
 *   2. 网关必须绑在 127.0.0.1（绑 0.0.0.0 时直接拒绝启动）。
 *
 * 不要为了"临时演示一下"去松第 2 条。松掉它，梦序就是一个任何人填个名字
 * 就能进、进去就能烧方舟额度的服务。
 */

export const id = 'dev-stub'

export const label = '本地登录（开发桩，无校验）'

/**
 * 不跳外部站点，直接回到本站的回调地址，把用户填的名字当 code 带上。
 * @param params /auth/login 上的查询参数；登录页的表单把名字放在 name 里。
 */
export function authorizeUrl(config, state, params) {
  const query = new URLSearchParams({ code: (params?.get('name') ?? '').trim(), state })
  return `${config.publicOrigin}/auth/callback?${query}`
}

/**
 * 「换取身份」：把用户填的名字直接当作稳定标识。
 *
 * 同一个名字 → 同一个 sub → 同一个 uid → 同一份梦序，所以本地反复登录能拿回
 * 上次的项目，这正是要验证的东西。
 */
export async function exchange(config, query) {
  const raw = (query.get('code') ?? '').trim()
  if (!raw) throw new Error('开发桩需要一个名字')
  if (raw.length > 64) throw new Error('名字太长')
  return { sub: `dev:${raw}`, name: raw }
}
