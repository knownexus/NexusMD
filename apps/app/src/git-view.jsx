// git-view.jsx — read-only repository browser for Android: a searchable repo list, then a repo
// with Files (folders, README, a file viewer) and Commits (grouped by day, with a commit sheet).
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { timeAgo, resolveRepo, targetPlace, findMatches, splitAtMatches, FIND_LIMIT, emptyTabs, openTab, switchTab, closeTab, patchTab, tabLabels, isSvgPath, svgDataUrl } from '@nexusmd/core';
import { MarkdownPreview, pinToHome, useFind, FindBar, useFindShortcut, useDomFind, ensureFindStyle } from '@nexusmd/ui';
import { Icon } from './icons.jsx';
import { FIND_BAR_STYLE } from './find-bar-style.js';
import { RepoSearch, forgetRepoSearch } from './views/repo-search.jsx';
import { toast } from './toast.jsx';
import { Sheet } from './components.jsx';
import { adoGet, adoGetBinary, getAdoConfig } from './ado-client.js';
import { getGithubConfig, isGithubConfigured, createGithubHttpAdapter, githubGetBinary } from './github-client.js';
import { groupCommitsByDay } from './git-browser.js';
import { makeGitBackend, providerName, sourcesOf, pickSource, sourceLabel } from './git-backend.js';
import { getProfileKey } from './profile-keys.js';
import { readLayer, readDepth, layerOf, historyAction } from './git-layers.js';
import { takeTarget, repoIdentity } from './shortcut-host.js';

const errText = (e) => e?.message || String(e);
export const listRepoChoices = () => backend.listRepos();
// The folders and files of a repository on its default branch, as { name, path, isFolder } (the Home shortcut picker).
const defaultBranches = new Map();
export async function listRepoFolder(repo, path = '/') {
  let branch = defaultBranches.get(repo.id);
  if (!branch) {
    const branches = await backend.listBranches(repo);
    branch = (branches.find(b => b.isDefault) || branches[0])?.name;
    if (!branch) throw new Error('That repository has no branches.');
    defaultBranches.set(repo.id, branch);
  }
  return backend.listItems(repo, branch, path);
}
export const REPO_PICK = 'helm.dash.repo';
const backend = makeGitBackend({
  adoGet, adoGetBinary, githubGetBinary, getAdoProjects: () => getAdoConfig().projects || [],
  githubHttp: createGithubHttpAdapter(), getGithubConfig, isGithubConfigured,
});
const RECENT_KEY = 'helm.git.recent';
const SOURCE_KEY = 'helm.git.source';
const loadSource = () => { try { return localStorage.getItem(getProfileKey(SOURCE_KEY)); } catch { return null; } };
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(getProfileKey(RECENT_KEY)) || '[]'); } catch { return []; } };
const saveRecent = (ids) => { try { localStorage.setItem(getProfileKey(RECENT_KEY), JSON.stringify(ids)); } catch {} };
const isMarkdown = (p) => /\.(md|markdown)$/i.test(p);
const copy = (text) => (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('Copying is not available here.')))
  .then(() => toast('Copied', 'success'), (e) => toast(`Could not copy. ${e?.message || ''}`.trim(), 'error'));

// Given to useDomFind while the file is shown as code instead: closed, so it reports nothing.
const NO_FIND = { open: false, query: '', matchCase: false, index: 0, count: 0, report() {} };

function RepoRow({ repo, onOpen }) {
  return (
    <div className="m-row" onClick={() => onOpen(repo)}>
      <div className="m-row-main">
        <div className="m-row-title">{repo.name}</div>
        <div className="m-row-sub">{repo.project}</div>
      </div>
      <Icon name="chevron-right" size={16} className="chev"/>
    </div>
  );
}

// `line`, `findQuery` and `jumpToken` come from a search result: open on that line, with the term in the find bar.
// The files open in each repo and branch, and their text, for the session: kept outside the screen, so leaving Repos
// for another part of the app and coming back finds them again.
let rememberedSets = new Map();
const rememberedText = new Map();
export function forgetOpenFiles() { rememberedSets = new Map(); rememberedText.clear(); }

