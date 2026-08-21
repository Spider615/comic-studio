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
import { Tooltip, IconPanelLeftOutline16, IconRefreshOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { StudioApi } from './StudioView.js'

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
  run: any
  api: StudioApi
  /** 局部刷新剧集数据。**不要用 window.location.reload()**——整页刷新会把
   *  工场的模式开关（模块级状态）重置掉，用户会被弹回对话首页。 */
  reload: () => Promise<void>
  onCollapse(): void
  notify(text: string, bad?: boolean): void
}

export function PreviewPane({ story, run, api, reload, onCollapse, notify }: PreviewPaneProps) {
  const running = run?.status === 'running'
  const progress = run?.data !== undefined ? safeJson(run.data.run?.progress) : null
  const runShots: any[] = run?.data?.shots ?? []

  const byIdx = new Map<number, any>()
  for (const s of story?.shots ?? []) byIdx.set(s.idx, s)
  for (const s of runShots) byIdx.set(s.idx, { ...byIdx.get(s.idx), ...s })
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

  const [retrying, setRetrying] = React.useState<string | null>(null)
  const retry = async (shotId: string) => {
    setRetrying(shotId)
    try { await api.shotRetry({ shotId }); await reload(); notify('已标记重做，下次一键生成时重出这一镜') }
    catch (e) { notify('重试失败：' + String(e), true) }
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

      <div className="cs-aside-scroll">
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
            {shots.length > 0 && <span className="cs-grow" />}
            {shots.length > 0 && (
              <span style={{ fontWeight: 400 }}>
                {shots.filter((s) => s.imageUrl != null && s.imageUrl !== '').length}/{shots.length}
              </span>
            )}
          </div>

          {shots.length === 0 ? (
            <div className="cs-empty">选一集并生成剧本后<br />这里会逐张出现分镜画面</div>
          ) : (
            <div className="cs-cells">
              {shots.map((s: any) => {
                const failed = s.status === 'failed'
                const has = s.imageUrl != null && s.imageUrl !== ''
                return (
                  <div className="cs-cell" key={s.id ?? s.idx} data-tone={failed ? 'err' : undefined}
                    title={failed ? String(s.error ?? '失败') : (s.subtitleText ?? '')}>
                    {has ? <img src={s.imageUrl} alt={`镜${s.idx}`} loading="lazy" /> : null}
                    {!has && (running ? <span className="cs-cell-skel" /> : <span className="cs-cell-empty">待生成</span>)}
                    <span className="cs-cell-idx">{s.idx}</span>
                    {/* 失败态让位给「重试」按钮：两者都贴底，同时出现会压在一起。 */}
                    {has && !failed && (s.subtitleText ?? '') !== '' && <span className="cs-cell-foot">{s.subtitleText}</span>}
                    {failed && (
                      <button type="button" className="cs-cell-retry" disabled={retrying === s.id}
                        title="清空这一镜已生成的图和视频，下次「一键生成」时重做"
                        onClick={() => { void retry(s.id) }}>
                        {retrying === s.id ? <IconRefreshOutline14 size={11} className="cs-spin" /> : '重试'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {finished && deliverables.length > 0 && (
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
                        <div className="cs-deliver-v">{d.value}</div>
                        <div className="cs-card-note" style={{ marginTop: 4 }}>本机文件，可用 QuickTime 打开。</div>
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
