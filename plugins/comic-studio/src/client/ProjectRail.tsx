/**
 * 左栏：剧（项目） / 集 两级导航。
 *
 * 点剧名进**剧设定页**（剧名、主线、风格词、班底、分集列表），点某一集进
 * **剧集页**（本集分镜）。这一分工是「一个项目里有很多集」在导航上的落点：
 * 剧的身份在上一层，集只是它的一格。v1 点项目直接跳进第 1 集，界面上根本
 * 没有"这部剧"这个东西可看。
 *
 * 改名走行内输入框而不是 window.prompt：原生弹窗不跟主题、会打断整页，
 * 而且 macOS 上还会抢走焦点动画。
 */
import * as React from 'react'
import {
  Menu,
  Tooltip,
  IconEllipsisOutline16,
  IconProjectAddOutline16,
  IconTriangleRightFill14,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { StudioApi } from './StudioView.js'
import type { ConfirmRequest } from './ui.js'
import { Skeleton, Spinner, LoadError, type AsyncState } from './Loading.js'
import { ModePicker } from './ModePicker.js'

export interface ProjectRailProps {
  api: StudioApi
  projects: any[]
  /** 列表本身的加载态。空数组不足以表达「还在等」和「要不到」，见 Loading.tsx。 */
  projectsState: AsyncState
  /** 新增剧集进行中（StudioView 持有，因为菜单和剧集页两个入口共用一把锁）。 */
  addBusy: boolean
  refresh(): Promise<void>
  /** 手点重试：与 refresh 不同，它会把列表打回 loading，让骨架重新转起来。 */
  retry(): void
  projectId: string | null
  episodeId: string | null
  onOpenProject(projectId: string): void
  onOpenEpisode(projectId: string, episodeId: string): void
  onAddEpisode(projectId: string): Promise<void>
  onProjectDeleted(projectId: string): void
  /** 删除单集：确认弹窗与删后收尾都归 StudioView，这里只发起。 */
  requestRemoveEpisode(episode: { id: string; idx: number; title: string }): void
  ask(request: ConfirmRequest): void
  notify(text: string, bad?: boolean): void
  busy: boolean
}

export function ProjectRail({
  api, projects, projectsState, addBusy, refresh, retry, projectId, episodeId,
  onOpenProject, onOpenEpisode, onAddEpisode, onProjectDeleted, requestRemoveEpisode, ask, notify, busy,
}: ProjectRailProps) {
  // 展开态：默认展开当前项目，其余折叠。用户手动改过的项目记在这里。
  const [overrides, setOverrides] = React.useState<Record<string, boolean>>({})
  // menuFor / renaming 用同一套 id 空间：项目用 project.id，剧集用 episode.id，
  // 两者都是 uuid，不会撞。
  const [menuFor, setMenuFor] = React.useState<string | null>(null)
  const [renaming, setRenaming] = React.useState<string | null>(null)
  // 这三件事都要等一次以上的网络往返，期间界面上一点动静都没有。
  // creating 锁住 ＋ 按钮（连点会建出一串「新项目」），busyProject 记住
  // 「哪一部剧正在被复制/改名」，好在那一行上就地转圈，而不是让用户
  // 对着一个没反应的菜单猜。
  const [creating, setCreating] = React.useState(false)
  /**
   * ＋ 不再直接建剧，先问一句「哪种」。
   *
   * 模式是**剧的属性、建完不可改**（见 types.ts 的 ProjectMode），所以这个
   * 选择只有这一次机会。直接建再让人去改，是给一个不存在的后悔药。
   */
  const [picking, setPicking] = React.useState(false)
  const [busyProject, setBusyProject] = React.useState<string | null>(null)

  const isOpen = (id: string) => overrides[id] ?? id === projectId
  const toggle = (id: string) => setOverrides((o) => ({ ...o, [id]: !isOpen(id) }))

  const createProject = async (mode: 'studio' | 'canvas') => {
    if (creating) return
    setPicking(false)
    setCreating(true)
    try {
      const created = await api.projectCreate({ title: '新项目', mode })
      await refresh()
      setOverrides((o) => ({ ...o, [created.id]: true }))
      onOpenProject(created.id)
      setRenaming(created.id)
    } catch (e) { notify('新建项目失败：' + String(e), true) }
    finally { setCreating(false) }
  }

  const onMenu = (project: any, id: string) => {
    setMenuFor(null)
    if (id === 'rename') { setRenaming(project.id); return }
    if (id === 'series') { onOpenProject(project.id); return }
    if (id === 'episode') {
      setOverrides((o) => ({ ...o, [project.id]: true }))
      void onAddEpisode(project.id)
      return
    }
    if (id === 'duplicate') {
      void (async () => {
        // 复制要连着搬整部剧的剧集、班底和素材记录，是这份菜单里最慢的一项。
        // 不标出来的话，菜单一关界面就完全静止，用户会以为点漏了、再点一次。
        setBusyProject(project.id)
        try { await api.projectDuplicate({ id: project.id }); await refresh(); notify('已复制整部剧') }
        catch (e) { notify('复制失败：' + String(e), true) }
        finally { setBusyProject(null) }
      })()
      return
    }
    if (id === 'delete') {
      ask({
        title: `删除「${project.title}」？`,
        description: '这部剧的全部剧集、班底、分镜与已生成的素材记录都会一并删除，且无法恢复。',
        confirmLabel: '删除整部剧',
        danger: true,
        onConfirm: async () => {
          try {
            await api.projectDelete({ id: project.id })
            await refresh()
            if (project.id === projectId) onProjectDeleted(project.id)
            notify('已删除')
          } catch (e) { notify('删除失败：' + String(e), true) }
        },
      })
    }
  }

  return (
    <aside className="cs-rail">
      {picking && <ModePicker onPick={(m) => { void createProject(m) }} onCancel={() => setPicking(false)} />}
      <div className="cs-rail-head">
        <span className="cs-rail-title">剧目</span>
        <Tooltip label="新建一部剧" side="bottom">
          <button type="button" className="cs-iconbtn" disabled={creating}
            onClick={() => setPicking(true)} aria-label="新建一部剧">
            {creating ? <Spinner size={16} /> : <IconProjectAddOutline16 size={16} />}
          </button>
        </Tooltip>
      </div>

      <div className="cs-rail-list" aria-busy={projectsState === 'loading'}>
        {/* 三态各画各的。原来这里只有一句「还没有剧目」，而它在**首屏必然
            出现**——projects 初值就是空数组，projectList 却要走一次网络往返。
            于是每次打开工场，手里有二十部剧的人先被告知一部都没有。 */}
        {projectsState === 'loading' && <Skeleton shape="rail" rows={4} label="正在加载剧目" />}

        {/* 只有"一部都没拿到"时才整块换成错误卡。刷新失败但手里还有上次的
            列表时，把能用的列表压掉是净损失——那时 toast 已经报过错了。 */}
        {projectsState === 'error' && projects.length === 0 && (
          <LoadError what="剧目列表" onRetry={retry} />
        )}

        {projectsState === 'ready' && projects.length === 0 && (
          <div className="cs-rail-empty">还没有剧目<br />点右上角 ＋ 建一部</div>
        )}

        {projectsState !== 'loading' && projects.map((project: any) => {
          const eps: any[] = project.episodes ?? []
          const open = isOpen(project.id)
          // 剧名行高亮的是"正在看剧设定页"，不是"这部剧下面有集被选中"——
          // 后者由下面的剧集行自己高亮，两层各管各的。
          const activeSeries = project.id === projectId && episodeId === null
          return (
            <div className="cs-proj" key={project.id}>
              <div
                className="cs-proj-row"
                data-active={activeSeries}
                data-within={project.id === projectId && episodeId !== null}
                onClick={() => { if (renaming !== project.id) onOpenProject(project.id) }}
              >
                <button
                  type="button"
                  className="cs-twisty"
                  data-open={open}
                  aria-label={open ? '折叠' : '展开'}
                  onClick={(e) => { e.stopPropagation(); toggle(project.id) }}
                >
                  <IconTriangleRightFill14 size={12} />
                </button>

                {renaming === project.id ? (
                  <RenameField
                    initial={project.title}
                    onCancel={() => setRenaming(null)}
                    onCommit={async (title) => {
                      setRenaming(null)
                      if (title === project.title) return
                      // 输入框一撤，这一行立刻退回旧标题，要等 refresh 回来才变。
                      // 中间那一拍看着像"改名没生效"，所以先在行上转个圈。
                      setBusyProject(project.id)
                      try { await api.projectRename({ id: project.id, title }); await refresh() }
                      catch (e) { notify('改名失败：' + String(e), true) }
                      finally { setBusyProject(null) }
                    }}
                  />
                ) : (
                  <>
                    <span className="cs-proj-name" title={project.title}>{project.title}</span>
                    {/* 点进去是表单还是画布，列表上就该看得出来——不然两种剧混在
                        一起，只能靠点开才知道。表单式不挂标：它是绝大多数，
                        给每一行都挂个「工场」只是噪声。 */}
                    {project.mode === 'canvas' && (
                      <span className="cs-proj-mode" title="画布模式 · ComfyUI">画布</span>
                    )}
                    {busyProject === project.id
                      ? <Spinner size={12} />
                      : <span className="cs-proj-count">{eps.length}集</span>}
                    <Menu
                      open={menuFor === project.id}
                      portal
                      align="end"
                      onClose={() => setMenuFor(null)}
                      onSelect={(id: string) => onMenu(project, id)}
                      items={[
                        { id: 'series', label: '剧设定' },
                        { id: 'rename', label: '重命名' },
                        { id: 'episode', label: '新增一集', disabled: busy || addBusy },
                        { id: 'duplicate', label: '复制整部剧', disabled: busyProject !== null },
                        { type: 'separator', id: 's1' },
                        { id: 'delete', label: '删除整部剧', danger: true, disabled: busy },
                      ]}
                      anchor={
                        <button
                          type="button"
                          className="cs-row-more"
                          data-open={menuFor === project.id}
                          aria-label="剧目操作"
                          onClick={(e) => { e.stopPropagation(); setMenuFor((m) => (m === project.id ? null : project.id)) }}
                        >
                          <IconEllipsisOutline16 size={16} />
                        </button>
                      }
                    />
                  </>
                )}
              </div>

              {open && (
                <div className="cs-eps">
                  {eps.length === 0 && (
                    addBusy
                      // 新增一集要等三发请求，这段时间里说「还没有剧集」是在
                      // 否认用户刚做的事，看着像点击没生效。
                      ? <Skeleton shape="rail" rows={1} label="正在新增剧集" />
                      : <div className="cs-ep-empty">（还没有剧集）</div>
                  )}
                  {eps.map((ep: any) => (
                    <div className="cs-ep-row" key={ep.id} data-active={ep.id === episodeId}>
                      {renaming === ep.id ? (
                        <RenameField
                          initial={ep.title || `第${ep.idx}集`}
                          className="cs-rename cs-rename-ep"
                          onCancel={() => setRenaming(null)}
                          onCommit={async (title) => {
                            setRenaming(null)
                            if (title === ep.title) return
                            setBusyProject(ep.id)
                            try { await api.episodeRename({ id: ep.id, title }); await refresh() }
                            catch (e) { notify('改名失败：' + String(e), true) }
                            finally { setBusyProject(null) }
                          }}
                        />
                      ) : (
                        <>
                          {/* 剧集行用真 <button>：这是工场的主导航，可 Tab 到、可回车进入，
                              用 div + onClick 会把键盘用户挡在门外。 */}
                          <button
                            type="button"
                            className="cs-ep"
                            onClick={() => onOpenEpisode(project.id, ep.id)}
                            title={ep.title}
                          >
                            {/* 这里不放图标：13px 的场记板缩成一团噪点，集号本身就是最好的标识。 */}
                            <span className="cs-ep-idx">{ep.idx}</span>
                            <span className="cs-ep-name">{ep.title || `第${ep.idx}集`}</span>
                            {busyProject === ep.id && <Spinner size={12} />}
                          </button>
                          <Menu
                            open={menuFor === ep.id}
                            portal
                            align="end"
                            onClose={() => setMenuFor(null)}
                            onSelect={(id: string) => {
                              setMenuFor(null)
                              if (id === 'rename') setRenaming(ep.id)
                              if (id === 'delete') requestRemoveEpisode(ep)
                            }}
                            items={[
                              { id: 'rename', label: '重命名本集' },
                              { type: 'separator', id: 's1' },
                              { id: 'delete', label: '删除本集', danger: true, disabled: busy },
                            ]}
                            anchor={
                              <button
                                type="button"
                                className="cs-row-more"
                                data-open={menuFor === ep.id}
                                aria-label={`第${ep.idx}集操作`}
                                onClick={(e) => { e.stopPropagation(); setMenuFor((m) => (m === ep.id ? null : ep.id)) }}
                              >
                                <IconEllipsisOutline16 size={16} />
                              </button>
                            }
                          />
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}

/** 行内改名输入框：挂载即全选，Enter 提交，Esc / 失焦取消或提交。 */
function RenameField({ initial, onCommit, onCancel, className = 'cs-rename' }: {
  initial: string
  onCommit(title: string): void | Promise<void>
  onCancel(): void
  className?: string
}) {
  const [value, setValue] = React.useState(initial)
  const ref = React.useRef<HTMLInputElement | null>(null)
  React.useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  const commit = () => {
    const next = value.trim()
    if (next === '') { onCancel(); return }
    void onCommit(next)
  }
  return (
    <input
      ref={ref}
      className={className}
      value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit() }
        if (e.key === 'Escape') { e.preventDefault(); onCancel() }
      }}
    />
  )
}
