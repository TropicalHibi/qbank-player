// "Merge sets…" dialog for the Library: pick bundled sets, recent sets with a saved copy,
// or files from disk; set a title and near-duplicate removal; preview (total, renamed ids,
// duplicate pairs with a per-pair keep); then Play now or Download JSON.
//
// The merge itself is mergeSets() in setops.js. Set text is untrusted: everything from a
// set goes into the DOM through textContent.

import { el, setChildren, showModal, toast, downloadText, announce, nextId } from './dom.js';
import { loadSetFromText, loadSetFromUrl } from './loader.js';
import { mergeSets, defaultMergeTitle } from './setops.js';
import { slug, stripMarkdown, truncate } from './util.js';

const STEM_CHARS = 160;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Open the merge dialog. Resolves when it closes.
 * @param {{
 *   bundled: {file: string, title?: string, count?: number}[],
 *   recents: {key: string, title: string, count: number, url: string|null}[],
 *   storageOk: boolean,
 *   getSetCopy: (key: string) => Promise<string|null>,
 *   onPlay: (set: object) => any,
 * }} o recents should already be limited to entries with a saved copy.
 */
export async function openMergeDialog({ bundled = [], recents = [], storageOk = true, getSetCopy, onPlay }) {
  const bundledUrls = new Set(bundled.map((m) => `sets/${m.file}`));
  /** @type {{id: string, title: string, count: number|null, origin: string, checked: boolean, set: object|null, load: () => Promise<object>}[]} */
  const sources = [
    ...bundled.map((m) => ({
      id: nextId('merge-src'),
      title: m.title || m.file,
      count: Number.isInteger(m.count) ? m.count : null,
      origin: 'bundled',
      checked: false,
      set: null,
      load: async () => {
        const r = await loadSetFromUrl(`sets/${m.file}`);
        if (!r.ok) throw new Error(r.errors[0] || 'could not load it');
        return r.set;
      },
    })),
    ...recents
      .filter((r) => !(r.url && bundledUrls.has(r.url)))
      .map((r) => ({
        id: nextId('merge-src'),
        title: r.title,
        count: Number.isInteger(r.count) ? r.count : null,
        origin: 'recent',
        checked: false,
        set: null,
        load: async () => {
          const text = await getSetCopy(r.key);
          if (!text) throw new Error('no saved copy in this browser; load the file again');
          const res = loadSetFromText(text);
          if (!res.ok) throw new Error(res.errors[0] || 'the saved copy is not a valid set');
          return res.set;
        },
      })),
  ];
  const opts = { title: '', titleEdited: false, dedupe: true, keep: new Set() };

  for (;;) {
    const go = await pickStep(sources, opts, storageOk);
    if (!go) return;
    const chosen = sources.filter((s) => s.checked).map((s) => s.set);
    const next = await previewStep(chosen, opts);
    if (next === 'back') continue;
    if (next && next.play) await onPlay(next.play);
    return;
  }
}

/* ---------- step 1: pick ---------- */

