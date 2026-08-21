/**
 * ffmpeg / ffprobe 底层封装。
 *
 * 一律用参数数组 spawn，不走 shell —— 字幕文本、文件名里可能有引号、分号、
 * 中文标点，拼字符串进 shell 既会炸也是注入面。
 */

import { spawn } from 'node:child_process'

export interface FfmpegBinaries {
  ffmpeg: string
  ffprobe: string
}

export function resolveBinaries(): FfmpegBinaries {
  return {
    ffmpeg: process.env.FFMPEG_BIN ?? 'ffmpeg',
    ffprobe: process.env.FFPROBE_BIN ?? 'ffprobe',
  }
}

export class FfmpegError extends Error {
  constructor(readonly exitCode: number | null, readonly stderrTail: string) {
    super(`ffmpeg 退出码 ${exitCode}：${stderrTail}`)
    this.name = 'FfmpegError'
  }
}

/** 跑一个命令，返回 stdout；失败时把 stderr 尾部带进异常（ffmpeg 的真正错因都在末尾）。 */
export function run(bin: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })

    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (c) => { stdout += c })
    // 只留尾部，避免长任务把内存吃满。
    child.stderr.on('data', (c) => { stderr = (stderr + c).slice(-4000) })

    const onAbort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', onAbort, { once: true })

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error(`无法启动 ${bin}：${err.message}。未安装 ffmpeg 时可用 FFMPEG_BIN 指定路径。`, { cause: err }))
    })

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort)
      if (signal?.aborted) return reject(new Error('已取消'))
      if (code === 0) return resolve(stdout)
      reject(new FfmpegError(code, stderr.trim().split('\n').slice(-6).join('\n')))
    })
  })
}

/** 读媒体时长（秒）。分镜时长以配音长度为准，所以这一步是必需的。 */
export async function probeDuration(ffprobe: string, file: string, signal?: AbortSignal): Promise<number> {
  const out = await run(ffprobe, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file,
  ], signal)

  const seconds = Number.parseFloat(out.trim())
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`无法读取时长：${file}（ffprobe 返回 "${out.trim()}"）`)
  }
  return seconds
}

/**
 * 探测构建是否带某个 filter。
 *
 * ⚠️ 不能用 `ffmpeg -h filter=<name>` 判断 —— 那条命令对**未知 filter 也返回退出码 0**，
 * 只在 stdout 打印 "Unknown filter"。必须解析 `-filters` 列表。
 * Homebrew 的精简构建就没有 libass，`subtitles`/`ass`/`drawtext` 全缺。
 */
export async function hasFilter(ffmpeg: string, name: string): Promise<boolean> {
  try {
    const out = await run(ffmpeg, ['-hide_banner', '-filters'])
    // 每行形如 " ... name  V->V  描述"，取第二列精确比对。
    return out.split('\n').some((line) => line.trim().split(/\s+/)[1] === name)
  } catch {
    return false
  }
}
