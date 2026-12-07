/* app.js — the four screens.
 *
 * The whole study loop is one gesture: drag the top card left if the word did
 * not come, right if it did. Either way the card turns over and shows what it
 * means, because the moment you have just admitted you don't know something is
 * the moment you want to see the answer.
 *
 * Everything lives in localStorage and the word list ships with the app, so
 * every screen works in aeroplane mode and nothing is ever fetched.
 */

import {
  DECK, UNITS, SOURCES, POS_LABEL, BY_UNIT, BY_POS, GENDER_CARDS,
  TRACKS, TRACK_SHORT, TRACK_LABEL, SESSION_LENGTH,
  SWIPE_LEFT, SWIPE_RIGHT, WEAK_REQUEUE_GAP, WEAK_MAX_RETURNS,
  store, rebuildState, buildSession, check, applyReview, getCardState,
  trackSummary, unitReport, posReport, historyByDay, streak,
  makeFilter, makeWeakFilter, weakCards, weakness, search,
  isSeen, isMature, MATURE_DAYS,
} from './engine.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Shown in Settings so you can tell which build an installed copy is
   serving. Keep in step with CACHE in sw.js. */
const APP_VERSION = 'v2';

const FLY_MS = 320;          // how long a card takes to leave the screen
const AUTOHIDE_MS = 1150;    // a card you knew moves on by itself

const app = {
  reviews: store.loadReviews(),
  settings: store.loadSettings(),
  state: null,
  queue: [],
  i: 0,
  done: 0,
  hits: 0,
  misses: [],
  phase: 'front',            // front → flipped → gone
  busy: false,
  autoTimer: null,
  shownAt: 0,
};
app.state = rebuildState(app.reviews);

const currentTrack = () => {
  const t = Number(app.settings.track);
  return Number.isInteger(t) && t >= 0 && t < TRACKS.length ? t : 0;
};
const typingOn = () => !!app.settings.typing && currentTrack() === 1;

/* ===========================================================================
 * Building a session
 * ======================================================================== */
function sessionFilter() {
  const track = currentTrack();
  const base = makeFilter(app.settings);
  if (!app.settings.weakOnly) return base;
  const weak = makeWeakFilter(app.state, track, base);
  return weak || base;                     // nothing missed yet: study normally
}

function startSession() {
  const track = currentTrack();
  clearTimeout(app.autoTimer);
  app.queue = buildSession(app.state, track, {
    now: Date.now(), n: SESSION_LENGTH, filter: sessionFilter(),
    newLimit: app.settings.newPerDay ?? undefined,
  });
  app.i = 0;
  app.done = 0;
  app.hits = 0;
  app.misses = [];
  app.busy = false;
  app.phase = 'front';

  $('weak-banner').hidden = !app.settings.weakOnly;
  $('summary').hidden = true;
  $('question').hidden = false;

  if (!app.queue.length) {
    $('question').hidden = true;
    $('summary').hidden = false;
    $('score').textContent = app.settings.weakOnly
      ? 'Keine Schwächen übrig.'
      : 'Keine Karten für diese Auswahl.';
    $('moved').textContent = app.settings.weakOnly
      ? 'Du hast noch nichts nach links gewischt — oder alles davon schon wieder gekonnt.'
      : 'In den Einstellungen sind alle Wortarten oder alle Lektionen abgewählt. '
        + 'Wähle mindestens eine aus.';
    return;
  }
  renderStack();
}

/* ===========================================================================
 * The stack
 *
 * Three cards are in the DOM: the live one and two behind it for depth. Only
 * the live one listens to a pointer.
 * ======================================================================== */
function renderStack() {
  const stack = $('stack');
  stack.textContent = '';
  const upto = Math.min(app.queue.length, app.i + 3);
  // deepest first, so the live card is painted last and sits on top
  for (let k = upto - 1; k >= app.i; k--) {
    stack.appendChild(buildCard(app.queue[k], k - app.i));
  }
  const live = stack.querySelector('.card[data-depth="0"]');
  if (live) attachDrag(live, app.queue[app.i]);

  app.phase = 'front';
  app.busy = false;
  $('miss').hidden = false;
  $('hit').hidden = false;
  $('next-card').hidden = true;

  const q = app.queue[app.i];
  const seen = isSeen(getCardState(app.state, q.track, q.card.i));
  $('counter').textContent = `${app.done + 1} von ${app.queue.length}`
    + (q.again ? ' · nochmal' : seen ? '' : ' · neu');
  $('scope').textContent = scopeLabel();
  $('progress-bar').style.width = `${(app.done / app.queue.length) * 100}%`;

  if (typingOn()) setTimeout(() => stack.querySelector('.card-input')?.focus(), 30);
  app.shownAt = performance.now();
}