function pickStep(sources, opts, storageOk) {
  const titleId = nextId('merge-title');
  const dedupeId = nextId('merge-dedupe');
  const errorBox = el('p', { class: 'merge-error small', attrs: { role: 'alert' }, hidden: true });
  const list = el('ul', { class: 'merge-sources' });
  const titleInput = el('input', { type: 'text', id: titleId, value: opts.title, attrs: { autocomplete: 'off', spellcheck: 'false' } });
  const dedupeBox = el('input', { type: 'checkbox', id: dedupeId, checked: opts.dedupe });
  const fileInput = el('input', { type: 'file', class: 'sr-only', attrs: { accept: '.json,application/json,text/plain', multiple: true } });

  const selectedTitles = () => sources.filter((s) => s.checked).map((s) => s.title);
  const syncTitle = () => {
    if (!opts.titleEdited) titleInput.value = selectedTitles().length ? defaultMergeTitle(selectedTitles()) : '';
    opts.title = titleInput.value;
  };
  const showError = (msg) => {
    errorBox.textContent = msg || '';
    errorBox.hidden = !msg;
  };

  const renderList = () => {
    if (!sources.length) {
      setChildren(list, el('li', { class: 'empty', text: 'No sets to pick yet. Add files from disk below.' }));
      return;
    }
    setChildren(
      list,
      sources.map((s) => {
        const cb = el('input', {
          type: 'checkbox',
          id: s.id,
          checked: s.checked,
          on: {
            change: () => {
              s.checked = cb.checked;
              showError('');
              syncTitle();
            },
          },
        });
        const meta = [s.count != null ? plural(s.count, 'question') : null, { bundled: 'bundled', recent: 'recent', file: 'file' }[s.origin]].filter(Boolean).join(' · ');
        return el(
          'li',
          { class: 'merge-source' },
          cb,
          el('label', { htmlFor: s.id }, el('span', { class: 'merge-source-title', text: s.title }), ' ', el('span', { class: 'merge-source-meta', text: meta }))
        );
      })
    );
  };

  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    const problems = [];
    let added = 0;
    for (const f of files) {
      let text;
      try {
        text = await f.text();
      } catch (e) {
        problems.push(`Could not read "${f.name}": ${e.message}`);
        continue;
      }
      const r = loadSetFromText(text);
      if (!r.ok) {
        problems.push(`"${f.name}" is not a valid set: ${r.errors[0] || 'unknown error'}`);
        continue;
      }
      sources.push({ id: nextId('merge-src'), title: r.set.title, count: r.set.questions.length, origin: 'file', checked: true, set: r.set, load: async () => r.set });
      added++;
    }
    renderList();
    syncTitle();
    showError(problems.join(' '));
    if (added) announce(`Added ${plural(added, 'file')}.`);
  });

  titleInput.addEventListener('input', () => {
    opts.titleEdited = titleInput.value.trim() !== '';
    opts.title = titleInput.value;
  });
  dedupeBox.addEventListener('change', () => (opts.dedupe = dedupeBox.checked));

  renderList();
  syncTitle();

  const body = [
    el('p', { text: 'Tick two or more sets to combine into one new set. The original sets are not changed.' }),
    storageOk ? null : el('p', { class: 'merge-note small', text: 'Browser storage is blocked, so only bundled sets and files from disk can be merged.' }),
    el('fieldset', { class: 'merge-fieldset' }, el('legend', { text: 'Sets' }), list),
    el('p', {}, el('label', { class: 'btn btn-sm file-btn' }, 'Add files…', fileInput)),
    el('div', { class: 'field' }, el('label', { htmlFor: titleId, text: 'Title' }), titleInput),
    el('div', { class: 'check-row' }, dedupeBox, el('label', { htmlFor: dedupeId, text: 'Remove near-duplicates' })),
    errorBox,
  ];

  return showModal({
    title: 'Merge sets',
    className: 'modal-wide merge-dialog',
    body,
    actions: [
      { label: 'Cancel', value: false },
      {
        label: 'Preview',
        value: true,
        variant: 'primary',
        onClick: async () => {
          const picked = sources.filter((s) => s.checked);
          if (picked.length < 2) {
            showError('Tick at least two sets to merge.');
            return false;
          }
          const problems = [];
          for (const s of picked) {
            if (s.set) continue;
            try {
              s.set = await s.load();
            } catch (e) {
              problems.push(`Couldn't load "${s.title}": ${e.message}.`);
            }
          }
          if (problems.length) {
            showError(problems.join(' '));
            return false;
          }
          opts.title = titleInput.value;
          opts.dedupe = dedupeBox.checked;
          return true;
        },
      },
    ],
    dismissValue: false,
  });
}

/* ---------- step 2: preview ---------- */

