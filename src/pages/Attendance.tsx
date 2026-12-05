import { useState } from 'react'
import { useApp } from '../App'
import { addDays, addMonths, fmt, monthsBetween } from '../lib/dates'
import { roleCat } from '../lib/minutes'
import { GRL_LABEL, grlStats, isActive, monthState, OBS_LABEL, observerProgress, observerStats, termRange, type MonthState } from '../lib/rules'
import type { AttStatus, PersonLite } from '../lib/types'

const SYMBOL: Record<AttStatus, [string, string]> = { present: ['●', 'p'], absent_apologies: ['◐', 'awa'], absent: ['○', 'a'], not_expected: ['·', 'ne'] }
const GROUPS: [string, string][] = [['kob', 'KOBs'], ['grl', 'Members (GRL)'], ['observer', 'Observers'], ['grm', 'Grassroots Members'], ['unknown', 'Other roles'], ['left', 'No longer listed']]

export default function Attendance() {
  const { report, cache } = useApp()
  const [tab, setTab] = useState<'meetings' | 'events'>('meetings')
  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Attendance</h1>
        <button className="btn" disabled={!cache.syncedAt} onClick={report}>Download report (.xlsx)</button>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'meetings'} className={tab === 'meetings' ? 'on' : ''} onClick={() => setTab('meetings')}>Meeting attendance</button>
        <button role="tab" aria-selected={tab === 'events'} className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')}>Event participation</button>
      </div>
      {tab === 'meetings' ? <Meetings /> : <Events />}
    </>
  )
}