function buildCard(q, depth) {
  const el = document.createElement('article');
  el.className = 'card';
  el.dataset.depth = String(depth);
  el.style.transform = cardTransform(0, 0, false, depth);

  const kind = q.track === 0 ? 'Was heißt das?'
    : q.track === 1 ? 'Wie heißt das auf Deutsch?'
    : 'Welcher Artikel?';

  const front = document.createElement('div');
  front.className = 'face front';
  front.innerHTML = '<span class="tint left"></span><span class="tint right"></span>'
    + `<p class="kind">${kind}</p>
    <p class="word">${esc(q.prompt)}</p>`
    + (depth === 0 && typingOn()
      ? '<input class="card-input" type="text" inputmode="text" autocapitalize="off" '
        + 'autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Antwort auf Deutsch">'
      : '')
    + (depth === 0
      ? '<p class="swipe-hint">← wusste ich nicht &nbsp;·&nbsp; kenn ich →</p>'
      : '');

  const back = document.createElement('div');
  back.className = 'face back';
  back.innerHTML = '<p class="card-verdict"></p>'
    + `<p class="word-small">${esc(q.track === 1 ? q.prompt : q.card.de)}</p>`
    + `<p class="meaning${sizeClass(q.track === 2 ? q.card.de : backText(q))}">`
    + `${backMeaning(q)}</p>`
    + '<p class="card-note"></p>'
    + `<p class="card-origin">${esc(q.card.pos_label)} · ${esc(q.card.unit)} · ${esc(q.card.source)}</p>`;

  const stampL = document.createElement('span');
  stampL.className = 'stamp left';
  stampL.textContent = 'Nochmal';
  const stampR = document.createElement('span');
  stampR.className = 'stamp right';
  stampR.textContent = 'Kenn ich';

  el.append(front, back, stampL, stampR);
  return el;
}

/** Long compounds get a smaller size so they still fit the card. */
function sizeClass(text) {
  const n = String(text).length;
  return n > 30 ? ' very-long' : n > 17 ? ' long' : '';
}

function backText(q) {
  return q.track === 1 ? q.card.de : q.card.en;
}

function backMeaning(q) {
  const c = q.card;
  if (q.track === 2) return `<span class="gender">${esc(c.gender)}</span> ${esc(c.bare)}`;
  if (q.track === 1) return esc(c.de);
  return esc(c.en);
}

function cardTransform(dx, dy, flipped, depth = 0) {
  if (depth === 1) return 'translateY(14px) scale(.953)';
  if (depth >= 2) return 'translateY(28px) scale(.906)';
  const rot = dx / 18;
  return `translate3d(${dx}px, ${dy}px, 0) rotate(${rot}deg)`
    + (flipped ? ' rotateY(180deg)' : '');
}

function scopeLabel() {
  const s = app.settings;
  const parts = [TRACK_SHORT[currentTrack()]];
  if (s.weakOnly) parts.push('Schwächen');
  if (s.units && s.units.length && s.units.length < UNITS.length) {
    parts.push(s.units.length === 1 ? UNITS[s.units[0]][0] : `${s.units.length} Lektionen`);
  }
  if (s.pos && s.pos.length && s.pos.length < POS_LABEL.length) {
    parts.push(s.pos.length === 1 ? POS_LABEL[s.pos[0]] : `${s.pos.length} Wortarten`);
  }
  return parts.join(' · ');
}

/* ===========================================================================
 * Dragging
 * ======================================================================== */
