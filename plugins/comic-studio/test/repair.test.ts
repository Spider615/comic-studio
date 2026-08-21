import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { repairDraftBgm, looksLikeHtml } from '../src/repair.ts'

test('HTML 假 mp3 被覆盖并备份', async () => {
  const dir = '/tmp/repair-test/com.lveditor.draft/abc/assets/audios'
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'fake.mp3'), '<!DOCTYPE html><html></html>')
  await writeFile('/tmp/repair-test/good.mp3', Buffer.from('ID3GOOD'))
  const r = await repairDraftBgm('https://x/get_draft?draft_id=abc', '/tmp/repair-test/good.mp3', '/tmp/repair-test/com.lveditor.draft/abc/assets')
  assert.deepEqual(r.repaired, ['fake.mp3'])
  assert.equal(await looksLikeHtml(join(dir, 'fake.mp3')), false)
  assert.equal((await readFile(join(dir, 'fake.mp3'))).toString(), 'ID3GOOD')
  assert.ok(await looksLikeHtml(join(dir, 'fake.mp3.html.bak')))
})

test('目录不存在返回 missing', async () => {
  const r = await repairDraftBgm('https://x/get_draft?draft_id=nope', '/tmp/x.mp3', '/tmp/repair-test/nope/assets')
  assert.equal(r.missing, true)
})
