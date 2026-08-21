import { readFile, readdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { extractDraftId } from './jcaigc-adapter.ts'

export function draftAssetsDir(draftId: string): string {
  return join(homedir(), 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft', draftId, 'assets')
}

/** 读文件头 256 字节判断是否 HTML 假 mp3。 */
export async function looksLikeHtml(path: string): Promise<boolean> {
  const head = (await readFile(path)).subarray(0, 256).toString('latin1').toLowerCase()
  return head.includes('<!doctype') || head.includes('<html')
}

export interface RepairResult { repaired: string[]; missing: boolean; errors: string[] }

/** 检查草稿 audios 目录：凡 HTML 假 mp3 用本地正确文件覆盖（备份 .html.bak）。baseDir 供测试注入。 */
export async function repairDraftBgm(draftUrl: string, correctMp3Path: string, baseDir = draftAssetsDir(extractDraftId(draftUrl))): Promise<RepairResult> {
  const audios = join(baseDir, 'audios')
  const repaired: string[] = []
  const errors: string[] = []
  let entries: string[] = []
  try { entries = await readdir(audios) } catch { return { repaired, missing: true, errors: [] } }
  for (const name of entries) {
    if (!name.endsWith('.mp3')) continue
    const p = join(audios, name)
    try {
      if (await looksLikeHtml(p)) {
        await copyFile(p, p + '.html.bak')
        await copyFile(correctMp3Path, p)
        repaired.push(name)
      }
    } catch (e) { errors.push(`${name}: ${(e as Error).message}`) }
  }
  return { repaired, missing: false, errors }
}
