import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { FileExplorer, forgetExplorerViews } from './file-explorer.jsx'

afterEach(() => { cleanup(); forgetExplorerViews() })
const FILES = ['README.md', 'docs/guide.md', 'docs/api/ref.md', 'src/app.jsx', 'src/util.js']
const show = (props = {}) => render(<FileExplorer rootName="A" files={FILES} viewKey="k" preview={p => <div>{`preview of ${p}`}</div>} {...props} />)
const rows = () => screen.getAllByRole('treeitem').map(r => r.textContent)
const row = name => screen.getAllByRole('treeitem').find(r => r.textContent === name)

describe('FileExplorer', () => {
  it('shows folders first, then files, and invites a pick until one is made', () => {
    show()
    expect(rows()).toEqual(['docs', 'src', 'README.md'])
    expect(screen.getByText('Pick a file to see it here.')).toBeTruthy()
    expect(screen.getByText('5 files')).toBeTruthy()
    fireEvent.click(row('README.md'))
    expect(screen.getByText('preview of README.md')).toBeTruthy()
    expect(row('README.md').getAttribute('aria-selected')).toBe('true')
  })

  it('filters by the start of words in the path, opening the folders above each match, and Esc clears it', () => {
    show()
    const filter = screen.getByRole('searchbox', { name: 'Filter files' })
    fireEvent.change(filter, { target: { value: 'REF' } })
    expect(rows()).toEqual(['docs', 'api', 'ref.md'])
    expect(screen.getByText('1 of 5 files match')).toBeTruthy()
    fireEvent.change(filter, { target: { value: 'nothing' } })
    expect(screen.getByText('No file path holds “nothing”.')).toBeTruthy()
    fireEvent.keyDown(filter, { key: 'Escape' })
    expect(filter.value).toBe('')
    expect(rows()).toEqual(['docs', 'src', 'README.md'])
  })

  it('moves with the arrow keys, opening and closing folders, and Enter picks then opens', () => {
    const onOpen = vi.fn()
    show({ onOpen })
    const docs = row('docs')
    docs.focus()
    fireEvent.keyDown(docs, { key: 'ArrowRight' })
    expect(rows()).toEqual(['docs', 'api', 'guide.md', 'src', 'README.md'])
    fireEvent.keyDown(row('docs'), { key: 'ArrowRight' })
    expect(document.activeElement.textContent).toBe('api')
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' })
    expect(document.activeElement.textContent).toBe('guide.md')
    fireEvent.keyDown(document.activeElement, { key: 'Enter' })
    expect(screen.getByText('preview of docs/guide.md')).toBeTruthy()
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(document.activeElement, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledWith('docs/guide.md')
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    expect(document.activeElement.textContent).toBe('docs')
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    expect(rows()).toEqual(['docs', 'src', 'README.md'])
  })

  it('collapses every folder at once', () => {
    show()
    fireEvent.click(row('docs'))
    fireEvent.click(row('src'))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all folders' }))
    expect(rows()).toEqual(['docs', 'src', 'README.md'])
  })

  it('keeps the pick, the open folders and the filter per view', () => {
    show()
    fireEvent.click(row('src'))
    fireEvent.click(row('app.jsx'))
    cleanup()
    show()
    expect(screen.getByText('preview of src/app.jsx')).toBeTruthy()
    cleanup()
    show({ viewKey: 'other' })
    expect(screen.getByText('Pick a file to see it here.')).toBeTruthy()
  })

  it('a pick whose file is gone keeps its tab, which says so (it is closed by hand)', () => {
    show()
    fireEvent.click(row('README.md'))
    cleanup()
    show({ files: ['src/app.jsx'] })
    expect(screen.getByText('This file is no longer here.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close README.md' }))
    expect(screen.getByText('Pick a file to see it here.')).toBeTruthy()
  })
})

describe('FileExplorer word-start filter', () => {
  const MORE = ['src/components/Button.jsx', 'src/util.js', 'docs/readme.md']
  const typeFilter = value => fireEvent.change(screen.getByRole('searchbox', { name: 'Filter files' }), { target: { value } })

  it('matches terms that start words anywhere in the path, in any order', () => {
    show({ files: MORE })
    typeFilter('comp src')
    expect(rows()).toEqual(['src', 'components', 'Button.jsx'])
  })

  it('does not match inside a word', () => {
    show({ files: MORE })
    typeFilter('omp')
    expect(screen.getByText('No file path holds “omp”.')).toBeTruthy()
  })

  it('marks the matched word starts in the names when asked to', () => {
    show({ files: MORE, highlightMatches: true })
    typeFilter('but')
    const marks = [...document.querySelectorAll('mark')]
    expect(marks.map(m => m.textContent)).toEqual(['But'])
    expect(marks[0].closest('[role=treeitem]').textContent).toBe('Button.jsx')
  })

  it('draws no marks without highlightMatches', () => {
    show({ files: MORE })
    typeFilter('but')
    expect(document.querySelector('mark')).toBeNull()
  })
})

