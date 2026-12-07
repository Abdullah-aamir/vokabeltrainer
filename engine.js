/* engine.js — scheduling, scoring, storage, reporting.
 *
 * Nothing here invents vocabulary: every prompt and every answer comes from
 * vocab.js, which was built once from the two course-notes PDFs. This file
 * only decides *which* card you see next, and when you should see it again.
 *
 * Three tracks, because the three skills come apart:
 *
 *   0  erkennen   German → English   (recognition, self-graded)
 *   1  bilden     English → German   (production, typed)
 *   2  Artikel    noun  → der/die/das (gender, tapped)
 *
 * A card therefore has up to three independent schedules. Knowing that
 * "die Ernte" means harvest is not the same as producing it, and neither is
 * knowing it is feminine.
 */

import { CARDS, UNITS, SOURCES, POS, POS_LABEL } from './vocab.js';

export const TRACKS = ['erkennen', 'bilden', 'artikel'];
export const TRACK_LABEL = [
  'Erkennen — Deutsch → Englisch',
  'Bilden — Englisch → Deutsch',
  'Artikel — der, die oder das',
];
export const TRACK_SHORT = ['Erkennen', 'Bilden', 'Artikel'];

export const SESSION_LENGTH = 20;     // cards per session
export const NEW_PER_DAY = 12;        // first sightings per track per day
export const EASE_START = 2.5;
export const EASE_MIN = 1.3;
export const EASE_MAX = 2.8;
export const MATURE_DAYS = 21;        // an interval this long counts as known
export const DAY = 864e5;

/* ===========================================================================
 * Random numbers. Seedable, so the tests are deterministic.
 * ======================================================================== */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const defaultRng = () => Math.random();

/* ===========================================================================
 * The deck, indexed once at load.
 * ======================================================================== */
const C_DE = 0, C_EN = 1, C_POS = 2, C_UNIT = 3, C_NOTE = 4, C_ART = 5;
export const ARTICLES = ['der', 'die', 'das'];

/* Whether a card can be asked for its gender is decided once, when the deck
   is built from the notes, and stored in the card itself: plural and
   collective entries ("die Linken", "die Zinsen") carry no article here,
   because there is no single gender to guess. */

export const DECK = CARDS.map((c, i) => {
  const gender = c[C_ART] || null;
  return {
    i,
    de: c[C_DE],
    en: c[C_EN],
    pos: POS[c[C_POS]],
    pos_idx: c[C_POS],
    pos_label: POS_LABEL[c[C_POS]],
    unit_idx: c[C_UNIT],
    unit: UNITS[c[C_UNIT]][0],
    source: SOURCES[UNITS[c[C_UNIT]][1]],
    source_idx: UNITS[c[C_UNIT]][1],
    note: c[C_NOTE] || null,
    gender,                                   // 'der' | 'die' | 'das' | null
    bare: gender ? c[C_DE].slice(gender.length + 1) : c[C_DE],
  };
});

export const BY_UNIT = UNITS.map(() => []);
export const BY_POS = POS.map(() => []);
for (const card of DECK) {
  BY_UNIT[card.unit_idx].push(card.i);
  BY_POS[card.pos_idx].push(card.i);
}
export const GENDER_CARDS = DECK.filter(c => c.gender).map(c => c.i);

/** Which cards a track can ask at all. */
export function trackPool(track) {
  return track === 2 ? GENDER_CARDS : DECK.map(c => c.i);
}

/* ===========================================================================
 * Scheduling — SM-2 without the parts that need a PhD.
 *
 * Four grades. Again puts the card back in today's pile and shortens every
 * future interval; Easy lengthens them. Intervals are whole days, so the app
 * never asks you twice in one evening for something you just got right.
 * ======================================================================== */
/* A swipe is the whole interaction, so there are two outcomes, not four:
   left = the word did not come, right = it did. The other two grades stay
   available to the keyboard and to the buttons under the stack. */
export const SWIPE_LEFT = 'again';
export const SWIPE_RIGHT = 'good';
export const WEAK_REQUEUE_GAP = 3;    // cards to let past before a miss returns
export const WEAK_MAX_RETURNS = 2;    // ... at most this often in one session
export const WEAK_BOOST = DAY / 2;    // how far a miss jumps the review queue

