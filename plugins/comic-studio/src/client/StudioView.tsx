/**
 * 短剧工场的整页工作台。
 *
 * 三栏：项目导航 / 编辑区 / 预览进度。编辑区有两级——
 *   选中项目（未选集）→ 剧设定页 SeriesView：剧名、全剧主线、统一风格词、
 *                        角色班底、分集列表。一部剧只定义一次。
 *   选中某一集       → 剧集页 ScriptEditor：本集标题、本集梗概、本集分镜。
 *
 * 数据与动作全部集中在这一层，子组件只负责排版和事件回调——这样底部动作条
 * 能同时读到草稿（是否有未保存改动、共几镜）和运行状态（生成中 / 已暂停），
 * 不必在兄弟组件之间来回镜像状态。
 */
import * as React from 'react'
import {
  Button,
  Tooltip,
  IconPlayOutline16,
  IconPauseOutline16,
  IconStopFill16,
  IconLoadingOutline16,
  IconSparkle16,
  IconCheckOutline14,
  IconPanelLeftOutline16,
  IconWarningOutline16,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ProjectRail } from './ProjectRail.js'
import { ScriptEditor } from './ScriptEditor.js'
import { SeriesView, type EpisodeSummary } from './SeriesView.js'
import { CanvasView } from './CanvasView.js'
import { PreviewPane } from './PreviewPane.js'
import { Skeleton, Spinner, LoadError, type AsyncState } from './Loading.js'
import { ModeSwitch } from './ModeSwitch.js'
import { GlyphClapper, GlyphMengxu } from './icons.js'
import { AutopilotDialog, type AutopilotPlan } from './AutopilotDialog.js'
import { autopilotEndMessage, autopilotLabel, type AutopilotState } from './autopilotState.js'
import { MediaViewer, type ViewerItem, type ViewerRequest } from './MediaViewer.js'
import { ConfirmDialog, useToast, type ConfirmRequest } from './ui.js'
import { MIN_SHOTS, useScriptDraft } from './scriptDraft.js'
import { useSeriesDraft } from './seriesDraft.js'

export interface StudioApi {
  envStatus(): Promise<{ arkKey: boolean; ffmpeg: boolean }>
  projectList(): Promise<{ id: string; title: string; status: string; mode: 'studio' | 'canvas'; episodeCount: number; updatedAt: number; episodes: { id: string; idx: number; title: string; status: string }[] }[]>
  projectCreate(request: { title: string; mode?: 'studio' | 'canvas' }): Promise<{ id: string; episodeId: string; mode: 'studio' | 'canvas' }>
  projectRename(request: { id: string; title: string }): Promise<null>
  projectDelete(request: { id: string }): Promise<null>
  projectDuplicate(request: { id: string }): Promise<{ id: string }>
  projectGet(request: { id: string }): Promise<{ project: any; characters: any[]; episodes: EpisodeSummary[] }>
  projectSave(request: { id: string; title: string; synopsis: string; stylePrefix: string; characters: { name: string; appearance: string }[] }): Promise<null>
  projectBibleGenerate(request: { projectId: string; oneSentence: string }): Promise<{ ok: true; bible: any } | { ok: false; error: string }>
  autopilotStart(request: { projectId: string; targetCount: number; scope: 'script' | 'full'; overwriteScript: boolean }): Promise<AutopilotState>
  autopilotStatus(request: { projectId: string }): Promise<AutopilotState | null>
  autopilotPause(request: { projectId: string }): Promise<{ ok: boolean; note: string }>
  autopilotResume(request: { projectId: string }): Promise<AutopilotState>
  autopilotCancel(request: { projectId: string }): Promise<{ ok: boolean; note: string }>
  episodeCreate(request: { projectId: string; title?: string }): Promise<{ id: string }>
  episodeDelete(request: { id: string }): Promise<null>
  episodeRename(request: { id: string; title: string }): Promise<null>
  episodeScriptGenerate(request: { episodeId: string; hint: string }): Promise<{ ok: true; script: any; bibleCreated?: boolean } | { ok: false; error: string }>
  episodeSetResolution(request: { episodeId: string; resolution: '720p' | '1080p' }): Promise<{ changed: boolean; discardedVideos: number; resolution: string }>
  episodeStoryboardGet(request: { episodeId: string }): Promise<{ project: any; episode: any; script: any; shots: any[]; characters: any[]; latestRun: any | null }>
  episodeStoryboardSave(request: { episodeId: string; episode: { title: string; logline: string }; shots: any[] }): Promise<null>
  runCancel(request: { runId: string }): Promise<{ ok: boolean; note: string }>
  runPause(request: { runId: string }): Promise<{ ok: boolean; note: string }>
  runResume(request: { episodeId: string }): Promise<{ runId: string }>
  runStart(request: { episodeId: string }): Promise<{ runId: string }>
  runStatus(request: { runId: string }): Promise<{ run: any; shots: any[]; deliverables: any[] }>
  shotRetry(request: { shotId: string; scope?: 'video' | 'all' }): Promise<{ scope: string; keptImage: boolean }>
}

const ASIDE_WIDTH = '352px'

