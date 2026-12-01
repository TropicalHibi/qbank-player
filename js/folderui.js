// Folder dialogs (#55), shared by the Library and the Start screen: New folder / Rename (a name
// field with inline errors), Delete folder (asks first; its sets stay, unfiled) and Move to folder.
// Model rules live in folders.js; this module only reads and writes through storage.js.

import { el, nextId, showModal, toast } from './dom.js';
import { MAX_FOLDER_NAME, PREMADE_NAME, createFolder, deleteFolder, folderOf, moveSet, renameFolder } from './folders.js';
import { pluralize } from './backup.js';
import * as store from './storage.js';

/** A labelled name field with an error line; `error(text)` shows or clears the error. */
function nameField(label, value = '') {
  const inputId = nextId('folder-name');
  const errId = nextId('folder-name-err');
  const input = el('input', {
    id: inputId,
    type: 'text',
    value,
    maxLength: MAX_FOLDER_NAME,
    attrs: { autocomplete: 'off', spellcheck: 'false' },
  });
  const err = el('p', { id: errId, class: 'field-error small', hidden: true });
  const wrap = el('div', { class: 'field' }, el('label', { attrs: { for: inputId }, text: label }), input, err);
  const error = (text) => {
    err.textContent = text || '';
    err.hidden = !text;
    if (text) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errId);
      input.focus();
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  };
  return { wrap, input, error };
}

/** Focus a dialog's field once it is open (showModal() focuses its primary button first). */
const focusSoon = (input) => setTimeout(() => input.isConnected && (input.focus(), input.select()), 0);

/** Pressing Enter in the field presses the dialog's primary button. */
function enterSubmits(input) {
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    input.closest('dialog')?.querySelector('.modal-actions .btn-primary')?.click();
  });
}

/** "New folder…": returns the new folder, or null if cancelled. */
export async function openNewFolderDialog() {
  const f = nameField('Folder name');
  enterSubmits(f.input);
  let made = null;
  focusSoon(f.input);
  await showModal({
    title: 'New folder',
    body: f.wrap,
    className: 'folder-dialog',
    dismissValue: false,
    actions: [
      { label: 'Cancel', value: false },
      {
        label: 'Make folder',
        value: true,
        variant: 'primary',
        onClick: () => {
          const r = createFolder(store.getFolders(), f.input.value);
          if (r.error) return f.error(r.error), false;
          if (!store.saveFolders(r.folders)) return f.error('Could not save: browser storage is blocked or full.'), false;
          made = r.folder;
          return true;
        },
      },
    ],
  });
  if (made) toast(`Made folder "${made.name}"`);
  return made;
}

/** "Rename…": returns true if renamed. */
export async function openRenameDialog(folder) {
  const f = nameField('Folder name', folder.name);
  enterSubmits(f.input);
  let done = false;
  focusSoon(f.input);
  await showModal({
    title: `Rename "${folder.name}"`,
    body: f.wrap,
    className: 'folder-dialog',
    dismissValue: false,
    actions: [
      { label: 'Cancel', value: false },
      {
        label: 'Rename',
        value: true,
        variant: 'primary',
        onClick: () => {
          const r = renameFolder(store.getFolders(), folder.id, f.input.value);
          if (r.error) return f.error(r.error), false;
          if (!store.saveFolders(r.folders)) return f.error('Could not save: browser storage is blocked or full.'), false;
          done = true;
          return true;
        },
      },
    ],
  });
  if (done) toast('Folder renamed');
  return done;
}

/** "Delete…": asks first. The folder's sets are kept, unfiled. Returns true if deleted. */
export async function confirmDeleteFolder(folder, count = folder.setKeys.length) {
  const ok = await showModal({
    title: `Delete "${folder.name}"?`,
    body: count
      ? el(
          'div',
          {},
          el('p', { text: `Its ${pluralize(count, 'set')} won't be deleted: ${count === 1 ? 'it stays' : 'they stay'} in Recent, unfiled.` }),
          el('p', { class: 'muted small', text: 'Unfiled sets count toward the Recent limit, so the oldest fall off as you open new sets.' })
        )
      : 'The folder is empty.',
    className: 'folder-dialog',
    dismissValue: false,
    actions: [
      { label: 'Cancel', value: false },
      { label: 'Delete folder', value: true, variant: 'primary' },
    ],
  });
  if (!ok) return false;
  store.saveFolders(deleteFolder(store.getFolders(), folder.id));
  toast(`Deleted folder "${folder.name}"`);
  return true;
}

/**
 * "Move to folder…" for one set: pick a folder, a new one, or no folder. Returns the chosen
 * folder id (null for no folder), or undefined if cancelled or unchanged.
 */
export async function openMoveDialog({ key, title }) {
  const folders = store.getFolders();
  const current = folderOf(folders, key);
  const group = nextId('move-folder');
  const radio = (value, label, checked) =>
    el('label', {}, el('input', { type: 'radio', name: group, value, checked }), el('span', { text: label }));
  const f = nameField('New folder name');
  f.wrap.classList.add('move-new-name');
  enterSubmits(f.input);
  const choices = el(
    'div',
    { class: 'radio-col' },
    radio('', 'No folder (Recent only)', !current),
    folders.map((x) => radio(x.id, x.name, current?.id === x.id)),
    radio('new', 'New folder…', false)
  );
  const showName = () => {
    const isNew = choices.querySelector('input:checked')?.value === 'new';
    f.wrap.hidden = !isNew;
    if (!isNew) f.error('');
  };
  choices.addEventListener('change', () => {
    showName();
    if (!f.wrap.hidden) f.input.focus();
  });
  showName();
  const body = el(
    'div',
    {},
    el('fieldset', {}, el('legend', { text: `Folder for "${title}"` }), choices, f.wrap),
    el('p', { class: 'muted small', text: `Sets in a folder are kept even when you open many others. ${PREMADE_NAME} holds only the bundled sets.` })
  );
  let picked;
  await showModal({
    title: 'Move to folder',
    body,
    className: 'folder-dialog',
    dismissValue: false,
    actions: [
      { label: 'Cancel', value: false },
      {
        label: 'Move',
        value: true,
        variant: 'primary',
        onClick: () => {
          let list = store.getFolders();
          let id = choices.querySelector('input:checked')?.value || null;
          if (id !== 'new' && (current?.id || null) === id) return true; // unchanged
          if (id === 'new') {
            const r = createFolder(list, f.input.value);
            if (r.error) return f.error(r.error), false;
            list = r.folders;
            id = r.folder.id;
          }
          if (store.saveFolders(moveSet(list, key, id))) picked = id;
          else toast('Could not save: browser storage is blocked or full.');
          return true;
        },
      },
    ],
  });
  if (picked !== undefined) {
    const name = picked ? store.getFolders().find((x) => x.id === picked)?.name : null;
    toast(name ? `Moved to "${name}"` : 'Taken out of its folder');
  }
  return picked;
}
