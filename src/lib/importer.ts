import { today as todayFn } from './dates'
import { audit, must, sb, type Data } from './db'
import { cellText, type FormRow } from './form'
import { canonicalTitle, extractText, isExpected, isGrlOrKob, parseMinutesText, type ParsedLine, type ParsedMinutes } from './minutes'
import { candidateNames, matchName, normalise, splitNick, tidyName, type Candidate, type Match } from './names'
import { isActive } from './rules'
import type { AppUser, Person, PersonLite, Stage } from './types'
import { STAGES } from './types'

// ══ Minutes ═══════════════════════════════════════════════════════
export type LineReview = { line: ParsedLine; personId: string | null; method: string; suggestions: string[]; skip: boolean }
export type FileReview = {
  key: string; parsed: ParsedMinutes; date: string; lines: LineReview[]
  dropAbsent: string[]; markLeft: string[]; error?: string
}
export type MinutesBatch = {
  files: FileReview[]
  newPeople: Record<string, { name: string; nick: string | null; role: string }>
  outsideTerm?: string[]   // file names skipped because their date isn't in the term
  alreadySaved?: number    // Drive sync: files skipped because that meeting date is saved
}

export const isTemp = (id: string | null) => !!id && id.startsWith('new:')

/** skipSaved: drop files whose meeting date is already saved (used by Google Drive sync). */
export async function readMinutes(files: File[], data: Data, skipSaved = false): Promise<MinutesBatch> {
  const saved = new Set(data.meetings.map(m => m.date))
  const { termStart, termEnd } = data.settings
  const reviews: FileReview[] = []
  const outsideTerm: string[] = []
  let alreadySaved = 0
  for (const f of files) {
    try {
      const parsed = parseMinutesText(await extractText(f), f.name)
      if (skipSaved && parsed.date && saved.has(parsed.date)) { alreadySaved++; continue }
      // Other terms' minutes (e.g. "[REF] 18th Meeting … 3rd Term") are reference only.
      if (parsed.date && (parsed.date < termStart || parsed.date > termEnd)) { outsideTerm.push(f.name); continue }
      reviews.push({ key: f.name, parsed, date: parsed.date ?? '', lines: [], dropAbsent: [], markLeft: [] })
    } catch (e: any) {
      reviews.push({ key: f.name, parsed: parseMinutesText('', f.name), date: '', lines: [], dropAbsent: [], markLeft: [], error: e.message })
    }
  }
  // Date order, so role changes and roster joins apply chronologically.
  reviews.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'))
  return { ...matchBatch(reviews, data), outsideTerm, alreadySaved }
}

/** Apply one decision to every line with this name, in every file. choice: person id, 'new' or 'skip'. */
export function resolveName(batch: MinutesBatch, key: string, choice: string): MinutesBatch {
  const newPeople = { ...batch.newPeople }
  const files = batch.files.map(f => ({
    ...f,
    lines: f.lines.map(l => {
      if (normalise(l.line.name) !== key) return l
      if (choice === 'skip') return { ...l, skip: true }
      if (choice === 'new') {
        const tid = 'new:' + key
        newPeople[tid] ??= { name: l.line.name, nick: l.line.nick, role: l.line.role }
        return { ...l, personId: tid, method: 'new', skip: false }
      }
      return { ...l, personId: choice, method: 'manual', skip: false }
    }),
  }))
  return { ...batch, files, newPeople }
}

