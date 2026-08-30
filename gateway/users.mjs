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
 * 不直接拿邮箱当目录名：那会让真实地址出现在文件路径、日志和 `ps` 的输出
 * 里，没有任何好处。哈希里掺 secret，所以换 secret 会换掉所有 uid——那会让
 * 老目录变成孤儿而不是被误读成别人的，这是安全的方向。
 *
 * 入参必须是**归一化过的**地址（小写）。`Wang@qq.com` 和 `wang@qq.com` 算出
 * 两个 uid 的后果，是同一个人换个大小写登录就拿到一份空的梦序；所以归一化在
 * auth/email-code.mjs 的 normalizeEmail 里做死，名单这边用同一套规则。
 * @param sub 归一化后的邮箱地址。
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
 * 格式：一行一个邮箱，`#` 起头是注释，邮箱后面可以跟空格加备注，只取第一段。
 * 条目一律**转小写**，跟 normalizeEmail 保持一致；不这么做的话，名单里写成
 * `Wang@QQ.com` 的人永远进不来，而且报错只会说「还没有被授权」。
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
    entries.add(body.split(/\s+/)[0].toLowerCase())
  }
  allowlistCache.set(path, { mtimeMs: info.mtimeMs, size: info.size, entries })
  return entries
}

/**
 * 这个人能不能进。
 *
 * **每次请求都查**，不是只在登录时查。这样把一个人从名单里删掉，他手上那张
 * 还没过期的 cookie 会在下一次请求时失效——不然「踢人」就得等 7 天。
 *
 * 换成邮箱登录之后，这份名单还多了一重身份：**发信收件人的白名单**。验证码
 * 只发给名单上的地址，所以没人能拿网关往任意邮箱发信（顺序见 server.mjs 的
 * handleSendCode：先查准入，再发信，反过来就是一台开放的发信机）。
 */
export async function isAdmitted(config, sub) {
  if (config.openRegistration) return true
  const list = await readAllowlist(config.allowlistPath)
  return list.has(sub)
}

/**
 * 这台部署**知道**的所有邮箱地址：准入名单 ∪ 账号库（设过密码的人）。
 *
 * 只有一个用处：管理后台要把 uid 翻回邮箱。uidFor 是单向哈希，翻不回来，
 * 只能拿已知地址正着算一遍建反查表。
 *
 * 两个来源缺一不可：纯用验证码登录、从没设过密码的人**不在** accounts.json
 * 里（那是 PasswordStore 的库），只在准入名单里；而 openRegistration 开着时
 * 反过来，人不在名单里，只在账号库里。
 *
 * 于是有一类 uid 注定翻不回邮箱：开着开放注册、又只用验证码登录的人。
 * 管理页对这种 uid 照实显示 uid 本身，不编一个地址出来。
 */
export async function knownEmails(config) {
  const out = new Set(await readAllowlist(config.allowlistPath))
  try {
    const parsed = JSON.parse(await readFile(config.accountsFile, 'utf8'))
    for (const email of Object.keys(parsed?.accounts ?? {})) out.add(email.toLowerCase())
  } catch { /* 账号库不存在 / 坏了：名单那一半照样能用 */ }
  return out
}

/** 名单里有多少人。启动时打一行日志用，顺带提醒名单是空的。 */
export async function allowlistSize(config) {
  if (config.openRegistration) return Infinity
  return (await readAllowlist(config.allowlistPath)).size
}

/**
 * 备好一个用户的 DSH_HOME：目录建齐、profile 同步好、设置播好种。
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
  await seedSettings(config, home)
  return home
}

/**
 * 首次创建时，把模板的 `settings.yaml` 播一份过去。
 *
 * 跟 profile 的处理**刻意不同**，因为两样东西的归属不同：
 *
 *   · profile（插件清单 + `cordis.patch.yml`）是**运营方的**，所以每次启动都
 *     同步，改模板一处全员生效；
 *   · `settings.yaml` 是**用户自己的**（语言、主题、默认模型、对话习惯），
 *     所以只在文件还不存在时播一次，之后再不碰。每次覆盖的话，用户把主题改成
 *     暗色，下次实例重启就被打回去了。
 *
 * 不播种的后果很具体，是实际踩到的：新用户拿到一份空设置，界面是**英文**
 * （模板里的 `locale.preference: zh` 没跟过来），也没有默认模型。
 *
 * 运营方真要强制某项设置对全员生效、且改了立刻生效，那件事属于 profile 那条道
 * （`cordis.patch.yml`），不属于这里。
 *
 * 注意 `.credentials.yaml` **不**在播种范围内，那是刻意的：密钥走进程环境
 * （见 config.mjs 的 PASSTHROUGH_ENV_NAMES），env 层优先级最高且 writable:false，
 * 比往每个人家里塞一份可写的明文文件安全得多。
 */
async function seedSettings(config, home) {
  const dst = join(home, 'settings.yaml')
  // 已经有了就什么都不做。dsh 自己第一次启动也会写这个文件，所以「存在」既
  // 可能是播过种、也可能是用户已经改过——两种情况都不该覆盖。
  try { await stat(dst); return } catch { /* 不存在，往下播种 */ }

  const body = await readFile(join(config.templateHome, 'settings.yaml')).catch(() => null)
  // 模板没有设置文件不算错误：那只说明运营方没有要传下去的默认值。
  if (body) await writeFile(dst, body)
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