function attachDrag(el, q) {
  let startX = 0, startY = 0, dx = 0, dy = 0, active = false, id = null;
  let trail = [];                       // recent positions, for the flick test
  const stamps = {
    left: el.querySelector('.stamp.left'), right: el.querySelector('.stamp.right'),
    tintL: el.querySelector('.tint.left'), tintR: el.querySelector('.tint.right'),
  };
  const threshold = () => Math.min(100, Math.max(58, el.offsetWidth * 0.28));
  /* A quick flick should count even when the card has not travelled far —
     that is how a thumb actually behaves on a phone. */
  const flicked = () => {
    const now = performance.now();
    const old = trail.find(p => now - p.t < 90) || trail[0];
    if (!old || now - old.t < 8) return false;
    const v = (dx - old.x) / (now - old.t);        // px per ms
    return Math.abs(v) > 0.45 && Math.abs(dx) > 26 && Math.sign(v) === Math.sign(dx);
  };

  const paint = () => {
    const p = Math.min(1, Math.abs(dx) / threshold());
    el.style.transform = cardTransform(dx, dy, app.phase === 'flipped');
    stamps.left.style.opacity = dx < 0 ? p : 0;
    stamps.right.style.opacity = dx > 0 ? p : 0;
    stamps.tintL.style.opacity = dx < 0 ? p * 0.8 : 0;
    stamps.tintR.style.opacity = dx > 0 ? p * 0.8 : 0;
  };
  const reset = () => {
    el.style.transform = cardTransform(0, 0, app.phase === 'flipped');
    for (const s of Object.values(stamps)) s.style.opacity = 0;
  };

  el.addEventListener('pointerdown', e => {
    if (app.busy) return;
    if (e.target.closest('.card-input')) return;      // typing, not swiping
    id = e.pointerId;
    startX = e.clientX; startY = e.clientY;
    dx = dy = 0;
    trail = [{ x: 0, t: performance.now() }];
    active = true;
    el.classList.add('dragging');
    try { el.setPointerCapture(id); } catch { /* older browsers */ }
  });

  el.addEventListener('pointermove', e => {
    if (!active || e.pointerId !== id) return;
    dx = e.clientX - startX;
    dy = (e.clientY - startY) * 0.35;
    trail.push({ x: dx, t: performance.now() });
    if (trail.length > 12) trail.shift();
    if (Math.abs(dx) > 6) e.preventDefault();
    paint();
  });

  const finish = e => {
    if (!active || (e && e.pointerId !== id)) return;
    active = false;
    el.classList.remove('dragging');
    const far = Math.abs(dx) > threshold() || flicked();
    const dir = dx < 0 ? 'left' : 'right';
    dx = dy = 0;
    if (!far) { reset(); return; }
    if (app.phase === 'flipped') { dismiss(dir); return; }   // swipe it away
    answer(dir);
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);

  // tapping a turned-over card moves on
  // A drag that commits also fires a click; ignore the one that belongs to
  // the swipe itself, or the answer would flash past unread.
  el.addEventListener('click', e => {
    if (app.phase !== 'flipped' || app.busy) return;
    if (e.target.closest('.card-input')) return;
    if (Date.now() - (app.flippedAt || 0) < 400) return;
    dismiss(app.lastDir || 'right');
  });
}

/* ===========================================================================
 * Answering
 * ======================================================================== */
function answer(dir, typed = null) {
  if (app.phase !== 'front' || app.busy) return;
  const q = app.queue[app.i];
  const el = $('stack').querySelector('.card[data-depth="0"]');
  if (!el) return;

  const missed = dir === 'left';
  app.lastDir = dir;
  const gradeKey = missed ? SWIPE_LEFT : SWIPE_RIGHT;

  const row = {
    ts: Date.now(), card: q.card.i, track: q.track, grade: gradeKey,
    given: typed == null ? '' : String(typed),
    correct: missed ? 0 : 1,
    ms: Math.round(performance.now() - app.shownAt),
  };
  app.reviews.push(row);
  applyReview(app.state, row);
  store.saveReviews(app.reviews);

  if (missed) {
    app.misses.push(q.card);
    requeue(q);
  } else {
    app.hits++;
  }

  // turn the card over
  app.phase = 'flipped';
  app.flippedAt = Date.now();
  const verdict = el.querySelector('.card-verdict');
  verdict.textContent = missed ? 'Nochmal ansehen' : 'Gewusst';
  verdict.className = 'card-verdict ' + (missed ? 'miss' : 'hit');
  const note = el.querySelector('.card-note');
  const hint = app.settings.notes && q.card.note ? q.card.note : '';
  const typedLine = missed && typed && typed.trim()
    ? `getippt: ${typed.trim()}` : '';
  note.textContent = [hint, typedLine].filter(Boolean).join(' · ');
  note.hidden = !note.textContent;

  el.querySelector('.face.back').classList.add(missed ? 'miss' : 'hit');
  el.style.transform = cardTransform(0, 0, true);
  for (const s of el.querySelectorAll('.stamp, .tint')) s.style.opacity = 0;

  $('miss').hidden = true;
  $('hit').hidden = true;
  $('next-card').hidden = false;

  clearTimeout(app.autoTimer);
  if (!missed) app.autoTimer = setTimeout(() => dismiss('right'), AUTOHIDE_MS);
}

