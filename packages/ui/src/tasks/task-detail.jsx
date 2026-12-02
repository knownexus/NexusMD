// task-detail.jsx — one task, open (mockup A's right panel; its own screen on a phone). Every change is saved at once.
import React from 'react'
import { PL_PRIOS, PLANNER_SECTIONS, weekKey, weekKeyMonday, rendererLog, ignore } from '@nexusmd/core'
import { Icon } from '../icons.jsx'
import { toast } from '../toast.jsx'
import { NotesButton, RowNotesModal } from '../planner/planner-notes.jsx'
import { weekName } from './tasks-rail.jsx'
import { getTaskNotifier } from './task-reminders.js'

const log = rendererLog('tasks', 'detail')
const STATUSES = ['To Do', 'In Progress', 'Blocked', 'Done', 'Deferred']
const CATEGORIES = PLANNER_SECTIONS.find(s => s.id === 'tasks').cols.find(c => c.k === 'category').o
const UNITS = [['day', 'days'], ['week', 'weeks'], ['month', 'months']]
const newStepId = () => 's' + Date.now() + Math.random().toString(36).slice(2, 6)

// The weeks offered when changing a task's week: four back to eight ahead, and the task's own if it is outside them.
function weekOptions(current) {
  const out = []
  const mon = weekKeyMonday(weekKey(new Date()))
  for (let i = -4; i <= 8; i++) { const d = new Date(mon); d.setDate(d.getDate() + i * 7); out.push(weekKey(d)) }
  if (current && !out.includes(current)) out.push(current)
  return out.sort().reverse()
}

function repeatChoice(r) {
  if (!r) return 'never'
  if (r.every === 1) return r.unit
  return 'custom'
}

function Steps({ steps, onChange }) {
  const [text, setText] = React.useState('')
  const [drag, setDrag] = React.useState(null)
  const done = steps.filter(s => s.done).length
  const set = (id, p) => onChange(steps.map(s => (s.id === id ? { ...s, ...p } : s)))
  const add = () => { const t = text.trim(); if (!t) return; onChange([...steps, { id: newStepId(), text: t, done: false }]); setText('') }
  const drop = (overId) => {
    if (!drag || drag === overId) return
    const moving = steps.find(s => s.id === drag)
    const rest = steps.filter(s => s.id !== drag)
    const at = rest.findIndex(s => s.id === overId)
    onChange([...rest.slice(0, at), moving, ...rest.slice(at)])
    setDrag(null)
  }
  return (
    <div className="tk-box">
      <div className="tk-box-h">Steps · {done} of {steps.length}</div>
      {steps.map(s => (
        <div key={s.id} className="tk-step" draggable onDragStart={() => setDrag(s.id)} onDragOver={e => e.preventDefault()} onDrop={() => drop(s.id)}>
          <button type="button" role="checkbox" aria-checked={s.done} aria-label={s.text} className={'tk-cb sm' + (s.done ? ' done' : '')} onClick={() => set(s.id, { done: !s.done })}/>
          <input className={'tk-step-t' + (s.done ? ' dn' : '')} value={s.text} onChange={e => set(s.id, { text: e.target.value })} aria-label={`Step: ${s.text}`}/>
          <button type="button" className="btn icon ghost sm" aria-label={`Delete step ${s.text}`} onClick={() => onChange(steps.filter(x => x.id !== s.id))}><Icon name="x" size={11}/></button>
        </div>
      ))}
      <input className="tk-step-add" placeholder="+ Add a step" aria-label="Add a step" value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} onBlur={add}/>
    </div>
  )
}

