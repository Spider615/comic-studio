/* dsh-comic-studio 的 Host FaceModel。
 *
 * 与 typert.remote-client.js 对称，共用 ./typert.contract.js 里的 schema 与
 * descriptor。加载器（dsh-typert-loader）import 本包的 `./typert` 导出，校验
 * 这份 manifest 后注册进 `ctx.typert.local`，网关随即对这些端点切换到严格分发。
 * service key、namespace、方法名与每个参数的 wire 字段都必须与 src/service.ts
 * 保持一致。
 */
import { INVOCATIONS, MODEL, PKG } from './typert.contract.js'

export const TYPERT = {
  package: PKG,
  face: 'host',
  schemas: [],
  invocations: INVOCATIONS,
  model: MODEL,
}