/** A word you did not know comes back a few cards later, not at the end. */
function requeue(q) {
  const returns = (q.returns || 0) + 1;
  if (returns > WEAK_MAX_RETURNS) return;
  const copy = { ...q, returns, again: true };
  const at = Math.min(app.i + WEAK_REQUEUE_GAP + 1, app.queue.length);
  app.queue.splice(at, 0, copy);
}

function dismiss(dir) {
  if (app.phase !== 'flipped' || app.busy) return;
  app.busy = true;
  clearTimeout(app.autoTimer);
  const el = $('stack').querySelector('.card[data-depth="0"]');
  if (el) {
    const sign = dir === 'left' ? -1 : 1;
    el.classList.add('gone');
    el.style.transform = `translate3d(${sign * 140}%, -24px, 0) rotate(${sign * 18}deg) rotateY(180deg)`;
  }
  setTimeout(() => {
    app.i++;
    app.done++;
    if (app.i < app.queue.length) renderStack();
    else finishSession();
  }, FLY_MS);
}

function finishSession() {
  $('progress-bar').style.width = '100%';
  $('counter').textContent = 'fertig';
  $('question').hidden = true;
  $('summary').hidden = false;

  const track = currentTrack();
  const sum = trackSummary(app.state, track, Date.now(), app.settings.newPerDay);
  $('score').textContent = `${app.hits} von ${app.done} gewusst`;

  const unique = [...new Set(app.misses.map(c => c.de))];
  const parts = [];
  if (unique.length) {
    parts.push(`Nach links gewischt: ${unique.slice(0, 4).join(', ')}`
      + (unique.length > 4 ? ` und ${unique.length - 4} weitere` : '')
      + '. Die kommen jetzt häufiger dran.');
  } else {
    parts.push('Keine Karte nach links gewischt.');
  }
  parts.push(`${TRACK_SHORT[track]}: ${sum.mature} von ${sum.total} sitzen sicher, `
    + `${sum.due} sind fällig, ${sum.newLeft} neue sind heute noch frei.`);
  $('moved').textContent = parts.join(' ');
  $('again').focus();
  renderWeak();
}

/* buttons and keyboard do exactly what the two gestures do */
$('miss').addEventListener('click', () => answer('left'));
$('hit').addEventListener('click', () => answer('right'));
$('next-card').addEventListener('click', () => dismiss(app.lastDir || 'right'));
$('again').addEventListener('click', startSession);
$('weak-exit').addEventListener('click', () => {
  app.settings.weakOnly = false;
  store.saveSettings(app.settings);
  startSession();
});

$('stack').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList.contains('card-input')) {
    e.preventDefault();
    submitTyped(e.target);
  }
});
$('stack').addEventListener('submit', e => e.preventDefault());

function submitTyped(input) {
  if (app.phase !== 'front' || app.busy) return;
  const q = app.queue[app.i];
  const res = check(input.value, q);
  input.readOnly = true;
  answer(res.correct ? 'right' : 'left', input.value);
}

document.addEventListener('keydown', e => {
  if ($('settings').open) return;
  if (!$('screen-study').classList.contains('active')) return;
  if (!$('summary').hidden) {
    if (e.key === 'Enter') { e.preventDefault(); startSession(); }
    return;
  }
  if (e.target.classList?.contains('card-input')) return;
  if (app.phase === 'front') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); answer('left'); }
    if (e.key === 'ArrowRight') { e.preventDefault(); answer('right'); }
  } else if (app.phase === 'flipped') {
    if ([' ', 'Enter', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      dismiss(app.lastDir || 'right');
    }
  }
});

/* ===========================================================================
 * Schwächen
 * ======================================================================== */
