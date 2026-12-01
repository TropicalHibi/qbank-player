// Run: node tests/folders.test.mjs   (no dependencies)
import assert from 'node:assert/strict';

import {
  MAX_FOLDER_NAME,
  MAX_RECENTS,
  PREMADE_ID,
  PREMADE_NAME,
  capRecents,
  createFolder,
  deleteFolder,
  filedKeys,
  folderNameError,
  folderOf,
  mergeFolders,
  moveSet,
  newFolderId,
  normalizeFolders,
  premadeUrls,
  pruneFolders,
  recentsToShow,
  renameFolder,
} from '../js/folders.js';

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✕ ${name}\n      ${String(e && e.message).split('\n').join('\n      ')}`);
  }
}
const section = (s) => console.log(`\n${s}`);
const recent = (key, openedAt = 0) => ({ key, title: key, count: 3, url: null, hasCopy: true, openedAt });
const deepFreeze = (o) => {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
};

section('normalizeFolders');
test('keeps well-formed folders in order', () => {
  const f = [
    { id: 'a', name: 'Cardio', setKeys: ['k1'] },
    { id: 'b', name: 'Renal', setKeys: [] },
  ];
  assert.deepEqual(normalizeFolders(f), f);
});
test('drops malformed entries, the Premade id, repeated ids and repeated set keys', () => {
  const out = normalizeFolders([
    null,
    'x',
    { name: 'no id' },
    { id: PREMADE_ID, name: 'Fake premade', setKeys: [] },
    { id: 'a', name: '  Cardio  ', setKeys: ['k1', 'k1', 5, ''] },
    { id: 'a', name: 'Again', setKeys: [] },
    { id: 'b', name: '', setKeys: ['k1', 'k2'] },
    { id: 'c', name: 'No list' },
  ]);
  assert.deepEqual(out, [
    { id: 'a', name: 'Cardio', setKeys: ['k1'] },
    { id: 'b', name: 'Untitled folder', setKeys: ['k2'] },
    { id: 'c', name: 'No list', setKeys: [] },
  ]);
});
test('anything that is not an array gives no folders', () => {
  assert.deepEqual(normalizeFolders(null), []);
  assert.deepEqual(normalizeFolders({ id: 'a' }), []);
});

section('names');
test('folderNameError: empty, too long, reserved and taken (case-insensitive)', () => {
  const list = [{ id: 'a', name: 'Cardio', setKeys: [] }];
  assert.equal(folderNameError('   ', list), 'Enter a folder name.');
  assert.match(folderNameError('x'.repeat(MAX_FOLDER_NAME + 1), list), /at most 60 characters/);
  assert.match(folderNameError(' premade SETS ', list), /built-in folder/);
  assert.equal(folderNameError('cardio', list), 'There is already a folder called "Cardio".');
  assert.equal(folderNameError('cardio', list, 'a'), null, 'renaming a folder to its own name is fine');
  assert.equal(folderNameError('Renal', list), null);
});
test('PREMADE_NAME is "Premade sets"', () => assert.equal(PREMADE_NAME, 'Premade sets'));
test('newFolderId makes distinct f- ids', () => {
  const a = newFolderId();
  assert.match(a, /^f-[a-z0-9]+$/);
  assert.notEqual(a, newFolderId());
});

section('create, rename, delete');
test('createFolder adds at the end with a trimmed name; inputs not changed', () => {
  const list = deepFreeze([{ id: 'a', name: 'Cardio', setKeys: ['k1'] }]);
  const r = createFolder(list, '  Renal ', 'f-1');
  assert.deepEqual(r.folder, { id: 'f-1', name: 'Renal', setKeys: [] });
  assert.deepEqual(r.folders.map((f) => f.id), ['a', 'f-1']);
});
test('createFolder refuses a bad name and leaves no folders', () => {
  const r = createFolder([{ id: 'a', name: 'Cardio', setKeys: [] }], 'CARDIO', 'f-1');
  assert.match(r.error, /already a folder/);
  assert.equal(r.folders, undefined);
});
test('renameFolder renames; refuses unknown ids and taken names', () => {
  const list = deepFreeze([
    { id: 'a', name: 'Cardio', setKeys: [] },
    { id: 'b', name: 'Renal', setKeys: ['k'] },
  ]);
  assert.deepEqual(renameFolder(list, 'b', 'Kidney').folders[1], { id: 'b', name: 'Kidney', setKeys: ['k'] });
  assert.match(renameFolder(list, 'zz', 'X').error, /no longer exists/);
  assert.match(renameFolder(list, 'b', 'cardio').error, /already a folder/);
});
test('deleteFolder removes only that folder; its sets become unfiled', () => {
  const list = deepFreeze([
    { id: 'a', name: 'Cardio', setKeys: ['k1', 'k2'] },
    { id: 'b', name: 'Renal', setKeys: ['k3'] },
  ]);
  const out = deleteFolder(list, 'a');
  assert.deepEqual(out, [{ id: 'b', name: 'Renal', setKeys: ['k3'] }]);
  assert.equal(folderOf(out, 'k1'), null);
  assert.deepEqual([...filedKeys(out)], ['k3']);
});

section('moving sets');
test('moveSet files a set in one folder at a time, added at the end', () => {
  let list = deepFreeze([
    { id: 'a', name: 'Cardio', setKeys: ['k1'] },
    { id: 'b', name: 'Renal', setKeys: [] },
  ]);
  list = moveSet(list, 'k2', 'a');
  assert.deepEqual(list[0].setKeys, ['k1', 'k2']);
  list = moveSet(list, 'k1', 'b');
  assert.deepEqual(list[0].setKeys, ['k2']);
  assert.deepEqual(list[1].setKeys, ['k1']);
  assert.equal(folderOf(list, 'k1').id, 'b');
});
test('moveSet with null (or an unknown folder) leaves the set unfiled', () => {
  const list = [{ id: 'a', name: 'Cardio', setKeys: ['k1'] }];
  assert.deepEqual(moveSet(list, 'k1', null)[0].setKeys, []);
  assert.deepEqual(moveSet(list, 'k1', 'nope')[0].setKeys, []);
  assert.deepEqual(moveSet(list, '', 'a')[0].setKeys, ['k1'], 'a bad key changes nothing');
});
test('pruneFolders drops sets that are no longer saved', () => {
  const list = [{ id: 'a', name: 'Cardio', setKeys: ['k1', 'gone', 'k2'] }];
  assert.deepEqual(pruneFolders(list, ['k1', 'k2'])[0].setKeys, ['k1', 'k2']);
  assert.deepEqual(pruneFolders(list, new Set())[0].setKeys, []);
});
test('premadeUrls lists sets/<file> for each manifest entry', () => {
  assert.deepEqual([...premadeUrls([{ file: 'example.json' }, { title: 'no file' }, null])], ['sets/example.json']);
  assert.equal(premadeUrls('nope').size, 0);
});

section('Recent limit');
test(`capRecents keeps every filed set plus the newest ${MAX_RECENTS} unfiled`, () => {
  const list = Array.from({ length: 20 }, (_, i) => recent(`k${i}`, 100 - i)); // newest first
  const filed = new Set(['k15', 'k19']);
  const { kept, dropped } = capRecents(list, filed);
  assert.equal(kept.length, MAX_RECENTS + 2);
  assert.ok(kept.some((r) => r.key === 'k15') && kept.some((r) => r.key === 'k19'));
  assert.deepEqual(
    dropped.map((r) => r.key),
    ['k12', 'k13', 'k14', 'k16', 'k17', 'k18']
  );
  assert.deepEqual(kept.map((r) => r.key).slice(0, 3), ['k0', 'k1', 'k2'], 'order kept');
});
test('capRecents without folders is the plain 12 limit', () => {
  const list = Array.from({ length: 13 }, (_, i) => recent(`k${i}`));
  const { kept, dropped } = capRecents(list);
  assert.equal(kept.length, 12);
  assert.deepEqual(dropped.map((r) => r.key), ['k12']);
});
test('recentsToShow: the 12 newest plus every unfiled set, filed ones beyond 12 only in their folder', () => {
  const list = Array.from({ length: 16 }, (_, i) => recent(`k${i}`));
  const filed = new Set(['k0', 'k13', 'k14']);
  const shown = recentsToShow(list, filed).map((r) => r.key);
  assert.equal(shown.length, 14);
  assert.ok(shown.includes('k0'), 'a filed set among the newest 12 still shows in Recent');
  assert.ok(!shown.includes('k13') && !shown.includes('k14'));
  assert.ok(shown.includes('k12') && shown.includes('k15'), 'unfiled sets always show');
});

section('mergeFolders (backups)');
test('matching ids combine set lists; current name and order win', () => {
  const cur = deepFreeze([{ id: 'a', name: 'Cardio', setKeys: ['k1'] }]);
  const inc = deepFreeze([{ id: 'a', name: 'Heart', setKeys: ['k2', 'k1'] }]);
  assert.deepEqual(mergeFolders(cur, inc), [{ id: 'a', name: 'Cardio', setKeys: ['k1', 'k2'] }]);
});
test('new folders are added; a set already filed here stays where it is', () => {
  const cur = [{ id: 'a', name: 'Cardio', setKeys: ['k1'] }];
  const inc = [{ id: 'b', name: 'Renal', setKeys: ['k1', 'k3'] }];
  assert.deepEqual(mergeFolders(cur, inc), [
    { id: 'a', name: 'Cardio', setKeys: ['k1'] },
    { id: 'b', name: 'Renal', setKeys: ['k3'] },
  ]);
});
test('a new folder whose name is taken gets a number', () => {
  const cur = [{ id: 'a', name: 'Cardio', setKeys: [] }];
  const inc = [
    { id: 'b', name: 'cardio', setKeys: [] },
    { id: 'c', name: 'Cardio', setKeys: [] },
  ];
  assert.deepEqual(
    mergeFolders(cur, inc).map((f) => f.name),
    ['Cardio', 'cardio (2)', 'Cardio (3)']
  );
});
test('malformed input on either side is tolerated', () => {
  assert.deepEqual(mergeFolders(null, [{ id: 'a', name: 'A', setKeys: [] }]), [{ id: 'a', name: 'A', setKeys: [] }]);
  assert.deepEqual(mergeFolders([{ id: 'a', name: 'A', setKeys: [] }], 'nope'), [{ id: 'a', name: 'A', setKeys: [] }]);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