function previewStep(sets, opts) {
  const title = opts.title.trim() || defaultMergeTitle(sets.map((s) => s.title));
  // Every merged question (before dedupe), for stems and a stable pair order.
  const all = mergeSets(sets, { title });
  const byId = new Map(all.set.questions.map((q, i) => [q.id, { q, i }]));
  const run = () => mergeSets(sets, { title, dedupe: opts.dedupe, keep: opts.keep });
  let result = run();

  const countLine = el('p', { class: 'merge-count', attrs: { role: 'status', 'aria-live': 'polite' } });
  const pairList = el('ul', { class: 'merge-pairs' });

  const renderCount = () => {
    const n = result.set.questions.length;
    const parts = [`${plural(n, 'question')} from ${plural(sets.length, 'set')}`];
    if (opts.dedupe) parts.push(`${plural(result.dropped.length, 'near-duplicate')} dropped`);
    countLine.textContent = parts.join(', ') + '.';
  };

  const stemBlock = (label, id, sourceTitle, labelClass = '') =>
    el(
      'div',
      { class: 'merge-pair-q' },
      el('div', { class: 'merge-pair-label' }, el('span', { class: labelClass, text: label }), ' ', el('code', { text: id }), el('span', { text: ` · ${sourceTitle}` })),
      el('p', { class: 'merge-pair-stem', text: truncate(stripMarkdown(byId.get(id)?.q.stem), STEM_CHARS) })
    );

  const currentPairs = () =>
    [...result.dropped.map((d) => ({ ...d, drop: true })), ...result.keptDuplicates.map((d) => ({ ...d, drop: false }))].sort(
      (x, y) => (byId.get(x.id)?.i ?? 0) - (byId.get(y.id)?.i ?? 0)
    );
  let shownIds = '';

  const markPair = (li, drop) => {
    li.classList.toggle('is-dropped', drop);
    li.classList.toggle('is-kept', !drop);
    li.querySelector('.merge-pair-fate').textContent = drop ? 'Drops' : 'Also keeps';
  };

  const onToggle = (cb, id) => {
    if (cb.checked) opts.keep.delete(id);
    else opts.keep.add(id);
    result = run();
    renderCount();
    const pairs = currentPairs();
    // Usually the same pairs, so update them in place (keeps focus and the scroll position).
    // Keeping one question can expose a new pair (it may duplicate a later one): re-render then.
    if (pairs.map((p) => p.id).join('\n') === shownIds) {
      for (const p of pairs) {
        const li = pairList.querySelector(`li[data-qid="${CSS.escape(p.id)}"]`);
        if (li) markPair(li, p.drop);
      }
    } else {
      renderPairs(id);
    }
  };

  const renderPairs = (focusId) => {
    const pairs = currentPairs();
    shownIds = pairs.map((p) => p.id).join('\n');
    if (!pairs.length) {
      setChildren(pairList, el('li', { class: 'empty', text: 'No near-duplicates found.' }));
      return;
    }
    setChildren(
      pairList,
      pairs.map((p) => {
        const cbId = `merge-pair-${slug(p.id)}-${byId.get(p.id)?.i ?? 0}`;
        const cb = el('input', { type: 'checkbox', id: cbId, checked: p.drop, dataset: { qid: p.id }, on: { change: () => onToggle(cb, p.id) } });
        const li = el(
          'li',
          { class: 'merge-pair', dataset: { qid: p.id } },
          el('div', { class: 'check-row' }, cb, el('label', { htmlFor: cbId }, `Drop ${p.id} (${Math.round(p.score * 100)}% similar to ${p.duplicateOf})`)),
          el(
            'div',
            { class: 'merge-pair-qs' },
            stemBlock('Keeps', p.duplicateOf, sourceOf(p.duplicateOf)),
            stemBlock('', p.id, p.sourceTitle, 'merge-pair-fate')
          )
        );
        markPair(li, p.drop);
        return li;
      })
    );
    if (focusId) pairList.querySelector(`input[data-qid="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
  };

  // Source title of a merged id that was not renamed (unique across sources).
  const sourceOf = (id) => {
    const r = all.renamed.find((x) => x.to === id);
    if (r) return r.sourceTitle;
    const s = sets.find((set) => set.questions.some((q) => String(q.id) === id));
    return s ? s.title : '';
  };

  renderCount();
  if (opts.dedupe) renderPairs();

  const renamed = all.renamed;
  const body = [
    el('dl', { class: 'backup-facts' }, el('dt', { text: 'Title' }), el('dd', { text: title }), el('dt', { text: 'Sources' }), el('dd', { text: sets.map((s) => s.title).join(' + ') })),
    countLine,
    renamed.length
      ? el(
          'details',
          { class: 'merge-renamed' },
          el('summary', { text: `${plural(renamed.length, 'id')} renamed so every id stays unique` }),
          el(
            'ul',
            { class: 'small' },
            renamed.map((r) => el('li', {}, el('code', { text: r.from }), ' → ', el('code', { text: r.to }), el('span', { text: ` · ${r.sourceTitle}` })))
          )
        )
      : el('p', { class: 'small', text: 'No ids needed renaming.' }),
    opts.dedupe
      ? [
          el('h3', { class: 'merge-subhead', text: 'Near-duplicates' }),
          el('p', { class: 'small', text: 'A ticked pair drops its second question. Untick a pair to keep both questions.' }),
          pairList,
        ]
      : el('p', { class: 'small', text: 'Near-duplicates are kept (removal is off).' }),
  ];

  return showModal({
    title: 'Preview merge',
    className: 'modal-wide merge-dialog',
    body,
    actions: [
      { label: 'Back', value: 'back' },
      {
        label: 'Download JSON',
        value: null,
        onClick: () => {
          downloadText(`${slug(result.set.title)}.json`, JSON.stringify(result.set, null, 2), 'application/json', countLine.closest('dialog') || document.body);
          toast(`Downloaded ${plural(result.set.questions.length, 'question')}.`);
          return false;
        },
      },
      { label: 'Play now', value: 'play', variant: 'primary' },
    ],
    dismissValue: null,
  }).then((v) => (v === 'play' ? { play: result.set } : v));
}
