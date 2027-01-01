// use-new-since-visit.js — how many items were new when the page was opened, for its "since your last visit" banner. The
// items are marked seen as soon as the page shows, so the number is taken once per visit: on opening, and each time a page
// kept open behind another screen comes back to the front (`active` turns true).
import React from 'react'

export function useNewSinceVisit(newIds, active = true) {
  const [visit, setVisit] = React.useState(() => ({ active, count: active ? newIds.size : 0 }))
  if (visit.active !== active) setVisit({ active, count: active ? newIds.size : 0 })
  return { count: visit.count, dismiss: () => setVisit(v => ({ ...v, count: 0 })) }
}
