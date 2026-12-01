// Lab values panel (#20): a searchable table of reference ranges in a quiz drawer.
// Data and search live in labs.js (DOM-free); this file only renders, with el()/textContent.
// The search text and scroll position are kept for the rest of the page's life, so they
// survive closing the panel, moving between questions, and leaving and resuming a session.

import { el, setChildren, nextId } from './dom.js';
import { createDrawer } from './drawer.js';
import { LAB_GROUPS, filterLabGroups, countRows, groupLabel } from './labs.js';

const kept = { query: '', scrollTop: 0 };

/** createLabPanel() → drawer API (see drawer.js) holding the lab values table. */
export function createLabPanel() {
  const total = countRows(LAB_GROUPS);
  const searchId = nextId('labs-search');
  const search = el('input', {
    type: 'search',
    id: searchId,
    class: 'labs-search',
    value: kept.query,
    attrs: { placeholder: 'e.g. sodium, bili, ferritin', autocomplete: 'off', spellcheck: 'false' },
    on: { input: () => update() },
  });
  const status = el('p', { class: 'labs-status', id: nextId('labs-status'), attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });
  search.setAttribute('aria-describedby', status.id);
  const list = el('div', { class: 'labs-list', attrs: { role: 'region', 'aria-label': 'Reference ranges', tabindex: '0' } });

  const drawer = createDrawer({
    title: 'Lab values',
    className: 'labs-drawer',
    onOpen() {
      list.scrollTop = kept.scrollTop;
      search.focus({ preventScroll: true });
    },
    onClose() {
      kept.scrollTop = list.scrollTop;
    },
  });
  drawer.body.append(
    el('div', { class: 'labs-search-row' }, el('label', { class: 'sr-only', htmlFor: searchId, text: 'Search lab values' }), search),
    status,
    list
  );
  list.addEventListener('scroll', () => (kept.scrollTop = list.scrollTop), { passive: true });

  function update() {
    const changed = kept.query !== search.value;
    kept.query = search.value;
    const groups = filterLabGroups(LAB_GROUPS, kept.query);
    const n = countRows(groups);
    status.textContent = kept.query.trim() ? `${n} of ${total} tests match` : `${total} tests · conventional units, SI in the second column`;
    setChildren(
      list,
      groups.length ? groups.map(renderGroup) : el('p', { class: 'labs-empty', text: `No lab values match “${kept.query.trim()}”.` })
    );
    if (changed) list.scrollTop = 0;
  }

  update();
  return drawer;
}

function renderGroup(group) {
  return el(
    'table',
    { class: 'labs-table' },
    el('caption', { text: groupLabel(group) }),
    el(
      'thead',
      {},
      el('tr', {}, el('th', { attrs: { scope: 'col' }, text: 'Test' }), el('th', { attrs: { scope: 'col' }, text: 'Conventional' }), el('th', { attrs: { scope: 'col' }, text: 'SI' }))
    ),
    el(
      'tbody',
      {},
      group.rows.map((row) =>
        el(
          'tr',
          {},
          el('th', { attrs: { scope: 'row' }, text: row.test }),
          el('td', { text: row.conventional }),
          el('td', {}, row.si ? row.si : [el('span', { attrs: { 'aria-hidden': 'true' }, text: '—' }), el('span', { class: 'sr-only', text: 'not listed' })])
        )
      )
    )
  );
}
