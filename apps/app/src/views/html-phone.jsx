// html-phone.jsx — the HTML tool on a phone: one focused pane, the page running (Preview) or its source (Edit). It shares the
// desktop layout's autosave hook and storage key. A page here has no address of its own, so what it stores lasts until it closes
// (see HtmlPreview).
import React from 'react';
import { useDocumentAutosave, HtmlPreview, useFind, FindBar, useFindShortcut, useTextareaFind } from '@nexusmd/ui';
import { htmlAutoName, documentNameOf, MAX_OPEN_BYTES } from '@nexusmd/core';
import { Icon } from '../icons.jsx';
import { FIND_BAR_STYLE } from '../find-bar-style.js';
import { pickerAdapter } from '../adapters/picker.js';
import { ToolFrame, DocsSheet, PinDocButton, useResume } from './docs-frame.jsx';

const isTooLarge = (text) => text.length > MAX_OPEN_BYTES;
// Given to the find hooks while the page shows: closed, and Ctrl+F does nothing.
const NO_FIND = { open: false, query: '', matchCase: false, index: 0, count: 0, report() {}, setOpen() {} };

// `openDocId` (a Home shortcut) opens that saved document; the most recent one is resumed when it is gone.
export function HtmlPhone({ tool, setTool, onFlash, openDocId = null }) {
  const d = useDocumentAutosave({
    storageKey: 'html_documents', initialContent: '', emptyContent: '', extractAutoName: htmlAutoName, openDocId,
    isEmpty: t => !t.trim() || isTooLarge(t), // text over the limit is not autosaved: it would fill the app's storage
  });
  useResume(d.docs, d.currentDocId, d.openDoc);
  const [mode, setMode] = React.useState(() => (d.docs.length ? 'preview' : 'edit'));
  const [sheet, setSheet] = React.useState(false);
  const find = useFind();
  const textRef = React.useRef(null);
  const frameRef = React.useRef(null);
  const editFind = mode === 'edit' ? find : NO_FIND;
  useTextareaFind(textRef, d.content, editFind);
  useFindShortcut(frameRef, editFind);
  React.useEffect(() => { if (mode !== 'edit') find.close(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = d.docs.find(x => x.id === d.currentDocId);
  const name = current ? (current.name ?? current.autoName) : htmlAutoName(d.content);
  const status = d.saveStatus === 'saving' ? 'Saving…' : d.saveStatus === 'saved' ? 'Saved' : '';
  const create = () => { d.newDoc(); setMode('edit'); };

  const importFile = async () => {
    try {
      const f = await pickerAdapter.pickFile({ ext: '.html,.htm,text/html' });
      if (!f) return;
      if (isTooLarge(f.text)) { onFlash?.('That page is over 2 MB. Open its folder in Editor instead.', 'alert'); return; }
      // Named by its title; by the file when it has none.
      d.addDoc(f.text, htmlAutoName(f.text) === 'Untitled' ? documentNameOf(f.name) : null);
      setMode('preview');
    } catch (e) { onFlash?.(`Could not import that file. ${e?.message || ''}`.trim(), 'alert'); }
  };
  const exportDoc = async () => {
    if (!d.content.trim()) { onFlash?.('Nothing to export yet'); return; }
    const fileName = `${name.replace(/[\\/:*?"<>|]/g, '_')}.html`;
    try {
      if (navigator.share) await navigator.share({ title: fileName, text: d.content });
      else { await pickerAdapter.saveFile(fileName, d.content); onFlash?.('Exported'); }
    } catch (e) { if (e?.name !== 'AbortError') onFlash?.(`Could not export. ${e?.message || ''}`.trim(), 'alert'); }
  };

  return (
    <>
      <ToolFrame sub={current ? name : 'New document'} tool={tool} setTool={setTool} onDocs={() => setSheet(true)} onNew={create}
        actions={<>
          {mode === 'edit' && <button type="button" className="m-iconbtn" aria-label="Find in file" onClick={() => find.setOpen(true)}><Icon name="search" size={17}/></button>}
          <PinDocButton tool="html" doc={current}/>
          <button type="button" className="m-iconbtn" aria-label="Import a file" onClick={importFile}><Icon name="upload" size={17}/></button>
          <button type="button" className="m-iconbtn" aria-label="Export" onClick={exportDoc}><Icon name="send" size={17}/></button>
        </>}
        footer={(
          <div className="m-docs-foot">
            <span>{d.content ? d.content.split('\n').length.toLocaleString() : 0} lines</span>
            <span className="m-docs-status">{status}</span>
          </div>
        )}>
        <div ref={frameRef} style={{ display: 'contents' }}/>
        <FindBar find={find} style={FIND_BAR_STYLE}/>
        <div className="m-seg" style={{ margin: '0 0 10px' }}>
          <button type="button" className={mode === 'preview' ? 'active' : ''} onClick={() => setMode('preview')}>Preview</button>
          <button type="button" className={mode === 'edit' ? 'active' : ''} onClick={() => setMode('edit')}>Edit</button>
        </div>
        {isTooLarge(d.content) && <div className="m-error" role="alert">Too large to keep in the app (2 MB). Export it to save it as a file.</div>}
        {mode === 'edit' ? (
          <textarea ref={textRef} className="m-docs-text" value={d.content} onChange={e => d.setContent(e.target.value)}
            placeholder="Type or paste HTML here." spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="HTML"/>
        ) : d.content.trim()
          ? <HtmlPreview html={d.content} name={name} pageKey={current?.id}/>
          : <div className="muted">Nothing to preview yet.</div>}
      </ToolFrame>
      <DocsSheet open={sheet} onClose={() => setSheet(false)} docs={d.docs} currentDocId={d.currentDocId} name="HTML documents"
        onOpen={(id) => { d.openDoc(id); setMode('preview'); }} onNew={create} onRename={d.renameDoc} onDelete={d.deleteDoc}/>
    </>
  );
}