function renderWeak() {
  const rows = [];
  for (const t of [0, 1, 2]) {
    for (const i of weakCards(app.state, t)) {
      rows.push({ card: DECK[i], track: t, misses: weakness(app.state, t, i),
                  state: app.state.tracks[t].get(i) });
    }
  }
  rows.sort((a, b) => b.misses - a.misses || a.card.de.localeCompare(b.card.de, 'de'));

  const words = new Set(rows.map(r => r.card.i)).size;
  const track = currentTrack();
  const inTrack = weakCards(app.state, track).length;

  const total = rows.reduce((n, r) => n + r.misses, 0);
  const one = words === 1;
  $('weak-lede').innerHTML = rows.length
    ? `<b>${words}</b> ${one ? 'Wort hast' : 'Wörter hast'} du nach links gewischt`
      + (total > words ? `, zusammen <b>${total}</b>-mal` : '') + '. '
      + (one ? 'Es drängelt sich' : 'Sie drängeln sich')
      + ' in der Warteschlange vor und '
      + (one ? 'kommt' : 'kommen')
      + ' dir in jeder Runde früher wieder unter die Finger.'
    : 'Noch nichts nach links gewischt. Was du nicht wusstest, sammelt sich hier — '
      + 'mit der Zahl, wie oft es dir schon entfallen ist.';

  $('weak-actions').innerHTML = inTrack
    ? `<button id="weak-drill" class="ghost" aria-pressed="${!!app.settings.weakOnly}">`
      + `Nur diese ${inTrack} üben (${TRACK_SHORT[track]})</button>`
    : '';
  $('weak-drill')?.addEventListener('click', () => {
    app.settings.weakOnly = !app.settings.weakOnly;
    store.saveSettings(app.settings);
    startSession();
    show('study');
  });

  if (!rows.length) { $('weak-list').innerHTML = ''; return; }
  $('weak-list').innerHTML = `<table class="cards"><thead><tr>
    <th>Wort</th><th>Bedeutung</th><th>Übung</th><th>Vergessen</th>
    </tr></thead><tbody>${rows.slice(0, 200).map(r => `<tr>
      <td class="de">${esc(r.card.de)}${r.card.note
        ? `<br><span class="note-row">${esc(r.card.note)}</span>` : ''}</td>
      <td class="en">${esc(r.card.en)}</td>
      <td class="meta">${esc(TRACK_SHORT[r.track])}</td>
      <td class="misses">${r.misses}&times;</td></tr>`).join('')}</tbody></table>`;
}

/* ===========================================================================
 * Fortschritt
 * ======================================================================== */
const pct = x => (x == null ? '—' : Math.round(x * 100) + '%');

function renderProgress() {
  const now = Date.now();

  $('track-cards').innerHTML = TRACKS.map((_, t) => {
    const s = trackSummary(app.state, t, now, app.settings.newPerDay);
    const mature = s.total ? (s.mature / s.total) * 100 : 0;
    const young = s.total ? (s.young / s.total) * 100 : 0;
    return `<div class="tcard">
      <h3>${esc(TRACK_LABEL[t])}</h3>
      <p class="big">${s.mature}<small> / ${s.total} sicher</small></p>
      <span class="bar"><i style="width:${mature}%"></i><i class="young" style="width:${young}%"></i></span>
      <ul>
        <li>fällig <b>${s.due}</b></li>
        <li>im Aufbau <b>${s.young}</b></li>
        <li>neu <b>${s.unseen}</b></li>
        <li>Schwächen <b>${weakCards(app.state, t).length}</b></li>
      </ul></div>`;
  }).join('');

  const hist = historyByDay(app.reviews, 60);
  const byDate = new Map(hist.map(h => [h.date, h]));
  const max = Math.max(10, ...hist.map(h => h.n));
  const days = [];
  for (let k = 59; k >= 0; k--) {
    const d = new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
    const h = byDate.get(d);
    const height = h ? Math.max(6, (h.n / max) * 100) : 4;
    days.push(`<span class="day${h ? '' : ' none'}" style="height:${height}%"
      title="${d}: ${h ? `${h.n} Karten, ${pct(h.rate)} gewusst` : 'nichts gelernt'}"></span>`);
  }
  $('history').innerHTML = days.join('');

  const pr = posReport(app.state, app.reviews);
  $('pos-table').innerHTML = `<table class="report"><tbody>${pr.map(p => {
    let mature = 0, slots = 0;
    for (const id of BY_POS[p.index]) for (const t of [0, 1, 2]) {
      if (t === 2 && !DECK[id].gender) continue;
      slots++;
      const s = app.state.tracks[t].get(id);
      if (s && isMature(s)) mature++;
    }
    const share = slots ? mature / slots : 0;
    return `<tr><th>${esc(p.label)}<small>${p.cards} Karten</small></th>
      <td class="barcell"><span class="bar"><i style="width:${share * 100}%"></i></span></td>
      <td class="num">${pct(share)}</td>
      <td class="num faint">${p.n ? pct(p.rate) + ' ✓' : '—'}</td></tr>`;
  }).join('')}</tbody></table>`;

  const ur = unitReport(app.state, app.reviews);
  $('unit-table').innerHTML = `<table class="report"><tbody>${ur.map(u =>
    `<tr><th>${esc(u.label)}<small>${esc(u.source)} · ${u.cards} Karten</small></th>
      <td class="barcell"><span class="bar"><i style="width:${u.share * 100}%"></i></span></td>
      <td class="num">${pct(u.share)}</td>
      <td class="num faint">${u.n ? pct(u.rate) + ' ✓' : '—'}</td></tr>`).join('')}</tbody></table>`;
}

