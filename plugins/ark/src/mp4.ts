/**
 * 从 MP4 字节里读真实时长，零依赖。
 *
 * 为什么需要：方舟返回的 `duration` 是**请求值**不是实际值——
 * 实测请求 5 秒得到 5.056 秒。15 个分镜累积约 840ms 漂移，
 * 剪映草稿里字幕会逐渐对不上画面。所以必须按实际时长排时间轴。
 *
 * 镜像素材时本来就要把字节下载下来，顺手解析，不额外引 ffmpeg。
 */

/** 遍历 MP4 box 树找到 moov/mvhd，返回时长（秒）；解析不出返回 null。 */
export function readMp4Duration(buf: Buffer): number | null {
  const mvhd = findBox(buf, 0, buf.length, ['moov', 'mvhd'])
  if (!mvhd) return null

  // mvhd: version(1) flags(3) 之后，v0 用 32 位、v1 用 64 位时间字段
  const version = buf[mvhd.start]
  if (version === undefined) return null

  try {
    if (version === 1) {
      // v1: creation(8) modification(8) timescale(4) duration(8)
      const timescale = buf.readUInt32BE(mvhd.start + 4 + 16)
      const duration = Number(buf.readBigUInt64BE(mvhd.start + 4 + 20))
      return timescale > 0 ? duration / timescale : null
    }
    // v0: creation(4) modification(4) timescale(4) duration(4)
    const timescale = buf.readUInt32BE(mvhd.start + 4 + 8)
    const duration = buf.readUInt32BE(mvhd.start + 4 + 12)
    return timescale > 0 ? duration / timescale : null
  } catch {
    return null
  }
}

/** 按路径逐层下钻找 box，返回其载荷区间。 */
function findBox(
  buf: Buffer,
  start: number,
  end: number,
  path: string[],
): { start: number; end: number } | null {
  const [want, ...rest] = path
  if (!want) return null

  let offset = start
  while (offset + 8 <= end) {
    const size = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)

    // size=0 表示延伸到文件末尾；size=1 表示用随后的 64 位扩展长度
    let boxEnd: number
    let payload = offset + 8
    if (size === 0) {
      boxEnd = end
    } else if (size === 1) {
      boxEnd = offset + Number(buf.readBigUInt64BE(offset + 8))
      payload = offset + 16
    } else {
      boxEnd = offset + size
    }
    if (boxEnd <= offset || boxEnd > end) return null

    if (type === want) {
      return rest.length === 0
        ? { start: payload, end: boxEnd }
        : findBox(buf, payload, boxEnd, rest)
    }
    offset = boxEnd
  }
  return null
}
