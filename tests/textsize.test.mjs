// Run: node tests/textsize.test.mjs   (no dependencies)
// Runs the classic script js/theme-init.js in a sandbox with a stubbed DOM and localStorage,
// to check the text size control (#34): before-first-paint apply, stepping, persistence in
// `qbp:prefs`, blocked storage. Also checks that savePrefs() keeps keys it doesn't own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = fs.readFileSync(path.join(root, 'js', 'theme-init.js'), 'utf8');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✕ ${name}\n      ${String(e && e.message).split('\n').join('\n      ')}`);
  }
}
const section = (s) => console.log(`\n${s}`);

/* ---------- stubs ---------- */

class FakeEl {
  constructor(id) {
    this.id = id;
    this.attrs = {};
    this.textContent = '';
    this.title = '';
    this.listeners = {};
    this.style = {
      props: {},
      get fontSize() {
        return this.props['font-size'] || '';
      },
      set fontSize(v) {
        this.props['font-size'] = v;
      },
      removeProperty(k) {
        delete this.props[k];
      },
    };
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return k in this.attrs ? this.attrs[k] : null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  click() {
    for (const fn of this.listeners.click || []) fn();
  }
}

class FakeStorage {
  constructor(init = {}) {
    this.map = new Map(Object.entries(init));
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

/** Runs theme-init.js. `storage`: a FakeStorage, or 'blocked' (every access throws). */
function boot({ storage = new FakeStorage(), header = true } = {}) {
  const html = new FakeEl('html');
  const els = {};
  if (header) for (const id of ['text-size', 'text-smaller', 'text-larger', 'text-size-status', 'theme-toggle']) els[id] = new FakeEl(id);
  const docListeners = {};
  const document = {
    documentElement: html,
    getElementById: (id) => els[id] || null,
    addEventListener: (t, fn) => (docListeners[t] ||= []).push(fn),
  };
  const window = {};
  const sandbox = { document, window, matchMedia: () => ({ matches: false, addEventListener() {} }) };
  window.matchMedia = sandbox.matchMedia;
  if (storage === 'blocked') {
    Object.defineProperty(sandbox, 'localStorage', {
      get() {
        throw new Error('SecurityError: blocked');
      },
    });
  } else sandbox.localStorage = storage;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT, sandbox);
  const painted = { fontSize: html.style.fontSize, size: html.getAttribute('data-text-size') }; // state before DOMContentLoaded
  for (const fn of docListeners.DOMContentLoaded || []) fn();
  return { html, els, window, storage, painted };
}
const prefsOf = (storage) => JSON.parse(storage.getItem('qbp:prefs'));
const withPrefs = (p) => new FakeStorage({ 'qbp:prefs': JSON.stringify(p) });

/* ---------- tests ---------- */

section('before first paint');

await test('no saved size: 100%, root font-size left to the browser', () => {
  const { painted, html } = boot();
  assert.equal(painted.size, '100');
  assert.equal(painted.fontSize, '');
  assert.equal(html.style.fontSize, '');
});

await test('saved size is applied as a percentage before DOMContentLoaded', () => {
  const { painted } = boot({ storage: withPrefs({ mode: 'exam', textSize: 125 }) });
  assert.equal(painted.size, '125');
  assert.equal(painted.fontSize, '125%');
});

await test('invalid saved values fall back to 100%', () => {
  for (const bad of [300, '125', 0, null, 112.5]) {
    const { painted } = boot({ storage: withPrefs({ textSize: bad }) });
    assert.equal(painted.size, '100', `textSize ${JSON.stringify(bad)}`);
    assert.equal(painted.fontSize, '');
  }
});

await test('corrupt prefs JSON falls back to 100%', () => {
  const { painted } = boot({ storage: new FakeStorage({ 'qbp:prefs': '{oops' }) });
  assert.equal(painted.size, '100');
});

await test('runs without the header (page with no control)', () => {
  const { painted } = boot({ header: false, storage: withPrefs({ textSize: 90 }) });
  assert.equal(painted.fontSize, '90%');
});

section('control');

await test('accessible name shows the current value', () => {
  const { els } = boot({ storage: withPrefs({ textSize: 112 }) });
  assert.equal(els['text-size'].getAttribute('aria-label'), 'Text size 112%');
  assert.equal(els['text-size-status'].textContent, '', 'nothing announced on load');
});

await test('A+ steps through 112, 125, 140 and stops at 140', () => {
  const { els, html } = boot();
  const seen = [];
  for (let i = 0; i < 5; i++) {
    els['text-larger'].click();
    seen.push(html.getAttribute('data-text-size'));
  }
  assert.deepEqual(seen, ['112', '125', '140', '140', '140']);
  assert.equal(html.style.fontSize, '140%');
  assert.equal(els['text-larger'].getAttribute('aria-disabled'), 'true');
  assert.equal(els['text-smaller'].getAttribute('aria-disabled'), 'false');
  assert.equal(els['text-size'].getAttribute('aria-label'), 'Text size 140%');
  assert.equal(els['text-size-status'].textContent, 'Text size 140%', 'change announced');
});

await test('A− steps down to 90 and stops; back at 100 the inline size is removed', () => {
  const { els, html } = boot({ storage: withPrefs({ textSize: 112 }) });
  els['text-smaller'].click();
  assert.equal(html.style.fontSize, '');
  assert.equal(html.getAttribute('data-text-size'), '100');
  els['text-smaller'].click();
  els['text-smaller'].click();
  assert.equal(html.style.fontSize, '90%');
  assert.equal(els['text-smaller'].getAttribute('aria-disabled'), 'true');
});

await test('a change is saved in qbp:prefs and keeps the other prefs', () => {
  const storage = withPrefs({ mode: 'exam', timed: true });
  const { els } = boot({ storage });
  els['text-larger'].click();
  assert.deepEqual(prefsOf(storage), { mode: 'exam', timed: true, textSize: 112 });
});

await test('a saved size survives a reload', () => {
  const storage = new FakeStorage();
  boot({ storage }).els['text-larger'].click();
  const again = boot({ storage });
  assert.equal(again.painted.fontSize, '112%');
});

await test('storage blocked: 100% on load, the control still works for the page', () => {
  const { els, html, painted } = boot({ storage: 'blocked' });
  assert.equal(painted.size, '100');
  els['text-larger'].click();
  assert.equal(html.style.fontSize, '112%');
  assert.equal(els['text-size'].getAttribute('aria-label'), 'Text size 112%');
});

await test('qbpTextSize.refresh() re-reads storage (used after a restore)', () => {
  const storage = new FakeStorage();
  const { window, html, els } = boot({ storage });
  storage.setItem('qbp:prefs', JSON.stringify({ textSize: 140 }));
  window.qbpTextSize.refresh();
  assert.equal(html.style.fontSize, '140%');
  assert.equal(els['text-size'].getAttribute('aria-label'), 'Text size 140%');
  assert.deepEqual([...window.qbpTextSize.SIZES], [90, 100, 112, 125, 140]);
});

section('storage.savePrefs');

await test('savePrefs merges, so the start screen keeps textSize', async () => {
  globalThis.localStorage = new FakeStorage({ 'qbp:prefs': JSON.stringify({ textSize: 125, mode: 'tutor' }) });
  const store = await import('../js/storage.js');
  store.savePrefs({ mode: 'exam', timed: false });
  assert.deepEqual(store.loadPrefs(), { textSize: 125, mode: 'exam', timed: false });
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
