/**
 * 三份回归一起跑。`npm run gate:test`。
 *
 * 分成三个进程而不是一个：e2e 那份会 spawn 真的 dsh 实例、会绑端口、会往
 * 临时目录里写东西，跟纯函数的单测混在一个进程里，一个泄漏的定时器就能让
 * 另外两份的结果变得可疑。
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const HERE = import.meta.dirname
const SUITES = [
  ['单元（配置 / 邮箱 / 验证码 / 信体）', 'unit.mjs'],
  ['计量（价目表 / 账本 / 计量代理）', 'meter.mjs'],
  ['资产库（workflow 版本 / 状态机 / 预设）', 'assets.mjs'],
  ['工作流解析（参数提取 / manifest / RunningHub 契约）', 'workflow.mjs'],
  ['步骤块（端口推断 / 编译器 / 吸附规则）', 'blocks.mjs'],
  ['语义意图（意图推导 / 嗅族 / 填空骨架 / 面板分区）', 'intents.mjs'],
  ['画布运行路径（多入边 / 必填口 / 顺序无关）', 'canvas.mjs'],
  ['画布前端（空口计算 / 菜单选口 / 连边）', 'canvas-ui.mjs'],
  ['SMTP 协议（假服务器）', 'smtp.mjs'],
  ['端到端（真网关 + 真 dsh 实例，约 1 分钟）', 'e2e.mjs'],
  ['端到端计量（真实例 + 假上游，验证账真的记下来了）', 'meter-e2e.mjs'],
]

let failed = 0
for (const [label, file] of SUITES) {
  console.log(`\n\x1b[1m━━ ${label} ━━\x1b[0m`)
  const { status } = spawnSync(process.execPath, [join(HERE, file)], { stdio: 'inherit' })
  if (status !== 0) failed += 1
}

console.log(failed ? `\n\x1b[31m${failed} 份回归有失败\x1b[0m\n` : '\n\x1b[32m全部通过\x1b[0m\n')
process.exit(failed ? 1 : 0)
