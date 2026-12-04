// tasks/quick-add.js — the shortcuts typed into a quick-add line: the Planner's p1–p4 and due:, plus a week (w49 /
// inbox) and a repeat (daily, every mon, every 2 weeks…). Recognised tokens are taken out of the title.
import { PL_PRIOS, qaParseDue, plFmtYmd } from '../planner/index.js'
import { weekKey, weekKeyMonday } from './model.js'

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const UNITS = { day: 'day', days: 'day', week: 'week', weeks: 'week', month: 'month', months: 'month' }

// 'wNN' as the week of that number nearest to the current one (w1 typed in late December is next year's): an existing
// week within half a year, which every number has except a w53 in years without one (then it stays in the title).
const NEAR = 27 * 7 * 86400000
function nearestWeek(text, currentWeek) {
  const m = text.match(/\sw(\d{1,2})(?=\s)/i)
  if (!m) return null
  const n = Number(m[1]), year = Number(String(currentWeek).slice(0, 4))
  if (!(n >= 1 && n <= 53) || !year) return null
  const here = weekKeyMonday(currentWeek).getTime()
  let best = null
  for (const y of [year - 1, year, year + 1]) {
    const key = `${y}-W${String(n).padStart(2, '0')}`
    if (weekKey(weekKeyMonday(key)) !== key) continue
    const d = Math.abs(weekKeyMonday(key).getTime() - here)
    if (d <= NEAR && (!best || d < best.d)) best = { week: key, d }
  }
  return best ? { week: best.week, token: m[0] } : null
}

/** { title, priority?, due?, week?, repeat? } from a quick-add line; keys are absent when not given. */
export function parseQuickAdd(text, { today, currentWeek }) {
  const out = {}
  let rest = ` ${String(text || '')} `
  const take = (re, fn) => { const m = rest.match(re); if (m) { fn(m); rest = rest.replace(m[0], ' ') } }

  take(/\sp([1-4])(?=\s)/i, m => { out.priority = PL_PRIOS[Number(m[1])] })
  take(/\sdue:(\S+)(?=\s)/i, m => { const d = qaParseDue(m[1]); if (d) out.due = d })
  const near = nearestWeek(rest, currentWeek)
  if (near) { out.week = near.week; rest = rest.replace(near.token, ' ') }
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
