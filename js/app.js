// Entry point for index.html: routing between Library → Start → Quiz → Results,
// app state, and the Library view (file/paste/URL loading, bundled + recent sets).

import { $, el, setChildren, showModal, toast, downloadText } from './dom.js';
import { loadSetFromText, loadSetFromUrl, parseJsonText } from './loader.js';
import { backupFilename, looksLikeBackup, summarizeBackup, validateBackup, pluralize } from './backup.js';
import { setKey, isSessionValid, normalizeSession, buildSession, scoreSession } from './session.js';
import * as store from './storage.js';
import { relativeTime } from './util.js';
import { PREMADE_ID, PREMADE_NAME, filedKeys, folderOf, moveSet, premadeUrls, pruneFolders, recentsToShow } from './folders.js';
import { confirmDeleteFolder, openMoveDialog, openNewFolderDialog, openRenameDialog } from './folderui.js';
import { renderStart } from './start.js';
import { startQuiz } from './quiz.js';
import { renderResults } from './results.js';
import { openMergeDialog } from './merge.js';
import { openSplitDialog } from './split.js';
import { openDedupeDialog } from './dedupe.js';
import { checkDuplicates } from './setops.js';

const views = {
  library: $('#view-library'),
  start: $('#view-start'),
  quiz: $('#view-quiz'),
  results: $('#view-results'),
};

const state = {
  view: null,
  set: null,
  key: null,
  url: null, // set when loaded via ?set=
  warnings: [],
  duplicates: 0, // possible duplicate pairs found when the set loaded
  session: null,
  quiz: null, // active quiz controller
};

/* ---------- helpers ---------- */

/** Encode a set URL for the query string while keeping it readable (/ and : unescaped). */
const encodeSetParam = (url) => encodeURIComponent(url).replace(/%2F/gi, '/').replace(/%3A/gi, ':');
const setHref = (url, resume) => `?set=${encodeSetParam(url)}${resume ? '&resume=1' : ''}`;

function show(name) {
  $('#loading').hidden = true;
  if (state.quiz && name !== 'quiz') {
    state.quiz.destroy();
    state.quiz = null;
  }
  for (const [k, v] of Object.entries(views)) v.hidden = k !== name;
  state.view = name;
  document.title = name === 'library' || !state.set ? 'qbank-player' : `${state.set.title} · qbank-player`;
  window.scrollTo(0, 0);
}

function focusHeading(view) {
  const h = view.querySelector('h1');
  if (h) {
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
  }
}

function showLoading() {
  for (const v of Object.values(views)) v.hidden = true;
  state.view = 'loading';
  $('#loading').hidden = false;
}

function getResumable() {
  if (!state.set) return null;
  const p = store.loadProgress(state.key);
  return p && !p.finished && isSessionValid(state.set, p) ? normalizeSession(state.set, p) : null;
}

/* ---------- library ---------- */

const MAX_SHOWN_ERRORS = 25;

