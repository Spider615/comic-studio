/**
 * 新建一部剧时问的那一句：走哪条生产线。
 *
 * ── 为什么值得占一个弹窗 ──────────────────────────────────────────────
 * 模式是**剧的属性、建完不可改**（见 types.ts 的 ProjectMode）。两条线的引擎、
 * 角色一致性手段、失败模式都不一样，中途换线等于把已有的定妆图和分镜全作废。
 * 所以这个选择只有这一次机会——直接建完再让人去设置里改，是给一个不存在的
 * 后悔药。
 *
 * ── 为什么不做成 ＋ 旁边的下拉菜单 ────────────────────────────────────
 * 下拉菜单的形态在说「这是同一件事的两个变体，随便挑」。而这两条线是两套
 * 不同的东西，用户得先知道差别在哪。卡片能放下一句人话的说明，下拉放不下。
 *
 * ── 卡片上那句「出图待接」是认真的 ────────────────────────────────────
 * 画布现在能立项、能生成剧本、能把每一镜摆出来看，但**出图和出视频还没接**
 * ——那两步跑在 ComfyUI 上，而网关的 /comfy 路由和三份工作流还没建。
 * 与其把这件事藏起来让人选完才发现，不如印在卡片上：一个人知道自己买的是
 * 半成品，跟他以为买的是成品结果不是，是两种完全不同的体验。
 */
import * as React from 'react'
import { Modal, Button } from '@deepseek-ai/dsh-client-ui-primitives'

/**
 * 画布能不能选。
 *
 * 一度是 false —— 那时选了它会得到一个谎：画布剧点进去渲染的还是表单，
 * 因为 CanvasView 根本不存在。现在胶片台在了，选它得到的是真东西，
 * 只是最后两步（出图 / 出视频）还没接，卡片上如实标着。
 */
const CANVAS_READY = true

export type PickableMode = 'studio' | 'canvas'

interface Option {
  mode: PickableMode
  title: string
  tagline: string
  engine: string
  bullets: string[]
  ready: boolean
  /** 能选，但有一部分还没接——如实印在卡片上，别让人选完才发现。 */
  partial?: string
  notReady?: string
}

const OPTIONS: Option[] = [
  {
    mode: 'studio',
    title: '短剧工场',
    tagline: '填几个框，一键成片',
    engine: '火山方舟 · Seedream + Seedance',
    bullets: [
      '一句话立项，自动定剧名、主线与角色班底',
      '定妆图全剧共用，跨集人物长得一样',
      '整集一次跑完，失败能从断点续跑',
    ],
    ready: true,
  },
  {
    mode: 'canvas',
    title: '画布',
    tagline: '每一镜摊开，挨个调',
    engine: 'ComfyUI · 经 RunningHub',
    bullets: [
      '剧集 / 分镜 / 视频段 摆成一张图，卡在哪一步一眼看见',
      '单个分镜能重跑、能换参考图、能只改一镜',
      '底模与画风可换（LoRA / ControlNet / 身份注入）',
    ],
    ready: CANVAS_READY,
    partial: '出图待接',
  },
]

export function ModePicker({ onPick, onCancel }: {
  onPick(mode: PickableMode): void
  onCancel(): void
}) {
  // 默认落在能用的那一张上——默认值指向一个禁用项，是让人一进来就卡住。
  const [sel, setSel] = React.useState<PickableMode>(
    OPTIONS.find((o) => o.ready)?.mode ?? 'studio',
  )
  const picked = OPTIONS.find((o) => o.mode === sel)

  return (
    <Modal
      open
      onClose={onCancel}
      title="新建一部剧"
      closeLabel="关闭"
      description="选一条生产线。建完之后不能改——两条线的角色定妆图互相喂不进去。"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>取消</Button>
          <Button
            variant="primary"
            disabled={!picked?.ready}
            onClick={() => { if (picked?.ready) onPick(sel) }}
          >
            {picked?.ready ? `用「${picked.title}」建` : '这条线还没好'}
          </Button>
        </>
      }
    >
      <div className="cs-modepick" role="radiogroup" aria-label="生产线">
        {OPTIONS.map((o) => (
          <button
            type="button"
            key={o.mode}
            className="cs-modecard"
            role="radio"
            aria-checked={sel === o.mode}
            data-sel={sel === o.mode}
            data-off={!o.ready}
            disabled={!o.ready}
            onClick={() => setSel(o.mode)}
            onDoubleClick={() => { if (o.ready) onPick(o.mode) }}
          >
            <div className="cs-modecard-head">
              <span className="cs-modecard-title">{o.title}</span>
              {!o.ready
                ? <span className="cs-modecard-soon">筹备中</span>
                : o.partial && <span className="cs-modecard-soon">{o.partial}</span>}
            </div>
            <div className="cs-modecard-tag">{o.tagline}</div>
            <ul className="cs-modecard-list">
              {o.bullets.map((b) => <li key={b}>{b}</li>)}
            </ul>
            <div className="cs-modecard-engine">{o.ready ? o.engine : o.notReady}</div>
            {o.ready && o.partial && (
              <div className="cs-modecard-warn">
                现在能立项、生成剧本、把每一镜摆出来看；出图与出视频还没接上 ComfyUI。
              </div>
            )}
          </button>
        ))}
      </div>
    </Modal>
  )
}
