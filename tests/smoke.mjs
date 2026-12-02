// Browser smoke test (runs in CI and locally; needs `npm install` and Playwright's Chromium).
//   node tests/smoke.mjs [--screenshots]
// SMOKE_TRACE=1 records a Playwright trace of the main page, kept as tests/smoke-trace.zip
// only when the run fails (CI sets it). On failure tests/smoke-failure.png is also written.
// Serves the repo under /qbank-player/ (like GitHub Pages) with a tiny static server.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Bundled sets (Premade sets), so counts don't need editing each time a premade deck is added.
const BUNDLED = JSON.parse(fs.readFileSync(path.join(root, 'sets/index.json'), 'utf8')).length;
const setsLabel = (n) => `${n} set${n === 1 ? '' : 's'}`;
const BASE = '/qbank-player/';
const SHOTS = process.argv.includes('--screenshots') ? path.join(root, 'docs', 'screenshots') : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith(BASE)) {
    res.writeHead(404).end('not under base');
    return;
  }
  let p = decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const site = origin + BASE;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
const TRACE = !!process.env.SMOKE_TRACE;
const testsDir = path.dirname(fileURLToPath(import.meta.url));
if (TRACE) await context.tracing.start({ screenshots: true, snapshots: true });
const page = await context.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));

let step = 0;
const log = (s) => console.log(`  ${++step}. ${s}`);
// Only these are kept in docs/screenshots (README + PR); keep the repo light.
const KEEP = new Set(['tutor-feedback', 'exam', 'results', 'create', 'mobile-dark']);
const shot = async (name, p = page) => {
  if (!SHOTS || !KEEP.has(name)) return;
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
};
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

/* ---------- accessibility scan (axe-core, dev-only) ----------
   axe-core is a devDependency injected by Playwright; the site never loads it.
   Each scan runs in the current theme and again in the other one. serious/critical
   violations fail the run; moderate/minor are printed as warnings. */
let AXE;
try {
  AXE = require.resolve('axe-core/axe.min.js');
} catch {
  console.error('axe-core not found: run `npm install` once before `npm run smoke`.');
  process.exit(1);
}
// Known issues, to be emptied by the remaining #17 sub-issues. Each entry is
// { rule, views?, targets?, reason }: omitting `views` allows the rule in every view,
// omitting `targets` allows it on every element. Remove an entry once it is fixed.
const A11Y_ALLOW = [];
const a11yFailures = [];
const a11yWarnings = new Map(); // "rule (impact)" -> Set of "view/theme"
const allowEntry = (a, rule, view, target) => a.rule === rule && (!a.views || a.views.includes(view)) && (!a.targets || a.targets.includes(target));
const allowed = (rule, view, target) => A11Y_ALLOW.some((a) => allowEntry(a, rule, view, target));
const a11y = async (view, p = page) => {
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: AXE });
  const start = await p.evaluate(() => {
    const r = document.documentElement;
    return r.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  });
  for (const theme of [start, start === 'dark' ? 'light' : 'dark']) {
    const violations = await p.evaluate(async (theme) => {
      const r = document.documentElement;
      const style = document.createElement('style');
      style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.append(style);
      r.setAttribute('data-theme', theme);
      try {
        const res = await window.axe.run(document, { resultTypes: ['violations'] });
        return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }));
      } finally {
        style.remove();
      }
    }, theme);
    const where = `${view}/${theme}`;
    for (const v of violations) {
      const blocking = v.impact === 'serious' || v.impact === 'critical';
      const failing = blocking ? v.targets.filter((t) => !allowed(v.id, view, t)) : [];
      if (failing.length) a11yFailures.push(`${where}: [${v.impact}] ${v.id}: ${v.help} (${failing.length}×: ${failing.slice(0, 5).join(', ')})`);
      if (failing.length === v.targets.length) continue;
      const key = `${v.id} (${v.impact}${blocking ? ', allowlisted' : ''})`;
      if (!a11yWarnings.has(key)) a11yWarnings.set(key, new Set());
      a11yWarnings.get(key).add(where);
    }
  }
  // Restore the theme the app had (attribute only; the saved pref is untouched).
  await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), start);
};

