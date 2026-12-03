import { useMemo, useState } from 'react'
import { useApp } from '../App'
import { addDays, addMonths, fmt } from '../lib/dates'
import { must, saveSettings, sb } from '../lib/db'
import { roleCat } from '../lib/minutes'
import { flagHidden, grlStats, plannedMeetings, priority, SEV_ICON, termYearOf, uploadReminder, type Flag } from '../lib/rules'
import type { Person } from '../lib/types'
import { RoleBadge, STAGE_LABEL } from '../ui'

const KPI_GROUPS: { key: string; label: string; codes: string[] }[] = [
  { key: 'new', label: 'Not contacted', codes: ['NEW_UNCONTACTED'] },
  { key: 'grl', label: 'GRL-keen, not actioned', codes: ['GRL_INTEREST_UNACTIONED'] },
  { key: 'pa', label: 'PA approval / Observer setup', codes: ['BRIEF_NO_PA', 'PA_PENDING_LONG', 'PA_DATE_MISSING', 'APPROVED_NO_BRIEF'] },
  { key: 'low', label: 'Low attendance', codes: ['GRL_WATCH', 'GRL_AT_LIMIT', 'GRL_NOT_MET', 'CONSECUTIVE_MISSES', 'NEVER_ATTENDED', 'OBS_BEHIND', 'OBS_CANT_FINISH', 'OBS_WINDOW_EXPIRED'] },
  { key: 'coffee', label: 'Ready for coffee chat', codes: ['OBS_READY_COFFEE'] },
]

export default function Home() {
  const { me, ctx, flags, isVm, data } = useApp()
  const ty = termYearOf(ctx.today, ctx.s)
  const held = ty ? ctx.meetings.filter(m => m.date >= ty.start && m.date <= ty.end).length : 0
  const projected = ty ? held + plannedMeetings(ctx.today, ty.start, ty.end, ctx.held, ctx.s) : 0
  const hour = Number(new Date().toLocaleString('en-SG', { hour: 'numeric', hour12: false, timeZone: 'Asia/Singapore' }))
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <div className="spread" style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>{greet}, {me.name.split(' ')[0]} 👋</h1>
        <span className="muted small">{ctx.s.termName}{ty ? ` · Year ${ty.index} · ${held} of ~${projected} meetings held` : ''}</span>
      </div>
      {isVm ? <Inbox /> : <ViewerHome />}
      <PipelineCounts counts={data.pipelineCounts} />
      {!flags.length && !ctx.meetings.length && (
        <div className="banner blue">Start by importing the form responses and uploading your minutes in <a href="#/upload">Upload</a>.</div>
      )}
    </>
  )
}

