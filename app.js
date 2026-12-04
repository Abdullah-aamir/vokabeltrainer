/* app.js — the three screens.
 *
 * Everything lives in localStorage and the word list ships with the app, so
 * every screen works in aeroplane mode and nothing is ever fetched.
 */

import {
  DECK, UNITS, SOURCES, POS_LABEL, BY_UNIT, BY_POS, GENDER_CARDS,
  TRACKS, TRACK_SHORT, TRACK_LABEL, GRADES, SESSION_LENGTH,
  store, rebuildState, buildSession, check, applyReview, getCardState,
  trackSummary, unitReport, posReport, hardest, historyByDay, streak,
  makeFilter, search, trackPool, isSeen, isMature, MATURE_DAYS,
} from './engine.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Shown in Settings so you can tell which build an installed copy is
   serving. Keep in step with CACHE in sw.js. */
const APP_VERSION = 'v1';

const app = {
  reviews: store.loadReviews(),
  settings: store.loadSettings(),
  state: null,
  queue: [],
  i: 0,
  revealed: false,
  shownAt: 0,
  right: 0,
  answered: 0,
  verdicts: [],
};
app.state = rebuildState(app.reviews);

/* ===========================================================================
 * Lernen
 * ======================================================================== */
function currentTrack() {
  const t = Number(app.settings.track);
  return Number.isInteger(t) && t >= 0 && t < TRACKS.length ? t : 0;
}

function startSession() {
  const track = currentTrack();
  app.queue = buildSession(app.state, track, {
    now: Date.now(), n: SESSION_LENGTH, filter: makeFilter(app.settings),
    newLimit: app.settings.newPerDay ?? undefined,
  });
  app.i = 0;
  app.right = 0;
  app.answered = 0;
  app.verdicts = [];
  $('summary').hidden = true;
  $('question').hidden = false;
  if (!app.queue.length) {
    $('question').hidden = true;
    $('summary').hidden = false;
    $('score').textContent = 'Keine Karten für diese Auswahl.';
    $('moved').textContent = 'In den Einstellungen sind alle Wortarten oder '
      + 'alle Lektionen abgewählt. Wähle mindestens eine aus.';
    $('again').textContent = 'Nochmal versuchen';
    return;
  }
  $('again').innerHTML = 'Weiterlernen <kbd>Enter</kbd>';
  showCard();
}

function showCard() {
  const q = app.queue[app.i];
  app.revealed = false;

  $('prompt-kind').textContent = q.track === 0 ? 'Was heißt das?'
    : q.track === 1 ? 'Wie heißt das auf Deutsch?'
    : 'Welcher Artikel?';
  $('prompt').textContent = q.prompt;

  const input = $('answer');
  input.value = '';
  input.className = 'answer';
  input.readOnly = false;
  $('answer-form').hidden = !q.typed;

  const choices = $('choices');
  choices.hidden = q.track !== 2;
  if (q.track === 2) {
    choices.innerHTML = q.choices.map(c =>
      `<button class="choice" data-choice="${c}">${c}</button>`).join('');
  }

  $('reveal').hidden = true;
  $('grades').hidden = true;
  $('show').hidden = false;
  $('show').textContent = q.typed ? 'Prüfen' : q.track === 2 ? 'Aufgeben' : 'Umdrehen';

  const seen = isSeen(getCardState(app.state, q.track, q.card.i));
  $('counter').textContent = `${app.i + 1} von ${app.queue.length}`
    + (seen ? '' : ' · neu');
  $('scope').textContent = scopeLabel();
  $('progress-bar').style.width = `${(app.i / app.queue.length) * 100}%`;

  if (q.typed) setTimeout(() => input.focus(), 0);
  app.shownAt = performance.now();
}

function scopeLabel() {
  const s = app.settings;
  const parts = [TRACK_SHORT[currentTrack()]];
  if (s.units && s.units.length && s.units.length < UNITS.length) {
    parts.push(s.units.length === 1 ? UNITS[s.units[0]][0] : `${s.units.length} Lektionen`);
  }
  if (s.pos && s.pos.length && s.pos.length < POS_LABEL.length) {
    parts.push(s.pos.length === 1 ? POS_LABEL[s.pos[0]] : `${s.pos.length} Wortarten`);
  }
  return parts.join(' · ');
}

