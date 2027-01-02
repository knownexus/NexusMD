// view-documents.jsx — shared "Documents" page shell: one top bar (the tool tabs and the open document's save
// state) plus the active tool's content area. New tools (LINQ-to-SQL) get added as tabs here in later specs.
import React from 'react'
import { usePersisted } from '../app-components.jsx'
import { MarkdownViewer } from './MarkdownViewer.jsx'
import { HtmlDocumentsView } from './view-html-documents.jsx'
import { JsonEditorView } from './view-json-editor.jsx'
import { RegexTesterView } from './view-regex-tester.jsx'
import { DocumentsBar, DocumentsBarContext } from './documents-bar.jsx'

const TABS = [
  { id: 'markdown', label: 'Markdown' },
  { id: 'html', label: 'HTML' },
  { id: 'json', label: 'JSON Editor' },
  { id: 'regex', label: 'Regex Tester' },
]
const STORAGE_KEY = 'documents_active_tab'

// `opened` counts the files the app was opened with (Android "Open with" / Share). A file is added to the saved documents of
// the tool named by `openedTool` ('markdown', 'html' or 'json'), so that tool is shown with the newest document open, whichever tool
// was last in use. The person can pick another tool afterwards. `openDocId` (a Home shortcut) names the document to open in
// that tool instead of the newest. `active` is false while another screen is in front (the desktop shell keeps this one
// mounted, hidden): pastes, dropped files and keys are then that screen's.
// `visible` is true while it is on show, in use or not (side by side).
// `onUnsavedChange` gets the name of the JSON file with changes not yet saved to it, or null.
export function DocumentsView({ opened = 0, openedTool = 'markdown', openedSource = null, openDocId = null, onSourceChange, onReloadFromDisk, onKeepMine, onUnsavedChange, active = true, visible = active }) {
  const [activeTab, setActiveTab] = usePersisted(STORAGE_KEY, 'markdown')
  // The tool the opened file is in, until the person picks another tab.
  const [fileTool, setFileTool] = React.useState(opened ? openedTool : null)
  React.useLayoutEffect(() => {
    if (!opened) return
    setFileTool(openedTool)
    setActiveTab(openedTool)
  }, [opened, openedTool]) // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = fileTool ?? activeTab
  const tab = TABS.some(t => t.id === chosen) ? chosen : 'markdown'
  const pickTab = (id) => { setFileTool(null); setActiveTab(id) }
  // The save state the active tool reports; null while it reports none.
  const [save, setSave] = React.useState(null)
  // The bar's spare room, where the open tool puts its own controls (see ToolBarRow).
  const [slot, setSlot] = React.useState(null)
  const context = React.useMemo(() => ({ setSave, slot }), [slot])

  return (
    <DocumentsBarContext.Provider value={context}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        <DocumentsBar tabs={TABS} tab={tab} onTab={pickTab} save={save} slotRef={setSlot} />
        <div style={{ flex: 1, overflow: 'hidden' }}>
          {tab === 'markdown' ? <MarkdownViewer active={active} visible={visible} openNewest={fileTool === 'markdown'} openDocId={fileTool === 'markdown' ? openDocId : null} source={fileTool === 'markdown' ? openedSource : null}
              onSourceChange={onSourceChange} onReloadFromDisk={onReloadFromDisk} onKeepMine={onKeepMine}/>
            : tab === 'html' ? <HtmlDocumentsView active={active} openNewest={fileTool === 'html'} openDocId={fileTool === 'html' ? openDocId : null}/>
            : tab === 'json' ? <JsonEditorView active={active} visible={visible} onUnsavedChange={onUnsavedChange} openNewest={fileTool === 'json'} openDocId={fileTool === 'json' ? openDocId : null} source={fileTool === 'json' ? openedSource : null}/> : <RegexTesterView/>}
        </div>
      </div>
    </DocumentsBarContext.Provider>
  )
}
