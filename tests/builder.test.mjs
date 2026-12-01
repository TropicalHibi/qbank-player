// Run: node tests/builder.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DEFAULT_OPTIONS,
  addOption,
  addQuestion,
  blankDraft,
  blankQuestion,
  checkDraft,
  draftFilename,
  duplicateQuestion,
  formatTags,
  fromSet,
  isDraftEmpty,
  isQuestionBlank,
  messageQuestion,
  moveOption,
  moveQuestion,
  nextQuestionId,
  parseLines,
  parseTags,
  removeOption,
  removeQuestion,
  restoreDraft,
  toJson,
  toSet,
} from '../js/builder.js';
import { validateSet } from '../js/validate.js';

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
const example = JSON.parse(readFileSync(new URL('../sets/example.json', import.meta.url), 'utf8'));

/** A filled-in two-question draft. */
function filled() {
  const d = blankDraft();
  d.title = 'Renal';
  const q1 = d.questions[0];
  q1.stem = 'Which diuretic causes hypokalemia?';
  q1.options = q1.options.slice(0, 3);
  q1.options[0].text = 'Furosemide';
  q1.options[0].explanation = 'Loop diuretic: wastes K+.';
  q1.options[1].text = 'Spironolactone';
  q1.options[1].explanation = 'K+-sparing.';
  q1.options[2].text = 'Amiloride';
  q1.options[2].explanation = 'K+-sparing.';
  q1.answer = 0;
  const d2 = addQuestion(d);
  const q2 = d2.questions[1];
  q2.stem = 'Second?';
  q2.options = q2.options.slice(0, 2);
  q2.options[0] = { text: 'Yes', explanation: 'Right.', extra: {} };
  q2.options[1] = { text: 'No', explanation: 'Wrong.', extra: {} };
  q2.answer = 1;
  return d2;
}

/* ---------- ids and blanks ---------- */
section('ids and blanks');
test('nextQuestionId: q1 for nothing, one past the highest q<n>, skips custom ids', () => {
  assert.equal(nextQuestionId([]), 'q1');
  assert.equal(nextQuestionId([{ id: 'q1' }, { id: 'q7' }, { id: 'renal-3' }]), 'q8');
  assert.equal(nextQuestionId([{ id: 'abc' }]), 'q1');
  assert.equal(nextQuestionId([{ id: ' q2 ' }]), 'q3');
});
test('blankQuestion has a free id, the default option count and no answer', () => {
  const q = blankQuestion([{ id: 'q1' }]);
  assert.equal(q.id, 'q2');
  assert.equal(q.options.length, DEFAULT_OPTIONS);
  assert.equal(q.answer, null);
  assert.equal(blankQuestion([], 20).options.length, 8);
  assert.equal(blankQuestion([], 1).options.length, 2);
});
test('a blank draft is empty; any content makes it non-empty', () => {
  const d = blankDraft();
  assert.ok(isDraftEmpty(d));
  d.questions[0].options[2].explanation = 'x';
  assert.ok(!isDraftEmpty(d));
  const e = blankDraft();
  e.title = 'T';
  assert.ok(!isDraftEmpty(e));
  const f = blankDraft();
  f.questions[0].answer = 1;
  assert.ok(!isDraftEmpty(f));
});
test('isQuestionBlank ignores the option count', () => {
  assert.ok(isQuestionBlank(blankQuestion([], 2)));
  const q = blankQuestion([]);
  q.tags = ['x'];
  assert.ok(!isQuestionBlank(q));
});

