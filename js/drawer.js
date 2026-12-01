// Side drawer for quiz tools (#13): the lab values panel now, the calculator later.
// Non-modal: the question stays usable while it is open. On wide screens it sits to the
// right and the page makes room for it (body.has-drawer), so it doesn't cover the stem;
// on narrow screens it is a full-width sheet over the bottom of the page.
// Only one drawer is open at a time: opening one closes the other.
// `Esc` closes it (unless a modal dialog is open, which gets `Esc` first).

import { el, isDialogOpen, nextId } from './dom.js';

let current = null;

/**
 * createDrawer({ title, className?, onOpen?, onClose? }) → { element, body, open(opener), close(), toggle(opener), isOpen(), destroy() }
 * Put the drawer's content in `body`. `opener` (the button that opened it) gets focus back
 * when the drawer closes with focus inside, and its aria-expanded is kept in sync.
 */
export function createDrawer({ title, className = '', onOpen, onClose } = {}) {
  const titleId = nextId('drawer-title');
  let opener = null;
  const closeBtn = el('button', {
    class: 'btn btn-sm btn-ghost drawer-close',
    type: 'button',
    text: '✕',
    attrs: { 'aria-label': `Close ${title.toLowerCase()}`, 'aria-keyshortcuts': 'Escape' },
    on: { click: () => api.close() },
  });
  const body = el('div', { class: 'drawer-body' });
  const element = el(
    'aside',
    { class: ['drawer', className], id: nextId('drawer'), hidden: true, attrs: { 'aria-labelledby': titleId } },
    el('div', { class: 'drawer-head' }, el('h2', { class: 'drawer-title', id: titleId, text: title }), closeBtn),
    body
  );
  document.body.append(element);

  function onKey(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || isDialogOpen() || element.hidden) return;
    e.preventDefault(); // also stops a search box from clearing itself
    api.close();
  }

  function syncOpener() {
    if (opener) opener.setAttribute('aria-expanded', String(!element.hidden));
  }

  const api = {
    element,
    body,
    isOpen: () => !element.hidden,
    open(from = null) {
      if (from) opener = from;
      if (current && current !== api) current.close();
      if (!element.hidden) return;
      current = api;
      element.hidden = false;
      document.body.classList.add('has-drawer');
      document.addEventListener('keydown', onKey);
      syncOpener();
      onOpen?.();
    },
    close() {
      if (element.hidden) return;
      const hadFocus = element.contains(document.activeElement);
      onClose?.();
      element.hidden = true;
      if (current === api) current = null;
      document.body.classList.remove('has-drawer');
      document.removeEventListener('keydown', onKey);
      syncOpener();
      if (hadFocus && opener && opener.isConnected) opener.focus({ preventScroll: true });
    },
    toggle(from = null) {
      if (element.hidden) api.open(from);
      else api.close();
    },
    destroy() {
      api.close();
      element.remove();
    },
  };
  return api;
}