function showLoadErrors(r, sourceLabel, heading = null) {
  const box = $('#load-errors');
  const errs = r.errors || [];
  setChildren(
    box,
    el('h2', { text: heading || `Couldn't load ${sourceLabel ? `"${sourceLabel}"` : 'this set'}` }),
    el(
      'ul',
      {},
      errs.slice(0, MAX_SHOWN_ERRORS).map((e) => el('li', { text: e })),
      errs.length > MAX_SHOWN_ERRORS ? el('li', { text: `…and ${errs.length - MAX_SHOWN_ERRORS} more.` }) : null
    ),
    r.snippet ? el('pre', { text: r.snippet }) : null,
    r.warnings && r.warnings.length
      ? el('details', {}, el('summary', { text: `${r.warnings.length} warning(s)` }), el('ul', {}, r.warnings.map((w) => el('li', { text: w }))))
      : null
  );
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

function clearLoadErrors() {
  const box = $('#load-errors');
  box.hidden = true;
  box.replaceChildren();
}

function showLibrary() {
  state.set = null;
  state.key = null;
  state.url = null;
  show('library');
  renderLibraryLists();
  loadBundled();
  renderDataSection();
  focusHeading(views.library);
}

/* ---------- your data: back up / restore ---------- */

function renderDataSection() {
  const ok = store.storageAvailable();
  $('#backup-btn').disabled = !ok;
  $('#restore-btn').disabled = !ok;
  $('#data-blocked').hidden = ok;
  for (const id of ['#backup-btn', '#restore-btn']) $(id).setAttribute('aria-describedby', ok ? 'data-note' : 'data-note data-blocked');
}

async function backUp() {
  const backup = await store.exportAll();
  const s = summarizeBackup(backup);
  downloadText(backupFilename(), JSON.stringify(backup, null, 2));
  toast(`Backup downloaded: ${pluralize(s.sets, 'set')}, ${pluralize(s.sessions, 'saved session')}.`);
}

/** Text of a file, or null after showing why it couldn't be read. */
async function readFile(file) {
  try {
    return await file.text();
  } catch (e) {
    if (state.view !== 'library') showLibrary();
    showLoadErrors({ errors: [`Could not read "${file.name}": ${e.message}`] }, file.name);
    return null;
  }
}

/** If `text` parses to something claiming to be a backup, return it (else null). */
function asBackup(text) {
  const p = parseJsonText(text);
  return p.errors.length === 0 && looksLikeBackup(p.data) ? p.data : null;
}

/** After a restore, apply the restored theme and text size (theme-init.js only reads them at page load). */
function applySavedTheme() {
  window.qbpTextSize?.refresh();
  const t = store.getJSON('theme');
  const root = document.documentElement;
  if (t === 'light' || t === 'dark') root.setAttribute('data-theme', t);
  else root.removeAttribute('data-theme');
  const btn = $('#theme-toggle');
  if (!btn) return;
  const dark = (root.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  const text = dark ? 'Switch to light theme' : 'Switch to dark theme';
  btn.textContent = dark ? '☀︎' : '☾';
  btn.setAttribute('aria-label', text);
  btn.title = text;
}

const restoreHeading =(label) => `Couldn't restore ${label ? `"${label}"` : 'this backup'}`;

/** Restore flow for a parsed backup: validate, summarize, ask merge/replace, import, re-render. */
async function restoreFlow(backup, sourceLabel) {
  if (state.view !== 'library') {
    if (location.search) history.pushState(null, '', location.pathname);
    showLibrary();
  }
  clearLoadErrors();
  const v = validateBackup(backup);
  if (!v.valid) {
    showLoadErrors({ errors: v.errors }, sourceLabel, restoreHeading(sourceLabel));
    return;
  }
  if (!store.storageAvailable()) {
    showLoadErrors({ errors: ['Browser storage is blocked or disabled, so nothing can be restored.'] }, sourceLabel, restoreHeading(sourceLabel));
    return;
  }
  const s = summarizeBackup(backup);
  const facts = [
    ['Created', s.createdAt ? s.createdAt.toLocaleString() : 'unknown date'],
    ['Question sets', String(s.sets)],
    ['Saved sessions', String(s.sessions)],
    ['Recent sets', String(s.recents)],
  ];
  const mode = await showModal({
    title: 'Restore backup?',
    body: [
      el('p', { text: sourceLabel ? `From "${sourceLabel}":` : 'This backup contains:' }),
      el('dl', { class: 'backup-facts' }, facts.map(([k, val]) => [el('dt', { text: k }), el('dd', { text: val })])),
      el('p', { text: 'Merge keeps your current data and adds what is missing; the newer of two saved sessions for the same set wins.' }),
      el('p', { class: 'backup-replace-warn small', text: 'Replace deletes all current progress, results, recent sets and preferences in this browser first. This cannot be undone.' }),
    ],
    actions: [
      { label: 'Cancel', value: null },
      { label: 'Replace current data', value: 'replace', variant: 'danger' },
      { label: 'Merge with current data', value: 'merge', variant: 'primary' },
    ],
    dismissValue: null,
  });
  if (!mode) return;
  const r = await store.importAll(backup, { mode });
  applySavedTheme();
  showLibrary(); // re-renders recents, resume buttons and this section
  if (r.errors.length && !r.restored.keys.length && !r.restored.sets.length) {
    showLoadErrors({ errors: r.errors }, sourceLabel, restoreHeading(sourceLabel));
    return;
  }
  const restoredSessions = r.restored.keys.filter((k) => k.startsWith('qbp:progress:')).length;
  const parts = [`${mode === 'replace' ? 'Replaced data' : 'Merged'}: restored ${pluralize(r.restored.sets.length, 'set')}, ${pluralize(restoredSessions, 'saved session')}`];
  if (r.skipped.length) parts.push(`${pluralize(r.skipped.length, 'item')} skipped (${mode === 'merge' ? 'kept your current copy' : 'not restorable'})`);
  if (r.errors.length) parts.push(`${pluralize(r.errors.length, 'problem')}`);
  toast(parts.join('; ') + '.');
  if (r.errors.length) showLoadErrors({ errors: r.errors }, sourceLabel, 'Some data could not be restored');
}

/* ---------- Recent and folders (#55) ---------- */

/** URLs of the bundled sets (always in Premade sets). Before sets/index.json loads, any sets/ URL counts. */
const isPremade = (r) => !!r.url && (bundledCache ? premadeUrls(bundledCache).has(r.url) : r.url.startsWith('sets/'));
const canFile = (r) => store.storageAvailable() && !isPremade(r) && (!!r.url || r.hasCopy);

function progressInfo(key) {
  const prog = key && store.loadProgress(key);
  const inProgress = !!(prog && !prog.finished && Array.isArray(prog.items) && prog.items.length > 0);
  return { prog, inProgress, answered: inProgress ? prog.items.filter((i) => i && i.chosen !== null).length : 0 };
}

/**
 * One saved set (a recent entry) as a list item. `folder` is the user folder it is listed under
 * (null in Recent); `filedIn` is the folder that holds it, for the Recent list's meta line.
 */
function recentItem(r, { folder = null, filedIn = null } = {}) {
  const { prog, inProgress, answered } = progressInfo(r.key);
  const last = store.loadLastResult(r.key);
  const meta = [
    `${r.count} question${r.count === 1 ? '' : 's'}`,
    r.url ? `from ${r.url}` : 'local file',
    `opened ${relativeTime(r.openedAt)}`,
    last ? `last score ${last.score}/${last.total}` : null,
    !folder && filedIn ? `in ${filedIn.name}` : null,
  ].filter(Boolean);
  const canOpen = !!r.url || r.hasCopy;
  return el(
    'li',
    { class: 'set-item', dataset: { key: r.key } },
    el(
      'div',
      { class: 'set-info' },
      el('div', { class: 'set-title', text: r.title }, ' ', inProgress ? el('span', { class: 'badge badge-warn', text: `In progress ${answered}/${prog.items.length}` }) : null),
      el('div', { class: 'set-meta', text: meta.join(' · ') })
    ),
    el(
      'div',
      { class: 'btn-row' },
      inProgress && canOpen ? el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: 'Resume', on: { click: () => openRecent(r, true) } }) : null,
      canOpen
        ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Open', attrs: { 'aria-label': `Open ${r.title}` }, on: { click: () => openRecent(r, false) } })
        : el('span', { class: 'muted small', text: 'Reload the file to open' }),
      canFile(r)
        ? el('button', {
            class: 'btn btn-sm move-btn',
            type: 'button',
            text: 'Move…',
            attrs: { 'aria-label': `Move ${r.title} to a folder` },
            on: { click: () => moveToFolder(r) },
          })
        : null,
      folder
        ? el('button', {
            class: 'btn btn-sm btn-ghost',
            type: 'button',
            text: '✕',
            attrs: { 'aria-label': `Take ${r.title} out of ${folder.name}` },
            on: { click: () => unfile(r, folder) },
          })
        : el('button', {
            class: 'btn btn-sm btn-ghost',
            type: 'button',
            text: '✕',
            attrs: { 'aria-label': `Remove ${r.title} from recent` },
            on: { click: () => confirmRemoveRecent(r, inProgress, filedIn) },
          })
    )
  );
}

