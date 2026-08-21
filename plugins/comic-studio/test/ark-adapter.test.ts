import { test } from 'node:test'
import assert from 'node:assert/strict'
import { animeStylePrefix, cinematicPrefix, isRealPersonRejection, softenMotionPrompt } from '../src/ark-adapter.ts'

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
