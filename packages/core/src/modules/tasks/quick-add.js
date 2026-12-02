// tasks/quick-add.js — the shortcuts typed into a quick-add line: the Planner's p1–p4 and due:, plus a week (w49 /
// inbox) and a repeat (daily, every mon, every 2 weeks…). Recognised tokens are taken out of the title.
import { PL_PRIOS, qaParseDue, plFmtYmd } from '../planner/index.js'

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const UNITS = { day: 'day', days: 'day', week: 'week', weeks: 'week', month: 'month', months: 'month' }

/** { title, priority?, due?, week?, repeat? } from a quick-add line; keys are absent when not given. */
export function parseQuickAdd(text, { today, currentWeek }) {
  const out = {}
  let rest = ` ${String(text || '')} `
  const take = (re, fn) => { const m = rest.match(re); if (m) { fn(m); rest = rest.replace(m[0], ' ') } }

  take(/\sp([1-4])(?=\s)/i, m => { out.priority = PL_PRIOS[Number(m[1])] })
  take(/\sdue:(\S+)(?=\s)/i, m => { const d = qaParseDue(m[1]); if (d) out.due = d })
  take(/\sw(\d{1,2})(?=\s)/i, m => {
    const n = Number(m[1])
    if (n >= 1 && n <= 53) out.week = `${String(currentWeek).slice(0, 4)}-W${String(n).padStart(2, '0')}`
  })
  take(/\sinbox(?=\s)/i, () => { out.week = null })
  take(/\s(daily|weekly|monthly)(?=\s)/i, m => { out.repeat = { every: 1, unit: { daily: 'day', weekly: 'week', monthly: 'month' }[m[1].toLowerCase()] } })
  take(/\severy\s+(\d+)\s+(days?|weeks?|months?)(?=\s)/i, m => { out.repeat = { every: Math.max(1, Number(m[1])), unit: UNITS[m[2].toLowerCase()] } })
  take(/\severy\s+(day|week|month)(?=\s)/i, m => { out.repeat = { every: 1, unit: m[1].toLowerCase() } })
  take(/\severy\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*(?=\s)/i, m => {
    out.repeat = { every: 1, unit: 'week' }
    if (!out.due) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      let delta = (DAYS.indexOf(m[1].toLowerCase()) - d.getDay() + 7) % 7
      if (delta === 0) delta = 7
      d.setDate(d.getDate() + delta)
      out.due = plFmtYmd(d)
    }
  })

  out.title = rest.replace(/\s+/g, ' ').trim()
  return out
}
