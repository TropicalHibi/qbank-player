// On-screen calculator logic (#26). DOM-free; no eval or Function.
//
// A basic handheld calculator with immediate execution ("chaining"): each operator applies
// to the running total as you go, so 2 + 3 × 4 = 20, not 14. The pending sum shows above
// the result ("5 ×") so the order is always visible.
//
// State is an immutable plain object: press(state, key) returns a new one.
// Keys: '0'–'9', '.', '+', '-', '*', '/', '=', '%', 'neg' (±), 'sqrt', 'sq' (x²),
// 'C' (clear all but memory), 'back', 'M+', 'MR', 'MC'.
//
// Details:
// - '=' again repeats the last operation on the number shown (2 + 3 = = gives 8).
// - Pressing an operator right after another one replaces it (5 + × 2 = gives 10).
// - '%' after + or − takes that percent of the running total (200 + 10 % = 220); otherwise
//   it divides by 100 (50 × 10 % = 5).
// - √, x², ± and % act on the number shown, which then stands as the next operand.
// - Results are kept to 15 significant digits (so 0.1 + 0.2 is exactly 0.3) and shown with
//   up to 10. Division by zero, √ of a negative number and overflow show "Error" until the
//   next digit or Clear. Typing stops at 10 digits.

export const MAX_DIGITS = 15;
export const DISPLAY_DIGITS = 10;

const OPS = { '+': '+', '-': '−', '*': '×', '/': '÷' };

export function initialState(memory = null) {
  return {
    entry: null, // the number being typed, as text; null when showing a result
    value: 0, // the number shown when not typing
    acc: null, // running total waiting for the next operand
    op: null, // pending operator
    hasArg: false, // the shown number was given after `op` (so the next operator computes)
    last: null, // { op, arg } for repeating '='
    eq: null, // "2 + 3 =" line shown after '='
    memory,
    error: false,
  };
}

/** The number on the display as a JS number. */
export function currentValue(s) {
  return s.entry !== null ? parseFloat(s.entry) : s.value;
}

/** Main display text. */
export function display(s) {
  if (s.error) return 'Error';
  return s.entry !== null ? s.entry.replace('-', '−') : formatNumber(s.value);
}

/** The small line above the display: the pending sum, or the last equation. */
export function expression(s) {
  if (s.error) return '';
  if (s.op) return `${formatNumber(s.acc)} ${OPS[s.op]}`;
  return s.eq || '';
}

/** Up to 10 significant digits, exponent form from 1e10 up; never "-0". */
export function formatNumber(x) {
  if (!Number.isFinite(x)) return 'Error';
  if (x === 0) return '0';
  const r = Number(x.toPrecision(DISPLAY_DIGITS));
  const text = Math.abs(r) >= 1e10 ? r.toExponential() : String(r);
  return text.replace('-', '−');
}

const tidy = (x) => (x === 0 ? 0 : Number(x.toPrecision(MAX_DIGITS)));

function compute(a, op, b) {
  switch (op) {
    case '+':
      return tidy(a + b);
    case '-':
      return tidy(a - b);
    case '*':
      return tidy(a * b);
    case '/':
      return b === 0 ? NaN : tidy(a / b);
    default:
      return b;
  }
}

// Result of an operation: an error state when it isn't a finite number.
function result(s, x, extra = {}) {
  if (!Number.isFinite(x)) return { ...initialState(s.memory), error: true };
  return { ...s, entry: null, value: x, ...extra };
}

function typeDigit(s, d) {
  if (s.error) s = initialState(s.memory);
  const base = s.entry !== null ? s : { ...s, entry: '0', eq: null };
  const neg = base.entry.startsWith('-');
  let body = neg ? base.entry.slice(1) : base.entry;
  if (d === '.') {
    if (body.includes('.')) return base === s ? s : base;
    body += '.';
  } else {
    if (body.replace('.', '').length >= DISPLAY_DIGITS) return base === s ? s : base;
    body = body === '0' ? d : body + d;
  }
  return { ...base, entry: (neg ? '-' : '') + body, hasArg: true };
}

