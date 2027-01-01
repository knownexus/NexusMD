import React from 'react'
import { TasksView } from '@nexusmd/ui'

// The Tasks page. The store and the page live in @nexusmd/ui (web and the phone app render them directly).
// `paneWidth` is set while the page is beside another screen.
export function TasksApp({ active = true, visible = active, paneWidth }) {
  return <TasksView active={active} visible={visible} narrow={paneWidth < 900}/>
}