export function matchBatch(files: FileReview[], data: Data): MinutesBatch {
  const cands: Candidate[] = data.people.map(p => ({ id: p.id, names: candidateNames(p as Person) }))
  const newPeople: MinutesBatch['newPeople'] = {}
  for (const f of files) {
    const used = new Set<string>()
    f.lines = f.parsed.lines.map(line => {
      const full = line.nick ? `${line.name} ${line.nick}` : line.name
      let m: Match = matchName(full, cands)
      if (!m.id && line.nick) {
        const m2 = matchName(line.name, cands)
        m = m2.id ? m2 : { ...m, suggestions: [...new Set([...m.suggestions, ...m2.suggestions])] }
      }
      if (m.id && used.has(m.id)) return { line, personId: null, method: 'conflict', suggestions: [m.id], skip: false }
      if (!m.id && !m.suggestions.length) {
        const tid = 'new:' + normalise(line.name)
        newPeople[tid] = { name: line.name, nick: line.nick, role: line.role }
        cands.push({ id: tid, names: [line.name, full] })
        m = { id: tid, method: 'exact', suggestions: [] }
      }
      if (m.id) used.add(m.id)
      return { line, personId: m.id, method: isTemp(m.id) ? 'new' : m.method, suggestions: m.suggestions, skip: false }
    })
  }
  return { files, newPeople }
}

/** Point every line that used `from` at `to` (so fixing a name once fixes it in every file). */
export function remap(batch: MinutesBatch, from: string, to: string | null): MinutesBatch {
  return {
    ...batch,
    files: batch.files.map(f => ({ ...f, lines: f.lines.map(l => (l.personId === from ? { ...l, personId: to, method: to ? 'manual' : 'none' } : l)) })),
  }
}

type Timeline = Map<string, { date: string; role: string | null }[]>

function timelines(batch: MinutesBatch, data: Data, beforeDate: string): Timeline {
  const dateOf = new Map(data.meetings.map(m => [m.id, m.date]))
  const t: Timeline = new Map()
  const add = (id: string, date: string, role: string | null) => {
    if (date >= beforeDate) return
    if (!t.has(id)) t.set(id, [])
    t.get(id)!.push({ date, role })
  }
  for (const a of data.attendance) {
    const d = dateOf.get(a.meeting_id)
    if (d && a.status !== 'absent' && a.status !== 'not_expected') add(a.person_id, d, a.role_title)
  }
  for (const f of batch.files) for (const l of f.lines) if (l.personId && !l.skip) add(l.personId, f.date, canonicalTitle(l.line.role))
  t.forEach(v => v.sort((a, b) => a.date.localeCompare(b.date)))
  return t
}

function firstAppearance(batch: MinutesBatch): Map<string, string> {
  const first = new Map<string, string>()
  for (const f of batch.files) {
    if (f.error || !f.date) continue
    for (const l of f.lines) if (l.personId && !l.skip && (!first.has(l.personId) || f.date < first.get(l.personId)!)) first.set(l.personId, f.date)
  }
  return first
}

/** Roster members expected at this meeting but in neither list → Absent. */
export function inferredAbsent(batch: MinutesBatch, fileIdx: number, data: Data): { personId: string; role: string }[] {
  const f = batch.files[fileIdx]
  if (!f.date) return []
  const inFile = new Set(f.lines.filter(l => l.personId && !l.skip).map(l => l.personId!))
  const tl = timelines(batch, data, f.date)
  const first = firstAppearance(batch)
  const people = new Map<string, PersonLite>(data.people.map(p => [p.id, p]))
  const ids = new Set([...people.keys(), ...Object.keys(batch.newPeople)])
  const leftInBatch = new Map<string, string>()
  batch.files.forEach(bf => bf.markLeft.forEach(id => { if (!leftInBatch.has(id) || bf.date < leftInBatch.get(id)!) leftInBatch.set(id, bf.date) }))
  const out: { personId: string; role: string }[] = []
  for (const id of ids) {
    if (inFile.has(id)) continue
    const p = people.get(id)
    const joinedCandidates = [p?.roster_joined_on, first.get(id)].filter(Boolean) as string[]
    const joined = joinedCandidates.sort()[0]
    if (!joined || joined > f.date) continue
    const left = [p?.roster_left_on, leftInBatch.get(id)].filter(Boolean).sort()[0] as string | undefined
    if (left && left < f.date) continue
    const hist = tl.get(id)
    const role = (hist?.length ? hist[hist.length - 1].role : null) ?? p?.role_title ?? batch.newPeople[id]?.role ?? null
    if (isExpected(role)) out.push({ personId: id, role: canonicalTitle(role)! })
  }
  return out
}

