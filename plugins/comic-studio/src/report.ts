/**
 * 后台任务的**成果汇总**：跑完到底跑出了什么。
 *
 * 跟进度摘要（studio-tools 的 autopilotLine）分工不同：那个答「跑到哪了」，
 * 这个答「跑出了什么」。用户说的「跑完汇总给我结果」要的是后者——只报
 * 「剧本 12/12」等于什么都没说，他想知道的是十二集分别讲了什么。
 *
 * 拆成纯函数单独一个模块，跟 autopilot-plan.ts 同一个理由：能单测。汇总是
 * 唯一会被原样送到用户眼前的一段文字（作业的最终产出、跑完主动汇报的通知、
 * wait 工具的返回值都是它），措辞和缺字段时的降级都得测得到。
 */
import type { AutopilotState } from './autopilot.js'
import type { DeliverableRow, RunRow, ShotRow } from './types.js'

/** 汇总要用到的每一集的库内事实。标题和梗概以库为准——进度表里那份只在写完
 *  那一刻记过标题，梗概从来没进去过。 */
export interface ReportEpisode {
  id: string
  title: string
  logline: string
  shotCount: number
  hasFilm: boolean
}

/** 人话时长。 */
export function humanDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000))
  if (sec < 60) return `${sec} 秒`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分 ${sec % 60} 秒`
  return `${Math.floor(min / 60)} 小时 ${min % 60} 分`
}

/** 一行标题：起过名的用书名号，没起过名的按集号叫。 */
function episodeName(idx: number, title: string): string {
  const t = title.trim()
  return t === '' ? `第${idx}集（未命名）` : `第${idx}集《${t}》`
}

/** 这一趟到底是什么结局。 */
function headline(s: AutopilotState): string {
  switch (s.status) {
    case 'completed': return `✅ 一条龙跑完了${s.failed > 0 ? `，其中 ${s.failed} 集没成` : ''}`
    case 'failed': return `❌ 一条龙中途停了：${s.error ?? '未知原因'}`
    case 'paused': return `⏸ 一条龙被暂停了${s.currentIdx === null ? '' : `，停在第 ${s.currentIdx} 集`}`
    case 'cancelled': return '⏹ 一条龙被停掉了'
    default: return `一条龙进行中，当前第 ${s.currentIdx ?? '?'} 集`
  }
}

/** 结尾那句「接下来能干什么」。没有下一步就不说。 */
function nextStep(s: AutopilotState): string {
  if (s.status === 'paused') return '\n还没做完的可以继续跑（studio_autopilot_resume），已完成的会自动跳过。'
  if (s.status === 'failed' || s.failed > 0) return '\n没成的集可以重跑（studio_autopilot_resume），已完成的会自动跳过。'
  return ''
}

/**
 * 渲染成果汇总。
 *
 * @param s        进度表里的那一趟（含每集每步的状态与失败原因）
 * @param project  库里的现状：剧名 + 这些集现在长什么样
 */
export function renderAutopilotReport(
  s: AutopilotState,
  project: { title: string; episodes: readonly ReportEpisode[] },
): string {
  const byId = new Map(project.episodes.map((e) => [e.id, e]))
  const full = s.plan.scope === 'full'

  const rows = s.episodes.map((e) => {
    const row = byId.get(e.id)
    const failed = e.script === 'failed' || e.media === 'failed'
    const bits: string[] = []
    if (row !== undefined && row.shotCount > 0) bits.push(`${row.shotCount} 镜`)
    if (full) bits.push(row?.hasFilm === true ? '已出成片' : `出片=${e.media}`)
    else if (e.script === 'skipped') bits.push('剧本沿用原有')
    const logline = (row?.logline ?? '').trim()
    return `  ${failed ? '❌ ' : ''}${episodeName(e.idx, row?.title ?? e.title)}`
      + (bits.length === 0 ? '' : ` ${bits.join('，')}`)
      + (logline === '' ? '' : `\n    梗概：${logline}`)
      + (e.note === null ? '' : `\n    ⚠️ ${e.note}`)
  })

  return `${headline(s)}，用时 ${humanDuration((s.finishedAt ?? Date.now()) - s.startedAt)}。\n`
    + `  剧本 ${s.scriptDone}/${s.scriptTotal}${full ? `，出片 ${s.mediaDone}/${s.mediaTotal}` : ''}\n\n`
    + `《${project.title}》各集成果：\n${rows.join('\n')}\n`
    + nextStep(s)
}

/**
 * 一次出片的结果/进度明细。
 *
 * 跟上面那份汇总同一个用途，只是粒度是「一集里的每一镜」：作业的最终产出、
 * studio_run_status、studio_run_wait 共用这一份，省得三处措辞各说各的。
 */
export function renderRunReport(d: { run: RunRow; shots: readonly ShotRow[]; deliverables: readonly DeliverableRow[] }): string {
  const videos = d.shots.filter((s) => s.videoUrl !== null).length
  const images = d.shots.filter((s) => s.imageUrl !== null).length
  const bad = d.shots.filter((s) => s.error !== null)
  return `出片 [${d.run.status}]${d.run.stage === null ? '' : ` 阶段=${d.run.stage}`}\n`
    + `进度：${d.run.progress}\n`
    + `分镜：${d.shots.length} 镜，已出图 ${images}，已出视频 ${videos}\n`
    + (bad.length === 0 ? '' : `失败的镜：\n${bad.map((s) => `  第${s.idx}镜 shot_id=${s.id}：${s.error}`).join('\n')}\n`)
    + (d.run.error === null ? '' : `❌ ${d.run.error}\n`)
    + (d.deliverables.length === 0 ? '还没有交付物。' : `交付物：\n${d.deliverables.map((x) => `  ${x.kind}：${x.value}`).join('\n')}`)
}
