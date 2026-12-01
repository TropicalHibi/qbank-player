// Run: node tests/labs.test.mjs   (no dependencies)
import assert from 'node:assert/strict';

import { LAB_GROUPS, filterLabGroups, countRows, groupLabel, queryTokens } from '../js/labs.js';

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
const tests = (groups) => groups.flatMap((g) => g.rows.map((r) => r.test));
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

/* ---------- data ---------- */
section('LAB_GROUPS data');
test('every group has a section, a name and at least one row', () => {
  assert.ok(LAB_GROUPS.length > 0);
  for (const g of LAB_GROUPS) {
    assert.ok(nonEmpty(g.section), `section of ${JSON.stringify(g.name)}`);
    assert.ok(nonEmpty(g.name), `name in ${g.section}`);
    assert.ok(Array.isArray(g.rows) && g.rows.length > 0, `${groupLabel(g)} has rows`);
  }
});
test('every row has a non-empty test and conventional range, and a string SI range', () => {
  for (const g of LAB_GROUPS) {
    for (const r of g.rows) {
      assert.ok(nonEmpty(r.test), `test in ${groupLabel(g)}`);
      assert.ok(nonEmpty(r.conventional), `conventional for ${r.test}`);
      assert.equal(typeof r.si, 'string', `si for ${r.test}`);
      if (r.aliases) assert.ok(r.aliases.every(nonEmpty), `aliases for ${r.test}`);
    }
  }
});
test('group labels are unique, and test names are unique within a group', () => {
  const labels = LAB_GROUPS.map(groupLabel);
  assert.equal(new Set(labels).size, labels.length, labels.join(', '));
  for (const g of LAB_GROUPS) {
    const names = g.rows.map((r) => r.test);
    assert.equal(new Set(names).size, names.length, groupLabel(g));
  }
});
test('the exam groupings from the issue are present', () => {
  const labels = LAB_GROUPS.map(groupLabel);
  for (const want of ['Serum: Electrolytes', 'Serum: General chemistry', 'Serum: Liver', 'Serum: Lipids', 'Serum: Endocrine', 'Hematology: Complete blood count', 'Hematology: Coagulation', 'Hematology: Iron studies', 'Cerebrospinal fluid: CSF', 'Urine', 'Blood gases: Arterial, room air', 'Body mass index: BMI']) {
    assert.ok(labels.includes(want), `missing ${want}`);
  }
});
test('ranges use an en dash, not a hyphen, between numbers', () => {
  for (const g of LAB_GROUPS) for (const r of g.rows) for (const v of [r.conventional, r.si]) assert.ok(!/\d\s?-\s?\d/.test(v), `${r.test}: ${v}`);
});
test('a few spot values', () => {
  const find = (label, test) => LAB_GROUPS.find((g) => groupLabel(g) === label).rows.find((r) => r.test === test);
  assert.deepEqual(find('Serum: Electrolytes', 'Sodium (Na⁺)'), { test: 'Sodium (Na⁺)', conventional: '136–146 mEq/L', si: '136–146 mmol/L' });
  assert.equal(find('Serum: Electrolytes', 'Potassium (K⁺)').conventional, '3.5–5.0 mEq/L');
  assert.equal(find('Hematology: Complete blood count', 'Platelet count').si, '150–400 × 10⁹/L');
  assert.equal(find('Urine', 'Calcium').conventional, '100–300 mg/24 h');
});

/* ---------- search ---------- */
section('filterLabGroups');
test('an empty or blank query returns every row', () => {
  assert.equal(countRows(filterLabGroups(LAB_GROUPS, '')), countRows(LAB_GROUPS));
  assert.equal(countRows(filterLabGroups(LAB_GROUPS, '   ')), countRows(LAB_GROUPS));
});
test('"na" finds sodium', () => {
  assert.ok(tests(filterLabGroups(LAB_GROUPS, 'na')).includes('Sodium (Na⁺)'));
});
test('"sodium" finds just the sodium row', () => {
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'sodium')), ['Sodium (Na⁺)']);
});
test('"bili" finds total and direct bilirubin', () => {
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'bili')), ['Bilirubin, total', 'Bilirubin, direct']);
});
test('"ferritin" finds the male and female rows', () => {
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'Ferritin')), ['Ferritin, male', 'Ferritin, female']);
});
test('case and punctuation are ignored ("NA+", "pco2", "HbA1c")', () => {
  assert.ok(tests(filterLabGroups(LAB_GROUPS, 'NA+')).includes('Sodium (Na⁺)'));
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'pco2')), ['Pco₂']);
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'HbA1c')), ['Hemoglobin A1c']);
});
test('aliases are searchable ("bun", "tibc", "esr")', () => {
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'bun')), ['Urea nitrogen']);
  assert.deepEqual(tests(filterLabGroups(LAB_GROUPS, 'tibc')), ['Total iron-binding capacity (TIBC)']);
  assert.equal(filterLabGroups(LAB_GROUPS, 'esr')[0].rows.length, 2);
});
test('every word must match, and group names count ("urine calcium", "csf glucose")', () => {
  const urine = filterLabGroups(LAB_GROUPS, 'urine calcium');
  assert.deepEqual(urine.map(groupLabel), ['Urine']);
  assert.deepEqual(tests(urine), ['Calcium']);
  const csf = filterLabGroups(LAB_GROUPS, 'csf glucose');
  assert.deepEqual(csf.map(groupLabel), ['Cerebrospinal fluid: CSF']);
  assert.deepEqual(tests(csf), ['Glucose']);
  assert.ok(countRows(filterLabGroups(LAB_GROUPS, 'calcium')) >= 2, 'serum and urine calcium');
});
test('no match gives no groups', () => {
  assert.deepEqual(filterLabGroups(LAB_GROUPS, 'zzzz'), []);
});
test('does not mutate the input', () => {
  const before = JSON.stringify(LAB_GROUPS);
  filterLabGroups(LAB_GROUPS, 'na');
  filterLabGroups(LAB_GROUPS, '').forEach((g) => g.rows.pop());
  assert.equal(JSON.stringify(LAB_GROUPS), before);
});
test('queryTokens splits on punctuation and folds sub/superscripts', () => {
  assert.deepEqual(queryTokens('  Na+, K+ '), ['na', 'k']);
  assert.deepEqual(queryTokens('HCO₃⁻'), ['hco3']);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
