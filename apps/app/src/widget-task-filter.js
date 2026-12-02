// widget-task-filter.js — the Tasks widget's filter, as TaskFilter.java applies it on the phone (the widget filters
// the snapshot itself, so changing the filter needs no app run). Keep the two in step: native-contract.test.js checks
// the Java names every filter and label.
export const TASK_FILTERS = [
  { id: 'today', label: 'Today + overdue' },
  { id: 'week', label: 'This week' },
  { id: 'open', label: 'All open' },
  { id: 'inbox', label: 'Inbox' },
]

const known = (f) => TASK_FILTERS.some(x => x.id === f)
export const taskFilterLabel = (f) => TASK_FILTERS.find(x => x.id === (known(f) ? f : 'today')).label

/**
 * Whether the widget lists a task (snapshot item { due, week }) under a filter. ctx: today 'YYYY-MM-DD', thisWeek
 * 'YYYY-Www', weekStart/weekEnd the Monday and Sunday of this week. An unknown filter is 'today'.
 */
export function keepTask(filter, item, { today, thisWeek, weekStart, weekEnd }) {
  const due = item?.due || '', week = item?.week || ''
  switch (known(filter) ? filter : 'today') {
    case 'week': return week === thisWeek || (due !== '' && due >= weekStart && due <= weekEnd)
    case 'open': return true
    case 'inbox': return week === ''
    default: return due !== '' && due <= today
  }
}
