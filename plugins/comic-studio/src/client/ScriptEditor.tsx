/**
 * 中栏（剧集页）：单集剧本编辑器。
 *
 * 这里只放**本集**的东西：本集标题、本集梗概、本集分镜。剧名、统一风格词、
 * 角色班底属于项目，在剧设定页改——本页只只读地显示一行，附一个跳过去的入口。
 * v1 把这些混在一张「剧集信息」表里，等于每开一集都要重新定义一遍这部剧。
 *
 * 布局取舍——分镜默认折叠。一集常见 8~20 镜，旧版把每镜的三个 textarea
 * 全部展开平铺，页面长到只能靠滚动条找镜头，改一个字要先滚三屏。折叠后
 * 一屏能看完整集的节奏（镜号 + 缩略图 + 台词首行 + 时长），要改哪一镜点开
 * 哪一镜；顶上留「全部展开 / 收起」给批量修改的场景。
 */
import * as React from 'react'
import {
  Button,
  Tooltip,
  IconPlusOutline16,
  IconTrashOutline16,
  IconChevronDownOutline14,
  IconRightUpOutline14,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, Field } from './ui.js'
import { MIN_SHOTS, type ScriptDraft } from './scriptDraft.js'

export interface ScriptEditorProps {
  draft: ScriptDraft
  /** 项目班底（只读）：分镜的「出场角色」只能从这里挑。 */
  cast: { id?: string; name: string; refUrl?: string | null }[]
  /** 全剧统一风格词（只读展示）。 */
  stylePrefix: string
  disabled: boolean
  /** 跳到剧设定页去改班底 / 风格词。 */
  onOpenSeries(): void
  /** 删除分镜等破坏性操作走统一的确认弹窗。 */
  requestRemoveShot(index: number): void
}

export function ScriptEditor({ draft, cast, stylePrefix, disabled, onOpenSeries, requestRemoveShot }: ScriptEditorProps) {
  const [open, setOpen] = React.useState<Record<number, boolean>>({})
  const allOpen = draft.shots.length > 0 && draft.shots.every((_, i) => open[i] === true)

  // 分镜数量变化（插入/删除）后，用序号做 key 的展开态会错位一格；
  // 这里在数量变化时清空，宁可全收起也不要"点开的是另一镜"。
  const count = draft.shots.length
  const lastCount = React.useRef(count)
  React.useEffect(() => {
    if (lastCount.current !== count) { lastCount.current = count; setOpen({}) }
  }, [count])

  return (
    <>
      <Card title="本集信息">
        <div className="cs-grid2">
          <Field label="本集标题">
            <input className="cs-in" value={draft.title} disabled={disabled}
              onChange={(e) => draft.setTitle(e.target.value)} placeholder="这一集叫什么" />
          </Field>
          <Field label="本集梗概">
            <input className="cs-in" value={draft.logline} disabled={disabled}
              onChange={(e) => draft.setLogline(e.target.value)} placeholder="一句话讲清这一集发生了什么" />
          </Field>
        </div>

        {/* 全剧共用的两样东西，本页只读 */}
        <div className="cs-inherit">
          <div className="cs-inherit-row">
            <span className="cs-label">全剧班底</span>
            <span className="cs-chips">
              {cast.length === 0
                ? <span className="cs-card-note">还没有班底</span>
                : cast.map((c) => (
                  <span className="cs-chip" data-static="true" key={c.id ?? c.name}>
                    {c.refUrl != null && c.refUrl !== '' && <img className="cs-chip-face" src={c.refUrl} alt="" />}
                    {c.name}
                  </span>
                ))}
            </span>
          </div>
          <div className="cs-inherit-row">
            <span className="cs-label">统一风格词</span>
            <span className="cs-inherit-text">{stylePrefix || '（未设置）'}</span>
          </div>
          <Button size="sm" variant="ghost" onClick={onOpenSeries} icon={<IconRightUpOutline14 size={14} />}>
            去剧设定里修改
          </Button>
        </div>
      </Card>

      <Card
        title="分镜"
        note={`${draft.shots.length} 镜${draft.shots.length < MIN_SHOTS ? `（少于 ${MIN_SHOTS} 镜无法生成本集）` : ''}`}
        actions={
          draft.shots.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setOpen(allOpen ? {} : Object.fromEntries(draft.shots.map((_, i) => [i, true])))}
            >
              {allOpen ? '全部收起' : '全部展开'}
            </Button>
          ) : undefined
        }
      >
        {draft.shots.length === 0 ? (
          <div className="cs-card-note">这一集还没有分镜。在上面写一句「这集想演什么」生成，或手动加一镜。</div>
        ) : (
          <div className="cs-shots">
            {draft.shots.map((s, i) => (
              <ShotCard
                key={s.id ?? `new-${i}`}
                index={i}
                shot={s}
                cast={cast}
                draft={draft}
                disabled={disabled}
                open={open[i] === true}
                onToggle={() => setOpen((o) => ({ ...o, [i]: !(o[i] === true) }))}
                onRemove={() => requestRemoveShot(i)}
              />
            ))}
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          <Button
            size="sm"
            variant="outline"
            icon={<IconPlusOutline16 size={14} />}
            disabled={disabled}
            onClick={() => draft.insertShotAfter(draft.shots.length - 1)}
          >
            末尾加一镜
          </Button>
        </div>
      </Card>
    </>
  )
}