export function batchProblems(batch: MinutesBatch, data: Data): string[] {
  const out: string[] = []
  for (const f of batch.files) {
    if (f.error) { out.push(`${f.key}: ${f.error}`); continue }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) out.push(`${f.key}: meeting date missing`)
    const unresolved = f.lines.filter(l => !l.skip && !l.personId).length
    if (unresolved) out.push(`${f.key}: ${unresolved} name(s) need review`)
  }
  const dates = batch.files.filter(f => !f.error).map(f => f.date)
  if (new Set(dates).size !== dates.length) out.push('Two files have the same meeting date.')
  void data
  return out
}

export async function commitMinutes(batch: MinutesBatch, data: Data, me: AppUser) {
  const files = batch.files.filter(f => !f.error).sort((a, b) => a.date.localeCompare(b.date))
  const absentByFile = files.map(f => inferredAbsent(batch, batch.files.indexOf(f), data).filter(a => !f.dropAbsent.includes(a.personId)))
  const b = must(await sb.from('import_batch').insert({
    kind: 'minutes', created_by: me.email,
    summary: { files: files.map(f => ({ file: f.key, date: f.date })) },
  }).select().single())

  // 1. Create new people referenced by any line.
  const used = new Set(files.flatMap(f => f.lines.filter(l => !l.skip && isTemp(l.personId)).map(l => l.personId!)))
  const idMap = new Map<string, string>()
  const tempIds = [...used]
  if (tempIds.length) {
    const rows = tempIds.map(t => {
      const n = batch.newPeople[t]
      return { full_name: n.name, aliases: n.nick ? [`${n.name} ${n.nick}`, n.nick] : [], preferred_name: n.nick }
    })
    const created = must(await sb.from('person').insert(rows).select('id')) as { id: string }[]
    tempIds.forEach((t, i) => idMap.set(t, created[i].id))
  }
  const real = (id: string) => idMap.get(id) ?? id

  // 2. Meetings + attendance (same date → replace).
  for (const [i, f] of files.entries()) {
    must(await sb.from('meeting').delete().eq('date', f.date))
    const m = must(await sb.from('meeting').insert({ date: f.date, ordinal: f.parsed.ordinal, source_file: f.key, batch_id: b.id }).select('id').single())!
    const rows = [
      ...f.lines.filter(l => !l.skip && l.personId).map(l => ({
        meeting_id: m.id, person_id: real(l.personId!), raw_line: l.line.raw,
        status: l.line.section === 'present' ? 'present' : l.line.section === 'apologies' ? 'absent_apologies' : 'absent',
        role_title: canonicalTitle(l.line.role),
      })),
      ...absentByFile[i].map(a => ({ meeting_id: m.id, person_id: real(a.personId), status: 'absent', role_title: a.role, raw_line: null })),
    ]
    if (rows.length) must(await sb.from('attendance').insert(rows))
  }

  // 3. Learn aliases, latest role, roster join/leave dates.
  const people = new Map(data.people.map(p => [p.id, p as Person]))
  const latestDb = new Map<string, string>()
  const dateOf = new Map(data.meetings.map(m => [m.id, m.date]))
  for (const a of data.attendance) {
    const d = dateOf.get(a.meeting_id)!
    if (a.status !== 'absent' && d > (latestDb.get(a.person_id) ?? '')) latestDb.set(a.person_id, d)
  }
  const patches = new Map<string, any>()
  const patch = (id: string) => {
    if (!patches.has(id)) {
      const p = people.get(id)
      const n = batch.newPeople[[...idMap].find(([, v]) => v === id)?.[0] ?? '']
      patches.set(id, {
        id, full_name: p?.full_name ?? n?.name, aliases: [...(p?.aliases ?? (n?.nick ? [`${n.name} ${n.nick}`, n.nick] : []))],
        role_title: p?.role_title ?? null, roster_joined_on: p?.roster_joined_on ?? null,
        roster_left_on: p?.roster_left_on ?? null, left_reason: p?.left_reason ?? null,
      })
    }
    return patches.get(id)
  }
  for (const f of files) {
    for (const l of f.lines) {
      if (l.skip || !l.personId) continue
      const id = real(l.personId), q = patch(id)
      const full = l.line.nick ? `${l.line.name} ${l.line.nick}` : l.line.name
      for (const a of [full, l.line.nick]) {
        if (a && normalise(a) !== normalise(q.full_name) && !q.aliases.some((x: string) => normalise(x) === normalise(a))) q.aliases.push(a)
      }
      if (f.date >= (latestDb.get(id) ?? '')) { q.role_title = canonicalTitle(l.line.role); latestDb.set(id, f.date) }
      if (!q.roster_joined_on || f.date < q.roster_joined_on) q.roster_joined_on = f.date
    }
    for (const id of f.markLeft) {
      const q = patch(real(id))
      q.roster_left_on = f.date
      q.left_reason = q.left_reason ?? 'Marked as left during minutes upload'
    }
  }
  if (patches.size) must(await sb.from('person').upsert([...patches.values()]))
  await audit('import_minutes', { batch: b.id, files: files.length, newPeople: tempIds.length })
  return { files: files.length, newPeople: tempIds.length }
}