describe('FileExplorer pins and picking', () => {
  it('draws pins above the tree, handing them pick() and the picked path', () => {
    show({ pins: ({ pick, picked }) => <div><button onClick={() => pick('src/util.js')}>pin</button><span>{`picked: ${picked}`}</span></div> })
    expect(screen.getByText('picked: null')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'pin' }))
    expect(screen.getByText('preview of src/util.js')).toBeTruthy()
    expect(screen.getByText('picked: src/util.js')).toBeTruthy()
  })

  it('tells the page each file picked, from a row or a pin', () => {
    const onPick = vi.fn()
    show({ onPick })
    fireEvent.click(row('README.md'))
    expect(onPick).toHaveBeenCalledWith('README.md')
  })
})

describe('FileExplorer rail', () => {
  const rail = picked => <div>{`rail for ${picked}`}</div>

  it('draws the rail beside the preview with what is picked, and a note before a pick', () => {
    show({ rail, railLabel: 'File details', railOpen: true, onRailToggle: () => {} })
    expect(screen.getByText('rail for null')).toBeTruthy()
    fireEvent.click(row('README.md'))
    expect(screen.getByText('rail for README.md')).toBeTruthy()
  })

  it('collapses to a strip named after its label and asks to be toggled', () => {
    const onRailToggle = vi.fn()
    show({ rail, railLabel: 'File details', railOpen: false, onRailToggle })
    expect(screen.queryByText('rail for null')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show File details' }))
    expect(onRailToggle).toHaveBeenCalledTimes(1)
  })

  it('has no rail unless given one', () => {
    show()
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})

describe('FileExplorer hiding its list', () => {
  function Hideable() {
    const [open, setOpen] = React.useState(true)
    return <FileExplorer rootName="A" files={FILES} viewKey="k" preview={p => <div>{`preview of ${p}`}</div>} treeOpen={open} onTreeToggle={() => setOpen(o => !o)} />
  }
  const hide = () => fireEvent.click(screen.getByRole('button', { name: 'Hide file list' }))
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Show file list' }))

  it('hides the list and its divider behind a strip, and keeps the open file', () => {
    render(<Hideable />)
    fireEvent.click(row('README.md'))
    hide()
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.queryByRole('separator', { name: 'Resize file tree' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show file list' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('preview of README.md')).toBeTruthy()
  })

  it('comes back with its filter and rows', () => {
    render(<Hideable />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter files' }), { target: { value: 'ref' } })
    hide()
    reveal()
    expect(screen.getByRole('searchbox', { name: 'Filter files' }).value).toBe('ref')
    expect(rows()).toEqual(['docs', 'api', 'ref.md'])
  })

  it('moves focus from the list to the strip, and back to the filter', () => {
    render(<Hideable />)
    screen.getByRole('button', { name: 'Hide file list' }).focus()
    hide()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show file list' }))
    reveal()
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter files' }))
  })

  it('leaves focus alone when it is not in the list', () => {
    render(<><input aria-label="elsewhere" /><Hideable /></>)
    screen.getByRole('textbox', { name: 'elsewhere' }).focus()
    hide()
    reveal()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'elsewhere' }))
  })

  it('shows its messages over the preview while hidden, and only once either way', () => {
    const props = { onTreeToggle: () => {}, notes: <div role="status">Copied 1 file.</div>, files: null, error: 'Rate limited' }
    const { rerender } = show({ ...props, treeOpen: false })
    expect(screen.getByRole('status').textContent).toBe('Copied 1 file.')
    expect(screen.getByRole('alert').textContent).toBe('Rate limited')
    rerender(<FileExplorer rootName="A" viewKey="k" preview={() => null} {...props} treeOpen />)
    expect(screen.getAllByText('Copied 1 file.')).toHaveLength(1)
    expect(screen.getAllByText('Rate limited')).toHaveLength(1)
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('offers no hide button unless it can be toggled', () => {
    show({ treeOpen: false })
    expect(screen.queryByRole('button', { name: 'Hide file list' })).toBeNull()
    expect(screen.getByRole('tree')).toBeTruthy()
  })
})

describe('FileExplorer tabs', () => {
  const tabs = () => screen.queryAllByRole('tab').map(t => t.textContent.replace('×', '').trim())
  const tabEl = name => screen.getAllByRole('tab').find(t => t.textContent.includes(name))
  const keepFile = name => fireEvent.doubleClick(row(name))
  const openFolder = name => { if (row(name).getAttribute('aria-expanded') !== 'true') fireEvent.click(row(name)) }

  it('picking opens a temporary tab that the next pick replaces', () => {
    show()
    fireEvent.click(row('README.md'))
    openFolder('src')
    fireEvent.click(row('util.js'))
    expect(tabs()).toEqual(['util.js'])
    expect(tabEl('util.js').hasAttribute('data-temporary')).toBe(true)
    expect(screen.getByText('preview of src/util.js')).toBeTruthy()
  })

  it('double-click keeps a tab', () => {
    show()
    keepFile('README.md')
    openFolder('src')
    fireEvent.click(row('util.js'))
    expect(tabs()).toEqual(['README.md', 'util.js'])
    expect(tabEl('README.md').hasAttribute('data-temporary')).toBe(false)
  })

  it('an open file switches to its tab, and a tab click is not a pick', () => {
    const onPick = vi.fn()
    show({ onPick })
    keepFile('README.md')
    openFolder('src')
    keepFile('util.js')
    onPick.mockClear()
    fireEvent.click(tabEl('README.md'))
    expect(screen.getByText('preview of README.md')).toBeTruthy()
    expect(row('README.md').getAttribute('aria-selected')).toBe('true')
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.click(row('util.js'))
    expect(tabs()).toEqual(['README.md', 'util.js'])
  })

  it('closing the current tab shows its right neighbour, then the left', () => {
    show()
    keepFile('README.md')
    openFolder('src')
    keepFile('app.jsx')
    keepFile('util.js')
    fireEvent.click(tabEl('app.jsx'))
    fireEvent.click(screen.getByRole('button', { name: 'Close app.jsx' }))
    expect(screen.getByText('preview of src/util.js')).toBeTruthy()
    fireEvent.mouseUp(tabEl('util.js'), { button: 1 })
    expect(screen.getByText('preview of README.md')).toBeTruthy()
    expect(tabs()).toEqual(['README.md'])
  })

  it('Ctrl+Tab and Ctrl+Shift+Tab cycle; Ctrl+W closes', () => {
    show()
    keepFile('README.md')
    openFolder('src')
    keepFile('util.js')
    const section = screen.getByRole('region', { name: 'Files' })
    fireEvent.keyDown(section, { key: 'Tab', ctrlKey: true })
    expect(screen.getByText('preview of README.md')).toBeTruthy()
    fireEvent.keyDown(section, { key: 'Tab', ctrlKey: true, shiftKey: true })
    expect(screen.getByText('preview of src/util.js')).toBeTruthy()
    fireEvent.keyDown(section, { key: 'w', ctrlKey: true })
    expect(tabs()).toEqual(['README.md'])
  })

  it('arrow keys do not open tabs', () => {
    show()
    const first = screen.getAllByRole('treeitem')[0]
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' })
    expect(tabs()).toEqual([])
  })

  it('a seed opens its file in a tab, in place of the temporary one', async () => {
    const { seedExplorerView } = await import('./file-explorer.jsx')
    show()
    fireEvent.click(row('README.md'))
    act(() => seedExplorerView('k', { open: ['docs'], selected: 'docs/guide.md' }))
    expect(tabs()).toEqual(['guide.md'])
    expect(screen.getByText('preview of docs/guide.md')).toBeTruthy()
  })

  it('a tab whose file is gone says so, and the others still switch', () => {
    const { rerender } = show()
    keepFile('README.md')
    openFolder('src')
    keepFile('util.js')
    rerender(<FileExplorer rootName="A" files={FILES.filter(f => f !== 'src/util.js')} viewKey="k" preview={p => <div>{`preview of ${p}`}</div>} />)
    expect(screen.getByText('This file is no longer here.')).toBeTruthy()
    fireEvent.click(tabEl('README.md'))
    expect(screen.getByText('preview of README.md')).toBeTruthy()
  })

  it('tabs are remembered per view key', () => {
    const props = { rootName: 'A', files: FILES, preview: p => <div>{`preview of ${p}`}</div> }
    const { rerender } = render(<FileExplorer {...props} viewKey="k" />)
    keepFile('README.md')
    rerender(<FileExplorer {...props} viewKey="j" />)
    expect(tabs()).toEqual([])
    rerender(<FileExplorer {...props} viewKey="k" />)
    expect(tabs()).toEqual(['README.md'])
  })

  it('labels name the folder when two tabs share a name', () => {
    render(<FileExplorer rootName="A" files={['a/x.md', 'b/x.md']} viewKey="k" preview={p => <div>{p}</div>} />)
    openFolder('a'); keepFile('x.md')
    openFolder('b')
    fireEvent.doubleClick(screen.getAllByRole('treeitem').filter(r => r.textContent === 'x.md')[1])
    expect(tabs()).toEqual(['x.md — a/', 'x.md — b/'])
  })

  it('twelve tabs at most', () => {
    const many = Array.from({ length: 14 }, (_, i) => `f${String(i).padStart(2, '0')}.txt`)
    render(<FileExplorer rootName="A" files={many} viewKey="k" preview={p => <div>{p}</div>} />)
    for (const f of many) keepFile(f)
    expect(tabs()).toHaveLength(12)
  })

  it('the preview gets the tab and can keep it', () => {
    show({ preview: (p, tab, update) => <button type="button" onClick={() => update({ scrollTop: 5 }, { user: true })}>{`${p} ${tab?.temporary ? 'temp' : 'kept'}`}</button> })
    fireEvent.click(row('README.md'))
    fireEvent.click(screen.getByText('README.md temp'))
    expect(screen.getByText('README.md kept')).toBeTruthy()
  })

  it('a tab shows the mark tabMark gives it', () => {
    show({ tabMark: p => (p === 'README.md' ? <i>M</i> : null) })
    fireEvent.click(row('README.md'))
    expect(tabEl('README.md').textContent).toContain('M')
  })
})
