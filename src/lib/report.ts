import { fmt } from './dates'
import type { Project } from './events'
import type { Member } from './members'
import { roleCat } from './minutes'
import { GRL_LABEL, grlStats, isActive, OBS_LABEL, observerStats, termRange, type Ctx, type Flag } from './rules'
import { INTEREST_LABEL, STATUS_LABEL, type Signup } from './signups'

const SYMBOL: Record<string, string> = { present: 'P', absent_apologies: 'AWA', absent: 'A', not_expected: '' }

/** One workbook: sign-ups, meeting attendance (whole term), events and follow-ups. No phone numbers or emails. */
export async function downloadReport(d: { ctx: Ctx; members: Member[]; signups: Signup[]; events: Project[]; flags: Flag[] }) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const s = d.ctx.s
  const add = (name: string, rows: unknown[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[`Confidential: PLYN VM · ${s.termName} · as of ${fmt(d.ctx.today)}`], ...rows]), name)
  const nameOf = new Map(d.members.map(m => [m.id, m.full_name]))

  add('Sign-ups', [
    ['Name', 'Signed up', 'Interest', 'Progress', 'Contacted', 'Contacted by', 'Last contact', 'PA form submitted', 'PA approved', 'Volunteer brief', 'Conversion (sheet)', 'Follow-up needed', 'Sheet row'],
    ...d.signups.map(x => [
      x.name, x.signedUp, INTEREST_LABEL[x.interest], STATUS_LABEL[x.offRamp ?? x.stage], x.contact ? 'Yes' : 'No', x.contact?.by ?? '',
      x.contact?.on ?? '', x.paSubmitted ? 'Yes' : 'No', x.paApproved ? 'Yes' : 'No', x.briefingOn ? fmt(x.briefingOn).replace(/^1 /, '') : '',
      x.conversion, x.flag?.reason ?? '', x.latest.rowNumber,
    ]),
  ])

  const meetings = d.ctx.meetings
  add('Meeting attendance', [
    ['Name', 'Role', 'Still listed', ...meetings.map(m => m.date), 'Attended', 'Meetings held (while listed)', 'Rate', 'Misses left this term', 'Status'],
    ...[...d.members].sort((a, b) => a.full_name.localeCompare(b.full_name)).map(p => {
      const rows = (d.ctx.rowsByPerson.get(p.id) ?? []).filter(r => r.status !== 'not_expected')
      const cat = roleCat(p.role_title), active = isActive(p, d.ctx.today)
      const g = (cat === 'grl' || cat === 'kob') && active ? grlStats(p, termRange(s), d.ctx) : null
      // GRLs/KOBs: same numbers as their status (meetings as GRL/KOB only).
      const A = g ? g.A : rows.filter(r => r.status === 'present').length, H = g ? g.H : rows.length
      const status = g ? GRL_LABEL[g.status] : cat === 'observer' && active ? OBS_LABEL[observerStats(p, d.ctx).status] : ''
      return [p.full_name, p.role_title ?? '', active ? 'Yes' : 'No',
        ...meetings.map(m => SYMBOL[(d.ctx.rowsByPerson.get(p.id) ?? []).find(r => r.meeting_id === m.id)?.status ?? 'not_expected']),
        A, H, H ? `${Math.round((A / H) * 100)}%` : '', g && !g.closed ? Math.max(0, g.missesLeft) : '', status]
    }),
  ])

  const people = new Map<string, string>([...nameOf, ...d.signups.filter(x => !x.memberId).map(x => [`signup:${x.key}`, x.name] as [string, string])])
  const ids = [...people.keys()].filter(id => d.events.some(e => e.people.has(id))).sort((a, b) => people.get(a)!.localeCompare(people.get(b)!))
  add('Events', [
    ['Name', ...d.events.map(e => `${e.name}${e.date ? ` (${e.date})` : ''}`), 'Events in charge of'],
    ...ids.map(id => [people.get(id), ...d.events.map(e => (e.people.has(id) ? 'Yes' : '')), d.events.filter(e => e.people.has(id)).length]),
    [],
    ['Event', 'Also called', 'Date', 'In charge (from the slide)', 'Names not matched', 'Monthly decks'],
    ...d.events.map(e => [e.name, e.aka.join(', '), e.date ?? '', [...e.people.keys()].map(id => people.get(id) ?? id).join(', '), e.unmatched.join(', '), e.decks.join(', ')]),
  ])

  add('Follow-ups', [
    ['Name', 'Type', 'Details'],
    ...d.signups.filter(x => x.flag).map(x => [x.name, 'Sign-up', x.flag!.reason]),
    ...d.flags.map(f => [nameOf.get(f.personId) ?? f.personId, f.positive ? 'Ready for the next step' : 'Attendance concern', f.reason]),
  ])

  XLSX.writeFile(wb, `PLYN VM report ${d.ctx.today}.xlsx`)
}