export const GRADES = [
  { key: 'again', label: 'Nochmal', hint: 'wusste ich nicht', value: 1 },
  { key: 'hard',  label: 'Schwer',  hint: 'mit Mühe',        value: 2 },
  { key: 'good',  label: 'Gut',     hint: 'gewusst',          value: 3 },
  { key: 'easy',  label: 'Leicht',  hint: 'sofort klar',      value: 4 },
];
export const GRADE_BY_KEY = new Map(GRADES.map(g => [g.key, g]));

export const freshCardState = () => ({
  ease: EASE_START, interval: 0, reps: 0, lapses: 0, due: null, last: null,
});

const clampEase = e => Math.min(EASE_MAX, Math.max(EASE_MIN, e));
export const startOfDay = ts => Math.floor(ts / DAY) * DAY;

/**
 * Apply one grade to one card state. Pure: returns a new state, so the
 * whole history can be replayed from the log and must land on the same
 * numbers (test 6).
 */
export function schedule(state, grade, nowMs) {
  const s = { ...state };
  const g = typeof grade === 'string' ? (GRADE_BY_KEY.get(grade)?.value ?? 1) : grade;
  s.reps = (s.reps || 0) + 1;
  s.last = nowMs;

  if (g === 1) {
    s.lapses = (s.lapses || 0) + 1;
    s.ease = clampEase(s.ease - 0.2);
    s.interval = 0;                       // again today
    s.due = nowMs;
    return s;
  }
  if (g === 2) {
    s.ease = clampEase(s.ease - 0.15);
    s.interval = s.interval ? Math.max(1, Math.round(s.interval * 1.2)) : 1;
  } else if (g === 3) {
    s.interval = s.interval ? Math.round(s.interval * s.ease) : 1;
  } else {
    s.ease = clampEase(s.ease + 0.15);
    s.interval = s.interval ? Math.round(s.interval * s.ease * 1.3) : 3;
  }
  s.interval = Math.min(s.interval, 365);
  s.due = startOfDay(nowMs) + s.interval * DAY;
  return s;
}

export const isMature = s => s.interval >= MATURE_DAYS;
export const isSeen = s => s.reps > 0;

/* ===========================================================================
 * State — one map per track, keyed by card index.
 * ======================================================================== */
export function freshState() {
  return {
    tracks: TRACKS.map(() => new Map()),
    newToday: TRACKS.map(() => ({ day: null, n: 0 })),
  };
}

export function getCardState(state, track, idx) {
  return state.tracks[track].get(idx) || freshCardState();
}

/** Record one answer. `review` is a row as stored in the log. */
export function applyReview(state, review) {
  const { track, card, grade, ts } = review;
  if (track == null || card == null) return state;
  const now = typeof ts === 'number' ? ts : Date.parse(ts);
  const before = getCardState(state, track, card);
  const wasNew = !isSeen(before);
  state.tracks[track].set(card, schedule(before, grade, now));
  if (wasNew) {
    const day = startOfDay(now);
    const c = state.newToday[track];
    if (c.day !== day) { c.day = day; c.n = 0; }
    c.n++;
  }
  return state;
}

/** Derived data, always replayable: rebuild everything from the log. */
export function rebuildState(reviews) {
  const state = freshState();
  const ordered = [...reviews].sort((a, b) => tsOf(a) - tsOf(b));
  for (const r of ordered) applyReview(state, r);
  return state;
}
const tsOf = r => (typeof r.ts === 'number' ? r.ts : Date.parse(r.ts));

export function newLeftToday(state, track, nowMs, limit = NEW_PER_DAY) {
  const c = state.newToday[track];
  const day = startOfDay(nowMs);
  const used = c.day === day ? c.n : 0;
  return Math.max(0, limit - used);
}

/* ===========================================================================
 * Selection.
 *
 * Due cards first, oldest due first — that is the whole point of spacing.
 * Then first sightings, up to the day's limit, in deck order so a unit is
 * learned together rather than scattered. Nothing is ever shown twice in one
 * session.
 * ======================================================================== */
/**
 * How weak a card is on this track: the number of times it has been swiped
 * left. This is the only thing the app treats as evidence of a gap, and it is
 * what both the Schwächen screen and the review order are built on.
 */
export function weakness(state, track, idx) {
  return state.tracks[track].get(idx)?.lapses || 0;
}

/** Every card ever swiped left on this track, worst first. */
export function weakCards(state, track, filter = null) {
  return trackPool(track)
    .filter(i => (!filter || filter(DECK[i])) && weakness(state, track, i) > 0)
    .sort((a, b) => weakness(state, track, b) - weakness(state, track, a) || a - b);
}