/* ===========================================================================
 * Liste
 * ======================================================================== */
function renderList(query = '') {
  const cards = query ? search(query, 300) : DECK.slice(0, 300);
  $('list-note').textContent = query
    ? `${cards.length} Treffer${cards.length >= 300 ? ' (gekürzt)' : ''}.`
    : `${DECK.length} Karten aus beiden Dokumenten. Die ersten 300 stehen hier; `
      + 'suche nach einem Wort, um die ganze Liste zu durchsuchen.';
  if (!cards.length) {
    $('list').innerHTML = '<p class="empty">Nichts gefunden.</p>';
    return;
  }
  $('list').innerHTML = `<table class="cards"><tbody>${cards.map(c => {
    const st = [0, 1, 2].map(t => {
      if (t === 2 && !c.gender) return null;
      const s = app.state.tracks[t].get(c.i);
      return s && isSeen(s) ? (isMature(s) ? '●' : '◐') : '○';
    }).filter(Boolean).join('');
    return `<tr>
      <td class="de">${esc(c.de)}${c.note ? `<br><span class="note-row">${esc(c.note)}</span>` : ''}</td>
      <td class="en">${esc(c.en)}</td>
      <td class="meta">${esc(c.unit)}<br>${st}</td></tr>`;
  }).join('')}</tbody></table>`;
}

/* ===========================================================================
 * Navigation, Einstellungen, Installation
 * ======================================================================== */
function show(screen) {
  for (const el of document.querySelectorAll('.screen')) el.classList.remove('active');
  $(`screen-${screen}`).classList.add('active');
  for (const t of document.querySelectorAll('.tab'))
    t.setAttribute('aria-selected', String(t.dataset.screen === screen));
  if (screen === 'progress') renderProgress();
  if (screen === 'weak') renderWeak();
  if (screen === 'list') renderList($('search').value.trim());
}

for (const t of document.querySelectorAll('.tab')) {
  t.addEventListener('click', () => show(t.dataset.screen));
}

for (const b of document.querySelectorAll('.track')) {
  b.addEventListener('click', () => {
    app.settings.track = Number(b.dataset.track);
    store.saveSettings(app.settings);
    syncTrackButtons();
    startSession();
  });
}
function syncTrackButtons() {
  for (const b of document.querySelectorAll('.track'))
    b.setAttribute('aria-selected', String(Number(b.dataset.track) === currentTrack()));
}

$('search').addEventListener('input', e => renderList(e.target.value.trim()));

function buildFilters() {
  const posSel = new Set(app.settings.pos || []);
  $('pos-filter').innerHTML = POS_LABEL.map((label, i) =>
    `<button class="chip" data-pos="${i}" aria-pressed="${posSel.has(i)}">
       ${esc(label)}<span class="n">${BY_POS[i].length}</span></button>`).join('');

  const unitSel = new Set(app.settings.units || []);
  $('unit-filter').innerHTML = UNITS.map(([label, src], i) =>
    `<button class="chip" data-unit="${i}" aria-pressed="${unitSel.has(i)}"
       title="${esc(SOURCES[src])}">${esc(label)}<span class="n">${BY_UNIT[i].length}</span></button>`).join('');
}

