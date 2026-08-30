/**
 * 实例池 —— 每个用户一个 `dsh web` 进程。
 *
 * 为什么是「一人一进程」而不是在库里按 openid 分片：dsh 的 RPC 桥不带用户
 * 身份（`/api` 那层只有一道 Host 围栏，没有任何 principal 的概念），要在单
 * 实例内分片，就得把身份一路穿过 session / storage / workspace / 工场这四层
 * 服务——那等于 fork 掉 harness，而官方架构文档明确写着「不要 fork，在旁边
 * 挂插件」。相反，`$DSH_HOME` 本来就是单根，换根即换世界，改动量是零。
 *
 * 代价是每个在线用户占一个 Node 进程（实测常驻 RSS 约 40MB，跑 agent 时更高，
 * ffmpeg 另算），所以这里必须有三样东西：并发上限、空闲回收、以及超限时明确
 * 的拒绝（而不是无声排队到超时）。
 *
 * ── 空闲回收的一个已知取舍 ────────────────────────────────────────────
 * 「空闲」= 没有活着的 WebSocket **且** 距上次 HTTP 请求超过 idleTimeoutMs。
 * 网关看不见实例内部的作业状态，所以：用户开着「一键成片」把浏览器关掉、
 * 超过空闲时限之后，那次 run 会跟着进程一起被回收掉。把 MENGXU_IDLE_TIMEOUT_MS
 * 调大是唯一的缓解手段。真要做到「后台跑完」，得让工场把作业状态暴露成一个
 * 网关能探的端点，那是另一件事。
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { connect } from 'node:net'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { prepareHome } from './users.mjs'
import { METER_PREFIX } from './meter/proxy.mjs'

/** 探活间隔。dsh 起一次大约几秒，200ms 一探不会太吵。 */
const PROBE_INTERVAL_MS = 200
/** SIGTERM 之后留多久再 SIGKILL。 */
const TERM_GRACE_MS = 8_000
/** 回收巡检周期。 */
const SWEEP_INTERVAL_MS = 30_000
/** 子进程 stderr 留最后多少字符，用于启动失败时的诊断。 */
const STDERR_TAIL = 4000

/**
 * 告诉实例「你在网关后面」的两个地址。跟 server.mjs 的路由表是同一组常量的
 * 两处使用，改要一起改。
 *
 * 注意这里传的全是**路径**，没有邮箱：账号信息由浏览器直接向网关的
 * /auth/whoami 要，不经过实例（理由见 server.mjs 的 handleWhoami）。
 */
const LOGOUT_PATH = '/auth/logout'
const WHOAMI_PATH = '/auth/whoami'
const PASSWORD_PATH = '/auth/password'

/**
 * 定位 dsh 的可执行入口。
 *
 * 不用 `node_modules/.bin/dsh`：那是个平台相关的 shim（Windows 上是 .cmd），
 * 而且要经过一层 shell。直接从包的 `bin` 字段解析出 .js，用当前 node 跑，
 * 顺带保证子进程和网关是同一个 Node 版本（dsh 要 ^22.19 || >=24）。
 */
function resolveDshEntry(harnessDir) {
  const require = createRequire(join(harnessDir, 'noop.js'))
  let pkgPath
  try { pkgPath = require.resolve('@deepseek-ai/dsh/package.json') }
  catch { throw new Error(`在 ${harnessDir} 里找不到 @deepseek-ai/dsh —— 先在那里 npm install（或设 MENGXU_HARNESS_DIR）`) }
  const pkg = require(pkgPath)
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.dsh
  if (!bin) throw new Error(`@deepseek-ai/dsh 没有声明 bin 入口：${pkgPath}`)
  return join(dirname(pkgPath), bin)
}

/**
 * 传给子进程的基础环境。
 *
 * 是**白名单**：网关进程自己的环境里可能有部署密钥、数据库口令，不该随手漏
 * 进一个会跑 agent、会 spawn ffmpeg 的子进程。PATH 和 HOME 不能少（ffmpeg
 * 要靠 PATH 找到，nvm 的 node 也在 PATH 上）。
 */
const BASE_ENV_NAMES = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'ComSpec']

function baseEnv() {
  const out = {}
  for (const name of BASE_ENV_NAMES) {
    const value = process.env[name]
    if (value !== undefined) out[name] = value
  }
  return out
}