/** A filter that keeps only the cards you have missed — the Schwächen drill. */
export function makeWeakFilter(state, track, base = null) {
  const weak = new Set(weakCards(state, track, base));
  return weak.size ? card => weak.has(card.i) : null;
}

/**
 * Due cards, soonest first — except that a card you have swiped left before
 * jumps the queue, by half a day per miss and at most five misses' worth. A
 * word you keep forgetting therefore comes back ahead of words you merely
 * have not seen for a while, which is the whole point of marking it.
 */
export function dueCards(state, track, nowMs, filter = null) {
  const pool = trackPool(track).filter(i => !filter || filter(DECK[i]));
  const out = [];
  for (const i of pool) {
    const s = state.tracks[track].get(i);
    if (s && isSeen(s) && s.due != null && s.due <= nowMs) {
      const boost = Math.min(s.lapses || 0, 5) * WEAK_BOOST;
      out.push([i, s.due - boost]);
    }
  }
  out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return out.map(x => x[0]);
}

export function newCards(state, track, filter = null) {
  return trackPool(track).filter(i =>
    (!filter || filter(DECK[i])) && !isSeen(getCardState(state, track, i)));
}

/**
 * One session. Due work comes first; the rest is filled with first
 * sightings, interleaved so a run of twenty unknown words never happens.
 */
export function buildSession(state, track, {
  now = Date.now(), n = SESSION_LENGTH, filter = null, rng = defaultRng,
  newLimit = NEW_PER_DAY,
} = {}) {
  const due = dueCards(state, track, now, filter);
  const room = Math.min(newLeftToday(state, track, now, newLimit),
                        Math.max(0, n - due.length));
  const fresh = newCards(state, track, filter).slice(0, room);

  const picked = [];
  const takeDue = due.slice(0, n);
  // interleave: roughly one new card after every two reviews
  let d = 0, f = 0;
  while (picked.length < n && (d < takeDue.length || f < fresh.length)) {
    const wantNew = f < fresh.length && (d >= takeDue.length || (picked.length + 1) % 3 === 0);
    picked.push(wantNew ? fresh[f++] : takeDue[d++]);
  }
  if (!picked.length) {
    // Nothing is due and today's new cards are used up. Revise what is
    // closest to falling due rather than showing an empty screen — but never
    // reach past the daily limit for a word that has not been seen at all.
    const pool = trackPool(track).filter(i => !filter || filter(DECK[i]));
    const seen = pool.filter(i => isSeen(getCardState(state, track, i)));
    const soon = (seen.length ? seen : pool)
      .map(i => [i, state.tracks[track].get(i)?.due ?? Infinity])
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
      .slice(0, n)
      .map(x => x[0]);
    return soon.map(i => makeQuestion(i, track, rng));
  }
  return picked.map(i => makeQuestion(i, track, rng));
}

/** Everything the screen needs for one question. */
export function makeQuestion(idx, track, rng = defaultRng) {
  const card = DECK[idx];
  if (track === 0) {
    return { card, track, prompt: card.de, answer: card.en, typed: false };
  }
  if (track === 1) {
    return { card, track, prompt: card.en, answer: card.de, typed: true };
  }
  return {
    card, track, prompt: card.bare, answer: card.gender, typed: false,
    choices: ARTICLES.slice(),
  };
}

/* ===========================================================================
 * Checking a typed answer.
 *
 * German is typed on whatever keyboard is to hand, so ae/oe/ue/ss stand in
 * for the umlauts and ß, case is ignored, and a missing article is accepted
 * — but a *wrong* article is not, because the gender is half the word.
 * ======================================================================== */
const FOLD = [[/ä/g, 'ae'], [/ö/g, 'oe'], [/ü/g, 'ue'], [/ß/g, 'ss']];

