import { addDays, addMonths, daysBetween, firstThursday, fmt, monthsBetween, parts, today as todayFn, ym } from './dates'
import { isGrlOrKob, roleCat, type RoleCat } from './minutes'
import type { Settings } from './settings'
import type { Attendance, Meeting, PersonLite } from './types'

// ── Term years ────────────────────────────────────────────────────
export type TermYear = { index: number; start: string; end: string }

export function termYears(s: Settings): TermYear[] {
  const out: TermYear[] = []
  for (let start = s.termStart, i = 1; start < s.termEnd; i++) {
    const next = addMonths(start, 12)
    out.push({ index: i, start, end: next >= s.termEnd ? s.termEnd : addDays(next, -1) })
    start = next
  }
  return out
}
export const termYearOf = (d: string, s: Settings) => termYears(s).find(t => d >= t.start && d <= t.end) ?? null
/** The whole term (both years): attendance criteria are counted over this. */
export const termRange = (s: Settings) => ({ start: s.termStart, end: s.termEnd })
export type Range = { start: string; end: string }
/** Month buckets of a term-year (a month belongs to the year containing its 15th). */
export const termYearMonths = (ty: TermYear) =>
  monthsBetween(ty.start, ty.end).filter(m => { const mid = m.slice(0, 8) + '15'; return mid >= ty.start && mid <= ty.end })

/** Planned "no meeting": every August (default) or a month you marked, unless you said a meeting was held. */
export const isNoMeetingMonth = (month: string, s: Settings) =>
  s.noMeetingSpecific.includes(ym(month)) || (s.noMeetingMonths.includes(parts(month)[1]) && !s.meetingExpected.includes(ym(month)))

export type MonthState = 'held' | 'none' | 'none_auto' | 'pending' | 'planned'
/**
 * held: minutes found · none: no meeting (yours or yearly) · none_auto: no minutes by the 7th of the next month
 * pending: past month, minutes may still come (or you marked "minutes missing") · planned: upcoming.
 */
export function monthState(month: string, held: Set<string>, s: Settings, today: string): MonthState {
  const key = ym(month)
  if (held.has(key)) return 'held'
  if (isNoMeetingMonth(month, s)) return 'none'
  if (s.meetingExpected.includes(key)) return 'pending'
  if (today > addDays(addMonths(key + '-01', 1), 6)) return 'none_auto' // after the 7th of next month
  if (key < ym(today)) return 'pending'
  return key === ym(today) && today > approxMeeting(month, s) ? 'pending' : 'planned'
}

/** Approximate meeting date in a month: the scheduled date if set, else the first Thursday. */
const approxMeeting = (month: string, s: Settings) =>
  s.nextMeeting && ym(s.nextMeeting) === ym(month) ? s.nextMeeting : firstThursday(...(parts(month).slice(0, 2) as [number, number]))

/**
 * Meetings still expected between lower and upper: one a month from the current month on (minus no-meeting
 * months), plus past months still waiting for minutes (before the 7th of the next month, or marked by you).
 */
export function plannedMeetings(today: string, lower: string, upper: string, held: Set<string>, s: Settings): number {
  if (lower > upper) return 0
  return monthsBetween(lower, upper).filter(m => {
    const d = approxMeeting(m, s)
    if (d < lower || d > upper) return false
    if (ym(m) >= ym(today)) return !held.has(ym(m)) && !isNoMeetingMonth(m, s)
    return monthState(m, held, s, today) === 'pending'
  }).length
}

// ── Context ───────────────────────────────────────────────────────
export type Row = Attendance & { date: string }
export type Ctx = {
  s: Settings
  today: string
  people: PersonLite[]
  meetings: Meeting[]               // ascending by date
  rowsByPerson: Map<string, Row[]>  // ascending by date
  held: Set<string>                 // 'YYYY-MM' with a meeting
}

export function buildCtx(d: { settings: Settings; people: PersonLite[]; meetings: Meeting[]; attendance: Attendance[] }, today = todayFn()): Ctx {
  const meetings = [...d.meetings].sort((a, b) => a.date.localeCompare(b.date))
  const dateOf = new Map(meetings.map(m => [m.id, m.date]))
  const rowsByPerson = new Map<string, Row[]>()
  for (const a of d.attendance) {
    const date = dateOf.get(a.meeting_id)
    if (!date) continue
    if (!rowsByPerson.has(a.person_id)) rowsByPerson.set(a.person_id, [])
    rowsByPerson.get(a.person_id)!.push({ ...a, date })
  }
  rowsByPerson.forEach(r => r.sort((a, b) => a.date.localeCompare(b.date)))
  return { s: d.settings, today, people: d.people, meetings, rowsByPerson, held: new Set(meetings.map(m => ym(m.date))) }
}

export const isActive = (p: PersonLite, on: string) =>
  !!p.roster_joined_on && p.roster_joined_on <= on && (!p.roster_left_on || p.roster_left_on > on)