/** Saved folders with sets that are no longer saved here dropped (and the cleaned list saved). */
function currentFolders(recents) {
  const folders = store.getFolders();
  const pruned = pruneFolders(folders, recents.map((r) => r.key));
  if (JSON.stringify(pruned) !== JSON.stringify(folders)) store.saveFolders(pruned);
  return pruned;
}

function renderLibraryLists() {
  const recents = store.getRecents();
  const folders = currentFolders(recents);
  const filed = filedKeys(folders);
  const shown = recentsToShow(recents, filed);
  $('#recent-section').hidden = shown.length === 0;
  $('#recent-list').replaceChildren(...shown.map((r) => recentItem(r, { filedIn: folderOf(folders, r.key) })));
  renderFolders(recents, folders);
}

function collapsedFolders() {
  const c = store.loadPrefs().collapsedFolders;
  return new Set(Array.isArray(c) ? c.filter((x) => typeof x === 'string') : []);
}

/** A collapsible folder: summary with name and set count, then `children`. Open/closed is remembered. */
function folderSection({ id, name, count, collapsed }, ...children) {
  const d = el(
    'details',
    { class: 'folder', id: `folder-${id}`, open: !collapsed.has(id) },
    el('summary', {}, el('span', { class: 'folder-name', text: name }), ' ', el('span', { class: 'folder-count', text: count == null ? '' : pluralize(count, 'set') })),
    el('div', { class: 'folder-body' }, ...children)
  );
  d.addEventListener('toggle', () => {
    const c = collapsedFolders();
    if (d.open === !c.has(id)) return;
    if (d.open) c.delete(id);
    else c.add(id);
    store.savePrefs({ collapsedFolders: [...c] });
  });
  return d;
}

