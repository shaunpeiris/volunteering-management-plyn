import { useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { must, sb } from '../lib/db'
import { ALL_TITLES, roleCat } from '../lib/minutes'
import { normalise } from '../lib/names'
import { grlStats, isActive, observerStats, termYearOf } from '../lib/rules'
import type { Person } from '../lib/types'
import { STAGES } from '../lib/types'
import { Field, Modal, RoleBadge, STAGE_LABEL } from '../ui'

export default function People() {
  const { data, ctx, flags, me, openProfile } = useApp()
  const people = data.people as Person[]
  const [q, setQ] = useState('')
  const [role, setRole] = useState('all')
  const [stage, setStage] = useState('all')
  const [extra, setExtra] = useState('all')
  const [adding, setAdding] = useState(false)
  const ty = termYearOf(ctx.today, ctx.s)

  const list = people.filter(p => {
    const nq = normalise(q)
    if (nq && !normalise([p.full_name, p.preferred_name, ...p.aliases, p.phone, p.email].join(' ')).includes(nq)) return false
    const cat = roleCat(p.role_title), active = isActive(p, ctx.today)
    if (role === 'left' ? !p.roster_left_on : role === 'none' ? !!p.role_title : role !== 'all' && (cat !== role || !active)) return false
    if (stage !== 'all' && (p.off_ramp ?? p.stage) !== stage) return false
    if (extra === 'flagged' && !flags.some(f => f.personId === p.id)) return false
    if (extra === 'mine' && p.buddy_email !== me.email) return false
    if (extra === 'unassigned' && p.buddy_email) return false
    if (extra === 'long_term' && !['long_term', 'both'].includes(p.commitment_pref)) return false
    return true
  }).sort((a, b) => a.full_name.localeCompare(b.full_name))

  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>People <span className="muted small">({list.length})</span></h1>
        <button className="btn primary" onClick={() => setAdding(true)}>Add person</button>
      </div>
      <div className="grid2" style={{ marginBottom: 12 }}>
        <input type="search" placeholder="Search name, phone, emailâ€¦" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <select value={role} onChange={e => setRole(e.target.value)} aria-label="Role">
            <option value="all">All roles</option><option value="kob">KOBs</option><option value="grl">GRLs</option>
            <option value="observer">Observers</option><option value="grm">GRMs</option><option value="none">No role (sign-ups)</option><option value="left">Left</option>
          </select>
          <select value={stage} onChange={e => setStage(e.target.value)} aria-label="Stage">
            <option value="all">All stages</option>
            {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={extra} onChange={e => setExtra(e.target.value)} aria-label="Filter">
            <option value="all">Everyone</option><option value="flagged">Has a flag</option><option value="mine">My buddies</option>
            <option value="unassigned">No buddy</option><option value="long_term">Wants long-term</option>
          </select>
        </div>
      </div>
      <div className="card flush list">
        {!list.length && <div className="item muted">No one matches.</div>}
        {list.map(p => {
          const cat = roleCat(p.role_title)
          const g = ty && (cat === 'grl' || cat === 'kob') ? grlStats(p, ty, ctx) : null
          const o = cat === 'observer' ? observerStats(p, ctx) : null
          const last = ctx.contactsByPerson.get(p.id)?.[0]
          const nFlags = flags.filter(f => f.personId === p.id).length
          return (
            <div className="item" key={p.id}>
              <div className="grow body">
                <div className="grow">
                  <div className="row">
                    <button className="linkbtn" onClick={() => openProfile(p.id)}>{p.full_name}</button>
                    <RoleBadge title={p.role_title} />
                    {(p.off_ramp || (p.stage && !p.role_title)) && <span className="badge">{STAGE_LABEL[p.off_ramp ?? p.stage!]}</span>}
                    {p.roster_left_on && <span className="badge red">Left</span>}
                    {nFlags > 0 && <span className="badge amber">{nFlags} flag{nFlags > 1 ? 's' : ''}</span>}
                  </div>
                  <div className="small muted">
                    {last ? `Last contact ${fmt(last.at.slice(0, 10))}${last.sender_name ? ` by ${last.sender_name}` : ''}` : p.stage ? 'Not contacted' : ''}
                    {p.buddy_email && ` Â· Buddy ${p.buddy_email.split('@')[0]}`}
                  </div>
                </div>
                {g && g.H > 0 && (
                  <div className="row small" title="Attended / held this year">
                    <div className="bar"><i style={{ width: `${(g.A / g.H) * 100}%` }} /></div>
                    {g.A}/{g.H} Â· {g.missesLeft >= 0 ? `${g.missesLeft} misses left` : 'below 50%'}
                  </div>
                )}
                {o && o.start && <div className="small">{o.attended}/{ctx.s.observerRequired} Â· ends {fmt(o.end)}{o.provisional ? ' (prov.)' : ''}</div>}
              </div>
            </div>
          )
        })}
      </div>
      {adding && <AddPerson onClose={() => setAdding(false)} />}
    </>
  )
}

function AddPerson({ onClose }: { onClose: () => void }) {
  const { run, ctx, openProfile } = useApp()
  const [f, setF] = useState({ full_name: '', role_title: '', roster_joined_on: '', phone: '', stage: '' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = () => run(async () => {
    const row = must(await sb.from('person').insert({
      full_name: f.full_name.trim(), role_title: f.role_title || null, phone: f.phone || null, stage: f.stage || null,
      roster_joined_on: f.role_title ? f.roster_joined_on || ctx.today : null,
    }).select('id').single())!
    onClose()
    openProfile(row.id)
  }, 'Person added')
  return (
    <Modal title="Add person" onClose={onClose}>
      <div className="stack">
        <Field label="Full name"><input value={f.full_name} onChange={set('full_name')} autoFocus /></Field>
        <div className="grid2">
          <Field label="Role (if on the roster)">
            <select value={f.role_title} onChange={set('role_title')}><option value="">â€” none â€”</option>{ALL_TITLES.map(t => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Expected at meetings from"><input type="date" value={f.roster_joined_on} onChange={set('roster_joined_on')} disabled={!f.role_title} /></Field>
          <Field label="Phone"><input type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Pipeline stage">
            <select value={f.stage} onChange={set('stage')}><option value="">â€” none â€”</option>{STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
          </Field>
        </div>
        <button className="btn primary" disabled={!f.full_name.trim()} onClick={save}>Add</button>
      </div>
    </Modal>
  )
}