// ── GRL / KOB ─────────────────────────────────────────────────────
export type GrlStatus = 'on_track' | 'watch' | 'at_limit' | 'not_met' | 'met' | 'n/a'
export type GrlStats = { H: number; A: number; M: number; P: number; required: number; allowed: number; missesLeft: number; closed: boolean; status: GrlStatus }

export function classifyGrl(M: number, allowed: number): GrlStatus {
  if (M > allowed) return 'not_met'
  if (M === allowed) return 'at_limit'
  if (M === allowed - 1) return 'watch'
  return 'on_track'
}

/** Attendance over a period (normally the whole term). P = meetings held + meetings still expected. */
export function grlStats(p: PersonLite, ty: Range, ctx: Ctx): GrlStats {
  // Every meeting from their first listing as GRL/KOB counts, even if one listing (e.g. apologies) shows another role.
  const all = (ctx.rowsByPerson.get(p.id) ?? []).filter(r => r.date >= ty.start && r.date <= ty.end && r.status !== 'not_expected')
  const firstGrl = all.find(r => isGrlOrKob(r.role_title))?.date
  const rows = firstGrl ? all.filter(r => r.date >= firstGrl) : []
  const H = rows.length
  const A = rows.filter(r => r.status === 'present').length
  const closed = ctx.today > ty.end
  const stillExpected = isGrlOrKob(p.role_title) && isActive(p, ctx.today)
  // Still-expected meetings count from when this person started as GRL/KOB, not from the term start.
  const from = rows[0]?.date ?? p.roster_joined_on ?? ty.start
  const P = closed || !stillExpected ? H : H + plannedMeetings(ctx.today, from > ty.start ? from : ty.start, ty.end, ctx.held, ctx.s)
  const required = Math.ceil(ctx.s.threshold * P - 1e-9)
  const allowed = P - required
  const M = H - A
  const status: GrlStatus = P === 0 ? 'n/a' : closed ? (A >= required ? 'met' : 'not_met') : classifyGrl(M, allowed)
  return { H, A, M, P, required, allowed, missesLeft: allowed - M, closed, status }
}

// ── Observers ─────────────────────────────────────────────────────
// The sheet has no PA approval date, so the window starts at the first meeting they're listed as Observer.
export type ObsStatus = 'on_track' | 'behind' | 'cant_finish' | 'expired' | 'complete' | 'no_start'
export type ObsStats = { start: string | null; end: string | null; attended: number; needed: number; left: number; status: ObsStatus }

export function observerStats(p: PersonLite, ctx: Ctx): ObsStats {
  const rows = ctx.rowsByPerson.get(p.id) ?? []
  const start = rows.find(r => roleCat(r.role_title) === 'observer')?.date ?? null
  const required = ctx.s.observerRequired
  if (!start) return { start: null, end: null, attended: 0, needed: required, left: 0, status: 'no_start' }
  const end = addMonths(start, ctx.s.observerWindowMonths)
  const attended = rows.filter(r => r.status === 'present' && roleCat(r.role_title) === 'observer' && r.date >= start && r.date <= end).length
  const needed = Math.max(0, required - attended)
  const left = plannedMeetings(ctx.today, start, end, ctx.held, ctx.s)
  const monthsIn = daysBetween(start, ctx.today) / 30.44
  const status: ObsStatus =
    attended >= required ? 'complete'
      : ctx.today > end ? 'expired'
        : left < needed ? 'cant_finish'
          : (monthsIn >= 3 && attended < 1) || (monthsIn >= 5 && attended < 2) ? 'behind'
            : 'on_track'
  return { start, end, attended, needed, left, status }
}

// ── Attendance flags ──────────────────────────────────────────────
export type Severity = 'info' | 'warn' | 'critical'
export type Flag = { personId: string; code: string; severity: Severity; reason: string; template: string | null; positive?: boolean }
export const LOW_ATTENDANCE = ['GRL_WATCH', 'GRL_AT_LIMIT', 'GRL_NOT_MET', 'CONSECUTIVE_MISSES', 'NEVER_ATTENDED', 'NOT_LISTED', 'OBS_BEHIND', 'OBS_CANT_FINISH', 'OBS_WINDOW_EXPIRED']
const SEV_ORDER: Record<Severity, number> = { critical: 0, warn: 1, info: 2 }

