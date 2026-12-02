// tasks-rail.jsx — the Tasks page's list of lists (mockup A's rail; a drawer on a phone): the smart views with
// their counts, then the Planner weeks, newest first, with how many tasks are still open in each.
import React from 'react'
import { smartView, weekList, weekKeyMonday } from '@nexusmd/core'

const VIEWS = [
  { id: 'today', label: 'Today' },
  { id: 'overdue', label: 'Overdue', bad: true },
  { id: 'upcoming', label: 'Upcoming', sub: '7 days' },
  { id: 'inbox', label: 'Inbox', sub: 'no week' },
  { id: 'done', label: 'Done', noCount: true },
]

const shortDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** 'W49 · this week' or 'W48 · 23 Nov' (the Monday). */
export function weekName(week, currentWeek) {
  const w = `W${week.slice(-2).replace(/^0/, '')}`
  return { label: w, sub: week === currentWeek ? 'this week' : shortDate(weekKeyMonday(week)) }
}

export function TasksRail({ tasks, today, currentWeek, list, onPick, onDropTask }) {
  const weeks = weekList(tasks, currentWeek)
  const item = (id, label, sub, count, bad) => (
    <button key={id} type="button" className={'tk-ri' + (list === id ? ' on' : '')} aria-current={list === id ? 'true' : undefined} onClick={() => onPick(id)}
      {...(onDropTask && (id === 'inbox' || id.startsWith('week:')) ? {
        onDragOver: e => e.preventDefault(),
        onDrop: e => { e.preventDefault(); const t = e.dataTransfer.getData('text/x-task-id'); if (t) onDropTask(t, id === 'inbox' ? null : id.slice(5)) },
      } : {})}>
      <span className="tk-ri-l">{label}{sub && <small> · {sub}</small>}</span>
      {count != null && <span className={'tk-cnt' + (bad && count ? ' bad' : '')}>{count || ''}</span>}
    </button>
  )
  return (
    <nav className="tk-rail" aria-label="Task lists">
      <div className="tk-cap">Views</div>
      {VIEWS.map(v => item(v.id, v.label, v.sub, v.noCount ? null : smartView(tasks, v.id, today).length, v.bad))}
      <div className="tk-cap">Planner weeks <i>open</i></div>
      {weeks.map(w => { const n = weekName(w.week, currentWeek); return item('week:' + w.week, n.label, n.sub, w.open) })}
    </nav>
  )
}