/** press(state, key) → new state. Unknown keys return the same state. */
export function press(s, key) {
  if (/^[0-9.]$/.test(key)) return typeDigit(s, key);
  if (key === 'C') return initialState(s.memory);
  if (key === 'MC') return { ...s, memory: null };
  if (s.error) return key === 'back' ? initialState(s.memory) : s;

  const cur = currentValue(s);
  switch (key) {
    case '+':
    case '-':
    case '*':
    case '/': {
      if (s.op && s.hasArg) {
        const r = compute(s.acc, s.op, cur);
        if (!Number.isFinite(r)) return result(s, r);
        return { ...s, entry: null, value: r, acc: r, op: key, hasArg: false, last: null, eq: null };
      }
      return { ...s, entry: null, value: cur, acc: s.op ? s.acc : cur, op: key, hasArg: false, last: null, eq: null };
    }
    case '=': {
      if (s.op) {
        const r = compute(s.acc, s.op, cur);
        const eq = `${formatNumber(s.acc)} ${OPS[s.op]} ${formatNumber(cur)} =`;
        return result(s, r, { acc: null, op: null, hasArg: false, last: { op: s.op, arg: cur }, eq });
      }
      if (s.last) {
        const r = compute(cur, s.last.op, s.last.arg);
        const eq = `${formatNumber(cur)} ${OPS[s.last.op]} ${formatNumber(s.last.arg)} =`;
        return result(s, r, { hasArg: false, eq });
      }
      return { ...s, entry: null, value: cur };
    }
    case '%': {
      const r = s.op === '+' || s.op === '-' ? tidy((s.acc * cur) / 100) : tidy(cur / 100);
      return result(s, r, { hasArg: true });
    }
    case 'sqrt':
      return result(s, cur < 0 ? NaN : tidy(Math.sqrt(cur)), { hasArg: true });
    case 'sq':
      return result(s, tidy(cur * cur), { hasArg: true });
    case 'neg':
      if (s.entry !== null) return { ...s, entry: s.entry.startsWith('-') ? s.entry.slice(1) : '-' + s.entry, hasArg: true };
      // ± on a shown 0 starts a negative number: ± 5 types −5.
      if (cur === 0) return { ...s, entry: '-0', eq: null, hasArg: true };
      return result(s, -cur, { hasArg: true });
    case 'back': {
      if (s.entry === null) return s;
      const left = s.entry.slice(0, -1);
      return { ...s, entry: left === '' || left === '-' ? '0' : left };
    }
    case 'M+': {
      const m = tidy((s.memory ?? 0) + cur);
      return Number.isFinite(m) ? { ...s, entry: null, value: cur, memory: m } : s;
    }
    case 'MR':
      return s.memory === null ? s : { ...s, entry: null, value: s.memory, hasArg: true };
    default:
      return s;
  }
}

/** Runs a list of keys from a starting state (default: a fresh one). Handy for tests. */
export function pressAll(keys, s = initialState()) {
  return keys.reduce(press, s);
}

/**
 * keyFromEvent(key) → calculator key for a keyboard `event.key`, or null.
 * Digits, `.` or `,`, `+ - * /`, `x` for ×, `Enter` or `=`, `%`, `Backspace`,
 * and `Delete` or `C` to clear. `Esc` is left to the drawer (it closes it).
 */
export function keyFromEvent(key) {
  if (/^[0-9]$/.test(key)) return key;
  switch (key) {
    case '.':
    case ',':
      return '.';
    case '+':
    case '-':
    case '*':
    case '/':
    case '%':
    case '=':
      return key;
    case 'x':
    case 'X':
      return '*';
    case 'Enter':
      return '=';
    case 'Backspace':
      return 'back';
    case 'Delete':
    case 'c':
    case 'C':
      return 'C';
    default:
      return null;
  }
}
