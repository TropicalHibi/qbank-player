# CLAUDE.md

Conventions for working on qbank-player. Read this before changing code.

## What this is

A static, vanilla-JS web app that plays board-style (USMLE Step 1 / COMLEX Level 1) multiple-choice question sets stored as JSON. It is hosted on GitHub Pages under `/qbank-player/` and deployed by `.github/workflows/pages.yml` on every push to `main`. `create.html` produces the LLM prompt used to generate sets.

## Hard rules

- **No frameworks, bundlers, CDNs, runtime npm dependencies, or build step.** Use plain HTML, CSS and ES modules. `package.json` exists only so Node treats `.js` as ESM, to hold script aliases, and to hold dev-only test tools (currently `playwright`, pinned to match the preinstalled Chromium in cloud sessions, and `axe-core`, both for the smoke test). The site never loads anything from `node_modules/`.
- **Relative paths only** (`./`, `css/…`, `js/…`, `sets/…`), never a leading `/`, because the site is served under `/qbank-player/`.
- Serve the site over HTTP (`python3 -m http.server 8000`). ES modules don't load from `file://`.
- No external requests, analytics or trackers. The site must work offline once loaded.
- Size text in `rem`/`em`, never `px`, and never give the root a fixed px size, so the text size control and the browser's own font setting scale everything.

## Schema

- `schema.json` is **v1**. Change `version` only with a written migration plan, so existing sets either keep loading or the loader migrates them. The same change must update `js/validate.js`, `js/prompt.js`, the README schema reference and the tests.
- Keep `SCHEMA` in `js/prompt.js` **identical** to `schema.json`. `tests/validate.test.mjs` checks they are deep-equal; edit both together.
- Validator errors must name the question (id, or position if there is no id) and the field, for example `q7: answer index 5 out of range (4 options).` Unknown fields produce warnings, not errors.
- The prompt template lives only in `js/prompt.js` and must embed the schema inline.

## Security: set content is untrusted

- Never assign raw set strings to `innerHTML`. Use `textContent` / `el(tag, { text })`, or `renderMarkdownLite()` from `js/util.js`, which escapes HTML before formatting. `el(tag, { html })` is only for `renderMarkdownLite()` output.
- Load images only through `<img src>`, and only after `isSafeImageUrl()` passes (http/https, protocol-relative, relative path, `data:image/`).
- Never use `alert`, `confirm` or `prompt`. Use `showModal()` from `js/dom.js`.
- All storage goes through `js/storage.js`, which catches every failure. The app must keep working with storage blocked or full. Large set copies go to IndexedDB; small state goes to localStorage.

## Testing and PR checklist

Before opening a PR, run both:

```bash
npm test
```

```bash
node tests/smoke.mjs
```

- `validate.test.mjs`, `setops.test.mjs`, `backup.test.mjs`, `textsize.test.mjs`, `labs.test.mjs`, `calc.test.mjs`, `builder.test.mjs` and `folders.test.mjs` have no dependencies and run in CI (`npm test` runs all of them; a new unit-test file must also be added to both workflows and the `test` script). `smoke.mjs` runs in CI too, as the `smoke` job in `test.yml` (`npm ci`, `npx playwright install --with-deps chromium`, then `node tests/smoke.mjs` with `SMOKE_TRACE=1`). Locally it needs `npm install` once (for the `playwright` and `axe-core` devDependencies) and Playwright's Chromium (preinstalled in cloud sessions; elsewhere `npx playwright install chromium`). It serves the site under `/qbank-player/`. When it fails it writes `tests/smoke-failure.png` and, with `SMOKE_TRACE=1`, `tests/smoke-trace.zip` (open with `npx playwright show-trace`); in CI these and the console log are uploaded as the `smoke-output` artifact.
- `smoke.mjs` runs an axe-core accessibility scan (`a11y(view)`) on every main view, the modal and the lightbox, in light and dark themes. `serious` and `critical` violations fail the run; `moderate` ones are printed as warnings. Call `a11y()` on any new view or dialog you add. Don't add to `A11Y_ALLOW` to get a PR green; fix the issue, or allowlist it only with a linked issue.
- Add tests for new behavior: unit tests for the DOM-free modules, smoke-test steps for UI flows.
- Adding a set means putting the file in `sets/` and adding a matching entry (same `title` and `count`) to `sets/index.json`. The tests check both.
- Don't re-commit `docs/screenshots/` unless the UI change affects what the README shows. To refresh them, run `node tests/smoke.mjs --screenshots`.
- One issue per PR. The PR body includes `Closes #N`.

## Browser testing

`.mcp.json` gives Claude Code sessions Playwright MCP browser tools (`playwright`). They load only in sessions started after `.mcp.json` is on the branch the session starts from. Use them for interactive checks of UI changes: serve the site with `python3 -m http.server 8000` and open http://localhost:8000/. They don't replace `tests/smoke.mjs`, which stays the required automated check.