export function computeFlags(ctx: Ctx): Flag[] {
  const out: Flag[] = []
  const term = termRange(ctx.s)
  const lastMeetings = ctx.meetings.slice(-4).map(m => m.id)
  for (const p of ctx.people) {
    const rows = ctx.rowsByPerson.get(p.id) ?? []
    const cat: RoleCat = roleCat(p.role_title)
    const push = (f: Omit<Flag, 'personId'>) => out.push({ personId: p.id, ...f })
    if (!isActive(p, ctx.today)) {
      // Dropped out of the minutes recently: ask whether they've left, rather than silently hiding them.
      const recent = ctx.meetings.slice(-(ctx.s.consecutiveMisses + 3)).map(m => m.date)
      if (p.roster_left_on && recent.includes(p.roster_left_on) && ['grl', 'kob', 'observer'].includes(cat))
        push({ code: 'NOT_LISTED', severity: 'warn', template: 'reengage', reason: `Not in the last ${ctx.s.consecutiveMisses}+ minutes at all (last listed ${fmt(rows.at(-1)?.date)}). Check whether they've left.` })
      continue
    }

    if (cat === 'grl' || cat === 'kob') {
      const g = grlStats(p, term, ctx)
      const base = `Attended ${g.A} of ${g.H} meetings this term`
      const pct = Math.round(ctx.s.threshold * 100)
      if (g.status === 'not_met') push({ code: 'GRL_NOT_MET', severity: 'critical', template: 'reengage', reason: `${base}. Can't reach ${pct}% this term any more (${g.M} missed, ${g.allowed} allowed of ~${g.P}).` })
      else if (g.status === 'at_limit') push({ code: 'GRL_AT_LIMIT', severity: 'warn', template: 'grl_checkin', reason: `${base}. At the limit: missing one more means below ${pct}%.` })
      else if (g.status === 'watch') push({ code: 'GRL_WATCH', severity: 'info', template: 'grl_checkin', reason: `${base}. Only 1 more miss allowed this term.` })

      const expected = rows.filter(r => r.status !== 'not_expected' && isGrlOrKob(r.role_title) && r.date >= term.start)
      const n = ctx.s.consecutiveMisses
      if (expected.length >= 2 && !expected.some(r => r.status === 'present'))
        push({ code: 'NEVER_ATTENDED', severity: 'critical', template: 'reengage', reason: `Hasn't attended any meeting this term (0 of ${expected.length}).` })
      else if (expected.length >= n && expected.slice(-n).every(r => r.status !== 'present'))
        push({ code: 'CONSECUTIVE_MISSES', severity: 'critical', template: 'reengage', reason: `Missed the last ${n} meetings in a row.` })
    }

    if (cat === 'observer') {
      const o = observerStats(p, ctx)
      const win = o.end ? ` Window ends ${fmt(o.end)}.` : ''
      if (o.status === 'complete') push({ code: 'OBS_READY_COFFEE', severity: 'info', positive: true, template: 'coffee_chat', reason: `Completed the ${ctx.s.observerRequired} Observer meetings (attended ${o.attended}). Next step: a coffee chat with the VM team/KOBs before becoming a GRL.` })
      else if (o.status === 'expired') push({ code: 'OBS_WINDOW_EXPIRED', severity: 'critical', template: 'observer_nudge', reason: `Observer window ended with ${o.attended}/${ctx.s.observerRequired} meetings.` })
      else if (o.status === 'cant_finish') push({ code: 'OBS_CANT_FINISH', severity: 'critical', template: 'observer_nudge', reason: `Can't reach ${ctx.s.observerRequired} in time: ${o.attended} attended, ${o.left} meeting(s) left.${win}` })
      else if (o.status === 'behind') push({ code: 'OBS_BEHIND', severity: 'warn', template: 'observer_nudge', reason: `Behind: ${o.attended}/${ctx.s.observerRequired} Observer meetings.${win}` })
    }

    if (cat === 'grm') {
      const recent = rows.filter(r => lastMeetings.includes(r.meeting_id) && r.status === 'present').length
      if (recent >= 2) push({ code: 'GRM_ACTIVE', severity: 'info', positive: true, template: null, reason: `Grassroots Member who came to ${recent} of the last 4 meetings. Consider inviting them back as a GRL.` })
    }
  }
  // One flag per person (the most serious), so counts are people, not flags. Concerns come before good news.
  const seen = new Set<string>()
  return out.sort((a, b) => Number(!!a.positive) - Number(!!b.positive) || SEV_ORDER[a.severity] - SEV_ORDER[b.severity])
    .filter(f => !seen.has(f.personId) && !!seen.add(f.personId))
}

// ── Labels ────────────────────────────────────────────────────────
export const GRL_LABEL: Record<GrlStatus, string> = {
  on_track: 'On track', watch: 'Needs a nudge', at_limit: 'At the limit', not_met: 'Below the minimum', met: 'Met', 'n/a': 'No meetings yet',
}
/** "2 of 3 Observer meetings", or "3 of 3 Observer meetings (attended 4)" — never "4 of 3". */
export const observerProgress = (attended: number, required: number) =>
  `${Math.min(attended, required)} of ${required} Observer meetings${attended > required ? ` (attended ${attended})` : ''}`
export const OBS_LABEL: Record<ObsStatus, string> = {
  on_track: 'On track', behind: 'Behind', cant_finish: "Can't finish", expired: 'Window ended', complete: 'Complete', no_start: 'Not started',
}