function renderFolders(recents = store.getRecents(), folders = currentFolders(recents)) {
  const ok = store.storageAvailable();
  $('#new-folder-btn').disabled = !ok;
  $('#folders-blocked').hidden = ok;
  $('#new-folder-btn').setAttribute('aria-describedby', ok ? 'folders-note' : 'folders-note folders-blocked');
  const collapsed = collapsedFolders();
  const byKey = new Map(recents.map((r) => [r.key, r]));
  $('#folder-list').replaceChildren(
    folderSection({ id: PREMADE_ID, name: PREMADE_NAME, count: bundledCache ? bundledCache.length : null, collapsed }, premadeList(recents)),
    ...folders.map((f) => {
      const sets = f.setKeys.map((k) => byKey.get(k)).filter(Boolean);
      return folderSection(
        { id: f.id, name: f.name, count: sets.length, collapsed },
        el(
          'div',
          { class: 'btn-row folder-tools' },
          el('button', { class: 'btn btn-sm', type: 'button', text: 'Rename…', attrs: { 'aria-label': `Rename folder ${f.name}` }, on: { click: () => renameFolderFlow(f) } }),
          el('button', { class: 'btn btn-sm', type: 'button', text: 'Delete…', attrs: { 'aria-label': `Delete folder ${f.name}` }, on: { click: () => deleteFolderFlow(f, sets.length) } })
        ),
        el(
          'ul',
          { class: 'set-list' },
          sets.length ? sets.map((r) => recentItem(r, { folder: f })) : el('li', { class: 'empty', text: 'No sets yet. Use Move… on a recent set to file it here.' })
        )
      );
    })
  );
}

