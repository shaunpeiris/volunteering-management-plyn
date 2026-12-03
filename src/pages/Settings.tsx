import { useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { audit, configured, must, saveSettings, sb, selectAll } from '../lib/db'
import { exportLocal, importLocal } from '../lib/local'
import type { Settings } from '../lib/settings'
import type { Role } from '../lib/types'
import { Field } from '../ui'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export default function SettingsPage() {
  const { ctx, isVm, isAdmin, me, run } = useApp()
  const [s, setS] = useState<Settings>(ctx.s)
  const [newMonth, setNewMonth] = useState('')
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v })
  const num = (k: keyof Settings, label: string, step = 1) => (
    <Field label={label}><input type="number" step={step} value={s[k] as number} onChange={e => set(k, Number(e.target.value) as any)} /></Field>
  )
  const save = () => run(() => saveSettings(s), 'Settings saved')

  return (
    <>
      <h1>Settings</h1>
      {isVm && (
        <section className="card stack">
          <h2>Schedule</h2>
          <div className="grid2">
            <Field label="Next monthly meeting (8pm)"><input type="date" value={s.nextMeeting} onChange={e => set('nextMeeting', e.target.value)} /></Field>
            <Field label="Next Observers Brief (7.30pm)"><input type="date" value={s.nextBrief} onChange={e => set('nextBrief', e.target.value)} /></Field>
          </div>
          <div>
            <div className="label">No-meeting months (one-off)</div>
            <div className="row" style={{ marginTop: 6 }}>
              {s.noMeetingSpecific.slice().sort().map(m => (
                <span key={m} className="badge">{fmt(m + '-01').replace(/^1 /, '')}
                  <button className="linkbtn" aria-label={`Remove ${m}`} onClick={() => set('noMeetingSpecific', s.noMeetingSpecific.filter(x => x !== m))}>✕</button></span>
              ))}
            </div>
            <div className="row" style={{ marginTop: 8, flexWrap: 'nowrap' }}>
              <input type="month" value={newMonth} onChange={e => setNewMonth(e.target.value)} aria-label="Month with no meeting" />
              <button className="btn" disabled={!newMonth} onClick={() => { set('noMeetingSpecific', [...new Set([...s.noMeetingSpecific, newMonth])]); setNewMonth('') }}>Add</button>
            </div>
          </div>
          {isAdmin && (
            <div>
              <div className="label">No meeting every year in</div>
              <div className="row" style={{ marginTop: 6 }}>
                {MONTH_NAMES.map((n, i) => (
                  <label key={n} className="row small" style={{ gap: 4 }}>
                    <input type="checkbox" checked={s.noMeetingMonths.includes(i + 1)}
                      onChange={e => set('noMeetingMonths', e.target.checked ? [...s.noMeetingMonths, i + 1] : s.noMeetingMonths.filter(x => x !== i + 1))} />{n}
                  </label>
                ))}
              </div>
            </div>
          )}
          <button className="btn primary" onClick={save}>Save schedule</button>
        </section>
      )}

      {isAdmin && (
        <>
          <section className="card stack">
            <h2>Term & criteria</h2>
            <div className="grid2">
              <Field label="Term name"><input value={s.termName} onChange={e => set('termName', e.target.value)} /></Field>
              <Field label="Intake flags for sign-ups from"><input type="date" value={s.intakeFlagsFrom} onChange={e => set('intakeFlagsFrom', e.target.value)} /></Field>
              <Field label="Term start (and term-year boundary)"><input type="date" value={s.termStart} onChange={e => set('termStart', e.target.value)} /></Field>
              <Field label="Term end"><input type="date" value={s.termEnd} onChange={e => set('termEnd', e.target.value)} /></Field>
              {num('threshold', 'GRL/KOB threshold (0.5 = 50% of meetings held)', 0.05)}
              {num('consecutiveMisses', 'Consecutive misses = inactive')}
              {num('observerRequired', 'Observer meetings required')}
              {num('observerWindowMonths', 'Observer window (months from PA approval)')}
              {num('newSignupCriticalDays', 'New sign-up critical after (days)')}
              {num('grlFollowupDays', 'GRL-interest follow-up gap (days)')}
              {num('paPendingDays', 'PA pending check (days)')}
              {num('defaultFollowupDays', 'Default follow-up (days)')}
              {num('claimHours', 'Message claim lasts (hours)')}
            </div>
            <h3>Links used in messages</h3>
            <div className="grid2">
              {(Object.keys(s.links) as (keyof Settings['links'])[]).map(k => (
                <Field key={k} label={k.replace(/_/g, ' ')}><input value={s.links[k]} onChange={e => set('links', { ...s.links, [k]: e.target.value })} /></Field>
              ))}
            </div>
            <button className="btn primary" onClick={save}>Save settings</button>
          </section>
          {configured && <Users />}
          <section className="card stack">
            <h2>Data</h2>
            {!configured && <>
              <div className="banner">Local mode: all data is saved in <b>this browser on this device only</b>. Clearing browser data deletes it. Download a backup after each session.</div>
              <div className="row">
                <button className="btn primary" onClick={downloadBackup}>Download backup</button>
                <label className="btn">Restore backup<input type="file" accept=".json" hidden onChange={e => e.target.files?.[0] && restoreBackup(e.target.files[0])} /></label>
              </div>
            </>}
            <p className="small muted">Download every table as one workbook (contains personal data; keep it safe). PLYN is never locked in.</p>
            <button className="btn" onClick={() => run(fullExport)}>Full export (.xlsx)</button>
          </section>
        </>
      )}

      {configured && (
        <section className="card">
          <h2>Account</h2>
          <p className="small">Signed in as {me.email} ({me.role === 'viewer' ? 'Viewer' : me.role === 'admin' ? 'Admin' : 'VM Member'}).</p>
          <button className="btn" onClick={() => sb.auth.signOut()}>Sign out</button>
        </section>
      )}
    </>
  )
}