/** Reveal the answer. `given` is what was typed or tapped, if anything. */
function reveal(given) {
  if (app.revealed) return;
  const q = app.queue[app.i];
  app.revealed = true;

  const res = given == null || given === ''
    ? { correct: false, kind: 'empty' }
    : check(given, q);
  q.result = res;
  q.given = given == null ? '' : String(given);
  q.ms = Math.round(performance.now() - app.shownAt);

  if (q.typed) {
    const input = $('answer');
    input.readOnly = true;
    if (given) input.className = 'answer ' + (res.correct ? 'right' : 'wrong');
  }
  if (q.track === 2) {
    for (const b of $('choices').querySelectorAll('.choice')) {
      b.disabled = true;
      if (b.dataset.choice === q.answer) b.classList.add('right');
      else if (b.dataset.choice === q.given) b.classList.add('wrong');
    }
  }

  const v = $('verdict');
  if (q.track === 0) {
    v.textContent = 'Lösung';
    v.className = 'verdict';
  } else {
    v.textContent = res.correct ? 'Richtig'
      : res.kind === 'empty' ? 'Nichts eingegeben'
      : res.kind === 'gender' ? 'Fast — falscher Artikel'
      : res.kind === 'junk' ? 'Kein Artikel'
      : 'Nicht ganz';
    v.className = 'verdict ' + (res.correct ? 'right' : 'wrong');
  }

  $('solution').innerHTML = solutionHtml(q);
  const note = app.settings.notes && q.card.note ? q.card.note : '';
  $('note').textContent = note;
  $('note').hidden = !note;
  $('origin').textContent = `${q.card.pos_label} · ${q.card.unit} · ${q.card.source}`;
  $('reveal').hidden = false;

  $('show').hidden = true;
  const grades = $('grades');
  grades.hidden = false;
  for (const b of grades.querySelectorAll('.grade')) b.classList.remove('suggest');
  const suggest = q.track === 0 ? null : (res.correct ? 'good' : 'again');
  if (suggest) grades.querySelector(`[data-grade="${suggest}"]`)?.classList.add('suggest');
}

function solutionHtml(q) {
  const c = q.card;
  if (q.track === 2) {
    return `<span class="gender">${esc(c.gender)}</span> ${esc(c.bare)}
            &nbsp;–&nbsp; ${esc(c.en)}`;
  }
  if (q.track === 1) {
    return `${esc(c.de)}`;
  }
  return `${esc(c.en)}`;
}

function grade(key) {
  if (!app.revealed) return;
  const q = app.queue[app.i];
  // Erkennen is self-graded: nothing was typed, so the grade is the only
  // honest record of whether the word was known. The other two tracks have a
  // real answer to compare against.
  const correct = q.track === 0
    ? (key === 'again' ? 0 : 1)
    : (q.result?.correct ? 1 : 0);
  const row = {
    ts: Date.now(), card: q.card.i, track: q.track, grade: key,
    given: q.given || '', correct, ms: q.ms || 0,
  };
  app.reviews.push(row);
  applyReview(app.state, row);
  store.saveReviews(app.reviews);

  app.answered++;
  if (key !== 'again') app.right++;
  app.verdicts.push({ card: q.card, key });

  // "Nochmal" means exactly that: the card returns later in this session.
  if (key === 'again' && app.queue.length < SESSION_LENGTH * 2) {
    app.queue.push({ ...q, result: undefined, given: undefined });
  }

  app.i++;
  renderProgress();
  if (app.i < app.queue.length) { showCard(); return; }
  finishSession();
}

function finishSession() {
  $('progress-bar').style.width = '100%';
  $('counter').textContent = 'fertig';
  $('question').hidden = true;
  $('summary').hidden = false;

  const track = currentTrack();
  const sum = trackSummary(app.state, track, Date.now(), app.settings.newPerDay);
  $('score').textContent = `${app.right} von ${app.answered} auf Anhieb gewusst`;
  const again = app.verdicts.filter(v => v.key === 'again').map(v => v.card.de);
  const parts = [];
  if (again.length) {
    parts.push('Nochmal ansehen: ' + again.slice(0, 4).join(', ')
      + (again.length > 4 ? ` und ${again.length - 4} weitere` : '') + '.');
  }
  parts.push(`${TRACK_SHORT[track]}: ${sum.mature} von ${sum.total} Karten sitzen sicher, `
    + `${sum.due} sind jetzt fällig, ${sum.newLeft} neue sind heute noch frei.`);
  $('moved').textContent = parts.join(' ');
  $('again').focus();
}

/* ===========================================================================
 * Fortschritt
 * ======================================================================== */
