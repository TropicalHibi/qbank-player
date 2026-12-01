// "Split set…" dialog for the Start screen: split the loaded set by tag or into chunks of
// N questions, preview the parts (title and question count), then download each part as
// its own JSON file (all at once, or one at a time) or play one.
//
// The split itself is splitSetFiles() in setops.js. Set text is untrusted: everything
// from a set goes into the DOM through textContent.

import { el, setChildren, showModal, toast, downloadText, nextId } from './dom.js';
import { splitSetFiles } from './setops.js';
import { questionTags } from './session.js';

export const DEFAULT_CHUNK = 20;
const DOWNLOAD_GAP_MS = 350; // browsers are likelier to allow several downloads when they are spaced out
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Open the split dialog. Resolves when it closes.
 * @param {{set: object, onPlay: (set: object) => any}} o
 */
export async function openSplitDialog({ set, onPlay }) {
  const total = set.questions.length;
  const hasTags = set.questions.some((q) => questionTags(q).length > 0);
  const st = { by: 'count', size: Math.min(DEFAULT_CHUNK, Math.max(1, total)), parts: [] };
  let playSet = null;

  const name = nextId('split-by');
  const sizeId = nextId('split-size');
  const sizeHintId = nextId('split-size-hint');
  const tagHintId = nextId('split-tag-hint');

  const byCount = el('input', { type: 'radio', name, value: 'count', checked: true });
  const byTag = el('input', { type: 'radio', name, value: 'tag', disabled: !hasTags, attrs: { 'aria-describedby': tagHintId } });
  const sizeInput = el('input', {
    type: 'number',
    id: sizeId,
    class: 'inline-input',
    value: String(st.size),
    attrs: { min: 1, max: Math.max(1, total), step: 1, inputmode: 'numeric', 'aria-describedby': sizeHintId },
  });
  const sizeRow = el(
    'div',
    { class: 'field split-size' },
    el('div', { class: 'check-row' }, el('label', { htmlFor: sizeId, text: 'Questions per set' }), sizeInput),
    el('p', { class: 'hint', id: sizeHintId, text: `Between 1 and ${total}. The last set holds what is left.` })
  );
  const tagHint = el('p', {
    class: 'hint',
    id: tagHintId,
    text: hasTags ? 'One set per tag, plus one for untagged questions. A question with several tags goes in each of their sets.' : 'This set has no tags.',
  });
  const errorBox = el('p', { class: 'merge-error small', attrs: { role: 'alert' }, hidden: true });
  const countLine = el('p', { class: 'merge-count split-count', attrs: { role: 'status', 'aria-live': 'polite' } });
  const list = el('ul', { class: 'split-parts' });

  const dialog = () => list.closest('dialog');

  const download = (p) => downloadText(p.filename, JSON.stringify(p.set, null, 2), 'application/json', dialog() || document.body);

  const render = () => {
    errorBox.hidden = true;
    sizeRow.hidden = st.by !== 'count';
    if (st.by === 'count') {
      const n = Number(sizeInput.value);
      if (!Number.isInteger(n) || n < 1 || n > total) {
        st.parts = [];
        errorBox.textContent = `Enter a whole number of questions per set, from 1 to ${total}.`;
        errorBox.hidden = false;
        countLine.textContent = '';
        setChildren(list);
        return;
      }
      st.size = n;
    }
    st.parts = splitSetFiles(set, st.by === 'tag' ? { by: 'tag' } : { by: 'count', size: st.size });
    countLine.textContent = st.parts.length === 1 ? '1 set: the whole set, as one file.' : `${plural(st.parts.length, 'set')}.`;
    setChildren(
      list,
      st.parts.map((p) =>
        el(
          'li',
          { class: 'split-part' },
          el(
            'div',
            { class: 'split-part-info' },
            el('span', { class: 'merge-source-title split-part-title', text: p.set.title }),
            ' ',
            el('span', { class: 'merge-source-meta split-part-meta', text: `${plural(p.set.questions.length, 'question')} · ${p.filename}` })
          ),
          el(
            'div',
            { class: 'btn-row' },
            el('button', {
              class: 'btn btn-sm',
              type: 'button',
              text: 'Download',
              attrs: { 'aria-label': `Download ${p.set.title}` },
              on: {
                click: () => {
                  download(p);
                  toast(`Downloaded ${p.filename}.`);
                },
              },
            }),
            el('button', {
              class: 'btn btn-sm',
              type: 'button',
              text: 'Play',
              attrs: { 'aria-label': `Play ${p.set.title}` },
              on: {
                click: () => {
                  playSet = p.set;
                  dialog()?.close();
                },
              },
            })
          )
        )
      )
    );
    const all = dialog()?.querySelector('.modal-actions .btn-primary');
    if (all) all.textContent = downloadAllLabel();
  };

  const downloadAllLabel = () => (st.parts.length ? `Download ${plural(st.parts.length, 'file')}` : 'Download files');

  for (const r of [byCount, byTag]) {
    r.addEventListener('change', () => {
      if (r.checked) st.by = r.value;
      render();
    });
  }
  sizeInput.addEventListener('input', render);

  render();

  const body = [
    el('p', { text: 'Split this set into smaller sets. Each one downloads as its own JSON file; this set is not changed.' }),
    el(
      'fieldset',
      { class: 'merge-fieldset' },
      el('legend', { text: 'Split' }),
      el('label', { class: 'check-row' }, byCount, 'Into chunks of N questions'),
      sizeRow,
      el('label', { class: 'check-row' }, byTag, 'By tag'),
      tagHint
    ),
    errorBox,
    el('h3', { class: 'merge-subhead', text: 'Preview' }),
    countLine,
    list,
    el('p', { class: 'hint', text: 'If your browser saves only the first file, allow multiple downloads for this site, or use each set’s Download button.' }),
  ];

  await showModal({
    title: 'Split set',
    className: 'modal-wide merge-dialog split-dialog',
    body,
    actions: [
      { label: 'Close', value: null },
      {
        label: downloadAllLabel(),
        value: null,
        variant: 'primary',
        onClick: async () => {
          if (!st.parts.length) return false;
          const parts = st.parts;
          for (let i = 0; i < parts.length; i++) {
            if (i) await new Promise((r) => setTimeout(r, DOWNLOAD_GAP_MS));
            download(parts[i]);
          }
          toast(`Downloaded ${plural(parts.length, 'file')}.`);
          return false;
        },
      },
    ],
    dismissValue: null,
  });
  if (playSet) await onPlay(playSet);
}
