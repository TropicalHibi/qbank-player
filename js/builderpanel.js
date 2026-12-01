// create.html's "Manual builder" tab (#53): a form that edits a set one question at a time,
// checks it with validateSet() as you type, autosaves the draft in this browser, and offers
// Download JSON, Copy JSON and Play now. The draft model lives in builder.js (DOM-free).
//
// Set text is untrusted (an opened set may come from anywhere): it goes into inputs as values,
// into the page via textContent, and into previews only through renderMarkdownLite(); images
// are previewed only after isSafeImageUrl().

import { el, setChildren, showModal, toast, announce, copyWithFeedback, downloadText, nextId } from './dom.js';
import * as B from './builder.js';
import { parseJsonText } from './loader.js';
import { setKey } from './session.js';
import * as store from './storage.js';
import { renderMarkdownLite, isSafeImageUrl, stripMarkdown, truncate, LETTERS } from './util.js';
import { MAX_OPTIONS, MIN_OPTIONS } from './validate.js';

const CHECK_DELAY = 250;
const SAVE_DELAY = 500;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const kb = (chars) => `${Math.max(1, Math.round((chars * 0.75) / 1024))} KB`;

/**
 * Mount the builder into `panel`.
 * @param {HTMLElement} panel
 * @param {{editKey?: string|null}} [o] editKey: a recent set's storage key to open (Start screen's "Edit in builder").
 */
