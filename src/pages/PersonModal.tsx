import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { roleCat } from '../lib/minutes'
import { GRL_LABEL, grlStats, OBS_LABEL, observerProgress, observerStats, termRange } from '../lib/rules'
import { INTEREST_LABEL, sheetCellLink, STATUS_LABEL, wantsGrl } from '../lib/signups'
import { Modal, RoleBadge } from '../ui'

export type PersonRef = { memberId?: string; signupKey?: string }
const STATUS_TEXT = { present: 'Present', absent_apologies: 'Absent with apologies', absent: 'Not listed (absent)', not_expected: 'Not expected' }

export default function PersonModal({ ref_, onClose }: { ref_: PersonRef; onClose: () => void }) {
  const { s, ctx, cache, member, signups, events, message } = useApp()
  const signup = ref_.signupKey ? signups.find(x => x.key === ref_.signupKey) : signups.find(x => x.memberId && x.memberId === ref_.memberId)
  const p = member(ref_.memberId ?? signup?.memberId ?? '')
  const name = p?.full_name ?? signup?.name ?? 'Unknown'
  const rows = p ? ctx.rowsByPerson.get(p.id) ?? [] : []
  const cat = roleCat(p?.role_title)
  const personKey = p?.id ?? (signup ? `signup:${signup.key}` : '')
  const myEvents = events.filter(e => e.people.has(personKey))
  const link = signup && sheetCellLink(s.google.sheetUrl, signup.latest.rowNumber, cache.sheet?.colOf.contacted ?? cache.sheet?.colOf.contactedBy)

  return (
    <Modal title={name} onClose={onClose}>
      <div className="row" style={{ marginBottom: 12 }}>
        {p && <RoleBadge title={p.role_title} />}
        {p?.roster_left_on && <span className="badge">Not listed since {fmt(p.roster_left_on)}</span>}
        {p && p.spellings.length > 1 && <span className="badge" title="Spelled differently in different minutes">Also written: {p.spellings.filter(x => x !== p.full_name).join(', ')}</span>}
        {signup && <span className={`badge ${wantsGrl(signup.interest) ? 'blue' : ''}`}>{INTEREST_LABEL[signup.interest]}</span>}
        {signup && !(p && ['observer', 'grl'].includes(signup.stage) && !signup.offRamp) && <span className="badge">{STATUS_LABEL[signup.offRamp ?? signup.stage]}</span>}
      </div>
      {p && signup && signup.similarLink && (
        <div className="banner small">The sign-up "{signup.name}" was matched to "{p.full_name}" in the minutes by a similar name. If that's not the same person, ignore the sign-up details below.</div>
      )}
      <div className="row" style={{ marginBottom: 16 }}>
        {signup?.phone
          ? <button className="btn primary" onClick={() => { onClose(); message({ name: p?.nick ?? signup.name, phone: signup.phone, phoneFrom: signup.name, template: signup.flag?.template ?? null, memberId: p?.id ?? null }) }}>Message</button>
          : <span className="small muted">No phone number: {signup ? 'none in the response sheet' : 'not in the response sheet'}.</span>}
        {link && <a className="btn" href={link} target="_blank" rel="noreferrer">Update in sheet</a>}
      </div>
      {signup?.flag && <div className={`banner small ${signup.flag.severity === 'critical' ? 'red' : ''}`}>{signup.flag.reason}</div>}

      <section className="card">
        <h3>Meeting attendance ({s.termName})</h3>
        {!p ? <p className="small muted" style={{ margin: 0 }}>Not found in any meeting minutes this term.</p> : (
          <>
            {(cat === 'grl' || cat === 'kob') && (() => {
              const g = grlStats(p, termRange(s), ctx)
              return <div className="small"><b>{GRL_LABEL[g.status]}</b> · attended {g.A} of {g.H} meetings held so far{g.closed ? ' (term ended)' : ` · about ${g.P} meetings expected this term, needs ${g.required} · ${Math.max(0, g.missesLeft)} more misses allowed`}</div>
            })()}
            {cat === 'observer' && (() => {
              const o = observerStats(p, ctx)
              return <div className="small">Observer: <b>{OBS_LABEL[o.status]}</b> · {observerProgress(o.attended, s.observerRequired)}{o.start ? ` · ${s.observerWindowMonths}-month window ${fmt(o.start)} to ${fmt(o.end)} (from their first meeting as Observer)` : ''}</div>
            })()}
            <div className="scroll"><table style={{ marginTop: 10 }}>
              <thead><tr><th>Meeting</th><th>Attendance</th><th>Role</th></tr></thead>
              <tbody>
                {[...rows].reverse().map(r => (
                  <tr key={r.meeting_id}>
                    <td>{fmt(r.date, true)}</td>
                    <td className={r.status === 'present' ? 'p' : r.status === 'absent_apologies' ? 'awa' : 'a'}>{STATUS_TEXT[r.status]}</td>
                    <td>{r.role_title}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        )}
      </section>

      <section className="card">
        <h3>Events in charge of ({myEvents.length})</h3>
        {!myEvents.length && <p className="small muted" style={{ margin: 0 }}>Not named on any project slide.</p>}
        {myEvents.map(e => (
          <div key={e.key} className="small" style={{ marginBottom: 6 }}>
            <b>{e.name}</b>{e.date ? ` · ${fmt(e.date)}` : ''}{e.aka.length ? <span className="muted"> (also called {e.aka.join(', ')})</span> : null}
            <div className="muted">Named on the slide: {e.people.get(personKey)}</div>
          </div>
        ))}
      </section>

      {signup && (
        <section className="card">
          <h3>Sign-up form{signup.rows.length > 1 ? ` (signed up ${signup.rows.length} times; latest shown)` : ''}</h3>
          <dl className="small" style={{ margin: 0 }}>
            {signup.latest.cells.map(([h, v], i) => (
              <div key={i} style={{ marginBottom: 6 }}><dt className="muted">{h}</dt><dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{v}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </Modal>
  )
}
