/**
 * 「一键写全部剧集」的选项弹窗。
 *
 * 只有两个旋钮，但都必须让用户先看清楚：
 *  - 写到第几集：大于现有集数时会自动补出空集，所以这也是"一次加十集"的入口；
 *  - 要不要重写已有剧本的集：默认不重写，避免一键把辛苦改过的分镜全冲掉。
 *
 * 弹窗底部实时算出"这次会写哪几集"——批量操作最怕的是按下去才知道动了什么。
 */
import * as React from 'react'
import { Modal, Button } from '@deepseek-ai/dsh-client-ui-primitives'

export interface BatchWritePlan { targetCount: number; overwrite: boolean }

export function BatchWriteDialog({ open, episodes, onClose, onStart }: {
  open: boolean
  /** 现有剧集，用来算哪些是空白集。 */
  episodes: { idx: number; shotCount: number }[]
  onClose(): void
  onStart(plan: BatchWritePlan): void
}) {
  const have = episodes.length
  const [targetCount, setTargetCount] = React.useState(have)
  const [overwrite, setOverwrite] = React.useState(false)

  // 每次打开都按当前集数重新起算，别把上一次的输入带进来。
  React.useEffect(() => { if (open) { setTargetCount(Math.max(1, have)); setOverwrite(false) } }, [open, have])

  const target = Math.max(1, Math.floor(targetCount) || 1)
  const willWrite: number[] = []
  for (const e of episodes) {
    if (e.idx > target) continue
    if (overwrite || e.shotCount === 0) willWrite.push(e.idx)
  }
  for (let i = have + 1; i <= target; i++) willWrite.push(i)   // 需要新建的集一定是空的
  willWrite.sort((a, b) => a - b)

  const created = Math.max(0, target - have)
  const summary = willWrite.length === 0
    ? '这些集都已经有剧本了。想重写的话，勾上下面那一项。'
    : `将顺序写 ${willWrite.length} 集：第 ${willWrite.join('、')} 集`
      + (created > 0 ? `（其中 ${created} 集是新建的）` : '')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="一键写全部剧集"
      closeLabel="关闭"
      description="按集号顺序写，每一集都接着前一集的剧情——所以要花些时间，一集约 1~2 分钟。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={willWrite.length === 0}
            onClick={() => onStart({ targetCount: target, overwrite })}>
            开始写 {willWrite.length} 集
          </Button>
        </>
      }
    >
      <div className="cs-batch">
        <label className="cs-batch-row">
          <span className="cs-batch-label">写到第</span>
          <input
            className="cs-in cs-in-num"
            type="number"
            min={1}
            max={99}
            value={targetCount}
            onChange={(e) => setTargetCount(Number(e.target.value))}
          />
          <span className="cs-batch-label">集</span>
          <span className="cs-card-note">
            {created > 0 ? `会新建 ${created} 集` : `当前共 ${have} 集`}
          </span>
        </label>

        <label className="cs-batch-check">
          <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          <span>
            重写已有剧本的集
            <span className="cs-card-note"> · 会覆盖这些集的分镜与已填提示词</span>
          </span>
        </label>

        <div className="cs-batch-summary" data-empty={willWrite.length === 0}>{summary}</div>
      </div>
    </Modal>
  )
}
