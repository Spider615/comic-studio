import { Context } from '@deepseek-ai/cordis'
import { ComicStudioService } from './service.js'
import { installMediaRoute } from './media-route.js'
import { installStudioTools } from './studio-tools.js'
import { installJobNotices } from './jobs.js'
import { ensureChatWorkspace } from './chat-workspace.js'

export const name = 'comic-studio'

// webServer：成片 MP4 与本地留存的素材都是本机文件，浏览器只能通过
// 一条只读 HTTP 路由看到它们（见 media-route.ts）。
export const inject = ['llm', 'webServer']

export function apply(ctx: Context) {
  ctx.plugin(ComicStudioService)
  ctx.effect(() => installMediaRoute(ctx))

  // 模型可见的工场工具。单独 inject 而不是直接调：`tools` 在某些组合里可能
  // 不存在（比如只跑服务端的 profile），而 comicStudio 是上面 ctx.plugin 之后
  // 才发布的——两个都等到了再装，装不上就整块不装，不会让 apply 因为一个可选
  // 能力而失败。
  ctx.inject(['tools', 'comicStudio'], (toolCtx) => { installStudioTools(toolCtx) })

  // 后台任务跑完主动把结果送回发起它的会话（见 jobs.ts）。`jobs` 是官方的
  // 后台作业注册表，本部署里由 dsh-base 提供；万一某个组合没挂，任务照跑，
  // 只是不会自己来敲门——所以是 inject 而不是硬依赖。
  ctx.inject(['jobs'], (jobCtx) => { installJobNotices(jobCtx) })

  // 备好对话用的工作区，省掉用户点「Choose workspace」那一步（见 chat-workspace.ts）。
  // 失败只警告不抛：工作区是体验问题，不该把整个插件拖挂。
  ctx.inject(['workspaceRegistry'], (wsCtx) => {
    void ensureChatWorkspace(wsCtx).catch((e: unknown) => {
      console.warn('[dsh-comic-studio] 对话工作区准备失败，用户仍需手动选择：', e)
    })
  })

  console.log('[dsh-comic-studio] plugin loaded')
}
