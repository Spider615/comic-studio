/**
 * 开机备好一个工作区，好让用户不用点「Choose workspace」。
 *
 * ── 为什么需要它 ────────────────────────────────────────────────────────
 * dsh 的对话输入框在没有工作区时是只读的（placeholder 就是 "Choose a workspace
 * to start"），而且这不只是前端的事——官方注释写得很清楚：
 *
 *     This is an affordance, not enforcement: the Host refuses a prompt it
 *     cannot route regardless of what any client disables.
 *
 * 所以「去掉工作区选择」不能靠藏按钮，只能**替用户把工作区准备好**。
 *
 * ── 为什么指向工场自己的目录 ────────────────────────────────────────────
 * 会话的 cwd 只有在 agent 有文件工具时才有意义，而对话 preset 一个都没有，
 * 所以这个目录对模型是完全惰性的。既然要挑一个，就挑工场自己的
 * `$DSH_HOME/comic-studio/workspace/`：它归工场管、天生是空的、不会像
 * process.cwd() 那样正好是你的源码仓库（那样 `@` 引用和任何将来加回来的
 * 文件工具都会直接对着源码）。
 *
 * ── 幂等 ────────────────────────────────────────────────────────────────
 * `workspaceRegistry.create()` 官方语义是「the existing or newly durable
 * workspace」——同一个规范化路径重复调只会拿回同一条记录，所以每次启动都跑
 * 一遍是安全的，不会在侧边栏堆出一排同名工作区。
 */
import type { Context } from '@deepseek-ai/cordis'
import { mkdir } from 'node:fs/promises'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'

/** 注册表的最小面：只列本文件用到的那一个方法。 */
interface WorkspaceRegistryLike {
  create(path: string, title?: string): Promise<{ id: string }>
}

/** 备好的工作区在侧边栏里叫什么。 */
export const CHAT_WORKSPACE_TITLE = '短剧工场'

export async function ensureChatWorkspace(ctx: Context): Promise<void> {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
  if (!registry) return

  // create() 要求目录已存在，所以先建。recursive 让重复启动不报错。
  const root = dshHomePath('comic-studio', 'workspace')
  await mkdir(root, { recursive: true })

  const ws = await registry.create(root, CHAT_WORKSPACE_TITLE)
  console.log(`[dsh-comic-studio] 对话工作区就绪：${CHAT_WORKSPACE_TITLE}（${root}），用户无需再选`)
  void ws
}
