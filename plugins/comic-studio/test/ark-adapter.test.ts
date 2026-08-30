import { test } from 'node:test'
import assert from 'node:assert/strict'
import { animeStylePrefix, cinematicPrefix, explainPortraitError, isImagePolicyRejection, isRealPersonRejection, softenMotionPrompt, videoFailure } from '../src/ark-adapter.ts'

test('真人照片拒审判别', () => {
  const real = 'The request failed because the input image \'content[1]\' \'content[2]\' may contain real person. (InputImageSensitiveContentDetected.PrivacyInformation)'
  assert.equal(isRealPersonRejection(real), true)
  assert.equal(isRealPersonRejection('OutputVideoSensitiveContentDetected.PolicyViolation'), false)
  assert.equal(isRealPersonRejection('网络超时'), false)
})

test('动漫化风格词：写实词被替换并追加二次元收尾', () => {
  const out = animeStylePrefix('现代都市言情剧画风，写实电影感，霓虹夜色与奢华都市质感，电影级光影，竖构图 9:16，')
  assert.ok(!out.includes('写实'))
  assert.ok(!out.includes('电影感'))
  assert.ok(out.includes('赛璐璐平涂二次元角色'))
  assert.ok(out.includes('非真实照片'))
})

test('写实保真降级：去掉照片措辞但保留写实质感', () => {
  const out = cinematicPrefix('现代都市言情剧画风，照片级写实电影感，逼真，竖构图 9:16，')
  assert.ok(!out.includes('照片级'))
  assert.ok(!out.includes('逼真'))
  assert.ok(out.includes('电影剧照质感'))
  assert.ok(out.includes('虚构角色'))
  // 保写实：不引入动漫词
  assert.ok(!out.includes('赛璐璐'))
  assert.ok(!out.includes('二次元'))
})

test('软化运动提示词只处理攻击性动作词', () => {
  assert.equal(softenMotionPrompt('他把酒泼向对方，拍桌冷笑'), '他把酒抬手向对方，放下皱眉')
  assert.equal(softenMotionPrompt('她转身离开'), '她转身离开')
})

// 线上真实抓到的两条报文，别改动它们——判别逻辑就是照着这两条写的。
const OUTPUT_POLICY = "Ark /images/generations 失败 (HTTP 400): OutputImageSensitiveContentDetected.PolicyViolation The request failed because the output image may be related to copyright restrictions. Request id: 0217874897048593647035231fcb4973e197cb3940e17684a50b8"
const INPUT_REALPERSON = "The request failed because the input image 'content[1]' 'content[2]' may contain real person. (InputImageSensitiveContentDetected.PrivacyInformation)"

test('出图风控与真人照片风控必须互不误判', () => {
  // 出图被拒（Output…）：只能靠改外貌描述，改画风没用
  assert.equal(isImagePolicyRejection(OUTPUT_POLICY), true)
  assert.equal(isRealPersonRejection(OUTPUT_POLICY), false)

  // 输入图判真人（Input…）：改画风有救，走的是另一条自愈链
  assert.equal(isRealPersonRejection(INPUT_REALPERSON), true)
  assert.equal(isImagePolicyRejection(INPUT_REALPERSON), false)

  // 两个名字只差一个前缀，子串匹配写歪了就会互相吃掉——这一条守的就是它
  assert.equal(isImagePolicyRejection('InputImageSensitiveContentDetected.PrivacyInformation'), false)
  assert.equal(isRealPersonRejection('OutputImageSensitiveContentDetected.PolicyViolation'), false)

  assert.equal(isImagePolicyRejection('网络超时'), false)
  assert.equal(isRealPersonRejection('网络超时'), false)
})

test('定妆图失败的提示要指名道姓、给出可操作的下一步', () => {
  const out = explainPortraitError('周叔', OUTPUT_POLICY)
  assert.ok(out.includes('周叔'))            // 是谁
  assert.ok(out.includes('外貌'))            // 改哪里
  assert.ok(out.includes('换画风没用'))       // 别走错路
  assert.ok(out.includes(OUTPUT_POLICY))     // 原始错误不能吞掉

  // 非风控错误：照实说，不要硬套成"去改外貌"
  const plain = explainPortraitError('苏念', '网络超时')
  assert.ok(plain.includes('苏念'))
  assert.ok(plain.includes('网络超时'))
  assert.ok(!plain.includes('换画风没用'))
})


// ── 提交期风控必须带标志 ────────────────────────────────────────────────
// 线上实测：真人照片拒审多数是**提交视频任务那一刻**当场 HTTP 400 打回的，
// 不是等任务跑完才报。而 pipeline 的自愈只认这两个标志——提交期漏了标志，
// 「换画风重出图」就永远不会发生，尽管错误文案已经这么承诺过用户了。
test('videoFailure：真人照片拒审带 imagePolicyViolation，不带 policyViolation', () => {
  const f = videoFailure(INPUT_REALPERSON)
  assert.equal(f.ok, false)
  assert.equal(f.imagePolicyViolation, true)
  assert.equal(f.policyViolation, false)
  assert.match(f.error, /疑似真人照片/)
})

test('videoFailure：文字类风控带 policyViolation，不带 imagePolicyViolation', () => {
  const f = videoFailure('OutputVideoSensitiveContentDetected.PolicyViolation something')
  assert.equal(f.imagePolicyViolation, false)
  assert.equal(f.policyViolation, true)
})

test('videoFailure：普通错误两个标志都不带，文案原样透出', () => {
  const f = videoFailure('网络超时')
  assert.equal(f.imagePolicyViolation, false)
  assert.equal(f.policyViolation, false)
  assert.equal(f.error, '网络超时')
})
