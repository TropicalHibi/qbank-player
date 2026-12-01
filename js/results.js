// Results view: score, timing, per-tag breakdown, confidence breakdown, review list, redo/retake,
// export, Claude summary. The confidence card, its callouts, filters, badges and redo buttons only
// appear when at least one answer in the session was rated.

import { el, setChildren, downloadText, copyWithFeedback, announce } from './dom.js';
import { renderReviewBody } from './render.js';
import { scoreSession, buildExport, resultsFilename, buildClaudeSummary, indexById, letterFor, confidenceTable, confidenceLabel } from './session.js';
import { formatDuration, truncate, stripMarkdown } from './util.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const questions = (n) => `${n} question${n === 1 ? '' : 's'}`;

export function renderResults(root, { set, session, onRedo, onRetake, onLibrary }) {
  const r = scoreSession(set, session);
  const byId = indexById(set);
  const conf = confidenceTable(r);
  const confWrong = new Set(r.confidentWrong);
  const luckyRight = new Set(r.luckyRight);

  const head = el(
    'header',
    {},
    el('h1', { id: 'results-title', attrs: { tabindex: '-1' }, text: 'Results' }),
    el('p', { class: 'muted', text: [set.title, session.mode === 'exam' ? 'Exam mode' : 'Tutor mode', session.label].filter(Boolean).join(' · ') })
  );

  const stat = (label, value) => el('div', { class: 'stat' }, el('div', { class: 'label', text: label }), el('div', { class: 'value', text: value }));
  const stats = el(
    'div',
    { class: 'stats' },
    stat('Score', `${r.score} / ${r.total}`),
    stat('Percentage', pct(r.pct)),
    stat('Total time', formatDuration(r.totalMs)),
    stat('Avg / question', formatDuration(r.avgMs))
  );

  /* ----- actions ----- */
  const exportBtn = el('button', {
    class: 'btn',
    type: 'button',
    text: 'Export results (JSON)',
    on: {
      click: () => {
        const when = new Date(session.finishedAt || Date.now());
        downloadText(resultsFilename(set.title, when), JSON.stringify(buildExport(set, session, when), null, 2) + '\n');
      },
    },
  });
  const copyBtn = el('button', { class: 'btn', type: 'button', text: 'Copy summary for Claude' });
  copyBtn.addEventListener('click', () => copyWithFeedback(copyBtn, buildClaudeSummary(set, session), 'Copy summary for Claude'));

  const actions = el(
    'div',
    { class: 'btn-row results-actions' },
    el('button', {
      class: 'btn btn-primary',
      type: 'button',
      text: `Redo missed (${r.missedIds.length})`,
      disabled: !r.missedIds.length,
      on: { click: () => onRedo(r.missedIds, 'Redo missed') },
    }),
    el('button', {
      class: 'btn',
      type: 'button',
      text: `Redo flagged (${r.flaggedIds.length})`,
      disabled: !r.flaggedIds.length,
      on: { click: () => onRedo(r.flaggedIds, 'Redo flagged') },
    }),
    conf.rated
      ? [
          el('button', {
            class: 'btn',
            type: 'button',
            text: `Redo wrong-but-confident (${r.confidentWrong.length})`,
            disabled: !r.confidentWrong.length,
            on: { click: () => onRedo(r.confidentWrong, 'Redo wrong-but-confident') },
          }),
          el('button', {
            class: 'btn',
            type: 'button',
            text: `Redo right-but-unsure (${r.luckyRight.length})`,
            disabled: !r.luckyRight.length,
            on: { click: () => onRedo(r.luckyRight, 'Redo right-but-unsure') },
          }),
        ]
      : null,
    el('button', { class: 'btn', type: 'button', text: 'Retake all (reshuffled)', on: { click: onRetake } }),
    exportBtn,
    copyBtn,
    el('button', { class: 'btn btn-ghost', type: 'button', text: '← Back to library', on: { click: onLibrary } })
  );

  /* ----- by tag ----- */
  const tagSection = r.byTag.length
    ? el(
        'section',
        { attrs: { 'aria-labelledby': 'bytag-title' } },
        el('h2', { id: 'bytag-title', text: 'By tag (weakest first)' }),
        el(
          'div',
          { class: 'table-wrap' },
          el(
            'table',
            { class: 'tag-table' },
            el('thead', {}, el('tr', {}, el('th', { text: 'Tag' }), el('th', { text: 'Correct' }), el('th', { text: '%' }), el('th', { attrs: { 'aria-hidden': 'true' } }))),
            el(
              'tbody',
              {},
              r.byTag.map((t) =>
                el(
                  'tr',
                  {},
                  el('td', { text: t.tag }),
                  el('td', { class: 'num', text: `${t.correct}/${t.total}` }),
                  el('td', { class: 'num', text: pct(t.pct) }),
                  el('td', { attrs: { 'aria-hidden': 'true' } }, el('div', { class: 'bar' }, el('div', { attrs: { style: `width:${Math.round(t.pct * 100)}%` } })))
                )
              )
            )
          )
        )
      )
    : null;

  /* ----- confidence (hidden when nothing was rated) ----- */
  // Links from the callouts apply the matching review filter; filled in once the review list exists.
  let showInReview = () => {};
  const callout = (key, title, n, note, linkText) =>
    n
      ? el(
          'div',
          { class: ['callout', 'conf-callout'], dataset: { filter: key } },
          el('p', {}, el('strong', { text: title }), `: ${questions(n)} (${note}) `),
          el('a', { href: '#review-title', text: linkText, on: { click: (e) => (e.preventDefault(), showInReview(key, title)) } })
        )
      : null;
  const confSection = conf.rated
    ? el(
        'section',
        { class: 'confidence-results', attrs: { 'aria-labelledby': 'confidence-title' } },
        el('h2', { id: 'confidence-title', text: 'Confidence' }),
        el(
          'div',
          { class: 'table-wrap' },
          el(
            'table',
            { class: ['tag-table', 'conf-table'] },
            el(
              'thead',
              {},
              el('tr', {}, el('th', { attrs: { scope: 'col' }, text: 'Confidence' }), el('th', { attrs: { scope: 'col' }, text: 'Correct' }), el('th', { attrs: { scope: 'col' }, text: 'Incorrect' }), el('th', { attrs: { scope: 'col' }, text: 'Accuracy' }))
            ),
            el(
              'tbody',
              {},
              conf.rows.map((row) =>
                el(
                  'tr',
                  { dataset: { level: row.level } },
                  el('th', { attrs: { scope: 'row' }, text: row.label }),
                  el('td', { class: 'num', text: String(row.correct) }),
                  el('td', { class: 'num', text: String(row.incorrect) }),
                  el('td', { class: 'num', text: row.accuracy === null ? '—' : pct(row.accuracy) })
                )
              )
            )
          )
        ),
        callout('confWrong', 'Wrong but confident', r.confidentWrong.length, 'likely misconceptions', 'Review wrong-but-confident'),
        callout('luckyRight', 'Right but unsure', r.luckyRight.length, 'review these too', 'Review right-but-unsure')
      )
    : null;

  /* ----- review ----- */
  const reviewItems = session.items.map((it, i) => {
    const q = byId.get(it.id);
    const resp = r.responses[i];
    const status = it.chosen === null ? 'unanswered' : resp.correct ? 'correct' : 'incorrect';
    const det = el(
      'details',
      {
        class: ['review-item', resp.correct ? 'is-correct' : 'is-incorrect'],
        dataset: { missed: String(!resp.correct), flagged: String(!!it.flagged), confWrong: String(confWrong.has(it.id)), luckyRight: String(luckyRight.has(it.id)) },
      },
      el(
        'summary',
        {},
        el('span', { class: 'r-num', text: `${i + 1}.` }),
        el('span', { class: 'r-mark', attrs: { 'aria-hidden': 'true' }, text: status === 'correct' ? '✓' : status === 'incorrect' ? '✕' : '–' }),
        el('span', { class: 'sr-only', text: `${status}. ` }),
        el('span', { class: 'r-snippet', text: truncate(stripMarkdown(q.stem), 160) }),
        el(
          'span',
          { class: 'r-answers' },
          el('span', { class: 'r-you', text: `You: ${letterFor(it, it.chosen)}` }),
          ' · ',
          el('span', { class: 'r-correct', text: `Correct: ${letterFor(it, q.answer)}` })
        ),
        conf.rated ? el('span', { class: ['badge', 'r-conf', !resp.confidence && 'is-unrated'], dataset: { level: resp.confidence || 'unrated' }, text: `Confidence: ${confidenceLabel(resp.confidence)}` }) : null,
        it.flagged ? el('span', { class: 'r-flag', attrs: { 'aria-label': 'flagged' }, text: '⚑' }) : null
      )
    );
    det.addEventListener('toggle', () => {
      if (det.open && !det.dataset.rendered) {
        det.append(renderReviewBody(q, it, i + 1));
        det.dataset.rendered = '1';
      }
    });
    return det;
  });
  const list = el('ul', { class: 'review-list' }, reviewItems.map((d) => el('li', {}, d)));
  const emptyMsg = el('p', { class: 'empty', hidden: true });

  const counts = { all: reviewItems.length, missed: r.missedIds.length, flagged: r.flaggedIds.length, confWrong: r.confidentWrong.length, luckyRight: r.luckyRight.length };
  const FILTERS = [
    ['all', 'All'],
    ['missed', 'Missed'],
    ['flagged', 'Flagged'],
    ...(conf.rated
      ? [
          ['confWrong', 'Wrong but confident'],
          ['luckyRight', 'Right but unsure'],
        ]
      : []),
  ];
  const EMPTY = {
    all: 'No questions.',
    missed: 'No missed questions. Nice work!',
    flagged: 'No flagged questions.',
    confWrong: 'No wrong-but-confident questions.',
    luckyRight: 'No right-but-unsure questions.',
  };
  const filterBtns = {};
  let filter = 'all';
  const applyFilter = (f) => {
    filter = f;
    for (const [k, b] of Object.entries(filterBtns)) b.setAttribute('aria-pressed', String(k === f));
    let shown = 0;
    reviewItems.forEach((d) => {
      const vis = f === 'all' || d.dataset[f] === 'true';
      d.parentElement.hidden = !vis;
      if (vis) shown++;
    });
    emptyMsg.hidden = shown > 0;
    emptyMsg.textContent = EMPTY[f];
    return shown;
  };
  for (const [k, label] of FILTERS) {
    filterBtns[k] = el('button', { class: 'chip', type: 'button', attrs: { 'aria-pressed': String(k === filter) }, on: { click: () => applyFilter(k) } }, label, el('span', { class: 'count', text: `(${counts[k]})` }));
  }
  const review = el(
    'section',
    { attrs: { 'aria-labelledby': 'review-title' } },
    el('h2', { id: 'review-title', attrs: { tabindex: '-1' }, text: 'Review' }),
    el('div', { class: 'chips review-filter', attrs: { role: 'group', 'aria-label': 'Filter review list' } }, Object.values(filterBtns)),
    list,
    emptyMsg
  );

  showInReview = (key, title) => {
    const shown = applyFilter(key);
    const h = review.querySelector('#review-title');
    h.scrollIntoView({ block: 'start' });
    h.focus({ preventScroll: true });
    announce(`Review filtered to ${title.toLowerCase()}: ${questions(shown)}.`);
  };

  setChildren(root, head, stats, actions, tagSection, confSection, review);
}