function Meetings() {
  const { s, ctx, members, rosterWarnings, openPerson, cache } = useApp()
  const term = termRange(s)
  const meetings = ctx.meetings
  const cell = (pid: string, mid: string) => ctx.rowsByPerson.get(pid)?.find(r => r.meeting_id === mid)
  const group = (p: PersonLite) => (!isActive(p, ctx.today) ? 'left' : roleCat(p.role_title))

  const summary = (p: PersonLite) => {
    const rows = (ctx.rowsByPerson.get(p.id) ?? []).filter(r => r.status !== 'not_expected')
    let A = rows.filter(r => r.status === 'present').length, H = rows.length
    const cat = roleCat(p.role_title)
    let left = '', status = '', since = ''
    if ((cat === 'grl' || cat === 'kob') && isActive(p, ctx.today)) {
      // Same numbers as the status: from their first meeting as GRL/KOB (earlier Observer meetings don't count here).
      const g = grlStats(p, term, ctx)
      if (g.H < H) since = `as ${cat.toUpperCase()} since ${fmt(rows[H - g.H].date)}`
      A = g.A; H = g.H
      left = g.closed ? '' : String(Math.max(0, g.missesLeft))
      status = GRL_LABEL[g.status]
    } else if (cat === 'observer' && isActive(p, ctx.today)) {
      const o = observerStats(p, ctx)
      status = `${OBS_LABEL[o.status]} (${observerProgress(o.attended, s.observerRequired)})`
    }
    return { A, H, rate: H ? Math.round((A / H) * 100) + '%' : '', left, status, since }
  }

  return (
    <>
      {cache.errors.minutes && <div className="banner red small" role="alert">Couldn't read the minutes folder: {cache.errors.minutes}</div>}
      {!!rosterWarnings.length && (
        <details className="banner small" open={rosterWarnings.length <= 3}>
          <summary>{rosterWarnings.length} thing(s) to check in the minutes</summary>
          {rosterWarnings.map((w, i) => <div key={i}>{w}</div>)}
        </details>
      )}
      <MonthList />
      <p className="small muted">
        Whole {s.termName} ({fmt(s.termStart)} to {fmt(s.termEnd)}), from the names in the minutes. "Attended" counts meetings held from the term start
        (or when the person first appears) until today; for GRLs and KOBs, from their first meeting in that role. ● present · ◐ absent with apologies · ○ not listed. <b>◐ and ○ both count as absent.</b> Tap a name for details.
      </p>
      {!meetings.length ? <div className="card muted">{cache.syncedAt ? 'No meeting minutes found for this term.' : 'Sync from Home to read the minutes folder.'}</div> : (
        <div className="card flush scroll">
          <table className="heat">
            <thead>
              <tr>
                <th className="sticky">Name</th>
                {meetings.map(m => <th key={m.id} title={`${fmt(m.date, true)} · ${m.source_file}`}>{fmt(m.date).replace(/^(\d+) (\w+) \d{2}(\d{2})$/, '$1 $2 ’$3')}</th>)}
                <th>Attended</th><th>Rate</th><th>Misses left this term</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {GROUPS.map(([g, label]) => {
                const rows = members.filter(p => group(p) === g).sort((a, b) => a.full_name.localeCompare(b.full_name))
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
                        <td>{sm.A} of {sm.H}{sm.since && <div className="small muted">{sm.since}</div>}</td><td>{sm.rate}</td><td>{sm.left}</td><td>{sm.status}</td>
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

const nextMonth7 = (month: string) => fmt(addDays(addMonths(month, 1), 6))

/** Every month of the term with what happened, and a clear button to change it. */
function MonthList() {
  const { s, setS, ctx } = useApp()
  const months = monthsBetween(s.termStart, s.termEnd).filter(m => m.slice(0, 8) + '15' >= s.termStart && m.slice(0, 8) + '15' <= s.termEnd)
  const states = months.map(m => ({ m, key: m.slice(0, 7), state: monthState(m, ctx.held, s, ctx.today) }))
  const count = (...st: MonthState[]) => states.filter(x => st.includes(x.state)).length
  const without = (l: string[], k: string) => l.filter(x => x !== k)
  const undo = (k: string) => setS({ ...s, noMeetingSpecific: without(s.noMeetingSpecific, k), meetingExpected: without(s.meetingExpected, k) })
  const noMeeting = (k: string) => setS({ ...s, noMeetingSpecific: [...without(s.noMeetingSpecific, k), k], meetingExpected: without(s.meetingExpected, k) })
  const hadMeeting = (k: string) => setS({ ...s, meetingExpected: [...without(s.meetingExpected, k), k], noMeetingSpecific: without(s.noMeetingSpecific, k) })

  return (
    <details className="card" open>
      <summary style={{ cursor: 'pointer' }}>
        <b>Meetings by month</b> <span className="small muted">· {count('held')} held · {count('none', 'none_auto')} with no meeting · {count('pending', 'planned')} still to come or waiting for minutes</span>
      </summary>
      <p className="small muted">A month with no minutes in Drive by the 7th of the next month counts as no meeting. Months with no meeting don't count toward anyone's attendance. Use the buttons if that's wrong.</p>
      <div className="months">
        {states.map(({ m, key, state }) => {
          const label = new Date(m + 'T00:00:00').toLocaleDateString('en-SG', { month: 'short', year: 'numeric' })
          const held = ctx.meetings.find(x => x.date.startsWith(key))
          const markedNone = s.noMeetingSpecific.includes(key), markedHeld = s.meetingExpected.includes(key)
          // Status text first; the button below it is clearly an action.
          const btn = (label: string, fn: () => void) => <button className="btn sm" style={{ marginTop: 4 }} onClick={fn}>{label}</button>
          const [cls, text, action] = state === 'held' ? ['held', `Meeting held ${fmt(held!.date, true).replace(/ \d{4}$/, '')}`, null]
            : markedNone ? ['none', 'No meeting (marked by you)', btn('Undo', () => undo(key))]
              : markedHeld ? ['pending', 'Meeting held, minutes not in Drive yet (marked by you)', btn('Undo', () => undo(key))]
                : state === 'none' ? ['none', 'No meeting (none every year)', btn('Mark as meeting held', () => hadMeeting(key))]
                  : state === 'none_auto' ? ['none', 'No meeting (no minutes found)', btn('Mark as meeting held', () => hadMeeting(key))]
                    : state === 'pending' ? ['pending', `Waiting for minutes (until ${nextMonth7(m)})`, btn('Mark as no meeting', () => noMeeting(key))]
                      : ['planned', 'Meeting not held yet', btn('Mark as no meeting', () => noMeeting(key))]
          return (
            <div key={key} className={`month month-${cls}`}>
              <b>{label}</b>
              <div className="small">{text}</div>
              {action}
            </div>
          )
        })}
      </div>
    </details>
  )
}

function Events() {
  const { events, members, signups, openPerson, cache } = useApp()
  const people = [
    ...members.map(p => ({ id: p.id, name: p.full_name, ref: { memberId: p.id }, role: p.role_title ?? '' })),
    ...signups.filter(x => !x.memberId).map(x => ({ id: `signup:${x.key}`, name: x.name, ref: { signupKey: x.key }, role: 'Volunteer (sign-up)' })),
  ].map(p => ({ ...p, hits: events.map(e => e.people.get(p.id)) }))
    .filter(p => p.hits.some(Boolean))
    .sort((a, b) => b.hits.filter(Boolean).length - a.hits.filter(Boolean).length || a.name.localeCompare(b.name))
  const notes = Object.values(cache.decks).filter(d => d.note)

  if (cache.errors.events && !Object.keys(cache.decks).length) return <div className="banner red small" role="alert">Couldn't read the meeting slides folder: {cache.errors.events}</div>
  if (!Object.keys(cache.decks).length) return <div className="card muted">{cache.syncedAt ? 'No slide decks (Google Slides or .pptx) found in the meeting slides folder.' : 'Sync from Home to read the meeting slides.'}</div>
  return (
    <>
      <p className="small muted">
        Events come from the "Our Projects" chapter of the monthly meeting decks. Each project's title slide (e.g. "2. Drone Workshop x CAAS") is the event;
        the names box on the slides after it (e.g. "Priscilla, Kai Wen &amp; Marcus") lists the people in charge. A project shown in several months' decks counts once.
      </p>
      {cache.errors.events && <div className="banner red small" role="alert">Couldn't finish reading the slides folder: {cache.errors.events}</div>}
      {notes.map((d, i) => <div key={i} className="banner small">{d.name}: {d.note}</div>)}
      {!events.length ? <div className="card muted">No project slides found. The app looks for slides under a "Chapter …: Our Projects" heading.</div> : (
        <div className="card flush scroll">
          <table className="heat">
            <thead>
              <tr>
                <th className="sticky">Name</th>
                {events.map(e => <th key={e.key} title={`${e.name}${e.aka.length ? ` (also called ${e.aka.join(', ')})` : ''}${e.date ? ` · ${fmt(e.date)}` : ''}\nIn: ${e.decks.join(', ')}`} style={{ minWidth: 90, maxWidth: 140, whiteSpace: 'normal' }}>{e.name}{e.date ? <div className="muted">{fmt(e.date)}</div> : null}</th>)}
                <th>Events</th>
              </tr>
            </thead>
            <tbody>
              {!people.length && <tr><td colSpan={events.length + 2} className="muted">No names found on the project slides.</td></tr>}
              {people.map(p => (
                <tr key={p.id}>
                  <td className="sticky"><button className="linkbtn" style={{ fontWeight: 500 }} onClick={() => openPerson(p.ref)}>{p.name}</button> <span className="muted small">{p.role}</span></td>
                  {p.hits.map((h, i) => <td key={events[i].key} className={`cell ${h ? 'p' : ''}`} title={h ? `Named on the slide: ${h}` : ''}>{h ? '✓' : ''}</td>)}
                  <td>{p.hits.filter(Boolean).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {events.some(e => e.unmatched.length) && (
        <details className="card">
          <summary style={{ cursor: 'pointer' }}><b>Names on the slides that couldn't be matched to one person</b></summary>
          {events.filter(e => e.unmatched.length).map(e => <div key={e.key} className="small" style={{ marginTop: 6 }}><b>{e.name}:</b> {e.unmatched.join(', ')}</div>)}
          <p className="small muted">Writing the full name (or a part only one person has) on the slide fixes this.</p>
        </details>
      )}
    </>
  )
}
