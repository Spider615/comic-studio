/**
 * dsh-chat-lockdown —— 这台机器上「对话模式能干什么」的唯一权威。
 *
 * ── 为什么闸门必须在宿主层，而不是在 agent preset 里 ────────────────────
 * 直觉上这该是个 preset 的事：写一个只带无害工具的 preset，设成默认。实测这条
 * 路是**漏的**，原因在 dsh 自己的启动代码 `apps/cli` 的 composeProfile 里：
 *
 *     if (rows.has("agent-presets")) composedOverlays.push({
 *       id: "agent-presets",
 *       config: { ...rows.get("agent-presets")?.config ?? {},
 *                 roots: [{ path: SHIPPED_PRESET_ROOT, trust: "system" }] }
 *     });
 *
 * 它在**所有**补丁层之后无条件覆写 `roots`。也就是说：
 *   · 你没法把 preset 根指到自己的目录（写了也会被这行冲掉）；
 *   · 官方自带的 standard / code / minimal / cordis 永远在名册里删不掉；
 *   · 而 standard 带 bash + 文件读写 + 子 agent。
 *
 * 而 dsh web 没有认证（`dsh-client-connection` 原文：「explicitly not
 * authentication ... until a real authentication layer exists」），建会话时
 * presetId 是请求里带的参数。所以只要 preset 名册还在，任何能连上端口的人都
 * 能指名要 standard，把 shell 拿回去——把界面上的 preset 选择器藏掉毫无用处。
 *
 * 本部署的做法是**整个关掉 preset 名册**（profile patch 里 agent-presets
 * disabled: true；api-proxy 对 `agentPresets === undefined` 是干净降级的），
 * 能力改在宿主层重建。这个插件就是那层重建里管「拒绝」的一半。
 *
 * ── 为什么 guard 而不是 restrict ────────────────────────────────────────
 * `ctx.tools.restrict()` 是 **scope-only** 的（"Restrict global tools for the
 * calling agent scope"），只能从 agent 侧调；而 guard 官方明确写着
 *
 *     A plain-context guard applies globally
 *
 * ——从宿主层注册一次，覆盖这个进程里的每一个 agent，不管它是怎么组出来的。
 * 而且 guard 是**单调拒绝**的（"no guard can force-allow a call another guard
 * denied"），后加的监听器翻不了案。这正是能力边界该有的性质。
 *
 * ── 白名单，不是黑名单 ──────────────────────────────────────────────────
 * `allow` 没配 = 什么都不放行。将来谁往宿主层挂一个带工具的插件，默认在门外，
 * 不用回来改这里——要放行必须显式写进部署配置。
 */

export const name = 'dsh-chat-lockdown'

// tools：guard 挂在它上面。systemPrompt：用来抑制运行时快照（见下）。
export const inject = ['tools', 'systemPrompt']

export function apply(ctx, config) {
  const allow = new Set(config?.allow ?? [])

  ctx.effect(() => ctx.tools.guard((execution) => {
    if (allow.has(execution.name)) return undefined
    return `工具 ${execution.name} 在本部署中不可用。`
      + '这台机器上的助手只能操作短剧工场，没有终端和文件系统访问。'
  }), 'chat-lockdown.guard()')

  // 运行时快照里有沙箱策略那一行，会把会话工作目录的绝对路径写进 system
  // prompt。preset 里能用 dsh-persona 的 includeRuntimeContext: false 关掉它，
  // 但我们没有 preset 了，所以直接调服务上的同一个开关。
  ctx.effect(() => ctx.systemPrompt.suppressRuntimeContext(), 'chat-lockdown.suppressRuntimeContext()')

  if (allow.size === 0) {
    console.warn('[chat-lockdown] ⚠️ 白名单为空——所有工具调用都会被拒绝。检查 profile 补丁里的 chat-lockdown.allow。')
  } else {
    console.log(`[chat-lockdown] 全局工具闸门已装：放行 ${allow.size} 个（${[...allow].join(', ')}），其余一律拒绝`)
  }
}
