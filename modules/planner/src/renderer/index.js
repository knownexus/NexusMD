import { PlannerApp } from './planner-app.jsx'
import { DesktopPlannerPrefsCard, DesktopConfidentialCard } from './planner-settings.jsx'
import { buildEmptyPlannerData, getYearWeekForOffset } from '@nexusmd/core'
import { loadWeekPlanner, saveWeekPlanner } from '@nexusmd/ui'

// Changes this week where it is stored, not in the Planner's working copy: that may hold another week, or nothing. A Planner
// already open reads the week again when it is next shown.
function updateThisWeek(updater) {
  const { year, week } = getYearWeekForOffset(0)
  const saved = loadWeekPlanner(year, week)
  const data = saved?.data || buildEmptyPlannerData()
  saveWeekPlanner(year, week, typeof updater === 'function' ? updater(data) : updater, saved?.themes || {})
}

// What the shell gets from the Planner app (see apps/desktop/src/shell/modules.js).
//   views           view id -> component, rendered as <View adapters={...} host={...} />
//   settingsPanels  tab id -> panel the app puts into that Settings tab
//   activate        registers what this app offers other apps:
//                     planner.updateData(fn)   change this week's data, like setState
//                                              (e.g. the Dashboard's Quick note)
export default {
  id: 'planner',
  views: { planner: PlannerApp },
  settingsPanels: { planner: DesktopPlannerPrefsCard, confidential: DesktopConfidentialCard },
  activate(host) {
    host.capabilities.provide('planner.updateData', updateThisWeek)
  },
}
