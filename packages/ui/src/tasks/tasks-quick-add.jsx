// tasks-quick-add.jsx — the add line at the top of a list. Shortcuts (p1, due:fri, w49, inbox, every mon…) are
// read by parseQuickAdd in core.
import React from 'react'

export function TasksQuickAdd({ placeholder, onAdd }) {
  const [text, setText] = React.useState('')
  const submit = () => { const t = text.trim(); if (!t) return; onAdd(t); setText('') }
  return (
    <div className="tk-qa">
      <input aria-label="Add a task" placeholder={placeholder} value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }}/>
      <span className="tk-qa-hints" aria-hidden="true"><code>p1</code><code>due:fri</code><code>w49</code><code>every mon</code></span>
    </div>
  )
}
