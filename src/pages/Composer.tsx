import { useMemo, useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { MISSING_HINT, render, sgNumber, telegramLink, templateText, TEMPLATES, whatsappLink } from '../lib/messaging'
import { roleCat } from '../lib/minutes'
import { grlStats, observerStats, termRange } from '../lib/rules'
import { copy, Field, Modal } from '../ui'

export type MessageTarget = { name: string; phone: string | null; phoneFrom?: string; template: string | null; memberId: string | null }

/** Prefilled message to send from your own phone. The app doesn't record it; update the sheet after contacting someone. */
export default function Composer({ target, onClose }: { target: MessageTarget; onClose: () => void }) {
  const { s, ctx, member, toast } = useApp()
  const [tpl, setTpl] = useState(target.template ?? 'welcome_adhoc')
  const [name, setName] = useState(target.name)
  const [edited, setEdited] = useState<string | null>(null)

  const vars = useMemo(() => {
    const p = target.memberId ? member(target.memberId) : undefined
    const g = p ? grlStats(p, termRange(ctx.s), ctx) : null
    const o = p ? observerStats(p, ctx) : null
    return {
      first_name: name.trim(), sender_name: s.name,
      meetings_attended: p ? (roleCat(p.role_title) === 'observer' ? o?.attended : g?.A) ?? null : null,
      meetings_held: g?.H, misses_left: g ? Math.max(0, g.missesLeft) : null,
      next_meeting_date: s.nextMeeting >= ctx.today ? fmt(s.nextMeeting, true) : null,
      next_brief_date: s.nextBrief >= ctx.today ? fmt(s.nextBrief, true) : null,
      volunteer_brief: s.volunteerBrief.trim() || null,
      observer_meetings_left: o?.needed, window_end_date: o?.end ? fmt(o.end) : null,
      ...s.links,
    }
  }, [target, ctx, s, name, member])

  const rendered = render(templateText(tpl, s), vars)
  const text = edited ?? rendered.text
  const missing = edited === null ? rendered.missing : [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1])
  const ok = !missing.length
  const wa = whatsappLink(target.phone, text), tg = telegramLink(target.phone)

  return (
    <Modal title={`Message ${target.name}`} onClose={onClose}>
      <div className="stack">
        <div className="grid2">
          <Field label="Template">
            <select value={tpl} onChange={e => { setTpl(e.target.value); setEdited(null) }}>
              {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="First name"><input value={name} onChange={e => { setName(e.target.value); setEdited(null) }} /></Field>
        </div>
        <Field label="Message (edits apply to this message only)">
          <textarea value={text} onChange={e => setEdited(e.target.value)} rows={8} />
        </Field>
        {missing.map(m => <div key={m} className="banner small">Missing {`{${m}}`}. {MISSING_HINT[m] ?? 'Fill it in or edit the message.'}</div>)}
        {target.phone && target.phoneFrom && target.phoneFrom !== target.name && <p className="small muted" style={{ margin: 0 }}>Phone number {target.phone} is from the sign-up "{target.phoneFrom}". Check it's the right person.</p>}
        {!sgNumber(target.phone) && <div className="banner small">{target.phone ? `"${target.phone}" isn't a Singapore mobile number.` : 'No phone number in the sheet.'} Copy the message instead.</div>}
        <div className="row">
          {wa && ok ? <a className="btn primary" href={wa} target="_blank" rel="noreferrer">WhatsApp</a> : <button className="btn primary" disabled>WhatsApp</button>}
          <button className="btn" disabled={!tg || !ok} title="Telegram can't prefill text, so the message is copied first"
            onClick={() => { copy(text); toast('Message copied. Paste it in Telegram.'); window.open(tg!, '_blank') }}>Telegram</button>
          <button className="btn" disabled={!ok} onClick={() => { copy(text); toast('Message copied') }}>Copy message</button>
          {target.phone && <button className="btn ghost" onClick={() => { copy(target.phone!); toast('Number copied') }}>Copy number</button>}
        </div>
        <p className="small muted" style={{ margin: 0 }}>After contacting them, update "Contacted?" and "Contacted by" in the response sheet so the team sees it.</p>
      </div>
    </Modal>
  )
}
