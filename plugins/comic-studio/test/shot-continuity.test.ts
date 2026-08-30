import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldInterpolate, composeImagePrompt, isSignedUrlExpired } from '../src/types.ts'

// 成片的每一段都是「把第 N 镜的画面演变成第 N+1 镜的画面」。两端装着不同的人时，
// 模型得在 5~9 秒里凭空长出或抹掉一个人，出来必然是糊的——那种段要断链、只给首帧。
// 线上实测某一集 11 段里 9 段属于此类，且 12 镜全在同一个房间、一次没换景。

test('同一批人 → 做首尾帧插值', () => {
  assert.equal(shouldInterpolate(['沈念', '顾淮'], ['沈念', '顾淮']), true)
})

test('顺序不同不算换人——characters 的顺序表达的是左右站位', () => {
  assert.equal(shouldInterpolate(['沈念', '顾淮'], ['顾淮', '沈念']), true)
})

test('多一个人 → 断链', () => {
  assert.equal(shouldInterpolate(['沈念', '宋慧珍'], ['沈念', '顾淮', '宋慧珍']), false)
})

test('少一个人 → 断链', () => {
  assert.equal(shouldInterpolate(['沈念', '顾淮', '宋慧珍'], ['宋慧珍']), false)
})

test('人数相同但换了人 → 断链', () => {
  assert.equal(shouldInterpolate(['沈念', '顾淮'], ['宋慧珍', '沈明珠']), false)
})

test('两端都空镜 → 插值', () => {
  assert.equal(shouldInterpolate([], []), true)
})

test('线上那一集：11 段里只有 2 段该插值', () => {
  // episode 190a6a5d 的真实 characters（生产库原样）
  const cast = [
    ['沈念', '宋慧珍'],
    ['沈念', '顾淮', '宋慧珍'],
    ['沈念', '顾淮', '宋慧珍'],
    ['沈念', '顾淮', '宋慧珍', '沈明珠'],
    ['沈念', '顾淮', '沈明珠'],
    ['宋慧珍', '沈明珠'],
    ['沈念', '顾淮', '宋慧珍', '沈明珠'],
    ['沈念', '沈明珠', '宋慧珍'],
    ['沈念', '沈明珠'],
    ['沈念', '顾淮', '宋慧珍', '沈明珠'],
    ['沈念', '顾淮', '宋慧珍', '沈明珠'],
    ['宋慧珍'],
  ]
  const interpolated = cast.slice(0, -1).filter((c, i) => shouldInterpolate(c, cast[i + 1]!))
  assert.equal(cast.length - 1, 11)
  assert.equal(interpolated.length, 2)
})


// ── 三段拼接 ──────────────────────────────────────────────────────────
test('三段按 场景→站位→锚点 顺序拼，缺句读时补句号', () => {
  assert.equal(composeImagePrompt({ scene: '会议室', blocking: '两人对峙', anchor: '手按桌沿' }),
               '会议室。两人对峙。手按桌沿')
})

test('已有句读就不再补', () => {
  assert.equal(composeImagePrompt({ scene: '会议室，', blocking: '两人对峙。', anchor: '手按桌沿' }),
               '会议室，两人对峙。手按桌沿')
})

test('空段跳过——老数据只有场景有内容', () => {
  assert.equal(composeImagePrompt({ scene: '整段老描述', blocking: '', anchor: '  ' }), '整段老描述')
  assert.equal(composeImagePrompt({}), '')
})


// ── 方舟签名链接 24h 过期 ──────────────────────────────────────────────
// 下面这条是线上真实抓到的报文（凭据与签名已抹掉，签名参数原样保留）：
// 8月28 15:40:09 UTC 签发、86400 秒有效 → 8月29 15:40:09 UTC 失效。
// 那天 15:46 用户点生成，方舟去拉这张定妆图拿到 403，整集出图全灭，
// 而错误文案里一个字都不提"过期"。别改这条夹具——判别逻辑就是照着它写的。
const REAL_EXPIRED = 'https://ark-content-generation-v2-cn-beijing.tos-cn-beijing.volces.com/doubao-seedream-4-0/021787931604563a27e7864c44f7b8eec4115790316fa6e5a4246_0.jpeg'
  + '?X-Tos-Algorithm=TOS4-HMAC-SHA256&X-Tos-Credential=REDACTED'
  + '&X-Tos-Date=20260828T154009Z&X-Tos-Expires=86400&X-Tos-Signature=REDACTED&X-Tos-SignedHeaders=host'

const AT = (iso: string) => Date.parse(iso)

test('过期链接判得出来（线上真实报文）', () => {
  assert.equal(isSignedUrlExpired(REAL_EXPIRED, AT('2026-08-29T15:46:58Z')), true)
})

test('还没过期的判为可用', () => {
  assert.equal(isSignedUrlExpired(REAL_EXPIRED, AT('2026-08-29T02:00:00Z')), false)
})

test('临界点前 10 分钟就算过期——链接要熬过「提交→排队→方舟去下载」', () => {
  // 失效时刻 15:40:09。差 5 分钟：判过期（提前量兜住）
  assert.equal(isSignedUrlExpired(REAL_EXPIRED, AT('2026-08-29T15:35:00Z')), true)
  // 差 30 分钟：还能用
  assert.equal(isSignedUrlExpired(REAL_EXPIRED, AT('2026-08-29T15:10:00Z')), false)
})

test('不带签名参数的链接一律当作没过期——宁可去试，也别误杀成要重新花钱', () => {
  assert.equal(isSignedUrlExpired('https://example.com/a.png'), false)
  assert.equal(isSignedUrlExpired(''), false)
  assert.equal(isSignedUrlExpired('https://x/y?X-Tos-Date=20260828T154009Z'), false)
})
