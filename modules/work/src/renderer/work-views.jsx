import React from 'react'
import { core, nextHiddenIds } from '@nexusmd/core'
import {
  useNexusData, DashboardView, WorkItemsView, PRView, BuildsView, TestsView, TeamView, TriageView, useProfile,
} from '@nexusmd/ui'
import { linkAdapter, usePersistedState } from '@nexusmd/shell-sdk'
import { isAdoConfigured } from './ado-client.js'
import { isJiraActive } from './jira-client.js'
import { isGithubConfigured } from './github-client.js'
import { NotConfigured } from './not-configured.jsx'
import { useWork } from './work-context.js'
import { useOffScreens } from './work-screens.js'
import { HomeWidgets } from './home-widgets.jsx'

// Stable fallback so fullRoster (a memo dependency) doesn't change identity every render.
const EMPTY = []

// The people the screens show: the roster from the data, minus people removed in the Team screen,
// plus the ones added there. The Team screen itself lists removed people too (to restore them).
// Lists (lists-view.jsx) uses it for its owner picker.
export function useTeamRoster(data) {
  const [customTeam, setCustomTeam] = usePersistedState('nexusmd.team.custom', EMPTY)
  const [removedIds, setRemovedIds] = usePersistedState('nexusmd.team.removed', EMPTY)
  // Rebuild the snapshot so hidden/restored people apply immediately: from the screen that changed them, once it is stored
  // (usePersistedState's own effect runs before this one).
  const rebuild = React.useRef(false)
  React.useEffect(() => {
    if (!rebuild.current) return
    rebuild.current = false
    core._emit?.('data:updated')
  }, [removedIds])

  // data.TEAM is already filtered by hidden people; TEAM_ALL is the full roster.
  const fullRoster = data.TEAM_ALL || data.TEAM || EMPTY
  const effectiveTeam = React.useMemo(() => {
    const base = fullRoster.filter(m => !removedIds.includes(m.id))
    const existingIds = new Set(base.map(m => m.id))
    return [...base, ...customTeam.filter(m => !existingIds.has(m.id))]
  }, [fullRoster, customTeam, removedIds])
  const teamViewTeam = React.useMemo(() => {
    const existingIds = new Set(fullRoster.map(m => m.id))
    return [...fullRoster, ...customTeam.filter(m => !existingIds.has(m.id))]
  }, [fullRoster, customTeam])

  const handleTeamChange = (newTeam) => {
    const baseIds = new Set(fullRoster.map(m => m.id))
    const newCustom = newTeam.filter(m => !baseIds.has(m.id))
    const newRemoved = nextHiddenIds(removedIds, fullRoster, newTeam)
    setCustomTeam(newCustom)
    // No rebuild for a change that leaves the same people hidden.
    if (newRemoved.length !== removedIds.length || newRemoved.some(id => !removedIds.includes(id))) {
      rebuild.current = true
      setRemovedIds(newRemoved)
    }
  }

  return { effectiveTeam, teamViewTeam, handleTeamChange }
}

// Manual profiles don't require a service to be set up; the others need any one of the three.
function useConfigured() {
  const { activeProfile } = useProfile() || {}
  return activeProfile?.type === 'manual'
    || (() => { try { return isAdoConfigured() || isJiraActive() || isGithubConfigured() } catch { return false } })()
}

export function DashboardApp({ host, tweaks, setTweak, active = true }) {
  const { data } = useNexusData()
  const { openItem, openPR, newItemIds } = useWork()
  const configured = useConfigured()
  const { activeProfile } = useProfile() || {}
  const { effectiveTeam } = useTeamRoster(data)
  const [needsMeCriteria] = usePersistedState('nexusmd.pr.needsMeCriteria', { votes: [0], includeDrafts: false })
  const [acknowledgedBuilds] = usePersistedState('nexusmd.builds.acknowledged', [])
  const [acknowledgedTests] = usePersistedState('nexusmd.tests.acknowledged', [])
  const [widgetWidths, setWidgetWidths] = usePersistedState('nexusmd.dash.widgetWidths', {})
  const [widgetHeights, setWidgetHeights] = usePersistedState('nexusmd.dash.widgetHeights', {})
  const offViews = useOffScreens()

  if (!configured) return <NotConfigured type={activeProfile?.type} />
  const acknowledgedSet = new Set([...acknowledgedBuilds, ...acknowledgedTests])
  const { capabilities } = host
  return (
    <>
    <DashboardView
      onOpenItem={openItem} onOpenPR={openPR}
      widgetOrder={tweaks.widgetOrder} setWidgetOrder={arr => setTweak('widgetOrder', arr)}
      widgetWidths={widgetWidths} setWidgetWidths={setWidgetWidths}
      widgetHeights={widgetHeights} setWidgetHeights={setWidgetHeights}
      needsMeCriteria={needsMeCriteria}
      setPlannerData={capabilities.has('planner.updateData') ? (updater => capabilities.call('planner.updateData', updater)) : undefined}
      quickLinks={tweaks.quickLinks || []}
      density={tweaks.density}
      team={effectiveTeam}
      acknowledgedSet={acknowledgedSet}
      offViews={offViews}
      hiddenParts={Array.isArray(tweaks.dashHiddenParts) ? tweaks.dashHiddenParts : []}
      setHiddenParts={arr => setTweak('dashHiddenParts', arr)}
      // One grid for the built-in cards and the added widgets, each moved and resized, a layout per screen.
      renderWidgets={(cards, { hidden } = {}) => (
        <HomeWidgets active={active} host={host} tweaks={tweaks} setTweak={setTweak} team={effectiveTeam} needsMeCriteria={needsMeCriteria}
          cards={cards} hidden={hidden} widgetWidths={widgetWidths} widgetHeights={widgetHeights} />
      )}
    />
    </>
  )
}