export function mountBuilder(panel, { editKey = null } = {}) {
  const saved = B.restoreDraft(store.getJSON(B.DRAFT_KEY));
  let draft = saved ? saved.draft : B.blankDraft();
  let current = saved ? saved.current : 0;
  let check = B.checkDraft(draft);
  let saveState = null; // 'saved' | 'failed'
  let checkTimer = 0;
  let saveTimer = 0;
  const radioName = nextId('builder-correct');

  /* ---------- static layout ---------- */

  const saveStatus = el('p', { class: 'builder-save small muted', id: 'builder-save', attrs: { 'aria-live': 'polite' } });
  const toolbar = el(
    'div',
    { class: 'builder-toolbar' },
    el(
      'div',
      { class: 'btn-row' },
      el('button', { class: 'btn btn-sm', type: 'button', id: 'builder-new', text: 'New set', on: { click: newSet } }),
      el('button', { class: 'btn btn-sm', type: 'button', id: 'builder-open', text: 'Open set…', on: { click: openSet } })
    ),
    el(
      'div',
      { class: 'btn-row' },
      el('button', { class: 'btn btn-sm', type: 'button', id: 'builder-copy', text: 'Copy JSON', on: { click: (e) => copyWithFeedback(e.currentTarget, B.toJson(draft), 'Copy JSON') } }),
      el('button', { class: 'btn btn-sm', type: 'button', id: 'builder-download', text: 'Download JSON', on: { click: download } }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', id: 'builder-play', text: 'Play now', on: { click: play } })
    ),
    saveStatus
  );

  const titleId = nextId('builder-title');
  const descId = nextId('builder-desc');
  const titleInput = el('input', { type: 'text', id: titleId, attrs: { autocomplete: 'off' }, on: { input: () => edit(() => (draft.title = titleInput.value)) } });
  const descInput = el('textarea', { id: descId, attrs: { rows: 2 }, on: { input: () => edit(() => (draft.description = descInput.value)) } });
  const setCard = el(
    'section',
    { class: 'card builder-set', attrs: { 'aria-labelledby': 'builder-set-title' } },
    el('h2', { id: 'builder-set-title', text: 'Set' }),
    el('div', { class: 'field' }, el('label', { htmlFor: titleId, text: 'Title' }), titleInput, el('p', { class: 'hint', text: 'Shown in the Library and on the Start screen.' })),
    el('div', { class: 'field' }, el('label', { htmlFor: descId, text: 'Description (optional)' }), descInput)
  );

  const navCount = el('span', { class: 'muted small' });
  const navList = el('ol', { class: 'builder-qlist', id: 'builder-qlist' });
  const nav = el(
    'nav',
    { class: 'builder-nav card', attrs: { 'aria-labelledby': 'builder-nav-title' } },
    el('h2', { id: 'builder-nav-title' }, 'Questions ', navCount),
    navList,
    el('button', { class: 'btn btn-sm', type: 'button', id: 'builder-add', text: '+ Add question', on: { click: () => apply(B.addQuestion(draft, current), current + 1, 'stem') } })
  );
  const editor = el('section', { class: 'builder-editor card', id: 'builder-editor', attrs: { 'aria-labelledby': 'builder-q-title' } });
  const checks = el('section', { class: 'builder-checks', id: 'builder-checks', attrs: { 'aria-labelledby': 'builder-checks-title' } });

  setChildren(
    panel,
    el('p', { class: 'muted', text: 'Write questions yourself, or open a set to fix or extend it. Your draft is kept in this browser as you type.' }),
    toolbar,
    setCard,
    el('div', { class: 'builder-grid' }, nav, editor),
    checks
  );

  /* ---------- rendering ---------- */

  function renderAll(focus) {
    titleInput.value = draft.title;
    descInput.value = draft.description;
    renderNav();
    renderEditor(focus);
    renderChecks();
  }

  function navLabel(q, i) {
    const stem = truncate(stripMarkdown(q.stem || '').replace(/\s+/g, ' ').trim(), 60);
    return `${i + 1}. ${q.id || '(no id)'}: ${stem || '(no stem yet)'}`;
  }

  function renderNav() {
    const hadFocus = navList.contains(document.activeElement);
    navCount.textContent = `(${draft.questions.length})`;
    setChildren(
      navList,
      draft.questions.map((q, i) => {
        const n = check.problemCount[i] || 0;
        return el(
          'li',
          {},
          el(
            'button',
            {
              class: ['builder-qbtn', i === current && 'is-current', n && 'has-problems'],
              type: 'button',
              attrs: { 'aria-current': i === current ? 'true' : null },
              on: { click: () => select(i, true) },
            },
            el('span', { class: 'builder-qlabel', text: navLabel(q, i) }),
            n ? el('span', { class: 'badge badge-warn', text: plural(n, 'problem') }) : null
          )
        );
      })
    );
    if (hadFocus) navList.querySelectorAll('button')[current]?.focus({ preventScroll: true });
  }

  /** Refresh nav labels and badges in place (keeps focus while typing elsewhere). */
  function refreshNav() {
    if (navList.children.length !== draft.questions.length) return renderNav();
    navCount.textContent = `(${draft.questions.length})`;
    draft.questions.forEach((q, i) => {
      const btn = navList.children[i].firstChild;
      btn.querySelector('.builder-qlabel').textContent = navLabel(q, i);
      const n = check.problemCount[i] || 0;
      btn.classList.toggle('has-problems', !!n);
      const badge = btn.querySelector('.badge');
      if (n && badge) badge.textContent = plural(n, 'problem');
      else if (n) btn.append(el('span', { class: 'badge badge-warn', text: plural(n, 'problem') }));
      else badge?.remove();
    });
  }

  function field(label, control, hint) {
    const id = control.id || (control.id = nextId('bf'));
    return el('div', { class: 'field' }, el('label', { htmlFor: id, text: label }), control, hint ? el('p', { class: 'hint', text: hint }) : null);
  }

  function textInput(value, onInput, attrs = {}) {
    const input = el('input', { type: 'text', value, attrs: { autocomplete: 'off', ...attrs } });
    input.addEventListener('input', () => edit(() => onInput(input.value)));
    return input;
  }

  function textArea(value, onInput, rows) {
    const ta = el('textarea', { value, attrs: { rows } });
    ta.addEventListener('input', () => edit(() => onInput(ta.value)));
    return ta;
  }

  function renderEditor(focus) {
    const i = current;
    const q = draft.questions[i];
    const total = draft.questions.length;

    const heading = el('h2', { id: 'builder-q-title', attrs: { tabindex: '-1' }, text: `Question ${i + 1} of ${total}` });
    const actions = el(
      'div',
      { class: 'btn-row builder-q-actions' },
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Move up', disabled: i === 0, on: { click: () => apply(B.moveQuestion(draft, i, -1), i - 1, 'move-up') } }),
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Move down', disabled: i === total - 1, on: { click: () => apply(B.moveQuestion(draft, i, 1), i + 1, 'move-down') } }),
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Duplicate', on: { click: () => apply(B.duplicateQuestion(draft, i), i + 1, 'heading') } }),
      el('button', { class: 'btn btn-sm btn-danger', type: 'button', id: 'builder-delete', text: 'Delete', on: { click: () => deleteQuestion(i) } })
    );
    actions.children[0].dataset.focus = 'move-up';
    actions.children[1].dataset.focus = 'move-down';

    const idInput = textInput(q.id, (v) => (q.id = v), { spellcheck: 'false' });
    idInput.id = 'builder-id';

    const stemPreview = el('div', { class: 'builder-preview prose', id: 'builder-stem-preview' });
    const updateStemPreview = () => {
      setChildren(stemPreview, q.stem.trim() ? el('div', { html: renderMarkdownLite(q.stem) }) : null);
      stemPreview.hidden = !q.stem.trim();
    };
    const stem = textArea(
      q.stem,
      (v) => {
        q.stem = v;
        updateStemPreview();
      },
      6
    );
    stem.id = 'builder-stem';
    stem.dataset.focus = 'stem';
    updateStemPreview();

    const options = el('div', { class: 'builder-options' });
    q.options.forEach((o, j) => options.append(renderOption(q, i, o, j)));

    const imagesTa = textArea((q.explanationImages || []).join('\n'), (v) => (q.explanationImages = B.parseLines(v)), 2);
    const tagsInput = textInput(B.formatTags(q.tags), (v) =>
      (q.tags = v
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean))
    );
    tagsInput.id = 'builder-tags';

    setChildren(
      editor,
      el('div', { class: 'builder-q-head' }, heading, actions),
      field('ID', idInput, 'Unique within the set, e.g. q1.'),
      field('Question stem', stem, '**bold**, *italic*, a blank line for a new paragraph, and | pipe | tables.'),
      el('div', { class: 'builder-preview-wrap' }, el('h3', { class: 'small muted', text: 'Stem preview' }), stemPreview),
      renderImageField(q),
      el(
        'fieldset',
        { class: 'builder-options-set' },
        el('legend', { text: 'Answer options' }),
        el('p', { class: 'hint', text: `Mark the correct answer. Each option needs text and an explanation of why it is right or wrong (${MIN_OPTIONS}–${MAX_OPTIONS} options).` }),
        options,
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          id: 'builder-add-option',
          text: '+ Add option',
          disabled: q.options.length >= MAX_OPTIONS,
          on: { click: () => apply(B.replaceQuestion(draft, i, B.addOption(q)), i, `opt-text-${q.options.length}`) },
        })
      ),
      field('Key distinction (optional)', textInput(q.discriminator, (v) => (q.discriminator = v)), 'One line: the distinction this question tests.'),
      field('Overall explanation (optional)', textArea(q.explanation, (v) => (q.explanation = v), 4), 'Shown after answering. Same formatting as the stem.'),
      field('Explanation images (optional)', imagesTa, 'One link per line: https://…, a relative path, or a data:image/ URI.'),
      field('Tags (optional)', tagsInput, 'Comma-separated, e.g. renal, pharmacology, diuretics. Saved lowercase.'),
      field('Source (optional)', textInput(q.source, (v) => (q.source = v)), 'e.g. a lecture or page number.')
    );
    applyFocus(focus, heading);
  }

  function renderOption(q, i, o, j) {
    const L = LETTERS[j];
    const radioId = nextId('bopt-correct');
    const radio = el('input', {
      type: 'radio',
      name: radioName,
      id: radioId,
      checked: q.answer === j,
      on: {
        change: () => {
          edit(() => (q.answer = j), true);
          radio.closest('.builder-options')?.querySelectorAll('.builder-option').forEach((d, k) => d.classList.toggle('is-correct', k === j));
        },
      },
    });
    radio.dataset.focus = `opt-correct-${j}`;
    const text = textInput(o.text, (v) => (o.text = v));
    text.dataset.focus = `opt-text-${j}`;
    const expl = textArea(o.explanation, (v) => (o.explanation = v), 2);
    const last = q.options.length - 1;
    return el(
      'div',
      { class: ['builder-option', q.answer === j && 'is-correct'], attrs: { role: 'group', 'aria-label': `Option ${L}` } },
      el(
        'div',
        { class: 'builder-option-head' },
        el('span', { class: 'builder-letter', attrs: { 'aria-hidden': 'true' }, text: L }),
        el('div', { class: 'check-row' }, radio, el('label', { htmlFor: radioId, text: `Correct answer (${L})` })),
        el(
          'div',
          { class: 'btn-row' },
          iconBtn('↑', `Move option ${L} up`, j === 0, () => apply(B.replaceQuestion(draft, i, B.moveOption(q, j, -1)), i, `opt-up-${j - 1}`), `opt-up-${j}`),
          iconBtn('↓', `Move option ${L} down`, j === last, () => apply(B.replaceQuestion(draft, i, B.moveOption(q, j, 1)), i, `opt-down-${j + 1}`), `opt-down-${j}`),
          iconBtn('✕', `Remove option ${L}`, q.options.length <= MIN_OPTIONS, () => apply(B.replaceQuestion(draft, i, B.removeOption(q, j)), i, `opt-text-${Math.min(j, last - 1)}`), `opt-remove-${j}`)
        )
      ),
      field(`Option ${L} text`, text),
      field(`Option ${L} explanation`, expl)
    );
  }

  function iconBtn(text, label, disabled, onClick, focusKey) {
    const b = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text, disabled, attrs: { 'aria-label': label }, on: { click: onClick } });
    b.dataset.focus = focusKey;
    return b;
  }

  function renderImageField(q) {
    const wrap = el('div', { class: 'field builder-image' });
    const fileInput = el('input', { type: 'file', class: 'sr-only', id: 'builder-image-file', attrs: { accept: 'image/*' } });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) {
        toast(`"${f.name}" is not a picture.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        q.image = String(reader.result || '');
        edit(() => {}, true);
        renderEditor('image-file');
        announce(`Picture embedded, ${kb(q.image.length)}.`);
      };
      reader.onerror = () => toast(`Could not read "${f.name}".`);
      reader.readAsDataURL(f);
    });
    const choose = el('label', { class: 'btn btn-sm file-btn' }, 'Choose picture…', fileInput);
    fileInput.dataset.focus = 'image-file';

    const preview = el('div', { class: 'builder-image-preview' });
    const showPreview = () => {
      const src = q.image.trim();
      if (!src) return setChildren(preview);
      if (!isSafeImageUrl(src)) return setChildren(preview, el('p', { class: 'small image-blocked', text: 'Not shown: links must be http(s), a relative path or a data:image/ URI.' }));
      const img = el('img', { src, alt: 'Image preview', attrs: { referrerpolicy: 'no-referrer' } });
      img.addEventListener('error', () => setChildren(preview, el('p', { class: 'small image-blocked', text: 'Image could not be loaded.' })));
      setChildren(preview, img);
    };

    const isData = /^\s*data:/i.test(q.image);
    if (isData) {
      const big = q.image.length > B.BIG_IMAGE_CHARS;
      setChildren(
        wrap,
        el('span', { class: 'field-label', text: 'Image (optional)' }),
        el('p', { class: 'small', text: `Embedded picture (${kb(q.image.length)}).` }),
        big ? el('p', { class: 'small builder-warn', text: 'This picture is large, so the set file will be too. A smaller picture or a link keeps it light.' }) : null,
        el(
          'div',
          { class: 'btn-row' },
          choose,
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            text: 'Remove picture',
            on: {
              click: () => {
                q.image = '';
                edit(() => {}, true);
                renderEditor('image-url');
              },
            },
          })
        ),
        preview
      );
    } else {
      const url = textInput(
        q.image,
        (v) => {
          q.image = v;
          showPreview();
        },
        { spellcheck: 'false', placeholder: 'https://… or images/figure.png' }
      );
      url.id = 'builder-image';
      url.dataset.focus = 'image-url';
      setChildren(
        wrap,
        el('label', { htmlFor: url.id, text: 'Image (optional)' }),
        url,
        el('p', { class: 'hint', text: 'A link, or choose a picture to embed it in the set file.' }),
        el('div', { class: 'btn-row builder-image-choose' }, choose),
        preview
      );
    }
    showPreview();
    return wrap;
  }

  function applyFocus(focus, heading) {
    if (!focus) return;
    if (focus === 'heading') return heading.focus({ preventScroll: false });
    if (focus === 'stem') return editor.querySelector('#builder-stem')?.focus();
    const target = editor.querySelector(`[data-focus="${focus}"]`);
    if (target && !target.disabled) return target.focus();
    // A move button disabled at the ends can't take focus: fall back to that option's text, else the heading.
    const opt = /^opt-[a-z]+-(\d+)$/.exec(focus);
    const text = opt && editor.querySelector(`[data-focus="opt-text-${opt[1]}"]`);
    (text || heading).focus();
  }

  function renderChecks() {
    const { errors, warnings, valid } = check;
    const item = (m) =>
      el(
        'li',
        {},
        el('button', {
          class: 'link-btn',
          type: 'button',
          text: m.text,
          on: { click: () => (m.question == null ? titleInput.focus() : select(m.question, true)) },
        })
      );
    setChildren(
      checks,
      el('h2', { id: 'builder-checks-title', attrs: { tabindex: '-1' }, text: 'Checks' }),
      valid
        ? el('div', { class: 'notice notice-info', id: 'builder-ok' }, el('p', { text: `No problems found. ${plural(draft.questions.length, 'question')}, ready to download or play.` }))
        : el('div', { class: 'notice notice-error', id: 'builder-errors' }, el('h3', { text: `${plural(errors.length, 'problem')} to fix before downloading or playing` }), el('ul', {}, errors.map(item))),
      warnings.length ? el('div', { class: 'notice notice-warn', id: 'builder-warnings' }, el('h3', { text: plural(warnings.length, 'warning') }), el('ul', {}, warnings.map(item))) : null
    );
  }

  /* ---------- state changes ---------- */

  /** A field changed: update the draft, then re-check and save shortly after. */
  function edit(fn, now = false) {
    fn();
    clearTimeout(checkTimer);
    const run = () => {
      check = B.checkDraft(draft);
      refreshNav();
      renderChecks();
    };
    if (now) run();
    else checkTimer = setTimeout(run, CHECK_DELAY);
    scheduleSave();
  }

  /** Replace the draft (structural change) and re-render everything. */
  function apply(next, nextCurrent, focus) {
    clearTimeout(checkTimer);
    draft = next;
    current = Math.min(Math.max(nextCurrent, 0), draft.questions.length - 1);
    check = B.checkDraft(draft);
    renderAll(focus);
    scheduleSave();
  }

  function select(i, focusHeading) {
    if (i < 0 || i >= draft.questions.length) return;
    clearTimeout(checkTimer);
    check = B.checkDraft(draft);
    current = i;
    renderNav();
    renderEditor(focusHeading ? 'heading' : null);
    renderChecks();
    scheduleSave();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    const ok = store.setJSON(B.DRAFT_KEY, { draft, current, savedAt: Date.now() });
    const next = ok ? 'saved' : 'failed';
    if (next === saveState) return;
    saveState = next;
    saveStatus.textContent = ok ? 'Draft saved in this browser.' : "Couldn't save the draft in this browser (storage is blocked or full). Download JSON to keep your work.";
    saveStatus.classList.toggle('builder-warn', !ok);
  }
  window.addEventListener('pagehide', saveNow);

  /* ---------- actions ---------- */

  function blockedByErrors() {
    if (check.valid) return false;
    toast(`Fix the ${plural(check.errors.length, 'problem')} under Checks first.`);
    checks.querySelector('h2')?.focus();
    return true;
  }

  function download() {
    check = B.checkDraft(draft);
    if (blockedByErrors()) return;
    downloadText(B.draftFilename(draft), B.toJson(draft));
  }

  async function play() {
    check = B.checkDraft(draft);
    renderChecks();
    if (blockedByErrors()) return;
    const set = check.set;
    const key = setKey(set);
    await store.addRecent({ key, title: set.title, version: set.version, count: set.questions.length, url: null }, JSON.stringify(set));
    saveNow();
    const ok = store.getRecents().some((r) => r.key === key && r.hasCopy);
    if (ok) {
      location.href = `./?open=${encodeURIComponent(key)}`;
      return;
    }
    await showModal({
      title: "Can't open it in the player",
      body: "Browser storage is blocked or full, so the set can't be handed to the player. Download JSON, then load the file in the Library.",
      actions: [
        { label: 'Close', value: false },
        { label: 'Download JSON', value: true, variant: 'primary', onClick: () => downloadText(B.draftFilename(draft), B.toJson(draft), 'application/json', document.querySelector('dialog[open]') || document.body) },
      ],
      dismissValue: false,
    });
  }

  async function deleteQuestion(i) {
    const q = draft.questions[i];
    if (!B.isQuestionBlank(q)) {
      const ok = await showModal({
        title: `Delete question ${i + 1}?`,
        body: `"${truncate(stripMarkdown(q.stem || q.id), 120)}" will be removed from the draft.`,
        actions: [
          { label: 'Cancel', value: false },
          { label: 'Delete', value: true, variant: 'primary' },
        ],
        dismissValue: false,
      });
      if (!ok) return;
    }
    apply(B.removeQuestion(draft, i), Math.min(i, draft.questions.length - 2), 'heading');
    announce(`Question ${i + 1} deleted.`);
  }

  async function newSet() {
    if (!B.isDraftEmpty(draft)) {
      const ok = await showModal({
        title: 'Start a new set?',
        body: 'This clears the current draft from this browser. Download it first if you want to keep it.',
        actions: [
          { label: 'Cancel', value: false },
          { label: 'Start new set', value: true, variant: 'primary' },
        ],
        dismissValue: false,
      });
      if (!ok) return;
    }
    apply(B.blankDraft(), 0, null);
    titleInput.focus();
    announce('New empty set.');
  }

  function openDraft(next, label) {
    apply(next, 0, null);
    saveNow();
    toast(`Opened "${label}"`);
    editor.querySelector('#builder-q-title')?.focus();
  }

  /** Parse JSON text into a draft, or return an error message. */
  function draftFromText(text) {
    const p = parseJsonText(text);
    if (p.errors.length) return { error: p.errors[0] };
    const next = B.fromSet(p.data);
    if (!next) return { error: 'That JSON is not a question set: it needs a "questions" array.' };
    return { draft: next };
  }

  async function openSet() {
    let picked = null;
    const errorBox = el('p', { class: 'merge-error small', attrs: { role: 'alert' }, hidden: true });
    const showError = (msg) => {
      errorBox.textContent = msg || '';
      errorBox.hidden = !msg;
    };
    const take = (text, label, from) => {
      const r = draftFromText(text);
      if (r.error) return showError(`Couldn't open ${label}: ${r.error}`);
      picked = { draft: r.draft, label: r.draft.title || label };
      from.closest('dialog')?.close();
    };

    const fileInput = el('input', { type: 'file', class: 'sr-only', id: 'builder-open-file', attrs: { accept: '.json,application/json,text/plain' } });
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      try {
        take(await f.text(), `"${f.name}"`, fileInput);
      } catch (e) {
        showError(`Could not read "${f.name}": ${e.message}`);
      }
    });

    const pasteId = nextId('builder-paste');
    const paste = el('textarea', { id: pasteId, attrs: { rows: 4, spellcheck: 'false' } });
    const pasteBtn = el('button', {
      class: 'btn btn-sm',
      type: 'button',
      id: 'builder-open-paste',
      text: 'Open pasted JSON',
      on: { click: () => take(paste.value, 'the pasted JSON', pasteBtn) },
    });

    const list = el('ul', { class: 'builder-open-list' }, el('li', { class: 'empty', text: 'Loading sets…' }));
    const sources = [];
    try {
      const res = await fetch('sets/index.json', { cache: 'no-cache' });
      if (res.ok) {
        const idx = await res.json();
        if (Array.isArray(idx)) {
          for (const m of idx) {
            if (!m || typeof m.file !== 'string') continue;
            sources.push({
              url: `sets/${m.file}`,
              title: m.title || m.file,
              meta: [Number.isInteger(m.count) ? plural(m.count, 'question') : null, 'bundled'].filter(Boolean).join(' · '),
              load: async () => {
                const r = await fetch(`sets/${m.file}`, { cache: 'no-cache' });
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.text();
              },
            });
          }
        }
      }
    } catch {
      /* offline: recents and files still work */
    }
    for (const r of store.getRecents().filter((x) => x.hasCopy && !(x.url && sources.some((s) => s.url === x.url)))) {
      sources.push({
        title: r.title,
        meta: [Number.isInteger(r.count) ? plural(r.count, 'question') : null, 'recent'].filter(Boolean).join(' · '),
        load: async () => {
          const text = await store.getSetCopy(r.key);
          if (!text) throw new Error('no saved copy in this browser');
          return text;
        },
      });
    }
    setChildren(
      list,
      sources.length
        ? sources.map((s) => {
            const b = el(
              'button',
              {
                class: 'builder-open-item',
                type: 'button',
                on: {
                  click: async () => {
                    try {
                      take(await s.load(), `"${s.title}"`, b);
                    } catch (e) {
                      showError(`Couldn't open "${s.title}": ${e.message}.`);
                    }
                  },
                },
              },
              el('span', { class: 'builder-open-title', text: s.title }),
              ' ',
              el('span', { class: 'muted small', text: s.meta })
            );
            return el('li', {}, b);
          })
        : el('li', { class: 'empty', text: 'No bundled or recent sets. Choose a file or paste JSON.' })
    );

    const empty = B.isDraftEmpty(draft);
    await showModal({
      title: 'Open a set to edit',
      className: 'modal-wide builder-open-dialog',
      body: [
        empty ? null : el('p', { class: 'notice notice-warn small', text: `Opening a set replaces your current draft (${plural(draft.questions.length, 'question')}). Download it first if you want to keep it.` }),
        el('h3', { class: 'builder-open-h', text: 'Your sets' }),
        list,
        el('h3', { class: 'builder-open-h', text: 'From a file' }),
        el('p', {}, el('label', { class: 'btn btn-sm file-btn' }, 'Choose file…', fileInput)),
        el('h3', { class: 'builder-open-h' }, el('label', { htmlFor: pasteId, text: 'Paste JSON' })),
        paste,
        el('p', {}, pasteBtn),
        errorBox,
      ],
      actions: [{ label: 'Cancel', value: false }],
      dismissValue: false,
    });
    if (picked) openDraft(picked.draft, picked.label);
  }

  async function openEditKey(key) {
    const text = await store.getSetCopy(key);
    const r = text ? draftFromText(text) : { error: 'no saved copy' };
    if (r.error) {
      toast("That set isn't saved in this browser. Use Open set… and choose its file.");
      return;
    }
    const title = r.draft.title || 'the set';
    if (!B.isDraftEmpty(draft) && JSON.stringify(B.toSet(draft)) !== JSON.stringify(B.toSet(r.draft))) {
      const replace = await showModal({
        title: `Open "${truncate(title, 60)}" in the builder?`,
        body: `It replaces your current draft (${plural(draft.questions.length, 'question')}${draft.title.trim() ? `, "${truncate(draft.title.trim(), 60)}"` : ''}).`,
        actions: [
          { label: 'Keep my draft', value: false },
          { label: 'Open it', value: true, variant: 'primary' },
        ],
        dismissValue: false,
      });
      if (!replace) return;
    }
    openDraft(r.draft, title);
  }

  /* ---------- start ---------- */

  renderAll(null);
  if (!store.storageAvailable()) saveNow(); // says up front that the draft can't be kept
  if (editKey) openEditKey(editKey);
}
