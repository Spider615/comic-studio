/* dsh-comic-studio 的 Client 端 Remote 契约。
 *
 * 形状与 @deepseek-ai/dsh-typert-generator 从 Host FaceModel 生成的产物一致。
 * schema 与 descriptor 全部来自 ./typert.contract.js —— Host 半边
 * （typert.host.js）读的是同一个模块，两边不可能再走岔。
 */
import { INVOCATIONS, PKG } from './typert.contract.js'

export const TYPERT_REMOTE = {
  package: PKG,
  descriptors: INVOCATIONS,
}

export default TYPERT_REMOTE