export async function undoBatch(batchId: string) {
  must(await sb.from('meeting').delete().eq('batch_id', batchId))
  must(await sb.from('import_batch').update({ undone_at: new Date().toISOString() }).eq('id', batchId))
  await audit('undo_import', { batch: batchId })
}

// ══ Form responses ════════════════════════════════════════════════
export type FormPlanRow = {
  row: FormRow
  target: string | null          // existing person id (auto-matched)
  how: string                    // 'phone' | 'email' | 'name' | 'duplicate' | 'new'
  duplicateOf: number | null     // index of an earlier row in this file (same phone/email)
  suggestions: string[]          // possible matches for the VM to confirm
  choice: string                 // 'new' or a suggested person id
  alreadyImported: boolean
}

export function planForm(rows: FormRow[], data: Data): FormPlanRow[] {
  const people = data.people as Person[]
  const cands: Candidate[] = people.map(p => ({ id: p.id, names: candidateNames(p) }))
  const seen = new Set(data.formResponses.map(r => `${r.person_id}|${(r.submitted_at ?? '').slice(0, 10)}`))
  const sorted = [...rows].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
  return sorted.map((row, i) => {
    let target: string | null = null, how = 'new', duplicateOf: number | null = null, suggestions: string[] = []
    const byPhone = row.phone && people.find(p => p.phone === row.phone)
    const byEmail = row.email && people.find(p => p.email?.toLowerCase() === row.email)
    if (byPhone) { target = byPhone.id; how = 'phone' }
    else if (byEmail) { target = byEmail.id; how = 'email' }
    else {
      const dup = sorted.slice(0, i).findIndex(r => (row.phone && r.phone === row.phone) || (row.email && r.email === row.email))
      if (dup >= 0) { duplicateOf = dup; how = 'duplicate' }
      else {
        const { name } = splitNick(row.name)
        const m = matchName(row.name, cands)
        const m2 = m.id ? m : matchName(name, cands)
        if (m2.id && (m2.method === 'exact' || m2.method === 'tokens')) { target = m2.id; how = 'name' }
        else suggestions = [...new Set([...(m2.id ? [m2.id] : []), ...m.suggestions, ...m2.suggestions])]
      }
    }
    return { row, target, how, duplicateOf, suggestions, choice: 'new', alreadyImported: !!target && seen.has(`${target}|${row.submittedAt}`) }
  })
}

const furthest = (a: Stage | null, b: Stage | null) => (!a ? b : !b ? a : STAGES.indexOf(b) > STAGES.indexOf(a) ? b : a)

