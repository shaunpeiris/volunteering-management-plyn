import { useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { normalise } from '../lib/names'
import { LOW_ATTENDANCE, plannedMeetings } from '../lib/rules'
import { INTEREST_LABEL, sheetCellLink, STATUS_LABEL, wantsGrl, type Signup } from '../lib/signups'
import { RoleBadge, SevDot } from '../ui'

const KPIS: { key: string; label: string; hint: string; codes: string[]; list: 'signups' | 'followups' }[] = [
  { key: 'new', label: 'Not contacted', hint: 'Signed up this term, and nobody has contacted them yet (the sheet\'s "Contacted?" column is empty).', codes: ['NEW_UNCONTACTED'], list: 'signups' },
  { key: 'grl', label: 'Want GRL, no PA form yet', hint: 'Want to be a GRL and were contacted, but haven\'t submitted the PA Volunteer Registration form a few weeks later.', codes: ['GRL_INTEREST_UNACTIONED'], list: 'signups' },
  { key: 'pa', label: 'Awaiting PA approval', hint: 'Attended the volunteer brief or submitted the PA form, but PA approval isn\'t marked in the sheet. Check with the PA staff.', codes: ['BRIEF_NO_PA', 'PA_PENDING_LONG'], list: 'signups' },
  { key: 'low', label: 'Low attendance', hint: 'GRLs/KOBs close to or below the minimum share of meetings this term, missing several in a row, or no longer in the minutes; Observers falling behind.', codes: LOW_ATTENDANCE, list: 'followups' },
  { key: 'coffee', label: 'Ready for coffee chat', hint: 'Observers who have attended their required meetings. Next step: a coffee chat with the VM team/KOBs before they become a GRL.', codes: ['OBS_READY_COFFEE'], list: 'followups' },
]

export default function Home() {
  const { s, ctx, cache, syncing, sync, report, signups, flags, events } = useApp()
  const [kpi, setKpi] = useState<string | null>(null)
  const hour = Number(new Date().toLocaleString('en-SG', { hour: 'numeric', hour12: false, timeZone: 'Asia/Singapore' }))
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  // Whole term (Year 1 + Year 2 together): meetings held so far, and the expected total.
  const held = ctx.meetings.length
  const expected = held + plannedMeetings(ctx.today, s.termStart, s.termEnd, ctx.held, s)
  const termLine = !cache.syncedAt ? 'meetings: not synced yet'
    : ctx.today > s.termEnd ? `${held} meetings held` : `${held} of ~${expected} meetings held`
  const count = (k: typeof KPIS[number]) => k.list === 'signups'
    ? signups.filter(x => x.flag && k.codes.includes(x.flag.code)).length
    : flags.filter(f => k.codes.includes(f.code)).length
  const active = KPIS.find(k => k.key === kpi) ?? null
  const unused = Object.values(cache.minutes).filter(f => !f.meeting || f.note)

  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>{greet}, {s.name.split(' ')[0]}</h1>
        <span className="muted small">{s.termName} · {termLine}</span>
      </div>

      <div className="card spread">
        <span className="small">
          {cache.syncedAt
            ? <>Last synced {new Date(cache.syncedAt).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {signups.length} sign-ups{cache.sheet ? ` (sheet tab "${cache.sheet.tab}")` : ''} · {ctx.meetings.length} meetings · {events.length} events{syncing ? ' · still loading…' : ''}</>
            : <>Not synced yet. Sync to read the volunteer responses, meeting minutes and event slides from Google Drive.</>}
        </span>
        <div className="row">
          <button className="btn primary" disabled={!!syncing} onClick={sync}>{syncing || 'Sync from Google'}</button>
          <button className="btn" disabled={!cache.syncedAt} onClick={report}>Download report (.xlsx)</button>
        </div>
      </div>
      {Object.entries(cache.errors).map(([k, e]) => <div key={k} className="banner red small" role="alert"><b>{k === 'sheet' ? 'Volunteer responses' : k === 'minutes' ? 'Meeting minutes' : 'Event slides'}:</b> {e}</div>)}
      {!!unused.length && (
        <details className="banner small"><summary>{unused.length} minutes file(s) need a look</summary>
          {unused.map((f, i) => <div key={i}>{f.name}: {f.note}</div>)}
        </details>
      )}

      <div className="kpis">
        {KPIS.map(k => (
          <button key={k.key} className={`kpi ${kpi === k.key ? 'on' : ''}`} title={k.hint} aria-pressed={kpi === k.key} onClick={() => setKpi(kpi === k.key ? null : k.key)}>
            <b>{count(k)}</b><span>{k.label}</span>
          </button>
        ))}
      </div>
      {active && (
        <div className="banner blue row">
          <span className="grow">Showing only <b>{active.label}</b>: {active.hint}</span>
          <button className="btn sm" onClick={() => setKpi(null)}>Show all</button>
        </div>
      )}
      {(!active || active.list === 'signups') && <SignupList codes={active?.codes ?? null} />}
      {(!active || active.list === 'followups') && <Followups codes={active?.codes ?? null} />}
    </>
  )
}

function SignupList({ codes }: { codes: string[] | null }) {
  const { s, cache, signups, openPerson, message } = useApp()
  const [q, setQ] = useState('')
  const [interest, setInterest] = useState('all')
  const [contact, setContact] = useState('all')
  const [status, setStatus] = useState('all')
  const [period, setPeriod] = useState<'term' | 'all'>('term')

  const list = signups.filter(x =>
    (!codes || (x.flag && codes.includes(x.flag.code))) &&
    (period === 'all' || x.signedUp >= s.termStart) &&
    (!q || normalise(x.name).includes(normalise(q))) &&
    (interest === 'all' || (interest === 'grl' ? wantsGrl(x.interest) : x.interest === interest)) &&
    (contact === 'all' || (contact === 'no' ? !x.contact : !!x.contact)) &&
    (status === 'all' || (x.offRamp ?? x.stage) === status))
  const statuses = [...new Set(signups.map(x => x.offRamp ?? x.stage))]

  return (
    <section className="card">
      <div className="spread"><h2 style={{ margin: 0 }}>Sign-ups <span className="muted small">({list.length}, newest first)</span></h2></div>
      <div className="filters">
        <input type="search" placeholder="Search name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search name" />
        <select value={interest} onChange={e => setInterest(e.target.value)} aria-label="Interest">
          <option value="all">Any interest</option><option value="grl">Wants to be a GRL</option><option value="adhoc">Ad-hoc only</option><option value="unsure">Unsure</option>
        </select>
        <select value={contact} onChange={e => setContact(e.target.value)} aria-label="Contacted">
          <option value="all">Contacted or not</option><option value="no">Not contacted</option><option value="yes">Contacted</option>
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
          <option value="all">Any status</option>{statuses.map(k => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
        </select>
        <select value={period} onChange={e => setPeriod(e.target.value as 'term' | 'all')} aria-label="Period">
          <option value="term">Since {s.termName} started</option><option value="all">All sign-ups</option>
        </select>
      </div>
      <div className="list">
        {!list.length && <div className="item muted small">{cache.sheet ? 'No sign-ups match these filters.' : 'Sync to load the volunteer responses.'}</div>}
        {list.map(x => <SignupRow key={x.key} x={x} onOpen={() => openPerson({ signupKey: x.key })} onMessage={() => message({ name: x.name, phone: x.phone, phoneFrom: x.name, template: x.flag?.template ?? (x.paApproved ? 'observer_invite' : wantsGrl(x.interest) ? 'welcome_grl' : 'welcome_adhoc'), memberId: x.memberId })} />)}
      </div>
    </section>
  )
}

function SignupRow({ x, onOpen, onMessage }: { x: Signup; onOpen: () => void; onMessage: () => void }) {
  const { s, cache } = useApp()
  const link = sheetCellLink(s.google.sheetUrl, x.latest.rowNumber, cache.sheet?.colOf.contacted ?? cache.sheet?.colOf.contactedBy)
  return (
    <div className="item">
      <SevDot severity={x.flag?.severity} />
      <div className="grow body">
        <div className="grow">
          <div className="row">
            <button className="linkbtn" onClick={onOpen}>{x.name}</button>
            <span className={`badge ${wantsGrl(x.interest) ? 'blue' : ''}`} title="From the sign-up form's commitment question">{INTEREST_LABEL[x.interest]}</span>
            <span className="badge" title="Progress, from the sheet's Contacted by, PA form and Conversion columns">{STATUS_LABEL[x.offRamp ?? x.stage]}</span>
          </div>
          <div className="small muted">
            Signed up {fmt(x.signedUp)}{x.rows.length > 1 ? ` (${x.rows.length} times)` : ''} · {x.contact
              ? <>Contacted by {x.contact.by || 'VM'}{x.contact.on ? ` on ${fmt(x.contact.on)}` : ' (date not recorded)'}</>
              : <b style={{ color: 'var(--red)' }}>Not contacted</b>}
          </div>
          {x.flag && <div className="small">{x.flag.reason}</div>}
          {!x.phone && <div className="small muted">No phone number in the response sheet</div>}
        </div>
        <div className="actions">
          {x.phone && <button className="btn sm primary" onClick={onMessage}>Message</button>}
          {link && <a className="btn sm" href={link} target="_blank" rel="noreferrer">Update in sheet</a>}
        </div>
      </div>
    </div>
  )
}

/** Two lists: attendance concerns, and good news that needs a next step (coffee chat, invite back). */
function Followups({ codes }: { codes: string[] | null }) {
  const { flags, cache } = useApp()
  const list = flags.filter(f => !codes || codes.includes(f.code))
  const concerns = list.filter(f => !f.positive), next = list.filter(f => f.positive)
  const synced = !!Object.keys(cache.minutes).length
  return (
    <>
      {(!codes || concerns.length > 0) && (
        <FlagList title="Attendance concerns" hint="GRLs/KOBs low on meetings this term or missing several in a row, and Observers falling behind."
          list={concerns} empty={synced ? 'No attendance concerns.' : 'Sync to load the meeting minutes.'} />
      )}
      {(!codes || next.length > 0) && (
        <FlagList title="Ready for the next step" hint="Good news: Observers who finished their meetings (time for a coffee chat) and Grassroots Members who are attending again."
          list={next} empty={synced ? 'Nobody at this point right now.' : 'Sync to load the meeting minutes.'} />
      )}
    </>
  )
}

function FlagList({ title, hint, list, empty }: { title: string; hint: string; list: ReturnType<typeof useApp>['flags']; empty: string }) {
  const { member, signups, openPerson, message } = useApp()
  return (
    <section className="card">
      <h2 style={{ marginBottom: 4 }}>{title} <span className="muted small">({list.length})</span></h2>
      <p className="small muted" style={{ marginTop: 0 }}>{hint}</p>
      <div className="list">
        {!list.length && <div className="item muted small">{empty}</div>}
        {list.map(f => {
          const p = member(f.personId)
          if (!p) return null
          const signup = signups.find(x => x.memberId === p.id)
          const phone = signup?.phone ?? null
          return (
            <div className="item" key={f.personId + f.code}>
              <SevDot severity={f.severity} positive={f.positive} />
              <div className="grow body">
                <div className="grow">
                  <div className="row"><button className="linkbtn" onClick={() => openPerson({ memberId: p.id })}>{p.full_name}</button><RoleBadge title={p.role_title} /></div>
                  <div className="small">{f.reason}</div>
                  {!phone && f.template && <div className="small muted" title="Phone numbers come from the volunteer response sheet; this person isn't in it (or their name there is spelled very differently).">No phone number in the response sheet</div>}
                </div>
                <div className="actions">
                  {phone && f.template && <button className="btn sm primary" onClick={() => message({ name: p.nick ?? p.full_name, phone, phoneFrom: signup!.name, template: f.template, memberId: p.id })}>Message</button>}
                  <button className="btn sm" onClick={() => openPerson({ memberId: p.id })}>Attendance</button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
