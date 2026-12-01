// "Remove duplicates…" dialog, opened from the Start screen's duplicate warning: shows each
// likely duplicate pair side by side (the first question is kept, the second dropped;
// untick a pair to keep both), then Play now or Download JSON for the cleaned copy.
//
// The removal itself is removeDuplicates() in setops.js; the original set is not changed.
// Set text is untrusted: everything from a set goes into the DOM through textContent.

import { el, setChildren, showModal, toast, downloadText } from './dom.js';
import { removeDuplicates } from './setops.js';
import { slug, stripMarkdown, truncate } from './util.js';

const STEM_CHARS = 160;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Open the dialog. Resolves when it closes.
 * @param {{set: object, onPlay: (set: object) => any}} o
 */
export async function openDedupeDialog({ set, onPlay }) {
  const keep = new Set();
  const run = () => removeDuplicates(set, { keep });
  let result = run();
  const byId = new Map(set.questions.map((q, i) => [String(q.id), { q, i }]));

  const countLine = el('p', { class: 'merge-count', attrs: { role: 'status', 'aria-live': 'polite' } });
  const pairList = el('ul', { class: 'merge-pairs' });

  const renderCount = () => {
    countLine.textContent = `${plural(result.set.questions.length, 'question')} left, ${plural(result.dropped.length, 'duplicate')} removed.`;
  };

  const currentPairs = () =>
    [...result.dropped.map((d) => ({ ...d, drop: true })), ...result.keptDuplicates.map((d) => ({ ...d, drop: false }))].sort(
      (x, y) => (byId.get(x.id)?.i ?? 0) - (byId.get(y.id)?.i ?? 0)
    );
  let shownIds = '';

  const stemBlock = (label, id, labelClass = '') =>
    el(
      'div',
      { class: 'merge-pair-q' },
      el('div', { class: 'merge-pair-label' }, el('span', { class: labelClass, text: label }), ' ', el('code', { text: id })),
      el('p', { class: 'merge-pair-stem', text: truncate(stripMarkdown(byId.get(id)?.q.stem), STEM_CHARS) })
    );

  const markPair = (li, drop) => {
    li.classList.toggle('is-dropped', drop);
    li.classList.toggle('is-kept', !drop);
    li.querySelector('.merge-pair-fate').textContent = drop ? 'Drops' : 'Also keeps';
  };

  const onToggle = (cb, id) => {
    if (cb.checked) keep.delete(id);
    else keep.add(id);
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
        const cbId = `dedupe-pair-${slug(p.id)}-${byId.get(p.id)?.i ?? 0}`;
        const cb = el('input', { type: 'checkbox', id: cbId, checked: p.drop, dataset: { qid: p.id }, on: { change: () => onToggle(cb, p.id) } });
        const li = el(
          'li',
          { class: 'merge-pair', dataset: { qid: p.id } },
          el('div', { class: 'check-row' }, cb, el('label', { htmlFor: cbId }, `Drop ${p.id} (${Math.round(p.score * 100)}% similar to ${p.duplicateOf})`)),
          el('div', { class: 'merge-pair-qs' }, stemBlock('Keeps', p.duplicateOf), stemBlock('', p.id, 'merge-pair-fate'))
        );
        markPair(li, p.drop);
        return li;
      })
    );
    if (focusId) pairList.querySelector(`input[data-qid="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
  };

  renderCount();
  renderPairs();

  const body = [
    el('p', { text: 'Makes a copy without the second question of each likely duplicate pair. The original set is not changed.' }),
    el('dl', { class: 'backup-facts' }, el('dt', { text: 'New title' }), el('dd', { text: result.set.title })),
    countLine,
    el('p', { class: 'small', text: 'A ticked pair drops its second question. Untick a pair to keep both questions.' }),
    pairList,
  ];

  const choice = await showModal({
    title: 'Remove duplicates',
    className: 'modal-wide merge-dialog dedupe-dialog',
    body,
    actions: [
      { label: 'Cancel', value: null },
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
  });
  if (choice === 'play') await onPlay(result.set);
}
