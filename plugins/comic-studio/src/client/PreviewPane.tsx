/**
 * 右栏：预览与进度。
 *
 * 三块内容，自上而下：本次运行的阶段进度 → 每一镜的缩略图 → 交付物。
 *
 * 图片必须优先取**轮询回来的** shots：story 只在选剧集/存剧本/运行成功时
 * 才刷新，生成过程中一直是旧的，导致分镜图早就出来了、界面还显示「待生成」。
 * runStatus 每 2 秒返回一次最新 shots，用它就能实时看到图片逐张出现。
 */
import * as React from 'react'
import {
  Button, Tooltip,
  IconPanelLeftOutline16, IconRefreshOutline14, IconPlayOutline16, IconCopyOutline16,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { StudioApi } from './StudioView.js'
import type { ViewerItem } from './MediaViewer.js'
import { GlyphEye } from './icons.js'
import { Skeleton, Img, type AsyncState } from './Loading.js'

/**
 * 本机文件的 HTTP 出口，与服务端 media-route.ts 的 MEDIA_ROUTE 对应。
 *
 * 成片 MP4 落在磁盘上，页面跑在浏览器里——`file://` 打不开，只给一串路径
 * 等于看不到。走这条只读路由才能真的播起来（服务端限定在 comic-studio
 * 目录内，并支持 Range，所以能拖进度条）。
 */
const MEDIA_ROUTE = '/comic-studio/media'
const mediaUrl = (absPath: string) => `${MEDIA_ROUTE}?p=${encodeURIComponent(absPath)}`

/** 分镜的 videoUrl 是远端直链或 data URI，能直接喂给 <video>；本机路径要走路由。 */
const playableUrl = (v: string) => (/^(https?:|data:|blob:)/.test(v) ? v : mediaUrl(v))

/** 流水线阶段顺序，与服务端 pipeline.ts 的 progress(stage) 一一对应。 */
const STAGES: { id: string; label: string }[] = [
  { id: 'images', label: '出图' },
  { id: 'videos', label: '出片' },
  { id: 'bgm', label: '配乐' },
  { id: 'draft', label: '草稿' },
  { id: 'mp4', label: '成片' },
  { id: 'repair', label: '修复' },
]

const RUN_TONE: Record<string, string> = {
  completed: 'ok', running: 'run', paused: 'warn', cancelled: '', failed: 'err',
}

const RUN_LABEL: Record<string, string> = {
  completed: '已完成', running: '生成中', paused: '已暂停', cancelled: '已取消', failed: '失败',
}

export interface PreviewPaneProps {
  story: any
  /** 本集分镜的加载态；不在剧集页时恒为 ready。 */
  storyState: AsyncState
  inEpisode: boolean
  run: any
  api: StudioApi
  /** 局部刷新剧集数据。**不要用 window.location.reload()**——整页刷新会把
   *  工场的模式开关（模块级状态）重置掉，用户会被弹回对话首页。 */
  reload: () => Promise<void>
  onCollapse(): void
  notify(text: string, bad?: boolean): void
  /** 打开大图/视频查看器（状态在 StudioView，中栏也用同一个）。 */
  openViewer(items: ViewerItem[], index?: number): void
  /** 打开查看器并定位到某一镜，可左右翻看整集。 */
  viewShot(idx: number, fallbackSrc?: string): void
}

export function PreviewPane({ story, storyState, inEpisode, run, api, reload, onCollapse, notify, openViewer, viewShot }: PreviewPaneProps) {
  // 中栏切集时有骨架屏，右栏原来什么都没有：一整栏的图、视频段、成片会
  // 原地停在上一集不动。停留几百毫秒到几秒，看起来完全是对的——用户点进
  // 一集还没生成过的，却看见满栏画面。所以这一栏也要跟着进加载态。
  const loading = inEpisode && storyState === 'loading'
  const running = run?.status === 'running'
  const progress = run?.data !== undefined ? safeJson(run.data.run?.progress) : null
  const runShots: any[] = run?.data?.shots ?? []
  /**
   * 角色定妆图的进度（pipeline 的第 1 步，排在所有分镜之前）。
   *
   * 班底 5 人时它要跑 3~5 分钟，而这期间分镜全是 pending、「分镜画面」是 0/N，
   * 界面上没有一样东西在动——用户只会觉得卡死了。所以这一格必须单独说话。
   * 第 2 集起定妆图全部命中缓存，done 一开始就等于 total，这行自然不出现。
   */
  const portraits: { done: number; total: number } | null =
    progress?.portraits && typeof progress.portraits.total === 'number' ? progress.portraits : null
  const castPending = running && portraits !== null && portraits.done < portraits.total

  // 只有**运行中**才让 runStatus 的快照盖住 story：那时 story 是旧的，
  // runStatus 每 2 秒回一次最新分镜，用它才能看到图逐张出现。
  //
  // 运行一结束，情况反过来——轮询停了，run.data.shots 就此冻结，而 story
  // 每次 loadEpisode 都是新的。此时再让快照压在上面，就会出现「点了重试、
  // 库里已经清空，格子却还是那张失败的旧图」。
  const byIdx = new Map<number, any>()
  for (const s of story?.shots ?? []) byIdx.set(s.idx, s)
  if (running) for (const s of runShots) byIdx.set(s.idx, { ...byIdx.get(s.idx), ...s })
  const shots = [...byIdx.values()].sort((a, b) => a.idx - b.idx)

  // 停在哪一阶段：运行中读 progress.stage，已结束读 runs.stage（服务端每次
  // 进阶段都会写回），这样失败/暂停的 run 也能指出"卡在哪一步"，而不是六个
  // 灰点一排看不出所以然。
  const activeStage: string | null = running
    ? (progress?.stage ?? 'images')
    : (run?.data?.run?.stage ?? null)
  const activeIndex = activeStage === null ? -1 : STAGES.findIndex((s) => s.id === activeStage)
  const stageState = (i: number): string | undefined => {
    if (run?.status === 'completed') return 'done'
    if (activeIndex < 0) return undefined
    if (i < activeIndex) return 'done'
    if (i > activeIndex) return undefined
    if (running) return 'active'
    return run?.status === 'failed' ? 'error' : 'done'
  }
  const finished = run !== null && run !== undefined && !running
  const deliverables: any[] = run?.data?.deliverables ?? []

  // ── 图与段是两回事 ────────────────────────────────────────────
  // 视频是**首尾帧**生成的：N 张图只连出 N-1 段，第 i 段 = 图i(首帧) → 图i+1(尾帧)，
  // 落库时挂在第 i 镜的 videoUrl 上。最后一张图只当尾帧，自己永远不会有视频段。
  //
  // 所以一镜的 status='failed' 有两种含义，必须分开看，否则会出现「图好好的却
  // 标着失败」，以及"每张图各挂一个重出视频按钮"这种一图一片的错觉：
  //   没有 imageUrl → 是**出图**失败
  //   有 imageUrl   → 图是好的，失败的是它往后连的那一段视频
  const imageFailed = (s: any) => s.status === 'failed' && !(s.imageUrl != null && s.imageUrl !== '')
  const segments = shots.slice(0, -1).map((from: any, i: number) => {
    const to = shots[i + 1]
    const videoUrl = from.videoUrl
    const ready = videoUrl != null && videoUrl !== ''
    return {
      no: from.idx,
      from, to, videoUrl,
      state: ready ? 'ready'
        : from.status === 'failed' && !imageFailed(from) ? 'failed'
        : 'pending',
      error: from.error,
      shotId: from.id,
    }
  })
  const readySegments = segments.filter((g) => g.state === 'ready').length

  const [copied, setCopied] = React.useState(false)

  const [retrying, setRetrying] = React.useState<string | null>(null)
  const retry = async (shotId: string) => {
    setRetrying(shotId)
    try {
      const r = await api.shotRetry({ shotId })
      await reload()
      notify(r.keptImage
        ? '已标记重出视频，这一镜的图保留'
        : '已标记重做，下次生成时连图带片重出这一镜')
    } catch (e) { notify('重试失败：' + String(e), true) }
    finally { setRetrying(null) }
  }

  return (
    <aside className="cs-aside">
      <div className="cs-aside-head">
        <span className="cs-aside-title">预览与进度</span>
        <Tooltip label="收起预览栏" side="bottom">
          <button type="button" className="cs-iconbtn" onClick={onCollapse} aria-label="收起预览栏">
            <IconPanelLeftOutline16 size={16} />
          </button>
        </Tooltip>
      </div>

      <div className="cs-aside-scroll" aria-busy={loading}>
        {run !== null && run !== undefined && (
          <section className="cs-aside-sec">
            <div className="cs-runcard">
              <div className="cs-runcard-top">
                <span className="cs-tag" data-tone={RUN_TONE[run.status as string] || undefined}>
                  {RUN_LABEL[run.status as string] ?? String(run.status ?? '')}
                </span>
                <span className="cs-grow" />
                {running && <span className="cs-card-note">每 2 秒刷新</span>}
              </div>

              <div className="cs-stages">
                {STAGES.map((stage, i) => (
                  <div className="cs-stage" key={stage.id} data-state={stageState(i)}>
                    <span className="cs-stage-dot" />
                    <span className="cs-stage-label">{stage.label}</span>
                  </div>
                ))}
              </div>

              {castPending && (
                <div className="cs-runcard-msg">
                  正在生成角色定妆图 {portraits!.done}/{portraits!.total}
                  <br />
                  <span className="cs-card-note">
                    定妆图是全剧共用的，只在第 1 集出一次；出完才开始画分镜。
                  </span>
                </div>
              )}
              {run.status === 'failed' && (
                <div className="cs-runcard-msg" style={{ color: 'var(--dsw-alias-state-error-primary)' }}>
                  {String(run.data?.run?.error ?? '未知原因')}
                </div>
              )}
              {run.status === 'paused' && (
                <div className="cs-runcard-msg">已停在分镜边界，点底部「继续生成」可从断点接着跑，已完成的分镜会自动跳过。</div>
              )}
            </div>
          </section>
        )}

        <section className="cs-aside-sec">
          <div className="cs-aside-sec-title">
            分镜画面
            {!loading && shots.length > 0 && <span className="cs-grow" />}
            {!loading && shots.length > 0 && (
              <span style={{ fontWeight: 400 }}>
                {shots.filter((s) => s.imageUrl != null && s.imageUrl !== '').length}/{shots.length}
              </span>
            )}
          </div>

          {loading ? (
            <Skeleton shape="cells" rows={6} label="正在加载分镜画面" />
          ) : shots.length === 0 ? (
            <div className="cs-empty">选一集并生成剧本后<br />这里会逐张出现分镜画面</div>
          ) : (
            <div className="cs-cells">
              {shots.map((s: any) => {
                // 这一格只表达"图"的状态：出片失败不该把好好的图标成红的。
                const failed = imageFailed(s)
                const has = s.imageUrl != null && s.imageUrl !== ''
                const hasVideo = s.videoUrl != null && s.videoUrl !== ''
                // 清空重做过的镜：库里跟"从没生成过"一样是 pending + 空 URL，
                // 只有 retryCount 能证明它是被人工标记过的。
                const queued = !has && !failed && (s.retryCount ?? 0) > 0
                return (
                  <div className="cs-cell" key={s.id ?? s.idx} data-video={hasVideo || undefined}
                    data-tone={failed ? 'err' : queued ? 'warn' : undefined}
                    title={failed ? String(s.error ?? '失败') : (s.subtitleText ?? '')}>
                    {has ? (
                      <button type="button" className="cs-cell-open" title={`看大图：镜 ${s.idx}`}
                        onClick={() => viewShot(s.idx, s.imageUrl)}>
                        <Img src={s.imageUrl} alt={`镜${s.idx}`} lazy
                          fallback={<span className="cs-cell-broken">这张图取不到了</span>} />
                        <span className="cs-eye"><GlyphEye size={18} /></span>
                      </button>
                    ) : null}
                    {/* 出片成功的镜：盖一个播放钮，点开就能看这一段。
                        以前视频只存在库里，界面上一点痕迹都没有。 */}
                    {hasVideo && (
                      <button type="button" className="cs-cell-play"
                        title={`播放第 ${s.idx} 镜的视频段`}
                        onClick={() => openViewer([{ kind: 'video', src: playableUrl(s.videoUrl), title: `第 ${s.idx} 段（镜${s.idx} → 镜${s.idx + 1}）`, caption: s.subtitleText }])}>
                        <IconPlayOutline16 size={18} />
                      </button>
                    )}
                    {!has && (running
                      ? <span className="cs-cell-skel" />
                      : <span className="cs-cell-empty" data-tone={queued ? 'warn' : undefined}>
                        {queued ? '已标记重做' : '待生成'}
                      </span>)}
                    <span className="cs-cell-idx">{s.idx}</span>
                    {/* 失败态让位给「重试」按钮：两者都贴底，同时出现会压在一起。 */}
                    {has && !failed && (s.subtitleText ?? '') !== '' && <span className="cs-cell-foot">{s.subtitleText}</span>}
                    {failed && (
                      <button type="button" className="cs-cell-retry" disabled={retrying === s.id}
                        title="这一镜的图没出来，下次「生成本集」时重出"
                        onClick={() => { void retry(s.id) }}>
                        {retrying === s.id ? <IconRefreshOutline14 size={11} className="cs-spin" /> : '重出这张图'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {!loading && segments.length > 0 && (
          <section className="cs-aside-sec">
            <div className="cs-aside-sec-title">
              视频段
              <span className="cs-grow" />
              <span style={{ fontWeight: 400 }}>{readySegments}/{segments.length}</span>
            </div>
            {/* 把"首尾帧"这件事画出来：每一行是一段，两端是它的首帧和尾帧。
                N 张图连出 N-1 段，最后一张只当尾帧——列表长度自己就说明了这点。 */}
            <div className="cs-segs">
              {segments.map((g) => (
                <div className="cs-seg-row" key={g.shotId ?? g.no} data-tone={g.state === 'failed' ? 'err' : g.state === 'ready' ? 'ok' : undefined}>
                  <span className="cs-seg-pair">
                    {g.from.imageUrl
                      ? <button type="button" className="cs-seg-thumb" title={`看大图：镜 ${g.no}（首帧）`}
                        onClick={() => viewShot(g.no, g.from.imageUrl)}>
                        <Img src={g.from.imageUrl} alt="" lazy /><span className="cs-eye"><GlyphEye size={11} /></span>
                      </button>
                      : <i />}
                    <span className="cs-seg-arrow">→</span>
                    {g.to.imageUrl
                      ? <button type="button" className="cs-seg-thumb" title={`看大图：镜 ${g.no + 1}（尾帧）`}
                        onClick={() => viewShot(g.no + 1, g.to.imageUrl)}>
                        <Img src={g.to.imageUrl} alt="" lazy /><span className="cs-eye"><GlyphEye size={11} /></span>
                      </button>
                      : <i />}
                  </span>
                  <span className="cs-seg-body">
                    <span className="cs-seg-label">第 {g.no} 段</span>
                    <span className="cs-seg-sub">镜{g.no} → 镜{g.no + 1}</span>
                  </span>
                  {g.state === 'ready' && (
                    <button type="button" className="cs-seg-btn" title={`播放第 ${g.no} 段`}
                      onClick={() => openViewer([{ kind: 'video', src: playableUrl(g.videoUrl), title: `第 ${g.no} 段（镜${g.no} → 镜${g.no + 1}）` }])}>
                      <IconPlayOutline16 size={14} />播放
                    </button>
                  )}
                  {g.state === 'failed' && (
                    <button type="button" className="cs-seg-btn cs-seg-btn-err" disabled={retrying === g.shotId}
                      title={String(g.error ?? '出片失败') + '\n重出这一段的视频，两端的图都保留'}
                      onClick={() => { void retry(g.shotId) }}>
                      {retrying === g.shotId
                        ? <IconRefreshOutline14 size={12} className="cs-spin" />
                        : <><IconRefreshOutline14 size={12} />重出</>}
                    </button>
                  )}
                  {g.state === 'pending' && <span className="cs-tag">待出片</span>}
                </div>
              ))}
            </div>
          </section>
        )}

        {!loading && finished && deliverables.length > 0 && (
          <section className="cs-aside-sec">
            <div className="cs-aside-sec-title">交付物</div>
            <div className="cs-deliver">
              {deliverables.map((d: any) => (
                <div className="cs-deliver-row" key={d.id}>
                  <div className="cs-deliver-body">
                    {d.kind === 'draft' && (
                      <>
                        <div className="cs-deliver-k">剪映草稿</div>
                        <a className="cs-deliver-v cs-link" href={d.value} target="_blank" rel="noreferrer">{d.value}</a>
                        <div className="cs-card-note" style={{ marginTop: 4 }}>粘贴进「剪映小助手」导入。</div>
                      </>
                    )}
                    {d.kind === 'mp4' && (
                      <>
                        <div className="cs-deliver-k">成片 MP4</div>
                        {/* 直接内嵌播放：本机文件经 media 路由喂给 <video>，
                            不必再让用户自己去访达里翻。 */}
                        {/* 取不到就说一声：成片是本机文件经 media 路由喂出来的，
                            文件被挪走或路由挂了，原来只会剩一个不能播的黑框。 */}
                        <video className="cs-deliver-video" src={mediaUrl(d.value)} controls preload="metadata">
                          这个浏览器放不了这段成片，可复制下面的路径本地打开。
                        </video>
                        <div className="cs-deliver-actions">
                          <Button size="sm" variant="outline" icon={<IconPlayOutline16 size={14} />}
                            onClick={() => openViewer([{ kind: 'video', src: mediaUrl(d.value), title: '成片 MP4', caption: d.value }])}>
                            放大看
                          </Button>
                          <Button size="sm" variant="ghost" icon={<IconCopyOutline16 size={14} />}
                            onClick={() => { void writeClipboard(d.value); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
                            {copied ? '已复制' : '复制路径'}
                          </Button>
                        </div>
                        <div className="cs-deliver-v">{d.value}</div>
                      </>
                    )}
                    {d.kind === 'bgm' && (
                      <>
                        <div className="cs-deliver-k">背景音乐</div>
                        <a className="cs-deliver-v cs-link" href={d.value} target="_blank" rel="noreferrer">直链</a>
                      </>
                    )}
                  </div>
                </div>
              ))}
              <div className="cs-card-note">草稿导入剪映后若 BGM 损坏，平台已自动执行本地覆盖修复（草稿目录存在时）。</div>
            </div>
          </section>
        )}
      </div>

    </aside>
  )
}

function safeJson(s: string | undefined): any {
  if (s === undefined || s === '') return null
  try { return JSON.parse(s) } catch { return null }
}