// The open files over the viewer: tap to show, × to close.
function OpenFiles({ tabs, current, onSwitch, onClose }) {
  if (!tabs || tabs.length === 0) return null;
  const labels = tabLabels(tabs);
  return (
    <div className="m-chips m-openfiles" role="tablist" aria-label="Open files">
      {tabs.map(t => {
        const label = labels.get(t.path) || t.path;
        return (
          <div key={t.path} role="tab" aria-selected={t.path === current} className={`m-chip${t.path === current ? ' active' : ''}`} onClick={() => onSwitch(t.path)}>
            <span>{label}</span>
            <button type="button" className="m-chip-x" aria-label={`Close ${label}`} onClick={e => { e.stopPropagation(); onClose(t.path); }}>×</button>
          </div>
        );
      })}
    </div>
  );
}

// An SVG drawn from its text, through an <img> only: the file may be someone else's. Tap for its actual size.
function SvgPicture({ text, name }) {
  const [broken, setBroken] = useState(false);
  const [actual, setActual] = useState(false);
  const url = useMemo(() => svgDataUrl(text), [text]);
  useEffect(() => { setBroken(false); }, [url]);
  if (broken) return <div className="muted" role="alert">This SVG can’t be drawn. Its source is under Raw.</div>;
  return (
    <div className={`m-picture${actual ? ' actual' : ''}`}>
      <img src={url} alt={name} onClick={() => setActual(a => !a)} onError={() => setBroken(true)}/>
    </div>
  );
}

