import { tasksStore, navigateToTasks } from '@nexusmd/ui'
import { TasksApp } from './tasks-app.jsx'

// What the shell gets from the Tasks app (see apps/desktop/src/shell/modules.js).
//   activate registers what this app offers other apps:
//     tasks.list(filter?)        the tasks, optionally filtered by a predicate
//     tasks.add(partial)         a new task (returns it)
//     tasks.update(id, patch)    change a task
//     tasks.setWeek(id, week)    move a task to a week ('YYYY-Www') or the Inbox (null)
//     tasks.remove(id)           delete a task (returns an undo function)
//     tasks.open(id)             show a task on the Tasks page
export default {
  id: 'tasks',
  views: { tasks: TasksApp },
  activate(host) {
    const c = host.capabilities
    c.provide('tasks.list', (filter) => { const all = tasksStore.getTasks(); return typeof filter === 'function' ? all.filter(filter) : all })
    c.provide('tasks.add', (partial) => tasksStore.add(partial))
    c.provide('tasks.update', (id, patch) => tasksStore.update(id, patch))
    c.provide('tasks.setWeek', (id, week) => tasksStore.setWeek(id, week))
    c.provide('tasks.remove', (id) => tasksStore.remove(id))
    c.provide('tasks.open', (id) => navigateToTasks({ taskId: id }))
  },
}
