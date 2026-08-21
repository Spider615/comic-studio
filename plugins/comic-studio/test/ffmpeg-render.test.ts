import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statSync, mkdirSync } from 'node:fs'
import { burnSubtitle, concatVideos, mixBgm } from '../src/ffmpeg-render.ts'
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
