import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Context } from '@deepseek-ai/cordis'
import { installJobNotices, startStudioJob, waitStudioJob, watchStudioJob, type AgentLike } from '../src/jobs.ts'

/**
 * 假的作业注册表：只实现 jobs.ts 用到的那几个方法，语义照着
 * `@deepseek-ai/dsh-jobs-local` 抄——尤其是「read() 会把作业标成已汇报」
 * 和「落终态时通知监听器」这两条，通知逻辑的正确性全靠它们。
 */
class FakeJobs {
  attached: string[] = []
  listeners: ((s: any) => void)[] = []
  rows = new Map<string, any>()
  cancels = new Map<string, (reason?: string) => void>()
  #seq = 0

  attachController(name: string) { this.attached.push(name); return () => {} }

  start(spec: any) {
    const hooks = spec.run()
    const id = `comic-studio-${++this.#seq}`
    const row = { id, kind: spec.kind, label: spec.label, status: 'running', reported: false, output: '', startedAt: 0, waiters: 0 }
    this.rows.set(id, row)
    this.cancels.set(id, hooks.cancel)
    void hooks.done.then((o: any) => {
      row.status = o.status
      row.output = o.output ?? ''
      row.finishedAt = 1
      // 有人正在 wait 的时候，注册表自己就把作业标成已汇报（jobs-local:
      // `if (job.waiters > 0) job.reported = true`）——通知因此不会重复。
      if (row.waiters > 0) row.reported = true
      for (const l of this.listeners) l({ ...row })
    })
    return id
  }

  get(id: string) { return { ...this.rows.get(id) } }
  read(id: string) {
    const row = this.rows.get(id)
    if (row.status !== 'running') row.reported = true
    return { text: row.output, snapshot: { ...row } }
  }
  kill(id: string, _c: undefined, reason?: string) {
    const row = this.rows.get(id)
    row.reported = true
    this.cancels.get(id)?.(reason)
    return 'requested' as const
  }
  async wait(id: string, timeoutMs: number) {
    const row = this.rows.get(id)
    row.waiters += 1
    try {
      const deadline = Date.now() + timeoutMs
      while (row.status === 'running' && Date.now() < deadline) await new Promise((r) => setImmediate(r))
      return { ...row }
    } finally { row.waiters -= 1 }
  }
  onJobDone(l: (s: any) => void) { this.listeners.push(l); return () => {} }
}

/** 宿主 ctx 的最小面：jobs.ts 只用 get() 和 effect()。 */
function fakeCtx(jobs: FakeJobs): Context {
  return { get: (k: string) => (k === 'jobs' ? jobs : undefined), effect: (fn: () => unknown) => { fn() } } as unknown as Context
}

/** 一个假 agent：记下收到的每一条信是怎么送来的。 */
function fakeAgent(status: 'idle' | 'running' = 'idle') {
  const got: { how: string; text: string }[] = []
  const take = (how: string) => (m: any) => { got.push({ how, text: m.content[0].text }) }
  return { agent: { status, followup: take('followup'), inject: take('inject') } as AgentLike, got }
}

/** 造一份「跑完就出这段汇总」的活儿。 */
function job(jobs: FakeJobs, key: string, output: string) {
  let settle!: (o: any) => void
  const done = new Promise<any>((r) => { settle = r })
  const cancelled: string[] = []
  const id = startStudioJob(fakeCtx(jobs), key, `活儿 ${key}`, () => ({
    cancel: (reason?: string) => { cancelled.push(reason ?? '') },
    done,
  }))
  return { id, cancelled, finish: (status: string) => { settle({ status, output }); return new Promise((r) => setImmediate(r)) } }
}

test('起活儿时自己挂上控制器——本部署关掉了 tool-jobs，没人挂就一份活也起不来', () => {
  const jobs = new FakeJobs()
  job(jobs, 'autopilot:c1', '汇总')
  job(jobs, 'autopilot:c2', '汇总')
  assert.deepEqual(jobs.attached, ['comic-studio'])   // 两次起活儿只挂一次
})

