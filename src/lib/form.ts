import { iso, monthIndex } from './dates'
import { tidyName } from './names'
import type { Commitment, OffRamp, Stage } from './types'

// ── Column mapping (header text → field). Duplicate headers from form versions are coalesced. ──
const FIELDS: [string, RegExp][] = [
  ['timestamp', /^timestamp/i],
  ['name', /^name$/i],
  ['phone', /contact number|phone/i],
  ['email', /^e-?mail/i],
  ['languages', /language/i],
  ['occupation', /occupation/i],
  ['motivation', /motivat/i],
  ['commitment', /commitment/i],
  ['heard', /how did you (get to )?know/i],
  ['pdpa', /personal data protection/i],
  ['interests', /areas of interest/i],
  ['age', /^age\b/i],
  ['gender', /^gender/i],
  ['experience', /prior volunteering|leadership experience/i],
  ['paReceived', /PA VR Form Received/i],
  ['paPassed', /PA VR Form Passed/i],
  ['contactedBy', /^contacted by/i],
  ['contacted', /^contacted\s*\?/i],
  ['brief', /attended volunteer brief/i],
  ['conversion', /^conversion/i],
  ['remarks', /remark/i],
]

export type FormRow = {
  submittedAt: string            // ISO date
  name: string
  phone: string | null
  email: string | null
  age: number | null
  gender: string | null
  languages: string | null
  occupation: string | null
  motivation: string | null
  interests: string | null
  experience: string | null
  heard: string | null
  pdpa: boolean
  commitment: Commitment
  commitmentRaw: string
  // derived from VM's legacy tracking columns
  stage: Stage
  offRamp: OffRamp | null
  contact: { by: string; on: string | null; note: string } | null
  briefingOn: string | null
  paSubmitted: boolean
  paApproved: boolean
  notes: string[]
  needsReview: string[]
  raw: Record<string, string>
  rowNumber: number              // row in the sheet (1-based), for "Update in sheet" links
  cells: [string, string][]      // the sheet's own column headers and values (address left out)
}

export type FormParseResult = { rows: FormRow[]; skipped: number; unmappedHeaders: string[]; colOf: Record<string, number> }

export const cellText = (v: unknown): string => {
  if (v == null) return ''
  if (v instanceof Date) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate())
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return String(v).trim()
}

/** '2-Jan-2024', '10/30/2024 11:37:35' (US M/D/Y, as Google Forms exports), '2024-01-02'. */
export function parseTimestamp(s: string): string | null {
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3,})[- ](\d{4})/)
  if (m && monthIndex(m[2])) return iso(+m[3], monthIndex(m[2]), +m[1])
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2])
  return null
}

