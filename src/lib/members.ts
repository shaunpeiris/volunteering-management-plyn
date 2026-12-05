// People and attendance come straight from the names in the minutes. No manual matching.
import { fmt } from './dates'
import { canonicalTitle, type ParsedLine } from './minutes'
import { candidateNames, fuzzyTokens, matchName, tokens } from './names'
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
 * Same person = same words (any order, any spacing): "Goh Kai Wen" = "Kai Wen Goh", "MsTeo Yixin" = "Teo Yixin".
 * A person is expected from the first meeting they're listed in. Not listed = absent, until they've been missing
 * from `leaveAfter` minutes in a row: then they count as no longer listed (and get flagged to check if they've left).
 */
export function buildRoster(input: ParsedMeeting[], leaveAfter = 3) {
  const meetings = [...input].sort((a, b) => a.date.localeCompare(b.date))
  const bySorted = new Map<string, Member>(), bySquash = new Map<string, Member>()
  const listings = new Map<string, Map<string, { status: AttStatus; role: string; raw: string }>>()
  const warnings: string[] = []

  const label = (st: AttStatus | ParsedLine['section']) => (st === 'present' ? 'Present' : st === 'absent' ? 'Absent' : 'Apologies')
  for (const m of meetings) {
    for (const w of m.warnings) warnings.push(`${fmt(m.date)} minutes: ${w}`)
    for (const l of m.lines) {
      const t = tokens(l.name)
      if (!t.length) continue
      const sorted = [...t].sort().join(' '), squash = t.join('')
      let p = bySorted.get(sorted) ?? bySquash.get(squash)
      // One word spelled slightly differently between minutes ("Fernandes" / "Fernandez") = same person.
      if (!p) {
        p = [...new Set(bySorted.values())].find(x => fuzzyTokens(t, tokens(x.full_name)))
        if (p) warnings.push(`"${l.name}" and "${p.full_name}" are counted as the same person (the spelling differs between minutes).`)
      }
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
        // Present wins; otherwise keep the first listing.
        const keepPrev = prev.status === 'present' || l.section !== 'present'
        warnings.push(`"${l.name}" is listed twice in the ${fmt(m.date)} minutes (${label(prev.status)} and ${label(l.section)}). Counted as ${keepPrev ? label(prev.status) : 'Present'}; check the minutes.`)
        if (keepPrev) continue
      }
      mine.set(m.date, { status: STATUS[l.section], role: canonicalTitle(l.role) ?? l.role, raw: l.raw })
    }
  }

  const people = [...new Set(bySorted.values())]
  const meetingRows: Meeting[] = meetings.map(m => ({ id: m.date, date: m.date, ordinal: m.ordinal, source_file: m.file }))
  const attendance: Attendance[] = []
  for (const p of people) {
    const mine = listings.get(p.id)!
    const dates = [...mine.keys()].sort()
    const first = dates[0], last = dates[dates.length - 1]
    p.roster_joined_on = first
    p.role_title = mine.get(last)!.role
    const after = meetings.filter(m => m.date > last)
    const left = after.length >= leaveAfter
    p.roster_left_on = left ? after[0].date : null
    let role = mine.get(first)!.role
    for (const m of meetings) {
      if (m.date < first || (left && m.date > last)) continue
      const l = mine.get(m.date)
      if (l) role = l.role
      attendance.push({ meeting_id: m.date, person_id: p.id, status: l ? l.status : 'absent', role_title: role, raw_line: l?.raw ?? null })
    }
  }
  return { people, meetings: meetingRows, attendance, warnings }
}

/**
 * Link a sign-up to someone in the minutes: same words (any order, spacing), name plus nickname
 * ("Koh Mei Ling, Amanda"), a near-identical word ("Fernandes"/"Fernandez"), or most of the name when only
 * one person fits ("Arjun Nair" = "Arjun Nair Menon"). Similar-name links are labelled so a wrong one is easy to spot.
 */
export function linkToMember(name: string, members: Member[]): { id: string; similar: boolean } | null {
  const m = matchName(name, members.map(p => ({ id: p.id, names: [...candidateNames(p), ...(p.nick ? [`${p.full_name} ${p.nick}`] : [])] })))
  return m.id ? { id: m.id, similar: m.method === 'partial' || m.method === 'fuzzy' } : null
}
