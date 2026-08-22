/**
 * 会话归档的查看与还原 —— 补上 dsh 缺的那一半。
 *
 * dsh 的「归档」是单向的：`WorkspaceRegistry` 只有 `archiveSession()`（往
 * `global.archivedSessionIds` 里追加），没有任何反向方法，API 网关也只暴露了
 * `workspace.archiveSession`。整个代码库里 `unarchive` 只出现在一句注释里：
 * 「a *future* unarchive restores its position」。
 *
 * 但归档本身不删任何东西——会话日志原地不动，工作区记账槽位也保留（官方注释：
 * 「an archived session keeps its `sessionIds` slot so unarchiving restores its
 * position」）。真正让它消失的只是前端的一个过滤：
 *
 *     sessionVisible(s, current, archived) => ... && !archived.has(s.id) && ...
 *
 * 所以还原 = 把 id 从那个数组里拿掉。这个脚本就干这件事。
 *
 * ⚠️ 必须先停服。跑着的 dsh 把这份状态持在内存里（`requireState()`），退出时会
 * 回写，直接改文件会被它覆盖掉。脚本会检测端口并拒绝在服务运行时写入。
 *
 * 用法：
 *   npm run sessions            列出已归档的会话（带标题和路径）
 *   npm run sessions restore <id|all>   还原（需先停服，之后重启生效）
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createConnection } from 'node:net'

const DSH_HOME = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const STORE = join(DSH_HOME, 'storages', 'workspace.json')
const CACHE = join(DSH_HOME, 'storages', 'session_projcache.json')
const SESSIONS = join(DSH_HOME, 'sessions')

/** 服务在跑就不许写——否则退出时的回写会盖掉这次修改。 */
function portBusy(port) {
  return new Promise((resolve) => {
    const sock = createConnection({ port, host: '127.0.0.1' })
    const done = (v) => { sock.destroy(); resolve(v) }
    sock.once('connect', () => done(true))
    sock.once('error', () => done(false))
    setTimeout(() => done(false), 800)
  })
}

/** 会话标题住在投影缓存里，不在日志里——所以列表要从这儿取。 */
function titles() {
  if (!existsSync(CACHE)) return {}
  try {
    const cache = JSON.parse(readFileSync(CACHE, 'utf8'))
    const out = {}
    for (const [id, row] of Object.entries(cache.tables?.sessions ?? {})) {
      out[id] = { title: row.rows?.title?.value ?? row.rows?.title, cwd: row.identity?.cwd }
    }
    return out
  } catch { return {} }
}

/** 磁盘上这条会话的日志有多大——用来说明「内容还在」。 */
function logSize(id) {
  if (!existsSync(SESSIONS)) return null
  for (const dir of readdirSync(SESSIONS)) {
    const f = join(SESSIONS, dir, id, 'session.jsonl.zstd')
    if (existsSync(f)) return { bytes: statSync(f).size, dir }
  }
  return null
}

function load() {
  if (!existsSync(STORE)) {
    console.error(`找不到 ${STORE}——DSH_HOME 对吗？`)
    process.exit(1)
  }
  return JSON.parse(readFileSync(STORE, 'utf8'))
}

function list() {
  const doc = load()
  const ids = doc.global?.archivedSessionIds ?? []
  if (ids.length === 0) { console.log('没有已归档的会话。'); return }
  const meta = titles()
  console.log(`已归档 ${ids.length} 条：\n`)
  for (const id of ids) {
    const m = meta[id] ?? {}
    const log = logSize(id)
    console.log(`  ${id}`)
    console.log(`    标题：${m.title ?? '(投影缓存里没有，前端会回落成目录名)'}`)
    console.log(`    目录：${m.cwd ?? '(未知)'}`)
    console.log(`    日志：${log ? `${log.bytes} 字节，完整保留` : '⚠️ 磁盘上找不到日志'}`)
    console.log()
  }
  console.log('还原：npm run sessions restore <id>   （或 all）')
}

async function restore(target) {
  if (await portBusy(3080)) {
    console.error('❌ dsh 还在 127.0.0.1:3080 上跑。')
    console.error('   它把这份状态持在内存里，退出时会回写覆盖掉这次修改。')
    console.error('   先停掉服务再跑这个命令，然后重启。')
    process.exit(1)
  }
  const doc = load()
  const before = doc.global?.archivedSessionIds ?? []
  if (before.length === 0) { console.log('本来就没有已归档的会话。'); return }

  const after = target === 'all' ? [] : before.filter((id) => id !== target)
  if (target !== 'all' && after.length === before.length) {
    console.error(`❌ 归档列表里没有 "${target}"。先跑 npm run sessions 看看有哪些。`)
    process.exit(1)
  }

  doc.global.archivedSessionIds = after
  writeFileSync(STORE, JSON.stringify(doc, null, 2) + '\n')
  const n = before.length - after.length
  console.log(`✅ 已还原 ${n} 条：`)
  for (const id of before.filter((id) => !after.includes(id))) console.log(`   ${id}`)
  console.log('\n重启 dsh 后生效（workspace.json 只在启动时读一次）：npm run web')
}

const [cmd, arg] = process.argv.slice(2)
if (cmd === 'restore') {
  if (arg === undefined) { console.error('用法：npm run sessions restore <id|all>'); process.exit(1) }
  await restore(arg)
} else {
  list()
}
