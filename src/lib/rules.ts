import { addDays, addMonths, daysBetween, firstThursday, monthsBetween, parts, today as todayFn, ym, fmt } from './dates'
import { isGrlOrKob, roleCat, type RoleCat } from './minutes'
import type { Settings } from './settings'
import type { Attendance, ContactLog, FlagState, Meeting, Person, PersonLite } from './types'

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

export const isNoMeetingMonth = (month: string, s: Settings) =>
  s.noMeetingMonths.includes(parts(month)[1]) || s.noMeetingSpecific.includes(ym(month))

/** Approximate meeting date in a month: the scheduled date if set, else the first Thursday. */
const approxMeeting = (month: string, s: Settings) =>
  s.nextMeeting && ym(s.nextMeeting) === ym(month) ? s.nextMeeting : firstThursday(...(parts(month).slice(0, 2) as [number, number]))

/**
 * Meetings still planned between lower and upper, from the current month on.
 * One a month, except no-meeting months and months whose minutes are already in.
 * The current month counts until its minutes are uploaded (or it's marked "No meeting").
 */
export function plannedMeetings(today: string, lower: string, upper: string, held: Set<string>, s: Settings): number {
  const from = today > lower ? today : lower
  if (from > upper) return 0
  return monthsBetween(from, upper).filter(m => {
    if (held.has(ym(m)) || isNoMeetingMonth(m, s)) return false
    const d = approxMeeting(m, s)
    return d >= lower && d <= upper
  }).length
}

// ── Context ───────────────────────────────────────────────────────
export type Row = Attendance & { date: string }
export type Ctx = {
  s: Settings
  today: string
  people: (Person | PersonLite)[]
  meetings: Meeting[]               // ascending by date
  rowsByPerson: Map<string, Row[]>  // ascending by date
  held: Set<string>                 // 'YYYY-MM' with a meeting
  contactsByPerson: Map<string, ContactLog[]> // newest first
  flagStates: FlagState[]
  lastImportOn: string
}

