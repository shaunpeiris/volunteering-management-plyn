import { useState, type ReactNode } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { audit, must, sb } from '../lib/db'
import { ALL_TITLES, roleCat } from '../lib/minutes'
import { grlStats, isActive, observerStats, OBS_LABEL, GRL_LABEL, SEV_ICON, termYears } from '../lib/rules'
import type { Person } from '../lib/types'
import { OFF_RAMPS, STAGES } from '../lib/types'
import { Field, mask, RoleBadge, STAGE_LABEL } from '../ui'

type F = Record<string, any>
const OUTCOMES = ['sent', 'replied', 'no_reply', 'interested', 'declined', 'follow_up']

export default function Profile({ id, onClose }: { id: string; onClose: () => void }) {
  const app = useApp()
  const { ctx, data, flags, isAdmin, run, message, me } = app
  const p = app.person(id) as Person | undefined
  const [f, setF] = useState<F>(() => (p ? { ...p, aliases: p.aliases.join(', ') } : {}))
  const [revealed, setRevealed] = useState(false)
  if (!p) return null

  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value || null })
  const input = (k: string, label: string, type = 'text') => <Field label={label}><input type={type} value={f[k] ?? ''} onChange={set(k)} /></Field>
  const select = (k: string, label: string, opts: [string, string][], blank = '— none —') => (
    <Field label={label}><select value={f[k] ?? ''} onChange={set(k)}><option value="">{blank}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
  )

  const save = () => {
    const next: F = { ...f, aliases: String(f.aliases ?? '').split(',').map((s: string) => s.trim()).filter(Boolean) }
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify((p as any)[k] ?? null)))
    if (!Object.keys(changed).length) return app.toast('No changes')
    if ('observer_window_ends' in changed && changed.observer_window_ends && !next.observer_window_note) return app.toast('⚠️ Add a note explaining the window extension')
    if (!next.full_name?.trim()) return app.toast('⚠️ Name is required')
    run(async () => {
      must(await sb.from('person').update(changed).eq('id', p.id))
      await audit('edit_person', { person: p.id, fields: Object.keys(changed) })
    }, 'Saved')
  }
  const reveal = async () => { setRevealed(true); await audit('reveal_contact', { person: p.id }) }
  const markLeft = () => {
    const reason = prompt('Reason for leaving (e.g. "Moved out to Tampines"):')
    if (reason === null) return
    run(async () => { must(await sb.from('person').update({ roster_left_on: ctx.today, left_reason: reason }).eq('id', p.id)) }, 'Marked as left')
  }
  const del = () => {
    if (!confirm(`Permanently delete ${p.full_name} and all their records? This can't be undone.`)) return
    run(async () => { must(await sb.from('person').delete().eq('id', p.id)); await audit('delete_person', { name: p.full_name }); onClose() }, 'Deleted')
  }
  const setOutcome = (cid: string, outcome: string) => run(async () => {
    must(await sb.from('contact_log').update({ outcome }).eq('id', cid))
    if (outcome === 'declined') must(await sb.from('person').update({ off_ramp: 'declined' }).eq('id', p.id))
  }, 'Outcome saved')

  const cat = roleCat(p.role_title)
  const rows = ctx.rowsByPerson.get(p.id) ?? []
  const contacts = ctx.contactsByPerson.get(p.id) ?? []
  const myFlags = flags.filter(fl => fl.personId === p.id)
  const obs = cat === 'observer' || p.pa_approved_on ? observerStats(p, ctx) : null
  const users = data.users.filter(u => u.role !== 'viewer')

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" aria-label={`Profile of ${p.full_name}`}>
        <button className="btn sm close" onClick={onClose} aria-label="Close">✕</button>
        <h1>{p.full_name}</h1>
        <div className="row" style={{ marginBottom: 12 }}>
          <RoleBadge title={p.role_title} />
          {p.stage && <span className="badge">{STAGE_LABEL[p.off_ramp ?? p.stage]}</span>}
          {p.roster_left_on && <span className="badge red">Left {fmt(p.roster_left_on)}</span>}
          {p.age && p.age > 35 && <span className="badge amber">Check eligibility (&gt;35)</span>}
        </div>
        <div className="row" style={{ marginBottom: 16 }}>
          <button className="btn primary" onClick={() => message([{ personId: p.id, template: myFlags.find(fl => fl.template)?.template ?? null }])}>Message</button>
          {!p.roster_left_on && p.roster_joined_on && <button className="btn" onClick={markLeft}>Mark as left</button>}
          {isAdmin && <button className="btn danger" onClick={del}>Delete</button>}
        </div>

        {myFlags.map(fl => <div key={fl.code} className={`banner ${fl.severity === 'critical' ? 'red' : fl.positive ? 'blue' : ''}`}>{fl.positive ? '✨' : SEV_ICON[fl.severity]} {fl.reason}</div>)}

        {(cat === 'grl' || cat === 'kob') && (
          <Section title="Attendance criteria">
            {termYears(ctx.s).filter(t => t.start <= ctx.today).map(t => {
              const g = grlStats(p, t, ctx)
              return <div key={t.index} className="small">Year {t.index}: {GRL_LABEL[g.status].join(' ')} · {g.A}/{g.H} attended{g.closed ? ' (final)' : ` · ~${g.P} projected · ${g.missesLeft} misses left`}</div>
            })}
          </Section>
        )}
        {obs && (
          <Section title="Observer window">
            <div className="small">{OBS_LABEL[obs.status].join(' ')} · {obs.attended}/{ctx.s.observerRequired} meetings
              {obs.start && <> · {fmt(obs.start)} → {fmt(obs.end)}{obs.provisional ? ' (provisional: no PA approval date)' : ''}</>}
              {obs.status !== 'complete' && obs.start && <> · {obs.left} meeting(s) left in window</>}
              {obs.beforeApproval > 0 && <> · {obs.beforeApproval} attended before PA approval (not counted)</>}
            </div>
          </Section>
        )}

        <Section title="Attendance">
          {!rows.length ? <span className="muted small">No meetings recorded.</span> : (
            <div className="dots">{rows.map(r => (
              <span key={r.meeting_id} className="dot" title={`${fmt(r.date)}: ${r.status.replace('_', ' ')} (${r.role_title ?? ''})`}>
                <span className={r.status === 'present' ? 'p' : r.status === 'absent_apologies' ? 'awa' : r.status === 'absent' ? 'a' : 'ne'}>
                  {r.status === 'present' ? '●' : r.status === 'absent_apologies' ? '◐' : r.status === 'absent' ? '○' : '·'}
                </span>
              </span>
            ))}</div>
          )}
        </Section>

        <Section title="Contact details">
          <div className="small stack">
            <div>Phone: {revealed ? p.phone ?? '—' : mask(p.phone)}</div>
            <div>Email: {revealed ? p.email ?? '—' : mask(p.email)}</div>
            <div>Telegram: {p.telegram_handle ?? '—'}</div>
            {!revealed && (p.phone || p.email) && <button className="btn sm" onClick={reveal}>Reveal (logged)</button>}
          </div>
        </Section>

        <Section title="Contact log">
          {!contacts.length && <span className="muted small">No contact logged yet.</span>}
          {contacts.map(c => (
            <div key={c.id} className="spread small" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="grow">{fmt(c.at.slice(0, 10))} · {c.sender_name ?? c.user_email ?? '?'}{c.channel ? ` · ${c.channel}` : ''}{c.template_key ? ` · ${c.template_key}` : ''}
                {c.next_follow_up_on && ` · follow up ${fmt(c.next_follow_up_on)}`}{c.note && <div className="muted">{c.note}</div>}</span>
              <select value={c.outcome} onChange={e => setOutcome(c.id, e.target.value)} style={{ width: 'auto', minHeight: 34 }} aria-label="Outcome">
                {OUTCOMES.map(o => <option key={o} value={o}>{o.replace('_', ' ')}</option>)}
              </select>
            </div>
          ))}
        </Section>

        <Section title="Details">
          <div className="grid2">
            {input('full_name', 'Full name')}
            {input('preferred_name', 'Preferred name (used in messages)')}
            {input('phone', 'Phone', 'tel')}
            {input('email', 'Email', 'email')}
            {input('telegram_handle', 'Telegram handle')}
            {select('buddy_email', 'VM buddy', users.map(u => [u.email, u.name]), 'Unassigned')}
            {select('role_title', 'Current role', ALL_TITLES.map(t => [t, t]))}
            {select('commitment_pref', 'Commitment', [['adhoc', 'Ad-hoc'], ['long_term', 'Long-term'], ['both', 'Both'], ['unsure', 'Unsure']])}
            {input('roster_joined_on', 'Expected at meetings from', 'date')}
            {input('roster_left_on', 'Left on', 'date')}
            {input('left_reason', 'Reason for leaving')}
            {select('stage', 'Pipeline stage', STAGES.map(s => [s, STAGE_LABEL[s]]))}
            {select('off_ramp', 'Off-ramp', OFF_RAMPS.map(s => [s, STAGE_LABEL[s]]))}
            {input('briefing_attended_on', 'Volunteer briefing attended', 'date')}
            {input('pa_submitted_on', 'PA form submitted', 'date')}
            {input('pa_approved_on', 'PA approval date (starts Observer window)', 'date')}
            {input('observers_brief_on', 'Observers Brief attended', 'date')}
            {input('coffee_chat_on', 'Coffee chat done', 'date')}
            {isAdmin && input('observer_window_ends', 'Extend Observer window to (admin)', 'date')}
            {isAdmin && input('observer_window_note', 'Reason for extension')}
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            {input('aliases', 'Aliases / nicknames (comma-separated, used for matching)')}
            <Field label="Notes"><textarea value={f.notes ?? ''} onChange={set('notes')} /></Field>
            <button className="btn primary" onClick={save}>Save changes</button>
          </div>
        </Section>

        {p.signed_up_on && (
          <Section title="Sign-up form">
            <dl className="small" style={{ margin: 0 }}>
              {([['Signed up', fmt(p.signed_up_on)], ['Age', p.age], ['Gender', p.gender], ['Occupation', p.occupation], ['Languages', p.languages],
                ['Interests', p.interests], ['Motivation', p.motivation], ['Experience', p.experience], ['Heard via', p.heard_from],
                ['PDPA consent', p.pdpa_consent === false ? 'No' : p.pdpa_consent ? 'Yes' : '—']] as [string, any][])
                .filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ marginBottom: 6 }}><dt className="muted">{k}</dt><dd style={{ margin: 0 }}>{String(v)}</dd></div>)}
            </dl>
          </Section>
        )}
        <p className="muted small">Active on roster: {isActive(p, ctx.today) ? 'yes' : 'no'} · Viewing as {me.name}</p>
      </aside>
    </>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="card"><h3>{title}</h3>{children}</section>
)
