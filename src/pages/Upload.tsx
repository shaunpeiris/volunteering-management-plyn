import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { saveSettings, type Data } from '../lib/db'
import { downloadFile, driveFileName, fetchSheet, googleToken, listMinutes, loadGoogle } from '../lib/google'
import { parseFormRows, type FormParseResult } from '../lib/form'
import {
  batchProblems, commitForm, commitMinutes, inferredAbsent, isTemp, planForm, readMinutes, remap, undoBatch,
  type FormPlanRow, type MinutesBatch,
} from '../lib/importer'
import { canonicalTitle, roleCat } from '../lib/minutes'
import { termYearOf } from '../lib/rules'
import type { Person } from '../lib/types'

export default function Upload() {
  const { ctx, data, toast, isAdmin } = useApp()
  const [tab, setTab] = useState<'minutes' | 'form' | 'history'>('minutes')
  const [incoming, setIncoming] = useState<{ minutes: File[] | null; form: File | null }>({ minutes: null, form: null })
  const [syncing, setSyncing] = useState('')
  const g = ctx.s.google
  const ready = !!g.clientId && !!(g.sheetUrl || g.folderUrl)

  const sync = async () => {
    setSyncing('Connecting to Google…')
    try {
      const token = await googleToken(g.clientId)
      let form: File | null = null
      const minutes: File[] = []
      if (g.sheetUrl) { setSyncing('Reading the sign-up sheet…'); form = await fetchSheet(g.sheetUrl, token) }
      if (g.folderUrl) {
        setSyncing('Checking the minutes folder…')
        const saved = new Set(data.meetings.map(m => m.source_file))
        const todo = (await listMinutes(g.folderUrl, token)).filter(f => !saved.has(driveFileName(f)) && !g.ignored.includes(driveFileName(f)))
        for (const [i, f] of todo.entries()) {
          setSyncing(`Downloading minutes ${i + 1} of ${todo.length}…`)
          minutes.push(await downloadFile(f, token))
        }
      }
      setIncoming({ form, minutes: minutes.length ? minutes : null })
      setTab(form ? 'form' : 'minutes')
      toast(`${form ? 'Sheet loaded. ' : ''}${minutes.length ? `${minutes.length} minutes file(s) to check.` : 'No new minutes in Drive.'}`)
    } catch (e: any) { toast('⚠️ ' + e.message) }
    setSyncing('')
  }

  useEffect(() => { if (ready) loadGoogle().catch(() => undefined) }, [ready])
  // Home's "Sync from Google" button links here with ?sync.
  useEffect(() => {
    if (ready && location.hash.includes('sync')) { history.replaceState(null, '', '#/upload'); sync() }
  }, []) // eslint-disable-line

  const dot = (n: unknown) => (n ? ' •' : '')
  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Upload</h1>
        {ready
          ? <button className="btn primary" disabled={!!syncing} onClick={sync}>{syncing || 'Sync from Google'}</button>
          : <a className="small" href="#/settings">{isAdmin ? 'Connect Google Drive in Settings to sync automatically →' : ''}</a>}
      </div>
      <div className="tabs" role="tablist">
        <button className={tab === 'minutes' ? 'on' : ''} onClick={() => setTab('minutes')}>Meeting minutes{dot(incoming.minutes)}</button>
        <button className={tab === 'form' ? 'on' : ''} onClick={() => setTab('form')}>Form responses{dot(incoming.form)}</button>
        <button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Import history</button>
      </div>
      {tab === 'minutes' ? <Minutes incoming={incoming.minutes} onTaken={() => setIncoming(i => ({ ...i, minutes: null }))} />
        : tab === 'form' ? <FormImport incoming={incoming.form} onTaken={() => setIncoming(i => ({ ...i, form: null }))} />
          : <History />}
    </>
  )
}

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

// ══ Minutes ═══════════════════════════════════════════════════════
type IncomingProps<T> = { incoming: T | null; onTaken: () => void }

