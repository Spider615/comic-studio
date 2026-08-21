import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractDirectUrl } from '../src/bgm.ts'

test('提取绝对直链', () => {
  const html = '<a href="https://onlyfiles.com/dl/1787154740.1bbfc0d6cc02deda/wDwzwyA2LOnk/ep1_bgm.mp3">x</a>'
  assert.equal(extractDirectUrl(html), 'https://onlyfiles.com/dl/1787154740.1bbfc0d6cc02deda/wDwzwyA2LOnk/ep1_bgm.mp3')
  assert.equal(extractDirectUrl('<a href="/other">x</a>'), null)
})
