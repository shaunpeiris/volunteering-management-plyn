import type { ReactNode } from 'react'
import { roleCat } from './lib/minutes'
import { tokens } from './lib/names'
import type { Person, PersonLite } from './lib/types'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="overlay modal-overlay" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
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
  const label = cat === 'grl' ? 'GRL' : cat === 'grm' ? 'GRM' : title
  return <span className={`badge ${cls}`}>{cat === 'kob' ? `KOB · ${title}` : label}</span>
}

export const STAGE_LABEL: Record<string, string> = {
  new: 'New', contacted: 'Contacted', in_telegram: 'In Telegram', grl_interested: 'GRL-interested',
  pa_form_submitted: 'PA form submitted', pa_approved: 'PA approved', observer: 'Observer',
  coffee_chat_done: 'Coffee chat done', grl: 'GRL',
  declined: 'Declined', no_reply: 'No reply', not_eligible: 'Not eligible', dropped: 'Dropped',
  other_yn: 'With another YN', moved_to_grm: 'Moved to GRM',
}

/** Name to greet someone with: preferred name, else a nickname alias, else the full name. */
export function firstName(p: Person | PersonLite): string {
  if ('preferred_name' in p && p.preferred_name) return p.preferred_name
  const nick = 'aliases' in p ? p.aliases.find(a => tokens(a).length === 1) : undefined
  return nick ?? p.full_name
}

/** Name plus a hint (role, or sign-up month) so people with similar names can be told apart. */
export function personLabel(p: Person | PersonLite): string {
  if (p.role_title) return `${p.full_name} (${p.role_title})`
  if ('signed_up_on' in p && p.signed_up_on) return `${p.full_name} (signed up ${fmtMonth(p.signed_up_on)})`
  return p.full_name
}
const fmtMonth = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-SG', { month: 'short', year: 'numeric' })

export function mask(s: string | null) {
  if (!s) return '—'
  return s.length <= 4 ? '••••' : s.slice(0, 3) + '•'.repeat(Math.max(3, s.length - 5)) + s.slice(-2)
}

export const copy = (text: string) => navigator.clipboard?.writeText(text)