export function buildCtx(d: {
  settings: Settings; people: (Person | PersonLite)[]; meetings: (Meeting & { created_at?: string })[]
  attendance: Attendance[]; contacts?: ContactLog[]; flagStates?: FlagState[]
}, today = todayFn()): Ctx {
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
  const contactsByPerson = new Map<string, ContactLog[]>()
  for (const c of [...(d.contacts ?? [])].sort((a, b) => b.at.localeCompare(a.at))) {
    if (!contactsByPerson.has(c.person_id)) contactsByPerson.set(c.person_id, [])
    contactsByPerson.get(c.person_id)!.push(c)
  }
  const lastImportOn = d.meetings.reduce((mx, m) => ((m.created_at ?? '').slice(0, 10) > mx ? (m.created_at ?? '').slice(0, 10) : mx), '')
  return {
    s: d.settings, today, people: d.people, meetings, rowsByPerson,
    held: new Set(meetings.map(m => ym(m.date))), contactsByPerson, flagStates: d.flagStates ?? [], lastImportOn,
  }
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

export function grlStats(p: PersonLite, ty: TermYear, ctx: Ctx): GrlStats {
  const rows = (ctx.rowsByPerson.get(p.id) ?? []).filter(r =>
    r.date >= ty.start && r.date <= ty.end && r.status !== 'not_expected' && isGrlOrKob(r.role_title))
  const H = rows.length
  const A = rows.filter(r => r.status === 'present').length
  const closed = ctx.today > ty.end
  const stillExpected = isGrlOrKob(p.role_title) && isActive(p, ctx.today)
  const P = closed || !stillExpected ? H : H + plannedMeetings(ctx.today, ty.start, ty.end, ctx.held, ctx.s)
  const required = Math.ceil(ctx.s.threshold * P - 1e-9)
  const allowed = P - required
  const M = H - A
  const status: GrlStatus = P === 0 ? 'n/a' : closed ? (A >= required ? 'met' : 'not_met') : classifyGrl(M, allowed)
  return { H, A, M, P, required, allowed, missesLeft: allowed - M, closed, status }
}

// ── Observers ─────────────────────────────────────────────────────
export type ObsStatus = 'on_track' | 'behind' | 'cant_finish' | 'expired' | 'complete' | 'no_start'
export type ObsStats = {
  start: string | null; provisional: boolean; end: string | null; attended: number; needed: number
  left: number; beforeApproval: number; status: ObsStatus
}

export function observerStats(p: PersonLite | Person, ctx: Ctx): ObsStats {
  const rows = ctx.rowsByPerson.get(p.id) ?? []
  const approved = 'pa_approved_on' in p ? p.pa_approved_on : null
  const firstObs = rows.find(r => roleCat(r.role_title) === 'observer')?.date ?? null
  const start = approved ?? firstObs
  const required = ctx.s.observerRequired
  if (!start) return { start: null, provisional: false, end: null, attended: 0, needed: required, left: 0, beforeApproval: 0, status: 'no_start' }
  const override = 'observer_window_ends' in p ? p.observer_window_ends : null
  const end = override ?? addMonths(start, ctx.s.observerWindowMonths)
  const present = rows.filter(r => r.status === 'present' && roleCat(r.role_title) === 'observer')
  const attended = present.filter(r => r.date >= start && r.date <= end).length
  const beforeApproval = present.filter(r => r.date < start).length
  const needed = Math.max(0, required - attended)
  const left = plannedMeetings(ctx.today, start, end, ctx.held, ctx.s)
  const monthsIn = daysBetween(start, ctx.today) / 30.44
  const status: ObsStatus =
    attended >= required ? 'complete'
      : ctx.today > end ? 'expired'
        : left < needed ? 'cant_finish'
          : (monthsIn >= 3 && attended < 1) || (monthsIn >= 5 && attended < 2) ? 'behind'
            : 'on_track'
  return { start, provisional: !approved, end, attended, needed, left, beforeApproval, status }
}

// ── Flags ─────────────────────────────────────────────────────────
export type Severity = 'info' | 'warn' | 'critical'
export type Flag = {
  personId: string; code: string; severity: Severity; reason: string
  template: string | null; days: number; category: 'intake' | 'attendance'; positive?: boolean
}

const SEV_SCORE: Record<Severity, number> = { critical: 100, warn: 50, info: 10 }

export function computeFlags(ctx: Ctx): Flag[] {
  const out: Flag[] = []
  const ty = termYearOf(ctx.today, ctx.s)
  const lastMeetings = ctx.meetings.slice(-4).map(m => m.id)
  const push = (f: Omit<Flag, 'days'> & { days?: number }) => out.push({ days: 0, ...f })

  for (const p of ctx.people) {
    const rows = ctx.rowsByPerson.get(p.id) ?? []
    const cat: RoleCat = roleCat(p.role_title)
    const active = isActive(p, ctx.today)

    // Attendance flags (visible to viewers)
    if (active && (cat === 'grl' || cat === 'kob') && ty) {
      const g = grlStats(p, ty, ctx)
      const base = `${g.A}/${g.H} attended this year`
      if (g.status === 'not_met') push({ personId: p.id, code: 'GRL_NOT_MET', severity: 'critical', category: 'attendance', template: 'reengage', reason: `${base}. Can't reach ${Math.round(ctx.s.threshold * 100)}% this year (${g.M} missed, ${g.allowed} allowed).` })
      else if (g.status === 'at_limit') push({ personId: p.id, code: 'GRL_AT_LIMIT', severity: 'warn', category: 'attendance', template: 'grl_checkin', reason: `${base}. At limit: no more misses this year.` })
      else if (g.status === 'watch') push({ personId: p.id, code: 'GRL_WATCH', severity: 'info', category: 'attendance', template: 'grl_checkin', reason: `${base}. Needs a nudge: 1 miss left.` })

      const expectedRows = rows.filter(r => r.status !== 'not_expected' && isGrlOrKob(r.role_title))
      const yearRows = expectedRows.filter(r => r.date >= ty.start)
      const n = ctx.s.consecutiveMisses
      if (yearRows.length >= 2 && !yearRows.some(r => r.status === 'present'))
        push({ personId: p.id, code: 'NEVER_ATTENDED', severity: 'critical', category: 'attendance', template: 'reengage', reason: `Hasn't attended this year (0/${yearRows.length}).` })
      else if (expectedRows.length >= n && expectedRows.slice(-n).every(r => r.status !== 'present'))
        push({ personId: p.id, code: 'CONSECUTIVE_MISSES', severity: 'critical', category: 'attendance', template: 'reengage', reason: `Inactive: missed the last ${n} meetings in a row.` })
    }

    if (active && cat === 'observer') {
      const o = observerStats(p, ctx)
      const prov = o.provisional ? ' (provisional start)' : ''
      const win = o.end ? ` · window ends ${fmt(o.end)}${prov}` : ''
      if (o.status === 'complete' && !('coffee_chat_on' in p && p.coffee_chat_on))
        push({ personId: p.id, code: 'OBS_READY_COFFEE', severity: 'info', positive: true, category: 'attendance', template: 'coffee_chat', reason: `${o.attended}/${ctx.s.observerRequired} meetings ✓ Ready for coffee chat.` })
      else if (o.status === 'expired')
        push({ personId: p.id, code: 'OBS_WINDOW_EXPIRED', severity: 'critical', category: 'attendance', template: 'observer_nudge', reason: `Window ended (${o.attended}/${ctx.s.observerRequired})${win}.` })
      else if (o.status === 'cant_finish')
        push({ personId: p.id, code: 'OBS_CANT_FINISH', severity: 'critical', category: 'attendance', template: 'observer_nudge', reason: `Can't reach ${ctx.s.observerRequired} in time: ${o.attended} attended, ${o.left} meeting(s) left${win}. Discuss extending or moving back to AV.` })
      else if (o.status === 'behind')
        push({ personId: p.id, code: 'OBS_BEHIND', severity: 'warn', category: 'attendance', template: 'observer_nudge', reason: `Behind: ${o.attended}/${ctx.s.observerRequired}${win}.`, days: o.end ? Math.max(0, 60 - daysBetween(ctx.today, o.end)) : 0 })
    }

    if (active && cat === 'grm') {
      const recent = rows.filter(r => lastMeetings.includes(r.meeting_id) && r.status === 'present').length
      if (recent >= 2) push({ personId: p.id, code: 'GRM_ACTIVE', severity: 'info', positive: true, category: 'attendance', template: null, reason: `Present at ${recent} of the last 4 meetings. Consider inviting back as GRL.` })
    }

    // Intake flags (VM only: needs the full person row)
    if (!('stage' in p)) continue
    const contacts = ctx.contactsByPerson.get(p.id) ?? []
    const last = contacts[0]
    const lastOn = last ? last.at.slice(0, 10) : null
    const longTerm = p.commitment_pref === 'long_term' || p.commitment_pref === 'both'

    if (last?.next_follow_up_on && last.next_follow_up_on <= ctx.today)
      push({ personId: p.id, code: 'FOLLOW_UP_DUE', severity: 'warn', category: 'intake', template: null, days: daysBetween(last.next_follow_up_on, ctx.today), reason: `Follow-up due ${fmt(last.next_follow_up_on)} (set by ${last.sender_name || last.user_email || 'VM'}).` })

    const observerNow = cat === 'observer' && active
    if ((observerNow || ((p.stage === 'pa_approved' || p.stage === 'observer') && inIntakeWindow(p, ctx))) && !p.pa_approved_on && !p.off_ramp)
      push({ personId: p.id, code: 'PA_DATE_MISSING', severity: 'warn', category: 'intake', template: null, reason: 'Enter the PA approval date to start the Observer window.' })

    if (!p.stage || p.off_ramp || !inIntakeWindow(p, ctx) || cat === 'grl' || cat === 'kob' || cat === 'grm') continue
    const age = p.signed_up_on ? daysBetween(p.signed_up_on, ctx.today) : 0
    const wants = longTerm ? 'wants long-term' : p.commitment_pref === 'adhoc' ? 'ad-hoc' : 'commitment unclear'

    if (p.stage === 'new' && !contacts.length) {
      push({ personId: p.id, code: 'NEW_UNCONTACTED', severity: age > ctx.s.newSignupCriticalDays ? 'critical' : 'warn', category: 'intake', days: age, template: longTerm ? 'welcome_grl' : 'welcome_adhoc', reason: `New sign-up · ${wants} · signed up ${fmt(p.signed_up_on)} (${age} days), not contacted.` })
      continue
    }
    const beforePa = ['contacted', 'in_telegram', 'grl_interested'].includes(p.stage)
    const sinceContact = lastOn ? daysBetween(lastOn, ctx.today) : age
    if (longTerm && beforePa && sinceContact > ctx.s.grlFollowupDays) {
      push({ personId: p.id, code: 'GRL_INTEREST_UNACTIONED', severity: 'warn', category: 'intake', days: sinceContact - ctx.s.grlFollowupDays, template: 'grl_followup', reason: `Wants GRL role; no PA form yet. ${lastOn ? `Last contact ${fmt(lastOn)}.` : 'Contact date not recorded.'}` })
    } else if (p.briefing_attended_on && !p.pa_approved_on && p.stage !== 'pa_approved' && p.stage !== 'observer') {
      push({ personId: p.id, code: 'BRIEF_NO_PA', severity: 'warn', category: 'intake', template: null, reason: `Attended the volunteer brief (${fmt(p.briefing_attended_on).replace(/^1 /, '')}) but PA approval isn't recorded. Check with Michelle; if approved, enter the date.` })
    } else if (p.stage === 'pa_form_submitted') {
      const pending = daysBetween(p.pa_submitted_on ?? p.signed_up_on ?? ctx.today, ctx.today)
      if (pending > ctx.s.paPendingDays) push({ personId: p.id, code: 'PA_PENDING_LONG', severity: 'info', category: 'intake', template: null, reason: `PA form pending about ${pending} days. Check with Michelle.` })
    }
    if (p.pa_approved_on && !p.observers_brief_on && !rows.some(r => roleCat(r.role_title) === 'observer'))
      push({ personId: p.id, code: 'APPROVED_NO_BRIEF', severity: 'warn', category: 'intake', template: 'observer_invite', reason: `PA approved ${fmt(p.pa_approved_on)}. Invite to the next Observers Brief${ctx.s.nextBrief ? ` (${fmt(ctx.s.nextBrief, true)})` : ''}.` })
    if (last?.outcome === 'no_reply' && lastOn && daysBetween(lastOn, ctx.today) >= 14 && contacts.length < 3)
      push({ personId: p.id, code: 'NO_REPLY_RETRY', severity: 'info', category: 'intake', template: 'no_reply_nudge', reason: `No reply to ${contacts.length} message(s). Try once more.` })
  }
  return out
}

const inIntakeWindow = (p: Person, ctx: Ctx) => !!p.signed_up_on && p.signed_up_on >= ctx.s.intakeFlagsFrom

export function priority(f: Flag, p: PersonLite | Person, ctx: Ctx): number {
  let score = SEV_SCORE[f.severity] + Math.min(f.days, 60)
  if ('commitment_pref' in p && (p.commitment_pref === 'long_term' || p.commitment_pref === 'both')) score += 20
  if (roleCat(p.role_title) === 'observer') score += 15
  const last = ctx.contactsByPerson.get(p.id)?.[0]
  if (last && daysBetween(last.at.slice(0, 10), ctx.today) < 7) score -= 30
  return score
}

/** Snoozed until a date, or resolved until the next minutes upload. */
export function flagHidden(f: Flag, ctx: Ctx): 'snoozed' | 'resolved' | null {
  const st = ctx.flagStates.find(s => s.person_id === f.personId && s.code === f.code)
  if (!st) return null
  if (st.snoozed_until && st.snoozed_until > ctx.today) return 'snoozed'
  if (st.resolved_on && st.resolved_on >= ctx.lastImportOn) return 'resolved'
  return null
}

/** "Upload minutes for 3 Dec" if a planned meeting is 7+ days past with no minutes. */
export function uploadReminder(ctx: Ctx): { month: string; date: string } | null {
  for (const m of [addMonths(ctx.today.slice(0, 8) + '01', -1), ctx.today.slice(0, 8) + '01']) {
    if (ctx.held.has(ym(m)) || isNoMeetingMonth(m, ctx.s) || !termYearOf(m.slice(0, 8) + '15', ctx.s)) continue
    const d = approxMeeting(m, ctx.s)
    if (addDays(d, 7) <= ctx.today) return { month: ym(m), date: d }
  }
  return null
}

// ── Labels ────────────────────────────────────────────────────────
export const GRL_LABEL: Record<GrlStatus, [string, string]> = {
  on_track: ['🟢', 'On track'], watch: ['🟡', 'Needs a nudge'], at_limit: ['🟠', 'At limit'],
  not_met: ['🔴', 'Below 50%'], met: ['✅', 'Met'], 'n/a': ['·', 'No meetings yet'],
}
export const OBS_LABEL: Record<ObsStatus, [string, string]> = {
  on_track: ['🟢', 'On track'], behind: ['🟠', 'Behind'], cant_finish: ['🔴', "Can't finish"],
  expired: ['🔴', 'Window ended'], complete: ['✨', 'Complete'], no_start: ['⚪', 'No start date'],
}
export const SEV_ICON: Record<Severity, string> = { critical: '🔴', warn: '🟠', info: '🟡' }
