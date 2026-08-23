import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statSync, mkdirSync } from 'node:fs'
import { burnSubtitle, concatVideos, mixBgm, probeWidth, subtitlePixelSize } from '../src/ffmpeg-render.ts'
import { spawn } from 'node:child_process'

test('烧字幕 + 拼接 + 混音 端到端小样', { timeout: 120_000 }, async () => {
  const dir = '/tmp/comic-studio-test'
  mkdirSync(dir, { recursive: true })
  const ff = process.env.COMIC_FFMPEG_BIN ?? `${process.env.HOME}/.dsh/comic-studio/bin/ffmpeg`
  for (const n of [1, 2]) {
    await new Promise<void>((res, rej) => {
      const p = spawn(ff, ['-f', 'lavfi', '-i', `color=c=black:s=1080x1920:d=1:r=30`, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-shortest', '-y', `${dir}/v${n}.mp4`])
      p.on('close', (c) => c === 0 ? res() : rej(new Error('gen fail')))
    })
  }
  await burnSubtitle(`${dir}/v1.mp4`, `${dir}/b1.mp4`, '你好世界', 15, 'white')
  await burnSubtitle(`${dir}/v2.mp4`, `${dir}/b2.mp4`, '第二镜', 15, 'white')
  await concatVideos([`${dir}/b1.mp4`, `${dir}/b2.mp4`], `${dir}/merged.mp4`, `${dir}/concat.txt`)
  await mixBgm(`${dir}/merged.mp4`, `${dir}/b1.mp4`, `${dir}/final.mp4`)
  assert.ok(statSync(`${dir}/final.mp4`).size > 1000)
})

test('字幕字号按画面宽度等比：1080 保持原值，720 同比缩小', () => {
  // 1080 是基准宽，必须跟改动前的 fontSize*3.5 严格一致——老素材一个像素都不能变
  assert.equal(subtitlePixelSize(15, 1080), 15 * 3.5)
  assert.equal(subtitlePixelSize(15, 720), 35)
  // 真正要保的性质：字幕占画面宽度的比例不随分辨率变化
  assert.equal(subtitlePixelSize(15, 1080) / 1080, subtitlePixelSize(15, 720) / 720)
  assert.equal(subtitlePixelSize(24, 1080) / 1080, subtitlePixelSize(24, 720) / 720)
  assert.equal(subtitlePixelSize(0.1, 720), 1)  // 不许烧出 0 号字
})

test('720x1280 素材端到端烧字幕 + 宽度探测', { timeout: 120_000 }, async () => {
  const dir = '/tmp/comic-studio-test-720'
  mkdirSync(dir, { recursive: true })
  const ff = process.env.COMIC_FFMPEG_BIN ?? `${process.env.HOME}/.dsh/comic-studio/bin/ffmpeg`
  await new Promise<void>((res, rej) => {
    const p = spawn(ff, ['-f', 'lavfi', '-i', 'color=c=black:s=720x1280:d=1:r=30', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-shortest', '-y', `${dir}/v.mp4`])
    p.on('close', (c) => c === 0 ? res() : rej(new Error('gen fail')))
  })
  assert.equal(await probeWidth(`${dir}/v.mp4`), 720)
  await burnSubtitle(`${dir}/v.mp4`, `${dir}/b.mp4`, '七二零', 15, 'white')
  assert.equal(await probeWidth(`${dir}/b.mp4`), 720)  // 烧字幕不该改变画幅
  assert.ok(statSync(`${dir}/b.mp4`).size > 1000)
})
