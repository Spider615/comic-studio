/**
 * 「一键成片」的选项弹窗。
 *
 * 三个旋钮，但都得让用户在按下去之前看清楚——这是全站最贵的一个按钮：
 *  - 做到哪一步：只写剧本（几乎不花钱），还是一路出图出片（按量计费）；
 *  - 跑到第几集：大于现有集数时会自动补出空集，所以这也是"一次加十集"的入口；
 *  - 要不要重写已有剧本的集：默认不重写，避免一键把辛苦改过的分镜全冲掉。
 *
 * 底部实时算出"这次会动哪几集、每集动哪几步"，口径与服务端 planTargets 一致。
 */
import * as React from 'react'
import { Modal, Button } from '@deepseek-ai/dsh-client-ui-primitives'

export type AutopilotScope = 'script' | 'full'
export interface AutopilotPlan { targetCount: number; scope: AutopilotScope; overwriteScript: boolean }

export interface AutopilotDialogEpisode {
  idx: number
  shotCount: number
  /** 已经出过成片。 */
  hasFilm: boolean
}

/** 粗估用的单集耗时（分钟）。写剧本一两分钟，出片是出图+出片+拼片。 */
const MIN_PER_SCRIPT = 1.5
const MIN_PER_MEDIA = 15

function humanMinutes(m: number): string {
  if (m < 60) return `约 ${Math.round(m)} 分钟`
  const h = Math.floor(m / 60)
  const rest = Math.round(m - h * 60)
  return rest === 0 ? `约 ${h} 小时` : `约 ${h} 小时 ${rest} 分钟`
}

export function AutopilotDialog({ open, episodes, canMakeFilm, filmBlockedReason, onClose, onStart }: {
  open: boolean
  episodes: AutopilotDialogEpisode[]
  /** 出片依赖是否齐（ARK key + ffmpeg）；缺了就只让写剧本。 */
  canMakeFilm: boolean
  filmBlockedReason: string | null
  onClose(): void
  onStart(plan: AutopilotPlan): void
}) {
  const have = episodes.length
  const [targetCount, setTargetCount] = React.useState(have)
  const [scope, setScope] = React.useState<AutopilotScope>('full')
  const [overwriteScript, setOverwriteScript] = React.useState(false)

  // 每次**打开**按当前集数重新起算，别把上一次的输入带进来。
  //
  // 依赖里只能有 open：原来把 have / canMakeFilm 也列进去，于是弹窗开着的
  // 时候剧集列表一刷新（一条龙轮询每做完一集就刷一次），这个 effect 就重跑，
  // 把用户刚敲进去的集数抹回默认值——输入框在手底下自己变了。
  const wasOpen = React.useRef(false)
  React.useEffect(() => {
    if (!open) { wasOpen.current = false; return }
    if (wasOpen.current) return
    wasOpen.current = true
    setTargetCount(Math.max(1, have))
    setOverwriteScript(false)
    setScope(canMakeFilm ? 'full' : 'script')
  }, [open, have, canMakeFilm])

  const target = Math.max(1, Math.floor(targetCount) || 1)
  const created = Math.max(0, target - have)

  // 与服务端 planTargets 同一套判断：写剧本 = 空的或勾了重写；
  // 出片 = 选了一条龙，且（重写了剧本 或 还没出过成片）。
  const willWrite: number[] = []
  const willFilm: number[] = []
  for (const e of episodes) {
    if (e.idx > target) continue
    const write = overwriteScript || e.shotCount === 0
    if (write) willWrite.push(e.idx)
    if (scope === 'full' && (write || !e.hasFilm)) willFilm.push(e.idx)
  }
  for (let i = have + 1; i <= target; i++) {          // 新建的集一定是空的
    willWrite.push(i)
    if (scope === 'full') willFilm.push(i)
  }
  willWrite.sort((a, b) => a - b)
  willFilm.sort((a, b) => a - b)

  const nothing = willWrite.length === 0 && willFilm.length === 0
  const eta = humanMinutes(willWrite.length * MIN_PER_SCRIPT + willFilm.length * MIN_PER_MEDIA)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="一键成片"
      closeLabel="关闭"
      description="按集号顺序跑：每一集都接着前一集的剧情写，人物用同一批定妆图。中途随时可以暂停或停止，已完成的都保留。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={nothing} onClick={() => onStart({ targetCount: target, scope, overwriteScript })}>
            {scope === 'full' ? `开始跑 ${willFilm.length} 集` : `开始写 ${willWrite.length} 集`}
          </Button>
        </>
      }
    >
      <div className="cs-batch">
        <div className="cs-scope">
          <button type="button" className="cs-scope-card" data-on={scope === 'script'} onClick={() => setScope('script')}>
            <span className="cs-scope-title">只写剧本</span>
            <span className="cs-scope-note">把每一集的分镜写出来就停。快，几乎不花出图出片的额度。</span>
          </button>
          <button
            type="button"
            className="cs-scope-card"
            data-on={scope === 'full'}
            disabled={!canMakeFilm}
            title={canMakeFilm ? undefined : (filmBlockedReason ?? undefined)}
            onClick={() => setScope('full')}
          >
            <span className="cs-scope-title">一条龙 · 直接出成片</span>
            <span className="cs-scope-note">
              {canMakeFilm
                ? '剧本 → 定妆图 → 分镜图 → 视频段 → BGM → 成片，一集一集跑完。'
                : (filmBlockedReason ?? '缺少出片依赖')}
            </span>
          </button>
        </div>

        <label className="cs-batch-row">
          <span className="cs-batch-label">跑到第</span>
          <input
            className="cs-in cs-in-num"
            type="number"
            min={1}
            max={99}
            value={targetCount}
            onChange={(e) => setTargetCount(Number(e.target.value))}
          />
          <span className="cs-batch-label">集</span>
          <span className="cs-card-note">{created > 0 ? `会新建 ${created} 集` : `当前共 ${have} 集`}</span>
        </label>

        <label className="cs-batch-check">
          <input type="checkbox" checked={overwriteScript} onChange={(e) => setOverwriteScript(e.target.checked)} />
          <span>
            重写已有剧本的集
            <span className="cs-card-note"> · 会覆盖这些集的分镜与已填提示词{scope === 'full' ? '，并重出这些集的图与片' : ''}</span>
          </span>
        </label>

        <div className="cs-batch-summary" data-empty={nothing}>
          {nothing
            ? '这些集该做的都做完了。想重来的话，勾上「重写已有剧本的集」。'
            : (
              <>
                <div>{willWrite.length > 0 ? `写剧本 ${willWrite.length} 集：第 ${willWrite.join('、')} 集` : '剧本都齐了，不重写'}</div>
                {scope === 'full' && (
                  <div>{willFilm.length > 0 ? `出片 ${willFilm.length} 集：第 ${willFilm.join('、')} 集` : '成片都齐了，不重出'}</div>
                )}
                <div className="cs-card-note">
                  预计{eta}
                  {scope === 'full' ? '（粗估，出片这一步取决于镜头数和排队情况）· 出图与出片按量计费' : '（粗估）'}
                </div>
              </>
            )}
        </div>
      </div>
    </Modal>
  )
}
