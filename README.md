# Vokabeltrainer B2 — the vocabulary from your course notes

Every word, phrase and grammar point that appears in **Meet – Abdullah B2 (März)**
and **Hausaufgaben**, turned into 1,194 flashcards. No server, nothing fetched
at runtime, works with the network off.

Installable as a PWA on Android: own icon, no browser bar, fully offline.

---

## What is in the deck

| | |
|---|---|
| Cards | **1,194** |
| Nouns / verbs / adjectives / phrases / grammar | 573 / 282 / 163 / 93 / 83 |
| Nouns that can be drilled for gender | 540 |
| Units (one per session or lesson) | 56 — 39 from the Meet notes, 17 from the homework |
| Cards carrying a plural, a perfect form or an example | 676 |

Each card keeps the hint that stood next to the word in the notes, so
`die Ernte` comes with *Pl. Ernten*, `vergleichen` with *verglich – hat
verglichen*, and `sich trennen von …` with the sentence it was written under:
*Als ich mich von meiner Ex-Freundin getrennt habe, …*

Where the notes already gave an English gloss (`Zufällig: by chance`), that
gloss is the card. Where they gave only German (`die Immobilie`), a gloss,
the article and the plural were filled in. Nothing was invented: a coverage
check in the build compares the card list against every glossed line pulled
out of the two PDFs.

---

## The three tracks

A card is not one piece of knowledge but three, and they come apart. The app
schedules them separately, so being able to read a word does not quietly
count as being able to write it.

| Track | Prompt | You do | Counts as right when |
|---|---|---|---|
| **Erkennen** | `die Ernte` | flip the card, judge yourself | you press anything but *Nochmal* |
| **Bilden** | `harvest` | type the German | the word matches, article optional |
| **Artikel** | `Ernte` | tap der / die / das | the gender is right |

**Typing is forgiving where it should be.** `ue oe ae ss` stand in for the
umlauts and ß, case and trailing punctuation are ignored, and the article may
be left out — but a *wrong* article is marked wrong and reported as a gender
slip, because the gender is half the noun. A gloss with several senses
(`to keep, to preserve`) accepts any one of them.

**The Artikel track only asks what it can fairly ask.** Plural and collective
entries — *die Linken*, *die Zinsen*, *die Vor- und Nachteile* — carry no
article in the data, so the app never asks you to guess a gender that is not
there. 540 of the 573 nouns qualify.

---

## How the scheduling works

A four-button SM-2: **Nochmal / Schwer / Gut / Leicht**.

- *Nochmal* puts the card back in today's pile, counts a lapse, and lowers the
  ease — the card also comes round again before the session ends.
- *Gut* multiplies the interval by the card's ease (2.5 to start): 1 day,
  3 days, 8 days, 20 days, 50 days.
- *Schwer* and *Leicht* pull the ease down and up, clamped to 1.3–2.8, and the
  interval is capped at a year.

Intervals are whole days and fall due at the start of a day, so the app never
asks you the same word twice in one evening. At 21 days a card counts as
*sicher* — that is the number the progress bars show.

**New cards are rationed**, 12 per track per day by default (a slider in
Settings, 0–40). Due work always comes first; new words fill the rest of the
session, interleaved so you never meet twenty unknown words in a row.

**The log is the truth.** One row per answer — timestamp, card, track, grade,
what you typed, how long you took. Every interval, ease and due date is
replayed from it, which is why *Daten sichern* / *Daten laden* moves your
whole history between devices without losing a day, and why a change to the
scoring could be applied retroactively to everything you have ever answered.

---

## The screens

**Lernen** — the three tracks, a session, and after each answer the solution,
the note from the course and where the word came from (*Nomen · 14. Juli ·
Meet-Notizen*).

**Fortschritt** — one panel per track (sicher / im Aufbau / fällig / neu), the
last 60 days of activity, then accuracy and progress broken down by word class
and by lesson, and the cards you get wrong most often. A red row is a lesson
you have not learned; a red word class is a habit.

**Liste** — all 1,194 cards, searchable from either side (umlauts optional),
with a dot per track showing what is new (○), in progress (◐) or solid (●).

**Einstellungen** — notes on or off, the daily ration of new cards, and
filters: study one lesson before a test, or only the verbs, or only *L12
Ehrenamt* and *L13 Umwelt*. Nothing selected means everything.

---

## Put it on GitHub Pages

Pages serves over HTTPS, which is what Chrome requires before it offers
"Install app".

