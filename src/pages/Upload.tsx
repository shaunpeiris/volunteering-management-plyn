import { useEffect, useState, type DragEvent } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { saveSettings, type Data } from '../lib/db'
import { parseFormRows, type FormParseResult } from '../lib/form'
import { downloadFile, driveFileName, fetchSheet, googleToken, listMinutes, loadGoogle } from '../lib/google'
import {
  commitForm, commitMinutes, commitRoster, inferredAbsent, isTemp, parseRosterTable, planForm, planRoster, readMinutes,
  remap, resolveName, resolveRosterRow, undoBatch, type FormPlanRow, type MinutesBatch, type RosterPlan,
} from '../lib/importer'
import { canonicalTitle, roleCat } from '../lib/minutes'
import { normalise } from '../lib/names'
import type { Person } from '../lib/types'
import { personLabel } from '../ui'

type Tab = 'form' | 'roster' | 'minutes' | 'history'
type Source = 'form' | 'roster' | 'minutes'
type Pending = { form: File | null; roster: File | null; minutes: File[] | null }
type Report = (source: Source, msg: string) => void
const SOURCE_LABEL: Record<Source, string> = { form: 'Volunteer responses', roster: 'Masterlist', minutes: 'Meeting minutes' }

export default function Upload() {
  const { ctx, data, toast, isAdmin } = useApp()
  const [tab, setTab] = useState<Tab>('form')
  const [pending, setPending] = useState<Pending>({ form: null, roster: null, minutes: null })
  const [status, setStatus] = useState<Record<Source, string> | null>(null)
  const [syncing, setSyncing] = useState('')
  const g = ctx.s.google
  const ready = !!g.clientId && !!(g.sheetUrl || g.masterlistUrl || g.folderUrl)
  const report: Report = (source, msg) => setStatus(s => (s ? { ...s, [source]: msg } : s))

  const sync = async () => {
    setSyncing('Connecting to Google…')
    const st: Record<Source, string> = { form: 'Not set up in Settings', roster: 'Not set up in Settings', minutes: 'Not set up in Settings' }
    const next: Pending = { form: null, roster: null, minutes: null }
    try {
      const token = await googleToken(g.clientId)
      const grab = async (source: 'form' | 'roster', url: string) => {
        if (!url) return
        setSyncing(`Downloading ${SOURCE_LABEL[source].toLowerCase()}…`)
        try { next[source] = await fetchSheet(url, token); st[source] = 'Downloaded. Checking…' } catch (e: any) { st[source] = '⚠️ ' + e.message }
      }
      await grab('form', g.sheetUrl)
      await grab('roster', g.masterlistUrl)
      if (g.folderUrl) {
        try {
          setSyncing('Checking the minutes folder…')
          const saved = new Set(data.meetings.map(m => m.source_file))
          const all = await listMinutes(g.folderUrl, token)
          const todo = all.filter(f => !saved.has(driveFileName(f)) && !g.ignored.includes(driveFileName(f)))
          const files: File[] = []
          for (const [i, f] of todo.entries()) {
            setSyncing(`Downloading minutes ${i + 1} of ${todo.length}…`)
            files.push(await downloadFile(f, token))
          }
          next.minutes = files.length ? files : null
          st.minutes = files.length ? `${files.length} new file(s) downloaded. Checking…` : `Up to date (${all.length} file(s) in the folder, all saved or skipped)`
        } catch (e: any) { st.minutes = '⚠️ ' + e.message }
      }
      setPending(next)
      setStatus(st)
      setTab(next.form ? 'form' : next.roster ? 'roster' : next.minutes ? 'minutes' : tab)
    } catch (e: any) { toast('⚠️ ' + e.message) }
    setSyncing('')
  }

  useEffect(() => { if (ready) loadGoogle().catch(() => undefined) }, [ready])
  // Home's "Sync from Google" button links here with ?sync.
  useEffect(() => {
    if (ready && location.hash.includes('sync')) { history.replaceState(null, '', '#/upload'); sync() }
  }, []) // eslint-disable-line

  const taken = (k: Source) => () => setPending(p => ({ ...p, [k]: null }))
  const tabBtn = (k: Tab, label: string) => (
    <button className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}{k !== 'history' && pending[k as Source] ? ' •' : ''}</button>
  )
  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Upload</h1>
        {ready
          ? <button className="btn primary" disabled={!!syncing} onClick={sync}>{syncing || 'Sync from Google'}</button>
          : <a className="small" href="#/settings">{isAdmin ? 'Connect Google Drive in Settings to sync automatically →' : ''}</a>}
      </div>
      {status && (
        <div className="card flush list">
          {(['form', 'roster', 'minutes'] as Source[]).map(k => (
            <button key={k} className="item" style={{ width: '100%', background: 'none', border: 0, borderBottom: '1px solid var(--border)', textAlign: 'left', cursor: 'pointer' }} onClick={() => setTab(k)}>
              <span className="icon" aria-hidden>{status[k].startsWith('⚠️') ? '⚠️' : /up to date|imported|saved/i.test(status[k]) ? '✅' : '📥'}</span>
              <span className="grow"><b>{SOURCE_LABEL[k]}</b><div className="small muted">{status[k].replace(/^⚠️ /, '')}</div></span>
            </button>
          ))}
        </div>
      )}
      <p className="small muted">Import in this order so names line up: volunteer responses → masterlist → meeting minutes.</p>
      <div className="tabs" role="tablist">
        {tabBtn('form', 'Volunteer responses')}
        {tabBtn('roster', 'Masterlist')}
        {tabBtn('minutes', 'Meeting minutes')}
        {tabBtn('history', 'History')}
      </div>
      {tab === 'form' && <FormImport incoming={pending.form} onTaken={taken('form')} report={report} />}
      {tab === 'roster' && <Roster incoming={pending.roster} onTaken={taken('roster')} report={report} />}
      {tab === 'minutes' && <Minutes incoming={pending.minutes} onTaken={taken('minutes')} report={report} />}
      {tab === 'history' && <History />}
    </>
  )
}