export function WorkItemsApp({ active = true, visible = active }) {
  const { data } = useNexusData()
  const { openItem, newItemIds, localItems, setItems } = useWork()
  const { effectiveTeam } = useTeamRoster(data)
  const items = localItems ?? (data.WORK_ITEMS || [])
  return (
    <WorkItemsView
      items={items}
      setItems={setItems}
      onOpen={openItem}
      onCreate={() => { window.dispatchEvent(new CustomEvent('nexusmd:create-wi', { detail: {} })) }}
      team={effectiveTeam}
      newItemIds={newItemIds.work}
      active={active} visible={visible}
    />
  )
}

export function PullRequestsApp({ active = true, visible = active }) {
  const { data } = useNexusData()
  const { openPR, newItemIds } = useWork()
  const [needsMeCriteria, setNeedsMeCriteria] = usePersistedState('nexusmd.pr.needsMeCriteria', { votes: [0], includeDrafts: false })
  return (
    <PRView prs={data.PRS || []} onOpen={openPR}
      onOpenLink={(u) => linkAdapter.openLink(u)}
      needsMeCriteria={needsMeCriteria} setNeedsMeCriteria={setNeedsMeCriteria}
      newItemIds={newItemIds.pr} active={active} visible={visible} />
  )
}

export function BuildsApp({ active = true, visible = active }) {
  const { data } = useNexusData()
  const { openBuild, newItemIds } = useWork()
  const [acknowledgedBuilds, setAcknowledgedBuilds] = usePersistedState('nexusmd.builds.acknowledged', [])
  return (
    <BuildsView builds={data.BUILDS || []}
      acknowledgedBuilds={acknowledgedBuilds} setAcknowledgedBuilds={setAcknowledgedBuilds}
      newItemIds={newItemIds.builds} onOpenBuild={openBuild} active={active} visible={visible}
    />
  )
}

export function TestsApp() {
  const { data } = useNexusData()
  const { newItemIds } = useWork()
  const [acknowledgedTests, setAcknowledgedTests] = usePersistedState('nexusmd.tests.acknowledged', [])
  return (
    <TestsView tests={data.TESTS || []}
      acknowledgedTests={acknowledgedTests} setAcknowledgedTests={setAcknowledgedTests}
      newItemIds={newItemIds.tests} />
  )
}

export function TeamApp({ host, active = true }) {
  const { data } = useNexusData()
  const { openItem, openPerson } = useWork()
  const { teamViewTeam, handleTeamChange } = useTeamRoster(data)

  // "Schedule 1:1" is the Calendar app's job, so the button exists only when it's installed; the
  // Planner is opened afterwards only if it is installed too.
  const { capabilities } = host
  const scheduleOneOnOne = capabilities.has('calendar.scheduleMeeting') ? (dev) => {
    const start = new Date()
    start.setHours(10, 0, 0, 0)
    start.setDate(start.getDate() + 1)
    const end = new Date(start.getTime() + 60 * 60000)
    Promise.resolve(capabilities.call('calendar.scheduleMeeting', { title: `1:1 with ${dev.name}`, start, end })).catch(console.error)
    if (host.isInstalled('planner')) host.navigate('planner')
  } : undefined

  return (
    <TeamView
      active={active}
      team={teamViewTeam}
      workItems={data.WORK_ITEMS || []}
      prs={data.PRS || []}
      onOpenItem={openItem}
      onOpenPerson={openPerson}
      onTeamChange={handleTeamChange}
      onScheduleOneOnOne={scheduleOneOnOne}
    />
  )
}

export function TriageApp() {
  return <TriageView />
}
