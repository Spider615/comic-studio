import { Context } from '@deepseek-ai/cordis'
import { ComicStudioService } from './service.js'
import { installMediaRoute } from './media-route.js'

export const name = 'comic-studio'

// webServer：成片 MP4 与本地留存的素材都是本机文件，浏览器只能通过
// 一条只读 HTTP 路由看到它们（见 media-route.ts）。
export const inject = ['llm', 'webServer']

export function apply(ctx: Context) {
  ctx.plugin(ComicStudioService)
  ctx.effect(() => installMediaRoute(ctx))
  console.log('[dsh-comic-studio] plugin loaded')
}
