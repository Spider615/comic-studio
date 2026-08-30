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
import { Skeleton, Spinner, Img } from './Loading.js'
import { GlyphEye } from './icons.js'
import { MIN_SHOTS, type ScriptDraft } from './scriptDraft.js'

export interface ScriptEditorProps {
  draft: ScriptDraft
  /** 项目班底（只读）：分镜的「出场角色」只能从这里挑。 */
  cast: { id?: string; name: string; refUrl?: string | null }[]
  /** 全剧统一风格词（只读展示）。 */
  stylePrefix: string
  /**
   * 每一镜的**最新生成态**（status / error / imageUrl / videoUrl），按 shot id 索引。
   *
   * 不能从 draft 里读：草稿只在 episode.updatedAt 变化时重新播种，而「重出视频」
   * 只动 shot 不动 episode——于是重试完这一行还挂着「失败」。生成态本来也不属于
   * 草稿（它不参与保存），归 story 管才对。
   */
  liveById: Map<string, { status?: string; error?: string | null; imageUrl?: string | null; videoUrl?: string | null }>
  disabled: boolean
  /** 正在写这一集的剧本（1~2 分钟）。 */
  generating: boolean
  /** 本集正在出图/出片：逐镜的进度要在每一行上看得见。 */
  running: boolean
  /** 跳到剧设定页去改班底 / 风格词。 */
  onOpenSeries(): void
  /** 点缩略图看大图，并能左右翻看整集。 */
  onViewShot(idx: number, fallbackSrc?: string): void
  /** 删除分镜等破坏性操作走统一的确认弹窗。 */
  requestRemoveShot(index: number): void
}

export function ScriptEditor({ draft, cast, stylePrefix, liveById, disabled, generating, running, onOpenSeries, onViewShot, requestRemoveShot }: ScriptEditorProps) {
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
                    {c.refUrl != null && c.refUrl !== '' && <Img className="cs-chip-face" src={c.refUrl} alt="" />}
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
          // 写一集要 1~2 分钟。这期间原来一直挂着「这一集还没有分镜…点这里
          // 生成」——用户刚点完生成，界面却在劝他去生成，最自然的反应是再点
          // 一次。骨架屏在这儿是必需品，不是修饰。
          generating
            ? <Skeleton shape="row" rows={4} label="正在写本集分镜" />
            : <div className="cs-card-note">这一集还没有分镜。在上面写一句「这集想演什么」生成，或手动加一镜。</div>
        ) : (
          <div className="cs-shots" aria-busy={running}>
            {draft.shots.map((s, i) => (
              <ShotCard
                key={s.id ?? `new-${i}`}
                index={i}
                shot={s}
                live={(s.id !== undefined ? liveById.get(s.id) : undefined) ?? {}}
                cast={cast}
                draft={draft}
                disabled={disabled}
                open={open[i] === true}
                running={running}
                onToggle={() => setOpen((o) => ({ ...o, [i]: !(o[i] === true) }))}
                onView={onViewShot}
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

/**
 * status='failed' 有两种含义，只写「失败」看不出坏在哪一步：
 *   没有图 → 出图就没成
 *   有图   → 图是好的，坏的是它往后连的那一段视频（首尾帧生成，第 i 段 = 图i→图i+1）
 */
function shotStatusLabel(status: string, hasImage: boolean): string {
  if (status === 'failed') return hasImage ? '出片失败' : '出图失败'
  return SHOT_LABEL[status] ?? status
}

function ShotCard({ index, shot, live, cast, draft, disabled, open, running, onToggle, onView, onRemove }: {
  index: number
  shot: import('./scriptDraft.js').DraftShot
  live: { status?: string; error?: string | null; imageUrl?: string | null; videoUrl?: string | null }
  cast: { id?: string; name: string }[]
  draft: ScriptDraft
  disabled: boolean
  open: boolean
  running: boolean
  onToggle(): void
  onView(idx: number, fallbackSrc?: string): void
  onRemove(): void
}) {
  // 生成态一律以 story 的最新值为准，草稿里的那份可能是上一次播种时的快照。
  const status = live.status ?? shot.status ?? ''
  const error = live.error ?? shot.error
  const imageUrl = live.imageUrl !== undefined ? live.imageUrl : shot.imageUrl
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
        {imageUrl != null && imageUrl !== '' ? (
          // 缩略图只有 18×32，不点开根本看不清画面对不对。
          // stopPropagation：点图是"看大图"，不该顺带把这一镜折叠/展开。
          <button type="button" className="cs-shot-thumb-btn" title={`看大图：镜 ${index + 1}`}
            onClick={(e) => { e.stopPropagation(); onView(index + 1, imageUrl) }}>
            <Img className="cs-shot-thumb" src={imageUrl} alt="" />
            <span className="cs-eye"><GlyphEye size={11} /></span>
          </button>
        ) : null}
        <span className="cs-shot-line" data-empty={(shot.subtitleText ?? '') === ''}>
          {shot.subtitleText !== '' ? shot.subtitleText : (shot.imagePrompt !== '' ? shot.imagePrompt : '（空镜，点开填写）')}
        </span>
        {/* 出图/出片进行中，还没轮到的镜原来什么都不显示——整列看下来就是
            "有的行有标签、有的行空着"，看不出是在排队还是被漏了。运行期间
            把 pending 显式画成"排队中"，正在做的那一镜转圈。 */}
        {running && (status === '' || status === 'pending') && (
          <span className="cs-tag" data-tone="run"><Spinner size={12} />排队中</span>
        )}
        {status !== '' && status !== 'pending' && (
          // 失败原因可能是一整段（方舟风控拒绝那类），标题行只放"失败"两个字，
          // 全文进 title 与展开后的错误条，否则整行会被一条报错撑爆。
          <span className="cs-tag" data-tone={tone} title={status === 'failed' ? String(error ?? '') : undefined}>
            {shotStatusLabel(status, imageUrl != null && imageUrl !== '')}
          </span>
        )}
        <span className="cs-shot-dur">{shot.duration}s</span>
        <span className="cs-iconbtn" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .16s' }}>
          <IconChevronDownOutline14 size={14} />
        </span>
      </header>

      {open && (
        <div className="cs-shot-body">
          {status === 'failed' && (error ?? '') !== '' && (
            <div className="cs-shot-err">{error}</div>
          )}
          <Field label="台词 / 字幕">
            <textarea className="cs-in" rows={2} value={shot.subtitleText} disabled={disabled}
              placeholder="这一镜说的话"
              onChange={(e) => draft.patchShot(index, 'subtitleText', e.target.value)} />
          </Field>
          {/* 画面拆成三段：出图吃的是三段拼起来的一句话（服务端现拼），
              但要改站位就该只改站位那一格，不用在一大段话里翻。 */}
          <Field label="场景">
            <textarea className="cs-in" rows={2} value={shot.scene} disabled={disabled}
              placeholder="地点、时段、光线、关键陈设"
              onChange={(e) => draft.patchShot(index, 'scene', e.target.value)} />
          </Field>
          <Field label="人物站位">
            <textarea className="cs-in" rows={2} value={shot.blocking} disabled={disabled}
              placeholder="谁在画框哪一侧、相距多远、朝向、谁在前景谁在纵深处"
              onChange={(e) => draft.patchShot(index, 'blocking', e.target.value)} />
          </Field>
          <Field label="人物与场景">
            <textarea className="cs-in" rows={2} value={shot.anchor} disabled={disabled}
              placeholder="把人锚在具体物件上：坐在沙发左端、背抵窗框"
              onChange={(e) => draft.patchShot(index, 'anchor', e.target.value)} />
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