export function StudioView({ api }: { api: StudioApi }) {
  const [projects, setProjects] = React.useState<any[]>([])
  // 三态而不是布尔量：projects 为 [] 有三种完全不同的含义——还在等、真的
  // 一部剧都没有、要不到了。原来三者共用同一个空数组，于是首屏和断网都会
  // 渲染成「还没有剧目」，用户当真去点＋建一部，凭空多出一堆空项目。
  const [projectsState, setProjectsState] = React.useState<AsyncState>('loading')
  const [seriesState, setSeriesState] = React.useState<AsyncState>('loading')
  const [storyState, setStoryState] = React.useState<AsyncState>('loading')
  // 新建剧集串了三发请求（建集 → 刷列表 → 刷剧设定），期间按钮必须锁住，
  // 否则连点几下就真的连建好几集。
  const [addBusy, setAddBusy] = React.useState(false)
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [episodeId, setEpisodeId] = React.useState<string | null>(null)
  const [sentence, setSentence] = React.useState('')
  const [genBusy, setGenBusy] = React.useState(false)
  const [saveBusy, setSaveBusy] = React.useState(false)
  const [series, setSeries] = React.useState<any>(null)
  const [story, setStory] = React.useState<any>(null)
  const [run, setRun] = React.useState<any>(null)
  const [log, setLog] = React.useState('')
  const [asideOpen, setAsideOpen] = React.useState(true)
  const [confirm, setConfirm] = React.useState<ConfirmRequest | null>(null)
  const [autoOpen, setAutoOpen] = React.useState(false)
  const [auto, setAuto] = React.useState<AutopilotState | null>(null)
  // 大图查看器。中栏和右栏都要能打开它，所以状态放在两者的共同祖先。
  const [viewer, setViewer] = React.useState<ViewerRequest | null>(null)
  const openViewer = React.useCallback((items: ViewerItem[], index = 0) => {
    if (items.length > 0) setViewer({ items, index })
  }, [])
  const { notify, node: toastNode } = useToast()

  const seriesDraft = useSeriesDraft(series)
  const draft = useScriptDraft(story)

  const refreshProjects = React.useCallback(async () => {
    try { setProjects(await api.projectList()); setProjectsState('ready') }
    catch (e) { setProjectsState('error'); notify('项目列表加载失败：' + String(e), true) }
  }, [api, notify])
  React.useEffect(() => { void refreshProjects() }, [refreshProjects])
  // 重试按钮专用：refreshProjects 刻意**不**翻 loading（后台每刷一次列表就
  // 闪一屏骨架会很吵），但用户手点重试时必须当场看到东西在动。
  const retryProjects = React.useCallback(() => {
    setProjectsState('loading')
    void refreshProjects()
  }, [refreshProjects])

  const [env, setEnv] = React.useState<{ arkKey: boolean; ffmpeg: boolean } | null>(null)
  React.useEffect(() => {
    void api.envStatus().then(setEnv).catch(() => setEnv({ arkKey: true, ffmpeg: true }))
  }, [api])

  // ── 加载 ──────────────────────────────────────────────
  const seriesSeq = React.useRef(0)
  const loadSeries = React.useCallback(async (pid: string) => {
    const seq = ++seriesSeq.current
    setSeriesState('loading')
    try {
      const data = await api.projectGet({ id: pid })
      if (seq !== seriesSeq.current) return
      setSeries(data)
      setSeriesState('ready')
    } catch (e) {
      if (seq !== seriesSeq.current) return
      // 失败必须留在界面上。只弹一条几秒后自己消失的 toast，用户错过就再也
      // 看不到，而中栏的骨架屏会一直转下去——那是「永远在加载」，不是「失败」。
      setSeriesState('error')
      notify('剧设定加载失败：' + String(e), true)
    }
  }, [api, notify])

  // 切到某部剧时先问一次一条龙状态：上次可能还在后台跑（服务端任务不随
  // 页面走），不问的话界面会以为什么都没发生，还允许再点一次。
  // 这一问在途时 auto 还是 null，底栏据此显示「一键成片」可点——可后台其实
  // 正跑着。那一小段窗口足够用户再点一次，于是同一部剧起两条流水线。所以
  // 单独记一位「还没问到」，问出结果之前按钮先锁上。
  const [autoState, setAutoState] = React.useState<AsyncState>('loading')
  React.useEffect(() => {
    if (projectId === null) { setAuto(null); setAutoState('ready'); return }
    let alive = true
    setAutoState('loading')
    void api.autopilotStatus({ projectId })
      .then((st) => { if (alive) { setAuto(st); setAutoState('ready') } })
      .catch(() => { if (alive) { setAuto(null); setAutoState('ready') } })
    return () => { alive = false }
  }, [api, projectId])

  // 一条龙进行中：每 2.5s 轮询，并在"又推进一集"时刷新剧设定页，
  // 让剧集列表里的标题、梗概、出图进度一集一集地长出来。
  const autoRunning = auto !== null && auto.status === 'running'
  React.useEffect(() => {
    if (!autoRunning || projectId === null) return
    let lastStep = -1
    const t = setInterval(async () => {
      try {
        const st = await api.autopilotStatus({ projectId })
        if (st === null) { setAuto(null); return }
        if (st.status !== 'running') {
          clearInterval(t)
          // 顺序很重要：先把剧集列表刷成最新，最后才翻掉"运行中"。
          // 反过来的话，进度条会比数据早一拍消失，刚做完的那一集有一瞬
          // 仍显示旧状态——看上去像最后一集没做成。
          await loadSeries(projectId)
          await refreshProjects()
          setAuto(st)
          const msg = autopilotEndMessage(st)
          setLog(msg)
          notify(msg, st.status === 'failed')
          return
        }
        setAuto(st)
        // 用户正停在一条龙当前在拍的那一集上：把它的 run 接过来，
        // 剧集页右栏就能实时长出图和视频，而不是一片"待生成"。
        if (st.phase === 'media' && st.currentRunId !== null) {
          const filming = st.episodes.find((e) => e.idx === st.currentIdx)
          if (filming !== undefined && filming.id === episodeId) {
            setRun((prev: any) => (prev?.id === st.currentRunId ? prev : { id: st.currentRunId, status: 'running' }))
          }
        }
        const step = st.scriptDone + st.mediaDone
        if (step !== lastStep) { lastStep = step; void loadSeries(projectId); void refreshProjects() }
      } catch { /* 瞬时错误忽略，下一拍再问 */ }
    }, 2500)
    return () => clearInterval(t)
  }, [autoRunning, projectId, episodeId, api, loadSeries, refreshProjects, notify])

  const loadSeq = React.useRef(0)
  const loadEpisode = React.useCallback(async (epId: string, keepRun = false) => {
    const seq = ++loadSeq.current
    // keepRun 的调用点都是「就地刷新当前这一集」（存完盘、重试完一镜、run 跑到
    // 终态），不是切集。这时候翻成 loading 会让右栏整栏闪一下骨架——用户点的
    // 是「重出这张图」，结果满栏画面消失又回来，比不给反馈还吓人。
    if (!keepRun) setStoryState('loading')
    let data: any
    try {
      data = await api.episodeStoryboardGet({ episodeId: epId })
    } catch (e) {
      if (seq !== loadSeq.current) return
      // 没有这个 catch，一次失败会让中栏永久停在骨架屏上：storyReady 永远
      // 为 false，骨架就永远转，而用户连"出了什么事"都不知道。
      // 就地刷新失败则保留屏幕上已有的那一集（数据还是好的，只是没刷新成），
      // 一条 toast 足够；把整页换成错误卡反而丢掉了用户正在看的东西。
      if (!keepRun) setStoryState('error')
      notify('本集分镜加载失败：' + String(e), true)
      return
    }
    if (seq !== loadSeq.current) return   // 已有更新的加载，丢弃过期响应
    setStory(data)
    setStoryState('ready')
    if (keepRun) return
    const latest = data.latestRun
    if (!latest) { setRun(null); return }
    setRun({ id: latest.id, status: latest.status })
    // 已结束的 run 也补一次 runStatus：交付物（剪映草稿 / MP4 / BGM）和逐镜
    // 状态只存在于 runStatus 的响应里，不补的话刷新一次页面右栏就空了，
    // 明明已经出片却看不到产物。运行中的 run 由轮询接手，不必抢跑。
    if (latest.status === 'running') return
    void api.runStatus({ runId: latest.id })
      .then((s) => {
        if (seq !== loadSeq.current) return
        setRun({ id: latest.id, status: s.run.status, data: s })
      })
      .catch(() => { /* 补充信息而已，失败就维持没有 data 的状态 */ })
  }, [api, notify])

  // 运行中每 2s 轮询。轮询不能因为一次网络抖动就永久停摆：早期实现是 catch
  // 里直接 clearInterval，于是服务端重启（或任何瞬时错误）会让界面永远卡在
  // 「生成中」，而后台其实早已结束。这里改成容错计数，连续失败若干次才放弃。
  React.useEffect(() => {
    if (!run || run.status !== 'running') return
    const MAX_CONSECUTIVE_ERRORS = 5
    let errors = 0
    const t = setInterval(async () => {
      try {
        const s = await api.runStatus({ runId: run.id })
        errors = 0
        setRun({ id: run.id, status: s.run.status, data: s })
        if (['completed', 'failed', 'cancelled', 'paused'].includes(s.run.status)) {
          clearInterval(t)
          // 所有终态都要刷一次剧集：早期只在 completed 时刷，导致失败/取消/
          // 暂停后界面停在旧数据（图片明明生成好了还显示「待生成」）。
          if (episodeId) void loadEpisode(episodeId, true)
          const done = s.run.status === 'completed'
          const msg = done ? '本集生成完成，交付物见右栏'
            : s.run.status === 'paused' ? '已暂停，可点「继续生成」接着跑'
            : s.run.status === 'cancelled' ? '已取消'
            : '生成失败：' + (s.run?.error ?? '未知原因')
          setLog(msg)
          notify(msg, !done && s.run.status !== 'paused' && s.run.status !== 'cancelled')
        }
      } catch (e) {
        errors += 1
        if (errors >= MAX_CONSECUTIVE_ERRORS) {
          clearInterval(t)
          setLog(`状态查询连续失败 ${errors} 次，已停止轮询：` + String(e))
        }
      }
    }, 2000)
    return () => clearInterval(t)
  }, [run?.id, run?.status, episodeId, api, loadEpisode, notify])

  const running = run?.status === 'running'
  const paused = run?.status === 'paused'
  const autoPaused = auto !== null && auto.status === 'paused'
  const locked = running || genBusy || autoRunning

  const seriesReady = series !== null && series.project?.id === projectId
  // 切换剧集时 story 还是上一集的数据，草稿也还是上一集的内容。此刻若放行
  // 保存，就会把**上一集的剧本**写进**新选的这一集**——所以所有写操作都要
  // 等这一位对齐；渲染侧同样据此改出骨架屏，不闪一屏"还没有分镜"。
  const storyReady = story !== null && story.episode?.id === episodeId

  const cast: any[] = seriesReady ? series.characters : (storyReady ? story.characters : [])
  // 每一镜的最新生成态。中栏的分镜卡片据此显示状态/缩略图——草稿里那份只在
  // 重新播种时才更新，"重出视频"这类只改 shot 的操作不会触发播种。
  // 本集所有已出的分镜图，按镜序排好——查看器拿它做左右翻页的序列。
  const shotImages = React.useMemo<ViewerItem[]>(() => {
    return ((storyReady ? story.shots : []) as any[])
      .filter((s) => s.imageUrl != null && s.imageUrl !== '')
      .map((s) => ({ kind: 'image' as const, src: s.imageUrl, title: `镜 ${s.idx}`, caption: s.subtitleText }))
  }, [storyReady, story])
  /** 打开查看器并定位到某一镜（找不到就退化成只看这一张）。 */
  const viewShot = React.useCallback((idx: number, fallbackSrc?: string) => {
    const at = shotImages.findIndex((it) => it.title === `镜 ${idx}`)
    if (at >= 0) { openViewer(shotImages, at); return }
    if (fallbackSrc !== undefined) openViewer([{ kind: 'image', src: fallbackSrc, title: `镜 ${idx}` }], 0)
  }, [shotImages, openViewer])

  const liveById = React.useMemo(() => {
    const m = new Map<string, any>()
    const put = (s: any) => m.set(s.id, { status: s.status, error: s.error, imageUrl: s.imageUrl, videoUrl: s.videoUrl })
    for (const s of (storyReady ? story.shots : []) as any[]) put(s)
    // 运行中要让 runStatus 的快照盖住 story——跟右栏 PreviewPane 是同一个道理
    // （见 PreviewPane.tsx 顶部注释）：轮询每 2 秒回一次最新 shots，但它只
    // setRun({data})，**不**刷新 story（只有终态才 loadEpisode）。漏掉这一步，
    // 右栏缩略图都逐张出来了，左栏这 12 行还全写着「排队中」。
    if (run?.status === 'running') for (const s of (run?.data?.shots ?? []) as any[]) put(s)
    return m
  }, [storyReady, story, run])
  /**
   * 班底的**生成态**（定妆图出没出、失败原因），按角色名索引。
   *
   * 跟 liveById 是同一个道理：不能塞进 seriesDraft——草稿只在播种时更新，
   * 定妆图失败后 series 刷新了、草稿却还是旧的，角色卡就一直不显示错误。
   * 用名字索引：项目内角色名唯一（db 有 idx_characters_project_name），
   * 而草稿里新加的角色还没有 id。
   */
  const castLive = React.useMemo(() => {
    const m = new Map<string, { status?: string; error?: string | null; refUrl?: string | null }>()
    for (const c of (seriesReady ? series.characters : []) as any[]) {
      m.set(c.name, { status: c.status, error: c.error, refUrl: c.refUrl })
    }
    return m
  }, [seriesReady, series])
  const stylePrefix: string = seriesReady ? series.project.stylePrefix : (storyReady ? story.project.stylePrefix : '')
  const seriesEpisodes: EpisodeSummary[] = seriesReady ? series.episodes : []

  const selectedProject = projects.find((p: any) => p.id === projectId) ?? null
  const selectedEpisode = (selectedProject?.episodes ?? []).find((e: any) => e.id === episodeId) ?? null

  // ── 导航 ──────────────────────────────────────────────
  const openProject = React.useCallback((pid: string) => {
    setProjectId(pid); setEpisodeId(null); setStory(null); setRun(null); setLog(''); setSentence('')
    setStoryState('loading')
    void loadSeries(pid)
  }, [loadSeries])

  const openEpisode = React.useCallback((pid: string, epId: string) => {
    setProjectId(pid); setEpisodeId(epId); setLog(''); setSentence('')
    // 换一集就把上一集的分镜和运行状态清掉。留着不是"少刷一次"，是**右栏
    // 会原地显示上一集的图、视频段和成片**——比空白更糟，因为它看起来是对的：
    // 用户点进一集从没生成过的，却看见满栏画面和一个「已完成」。
    const same = epId === episodeId
    if (!same) { setStory(null); setRun(null) }
    // 点的是已经打开的这一集 → 当成就地刷新（keepRun），否则右栏会为了
    // 一次"刷新"把满栏画面清成骨架再长回来。
    void loadEpisode(epId, same)
    if (series?.project?.id !== pid) void loadSeries(pid)
  }, [loadEpisode, loadSeries, series, episodeId])

  // ── 动作：剧设定 ──────────────────────────────────────
  const doGenerateBible = React.useCallback(async () => {
    if (projectId === null) return
    const text = sentence.trim()
    if (text === '') { notify('先写一句话梗概', true); return }
    setGenBusy(true); setLog('正在立项：写剧名、全剧主线与角色班底…')
    try {
      const r = await api.projectBibleGenerate({ projectId, oneSentence: text })
      if (!r.ok) { setLog('立项失败：' + r.error); notify('立项失败：' + r.error, true); return }
      await loadSeries(projectId)
      await refreshProjects()
      setLog('剧设定已生成，可以开始写第 1 集了')
      notify('剧设定已生成')
    } catch (e) {
      setLog('立项失败：' + String(e)); notify('立项失败：' + String(e), true)
    } finally { setGenBusy(false) }
  }, [api, projectId, sentence, loadSeries, refreshProjects, notify])

  const requestGenerateBible = () => {
    if (sentence.trim() === '') { notify('先写一句话梗概', true); return }
    if (seriesDraft.cast.length === 0) { void doGenerateBible(); return }
    setConfirm({
      title: '重新生成剧设定？',
      description: '剧名、全剧主线与风格词会被覆盖；班底按名字对齐——同名角色保留已有定妆图，新剧本里没有的角色会被移除。已写好的各集分镜不受影响。',
      confirmLabel: '覆盖并重新生成',
      danger: true,
      onConfirm: doGenerateBible,
    })
  }

  const doSaveSeries = React.useCallback(async () => {
    if (projectId === null || saveBusy || !seriesReady) return
    const bad = seriesDraft.validate()
    if (bad !== null) { notify(bad, true); return }
    setSaveBusy(true)
    try {
      await api.projectSave({ id: projectId, ...seriesDraft.payload() })
      seriesDraft.markSaved()
      await loadSeries(projectId)
      await refreshProjects()
      setLog('剧设定已保存')
      notify('剧设定已保存')
    } catch (e) { notify('保存失败：' + String(e), true) }
    finally { setSaveBusy(false) }
  }, [api, projectId, seriesDraft, seriesReady, saveBusy, loadSeries, refreshProjects, notify])

  const startAutopilot = async (plan: AutopilotPlan) => {
    if (projectId === null) return
    setAutoOpen(false)
    setLog(plan.scope === 'full' ? '一条龙已启动：按集号顺序写剧本，再逐集出片…' : '批量写作已启动，按集号顺序写…')
    try {
      const st = await api.autopilotStart({ projectId, ...plan })
      setAuto(st)
      await refreshProjects()
      await loadSeries(projectId)
      // 有可能还没等这一发请求返回就已经跑完了（比如每一集都在花钱之前就被
      // 判为不可出片）。这时候轮询根本不会起来，收尾那句话得在这里补上，
      // 否则底栏会一直停在「已启动…」。
      if (st.status !== 'running') {
        const msg = autopilotEndMessage(st)
        setLog(msg)
        notify(msg, st.status === 'failed')
      }
    } catch (e) {
      setLog('启动失败：' + String(e))
      notify(String(e).replace(/^Error:\s*/, ''), true)
    }
  }

  /** 暂停 / 停止 / 继续。三个都只是发一个请求，随后拉一次最新状态。 */
  //
  // 记住"正在办哪一件"而不是一个布尔量：三颗按钮同处一行，只锁不标的话
  // 用户看不出自己点的是哪颗生效了。串了两发请求（发指令 + 拉状态），停得
  // 慢的时候要等好几秒，这期间原来完全没有反馈。
  const [autoAction, setAutoAction] = React.useState<'pause' | 'cancel' | 'resume' | null>(null)
  const controlAutopilot = async (action: 'pause' | 'cancel' | 'resume') => {
    if (projectId === null || autoAction !== null) return
    setAutoAction(action)
    try {
      if (action === 'resume') {
        setAuto(await api.autopilotResume({ projectId }))
        setLog('已继续：做完的会自动跳过')
        return
      }
      const r = action === 'pause' ? await api.autopilotPause({ projectId }) : await api.autopilotCancel({ projectId })
      const st = await api.autopilotStatus({ projectId })
      setAuto(st)
      // 已经停住了就直接报收尾那句话（比"已请求停止"准确），顺带刷一次列表——
      // 停得快的时候轮询根本来不及跑终态分支。还在停的过程中就先报请求已发出。
      if (st !== null && st.status !== 'running') {
        setLog(autopilotEndMessage(st))
        await loadSeries(projectId)
        await refreshProjects()
      } else {
        setLog(r.note)
      }
    } catch (e) { notify(String(e).replace(/^Error:\s*/, ''), true) }
    finally { setAutoAction(null) }
  }

  // ── 动作：本集 ────────────────────────────────────────
  const doGenerateEpisode = React.useCallback(async () => {
    if (episodeId === null) return
    setGenBusy(true)
    setLog(seriesDraft.cast.length === 0 ? '正在立项并写第 1 集，约 1~3 分钟…' : '正在写本集剧本，约 1~2 分钟…')
    try {
      const r = await api.episodeScriptGenerate({ episodeId, hint: sentence.trim() })
      if (!r.ok) { setLog('剧本生成失败：' + r.error); notify('剧本生成失败：' + r.error, true); return }
      await loadEpisode(episodeId)
      // 顺带立项的话（新项目的第一集），剧设定和侧边栏的剧名都变了，得一起刷。
      if (r.bibleCreated === true && projectId !== null) { await loadSeries(projectId); await refreshProjects() }
      setSentence('')
      setLog('本集剧本已生成，检查无误后就能生成本集')
      notify(r.bibleCreated === true ? '已立项并写好第 1 集' : '本集剧本已生成')
    } catch (e) {
      setLog('剧本生成失败：' + String(e)); notify('剧本生成失败：' + String(e), true)
    } finally { setGenBusy(false) }
  }, [api, episodeId, projectId, sentence, seriesDraft.cast.length, loadEpisode, loadSeries, refreshProjects, notify])

  const requestGenerateEpisode = () => {
    if (draft.shots.length === 0) { void doGenerateEpisode(); return }
    setConfirm({
      title: '重写这一集？',
      description: '本集已有的分镜和提示词会被整体覆盖，已生成的画面也需要重做。剧设定与班底不受影响。',
      confirmLabel: '覆盖并重写',
      danger: true,
      onConfirm: doGenerateEpisode,
    })
  }

  const doSaveEpisode = React.useCallback(async () => {
    if (episodeId === null || saveBusy || !storyReady) return
    const bad = draft.validate()
    if (bad !== null) { notify(bad, true); return }
    setSaveBusy(true)
    try {
      const { episode, shots } = draft.payload()
      await api.episodeStoryboardSave({ episodeId, episode, shots })
      draft.markSaved()
      await loadEpisode(episodeId, true)
      await refreshProjects()
      setLog('本集已保存')
      notify('本集已保存')
    } catch (e) { notify('保存失败：' + String(e), true) }
    finally { setSaveBusy(false) }
  }, [api, episodeId, draft, storyReady, saveBusy, loadEpisode, refreshProjects, notify])

  // ⌘S / Ctrl+S 保存当前这一页。工场是整页覆盖层，此时按下的保存只可能是想存这个。
  // 处理函数走 ref：草稿每次渲染都是新对象，直接进依赖数组会让监听器每帧解绑重绑。
  const saveRef = React.useRef<() => void>(() => {})
  saveRef.current = () => {
    if (locked) return
    if (episodeId !== null) { if (draft.dirty) void doSaveEpisode() }
    else if (seriesDraft.dirty) void doSaveSeries()
  }
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── 动作：生成运行 ────────────────────────────────────
  const doRun = async () => {
    if (episodeId === null || !storyReady) return
    if (draft.dirty) { notify('有未保存的改动，先保存再生成', true); return }
    setLog('本集生成已启动…')
    try {
      const { runId } = await api.runStart({ episodeId })
      setRun({ id: runId, status: 'running' })
    } catch (e) { setLog('启动失败：' + String(e)); notify('启动失败：' + String(e), true) }
  }

  // 本集当前的分辨率档。story 还没到位时先按默认档显示，避免下拉框闪一下空值。
  const resolution: '720p' | '1080p' = storyReady && story.episode?.videoResolution === '1080p' ? '1080p' : '720p'

  /**
   * 换分辨率。已经出过的视频段会被作废重出——**这是要重新花的钱**，所以先弹确认，
   * 把段数摆出来。不作废不行：一集里混着两档，成片拼出来是坏的。
   */
  const applyResolution = async (next: '720p' | '1080p') => {
    if (episodeId === null || next === resolution) return
    try {
      const r = await api.episodeSetResolution({ episodeId, resolution: next })
      await loadEpisode(episodeId, true)
      notify(r.discardedVideos > 0
        ? `已切到 ${next}，${r.discardedVideos} 段视频需重新生成（分镜图保留）`
        : `已切到 ${next}`)
    } catch (e) { notify('切换分辨率失败：' + String(e), true) }
  }

  const requestResolution = (next: '720p' | '1080p') => {
    if (episodeId === null || next === resolution) return
    const madeVideos = ((storyReady ? story.shots : []) as any[]).filter((x) => x?.videoUrl).length
    if (madeVideos === 0) { void applyResolution(next); return }
    setConfirm({
      title: `切到 ${next}？已生成的 ${madeVideos} 段视频要重出`,
      description: `一集之内所有视频段必须同一分辨率，否则拼出来的成片是坏的（帧尺寸不一致）。`
        + `所以换档会作废这 ${madeVideos} 段并重新生成，要重新花一次视频的钱。`
        + `分镜图保留、不用重出，剧本也不受影响。`,
      confirmLabel: `作废 ${madeVideos} 段并切到 ${next}`,
      danger: true,
      onConfirm: () => applyResolution(next),
    })
  }

  const doStop = async (kind: 'pause' | 'cancel') => {
    if (!run?.id) return
    setLog(kind === 'pause' ? '正在暂停…' : '正在取消…')
    try {
      const r = kind === 'pause' ? await api.runPause({ runId: run.id }) : await api.runCancel({ runId: run.id })
      setLog(r.note)
      // 立刻停轮询；真实终态由下一次 loadEpisode 校正
      setRun({ id: run.id, status: kind === 'pause' ? 'paused' : 'cancelled' })
      if (episodeId) await loadEpisode(episodeId, true)
    } catch (e) { notify((kind === 'pause' ? '暂停' : '取消') + '失败：' + String(e), true) }
  }

  const doResume = async () => {
    if (episodeId === null) return
    setLog('继续生成，已完成的分镜会自动跳过…')
    try {
      const { runId } = await api.runResume({ episodeId })
      setRun({ id: runId, status: 'running' })
    } catch (e) { notify('继续失败：' + String(e), true) }
  }

  // ── 动作：增删 ────────────────────────────────────────
  const addEpisode = React.useCallback(async (pid: string) => {
    if (addBusy) return
    setAddBusy(true)
    try {
      const ep = await api.episodeCreate({ projectId: pid })
      await refreshProjects()
      if (series?.project?.id === pid) await loadSeries(pid)
      openEpisode(pid, ep.id)
      notify('已新增一集')
    } catch (e) { notify('新增剧集失败：' + String(e), true) }
    finally { setAddBusy(false) }
  }, [api, addBusy, refreshProjects, loadSeries, openEpisode, series, notify])

  const requestRemoveEpisode = (ep: { id: string; idx: number; title: string }) => {
    setConfirm({
      title: `删除第 ${ep.idx} 集${ep.title ? `「${ep.title}」` : ''}？`,
      description: '本集的分镜与已生成的素材记录会一并删除；后面的集号会自动往前顺延。剧设定与班底不受影响。',
      confirmLabel: '删除这一集',
      danger: true,
      onConfirm: async () => {
        try {
          await api.episodeDelete({ id: ep.id })
          await refreshProjects()
          if (projectId !== null) await loadSeries(projectId)
          if (episodeId === ep.id) { setEpisodeId(null); setStory(null); setRun(null) }
          notify('已删除该集')
        } catch (e) { notify('删除失败：' + String(e), true) }
      },
    })
  }

  const requestRemoveSeries = () => {
    if (projectId === null) return
    const name = selectedProject?.title ?? seriesDraft.title
    setConfirm({
      title: `删除「${name}」？`,
      description: '这部剧的全部剧集、班底、分镜与已生成的素材记录都会一并删除，且无法恢复。',
      confirmLabel: '删除整部剧',
      danger: true,
      onConfirm: async () => {
        try {
          await api.projectDelete({ id: projectId })
          await refreshProjects()
          setProjectId(null); setEpisodeId(null); setSeries(null); setStory(null); setRun(null); setLog('')
          notify('已删除整部剧')
        } catch (e) { notify('删除失败：' + String(e), true) }
      },
    })
  }

  const requestRemoveCastMember = (index: number) => {
    const member = seriesDraft.cast[index]
    if (!member) return
    setConfirm({
      title: `把「${member.name || '这位角色'}」移出班底？`,
      description: '保存后该角色的定妆图会被删除；各集分镜里对它的引用需要你自己改掉。',
      confirmLabel: '移出班底',
      danger: true,
      onConfirm: () => { seriesDraft.removeMember(index) },
    })
  }

  const requestRemoveShot = (index: number) => {
    if (draft.shots.length <= MIN_SHOTS) {
      notify(`分镜不能少于 ${MIN_SHOTS} 个（生成本集的下限）`, true)
      return
    }
    setConfirm({
      title: `删除第 ${index + 1} 镜？`,
      description: '视频段是首尾帧相连的，相邻镜头已生成的视频会作废并需要重新生成。',
      confirmLabel: '删除这一镜',
      danger: true,
      onConfirm: () => { draft.removeShot(index) },
    })
  }

  // ── 缺 key 的兜底页 ───────────────────────────────────
  if (env !== null && !env.arkKey) {
    return (
      <div className="cs-root">
        <StudioTopBar crumbs={null} asideOpen={false} onToggleAside={null} onOpenProject={null} />
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 40 }}>
          <div className="cs-alert" style={{ maxWidth: 560 }}>
            <IconWarningOutline16 size={16} />
            <div>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>缺少 ARK_API_KEY</div>
              请在 <span className="cs-code">/Users/jerry/Desktop/product/comic-studio/.env</span> 里配置火山方舟密钥，
              然后重启 <span className="cs-code">npm run web</span>。
            </div>
          </div>
        </div>
      </div>
    )
  }

  const inEpisode = episodeId !== null
  const inProject = projectId !== null
  /**
   * 这部剧走哪条生产线。**模式是剧的属性**（见 types.ts 的 ProjectMode），
   * 不是一个全局开关——所以从项目列表里读，而不是从某个 UI 状态里读。
   * 列表还没回来时按表单算：表单是绝大多数，而猜错一拍的代价只是多渲染一次。
   */
  const projectMode: 'studio' | 'canvas' =
    projects.find((p: any) => p.id === projectId)?.mode === 'canvas' ? 'canvas' : 'studio'

  return (
    <div className="cs-root">
      <StudioTopBar
        crumbs={selectedProject === null ? null : {
          project: selectedProject.title,
          episode: selectedEpisode === null ? null
            : `第${selectedEpisode.idx}集${selectedEpisode.title ? ' · ' + selectedEpisode.title : ''}`,
        }}
        asideOpen={asideOpen}
        onToggleAside={() => setAsideOpen((v) => !v)}
        onOpenProject={inEpisode && projectId !== null ? () => openProject(projectId) : null}
      />

      <div
        className="cs-body"
        data-aside={asideOpen ? 'open' : 'closed'}
        style={{ ['--cs-aside' as any]: asideOpen ? ASIDE_WIDTH : '0px' }}
      >
        <ProjectRail
          api={api}
          projects={projects}
          projectsState={projectsState}
          addBusy={addBusy}
          refresh={refreshProjects}
          retry={retryProjects}
          projectId={projectId}
          episodeId={episodeId}
          busy={locked}
          ask={setConfirm}
          notify={notify}
          onOpenProject={openProject}
          onOpenEpisode={openEpisode}
          onAddEpisode={addEpisode}
          requestRemoveEpisode={requestRemoveEpisode}
          onProjectDeleted={() => {
            setProjectId(null); setEpisodeId(null); setSeries(null); setStory(null); setRun(null); setLog('')
          }}
        />

        <main className="cs-main">
          {!inProject ? (
            <div className="cs-hero">
              <span className="cs-hero-mark"><GlyphClapper size={26} /></span>
              <h1 className="cs-hero-title">一部剧，很多集</h1>
              <p className="cs-hero-sub">
                左边选一部剧，或新建一个项目。一句话立项，工场会定下剧名、主线与角色班底；
                之后每加一集，都会接着前面的剧情往下写，人物和画风全剧统一。
              </p>
            </div>
          ) : (
            <>
              <div className="cs-scroll">
                <div className="cs-canvas">
                  <div className="cs-composer">
                    <input
                      value={sentence}
                      disabled={locked}
                      placeholder={inEpisode
                        ? (draft.shots.length > 0 ? '想怎么改这一集？（留空则顺着前情重写）' : '这一集想演什么？留空则顺着前情自动接')
                        : '一句话梗概，例如：霸道总裁爱上酒吧小妹的爽剧'}
                      onChange={(e) => setSentence(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' || locked) return
                        if (inEpisode) requestGenerateEpisode(); else requestGenerateBible()
                      }}
                    />
                    <Button
                      variant="primary"
                      disabled={locked || (inEpisode ? !storyReady : (!seriesReady || sentence.trim() === ''))}
                      onClick={inEpisode ? requestGenerateEpisode : requestGenerateBible}
                      icon={genBusy
                        ? <IconLoadingOutline16 size={16} className="cs-spin" />
                        : <IconSparkle16 size={16} />}
                    >
                      {genBusy ? '生成中'
                        : inEpisode ? (draft.shots.length > 0 ? '重写本集' : '生成本集剧本')
                        : (seriesDraft.cast.length > 0 ? '重新立项' : '生成剧设定')}
                    </Button>
                  </div>
                  <div className="cs-composer-hint">
                    {inEpisode
                      ? (draft.shots.length > 0
                        ? '重写会覆盖这一集的分镜；剧设定与班底不受影响。'
                        : '会带着剧设定与前面各集的剧情来写，人物只从班底里挑。')
                      : (seriesDraft.cast.length > 0
                        ? '重新立项会覆盖剧名、主线与风格词，并按名字对齐班底。'
                        : '先立项：定下剧名、全剧主线、统一风格词和角色班底，之后每一集都按它来写。')}
                  </div>

                  {/* 画布剧走胶片台。**只在进到某一集时分叉**——剧设定页
                      （剧名/主线/班底）两种模式完全一样，没有分的理由，
                      多一个分支就多一处会漂的地方。 */}
                  {inEpisode && projectMode === 'canvas' ? (
                    storyReady
                      ? <CanvasView
                        seriesDraft={seriesDraft}
                        draft={draft}
                        episodeIdx={seriesEpisodes.find((e) => e.id === episodeId)?.idx ?? null}
                        episodeCount={seriesEpisodes.length}
                        locked={locked}
                        genBusy={genBusy}
                        onGenerateScript={requestGenerateEpisode}
                        onOpenMedia={(src, kind) => openViewer([{ kind, src, title: '产物' }], 0)}
                      />
                      : storyState === 'error'
                        ? <LoadError what="本集分镜" className="cs-empty"
                          onRetry={() => { if (episodeId !== null) void loadEpisode(episodeId) }} />
                        : <Skeleton shape="card" label="正在加载本集分镜" />
                  ) : inEpisode ? (
                    storyReady
                      ? <ScriptEditor
                        draft={draft}
                        cast={cast}
                        stylePrefix={stylePrefix}
                        liveById={liveById}
                        onViewShot={viewShot}
                        disabled={locked}
                        generating={genBusy}
                        running={running}
                        onOpenSeries={() => { if (projectId !== null) openProject(projectId) }}
                        requestRemoveShot={requestRemoveShot}
                      />
                      : storyState === 'error'
                        ? <LoadError what="本集分镜" className="cs-empty"
                          onRetry={() => { if (episodeId !== null) void loadEpisode(episodeId) }} />
                        : <Skeleton shape="card" label="正在加载本集分镜" />
                  ) : (
                    seriesReady
                      ? <SeriesView
                        draft={seriesDraft}
                        castLive={castLive}
                        episodes={seriesEpisodes}
                        disabled={locked}
                        onOpenEpisode={(epId) => { if (projectId !== null) openEpisode(projectId, epId) }}
                        onAddEpisode={() => { if (projectId !== null) void addEpisode(projectId) }}
                        requestRemoveEpisode={requestRemoveEpisode}
                        requestRemoveCastMember={requestRemoveCastMember}
                        requestRemoveSeries={requestRemoveSeries}
                        auto={auto}
                        generating={genBusy}
                        addBusy={addBusy}
                        onViewPortrait={(name, src) => openViewer([{ kind: 'image', src, title: name, caption: '定妆图 · 全剧共用' }], 0)}
                      />
                      : seriesState === 'error'
                        ? <LoadError what="剧设定" className="cs-empty"
                          onRetry={() => { if (projectId !== null) void loadSeries(projectId) }} />
                        : <Skeleton shape="card" label="正在加载剧设定" />
                  )}
                </div>
              </div>

              <div className="cs-dock">
                <div className="cs-dock-inner">
                  {inEpisode && projectMode === 'canvas' ? (
                    /* 画布剧的底栏。
                     *
                     * **不能沿用表单那一套**：那里的「生成本集」跑的是方舟流水线
                     * （doRun → runStart → pipeline.ts → ark-adapter），而画布这条线
                     * 的引擎是 ComfyUI。0 镜时它恰好是灰的，但剧本一生成就会亮——
                     * 点下去就在一部画布剧上跑了方舟，产物落在两条线之间，谁也
                     * 说不清算哪边的。两条线零耦合这件事，要在这种地方守住。
                     *
                     * 「清晰度」同理：那是方舟的 720p/1080p 计价档，ComfyUI 那边
                     * 的分辨率由工作流和意图层的 resolution_tier 决定。 */
                    <>
                      <div className="cs-dock-meta" aria-live="polite">
                        <span>{storyReady ? `${draft.shots.length} 镜` : '载入中…'}</span>
                        {storyReady && <SaveState dirty={draft.dirty} />}
                        <span className="cs-dock-msg" title={log}>{log}</span>
                      </div>
                      <Button
                        variant="outline"
                        onClick={() => { void doSaveEpisode() }}
                        disabled={locked || saveBusy || !draft.dirty}
                        title={!draft.dirty ? '没有未保存的改动' : undefined}
                      >
                        {saveBusy ? '保存中…' : '保存本集'}
                      </Button>
                      <Button variant="primary" disabled title="画布这条线跑在 ComfyUI 上，执行链路还没建">
                        生成整集
                      </Button>
                    </>
                  ) : inEpisode ? (
                    <>
                      <div className="cs-dock-meta" aria-live="polite">
                        {/* 数据没对齐时不要报数：draft 已经是新一集的空草稿（0 镜），
                            右边的保存态却还是上一集的——两半拼在一起是错的。 */}
                        <span>{storyReady ? `${draft.shots.length} 镜` : '载入中…'}</span>
                        {storyReady && <SaveState dirty={draft.dirty} />}
                        <span className="cs-dock-msg" title={log}>{log}</span>
                      </div>

                      <label className="cs-dock-select" title="视频分辨率。1080p 的像素量是 720p 的 2.25 倍，方舟按分辨率档计价。竖屏发短视频平台 720p 足够。">
                        <span>清晰度</span>
                        <select
                          value={resolution}
                          disabled={locked || !storyReady}
                          onChange={(e) => { requestResolution(e.target.value as '720p' | '1080p') }}
                        >
                          <option value="720p">720p · 省</option>
                          <option value="1080p">1080p · 贵</option>
                        </select>
                      </label>

                      <Button
                        variant="outline"
                        onClick={() => { void doSaveEpisode() }}
                        disabled={locked || saveBusy || !draft.dirty}
                        title={!draft.dirty ? '没有未保存的改动' : undefined}
                      >
                        {saveBusy ? '保存中…' : '保存本集'}
                      </Button>

                      {running ? (
                        <>
                          {/* Tooltip 会 cloneElement 塞 ref，而 primitives 的 Button 是普通函数组件
                              （没有 forwardRef），套上去 ref 挂不住、气泡也弹不出来——这里用原生
                              title 属性即可，Button 的 ...rest 会透传到 <button> 上。 */}
                          <Button variant="outline" title="停在当前分镜边界，已完成的保留，可继续"
                            icon={<IconPauseOutline16 size={16} />} onClick={() => { void doStop('pause') }}>暂停</Button>
                          <Button variant="outline" className="cs-btn-danger" title="中断本次生成，不再继续"
                            icon={<IconStopFill16 size={16} />} onClick={() => { void doStop('cancel') }}>取消</Button>
                        </>
                      ) : paused ? (
                        <Button variant="primary" icon={<IconPlayOutline16 size={16} />} onClick={() => { void doResume() }}>继续生成</Button>
                      ) : (
                        <Button
                          variant="primary"
                          icon={<IconPlayOutline16 size={16} />}
                          disabled={genBusy || !storyReady || draft.shots.length < MIN_SHOTS}
                          title={draft.shots.length < MIN_SHOTS ? `至少 ${MIN_SHOTS} 镜才能生成` : undefined}
                          onClick={() => { void doRun() }}
                        >
                          生成本集
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="cs-dock-meta">
                        <span>{seriesReady ? `${seriesEpisodes.length} 集 · ${seriesDraft.cast.length} 位角色` : '载入中…'}</span>
                        {autoRunning
                          ? <span className="cs-tag" data-tone="run">{autopilotLabel(auto!)}</span>
                          : autoPaused
                          ? <span className="cs-tag" data-tone="warn">已暂停</span>
                          : <SaveState dirty={seriesDraft.dirty} />}
                        <span className="cs-dock-msg" title={log}>{log}</span>
                      </div>
                      {/* 加一集归「剧集」卡片右上角的「新增一集」，这里不重复放。
                          底栏的主按钮留给这一页真正的主操作：把整部剧写出来。 */}
                      <Button
                        variant="outline"
                        onClick={() => { void doSaveSeries() }}
                        disabled={locked || saveBusy || !seriesDraft.dirty}
                        title={!seriesDraft.dirty ? '没有未保存的改动' : undefined}
                      >
                        {saveBusy ? '保存中…' : '保存剧设定'}
                      </Button>
                      {autoRunning ? (
                        <>
                          {/* 一条龙的"停"不是瞬时的：服务端要等当前这一步做完才
                              收手，所以这三颗按钮必须自己标出"指令已经发出去了"，
                              否则用户会反复点，还以为没生效。 */}
                          <Button variant="outline" disabled={autoAction !== null}
                            icon={autoAction === 'pause' ? <Spinner size={16} /> : <IconPauseOutline16 size={16} />}
                            title="当前这一步做完就停，已完成的都保留，之后可以继续"
                            onClick={() => { void controlAutopilot('pause') }}>
                            {autoAction === 'pause' ? '暂停中' : '暂停'}
                          </Button>
                          <Button variant="outline" className="cs-btn-danger" disabled={autoAction !== null}
                            icon={autoAction === 'cancel' ? <Spinner size={16} /> : <IconStopFill16 size={16} />}
                            title="中断整条流程，不再继续；已完成的都保留"
                            onClick={() => { void controlAutopilot('cancel') }}>
                            {autoAction === 'cancel' ? '停止中' : '停止'}
                          </Button>
                        </>
                      ) : autoPaused ? (
                        <>
                          <Button variant="outline" className="cs-btn-danger" disabled={autoAction !== null}
                            icon={autoAction === 'cancel' ? <Spinner size={16} /> : <IconStopFill16 size={16} />}
                            title="不再继续这一趟；已完成的都保留"
                            onClick={() => { void controlAutopilot('cancel') }}>
                            {autoAction === 'cancel' ? '结束中' : '结束'}
                          </Button>
                          <Button variant="primary" disabled={autoAction !== null}
                            icon={autoAction === 'resume' ? <Spinner size={16} /> : <IconPlayOutline16 size={16} />}
                            title="接着上次的进度往下跑，已完成的自动跳过"
                            onClick={() => { void controlAutopilot('resume') }}>
                            {autoAction === 'resume' ? '继续中' : '继续'}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="primary"
                          icon={<IconSparkle16 size={16} />}
                          disabled={locked || !seriesReady || autoState === 'loading' || seriesDraft.cast.length === 0}
                          title={seriesDraft.cast.length === 0 ? '先立项，定下剧名、主线与角色班底' : undefined}
                          onClick={() => setAutoOpen(true)}
                        >
                          一键成片
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </main>

        <PreviewPane
          story={storyReady ? story : null}
          storyState={inEpisode ? storyState : 'ready'}
          inEpisode={inEpisode}
          run={run}
          api={api}
          notify={notify}
          openViewer={openViewer}
          viewShot={viewShot}
          reload={async () => { if (episodeId !== null) await loadEpisode(episodeId, true) }}
          onCollapse={() => setAsideOpen(false)}
        />
      </div>

      {toastNode}
      <AutopilotDialog
        open={autoOpen}
        episodes={seriesEpisodes}
        canMakeFilm={env === null || (env.arkKey && env.ffmpeg)}
        filmBlockedReason={env === null || (env.arkKey && env.ffmpeg) ? null
          : !env.arkKey ? '缺少 ARK_API_KEY，出不了图也出不了片'
          : '找不到 ffmpeg，拼不出成片'}
        onClose={() => setAutoOpen(false)}
        onStart={(plan) => { void startAutopilot(plan) }}
      />
      <MediaViewer
        request={viewer}
        onClose={() => setViewer(null)}
        onIndex={(next) => setViewer((v) => (v === null ? v : { ...v, index: next }))}
      />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}

/**
 * 保存状态指示。
 *
 * 光有一个常年置灰的「保存」按钮，看上去像坏了——它其实是在说"没东西可存"。
 * 把这句话显式写出来，置灰就有了理由。
 */
function SaveState({ dirty }: { dirty: boolean }) {
  if (dirty) return <span className="cs-tag" data-tone="warn">未保存</span>
  return (
    <span className="cs-dock-saved">
      <IconCheckOutline14 size={13} />
      已保存
    </span>
  )
}

/** 工场顶栏：品牌 + 面包屑 + 模式切换 + 预览栏开关。 */
function StudioTopBar({ crumbs, asideOpen, onToggleAside, onOpenProject }: {
  crumbs: { project: string; episode: string | null } | null
  asideOpen: boolean
  onToggleAside: (() => void) | null
  /** 在剧集页时，面包屑里的剧名可点回剧设定页。 */
  onOpenProject: (() => void) | null
}) {
  return (
    <header className="cs-topbar">
      <span className="cs-brand">
        <span className="cs-brand-mark"><GlyphMengxu size={24} /></span>
        梦序
      </span>
      <span className="cs-sep" />
      <nav className="cs-crumbs">
        {crumbs === null ? (
          <span className="cs-crumb">未选择项目</span>
        ) : (
          <>
            {onOpenProject === null
              ? <span className="cs-crumb cs-crumb-cur">{crumbs.project}</span>
              : <button type="button" className="cs-crumb cs-crumb-link" onClick={onOpenProject} title="回到剧设定">{crumbs.project}</button>}
            {crumbs.episode !== null && <span>/</span>}
            {crumbs.episode !== null && <span className="cs-crumb cs-crumb-cur">{crumbs.episode}</span>}
          </>
        )}
      </nav>
      <div className="cs-topbar-right">
        {onToggleAside !== null && (
          <Tooltip label={asideOpen ? '收起预览栏' : '展开预览栏'} side="bottom">
            <button type="button" className="cs-iconbtn" onClick={onToggleAside}
              aria-label={asideOpen ? '收起预览栏' : '展开预览栏'} aria-pressed={asideOpen}>
              <IconPanelLeftOutline16 size={16} />
            </button>
          </Tooltip>
        )}
        <ModeSwitch />
      </div>
    </header>
  )
}