/** 'Alex (260125)' → 26 Jan 2025; 'Sam 23022026' → 23 Feb 2026; 'Sam (Add to Ad Hoc Tele)' → no date. */
export function parseContactedBy(s: string): { by: string; on: string | null; note: string } | null {
  const t = s.trim()
  if (!t) return null
  const by = t.split(/[\s(]/)[0]
  const d = t.match(/\b(\d{2})(\d{2})(\d{2}|\d{4})\b/)
  let on: string | null = null
  if (d) {
    const y = d[3].length === 2 ? 2000 + +d[3] : +d[3]
    if (+d[2] >= 1 && +d[2] <= 12 && +d[1] >= 1 && +d[1] <= 31) on = iso(y, +d[2], +d[1])
  }
  return { by, on, note: t }
}

export function parseCommitment(s: string): Commitment {
  const long = /long[- ]term/i.test(s), adhoc = /ad[- ]?hoc/i.test(s)
  return long && adhoc ? 'both' : long ? 'long_term' : adhoc ? 'adhoc' : 'unsure'
}

const truthy = (s: string) => /^(true|yes)\b/i.test(s.trim())

export function parseFormRows(table: unknown[][]): FormParseResult {
  const headerIdx = table.findIndex(r => r.some(c => /^timestamp/i.test(cellText(c))))
  if (headerIdx < 0) throw new Error('Could not find the "Timestamp" header row.')
  const headers = table[headerIdx].map(cellText)
  const colFields = headers.map(h => FIELDS.find(([, re]) => re.test(h))?.[0] ?? null)
  // Blank-header columns after the VM tracking columns are remarks.
  const firstVm = colFields.findIndex(f => f === 'paReceived')
  colFields.forEach((f, i) => { if (!f && !headers[i] && firstVm >= 0 && i > firstVm) colFields[i] = 'remarks' })
  const unmappedHeaders = headers.filter((h, i) => h && !colFields[i])

  const colOf: Record<string, number> = {}
  colFields.forEach((f, i) => { if (f && colOf[f] === undefined) colOf[f] = i })

  const rows: FormRow[] = []
  let skipped = 0
  for (const [k, r] of table.slice(headerIdx + 1).entries()) {
    const get: Record<string, string> = {}
    const remarks: string[] = []
    r.forEach((c, i) => {
      const f = colFields[i], v = cellText(c)
      if (!f || !v) return
      if (f === 'remarks') remarks.push(v)
      else if (!get[f]) get[f] = v // coalesce duplicate columns: first non-empty wins
    })
    const submittedAt = parseTimestamp(get.timestamp ?? '')
    // Skip section markers ("VOLUNTEER REFRESH…") and scratch rows without a real submission.
    if (!submittedAt || !get.name || !(get.email?.includes('@') || /agree/i.test(get.pdpa ?? ''))) { skipped++; continue }
    const cells = r.map((c, i) => [headers[i] || 'Remarks', cellText(c)] as [string, string])
      .filter(([h, v]) => v && !/address/i.test(h))
    rows.push({ ...cleanRow(get, remarks, submittedAt), rowNumber: headerIdx + k + 2, cells })
  }
  return { rows, skipped, unmappedHeaders, colOf }
}

function cleanRow(get: Record<string, string>, remarks: string[], submittedAt: string): Omit<FormRow, 'rowNumber' | 'cells'> {
  const notes: string[] = [], needsReview: string[] = []
  const allRemarks = remarks.join(' · ')
  const conversion = get.conversion ?? ''
  const contactedText = get.contacted ?? ''
  const contact = parseContactedBy(get.contactedBy ?? '') ?? (truthy(contactedText) ? { by: '', on: null, note: contactedText } : null)
  if (/same as above/i.test(contactedText)) notes.push('Contacted together with an earlier duplicate sign-up.')

  const paReceivedText = get.paReceived ?? ''
  const paSubmitted = truthy(paReceivedText)
  const paApproved = truthy(get.paPassed ?? '')
  const briefM = (get.brief ?? '').match(/yes(?:\s*\(([A-Za-z]+)\s+(\d{4})\))?/i)
  const briefingOn = briefM ? (briefM[1] && monthIndex(briefM[1]) ? iso(+briefM[2], monthIndex(briefM[1]), 1) : submittedAt) : null

  let stage: Stage = 'new'
  if (contact) stage = 'contacted'
  if (/\btele(gram)?\b|ad ?hoc (tele|group|gc)/i.test(get.contactedBy ?? '')) stage = 'in_telegram'
  if (paSubmitted) stage = 'pa_form_submitted'
  if (paApproved) stage = 'pa_approved'

  let offRamp: OffRamp | null = null
  const all = `${conversion} ${allRemarks} ${paReceivedText}`
  if (/serangoon yn|another yn|other yn|joining another yn/i.test(all)) offRamp = 'other_yn'
  else if (/dropping out/i.test(paReceivedText)) offRamp = 'dropped'
  else if (/^observer/i.test(conversion)) stage = 'observer'
  else if (/^member/i.test(conversion)) stage = 'grl'
  else if (/decided not to continue|not keen|not continuing|doesn't want/i.test(all)) offRamp = 'declined'
  else if (/no reply/i.test(all)) offRamp = 'no_reply'
  else if (conversion && !/attend|follow up/i.test(conversion)) needsReview.push(`Unmapped conversion value: "${conversion}"`)
  if (conversion && !['observer', 'grl'].includes(stage)) notes.push(`Conversion: ${conversion}`)
  if (allRemarks) notes.push(allRemarks)
  if (/>\s*35/.test(allRemarks)) notes.push('Check eligibility (over 35).')

  const commitmentRaw = get.commitment ?? ''
  const commitment = parseCommitment(commitmentRaw)
  if (commitment === 'unsure' && commitmentRaw) needsReview.push(`Commitment unclear: "${commitmentRaw.slice(0, 60)}"`)

  const age = parseInt(get.age ?? '', 10)
  return {
    submittedAt,
    name: tidyName(get.name),
    phone: normalisePhone(get.phone ?? ''),
    email: get.email?.includes('@') ? get.email.trim().toLowerCase() : null,
    age: Number.isFinite(age) ? age : null,
    gender: get.gender ?? null,
    languages: get.languages ?? null,
    occupation: get.occupation ?? null,
    motivation: get.motivation ?? null,
    interests: get.interests ?? null,
    experience: get.experience ?? null,
    heard: get.heard ?? null,
    pdpa: /agree/i.test(get.pdpa ?? ''),
    commitment, commitmentRaw, stage, offRamp, contact, briefingOn, paSubmitted, paApproved,
    notes, needsReview, raw: get,
  }
}

/** Singapore numbers → '+65XXXXXXXX'. Anything else is kept as typed (WhatsApp disabled later). */
export function normalisePhone(s: string): string | null {
  const d = s.replace(/[^\d+]/g, '')
  if (!d) return null
  if (/^[689]\d{7}$/.test(d)) return '+65' + d
  if (/^(\+?65)[689]\d{7}$/.test(d)) return '+65' + d.slice(-8)
  return s.trim()
}
