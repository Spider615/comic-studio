import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'hello-plugin'

// inject 让 Cordis 等工具注册表就绪后再加载本插件。
export const inject = ['tools']

export function apply(ctx) {
  console.log('[hello-plugin] plugin loaded!')

  // ctx.tools.register 的注册是「可回收的 effect」——插件卸载时自动注销，
  // 不需要手写 unregister。
  ctx.tools.register(defineTool({
    name: 'greet',
    description: 'Greet someone by name.',
    parameters: {
      name: { type: 'string', required: true, description: 'The name to greet' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args) {
      return `Hello, ${args.name}! —— 来自本地二开插件 dsh-hello-plugin`
    },
  }))
}
