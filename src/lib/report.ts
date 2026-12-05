import { fmt } from './dates'
import type { EventDoc, Hit } from './events'
import type { Member } from './members'
import { roleCat } from './minutes'
import { GRL_LABEL, grlStats, OBS_LABEL, observerStats, termYears, type Ctx, type Flag } from './rules'
import { INTEREST_LABEL, STATUS_LABEL, type Signup } from './signups'

const SYMBOL: Record<string, string> = { present: 'P', absent_apologies: 'AWA', absent: 'A', not_expected: '' }

/** One workbook: sign-ups, meeting attendance (per term-year), event participation and follow-ups. No phone numbers or emails. */
export async function downloadReport(d: {
  ctx: Ctx; members: Member[]; signups: Signup[]; events: EventDoc[]; eventHits: Map<string, Map<string, Hit>>; flags: Flag[]
}) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const add = (name: string, rows: unknown[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Confidential: PLYN VM'], ...rows]), name)
  const nameOf = new Map(d.members.map(m => [m.id, m.full_name]))

  add('Sign-ups', [
    ['Name', 'Signed up', 'Interest', 'Status', 'Contacted', 'Contacted by', 'Last contact', 'PA form', 'PA approved', 'Volunteer brief', 'Conversion', 'Follow-up', 'Sheet row'],
    ...d.signups.map(s => [
      s.name, s.signedUp, INTEREST_LABEL[s.interest], STATUS_LABEL[s.offRamp ?? s.stage], s.contact ? 'Yes' : 'No', s.contact?.by ?? '',
      s.contact?.on ?? '', s.paSubmitted ? 'Yes' : 'No', s.paApproved ? 'Yes' : 'No', s.briefingOn ? fmt(s.briefingOn).replace(/^1 /, '') : '',
      s.conversion, s.flag?.reason ?? '', s.latest.rowNumber,
    ]),
  ])

  for (const ty of termYears(d.ctx.s).filter(t => t.start <= d.ctx.today)) {
    const meetings = d.ctx.meetings.filter(m => m.date >= ty.start && m.date <= ty.end)
    const people = d.members.filter(p => (d.ctx.rowsByPerson.get(p.id) ?? []).some(r => meetings.some(m => m.id === r.meeting_id)))
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
    add(`Attendance Year ${ty.index}`, [
      ['Name', 'Role', ...meetings.map(m => m.date), 'Attended', 'Expected', 'Rate', 'Misses left', 'Status'],
      ...people.map(p => {
        const rows = (d.ctx.rowsByPerson.get(p.id) ?? []).filter(r => meetings.some(m => m.id === r.meeting_id) && r.status !== 'not_expected')
        const A = rows.filter(r => r.status === 'present').length
        const cat = roleCat(p.role_title)
        const g = cat === 'grl' || cat === 'kob' ? grlStats(p, ty, d.ctx) : null
        const status = g ? GRL_LABEL[g.status] : cat === 'observer' ? OBS_LABEL[observerStats(p, d.ctx).status] : ''
        return [p.full_name, p.role_title ?? '',
          ...meetings.map(m => SYMBOL[(d.ctx.rowsByPerson.get(p.id) ?? []).find(r => r.meeting_id === m.id)?.status ?? 'not_expected']),
          A, rows.length, rows.length ? `${Math.round((A / rows.length) * 100)}%` : '', g && !g.closed ? g.missesLeft : '', status]
      }),
    ])
  }

  const everyone = new Map<string, string>([...nameOf, ...d.signups.filter(s => !s.memberId).map(s => [`signup:${s.key}`, s.name] as [string, string])])
  const ids = [...everyone.keys()].filter(id => d.events.some(e => d.eventHits.get(e.id)?.has(id)))
  add('Event participation', [
    ['Name', ...d.events.map(e => `${e.name}${e.date ? ` (${e.date})` : ''}`), 'Events', 'As IC/planning'],
    ...ids.sort((a, b) => everyone.get(a)!.localeCompare(everyone.get(b)!)).map(id => {
      const hits = d.events.map(e => d.eventHits.get(e.id)?.get(id))
      return [everyone.get(id), ...hits.map(h => (h ? (h.ic ? 'IC' : 'Yes') : '')), hits.filter(Boolean).length, hits.filter(h => h?.ic).length]
    }),
  ])

  add('Follow-ups', [
    ['Name', 'Type', 'Details'],
    ...d.signups.filter(s => s.flag).map(s => [s.name, 'Sign-up', s.flag!.reason]),
    ...d.flags.map(f => [nameOf.get(f.personId) ?? f.personId, 'Attendance', f.reason]),
  ])

  XLSX.writeFile(wb, `PLYN VM report ${d.ctx.today}.xlsx`)
}
