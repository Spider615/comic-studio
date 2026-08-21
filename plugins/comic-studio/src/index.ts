import { Context } from '@deepseek-ai/cordis'
import { ComicStudioService } from './service.js'

export const name = 'comic-studio'

export const inject = ['llm']

export function apply(ctx: Context) {
  ctx.plugin(ComicStudioService)
  console.log('[dsh-comic-studio] plugin loaded')
}