function personFromRow(row: FormRow) {
  const { name, nick } = splitNick(row.name)
  return {
    full_name: name, preferred_name: nick, aliases: nick ? [row.name, nick] : [],
    phone: row.phone, email: row.email, age: row.age, gender: row.gender, occupation: row.occupation,
    languages: row.languages, interests: row.interests, motivation: row.motivation, experience: row.experience,
    heard_from: row.heard, commitment_pref: row.commitment, signed_up_on: row.submittedAt, pdpa_consent: row.pdpa,
    stage: row.stage as Stage | null, off_ramp: row.offRamp, briefing_attended_on: row.briefingOn,
    notes: row.notes.join('\n') || null,
  }
}

/** Fill blanks only: never overwrite edits made in the app. */
function fillBlanks(base: Record<string, any>, extra: Record<string, any>) {
  for (const [k, v] of Object.entries(extra)) {
    if (k === 'stage') base.stage = base.stage ? (base.off_ramp ? base.stage : furthest(base.stage, v)) : v
    else if (k === 'notes') base.notes = [base.notes, v].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('\n') || null
    else if (k === 'aliases') base.aliases = [...new Set([...(base.aliases ?? []), ...(v ?? [])])]
    else if (k === 'commitment_pref') base.commitment_pref = !base.commitment_pref || base.commitment_pref === 'unsure' ? v : base.commitment_pref
    else if (base[k] === null || base[k] === undefined || base[k] === '') base[k] = v
  }
  return base
}

export async function commitForm(plan: FormPlanRow[], data: Data, me: AppUser) {
  const people = new Map((data.people as Person[]).map(p => [p.id, p]))
  // Resolve each row to a key: existing person id, or 'new:<index of first row>'.
  const keyOf: string[] = []
  plan.forEach((p, i) => {
    keyOf[i] = p.target ?? (p.duplicateOf !== null ? keyOf[p.duplicateOf] : p.choice !== 'new' ? p.choice : `new:${i}`)
  })
  const merged = new Map<string, Record<string, any>>()
  plan.forEach((p, i) => {
    if (p.alreadyImported) return
    const k = keyOf[i], fromRow = personFromRow(p.row)
    if (!merged.has(k)) {
      const existing = people.get(k)
      merged.set(k, existing ? fillBlanks({ ...existing }, fromRow) : fromRow)
    } else {
      fillBlanks(merged.get(k)!, fromRow)
      merged.get(k)!.notes = [merged.get(k)!.notes, `Signed up again on ${p.row.submittedAt}.`].filter(Boolean).join('\n')
    }
  })

  const newKeys = [...merged.keys()].filter(k => k.startsWith('new:'))
  const idOf = new Map<string, string>()
  if (newKeys.length) {
    const created = must(await sb.from('person').insert(newKeys.map(k => merged.get(k)!)).select('id')) as { id: string }[]
    newKeys.forEach((k, i) => idOf.set(k, created[i].id))
  }
  const updates = [...merged.entries()].filter(([k]) => !k.startsWith('new:'))
  for (const [id, row] of updates) {
    const before = people.get(id)!
    const changed = Object.fromEntries(Object.entries(row).filter(([k, v]) => k !== 'id' && k !== 'created_at' && JSON.stringify(v) !== JSON.stringify((before as any)[k])))
    if (Object.keys(changed).length) must(await sb.from('person').update(changed).eq('id', id))
  }
  const pid = (i: number) => idOf.get(keyOf[i]) ?? keyOf[i]

  const fresh = plan.map((p, i) => ({ p, i })).filter(({ p }) => !p.alreadyImported)
  if (fresh.length) {
    must(await sb.from('form_response').upsert(
      fresh.map(({ p, i }) => ({ person_id: pid(i), submitted_at: p.row.submittedAt, raw: p.row.raw })),
      { onConflict: 'person_id,submitted_at', ignoreDuplicates: true },
    ))
    const contacts = fresh.filter(({ p }) => p.row.contact).map(({ p, i }) => ({
      person_id: pid(i), sender_name: p.row.contact!.by || null,
      at: (p.row.contact!.on ?? p.row.submittedAt) + 'T12:00:00+08:00',
      outcome: 'sent', note: `Imported from sheet: "${p.row.contact!.note}"${p.row.contact!.on ? '' : ' (date not recorded)'}`,
    }))
    if (contacts.length) must(await sb.from('contact_log').insert(contacts))
  }
  const summary = { rows: plan.length, created: newKeys.length, updated: updates.length, skipped: plan.filter(p => p.alreadyImported).length }
  must(await sb.from('import_batch').insert({ kind: 'form', created_by: me.email, summary }))
  await audit('import_form', summary)
  return summary
}