const SHOT_TONE: Record<string, string> = {
  failed: 'err',
  video_ready: 'ok',
  image_ready: 'run',
}

const SHOT_LABEL: Record<string, string> = {
  pending: '待生成',
  image_ready: '已出图',
  video_ready: '已出片',
  failed: '失败',
}

function ShotCard({ index, shot, cast, draft, disabled, open, onToggle, onRemove }: {
  index: number
  shot: import('./scriptDraft.js').DraftShot
  cast: { id?: string; name: string }[]
  draft: ScriptDraft
  disabled: boolean
  open: boolean
  onToggle(): void
  onRemove(): void
}) {
  const status = shot.status ?? ''
  const tone = SHOT_TONE[status]
  return (
    <article className="cs-shot" data-open={open}>
      <header
        className="cs-shot-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
      >
        <span className="cs-shot-no">{index + 1}</span>
        {shot.imageUrl != null && shot.imageUrl !== ''
          ? <img className="cs-shot-thumb" src={shot.imageUrl} alt="" />
          : null}
        <span className="cs-shot-line" data-empty={(shot.subtitleText ?? '') === ''}>
          {shot.subtitleText !== '' ? shot.subtitleText : (shot.imagePrompt !== '' ? shot.imagePrompt : '（空镜，点开填写）')}
        </span>
        {status !== '' && status !== 'pending' && (
          // 失败原因可能是一整段（方舟风控拒绝那类），标题行只放"失败"两个字，
          // 全文进 title 与展开后的错误条，否则整行会被一条报错撑爆。
          <span className="cs-tag" data-tone={tone} title={status === 'failed' ? String(shot.error ?? '') : undefined}>
            {SHOT_LABEL[status] ?? status}
          </span>
        )}
        <span className="cs-shot-dur">{shot.duration}s</span>
        <span className="cs-iconbtn" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .16s' }}>
          <IconChevronDownOutline14 size={14} />
        </span>
      </header>

      {open && (
        <div className="cs-shot-body">
          {status === 'failed' && (shot.error ?? '') !== '' && (
            <div className="cs-shot-err">{shot.error}</div>
          )}
          <Field label="台词 / 字幕">
            <textarea className="cs-in" rows={2} value={shot.subtitleText} disabled={disabled}
              placeholder="这一镜说的话"
              onChange={(e) => draft.patchShot(index, 'subtitleText', e.target.value)} />
          </Field>
          <Field label="画面描述">
            <textarea className="cs-in" rows={2} value={shot.imagePrompt} disabled={disabled}
              placeholder="镜头里看到什么：景别、人物、环境、光线"
              onChange={(e) => draft.patchShot(index, 'imagePrompt', e.target.value)} />
          </Field>
          <Field label="运镜 / 动效">
            <textarea className="cs-in" rows={2} value={shot.motionPrompt} disabled={disabled}
              placeholder="镜头怎么动：推拉摇移、人物动作"
              onChange={(e) => draft.patchShot(index, 'motionPrompt', e.target.value)} />
          </Field>

          {cast.length > 0 && (
            <div className="cs-inline">
              <span className="cs-label">出场角色</span>
              <span className="cs-chips">
                {cast.map((c) => (
                  <button
                    type="button"
                    key={c.id ?? c.name}
                    className="cs-chip"
                    data-on={shot.characters.includes(c.name)}
                    disabled={disabled}
                    onClick={() => draft.toggleShotCharacter(index, c.name)}
                  >
                    {c.name}
                  </button>
                ))}
              </span>
            </div>
          )}

          <div className="cs-shot-foot">
            <span className="cs-inline">
              时长
              <input className="cs-in cs-in-num" type="number" min={1} max={30} value={shot.duration} disabled={disabled}
                onChange={(e) => draft.patchShot(index, 'duration', Number(e.target.value))} />
              秒
            </span>
            <span className="cs-inline">
              字号
              <input className="cs-in cs-in-num" type="number" min={8} max={48} value={shot.subtitleSize} disabled={disabled}
                onChange={(e) => draft.patchShot(index, 'subtitleSize', Number(e.target.value))} />
            </span>
            <span className="cs-inline">
              字幕色
              <input className="cs-in-color" type="color" value={shot.subtitleColor} disabled={disabled}
                onChange={(e) => draft.patchShot(index, 'subtitleColor', e.target.value)} />
            </span>
            <span className="cs-shot-foot-right">
              <Tooltip label="在这一镜之后插入新镜" side="top">
                <button type="button" className="cs-iconbtn" disabled={disabled} aria-label="插入新镜"
                  onClick={() => draft.insertShotAfter(index)}>
                  <IconPlusOutline16 size={16} />
                </button>
              </Tooltip>
              <Tooltip label="删除这一镜" side="top">
                <button type="button" className="cs-iconbtn cs-btn-danger" disabled={disabled} aria-label="删除这一镜"
                  onClick={onRemove}>
                  <IconTrashOutline16 size={16} />
                </button>
              </Tooltip>
            </span>
          </div>
        </div>
      )}
    </article>
  )
}
