// Calculator panel (#26): a basic calculator in a quiz drawer (drawer.js).
// The arithmetic lives in calc.js (DOM-free, no eval); this file only renders and wires keys.
// The value and memory are kept for the rest of the page's life, so closing the panel,
// moving between questions, or leaving and resuming a session doesn't lose them.
// While focus is inside the keypad, keyboard keys go to the calculator, not the quiz.

import { el } from './dom.js';
import { createDrawer } from './drawer.js';
import { initialState, press, display, expression, keyFromEvent } from './calc.js';

const kept = { state: initialState() };

// [label, calc key, accessible name, extra class]. Keys whose label is readable text keep it
// as their name (so voice control can say "click MR") and get a tooltip instead.
const TIPS = { MC: 'Memory clear', MR: 'Memory recall', 'M+': 'Add to memory', C: 'Clear (Delete)', 'x²': 'Square', '%': 'Percent' };
const KEYS = [
  ['MC', 'MC', null, 'calc-mem'],
  ['MR', 'MR', null, 'calc-mem'],
  ['M+', 'M+', null, 'calc-mem'],
  ['C', 'C', null, 'calc-fn'],
  ['√', 'sqrt', 'Square root', 'calc-fn'],
  ['x²', 'sq', null, 'calc-fn'],
  ['%', '%', null, 'calc-fn'],
  ['⌫', 'back', 'Backspace', 'calc-fn'],
  ['7', '7'],
  ['8', '8'],
  ['9', '9'],
  ['÷', '/', 'Divide', 'calc-op'],
  ['4', '4'],
  ['5', '5'],
  ['6', '6'],
  ['×', '*', 'Multiply', 'calc-op'],
  ['1', '1'],
  ['2', '2'],
  ['3', '3'],
  ['−', '-', 'Minus', 'calc-op'],
  ['±', 'neg', 'Change sign', 'calc-fn'],
  ['0', '0'],
  ['.', '.', 'Decimal point'],
  ['+', '+', 'Plus', 'calc-op'],
  ['=', '=', 'Equals', 'calc-eq'],
];

/** createCalcPanel() → drawer API (see drawer.js) holding the calculator. */
export function createCalcPanel() {
  const expr = el('div', { class: 'calc-expr', attrs: { 'aria-hidden': 'true' } });
  const memFlag = el('span', { class: 'calc-memflag', text: 'M', attrs: { title: 'A number is stored in memory' } });
  const out = el('output', { class: 'calc-value', attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });
  const screen = el('div', { class: 'calc-screen' }, el('div', { class: 'calc-screen-top' }, memFlag, expr), out);

  const pad = el(
    'div',
    { class: 'calc-keys' },
    KEYS.map(([label, key, name, cls]) =>
      el('button', {
        type: 'button',
        class: ['btn', 'calc-key', cls],
        text: label,
        dataset: { key },
        attrs: { 'aria-label': name, title: TIPS[label] },
        on: { click: () => apply(key) },
      })
    )
  );
  const calc = el('div', { class: 'calc', attrs: { role: 'group', 'aria-label': 'Calculator', tabindex: '-1' }, on: { keydown: onKey } }, screen, pad);

  const drawer = createDrawer({
    title: 'Calculator',
    className: 'calc-drawer',
    onOpen() {
      calc.focus({ preventScroll: true });
    },
  });
  drawer.body.append(calc);

  function apply(key) {
    kept.state = press(kept.state, key);
    update();
  }

  function onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const key = keyFromEvent(e.key);
    if (!key) return;
    // Enter means "=" here, even on a focused key (as on desktop calculators); Space still presses it.
    e.preventDefault();
    apply(key);
    const btn = pad.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (btn) {
      btn.classList.add('pressed');
      setTimeout(() => btn.classList.remove('pressed'), 120);
    }
  }

  function update() {
    const s = kept.state;
    out.textContent = display(s);
    out.classList.toggle('calc-error', s.error);
    expr.textContent = expression(s) || ' ';
    memFlag.hidden = s.memory === null;
  }

  update();
  return drawer;
}