// ══ Masterlist (current members and roles) ════════════════════════
export type RosterRow = { name: string; nick: string | null; role: string; personId: string | null; method: string; suggestions: string[]; skip: boolean }
export type RosterPlan = {
  rows: RosterRow[]
  newPeople: Record<string, { name: string; nick: string | null }>
  notListed: string[]      // active GRLs/KOBs from the minutes who aren't in the masterlist (left?)
  formObservers: string[]  // the form says Observer, but they're in neither the masterlist nor the minutes
}

const NAME_HEADER = /^\s*(full\s*)?name\s*$/i

/** Finds the Name and Role columns. Without a header, assumes Name then Role. */
export function parseRosterTable(table: unknown[][]): { name: string; role: string }[] {
  const h = table.findIndex(r => r.some(c => NAME_HEADER.test(cellText(c))))
  const header = h >= 0 ? table[h].map(cellText) : []
  const nameCol = h >= 0 ? header.findIndex(c => NAME_HEADER.test(c)) : 0
  let roleCol = header.findIndex(c => /role|position|appointment|designation|status/i.test(c))
  if (roleCol < 0) roleCol = nameCol + 1
  return table.slice(h + 1)
    .map(r => ({ name: cellText(r[nameCol]).replace(/\s+/g, ' '), role: canonicalTitle(cellText(r[roleCol])) ?? '' }))
    .filter(r => r.name && r.role)
}

export function planRoster(rows: { name: string; role: string }[], data: Data, today = todayFn()): RosterPlan {
  const people = data.people as Person[]
  const cands: Candidate[] = people.map(p => ({ id: p.id, names: candidateNames(p) }))
  const newPeople: RosterPlan['newPeople'] = {}
  const used = new Set<string>()
  const out: RosterRow[] = rows.map(r => {
    const { name, nick } = splitNick(tidyName(r.name))
    const full = nick ? `${name} ${nick}` : name
    let m: Match = matchName(full, cands)
    if (!m.id && nick) { const m2 = matchName(name, cands); m = m2.id ? m2 : { ...m, suggestions: [...new Set([...m.suggestions, ...m2.suggestions])] } }
    if (m.id && used.has(m.id)) return { name, nick, role: r.role, personId: null, method: 'conflict', suggestions: [m.id], skip: false }
    if (!m.id && !m.suggestions.length) {
      const tid = 'new:' + normalise(name)
      newPeople[tid] = { name, nick }
      return { name, nick, role: r.role, personId: tid, method: 'new', suggestions: [], skip: false }
    }
    if (m.id) used.add(m.id)
    return { name, nick, role: r.role, personId: m.id, method: m.method, suggestions: m.suggestions, skip: false }
  })
  return { rows: out, newPeople, ...rosterGaps(out, data, today) }
}

export function rosterGaps(rows: RosterRow[], data: Data, today = todayFn()) {
  const listed = new Set(rows.filter(r => !r.skip && r.personId).map(r => r.personId!))
  const people = data.people as Person[]
  return {
    notListed: people.filter(p => isActive(p, today) && isGrlOrKob(p.role_title) && !listed.has(p.id)).map(p => p.id),
    formObservers: people.filter(p => p.stage === 'observer' && !p.role_title && !p.off_ramp && !listed.has(p.id)).map(p => p.id),
  }
}