type IncomingProps<T> = { incoming: T | null; onTaken: () => void; report: Report }

function Drop({ accept, multiple, onFiles, label }: { accept: string; multiple?: boolean; onFiles: (f: File[]) => void; label: string }) {
  const [over, setOver] = useState(false)
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]) }
  return (
    <label className={`drop ${over ? 'over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <input type="file" accept={accept} multiple={multiple} onChange={e => e.target.files && onFiles([...e.target.files])} />
      <b>{label}</b>
      <div className="small muted">Tap to choose, or drag files here. Files are read on your device and never uploaded.</div>
    </label>
  )
}

/** Pick a person, create a new one, or skip. Labels include role / sign-up month to tell similar names apart. */
function PersonPicker({ value, onChange, allowNew = true }: { value: string | null; onChange: (choice: string) => void; allowNew?: boolean }) {
  const { data } = useApp()
  const people = (data.people as Person[]).slice().sort((a, b) => a.full_name.localeCompare(b.full_name))
  return (
    <select value={value && !isTemp(value) ? value : ''} style={{ width: 'auto', maxWidth: 280, minHeight: 34 }} aria-label="Match to person"
      onChange={e => e.target.value && onChange(e.target.value)}>
      <option value="">{value && isTemp(value) ? 'New person (or choose…)' : 'Choose someone…'}</option>
      {allowNew && <option value="new">＋ Create new person</option>}
      <option value="skip">Skip</option>
      {people.map(p => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}
    </select>
  )
}

async function readTables(file: File): Promise<{ name: string; table: unknown[][] }[]> {
  const XLSX = await import('xlsx')
  const wb = /\.csv$/i.test(file.name)
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { cellDates: true })
  return wb.SheetNames.map(name => ({ name, table: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' }) }))
}

// ══ Volunteer responses ═══════════════════════════════════════════
function FormImport({ incoming, onTaken, report }: IncomingProps<File>) {
  const { data, me, run, toast, person } = useApp()
  const [parsed, setParsed] = useState<FormParseResult | null>(null)
  const [plan, setPlan] = useState<FormPlanRow[] | null>(null)
  useEffect(() => { if (incoming) { onTaken(); onFiles([incoming], true) } }, [incoming]) // eslint-disable-line

  const onFiles = async (files: File[], fromSync = false) => {
    if (!files[0]) return
    try {
      const sheets = await readTables(files[0])
      const sheet = sheets.find(s => /form responses/i.test(s.name)) ?? sheets.find(s => s.table.some(r => r.some(c => /^timestamp/i.test(String(c))))) ?? sheets[0]
      const r = parseFormRows(sheet.table)
      const p = planForm(r.rows, data)
      const fresh = p.filter(x => !x.alreadyImported).length
      report('form', fresh ? `${fresh} new sign-up(s) to import` : `Up to date (${p.length} sign-ups, all imported)`)
      if (fromSync && !fresh) return
      setParsed(r)
      setPlan(p)
    } catch (e: any) { toast('⚠️ ' + e.message); report('form', '⚠️ ' + e.message) }
  }
  if (!plan || !parsed) return (
    <>
      <Drop accept=".xlsx,.xls,.csv" onFiles={onFiles} label="Choose the volunteer response workbook (.xlsx or .csv)" />
      <p className="small muted">Columns are matched automatically. Re-importing only adds new sign-ups and fills blanks; it never overwrites edits made in the app. Addresses are not imported.</p>
    </>
  )

  const fresh = plan.filter(p => !p.alreadyImported)
  const toCreate = fresh.filter(p => !p.target && p.duplicateOf === null && p.choice === 'new').length
  const review = plan.map((p, i) => ({ p, i })).filter(({ p }) => p.suggestions.length && !p.target && p.duplicateOf === null && !p.alreadyImported)
  const dups = plan.filter(p => p.duplicateOf !== null)
  const notes = plan.filter(p => p.row.needsReview.length && !p.alreadyImported)
  const save = () => run(async () => {
    const s = await commitForm(plan, data, me)
    setPlan(null); setParsed(null)
    report('form', `Imported: ${s.created} new, ${s.updated} updated`)
  }, 'Volunteer responses imported')

  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{fresh.length}</b><span>To import</span></div>
        <div className="kpi"><b>{toCreate}</b><span>New people</span></div>
        <div className="kpi"><b>{fresh.filter(p => p.target).length}</b><span>Matched to existing</span></div>
        <div className="kpi"><b>{plan.length - fresh.length}</b><span>Already imported</span></div>
      </div>
      <p className="small muted">{parsed.skipped} non-response rows skipped (section markers, scratch notes).</p>
      {!!review.length && (
        <div className="card">
          <h3>Is this the same person? ({review.length})</h3>
          <p className="small muted">Similar to someone already in the app. Pick them to link, or keep as a new person.</p>
          {review.map(({ p, i }) => (
            <div key={i} className="spread small" style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <span>{p.row.name} · signed up {fmt(p.row.submittedAt)}</span>
              <select value={p.choice} style={{ width: 'auto', minHeight: 34 }} onChange={e => setPlan(plan.map((x, j) => (j === i ? { ...x, choice: e.target.value } : x)))}>
                <option value="new">New person</option>
                {p.suggestions.map(s => <option key={s} value={s}>Same as {person(s) ? personLabel(person(s)!) : '?'}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
      {!!dups.length && (
        <details className="card"><summary><b>Duplicate sign-ups merged ({dups.length})</b></summary>
          {dups.map(p => <div key={p.row.submittedAt + p.row.name} className="small">{p.row.name} ({fmt(p.row.submittedAt)}) = {plan[p.duplicateOf!].row.name} ({fmt(plan[p.duplicateOf!].row.submittedAt)})</div>)}
        </details>
      )}
      {!!notes.length && (
        <details className="card"><summary><b>Needs classification later ({notes.length})</b></summary>
          {notes.map(p => <div key={p.row.submittedAt + p.row.name} className="small">{p.row.name}: {p.row.needsReview.join('; ')}</div>)}
          <p className="small muted">These import as-is; fix them on the person's profile.</p>
        </details>
      )}
      <div className="row">
        <button className="btn primary" onClick={save} disabled={!fresh.length}>Import {fresh.length} sign-up(s)</button>
        <button className="btn" onClick={() => { setPlan(null); setParsed(null) }}>Cancel</button>
      </div>
    </>
  )
}

// ══ Masterlist ════════════════════════════════════════════════════
function Roster({ incoming, onTaken, report }: IncomingProps<File>) {
  const { data, me, run, toast, person, ctx } = useApp()
  const [plan, setPlan] = useState<RosterPlan | null>(null)
  const [markLeft, setMarkLeft] = useState<string[]>([])
  const [addObs, setAddObs] = useState<string[]>([])
  useEffect(() => { if (incoming) { onTaken(); onFiles([incoming]) } }, [incoming]) // eslint-disable-line

  const onFiles = async (files: File[]) => {
    if (!files[0]) return
    try {
      const sheets = await readTables(files[0])
      const best = sheets.map(s => parseRosterTable(s.table)).sort((a, b) => b.length - a.length)[0] ?? []
      if (!best.length) throw new Error('No Name / Role columns found in the masterlist.')
      const p = planRoster(best, data)
      setPlan(p); setMarkLeft([]); setAddObs([])
      const changes = p.rows.filter(r => r.personId && !isTemp(r.personId) && person(r.personId)?.role_title !== r.role).length
      report('roster', `${best.length} people listed · ${changes} role change(s) to review`)
    } catch (e: any) { toast('⚠️ ' + e.message); report('roster', '⚠️ ' + e.message) }
  }
  if (!plan) return (
    <>
      <Drop accept=".xlsx,.xls,.csv" onFiles={onFiles} label="Choose the member masterlist (.xlsx or .csv with Name and Role)" />
      <p className="small muted">The masterlist sets everyone's current role. Observers it doesn't list are compared with the volunteer responses.</p>
    </>
  )

  const unresolved = plan.rows.map((r, i) => ({ r, i })).filter(({ r }) => !r.skip && !r.personId)
  const fresh = plan.rows.filter(r => !r.skip && isTemp(r.personId))
  const changes = plan.rows.filter(r => !r.skip && r.personId && !isTemp(r.personId) && person(r.personId)?.role_title !== r.role)
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id])
  const lastSeen = (id: string) => ctx.rowsByPerson.get(id)?.filter(r => r.status === 'present').at(-1)?.date
  const save = () => run(async () => {
    const s = await commitRoster(plan, data, me, { markLeft, addObservers: addObs })
    setPlan(null)
    report('roster', `Imported: ${s.roleChanges} role change(s), ${s.created} new, ${s.markedLeft} marked left`)
  }, 'Masterlist imported')

  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{plan.rows.length}</b><span>People listed</span></div>
        <div className="kpi"><b>{plan.rows.filter(r => r.personId && !isTemp(r.personId)).length}</b><span>Matched</span></div>
        <div className="kpi"><b>{changes.length}</b><span>Role changes</span></div>
        <div className="kpi"><b>{fresh.length}</b><span>New people</span></div>
      </div>
      {!!unresolved.length && (
        <div className="card">
          <h3>Names to check ({unresolved.length})</h3>
          {unresolved.map(({ r, i }) => (
            <div key={i} className="item" style={{ padding: '10px 0' }}>
              <div className="grow">
                <b>{r.name}</b> <span className="badge">{r.role}</span>
                <div className="row" style={{ marginTop: 6 }}>
                  {r.suggestions.map(s => <button key={s} className="btn sm" onClick={() => setPlan(resolveRosterRow(plan, i, s, data))}>{person(s) ? personLabel(person(s)!) : '?'}</button>)}
                  <PersonPicker value={null} onChange={c => setPlan(resolveRosterRow(plan, i, c, data))} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {!!changes.length && (
        <div className="card"><h3>Role changes ({changes.length})</h3>
          {changes.map(r => <div key={r.personId} className="small">{person(r.personId!)!.full_name}: {person(r.personId!)!.role_title ?? 'no role'} → <b>{r.role}</b></div>)}
        </div>
      )}
      {!!fresh.length && (
        <details className="card"><summary><b>New people ({fresh.length})</b>: not found in the responses or minutes</summary>
          {plan.rows.map((r, i) => isTemp(r.personId) && !r.skip && (
            <div key={i} className="spread small" style={{ padding: '6px 0' }}><span>{r.name} <span className="badge">{r.role}</span></span>
              <PersonPicker value={r.personId} onChange={c => setPlan(resolveRosterRow(plan, i, c, data))} /></div>
          ))}
        </details>
      )}
      {!!plan.formObservers.length && (
        <div className="card">
          <h3>Observers from the volunteer responses ({plan.formObservers.length})</h3>
          <p className="small muted">The responses say Observer, but they're not in the masterlist or any minutes. Tick the ones who are still active Observers.</p>
          {plan.formObservers.map(id => (
            <label key={id} className="row small" style={{ padding: '4px 0' }}>
              <input type="checkbox" checked={addObs.includes(id)} onChange={() => toggle(addObs, setAddObs, id)} />{personLabel(person(id)!)}
            </label>
          ))}
        </div>
      )}
      {!!plan.notListed.length && (
        <div className="card">
          <h3>On the roster but not in the masterlist ({plan.notListed.length})</h3>
          <p className="small muted">Tick anyone who has left; they stop being counted as absent.</p>
          {plan.notListed.map(id => (
            <label key={id} className="row small" style={{ padding: '4px 0' }}>
              <input type="checkbox" checked={markLeft.includes(id)} onChange={() => toggle(markLeft, setMarkLeft, id)} />
              {personLabel(person(id)!)}{lastSeen(id) ? ` · last present ${fmt(lastSeen(id))}` : ' · never present'}
            </label>
          ))}
        </div>
      )}
      <div className="row">
        <button className="btn primary" disabled={!!unresolved.length} onClick={save}>{unresolved.length ? `Check ${unresolved.length} name(s) first` : 'Save masterlist'}</button>
        <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
      </div>
    </>
  )
}

// ══ Meeting minutes ═══════════════════════════════════════════════
function Minutes({ incoming, onTaken, report }: IncomingProps<File[]>) {
  const { data, me, run, toast, ctx, person } = useApp()
  const [batch, setBatch] = useState<MinutesBatch | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (incoming) { onTaken(); onFiles(incoming, true) } }, [incoming]) // eslint-disable-line

  const ignore = (names: string[]) => {
    const add = names.filter(n => !ctx.s.google.ignored.includes(n))
    if (add.length) saveSettings({ ...ctx.s, google: { ...ctx.s.google, ignored: [...ctx.s.google.ignored, ...add] } })
  }
  const onFiles = async (files: File[], fromDrive = false) => {
    setBusy(true)
    try {
      const b = await readMinutes(files.filter(f => /\.(docx|pdf)$/i.test(f.name)), data, fromDrive)
      const notes = [
        b.outsideTerm?.length ? `${b.outsideTerm.length} file(s) from another term skipped` : '',
        b.alreadySaved ? `${b.alreadySaved} already saved` : '',
      ].filter(Boolean).join(' · ')
      if (fromDrive && b.outsideTerm?.length) ignore(b.outsideTerm) // don't download them again
      report('minutes', b.files.length ? `${b.files.length} meeting(s) to review${notes ? ` · ${notes}` : ''}` : `Up to date${notes ? ` · ${notes}` : ''}`)
      if (!b.files.length) toast(notes || 'No .docx or .pdf files selected.')
      setBatch(b.files.length ? b : null)
    } catch (e: any) { toast('⚠️ ' + e.message) }
    setBusy(false)
  }
  if (!batch) return (
    <>
      <Drop accept=".docx,.pdf" multiple onFiles={onFiles} label={busy ? 'Reading…' : 'Choose one or more minutes files (.docx or .pdf)'} />
      <p className="small muted">The app reads the meeting date, PRESENT and ABSENT WITH APOLOGIES. Roster members in neither list are marked Absent. Minutes from other terms are skipped.</p>
    </>
  )

  // "Don't import": drop the file now and skip it in future Drive syncs.
  const remove = (i: number) => {
    const name = batch.files[i].key
    const files = batch.files.filter((_, j) => j !== i)
    setBatch(files.length ? { ...batch, files } : null)
    ignore([name])
  }

  // Unique names still needing a decision, across all files.
  const unresolved = new Map<string, { name: string; nick: string | null; role: string; suggestions: Set<string>; files: number }>()
  const fresh = new Map<string, { name: string; role: string; files: number }>()
  const latest = new Map<string, { date: string; role: string }>()
  for (const f of batch.files) {
    for (const l of f.lines) {
      if (l.skip) continue
      if (!l.personId) {
        const k = normalise(l.line.name)
        const u = unresolved.get(k) ?? { name: l.line.name, nick: l.line.nick, role: l.line.role, suggestions: new Set(), files: 0 }
        l.suggestions.forEach(s => u.suggestions.add(s)); u.files++
        unresolved.set(k, u)
      } else if (isTemp(l.personId)) {
        const n = fresh.get(l.personId) ?? { name: l.line.name, role: l.line.role, files: 0 }
        n.files++; fresh.set(l.personId, n)
      } else if (!latest.has(l.personId) || f.date >= latest.get(l.personId)!.date) {
        latest.set(l.personId, { date: f.date, role: canonicalTitle(l.line.role) ?? l.line.role })
      }
    }
  }
  const roleChanges = [...latest].filter(([id, v]) => { const p = person(id); return p?.role_title && p.role_title !== v.role })
  const obsNoDate = [...latest].filter(([id, v]) => roleCat(v.role) === 'observer' && !(person(id) as Person)?.pa_approved_on)
  const live = batch.files.filter(f => !f.error)
  const issues = [
    ...batch.files.filter(f => f.error).map(f => `${f.key}: ${f.error}`),
    ...live.filter(f => !/^\d{4}-\d{2}-\d{2}$/.test(f.date)).map(f => `${f.key}: meeting date missing`),
    ...(new Set(live.map(f => f.date)).size !== live.length ? ['Two files have the same meeting date.'] : []),
  ]
  const blocked = unresolved.size > 0 || issues.length > 0
  const save = () => run(async () => {
    const r = await commitMinutes({ ...batch, files: live }, data, me)
    setBatch(null)
    report('minutes', `Saved ${r.files} meeting(s)${r.newPeople ? `, ${r.newPeople} new people` : ''}`)
  }, 'Attendance saved')

  return (
    <>
      {!!unresolved.size && (
        <div className="card">
          <h3>Names to check ({unresolved.size})</h3>
          <p className="small muted">Pick once; it applies to every meeting. Names that mostly match someone were matched automatically.</p>
          <div className="list">
            {[...unresolved].map(([k, u]) => (
              <div key={k} className="item" style={{ padding: '10px 0' }}>
                <div className="grow">
                  <b>{u.name}</b>{u.nick && <span className="muted"> ({u.nick})</span>} <span className="badge">{u.role}</span> <span className="small muted">in {u.files} file(s)</span>
                  <div className="row" style={{ marginTop: 6 }}>
                    {[...u.suggestions].map(s => <button key={s} className="btn sm" onClick={() => setBatch(resolveName(batch, k, s))}>{person(s) ? personLabel(person(s)!) : '?'}</button>)}
                    <PersonPicker value={null} onChange={c => setBatch(resolveName(batch, k, c))} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {!!fresh.size && (
        <details className="card">
          <summary><b>New people ({fresh.size})</b>: not found in the responses or masterlist. Open to match any of them.</summary>
          {[...fresh].map(([tid, n]) => (
            <div key={tid} className="spread small" style={{ padding: '6px 0', borderTop: '1px solid var(--border)' }}>
              <span>{n.name} <span className="badge">{n.role}</span> <span className="muted">in {n.files} file(s)</span></span>
              <PersonPicker value={tid} allowNew={false} onChange={c => setBatch(c === 'skip' ? resolveName(batch, normalise(n.name), 'skip') : remap(batch, tid, c))} />
            </div>
          ))}
        </details>
      )}
      {(!!roleChanges.length || !!obsNoDate.length) && (
        <details className="card">
          <summary><b>Notes</b>: {roleChanges.length} role change(s), {obsNoDate.length} Observer(s) without a PA approval date</summary>
          {roleChanges.map(([id, v]) => <div key={id} className="small">{person(id)!.full_name}: {person(id)!.role_title} → <b>{v.role}</b> (from {fmt(v.date)})</div>)}
          {!!obsNoDate.length && <p className="small" style={{ marginTop: 8 }}>Add PA approval dates on their profiles after saving: {obsNoDate.map(([id]) => person(id)!.full_name).join(', ')}.</p>}
        </details>
      )}
      <h3 style={{ marginTop: 8 }}>Meetings ({live.length})</h3>
      {batch.files.map((f, i) => <FileCard key={f.key} batch={batch} idx={i} setBatch={setBatch} data={data} onRemove={() => remove(i)} />)}
      <div className="card" style={{ position: 'sticky', bottom: 'calc(var(--nav-h) + 8px)', zIndex: 5 }}>
        <div className="spread">
          <span className="small">
            {unresolved.size ? `⚠️ ${unresolved.size} name(s) to check above` : issues.length ? `⚠️ ${issues[0]}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}` : `✅ Ready: ${live.length} meeting(s)`}
          </span>
          <div className="row">
            <button className="btn primary" disabled={blocked} onClick={save}>{live.length > 1 ? 'Approve all & save' : 'Save attendance'}</button>
            <button className="btn" onClick={() => setBatch(null)}>Cancel</button>
          </div>
        </div>
      </div>
    </>
  )
}

function FileCard({ batch, idx, setBatch, data, onRemove }: { batch: MinutesBatch; idx: number; setBatch: (b: MinutesBatch) => void; data: Data; onRemove: () => void }) {
  const { person } = useApp()
  const f = batch.files[idx]
  const removeBtn = <button className="btn sm ghost" onClick={onRemove} title="Skip this file now and in future Google Drive syncs">Don't import</button>
  if (f.error) return <div className="card"><div className="spread"><b>{f.key}</b>{removeBtn}</div><div className="banner red" style={{ marginTop: 8 }}>{f.error}</div></div>

  const update = (fn: (fr: typeof f) => void) => {
    const files = batch.files.map((x, i) => (i === idx ? { ...x, lines: [...x.lines], dropAbsent: [...x.dropAbsent], markLeft: [...x.markLeft] } : x))
    fn(files[idx]); setBatch({ ...batch, files })
  }
  const setLine = (li: number, choice: string) => update(fr => {
    const l = fr.lines[li]
    fr.lines[li] = choice === 'skip' ? { ...l, skip: true } : choice === 'new' ? { ...l, personId: 'new:' + normalise(l.line.name), method: 'new', skip: false } : { ...l, personId: choice, method: 'manual', skip: false }
    if (choice === 'new') batch.newPeople['new:' + normalise(l.line.name)] ??= { name: l.line.name, nick: l.line.nick, role: l.line.role }
  })
  const nameOf = (id: string | null) => !id ? 'not matched yet' : isTemp(id) ? `${batch.newPeople[id]?.name} (new)` : person(id)?.full_name ?? '?'
  const absent = inferredAbsent(batch, idx, data)
  const count = (s: string) => f.lines.filter(l => !l.skip && l.line.section === s).length
  const pending = f.lines.filter(l => !l.skip && !l.personId).length
  const existing = data.meetings.find(m => m.date === f.date)

  return (
    <details className="card">
      <summary style={{ cursor: 'pointer' }}>
        <b>{f.date ? fmt(f.date, true) : 'Date missing'}</b>{f.parsed.ordinal ? ` · ${f.parsed.ordinal}th meeting` : ''}
        <span className="small muted"> · {count('present')} present · {count('apologies')} apologies · {absent.length - f.dropAbsent.length} absent</span>
        {(pending > 0 || f.parsed.warnings.length > 0 || existing) && <span className="badge amber" style={{ marginLeft: 6 }}>{pending ? `${pending} to check` : existing ? 'replaces saved' : 'check date'}</span>}
        <div className="small muted">{f.key}</div>
      </summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <div className="row">
          <label className="field" style={{ width: 170 }}><span className="label">Meeting date</span>
            <input type="date" value={f.date} onChange={e => update(fr => { fr.date = e.target.value })} />
          </label>
          {removeBtn}
        </div>
        {f.parsed.warnings.map(w => <div key={w} className="banner small">{w}</div>)}
        {existing && <div className="banner small">Attendance for {fmt(f.date)} is already saved. Saving replaces it (no duplicates).</div>}
        {!!absent.length && (
          <div>
            <div className="label">Absent, not listed in the minutes ({absent.length}). Untick anyone who wasn't expected; tick "left" if they've left.</div>
            {absent.map(a => (
              <div key={a.personId} className="row small" style={{ padding: '3px 0' }}>
                <span className="grow">{nameOf(a.personId)} <span className="muted">({a.role})</span></span>
                <label className="row"><input type="checkbox" checked={!f.dropAbsent.includes(a.personId)}
                  onChange={e => update(fr => { fr.dropAbsent = e.target.checked ? fr.dropAbsent.filter(x => x !== a.personId) : [...fr.dropAbsent, a.personId] })} />absent</label>
                <label className="row"><input type="checkbox" checked={f.markLeft.includes(a.personId)}
                  onChange={e => update(fr => { fr.markLeft = e.target.checked ? [...fr.markLeft, a.personId] : fr.markLeft.filter(x => x !== a.personId); if (e.target.checked && !fr.dropAbsent.includes(a.personId)) fr.dropAbsent.push(a.personId) })} />left</label>
              </div>
            ))}
          </div>
        )}
        <div>
          <div className="label">Names in this file ({f.lines.length}){f.parsed.staff.length ? ` · ${f.parsed.staff.length} PA staff excluded` : ''}</div>
          {f.lines.map((l, i) => (
            <div key={i} className="row small" style={{ padding: '3px 0', opacity: l.skip ? 0.5 : 1 }}>
              <span className="grow">
                {l.line.name} <span className="muted">({l.line.role}, {l.line.section === 'present' ? 'present' : l.line.section === 'apologies' ? 'apologies' : 'absent'})</span>
                {' → '}{l.skip ? 'skipped' : <b>{nameOf(l.personId)}</b>}
                {l.method === 'partial' || l.method === 'fuzzy' ? <span className="badge amber" style={{ marginLeft: 4 }}>close match</span> : null}
              </span>
              <PersonPicker value={l.personId} onChange={c => setLine(i, c)} />
            </div>
          ))}
        </div>
      </div>
    </details>
  )
}

function History() {
  const { data, run } = useApp()
  if (!data.batches.length) return <p className="muted">No imports yet.</p>
  const label: Record<string, string> = { minutes: 'Meeting minutes', form: 'Volunteer responses', roster: 'Masterlist' }
  return (
    <div className="card flush list">
      {data.batches.map(b => (
        <div className="item" key={b.id}>
          <div className="grow">
            <b>{label[b.kind] ?? b.kind}</b> · {new Date(b.created_at).toLocaleString('en-SG')} · {b.created_by?.split('@')[0]}
            <div className="small muted">
              {b.kind === 'minutes' ? (b.summary?.files ?? []).map((f: any) => fmt(f.date)).join(', ')
                : b.kind === 'roster' ? `${b.summary?.roleChanges ?? 0} role changes, ${b.summary?.created ?? 0} new`
                  : `${b.summary?.created ?? 0} new, ${b.summary?.updated ?? 0} updated`}
              {b.undone_at && ' · undone'}
            </div>
          </div>
          {b.kind === 'minutes' && !b.undone_at && (
            <button className="btn sm" onClick={() => confirm('Remove the meetings and attendance from this import? People created stay.') && run(() => undoBatch(b.id), 'Import undone')}>Undo</button>
          )}
        </div>
      ))}
    </div>
  )
}