export function TaskDetail({ task: t, store, onClose, onOpenPlanner }) {
  const [notesOpen, setNotesOpen] = React.useState(false)
  // Whether reminders can show here: asked of the platform's notifier (see task-reminders.js).
  const notifier = getTaskNotifier()
  const [perm, setPerm] = React.useState(null)
  React.useEffect(() => {
    let live = true
    Promise.resolve(notifier?.permission?.()).then(p => { if (live && p) setPerm(p) }).catch(err => ignore(log, 'whether notifications are allowed could not be read, so nothing is said about it', err))
    return () => { live = false }
  }, [notifier])
  const setRemind = (at) => {
    up({ remind: at ? { at } : null })
    if (at && perm === 'prompt' && notifier?.request) Promise.resolve(notifier.request()).then(p => p && setPerm(p)).catch(err => ignore(log, 'notification permission could not be asked for; the reminder is kept', err, 'warn'))
  }
  const up = (patch) => store.update(t.id, patch)
  const currentWeek = weekKey(new Date())
  const choice = repeatChoice(t.repeat)
  const setRepeat = (v) => {
    if (v === 'never') up({ repeat: null })
    else if (v === 'custom') up({ repeat: { every: Math.max(2, t.repeat?.every || 2), unit: t.repeat?.unit || 'week' } })
    else up({ repeat: { every: 1, unit: v } })
  }
  const remove = () => {
    const undo = store.remove(t.id)
    toast('Task deleted', 'info', { action: { label: 'Undo', onClick: undo }, duration: 5000 })
    onClose?.()
  }
  const notes = Array.isArray(t.notes) ? t.notes : []

  return (
    <div className="tk-det">
      <div className="tk-det-id">{[t.week ? weekName(t.week, currentWeek).label : 'Inbox', t.category].filter(Boolean).join(' · ')}</div>
      <input className="tk-det-title" aria-label="Title" value={t.title} placeholder="Task title" onChange={e => up({ title: e.target.value })} autoFocus={!t.title}/>
      <div className="tk-stbtns" role="group" aria-label="Status">
        {STATUSES.map(s => (
          <button key={s} type="button" aria-pressed={t.status === s} className={t.status === s ? 'on' : ''} onClick={() => store.setStatus(t.id, s)}>{s}</button>
        ))}
      </div>
      <dl className="tk-kv">
        <dt><label htmlFor="tk-due">Due</label></dt>
        <dd><input id="tk-due" type="date" value={t.due || ''} onChange={e => up({ due: e.target.value })}/></dd>
        <dt><label htmlFor="tk-remind">Reminder</label></dt>
        <dd>
          <input id="tk-remind" type="time" disabled={!t.due} value={t.remind?.at || ''} onChange={e => setRemind(e.target.value)}/>
          {perm === 'denied'
            ? <span className="tk-note">Notifications are off for NexusMD{notifier?.openSettings && <> · <button type="button" className="tk-link" onClick={() => notifier.openSettings()}>Settings</button></>}</span>
            : notifier?.whileOpen && <span className="tk-note">Only while NexusMD is open</span>}
        </dd>
        <dt><label htmlFor="tk-prio">Priority</label></dt>
        <dd>
          <select id="tk-prio" value={t.priority || ''} onChange={e => up({ priority: e.target.value })}>
            {PL_PRIOS.map(p => <option key={p} value={p}>{p || '—'}</option>)}
          </select>
        </dd>
        <dt><label htmlFor="tk-cat">Category</label></dt>
        <dd>
          <select id="tk-cat" value={t.category || ''} onChange={e => up({ category: e.target.value })}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c || '—'}</option>)}
          </select>
        </dd>
        <dt><label htmlFor="tk-week">Week</label></dt>
        <dd className="tk-week">
          <select id="tk-week" value={t.week || ''} onChange={e => store.setWeek(t.id, e.target.value || null)}>
            <option value="">Inbox (no week)</option>
            {weekOptions(t.week).map(w => { const n = weekName(w, currentWeek); return <option key={w} value={w}>{n.label} · {n.sub}</option> })}
          </select>
          {t.week && <button type="button" className="tk-link" onClick={() => store.setWeek(t.id, null)}>Remove from week</button>}
        </dd>
        <dt><label htmlFor="tk-rep">Repeats</label></dt>
        <dd>
          <select id="tk-rep" value={choice} onChange={e => setRepeat(e.target.value)}>
            <option value="never">Never</option>
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
            <option value="custom">Every…</option>
          </select>
          {choice === 'custom' && (
            <span className="tk-rep-custom">
              <input type="number" min="1" aria-label="Repeat every" value={t.repeat.every}
                onChange={e => up({ repeat: { ...t.repeat, every: Math.max(1, Number(e.target.value) || 1) } })}/>
              <select aria-label="Repeat unit" value={t.repeat.unit} onChange={e => up({ repeat: { ...t.repeat, unit: e.target.value } })}>
                {UNITS.map(([u, l]) => <option key={u} value={u}>{l}</option>)}
              </select>
            </span>
          )}
        </dd>
      </dl>
      <Steps steps={t.steps || []} onChange={steps => up({ steps })}/>
      <div className="tk-det-actions">
        <NotesButton hasNotes={notes.length > 0} count={notes.length} onClick={() => setNotesOpen(true)}/>
        {t.week && onOpenPlanner && <button type="button" className="btn sm ghost" onClick={() => onOpenPlanner(t)}>Open in Planner</button>}
        <span className="tk-sp"/>
        <button type="button" className="btn sm ghost tk-danger" aria-label="Delete task" onClick={remove}><Icon name="trash" size={12}/> Delete</button>
      </div>
      <RowNotesModal open={notesOpen} onClose={() => setNotesOpen(false)} title={t.title || 'Task'} sub="Task notes" notes={notes} onChange={n => up({ notes: n })}/>
    </div>
  )
}
