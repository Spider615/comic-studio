/**
 * 生成 ASS 字幕。
 *
 * 为什么是 ASS 而不是 SRT + force_style：
 * filtergraph 里逗号是 filter 分隔符，`force_style='FontName=X,FontSize=42'`
 * 会被解析器截断报 "No option name near ..."，转义规则还随 ffmpeg 版本变。
 * 把样式写进 ASS 文件本身，filter 参数就只剩一个文件名，彻底躲开转义问题，
 * 而且能控制描边、阴影、边距、自动换行等 SRT 表达不了的东西。
 */

export interface SubtitleStyle {
  /** 字体名（由 fontconfig 解析，不是文件路径）。中文默认用 PingFang SC。 */
  fontName: string
  fontSize: number
  /** 正文颜色，&HAABBGGRR（ASS 是 BGR 且 alpha 反向：00 不透明） */
  primaryColour: string
  outlineColour: string
  outline: number
  shadow: number
  /** 距底部边距（像素） */
  marginV: number
  marginH: number
}

export const DEFAULT_STYLE: SubtitleStyle = {
  fontName: 'PingFang SC',
  fontSize: 54,
  primaryColour: '&H00FFFFFF',   // 白字
  outlineColour: '&HC0000000',   // 半透明黑描边，保证任何画面上都可读
  outline: 3,
  shadow: 1,
  marginV: 180,
  marginH: 80,
}

/** 秒 → ASS 时间戳 h:mm:ss.cc（厘秒，注意不是毫秒） */
function stamp(seconds: number): string {
  const total = Math.max(0, seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = Math.floor(total % 60)
  const cs = Math.round((total - Math.floor(total)) * 100)
  // 四舍五入可能进位到 100，规避掉。
  const cc = cs === 100 ? 99 : cs
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cc).padStart(2, '0')}`
}

/** ASS 的转义：换行是字面 \N，花括号是覆盖标签的定界符。 */
function escapeText(text: string): string {
  return text
    .replace(/\\/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r?\n/g, '\\N')
    .trim()
}

export interface SubtitleCue {
  start: number
  end: number
  text: string
}

export function buildAss(
  cues: SubtitleCue[],
  width: number,
  height: number,
  style: SubtitleStyle = DEFAULT_STYLE,
): string {
  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',              // 不自动均分行，按边距换行
    'ScaledBorderAndShadow: yes', // 描边随分辨率缩放，否则竖屏上描边会细到看不见
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour,'
      + ' BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle,'
      + ' BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${style.fontName},${style.fontSize},${style.primaryColour},&H000000FF,`
      + `${style.outlineColour},&H80000000,0,0,0,0,100,100,0,0,1,${style.outline},${style.shadow},`
      + `2,${style.marginH},${style.marginH},${style.marginV},1`,   // Alignment=2 底部居中
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ]

  const events = cues
    .filter((c) => c.text.trim() && c.end > c.start)
    .map((c) => `Dialogue: 0,${stamp(c.start)},${stamp(c.end)},Default,,0,0,0,,${escapeText(c.text)}`)

  return [...header, ...events, ''].join('\n')
}