/** The Premade sets list: every set in sets/index.json. */
function premadeList(recents) {
  const ul = el('ul', { id: 'bundled-list', class: 'set-list' });
  if (bundledError) {
    ul.append(el('li', { class: 'empty', text: `Could not load sets/index.json (${bundledError}).` }));
    return ul;
  }
  if (!bundledCache) {
    ul.append(el('li', { class: 'empty', text: 'Loading…' }));
    return ul;
  }
  if (!bundledCache.length) {
    ul.append(el('li', { class: 'empty', text: 'No premade sets yet.' }));
    return ul;
  }
  ul.append(
    ...bundledCache.map((m) => {
      const url = `sets/${m.file}`;
      const recent = recents.find((r) => r.url === url);
      const { inProgress } = progressInfo(recent?.key);
      const title = m.title || m.file;
      return el(
        'li',
        { class: 'set-item' },
        el(
          'div',
          { class: 'set-info' },
          el('a', { class: 'set-title', href: setHref(url), text: title }),
          ' ',
          inProgress ? el('span', { class: 'badge badge-warn', text: 'In progress' }) : null,
          el('div', { class: 'set-meta', text: `${Number.isInteger(m.count) ? `${m.count} questions · ` : ''}${url}` })
        ),
        el(
          'div',
          { class: 'btn-row' },
          inProgress ? el('a', { class: 'btn btn-primary btn-sm', href: setHref(url, true), text: 'Resume' }) : null,
          el('a', { class: 'btn btn-sm', href: setHref(url), text: 'Open', attrs: { 'aria-label': `Open ${title}` } })
        )
      );
    })
  );
  return ul;
}

async function newFolderFlow() {
  if (await openNewFolderDialog()) renderLibraryLists();
}
async function renameFolderFlow(f) {
  if (await openRenameDialog(f)) renderLibraryLists();
}
async function deleteFolderFlow(f, count) {
  if (await confirmDeleteFolder(f, count)) renderLibraryLists();
}
async function moveToFolder(r) {
  if ((await openMoveDialog({ key: r.key, title: r.title })) !== undefined) renderLibraryLists();
}
function unfile(r, folder) {
  if (!store.saveFolders(moveSet(store.getFolders(), r.key, null))) return toast('Could not save: browser storage is blocked or full.');
  renderLibraryLists();
  toast(`Took "${r.title}" out of ${folder.name}`);
}

async function confirmRemoveRecent(r, inProgress, filedIn = null) {
  const parts = [`"${r.title}" will be removed from this list${filedIn ? ` and from the folder "${filedIn.name}"` : ''}.`];
  if (inProgress) parts.push('It has an unfinished session, and removing it also deletes that progress.');
  const ok = await showModal({
    title: 'Remove from recent?',
    body: parts.join(' '),
    actions: [
      { label: 'Cancel', value: false },
      { label: 'Remove', value: true, variant: 'primary' },
    ],
    dismissValue: false,
  });
  if (!ok) return;
  store.removeRecent(r.key);
  store.clearProgress(r.key);
  renderLibraryLists();
  toast('Removed from recent');
}

async function openRecent(r, resume) {
  if (r.url) {
    location.href = setHref(r.url, resume);
    return;
  }
  showLoading();
  const text = await store.getSetCopy(r.key);
  if (!text) {
    showLibrary();
    showLoadErrors({ errors: ['No saved copy of this set is available in this browser (storage may have been cleared). Load the file again.'] }, r.title);
    return;
  }
  await handleResult(loadSetFromText(text), { sourceLabel: r.title, resume });
}

