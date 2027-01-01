import React from 'react'

/** Where a dragged tab is dropped to open beside the screen in use. Shown only while a tab is dragged, so it never meets a file. */
export function SplitDropZone({ onDrop }) {
  const [over, setOver] = React.useState(false)
  return (
    <div className="split-drop" data-over={over || undefined}
      onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); onDrop() }}>
      Open beside
    </div>
  )
}
