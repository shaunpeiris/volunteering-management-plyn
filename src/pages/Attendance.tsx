import { useState } from 'react'
import { useApp } from '../App'
import { fmt, monthsBetween } from '../lib/dates'
import { audit, must, saveSettings, sb } from '../lib/db'
import { isExpected, roleCat } from '../lib/minutes'
import { GRL_LABEL, grlStats, isActive, OBS_LABEL, observerStats, termYearOf, termYears } from '../lib/rules'
import type { AttStatus, PersonLite } from '../lib/types'

const SYMBOL: Record<AttStatus, [string, string, string]> = {
  present: ['●', 'p', 'P'], absent_apologies: ['◐', 'awa', 'AWA'], absent: ['○', 'a', 'A'], not_expected: ['·', 'ne', '·'],
}
const CYCLE: (AttStatus | null)[] = [null, 'present', 'absent_apologies', 'absent', 'not_expected']
const GROUPS: [string, string][] = [['kob', 'KOBs'], ['grl', 'Members (GRL)'], ['observer', 'Observers'], ['grm', 'Grassroots Members'], ['unknown', 'Left / other']]

export default function Attendance() {
  const { ctx, isVm, run, openProfile } = useApp()
  const years = termYears(ctx.s)
  const current = termYearOf(ctx.today, ctx.s) ?? years[years.length - 1]
  const [period, setPeriod] = useState<string>(String(current?.index ?? 'all'))
  const ty = period === 'all' ? null : years.find(y => String(y.index) === period)!
  const meetings = ctx.meetings.filter(m => !ty || (m.date >= ty.start && m.date <= ty.end))

  const people = ctx.people.filter(p => {
    const rows = ctx.rowsByPerson.get(p.id) ?? []
    return rows.some(r => meetings.some(m => m.id === r.meeting_id)) || (isActive(p, ctx.today) && isExpected(p.role_title))
  })
  const group = (p: PersonLite) => (p.roster_left_on && p.roster_left_on <= ctx.today ? 'unknown' : roleCat(p.role_title))
  const cell = (pid: string, mid: string) => ctx.rowsByPerson.get(pid)?.find(r => r.meeting_id === mid)

  const summary = (p: PersonLite) => {
    const rows = (ctx.rowsByPerson.get(p.id) ?? []).filter(r => meetings.some(m => m.id === r.meeting_id) && r.status !== 'not_expected')
    const A = rows.filter(r => r.status === 'present').length, H = rows.length
    const cat = roleCat(p.role_title)
    let left = '', status = ''
    if (ty && (cat === 'grl' || cat === 'kob')) {
      const g = grlStats(p, ty, ctx)
      left = g.closed ? '—' : String(g.missesLeft)
      status = GRL_LABEL[g.status].join(' ')
    } else if (cat === 'observer') {
      const o = observerStats(p, ctx)
      left = `${o.needed} to go`
      status = OBS_LABEL[o.status].join(' ')
    }
    return { A, H, rate: H ? Math.round((A / H) * 100) + '%' : '—', left, status }
  }

  const toggle = (p: PersonLite, mid: string) => {
    const cur = cell(p.id, mid)
    const next = CYCLE[(CYCLE.indexOf(cur?.status ?? null) + 1) % CYCLE.length]
    run(async () => {
      if (!next) must(await sb.from('attendance').delete().match({ meeting_id: mid, person_id: p.id }))
      else must(await sb.from('attendance').upsert({ meeting_id: mid, person_id: p.id, status: next, role_title: cur?.role_title ?? p.role_title }))
      await audit('correct_attendance', { person: p.id, meeting: mid, from: cur?.status ?? null, to: next })
    })
  }

  const exportXlsx = async () => {
    const XLSX = await import('xlsx')
    const head = ['Name', 'Role', ...meetings.map(m => m.date), 'A/H', 'Rate', 'Misses left', 'Status']
    const body = people.map(p => {
      const s = summary(p)
      return [p.full_name, p.role_title ?? '', ...meetings.map(m => { const c = cell(p.id, m.id); return c ? SYMBOL[c.status][2] : '' }), `${s.A}/${s.H}`, s.rate, s.left, s.status.replace(/^\S+ /, '')]
    })
    const ws = XLSX.utils.aoa_to_sheet([['Confidential: PLYN VM'], head, ...body])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance')
    XLSX.writeFile(wb, `PLYN attendance ${ty ? `Year ${ty.index}` : 'whole term'}.xlsx`)
    audit('export_attendance', { period })
  }

  // Thin divider before a meeting when one or more months were skipped.
  const gapBefore = (i: number) => i > 0 && meetings[i].date.slice(0, 7) > nextMonth(meetings[i - 1].date)
  const skipped = ctx.meetings.length ? ctx.meetings.length : 0

  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Attendance</h1>
        <div className="row">
          <div className="seg" role="group" aria-label="Period">
            {years.map(y => <button key={y.index} className={period === String(y.index) ? 'on' : ''} onClick={() => setPeriod(String(y.index))}>Year {y.index}</button>)}
            <button className={period === 'all' ? 'on' : ''} onClick={() => setPeriod('all')}>Whole term</button>
          </div>
          <button className="btn" onClick={exportXlsx} disabled={!meetings.length}>Export xlsx</button>
        </div>
      </div>
      {ty && <MonthStrip ty={ty} />}
      <p className="small muted">● present · ◐ absent with apologies · ○ absent · · not expected. <b>◐ and ○ both count as absent.</b> Months with no meeting don't count.{isVm && ' Tap a cell to correct it (logged).'}</p>
      {!meetings.length ? (
        <div className="card muted">{skipped ? 'No meetings in this period.' : <>Upload your first minutes to build the register. <a href="#/upload">Upload</a></>}</div>
      ) : (
        <div className="card flush scroll">
          <table className="heat">
            <thead>
              <tr>
                <th className="sticky">Name</th>
                {meetings.map((m, i) => <th key={m.id} style={gapBefore(i) ? { borderLeft: '2px solid var(--border)' } : undefined} title={fmt(m.date, true)}>{fmt(m.date).replace(/ \d{4}$/, '')}</th>)}
                <th>A/H</th><th>Rate</th><th>Misses left</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {GROUPS.map(([g, label]) => {
                const members = people.filter(p => group(p) === g).sort((a, b) => a.full_name.localeCompare(b.full_name))
                if (!members.length) return null
                return [
                  <tr key={g} className="group"><td className="sticky">{label}</td><td colSpan={meetings.length + 4} /></tr>,
                  ...members.map(p => {
                    const s = summary(p)
                    return (
                      <tr key={p.id}>
                        <td className="sticky" title={p.role_title ?? ''}>
                          {isVm ? <button className="linkbtn" style={{ fontWeight: 500 }} onClick={() => openProfile(p.id)}>{p.full_name}</button> : p.full_name}
                        </td>
                        {meetings.map((m, i) => {
                          const c = cell(p.id, m.id)
                          const [sym, cls] = c ? SYMBOL[c.status] : ['', '']
                          return (
                            <td key={m.id} className="cell" style={gapBefore(i) ? { borderLeft: '2px solid var(--border)' } : undefined}>
                              <button className={cls} disabled={!isVm} onClick={() => toggle(p, m.id)}
                                aria-label={`${p.full_name} ${fmt(m.date)}: ${c ? c.status.replace('_', ' ') : 'no record'}`}>{sym}</button>
                            </td>
                          )
                        })}
                        <td>{s.A}/{s.H}</td><td>{s.rate}</td><td>{s.left}</td><td>{s.status}</td>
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

const nextMonth = (d: string) => {
  const [y, m] = d.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/** One chip per month of the term-year. Tap to mark or unmark "No meeting" (e.g. not enough members). */
function MonthStrip({ ty }: { ty: { start: string; end: string } }) {
  const { ctx, isVm, run } = useApp()
  const months = monthsBetween(ty.start, ty.end).filter(m => { const mid = m.slice(0, 8) + '15'; return mid >= ty.start && mid <= ty.end })
  const toggle = (ymKey: string, on: boolean) => run(() => saveSettings({
    ...ctx.s,
    noMeetingSpecific: on ? [...new Set([...ctx.s.noMeetingSpecific, ymKey])] : ctx.s.noMeetingSpecific.filter(x => x !== ymKey),
  }), on ? 'Marked as no meeting' : 'Unmarked')
  return (
    <div className="card">
      <div className="spread"><h3 style={{ margin: 0 }}>Meetings by month</h3>{isVm && <span className="small muted">Tap a month to mark "No meeting"</span>}</div>
      <div className="row" style={{ marginTop: 10, gap: 6 }}>
        {months.map(m => {
          const key = m.slice(0, 7)
          const label = new Date(m + 'T00:00:00').toLocaleDateString('en-SG', { month: 'short' })
          const held = ctx.meetings.find(x => x.date.startsWith(key))
          const yearly = ctx.s.noMeetingMonths.includes(Number(key.slice(5)))
          const marked = ctx.s.noMeetingSpecific.includes(key)
          const past = key < ctx.today.slice(0, 7)
          const [cls, text, title] = held ? ['green', `✓ ${label} ${Number(held.date.slice(8))}`, `Held ${fmt(held.date, true)}`]
            : yearly ? ['', `${label} · none`, 'No meeting every year (change in Settings)']
              : marked ? ['', `${label} · no meeting`, 'Marked as no meeting: doesn\'t count. Tap to undo.']
                : past ? ['amber', `${label} · no minutes?`, 'No minutes uploaded. Upload them, or tap to mark no meeting.']
                  : ['blue', `${label} · planned`, 'Expected meeting (counts in the projection). Tap if there won\'t be one.']
          const canToggle = isVm && !held && !yearly
          return canToggle
            ? <button key={key} className={`badge ${cls}`} title={title} style={{ border: 0, cursor: 'pointer', padding: '6px 10px', fontSize: 13 }} onClick={() => toggle(key, !marked)}>{text}</button>
            : <span key={key} className={`badge ${cls}`} title={title} style={{ padding: '6px 10px', fontSize: 13 }}>{text}</span>
        })}
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Months with no meeting don't count toward anyone's 50%. Projected meetings this year use the "planned" months.</p>
    </div>
  )
}