function Users() {
  const { data, run, me } = useApp()
  const [u, setU] = useState({ email: '', name: '', role: 'vm' as Role })
  const add = () => run(async () => {
    must(await sb.from('app_user').upsert({ email: u.email.trim().toLowerCase(), name: u.name.trim(), role: u.role }))
    setU({ email: '', name: '', role: 'vm' })
  }, 'User saved')
  const admins = data.users.filter(x => x.role === 'admin').length
  return (
    <section className="card stack">
      <h2>Users</h2>
      <p className="small muted">Only these Google accounts can sign in. Keep at least 2 admins. Viewers (KOBs/Auditors) see attendance only: no contact details or form data.</p>
      {data.users.sort((a, b) => a.name.localeCompare(b.name)).map(x => (
        <div key={x.email} className="spread small" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          <span className="grow">{x.name} · {x.email}</span>
          <select value={x.role} style={{ width: 'auto', minHeight: 34 }} aria-label={`Role of ${x.name}`}
            disabled={x.email === me.email && admins <= 1}
            onChange={e => run(async () => { must(await sb.from('app_user').update({ role: e.target.value }).eq('email', x.email)) }, 'Role updated')}>
            <option value="admin">Admin</option><option value="vm">VM Member</option><option value="viewer">Viewer</option>
          </select>
          <button className="btn sm danger" disabled={x.email === me.email}
            onClick={() => confirm(`Remove ${x.email}?`) && run(async () => { must(await sb.from('app_user').delete().eq('email', x.email)) }, 'Removed')}>Remove</button>
        </div>
      ))}
      <div className="grid2">
        <Field label="Google email"><input type="email" value={u.email} onChange={e => setU({ ...u, email: e.target.value })} /></Field>
        <Field label="Name (used as sender name)"><input value={u.name} onChange={e => setU({ ...u, name: e.target.value })} /></Field>
        <Field label="Role">
          <select value={u.role} onChange={e => setU({ ...u, role: e.target.value as Role })}>
            <option value="vm">VM Member</option><option value="viewer">Viewer (KOB/Auditor)</option><option value="admin">Admin</option>
          </select>
        </Field>
      </div>
      <button className="btn primary" disabled={!u.email.includes('@') || !u.name.trim()} onClick={add}>Add user</button>
    </section>
  )
}

function downloadBackup() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([exportLocal()], { type: 'application/json' }))
  a.download = `PLYN VM backup ${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

async function restoreBackup(file: File) {
  if (!confirm('Replace everything in this browser with the backup?')) return
  try { importLocal(await file.text()); location.reload() } catch (e: any) { alert(e.message) }
}

async function fullExport() {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const t of ['person', 'form_response', 'meeting', 'attendance', 'contact_log', 'flag_state', 'import_batch', 'app_user']) {
    const rows = (await selectAll<Record<string, unknown>>(t)).map(r =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v])))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), t)
  }
  XLSX.writeFile(wb, `PLYN VM full export ${new Date().toISOString().slice(0, 10)}.xlsx`)
  await audit('full_export')
}