```bash
# in this folder
git init -b main
git add .
git commit -m "Vokabeltrainer B2"
gh repo create vokabeltrainer --public --source=. --push
# or: create the repo on github.com, then
#   git remote add origin https://github.com/YOU/vokabeltrainer.git
#   git push -u origin main
```

Then: **repo → Settings → Pages → Source: Deploy from a branch → `main` /
`/ (root)` → Save.**

A minute later the app is at `https://YOU.github.io/vokabeltrainer/`.
Every path is relative, so the subfolder is fine — no configuration needed.

### Installing it on Android

Open that URL in Chrome on the phone. Either press **Installieren** in the top
right of the app, or use ⋮ → *App installieren* / *Zum Startbildschirm
hinzufügen*. It then launches from the app drawer in its own window, with no
address bar, and works with the network off.

On an iPhone: Safari → Share → *Zum Home-Bildschirm*.

The whole app is about 230 KB, a third of it the word list and most of the
rest the icons, and GitHub Pages serves it gzipped at roughly 115 KB. It is cached once on install and
never fetched again.

### Updating it

Edit, commit, push. Bump `CACHE` in `sw.js` (`vokabeltrainer-v1` → `-v2`) and
`APP_VERSION` in `app.js` whenever you change a file, so the old cache is
thrown away and the new worker takes over on the next launch. Settings shows
the build marker, so you can tell at a glance whether an installed copy is
still serving an older one.

---

## Run it locally

A service worker needs a real origin, so `file://` will not do:

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

`localhost` counts as a secure context, so install and offline both work there.

## Tests

```bash
node tests.js
```

Eighteen tests, all cheap, all able to fail:

| # | Assertion |
|---|---|
| 1 | Every card is well formed and points at a real unit and word class |
| 2 | **No duplicate card, and no gloss that gives away its own German word** |
| 3 | Units and word classes line up with the deck; no unit under 3 cards |
| 4 | **The Artikel track only asks about nouns whose gender is really there** |
| 5 | Notes are usage hints, not stray text |
| 6 | Grades move ease and interval the way the buttons say they do |
| 7 | Intervals are whole days and fall due at the start of a day |
| 8 | **The whole schedule rebuilds from the log, and survives export/import** |
| 9 | A session is distinct cards, due work first, never too long |
| 10 | The daily limit on new cards holds across sessions |
| 11 | Nothing starves: a deck scheduled far ahead still gives you cards |
| 12 | Unit and word-class filters really restrict the session |
| 13 | **A typed answer is judged like a teacher: umlauts folded, article optional, wrong article wrong** |
| 14 | The Artikel track accepts only an article, and only the right one |
| 15 | A gloss with several senses accepts any one of them |
| 16 | **A word you keep failing keeps coming back; words you know go quiet** |
| 17 | The reports count what they claim to count |
| 18 | Search finds a card from either side, umlauts and case aside |

Tests 2, 4, 8, 13 and 16 are the ones that matter. The first says no card can
hand you its own answer; the second says the gender drill is always fair; the
third says your history is never silently lost; the fourth says a right answer
typed on an English keyboard still counts; the fifth drives a simulated learner
who fails exactly one word and shows it coming back in 35% of questions against
an even share of 3.7%, while the other 26 words of that lesson all reach the
21-day mark.

## Files

```
index.html     three screens
styles.css     no web fonts, so nothing to fetch offline
vocab.js       the 1,194 cards — the content of the app, generated from the PDFs
engine.js      scheduling, answer checking, storage, reports
app.js         screens, keyboard and touch flow, settings, install prompt
tests.js       18 tests
sw.js          offline cache; bump CACHE when you change a file
manifest.json  name, icons, standalone display
icons/         192, 512, maskable 512, apple-touch 180
```

## Your data

Everything stays in this browser profile. Settings has **Daten sichern** (a
JSON file of every answer) and **Daten laden**, which is also how you move your
history to another phone — the schedule is rebuilt from the log, so nothing is
lost.

## Adding words later

`vocab.js` is a plain list; a new card is one line:

```js
["die Vorlesung", "lecture (at university)", 0, 38, "Pl. Vorlesungen", "die"],
//   German        English                   pos unit  hint                article
```

`pos` indexes `POS` (0 Nomen, 1 Verb, 2 Adjektiv, 3 Wendung, 4 Grammatik) and
`unit` indexes `UNITS`. A sixth field holds the article for the gender drill —
leave it `""` for anything that is not a singular noun. Run `node tests.js`
afterwards: tests 1 to 5 will catch a duplicate, a bad index, a note that is
really a sentence, or a gloss that gives the answer away.