/** Name → person decision applied to every row with that name. choice: person id, 'new' or 'skip'. */
export function resolveRosterRow(plan: RosterPlan, i: number, choice: string, data: Data): RosterPlan {
  const newPeople = { ...plan.newPeople }
  const rows = plan.rows.map((r, j) => {
    if (j !== i) return r
    if (choice === 'skip') return { ...r, skip: true }
    if (choice === 'new') {
      const tid = 'new:' + normalise(r.name)
      newPeople[tid] ??= { name: r.name, nick: r.nick }
      return { ...r, personId: tid, method: 'new', skip: false }
    }
    return { ...r, personId: choice, method: 'manual', skip: false }
  })
  return { ...plan, rows, newPeople, ...rosterGaps(rows, data) }
}

export async function commitRoster(plan: RosterPlan, data: Data, me: AppUser, opts: { markLeft: string[]; addObservers: string[] }) {
  const s = data.settings, today = todayFn()
  const people = new Map((data.people as Person[]).map(p => [p.id, p]))
  const rows = plan.rows.filter(r => !r.skip && r.personId)
  const joinedNow = new Map<string, string>() // person id → role, for people who start being expected now

  // 1. New people (on the roster from the term start).
  const temps = [...new Set(rows.filter(r => isTemp(r.personId)).map(r => r.personId!))]
  if (temps.length) {
    const created = must(await sb.from('person').insert(temps.map(t => {
      const n = plan.newPeople[t], row = rows.find(r => r.personId === t)!
      return { full_name: n.name, preferred_name: n.nick, aliases: n.nick ? [`${n.name} ${n.nick}`, n.nick] : [], role_title: row.role, roster_joined_on: s.termStart }
    })).select('id')) as { id: string }[]
    temps.forEach((t, i) => joinedNow.set(created[i].id, rows.find(r => r.personId === t)!.role))
  }

  // 2. Existing people: the masterlist sets the current role.
  let roleChanges = 0
  for (const r of rows.filter(x => !isTemp(x.personId))) {
    const p = people.get(r.personId!)!
    const patch: Partial<Person> = {}
    if (p.role_title !== r.role) { patch.role_title = r.role; roleChanges++ }
    if (!p.roster_joined_on) { patch.roster_joined_on = s.termStart; joinedNow.set(p.id, r.role) }
    if (r.nick && !p.aliases.some(a => normalise(a) === normalise(r.nick!))) patch.aliases = [...p.aliases, r.nick]
    if (Object.keys(patch).length) must(await sb.from('person').update(patch).eq('id', p.id))
  }

  // 3. Observers known only from the form.
  for (const id of opts.addObservers) {
    must(await sb.from('person').update({ role_title: 'Observer', roster_joined_on: people.get(id)?.roster_joined_on ?? today }).eq('id', id))
  }
  // 4. People no longer listed.
  for (const id of opts.markLeft) {
    must(await sb.from('person').update({ roster_left_on: today, left_reason: 'Not in the masterlist' }).eq('id', id))
  }

  // 5. Newly expected people missed every saved meeting since the term start: record those as Absent.
  const has = new Set(data.attendance.map(a => `${a.meeting_id}|${a.person_id}`))
  const absent = [...joinedNow].filter(([, role]) => isExpected(role)).flatMap(([pid, role]) =>
    data.meetings.filter(m => m.date >= s.termStart && !has.has(`${m.id}|${pid}`))
      .map(m => ({ meeting_id: m.id, person_id: pid, status: 'absent', role_title: role, raw_line: null })))
  if (absent.length) must(await sb.from('attendance').insert(absent))

  const summary = { listed: rows.length, created: temps.length, roleChanges, observersAdded: opts.addObservers.length, markedLeft: opts.markLeft.length }
  must(await sb.from('import_batch').insert({ kind: 'roster', created_by: me.email, summary }))
  await audit('import_roster', summary)
  return summary
}

