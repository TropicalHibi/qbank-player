// Manual builder model (#53): the editable draft behind create.html's "Manual builder" tab.
// DOM-free, so it runs in the browser and under Node (tests/builder.test.mjs).
//
// A draft is a plain object the form edits in place:
//   { title, description, extra, questions: [question] }
//   question: { id, stem, image, options: [{ text, explanation, extra }], answer (index or null),
//               discriminator, explanation, explanationImages: [string], tags: [string], source, extra }
// `extra` holds fields the builder doesn't edit (unknown fields from an imported set), so they
// survive a round trip. toSet() turns a draft into a v1 set object; validateSet() checks it.
// Structural helpers (add, move, duplicate, remove) return new objects and never mutate.

import { validateSet, MIN_OPTIONS, MAX_OPTIONS } from './validate.js';
import { LETTERS, slug } from './util.js';

export const DEFAULT_OPTIONS = 5;
export const DRAFT_KEY = 'builder-draft';
/** Embedded pictures above this many characters of data URI get a size warning (~375 KB of image). */
export const BIG_IMAGE_CHARS = 500_000;

const SET_FIELDS = new Set(['title', 'version', 'description', 'questions']);
const Q_FIELDS = new Set(['id', 'stem', 'image', 'options', 'answer', 'discriminator', 'explanation', 'explanationImages', 'tags', 'source']);
const OPT_FIELDS = new Set(['text', 'explanation']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const strList = (v) => (Array.isArray(v) ? v.map(str) : typeof v === 'string' && v.trim() ? [v] : []);

function pickExtra(obj, known) {
  const extra = {};
  for (const [k, v] of Object.entries(obj)) if (!known.has(k)) extra[k] = v;
  return extra;
}

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/* ---------- blanks ---------- */

export const blankOption = () => ({ text: '', explanation: '', extra: {} });

/** The next free id of the form q<n>: one past the highest q<n> in use (q1 for an empty set). */
export function nextQuestionId(questions) {
  const used = new Set((questions || []).map((q) => str(q && q.id).trim()));
  let n = 0;
  for (const id of used) {
    const m = /^q(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  let id = `q${n + 1}`;
  while (used.has(id)) id = `q${++n + 1}`;
  return id;
}

/** A new question with a free id, blank options and no correct answer chosen yet. */
export function blankQuestion(questions = [], optionCount = DEFAULT_OPTIONS) {
  const count = Math.min(MAX_OPTIONS, Math.max(MIN_OPTIONS, optionCount));
  return {
    id: nextQuestionId(questions),
    stem: '',
    image: '',
    options: Array.from({ length: count }, blankOption),
    answer: null,
    discriminator: '',
    explanation: '',
    explanationImages: [],
    tags: [],
    source: '',
    extra: {},
  };
}

export const blankDraft = () => ({ title: '', description: '', extra: {}, questions: [blankQuestion([])] });

/** True when a question has nothing typed into it (a blank one is deleted without asking). */
export function isQuestionBlank(q) {
  return (
    !str(q.stem).trim() &&
    !str(q.image).trim() &&
    !str(q.discriminator).trim() &&
    !str(q.explanation).trim() &&
    !str(q.source).trim() &&
    !(q.tags || []).length &&
    !(q.explanationImages || []).length &&
    q.answer == null &&
    !Object.keys(q.extra || {}).length &&
    (q.options || []).every((o) => !str(o.text).trim() && !str(o.explanation).trim() && !Object.keys(o.extra || {}).length)
  );
}

/** True when the draft holds nothing worth keeping (so replacing it needs no confirmation). */
export function isDraftEmpty(draft) {
  if (!isObj(draft)) return true;
  if (str(draft.title).trim() || str(draft.description).trim() || Object.keys(draft.extra || {}).length) return false;
  return (draft.questions || []).every(isQuestionBlank);
}

/* ---------- import ---------- */

function answerIndex(a, optionCount) {
  if (Number.isInteger(a)) return a;
  if (typeof a === 'string') {
    const t = a.trim();
    if (/^\d+$/.test(t)) return Number(t);
    const letter = LETTERS.indexOf(t.toUpperCase());
    if (t.length === 1 && letter >= 0 && letter < Math.max(optionCount, 1)) return letter;
  }
  return null;
}

function fromOption(o) {
  if (typeof o === 'string') return { text: o, explanation: '', extra: {} };
  if (!isObj(o)) return blankOption();
  return { text: str(o.text), explanation: str(o.explanation), extra: clone(pickExtra(o, OPT_FIELDS)) };
}

function fromQuestion(q, before) {
  if (!isObj(q)) return blankQuestion(before);
  const options = Array.isArray(q.options) ? q.options.map(fromOption) : [];
  return {
    id: str(q.id).trim() || nextQuestionId(before),
    stem: str(q.stem),
    image: str(q.image),
    options,
    answer: answerIndex(q.answer, options.length),
    discriminator: str(q.discriminator),
    explanation: str(q.explanation),
    explanationImages: strList(q.explanationImages),
    tags: strList(q.tags),
    source: str(q.source),
    extra: clone(pickExtra(q, Q_FIELDS)),
  };
}

/**
 * Turn parsed JSON into a draft for editing. Tolerant on purpose, so a set with mistakes can be
 * opened and fixed: a bare questions array is wrapped, plain-string options become option text,
 * a letter answer ("C") becomes its index. Returns null when there's nothing question-shaped.
 */
export function fromSet(data) {
  const set = Array.isArray(data) ? { questions: data } : data;
  if (!isObj(set) || !Array.isArray(set.questions)) return null;
  const questions = [];
  for (const q of set.questions) questions.push(fromQuestion(q, questions));
  if (!questions.length) questions.push(blankQuestion([]));
  const extra = clone(pickExtra(set, SET_FIELDS));
  return { title: str(set.title), description: str(set.description), extra, questions };
}

/* ---------- export ---------- */

/** "Cardio, Pharm , ,cardio" → ["cardio", "pharm"]: trimmed, lowercase, no blanks or repeats. */
export function parseTags(text) {
  const out = [];
  for (const t of String(text ?? '').split(',')) {
    const v = t.trim().toLowerCase();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export const formatTags = (tags) => (Array.isArray(tags) ? tags.join(', ') : '');

/** One entry per non-blank line, trimmed. */
export const parseLines = (text) =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

function toQuestion(q) {
  const out = { id: str(q.id).trim(), stem: str(q.stem).trim() };
  const image = str(q.image).trim();
  if (image) out.image = image;
  out.options = q.options.map((o) => ({ ...clone(o.extra || {}), text: str(o.text).trim(), explanation: str(o.explanation).trim() }));
  if (q.answer != null) out.answer = q.answer;
  for (const f of ['discriminator', 'explanation']) {
    const v = str(q[f]).trim();
    if (v) out[f] = v;
  }
  const images = (q.explanationImages || []).map((u) => str(u).trim()).filter(Boolean);
  if (images.length) out.explanationImages = images;
  const tags = parseTags((q.tags || []).join(','));
  if (tags.length) out.tags = tags;
  const source = str(q.source).trim();
  if (source) out.source = source;
  return { ...clone(q.extra || {}), ...out };
}

/** The v1 set the draft describes: text trimmed, blank optional fields left out, tags lowercased. */
export function toSet(draft) {
  const out = { ...clone(draft.extra || {}), title: str(draft.title).trim(), version: 1 };
  const description = str(draft.description).trim();
  if (description) out.description = description;
  out.questions = (draft.questions || []).map(toQuestion);
  return out;
}

export const toJson = (draft) => JSON.stringify(toSet(draft), null, 2) + '\n';

export function draftFilename(draft) {
  return `${str(draft.title).trim() ? slug(draft.title) : 'question-set'}.json`;
}

/* ---------- checking ---------- */

/**
 * Which question (index) a validator message is about, from its "<id or question N>:" prefix,
 * or null for set-level messages.
 */
export function messageQuestion(message, set) {
  const m = /^(.*?): /.exec(message);
  if (!m || m[1] === 'Set') return null;
  const label = m[1];
  const byId = set.questions.findIndex((q) => isObj(q) && typeof q.id === 'string' && q.id.trim() === label);
  if (byId >= 0) return byId;
  const pos = /^question (\d+)$/.exec(label);
  return pos ? Number(pos[1]) - 1 : null;
}

/**
 * Validate the draft. A missing answer reads as "choose the correct answer" here, since the
 * form has a Correct radio rather than an index field.
 * @returns {{valid, set, errors: {text, question}[], warnings: {text, question}[], problemCount: number[]}}
 *   problemCount[i] is the number of errors on question i.
 */
export function checkDraft(draft) {
  const set = toSet(draft);
  const v = validateSet(set);
  const tag = (text) => ({ text: friendly(text), question: messageQuestion(text, set) });
  const errors = v.errors.map(tag);
  const warnings = v.warnings.map(tag);
  const problemCount = set.questions.map(() => 0);
  for (const e of errors) if (e.question != null && e.question < problemCount.length) problemCount[e.question]++;
  return { valid: v.valid, set, errors, warnings, problemCount };
}

const FRIENDLY = [
  [/: missing "answer" \(zero-based index of the correct option\)\.$/, ': choose the correct answer.'],
  [/^Set: "title" must be a non-empty string.*$/, 'Set: add a title.'],
  [/: "stem" must be a non-empty string\.$/, ': write the question stem.'],
  [/: "id" must be a non-empty string.*$/, ': add an id.'],
  [/: (option [A-H]) "text" must be a non-empty string\.$/, ': $1 needs text.'],
  [/: (option [A-H]) "explanation" must be a non-empty string\.$/, ': $1 needs an explanation.'],
];

/** Validator messages reworded for the form (the field names there aren't JSON keys). */
function friendly(text) {
  for (const [re, to] of FRIENDLY) if (re.test(text)) return text.replace(re, to);
  return text;
}

/* ---------- structure (all return new objects) ---------- */

const withQuestions = (draft, questions) => ({ ...draft, questions });
const withOptions = (q, options, answer) => ({ ...q, options, answer });

/** Insert a blank question after index `after` (end of the list by default). */
export function addQuestion(draft, after = draft.questions.length - 1, optionCount) {
  const n = optionCount ?? draft.questions[after]?.options.length ?? DEFAULT_OPTIONS;
  const qs = [...draft.questions];
  qs.splice(after + 1, 0, blankQuestion(qs, n));
  return withQuestions(draft, qs);
}

/** Copy question i (with a new free id) right after it. */
export function duplicateQuestion(draft, i) {
  const qs = [...draft.questions];
  qs.splice(i + 1, 0, { ...clone(qs[i]), id: nextQuestionId(qs) });
  return withQuestions(draft, qs);
}

/** Remove question i; the last question is replaced by a blank one so a draft is never empty. */
export function removeQuestion(draft, i) {
  const qs = draft.questions.filter((_, k) => k !== i);
  return withQuestions(draft, qs.length ? qs : [blankQuestion([])]);
}

export function moveQuestion(draft, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= draft.questions.length) return draft;
  const qs = [...draft.questions];
  [qs[i], qs[j]] = [qs[j], qs[i]];
  return withQuestions(draft, qs);
}

export const replaceQuestion = (draft, i, q) => withQuestions(draft, draft.questions.map((x, k) => (k === i ? q : x)));

export function addOption(q) {
  if (q.options.length >= MAX_OPTIONS) return q;
  return withOptions(q, [...q.options, blankOption()], q.answer);
}

/** Remove option i; the correct answer keeps pointing at the same option (or clears if removed). */
export function removeOption(q, i) {
  if (q.options.length <= MIN_OPTIONS) return q;
  const options = q.options.filter((_, k) => k !== i);
  let answer = q.answer;
  if (answer === i) answer = null;
  else if (answer != null && answer > i) answer--;
  return withOptions(q, options, answer);
}

/** Swap option i with its neighbour; the correct answer follows the option it marks. */
export function moveOption(q, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= q.options.length) return q;
  const options = [...q.options];
  [options[i], options[j]] = [options[j], options[i]];
  let answer = q.answer;
  if (answer === i) answer = j;
  else if (answer === j) answer = i;
  return withOptions(q, options, answer);
}

/* ---------- saved draft ---------- */

/** Shape stored under DRAFT_KEY: { draft, current, savedAt }. Returns a usable draft or null. */
export function restoreDraft(saved) {
  if (!isObj(saved) || !isObj(saved.draft) || !Array.isArray(saved.draft.questions)) return null;
  const d = saved.draft;
  const extraOf = (o) => (isObj(o.extra) ? clone(o.extra) : {});
  const questions = [];
  for (const q of d.questions) {
    if (!isObj(q)) continue;
    const options = (Array.isArray(q.options) ? q.options : []).filter(isObj).map((o) => ({ text: str(o.text), explanation: str(o.explanation), extra: extraOf(o) }));
    questions.push({
      id: str(q.id),
      stem: str(q.stem),
      image: str(q.image),
      options,
      answer: Number.isInteger(q.answer) && q.answer >= 0 && q.answer < options.length ? q.answer : null,
      discriminator: str(q.discriminator),
      explanation: str(q.explanation),
      explanationImages: strList(q.explanationImages),
      tags: strList(q.tags),
      source: str(q.source),
      extra: extraOf(q),
    });
  }
  if (!questions.length) questions.push(blankQuestion([]));
  const draft = { title: str(d.title), description: str(d.description), extra: extraOf(d), questions };
  const current = Number.isInteger(saved.current) ? Math.min(Math.max(saved.current, 0), questions.length - 1) : 0;
  return { draft, current };
}
