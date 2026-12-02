// tasks-view.jsx — the Tasks page (mockup A, "Workspace"): a rail of lists, the chosen list, and the open task.
// On a phone the rail is a drawer opened from the header and the task opens as its own screen.
import React from 'react'
import { weekKey, weekKeyMonday, listTasks, sortTasks, isOpen, earlierOpen } from '@nexusmd/core'
import { Segmented } from '../segmented.jsx'
import { Icon } from '../icons.jsx'
import { tasksStore, useTasks } from './tasks-store.js'
import { TasksRail, weekName } from './tasks-rail.jsx'
import { TasksList } from './tasks-list.jsx'
import { EarlierWeeksGroup } from './earlier-weeks-group.jsx'
import { TaskDetail } from './task-detail.jsx'

const { useState, useEffect, useMemo } = React

const NARROW = '(max-width: 899px)'
function useNarrow() {
  const mq = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW) : null)
  const [narrow, setNarrow] = useState(() => !!mq()?.matches)
  useEffect(() => {
    const m = mq()
    if (!m?.addEventListener) return undefined
    const on = (e) => setNarrow(e.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return narrow
}

const VIEW_TITLES = { today: 'Today', overdue: 'Overdue', upcoming: 'Upcoming · next 7 days', inbox: 'Inbox', done: 'Done' }
const shortDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

function listTitle(list, currentWeek) {
  if (!list.startsWith('week:')) return { crumb: 'Views', title: VIEW_TITLES[list] || '' }
  const week = list.slice(5)
  const mon = weekKeyMonday(week), sun = new Date(mon); sun.setDate(mon.getDate() + 6)
  const n = weekName(week, currentWeek)
  return { crumb: `Planner weeks › ${n.label}`, title: `${week === currentWeek ? 'This week' : n.label} · ${shortDate(mon)} – ${shortDate(sun)}` }
}

// Where a link (window.NexusMDNav, set by the host on navigation) asks the page to open.
function takeNav(tasks) {
  const nav = typeof window !== 'undefined' ? window.NexusMDNav : null
  if (!nav || nav.view !== 'tasks') return null
  const f = nav.pendingFilter || {}
  const t = f.taskId ? tasks.find(x => x.id === f.taskId) : null
  if (t) return { list: t.week ? 'week:' + t.week : (isOpen(t) ? 'inbox' : 'done'), selectedId: t.id, filter: isOpen(t) ? 'open' : 'all' }
  if (f.list) return { list: f.list }
  return {}
}

export function TasksView({ store = tasksStore }) {
  const tasks = useTasks(store)
  const today = new Date()
  const currentWeek = weekKey(today)
  const narrow = useNarrow()
  const [nav] = useState(() => takeNav(store.getTasks()))
  const [list, setList] = useState(nav?.list || 'week:' + currentWeek)
  const [filter, setFilter] = useState(nav?.filter || 'open')
  const [selectedId, setSelectedId] = useState(nav?.selectedId || null)
  const [drawer, setDrawer] = useState(false)

  useEffect(() => { if (nav) window.NexusMDNav = null }, [nav])

  const isWeek = list.startsWith('week:')
  const filterable = isWeek || list === 'inbox'
  const shown = useMemo(() => sortTasks(listTasks(tasks, list, filterable ? filter : 'open', today), today), [tasks, list, filter])
  const { crumb, title } = listTitle(list, currentWeek)
  const isCurrent = list === 'week:' + currentWeek
  const openCount = isWeek ? listTasks(tasks, list, 'open', today).length : null
  const doneCount = isWeek ? listTasks(tasks, list, 'done', today).length : null

  const pick = (id) => { setList(id); setSelectedId(null); setDrawer(false) }
  const toggle = (t) => store.setStatus(t.id, t.status === 'Done' ? 'To Do' : 'Done')
  const defaultWeek = isWeek ? list.slice(5) : null
  const addTask = () => { const t = store.add({ title: '', week: defaultWeek }); setSelectedId(t.id) }
  const toPlanner = (filter) => {
    window.dispatchEvent(new CustomEvent('nexusmd:navigate', { detail: { view: 'planner', filter } }))
    window.dispatchEvent(new CustomEvent('helm:navigate', { detail: { view: 'planner', filter } }))
  }
  const openInPlanner = () => toPlanner({ week: list.slice(5) })
  const selected = selectedId ? tasks.find(t => t.id === selectedId) || null : null
  const detail = selected && (
    <TaskDetail key={selected.id} task={selected} store={store} onClose={() => setSelectedId(null)}
      onOpenPlanner={t => toPlanner({ week: t.week, taskId: t.id })}/>
  )
  const showRail = !narrow || drawer

  return (
    <div className={'tk-page' + (narrow ? ' narrow' : '')}>
      <div className="tk-top">
        {narrow && <button type="button" className="btn icon ghost sm" aria-label="Lists" onClick={() => setDrawer(true)}><Icon name="list" size={15}/></button>}
        <span className="tk-brand">Tasks</span>
        {narrow && <button type="button" className="tk-picker" onClick={() => setDrawer(true)}>{title.split(' · ')[0]} ▾</button>}
        {!narrow && filterable && (
          <Segmented size="sm" ariaLabel="Show" value={filter} onChange={setFilter}
            options={[{ id: 'open', label: 'Open' }, { id: 'done', label: 'Done' }, { id: 'all', label: 'All' }]}/>
        )}
        <span className="tk-sp"/>
        {!narrow && <button type="button" className="btn sm primary" onClick={addTask}><Icon name="plus" size={13}/> New task</button>}
      </div>
      {narrow && selected ? (
        <div className="tk-body tk-det-screen">
          <div className="tk-det-back">
            <button type="button" className="tk-link" onClick={() => setSelectedId(null)}>‹ Back to {title.split(' · ')[0]}</button>
          </div>
          {detail}
        </div>
      ) : (
      <div className="tk-body">
        {showRail && (
          <>
            {narrow && <div className="tk-dim" onClick={() => setDrawer(false)}/>}
            <div className={narrow ? 'tk-drawer' : 'tk-rail-col'}>
              <TasksRail tasks={tasks} today={today} currentWeek={currentWeek} list={list} onPick={pick}/>
            </div>
          </>
        )}
        <section className="tk-main">
          <div className="tk-mh">
            <div className="tk-crumb">{crumb}</div>
            <h2 className="tk-title">{title}</h2>
            {isWeek && (
              <div className="tk-meta">
                {openCount} open · {doneCount} done · <button type="button" className="tk-link" onClick={openInPlanner}>Open in Planner</button>
              </div>
            )}
            {narrow && filterable && (
              <Segmented size="sm" ariaLabel="Show" value={filter} onChange={setFilter}
                options={[{ id: 'open', label: 'Open' }, { id: 'done', label: 'Done' }, { id: 'all', label: 'All' }]}/>
            )}
          </div>
          <TasksList tasks={shown} selectedId={selectedId} onSelect={setSelectedId} onToggle={toggle}
            weekTag={!isWeek} empty={list === 'done' ? 'Nothing done yet.' : 'Nothing here.'}/>
          {isCurrent && filter !== 'done' && earlierOpen(tasks, currentWeek).length > 0 && (
            <EarlierWeeksGroup tasks={tasks} week={currentWeek} today={today}
              onMove={id => store.setWeek(id, currentWeek)} onOpen={setSelectedId}/>
          )}
        </section>
        {!narrow && (
          <aside className="tk-det-col" aria-label="Task">
            {detail || <div className="tk-det-empty">Select a task to see it here.</div>}
          </aside>
        )}
      </div>
      )}
      {narrow && !selected && <button type="button" className="tk-fab" onClick={addTask}><Icon name="plus" size={14}/> Task</button>}
    </div>
  )
}