/** 端口能不能连上。连得上 = 有人在听。 */
function probe(port, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    const done = (ok) => { socket.destroy(); resolve(ok) }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

export class Supervisor {
  /** uid → 实例记录。 */
  #instances = new Map()
  /**
   * 计量 token → uid。
   *
   * 开着计量时，实例拿到的 `ARK_API_KEY` / `DEEPSEEK_API_KEY` 不是真钥匙，
   * 而是这里现发的一次性随机串。计量代理靠它认出「这次出图是谁点的」。
   *
   * 为什么把身份塞进 Authorization 而不是另加一个头：ArkClient 和
   * dsh-llm-deepseek 的请求头都是写死的，加不了自定义头，但 Authorization
   * 它们本来就在发。身份和凭据合成一个字段，就没有「忘了带身份」这种分支。
   *
   * 实例退休时立刻注销——一个 token 的有效期不长于发它的那个进程。
   */
  #meterTokens = new Map()
  /** 已发出去的端口号。防止并发 launch 抢到同一个号，见 #allocatePort。 */
  #reserved = new Set()
  #config
  #dshEntry
  #sweeper
  #stopping = false

  constructor(config) {
    this.#config = config
    this.#dshEntry = resolveDshEntry(config.harnessDir)
    this.#sweeper = setInterval(() => this.#sweep(), SWEEP_INTERVAL_MS)
    this.#sweeper.unref?.()
  }

  /** 当前实例概览，给 /healthz 用。 */
  describe() {
    return [...this.#instances.values()].map((i) => ({
      uid: i.uid, port: i.port, state: i.state,
      sockets: i.sockets, idleMs: Date.now() - i.lastSeen,
    }))
  }

  /**
   * 拿到某个用户的就绪实例，需要就先起一个。
   * @returns { port }
   * @throws 超出并发上限且无可回收者时抛 `CapacityError`；启动失败时抛出带
   *         stderr 尾巴的错误。
   */
  async acquire(uid) {
    if (this.#stopping) throw new Error('网关正在关闭')

    let instance = this.#instances.get(uid)
    if (!instance) {
      // **同步**建记录再开工。两件事都指望这一步：
      //   · 容量计数 —— #instances.size 必须在第一个 await 之前就把这个实例
      //     算进去，否则三个人同时登录会各自看到"还没满"，一起放行（实测过：
      //     上限设 2 时起了 3 个）；
      //   · 同一个人的并发请求合流 —— 后到的请求走 else 分支等同一个 ready，
      //     而不是再 spawn 一个。
      instance = {
        uid, port: 0, child: null, home: '',
        state: 'pending', sockets: 0, lastSeen: Date.now(), stderr: '', ready: null,
      }
      this.#instances.set(uid, instance)
      instance.ready = (async () => {
        await this.#makeRoom(instance)
        await this.#launch(instance)
      })()
      // 池子自己先吞一次，免得调用方还没 await 上就被判成未处理拒绝。
      instance.ready.catch(() => {})
    }

    instance.lastSeen = Date.now()
    try {
      await instance.ready
    } catch (error) {
      if (this.#instances.get(uid) === instance) this.#instances.delete(uid)
      throw error
    }
    return { port: instance.port }
  }

  /**
   * 计量 token → uid。认不出返回 null。
   * 计量代理每个请求都会问一次。
   */
  resolveMeterUid(token) {
    return this.#meterTokens.get(token) ?? null
  }

  /** 记一次活动。每个被代理的请求都调，用来算空闲。 */
  touch(uid) {
    const instance = this.#instances.get(uid)
    if (instance) instance.lastSeen = Date.now()
  }

  /** WebSocket 开合计数。只要还有一条活着，这个实例就不算空闲。 */
  addSocket(uid) {
    const instance = this.#instances.get(uid)
    if (instance) { instance.sockets += 1; instance.lastSeen = Date.now() }
  }

  removeSocket(uid) {
    const instance = this.#instances.get(uid)
    if (instance) { instance.sockets = Math.max(0, instance.sockets - 1); instance.lastSeen = Date.now() }
  }

  /** 关掉全部实例。网关退出时调。 */
  async shutdown() {
    this.#stopping = true
    clearInterval(this.#sweeper)
    await Promise.all([...this.#instances.keys()].map((uid) => this.#stop(uid, '网关关闭')))
  }

  /**
   * 腾位置：满了就回收最久没动过的空闲实例；一个都回收不了就拒绝。
   * @param self 正在申请的那个实例。它已经在册（见 acquire 的说明），所以计数
   *             和候选名单都要把它排掉。
   */
  async #makeRoom(self) {
    const others = [...this.#instances.values()].filter((i) => i !== self)
    if (others.length < this.#config.maxInstances) return
    const idle = others
      .filter((i) => i.state === 'ready' && i.sockets === 0)
      .sort((a, b) => a.lastSeen - b.lastSeen)
    if (!idle.length) {
      const error = new Error(`已达并发上限 ${this.#config.maxInstances}，且没有空闲实例可回收`)
      error.code = 'CAPACITY'
      throw error
    }
    await this.#stop(idle[0].uid, '让位给新登录的用户')
  }

  /**
   * 挑一个没人占的端口并**同步登记**。
   *
   * 登记这一步不能省：两个人同时登录会并发走到这里，探测是 await，两边都会
   * 看到同一个端口空着，于是一起 spawn 到同一个号上，后起的那个 EADDRINUSE。
   * 探测返回后立刻复查 #reserved 再登记——await 的续体是同步跑完的，所以这中
   * 间没有别人插进来的窗口。
   */
  async #allocatePort() {
    const taken = new Set([...this.#instances.values()].map((i) => i.port))
    for (let port = this.#config.portBase; port < this.#config.portBase + 1000; port += 1) {
      if (taken.has(port) || this.#reserved.has(port)) continue
      if (await probe(port, 300)) continue
      if (this.#reserved.has(port)) continue   // 探测期间被别的 launch 抢走了
      this.#reserved.add(port)
      return port
    }
    throw new Error(`端口段 ${this.#config.portBase}+1000 里找不到空闲端口`)
  }

  /**
   * 真正把进程拉起来，并等到端口能连上。
   * @param instance acquire 已经同步建好并入册的记录，这里只填字段，不新建。
   */
  async #launch(instance) {
    const { uid } = instance
    const home = await prepareHome(this.#config, uid)
    const port = await this.#allocatePort()
    const meterEnv = this.#meterEnv(instance)

    const child = spawn(process.execPath, [
      this.#dshEntry, 'web', '--no-open', '--host', '127.0.0.1', '--port', String(port),
    ], {
      cwd: this.#config.harnessDir,
      env: {
        ...baseEnv(),
        ...this.#config.passthroughEnv,
        DSH_HOME: home,
        // 告诉实例「你在网关后面」，以及退出的地址。dsh-mengxu-account 插件
        // 靠它决定要不要在侧边栏底部长出「退出登录」——没有这一条（也就是
        // `npm run web` 那种单人跑法）它什么都不注册，界面上不会出现一个
        // 点了会 404 的按钮。
        //
        // 刻意**只传路径、不传邮箱**：users.mjs 的 uidFor 专门解释过，真实
        // 地址不该出现在文件路径、日志和 `ps` 的输出里。为了在界面上显示
        // 一行「当前登录：xxx」而把它塞进子进程环境，是拿一个既定的性质
        // 换一个装饰。
        MENGXU_LOGOUT_PATH: LOGOUT_PATH,
        MENGXU_WHOAMI_PATH: WHOAMI_PATH,
        MENGXU_PASSWORD_PATH: PASSWORD_PATH,
        // **必须排在 passthroughEnv 后面**：它要顶掉那份里的真密钥。
        // 顺序反了的表现是「一切正常，就是一条账都没有」——最难发现的那种坏法。
        ...meterEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    Object.assign(instance, { port, child, home, state: 'booting', lastSeen: Date.now() })

    // stdout 丢掉（dsh 会打一堆插件就绪日志），stderr 留个尾巴——启动失败时
    // 它是唯一能说清原因的东西（端口占用、profile 坏了、sharp 装不上）。
    child.stdout.on('data', () => {})
    child.stderr.on('data', (chunk) => {
      instance.stderr = (instance.stderr + chunk).slice(-STDERR_TAIL)
    })

    let exited = null
    const retire = (reason) => {
      exited ??= reason
      instance.state = 'dead'
      this.#reserved.delete(port)
      if (instance.meterToken) this.#meterTokens.delete(instance.meterToken)
      // 只有当这个记录还是"当前"记录时才删——避免把后来重建的那个误删。
      if (this.#instances.get(uid) === instance) this.#instances.delete(uid)
    }
    child.once('exit', (code, signal) => retire({ code, signal }))
    // spawn 本身失败（node 不在 PATH、entry 路径不对）走的是 'error'，**不一定**
    // 跟着 'exit'。没有这个监听器，EventEmitter 会把它当未处理错误抛出来，
    // 整个网关就跟着一起死了。
    child.once('error', (error) => retire({ code: null, signal: null, error: error.message }))

    // 等端口能连上。instance.ready 由 acquire 持有，这里只负责这一段的成败。
    const deadline = Date.now() + this.#config.bootTimeoutMs
    try {
      while (Date.now() < deadline) {
        if (exited) {
          const how = exited.error ?? `code=${exited.code} signal=${exited.signal}`
          throw new Error(`dsh 实例启动即退出（${how}）\n${instance.stderr.trim()}`)
        }
        if (await probe(port)) { instance.state = 'ready'; return }
        await delay(PROBE_INTERVAL_MS)
      }
      child.kill('SIGKILL')
      throw new Error(`dsh 实例 ${this.#config.bootTimeoutMs}ms 内没起来（端口 ${port}）\n${instance.stderr.trim()}`)
    } catch (error) {
      this.#reserved.delete(port)
      throw error
    }
  }

  /**
   * 这个实例的计量环境变量。计量关掉时返回空对象——那时实例照旧从
   * passthroughEnv 拿到真密钥直连上游，行为跟这次改动之前完全一样。
   *
   * base URL 指回环而不是 publicOrigin：实例跟网关在同一台机器上，走回环
   * 既不出网也不吃 TLS，而且 publicOrigin 前面通常还有一层 nginx——让实例
   * 的每一次出图都绕一圈公网入口是没有理由的。
   */
  #meterEnv(instance) {
    if (!this.#config.meter?.enabled) return {}
    const token = randomBytes(32).toString('hex')
    instance.meterToken = token
    this.#meterTokens.set(token, instance.uid)
    const origin = `http://127.0.0.1:${this.#config.port}${METER_PREFIX}`
    return {
      ARK_API_KEY: token,
      DEEPSEEK_API_KEY: token,
      ARK_BASE_URL: `${origin}/ark`,
      DEEPSEEK_BASE_URL: `${origin}/deepseek`,
      // 联网搜索是**另一个**基址变量（dsh-web-search-deepseek 的
      // SEARCH_BASE_URL_ENV）。漏掉这一条，web_search 工具就绕过计量直连
      // 官方端点——而且因为它跟对话共用 DEEPSEEK_API_KEY，实例手上那个
      // token 会被上游当成无效密钥，表现是「搜索功能坏了」而不是「没记账」。
      // 当前 chat-lockdown 没放行 web_search，但这条要先备着。
      DEEPSEEK_SEARCH_BASE_URL: `${origin}/deepseek-search`,
    }
  }

  async #stop(uid, why) {
    const instance = this.#instances.get(uid)
    if (!instance) return
    this.#instances.delete(uid)
    instance.state = 'stopping'
    // 还没走到 spawn 的占位记录（shutdown 时可能撞上）：没有进程要收，摘掉即可。
    if (!instance.child) { this.#reserved.delete(instance.port); return }
    console.log(`[gate] 回收实例 uid=${uid} port=${instance.port}：${why}`)
    instance.child.kill('SIGTERM')
    const exited = new Promise((resolve) => instance.child.once('exit', resolve))
    const timer = setTimeout(() => instance.child.kill('SIGKILL'), TERM_GRACE_MS)
    try { await exited } finally { clearTimeout(timer) }
  }

  /** 定期回收空闲实例。 */
  #sweep() {
    const cutoff = Date.now() - this.#config.idleTimeoutMs
    for (const instance of [...this.#instances.values()]) {
      if (instance.state !== 'ready') continue
      if (instance.sockets > 0) continue
      if (instance.lastSeen > cutoff) continue
      void this.#stop(instance.uid, `空闲超过 ${Math.round(this.#config.idleTimeoutMs / 60000)} 分钟`)
    }
  }
}
