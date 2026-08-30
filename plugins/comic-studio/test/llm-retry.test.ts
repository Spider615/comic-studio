import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateEpisodeScript } from '../src/llm-script.ts'

const shot = { characters: [] as string[], imagePrompt: 'p', motionPrompt: 'm', duration: 6, subtitleText: 't' }
const GOOD = JSON.stringify({ title: 'T', logline: 'L', shots: Array.from({ length: 8 }, () => shot) })

/** 线上真实撞到的形态：属性名后面是**全角**冒号，报 Expected ':' after property name。 */
const FULLWIDTH_COLON = GOOD.replace('"logline":', '"logline"：')
/** 结构合法但业务校验不过：镜数不足 8。 */
const TOO_FEW_SHOTS = JSON.stringify({ title: 'T', logline: 'L', shots: [shot] })

const INPUT = {
  bible: { title: '剧', synopsis: '梗概', stylePrefix: '风格', characters: [{ name: '甲', appearance: '红发' }] },
  idx: 1, prior: [], hint: '',
}

/** outputs 逐次返回；Error 表示这一次请求本身失败（网络/中断那一类）。 */
function fakeCtx(outputs: (string | Error)[]) {
  const prompts: string[] = []
  const ctx: any = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
    llm: {
      async *stream(opts: any) {
        prompts.push(JSON.stringify(opts.messages))
        const out = outputs[prompts.length - 1]
        if (out instanceof Error) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: out.message } } }
          return
        }
        yield { type: 'text-delta', text: out ?? '' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  return { ctx, prompts }
}

test('全角冒号导致解析失败时重来一次就能救回来', async () => {
  const { ctx, prompts } = fakeCtx([FULLWIDTH_COLON, GOOD])
  const r = await generateEpisodeScript(ctx, INPUT as any)
  assert.equal(r.ok, true)
  assert.equal(prompts.length, 2, '应该正好请求两次')
  // 第二次必须把上一次的失败原因喂回去，否则模型不知道要改什么
  assert.ok(!prompts[0]!.includes('上一次的输出无法使用'))
  assert.ok(prompts[1]!.includes('上一次的输出无法使用'))
  assert.ok(prompts[1]!.includes('Expected'), '要带上解析器的原始报错')
})

test('业务校验不过（镜数不足）同样会重来', async () => {
  const { ctx, prompts } = fakeCtx([TOO_FEW_SHOTS, GOOD])
  const r = await generateEpisodeScript(ctx, INPUT as any)
  assert.equal(r.ok, true)
  assert.equal(prompts.length, 2)
  assert.ok(prompts[1]!.includes('分镜数须在 8~13 之间'))
})

test('连续三次都坏才放弃，并说清是连续失败', async () => {
  const { ctx, prompts } = fakeCtx([FULLWIDTH_COLON, FULLWIDTH_COLON, FULLWIDTH_COLON])
  const r = await generateEpisodeScript(ctx, INPUT as any)
  assert.equal(r.ok, false)
  assert.equal(prompts.length, 3, '最多三次，不能无限重试烧钱')
  assert.ok((r as any).error.includes('连续 3 次'))
})

test('请求本身失败（网络/中断）不重试，原样上报', async () => {
  const { ctx, prompts } = fakeCtx([new Error('连接被重置'), GOOD])
  const r = await generateEpisodeScript(ctx, INPUT as any)
  assert.equal(r.ok, false)
  assert.equal(prompts.length, 1, '这类错误重试没有意义，只能请求一次')
  assert.ok((r as any).error.includes('连接被重置'))
})

test('已被中止时一次都不发，不白烧一次请求', async () => {
  const { ctx, prompts } = fakeCtx([GOOD])
  const ac = new AbortController()
  ac.abort()
  const r = await generateEpisodeScript(ctx, INPUT as any, ac.signal)
  assert.equal(r.ok, false)
  assert.equal(prompts.length, 0)
})
