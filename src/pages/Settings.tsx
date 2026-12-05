import { useState } from 'react'
import { APP_VERSION, useApp } from '../App'
import { idFromUrl } from '../lib/google'
import { render, templateText, TEMPLATES } from '../lib/messaging'
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings'
import { clearCache } from '../lib/sync'
import { Field } from '../ui'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SAMPLE = { first_name: 'Alex', meetings_attended: 1, meetings_held: 4, misses_left: 2, next_meeting_date: 'Thu, 7 Jan 2027', next_brief_date: 'Thu, 7 Jan 2027', volunteer_brief: '10 April (Friday), 7.30pm-8pm', observer_meetings_left: 2, window_end_date: '12 Mar 2027' }

export default function SettingsPage() {
  const { s: saved, setS: persist, toast } = useApp()
  const [s, setLocal] = useState<Settings>(saved)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setLocal({ ...s, [k]: v })
  const save = () => {
    if (!s.name.trim()) return toast('Enter your name first (it\'s the sender in messages).')
    persist(s); toast('Settings saved')
  }
  const num = (k: keyof Settings, label: string, step = 1) => (
    <Field label={label}><input type="number" step={step} value={s[k] as number} onChange={e => set(k, Number(e.target.value) as never)} /></Field>
  )
  const g = s.google
  const link = (k: keyof Settings['google'], label: string, placeholder: string) => (
    <Field label={label}><input value={g[k]} placeholder={placeholder} onChange={e => set('google', { ...g, [k]: e.target.value.trim() })} /></Field>
  )

  return (
    <>
      <h1>Settings</h1>

      <section className="card stack">
        <h2>You</h2>
        <Field label="Your name (the sender in messages)"><input value={s.name} onChange={e => set('name', e.target.value)} /></Field>
        <h3>Schedule (used in messages)</h3>
        <div className="grid2">
          <Field label="Next monthly meeting (8pm)"><input type="date" value={s.nextMeeting} onChange={e => set('nextMeeting', e.target.value)} /></Field>
          <Field label="Next Observers Brief (7.30pm)"><input type="date" value={s.nextBrief} onChange={e => set('nextBrief', e.target.value)} /></Field>
          <Field label="Next online volunteer briefing (for ad-hoc volunteers)"><input value={s.volunteerBrief} placeholder='e.g. 10 April (Friday), 7.30pm-8pm' onChange={e => set('volunteerBrief', e.target.value)} /></Field>
        </div>
        <button className="btn primary" disabled={!s.name.trim()} onClick={save}>Save</button>
      </section>

      <section className="card stack">
        <h2>Google Drive</h2>
        <p className="small muted">The app only reads these files. To change a volunteer's details, update the sheet; then Sync.</p>
        {link('sheetUrl', 'Volunteer response sheet (include the #gid=… part so "Update in sheet" opens the right tab)', 'https://docs.google.com/spreadsheets/d/…/edit#gid=…')}
        {link('folderUrl', 'Meeting minutes folder', 'https://drive.google.com/drive/folders/…')}
        {link('eventsUrl', 'Monthly meeting slides folder (events are read from the "Our Projects" slides)', 'https://drive.google.com/drive/folders/…')}
        {[g.sheetUrl, g.folderUrl, g.eventsUrl].some(u => u && !idFromUrl(u)) && <div className="banner small">One of the links doesn't look like a Google Drive link.</div>}
        <details className="small">
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Google sign-in setup (Client ID)</summary>
          <p>Already set up for PLYN. Only change this if you move to a new Google Cloud project: create a Web OAuth client, add <code>{location.origin}</code> to its Authorized JavaScript origins, enable the Google Drive API, and add each user as a Test user.</p>
          {link('clientId', 'Google OAuth Client ID', '….apps.googleusercontent.com')}
        </details>
        <button className="btn primary" onClick={save}>Save</button>
      </section>

      <section className="card stack">
        <h2>Term & criteria</h2>
        <div className="grid2">
          <Field label="Term name"><input value={s.termName} onChange={e => set('termName', e.target.value)} /></Field>
          <Field label="Follow-up flags for sign-ups from"><input type="date" value={s.intakeFlagsFrom} onChange={e => set('intakeFlagsFrom', e.target.value)} /></Field>
          <Field label="Term start"><input type="date" value={s.termStart} onChange={e => set('termStart', e.target.value)} /></Field>
          <Field label="Term end"><input type="date" value={s.termEnd} onChange={e => set('termEnd', e.target.value)} /></Field>
          {num('threshold', 'GRL/KOB minimum share of the term\'s meetings (0.5 = 50%)', 0.05)}
          {num('consecutiveMisses', 'Missed in a row = inactive')}
          {num('observerRequired', 'Observer meetings required')}
          {num('observerWindowMonths', 'Observer window (months)')}
          {num('newSignupCriticalDays', 'Not contacted: urgent after (days)')}
          {num('grlFollowupDays', 'Wants GRL, no PA form: follow up after (days)')}
          {num('paPendingDays', 'PA form pending: check after (days)')}
        </div>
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
          <p className="small muted">Other months: change them in Attendance → Meetings by month.</p>
        </div>
        <button className="btn primary" onClick={save}>Save</button>
      </section>

      <Templates s={s} set={set} save={save} />

      <section className="card stack">
        <h2>Data on this device</h2>
        <p className="small muted">Synced data is a copy of what's in Drive, kept only until this browser is closed.</p>
        <div className="row">
          <button className="btn" onClick={() => { clearCache(); location.reload() }}>Sign out and clear synced data</button>
          <button className="btn danger" onClick={() => { if (confirm('Reset all settings on this device to the defaults?')) { persist({ ...DEFAULT_SETTINGS, name: s.name }); location.reload() } }}>Reset settings</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>PLYN VM Hub version {APP_VERSION} · <a href="https://github.com/shaunpeiris/volunteering-management-plyn/blob/main/CHANGELOG.md" target="_blank" rel="noreferrer">What's new</a></p>
      </section>
    </>
  )
}

function Templates({ s, set, save }: { s: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void; save: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <section className="card stack">
      <h2>Message templates</h2>
      <p className="small muted">Previews use your name ({s.name || 'set above'}). Placeholders like {'{first_name}'} are filled in when you message someone.</p>
      {Object.entries(TEMPLATES).map(([k, t]) => (
        <details key={k} className="card" style={{ marginBottom: 0 }} open={editing === k}>
          <summary style={{ cursor: 'pointer' }}><b>{t.name}</b>{s.templates[k] && <span className="badge blue" style={{ marginLeft: 8 }}>edited</span>}</summary>
          {editing === k ? (
            <div className="stack" style={{ marginTop: 10 }}>
              <textarea value={templateText(k, s)} rows={8} onChange={e => set('templates', { ...s.templates, [k]: e.target.value })} />
              <div className="row">
                <button className="btn primary" onClick={() => { save(); setEditing(null) }}>Save</button>
                {s.templates[k] && <button className="btn" onClick={() => { const rest = { ...s.templates }; delete rest[k]; set('templates', rest) }}>Reset to default</button>}
              </div>
            </div>
          ) : (
            <>
              <pre className="msg small" style={{ marginTop: 10 }}>{render(templateText(k, s), { ...SAMPLE, sender_name: s.name, ...s.links }).text}</pre>
              <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setEditing(k)}>Edit</button>
            </>
          )}
        </details>
      ))}
      <h3>Links used in messages</h3>
      <div className="grid2">
        {(Object.keys(s.links) as (keyof Settings['links'])[]).map(k => (
          <Field key={k} label={k.replace(/_/g, ' ')}><input value={s.links[k]} onChange={e => set('links', { ...s.links, [k]: e.target.value })} /></Field>
        ))}
      </div>
      <button className="btn primary" onClick={save}>Save templates and links</button>
    </section>
  )
}
