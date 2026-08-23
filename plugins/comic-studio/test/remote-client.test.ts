import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeStudioApi } from '../src/client/remoteClient.ts'
import { INVOCATIONS } from '../typert.contract.js'

/**
 * 守住一个静默的空洞：tsconfig.json 把 `src/client` 整个 exclude 掉了，client
 * 只经 esbuild 打包、不过 tsc。于是 StudioApi 接口里声明了方法、remoteClient
 * 的转发表里漏写，**编译期一个字都不会报**——直到用户在界面上点到它，
 * 才会以 "xxx is not a function" 的形式炸出来。
 *
 * 所以这里在测试里做类型检查做不到的事：契约里注册了的方法，转发表里必须有。
 */
test('契约里的每个 RPC 方法，client 转发表里都要有', () => {
  const api = makeStudioApi({ connection: { rpc: { call: async () => ({ ok: true, value: null }) } } }) as Record<string, unknown>
  const declared = INVOCATIONS.map((i: any) => i.method ?? i.name).filter(Boolean) as string[]
  assert.ok(declared.length > 0, '契约里一个方法都没读到，说明这个测试自己坏了')
  const missing = declared.filter((m) => typeof api[m] !== 'function')
  assert.deepEqual(missing, [], `client 转发表缺这些方法：${missing.join(', ')}`)
})