- `.mcp.json` runs `scripts/playwright-mcp.sh`, not `npx @playwright/mcp` directly. In cloud sessions the proxy blocks Playwright's browser CDN (`cdn.playwright.dev`), and the preinstalled Chromium (`$PLAYWRIGHT_BROWSERS_PATH/chromium-*`, currently `/opt/pw-browsers`) can be an older build than the one `@playwright/mcp` expects, so the script passes the newest preinstalled Chromium with `--executable-path`. With no preinstalled Chromium (under `$PLAYWRIGHT_BROWSERS_PATH`, or `~/.cache/ms-playwright`) it starts the server without it, and Playwright uses or downloads its own browser.
- `@playwright/mcp` is pinned (`MCP_VERSION` in the script). To bump it, change `MCP_VERSION`, start the script from a cloud session and check that a navigate to the local server works, then note the new version in the PR.
- Don't run the MCP package's browser installer in a cloud session: the download is blocked, and the installer removes browsers it thinks are unused unless given `--no-remove`, which can break `tests/smoke.mjs`.
- The server writes snapshots to `.playwright-mcp/` (gitignored).

## Module map

DOM-free (also run under Node and are unit-tested): `util.js`, `validate.js`, `loader.js`, `session.js`, `prompt.js`, `setops.js`, `backup.js`, `labs.js`, `calc.js`, `builder.js`, `folders.js`.

