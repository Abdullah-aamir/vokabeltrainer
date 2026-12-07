/* tests.js — what lets you trust the app enough to study from it.
 *
 * The ones that carry the weight are 2, 4, 8, 13 and 16: no card can hand you
 * the answer or contradict itself, every noun the Artikel track asks about
 * really has a gender, the whole schedule can be rebuilt from the log, a
 * typed answer is judged the way a teacher would, and a learner who keeps
 * getting a word wrong keeps being asked it.
 *
 * Run: node tests.js
 */

import { CARDS, UNITS, SOURCES, POS, POS_LABEL } from './vocab.js';
import {
  DECK, BY_UNIT, BY_POS, GENDER_CARDS, TRACKS, GRADES, SESSION_LENGTH,
  SWIPE_LEFT, SWIPE_RIGHT, WEAK_REQUEUE_GAP, WEAK_MAX_RETURNS, WEAK_BOOST,
  weakness, weakCards, makeWeakFilter,
  NEW_PER_DAY, MATURE_DAYS, EASE_MIN, EASE_MAX, EASE_START, DAY,
  mulberry32, freshState, freshCardState, schedule, applyReview, rebuildState,
  getCardState, buildSession, makeQuestion, check, fold, variants,
  dueCards, newCards, newLeftToday, trackSummary, unitReport, posReport,
  hardest, historyByDay, streak, makeFilter, search, trackPool, store,
  isSeen, isMature, startOfDay,
} from './engine.js';

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  pass  ${name}`); }
  catch (e) { failed++; failures.push([name, e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) {
  if (a !== b) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;

const T0 = Date.UTC(2027, 0, 11, 9, 0, 0);     // a Monday morning, fixed
const norm = s => s.normalize('NFC').toLowerCase().trim();

console.log('\nVokabeltrainer — Testsuite\n');

/* ===========================================================================
 * 1-5. The card deck. This is the one place a human checks the vocabulary;
 *      everything downstream inherits that check.
 * ======================================================================== */
test('1. Every card is well formed and points at a real unit and word class', () => {
  assert(CARDS.length > 1100, `only ${CARDS.length} cards`);
  for (const [i, c] of CARDS.entries()) {
    const [de, en, pos, unit, note] = c;
    assert(typeof de === 'string' && de.trim().length > 1, `card ${i}: no German side`);
    assert(typeof en === 'string' && en.trim().length > 1, `card ${i} (${de}): no English side`);
    assert(Number.isInteger(pos) && POS[pos], `card ${i} (${de}): bad word class ${pos}`);
    assert(Number.isInteger(unit) && UNITS[unit], `card ${i} (${de}): bad unit ${unit}`);
    assert(note === 0 || (typeof note === 'string' && note.trim().length > 1),
      `card ${i} (${de}): odd note ${JSON.stringify(note)}`);
    assert(de === de.trim() && en === en.trim(), `card ${i} (${de}): untrimmed`);
    assert(!/[<>{}\[\]|*_~]/.test(de + en), `card ${i} (${de}): markup left in`);
    assert(!/\s{2,}/.test(de) && !/\s{2,}/.test(en), `card ${i} (${de}): double space`);
    assert(de.length <= 60, `card ${i} (${de}): German side too long for a card`);
  }
  console.log(`        ${CARDS.length} cards, ${UNITS.length} units, ${POS.length} word classes`);
});

test('2. No duplicate card, and no card that gives away its own answer', () => {
  const seen = new Map();
  for (const c of CARDS) {
    const k = norm(c[0]);
    assert(!seen.has(k), `duplicate German side: ${c[0]} (also in ${UNITS[seen.get(k)]?.[0]})`);
    seen.set(k, c[3]);
  }
  for (const c of CARDS) {
    assert(norm(c[0]) !== norm(c[1]), `card gives itself away: ${c[0]} / ${c[1]}`);
    // the English gloss must not simply contain the German word it asks for
    const de = norm(c[0]).replace(/^(der|die|das)\s+/, '');
    const senses = norm(c[1]).split(/[;,]/).map(s => s.trim());
    const cognate = senses.includes(de);        // Puzzle/puzzle, Regent/regent
    if (de.length > 5 && POS[c[2]] !== 'gram' && !cognate) {
      assert(!norm(c[1]).split(/[^a-zäöüß]+/).includes(de),
        `the gloss repeats the German word: ${c[0]} / ${c[1]}`);
    }
  }
});

test('3. Units and word classes line up with the deck', () => {
  eq(new Set(UNITS.map(u => u[0])).size, UNITS.length, 'unit labels must be unique');
  for (const [label, src] of UNITS) {
    assert(label && label.trim(), 'unit with no label');
    assert(SOURCES[src], `unit ${label}: unknown source ${src}`);
  }
  eq(BY_UNIT.reduce((n, l) => n + l.length, 0), CARDS.length, 'cards per unit must add up');
  eq(BY_POS.reduce((n, l) => n + l.length, 0), CARDS.length, 'cards per word class must add up');
  const thin = UNITS.map(([l], i) => [l, BY_UNIT[i].length]).filter(([, n]) => n < 3);
  assert(!thin.length, `units with fewer than 3 cards: ${thin.map(x => x.join('=')).join(', ')}`);
  for (const [i, label] of POS_LABEL.entries()) {
    assert(BY_POS[i].length >= 50, `${label}: only ${BY_POS[i].length} cards`);
  }
  const bySource = SOURCES.map((_, s) =>
    DECK.filter(c => c.source_idx === s).length);
  for (const [s, n] of bySource.entries()) {
    assert(n > 100, `${SOURCES[s]}: only ${n} cards`);
  }
  console.log(`        ${bySource.map((n, s) => `${SOURCES[s]} ${n}`).join(', ')}`);
});

test('4. The Artikel track only asks about nouns whose gender is really there', () => {
  assert(GENDER_CARDS.length > 400, `only ${GENDER_CARDS.length} nouns with an article`);
  for (const i of GENDER_CARDS) {
    const c = DECK[i];
    eq(c.pos, 'n', `${c.de}: only nouns can be asked for a gender`);
    assert(['der', 'die', 'das'].includes(c.gender), `${c.de}: bad gender ${c.gender}`);
    eq(c.de, `${c.gender} ${c.bare}`, `${c.de}: the article must be the first word`);
    const head = c.bare.split(' ').pop();
    assert(head && head[0] === head[0].toUpperCase(),
      `${c.de}: the head noun must be capitalised, got "${head}"`);
    assert(!/nur Plural/i.test(c.note || ''), `${c.de}: a plural-only entry has no gender to guess`);
  }
  // and the prompt never contains the answer
  for (const i of GENDER_CARDS) {
    const q = makeQuestion(i, 2);
    assert(!/^(der|die|das)\b/i.test(q.prompt), `${DECK[i].de}: prompt shows the article`);
  }
  const nouns = BY_POS[POS.indexOf('n')].length;
  console.log(`        ${GENDER_CARDS.length} of ${nouns} nouns carry an article`);
});

test('5. Notes are usage hints, not stray text', () => {
  let withNote = 0;
  for (const c of DECK) {
    if (!c.note) continue;
    withNote++;
    assert(c.note.length <= 120, `${c.de}: note too long`);
    assert(!/\t|~|​/.test(c.note), `${c.de}: control characters in the note`);
    if (/^Pl\./.test(c.note)) {
      assert(c.pos === 'n', `${c.de}: only a noun has a plural`);
    }
  }
  assert(withNote > 400, `only ${withNote} cards carry a note`);
  console.log(`        ${withNote} cards carry a plural, a perfect form or an example`);
});

/* ===========================================================================
 * 6-12. Scheduling and selection.
 * ======================================================================== */
test('6. Grades move the schedule the way they say they do', () => {
  const s0 = freshCardState();
  eq(s0.interval, 0); eq(s0.reps, 0); eq(s0.ease, EASE_START);

  const good1 = schedule(s0, 'good', T0);
  eq(good1.interval, 1, 'first Gut is one day:');
  eq(good1.reps, 1);
  const good2 = schedule(good1, 'good', T0 + DAY);
  assert(good2.interval > good1.interval, 'Gut must lengthen the interval');

  const again = schedule(good2, 'again', T0 + 2 * DAY);
  eq(again.interval, 0, 'Nochmal brings the card back today:');
  eq(again.lapses, 1, 'Nochmal counts as a lapse:');
  assert(again.ease < good2.ease, 'Nochmal must lower the ease');

  const hard = schedule(good2, 'hard', T0 + 2 * DAY);
  assert(hard.ease < good2.ease && hard.interval >= good2.interval,
    'Schwer lowers the ease but still moves the card forward');
  const easy = schedule(good2, 'easy', T0 + 2 * DAY);
  assert(easy.ease > good2.ease && easy.interval > good2.interval, 'Leicht does the opposite');

  // ease stays inside its bounds whatever you do
  let s = freshCardState();
  for (let k = 0; k < 40; k++) s = schedule(s, 'again', T0 + k * DAY);
  assert(near(s.ease, EASE_MIN) || s.ease >= EASE_MIN, `ease fell below the floor: ${s.ease}`);
  s = freshCardState();
  for (let k = 0; k < 40; k++) s = schedule(s, 'easy', T0 + k * DAY);
  assert(s.ease <= EASE_MAX + 1e-9, `ease rose above the ceiling: ${s.ease}`);
  assert(s.interval <= 365, `interval ran away: ${s.interval}`);
});

test('7. Intervals are whole days and fall due at the start of a day', () => {
  let s = freshCardState();
  for (const g of ['good', 'good', 'easy', 'hard', 'good']) {
    s = schedule(s, g, T0);
    assert(Number.isInteger(s.interval), `interval not a whole number: ${s.interval}`);
    eq(s.due, startOfDay(T0) + s.interval * DAY, 'due date must sit on a day boundary:');
  }
  const a = schedule(s, 'again', T0);
  eq(a.due, T0, 'a lapsed card is due again immediately:');
});

test('8. The whole schedule can be rebuilt from the log alone', () => {
  const rng = mulberry32(4242);
  const state = freshState();
  const log = [];
  let now = T0;
  for (let session = 0; session < 12; session++) {
    for (const track of [0, 1, 2]) {
      const qs = buildSession(state, track, { now, n: 10, rng });
      for (const q of qs) {
        const roll = rng();
        const g = roll < 0.55 ? 'good' : roll < 0.75 ? 'easy' : roll < 0.9 ? 'hard' : 'again';
        const row = { ts: now, card: q.card.i, track, grade: g, given: '', correct: g === 'again' ? 0 : 1, ms: 1200 };
        log.push(row);
        applyReview(state, row);
        now += 4000;
      }
    }
    now = startOfDay(now) + DAY + 9 * 3600e3;
  }
  const rebuilt = rebuildState(log);
  for (const t of [0, 1, 2]) {
    eq(rebuilt.tracks[t].size, state.tracks[t].size, `track ${t}: card count`);
    for (const [idx, s] of state.tracks[t]) {
      const r = rebuilt.tracks[t].get(idx);
      assert(r, `track ${t}, card ${idx} missing after replay`);
      assert(near(r.ease, s.ease), `${DECK[idx].de}: ease drift`);
      eq(r.interval, s.interval, `${DECK[idx].de}: interval drift:`);
      eq(r.due, s.due, `${DECK[idx].de}: due drift:`);
      eq(r.reps, s.reps, `${DECK[idx].de}: reps drift:`);
      eq(r.lapses, s.lapses, `${DECK[idx].de}: lapses drift:`);
    }
  }
  // and the log survives a trip through export/import
  store.saveReviews(log);
  const json = store.exportAll();
  store.clear();
  eq(store.loadReviews().length, 0, 'the log must really be cleared:');
  const n = store.importAll(json);
  eq(n, log.length, 'import must return the row count:');
  const again = rebuildState(store.loadReviews());
  for (const t of [0, 1, 2]) eq(again.tracks[t].size, state.tracks[t].size, `track ${t} after import`);
  console.log(`        ${log.length} answers replayed, no drift, export round trip exact`);
});

test('9. A session is distinct cards, due work first, and never too long', () => {
  const rng = mulberry32(7);
  const state = freshState();
  // teach 30 cards and make them due
  const pool = trackPool(0);
  for (let k = 0; k < 30; k++) {
    applyReview(state, { ts: T0, card: pool[k], track: 0, grade: 'good', correct: 1 });
  }
  const later = T0 + 3 * DAY;
  const qs = buildSession(state, 0, { now: later, n: SESSION_LENGTH, rng });
  eq(qs.length, SESSION_LENGTH, 'a full session:');
  eq(new Set(qs.map(q => q.card.i)).size, qs.length, 'no card may repeat inside a session');
  const due = new Set(dueCards(state, 0, later));
  assert(due.size > 0, 'the test needs due cards');
  // the first card of the session is due work, not a new word
  assert(due.has(qs[0].card.i), 'a session must open with work that is due');
  const dueInSession = qs.filter(q => due.has(q.card.i)).length;
  assert(dueInSession >= Math.min(due.size, 13),
    `only ${dueInSession} of ${due.size} due cards made it into the session`);
  for (const q of qs) {
    assert(q.prompt && q.answer, 'every question needs a prompt and an answer');
    assert(q.prompt !== q.answer, `${q.card.de}: prompt equals answer`);
  }
});

test('10. The daily limit on new cards holds across sessions', () => {
  const state = freshState();
  const limit = 6;
  let seen = new Set();
  let now = T0;
  for (let s = 0; s < 5; s++) {
    const qs = buildSession(state, 1, { now, n: 10, newLimit: limit });
    for (const q of qs) {
      const isNew = !isSeen(getCardState(state, 1, q.card.i));
      if (isNew) seen.add(q.card.i);
      applyReview(state, { ts: now, card: q.card.i, track: 1, grade: 'good', correct: 1 });
      now += 60e3;
    }
  }
  eq(seen.size, limit, 'new cards in one day must stop at the limit:');
  eq(newLeftToday(state, 1, now, limit), 0, 'nothing left for today:');
  // the next day opens the tap again
  const tomorrow = startOfDay(now) + DAY + 9 * 3600e3;
  assert(newLeftToday(state, 1, tomorrow, limit) === limit, 'a new day resets the limit');
});

test('11. Nothing starves: a deck scheduled far ahead still gives you cards', () => {
  const state = freshState();
  const pool = trackPool(2);
  for (const i of pool.slice(0, 40)) {
    let s = freshCardState();
    for (let k = 0; k < 6; k++) s = schedule(s, 'easy', T0);
    state.tracks[2].set(i, s);
  }
  const filter = card => pool.slice(0, 40).includes(card.i);
  const qs = buildSession(state, 2, { now: T0 + DAY, n: 10, filter, newLimit: 0 });
  eq(qs.length, 10, 'a session must still be produced:');
  for (const q of qs) assert(q.answer, 'every question needs an answer');
});

test('12. Filters really restrict the session', () => {
  const unit = 3, posIdx = POS.indexOf('v');
  const f1 = makeFilter({ units: [unit], pos: null });
  const qs1 = buildSession(freshState(), 0, { now: T0, n: 10, filter: f1, newLimit: 50 });
  assert(qs1.length > 0, 'the unit filter must still yield cards');
  for (const q of qs1) eq(q.card.unit_idx, unit, `${q.card.de}: wrong unit:`);

  const f2 = makeFilter({ units: null, pos: [posIdx] });
  const qs2 = buildSession(freshState(), 1, { now: T0, n: 10, filter: f2, newLimit: 50 });
  for (const q of qs2) eq(q.card.pos_idx, posIdx, `${q.card.de}: wrong word class:`);

  const f3 = makeFilter({ units: [unit], pos: [posIdx] });
  const qs3 = buildSession(freshState(), 0, { now: T0, n: 10, filter: f3, newLimit: 50 });
  for (const q of qs3) {
    eq(q.card.unit_idx, unit, `${q.card.de}: wrong unit:`);
    eq(q.card.pos_idx, posIdx, `${q.card.de}: wrong word class:`);
  }
  eq(makeFilter({ units: null, pos: null }), null, 'no filter means no filter:');
});

/* ===========================================================================
 * 13-15. Judging an answer.
 * ======================================================================== */
test('13. A typed German answer is judged the way a teacher would', () => {
  const card = DECK.find(c => c.de === 'die Ernte');
  assert(card, 'the test needs the card "die Ernte"');
  const q = makeQuestion(card.i, 1);

  eq(check('die Ernte', q).correct, true, 'exactly right');
  eq(check('Ernte', q).correct, true, 'the article may be left out');
  eq(check('  die   ernte  ', q).correct, true, 'case and space are forgiven');
  eq(check('die Ernte.', q).correct, true, 'a full stop is forgiven');
  eq(check('der Ernte', q).correct, false, 'a wrong article is wrong');
  eq(check('der Ernte', q).kind, 'gender', 'and it is reported as a gender slip');
  eq(check('', q).kind, 'empty', 'nothing typed');
  eq(check('harvest', q).correct, false, 'the English side is not the answer');

  // umlauts and ß may be written ae/oe/ue/ss
  const u = DECK.find(c => c.de === 'die Wüste');
  const qu = makeQuestion(u.i, 1);
  eq(check('die Wueste', qu).correct, true, 'ue stands in for ü');
  eq(check('Wüste', qu).correct, true, 'the umlaut itself of course');
  const sz = DECK.find(c => c.de === 'die Straße' || c.de === 'der Fluss' || /ß/.test(c.de));
  if (sz) {
    const qs = makeQuestion(sz.i, 1);
    eq(check(sz.de.replace(/ß/g, 'ss'), qs).correct, true, 'ss stands in for ß');
  }
  eq(fold('Grüße'), 'gruesse', 'folding:');
});

test('14. The Artikel track accepts only an article, and the right one', () => {
  const i = GENDER_CARDS[0];
  const q = makeQuestion(i, 2);
  eq(check(q.answer, q).correct, true, 'the right article');
  const wrong = ['der', 'die', 'das'].find(a => a !== q.answer);
  eq(check(wrong, q).correct, false, 'a wrong article');
  eq(check(wrong, q).kind, 'gender');
  eq(check('Ernte', q).kind, 'junk', 'a noun is not an article');
  eq(check('', q).kind, 'empty');
  eq(check(q.answer.toUpperCase(), q).correct, true, 'case is forgiven');
});

test('15. A gloss with several senses accepts any one of them', () => {
  const card = DECK.find(c => c.en.includes(',') && c.pos === 'v');
  assert(card, 'the test needs a verb with two senses');
  const q = makeQuestion(card.i, 0);
  const senses = variants(card.en).filter(Boolean);
  assert(senses.length >= 2, `only one sense parsed out of "${card.en}"`);
  for (const s of senses) {
    eq(check(s, q).correct, true, `"${s}" is one of the senses of "${card.en}"`);
  }
  eq(check('something else entirely', q).correct, false, 'but not anything at all');
});

/* ===========================================================================
 * 16-18. The app as a whole.
 * ======================================================================== */
test('16. A word you keep failing keeps coming back; one you know goes quiet', () => {
  const rng = mulberry32(99);
  const state = freshState();
  const unit = UNITS.findIndex(([l]) => l === 'L8 Gefühle');
  assert(unit >= 0, 'the test needs the unit "L8 Gefühle"');
  const filter = makeFilter({ units: [unit], pos: null });
  const ids = BY_UNIT[unit];
  const STUBBORN = ids[0];                     // the one word this learner never gets

  let now = T0, served = 0, stubbornServed = 0;
  for (let day = 0; day < 70; day++) {
    {
      const qs = buildSession(state, 0, { now, n: 10, filter, rng, newLimit: 8 });
      for (const q of qs) {
        served++;
        if (q.card.i === STUBBORN) stubbornServed++;
        const fails = q.card.i === STUBBORN;
        applyReview(state, {
          ts: now, card: q.card.i, track: 0,
          grade: fails ? 'again' : 'good', correct: fails ? 0 : 1,
        });
        now += 30e3;
      }
    }
    now = startOfDay(now) + DAY + 9 * 3600e3;
  }

  const stubborn = state.tracks[0].get(STUBBORN);
  eq(stubborn.interval, 0, 'a word answered Nochmal every time never gets an interval:');
  assert(stubborn.lapses > 20, `only ${stubborn.lapses} lapses recorded`);
  const share = stubbornServed / served;
  const evenShare = 1 / ids.length;
  assert(share > evenShare * 3,
    `the failed word got ${(share * 100).toFixed(1)}% of the questions, `
    + `an even split would be ${(evenShare * 100).toFixed(1)}%`);

  const others = ids.filter(i => i !== STUBBORN).map(i => state.tracks[0].get(i)).filter(Boolean);
  assert(others.length > 5, 'the rest of the unit should have been learned too');
  const matured = others.filter(isMature).length;
  assert(matured >= others.length * 0.6,
    `only ${matured} of ${others.length} known words reached ${MATURE_DAYS} days`);
  console.log(`        failed word served ${(share * 100).toFixed(1)}% of ${served} questions `
    + `(even split ${(evenShare * 100).toFixed(1)}%); ${matured}/${others.length} others matured`);
});

test('17. The reports count what they claim to count', () => {
  const state = freshState();
  const log = [];
  const unit = 0;
  const ids = BY_UNIT[unit];
  for (const [k, id] of ids.entries()) {
    const g = k % 4 === 0 ? 'again' : 'good';
    const row = { ts: T0 + k * 1000, card: id, track: 0, grade: g, correct: g === 'again' ? 0 : 1 };
    log.push(row);
    applyReview(state, row);
  }
  const sum = trackSummary(state, 0, T0 + DAY);
  eq(sum.total, DECK.length, 'the Erkennen track covers every card:');
  eq(sum.seen, ids.length, 'cards seen:');
  eq(sum.unseen, DECK.length - ids.length, 'cards never seen:');

  const ur = unitReport(state, log);
  eq(ur.length, UNITS.length, 'one row per unit:');
  eq(ur[unit].n, ids.length, 'answers counted for the unit:');
  const wrong = log.filter(r => !r.correct).length;
  assert(near(ur[unit].rate, (ids.length - wrong) / ids.length), 'accuracy for the unit');
  for (const row of ur) {
    assert(row.n >= 0 && (row.rate === null || (row.rate >= 0 && row.rate <= 1)), `${row.label}: odd rate`);
    assert(row.share >= 0 && row.share <= 1, `${row.label}: share out of range`);
  }

  const pr = posReport(state, log);
  eq(pr.reduce((n, p) => n + p.cards, 0), DECK.length, 'word classes cover the deck:');

  const hard = hardest(state, log, 10);
  assert(hard.length > 0 && hard.every(h => h.wrong > 0), 'the hardest list holds only failures');
  assert(hard[0].wrong >= hard[hard.length - 1].wrong, 'the hardest list is sorted');

  const hist = historyByDay(log.map(r => ({ ...r, ts: Date.now() - 1000 })), 7);
  eq(hist.length, 1, 'all of those answers fall on one day:');
  eq(hist[0].n, log.length, 'and all of them are counted:');
  eq(streak([{ ts: Date.now() }]), 1, 'studying today is a one-day streak:');
  eq(streak([]), 0, 'no answers, no streak:');
});

test('18. Search finds a card from either side, umlauts and case aside', () => {
  const card = DECK.find(c => /ü|ä|ö/.test(c.de));
  assert(card, 'the test needs a card with an umlaut');
  const hits = search(card.de);
  assert(hits.some(c => c.i === card.i), `search missed ${card.de}`);
  const folded = search(card.de.replace(/ü/g, 'ue').replace(/ä/g, 'ae').replace(/ö/g, 'oe'));
  assert(folded.some(c => c.i === card.i), `search missed ${card.de} when typed without umlauts`);
  const byEnglish = search(DECK[0].en.split(/[;,]/)[0].trim());
  assert(byEnglish.length > 0, 'search must work on the English side too');
  eq(search('').length, 0, 'an empty query finds nothing:');
  assert(search('zzzzqqq').length === 0, 'a nonsense query finds nothing');
});


/* ===========================================================================
 * 19-21. The swipe, and what a left swipe is worth.
 * ======================================================================== */
test('19. A swipe left and a swipe right each mean exactly one thing', () => {
  eq(SWIPE_LEFT, 'again', 'left is the Nochmal grade:');
  eq(SWIPE_RIGHT, 'good', 'right is the Gut grade:');

  const state = freshState();
  const [a, b] = trackPool(0);

  applyReview(state, { ts: T0, card: a, track: 0, grade: SWIPE_LEFT, correct: 0 });
  const left = getCardState(state, 0, a);
  eq(left.interval, 0, 'a word you did not know is due again today:');
  eq(left.lapses, 1, 'and it is counted as a miss:');
  eq(left.due, T0, 'due immediately:');
  assert(left.ease < EASE_START, 'a miss lowers the ease');

  applyReview(state, { ts: T0, card: b, track: 0, grade: SWIPE_RIGHT, correct: 1 });
  const right = getCardState(state, 0, b);
  assert(right.interval >= 1, 'a word you knew moves at least a day away');
  eq(right.lapses, 0, 'and is not counted as a miss:');
  assert(right.due > T0, 'so it is not due again today');

  eq(weakness(state, 0, a), 1, 'the left swipe is the weakness:');
  eq(weakness(state, 0, b), 0, 'the right swipe is not:');
  eq(weakness(state, 1, a), 0, 'and weakness is per track:');
});

test('20. Words swiped left are collected, sorted and can be drilled alone', () => {
  const state = freshState();
  const pool = trackPool(0);
  const [one, two, three, known] = pool;

  for (let k = 0; k < 3; k++) {
    applyReview(state, { ts: T0 + k, card: two, track: 0, grade: SWIPE_LEFT, correct: 0 });
  }
  applyReview(state, { ts: T0, card: one, track: 0, grade: SWIPE_LEFT, correct: 0 });
  applyReview(state, { ts: T0, card: three, track: 0, grade: SWIPE_LEFT, correct: 0 });
  applyReview(state, { ts: T0, card: known, track: 0, grade: SWIPE_RIGHT, correct: 1 });

  const weak = weakCards(state, 0);
  eq(weak.length, 3, 'only the words swiped left are weaknesses:');
  eq(weak[0], two, 'worst first:');
  assert(!weak.includes(known), 'a word you knew is not a weakness');

  // the Schwächen drill shows those and nothing else
  const filter = makeWeakFilter(state, 0);
  const qs = buildSession(state, 0, { now: T0 + 60e3, n: 10, filter, newLimit: 20 });
  assert(qs.length > 0, 'the drill must produce cards');
  const allowed = new Set(weak);
  for (const q of qs) {
    assert(allowed.has(q.card.i), `${q.card.de} is not one of the weak words`);
  }
  eq(makeWeakFilter(freshState(), 0), null, 'nothing missed yet means no drill filter:');
});

test('21. A missed word jumps the queue, but only so far', () => {
  const state = freshState();
  const pool = trackPool(1);
  const missed = pool[0], older = pool[1], same = pool[2];

  // all three are due; `missed` has been forgotten twice
  state.tracks[1].set(missed, { ease: 2.0, interval: 2, reps: 4, lapses: 2,
                                due: T0 - 1 * DAY, last: T0 });
  state.tracks[1].set(same, { ease: 2.5, interval: 2, reps: 2, lapses: 0,
                              due: T0 - 1 * DAY, last: T0 });
  state.tracks[1].set(older, { ease: 2.5, interval: 2, reps: 2, lapses: 0,
                               due: T0 - 3 * DAY, last: T0 });

  const due = dueCards(state, 1, T0);
  assert(due.indexOf(missed) < due.indexOf(same),
    'between two cards due at the same moment, the forgotten one comes first');
  assert(due.indexOf(older) < due.indexOf(missed),
    'but a card due two days longer still comes before it');

  // the boost is bounded: 50 misses cannot beat a card due a month longer
  state.tracks[1].set(missed, { ease: 1.3, interval: 0, reps: 60, lapses: 50,
                                due: T0 - 1 * DAY, last: T0 });
  state.tracks[1].set(older, { ease: 2.5, interval: 2, reps: 2, lapses: 0,
                               due: T0 - 30 * DAY, last: T0 });
  const due2 = dueCards(state, 1, T0);
  assert(due2.indexOf(older) < due2.indexOf(missed),
    'the queue jump is capped, so nothing can monopolise the session');
  assert(5 * WEAK_BOOST <= 3 * DAY, 'the cap stays within a few days');

  // and the app brings a missed card back inside the same round
  assert(WEAK_REQUEUE_GAP >= 1 && WEAK_REQUEUE_GAP <= 6,
    'a missed card comes back a few cards later, not immediately or at the end');
  assert(WEAK_MAX_RETURNS >= 1 && WEAK_MAX_RETURNS <= 3,
    'but a single card cannot take over the round');
});

console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen\n`);
if (failed) {
  for (const [n, m] of failures) console.log(`FEHLER: ${n}\n  ${m}`);
  process.exit(1);
}

/* A sample of what the app actually serves, for eyeballing. */
const rng = mulberry32(Date.now() % 1e6);
for (const track of [0, 1, 2]) {
  console.log(`Beispiel — ${['Erkennen', 'Bilden', 'Artikel'][track]}:\n`);
  for (const q of buildSession(freshState(), track, { n: 3, rng })) {
    console.log(`  ${q.prompt}`);
    console.log(`      → ${q.answer}${q.card.note ? '   (' + q.card.note + ')' : ''}`);
  }
  console.log('');
}
