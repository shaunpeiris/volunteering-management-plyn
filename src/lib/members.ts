// People and attendance come straight from the names in the minutes. No manual matching.
import { fmt } from './dates'
import { canonicalTitle, type ParsedLine } from './minutes'
import { candidateNames, matchName, tokens } from './names'
import type { Attendance, AttStatus, Meeting, PersonLite } from './types'

export type ParsedMeeting = {
  fileId: string
  file: string
  date: string
  ordinal: number | null
  lines: ParsedLine[]
  staff: string[]
  warnings: string[]
}
export type Member = PersonLite & { nick: string | null; spellings: string[] }

const STATUS: Record<ParsedLine['section'], AttStatus> = { present: 'present', apologies: 'absent_apologies', absent: 'absent' }

/**
 * Same person = same words (any order, any spacing): "Ho Bing Xuan" = "Bing Xuan Ho", "MsTan Anqi" = "Tan Anqi".
 * A person is expected from the first to the last meeting they're listed in; not listed in between counts as absent.
 */
export function buildRoster(input: ParsedMeeting[]) {
  const meetings = [...input].sort((a, b) => a.date.localeCompare(b.date))
  const bySorted = new Map<string, Member>(), bySquash = new Map<string, Member>()
  const listings = new Map<string, Map<string, { status: AttStatus; role: string; raw: string }>>()
  const warnings: string[] = []

  for (const m of meetings) {
    for (const l of m.lines) {
      const t = tokens(l.name)
      if (!t.length) continue
      const sorted = [...t].sort().join(' '), squash = t.join('')
      let p = bySorted.get(sorted) ?? bySquash.get(squash)
      if (!p) {
        p = { id: sorted, full_name: l.name, nick: l.nick, spellings: [], role_title: null, roster_joined_on: null, roster_left_on: null }
        listings.set(p.id, new Map())
      }
      bySorted.set(sorted, p); bySquash.set(squash, p)
      if (!p.spellings.includes(l.name)) p.spellings.push(l.name)
      p.full_name = l.name // latest spelling
      p.nick = l.nick ?? p.nick
      const mine = listings.get(p.id)!
      const prev = mine.get(m.date)
      if (prev) {
        warnings.push(`"${l.name}" is listed twice in the ${fmt(m.date)} minutes (${prev.status === 'present' ? 'Present' : 'Apologies'} and ${l.section === 'present' ? 'Present' : 'Apologies'}). Counted as ${prev.status === 'present' || l.section === 'present' ? 'Present' : 'Apologies'}; check the minutes.`)
        if (prev.status === 'present') continue
      }
      mine.set(m.date, { status: STATUS[l.section], role: canonicalTitle(l.role) ?? l.role, raw: l.raw })
    }
  }

  const people = [...new Set(bySorted.values())]
  const meetingRows: Meeting[] = meetings.map(m => ({ id: m.date, date: m.date, ordinal: m.ordinal, source_file: m.file }))
  const attendance: Attendance[] = []
  const latest = meetings.at(-1)?.date
  for (const p of people) {
    const mine = listings.get(p.id)!
    const dates = [...mine.keys()].sort()
    const first = dates[0], last = dates[dates.length - 1]
    p.roster_joined_on = first
    p.role_title = mine.get(last)!.role
    // Not listed after their last appearance: treat as having left from the next meeting.
    p.roster_left_on = last === latest ? null : meetings.find(m => m.date > last)?.date ?? null
    let role = mine.get(first)!.role
    for (const m of meetings) {
      if (m.date < first || m.date > last) continue
      const l = mine.get(m.date)
      if (l) role = l.role
      attendance.push({ meeting_id: m.date, person_id: p.id, status: l ? l.status : 'absent', role_title: role, raw_line: l?.raw ?? null })
    }
  }
  return { people, meetings: meetingRows, attendance, warnings }
}

/** Link a sign-up name to someone in the minutes, if most of the name matches one person. */
export function linkToMember(name: string, members: Member[]): string | null {
  const m = matchName(name, members.map(p => ({ id: p.id, names: [...candidateNames(p), ...(p.nick ? [`${p.full_name} ${p.nick}`] : [])] })))
  return m.id
}