try {
  /* ---------- library ---------- */
  await page.goto(site);
  await page.waitForSelector('#bundled-list a.set-title');
  log('library lists bundled set');
  await a11y('library');
  await shot('library');

  await page.click('#bundled-list a.btn:has-text("Open")');
  await page.waitForSelector('#start-title');
  assert.match(page.url(), /\?set=sets\/example\.json$/);
  assert.equal(await page.textContent('#start-title'), 'Example: Mixed Step 1 Systems');
  assert.ok(!/\bnull\b|undefined/.test(await page.textContent('#view-start')), 'no stray null/undefined text');
  log('?set= link opens start screen');
  await a11y('start');
  await shot('start');

  /* ---------- tutor run ---------- */
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card');
  let sawImage = false;
  let explSeen = 0;
  let noExplSeen = 0;
  const EXPL_STEM = 'ischemic cardiomyopathy'; // q1 in sets/example.json has explanation + explanationImages
  for (let i = 0; i < 5; i++) {
    const hasImg = await page.$('.q-image');
    if (hasImg && !sawImage) {
      sawImage = true;
      await hasImg.click();
      await page.waitForSelector('dialog.lightbox[open]');
      await a11y('lightbox');
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog.lightbox', { state: 'detached' });
      log('image lightbox opens and closes with Esc');
    }
    assert.equal(await page.$$eval('.strike-btn', (x) => x.length), await page.$$eval('.options .option', (x) => x.length), 'strike button per option');
    if (i === 0) {
      // Confirm-before-submit: Enter with nothing picked, then select → change → submit.
      assert.equal(await page.isDisabled('button.submit-answer'), true, 'Submit answer disabled until something is picked');
      assert.equal(await page.isVisible('.quiz-footer button:has-text("Next")'), false, 'Next hidden until answered');
      await page.evaluate(() => document.activeElement?.blur()); // focus may be on the image button after the lightbox
      await page.keyboard.press('Enter');
      await page.waitForSelector('#toast.show:has-text("Choose an answer first")');
      await page.keyboard.press('Shift+A');
      await page.waitForSelector('.option.struck[data-display="0"]');
      await page.keyboard.press('a');
      await page.waitForSelector('.option.pending[data-display="0"]');
      assert.equal(await page.$('.option.struck'), null, 'picking a struck option (pending) clears its strike');
      assert.equal(await page.$('.feedback'), null, 'no reveal while pending');
      await page.waitForSelector('#sr-live:has-text("A selected, press Enter to submit")'); // set on the next frame
      await page.keyboard.press('2');
      assert.deepEqual(await page.$$eval('.option.pending', (x) => x.map((b) => b.dataset.display)), ['1'], 'new pick replaces the old one');
      assert.equal(await page.getAttribute('.option[data-display="1"]', 'aria-pressed'), 'true');
      assert.equal(await page.textContent('.navigator summary'), 'Navigator · 0/5 answered', 'pending is not answered');
      await page.click('button.submit-answer');
      await page.waitForSelector('.feedback');
      assert.equal(await page.isVisible('button.submit-answer'), false);
      assert.match(await page.$eval('.option[data-display="1"]', (b) => b.className), /\b(correct|incorrect)\b/, 'the changed pick was graded');
      log('tutor confirm-before-submit: empty Enter toast, select → change → submit → reveal');
    } else {
      if (i === 2) {
        // Calculator drawer (#26): opens from the top bar with focus on the keypad, takes the
        // keyboard (12 × 3 = with keys, "b" and "c" don't reach the quiz), Esc closes it, letter
        // keys pick options again, the value is kept, and opening Lab values swaps the drawers.
        await page.click('.calc-btn');
        await page.waitForSelector('.calc-drawer:not([hidden])');
        assert.equal(await page.getAttribute('.calc-btn', 'aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('calc')), true, 'keypad has focus');
        const card = await page.$eval('.question-card', (x) => x.getBoundingClientRect().right);
        const drawerLeft = await page.$eval('.calc-drawer', (x) => x.getBoundingClientRect().left);
        assert.ok(card <= drawerLeft + 1, `calculator doesn't cover the question on desktop (${card} vs ${drawerLeft})`);
        await page.keyboard.type('12*3');
        assert.equal(await page.textContent('.calc-expr'), '12 ×');
        await page.keyboard.press('Enter');
        assert.equal(await page.textContent('.calc-value'), '36');
        assert.equal(await page.textContent('.calc-expr'), '12 × 3 =');
        await a11y('calculator');
        await page.keyboard.press('b');
        assert.equal(await page.$('.option.pending'), null, 'option keys are suspended while the calculator has focus');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.calc-drawer', { state: 'hidden' });
        assert.equal(await page.getAttribute('.calc-btn', 'aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('calc-btn')), true, 'focus back on Calculator');
        await page.keyboard.press('a');
        await page.waitForSelector('.option.pending[data-display="0"]');
        await page.click('.calc-btn');
        await page.waitForSelector('.calc-drawer:not([hidden])');
        assert.equal(await page.textContent('.calc-value'), '36', 'value kept after closing');
        await page.click('.calc-key[data-key="+"]');
        await page.click('.calc-key[data-key="4"]');
        await page.click('.calc-key[data-key="="]');
        assert.equal(await page.textContent('.calc-value'), '40', 'mouse keys work');
        await page.keyboard.press('c'); // clear, not option C
        assert.equal(await page.textContent('.calc-value'), '0');
        await page.keyboard.press('l');
        await page.waitForSelector('.labs-drawer:not([hidden])');
        assert.equal(await page.isHidden('.calc-drawer'), true, 'one tool drawer at a time');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.labs-drawer', { state: 'hidden' });
        assert.deepEqual(await page.$$eval('.option.pending', (x) => x.map((b) => b.dataset.display)), ['0'], 'the calculator leaves the pick alone');
        await page.evaluate(() => document.activeElement?.blur());
        log('calculator: opens with focus, 12 × 3 = 36 by keyboard, quiz keys suspended, Esc closes, letter key picks, value kept, swaps with lab values');
      }
      if (i === 3) {
        // Lab values drawer (#20): L opens it, typing in its search doesn't reach the quiz,
        // Esc closes it, and letter keys pick options again.
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('l');
        await page.waitForSelector('.labs-drawer:not([hidden])');
        assert.equal(await page.getAttribute('.labs-btn', 'aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('labs-search')), true, 'search box has focus');
        assert.equal(await page.inputValue('.labs-search'), '', 'the L that opened it is not typed into the search');
        const card = await page.$eval('.question-card', (x) => x.getBoundingClientRect().right);
        const drawerLeft = await page.$eval('.labs-drawer', (x) => x.getBoundingClientRect().left);
        assert.ok(card <= drawerLeft + 1, `drawer doesn't cover the question on desktop (${card} vs ${drawerLeft})`);
        await a11y('labs');
        await page.keyboard.type('sodium'); // "d" is an option letter: must stay in the search box
        assert.deepEqual(await page.$$eval('.labs-table tbody th', (x) => x.map((t) => t.textContent)), ['Sodium (Na⁺)']);
        assert.match(await page.textContent('.labs-status'), /^1 of \d+ tests match$/);
        assert.equal(await page.$('.option.pending'), null, 'typing in the search does not pick an option');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.labs-drawer', { state: 'hidden' });
        assert.equal(await page.getAttribute('.labs-btn', 'aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('labs-btn')), true, 'focus back on Lab values');
        await page.keyboard.press('b');
        await page.waitForSelector('.option.pending[data-display="1"]');
        await page.click('.labs-btn');
        await page.waitForSelector('.labs-drawer:not([hidden])');
        assert.equal(await page.inputValue('.labs-search'), 'sodium', 'search kept after closing');
        assert.equal(await page.$$eval('.labs-table tbody th', (x) => x.length), 1);
        await page.click('.labs-drawer .drawer-close');
        await page.waitForSelector('.labs-drawer', { state: 'hidden' });
        assert.deepEqual(await page.$$eval('.option.pending', (x) => x.map((b) => b.dataset.display)), ['1'], 'opening the panel leaves the pick alone');
        await page.evaluate(() => document.activeElement?.blur()); // Enter below must submit, not reopen the panel
        log('lab values: L opens, search "sodium", Esc closes, letter key picks, search kept, pick untouched');
      }
      // Pick B on odd questions, the shown correct one is unknown, so just choose by key.
      await page.keyboard.press(i % 2 ? 'b' : '1');
      assert.equal(await page.$('.feedback'), null, 'no reveal before submitting');
      await page.keyboard.press('Enter'); // submit
      await page.waitForSelector('.feedback');
    }
    assert.equal(await page.$('.strike-btn'), null, 'strikes are read-only once a tutor answer is locked');
    const nOpts = await page.$$eval('.options .option', (x) => x.length);
    const nExpl = await page.$$eval('.options .explanation', (x) => x.length);
    assert.equal(nExpl, nOpts, 'every option shows an explanation');
    assert.ok(await page.$('.callout.discriminator'), 'discriminator shown');
    assert.ok(await page.$('.q-meta .tag'), 'tags shown after answering');
    assert.equal(await page.$$eval('.option.correct .opt-mark', (x) => x[0].textContent), '✓');
    if ((await page.textContent('.question-card .stem')).includes(EXPL_STEM)) {
      // Overall explanation: after the option explanations, before the Key distinction callout.
      const qNum = (await page.textContent('.question-card h2')).match(/Question (\d+) of/)[1];
      assert.equal(await page.textContent('.question-card .q-explanation h3'), 'Explanation');
      assert.match(await page.textContent('.question-card .q-explanation .prose'), /hyperkalemia/);
      assert.equal(await page.$eval('.question-card .q-explanation strong', (x) => x.textContent), 'hyperkalemia', 'md-lite formatting');
      assert.deepEqual(
        await page.$$eval('.question-card > *', (xs) => xs.map((x) => x.className).filter((c) => /^(options|q-explanation|callout)/.test(c))),
        ['options revealed', 'q-explanation', 'callout discriminator'],
        'explanation sits between the options and the Key distinction'
      );
      const img = await page.$('.question-card .q-explanation img');
      assert.equal(await img.getAttribute('alt'), `Explanation image 1 for question ${qNum}`);
      assert.equal(await img.getAttribute('loading'), 'lazy');
      assert.equal(await img.getAttribute('referrerpolicy'), 'no-referrer');
      await a11y('quiz-tutor-explanation');
      await page.click('.question-card .q-explanation .expl-image');
      await page.waitForSelector('dialog.lightbox[open]');
      assert.equal(await page.getAttribute('dialog.lightbox img', 'alt'), `Explanation image 1 for question ${qNum}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog.lightbox', { state: 'detached' });
      await page.evaluate(() => document.activeElement?.blur()); // focus returned to the thumbnail; Enter must go to Next
      explSeen++;
      log('tutor feedback shows the Explanation section; its image opens in the lightbox');
    } else {
      assert.equal(await page.$('.question-card .q-explanation'), null, 'no Explanation section without explanation');
      assert.equal(await page.$('.question-card h3:has-text("Explanation")'), null, 'no Explanation heading without explanation');
      noExplSeen++;
    }
    if (i === 1) {
      // Jump back to Q1 via navigator (read-only), Q3+ must be locked.
      assert.equal(await page.isDisabled('.nav-cell >> nth=2'), false, 'next unanswered question reachable');
      assert.equal(await page.isDisabled('.nav-cell >> nth=3'), true, 'later unanswered question locked');
      const before = await page.textContent('.question-card .options');
      await page.click('.nav-cell >> nth=0');
      await page.waitForSelector('.question-card h2:has-text("Question 1 of 5 (answered)")');
      const marks = await page.$$eval('.option.correct, .option.incorrect', (x) => x.length);
      await page.keyboard.press('c'); // ignored: answer locked
      assert.equal(await page.$$eval('.option.correct, .option.incorrect', (x) => x.length), marks);
      await page.click('.nav-cell >> nth=1');
      assert.equal(await page.textContent('.question-card .options'), before);
      log('tutor navigator: answered questions reachable, future locked');
    }
    if (i === 2) {
      await shot('tutor-feedback');
      await a11y('quiz-tutor-feedback');
    }
    await page.keyboard.press('Enter');
  }
  await page.waitForSelector('#results-title');
  assert.deepEqual([explSeen, noExplSeen], [1, 4], 'one question with an explanation, four without');
  log('tutor mode: answered all 5, results shown');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal overflow on results');
  const scoreText = await page.textContent('.stat .value');
  assert.match(scoreText, /^\d \/ 5$/);
  const row = await page.textContent('.review-item summary .r-answers');
  assert.match(row, /^You: [A-E] · Correct: [A-E]$/);
  await page.click('.review-item >> nth=0');
  await page.waitForSelector('.review-item[open] .review-body .explanation');
  await shot('results');
  await a11y('results');
  {
    const explItem = page.locator('.review-item', { has: page.locator('.r-snippet', { hasText: EXPL_STEM }) });
    if (!(await explItem.evaluate((d) => d.open))) await explItem.locator('summary').click();
    await explItem.locator('.review-body .q-explanation').waitFor();
    assert.equal(await explItem.locator('.q-explanation h3').textContent(), 'Explanation');
    assert.match(await explItem.locator('.q-explanation img').getAttribute('alt'), /^Explanation image 1 for question \d$/);
    await page.evaluate(() => document.querySelectorAll('.review-item[open]').forEach((d) => d.querySelector('.q-explanation') || (d.open = false)));
    await a11y('results-explanation');
    await explItem.evaluate((d) => (d.open = false));
    const others = page.locator('.review-item', { hasNot: page.locator('.r-snippet', { hasText: EXPL_STEM }) }).first();
    if (!(await others.evaluate((d) => d.open))) await others.locator('summary').click();
    await others.locator('.review-body .option').first().waitFor();
    assert.equal(await others.locator('.q-explanation').count(), 0, 'review: no Explanation section without explanation');
    log('results review shows the Explanation section (and none where absent)');
  }

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export results")')]);
  assert.match(dl.suggestedFilename(), /^example-mixed-step-1-systems-results-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  assert.deepEqual(Object.keys(exported), ['setTitle', 'setVersion', 'mode', 'timestamp', 'score', 'total', 'responses']);
  assert.equal(exported.total, 5);
  assert.equal(exported.mode, 'tutor');
  assert.equal(exported.responses.length, 5);
  assert.deepEqual(Object.keys(exported.responses[0]), ['id', 'chosen', 'correct', 'timeMs', 'flagged', 'confidence', 'tags']);
  log(`export downloads ${dl.suggestedFilename()} (score ${exported.score}/5)`);

  await page.click('button:has-text("Copy summary for Claude")');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(clip, /^qbank-player results: "Example: Mixed Step 1 Systems"/);
  assert.match(clip, /Per-tag performance/);
  log('copy summary for Claude');

  const missed = 5 - exported.score;
  await page.click('button:has-text("Back to library")');
  await page.waitForSelector('#recent-list .set-item');
  log('back to library; recent list populated');

  /* ---------- exam run ---------- */
  await page.click('#bundled-list a.btn:has-text("Open")');
  await page.waitForSelector('#start-title');
  const missedChip = await page.$('.chip-special');
  assert.ok(missedChip, 'missed-last-session chip present');
  assert.match(await missedChip.textContent(), new RegExp(`\\(${missed}\\)`));
  if (missed > 0) {
    await missedChip.click();
    assert.match(await page.textContent('output'), new RegExp(`^${missed} of ${missed}$`));
    await missedChip.click();
  }
  log('"Missed last session" quick filter reflects last results');
  await page.check('input[name=mode][value=exam]');
  await page.check('label:has-text("Timed") input');
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card');
  assert.match(await page.textContent('.timer'), /left$/);
  const opt = (d) => `.question-card button.option[data-display="${d}"]`;
  const struckDisplays = () => page.$$eval('.question-card button.option.struck', (x) => x.map((b) => +b.dataset.display));
  await page.click('.strike-btn[data-display="3"]');
  assert.deepEqual(await struckDisplays(), [3]);
  assert.equal(await page.getAttribute('.strike-btn[data-display="3"]', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('.strike-btn[data-display="3"]', 'aria-label'), 'Strike out option D');
  assert.match(await page.textContent(opt(3)), /\(struck out\)/);
  await page.click(opt(0), { button: 'right' });
  assert.deepEqual(await struckDisplays(), [0, 3], 'right-click strikes');
  assert.equal(await page.$('.option.selected'), null, 'right-click does not select');
  await page.keyboard.press('Shift+B');
  assert.deepEqual(await struckDisplays(), [0, 1, 3], 'Shift+letter strikes');
  await page.keyboard.press('Shift+Digit2');
  assert.deepEqual(await struckDisplays(), [0, 3], 'Shift+number toggles back');
  await page.keyboard.press('Shift+C');
  assert.deepEqual(await struckDisplays(), [0, 2, 3]);
  assert.equal(await page.getAttribute('.flag-btn', 'aria-pressed'), 'false', 'Shift+letter is not a shortcut for anything else');
  log('strike via button, right-click, Shift+letter and Shift+number');
  await page.keyboard.press('2');
  assert.ok(await page.$('.option.selected'));
  assert.equal(await page.$('.feedback'), null, 'no feedback in exam mode');
  assert.equal(await page.$('.q-explanation'), null, 'no explanation in exam mode before results');
  await page.keyboard.press('3'); // change answer (C was struck)
  assert.equal(await page.$$eval('.option.selected', (x) => x.length), 1);
  assert.deepEqual(await struckDisplays(), [0, 3], 'selecting a struck option clears its strike');
  log('selecting a struck option selects it and clears the strike');
  await page.keyboard.press('f');
  assert.equal(await page.getAttribute('.flag-btn', 'aria-pressed'), 'true');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('a');
  await page.click('.nav-cell >> nth=4');
  await page.keyboard.press('c');
  await page.keyboard.press('ArrowLeft');
  // Answered cells carry a dot as well as the fill, so the state isn't color-only (#29).
  const answeredMarks = await page.$$eval('.nav-cell', (cells) =>
    cells.map((c) => c.classList.contains('answered') && getComputedStyle(c, '::after').content.startsWith('"●"'))
  );
  assert.deepEqual(answeredMarks, [true, true, false, false, true], 'answered navigator cells show a non-color marker');
  log('exam navigator: answered cells marked with a dot, not color alone');
  await shot('exam');
  await a11y('quiz-exam');
  // Review screen (#14): Submit… shows the block grid instead of a modal.
  const reviewShown = () => page.waitForSelector('.review-screen:not([hidden])');
  const reviewPos = () => page.textContent('.review-pos');
  await page.click('button:has-text("Submit…")');
  await reviewShown();
  assert.equal(await page.isHidden('.question-card'), true, 'review screen replaces the question');
  assert.equal(await page.textContent('.review-counts'), '3 answered · 2 unanswered · 1 flagged');
  assert.deepEqual(
    await page.$$eval('.review-cell', (c) => c.map((b) => b.getAttribute('aria-label'))),
    ['Question 1, answered, flagged', 'Question 2, answered', 'Question 3, unanswered', 'Question 4, unanswered', 'Question 5, answered']
  );
  assert.match(await page.textContent('.review-cell >> nth=2'), /Unanswered/, 'status is spelled out, not color only');
  assert.match(await page.textContent('.review-cell >> nth=0'), /Flagged/);
  assert.match(await page.textContent('.quiz-bar .timer'), /left$/, 'block timer still shown');
  await a11y('exam-review');
  log('exam: Submit… opens the review screen with counts and a labelled grid');

  await page.click('.review-screen button:has-text("Review unanswered")');
  await page.waitForSelector('.question-card h2:has-text("Question 3 of 5")');
  assert.equal(await reviewPos(), 'Reviewing unanswered: 1 of 2');
  assert.equal(await page.isDisabled('.quiz-footer button:has-text("Previous")'), true, 'no previous before the first in the subset');
  await page.keyboard.press('b');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.question-card h2:has-text("Question 4 of 5")');
  assert.equal(await reviewPos(), 'Reviewing unanswered: 2 of 2', 'answering keeps the subset as it was');
  await page.keyboard.press('f');
  assert.equal(await page.textContent('.quiz-footer .btn-primary'), 'Review screen');
  await page.keyboard.press('ArrowRight');
  assert.match(await page.textContent('.question-card h2'), /Question 4 of 5/, 'arrows stay inside the subset');
  await a11y('quiz-exam-reviewing');
  await page.keyboard.press('Enter');
  await reviewShown();
  assert.equal(await page.textContent('.review-counts'), '4 answered · 1 unanswered · 2 flagged', 'counts update');
  log('review unanswered: Next/Previous stay in the subset, the last Next returns, counts update');

  await page.click('.review-screen button:has-text("Review flagged")');
  await page.waitForSelector('.question-card h2:has-text("Question 1 of 5")');
  assert.equal(await reviewPos(), 'Reviewing flagged: 1 of 2');
  await page.click('.quiz-footer button:has-text("Next")');
  await page.waitForSelector('.question-card h2:has-text("Question 4 of 5")');
  await page.reload();
  await page.waitForSelector('.resume-card');
  await page.click('.resume-card button:has-text("Resume")');
  await page.waitForSelector('.question-card h2:has-text("Question 4 of 5")');
  assert.equal(await reviewPos(), 'Reviewing flagged: 2 of 2', 'the review subset survives a refresh');
  await page.click('button:has-text("Back to review")');
  await reviewShown();
  await page.click('.review-cell >> nth=2');
  await page.waitForSelector('.question-card h2:has-text("Question 3 of 5")');
  assert.equal(await reviewPos(), 'Reviewing all questions: 3 of 5', 'a grid cell jumps to its question');
  await page.click('button:has-text("Submit…")');
  await reviewShown();
  await page.reload();
  await page.waitForSelector('.resume-card');
  await page.click('.resume-card button:has-text("Resume")');
  await reviewShown();
  log('review flagged, refresh keeps the subset and the review screen, grid cell jumps');

  await page.click('.review-screen button:has-text("Submit exam")');
  await page.waitForSelector('dialog.modal[open]');
  assert.match(await page.textContent('dialog.modal'), /answered 4 of 5/);
  assert.match(await page.textContent('dialog.modal'), /You cannot change answers after submitting/);
  await a11y('modal');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.modal', { state: 'detached' });
  await reviewShown();
  log('Esc cancels submit and stays on the review screen');
  await page.click('.review-screen button:has-text("Submit exam")');
  await shot('exam-submit');
  await page.click('dialog.modal button:has-text("Submit")');
  await page.waitForSelector('#results-title');
  assert.match(await page.textContent('#view-results header p'), /Exam mode/);
  await page.click('.review-item >> nth=0');
  await page.waitForSelector('.review-item[open] .review-body .option');
  assert.equal(await page.$$eval('.review-item[open] .option.static.struck', (x) => x.length), 2, 'review shows strikes');
  assert.equal(await page.$('.review-item .strike-btn'), null, 'review strikes are read-only');
  await page.click('.review-filter button:has-text("Flagged")');
  assert.equal(await page.$$eval('.review-list > li:not([hidden])', (x) => x.length), 2);
  log('exam mode: change answer, flag, navigate, review screen, confirm-submit modal, results');

  /* ---------- resume after refresh ---------- */
  await page.click('button:has-text("Retake all")');
  await page.waitForSelector('.question-card');
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('a');
  await page.reload();
  await page.waitForSelector('.resume-card');
  assert.match(await page.textContent('.resume-card'), /1 of 5 answered/);
  await page.click('.resume-card button:has-text("Resume")');
  await page.waitForSelector('.question-card');
  assert.deepEqual(await struckDisplays(), [3], 'strike survives refresh');
  log('progress and strikes survive refresh and resume');
  await page.click('button:has-text("Save & exit")');
  await page.waitForSelector('.resume-card');

  /* ---------- touch long-press strikes without selecting ---------- */
  {
    const t = await browser.newContext({ ...devices['Pixel 7'] });
    const tp = await t.newPage();
    tp.on('pageerror', (e) => problems.push(`pageerror (touch): ${e.message}`));
    await tp.goto(site + '?set=sets/example.json');
    await tp.waitForSelector('#start-title');
    await tp.click('button[type=submit]:has-text("Start")');
    await tp.waitForSelector('.question-card');
    const target = tp.locator('.question-card button.option[data-display="1"]');
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const cdp = await t.newCDPSession(tp);
    const pt = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    await tp.waitForTimeout(800);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tp.waitForTimeout(150);
    assert.deepEqual(await tp.$$eval('.question-card button.option.struck', (x) => x.map((b) => +b.dataset.display)), [1], 'long-press strikes');
    assert.equal(await tp.$('.feedback'), null, 'long-press does not select');
    await tp.tap('.question-card button.option[data-display="1"]');
    await tp.waitForSelector('.question-card .option.pending[data-display="1"]');
    assert.equal(await tp.$('.question-card .option.struck'), null, 'tapping a struck option selects it and clears the strike');
    await t.close();
    log('touch long-press strikes without selecting');
  }

  /* ---------- confidence rating ---------- */
  {
    const conf = (lv) => `.question-card .conf-opt[data-level="${lv}"]`;
    const checked = () => page.$$eval('.question-card .conf-opt[aria-checked="true"]', (x) => x.map((b) => b.dataset.level));
    await page.goto(site + '?set=sets/example.json');
    await page.waitForSelector('#start-title');
    assert.equal(await page.isChecked('input[name=ask-confidence]'), true, 'Ask for confidence defaults on');
    await page.check('input[name=mode][value=tutor]');
    await page.uncheck('input[name=ask-confidence]');
    await page.click('button[type=submit]:has-text("Start")');
    await page.waitForSelector('.question-card');
    assert.equal(await page.$('.confidence, [role=radiogroup]'), null, 'no confidence control when "Ask for confidence" is off');
    await page.keyboard.press('r');
    assert.ok(!(await page.textContent('.kbd-help')).includes('confidence'), 'help omits confidence keys when off');
    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#start-title');
    assert.equal(await page.isChecked('input[name=ask-confidence]'), false, '"Ask for confidence" saved in prefs');
    await page.check('input[name=ask-confidence]');
    await page.click('button[type=submit]:has-text("Start")');
    await page.waitForSelector('.question-card .confidence');
    log('"Ask for confidence" off hides the control; the setting is remembered');

    assert.equal(await page.getAttribute('.question-card .conf-group', 'role'), 'radiogroup');
    assert.equal(await page.$$eval('.question-card .conf-opt[role=radio]', (x) => x.length), 3);
    assert.deepEqual(await checked(), []);
    assert.match(await page.textContent('.kbd-help'), /confidence/);
    await page.click(conf('medium'));
    assert.deepEqual(await checked(), ['medium']);
    await page.waitForSelector('#sr-live:has-text("Confidence: medium")');
    assert.equal(await page.textContent(`${conf('medium')} .conf-mark`), '✓', 'checked state is not color alone');
    await page.click(conf('medium'));
    assert.deepEqual(await checked(), [], 'clicking the active value clears it');
    await page.keyboard.press('r');
    assert.deepEqual(await checked(), ['high'], 'R rates high');
    assert.deepEqual(await page.$$eval('.question-card .conf-opt', (x) => x.map((b) => b.tabIndex)), [-1, -1, 0], 'roving tabindex follows the checked value');
    await page.focus(conf('high'));
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual(await checked(), ['low'], 'arrow keys move the selection');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.level), 'low');
    assert.match(await page.textContent('.question-card h2'), /^Question 1 of 5$/, 'arrows inside the group do not change question');
    await page.keyboard.press('q');
    assert.deepEqual(await checked(), [], 'pressing the active key again clears it');
    await page.keyboard.press('w');
    await page.keyboard.press('q');
    assert.deepEqual(await checked(), ['low']);
    assert.ok(!/confidence|low/i.test(await page.$$eval('.nav-cell', (x) => x.map((b) => b.getAttribute('aria-label') + b.textContent).join(' '))), 'navigator does not show confidence');
    await a11y('quiz-confidence');
    log('confidence: rate by click, Q/W/R and arrow keys; clicking again clears');

    await page.reload();
    await page.click('.resume-card button:has-text("Resume")');
    await page.waitForSelector('.question-card .confidence');
    assert.deepEqual(await checked(), ['low'], 'rating restored after refresh');
    log('confidence rating survives refresh and resume');

    await page.keyboard.press('a');
    await page.click('button.submit-answer');
    await page.waitForSelector('.feedback');
    assert.ok(await page.$('.question-card .confidence.is-locked'), 'read-only after submit');
    assert.equal(await page.getAttribute('.question-card .conf-group', 'aria-readonly'), 'true');
    assert.deepEqual(await checked(), ['low'], 'read-only control shows the chosen value');
    await page.keyboard.press('r');
    await page.click(conf('high'), { force: true }); // aria-disabled: Playwright would otherwise wait
    assert.deepEqual(await checked(), ['low'], 'tutor rating locked after submit');
    await a11y('quiz-confidence-locked');
    await page.click('.quiz-footer button:has-text("Next")');
    await page.waitForSelector('.question-card h2:has-text("Question 2 of 5")');
    await page.keyboard.press('b');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.feedback');
    assert.equal(await page.textContent('.question-card .conf-note'), 'Not rated', 'submitting without a rating is allowed');
    log('tutor: rating locks on submit; unrated submit allowed');

    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#start-title');
    await page.check('input[name=mode][value=exam]');
    await page.click('button[type=submit]:has-text("Start")');
    await page.waitForSelector('.question-card .confidence');
    await page.keyboard.press('1');
    await page.keyboard.press('w');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('.question-card h2:has-text("Question 2 of 5")');
    await page.keyboard.press('ArrowLeft');
    await page.waitForSelector('.question-card h2:has-text("Question 1 of 5")');
    assert.deepEqual(await checked(), ['medium']);
    await page.keyboard.press('r');
    assert.deepEqual(await checked(), ['high'], 'exam: rating changes after answering');
    await a11y('quiz-exam-confidence');
    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#start-title');
    log('exam: rating can change until the exam is submitted');
  }

  /* ---------- confidence in results (#31) ---------- */
  {
    // No shuffling, so set order and option order are known: q1..q5 with answers C, A, D, B, E.
    await page.goto(site + '?set=sets/example.json');
    await page.waitForSelector('#start-title');
    await page.check('input[name=mode][value=tutor]');
    await page.uncheck('label:has-text("Shuffle questions") input');
    await page.uncheck('label:has-text("Shuffle answer options") input');
    assert.equal(await page.isChecked('input[name=ask-confidence]'), true);
    await page.click('button[type=submit]:has-text("Start")');
    // [confidence key, answer key]: q1 high+wrong, q2 high+right, q3 low+right, q4 low+wrong, q5 unrated+wrong
    const plan = [['r', 'a'], ['r', 'a'], ['q', 'd'], ['q', 'a'], [null, 'a']];
    for (let i = 0; i < plan.length; i++) {
      await page.waitForSelector(`.question-card h2:has-text("Question ${i + 1} of 5")`);
      if (plan[i][0]) await page.keyboard.press(plan[i][0]);
      await page.keyboard.press(plan[i][1]);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.feedback');
      await page.keyboard.press('Enter');
    }
    await page.waitForSelector('#results-title');
    const rows = await page.$$eval('.conf-table tbody tr', (trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
    assert.deepEqual(rows, [
      ['Low', '1', '1', '50%'],
      ['Medium', '0', '0', '—'],
      ['High', '1', '1', '50%'],
      ['Unrated', '0', '1', '0%'],
    ]);
    assert.deepEqual(
      await page.$$eval('.conf-callout p', (x) => x.map((p) => p.textContent)),
      ['Wrong but confident: 1 question (likely misconceptions) ', 'Right but unsure: 1 question (review these too) ']
    );
    assert.deepEqual(
      await page.$$eval('.review-item .r-conf', (x) => x.map((b) => b.textContent)),
      ['Confidence: High', 'Confidence: High', 'Confidence: Low', 'Confidence: Low', 'Confidence: Not rated'],
      'each reviewed question shows its confidence as text'
    );
    log('results: confidence table counts, callouts and badges');

    const visible = () => page.$$eval('.review-list > li:not([hidden]) .r-num', (x) => x.map((n) => n.textContent));
    await page.click('.review-filter button:has-text("Wrong but confident")');
    assert.deepEqual(await visible(), ['1.']);
    await page.click('.review-filter button:has-text("Right but unsure")');
    assert.deepEqual(await visible(), ['3.']);
    await page.click('.review-filter button:has-text("All")');
    await page.click('.conf-callout a:has-text("Review wrong-but-confident")');
    assert.deepEqual(await visible(), ['1.'], 'callout link applies the matching filter');
    assert.equal(await page.getAttribute('.review-filter button:has-text("Wrong but confident")', 'aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'review-title');
    await a11y('results-confidence');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal overflow at phone width');
    await page.setViewportSize({ width: 1100, height: 900 });
    log('results: confidence filters and callout links; a11y and phone width');

    assert.equal(await page.isDisabled('button:has-text("Redo right-but-unsure (1)")'), false);
    await page.click('button:has-text("Redo wrong-but-confident (1)")');
    await page.waitForSelector('.question-card h2:has-text("Question 1 of 1")');
    assert.match(await page.textContent('.question-card .stem'), /ischemic cardiomyopathy/, 'redo runs the wrong-but-confident question (q1)');
    log('redo wrong-but-confident runs just those questions');
    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#start-title');
    // Put the shuffle prefs back for the rest of the run.
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('qbp:prefs') || '{}');
      localStorage.setItem('qbp:prefs', JSON.stringify({ ...p, shuffleQuestions: true, shuffleOptions: true }));
    });
  }

  /* ---------- paste: repaired + broken ---------- */
  await page.goto(site);
  const setText = fs.readFileSync(path.join(root, 'sets/example.json'), 'utf8');
  // A title of its own, so this local copy doesn't take over the bundled set's Recent entry (same key otherwise).
  const pasted = setText.replace('"title": "Example: Mixed Step 1 Systems"', '"title": "Pasted example"');
  const sloppy = 'Here you go!\n```json\n' + pasted.replace(/"source": ("[^"]*")\n/, '"source": $1,\n') + '\n```\nEnjoy.';
  await page.fill('#paste-input', sloppy);
  await page.click('#paste-form button[type=submit]');
  await page.waitForSelector('#start-title');
  assert.match(await page.textContent('.notice-warn'), /1 warning/);
  log('paste with fences + trailing comma loads with a warning');
  await page.goto(site);
  await page.fill('#paste-input', '{\n "title": "x",\n "version": 1\n "questions": []\n}');
  await page.click('#paste-form button[type=submit]');
  await page.waitForSelector('#load-errors:not([hidden])');
  assert.match(await page.textContent('#load-errors'), /line 4, column 2/);
  await page.fill('#paste-input', JSON.stringify({ title: 'x', version: 1, questions: [{ id: 'q7', stem: 's', options: [{ text: 'a', explanation: 'a' }, { text: 'b', explanation: 'b' }, { text: 'c', explanation: 'c' }, { text: 'd', explanation: 'd' }], answer: 5 }] }));
  await page.click('#paste-form button[type=submit]');
  await page.waitForSelector('#load-errors li:has-text("q7: answer index 5 out of range (4 options).")');
  await shot('load-error');
  log('invalid JSON / schema errors are shown');

  /* ---------- security: hostile content stays inert ---------- */
  const hostile = {
    title: '<img src=x onerror="window.__pwned=1">',
    version: 1,
    questions: [{ id: 'q1', stem: '<script>window.__pwned=1</script>**ok**', options: [{ text: '<b onmouseover=alert(1)>x</b>', explanation: 'e' }, { text: 'y', explanation: 'e' }], answer: 0 }],
  };
  await page.fill('#paste-input', JSON.stringify(hostile));
  await page.click('#paste-form button[type=submit]');
  await page.waitForSelector('#start-title');
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card strong:has-text("ok")');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.$('.question-card script, .question-card b'), null);
  log('HTML in set content is escaped');

  /* ---------- stem highlighting ---------- */
  const hlSet = {
    title: 'Highlight test',
    version: 1,
    questions: [
      {
        id: 'h1',
        stem: 'The patient has **severe hypokalemia** and weakness.\n\n| Analyte | Value |\n|---|---|\n| Na | 140 |\n| K | 2.1 |',
        options: [
          { text: 'Long option text that the user drags across to select it', explanation: 'e' },
          { text: 'Second', explanation: 'e' },
          { text: 'Third', explanation: 'e' },
          { text: 'Fourth', explanation: 'e' },
        ],
        answer: 1,
      },
    ],
  };
  // Select stem text from the first occurrence of `from` to the end of the first `to` after it.
  const selectStem = (from, to) =>
    page.evaluate(
      ([from, to]) => {
        const stem = document.querySelector('.question-card .stem');
        const walker = document.createTreeWalker(stem, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
        const text = nodes.map((n) => n.data).join('');
        const s = text.indexOf(from);
        const e = text.indexOf(to, s) + to.length;
        const at = (off) => {
          for (const n of nodes) {
            if (off <= n.data.length) return [n, off];
            off -= n.data.length;
          }
        };
        const r = document.createRange();
        r.setStart(...at(s));
        r.setEnd(...at(e));
        const sel = document.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      },
      [from, to]
    );
  const markTexts = () => page.$$eval('.question-card .stem mark.hl', (m) => m.map((x) => x.textContent));
  await page.goto(site);
  await page.fill('#paste-input', JSON.stringify(hlSet));
  await page.click('#paste-form button[type=submit]');
  await page.waitForSelector('#start-title');
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card .stem strong');
  assert.equal(await page.isDisabled('button:has-text("Clear highlights")'), true);

  await selectStem('has', 'hypo');
  await page.waitForSelector('.hl-float:not([hidden])');
  await page.click('.hl-float');
  assert.deepEqual(await markTexts(), ['has ', 'severe hypo']);
  assert.equal(await page.$eval('.stem strong', (s) => s.textContent), 'severe hypokalemia', 'bold span intact');
  assert.ok(await page.$('.stem strong > mark.hl'), 'mark nested inside the bold span, not across it');
  assert.equal(await page.isVisible('.hl-float'), false);
  await selectStem('Na', '140');
  await page.click('.hl-float');
  assert.equal(await page.$$eval('.stem td', (x) => x.length), 4, 'table structure intact');
  assert.equal(await page.$$eval('.stem td > mark.hl', (x) => x.length), 2, 'one mark per table cell');
  assert.equal(await page.$('.option.selected, .feedback'), null, 'highlighting does not answer');
  log('highlight across a bold span and table cells');

  await page.reload(); // a pasted set reloads to the Library; resume it from Recent
  await page.click('#recent-list .set-item:has-text("Highlight test") button:has-text("Resume")');
  await page.waitForSelector('.question-card .stem mark.hl');
  assert.deepEqual(await markTexts(), ['has ', 'severe hypo', 'Na', '140']);
  log('highlights survive a refresh');

  await page.click('.stem mark.hl >> text=severe hypo');
  assert.deepEqual(await markTexts(), ['Na', '140']);
  log('clicking a highlight removes it');
  await selectStem('weak', 'ness');
  await page.click('.hl-float');
  assert.equal((await markTexts()).length, 3);
  await page.click('button:has-text("Clear highlights")');
  assert.deepEqual(await markTexts(), []);
  assert.equal(await page.isDisabled('button:has-text("Clear highlights")'), true);
  log('Clear highlights removes all');

  const optText = await page.$('.option >> nth=0 >> .opt-text');
  const box = await optText.boundingBox();
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => document.getSelection().toString())).length > 3, 'option text got selected');
  assert.equal(await page.$('.option.selected, .option.correct, .option.incorrect, .feedback'), null, 'selecting option text does not pick it');
  assert.equal(await page.isVisible('.hl-float'), false, 'no highlight button for option text');
  await page.click('.option >> nth=1');
  await page.waitForSelector('.option.selected'); // the start screen remembered exam mode

  log('selecting option text does not select the option; a click still does');

  /* ---------- create page ---------- */
  await page.goto(site + 'create.html');
  await page.fill('#opt-n', '12');
  await page.fill('#opt-topic', 'renal acid-base');
  await page.check('input[name=difficulty][value=hard]');
  assert.match(await page.inputValue('#prompt-preview'), /^Generate 12 USMLE Step 1-style .* on renal acid-base/);
  await page.click('#copy-prompt');
  await page.waitForSelector('#copy-prompt:has-text("Copied")');
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(prompt.includes('Schema:\n{') && prompt.includes('"discriminator"'));
  const [sdl] = await Promise.all([page.waitForEvent('download'), page.click('#download-schema')]);
  assert.equal(sdl.suggestedFilename(), 'schema.json');
  await page.click('#copy-example');
  JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  log('create page: prompt fills, copies, schema downloads, example copies');
  await shot('create');
  await a11y('create');

  /* ---------- manual builder (#53) ---------- */
  {
    const example = JSON.parse(fs.readFileSync(path.join(root, 'sets', 'example.json'), 'utf8'));
    const opt = (j) => page.locator('#builder-editor .builder-option').nth(j);
    const download = async () => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#builder-download')]);
      return { name: d.suggestedFilename(), set: JSON.parse(fs.readFileSync(await d.path(), 'utf8')) };
    };

    await page.click('#tab-manual');
    await page.waitForSelector('#builder-editor h2:has-text("Question 1 of 1")');
    assert.match(page.url(), /create\.html#manual$/);
    await page.waitForSelector('#builder-errors');
    await a11y('builder');
    await page.fill('.builder-set input[type=text]', 'Smoke built set');
    await page.fill('#builder-stem', 'Which ion is **mostly** intracellular?');
    await page.waitForSelector('#builder-stem-preview strong:has-text("mostly")');
    await page.click('button[aria-label="Remove option E"]');
    await page.click('button[aria-label="Remove option D"]');
    assert.equal(await page.locator('#builder-editor .builder-option').count(), 3);
    const ions = [
      ['Potassium', 'The main intracellular cation.'],
      ['Sodium', 'Mainly extracellular.'],
      ['Chloride', 'Mainly extracellular.'],
    ];
    for (const [j, [t, x]] of ions.entries()) {
      await opt(j).locator('input[type=text]').fill(t);
      await opt(j).locator('textarea').fill(x);
    }
    await page.waitForFunction(() => document.querySelectorAll('#builder-errors li').length === 1);
    assert.equal(await page.textContent('#builder-errors li'), 'q1: choose the correct answer.');
    await opt(0).locator('input[type=radio]').check();
    await page.waitForSelector('#builder-ok');
    await page.click('button[aria-label="Move option A down"]');
    assert.equal(await opt(1).locator('input[type=text]').inputValue(), 'Potassium');
    assert.equal(await opt(1).getAttribute('class'), 'builder-option is-correct', 'the correct answer moves with its option');
    await page.fill('#builder-tags', 'Renal, Physiology');
    log('manual builder: a question typed in by hand clears its errors once the correct answer is marked');

    await page.click('#builder-add');
    await page.waitForSelector('#builder-editor h2:has-text("Question 2 of 2")');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'builder-stem');
    assert.equal(await page.inputValue('#builder-id'), 'q2');
    await page.waitForSelector('#builder-qlist .has-problems');
    await page.click('#builder-download');
    await page.waitForSelector('#toast:has-text("Fix the")');
    await page.click('#builder-delete');
    await page.waitForFunction(() => document.querySelectorAll('#builder-qlist li').length === 1);
    assert.equal(await page.$('dialog[open]'), null, 'a blank question is deleted without asking');
    await page.click('#builder-editor button:has-text("Duplicate")');
    await page.waitForSelector('#builder-editor h2:has-text("Question 2 of 2")');
    await page.fill('#builder-stem', 'Which ion is mostly extracellular?');
    await opt(0).locator('input[type=radio]').check();
    await page.waitForSelector('#builder-ok:has-text("2 questions")');
    const built = await download();
    assert.equal(built.name, 'smoke-built-set.json');
    assert.deepEqual(
      built.set.questions.map((q) => [q.id, q.answer, q.options[q.answer].text]),
      [
        ['q1', 1, 'Potassium'],
        ['q2', 0, 'Sodium'],
      ]
    );
    assert.deepEqual(built.set.questions[0].tags, ['renal', 'physiology']);
    assert.equal(built.set.questions[0].stem, 'Which ion is **mostly** intracellular?');
    log('manual builder: blocks download while there are errors; a duplicated, edited second question downloads as a valid 2-question set');

    await page.reload();
    await page.waitForSelector('#builder-editor');
    assert.equal(await page.inputValue('.builder-set input[type=text]'), 'Smoke built set', 'the draft survives a reload');
    assert.equal(await page.locator('#builder-qlist li').count(), 2);
    await page.setViewportSize({ width: 375, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'builder fits a 375px screen');
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.click('#builder-play');
    await page.waitForSelector('#start-title:has-text("Smoke built set")');
    assert.doesNotMatch(page.url(), /open=/);
    await page.click('button[type=submit]:has-text("Start")');
    await page.waitForSelector('.question-card');
    assert.match(await page.textContent('.question-card h2'), /Question 1 of 2/);
    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#edit-set-btn');
    await page.click('#edit-set-btn');
    await page.waitForSelector('#builder-editor');
    assert.match(page.url(), /create\.html#manual$/, 'the edit key is dropped from the address');
    assert.equal(await page.$('dialog[open]'), null, 'the same set as the draft opens without asking');
    assert.equal(await page.inputValue('.builder-set input[type=text]'), 'Smoke built set');
    log('manual builder: draft survives a reload; Play now opens it in the player; Edit in builder brings it back');

    await page.click('#builder-open');
    await page.waitForSelector('dialog.builder-open-dialog[open] .notice-warn');
    await a11y('builder-open');
    await page.click(`dialog.builder-open-dialog .builder-open-item:has-text(${JSON.stringify(example.title)})`);
    await page.waitForSelector('dialog.builder-open-dialog', { state: 'detached' });
    await page.waitForFunction(() => document.querySelectorAll('#builder-qlist li').length === 5);
    await page.waitForSelector('#builder-ok');
    await page.click('#builder-qlist li >> nth=1 >> button');
    await page.waitForSelector('#builder-editor h2:has-text("Question 2 of 5")');
    await page.fill('#builder-stem', 'An edited stem.');
    await page.waitForTimeout(400);
    const edited = await download();
    const expected = structuredClone(example);
    expected.questions[1].stem = 'An edited stem.';
    assert.deepEqual(edited.set, expected, 'only the edited stem changed');
    await page.click('#builder-delete');
    await page.waitForSelector('dialog[open] h2:has-text("Delete question 2?")');
    await page.click('dialog[open] button:has-text("Cancel")');
    await page.click('#builder-new');
    await page.click('dialog[open] button:has-text("Start new set")');
    await page.waitForFunction(() => document.querySelectorAll('#builder-qlist li').length === 1);
    assert.equal(await page.inputValue('.builder-set input[type=text]'), '');
    log('manual builder: Open set… loads the example, an edit downloads with nothing else changed; Delete asks; New set clears');
  }

  /* ---------- set folders (#55) ---------- */
  {
    await page.goto(site);
    await page.waitForSelector('#bundled-list a.set-title');
    assert.match(await page.textContent('#folder-premade summary'), new RegExp(`Premade sets\\s*${setsLabel(BUNDLED)}`));
    assert.equal(await page.locator('#bundled-list .set-item').count(), BUNDLED, 'every bundled set is in Premade sets');
    await page.locator('#bundled-list .set-item:has-text("Example: Mixed")').waitFor();
    assert.equal(await page.locator('#folder-premade button:has-text("Rename")').count(), 0, 'Premade sets has no Rename or Delete');
    await page.click('#new-folder-btn');
    await page.waitForSelector('dialog.folder-dialog[open]');
    await page.click('dialog.folder-dialog button:has-text("Make folder")');
    await page.waitForSelector('dialog.folder-dialog .field-error:has-text("Enter a folder name.")');
    await a11y('folder-new');
    await page.fill('dialog.folder-dialog input[type=text]', 'Smoke folder');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog.folder-dialog', { state: 'detached' });
    const folder = page.locator('details.folder:has(.folder-name:text-is("Smoke folder"))');
    await folder.locator('.empty').waitFor();
    assert.match(await folder.locator('summary').textContent(), /0 sets/);
    log('folders: Premade sets lists the example; New folder… checks the name and makes an empty folder');

    const builtRecent = '#recent-list .set-item:has-text("Smoke built set")';
    await page.click(`${builtRecent} .move-btn`);
    await page.waitForSelector('dialog.folder-dialog[open] fieldset');
    await a11y('folder-move');
    await page.check('dialog.folder-dialog label:has-text("Smoke folder") input');
    await page.click('dialog.folder-dialog .modal-actions button:has-text("Move")');
    await page.waitForSelector('dialog.folder-dialog', { state: 'detached' });
    await folder.locator('.set-item:has-text("Smoke built set")').waitFor();
    assert.match(await page.textContent(`${builtRecent} .set-meta`), /in Smoke folder/);
    assert.equal(await page.locator('#recent-list .set-item:has-text("Example: Mixed")').count(), 1, 'the bundled example is in Recent');
    assert.equal(await page.locator('#recent-list .set-item:has-text("Example: Mixed") .move-btn').count(), 0, 'premade sets stay in Premade sets');
    await a11y('library-folders');
    await folder.locator('summary').click();
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('qbp:prefs') || '{}').collapsedFolders || []).length > 0);
    await page.reload();
    await page.waitForSelector('#bundled-list a.set-title');
    assert.equal(await folder.evaluate((d) => d.open), false, 'collapsed state remembered');
    await folder.locator('summary').click();
    await folder.locator('button:has-text("Open")').click();
    await page.waitForSelector('#start-title:has-text("Smoke built set")');
    assert.equal(await page.textContent('#folder-place'), 'In Smoke folder');
    log('folders: Move… files a recent set, which shows in its folder after a reload; the Start screen says which folder');

    await page.goto(site);
    await folder.locator('button:has-text("Rename…")').click();
    await page.fill('dialog.folder-dialog input[type=text]', 'Smoke renamed');
    await page.click('dialog.folder-dialog button:has-text("Rename")');
    const renamed = page.locator('details.folder:has(.folder-name:text-is("Smoke renamed"))');
    await renamed.locator('button:has-text("Delete…")').click();
    await page.waitForSelector('dialog[open] h2:has-text("Delete \\"Smoke renamed\\"?")');
    await a11y('folder-delete');
    await page.click('dialog[open] button:has-text("Delete folder")');
    await page.waitForSelector('dialog[open]', { state: 'detached' });
    await renamed.waitFor({ state: 'detached', timeout: 5000 });
    assert.doesNotMatch(await page.textContent(`${builtRecent} .set-meta`), /in Smoke/, 'the set is kept, unfiled');
    log('folders: Rename… renames; Delete… asks first and keeps the set in Recent');
  }

  /* ---------- explanation renderer edge cases (sets that skipped validation) ---------- */
  {
    const r = await page.evaluate(async () => {
      const { renderExplanation } = await import('./js/render.js');
      const none = [
        renderExplanation({}, 1),
        renderExplanation({ explanation: '   ' }, 1),
        renderExplanation({ explanation: '', explanationImages: [] }, 1),
        renderExplanation({ explanation: ' ', explanationImages: ['javascript:alert(1)', 'vbscript:x', 42] }, 1),
      ].map((x) => x === null);
      const pix = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      const onlyImg = renderExplanation({ explanationImages: ['javascript:alert(1)', pix] }, 7);
      const broken = renderExplanation({ explanation: 'x', explanationImages: ['data:image/png;base64,AAAA'] }, 3);
      document.body.prepend(broken);
      await new Promise((res) => setTimeout(res, 300));
      const out = {
        none,
        onlyImgHeading: onlyImg.querySelector('h3')?.textContent,
        onlyImgProse: !!onlyImg.querySelector('.prose'),
        onlyImgAlts: [...onlyImg.querySelectorAll('img')].map((i) => i.alt),
        brokenNote: broken.querySelector('.expl-image-failed')?.textContent,
        brokenImgs: broken.querySelectorAll('img').length,
      };
      broken.remove();
      return out;
    });
    assert.deepEqual(r.none, [true, true, true, true], 'missing/blank explanation and no safe images renders nothing');
    assert.equal(r.onlyImgHeading, 'Explanation', 'images without text still get the heading');
    assert.equal(r.onlyImgProse, false);
    assert.deepEqual(r.onlyImgAlts, ['Explanation image 1 for question 7'], 'unsafe URL skipped silently');
    assert.equal(r.brokenNote, 'Image failed to load');
    assert.equal(r.brokenImgs, 0, 'broken image replaced by the note');
    log('explanation: blank renders nothing, unsafe URLs skipped, broken image shows a note');
  }

  /* ---------- dark mode + mobile ---------- */
  await page.click('#theme-toggle');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  await page.reload();
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  log('theme toggle persists');

  /* ---------- text size (#34) ---------- */
  {
    const size = (p = page) =>
      p.evaluate(() => ({ attr: document.documentElement.getAttribute('data-text-size'), px: parseFloat(getComputedStyle(document.documentElement).fontSize) }));
    const before = await size();
    assert.equal(before.attr, '100');
    assert.equal(await page.getAttribute('#text-size', 'aria-label'), 'Text size 100%');
    for (let i = 0; i < 3; i++) await page.click('#text-larger');
    await page.click('#text-larger', { force: true }); // one more than needed (aria-disabled now): stays at 140
    assert.equal(await page.getAttribute('#text-size', 'aria-label'), 'Text size 140%');
    assert.equal(await page.getAttribute('#text-larger', 'aria-disabled'), 'true');
    await page.waitForSelector('#text-size-status:has-text("Text size 140%")');
    await page.reload();
    const after = await size();
    assert.equal(after.attr, '140', 'size kept after reload');
    assert.ok(Math.abs(after.px - before.px * 1.4) < 0.5, `root font-size scaled: ${before.px}px -> ${after.px}px`);
    await a11y('text-size-140');
    log('text size steps up to 140% and is kept after a reload');

    // Phone width at 140%: no horizontal scroll, and the axe scan still passes.
    const m = await browser.newContext({ viewport: { width: 375, height: 800 } });
    await m.addInitScript(() => {
      if (!localStorage.getItem('qbp:prefs')) localStorage.setItem('qbp:prefs', JSON.stringify({ textSize: 140 }));
    });
    const mp = await m.newPage();
    mp.on('pageerror', (e) => problems.push(`pageerror (375px, 140%): ${e.message}`));
    const noHScroll = async (what) => {
      assert.equal(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `no horizontal scroll at 375px, 140%: ${what}`);
      await a11y(`${what}-375px-140`, mp);
    };
    await mp.goto(site);
    await mp.waitForSelector('#bundled-list a.set-title');
    assert.equal((await size(mp)).attr, '140');
    await noHScroll('library');
    await mp.goto(site + '?set=sets/example.json');
    await mp.waitForSelector('#start-title');
    await noHScroll('start');
    await mp.click('button[type=submit]:has-text("Start")');
    await mp.waitForSelector('.question-card');
    await mp.keyboard.press('a');
    await mp.keyboard.press('Enter');
    await mp.waitForSelector('.feedback');
    await noHScroll('quiz-tutor-feedback');
    await mp.click('.labs-btn');
    await mp.waitForSelector('.labs-drawer:not([hidden])');
    await noHScroll('labs-sheet');
    await mp.keyboard.press('Escape');
    await mp.waitForSelector('.labs-drawer', { state: 'hidden' });
    await mp.click('.calc-btn');
    await mp.waitForSelector('.calc-drawer:not([hidden])');
    await noHScroll('calc-sheet');
    assert.equal(await mp.$eval('.calc-key[data-key="="]', (b) => b.getBoundingClientRect().bottom <= window.innerHeight), true, 'the whole keypad fits on screen');
    await mp.keyboard.press('Escape');
    await mp.waitForSelector('.calc-drawer', { state: 'hidden' });
    await mp.goto(site + 'create.html');
    await mp.waitForSelector('#text-larger');
    assert.equal((await size(mp)).attr, '140', 'create page uses the saved size');
    await noHScroll('create');
    await m.close();
    log('at 375px and 140%: no horizontal scroll and no serious a11y issues (library, start, quiz, lab values, calculator, create)');

    for (let i = 0; i < 3; i++) await page.click('#text-smaller');
    assert.equal((await size()).attr, '100');
    assert.equal(await page.getAttribute('#text-larger', 'aria-disabled'), 'false');
  }
  if (SHOTS) {
    const m = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'dark' });
    const mp = await m.newPage();
    await mp.goto(site + '?set=sets/example.json');
    await mp.waitForSelector('#start-title');
    await mp.click('button[type=submit]:has-text("Start")');
    await mp.waitForSelector('.question-card');
    await mp.keyboard.press('a');
    await mp.keyboard.press('Enter');
    await mp.waitForSelector('.feedback');
    await shot('mobile-dark', mp);
    await m.close();
  }

  /* ---------- backup round-trip (storage.js exportAll/importAll) ---------- */
  const bk = await page.evaluate(async () => {
    const st = await import('./js/storage.js');
    const before = await st.exportAll();
    const replaced = await st.importAll(before, { mode: 'replace' });
    const after = await st.exportAll();
    const incoming = {
      ...before,
      localStorage: { ...before.localStorage, 'qbp:smoke-extra': { n: 1 } },
      sets: [...before.sets, { key: 'smoke-set', text: '{"title":"S","version":1,"questions":[]}' }],
    };
    const merged = await st.importAll(incoming, { mode: 'merge' });
    const final = await st.exportAll();
    const bad = await st.importAll({ app: 'nope' }, { mode: 'replace' });
    const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
    return {
      app: before.app,
      keys: Object.keys(before.localStorage),
      sets: before.sets.length,
      replacedOk: replaced.ok,
      roundTrip: same(before.localStorage, after.localStorage) && JSON.stringify(before.sets.sort((a, b) => (a.key < b.key ? -1 : 1))) === JSON.stringify(after.sets.sort((a, b) => (a.key < b.key ? -1 : 1))),
      merged,
      extra: final.localStorage['qbp:smoke-extra'],
      finalSets: final.sets.length,
      badOk: bad.ok,
      badErrors: bad.errors.length,
    };
  });
  assert.equal(bk.app, 'qbank-player');
  assert.ok(bk.keys.includes('qbp:theme') && bk.keys.includes('qbp:recents') && !bk.keys.includes('qbp:__test'), 'backup has theme + recents: ' + bk.keys.join(', '));
  assert.ok(bk.sets >= 1, 'backup includes saved set copies');
  assert.equal(bk.replacedOk, true);
  assert.equal(bk.roundTrip, true, 'export → replace → export is identical');
  assert.equal(bk.merged.ok, true, bk.merged.errors.join('; '));
  assert.deepEqual(bk.merged.restored, { keys: ['qbp:smoke-extra'], sets: ['smoke-set'] });
  assert.deepEqual(bk.extra, { n: 1 });
  assert.equal(bk.finalSets, bk.sets + 1);
  assert.equal(bk.badOk, false);
  assert.ok(bk.badErrors > 0);
  log('backup: exportAll → importAll replace round-trips; merge adds missing; invalid backup rejected');

  /* ---------- Library UI: back up, clear site data, restore, resume (#28) ---------- */
  const clearSiteData = () =>
    page.evaluate(() => {
      localStorage.clear();
      indexedDB.deleteDatabase('qbank-player'); // completes once this page's connection closes on reload
    });
  await clearSiteData();
  await page.goto(site + '?set=sets/example.json');
  await page.waitForSelector('#start-title');
  await page.check('input[name=mode][value=exam]');
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card');
  await page.keyboard.press('a');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.question-card h2:has-text("Question 3 of 5")');
  await page.click('#theme-toggle'); // a non-default pref to round-trip
  const themeBefore = await page.getAttribute('html', 'data-theme');
  await page.goto(site);
  await page.waitForSelector('#recent-list .set-item button:has-text("Resume")');
  const [bdl] = await Promise.all([page.waitForEvent('download'), page.click('#backup-btn')]);
  assert.match(bdl.suggestedFilename(), /^qbank-player-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const backupPath = await bdl.path();
  const backupJson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert.equal(backupJson.app, 'qbank-player');
  assert.equal(backupJson.sets.length, 1);
  assert.equal(Object.keys(backupJson.localStorage).filter((k) => k.startsWith('qbp:progress:')).length, 1);
  await page.waitForSelector('#toast.show:has-text("Backup downloaded: 1 set, 1 saved session.")');
  log(`Back up downloads ${bdl.suggestedFilename()} and reports 1 set, 1 saved session`);

  await clearSiteData();
  await page.reload();
  await page.waitForSelector('#bundled-list a.set-title');
  assert.equal(await page.isHidden('#recent-section'), true, 'site data cleared');
  await page.setInputFiles('#restore-input', backupPath);
  await page.waitForSelector('dialog.modal[open]');
  const dlgText = await page.textContent('dialog.modal');
  assert.match(dlgText, /Restore backup\?/);
  assert.match(dlgText, /Question sets\s*1/);
  assert.match(dlgText, /Saved sessions\s*1/);
  assert.match(dlgText, /Replace deletes all current progress/);
  assert.deepEqual(await page.$$eval('dialog.modal .modal-actions button', (b) => b.map((x) => x.textContent)), ['Cancel', 'Replace current data', 'Merge with current data']);
  await a11y('restore-dialog');
  await page.click('dialog.modal button:has-text("Replace current data")');
  await page.waitForSelector('dialog.modal', { state: 'detached' });
  await page.waitForSelector('#toast.show:has-text("Replaced data: restored 1 set, 1 saved session")');
  assert.equal(await page.getAttribute('html', 'data-theme'), themeBefore, 'restored theme applied');
  await page.click('#recent-list .set-item button:has-text("Resume")');
  await page.waitForSelector('.question-card h2:has-text("Question 3 of 5")');
  assert.match(await page.textContent('.navigator summary'), /2\/5 answered/);
  log('clear site data → Restore… (replace) → Resume continues at question 3 of 5');

  await page.click('button:has-text("Save & exit")');
  await page.waitForSelector('.resume-card');
  await page.goto(site);
  await page.waitForSelector('#recent-list .set-item');
  await page.setInputFiles('#file-input', backupPath); // the regular "Choose file…" detects a backup too
  await page.waitForSelector('dialog.modal[open]:has-text("Restore backup?")');
  await page.click('dialog.modal button:has-text("Merge with current data")');
  await page.waitForSelector('#toast.show:has-text("Merged: restored 0 sets, 0 saved sessions")');
  assert.match(await page.textContent('#toast'), /skipped \(kept your current copy\)/);
  assert.equal(await page.isHidden('#load-errors'), true);
  log('a backup chosen with "Choose file…" opens the restore dialog; merge reports skipped items');

  await page.setInputFiles('#restore-input', { name: 'future.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...backupJson, backupVersion: 2 })) });
  await page.waitForSelector('#load-errors:not([hidden]) li:has-text("backupVersion: unsupported version 2 (expected 1).")');
  assert.match(await page.textContent('#load-errors h2'), /Couldn't restore "future.json"/);
  assert.equal(await page.$('dialog.modal'), null, 'no dialog for an invalid backup');
  await page.setInputFiles('#restore-input', path.join(root, 'sets/example.json'));
  await page.waitForSelector('#load-errors li:has-text("app: missing")');
  await page.setInputFiles('#restore-input', { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"app": "qbank-player",') });
  await page.waitForSelector('#load-errors:has-text("Couldn\'t restore \\"broken.json\\"")');
  log('invalid backup, a question set, and broken JSON in Restore… show validation messages');

  /* ---------- merge sets (#27) ---------- */
  await page.goto(site);
  await page.waitForSelector('#bundled-list a.set-title');
  await page.click('#merge-btn');
  await page.waitForSelector('dialog.merge-dialog[open] .merge-source');
  const mergeSources = page.locator('dialog.merge-dialog .merge-source');
  assert.equal(await mergeSources.count(), BUNDLED, 'the bundled sets (the example\'s recent entry is the same set and is not listed twice)');
  assert.match(await mergeSources.nth(0).textContent(), /Example: Mixed Step 1 Systems\s*5 questions · bundled/);
  await page.click('dialog.merge-dialog button:has-text("Preview")');
  await page.waitForSelector('dialog.merge-dialog .merge-error:not([hidden]):has-text("Tick at least two sets")');
  await mergeSources.nth(0).locator('input').check();
  await page.setInputFiles('dialog.merge-dialog input[type=file]', path.join(root, 'sets/example.json'));
  await page.waitForFunction((n) => document.querySelectorAll('dialog.merge-dialog .merge-source').length === n, BUNDLED + 1);
  assert.match(await mergeSources.nth(BUNDLED).textContent(), /5 questions · file/);
  assert.equal(await mergeSources.nth(BUNDLED).locator('input').isChecked(), true, 'an added file is ticked');
  const mergeTitle = 'Merged: Example: Mixed Step 1 Systems + Example: Mixed Step 1 Systems';
  assert.equal(await page.inputValue('dialog.merge-dialog input[type=text]'), mergeTitle);
  assert.equal(await page.isChecked('dialog.merge-dialog .check-row input[type=checkbox]'), true, 'Remove near-duplicates is on by default');
  await a11y('merge-pick');
  log('Merge sets…: picker lists the bundled set, needs two sets, adds a file, defaults the title and dedupe');

  await page.click('dialog.merge-dialog button:has-text("Preview")');
  await page.waitForSelector('dialog.merge-dialog[open] .merge-pairs');
  assert.equal(await page.textContent('dialog.merge-dialog .merge-count'), '5 questions from 2 sets, 5 near-duplicates dropped.');
  assert.match(await page.textContent('dialog.merge-dialog .merge-renamed summary'), /^10 ids renamed/);
  const pairs = page.locator('dialog.merge-dialog .merge-pair');
  assert.equal(await pairs.count(), 5, 'every question of the copy is reported as a duplicate');
  assert.equal(await page.locator('dialog.merge-dialog .merge-pair input:checked').count(), 5);
  assert.match(await pairs.nth(0).textContent(), /ischemic cardiomyopathy.*ischemic cardiomyopathy/s, 'both stems are shown');
  await a11y('merge-preview');
  await pairs.nth(0).locator('input').uncheck();
  await page.waitForSelector('dialog.merge-dialog .merge-count:has-text("6 questions from 2 sets, 4 near-duplicates dropped.")');
  assert.equal(await pairs.count(), 5, 'a kept pair stays listed');
  assert.match(await pairs.nth(0).getAttribute('class'), /is-kept/);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.merge-pair') !== null), true, 'focus stays on the pair checkbox');
  log('preview: 5 of 5 reported as duplicates; unticking one pair keeps both (6 questions)');

  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal page scroll at 375px');
  assert.equal(
    await page.evaluate(() => {
      const d = document.querySelector('dialog.merge-dialog');
      return d.getBoundingClientRect().right <= window.innerWidth && d.scrollWidth <= d.clientWidth;
    }),
    true,
    'merge preview fits a 375px screen'
  );
  await page.setViewportSize({ width: 1100, height: 900 });

  const [mdl] = await Promise.all([page.waitForEvent('download'), page.click('dialog.merge-dialog button:has-text("Download JSON")')]);
  assert.match(mdl.suggestedFilename(), /^merged-example-mixed-step-1-systems.*\.json$/);
  const mergedJson = JSON.parse(fs.readFileSync(await mdl.path(), 'utf8'));
  assert.equal(mergedJson.title, mergeTitle);
  assert.equal(mergedJson.questions.length, 6);
  assert.equal(new Set(mergedJson.questions.map((q) => q.id)).size, 6, 'merged ids are unique');
  assert.equal(await page.isVisible('dialog.merge-dialog[open]'), true, 'the dialog stays open after a download');
  log('Download JSON saves the 6-question merged set and keeps the dialog open');

  await page.click('dialog.merge-dialog button:has-text("Play now")');
  await page.waitForSelector('#start-title');
  assert.equal(await page.textContent('#start-title'), mergeTitle);
  assert.match(await page.textContent('#view-start'), /6 questions/);
  await page.click('button[type=submit]:has-text("Start")');
  await page.waitForSelector('.question-card');
  await page.click('button:has-text("Save & exit")');
  await page.waitForSelector('#view-start:not([hidden])');
  await page.goto(site);
  await page.waitForSelector(`#recent-list .set-title:has-text("${mergeTitle}")`);
  log('Play now opens the merged set, which starts and is added to recents');

  /* ---------- duplicate warnings on load (#33) ---------- */
  {
    const ex = JSON.parse(fs.readFileSync(path.join(root, 'sets/example.json'), 'utf8'));
    const dupSet = { ...ex, title: 'Dup check', questions: [...ex.questions, { ...ex.questions[0], id: 'q6' }] };
    await page.goto(site);
    await page.fill('#paste-input', JSON.stringify(dupSet));
    await page.click('#paste-form button[type=submit]');
    await page.waitForSelector('#start-title');
    assert.equal(await page.textContent('.load-warnings summary'), 'Loaded with 1 warning, including 1 possible duplicate pair');
    await page.click('.load-warnings summary');
    assert.equal(await page.textContent('.load-warnings li'), 'Possible duplicates: q1 and q6 (100% similar).');
    await a11y('start-duplicates');
    log('a set with a repeated question loads with a "Possible duplicates" warning');

    await page.click('#dedupe-btn');
    await page.waitForSelector('dialog.dedupe-dialog[open] .merge-pair');
    assert.equal(await page.textContent('dialog.dedupe-dialog .merge-count'), '5 questions left, 1 duplicate removed.');
    assert.match(await page.textContent('dialog.dedupe-dialog .merge-pair label'), /^Drop q6 \(100% similar to q1\)$/);
    await a11y('dedupe');
    await page.setViewportSize({ width: 375, height: 800 });
    assert.equal(
      await page.evaluate(() => {
        const d = document.querySelector('dialog.dedupe-dialog');
        return document.documentElement.scrollWidth <= window.innerWidth && d.getBoundingClientRect().right <= window.innerWidth && d.scrollWidth <= d.clientWidth;
      }),
      true,
      'remove-duplicates dialog fits a 375px screen'
    );
    await page.setViewportSize({ width: 1100, height: 900 });
    const [ddl] = await Promise.all([page.waitForEvent('download'), page.click('dialog.dedupe-dialog button:has-text("Download JSON")')]);
    assert.equal(ddl.suggestedFilename(), 'dup-check-duplicates-removed.json');
    assert.equal(JSON.parse(fs.readFileSync(await ddl.path(), 'utf8')).questions.length, 5);
    await page.click('dialog.dedupe-dialog button:has-text("Play now")');
    await page.waitForSelector('#start-title:has-text("Dup check (duplicates removed)")');
    assert.match(await page.textContent('#view-start .start-head'), /5 questions/);
    assert.equal(await page.$('.load-warnings'), null, 'the cleaned copy has no duplicate warning');
    await page.click('button[type=submit]:has-text("Start")');
    await page.waitForSelector('.question-card');
    assert.match(await page.textContent('.question-card h2'), /Question 1 of 5/);
    await page.click('button:has-text("Save & exit")');
    await page.waitForSelector('#view-start:not([hidden])');
    log('Remove duplicates… previews the pair, downloads and plays a cleaned copy with one fewer question');
  }

  /* ---------- split set (#33) ---------- */
  await page.goto(site + '?set=sets/example.json');
  await page.waitForSelector('#split-btn');
  await page.click('#split-btn');
  await page.waitForSelector('dialog.split-dialog[open] .split-part');
  assert.equal(await page.textContent('dialog.split-dialog .split-count'), '1 set: the whole set, as one file.');
  assert.equal(await page.inputValue('dialog.split-dialog input[type=number]'), '5', 'default chunk size 20, capped at the set size');
  await page.fill('dialog.split-dialog input[type=number]', '2');
  await page.waitForSelector('dialog.split-dialog .split-count:has-text("3 sets.")');
  const splitParts = page.locator('dialog.split-dialog .split-part');
  assert.deepEqual(
    await splitParts.locator('.split-part-meta').allTextContents(),
    ['2 questions · example-mixed-step-1-systems-1.json', '2 questions · example-mixed-step-1-systems-2.json', '1 question · example-mixed-step-1-systems-3.json']
  );
  assert.match(await splitParts.nth(0).locator('.split-part-title').textContent(), /\(1 of 3\)$/);
  assert.equal(await page.textContent('dialog.split-dialog .modal-actions .btn-primary'), 'Download 3 files');
  await a11y('split');
  log('Split set…: chunks of 2 preview 3 sets (2, 2 and 1 questions)');

  await page.check('dialog.split-dialog input[value=tag]');
  await page.waitForSelector('dialog.split-dialog .split-count:has-text("14 sets.")');
  assert.equal(await page.isHidden('dialog.split-dialog .split-size'), true, 'chunk size is hidden when splitting by tag');
  await page.check('dialog.split-dialog input[value=count]');
  await page.fill('dialog.split-dialog input[type=number]', '0');
  await page.waitForSelector('dialog.split-dialog .merge-error:not([hidden])');
  assert.equal(await splitParts.count(), 0);
  await page.fill('dialog.split-dialog input[type=number]', '2');
  await page.waitForSelector('dialog.split-dialog .split-count:has-text("3 sets.")');
  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(
    await page.evaluate(() => {
      const d = document.querySelector('dialog.split-dialog');
      return document.documentElement.scrollWidth <= window.innerWidth && d.getBoundingClientRect().right <= window.innerWidth && d.scrollWidth <= d.clientWidth;
    }),
    true,
    'split dialog fits a 375px screen'
  );
  await page.setViewportSize({ width: 1100, height: 900 });
  log('split by tag previews one set per tag (14); an invalid size shows an error; fits a phone screen');

  const [partDl] = await Promise.all([page.waitForEvent('download'), splitParts.nth(0).locator('button:has-text("Download")').click()]);
  assert.equal(partDl.suggestedFilename(), 'example-mixed-step-1-systems-1.json');
  assert.equal(JSON.parse(fs.readFileSync(await partDl.path(), 'utf8')).questions.length, 2);
  const allNames = [];
  const onDl = (d) => allNames.push(d.suggestedFilename());
  page.on('download', onDl);
  await page.click('dialog.split-dialog .modal-actions .btn-primary');
  for (let i = 0; i < 40 && allNames.length < 3; i++) await page.waitForTimeout(100);
  page.off('download', onDl);
  assert.deepEqual(allNames, ['example-mixed-step-1-systems-1.json', 'example-mixed-step-1-systems-2.json', 'example-mixed-step-1-systems-3.json']);
  assert.equal(await page.isVisible('dialog.split-dialog[open]'), true, 'the dialog stays open after downloading');
  await splitParts.nth(2).locator('button:has-text("Play")').click();
  await page.waitForSelector('#start-title:has-text("(3 of 3)")');
  assert.match(await page.textContent('#view-start .start-head'), /1 question\b/);
  log('a part downloads on its own, Download 3 files saves each part, and Play opens a part');

  {
    const b = await browser.newContext();
    await b.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    const bp = await b.newPage();
    bp.on('pageerror', (e) => problems.push(`pageerror (blocked storage): ${e.message}`));
    await bp.goto(site);
    await bp.waitForSelector('#bundled-list a.set-title');
    assert.equal(await bp.isDisabled('#backup-btn'), true);
    assert.equal(await bp.isDisabled('#restore-btn'), true);
    assert.equal(await bp.isVisible('#data-blocked'), true);
    assert.equal(await bp.getAttribute('html', 'data-text-size'), '100');
    await bp.click('#text-larger');
    assert.equal(await bp.getAttribute('html', 'data-text-size'), '112', 'text size works for the page with storage blocked');
    await bp.goto(site + 'create.html#manual');
    await bp.fill('.builder-set input[type=text]', 'No storage');
    await bp.waitForSelector('#builder-save:has-text("Couldn\'t save the draft")');
    await bp.goto(site);
    await bp.waitForSelector('#bundled-list a.set-title');
    await bp.click('#merge-btn');
    await bp.waitForSelector('dialog.merge-dialog[open] .merge-note:has-text("Browser storage is blocked")');
    assert.equal(await bp.locator('dialog.merge-dialog .merge-source').count(), BUNDLED, 'only the bundled sets are offered');
    await bp.click('dialog.merge-dialog button:has-text("Cancel")');
    await bp.waitForSelector('dialog.merge-dialog', { state: 'detached' });
    assert.equal(await bp.isDisabled('#new-folder-btn'), true, 'no folders without storage');
    assert.equal(await bp.isVisible('#folders-blocked'), true);
    assert.equal(await bp.locator('#folder-list details.folder').count(), 1, 'only Premade sets');
    await b.close();
    log('with storage blocked, Back up, Restore… and New folder… are disabled with an explanation; text size, the builder and Merge sets… still work');
  }

  for (const [rule, where] of a11yWarnings) console.warn(`  a11y warning: ${rule} in ${[...where].join(', ')}`);
  assert.deepEqual(a11yFailures, [], 'no serious/critical accessibility violations:\n' + a11yFailures.join('\n'));
  log('accessibility scans: no serious/critical violations (light + dark)');
  assert.deepEqual(problems, [], 'no console errors');
  console.log(`\nSmoke test passed (${step} steps).`);
} catch (e) {
  console.error('\nSmoke test FAILED:', e.message);
  if (problems.length) console.error('Page problems:\n' + problems.join('\n'));
  await page.screenshot({ path: path.join(testsDir, 'smoke-failure.png') }).catch(() => {});
  if (TRACE) await context.tracing.stop({ path: path.join(testsDir, 'smoke-trace.zip') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
