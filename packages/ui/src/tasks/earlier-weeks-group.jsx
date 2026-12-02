// earlier-weeks-group.jsx — under the current week's tasks (in the Planner and on the Tasks page): the tasks still
// open from earlier weeks, each with its week, and Move to this week. This replaces carrying task rows over.
import React from 'react'
import { earlierOpen, sortTasks } from '@nexusmd/core'
import { PrioChip, DueLabel } from '../planner-chips.jsx'

export function EarlierWeeksGroup({ tasks, week, today, onMove, onOpen, isLocked = () => false }) {
  const [open, setOpen] = React.useState(false)
  const list = sortTasks(earlierOpen(tasks || [], week), today)
  if (!list.length) return null
  return (
    <div className="tk-earlier">
      <button type="button" className="tk-earlier-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="tk-caret">{open ? '▾' : '▸'}</span>
        <span>Still open from earlier weeks ({list.length})</span>
      </button>
      {open && list.map(t => (
        <div key={t.id} className="tk-earlier-row">
          <span className="tk-wk">{`W${t.week.slice(-2)}`}</span>
          {isLocked(t)
            ? <span className="tk-earlier-title tk-locked">Locked task</span>
            : <button type="button" className="tk-earlier-title" onClick={() => onOpen(t.id)}>{t.title || '(untitled)'}</button>}
          {t.priority && <PrioChip value={t.priority} readOnly/>}
          <DueLabel value={t.due} status={t.status}/>
          <button type="button" className="btn sm ghost" onClick={() => onMove(t.id)}>Move to this week</button>
        </div>
      ))}
    </div>
  )
}
