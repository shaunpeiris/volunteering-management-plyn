import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../App'
import { addDays, fmt } from '../lib/dates'
import { must, sb } from '../lib/db'
import { MISSING_HINT, render, telegramLink, templateText, TEMPLATES, whatsappLink, sgNumber } from '../lib/messaging'
import { roleCat } from '../lib/minutes'
import { grlStats, observerStats, termYearOf } from '../lib/rules'
import type { Person, Stage } from '../lib/types'
import { copy, Field, firstName, Modal } from '../ui'

export type QueueItem = { personId: string; template: string | null }

function defaultTemplate(p: Person): string {
  const cat = roleCat(p.role_title)
  if (cat === 'observer') return 'observer_nudge'
  if (cat === 'grl' || cat === 'kob') return 'grl_checkin'
  if (p.pa_approved_on) return 'observer_invite'
  if (p.stage === 'new') return p.commitment_pref === 'adhoc' ? 'welcome_adhoc' : 'welcome_grl'
  return p.commitment_pref === 'adhoc' ? 'no_reply_nudge' : 'grl_followup'
}

export default function Composer({ queue, onClose }: { queue: QueueItem[]; onClose: () => void }) {
  const { me, ctx, data, person, reload, toast } = useApp()
  const [idx, setIdx] = useState(0)
  const item = queue[idx]
  const p = person(item.personId) as Person
  const [tpl, setTpl] = useState(item.template ?? defaultTemplate(p))
  const [name, setName] = useState(firstName(p))
  const [edited, setEdited] = useState<string | null>(null)
  const [step, setStep] = useState<'compose' | 'log'>('compose')
  const [log, setLog] = useState({ channel: 'whatsapp', outcome: 'sent', follow: addDays(ctx.today, ctx.s.defaultFollowupDays), note: '' })
  const [override, setOverride] = useState(false)

  // Reset when moving to the next person in a bulk run.
  useEffect(() => {
    setTpl(item.template ?? defaultTemplate(p)); setName(firstName(p)); setEdited(null); setStep('compose'); setOverride(false)
    setLog(l => ({ ...l, outcome: 'sent', note: '' }))
  }, [idx]) // eslint-disable-line

  const claimedByOther = p.claimed_by && p.claimed_by !== me.email && p.claimed_at && Date.now() - Date.parse(p.claimed_at) < ctx.s.claimHours * 3600e3
  // Opening the composer claims the person (double-messaging guard).
  useEffect(() => {
    if (claimedByOther && !override) return
    sb.from('person').update({ claimed_by: me.email, claimed_at: new Date().toISOString() }).eq('id', p.id).then(() => undefined)
  }, [p.id, override]) // eslint-disable-line

  const vars = useMemo(() => {
    const ty = termYearOf(ctx.today, ctx.s)
    const g = ty ? grlStats(p, ty, ctx) : null
    const o = observerStats(p, ctx)
    return {
      first_name: name.trim(), sender_name: me.name,
      meetings_attended: roleCat(p.role_title) === 'observer' ? o.attended : g?.A, meetings_held: g?.H,
      misses_left: g ? Math.max(0, g.missesLeft) : null,
      next_meeting_date: ctx.s.nextMeeting > ctx.today ? fmt(ctx.s.nextMeeting, true) : null,
      next_brief_date: ctx.s.nextBrief > ctx.today ? fmt(ctx.s.nextBrief, true) : null,
      observer_meetings_left: o.needed, window_end_date: o.start && !o.provisional ? fmt(o.end) : null,
      ...ctx.s.links,
    }
  }, [p, ctx, me, name])

  const rendered = render(templateText(tpl, ctx.s), vars)
  const text = edited ?? rendered.text
  const missing = edited === null ? rendered.missing : [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1])
  const hasForm = data.formResponses.some(r => r.person_id === p.id)
  const blocked = hasForm && p.pdpa_consent === false ? 'No PDPA consent recorded. Messaging is blocked.' : null
  const canSend = !missing.length && !blocked && (!claimedByOther || override)
  const wa = whatsappLink(p.phone, text), tg = telegramLink(p.telegram_handle, p.phone)

  const sent = (channel: string) => { setLog(l => ({ ...l, channel })); setStep('log') }
  const next = async () => {
    if (idx + 1 < queue.length) setIdx(idx + 1)
    else { await reload(); onClose() }
  }
  const saveLog = async () => {
    try {
      must(await sb.from('contact_log').insert({
        person_id: p.id, user_email: me.email, sender_name: me.name, channel: log.channel, template_key: tpl,
        outcome: log.outcome, next_follow_up_on: log.follow || null, note: log.note || null,
      }))
      // Move the pipeline along automatically.
      const patch: Partial<Person> = { claimed_by: null, claimed_at: null }
      if (p.stage === 'new') patch.stage = 'contacted'
      if (log.outcome === 'declined') patch.off_ramp = 'declined'
      if (log.outcome === 'interested' && p.stage && ['new', 'contacted', 'in_telegram'].includes(p.stage)) patch.stage = 'grl_interested' as Stage
      if (name.trim() && name.trim() !== firstName(p) && name.trim() !== p.full_name) patch.preferred_name = name.trim()
      must(await sb.from('person').update(patch).eq('id', p.id))
      toast(`Logged contact with ${p.full_name}`)
      await next()
    } catch (e: any) { toast('⚠️ ' + e.message) }
  }

  return (
    <Modal title={`Message ${p.full_name}${queue.length > 1 ? ` (${idx + 1}/${queue.length})` : ''}`} onClose={async () => { await reload(); onClose() }}>
      {claimedByOther && !override && (
        <div className="banner">
          {p.claimed_by!.split('@')[0]} is handling this (since {new Date(p.claimed_at!).toLocaleString('en-SG', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}).
          <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => setOverride(true)}>Message anyway</button></div>
        </div>
      )}
      {blocked && <div className="banner red">{blocked}</div>}
      {step === 'compose' ? (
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
          {!sgNumber(p.phone) && <div className="banner small">{p.phone ? `"${p.phone}" isn't a Singapore mobile number.` : 'No phone number.'} WhatsApp is disabled; copy the message instead.</div>}
          <div className="row">
            {wa && canSend
              ? <a className="btn primary" href={wa} target="_blank" rel="noreferrer" onClick={() => sent('whatsapp')}>WhatsApp</a>
              : <button className="btn primary" disabled>WhatsApp</button>}
            <button className="btn" disabled={!tg || !canSend} title="Telegram can't prefill text, so the message is copied first"
              onClick={() => { copy(text); toast('Message copied. Paste it in Telegram.'); window.open(tg!, '_blank'); sent('telegram') }}>Telegram</button>
            <button className="btn" disabled={!canSend} onClick={() => { copy(text); toast('Message copied'); sent('other') }}>Copy message</button>
            {p.phone && <button className="btn ghost" onClick={() => { copy(p.phone!); toast('Number copied') }}>Copy number</button>}
          </div>
          {!p.telegram_handle && tg && <p className="small muted">No Telegram handle: Telegram opens by phone number. If their privacy settings block that, use WhatsApp or save the contact first.</p>}
          <div className="row">
            <button className="linkbtn small" onClick={() => setStep('log')}>Just log a contact (call, in person…)</button>
            {queue.length > 1 && <button className="linkbtn small" onClick={next}>Skip this person →</button>}
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="small muted">Log this contact so the team knows who reached out.</p>
          <div className="grid2">
            <Field label="Channel">
              <select value={log.channel} onChange={e => setLog({ ...log, channel: e.target.value })}>
                {['whatsapp', 'telegram', 'call', 'in_person', 'email', 'other'].map(c => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
              </select>
            </Field>
            <Field label="Outcome">
              <select value={log.outcome} onChange={e => setLog({ ...log, outcome: e.target.value })}>
                {['sent', 'replied', 'no_reply', 'interested', 'declined', 'follow_up'].map(c => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
              </select>
            </Field>
            <Field label="Follow up on"><input type="date" value={log.follow} onChange={e => setLog({ ...log, follow: e.target.value })} /></Field>
            <Field label="Note"><input value={log.note} onChange={e => setLog({ ...log, note: e.target.value })} /></Field>
          </div>
          <div className="row">
            <button className="btn primary" onClick={saveLog}>{idx + 1 < queue.length ? 'Log & next' : 'Log contact'}</button>
            <button className="btn" onClick={() => setStep('compose')}>Back</button>
            <button className="btn ghost" onClick={next}>Don't log</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