test('跑完主动把成果送进发起它的会话——这就是「不用你回来问」', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent('idle')
  const j = job(jobs, 'autopilot:n1', '✅ 一条龙跑完了\n第1集《雨夜》')
  watchStudioJob('autopilot:n1', agent)

  await j.finish('completed')
  assert.equal(got.length, 1)
  assert.equal(got[0].how, 'followup')            // 闲着就开一轮新对话
  assert.match(got[0].text, /第1集《雨夜》/)       // 通知里直接带着成果，省一次工具调用
  assert.match(got[0].text, /系统通知/)
})

test('agent 正忙时塞进它下一步，不打断当前这一轮', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent('running')
  const j = job(jobs, 'autopilot:n2', '汇总')
  watchStudioJob('autopilot:n2', agent)

  await j.finish('completed')
  assert.deepEqual(got.map((g) => g.how), ['inject'])
})

test('失败也要主动汇报——用户等的是结果，不是只等好消息', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:n3', '❌ 一条龙中途停了：额度用完了')
  watchStudioJob('autopilot:n3', agent)

  await j.finish('failed')
  assert.match(got[0].text, /额度用完了/)
})

test('被人亲手停掉的不发通知——他就在现场，再弹一条只是噪音', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:n4', '汇总')
  watchStudioJob('autopilot:n4', agent)

  await j.finish('killed')
  assert.equal(got.length, 0)
})

test('别人已经汇报过就不再发一遍（first-wins）', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:n5', '汇总')
  watchStudioJob('autopilot:n5', agent)

  jobs.rows.get(j.id!).reported = true              // 例如 studio_autopilot_wait 已经取走并汇报了
  await j.finish('completed')
  assert.equal(got.length, 0)
})

test('没人登记要结果的活儿（界面点起来的）不打扰任何会话', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:n6', '汇总')
  watchStudioJob('autopilot:other-key', agent)      // 登记的是别的活儿

  await j.finish('completed')
  assert.equal(got.length, 0)
})

test('会话已经销毁、送不进去，不能把监听器带崩', async () => {
  const jobs = new FakeJobs()
  installJobNotices(fakeCtx(jobs))
  const dead = { status: 'idle', followup() { throw new Error('agent disposed') }, inject() {} } as AgentLike
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:n7', '汇总')
  watchStudioJob('autopilot:n7', dead)
  watchStudioJob('autopilot:n7', agent)

  await j.finish('completed')
  assert.equal(got.length, 1)                        // 死掉那个不影响活着的那个
})

test('盯梢：跑完拿到的就是那份成果汇总', async () => {
  const jobs = new FakeJobs()
  const ctx = fakeCtx(jobs)
  const j = job(jobs, 'autopilot:w1', '✅ 一条龙跑完了')
  void j.finish('completed')

  const r = await waitStudioJob(ctx, 'autopilot:w1', 1_000)
  assert.equal(r.outcome, 'settled')
  assert.match(r.output, /✅ 一条龙跑完了/)
  assert.equal(jobs.rows.get(j.id!).reported, true)  // 取走了就算汇报过，通知不再重复
})

test('盯梢：还没跑完就到点，回 timeout 而不是干等下去', async () => {
  const jobs = new FakeJobs()
  const ctx = fakeCtx(jobs)
  job(jobs, 'autopilot:w2', '汇总')

  const r = await waitStudioJob(ctx, 'autopilot:w2', 20)
  assert.equal(r.outcome, 'timeout')
  assert.equal(r.output, '')
})

test('盯梢：这个进程没起过这件活（重启过）就说不知道，别假装在等', async () => {
  const r = await waitStudioJob(fakeCtx(new FakeJobs()), 'autopilot:从来没有过', 1_000)
  assert.equal(r.outcome, 'absent')
  assert.equal(r.snapshot, null)
})

test('有人正在 wait 时不再推一条通知——同一份汇总不该说两遍', async () => {
  const jobs = new FakeJobs()
  const ctx = fakeCtx(jobs)
  installJobNotices(ctx)
  const { agent, got } = fakeAgent()
  const j = job(jobs, 'autopilot:w3', '✅ 一条龙跑完了')
  watchStudioJob('autopilot:w3', agent)

  const waiting = waitStudioJob(ctx, 'autopilot:w3', 1_000)   // 模型明确要求「就在这儿等」
  await j.finish('completed')
  const r = await waiting

  assert.match(r.output, /✅ 一条龙跑完了/)
  assert.equal(got.length, 0)
})
