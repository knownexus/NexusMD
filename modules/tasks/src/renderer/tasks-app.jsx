import React from 'react'
import { TasksView } from '@nexusmd/ui'

// The Tasks page. The store and the page live in @nexusmd/ui (web and the phone app render them directly).
export function TasksApp({ active = true, visible = active }) {
  return <TasksView active={active} visible={visible}/>
}
