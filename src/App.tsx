import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { version } from '../package.json'
import { today } from './lib/dates'
import { projectsFrom, type Project } from './lib/events'
import { hasGoogleToken, loadGoogle } from './lib/google'
import { buildRoster, type Member } from './lib/members'
import { downloadReport } from './lib/report'
import { buildCtx, computeFlags, type Ctx, type Flag } from './lib/rules'
import { loadSettings, persistSettings, type Settings } from './lib/settings'
import { buildSignups, type Signup } from './lib/signups'
import { decksFrom, loadCache, meetingsFrom, saveCache, syncAll, type Cache } from './lib/sync'
import Attendance from './pages/Attendance'
import Composer, { type MessageTarget } from './pages/Composer'
import Home from './pages/Home'
import PersonModal, { type PersonRef } from './pages/PersonModal'
import SettingsPage from './pages/Settings'

export const APP_VERSION = version

type App = {
  s: Settings
  setS: (s: Settings) => void
  cache: Cache
  syncing: string
  sync: () => Promise<void>
  ctx: Ctx
  members: Member[]
  member: (id: string) => Member | undefined
  rosterWarnings: string[]
  flags: Flag[]
  signups: Signup[]
  events: Project[]   // project.people: person id ("signup:<key>" for sign-ups not in the minutes) → names line
  openPerson: (ref: PersonRef) => void
  message: (t: MessageTarget) => void
  report: () => void
  toast: (msg: string) => void
}
const AppCtx = createContext<App>(null!)
export const useApp = () => useContext(AppCtx)

const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  attendance: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M8 14l2.5 2.5L16 12" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
}
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[name]}</svg>
)
const PAGES: { id: string; label: string; el: () => ReactNode }[] = [
  { id: 'home', label: 'Home', el: () => <Home /> },
  { id: 'attendance', label: 'Attendance', el: () => <Attendance /> },
  { id: 'settings', label: 'Settings', el: () => <SettingsPage /> },
]

function useHash() {
  const read = () => location.hash.replace(/^#\/?/, '').split('?')[0] || 'home'
  const [h, setH] = useState(read)
  useEffect(() => {
    const on = () => setH(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return h
}

export default function App() {
  const [s, setSettings] = useState<Settings>(loadSettings)
  const [cache, setCache] = useState<Cache>(loadCache)
  const [syncing, setSyncing] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  const [person, setPerson] = useState<PersonRef | null>(null)
  const [target, setTarget] = useState<MessageTarget | null>(null)
  const page = useHash()

  const setS = useCallback((next: Settings) => { persistSettings(next); setSettings(next) }, [])
  const toast = useCallback((m: string) => { setToastMsg(m); setTimeout(() => setToastMsg(''), 3500) }, [])
  const sync = useCallback(async () => {
    try {
      // Show each part (responses, minutes, slides) as soon as it's read.
      const next = await syncAll(s, cache, setSyncing, setCache)
      setCache(next)
      const kept = saveCache(next)
      const errs = Object.values(next.errors).length
      toast(!kept ? 'Synced, but the browser is out of space: you will need to sync again after closing this tab.'
        : errs ? `Synced with ${errs} problem(s). See the top of Home.` : 'Synced from Google Drive')
    } catch (e: any) { toast(e.message) }
    setSyncing('')
  }, [s, cache, toast])

  // Already signed in to Google this session: refresh quietly on open. Load Google sign-in early so its popup isn't blocked.
  useEffect(() => {
    loadGoogle().catch(() => undefined)
    if (s.name && hasGoogleToken()) sync()
  }, []) // eslint-disable-line

  const derived = useMemo(() => {
    const t = today()
    const roster = buildRoster(meetingsFrom(cache, s), s.consecutiveMisses)
    const ctx = buildCtx({ settings: s, people: roster.people, meetings: roster.meetings, attendance: roster.attendance }, t)
    const signups = buildSignups(cache.sheet?.rows ?? [], s, t, roster.people)
    // Names on project slides: matched to people in the minutes first, then to this term's sign-ups.
    const events = projectsFrom(decksFrom(cache),
      roster.people.map(p => ({ id: p.id, name: p.full_name, nick: p.nick })),
      signups.filter(x => !x.memberId && x.signedUp >= s.termStart).map(x => ({ id: `signup:${x.key}`, name: x.name })))
    const byId = new Map(roster.people.map(p => [p.id, p]))
    return { ctx, members: roster.people, rosterWarnings: roster.warnings, flags: computeFlags(ctx), signups, events, byId }
  }, [cache, s])

  if (!s.name) return <Welcome onDone={name => setS({ ...s, name })} />

  const current = PAGES.find(p => p.id === page) ?? PAGES[0]
  const app: App = {
    s, setS, cache, syncing, sync, ...derived,
    member: id => derived.byId.get(id),
    openPerson: setPerson,
    message: setTarget,
    report: () => downloadReport(derived).catch(e => toast(e.message)),
    toast,
  }

  return (
    <AppCtx.Provider value={app}>
      <div className="app">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">PLYN <span>VM</span> Hub</div>
          {PAGES.map(p => <a key={p.id} href={`#/${p.id}`} className={p === current ? 'on' : ''} aria-current={p === current ? 'page' : undefined}><Icon name={p.id} />{p.label}</a>)}
          <div className="who">{s.name}<br />Version {APP_VERSION}</div>
        </nav>
        <main className="main">{current.el()}</main>
        <nav className="bottomnav" aria-label="Main">
          {PAGES.map(p => <a key={p.id} href={`#/${p.id}`} className={p === current ? 'on' : ''} aria-current={p === current ? 'page' : undefined}><Icon name={p.id} />{p.label}</a>)}
        </nav>
      </div>
      {person && <PersonModal ref_={person} onClose={() => setPerson(null)} />}
      {target && <Composer target={target} onClose={() => setTarget(null)} />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </AppCtx.Provider>
  )
}

function Welcome({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState('')
  return (
    <div className="center">
      <div className="login card">
        <h1>PLYN VM Hub</h1>
        <p className="muted small">Reads the volunteer responses, meeting minutes and event slides from Google Drive. Nothing is changed in Drive, and nothing is sent anywhere else.</p>
        <div className="field" style={{ textAlign: 'left', margin: '16px 0' }}>
          <label htmlFor="nm">Your name (used as the sender in messages)</label>
          <input id="nm" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && name.trim() && onDone(name.trim())} autoFocus />
        </div>
        <button className="btn primary" disabled={!name.trim()} onClick={() => onDone(name.trim())}>Start</button>
        <p className="muted small" style={{ marginTop: 16 }}>Version {APP_VERSION}</p>
      </div>
    </div>
  )
}
