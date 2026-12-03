import { useState } from 'react'
import { useApp } from '../App'
import { fmt } from '../lib/dates'
import { saveSettings } from '../lib/db'
import { render, templateText, TEMPLATES } from '../lib/messaging'

const SAMPLE = {
  first_name: 'Alex', meetings_attended: 1, meetings_held: 4, misses_left: 2,
  next_meeting_date: 'Thu, 7 Jan 2027', next_brief_date: 'Thu, 7 Jan 2027', observer_meetings_left: 2, window_end_date: '12 Mar 2027',
}

export default function Messages() {
  const [tab, setTab] = useState<'history' | 'templates'>('history')
  return (
    <>
      <h1>Messages</h1>
      <div className="tabs">
        <button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Sent history</button>
        <button className={tab === 'templates' ? 'on' : ''} onClick={() => setTab('templates')}>Templates</button>
      </div>
      {tab === 'history' ? <History /> : <Templates />}
    </>
  )
}

function History() {
  const { data, person, openProfile } = useApp()
  const [sender, setSender] = useState('all')
  const [outcome, setOutcome] = useState('all')
  const senders = [...new Set(data.contacts.map(c => c.sender_name || c.user_email || '?'))].sort()
  const list = [...data.contacts].sort((a, b) => b.at.localeCompare(a.at))
    .filter(c => (sender === 'all' || (c.sender_name || c.user_email || '?') === sender) && (outcome === 'all' || c.outcome === outcome))
    .slice(0, 300)
  return (
    <>
      <div className="row" style={{ marginBottom: 12, flexWrap: 'nowrap' }}>
        <select value={sender} onChange={e => setSender(e.target.value)} aria-label="Sender"><option value="all">All senders</option>{senders.map(s => <option key={s}>{s}</option>)}</select>
        <select value={outcome} onChange={e => setOutcome(e.target.value)} aria-label="Outcome">
          <option value="all">All outcomes</option>{['sent', 'replied', 'no_reply', 'interested', 'declined', 'follow_up'].map(o => <option key={o} value={o}>{o.replace('_', ' ')}</option>)}
        </select>
      </div>
      <div className="card flush list">
        {!list.length && <div className="item muted">No contacts logged yet.</div>}
        {list.map(c => (
          <div className="item small" key={c.id}>
            <div className="grow">
              <button className="linkbtn" onClick={() => openProfile(c.person_id)}>{person(c.person_id)?.full_name ?? '?'}</button>
              <div className="muted">{fmt(c.at.slice(0, 10))} · {c.sender_name || c.user_email || '?'}{c.channel ? ` · ${c.channel}` : ''}{c.template_key ? ` · ${TEMPLATES[c.template_key]?.name ?? c.template_key}` : ''}</div>
              {c.note && <div className="muted">{c.note}</div>}
            </div>
            <span className={`badge ${c.outcome === 'replied' || c.outcome === 'interested' ? 'green' : c.outcome === 'declined' ? 'red' : ''}`}>{c.outcome.replace('_', ' ')}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function Templates() {
  const { ctx, isAdmin, run, me } = useApp()
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const save = (key: string, value: string | null) => run(async () => {
    const templates = { ...ctx.s.templates }
    if (value === null) delete templates[key]; else templates[key] = value
    await saveSettings({ ...ctx.s, templates })
    setEditing(null)
  }, 'Template saved')
  return (
    <>
      <p className="small muted">Previews use your name ({me.name}) as the sender; change it in Settings. Placeholders: {'{first_name} {sender_name} {meetings_attended} {meetings_held} {misses_left} {next_meeting_date} {next_brief_date} {observer_meetings_left} {window_end_date} {telegram_channel} {telegram_group} {pa_form_link} {faq_link}'}</p>
      {Object.entries(TEMPLATES).map(([k, t]) => (
        <div className="card" key={k}>
          <div className="spread"><h3 style={{ margin: 0 }}>{t.name}{ctx.s.templates[k] && <span className="badge blue" style={{ marginLeft: 8 }}>edited</span>}</h3>
            {isAdmin && editing !== k && <button className="btn sm" onClick={() => { setEditing(k); setText(templateText(k, ctx.s)) }}>Edit</button>}
          </div>
          {editing === k ? (
            <div className="stack" style={{ marginTop: 10 }}>
              <textarea value={text} onChange={e => setText(e.target.value)} rows={8} />
              <div className="row">
                <button className="btn primary" onClick={() => save(k, text)}>Save</button>
                {ctx.s.templates[k] && <button className="btn" onClick={() => save(k, null)}>Reset to default</button>}
                <button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          ) : <pre className="msg small" style={{ marginTop: 10 }}>{render(templateText(k, ctx.s), { ...SAMPLE, sender_name: me.name, ...ctx.s.links }).text}</pre>}
        </div>
      ))}
    </>
  )
}