function FileViewer({ repo, branch, path, onBack, onFlash, onPin, line = null, findQuery = null, jumpToken = null, loadText = null, kept = null, onKeep = null, openFiles = null }) {
  const [text, setText] = useState(null);
  const [error, setError] = useState('');
  const [wrap, setWrapState] = useState(!!kept?.wrap);
  const [raw, setRawState] = useState(!!kept?.raw);
  const setWrap = (f) => setWrapState(w => { const v = typeof f === 'function' ? f(w) : f; onKeep?.({ wrap: v }); return v; });
  const setRaw = (v) => { setRawState(v); onKeep?.({ raw: v }); };
  useEffect(() => {
    setText(null); setError('');
    (loadText ? loadText(path) : backend.getFile(repo, branch, path)).then(setText).catch(e => setError(errText(e)));
  }, [repo, branch, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const svg = isSvgPath(path);
  // Shown formatted (Markdown) or drawn (SVG), with the source under Raw.
  const hasRaw = isMarkdown(path) || svg;

  // Find in the file: rendered Markdown is searched in the page; the code view marks its own lines.
  const find = useFind();
  const { report: reportFind } = find;
  const screenRef = useRef(null);
  const renderedRef = useRef(null);
  const rendered = hasRaw && !raw;
  const lines = useMemo(() => (text === null ? [] : text.split('\n')), [text]);
  useFindShortcut(screenRef, find);
  useDomFind(renderedRef, rendered ? find : NO_FIND, text);
  // Matches per line, numbered across the whole file (the first line's first match is 0).
  const plain = useMemo(() => {
    if (text === null || rendered || !find.open || !find.query) return null;
    let total = 0;
    const per = lines.map(line => {
      const ms = findMatches(line, find.query, { matchCase: find.matchCase, limit: FIND_LIMIT - total });
      const first = total; total += ms.length;
      return { ms, first };
    });
    return { per, total };
  }, [lines, text, rendered, find.open, find.query, find.matchCase]);
  // A search result: its line numbers are the source's, so a Markdown file shows raw; the find bar opens on the term and
  // the current match is the one on the clicked line.
  const jumped = useRef(null);
  useEffect(() => { if (line) setRaw(true); }, [line, jumpToken]);
  useEffect(() => {
    if (!findQuery || text === null) return;
    find.setQuery(findQuery); find.setOpen(true);
  }, [findQuery, jumpToken, text === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!line || !plain || jumped.current === jumpToken) return;
    jumped.current = jumpToken;
    const first = plain.per[line - 1]?.first;
    if (first != null) find.goTo(first);
  }, [plain, line, jumpToken]); // eslint-disable-line react-hooks/exhaustive-deps
  // After useDomFind's effect, which reports 0 while the code view is showing.
  useEffect(() => { if (!rendered) reportFind(plain ? plain.total : 0); }, [rendered, plain, reportFind]);
  // The place is kept when the file is left (a chip switch, Back), not on every scroll: that would redraw the screen each frame.
  const scrollAt = useRef(kept?.scrollTop || 0);
  const keepLater = useRef(onKeep);
  keepLater.current = onKeep;
  useEffect(() => () => keepLater.current?.({ scrollTop: scrollAt.current }), []);
  // The chip's place and find, put back once the text shows; kept as they change.
  useEffect(() => {
    if (text === null || !kept) return;
    if (kept.find?.query) { find.setQuery(kept.find.query); if (kept.find.open) find.setOpen(true); }
    if (kept.scrollTop && screenRef.current) screenRef.current.scrollTop = kept.scrollTop;
  }, [text === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (text !== null) onKeep?.({ find: { open: find.open, query: find.query } }); }, [find.open, find.query]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!plain) return;
    ensureFindStyle();
    screenRef.current?.querySelector('mark[data-find-current]')?.scrollIntoView?.({ block: 'center' });
  }, [plain, find.index]);
  return (
    <>
      <div className="m-appbar">
        <button type="button" className="m-iconbtn" onClick={onBack} aria-label="Back"><Icon name="chevron-left" size={18}/></button>
        <div className="m-ab-lead"><div><h1 style={{ fontSize: 16 }}>{path.split('/').pop()}</h1><div className="m-ab-sub">{path}</div></div></div>
        <div className="m-ab-actions">
          <button type="button" className="m-iconbtn" title="Find in file" aria-label="Find in file" onClick={() => { if (svg) setRaw(true); find.setOpen(true); }}><Icon name="search" size={17}/></button>
          <button type="button" className="m-iconbtn" title="Copy path" onClick={() => { copy(path); onFlash?.('Path copied'); }}><Icon name="copy" size={17}/></button>
          {onPin && <button type="button" className="m-iconbtn" title="Pin to Home" aria-label="Pin to Home" onClick={onPin}><Icon name="pin" size={17}/></button>}
          {!rendered ? <button type="button" className={`m-iconbtn${wrap ? ' active' : ''}`} title="Wrap lines" onClick={() => setWrap(w => !w)}><Icon name="list" size={17}/></button> : null}
        </div>
      </div>
      {openFiles}
      <div className="m-screen" ref={screenRef} onScroll={e => { scrollAt.current = e.currentTarget.scrollTop; }}>
        {!(svg && rendered) && <FindBar find={find} style={FIND_BAR_STYLE}/>}
        {hasRaw && (
          <div className="m-seg" style={{ marginBottom: 12 }}>
            <button type="button" className={!raw ? 'active' : ''} onClick={() => setRaw(false)}>Rendered</button>
            <button type="button" className={raw ? 'active' : ''} onClick={() => setRaw(true)}>Raw</button>
          </div>
        )}
        {error && <div className="m-error">{error}</div>}
        {text === null && !error && <div className="muted">Loading…</div>}
        {text !== null && (rendered
          ? <div ref={renderedRef}>{svg ? <SvgPicture text={text} name={path.split('/').pop()}/> : <MarkdownPreview markdown={text}/>}</div>
          : <div className={`m-code${wrap ? ' wrap' : ''}`}>
              {lines.map((line, i) => {
                const hit = plain?.per[i];
                return (
                  <div key={i} className="ln"><span className="no">{i + 1}</span><span className="tx">{hit?.ms.length
                    ? splitAtMatches(line, hit.ms).map((seg, k) => (seg.hit
                      ? <mark key={k} data-find="" {...(hit.first + seg.matchIndex === find.index ? { 'data-find-current': '' } : null)}>{seg.text}</mark>
                      : seg.text))
                    : (line || ' ')}</span></div>
                );
              })}
            </div>)}
      </div>
    </>
  );
}