function Minutes({ incoming, onTaken }: IncomingProps<File[]>) {
  const { data, me, run, toast, ctx } = useApp()
  const [batch, setBatch] = useState<MinutesBatch | null>(null)
  const [busy, setBusy] = useState(false)

  const onFiles = async (files: File[], fromDrive = false) => {
    setBusy(true)
    try {
      const b = await readMinutes(files.filter(f => /\.(docx|pdf)$/i.test(f.name)), data, fromDrive)
      if (!b.files.length) toast(fromDrive ? 'Every meeting in Drive is already saved.' : 'No .docx or .pdf files selected.')
      setBatch(b.files.length ? b : null)
    } catch (e: any) { toast('⚠️ ' + e.message) }
    setBusy(false)
  }
  useEffect(() => { if (incoming) { onTaken(); onFiles(incoming, true) } }, [incoming]) // eslint-disable-line

  // "Don't import": drop the file now and skip it in future Drive syncs (e.g. Term 3 reference minutes).
  const remove = (i: number) => {
    const name = batch!.files[i].key
    const files = batch!.files.filter((_, j) => j !== i)
    setBatch(files.length ? { ...batch!, files } : null)
    if (!ctx.s.google.ignored.includes(name)) run(() => saveSettings({ ...ctx.s, google: { ...ctx.s.google, ignored: [...ctx.s.google.ignored, name] } }))
  }
  if (!batch) return (
    <>
      <Drop accept=".docx,.pdf" multiple onFiles={onFiles} label={busy ? 'Reading…' : 'Choose one or more minutes files (.docx or .pdf)'} />
      <p className="small muted">The app reads the meeting date, PRESENT and ABSENT WITH APOLOGIES. Roster members in neither list are marked Absent. You'll review every name before saving.</p>
    </>
  )

  const problems = batchProblems(batch, data)
  const save = () => run(async () => {
    const r = await commitMinutes(batch, data, me)
    setBatch(null)
    toast(`Saved ${r.files} meeting(s)${r.newPeople ? `, ${r.newPeople} new people` : ''}`)
  })
  return (
    <>
      {batch.files.map((f, i) => <FileCard key={f.key} batch={batch} idx={i} setBatch={setBatch} data={data} onRemove={() => remove(i)} />)}
      <div className="card" style={{ position: 'sticky', bottom: 'calc(var(--nav-h) + 8px)', zIndex: 5 }}>
        {problems.length ? <div className="small" style={{ marginBottom: 8 }}>{problems.map(p => <div key={p}>⚠️ {p}</div>)}</div>
          : <div className="small muted" style={{ marginBottom: 8 }}>Everything is matched. Ready to save.</div>}
        <div className="row">
          <button className="btn primary" disabled={!!problems.length} onClick={save}>{batch.files.length > 1 ? 'Approve all & save' : 'Save attendance'}</button>
          <button className="btn" onClick={() => setBatch(null)}>Cancel</button>
        </div>
      </div>
    </>
  )
}

