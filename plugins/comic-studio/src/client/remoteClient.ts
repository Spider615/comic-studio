// 裸 RPC 客户端：不经过 typert $mount（单包内自挂载 + inject 声明会死锁），
// 直接走 connection.rpc.call('/api', endpoint, payload) —— 官方 RemoteNamespace
// 服务内部正是这样调用（dsh-api-gateway client.js installDirect：endpoint =
// `${namespace}/${method}`，payload = { args: { request: <值> } }）。
// 服务端严格模式（typert.host.js 的 host facemodel）负责参数/结果校验，
// 客户端这里只做端点转发与错误解包。
import type { StudioApi } from './StudioView.js'

type RpcResult = { ok: true; value: unknown } | { ok: false; error: unknown }

const METHODS_WITHOUT_ARGS = new Set(['envStatus', 'projectList'])

export function makeStudioApi(ctx: any): StudioApi {
  const call = async (method: string, request?: unknown): Promise<any> => {
    const payload = METHODS_WITHOUT_ARGS.has(method)
      ? { args: {} }
      : { args: { request } }
    const r: RpcResult = await ctx.connection.rpc.call('/api', `comicStudio/${method}`, payload)
    if (!r.ok) throw new Error(String(r.error))
    return r.value
  }
  return {
    envStatus: () => call('envStatus'),
    // 项目 = 一部剧
    projectList: () => call('projectList'),
    projectCreate: (request) => call('projectCreate', request),
    projectRename: (request) => call('projectRename', request),
    projectDelete: (request) => call('projectDelete', request),
    projectDuplicate: (request) => call('projectDuplicate', request),
    projectGet: (request) => call('projectGet', request),
    projectSave: (request) => call('projectSave', request),
    projectBibleGenerate: (request) => call('projectBibleGenerate', request),
    // 一条龙：剧集 → 剧本 →（可选）出图出片成片。后台顺序跑，前端轮询。
    autopilotStart: (request) => call('autopilotStart', request),
    autopilotStatus: (request) => call('autopilotStatus', request),
    autopilotPause: (request) => call('autopilotPause', request),
    autopilotResume: (request) => call('autopilotResume', request),
    autopilotCancel: (request) => call('autopilotCancel', request),
    // 剧集 = 第 N 集
    episodeCreate: (request) => call('episodeCreate', request),
    episodeDelete: (request) => call('episodeDelete', request),
    episodeRename: (request) => call('episodeRename', request),
    episodeScriptGenerate: (request) => call('episodeScriptGenerate', request),
    episodeSetResolution: (request) => call('episodeSetResolution', request),
    episodeStoryboardGet: (request) => call('episodeStoryboardGet', request),
    episodeStoryboardSave: (request) => call('episodeStoryboardSave', request),
    // 生成运行
    runStart: (request) => call('runStart', request),
    runCancel: (request) => call('runCancel', request),
    runPause: (request) => call('runPause', request),
    runResume: (request) => call('runResume', request),
    runStatus: (request) => call('runStatus', request),
    shotRetry: (request) => call('shotRetry', request),
  }
}