/* ---------- toSet ---------- */
section('toSet');
test('a filled draft becomes a valid v1 set', () => {
  const set = toSet(filled());
  assert.deepEqual(validateSet(set).errors, []);
  assert.equal(set.version, 1);
  assert.equal(set.questions[0].id, 'q1');
  assert.equal(set.questions[1].id, 'q2');
  assert.equal(set.questions[1].answer, 1);
});
test('trims text and leaves blank optional fields out', () => {
  const d = filled();
  d.title = '  Renal  ';
  d.description = '   ';
  d.questions[0].stem = '  Stem  ';
  d.questions[0].discriminator = ' ';
  d.questions[0].image = '';
  const set = toSet(d);
  assert.equal(set.title, 'Renal');
  assert.ok(!('description' in set));
  assert.equal(set.questions[0].stem, 'Stem');
  for (const f of ['image', 'discriminator', 'explanation', 'explanationImages', 'tags', 'source']) assert.ok(!(f in set.questions[0]), f);
});
test('no answer chosen leaves "answer" out, reported as "choose the correct answer"', () => {
  const d = filled();
  d.questions[1].answer = null;
  const set = toSet(d);
  assert.ok(!('answer' in set.questions[1]));
  const c = checkDraft(d);
  assert.equal(c.valid, false);
  assert.deepEqual(
    c.errors.map((e) => [e.text, e.question]),
    [['q2: choose the correct answer.', 1]]
  );
});
test('tags lowercased and de-duplicated; explanation images one per line', () => {
  const d = filled();
  d.questions[0].tags = parseTags('Renal, Pharm , ,renal');
  d.questions[0].explanationImages = parseLines('https://a.example/x.png\n\n  img/y.png  \n');
  const q = toSet(d).questions[0];
  assert.deepEqual(q.tags, ['renal', 'pharm']);
  assert.deepEqual(q.explanationImages, ['https://a.example/x.png', 'img/y.png']);
  assert.equal(formatTags(q.tags), 'renal, pharm');
});
test('toJson is pretty-printed with a trailing newline', () => {
  const j = toJson(filled());
  assert.ok(j.endsWith('}\n'));
  assert.ok(j.includes('\n  "title": "Renal"'));
});
test('draftFilename slugs the title, with a fallback', () => {
  const d = filled();
  d.title = 'Renal & Acid–Base: Set 2';
  assert.match(draftFilename(d), /^renal-acid-base-set-2\.json$/);
  d.title = '  ';
  assert.equal(draftFilename(d), 'question-set.json');
});

/* ---------- fromSet ---------- */
section('fromSet');
test('round trip of the example set is unchanged', () => {
  const back = toSet(fromSet(example));
  assert.deepEqual(back, example);
});
test('unknown fields survive a round trip', () => {
  const set = {
    $schema: 'x',
    title: 'T',
    version: 1,
    custom: { a: 1 },
    questions: [{ id: 'a', stem: 's', options: [{ text: 'x', explanation: 'y', note: 1 }, { text: 'z', explanation: 'w' }], answer: 0, extraQ: true }],
  };
  assert.deepEqual(toSet(fromSet(set)), set);
});
test('tolerant: bare array, string options, letter answer, missing ids', () => {
  const d = fromSet([{ stem: 'S', options: ['Alpha', 'Beta', 'Gamma'], answer: 'C' }, { id: 'q1', stem: 'T', options: [] }]);
  assert.equal(d.title, '');
  assert.equal(d.questions[0].id, 'q1');
  assert.equal(d.questions[1].id, 'q1', 'a given id is kept even if it clashes, so the validator reports it');
  assert.deepEqual(
    d.questions[0].options.map((o) => o.text),
    ['Alpha', 'Beta', 'Gamma']
  );
  assert.equal(d.questions[0].answer, 2);
  const c = checkDraft(d);
  assert.ok(c.errors.some((e) => /duplicate id/.test(e.text)));
});
test('returns null for something that is not a set', () => {
  assert.equal(fromSet('x'), null);
  assert.equal(fromSet({ title: 'no questions' }), null);
  assert.equal(fromSet(null), null);
});
test('an empty questions array gets one blank question', () => {
  const d = fromSet({ title: 'T', version: 1, questions: [] });
  assert.equal(d.questions.length, 1);
});

/* ---------- checking ---------- */
section('checkDraft');
test('errors point at the question they are about', () => {
  const d = filled();
  d.questions[1].options[0].explanation = '';
  d.title = '';
  const c = checkDraft(d);
  assert.deepEqual(
    c.errors.map((e) => e.question),
    [null, 1]
  );
  assert.deepEqual(c.problemCount, [0, 1]);
});
test('messages are reworded for the form', () => {
  const d = blankDraft();
  d.questions[0].options = d.questions[0].options.slice(0, 2);
  d.questions[0].id = ' ';
  const texts = checkDraft(d).errors.map((e) => e.text);
  assert.deepEqual(texts, [
    'Set: add a title.',
    'question 1: add an id.',
    'question 1: write the question stem.',
    'question 1: option A needs text.',
    'question 1: option A needs an explanation.',
    'question 1: option B needs text.',
    'question 1: option B needs an explanation.',
    'question 1: choose the correct answer.',
  ]);
});
test('messageQuestion handles ids and positions', () => {
  const set = { questions: [{ id: 'a' }, { id: '' }, { id: 'c' }] };
  assert.equal(messageQuestion('c: missing "stem".', set), 2);
  assert.equal(messageQuestion('question 2: missing "id".', set), 1);
  assert.equal(messageQuestion('Set: missing "title".', set), null);
});

