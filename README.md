# qbank-player

A static, framework-free web app for playing board-style (USMLE Step 1 / COMLEX Level 1) single-best-answer question sets stored as JSON files. You can generate those sets with Claude (or another LLM) using a prompt the site gives you.

- **Tutor mode**: pick an option, then press **Submit answer** (or `Enter`) to lock it in; you can change your pick until you submit. Right after submitting you see whether it was correct, an explanation for every option, the overall explanation (when the set has one), the key distinction being tested, the question's tags and its source.
- **Exam mode**: no feedback until the end. You can move between questions, flag them, and change answers until you submit. An optional block timer is available. **Submit…** (or **Review & submit** on the last question) opens a review screen first, like the end-of-block review in the real exam (see [Exam review screen](#exam-review-screen)).
- **Strike out options** in either mode to rule them out: use the strike button at the right of each option, right-click it, long-press it on touch screens, or press `Shift` with its letter. A struck option can still be selected, which removes the strike. Strikes are saved with your progress, shown in the results review, and don't affect scoring.
- **Results**: score and timing, a per-tag breakdown (weakest first), a review list you can filter to missed or flagged questions, buttons to redo missed, redo flagged or retake all, a JSON export, and a "Copy summary for Claude" button for requesting a targeted follow-up set.
- Plain HTML, CSS and ES modules. No build step, no dependencies, no CDNs, no trackers. Works offline once loaded.

| Tutor feedback | Exam mode |
|---|---|
| ![Tutor mode](docs/screenshots/tutor-feedback.png) | ![Exam mode](docs/screenshots/exam.png) |
| **Results** | **Create your own** |
| ![Results](docs/screenshots/results.png) | ![Prompt generator](docs/screenshots/create.png) |

## Using it

Open the hosted site (GitHub Pages), or run it locally:

```bash
python3 -m http.server 8000
```

Then visit <http://localhost:8000/>.

> **Serve it over HTTP. Opening `index.html` directly from disk (`file://`) won't work**, because browsers refuse to load ES modules from `file://`. Any static server works, for example `npx serve` or `php -S localhost:8000`.

On the **Library** page you can load a set in four ways:

- drag and drop a `.json` file anywhere on the page;
- **Choose file…**;
- paste the JSON into the text box. Markdown code fences and chatty text around the JSON are ignored;
- open a link like `?set=sets/example.json` or `?set=https://example.org/my-set.json`. For another site, that server has to allow cross-origin requests (CORS).

### Folders

The Library's **Folders** section starts with **Premade sets**, which holds every set that comes with qbank-player (the ones listed in `sets/index.json`). It can't be renamed or deleted, and its sets stay there.

- **New folder…** makes a folder of your own. Folders can be renamed, and each one opens and closes; the Library remembers which are closed.
- **Move…** on a recent set (or **Move to folder…** on the start screen) puts it in a folder, or takes it out again. A set is in one folder at a time; folders don't nest.
- The Recent list keeps the 12 most recently opened sets. Sets in a folder don't count toward that limit, so they keep their saved copy until you take them out of the folder.
- **Delete…** asks first. The folder's sets aren't deleted: they go back to Recent, unfiled.
- Folders go into backups. Restoring with **Merge** combines folders that came from the same browser and adds the others.

To combine several small sets into one, use **Merge sets…** in the Library. Tick two or more bundled sets, recent sets or files from disk, set a title (default "Merged: A + B") and keep **Remove near-duplicates** on to drop questions whose stem is nearly the same and whose correct answer matches. The preview shows the total, any ids renamed to keep them unique, and each duplicate pair side by side; untick a pair to keep both questions. Then **Play now** or **Download JSON**. The original sets are not changed.

When a set loads, it is checked for near-duplicate questions (same correct answer, nearly the same stem). Each pair is listed with the other load warnings, like `Possible duplicates: q4 and q17 (91% similar).`, and **Remove duplicates…** previews a copy without the second question of each pair (untick a pair to keep both), to **Play now** or **Download JSON**. Sets of more than 2,000 questions skip the check so loading stays fast, and say so.

To break a big set into smaller ones, use **Split set…** on the start screen: split **into chunks of N questions** (default 20) or **by tag**. The preview lists each new set and its question count; **Download N files** saves each as `<title>-<part>.json`, and each set also has its own **Download** and **Play** buttons (handy if your browser only allows one download at a time). The original set is not changed.

After a set loads you pick the mode, timer, shuffling, whether to ask for confidence, a tag filter (or **Missed last session**) and how many questions to use, then start.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `A`–`H` or `1`–`8` | Select an option. `F` is the flag key, so use `6` for option F. In tutor mode this only marks your pick; it isn't graded until you submit |
| `Enter` | Tutor mode: submit the selected answer, then go to the next question; Finish on the last one. Exam mode: next question; on the last one (or the last of the subset you're reviewing) it opens the review screen |
| `Shift` + `A`–`H` or `1`–`8` | Strike out an option, or restore it |
| `F` | Flag or unflag the question |
| `L` | Open or close the lab values panel |
| `Q` / `W` / `R` | Confidence: Low / Medium / High. Press the same key again to clear it. Inside the confidence control, `←` / `→` move between values |
| `←` / `→` | Previous / next. In tutor mode you can only go back to answered questions. While reviewing a subset in exam mode they stay inside it |
| `Esc` | Close a dialog, the image viewer, the lab values panel or the calculator |

### Exam review screen

In exam mode, **Submit…** in the top bar, or **Review & submit** (`Enter`) on the last question, opens the review screen instead of submitting:

- Counts at the top, for example **32 answered · 6 unanswered · 4 flagged**.
- A grid of every question in the block. Each cell says **Answered** or **Unanswered** and, when flagged, **⚑ Flagged**, so the status never depends on color. Click a cell to go to that question.
- **Review unanswered**, **Review flagged** and **Review all** take you back to the questions and step through only that subset. The footer shows where you are (for example *Reviewing flagged: 2 of 4*), **Next** and **Previous** (and `←` / `→`) stay inside the subset, and **Back to review** returns to the grid; so does **Next** on the last question of the subset. The subset is fixed when you open it, so answering or unflagging a question doesn't move you.
- **Submit exam** still asks for confirmation ("You cannot change answers after submitting.").

The block timer keeps running on the review screen, and if time runs out the exam is submitted automatically. Whether you're on the review screen or in a subset is saved with your progress, so a refresh puts you back where you were. Strikes and highlights are kept but not shown on the review screen. Tutor mode is unchanged: **End session…** asks for confirmation as before.

### Confidence

Below the options you can rate how sure you are: **Confidence: Low · Medium · High**. Rating is optional and never changes your score; click the active value again to clear it. In tutor mode, rate before you submit; the rating is then locked and shown read-only. In exam mode you can change it until you submit the exam. Turn off **Ask for confidence** on the start screen to hide the control.

If you rated at least one answer, the results add a **Confidence** table (correct, incorrect and accuracy for Low, Medium, High and Unrated) and two callouts: **Wrong but confident** (high confidence but wrong, likely misconceptions) and **Right but unsure** (low confidence but right). Each callout links to the matching review filter, every reviewed question shows a confidence badge, and **Redo wrong-but-confident** / **Redo right-but-unsure** start a session with just those questions.

### Lab values

**Lab values** in the quiz top bar (or `L`) opens a panel of normal reference ranges, in both tutor and exam mode, without touching your answer or the timer. Rows are grouped (serum electrolytes, chemistry, liver, lipids, endocrine and immunoglobulins; hematology; blood gases; CSF; urine; BMI) and show conventional units with SI units in the second column. Type in the search box to filter: every word you type must start a word of the test name, a common abbreviation or the group, so `na` finds sodium, `bili` both bilirubins, `bun` urea nitrogen and `urine ca` urine calcium. While the search box has focus, typing doesn't trigger the quiz shortcuts. `Esc`, `L` or the ✕ closes it; your search and scroll position are kept until you reload the page.

On a wide screen the panel sits on the right and the question moves over so it stays visible; on a phone it opens as a sheet over the bottom of the page. The values come from the [NBME Laboratory Reference Values](https://www.nbme.org/wp-content/uploads/2026/04/NBME_Laboratory_Reference_Values.pdf) sheet and are bundled, so the panel works offline.

### Calculator

**Calculator** in the quiz top bar opens a basic calculator in the same side panel (one tool is open at a time), in both tutor and exam mode, without touching your answer or the timer. It has digits, `.`, `+ − × ÷`, `%`, `±`, `√`, `x²`, **C** (clear), **⌫** (backspace), `=` and memory keys (**MC**, **MR**, **M+**; an **M** shows while something is stored).

It works like a handheld calculator: each operator applies to the running total as you go, so `2 + 3 × 4 =` gives 20, and the line above the result shows the pending sum (`5 ×`). Pressing `=` again repeats the last operation. `%` after `+` or `−` takes that percent of the running total (`200 + 10 % =` gives 220); otherwise it divides by 100. Results show up to 10 significant digits (`0.1 + 0.2` shows `0.3`), and dividing by zero shows **Error** until you type a digit or clear.

While the calculator has focus, the keyboard goes to it and the quiz shortcuts for options and flagging are paused: digits, `.`, `+ - * /` (or `x`), `%`, `Enter` or `=`, `Backspace`, and `Delete` or `C` to clear. `Esc` or the ✕ closes it, and the number and memory are kept until you reload the page.

### Text size

Use **A−** / **A+** in the header, next to the theme toggle, to make all text smaller or larger: 90%, 100% (default), 112%, 125% or 140%. It applies to every page, including the results and **Create your own**, and on top of your browser's own font-size setting. Your choice is saved in your browser and applied before the page draws, so it doesn't jump. If your browser blocks storage, it resets to 100% on each load. Browser zoom (`Ctrl`/`Cmd` + `+` / `−`) still works as usual.

### Highlighting

In either mode, select text in the question stem with the mouse or by touch, then tap the **Highlight** button that appears below the selection. Click a highlight to remove it, or use **Clear highlights** above the question. Highlights are saved with your progress and also show in the results review. Selecting text inside an answer option doesn't choose that option.

Progress is saved in your browser after every answer, so a refresh resumes where you left off. Recently opened sets appear in the Library with a **Resume** button. To move that data to another browser or keep it safe, use **Your data → Back up** and **Restore…** in the Library (see [Privacy](#privacy)).

## Generating sets with Claude

1. Go to **Create your own** (`create.html`). Choose the number of questions, exam style, topic, options per question and difficulty.
2. Click **Copy prompt**. Paste it into a new chat with Claude (or another LLM), and attach your notes, slides or PDFs if you want the questions based on them. The prompt includes the full schema, so nothing else is needed.
3. Save the `.json` file Claude creates, or copy its code block, and drop or paste it into the Library. If something is off, the Library tells you exactly what, for example `q7: answer index 5 out of range (4 options).`

Tips:

- 10–25 questions per request works well. Very large sets can be cut off by the model's output limit, and the loader will say the JSON looks truncated.
- After a session, click **Copy summary for Claude** and paste it into the same chat to get a follow-up set aimed at your weak tags and the questions you missed.
- Common LLM quirks are handled automatically: code fences, prose around the JSON, a byte-order mark, and trailing commas or "smart quotes". Repairs are reported as warnings.

## Building sets by hand

**Create your own → Manual builder** is a form for writing questions yourself, or for fixing and extending a set you already have.

- Fill in the set's title, then each question: id (filled in as `q1`, `q2`, …), stem (with a live preview of the formatting), an optional image (a link, or **Choose picture…** to embed one in the file), 2–8 options with an explanation each, the correct answer, and optional key distinction, overall explanation, explanation images, tags and source.
- The question list on the left adds, duplicates, deletes and reorders questions. Each option has ↑ / ↓ / ✕; moving or removing options keeps the correct answer on the same option.
- **Checks** under the form lists every problem as you type (`q2: choose the correct answer.`); choosing one jumps to that question. **Download JSON** and **Play now** wait until there are none. **Copy JSON** always works, for example to ask Claude to fill in the gaps.
- **Open set…** loads a bundled set, a recent set or a file, or pasted JSON, even one with mistakes, so you can fix it. **Edit in builder** on the start screen opens the loaded set here.
- The draft is saved in your browser as you type (and goes into backups). **New set** clears it. If storage is blocked, the page says so; download to keep your work.

## Schema reference (v1)

The formal definition is in [`schema.json`](schema.json) (JSON Schema draft 2020-12).

```json
{
  "title": "Renal pharm",
  "version": 1,
  "description": "Optional short description.",
  "questions": [
    {
      "id": "q1",
      "stem": "A 64-year-old man … **bold**, *italic*, line breaks and simple | pipe | tables |",
      "image": "https://… | relative/path.png | data:image/…",
      "options": [
        { "text": "Spironolactone", "explanation": "Why it's right." },
        { "text": "Eplerenone", "explanation": "Why it's wrong." }
      ],
      "answer": 0,
      "discriminator": "One line: the key distinction tested.",
      "explanation": "Optional overall teaching point, same formatting as the stem.",
      "explanationImages": ["https://… | relative/path.png | data:image/…"],
      "tags": ["renal", "pharmacology", "potassium-sparing diuretics"],
      "source": "Sketchy Pharm p.12"
    }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `title` | ✓ | Non-empty string. |
| `version` | ✓ | Must be `1`. |
| `description` | | String shown on the start screen. |
| `questions` | ✓ | At least 1 question. |
| `questions[].id` | ✓ | Unique within the set (`q1`, `q2`, …). |
| `questions[].stem` | ✓ | Supports `**bold**`, `*italic*`, `` `code` ``, line breaks (`\n`) and simple Markdown pipe tables. |
| `questions[].image` | | `http(s)://` URL, a relative path (relative to `index.html`), or a `data:image/…` URI. Other schemes are rejected. |
| `questions[].options` | ✓ | 2–8 items, each `{ "text", "explanation" }` (both required, non-empty). Shown labeled A–H. |
| `questions[].answer` | ✓ | Zero-based index into `options`. |
| `questions[].discriminator` | | Shown in a highlighted "Key distinction" box after answering. |
| `questions[].explanation` | | Overall explanation of the question. Same formatting as the stem. An empty string is treated as absent. |
| `questions[].explanationImages` | | Array of images for the explanation. Each follows the same rules as `image`. |
| `questions[].tags` | | Array of strings, used for filtering and the per-tag breakdown. Hidden until a question is answered. |
| `questions[].source` | | Free-text reference. |

Unknown fields produce warnings rather than errors, so slightly over-eager LLM output still loads.

### Results export format

**Export results** downloads `<title-slug>-results-YYYY-MM-DD-HHmm.json`:

```json
{
  "setTitle": "…", "setVersion": 1, "mode": "tutor", "timestamp": "2026-11-20T14:03:00.000Z",
  "score": 7, "total": 10,
  "responses": [{ "id": "q1", "chosen": 2, "correct": true, "timeMs": 48211, "flagged": false, "confidence": "high", "tags": ["…"] }]
}
```

`chosen` is the **original** option index from the set file (or `null` if unanswered), whatever order the options were shown in.

`confidence` is your optional self-rating for that question: `"low"`, `"medium"`, `"high"`, or `null` if you didn't rate it. It never affects the score.

## Adding sets to `/sets`

1. Put the file in `sets/`, for example `sets/renal-pharm.json`.
2. Add an entry to `sets/index.json`:
   ```json
   [
     { "file": "example.json", "title": "Example: Mixed Step 1 Systems", "count": 5 },
     { "file": "renal-pharm.json", "title": "Renal pharm", "count": 20 }
   ]
   ```
3. Run `node tests/validate.test.mjs`. It validates every set and checks that `title` and `count` in the manifest match the file. CI runs the same check on every push and pull request.

Each bundled set gets a shareable link: `https://<user>.github.io/qbank-player/?set=sets/renal-pharm.json`.

## Privacy

- **Files you load from your computer or paste never leave your browser.** They are parsed locally. Progress, recent sets, folders and preferences are stored in your browser only (localStorage and IndexedDB). There is no server, analytics or tracking.
- **Backups are files you keep.** In the Library, **Your data → Back up** downloads `qbank-player-backup-YYYY-MM-DD-HHmm.json` with your progress, results, recent sets (including full copies of locally loaded sets), folders and preferences. Nothing is uploaded. **Restore…** (or dropping the backup file on the page) lets you merge it with or replace the data in this browser; replacing deletes current progress first. Treat backup files like the sets inside them: they may contain material you shouldn't share.
- **Anything committed to `/sets` is public** once the site is deployed. Don't commit copyrighted question banks, or material you aren't allowed to share.
- Anything you paste into Claude or another LLM is sent to that provider under its terms.
- Set content is treated as untrusted. HTML in sets is escaped and never rendered, and images are only loaded from allowed URL schemes.

## Development

```text
index.html, create.html   pages
css/styles.css            all styles (light/dark tokens)
js/app.js                 index.html entry: routing, state, library view (Recent, folders)
js/folderui.js            Library and start screen folder dialogs (new, rename, delete, move)
js/folders.js             set folders and the Recent limit (no DOM)
js/merge.js               Library "Merge sets…" dialog (picker, preview, play/download)
js/split.js               start screen "Split set…" dialog (by tag or chunk size, preview, download/play)
js/dedupe.js              "Remove duplicates…" dialog for duplicate warnings on load
js/setops.js              merge, split and near-duplicate detection (no DOM)
js/start.js, quiz.js, results.js   views
js/render.js, dom.js      shared rendering and DOM helpers (modal, lightbox, clipboard)
js/drawer.js              side drawer for quiz tools (one open at a time, Esc closes)
js/labpanel.js            quiz "Lab values" drawer (search box and tables)
js/labs.js                lab reference ranges and their search (no DOM)
js/calcpanel.js           quiz "Calculator" drawer (display and keypad)
js/calc.js                calculator logic, no eval (no DOM)
js/loader.js              file/URL/paste parsing, fence stripping, repairs, parse errors
js/validate.js            hand-rolled schema validator (no DOM; runs in Node)
js/session.js             session building, shuffling with answer remap, scoring, export (no DOM)
js/storage.js             localStorage + IndexedDB, all failures handled
js/prompt.js              the ONE prompt template + inline schema copy
js/create.js              create page (tab registry, prompt generator)
js/builderpanel.js        create page "Manual builder" tab (form, checks, open/download/play)
js/builder.js             manual builder draft model: import, export, reorder, checks (no DOM)
js/util.js                seeded shuffle, slug, hash, markdown-lite renderer, URL allowlist
schema.json               JSON Schema (must equal the copy in js/prompt.js; a test enforces it)
tests/validate.test.mjs   unit tests + validation of every bundled set (no deps)
tests/textsize.test.mjs   text size control unit tests (no deps)
tests/labs.test.mjs       lab values data and search unit tests (no deps)
tests/calc.test.mjs       calculator logic unit tests (no deps)
tests/builder.test.mjs    manual builder model unit tests (no deps)
tests/folders.test.mjs    set folders unit tests (no deps)
tests/smoke.mjs           Playwright end-to-end smoke test + axe-core accessibility scans (CI smoke job)
.mcp.json                 Playwright MCP browser tools for Claude Code sessions
scripts/playwright-mcp.sh launcher for it (pinned version, preinstalled Chromium)
```

```bash
node tests/validate.test.mjs
```

```bash
npm install   # once: dev-only playwright + axe-core for the smoke test
node tests/smoke.mjs --screenshots
```

The second command needs Playwright's Chromium (`npx playwright install chromium` if it isn't installed). It also scans each view in light and dark themes with axe-core and fails on serious or critical accessibility violations. axe-core is a devDependency injected by the test; the site never loads it. It serves the site under `/qbank-player/` to mimic GitHub Pages; with `--screenshots` it also refreshes the images in `docs/screenshots/`.

`tests/smoke.mjs` is the required automated check; CI runs it as the `smoke` job in `.github/workflows/test.yml` and, when it fails, uploads the console log, failure screenshot and a Playwright trace as the `smoke-output` artifact. For interactive checks of a UI change, `.mcp.json` gives Claude Code sessions (started after it is on the branch) Playwright MCP browser tools: serve the site with `python3 -m http.server 8000` and open http://localhost:8000/. `.mcp.json` runs `scripts/playwright-mcp.sh`, which pins `@playwright/mcp` and uses a preinstalled Chromium when there is one (cloud sessions can't download Playwright's browser); see "Browser testing" in `CLAUDE.md`.

### Deployment

`.github/workflows/pages.yml` runs the tests and deploys the repository root to GitHub Pages on every push to `main`. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

All paths are relative, so the site works from a subpath (`/qbank-player/`) or from any static host.

## License

[MIT](LICENSE)
