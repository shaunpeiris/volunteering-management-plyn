import { useEffect, useRef, type ReactNode } from 'react'
import { roleCat } from './lib/minutes'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  // Once on open: focus the dialog, close on Esc, and return focus to where it was.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    addEventListener('keydown', onKey)
    return () => { removeEventListener('keydown', onKey); prev?.focus() }
  }, [])
  return (
    <>
      <div className="overlay modal-overlay" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="spread" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </>
  )
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field"><label>{label}</label>{children}</div>
)

export function RoleBadge({ title }: { title: string | null }) {
  if (!title) return null
  const cat = roleCat(title)
  const cls = cat === 'kob' ? 'blue' : cat === 'observer' ? 'amber' : cat === 'grl' ? 'green' : ''
  const label = cat === 'kob' ? `KOB · ${title}` : cat === 'grl' ? 'Member (GRL)' : cat === 'grm' ? 'Grassroots Member' : title
  return <span className={`badge ${cls}`}>{label}</span>
}

/** Coloured dot plus a screen-reader label (never colour alone). */
export function SevDot({ severity, positive }: { severity?: 'critical' | 'warn' | 'info'; positive?: boolean }) {
  const kind = positive ? 'good' : severity ?? 'none'
  const label = { good: 'Good news', critical: 'Urgent', warn: 'Needs action', info: 'For info', none: 'No action needed' }[kind]
  return <span className={`sev sev-${kind}`} role="img" aria-label={label} title={label} />
}

export const copy = (text: string) => navigator.clipboard?.writeText(text)