export function fold(s) {
  let t = String(s ?? '').trim().toLowerCase();
  t = t.replace(/[…]/g, '...').replace(/[’`´]/g, "'");
  for (const [re, rep] of FOLD) t = t.replace(re, rep);
  return t.replace(/[.,;:!?]+$/g, '').replace(/\s+/g, ' ').trim();
}

const stripArticle = s => s.replace(/^(der|die|das)\s+/, '');

/** Accept any one of the senses a gloss lists: "to keep, to maintain". */
export function variants(answer) {
  return String(answer)
    .split(/[;,]|\s+\/\s+/)
    .map(s => s.replace(/\(.*?\)/g, ' ').trim())
    .filter(Boolean)
    .concat([String(answer).replace(/\(.*?\)/g, ' ').trim()]);
}

export function check(given, question) {
  const raw = String(given ?? '').trim();
  if (!raw) return { correct: false, kind: 'empty' };

  if (question.track === 2) {
    const g = fold(raw);
    return ARTICLES.includes(g)
      ? { correct: g === question.answer, kind: g === question.answer ? null : 'gender' }
      : { correct: false, kind: 'junk' };
  }

  const want = question.answer;
  const g = fold(raw);
  const targets = variants(want).map(fold);

  if (question.track === 1) {
    const full = fold(want), bare = fold(stripArticle(want));
    if (g === full || g === bare) return { correct: true, kind: null };
    // an article was typed, but the wrong one
    if (/^(der|die|das)\s/.test(g) && fold(stripArticle(g)) === bare) {
      return { correct: false, kind: 'gender' };
    }
    if (targets.includes(g)) return { correct: true, kind: null };
    return { correct: false, kind: 'wrong' };
  }

  if (targets.includes(g) || targets.some(t => t && (t === g || stripTo(t) === stripTo(g)))) {
    return { correct: true, kind: null };
  }
  return { correct: false, kind: 'wrong' };
}
const stripTo = s => s.replace(/^to\s+/, '').replace(/^(a|an|the)\s+/, '');

/* ===========================================================================
 * Storage. localStorage, compact rows, one row per answer.
 * ======================================================================== */
const KEY_LOG = 'vok.reviews.v1';
const KEY_SETTINGS = 'vok.settings.v1';
const MAX_ROWS = 60000;

const FIELDS = ['ts', 'card', 'track', 'grade', 'given', 'correct', 'ms'];
const toRow = r => FIELDS.map(f => r[f]);
const fromRow = a => Object.fromEntries(FIELDS.map((f, i) => [f, a[i]]));

const mem = new Map();
const LS = (() => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* blocked */ }
  return {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  };
})();

function safeParse(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

export const DEFAULT_SETTINGS = {
  track: 0,
  units: null,        // null = all; otherwise an array of unit indices
  pos: null,          // null = all; otherwise an array of pos indices
  notes: true,        // show the usage note on the back of the card
  typing: false,      // type the German instead of swiping (Bilden only)
  weakOnly: false,    // drill only what has been swiped left
  newPerDay: NEW_PER_DAY,
};

export const store = {
  loadReviews() {
    return safeParse(LS.getItem(KEY_LOG), []).map(fromRow);
  },
  saveReviews(reviews) {
    const trimmed = reviews.slice(-MAX_ROWS);
    try {
      LS.setItem(KEY_LOG, JSON.stringify(trimmed.map(toRow)));
    } catch (e) {
      console.warn('storage full, keeping the last 20000 answers', e);
      LS.setItem(KEY_LOG, JSON.stringify(trimmed.slice(-20000).map(toRow)));
    }
  },
  loadSettings() {
    return Object.assign({}, DEFAULT_SETTINGS, safeParse(LS.getItem(KEY_SETTINGS), {}));
  },
  saveSettings(s) { LS.setItem(KEY_SETTINGS, JSON.stringify(s)); },
  clear() { LS.removeItem(KEY_LOG); },
  exportAll() {
    return JSON.stringify({
      app: 'vokabeltrainer', version: 1,
      exported: new Date().toISOString(),
      cards: CARDS.length,
      reviews: this.loadReviews(),
      settings: this.loadSettings(),
    }, null, 2);
  },
  importAll(json) {
    const data = JSON.parse(json);
    if (!Array.isArray(data.reviews)) throw new Error('no reviews in that file');
    this.saveReviews(data.reviews);
    if (data.settings) this.saveSettings(Object.assign({}, DEFAULT_SETTINGS, data.settings));
    return data.reviews.length;
  },
};

/* ===========================================================================
 * Reporting
 * ======================================================================== */
export function trackSummary(state, track, nowMs = Date.now(), newLimit = NEW_PER_DAY) {
  const pool = trackPool(track);
  let seen = 0, mature = 0, due = 0, young = 0;
  for (const i of pool) {
    const s = state.tracks[track].get(i);
    if (!s || !isSeen(s)) continue;
    seen++;
    if (isMature(s)) mature++; else young++;
    if (s.due != null && s.due <= nowMs) due++;
  }
  return {
    track, total: pool.length, seen, unseen: pool.length - seen,
    mature, young, due, newLeft: newLeftToday(state, track, nowMs, newLimit),
  };
}

function accuracy(reviews, keyOf, size) {
  const n = new Array(size).fill(0), right = new Array(size).fill(0);
  for (const r of reviews) {
    const k = keyOf(r);
    if (k == null || n[k] === undefined) continue;
    n[k]++;
    if (r.correct) right[k]++;
  }
  return n.map((count, i) => ({
    index: i, n: count, right: right[i],
    rate: count ? right[i] / count : null,
  }));
}

export function unitReport(state, reviews, track = null) {
  const rs = track == null ? reviews : reviews.filter(r => r.track === track);
  const acc = accuracy(rs, r => DECK[r.card]?.unit_idx, UNITS.length);
  return UNITS.map(([label, src], i) => {
    const ids = BY_UNIT[i];
    let seen = 0, mature = 0;
    for (const id of ids) {
      const tracks = track == null ? [0, 1, 2] : [track];
      for (const t of tracks) {
        const s = state.tracks[t].get(id);
        if (s && isSeen(s)) { seen++; if (isMature(s)) mature++; }
      }
    }
    const slots = ids.length * (track == null ? 3 : 1);
    return {
      index: i, label, source: SOURCES[src], cards: ids.length,
      seen, mature, slots, share: slots ? mature / slots : 0,
      n: acc[i].n, rate: acc[i].rate,
    };
  });
}

export function posReport(state, reviews, track = null) {
  const rs = track == null ? reviews : reviews.filter(r => r.track === track);
  const acc = accuracy(rs, r => DECK[r.card]?.pos_idx, POS.length);
  return POS.map((key, i) => ({
    index: i, key, label: POS_LABEL[i], cards: BY_POS[i].length,
    n: acc[i].n, rate: acc[i].rate,
  }));
}

export function hardest(state, reviews, limit = 50) {
  const agg = new Map();
  for (const r of reviews) {
    if (r.correct) { const a = agg.get(key(r)); if (a) a.n++; continue; }
    const k = key(r);
    const a = agg.get(k) || { card: r.card, track: r.track, n: 0, wrong: 0, last: 0, given: '' };
    a.n++; a.wrong++;
    if (tsOf(r) >= a.last) { a.last = tsOf(r); a.given = r.given || ''; }
    agg.set(k, a);
  }
  return [...agg.values()]
    .filter(a => a.wrong > 0 && DECK[a.card])
    .sort((x, y) => y.wrong - x.wrong || y.last - x.last)
    .slice(0, limit)
    .map(a => ({ ...a, cardData: DECK[a.card] }));
  function key(r) { return r.card + ':' + r.track; }
}

export function historyByDay(reviews, days = 60) {
  const cutoff = startOfDay(Date.now()) - (days - 1) * DAY;
  const byDay = new Map();
  for (const r of reviews) {
    const t = tsOf(r);
    if (!(t >= cutoff)) continue;
    const d = new Date(startOfDay(t)).toISOString().slice(0, 10);
    const e = byDay.get(d) || { date: d, n: 0, right: 0 };
    e.n++; if (r.correct) e.right++;
    byDay.set(d, e);
  }
  return [...byDay.values()]
    .map(e => ({ ...e, rate: e.n ? e.right / e.n : 0 }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function streak(reviews, nowMs = Date.now()) {
  const days = new Set(reviews.map(r => startOfDay(tsOf(r))));
  let day = startOfDay(nowMs), n = 0;
  if (!days.has(day)) day -= DAY;            // today not studied yet is fine
  while (days.has(day)) { n++; day -= DAY; }
  return n;
}

export function makeFilter(settings) {
  const units = settings.units && settings.units.length ? new Set(settings.units) : null;
  const pos = settings.pos && settings.pos.length ? new Set(settings.pos) : null;
  if (!units && !pos) return null;
  return card => (!units || units.has(card.unit_idx)) && (!pos || pos.has(card.pos_idx));
}

export function search(query, limit = 200) {
  const q = fold(query);
  if (!q) return [];
  const out = [];
  for (const c of DECK) {
    const de = fold(c.de), en = fold(c.en);
    if (de.includes(q) || en.includes(q) || fold(c.note || '').includes(q)) {
      out.push({ card: c, exact: de === q || en === q || de.startsWith(q) });
      if (out.length >= limit * 2) break;
    }
  }
  out.sort((a, b) => (b.exact ? 1 : 0) - (a.exact ? 1 : 0));
  return out.slice(0, limit).map(o => o.card);
}

export { CARDS, UNITS, SOURCES, POS, POS_LABEL };