export function GitView({ onFlash }) {
  const [repos, setRepos] = useState(null);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(loadRecent);
  const [savedSource, setSavedSource] = useState(loadSource);
  const [repo, setRepo] = useState(null);
  const [branches, setBranches] = useState(null);
  const [branch, setBranch] = useState(null);
  const [tab, setTab] = useState('files');
  const [path, setPath] = useState('/');
  const [items, setItems] = useState(null);
  const [readme, setReadme] = useState(null);
  const [openFile, setOpenFile] = useState(null);
  const [openSets, setOpenSets] = useState(() => rememberedSets);
  useEffect(() => { rememberedSets = openSets; }, [openSets]);
  const textCache = useRef(rememberedText);
  // Set while the screen moves from one open file to another, so the history entry is rewritten (see git-layers.js).
  const chipSwitching = useRef(false);
  const [searching, setSearching] = useState(false);
  const [jump, setJump] = useState(null);
  const [commits, setCommits] = useState(null);
  const [branchSheet, setBranchSheet] = useState(false);
  const [branchQuery, setBranchQuery] = useState('');
  const [commitSheet, setCommitSheet] = useState(null);
  const [error, setError] = useState('');
  // True once the screen has taken its place from the history entry it was opened on (it may be
  // returning from another tab); until then it writes nothing to the history.
  const [placed, setPlaced] = useState(false);

  useEffect(() => {
    backend.listRepos().then(({ repos, errors }) => {
      setRepos(repos);
      if (errors.length) setError(errText(errors[0]));
      // The Home repo widget names the repo to open; otherwise the screen goes back to where its history entry left it.
      const want = window.NexusMDNav?.repoId;
      const hit = want && repos.find(r => r.id === want);
      if (want) window.NexusMDNav = { ...window.NexusMDNav, repoId: null };
      // A Home shortcut to a file or folder: its repository is found by identity (remote, owner/name), not by id.
      const link = takeTarget('git');
      const linked = link && resolveRepo(link.repo, repos);
      if (linked) openLink(linked, link);
      else if (hit) pickRepo(hit);
      else {
        if (link) onFlash?.('That repository is not available on this device');
        applyLayer(readLayer(window.history.state), repos);
      }
      setPlaced(true);
    }).catch(e => { setError(errText(e)); setPlaced(true); });
  }, []);

  // Folder contents (and the README at the root) follow the repo, branch and path.
  useEffect(() => {
    if (!repo || !branch) return;
    setItems(null); setReadme(null);
    backend.listItems(repo, branch, path).then(list => {
      setItems(list);
      const rd = path === '/' && list.find(i => !i.isFolder && /^readme\.md$/i.test(i.name));
      if (rd) backend.getFile(repo, branch, rd.path).then(setReadme).catch(() => {});
    }).catch(e => setError(errText(e)));
  }, [repo, branch, path]);

  useEffect(() => {
    if (!repo || !branch || tab !== 'commits') return;
    setCommits(null);
    backend.listCommits(repo, branch).then(setCommits).catch(e => setError(errText(e)));
  }, [repo, branch, tab]);

  // The branch list of a repo; `keep` is a branch already chosen, else the default one is taken.
  const loadBranches = (r, keep = null) => {
    backend.listBranches(r).then(bs => {
      setBranches(bs);
      const first = keep ? null : (bs.find(b => b.isDefault) || bs[0]);
      if (first) setBranch(first.name);
    }).catch(e => setError(errText(e)));
  };
  const pickRepo = (r) => {
    const next = [r.id, ...recent.filter(id => id !== r.id)].slice(0, 3);
    setRecent(next); saveRecent(next);
    setRepo(r); setBranch(null); setBranches(null); setPath('/'); setTab('files'); setError('');
    loadBranches(r);
  };

  // A Home shortcut: the repository on its branch (the default one when it names none), at the folder, or the file in its folder.
  const openLink = (r, link) => {
    const { path: dir, file } = targetPlace(link);
    // A file is reached through its folder in the history too, so the back gesture goes file → folder as it does
    // when the file was browsed to; the file's own entry is pushed by the layer effect below.
    if (file) {
      const folder = layerOf({ repo: r, branch: link.branch || null, tab: 'files', path: dir, file: null, sheet: null });
      window.history.pushState({ git: folder, depth: readDepth(window.history.state) + 1 }, '', window.location.href);
    }
    const next = [r.id, ...recent.filter(id => id !== r.id)].slice(0, 3);
    setRecent(next); saveRecent(next);
    setRepo(r); setBranches(null); setTab('files'); setError('');
    setPath(dir); setOpenFile(file); setBranch(link.branch || null);
    loadBranches(r, link.branch || null);
  };

  // The screen's layers are history entries (see git-layers.js), so the back gesture goes up one layer.
  // Moving the screen writes the entry; the history moving (a swipe back, or the Back buttons, which only
  // call history.back) sets the screen from the entry it lands on.
  const layer = layerOf({
    repo, branch, tab, path, file: openFile,
    sheet: commitSheet ? `commit:${commitSheet.id}` : branchSheet ? 'branch' : searching ? 'search' : null,
  });
  const layerKey = JSON.stringify(layer);
  useEffect(() => {
    if (!placed) return;
    const action = historyAction(readLayer(window.history.state), layer, { chipSwitch: chipSwitching.current });
    chipSwitching.current = false;
    if (action === 'none') return;
    const depth = readDepth(window.history.state);
    const state = { git: layer, depth: action === 'push' ? depth + 1 : depth };
    if (action === 'push') window.history.pushState(state, '', window.location.href);
    else window.history.replaceState(state, '', window.location.href);
  }, [placed, layerKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyLayer = (g, list) => {
    const r = g.repo && (list || []).find(x => x.id === g.repo);
    // Leaving a file for a folder entry of the same repo: the folder is the file's own (after a chip switch the entry
    // below may be the folder another file was opened from). Not for the search sheet, or leaving the repo.
    const was = latest.current.shown;
    if (!g.file && !g.sheet && was?.file && g.repo === was.repo) {
      const own = was.file.slice(0, was.file.lastIndexOf('/')) || '/';
      if (own !== g.path) {
        g = { ...g, path: own };
        window.history.replaceState({ git: g, depth: readDepth(window.history.state) }, '', window.location.href);
      }
    }
    // An entry for a file whose chip was closed shows its folder instead.
    const set = g.file && latest.current.openSets ? latest.current.openSets.get(`${g.repo}|${g.branch || ''}`) : null;
    if (set && !set.tabs.some(t => t.path === g.file)) {
      g = { ...g, file: null };
      window.history.replaceState({ git: g, depth: readDepth(window.history.state) }, '', window.location.href);
    }
    setBranchQuery('');
    if (!r) { if (repo) forgetRepoSearch(repo.id); setRepo(null); setOpenFile(null); setBranchSheet(false); setCommitSheet(null); setSearching(false); return; }
    // The branch is a setting, not a place: going back within a repo keeps the one now chosen.
    if (repo && repo.id !== r.id) forgetRepoSearch(repo.id);
    if (!repo || repo.id !== r.id) { setBranches(null); setCommits(null); setError(''); setBranch(g.branch); loadBranches(r, g.branch); }
    setRepo(r); setTab(g.tab); setPath(g.path); setOpenFile(g.file);
    setBranchSheet(g.sheet === 'branch');
    setSearching(g.sheet === 'search');
    const commitId = g.sheet?.startsWith('commit:') ? g.sheet.slice(7) : null;
    setCommitSheet(commitId ? (commits || []).find(c => c.id === commitId) ?? null : null);
  };
  const latest = useRef({});
  latest.current = { applyLayer, repos, openSets, shown: repo && openFile ? { repo: repo.id, file: openFile } : null };
  // A branch picked in the sheet: the sheet's entry is stepped back over first (so it is not left to swipe
  // back to), then the branch is applied, from the root folder, on the screen that comes back.
  const pickedBranch = useRef(null);
  useEffect(() => {
    const onPop = (e) => {
      if (!latest.current.repos) return;
      latest.current.applyLayer(readLayer(e.state), latest.current.repos);
      if (pickedBranch.current) { setBranch(pickedBranch.current); setPath('/'); pickedBranch.current = null; }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const back = () => window.history.back();

  // Open files: the set for this repo and branch; every file shown joins it (from a folder, search, a shortcut, the history).
  const setKey = repo ? `${repo.id}|${branch || ''}` : '';
  const openSet = openSets.get(setKey) || emptyTabs();
  const updateSet = (fn) => setOpenSets(m => { const next = new Map(m); next.set(setKey, fn(m.get(setKey) || emptyTabs())); return next; });
  useEffect(() => {
    if (!repo || !openFile) return;
    updateSet(s => {
      if (s.current === openFile && s.tabs.some(t => t.path === openFile)) return s;
      const next = openTab(s, openFile, { temporary: false, limit: 8 });
      // A chip dropped by the limit drops what was read for it too.
      for (const t of s.tabs) if (!next.tabs.some(n => n.path === t.path)) textCache.current.delete(`${setKey}|${t.path}`);
      return next;
    });
  }, [setKey, openFile]); // eslint-disable-line react-hooks/exhaustive-deps
  // What was read is used only when switching chips; a file opened any other way (a folder, search, a shortcut) is read
  // afresh, so it shows what the branch holds now.
  const chipLoad = useRef(null);
  const loadText = (p) => {
    const k = `${setKey}|${p}`;
    const fromChip = chipLoad.current === p;
    chipLoad.current = null;
    if (fromChip && textCache.current.has(k)) return Promise.resolve(textCache.current.get(k));
    return backend.getFile(repo, branch, p).then(t => { textCache.current.set(k, t); return t; });
  };
  const switchChip = (p) => { if (p !== openFile) { chipSwitching.current = true; chipLoad.current = p; } updateSet(s => switchTab(s, p)); setOpenFile(p); };
  const closeChip = (p) => {
    const next = closeTab(openSet, p);
    updateSet(() => next);
    textCache.current.delete(`${setKey}|${p}`);
    if (p !== openFile) return;
    if (next.current) { chipSwitching.current = true; chipLoad.current = next.current; setOpenFile(next.current); }
    else back();
  };
  // "Back to repositories" from however deep: as many entries back as the screen has layers.
  const leaveRepo = () => window.history.go(-(readDepth(window.history.state) || 1));

  // One source at a time: the switch appears only when both providers have repos.
  const sources = useMemo(() => sourcesOf(repos), [repos]);
  const source = pickSource(savedSource, sources);
  const chooseSource = (p) => { setSavedSource(p); setQuery(''); try { localStorage.setItem(getProfileKey(SOURCE_KEY), p); } catch {} };
  const inSource = useMemo(() => (repos || []).filter(r => (r.provider || 'ado') === source), [repos, source]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inSource.filter(r => !q || `${r.project}/${r.name}`.toLowerCase().includes(q));
  }, [inSource, query]);
  const recentRepos = recent.map(id => inSource.find(r => r.id === id)).filter(Boolean);

  // A shortcut to this place on Home: on the branch being looked at, unless that is the repository's default one.
  const pin = (kind, p) => pinToHome({
    target: 'git', kind, path: p, repo: repoIdentity(repo),
    ...(branch && branches && !branches.find(b => b.name === branch)?.isDefault ? { branch } : {}),
  });

  if (repo && openFile) {
    const mine = jump?.path === openFile ? jump : null;
    const keptTab = openSet.tabs.find(t => t.path === openFile) || null;
    return <FileViewer key={`${setKey}|${openFile}`} repo={repo} branch={branch} path={openFile} onBack={back} onFlash={onFlash} onPin={() => pin('file', openFile)}
      line={mine?.line ?? null} findQuery={mine?.query ?? null} jumpToken={mine?.token ?? null}
      loadText={loadText} kept={keptTab} onKeep={patch => updateSet(s => patchTab(s, openFile, patch))}
      openFiles={<OpenFiles tabs={openSet.tabs} current={openFile} onSwitch={switchChip} onClose={closeChip}/>}/>;
  }

  if (repo && branch && searching) {
    return <RepoSearch backend={backend} repo={repo} branch={branch} onBack={back}
      onOpen={(p, line, query) => { setJump({ path: '/' + p, line, query, token: Date.now() }); setOpenFile('/' + p); }}/>;
  }

  if (!repo) {
    return (
      <>
        <div className="m-appbar">
          <div className="m-ab-lead"><div><h1>Repos</h1><div className="m-ab-sub">{source ? sourceLabel(source) : 'No repositories connected'}</div></div></div>
        </div>
        <div className="m-screen">
          {sources.length > 1 && (
            <div className="m-seg" role="tablist" aria-label="Source" style={{ marginBottom: 12 }}>
              {sources.map(p => (
                <button key={p} type="button" role="tab" aria-selected={p === source} className={p === source ? 'active' : ''}
                  onClick={() => chooseSource(p)}>
                  {sourceLabel(p)} <span style={{ opacity: 0.6, fontSize: 11 }}>{(repos || []).filter(r => (r.provider || 'ado') === p).length}</span>
                </button>
              ))}
            </div>
          )}
          <div className="m-search" style={{ marginBottom: 12 }}>
            <span className="si"><Icon name="search" size={16}/></span>
            <input type="search" enterKeyHint="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search repositories…"/>
          </div>
          {error && <div className="m-error">{error}</div>}
          {!repos && !error && <div className="muted">Loading repositories…</div>}
          {recentRepos.length > 0 && !query && (
            <>
              <div className="m-sec-h"><span className="lbl">Recent</span><span className="line"/></div>
              <div className="m-card flush">{recentRepos.map(r => <RepoRow key={r.id} repo={r} onOpen={pickRepo}/>)}</div>
            </>
          )}
          {repos && (
            <>
              <div className="m-sec-h"><span className="lbl">{source ? `${sourceLabel(source)} repositories` : 'Repositories'}</span><span className="line"/><span className="cnt">{shown.length}</span></div>
              {shown.length === 0
                ? <div className="muted" style={{ fontSize: 13 }}>No repositories match.</div>
                : <div className="m-card flush">{shown.map(r => <RepoRow key={r.id} repo={r} onOpen={pickRepo}/>)}</div>}
            </>
          )}
          <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Read-only on Android. Clone, commit and push from the desktop app.
          </div>
        </div>
      </>
    );
  }

  const crumbs = path.split('/').filter(Boolean);
  const shownBranches = (branches || []).filter(b => b.name.toLowerCase().includes(branchQuery.trim().toLowerCase()));

  return (
    <>
      <div className="m-appbar">
        <button type="button" className="m-iconbtn" onClick={leaveRepo} aria-label="Back to repositories"><Icon name="chevron-left" size={18}/></button>
        <div className="m-ab-lead"><div><h1 style={{ fontSize: 17 }}>{repo.name}</h1><div className="m-ab-sub">{repo.project}</div></div></div>
        <div className="m-ab-actions">
          {tab === 'files' && (
            <button type="button" className="m-iconbtn" title="Search in files" aria-label="Search in files" disabled={!branch} onClick={() => setSearching(true)}><Icon name="search" size={17}/></button>
          )}
          {tab === 'files' && (
            <button type="button" className="m-iconbtn" title="Pin to Home" aria-label="Pin this folder to Home" onClick={() => pin('folder', path)}><Icon name="pin" size={17}/></button>
          )}
          <button type="button" className="m-chip" disabled={!branches} onClick={() => setBranchSheet(true)}>
            <span className="m-chip-ic"><Icon name="git-branch" size={13}/></span>{branch || '…'}
          </button>
        </div>
      </div>

      <div className="m-screen">
        <div className="m-seg" style={{ marginBottom: 12 }}>
          <button type="button" className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>Files</button>
          <button type="button" className={tab === 'commits' ? 'active' : ''} onClick={() => setTab('commits')}>Commits</button>
        </div>
        {error && <div className="m-error">{error}</div>}

        {tab === 'files' && (
          <>
            <div className="m-crumbs">
              <button type="button" onClick={() => setPath('/')}>{repo.name}</button>
              {crumbs.map((c, i) => (
                <React.Fragment key={i}>
                  <span>/</span>
                  <button type="button" onClick={() => setPath('/' + crumbs.slice(0, i + 1).join('/'))}>{c}</button>
                </React.Fragment>
              ))}
            </div>
            {openSet.tabs.length > 0 && (
              <button type="button" className="m-linkbtn m-openfiles-link" onClick={() => setOpenFile(openSet.current || openSet.tabs[0].path)}>
                {`Open files (${openSet.tabs.length})`}
              </button>
            )}
            {!items && !error && <div className="muted">Loading…</div>}
            {items && (
              <div className="m-card flush">
                {path !== '/' && (
                  <div className="m-row" onClick={() => setPath('/' + crumbs.slice(0, -1).join('/'))}>
                    <div className="m-row-main"><div className="m-row-title">..</div></div>
                  </div>
                )}
                {items.length === 0 && <div className="muted" style={{ padding: 16, fontSize: 13 }}>This folder is empty.</div>}
                {items.map(i => (
                  <div key={i.path} className="m-row" onClick={() => (i.isFolder ? setPath(i.path) : setOpenFile(i.path))}>
                    <span className="m-fileic"><Icon name={i.isFolder ? 'folder' : 'doc'} size={16}/></span>
                    <div className="m-row-main"><div className="m-row-title">{i.name}</div></div>
                    {i.isFolder && <Icon name="chevron-right" size={16} className="chev"/>}
                  </div>
                ))}
              </div>
            )}
            {readme && (
              <div className="m-card" style={{ marginTop: 12 }}>
                <div className="m-card-h"><h3>README.md</h3>
                  <button type="button" className="m-linkbtn" onClick={() => setOpenFile('/' + (items.find(i => /^readme\.md$/i.test(i.name))?.name || 'README.md'))}>Open</button>
                </div>
                <div className="m-card-body"><MarkdownPreview markdown={readme}/></div>
              </div>
            )}
          </>
        )}

        {tab === 'commits' && (
          <>
            {!commits && !error && <div className="muted">Loading…</div>}
            {commits && commits.length === 0 && <div className="muted" style={{ fontSize: 13 }}>No commits.</div>}
            {commits && groupCommitsByDay(commits).map(g => (
              <React.Fragment key={g.day}>
                <div className="m-sec-h"><span className="lbl">{g.day}</span><span className="line"/></div>
                <div className="m-card flush">
                  {g.commits.map(c => (
                    <div key={c.id} className="m-row" onClick={() => setCommitSheet(c)}>
                      <div className="m-row-main">
                        <div className="m-row-title">{c.message || '(no message)'}</div>
                        <div className="m-row-meta"><span className="m-id">{c.shortId}</span><span className="m-id">{c.author}</span></div>
                      </div>
                      <Icon name="chevron-right" size={16} className="chev"/>
                    </div>
                  ))}
                </div>
              </React.Fragment>
            ))}
          </>
        )}
      </div>

      <Sheet open={branchSheet} icon="git-branch" title="Switch branch" onClose={() => { if (branchSheet) back(); }}>
        <div className="m-search" style={{ marginBottom: 12 }}>
          <span className="si"><Icon name="search" size={16}/></span>
          <input type="search" value={branchQuery} onChange={e => setBranchQuery(e.target.value)} placeholder="Search branches…"/>
        </div>
        <div className="m-card flush">
          {shownBranches.map(b => (
            <div key={b.name} className="m-row" onClick={() => { pickedBranch.current = b.name; back(); }}>
              <div className="m-row-main"><div className="m-row-title">{b.name}</div></div>
              {b.isDefault && <span className="pill">default</span>}
              {b.name === branch && <Icon name="check" size={16}/>}
            </div>
          ))}
        </div>
      </Sheet>

      <Sheet open={!!commitSheet} icon="git-branch" title="Commit" sub={commitSheet?.shortId} onClose={() => { if (commitSheet) back(); }}
        footer={commitSheet && (
          <>
            <button type="button" className="btn ghost m-btn-lg" onClick={() => { copy(commitSheet.id); onFlash?.('Commit id copied'); }}>Copy</button>
            {commitSheet.url && <a className="btn primary m-btn-lg" href={commitSheet.url} target="_blank" rel="noreferrer">Open in {providerName(repo)}</a>}
          </>
        )}>
        {commitSheet && (
          <>
            <h2 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>{commitSheet.message || '(no message)'}</h2>
            <div className="m-row-sub">Author: {commitSheet.author}</div>
            <div className="m-row-sub">When: {commitSheet.date ? timeAgo(commitSheet.date) : ''}</div>
          </>
        )}
      </Sheet>
    </>
  );
}