function toggleChip(btn, key) {
  const idx = Number(btn.dataset[key]);
  const field = key === 'pos' ? 'pos' : 'units';
  const set = new Set(app.settings[field] || []);
  if (set.has(idx)) set.delete(idx); else set.add(idx);
  app.settings[field] = set.size ? [...set].sort((a, b) => a - b) : null;
  btn.setAttribute('aria-pressed', String(set.has(idx)));
  store.saveSettings(app.settings);
}

$('pos-filter').addEventListener('click', e => {
  const b = e.target.closest('.chip');
  if (b) toggleChip(b, 'pos');
});
$('unit-filter').addEventListener('click', e => {
  const b = e.target.closest('.chip');
  if (b) toggleChip(b, 'unit');
});
$('units-all').addEventListener('click', () => {
  app.settings.units = null;
  store.saveSettings(app.settings);
  buildFilters();
});
$('units-none').addEventListener('click', () => {
  app.settings.units = [0];
  store.saveSettings(app.settings);
  buildFilters();
});

let settingsSnapshot = '';
$('settings-open').addEventListener('click', () => {
  settingsSnapshot = JSON.stringify(app.settings);
  $('notes-toggle').checked = !!app.settings.notes;
  $('typing-toggle').checked = !!app.settings.typing;
  $('new-per-day').value = app.settings.newPerDay ?? 12;
  $('new-value').textContent = $('new-per-day').value;
  buildFilters();

  const days = new Set(app.reviews.map(r => new Date(r.ts).toISOString().slice(0, 10))).size;
  const right = app.reviews.filter(r => r.correct).length;
  const acc = app.reviews.length ? Math.round(100 * right / app.reviews.length) : 0;
  const s = streak(app.reviews);
  $('stats').textContent = `${app.reviews.length.toLocaleString('de')} Karten an `
    + `${days} Tag${days === 1 ? '' : 'en'}, ${acc}% gewusst. `
    + `Serie: ${s} Tag${s === 1 ? '' : 'e'}.`;
  const sw = navigator.serviceWorker?.controller ? 'offline verfügbar' : 'noch nicht gespeichert';
  $('build').textContent = `${DECK.length} Karten · ${GENDER_CARDS.length} mit Artikel · `
    + `Build ${APP_VERSION} — ${sw}.`;
  $('settings').showModal();
});

$('notes-toggle').addEventListener('change', e => {
  app.settings.notes = e.target.checked;
  store.saveSettings(app.settings);
});
$('typing-toggle').addEventListener('change', e => {
  app.settings.typing = e.target.checked;
  store.saveSettings(app.settings);
});
$('new-per-day').addEventListener('input', e => {
  app.settings.newPerDay = Number(e.target.value);
  $('new-value').textContent = e.target.value;
  store.saveSettings(app.settings);
});
// Only start over when something that changes the session actually changed.
$('settings').addEventListener('close', () => {
  if (JSON.stringify(app.settings) !== settingsSnapshot) startSession();
});

$('export').addEventListener('click', () => {
  const blob = new Blob([store.exportAll()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `vokabeln-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const n = store.importAll(await file.text());
    app.reviews = store.loadReviews();
    app.settings = store.loadSettings();
    app.state = rebuildState(app.reviews);
    syncTrackButtons();
    renderProgress(); renderWeak(); renderList($('search').value.trim()); startSession();
    alert(`${n} Karten geladen.`);
  } catch (err) {
    alert(`Diese Datei konnte nicht gelesen werden: ${err.message}`);
  }
  e.target.value = '';
});

$('reset').addEventListener('click', () => {
  if (!confirm('Den ganzen Lernverlauf löschen und von vorne anfangen? '
    + 'Das kann nicht rückgängig gemacht werden.')) return;
  app.reviews = [];
  store.saveReviews([]);
  app.state = rebuildState([]);
  renderProgress(); renderWeak(); renderList(''); startSession();
});

/* Installation — Chrome feuert das, sobald die PWA-Kriterien erfüllt sind. */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  $('install').hidden = false;
});
$('install').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('install').hidden = true;
});
window.addEventListener('appinstalled', () => { $('install').hidden = true; });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err =>
      console.warn('service worker nicht registriert:', err.message));
  });
}

/* ─────────────────────────────── los geht's ────────────────────────────── */
const wanted = new URLSearchParams(location.search).get('screen');
syncTrackButtons();
renderProgress();
renderWeak();
renderList('');
startSession();
if (wanted && ['study', 'weak', 'progress', 'list'].includes(wanted)) show(wanted);
