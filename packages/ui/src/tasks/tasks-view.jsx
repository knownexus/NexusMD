// tasks-view.jsx — the Tasks page (mockup A, "Workspace"): a rail of lists, the chosen list, and the open task.
// On a phone the rail is a drawer opened from the header and the task opens as its own screen.
import React from 'react'
import { weekKey, weekKeyMonday, listTasks, sortTasks, isOpen, earlierOpen, searchTasks, parseQuickAdd, PL_PRIOS } from '@nexusmd/core'
import { Segmented } from '../segmented.jsx'
import { Icon } from '../icons.jsx'
import { tasksStore, useTasks } from './tasks-store.js'
import { TasksRail, weekName } from './tasks-rail.jsx'
import { TasksList } from './tasks-list.jsx'
import { EarlierWeeksGroup } from './earlier-weeks-group.jsx'
import { TaskDetail } from './task-detail.jsx'
import { TasksQuickAdd } from './tasks-quick-add.jsx'
import { TasksBanner } from './tasks-banner.jsx'
import { tasksDamaged, startNewTaskList } from './tasks-storage.js'
import { ConfidentialUnlockModal } from '../planner/planner-modals.jsx'

const { useState, useEffect, useMemo, useRef } = React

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
  return navFor(tasks, nav.pendingFilter, nav.action)
}
function navFor(tasks, filter, navAction) {
  const nav = { action: navAction }
  const f = filter || {}
  const action = nav.action || null
  const t = f.taskId ? tasks.find(x => x.id === f.taskId) : null
  if (t) return { list: t.week ? 'week:' + t.week : (isOpen(t) ? 'inbox' : 'done'), selectedId: t.id, filter: isOpen(t) ? 'open' : 'all', action }
  if (f.list) return { list: f.list, action }
  return { action }
}

// Search results across every list, grouped by week (Inbox first, then newest week first).
function SearchResults({ tasks, query, currentWeek, today, selectedId, isLocked, onSelect, onToggle, onUnlock }) {
  const found = searchTasks(tasks.filter(t => !isLocked(t)), query)
  const groups = new Map()
  for (const t of sortTasks(found, today)) {
    const k = t.week || ''
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : b.localeCompare(a)))
  if (!keys.length) return <div className="tk-empty">No tasks match “{query.trim()}”.</div>
  return keys.map(k => {
    const n = k ? weekName(k, currentWeek) : null
    return (
      <div key={k || 'inbox'} className="tk-sr-group">
        <h3 className="tk-sr-h">{n ? `${n.label} · ${n.sub}` : 'Inbox'}</h3>
        <TasksList tasks={groups.get(k)} selectedId={selectedId} onSelect={onSelect} onToggle={onToggle} isLocked={isLocked} onUnlock={onUnlock}
          label={n ? `Results in ${n.label}` : 'Results in the Inbox'}/>
      </div>
    )
  })
}