function pct(x) { return x == null ? '—' : Math.round(x * 100) + '%'; }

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
      title="${d}: ${h ? `${h.n} Antworten, ${pct(h.rate)} richtig` : 'nichts gelernt'}"></span>`);
  }
  $('history').innerHTML = days.join('');

  const pr = posReport(app.state, app.reviews);
  $('pos-table').innerHTML = `<table class="report"><tbody>${pr.map(p => {
    const ids = BY_POS[p.index];
    let mature = 0, slots = 0;
    for (const id of ids) for (const t of [0, 1, 2]) {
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

  const hard = hardest(app.state, app.reviews, 40);
  if (!hard.length) {
    $('hardest').innerHTML = '<p class="empty">Noch keine Fehler.</p>';
  } else {
    $('hardest').innerHTML = `<table class="cards"><thead><tr>
      <th>Karte</th><th>Bedeutung</th><th>Übung</th><th>Fehler</th>
      </tr></thead><tbody>${hard.map(h => `<tr>
        <td class="de">${esc(h.cardData.de)}</td>
        <td class="en">${esc(h.cardData.en)}</td>
        <td class="meta">${esc(TRACK_SHORT[h.track])}</td>
        <td class="wrong">${h.wrong}&times;</td></tr>`).join('')}</tbody></table>`;
  }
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
  if (screen === 'list') renderList($('search').value.trim());
  if (screen === 'study' && app.queue.length && !$('question').hidden) {
    const q = app.queue[app.i];
    if (q?.typed && !app.revealed) $('answer').focus();
  }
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

$('show').addEventListener('click', () => {
  const q = app.queue[app.i];
  reveal(q.typed ? $('answer').value : null);
});

$('answer-form').addEventListener('submit', e => {
  e.preventDefault();
  if (app.revealed) return;
  reveal($('answer').value);
});

$('choices').addEventListener('click', e => {
  const b = e.target.closest('.choice');
  if (b && !app.revealed) reveal(b.dataset.choice);
});

$('grades').addEventListener('click', e => {
  const b = e.target.closest('.grade');
  if (b) grade(b.dataset.grade);
});

$('again').addEventListener('click', startSession);

document.addEventListener('keydown', e => {
  if ($('settings').open) return;
  if (!$('screen-study').classList.contains('active')) return;
  if (!$('summary').hidden) {
    if (e.key === 'Enter') { e.preventDefault(); startSession(); }
    return;
  }
  if (app.revealed && e.key >= '1' && e.key <= '4') {
    e.preventDefault();
    grade(GRADES[Number(e.key) - 1].key);
    return;
  }
  if (e.key === 'Enter' && !app.revealed && document.activeElement !== $('answer')) {
    e.preventDefault();
    const q = app.queue[app.i];
    reveal(q.typed ? $('answer').value : null);
  }
});

$('search').addEventListener('input', e => renderList(e.target.value.trim()));

/* ── Einstellungen ───────────────────────────────────────────────────────── */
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
  $('new-per-day').value = app.settings.newPerDay ?? 12;
  $('new-value').textContent = $('new-per-day').value;
  buildFilters();

  const days = new Set(app.reviews.map(r => new Date(r.ts).toISOString().slice(0, 10))).size;
  const right = app.reviews.filter(r => r.correct).length;
  const acc = app.reviews.length ? Math.round(100 * right / app.reviews.length) : 0;
  $('stats').textContent = `${app.reviews.length.toLocaleString('de')} Antworten an `
    + `${days} Tag${days === 1 ? '' : 'en'}, ${acc}% richtig. `
    + `Serie: ${streak(app.reviews)} Tag${streak(app.reviews) === 1 ? '' : 'e'}.`;
  const sw = navigator.serviceWorker?.controller ? 'offline verfügbar' : 'noch nicht gespeichert';
  $('build').textContent = `${DECK.length} Karten · ${GENDER_CARDS.length} mit Artikel · `
    + `Build ${APP_VERSION} — ${sw}.`;
  $('settings').showModal();
});

$('notes-toggle').addEventListener('change', e => {
  app.settings.notes = e.target.checked;
  store.saveSettings(app.settings);
});
$('new-per-day').addEventListener('input', e => {
  app.settings.newPerDay = Number(e.target.value);
  $('new-value').textContent = e.target.value;
  store.saveSettings(app.settings);
});
// Only start over when something that changes the session actually changed:
// closing the dialog after a look should not throw away the current round.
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
    renderProgress(); renderList($('search').value.trim()); startSession();
    alert(`${n} Antworten geladen.`);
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
  renderProgress(); renderList(''); startSession();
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
renderList('');
startSession();
if (wanted && ['study', 'progress', 'list'].includes(wanted)) show(wanted);
