// tasks-banner.jsx — after the Planner's task rows were moved into tasks: what was moved and merged, with a Review
// of each merge and Split to undo one (the log keeps the rows each merged task came from).
import React from 'react'
import { splitMerge } from '@nexusmd/core'
import { PlModal } from '../planner-chips.jsx'
import { Icon } from '../icons.jsx'
import { tasksStore, useTasks } from './tasks-store.js'
import { loadMigrationLog, saveMigrationLog, isBannerDismissed, dismissBanner } from './tasks-storage.js'

const wLabel = (week) => `W${week.slice(-2).replace(/^0/, '')}`

// Merged tasks still in the store: { taskId, title, weeks }.
function mergesOf(log, tasks) {
  const by = new Map()
  for (const e of log) { if (!by.has(e.taskId)) by.set(e.taskId, []); by.get(e.taskId).push(e) }
  const ids = new Set(tasks.map(t => t.id))
  return [...by].filter(([id, es]) => es.length > 1 && ids.has(id))
    .map(([taskId, es]) => {
      const t = tasks.find(x => x.id === taskId)
      // A confidential task's title stays hidden here, as it is everywhere without the Planner password.
      const title = t?.confidential ? 'Locked task' : (t?.title || es[0].row?.task || '')
      return { taskId, title, weeks: es.map(e => e.week) }
    })
}

export function TasksBanner({ store = tasksStore }) {
  const tasks = useTasks(store)
  const [log, setLog] = React.useState(() => loadMigrationLog())
  const [hidden, setHidden] = React.useState(() => isBannerDismissed())
  const [review, setReview] = React.useState(false)
  if (hidden || !log.length) return null

  const moved = new Set(log.map(e => e.taskId)).size
  const weeks = new Set(log.map(e => e.week)).size
  const merged = log.length - moved
  const merges = mergesOf(log, tasks)

  const split = (taskId) => {
    store.replaceAll(splitMerge(store.getTasks(), log, taskId))
    const next = log.map(e => (e.taskId === taskId ? { ...e, taskId: `m-${e.week}-${e.rowId}` } : e))
    saveMigrationLog(next)
    setLog(next)
  }

  return (
    <div className="tk-banner" role="status">
      <Icon name="info" size={14}/>
      <span>Moved {moved} task{moved !== 1 ? 's' : ''} from {weeks} week{weeks !== 1 ? 's' : ''} · merged {merged} carried cop{merged !== 1 ? 'ies' : 'y'} ·{' '}</span>
      {merges.length > 0 && <button type="button" className="tk-link" onClick={() => setReview(true)}>Review</button>}
      <span className="tk-sp"/>
      <button type="button" className="btn icon ghost sm" aria-label="Dismiss" onClick={() => { dismissBanner(); setHidden(true) }}><Icon name="x" size={12}/></button>
      <PlModal open={review} onClose={() => setReview(false)} icon="list" title="Merged tasks"
        sub="Copies carried from week to week were merged into one task. Split one to get the separate tasks back.">
        {merges.length === 0 && <div className="tk-empty">Nothing left to review.</div>}
        {merges.map(m => (
          <div key={m.taskId} className="tk-merge">
            <div className="tk-merge-t"><div>{m.title}</div><small>{m.weeks.map(wLabel).join(' · ')}</small></div>
            <button type="button" className="btn sm" onClick={() => split(m.taskId)}>Split</button>
          </div>
        ))}
      </PlModal>
    </div>
  )
}
