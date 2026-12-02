// tasks-list.jsx — the rows of one list on the Tasks page: tick box, title (with steps, repeat and reminder under
// it), priority, status and due date. A row is selected to open it in the detail.
import React from 'react'
import { PrioChip, DueLabel } from '../planner-chips.jsx'

export const STATUS_TONE = { 'To Do': 'var(--text-subtle)', 'In Progress': 'var(--info)', Blocked: 'var(--danger)', Done: 'var(--success)', Deferred: 'var(--text-muted)' }

const REPEAT_WORD = { day: 'day', week: 'week', month: 'month' }
function subLine(t) {
  const out = []
  const steps = t.steps || []
  if (steps.length) out.push(`${steps.filter(s => s.done).length}/${steps.length} steps`)
  if (t.repeat) out.push(`↻ every ${t.repeat.every > 1 ? `${t.repeat.every} ${REPEAT_WORD[t.repeat.unit]}s` : REPEAT_WORD[t.repeat.unit]}`)
  if (t.remind?.at) out.push(`⏰ ${t.remind.at}`)
  if (t.category) out.push(t.category)
  return out.join(' · ')
}

export function TaskRow({ task: t, selected, locked, onSelect, onToggle, weekTag, onUnlock, onDropOn }) {
  const done = t.status === 'Done'
  if (locked) {
    return (
      <li className="tk-row tk-locked-row" aria-selected={false} onClick={onUnlock}>
        <span className="tk-cb" aria-hidden="true"/>
        <span className="tk-t tk-locked">🔒 Locked task</span>
      </li>
    )
  }
  const sub = subLine(t)
  return (
    <li className={'tk-row' + (selected ? ' sel' : '')} aria-selected={!!selected} onClick={() => onSelect(t.id)}
      draggable onDragStart={e => { e.dataTransfer.setData('text/x-task-id', t.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={onDropOn ? e => e.preventDefault() : undefined}
      onDrop={onDropOn ? e => { e.preventDefault(); const id = e.dataTransfer.getData('text/x-task-id'); if (id && id !== t.id) onDropOn(id, t.id) } : undefined}>
      <button type="button" role="checkbox" aria-checked={done} aria-label={`Done: ${t.title || 'Untitled'}`}
        className={'tk-cb' + (done ? ' done' : '')} onClick={e => { e.stopPropagation(); onToggle(t) }}/>
      <span className={'tk-t' + (done ? ' dn' : '')}>
        <span className="tk-tt">{t.title || <i className="tk-untitled">Untitled</i>}</span>
        {sub && <span className="tk-s">{sub}</span>}
      </span>
      {weekTag && t.week && <span className="tk-wk">{`W${t.week.slice(-2)}`}</span>}
      {t.priority ? <PrioChip value={t.priority} readOnly/> : <span className="tk-chip-gap"/>}
      <span className="tk-st"><span className="tk-dot" style={{ background: STATUS_TONE[t.status] || 'var(--text-subtle)' }}/>{t.status}</span>
      <span className="tk-due">{t.due ? <DueLabel value={t.due} status={t.status}/> : null}</span>
    </li>
  )
}

export function TasksList({ tasks, selectedId, isLocked = () => false, onSelect, onToggle, weekTag, empty = 'Nothing here.', onUnlock, onDropOn, label = 'Tasks' }) {
  return (
    <ul className="tk-list" aria-label={label}>
      {tasks.length === 0 && <li className="tk-empty">{empty}</li>}
      {tasks.map(t => (
        <TaskRow key={t.id} task={t} selected={t.id === selectedId} locked={isLocked(t)} onSelect={onSelect} onToggle={onToggle} weekTag={weekTag} onUnlock={onUnlock} onDropOn={onDropOn}/>
      ))}
    </ul>
  )
}
