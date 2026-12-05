// Sign-ups straight from the response sheet. The sheet stays the source of truth; update it there.
import { daysBetween, fmt } from './dates'
import type { FormRow } from './form'
import { linkToMember, type Member } from './members'
import { roleCat } from './minutes'
import { normalise } from './names'
import type { Settings } from './settings'
import type { Commitment, OffRamp, Stage } from './types'
import { STAGES } from './types'

export type SignupFlag = { code: string; severity: 'critical' | 'warn' | 'info'; reason: string; template: string | null }
export type Signup = {
  key: string
  name: string
  phone: string | null
  rows: FormRow[]              // oldest first; more than one = signed up more than once
  latest: FormRow
  signedUp: string             // most recent sign-up date
  interest: Commitment
  stage: Stage
  offRamp: OffRamp | null
  contact: { by: string; on: string | null } | null
  briefingOn: string | null
  paSubmitted: boolean
  paApproved: boolean
  conversion: string
  memberId: string | null      // the same person in the minutes, if found
  similarLink: boolean         // linked by a similar (not identical) name
  flag: SignupFlag | null
}

const furthest = (a: Stage, b: Stage) => (STAGES.indexOf(b) > STAGES.indexOf(a) ? b : a)

export function buildSignups(rows: FormRow[], s: Settings, today: string, members: Member[]): Signup[] {
  const groups = new Map<string, FormRow[]>()
  const keyOf = new Map<string, string>()
  for (const r of [...rows].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))) {
    // Same phone or email = same person signing up again.
    const ids = [r.phone && `p:${r.phone}`, r.email && `e:${r.email}`].filter(Boolean) as string[]
    const key = ids.map(i => keyOf.get(i)).find(Boolean) ?? ids[0] ?? `n:${normalise(r.name)}`
    ids.forEach(i => keyOf.set(i, key))
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  return [...groups].map(([key, rs]) => {
    const latest = rs[rs.length - 1]
    // Signing up again this term starts afresh: an old "No reply" or contact from 2024 doesn't carry over.
    const rel = latest.submittedAt >= s.intakeFlagsFrom ? rs.filter(r => r.submittedAt >= s.intakeFlagsFrom) : rs
    const newest = [...rel].reverse()
    const contactRow = newest.find(r => r.contact?.on) ?? newest.find(r => r.contact)
    const link = linkToMember(latest.name, members)
    const sign: Signup = {
      key, name: latest.name, phone: latest.phone ?? rs.find(r => r.phone)?.phone ?? null, rows: rs, latest,
      signedUp: latest.submittedAt,
      interest: newest.map(r => r.commitment).find(c => c !== 'unsure') ?? 'unsure',
      stage: rel.reduce<Stage>((st, r) => furthest(st, r.stage), 'new'),
      offRamp: newest.find(r => r.offRamp)?.offRamp ?? null,
      contact: contactRow?.contact ? { by: contactRow.contact.by, on: contactRow.contact.on } : null,
      briefingOn: rel.find(r => r.briefingOn)?.briefingOn ?? null,
      paSubmitted: rel.some(r => r.paSubmitted),
      paApproved: rel.some(r => r.paApproved),
      conversion: newest.find(r => r.raw.conversion)?.raw.conversion ?? '',
      memberId: link?.id ?? null,
      similarLink: !!link?.similar,
      flag: null,
    }
    sign.flag = signupFlag(sign, s, today, members)
    return sign
  }).sort((a, b) => b.signedUp.localeCompare(a.signedUp))
}

export const wantsGrl = (c: Commitment) => c === 'long_term' || c === 'both'

function signupFlag(p: Signup, s: Settings, today: string, members: Member[]): SignupFlag | null {
  // Uses the latest sign-up, so someone signing up again this term is followed up.
  if (p.signedUp < s.intakeFlagsFrom || p.offRamp || ['observer', 'coffee_chat_done', 'grl'].includes(p.stage)) return null
  const member = p.memberId ? members.find(m => m.id === p.memberId) : null
  if (member && ['grl', 'kob', 'grm', 'observer'].includes(roleCat(member.role_title))) return null
  const age = daysBetween(p.signedUp, today)
  const want = wantsGrl(p.interest) ? 'wants to be a GRL' : p.interest === 'adhoc' ? 'ad-hoc' : 'commitment unclear'
  if (!p.contact) return {
    code: 'NEW_UNCONTACTED', severity: age > s.newSignupCriticalDays ? 'critical' : 'warn',
    template: wantsGrl(p.interest) ? 'welcome_grl' : 'welcome_adhoc', reason: `Not contacted yet (${want}, ${age} days since sign-up).`,
  }
  const sinceContact = daysBetween(p.contact.on ?? p.signedUp, today)
  if (wantsGrl(p.interest) && !p.paSubmitted && !p.paApproved && sinceContact > s.grlFollowupDays) return {
    code: 'GRL_INTEREST_UNACTIONED', severity: 'warn', template: 'grl_followup',
    reason: `Wants to be a GRL; no PA form yet. ${p.contact.on ? `Last contact ${fmt(p.contact.on)}.` : 'Contact date not recorded.'}`,
  }
  if (p.briefingOn && !p.paApproved) return {
    code: 'BRIEF_NO_PA', severity: 'warn', template: null,
    reason: `Attended the volunteer brief (${fmt(p.briefingOn).replace(/^1 /, '')}) but PA approval isn't marked. Check with the PA staff, then update the sheet.`,
  }
  if (p.paSubmitted && !p.paApproved && age > s.paPendingDays) return {
    code: 'PA_PENDING_LONG', severity: 'info', template: null, reason: `PA form submitted, not approved ${age} days after signing up. Check with the PA staff.`,
  }
  return null
}

/** Column letter for a 0-based index: 0 → A, 26 → AA. */
export function colLetter(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** Link that opens the response sheet at this person's row (on the given column). */
export function sheetCellLink(sheetUrl: string, row: number, col: number | undefined): string | null {
  const id = sheetUrl.match(/\/d\/([-\w]{20,})/)?.[1]
  if (!id) return null
  const gid = sheetUrl.match(/gid=(\d+)/)?.[1]
  return `https://docs.google.com/spreadsheets/d/${id}/edit#${gid ? `gid=${gid}&` : ''}range=${colLetter(col ?? 0)}${row}`
}

/** Where they are in the journey, from the sheet's tracking columns. */
export const STATUS_LABEL: Record<string, string> = {
  new: 'New sign-up',
  contacted: 'Contacted',
  in_telegram: 'Added to the ad-hoc Telegram group',
  grl_interested: 'Interested in GRL',
  pa_form_submitted: 'PA form submitted, awaiting approval',
  pa_approved: 'PA approved',
  observer: 'Observer',
  coffee_chat_done: 'Coffee chat done',
  grl: 'Member (GRL)',
  declined: 'Decided not to continue', no_reply: 'No reply', not_eligible: 'Not eligible', dropped: 'Dropped out',
  other_yn: 'With another Youth Network', moved_to_grm: 'Moved to GRM',
}
export const INTEREST_LABEL: Record<Commitment, string> = { both: 'Wants GRL + ad-hoc', long_term: 'Wants GRL', adhoc: 'Ad-hoc only', unsure: 'Unsure' }