// `active` is false while another screen is in front (the desktop shell keeps this one mounted, hidden).
export function TasksView({ store = tasksStore, active = true, visible = active, narrow: narrowPane = false }) {
  const tasks = useTasks(store)
  const today = new Date()
  const currentWeek = weekKey(today)
  const narrowWindow = useNarrow()
  const narrow = narrowWindow || narrowPane
  const [nav] = useState(() => takeNav(store.getTasks()))
  const [list, setList] = useState(nav?.list || 'week:' + currentWeek)
  const [filter, setFilter] = useState(nav?.filter || 'open')
  const [selectedId, setSelectedId] = useState(nav?.selectedId || null)
  const [drawer, setDrawer] = useState(false)
  const [query, setQuery] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [unlockOpen, setUnlockOpen] = useState(false)
  const searchRef = useRef(null)
  // Confidential tasks stay hidden behind the Planner's password until it is given on this page.
  const isLocked = (t) => !!t.confidential && !unlocked
  const activeRef = useRef(active)
  activeRef.current = active
  useEffect(() => { if (!visible) { setUnlocked(false); setUnlockOpen(false) } }, [visible]) // hidden counts as left; beside another screen does not

  useEffect(() => {
    if (!nav) return
    window.NexusMDNav = null
    if (nav.action === 'new-task') keyState.current.addTask()
  }, [nav])
  // The widget's "More options" while this page is already open (the app fires this after navigating).
  useEffect(() => {
    const on = (e) => {
      if (e?.detail?.action !== 'new-task') return
      if (window.NexusMDNav?.action === 'new-task') window.NexusMDNav = null // taken here, so a later visit does not add another
      keyState.current.addTask()
    }
    window.addEventListener('helm:widget-action', on)
    return () => window.removeEventListener('helm:widget-action', on)
  }, [])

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
  // A task made by New task / n that is left with no title is removed when another is opened or the detail closes.
  const draftRef = useRef(null)
  const addTask = () => { const t = store.add({ title: '', week: defaultWeek }); draftRef.current = t.id; setSelectedId(t.id) }
  const shownRef = useRef(selectedId) // the task open at the last render: a draft is dropped only once it was open and is left
  useEffect(() => {
    const draft = draftRef.current, was = shownRef.current
    shownRef.current = selectedId
    if (!draft || was !== draft || selectedId === draft) return
    draftRef.current = null
    const t = store.getTasks().find(x => x.id === draft)
    if (t && !String(t.title || '').trim()) store.remove(draft)
  }, [selectedId, store])
  // A link to a task while this page is already open (a reminder tapped, the widget's "Open in NexusMD").
  useEffect(() => {
    const on = (e) => {
      const d = e?.detail
      if (!d || d.view !== 'tasks' || !d.filter?.taskId) return
      const n = navFor(store.getTasks(), d.filter)
      if (!n.selectedId) return
      setList(n.list); setFilter(n.filter); setSelectedId(n.selectedId); setDrawer(false)
      window.NexusMDNav = null // taken here, so a later visit does not open it again
    }
    window.addEventListener('nexusmd:navigate', on)
    window.addEventListener('helm:navigate', on)
    return () => { window.removeEventListener('nexusmd:navigate', on); window.removeEventListener('helm:navigate', on) }
  }, [store])
  // Any link while this page is already open, on the desktop: the shell puts it in window.NexusMDNav, then says so.
  useEffect(() => {
    const on = () => {
      const n = takeNav(store.getTasks())
      if (!n) return
      window.NexusMDNav = null
      if (n.list) { setList(n.list); setFilter(n.filter || 'open'); setSelectedId(n.selectedId || null); setDrawer(false); setQuery('') }
      if (n.action === 'new-task') keyState.current.addTask()
    }
    window.addEventListener('nexusmd:nav-link', on)
    return () => window.removeEventListener('nexusmd:nav-link', on)
  }, [store])
  const quickAdd = (text) => {
    const parsed = parseQuickAdd(text, { today, currentWeek })
    store.add({ ...parsed, week: 'week' in parsed ? parsed.week : defaultWeek })
  }
  const dropOnRow = (id, beforeId) => store.reorder(id, beforeId)
  const dropOnList = (id, week) => store.setWeek(id, week)

  // Keys (not while typing in a field): n new, / search, j/k move, x Done, 1–4 priority, Esc close.
  const keyState = useRef({})
  keyState.current = { shown, selectedId, addTask }
  useEffect(() => {
    if (!active) return undefined
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      const { shown: rows, selectedId: sel, addTask: add } = keyState.current
      const at = rows.findIndex(t => t.id === sel)
      const cur = at >= 0 ? rows[at] : null
      if (e.key === 'n') { e.preventDefault(); add() }
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
      else if (e.key === 'j' && rows.length) setSelectedId(rows[Math.min(rows.length - 1, at + 1)].id)
      else if (e.key === 'k' && rows.length) setSelectedId(rows[Math.max(0, at - 1)].id)
      else if (e.key === 'x' && cur) store.setStatus(cur.id, cur.status === 'Done' ? 'To Do' : 'Done')
      else if (/^[1-4]$/.test(e.key) && cur) store.update(cur.id, { priority: PL_PRIOS[Number(e.key)] })
      else if (e.key === 'Escape') setSelectedId(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [store, active])
  const toPlanner = (filter) => {
    window.dispatchEvent(new CustomEvent('nexusmd:navigate', { detail: { view: 'planner', filter } }))
    window.dispatchEvent(new CustomEvent('helm:navigate', { detail: { view: 'planner', filter } }))
  }
  const openInPlanner = () => toPlanner({ week: list.slice(5) })
  const found = selectedId ? tasks.find(t => t.id === selectedId) || null : null
  const selected = found && !isLocked(found) ? found : null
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
        <input ref={searchRef} className="tk-search" type="search" aria-label="Search tasks" placeholder="Search tasks…" value={query} onChange={e => setQuery(e.target.value)}/>
        {!narrow && <button type="button" className="btn sm primary" onClick={addTask}><Icon name="plus" size={13}/> New task</button>}
      </div>
      {tasksDamaged() && (
        <div className="tk-banner tk-banner-bad" role="alert">
          <span>Your saved tasks could not be read, so none are shown. A copy was kept. Changes are not saved until you start a new list.</span>
          <span className="tk-sp"/>
          <button type="button" className="btn sm" onClick={() => { startNewTaskList(); store.reload() }}>Start a new list</button>
        </div>
      )}
      <TasksBanner store={store}/>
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
              <TasksRail tasks={tasks} today={today} currentWeek={currentWeek} list={list} onPick={pick} onDropTask={dropOnList}/>
            </div>
          </>
        )}
        {query.trim() ? (
          <section className="tk-main" role="region" aria-label="Search results">
            <SearchResults tasks={tasks} query={query} currentWeek={currentWeek} today={today} selectedId={selectedId}
              isLocked={isLocked} onSelect={setSelectedId} onToggle={toggle} onUnlock={() => setUnlockOpen(true)}/>
          </section>
        ) : (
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
          {list !== 'done' && <TasksQuickAdd placeholder={isWeek ? `Add a task to ${weekName(list.slice(5), currentWeek).label}…` : 'Add a task…'} onAdd={quickAdd}/>}
          <TasksList tasks={shown} selectedId={selectedId} onSelect={setSelectedId} onToggle={toggle} isLocked={isLocked}
            onUnlock={() => setUnlockOpen(true)} onDropOn={isWeek || list === 'inbox' ? dropOnRow : undefined}
            weekTag={!isWeek} empty={list === 'done' ? 'Nothing done yet.' : 'Nothing here.'}/>
          {isCurrent && filter !== 'done' && earlierOpen(tasks, currentWeek).length > 0 && (
            <EarlierWeeksGroup tasks={tasks} week={currentWeek} today={today} isLocked={isLocked}
              onMove={id => store.setWeek(id, currentWeek)} onOpen={setSelectedId}/>
          )}
        </section>
        )}
        {!narrow && (
          <aside className="tk-det-col" aria-label="Task">
            {detail || <div className="tk-det-empty">Select a task to see it here.</div>}
          </aside>
        )}
      </div>
      )}
      {narrow && !selected && <button type="button" className="tk-fab" onClick={addTask}><Icon name="plus" size={14}/> Task</button>}
      <ConfidentialUnlockModal open={unlockOpen} onClose={() => setUnlockOpen(false)} onUnlocked={() => { if (activeRef.current) setUnlocked(true) }}/>
    </div>
  )
}
