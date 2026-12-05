import { useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { roleCat } from '../lib/minutes'
import { GRL_LABEL, grlStats, isActive, monthState, OBS_LABEL, observerStats, termYearMonths, termYearOf, termYears, type TermYear } from '../lib/rules'
import type { AttStatus, PersonLite } from '../lib/types'

const SYMBOL: Record<AttStatus, [string, string]> = { present: ['●', 'p'], absent_apologies: ['◐', 'awa'], absent: ['○', 'a'], not_expected: ['·', 'ne'] }
const GROUPS: [string, string][] = [['kob', 'KOBs'], ['grl', 'Members (GRL)'], ['observer', 'Observers'], ['grm', 'Grassroots Members'], ['unknown', 'Other roles'], ['left', 'No longer listed']]

export default function Attendance() {
  const { s, ctx, report, cache } = useApp()
  const [tab, setTab] = useState<'meetings' | 'events'>('meetings')
  const years = termYears(s)
  const current = termYearOf(ctx.today, s) ?? years[years.length - 1]
  const [period, setPeriod] = useState<string>(String(current?.index ?? 'all'))
  const ty = period === 'all' ? null : years.find(y => String(y.index) === period) ?? null

  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Attendance</h1>
        <div className="row">
          <div className="seg" role="group" aria-label="Period">
            {years.map(y => <button key={y.index} className={period === String(y.index) ? 'on' : ''} onClick={() => setPeriod(String(y.index))}>Year {y.index}</button>)}
            <button className={period === 'all' ? 'on' : ''} onClick={() => setPeriod('all')}>Whole term</button>
          </div>
          <button className="btn" disabled={!cache.syncedAt} onClick={report}>Download report (.xlsx)</button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button className={tab === 'meetings' ? 'on' : ''} onClick={() => setTab('meetings')}>Meeting attendance</button>
        <button className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')}>Event participation</button>
      </div>
      {tab === 'meetings' ? <Meetings ty={ty} /> : <Events ty={ty} />}
    </>
  )
}