let bundledCache = null;
let bundledError = null;
/** The bundled set manifest (cached after the first successful fetch); throws on failure. */
async function getBundledIndex() {
  if (bundledCache) return bundledCache;
  const res = await fetch('sets/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('index.json is not an array');
  bundledCache = data.filter((m) => m && typeof m.file === 'string');
  return bundledCache;
}

/** Load sets/index.json if needed, then redraw the lists (Premade sets and which sets can move). */
async function loadBundled() {
  if (bundledCache) return;
  try {
    await getBundledIndex();
    bundledError = null;
  } catch (e) {
    bundledError = e.message;
  }
  if (state.view === 'library') renderLibraryLists();
}

/* ---------- merge sets ---------- */

async function openMerge() {
  let bundled = [];
  try {
    bundled = await getBundledIndex();
  } catch {
    /* offline or missing manifest: recents and files can still be merged */
  }
  await openMergeDialog({
    bundled,
    recents: store.getRecents().filter((r) => r.hasCopy),
    storageOk: store.storageAvailable(),
    getSetCopy: store.getSetCopy,
    onPlay: playDerivedSet,
  });
}

/** Play a set made in the app (merged, split or de-duplicated): load it like a local file. */
function playDerivedSet(set) {
  return handleResult(loadSetFromText(JSON.stringify(set)), { sourceLabel: set.title });
}

/* ---------- loading ---------- */

async function handleResult(r, { url = null, sourceLabel = '', resume = false } = {}) {
  if (!r.ok) {
    if (state.view !== 'library') showLibrary();
    showLoadErrors(r, sourceLabel);
    return false;
  }
  clearLoadErrors();
  state.set = r.set;
  state.key = setKey(r.set);
  state.url = url;
  // Possible duplicate questions are reported like the loader's own warnings.
  const dups = checkDuplicates(r.set);
  state.warnings = [...(r.warnings || []), ...dups.warnings];
  state.duplicates = dups.pairs.length;

  // Keep the address bar meaningful: ?set=<url> for URL sets, bare page for local ones.
  if (url) history.replaceState(null, '', setHref(url));
  else if (location.search) history.pushState(null, '', location.pathname);

  await store.addRecent({ key: state.key, title: r.set.title, version: r.set.version, count: r.set.questions.length, url }, JSON.stringify(r.set));

  const progress = getResumable();
  if (resume && progress) beginQuiz(progress);
  else showStart();
  return true;
}

async function loadFile(file) {
  if (!file) return;
  showLoading();
  const text = await readFile(file);
  if (text == null) return;
  const backup = asBackup(text);
  if (backup) return restoreFlow(backup, file.name);
  await handleResult(loadSetFromText(text), { sourceLabel: file.name });
}

/** "Restore…" picker: anything chosen here is treated as a backup (wrong files get validateBackup() messages). */
async function restoreFile(file) {
  if (!file) return;
  const text = await readFile(file);
  if (text == null) return;
  const p = parseJsonText(text);
  if (p.errors.length) {
    clearLoadErrors();
    showLoadErrors(p, file.name, restoreHeading(file.name));
    return;
  }
  await restoreFlow(p.data, file.name);
}

async function loadUrl(url, resume) {
  showLoading();
  let r = await loadSetFromUrl(url);
  if (!r.ok && /Could not fetch/.test(r.errors[0] || '')) {
    // Offline or moved: fall back to the copy saved when it was last opened.
    const recent = store.getRecents().find((x) => x.url === url && x.hasCopy);
    const text = recent && (await store.getSetCopy(recent.key));
    if (text) {
      const r2 = loadSetFromText(text);
      if (r2.ok) {
        r2.warnings.unshift(`Couldn't fetch ${url}; using the copy saved in this browser.`);
        r = r2;
      }
    }
  }
  await handleResult(r, { url, sourceLabel: url, resume });
}

/* ---------- start / quiz / results ---------- */

function showStart() {
  show('start');
  renderStart(views.start, {
    set: state.set,
    warnings: state.warnings,
    progress: getResumable(),
    lastResult: store.loadLastResult(state.key),
    prefs: store.loadPrefs(),
    onStart: (opts, prefs) => {
      store.savePrefs(prefs);
      beginQuiz(buildSession(state.set, opts));
    },
    onResume: () => {
      const p = getResumable();
      if (p) beginQuiz(p);
    },
    onDiscard: () => {
      store.clearProgress(state.key);
      showStart();
      toast('Progress discarded');
    },
    onLibrary: backToLibrary,
    duplicates: state.duplicates,
    onSplit: () => openSplitDialog({ set: state.set, onPlay: playDerivedSet }),
    editHref: store.getRecents().some((r) => r.key === state.key && r.hasCopy) ? `create.html?edit=${encodeURIComponent(state.key)}#manual` : null,
    onRemoveDuplicates: () => openDedupeDialog({ set: state.set, onPlay: playDerivedSet }),
    ...startFolderTools(),
  });
  focusHeading(views.start);
}

/** Move to folder… on the Start screen, for a saved set that isn't a premade one. */
function startFolderTools() {
  const r = store.getRecents().find((x) => x.key === state.key);
  if (!r || !canFile(r)) return {};
  const key = r.key;
  return {
    folderName: folderOf(store.getFolders(), key)?.name || null,
    onMoveFolder: async () => {
      const id = await openMoveDialog({ key, title: r.title });
      if (id === undefined) return undefined;
      return id ? store.getFolders().find((f) => f.id === id)?.name || null : null;
    },
  };
}

function beginQuiz(session) {
  state.session = session;
  if (!store.saveProgress(state.key, session) && !store.storageAvailable()) {
    toast('Browser storage is unavailable; progress will not survive a refresh.');
  }
  show('quiz');
  state.quiz = startQuiz(views.quiz, {
    set: state.set,
    session,
    persist: () => store.saveProgress(state.key, session),
    onFinish: finishSession,
    onExit: () => {
      showStart();
      toast('Progress saved');
    },
  });
}

function finishSession() {
  const s = state.session;
  const r = scoreSession(state.set, s);
  store.saveLastResult(state.key, {
    at: Date.now(),
    mode: s.mode,
    score: r.score,
    total: r.total,
    missedIds: r.missedIds,
    flaggedIds: r.flaggedIds,
  });
  store.clearProgress(state.key);
  showResults();
}

function showResults() {
  show('results');
  const prev = state.session;
  const again = (ids, label) =>
    beginQuiz(
      buildSession(state.set, {
        mode: prev.mode,
        timerSec: prev.timerSec,
        shuffleQuestions: true,
        shuffleOptions: prev.settings ? prev.settings.shuffleOptions : true,
        askConfidence: prev.settings ? prev.settings.askConfidence !== false : true,
        ids,
        label,
      })
    );
  renderResults(views.results, {
    set: state.set,
    session: prev,
    onRedo: (ids, label) => again(ids, label),
    onRetake: () => again(prev.items.map((i) => i.id), ''),
    onLibrary: backToLibrary,
  });
  focusHeading(views.results);
}

function backToLibrary() {
  if (location.search) history.pushState(null, '', location.pathname);
  showLibrary();
}

/* ---------- routing ---------- */

async function route() {
  const params = new URLSearchParams(location.search);
  const open = params.get('open');
  if (open) {
    // From the Manual builder's Play now: a recent set (with a saved copy) by its key.
    history.replaceState(null, '', location.pathname);
    const recent = store.getRecents().find((r) => r.key === open);
    if (recent) await openRecent(recent, false);
    else {
      showLibrary();
      showLoadErrors({ errors: ['That set is not saved in this browser any more. Load its file instead.'] }, '');
    }
    return;
  }
  const url = params.get('set');
  if (url) {
    if (state.set && state.url === url) {
      if (state.view !== 'start') showStart();
      return;
    }
    await loadUrl(url, params.get('resume') === '1');
  } else {
    showLibrary();
  }
}

/* ---------- wiring ---------- */

function wireLibrary() {
  $('#file-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    loadFile(f);
  });
  $('#paste-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#paste-input').value;
    const backup = asBackup(text);
    if (backup) {
      $('#paste-input').value = '';
      await restoreFlow(backup, 'pasted backup');
      return;
    }
    showLoading();
    const ok = await handleResult(loadSetFromText(text), { sourceLabel: 'pasted JSON' });
    if (ok) $('#paste-input').value = '';
  });
  $('#merge-btn').addEventListener('click', openMerge);
  $('#new-folder-btn').addEventListener('click', newFolderFlow);
  $('#backup-btn').addEventListener('click', backUp);
  $('#restore-btn').addEventListener('click', () => $('#restore-input').click());
  $('#restore-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    restoreFile(f);
  });
}

function wireDragDrop() {
  const overlay = $('#drop-overlay');
  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const allowed = () => state.view === 'library' || state.view === 'start';
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (!allowed()) return;
    depth++;
    overlay.hidden = false;
  });
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // also stops the browser from navigating to the file
    e.dataTransfer.dropEffect = allowed() ? 'copy' : 'none';
  });
  document.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) overlay.hidden = true;
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    if (!allowed()) {
      toast('Finish or exit the current session to load another set.');
      return;
    }
    loadFile(e.dataTransfer.files[0]);
  });
}

window.addEventListener('popstate', route);
wireLibrary();
wireDragDrop();
route();
