/**
 * 工场内部复用的小件：卡片、字段、确认弹窗、轻提示。
 *
 * 按钮/输入框/菜单/弹窗一律取自 `@deepseek-ai/dsh-client-ui-primitives`
 * ——它是 shell 的 **platform module**（见 dsh-client-web 的 PLATFORM_MODULES /
 * getStaticModules），运行时由 shell 静态注册，插件 bundle 直接 require 即可，
 * 不需要也不应该把它打进自己的 bundle（esbuild external 已覆盖 `@deepseek-ai/*`）。
 * 用官方组件而不是自己糊，是这次改版能"看起来是同一个产品"的关键。
 */
import * as React from 'react'
import { Modal, Button, Toast, IconWarningOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import { Spinner } from './Loading.js'

/** 一块带描边的内容卡片。 */
export function Card({ title, note, actions, children, className }: {
  title?: React.ReactNode
  note?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <section className={className ? `cs-card ${className}` : 'cs-card'}>
      {(title !== undefined || actions !== undefined) && (
        <header className="cs-card-head">
          {title !== undefined && <span className="cs-card-title">{title}</span>}
          {note !== undefined && <span className="cs-card-note">{note}</span>}
          {actions !== undefined && <span className="cs-card-actions">{actions}</span>}
        </header>
      )}
      {children}
    </section>
  )
}

/** 一个「标签 + 控件」竖排字段。 */
export function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={wide === true ? 'cs-field cs-field-wide' : 'cs-field'}>
      <span className="cs-label">{label}</span>
      {children}
    </label>
  )
}

/** 危险操作确认。取代 window.confirm——原生弹窗会打断整页、且不跟主题。 */
export interface ConfirmRequest {
  title: string
  description?: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void | Promise<void>
}

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const [busy, setBusy] = React.useState(false)
  // request 变了就把 busy 归零，避免上一次的 pending 状态漏到下一个弹窗。
  React.useEffect(() => { setBusy(false) }, [request])
  if (request === null) return null
  const run = async () => {
    setBusy(true)
    try { await request.onConfirm(); onClose() } finally { setBusy(false) }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={request.title}
      closeLabel="关闭"
      description={request.description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>取消</Button>
          <Button
            variant="primary"
            onClick={() => { void run() }}
            disabled={busy}
            icon={busy ? <Spinner size={16} /> : undefined}
            className={request.danger === true ? 'cs-btn-confirm-danger' : undefined}
          >
            {/* 只把按钮置灰不够：删一整部剧要连着删剧集、班底、素材记录，
                期间弹窗完全静止，两颗灰按钮看着像"卡死了"而不是"正在删"。 */}
            {busy ? '处理中…' : (request.confirmLabel ?? '确定')}
          </Button>
        </>
      }
    />
  )
}

/** 轻提示：同一时刻只留一条，新的顶掉旧的（Toast 是固定定位，叠起来会互相压住）。 */
export interface ToastState { seq: number; text: string; bad: boolean }

export function useToast() {
  const [state, setState] = React.useState<ToastState | null>(null)
  const seq = React.useRef(0)
  const notify = React.useCallback((text: string, bad = false) => {
    seq.current += 1
    setState({ seq: seq.current, text, bad })
  }, [])
  const node = state === null ? null : (
    <Toast
      key={state.seq}
      text={state.text}
      icon={state.bad ? <IconWarningOutline16 size={16} /> : undefined}
      onDone={() => setState((s) => (s !== null && s.seq === state.seq ? null : s))}
    />
  )
  return { notify, node }
}
