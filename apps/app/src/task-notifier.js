// task-notifier.js — task reminders as Android notifications (@capacitor/local-notifications), so they show when the
// app is closed. The tasks store tells it what to schedule (see startTaskReminders in @nexusmd/ui); each sync replaces
// the task reminders scheduled before. Other notifications the app schedules are left alone (extra.kind).
import { rendererLog, ignore } from '@nexusmd/core'

const log = rendererLog('app', 'task-notifier')
const KIND = 'task'
const word = (display) => (display === 'prompt-with-rationale' ? 'prompt' : display || 'prompt')

export function capacitorNotifier(LN) {
  return {
    async sync(reminders) {
      try {
        const pending = (await LN.getPending())?.notifications || []
        const ours = pending.filter(n => n?.extra?.kind === KIND).map(n => ({ id: n.id }))
        if (ours.length) await LN.cancel({ notifications: ours })
        if (!reminders.length) return
        await LN.schedule({
          notifications: reminders.map(r => ({
            id: r.nid, title: r.title, body: r.body,
            schedule: { at: r.at, allowWhileIdle: true },
            extra: { kind: KIND, taskId: r.taskId },
          })),
        })
      } catch (err) {
        ignore(log, 'the task reminders could not be scheduled on this phone; they are tried again on the next change', err, 'warn')
      }
    },
    async permission() {
      try { return word((await LN.checkPermissions())?.display) } catch (err) { ignore(log, 'notification permission could not be read here', err); return 'unsupported' }
    },
    async request() {
      try { return word((await LN.requestPermissions())?.display) } catch (err) { ignore(log, 'notification permission could not be asked for here', err, 'warn'); return 'unsupported' }
    },
  }
}

/** Calls open(taskId) when a task reminder is tapped. Returns the listener handle. */
export function listenForReminderTaps(LN, open) {
  return LN.addListener('localNotificationActionPerformed', (e) => {
    const extra = e?.notification?.extra
    if (extra?.kind === KIND && extra.taskId) open(extra.taskId)
  })
}