function Inbox() {
  const { me, ctx, flags, data, person, openProfile, message, run } = useApp()
  const people = data.people as Person[]
  const mineExists = people.some(p => p.buddy_email === me.email)
  const [owner, setOwner] = useState<'mine' | 'unassigned' | 'all'>(mineExists ? 'mine' : 'all')
  const [kind, setKind] = useState<'all' | 'intake' | 'attendance'>('all')
  const [kpi, setKpi] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [showHidden, setShowHidden] = useState(false)
  const reminder = uploadReminder(ctx)

  const rows = useMemo(() => flags.map(f => ({ f, p: person(f.personId) as Person, hidden: flagHidden(f, ctx) }))
    .filter(r => r.p)
    .map(r => ({ ...r, score: priority(r.f, r.p, ctx) }))
    .sort((a, b) => b.score - a.score), [flags, ctx, person])

  const visible = rows.filter(({ f, p, hidden }) =>
    !hidden &&
    (owner === 'all' || (owner === 'mine' ? p.buddy_email === me.email : !p.buddy_email)) &&
    (kind === 'all' || f.category === kind) &&
    (!kpi || KPI_GROUPS.find(g => g.key === kpi)!.codes.includes(f.code)))
  const hiddenRows = rows.filter(r => r.hidden)
  const key = (f: Flag) => `${f.personId}|${f.code}`

  const snooze = (f: Flag, until: string) => run(async () => {
    must(await sb.from('flag_state').upsert({ person_id: f.personId, code: f.code, snoozed_until: until, resolved_on: null }))
  }, `Snoozed until ${fmt(until)}`)
  const resolve = (f: Flag) => {
    const note = prompt('Resolve with a note (it reappears after the next minutes upload if still true):')
    if (note === null) return
    run(async () => {
      must(await sb.from('flag_state').upsert({ person_id: f.personId, code: f.code, resolved_on: ctx.today, resolved_by: me.email, note, snoozed_until: null }))
    }, 'Resolved')
  }
  const unhide = (f: Flag) => run(async () => { must(await sb.from('flag_state').delete().match({ person_id: f.personId, code: f.code })) })
  const markNoMeeting = (month: string) => run(() => saveSettings({ ...ctx.s, noMeetingSpecific: [...ctx.s.noMeetingSpecific, month] }), 'Marked as no meeting')

  return (
    <>
      {ctx.s.google.clientId && (ctx.s.google.sheetUrl || ctx.s.google.folderUrl) && (
        <div className="banner blue row">
          <span className="grow">Pull new sign-ups and minutes from Google Drive.</span>
          <a className="btn sm" href="#/upload?sync">Sync from Google</a>
        </div>
      )}
      {reminder && (
        <div className="banner row">
          <span className="grow">No minutes uploaded for the {fmt(reminder.date)} meeting yet.</span>
          <a className="btn sm" href="#/upload">Upload</a>
          <button className="btn sm" onClick={() => markNoMeeting(reminder.month)}>Mark no meeting</button>
        </div>
      )}
      <div className="kpis">
        {KPI_GROUPS.map(g => (
          <button key={g.key} className={`kpi ${kpi === g.key ? 'on' : ''}`} onClick={() => setKpi(kpi === g.key ? null : g.key)} aria-pressed={kpi === g.key}>
            <b>{rows.filter(r => !r.hidden && g.codes.includes(r.f.code)).length}</b><span>{g.label}</span>
          </button>
        ))}
      </div>
      {kpi && (
        <div className="banner blue row">
          <span className="grow">Showing only <b>{KPI_GROUPS.find(g => g.key === kpi)!.label}</b> ({visible.length} of {rows.filter(r => !r.hidden).length}).</span>
          <button className="btn sm" onClick={() => setKpi(null)}>Show all ✕</button>
        </div>
      )}
      <div className="spread" style={{ marginBottom: 10 }}>
        <div className="row">
          <div className="seg" role="group" aria-label="Owner">
            {(['mine', 'unassigned', 'all'] as const).map(o => <button key={o} className={owner === o ? 'on' : ''} onClick={() => setOwner(o)}>{o[0].toUpperCase() + o.slice(1)}</button>)}
          </div>
          <select value={kind} onChange={e => setKind(e.target.value as any)} style={{ width: 'auto' }} aria-label="Type">
            <option value="all">All types</option><option value="intake">Intake</option><option value="attendance">Attendance</option>
          </select>
        </div>
        <button className="btn primary" disabled={!selected.length}
          onClick={() => message(selected.map(k => { const [personId, code] = k.split('|'); return { personId, template: flags.find(f => f.personId === personId && f.code === code)?.template ?? null } }))}>
          Bulk message{selected.length ? ` (${selected.length})` : ''}
        </button>
      </div>
      <div className="card flush list">
        {!visible.length && <div className="item muted">Nothing to action here. 🎉</div>}
        {visible.map(({ f, p }) => {
          const claimed = p.claimed_by && p.claimed_by !== me.email && p.claimed_at && Date.now() - Date.parse(p.claimed_at) < ctx.s.claimHours * 3600e3
          return (
            <div className="item" key={key(f)}>
              <input type="checkbox" aria-label={`Select ${p.full_name}`} checked={selected.includes(key(f))}
                onChange={e => setSelected(e.target.checked ? [...selected, key(f)] : selected.filter(k => k !== key(f)))} />
              <span className="icon" role="img" aria-label={f.positive ? 'positive' : f.severity}>{f.positive ? '✨' : SEV_ICON[f.severity]}</span>
              <div className="grow body">
                <div className="grow">
                  <div className="row">
                    <button className="linkbtn" onClick={() => openProfile(p.id)}>{p.full_name}</button>
                    <RoleBadge title={p.role_title} />
                    {!p.role_title && p.stage && <span className="badge">{STAGE_LABEL[p.stage]}</span>}
                  </div>
                  <div className="small">{f.reason}</div>
                  <div className="small muted">
                    {p.buddy_email ? `Buddy: ${p.buddy_email.split('@')[0]}` : 'Unassigned'}
                    {claimed && <> · <b>{p.claimed_by!.split('@')[0]} is handling this</b> (since {new Date(p.claimed_at!).toLocaleString('en-SG', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })})</>}
                  </div>
                </div>
                <div className="actions">
                  <button className="btn sm primary" onClick={() => message([{ personId: p.id, template: f.template }])}>Message</button>
                  <select className="btn sm" style={{ width: 'auto', minHeight: 34 }} value="" aria-label="Snooze"
                    onChange={e => e.target.value && snooze(f, e.target.value)}>
                    <option value="">Snooze…</option>
                    <option value={addDays(ctx.today, 7)}>1 week</option>
                    <option value={addMonths(ctx.today, 1)}>1 month</option>
                    {ctx.s.nextMeeting > ctx.today && <option value={addDays(ctx.s.nextMeeting, 1)}>Until next meeting</option>}
                  </select>
                  <button className="btn sm" onClick={() => resolve(f)}>Resolve</button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {!!hiddenRows.length && (
        <div className="card">
          <button className="linkbtn" onClick={() => setShowHidden(!showHidden)}>{showHidden ? '▾' : '▸'} Snoozed / resolved ({hiddenRows.length})</button>
          {showHidden && hiddenRows.map(({ f, p, hidden }) => (
            <div key={key(f)} className="spread small" style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <span>{p.full_name}: {f.reason} <span className="badge">{hidden}</span></span>
              <button className="btn sm" onClick={() => unhide(f)}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function ViewerHome() {
  const { ctx, flags, person } = useApp()
  const ty = termYearOf(ctx.today, ctx.s)
  const yearMeetings = ty ? ctx.meetings.filter(m => m.date >= ty.start && m.date <= ty.end) : []
  let present = 0, expected = 0
  ctx.rowsByPerson.forEach(rows => rows.forEach(r => {
    if (!yearMeetings.some(m => m.id === r.meeting_id) || r.status === 'not_expected') return
    expected++; if (r.status === 'present') present++
  }))
  const grls = ctx.people.filter(p => ['grl', 'kob'].includes(roleCat(p.role_title)) && p.roster_joined_on && !p.roster_left_on)
  const st = ty ? grls.map(p => grlStats(p, ty, ctx).status) : []
  const att = flags.filter(f => f.category === 'attendance')
  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{yearMeetings.length}</b><span>Meetings held this year</span></div>
        <div className="kpi"><b>{expected ? Math.round((present / expected) * 100) : 0}%</b><span>Average turnout</span></div>
        <div className="kpi"><b>{st.filter(s => s === 'on_track').length} / {st.filter(s => s === 'watch' || s === 'at_limit').length} / {st.filter(s => s === 'not_met').length}</b><span>GRLs on track / nudge / below 50%</span></div>
        <div className="kpi"><b>{ctx.people.filter(p => roleCat(p.role_title) === 'observer' && !p.roster_left_on).length}</b><span>Observers in progress</span></div>
      </div>
      <div className="card flush list">
        {!att.length && <div className="item muted">No attendance flags.</div>}
        {att.map(f => {
          const p = person(f.personId)!
          return (
            <div className="item" key={f.personId + f.code}>
              <span className="icon" aria-hidden>{f.positive ? '✨' : SEV_ICON[f.severity]}</span>
              <div className="grow"><div className="row"><b>{p.full_name}</b><RoleBadge title={p.role_title} /></div><div className="small">{f.reason}</div></div>
            </div>
          )
        })}
      </div>
    </>
  )
}

function PipelineCounts({ counts }: { counts: { stage: string; off_ramp: string | null; n: number }[] }) {
  if (!counts.length) return null
  const active: Record<string, number> = {}, off: Record<string, number> = {}
  for (const c of counts) {
    const bucket = c.off_ramp ? off : active
    const k = c.off_ramp ?? c.stage
    bucket[k] = (bucket[k] ?? 0) + c.n
  }
  const order = Object.keys(STAGE_LABEL)
  return (
    <div className="card">
      <h3>Pipeline</h3>
      <div className="row">{order.filter(k => active[k]).map(k => <span key={k} className="badge blue">{STAGE_LABEL[k]}: {active[k]}</span>)}</div>
      {!!Object.keys(off).length && <div className="row small muted" style={{ marginTop: 8 }}>Off-ramp: {order.filter(k => off[k]).map(k => `${STAGE_LABEL[k]} ${off[k]}`).join(' · ')}</div>}
    </div>
  )
}