/* ---------- structure ---------- */
section('structure');
test('addQuestion inserts after the given index with a free id and the same option count', () => {
  const d = filled();
  const e = addQuestion(d, 0);
  assert.equal(e.questions.length, 3);
  assert.equal(e.questions[1].id, 'q3');
  assert.equal(e.questions[1].options.length, 3);
  assert.equal(d.questions.length, 2, 'input not mutated');
});
test('duplicateQuestion copies deeply with a new id', () => {
  const d = filled();
  const e = duplicateQuestion(d, 0);
  assert.equal(e.questions[1].id, 'q3');
  assert.equal(e.questions[1].stem, d.questions[0].stem);
  e.questions[1].options[0].text = 'changed';
  assert.equal(d.questions[0].options[0].text, 'Furosemide');
});
test('removeQuestion never leaves the draft empty', () => {
  const d = filled();
  assert.equal(removeQuestion(d, 0).questions[0].id, 'q2');
  const one = removeQuestion(removeQuestion(d, 0), 0);
  assert.equal(one.questions.length, 1);
  assert.equal(one.questions[0].stem, '');
});
test('moveQuestion swaps and ignores moves off the ends', () => {
  const d = filled();
  assert.deepEqual(
    moveQuestion(d, 0, 1).questions.map((q) => q.id),
    ['q2', 'q1']
  );
  assert.equal(moveQuestion(d, 0, -1), d);
  assert.equal(moveQuestion(d, 1, 1), d);
});
test('moveOption keeps the answer on the same option', () => {
  const q = filled().questions[0]; // answer 0 = Furosemide
  const down = moveOption(q, 0, 1);
  assert.equal(down.options[down.answer].text, 'Furosemide');
  const other = moveOption(q, 1, -1); // Spironolactone up past the answer
  assert.equal(other.options[other.answer].text, 'Furosemide');
  const far = moveOption(q, 2, -1); // doesn't touch the answer
  assert.equal(far.answer, 0);
  assert.equal(moveOption(q, 2, 1), q);
});
test('removeOption shifts or clears the answer, and keeps at least 2 options', () => {
  const q = { ...filled().questions[0], answer: 2 }; // Amiloride
  const r = removeOption(q, 0);
  assert.equal(r.options[r.answer].text, 'Amiloride');
  assert.equal(removeOption(q, 2).answer, null);
  assert.equal(removeOption(q, 1).answer, 1);
  const two = removeOption(q, 0);
  assert.equal(removeOption(two, 0), two);
});
test('addOption stops at 8', () => {
  let q = blankQuestion([], 7);
  q = addOption(q);
  assert.equal(q.options.length, 8);
  assert.equal(addOption(q), q);
});

/* ---------- saved draft ---------- */
section('restoreDraft');
test('restores a saved draft and clamps the current question', () => {
  const d = filled();
  d.extra = { $schema: 'x' };
  d.questions[0].extra = { custom: 1 };
  const saved = JSON.parse(JSON.stringify({ draft: d, current: 9, savedAt: 1 }));
  const r = restoreDraft(saved);
  assert.deepEqual(r.draft, d);
  assert.equal(r.current, 1);
  assert.deepEqual(toSet(r.draft), toSet(d));
});
test('rejects junk and drops a bad answer', () => {
  assert.equal(restoreDraft(null), null);
  assert.equal(restoreDraft({ draft: { questions: 'x' } }), null);
  const r = restoreDraft({ draft: { questions: [{ id: 'q1', options: [{ text: 'a' }, { text: 'b' }], answer: 5 }, 7] } });
  assert.equal(r.draft.questions.length, 1);
  assert.equal(r.draft.questions[0].answer, null);
  assert.equal(r.current, 0);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
