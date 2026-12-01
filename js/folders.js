// Set folders (#55), DOM-free; unit-tested under Node. Storage I/O lives in storage.js.
//
// User folders are saved as `qbp:folders`: [{ id, name, setKeys: [setKey, …] }], in the order they
// were made. A set (a recent entry, by its key) is in at most one folder. The built-in
// **Premade sets** folder is not stored: it is built from sets/index.json, always exists, can't be
// renamed or deleted, and its sets can't be moved out.
//
// Sets in a folder don't count toward the Recent limit, so they keep their saved copy until they
// are taken out of the folder (see capRecents()).

export const PREMADE_ID = 'premade';
export const PREMADE_NAME = 'Premade sets';
export const MAX_FOLDER_NAME = 60;
export const MAX_RECENTS = 12;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameName = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** A new folder id: `f-` plus a time and random part. */
export const newFolderId = () => `f-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Tolerant read of saved folders: drops malformed entries, the reserved Premade id, repeated ids
 * and repeated set keys (a set stays in the first folder that has it). Never throws.
 */
export function normalizeFolders(raw) {
  const out = [];
  const ids = new Set([PREMADE_ID]);
  const filed = new Set();
  for (const f of Array.isArray(raw) ? raw : []) {
    if (!isObj(f) || typeof f.id !== 'string' || !f.id || ids.has(f.id)) continue;
    const name = typeof f.name === 'string' && f.name.trim() ? f.name.trim().slice(0, MAX_FOLDER_NAME) : 'Untitled folder';
    const setKeys = [];
    for (const k of Array.isArray(f.setKeys) ? f.setKeys : []) {
      if (typeof k === 'string' && k && !filed.has(k)) {
        filed.add(k);
        setKeys.push(k);
      }
    }
    ids.add(f.id);
    out.push({ id: f.id, name, setKeys });
  }
  return out;
}

/** Problem with a folder name, or null if it can be used. `exceptId` skips that folder (renaming). */
export function folderNameError(name, folders, exceptId = null) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) return 'Enter a folder name.';
  if (n.length > MAX_FOLDER_NAME) return `Use at most ${MAX_FOLDER_NAME} characters.`;
  if (sameName(n, PREMADE_NAME)) return `"${PREMADE_NAME}" is the built-in folder. Choose another name.`;
  const clash = normalizeFolders(folders).find((f) => f.id !== exceptId && sameName(f.name, n));
  if (clash) return `There is already a folder called "${clash.name}".`;
  return null;
}

/** Add a folder at the end. Returns { folders, folder } or { error } (folders unchanged). */
export function createFolder(folders, name, id = newFolderId()) {
  const list = normalizeFolders(folders);
  const error = folderNameError(name, list);
  if (error) return { error };
  const folder = { id, name: name.trim(), setKeys: [] };
  return { folders: [...list, folder], folder };
}

/** Rename a folder. Returns { folders } or { error }. */
export function renameFolder(folders, id, name) {
  const list = normalizeFolders(folders);
  if (!list.some((f) => f.id === id)) return { error: 'That folder no longer exists.' };
  const error = folderNameError(name, list, id);
  if (error) return { error };
  return { folders: list.map((f) => (f.id === id ? { ...f, name: name.trim() } : f)) };
}

/** Delete a folder. Its sets are not deleted: they become unfiled. */
export function deleteFolder(folders, id) {
  return normalizeFolders(folders).filter((f) => f.id !== id);
}

/** The folder that holds this set, or null. */
export function folderOf(folders, key) {
  return normalizeFolders(folders).find((f) => f.setKeys.includes(key)) || null;
}

/** Every set key that is in a folder. */
export function filedKeys(folders) {
  return new Set(normalizeFolders(folders).flatMap((f) => f.setKeys));
}

/**
 * Put a set in a folder (added at the end), taking it out of any other. `folderId` null (or an
 * unknown id) only takes it out, leaving it unfiled.
 */
export function moveSet(folders, key, folderId) {
  const list = normalizeFolders(folders).map((f) => ({ ...f, setKeys: f.setKeys.filter((k) => k !== key) }));
  if (typeof key !== 'string' || !key) return list;
  return list.map((f) => (f.id === folderId ? { ...f, setKeys: [...f.setKeys, key] } : f));
}

/** Drop set keys that aren't in `keys` (e.g. sets no longer saved in this browser). */
export function pruneFolders(folders, keys) {
  const keep = keys instanceof Set ? keys : new Set(keys || []);
  return normalizeFolders(folders).map((f) => ({ ...f, setKeys: f.setKeys.filter((k) => keep.has(k)) }));
}

/**
 * Merge folders from a backup into the current ones: folders match by id; a matching folder keeps
 * its current name and gets the backup's sets added after its own. Folders only in the backup are
 * added at the end (renamed "<name> (2)" if the name is taken). A set stays in the folder it is
 * already in here.
 */
export function mergeFolders(current, incoming) {
  const out = normalizeFolders(current);
  const filed = filedKeys(out);
  for (const f of normalizeFolders(incoming)) {
    const add = f.setKeys.filter((k) => !filed.has(k));
    for (const k of add) filed.add(k);
    const i = out.findIndex((x) => x.id === f.id);
    if (i >= 0) {
      out[i] = { ...out[i], setKeys: [...out[i].setKeys, ...add] };
      continue;
    }
    let name = f.name;
    for (let n = 2; folderNameError(name, out); n++) name = `${f.name.slice(0, MAX_FOLDER_NAME - 6)} (${n})`;
    out.push({ id: f.id, name, setKeys: add });
  }
  return out;
}

/**
 * Apply the Recent limit to a recents list (newest first): every set in a folder is kept, plus the
 * newest MAX_RECENTS unfiled ones. Returns { kept, dropped } (both keep the list's order).
 */
export function capRecents(list, filed = new Set(), max = MAX_RECENTS) {
  const kept = [];
  const dropped = [];
  let unfiled = 0;
  for (const r of Array.isArray(list) ? list : []) {
    if (filed.has(r.key)) kept.push(r);
    else if (unfiled < max) {
      unfiled++;
      kept.push(r);
    } else dropped.push(r);
  }
  return { kept, dropped };
}

/**
 * Which recents the Library's Recent list shows (newest first): the MAX_RECENTS most recently
 * opened sets, filed or not, plus every unfiled set, so no saved set is out of sight.
 */
export function recentsToShow(list, filed = new Set(), max = MAX_RECENTS) {
  return (Array.isArray(list) ? list : []).filter((r, i) => i < max || !filed.has(r.key));
}

/** `sets/<file>` URLs of the bundled sets (Premade sets), from the sets/index.json entries. */
export const premadeUrls = (index) => new Set((Array.isArray(index) ? index : []).filter((m) => m && typeof m.file === 'string').map((m) => `sets/${m.file}`));