function FileCard({ batch, idx, setBatch, data, onRemove }: { batch: MinutesBatch; idx: number; setBatch: (b: MinutesBatch) => void; data: Data; onRemove: () => void }) {
  const { ctx, person } = useApp()
  const f = batch.files[idx]
  const [tab, setTab] = useState<'matched' | 'review' | 'new' | 'absent' | 'excluded'>('review')
  const removeBtn = <button className="btn sm ghost" onClick={onRemove} title="Skip this file now and in future Google Drive syncs">Don't import</button>
  if (f.error) return <div className="card"><div className="spread"><b>{f.key}</b>{removeBtn}</div><div className="banner red" style={{ marginTop: 8 }}>{f.error}</div></div>

  const update = (fn: (fr: typeof f) => void) => {
    const files = batch.files.map((x, i) => (i === idx ? { ...x, lines: [...x.lines], dropAbsent: [...x.dropAbsent], markLeft: [...x.markLeft] } : x))
    fn(files[idx]); setBatch({ ...batch, files })
  }
  const setLine = (li: number, personId: string | null, skip = false) => update(fr => {
    fr.lines[li] = { ...fr.lines[li], personId, skip, method: personId ? (isTemp(personId) ? 'new' : 'manual') : 'none' }
  })
  const createNew = (li: number) => {
    const l = f.lines[li]
    const tid = 'new:' + l.line.name.toLowerCase()
    batch.newPeople[tid] = { name: l.line.name, nick: l.line.nick, role: l.line.role }
    setLine(li, tid)
  }

  const nameOf = (id: string | null) => !id ? '?' : isTemp(id) ? `${batch.newPeople[id]?.name} (new)` : person(id)?.full_name ?? '?'
  const absent = inferredAbsent(batch, idx, data)
  const matched = f.lines.map((l, i) => ({ l, i })).filter(({ l }) => !l.skip && l.personId && !isTemp(l.personId))
  const review = f.lines.map((l, i) => ({ l, i })).filter(({ l }) => !l.skip && !l.personId)
  const fresh = f.lines.map((l, i) => ({ l, i })).filter(({ l }) => !l.skip && isTemp(l.personId))
  const skipped = f.lines.map((l, i) => ({ l, i })).filter(({ l }) => l.skip)
  const existing = data.meetings.find(m => m.date === f.date)
  const outside = f.date && !termYearOf(f.date, ctx.s)
  const people = (data.people as Person[]).slice().sort((a, b) => a.full_name.localeCompare(b.full_name))

  const roleChanges = matched.filter(({ l }) => {
    const p = person(l.personId!)
    return p?.role_title && canonicalTitle(l.line.role) !== p.role_title
  })
  const obsNoDate = f.lines.filter(l => !l.skip && l.personId && !isTemp(l.personId) && roleCat(l.line.role) === 'observer' && !(person(l.personId) as Person)?.pa_approved_on)
  const count = (s: string) => f.lines.filter(l => !l.skip && l.line.section === s).length

  const PersonPicker = ({ li, value }: { li: number; value: string | null }) => (
    <select value={value ?? ''} style={{ width: 'auto', maxWidth: 220, minHeight: 34 }} aria-label="Match to person"
      onChange={e => {
        const v = e.target.value
        if (v === '__skip') setLine(li, null, true)
        else if (v === '__new') createNew(li)
        else if (value && isTemp(value)) setBatch(remap(batch, value, v)) // fix this name in every file
        else setLine(li, v || null)
      }}>
      <option value="">— choose —</option>
      <option value="__new">＋ New person</option>
      <option value="__skip">Skip this line</option>
      {people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
    </select>
  )
  const Line = ({ i, children }: { i: number; children?: ReactNode }) => {
    const l = f.lines[i]
    return (
      <div className="item">
        <div className="grow">
          <div><b>{l.line.name}</b>{l.line.nick && <span className="muted"> ({l.line.nick})</span>} <span className="badge">{l.line.role}</span> <span className="badge">{l.line.section === 'present' ? 'Present' : l.line.section === 'apologies' ? 'Apologies' : 'Absent'}</span></div>
          <div className="small muted">“{l.line.raw}”</div>
          {children}
        </div>
      </div>
    )
  }

  return (
    <div className="card">
      <div className="spread">
        <div>
          <h2 style={{ marginBottom: 4 }}>{f.parsed.ordinal ? `${f.parsed.ordinal}th meeting` : 'Meeting'} · {f.date ? fmt(f.date, true) : 'date?'}</h2>
          <div className="small muted">{f.key}</div>
        </div>
        <div className="row">
          <label className="field" style={{ width: 170 }}><span className="label">Meeting date</span>
            <input type="date" value={f.date} onChange={e => update(fr => { fr.date = e.target.value })} />
          </label>
          {removeBtn}
        </div>
      </div>
      <p className="small">{count('present')} present · {count('apologies')} absent with apologies · {absent.length - f.dropAbsent.length} absent (not listed) · {f.parsed.staff.length} staff excluded</p>
      {f.parsed.warnings.map(w => <div key={w} className="banner small">{w}</div>)}
      {existing && <div className="banner small">Attendance for {fmt(f.date)} is already saved. Saving will replace it (no duplicates).</div>}
      {outside && <div className="banner red small">This date is outside {ctx.s.termName}. It will still be saved; skip the file if it's reference only.</div>}
      {roleChanges.map(({ l }) => <div key={l.personId} className="banner blue small">{person(l.personId!)!.full_name}: {person(l.personId!)!.role_title} → {canonicalTitle(l.line.role)}. Role updates from {fmt(f.date)} if this is their latest meeting.</div>)}
      {obsNoDate.map(l => <div key={l.personId} className="banner small">{nameOf(l.personId)} appears as Observer but has no PA approval date. Add it on their profile after saving.</div>)}

      <div className="tabs" role="tablist">
        {([['review', `Needs review ⚠ ${review.length}`], ['matched', `Matched ✓ ${matched.length}`], ['new', `New ＋ ${fresh.length}`], ['absent', `Inferred absent ${absent.length}`], ['excluded', `Excluded ${f.parsed.staff.length + skipped.length}`]] as const)
          .map(([k, label]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      <div className="list">
        {tab === 'review' && (!review.length ? <div className="item muted small">Nothing to review.</div> : review.map(({ l, i }) => (
          <Line key={i} i={i}>
            <div className="row" style={{ marginTop: 6 }}>
              {l.method === 'conflict' && <span className="small">Already matched to another line in this file.</span>}
              {l.suggestions.map(s => <button key={s} className="btn sm" onClick={() => setLine(i, s)}>Use {nameOf(s)}</button>)}
              <PersonPicker li={i} value={null} />
            </div>
          </Line>
        )))}
        {tab === 'matched' && matched.map(({ l, i }) => (
          <Line key={i} i={i}>
            <div className="row small" style={{ marginTop: 6 }}>→ <b>{nameOf(l.personId)}</b> <span className={`badge ${l.method === 'fuzzy' ? 'amber' : 'green'}`}>{l.method}</span><PersonPicker li={i} value={l.personId} /></div>
          </Line>
        ))}
        {tab === 'new' && (!fresh.length ? <div className="item muted small">No new people.</div> : fresh.map(({ l, i }) => (
          <Line key={i} i={i}><div className="row small" style={{ marginTop: 6 }}>Will create a new person. Or match: <PersonPicker li={i} value={l.personId} /></div></Line>
        )))}
        {tab === 'absent' && (!absent.length ? <div className="item muted small">No one on the roster is missing from this file.</div> : absent.map(a => (
          <div className="item" key={a.personId}>
            <div className="grow"><b>{nameOf(a.personId)}</b> <span className="badge">{a.role}</span></div>
            <label className="row small"><input type="checkbox" checked={!f.dropAbsent.includes(a.personId)}
              onChange={e => update(fr => { fr.dropAbsent = e.target.checked ? fr.dropAbsent.filter(x => x !== a.personId) : [...fr.dropAbsent, a.personId] })} />Absent</label>
            <label className="row small"><input type="checkbox" checked={f.markLeft.includes(a.personId)}
              onChange={e => update(fr => { fr.markLeft = e.target.checked ? [...fr.markLeft, a.personId] : fr.markLeft.filter(x => x !== a.personId); if (e.target.checked && !fr.dropAbsent.includes(a.personId)) fr.dropAbsent.push(a.personId) })} />Has left</label>
          </div>
        )))}
        {tab === 'excluded' && <>
          {f.parsed.staff.map(s => <div className="item small" key={s}>{s} <span className="badge">PA staff</span></div>)}
          {skipped.map(({ l, i }) => <div className="item small" key={i}><span className="grow">{l.line.raw}</span><button className="btn sm" onClick={() => setLine(i, null)}>Un-skip</button></div>)}
        </>}
      </div>
    </div>
  )
}

// ══ Form responses ════════════════════════════════════════════════
function FormImport({ incoming, onTaken }: IncomingProps<File>) {
  const { data, me, run, toast, person } = useApp()
  const [parsed, setParsed] = useState<FormParseResult | null>(null)
  const [plan, setPlan] = useState<FormPlanRow[] | null>(null)
  useEffect(() => { if (incoming) { onTaken(); onFiles([incoming], true) } }, [incoming]) // eslint-disable-line

  const onFiles = async (files: File[], fromSync = false) => {
    const file = files[0]
    if (!file) return
    try {
      const XLSX = await import('xlsx')
      const csv = /\.csv$/i.test(file.name)
      const wb = csv ? XLSX.read(await file.text(), { type: 'string', raw: true }) : XLSX.read(await file.arrayBuffer(), { cellDates: true })
      const sheetName = wb.SheetNames.find(n => /form responses/i.test(n)) ?? wb.SheetNames[0]
      const table = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      const r = parseFormRows(table)
      const p = planForm(r.rows, data)
      if (fromSync && p.every(x => x.alreadyImported)) return toast('No new sign-ups in the sheet.')
      setParsed(r)
      setPlan(p)
    } catch (e: any) { toast('⚠️ ' + e.message) }
  }
  if (!plan || !parsed) return (
    <>
      <Drop accept=".xlsx,.xls,.csv" onFiles={onFiles} label="Choose the form response workbook (.xlsx or .csv)" />
      <p className="small muted">Columns are matched automatically. Re-importing only adds new sign-ups and fills blanks; it never overwrites edits made in the app. Addresses are not imported.</p>
    </>
  )

  const fresh = plan.filter(p => !p.alreadyImported)
  const toCreate = fresh.filter(p => !p.target && p.duplicateOf === null && p.choice === 'new').length
  const review = plan.map((p, i) => ({ p, i })).filter(({ p }) => p.suggestions.length && !p.target && p.duplicateOf === null)
  const dups = plan.filter(p => p.duplicateOf !== null)
  const notes = plan.filter(p => p.row.needsReview.length)
  const save = () => run(async () => {
    const s = await commitForm(plan, data, me)
    setPlan(null); setParsed(null)
    toast(`Imported: ${s.created} new, ${s.updated} updated, ${s.skipped} already in the app`)
  })

  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{plan.length}</b><span>Sign-ups found</span></div>
        <div className="kpi"><b>{toCreate}</b><span>New people</span></div>
        <div className="kpi"><b>{fresh.filter(p => p.target).length}</b><span>Matched to existing</span></div>
        <div className="kpi"><b>{plan.length - fresh.length}</b><span>Already imported</span></div>
      </div>
      <p className="small muted">{parsed.skipped} non-response rows skipped (section markers, scratch notes).{parsed.unmappedHeaders.length ? ` Ignored columns: ${parsed.unmappedHeaders.join(', ').slice(0, 200)}` : ''}</p>
      {!!dups.length && <div className="card"><h3>Duplicate sign-ups merged ({dups.length})</h3>{dups.map(p => <div key={p.row.submittedAt + p.row.name} className="small">{p.row.name} ({fmt(p.row.submittedAt)}) = {plan[p.duplicateOf!].row.name} ({fmt(plan[p.duplicateOf!].row.submittedAt)})</div>)}</div>}
      {!!review.length && (
        <div className="card">
          <h3>Possible matches ({review.length})</h3>
          <p className="small muted">These names look like someone already in the app (e.g. from the minutes). Link them so the form, pipeline and attendance sit on one person.</p>
          {review.map(({ p, i }) => (
            <div key={i} className="spread small" style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <span>{p.row.name} · signed up {fmt(p.row.submittedAt)}</span>
              <select value={p.choice} style={{ width: 'auto', minHeight: 34 }} onChange={e => setPlan(plan.map((x, j) => (j === i ? { ...x, choice: e.target.value } : x)))}>
                <option value="new">Create new person</option>
                {p.suggestions.map(s => <option key={s} value={s}>Same as {person(s)?.full_name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
      {!!notes.length && <div className="card"><h3>Needs classification ({notes.length})</h3>{notes.map(p => <div key={p.row.submittedAt + p.row.name} className="small">{p.row.name}: {p.row.needsReview.join('; ')}</div>)}<p className="small muted">These import as-is; fix them on the person's profile.</p></div>}
      <div className="row">
        <button className="btn primary" onClick={save} disabled={!fresh.length}>Import {fresh.length} sign-up(s)</button>
        <button className="btn" onClick={() => { setPlan(null); setParsed(null) }}>Cancel</button>
      </div>
    </>
  )
}

function History() {
  const { data, run } = useApp()
  if (!data.batches.length) return <p className="muted">No imports yet.</p>
  return (
    <div className="card flush list">
      {data.batches.map(b => (
        <div className="item" key={b.id}>
          <div className="grow">
            <b>{b.kind === 'minutes' ? 'Minutes' : 'Form responses'}</b> · {new Date(b.created_at).toLocaleString('en-SG')} · {b.created_by?.split('@')[0]}
            <div className="small muted">
              {b.kind === 'minutes' ? (b.summary?.files ?? []).map((f: any) => fmt(f.date)).join(', ') : `${b.summary?.created ?? 0} new, ${b.summary?.updated ?? 0} updated`}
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
