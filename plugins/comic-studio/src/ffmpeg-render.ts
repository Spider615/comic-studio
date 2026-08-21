import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'

const FFMPEG = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
const FONT = '/System/Library/Fonts/Hiragino Sans GB.ttc'

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', (code) => { code === 0 ? resolve() : reject(new Error(`${bin} 失败(${code}): ${err.slice(-500)}`)) })
  })
}

/** 单镜烧字幕（drawtext 已验证参数）。fontSize 为 UI 字号（15 基准），内部按 3.5 倍换算像素。 */
export async function burnSubtitle(input: string, output: string, text: string, fontSize: number, color: string): Promise<void> {
  const vf = `drawtext=fontfile='${FONT}':text='${text.replace(/'/g, '')}':fontsize=${fontSize * 3.5}:fontcolor=${color}:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h*0.85`
  await run(FFMPEG, ['-y', '-i', input, '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'copy', output])
}

/** 按文件列表顺序拼接（-c copy 流拷贝）。 */
export async function concatVideos(files: string[], output: string, listFile: string): Promise<void> {
  await writeFile(listFile, files.map((f) => `file '${f}'`).join('\n'))
  await run(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', output])
}

/** 混入 BGM（0.3 音量，成片视频长度为上限）。 */
export async function mixBgm(video: string, bgmMp3: string, output: string): Promise<void> {
  await run(FFMPEG, ['-y', '-i', video, '-i', bgmMp3, '-filter_complex', '[1:a]volume=0.3[bg];[0:a][bg]amix=inputs=2:duration=first[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', output])
}

/** 探测本地视频实际时长（秒）；失败返回 null。 */
export async function probeDuration(file: string): Promise<number | null> {
  const ffprobe = process.env.COMIC_FFPROBE_BIN ?? '/opt/homebrew/bin/ffprobe'
  return new Promise((resolve) => {
    const p = spawn(ffprobe, ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += String(d) })
    p.on('error', () => resolve(null))
    p.on('close', (code) => {
      const v = Number.parseFloat(out.trim())
      resolve(code === 0 && Number.isFinite(v) ? v : null)
    })
  })
}

export interface RenderInput { localVideoFiles: string[]; subtitles: { text: string; size: number; color: string }[]; bgmMp3Path: string; workDir: string }

/** 完整渲染：逐镜烧字幕 → 拼接 → 混 BGM → final.mp4。 */
export async function renderFinalMp4(input: RenderInput, outPath: string): Promise<string> {
  await mkdir(input.workDir, { recursive: true })
  const burned: string[] = []
  for (let i = 0; i < input.localVideoFiles.length; i++) {
    const s = input.subtitles[i]!
    const out = join(input.workDir, `burn_${i}.mp4`)
    await burnSubtitle(input.localVideoFiles[i]!, out, s.text, s.size, s.color)
    burned.push(out)
  }
  const merged = join(input.workDir, 'merged.mp4')
  await concatVideos(burned, merged, join(input.workDir, 'concat.txt'))
  await mixBgm(merged, input.bgmMp3Path, outPath)
  return outPath
}