- `js/app.js`: index.html entry point; routing (Library → Start → Quiz → Results), app state, and the Library view (file/paste/`?set=` loading, the Recent list and the Folders section with Premade sets built from `sets/index.json`; `?open=<set key>` opens a recent set's saved copy, used by the builder's Play now). Runs `checkDuplicates()` on every loaded set and adds its warnings to the loader's.
- `js/builder.js`: manual builder draft model (#53): `blankDraft()`, `fromSet()` (tolerant import: bare arrays, string options, letter answers; unknown fields kept in `extra`), `toSet()` / `toJson()` (trimmed, blank optional fields dropped, tags lowercased), `checkDraft()` (validator messages tied to question indexes, reworded for the form), immutable add/duplicate/remove/move for questions and options (the answer follows its option), `restoreDraft()` for the autosaved draft (`builder-draft` in localStorage).
- `js/builderpanel.js`: `mountBuilder()`, create.html's Manual builder tab: set fields, question list, one-question editor with stem preview and image link/embed, Checks list, Open set… dialog, New set, Copy/Download JSON, Play now (adds a recent with a saved copy, then `./?open=<key>`).
- `js/backup.js`: backup file format; `validateBackup()`, the pure `mergeBackup()` rules (newer progress/results win, folders merged by id, recents merged and capped at the unfiled limit, backup prefs win), `backupFilename()`.
- `js/calc.js`: calculator logic (#26), no `eval`/`Function`: `initialState()`, `press(state, key)` (immutable), `display()`, `expression()` (pending sum line), `formatNumber()` (10 significant digits, "Error" for non-finite), `keyFromEvent()`. Immediate execution (2 + 3 × 4 = 20), repeat `=`, `%` of the running total after + or −, results kept to 15 significant digits.
- `js/calcpanel.js`: `createCalcPanel()`, the quiz's Calculator drawer: display, keypad, and keyboard input while focus is in the keypad; keeps the state and memory for the page's lifetime.
- `js/create.js`: create.html; tab registry (selected tab kept as `#<id>`; `?edit=<set key>` opens a recent set in the builder) and the prompt generator form.
- `js/dedupe.js`: the Start screen's "Remove duplicates…" dialog, opened from the duplicate warning: pairs side by side with a per-pair keep, then Play now / Download JSON of the copy from `removeDuplicates()`.
- `js/folders.js`: set folders (#55): `qbp:folders` = `[{id, name, setKeys}]`; the built-in Premade sets folder (`PREMADE_ID`) is never stored. Name checks, create/rename/delete (sets become unfiled), `moveSet()` (one folder per set), `pruneFolders()`, `mergeFolders()` for backups, and the Recent limit: `MAX_RECENTS` (12), `capRecents()` (filed sets don't count) and `recentsToShow()`.
- `js/folderui.js`: folder dialogs shared by the Library and the Start screen: New folder, Rename, Delete (asks; sets kept unfiled), Move to folder (with an inline New folder).
- `js/drawer.js`: `createDrawer()`, the non-modal side drawer for quiz tools (#13): right-hand panel on wide screens (`body.has-drawer` makes room so the stem stays visible), full-width bottom sheet on narrow ones; one open at a time; `Esc` closes it and focus returns to its opener.
- `js/dom.js`: `el()` element builder, `setChildren()`, `showModal()` (an action's `onClick` returning `false` keeps it open; `className` for wider dialogs), lightbox, toast, aria-live `announce()`, clipboard, downloads.
- `js/labpanel.js`: `createLabPanel()`, the quiz's Lab values drawer: search box, match count and one table per group; keeps the search and scroll position for the page's lifetime.
- `js/labs.js`: lab reference ranges from the NBME Laboratory Reference Values sheet, `LAB_GROUPS = [{ section, name, rows: [{ test, conventional, si, aliases? }] }]`, plus `filterLabGroups()` (every query word must start a word of the test, its aliases or its group) and `groupLabel()`.
- `js/loader.js`: turns text, files and URLs into a validated set; strips fences and prose, repairs trailing commas and smart quotes (reported as warnings), reports parse errors with line and column.
- `js/merge.js`: the Library's "Merge sets…" dialog: picker (bundled sets, recents with a saved copy, files), title and near-duplicate options, preview with renamed ids and per-pair keep, Play now / Download JSON. Uses `mergeSets()` from `setops.js`.
- `js/prompt.js`: the single prompt template, `fillPrompt()`, the inline `SCHEMA` copy, and `EXAMPLE_QUESTION`.
- `js/quiz.js`: quiz view for tutor and exam modes, including the navigator, timers, flags, keyboard shortcuts, progress persistence, the top-bar tools (Lab values, `L`; Calculator) and the exam review screen (#14: block grid, Review unanswered / flagged / all subsets with Back to review, Submit exam confirmation).
- `js/render.js`: question rendering shared by the quiz and the results review (stem, image, options, explanations, discriminator, tags).
- `js/results.js`: results view with score, per-tag breakdown, review list, redo/retake, JSON export and the Claude summary.
- `js/session.js`: session model; `setKey()`, tag pool filtering, seeded shuffling with answer remap (responses store original indexes), scoring, export, summaries, and the exam review state `session.review` (`reviewSubset()`, `reviewCounts()`, `stepInSubset()`, `normalizeReview()`; missing on older saves means not reviewing).
- `js/setops.js`: set operations: `mergeSets()` (renames colliding ids with a source-slug prefix, optional dedupe with a `keep` list of ids, default title from `defaultMergeTitle()`: "Merged: A + B"), `splitSet()` by tag or count (`splitSetFiles()` adds `<slug>-<part>.json` filenames), `findDuplicates()` (stem-token Jaccard plus matching correct answer), `checkDuplicates()` (load-time warnings, skipped above `DUP_CHECK_MAX` questions) and `removeDuplicates()` (copy titled "<title> (duplicates removed)", optional `keep` list). Never mutates its inputs.
- `js/split.js`: the Start screen's "Split set…" dialog: by tag or chunks of N (default 20), preview of titles and counts, Download all / per-part Download and Play. Uses `splitSetFiles()` from `setops.js`.
- `js/start.js`: start screen with mode, timer, shuffle options, tag chips, the "Missed last session" filter and the question count, plus the Split set… button, the Edit in builder link (when the set has a saved copy), Move to folder… (not for premade sets) and the Remove duplicates… button on the warnings notice.
- `js/storage.js`: localStorage (progress, last results, recents, folders, prefs) and IndexedDB (full set copies), with failures caught; `addRecent()` drops the oldest unfiled sets past the limit, `removeRecent()` also takes the set out of its folder; `exportAll()` / `importAll()` for backups.
- `js/theme-init.js`: classic (non-module) script in `<head>` that applies the saved theme and text size before first paint and wires the theme toggle and the A− / A+ text size control. Text size is `textSize` in `qbp:prefs` (90/100/112/125/140), applied as a percentage root `font-size`; `window.qbpTextSize.refresh()` re-applies it after a restore.
- `js/util.js`: seeded shuffle, hash, slug, `escapeHtml`, `renderMarkdownLite()`, `isSafeImageUrl()`, time formatting.
- `js/validate.js`: hand-rolled v1 schema validator (`validateSet()`).

Other files:
- `schema.json`: JSON Schema draft 2020-12 for sets.
- `sets/index.json`: manifest of bundled sets (`[{file, title, count}]`).
- `.mcp.json`, `scripts/playwright-mcp.sh`: Playwright MCP server for Claude Code sessions (see Browser testing).
- `tests/`: `validate.test.mjs` (unit tests plus validation of every set), `setops.test.mjs` (set operations unit tests), `backup.test.mjs` (backup format and merge unit tests), `textsize.test.mjs` (runs `theme-init.js` in a sandbox to test the text size control), `labs.test.mjs` (lab data and search), `calc.test.mjs` (calculator logic), `builder.test.mjs` (manual builder model), `folders.test.mjs` (set folders and the Recent limit) and `smoke.mjs` (Playwright end-to-end run with axe-core accessibility scans; CI's `smoke` job).
