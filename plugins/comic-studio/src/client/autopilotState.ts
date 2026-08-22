/**
 * 一条龙进度状态的客户端镜像（服务端 autopilot.ts 的形状）+ 两个展示助手。
 *
 * 单独一个模块，是因为底栏（StudioView）和剧集列表（SeriesView）都要用它，
 * 而这两者是父子关系——放在父组件里，子组件就得反向 import 父组件，绕成环。
 */

export interface AutopilotEpisodeState {
  id: string
  idx: number
  title: string
  /** pending | running | done | skipped | failed */
  script: string
  media: string
  note: string | null
}

export interface AutopilotState {
  projectId: string
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
  phase: 'script' | 'media' | null
  currentIdx: number | null
  currentRunId: string | null
  /** 出片细分阶段：images / videos / bgm / draft / mp4 / repair。 */
  stage: string | null
  episodes: AutopilotEpisodeState[]
  scriptDone: number
  scriptTotal: number
  mediaDone: number
  mediaTotal: number
  failed: number
  error: string | null
  startedAt: number
  finishedAt: number | null
  plan: { targetCount: number; scope: string; overwriteScript: boolean }
}

/** 出片阶段的细分步骤，给进度标签一个人话名字。 */
export const STAGE_LABEL: Record<string, string> = {
  images: '出图', videos: '出片', bgm: '配乐', draft: '剪映草稿', mp4: '合成成片', repair: '收尾',
}

export function stageLabel(stage: string | null): string | null {
  if (stage === null) return null
  return STAGE_LABEL[stage] ?? stage
}

/** 底栏那枚进度标签：一眼看出在哪一集、哪一步。 */
export function autopilotLabel(a: AutopilotState): string {
  if (a.phase === 'script') return `写第 ${a.currentIdx ?? '?'} 集 · ${a.scriptDone}/${a.scriptTotal}`
  if (a.phase === 'media') {
    const st = stageLabel(a.stage)
    return `第 ${a.currentIdx ?? '?'} 集${st !== null ? ' · ' + st : ''} · ${a.mediaDone}/${a.mediaTotal}`
  }
  return '准备中'
}

/** 暂停后停在哪儿。服务端只对暂停这一个终态保留 phase/currentIdx。 */
export function autopilotPausedWhere(a: AutopilotState): string {
  if (a.currentIdx === null) return '已暂停'
  return `已暂停在第 ${a.currentIdx} 集（${a.phase === 'media' ? '出片' : '写剧本'}）`
}

/** 一条龙收尾时那一句话。做了多少、挂了多少，都要说清楚。 */
export function autopilotEndMessage(a: AutopilotState): string {
  const did = [
    a.scriptDone > 0 ? `写好 ${a.scriptDone} 集剧本` : null,
    a.mediaDone > 0 ? `出片 ${a.mediaDone} 集` : null,
  ].filter((x) => x !== null).join('，')
  const tail = a.failed > 0 ? `；${a.failed} 集出片失败，进那一集点「生成本集」可单独重试` : ''
  if (a.status === 'completed') return (did === '' ? '没有要做的事' : `一条龙完成：${did}`) + tail
  if (a.status === 'paused') return `已暂停${did === '' ? '' : '：' + did}，点「继续」接着跑` + tail
  if (a.status === 'cancelled') return (did === '' ? '已停止，这一趟还没做完任何一步' : `已停止：${did}，已保留`) + tail
  return a.error ?? '一条龙失败'
}
