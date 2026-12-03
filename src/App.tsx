import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, loadData, sb, type Data } from './lib/db'
import { buildCtx, computeFlags, type Ctx, type Flag } from './lib/rules'
import type { AppUser, Person, PersonLite } from './lib/types'
import Home from './pages/Home'
import People from './pages/People'
import Attendance from './pages/Attendance'
import Upload from './pages/Upload'
import Messages from './pages/Messages'
import SettingsPage from './pages/Settings'
import Profile from './pages/Profile'
import Composer, { type QueueItem } from './pages/Composer'

type App = {
  me: AppUser; data: Data; ctx: Ctx; flags: Flag[]; isVm: boolean; isAdmin: boolean
  person: (id: string) => (Person | PersonLite) | undefined
  reload: () => Promise<void>
  toast: (msg: string) => void
  openProfile: (id: string) => void
  message: (queue: QueueItem[]) => void
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<void>
}
const AppCtx = createContext<App>(null!)
export const useApp = () => useContext(AppCtx)

const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c1.7.8 2.8 2.6 3 5.2" /></>,
  attendance: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M8 14l2.5 2.5L16 12" /></>,
  upload: <path d="M12 16V4M6.5 9.5 12 4l5.5 5.5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />,
  messages: <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
}
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[name]}</svg>
)

const PAGES: { id: string; label: string; vmOnly?: boolean; el: () => ReactNode }[] = [
  { id: 'home', label: 'Home', el: () => <Home /> },
  { id: 'people', label: 'People', vmOnly: true, el: () => <People /> },
  { id: 'attendance', label: 'Attendance', el: () => <Attendance /> },
  { id: 'upload', label: 'Upload', vmOnly: true, el: () => <Upload /> },
  { id: 'messages', label: 'Messages', vmOnly: true, el: () => <Messages /> },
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
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<AppUser | null | undefined>(undefined)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  const [profileId, setProfileId] = useState<string | null>(null)
  const [queue, setQueue] = useState<QueueItem[] | null>(null)
  const page = useHash()

  useEffect(() => {
    if (!configured) {
      sb.from('app_user').select('*').eq('email', LOCAL_EMAIL).maybeSingle().then(({ data }) => setMe((data as AppUser) ?? null))
      return
    }
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!configured) return
    if (!session) { setMe(session === null ? null : undefined); return }
    sb.from('app_user').select('*').eq('email', session.user.email!.toLowerCase()).maybeSingle()
      .then(({ data, error }) => { if (error) setError(error.message); setMe((data as AppUser) ?? null) })
  }, [session])

  const reload = useCallback(async () => {
    if (!me) return
    try { setData(await loadData(me)) } catch (e: any) { setError(e.message) }
  }, [me])
  useEffect(() => { reload() }, [reload])

  const toast = useCallback((m: string) => { setToastMsg(m); setTimeout(() => setToastMsg(''), 3500) }, [])

  const derived = useMemo(() => {
    if (!data) return null
    const ctx = buildCtx(data)
    const byId = new Map(data.people.map(p => [p.id, p]))
    return { ctx, flags: computeFlags(ctx), byId }
  }, [data])

  if (!configured) {
    if (me === undefined) return <Center><p className="muted">Loading…</p></Center>
    if (!me) return <LocalWelcome onDone={setMe} />
  } else if (session === undefined || (session && me === undefined)) return <Center><p className="muted">Loading…</p></Center>
  else if (!session) return <Login />
  if (!me) return (
    <Center>
      <h1>Not on the allowlist</h1>
      <p className="muted">{session?.user.email} hasn't been added yet. Ask a VM admin to add you in Settings → Users.</p>
      <button className="btn" onClick={() => sb.auth.signOut()}>Sign out</button>
    </Center>
  )
  if (error && !data) return <Center><h1>Something went wrong</h1><p>{error}</p><button className="btn" onClick={() => location.reload()}>Retry</button></Center>
  if (!data || !derived) return <Center><p className="muted">Loading data…</p></Center>

  const isVm = me.role !== 'viewer'
  const pages = PAGES.filter(p => isVm || !p.vmOnly)
  const current = pages.find(p => p.id === page) ?? pages[0]
  const app: App = {
    me, data, ctx: derived.ctx, flags: derived.flags, isVm, isAdmin: me.role === 'admin',
    person: id => derived.byId.get(id), reload, toast,
    openProfile: id => isVm && setProfileId(id),
    message: q => setQueue(q),
    run: async (fn, ok) => {
      try { await fn(); await reload(); if (ok) toast(ok) } catch (e: any) { toast('⚠️ ' + e.message) }
    },
  }

  return (
    <AppCtx.Provider value={app}>
      <div className="app">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">PLYN <span>VM</span> Hub</div>
          {pages.map(p => <a key={p.id} href={`#/${p.id}`} className={p === current ? 'on' : ''}><Icon name={p.id} />{p.label}</a>)}
          <div className="who">{me.name}<br />{!configured ? 'Local mode' : me.role === 'viewer' ? 'Viewer' : me.role === 'admin' ? 'Admin' : 'VM Member'}</div>
        </nav>
        <main className="main">{current.el()}</main>
        <nav className="bottomnav" aria-label="Main">
          {pages.map(p => <a key={p.id} href={`#/${p.id}`} className={p === current ? 'on' : ''}><Icon name={p.id} />{p.label}</a>)}
        </nav>
      </div>
      {profileId && <Profile id={profileId} onClose={() => setProfileId(null)} />}
      {queue && <Composer queue={queue} onClose={() => setQueue(null)} />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </AppCtx.Provider>
  )
}

const Center = ({ children }: { children: ReactNode }) => <div className="center"><div className="login card">{children}</div></div>

export const LOCAL_EMAIL = 'local@this-device'

function LocalWelcome({ onDone }: { onDone: (u: AppUser) => void }) {
  const [name, setName] = useState('')
  const start = async () => {
    const me: AppUser = { email: LOCAL_EMAIL, name: name.trim(), role: 'admin' }
    await sb.from('app_user').upsert(me)
    onDone(me)
  }
  return (
    <Center>
      <h1>PLYN VM Hub</h1>
      <p className="muted small">Local mode: your data is saved in this browser only. Download a backup regularly from Settings.</p>
      <div className="field" style={{ textAlign: 'left', margin: '16px 0' }}>
        <label htmlFor="nm">Your name (used as the sender in messages)</label>
        <input id="nm" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && name.trim() && start()} autoFocus />
      </div>
      <button className="btn primary" disabled={!name.trim()} onClick={start}>Start</button>
    </Center>
  )
}

function Login() {
  const signIn = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })
  return (
    <Center>
      <h1>PLYN VM Hub</h1>
      <p className="muted">Volunteer management for Paya Lebar Youth Network.</p>
      <button className="btn primary" onClick={signIn}>Sign in with Google</button>
    </Center>
  )
}
