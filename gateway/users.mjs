/**
 * 用户目录与准入。
 *
 * ── 「每人独立」是怎么做到的 ──────────────────────────────────────────
 * 一行 dsh 源码都没改。原因是 `$DSH_HOME` 是 harness 的**单根**：会话
 * （sessions/）、工作区与投影（storages/）、凭据（.credentials.yaml）、设置
 * （settings.yaml）、以及短剧工场自己的整个世界（comic-studio/ 下的 SQLite
 * 库和媒体文件）全都挂在它下面。给每个人一个 DSH_HOME，就等于给每个人一份
 * 完整的梦序。
 *
 * ── profile 目录怎么处理 ──────────────────────────────────────────────
 * profile（插件清单 + 配置补丁）是**运营方的**，不是用户的，所有人应该跑同一
 * 套插件。但它躺在 DSH_HOME 里，于是要处理一下。
 *
 * 直觉做法是把整个 profiles/ 目录软链到模板那份。不行——dsh 在 profile 目录
 * 里有写入的可能，多个实例共享一份就有竞争。
 *
 * 另一个直觉做法是 `cp -R` 整个 profiles/。也不行——profile 的 node_modules
 * 里全是 **相对路径软链**：
 *     dsh-ark -> ../../../../Desktop/product/comic-studio/plugins/ark
 * 复制到另一个深度的目录，这些相对链接会全部指向不存在的地方。
 *
 * 所以是两者的组合：**文本配置逐份复制**（一共 30KB 左右，各写各的，没有
 * 竞争），**node_modules 用一条绝对软链指回模板**。软链解析是相对于链接所在
 * 的**物理**目录的，所以模板里那些相对链接照样解析得对。重的
 * `@deepseek-ai/*` 包本来就在 comic-studio/node_modules 里共享，不参与复制。
 *
 * 副作用是好的：改 cordis.patch.yml 或加插件，只改模板一处，下次实例启动时
 * 逐份同步过去（syncProfile 每次启动都跑）。
 */
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile, symlink, readlink, lstat, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/** 只管这一个 profile —— 网关跑的就是 web。 */
const PROFILE = 'web'

/**
 * 稳定标识 → 内部 uid。
 *
 * 不直接拿 openid 当目录名：openid 是微信侧的用户标识，让它出现在文件路径、
 * 日志和进程列表里没有任何好处。哈希里掺 secret，所以换 secret 会换掉所有
 * uid——那会让老目录变成孤儿而不是被误读成别人的，这是安全的方向。
 * @param sub 身份提供方给的稳定标识。
 * @param secret 网关签名密钥。
 * @returns 16 位十六进制。
 */
export function uidFor(sub, secret) {
  return createHash('sha256').update(`${secret} ${sub}`).digest('hex').slice(0, 16)
}

/** 某个用户的 DSH_HOME 路径。 */
export function homeFor(config, uid) {
  return join(config.usersRoot, uid)
}

/** 名单缓存：路径 → { mtimeMs, size, entries:Set }。按 mtime+size 失效。 */
const allowlistCache = new Map()

/**
 * 读准入名单。文件不存在当作空名单（= 谁都进不来）。
 *
 * 格式：一行一个微信 openid（或 unionid），`#` 起头是注释，openid 后面可以
 * 跟空格加备注，只取第一段。
 */
async function readAllowlist(path) {
  let info
  try { info = await stat(path) } catch { allowlistCache.delete(path); return new Set() }
  const cached = allowlistCache.get(path)
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.entries
  const entries = new Set()
  const text = await readFile(path, 'utf8').catch(() => '')
  for (const line of text.split('\n')) {
    const body = line.split('#')[0].trim()
    if (!body) continue
    entries.add(body.split(/\s+/)[0])
  }
  allowlistCache.set(path, { mtimeMs: info.mtimeMs, size: info.size, entries })
  return entries
}

/**
 * 这个人能不能进。
 *
 * **每次请求都查**，不是只在登录时查。这样把一个人从名单里删掉，他手上那张
 * 还没过期的 cookie 会在下一次请求时失效——不然「踢人」就得等 7 天。
 */
export async function isAdmitted(config, sub) {
  if (config.openRegistration) return true
  const list = await readAllowlist(config.allowlistPath)
  return list.has(sub)
}

/** 名单里有多少人。启动时打一行日志用，顺带提醒名单是空的。 */
export async function allowlistSize(config) {
  if (config.openRegistration) return Infinity
  return (await readAllowlist(config.allowlistPath)).size
}

/**
 * 备好一个用户的 DSH_HOME：目录建齐、profile 同步好。
 *
 * 幂等 —— 每次实例启动前都跑一遍，既处理首次创建，也处理模板 profile 改过
 * 之后的同步。
 * @returns 该用户的 DSH_HOME 绝对路径。
 */
export async function prepareHome(config, uid) {
  const home = homeFor(config, uid)
  await mkdir(join(home, 'profiles', PROFILE), { recursive: true })
  await mkdir(join(home, 'storages'), { recursive: true })
  await mkdir(join(home, 'sessions'), { recursive: true })
  await syncProfile(config, home)
  return home
}

/**
 * 把模板 profile 的文本配置同步到用户 home，并确保 node_modules 那条软链在。
 * @throws 模板 profile 不存在时抛出——那是部署没配好，不该让它退化成「用户
 *         拿到一个空 profile 然后 dsh 自己生成一份默认的」，那会绕开整个
 *         chat-lockdown 收口。
 */
async function syncProfile(config, home) {
  const src = join(config.templateHome, 'profiles', PROFILE)
  const dst = join(home, 'profiles', PROFILE)

  let entries
  try { entries = await readdir(src, { withFileTypes: true }) }
  catch { throw new Error(`模板 profile 不存在：${src}（设 MENGXU_TEMPLATE_HOME 指向已配好的 $DSH_HOME）`) }

  const names = entries.filter((e) => e.isFile()).map((e) => e.name)
  if (!names.includes('package.json')) {
    throw new Error(`模板 profile 不完整，缺 package.json：${src}`)
  }

  for (const name of names) {
    const body = await readFile(join(src, name))
    const target = join(dst, name)
    // 只在内容不同时才写：省掉无谓的 mtime 变动，也让 dsh 的 watcher 不会
    // 因为每次启动都被叫醒一次。
    const current = await readFile(target).catch(() => null)
    if (current === null || !current.equals(body)) await writeFile(target, body)
  }

  await linkNodeModules(join(src, 'node_modules'), join(dst, 'node_modules'))
}

/**
 * 确保 dst 是一条指向 src 的绝对软链。
 *
 * 已经是对的就什么都不做；是别的东西（旧版本留下的真目录、指错地方的链接）
 * 就换掉。
 */
async function linkNodeModules(src, dst) {
  const want = resolve(src)
  let info
  try { info = await lstat(dst) } catch { await symlink(want, dst, 'dir'); return }
  if (info.isSymbolicLink() && resolve(await readlink(dst)) === want) return
  await rm(dst, { recursive: true, force: true })
  await symlink(want, dst, 'dir')
}
