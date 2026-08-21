import { spawn } from 'node:child_process'
import { readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// gen_bgm.py 的候选路径：
// - 编译产物 dist/bgm.js：`../assets` 回指包根 assets/（正确位置）
// - src 直跑（--experimental-strip-types 测试）：相对 src/ 需回退 `./assets`
// 用 existsSync 依次探测，先试 `../assets`（dist 正确路径），再试 `./assets`（src 直跑兜底）。
const PY_CANDIDATES = [
  fileURLToPath(new URL('../assets/gen_bgm.py', import.meta.url)),
  fileURLToPath(new URL('./assets/gen_bgm.py', import.meta.url)),
]

function resolvePy(): string {
  for (const p of PY_CANDIDATES) {
    if (existsSync(p)) return p
  }
  throw new Error(`找不到 gen_bgm.py，已尝试: ${PY_CANDIDATES.join(', ')}`)
}

export async function synthBgm(durationSeconds: number, outWav: string): Promise<void> {
  await mkdir(dirname(outWav), { recursive: true })
  const py = resolvePy()
  await new Promise<void>((resolve, reject) => {
    const p = spawn('python3', [py, outWav, String(durationSeconds)], { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', (code) => { code === 0 ? resolve() : reject(new Error(`BGM 合成失败(${code}): ${err}`)) })
  })
}

/** 从 onlyfiles 页面 HTML 提取 /dl/ 直链（绝对 URL）。 */
export function extractDirectUrl(html: string): string | null {
  const m = html.match(/href="(https:\/\/onlyfiles\.com\/dl\/[^"]+)"/)
  return m ? m[1] : null
}

/** 上传 mp3 到 onlyfiles 并返回验证过的直链。 */
export async function uploadBgm(localMp3Path: string, filename: string): Promise<string> {
  const buf = await readFile(localMp3Path)
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type: 'audio/mpeg' }), filename)
  const up = await fetch('https://api.onlyfiles.com/v1/upload', { method: 'POST', body: fd })
  if (!up.ok) throw new Error(`onlyfiles 上传失败 HTTP ${up.status}`)
  const json = await up.json() as { data?: { file?: { url?: { full?: string } } } }
  const pageUrl = json?.data?.file?.url?.full
  if (!pageUrl) throw new Error('onlyfiles 响应缺页面 URL: ' + JSON.stringify(json))
  const html = await (await fetch(pageUrl)).text()
  const direct = extractDirectUrl(html)
  if (!direct) throw new Error('页面中找不到 /dl/ 直链')
  const res = await fetch(direct)
  const body = new Uint8Array(await res.arrayBuffer())
  if (res.headers.get('content-type') !== 'audio/mpeg') throw new Error('直链非 audio/mpeg')
  if (body.length !== buf.length) throw new Error(`字节数不符 ${body.length} != ${buf.length}`)
  return direct
}