function Meetings({ ty }: { ty: TermYear | null }) {
  const { ctx, members, rosterWarnings, openPerson } = useApp()
  const meetings = ctx.meetings.filter(m => !ty || (m.date >= ty.start && m.date <= ty.end))
  const cell = (pid: string, mid: string) => ctx.rowsByPerson.get(pid)?.find(r => r.meeting_id === mid)
  const people = members.filter(p => meetings.some(m => cell(p.id, m.id)))
  const group = (p: PersonLite) => (!isActive(p, ctx.today) ? 'left' : roleCat(p.role_title))

  const summary = (p: PersonLite) => {
    const rows = (ctx.rowsByPerson.get(p.id) ?? []).filter(r => meetings.some(m => m.id === r.meeting_id) && r.status !== 'not_expected')
    const A = rows.filter(r => r.status === 'present').length
    const cat = roleCat(p.role_title)
    let left = '', status = ''
    if (ty && (cat === 'grl' || cat === 'kob') && isActive(p, ctx.today)) {
      const g = grlStats(p, ty, ctx)
      left = g.closed ? '' : String(Math.max(0, g.missesLeft))
      status = GRL_LABEL[g.status]
    } else if (cat === 'observer' && isActive(p, ctx.today)) {
      const o = observerStats(p, ctx)
      left = o.needed ? `${o.needed} to go` : ''
      status = OBS_LABEL[o.status]
    }
    return { A, H: rows.length, rate: rows.length ? Math.round((A / rows.length) * 100) + '%' : '', left, status }
  }

  return (
    <>
      {rosterWarnings.map(w => <div key={w} className="banner small">{w}</div>)}
      {ty && <MonthStrip ty={ty} />}
      <p className="small muted">Taken from the names in the minutes. ● present · ◐ absent with apologies · ○ not listed. <b>◐ and ○ both count as absent.</b> Someone counts from the first to the last meeting they're listed in. Tap a name for details.</p>
      {!meetings.length ? <div className="card muted">No meeting minutes in this period yet. Sync from Home to read the minutes folder.</div> : (
        <div className="card flush scroll">
          <table className="heat">
            <thead>
              <tr>
                <th className="sticky">Name</th>
                {meetings.map(m => <th key={m.id} title={`${fmt(m.date, true)} · ${m.source_file}`}>{fmt(m.date).replace(/ \d{4}$/, '')}</th>)}
                <th>Attended</th><th>Rate</th><th>Misses left</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {GROUPS.map(([g, label]) => {
                const rows = people.filter(p => group(p) === g || (g === 'unknown' && group(p) === 'staff')).sort((a, b) => a.full_name.localeCompare(b.full_name))
                if (!rows.length) return null
                return [
                  <tr key={g} className="group"><td className="sticky">{label}</td><td colSpan={meetings.length + 4} /></tr>,
                  ...rows.map(p => {
                    const sm = summary(p)
                    return (
                      <tr key={p.id}>
                        <td className="sticky"><button className="linkbtn" style={{ fontWeight: 500 }} onClick={() => openPerson({ memberId: p.id })}>{p.full_name}</button></td>
                        {meetings.map(m => {
                          const c = cell(p.id, m.id)
                          const [sym, cls] = c ? SYMBOL[c.status] : ['', '']
                          return <td key={m.id} className={`cell ${cls}`} title={c ? `${fmt(m.date)}: ${c.status.replace('_', ' ')}` : ''}>{sym}</td>
                        })}
                        <td>{sm.A}/{sm.H}</td><td>{sm.rate}</td><td>{sm.left}</td><td>{sm.status}</td>
                      </tr>
                    )
                  }),
                ]
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

/** One chip per month. No minutes by the 7th of the next month = no meeting. Tap to change. */
function MonthStrip({ ty }: { ty: TermYear }) {
  const { s, setS, ctx } = useApp()
  const toggle = (key: string, state: string) => {
    const without = (l: string[]) => l.filter(x => x !== key)
    if (s.noMeetingSpecific.includes(key) || s.meetingExpected.includes(key)) setS({ ...s, noMeetingSpecific: without(s.noMeetingSpecific), meetingExpected: without(s.meetingExpected) })
    else if (state === 'none' || state === 'none_auto') setS({ ...s, meetingExpected: [...s.meetingExpected, key] })
    else setS({ ...s, noMeetingSpecific: [...s.noMeetingSpecific, key] })
  }
  return (
    <div className="card">
      <div className="spread"><h3 style={{ margin: 0 }}>Meetings by month</h3><span className="small muted">Tap a month to change it</span></div>
      <div className="row" style={{ marginTop: 10, gap: 6 }}>
        {termYearMonths(ty).map(m => {
          const key = m.slice(0, 7)
          const label = new Date(m + 'T00:00:00').toLocaleDateString('en-SG', { month: 'short' })
          const state = monthState(m, ctx.held, s, ctx.today)
          const held = ctx.meetings.find(x => x.date.startsWith(key))
          const manual = s.noMeetingSpecific.includes(key) || s.meetingExpected.includes(key)
          const [cls, text, title] = {
            held: ['green', `${label} ${held ? Number(held.date.slice(8)) : ''} ✓`, `Meeting held ${held ? fmt(held.date, true) : ''}`],
            none: ['', `${label}: no meeting`, manual ? 'You marked no meeting. Tap to undo.' : 'No meeting this month every year. Tap if there was one.'],
            none_auto: ['', `${label}: no meeting`, 'No minutes found by the 7th of the next month. Tap if a meeting did happen.'],
            pending: ['amber', `${label}: minutes?`, manual ? 'You said a meeting happened; minutes not in Drive yet. Tap to undo.' : 'Waiting for minutes (until the 7th of next month). Tap to mark no meeting.'],
            planned: ['blue', `${label}: planned`, 'Expected meeting. Tap if there won\'t be one.'],
          }[state]
          return state === 'held'
            ? <span key={key} className={`badge ${cls}`} title={title} style={{ padding: '6px 10px', fontSize: 13 }}>{text}</span>
            : <button key={key} className={`badge ${cls}`} title={title} onClick={() => toggle(key, state)}
              style={{ border: manual ? '1px dashed currentColor' : 0, cursor: 'pointer', padding: '6px 10px', fontSize: 13 }}>{text}</button>
        })}
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Months with no meeting don't count toward anyone's 50%. Dashed = changed by you.</p>
    </div>
  )
}

function Events({ ty }: { ty: TermYear | null }) {
  const { events, eventHits, members, signups, openPerson, cache } = useApp()
  const shown = events.filter(e => !ty || !e.date || (e.date >= ty.start && e.date <= ty.end))
  const people = [
    ...members.map(p => ({ id: p.id, name: p.full_name, ref: { memberId: p.id }, role: p.role_title })),
    ...signups.filter(x => !x.memberId).map(x => ({ id: `signup:${x.key}`, name: x.name, ref: { signupKey: x.key }, role: 'Sign-up' })),
  ].map(p => ({ ...p, hits: shown.map(e => eventHits.get(e.id)?.get(p.id)) }))
    .filter(p => p.hits.some(Boolean))
    .sort((a, b) => b.hits.filter(Boolean).length - a.hits.filter(Boolean).length || a.name.localeCompare(b.name))

  if (!cache.events.length) return <div className="card muted">No event slides yet. Sync from Home to read the events folder.</div>
  return (
    <>
      <p className="small muted">Names found in each event's slides (full name, nickname, or a part of the name only one person has). <b>IC</b> = the name is on a line about leading or planning. Hover a tick to see where it was found. Events without a date in the name or slides are always shown.</p>
      {shown.filter(e => e.note).map(e => <div key={e.id} className="banner small">{e.name}: {e.note}</div>)}
      <div className="card flush scroll">
        <table className="heat">
          <thead>
            <tr>
              <th className="sticky">Name</th>
              {shown.map(e => <th key={e.id} title={`${e.name}${e.date ? ` · ${fmt(e.date)}` : ''}\n${e.files.join(', ')}`} style={{ maxWidth: 110, whiteSpace: 'normal' }}>{e.name.slice(0, 28)}{e.date ? <div className="muted">{fmt(e.date).replace(/ \d{4}$/, '')}</div> : null}</th>)}
              <th>Events</th><th>As IC</th>
            </tr>
          </thead>
          <tbody>
            {!people.length && <tr><td colSpan={shown.length + 3} className="muted">No names found in these slides.</td></tr>}
            {people.map(p => (
              <tr key={p.id}>
                <td className="sticky"><button className="linkbtn" style={{ fontWeight: 500 }} onClick={() => openPerson(p.ref)}>{p.name}</button> <span className="muted small">{p.role}</span></td>
                {p.hits.map((h, i) => <td key={shown[i].id} className={`cell ${h ? 'p' : ''}`} title={h?.evidence ?? ''}>{h ? (h.ic ? 'IC' : '✓') : ''}</td>)}
                <td>{p.hits.filter(Boolean).length}</td><td>{p.hits.filter(h => h?.ic).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
