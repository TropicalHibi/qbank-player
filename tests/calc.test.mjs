// Run: node tests/calc.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { initialState, press, pressAll, display, expression, formatNumber, keyFromEvent, currentValue } from '../js/calc.js';

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✕ ${name}\n      ${String(e && e.message).split('\n').join('\n      ')}`);
  }
}
const section = (s) => console.log(`\n${s}`);
// "12*3=" → ['1','2','*','3','=']; multi-letter keys go in braces: "9{sqrt}".
const keys = (str) => str.match(/\{[^}]+\}|./g).map((k) => (k.startsWith('{') ? k.slice(1, -1) : k));
const run = (str, s) => pressAll(keys(str), s);
const shows = (str) => display(run(str));

/* ---------- entry ---------- */
section('typing numbers');
test('starts at 0', () => assert.equal(display(initialState()), '0'));
test('digits append, leading zeros drop', () => assert.equal(shows('00120'), '120'));
test('a decimal point starts with 0 and only one is allowed', () => {
  assert.equal(shows('.5'), '0.5');
  assert.equal(shows('1.2.3'), '1.23');
});
test('typing stops at 10 digits', () => assert.equal(shows('123456789012'), '1234567890'));
test('backspace removes the last character, down to 0', () => {
  assert.equal(shows('123{back}'), '12');
  assert.equal(shows('1{back}{back}'), '0');
  assert.equal(shows('1.{back}'), '1');
});
test('backspace leaves a result alone', () => assert.equal(shows('2+3={back}'), '5'));
test('± flips the number being typed, including before the first digit', () => {
  assert.equal(shows('12{neg}'), '−12');
  assert.equal(shows('12{neg}{neg}'), '12');
  assert.equal(shows('{neg}5'), '−5');
  assert.equal(currentValue(run('{neg}5')), -5);
});
test('C clears everything but memory', () => {
  const s = run('7{M+}2+3C');
  assert.equal(display(s), '0');
  assert.equal(expression(s), '');
  assert.equal(s.memory, 7);
});

/* ---------- arithmetic ---------- */
section('arithmetic (immediate execution, like a handheld calculator)');
test('12 × 3 = 36', () => assert.equal(shows('12*3='), '36'));
test('the four operators', () => {
  assert.equal(shows('7+5='), '12');
  assert.equal(shows('7-5='), '2');
  assert.equal(shows('7*5='), '35');
  assert.equal(shows('7/5='), '1.4');
  assert.equal(shows('5-7='), '−2');
});
test('chaining, not precedence: 2 + 3 × 4 = 20', () => {
  assert.equal(shows('2+3*4='), '20');
  assert.equal(shows('2+3*'), '5', 'the running total shows when the next operator is pressed');
});
test('the pending sum shows above the display', () => {
  assert.equal(expression(run('12*')), '12 ×');
  assert.equal(expression(run('12*3')), '12 ×');
  assert.equal(expression(run('12*3=')), '12 × 3 =');
  assert.equal(expression(run('12*3=4')), '', 'a new number starts a new sum');
});
test('a second operator replaces the first', () => assert.equal(shows('5+*2='), '10'));
test('= with no second number uses the shown one (5 × = is 25)', () => assert.equal(shows('5*='), '25'));
test('= again repeats the last operation', () => {
  assert.equal(shows('2+3=='), '8');
  assert.equal(shows('10-1==='), '7');
  assert.equal(shows('2+3=7='), '10', 'also on a new number');
});
test('= alone keeps the number', () => assert.equal(shows('42='), '42'));
test('a digit after = starts fresh', () => {
  const s = run('2+3=4*2=');
  assert.equal(display(s), '8');
});

/* ---------- unary keys ---------- */
section('%, √, x², ±');
test('% after + or − takes that percent of the running total', () => {
  assert.equal(shows('200+10%'), '20');
  assert.equal(shows('200+10%='), '220');
  assert.equal(shows('200-10%='), '180');
});
test('% after × or ÷, or alone, divides by 100', () => {
  assert.equal(shows('50*10%='), '5');
  assert.equal(shows('50/50%='), '100');
  assert.equal(shows('45%'), '0.45');
});
test('√ and x² act on the shown number', () => {
  assert.equal(shows('81{sqrt}'), '9');
  assert.equal(shows('2{sqrt}'), '1.414213562');
  assert.equal(shows('12{sq}'), '144');
  assert.equal(shows('9+16{sqrt}='), '13', 'as the second operand');
  assert.equal(shows('3+4={sq}'), '49', 'on a result');
});
test('± on a result', () => assert.equal(shows('2+3={neg}'), '−5'));
test('typing after √ replaces the result', () => assert.equal(shows('9{sqrt}7'), '7'));

/* ---------- rounding and errors ---------- */
section('rounding and errors');
test('0.1 + 0.2 shows 0.3, and the leftover is gone', () => {
  assert.equal(shows('.1+.2='), '0.3');
  assert.equal(shows('.1+.2-.3='), '0');
  assert.equal(currentValue(run('.1+.2=')), 0.3);
});
test('results show up to 10 significant digits', () => {
  assert.equal(shows('1/3='), '0.3333333333');
  assert.equal(shows('2/3='), '0.6666666667');
  assert.equal(shows('1/3=*3='), '1');
});
test('large and tiny numbers', () => {
  assert.equal(shows('99999*99999*99999='), '9.999700003e+14');
  assert.equal(formatNumber(1e21), '1e+21');
  assert.equal(formatNumber(123456789012), '1.23456789e+11');
  assert.equal(formatNumber(0.000001234), '0.000001234');
  assert.equal(formatNumber(-0), '0');
  assert.equal(formatNumber(-2.5), '−2.5');
});
test('division by zero shows Error', () => {
  const s = run('5/0=');
  assert.equal(display(s), 'Error');
  assert.equal(expression(s), '');
  assert.equal(shows('5/0+'), 'Error', 'also when chaining');
});
test('√ of a negative number and overflow show Error', () => {
  assert.equal(shows('4{neg}{sqrt}'), 'Error');
  assert.equal(display(pressAll(['=', '*', '='], { ...initialState(), value: 1e300 })), 'Error');
});
test('after Error, operators are ignored and a digit or C starts over', () => {
  assert.equal(shows('5/0=+'), 'Error');
  assert.equal(shows('5/0=7'), '7');
  assert.equal(shows('5/0=7+1='), '8');
  assert.equal(shows('5/0=C'), '0');
  assert.equal(shows('5/0={back}'), '0');
});
test('Error keeps memory', () => assert.equal(run('3{M+}5/0=').memory, 3));

/* ---------- memory ---------- */
section('memory keys');
test('M+ adds the shown number to memory; MR recalls it; MC clears it', () => {
  let s = run('5{M+}');
  assert.equal(s.memory, 5);
  s = run('3{M+}', s);
  assert.equal(s.memory, 8);
  assert.equal(display(run('C{MR}', s)), '8');
  assert.equal(run('{MC}', s).memory, null);
});
test('M+ commits the entry: the next digit starts a new number', () => assert.equal(shows('12{M+}3'), '3'));
test('MR works as an operand', () => assert.equal(shows('4{M+}C10+{MR}='), '14'));
test('MR with nothing stored does nothing', () => assert.equal(shows('7{MR}'), '7'));
test('M+ of a result', () => assert.equal(run('2*3={M+}').memory, 6));

/* ---------- keyboard and purity ---------- */
section('keyboard map and purity');
test('keyFromEvent maps the keys the issue lists', () => {
  for (const d of '0123456789') assert.equal(keyFromEvent(d), d);
  assert.equal(keyFromEvent('.'), '.');
  assert.equal(keyFromEvent(','), '.');
  for (const op of '+-*/%=') assert.equal(keyFromEvent(op), op);
  assert.equal(keyFromEvent('x'), '*');
  assert.equal(keyFromEvent('Enter'), '=');
  assert.equal(keyFromEvent('Backspace'), 'back');
  assert.equal(keyFromEvent('Delete'), 'C');
  assert.equal(keyFromEvent('c'), 'C');
  assert.equal(keyFromEvent('Escape'), null, 'Esc is the drawer’s');
  assert.equal(keyFromEvent('a'), null);
  assert.equal(keyFromEvent('f'), null);
});
test('press never mutates its input', () => {
  const s = run('12*3');
  const before = JSON.stringify(s);
  for (const k of ['=', '+', 'C', 'back', 'neg', 'sqrt', 'sq', '%', 'M+', 'MR', 'MC', '5', '.']) press(s, k);
  assert.equal(JSON.stringify(s), before);
});
test('unknown keys return the same state', () => {
  const s = run('12');
  assert.equal(press(s, 'nope'), s);
});
test('calc.js uses no eval or Function', () => {
  const src = readFileSync(new URL('../js/calc.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\beval\s*\(|\bFunction\s*\(/.test(src));
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
