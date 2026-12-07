# Vokabeltrainer B2 — the vocabulary from your course notes

Every word, phrase and grammar point that appears in **Meet – Abdullah B2 (März)**
and **Hausaufgaben**, turned into 1,194 swipeable flashcards. No server, nothing
fetched at runtime, works with the network off.

**Swipe left** if the word did not come, **swipe right** if it did. Either way
the card turns over and shows you what it means — the moment you have just
admitted you don't know something is the moment you want the answer. Everything
you swipe left lands on the **Schwächen** screen and starts coming back sooner
and more often.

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
| Tests | 21, plus a browser run that actually swipes |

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

A card is not one piece of knowledge but three, and they come apart. Each track
has its own schedule and its own list of weaknesses, so being able to read a
word never quietly counts as being able to write it.

| Track | The card shows | You decide | The back shows |
|---|---|---|---|
| **Erkennen** | `die Ernte` | did the meaning come? | *harvest* |
| **Bilden** | `harvest` | did the German come? | *die Ernte* |
| **Artikel** | `Ernte` | der, die or das? | *die Ernte* |

**The gesture is the whole interaction.** Drag the top card: it tilts, washes
red or green, and a stamp fades in so you can see what you are about to say
before you let go. A short pull springs back; a long pull or a quick flick
commits. The card then turns over in place and shows the meaning, the hint from
the course notes, and where the word came from (*Nomen · 14. Juli ·
Meet-Notizen*). A card you knew moves on by itself after a second; a card you
missed waits until you tap **Weiter**, because you are presumably reading it.

Two buttons under the stack do exactly the same thing, and so do <kbd>←</kbd>
and <kbd>→</kbd> — useful on a laptop and necessary for anyone who cannot
drag. There are three cards in the stack at any time, so you can see that more
is coming.

**The Artikel track only asks what it can fairly ask.** Plural and collective
entries — *die Linken*, *die Zinsen*, *die Vor- und Nachteile* — carry no
article in the data, so the app never asks you to guess a gender that is not
there. 540 of the 573 nouns qualify.

**Typing, if you want it stricter.** A switch in Settings turns the Bilden
track into a typed one: you write the German, the card turns itself over and
grades the answer. `ue oe ae ss` stand in for the umlauts and ß, case and
trailing punctuation are ignored, and the article may be left out — but a
*wrong* article is wrong and is named as a gender slip. A gloss with several
senses (`to keep, to preserve`) accepts any one of them.

---

## How the scheduling works, and what a left swipe buys you

Underneath is an SM-2 schedule. A swipe right multiplies the interval by the
card's ease (2.5 to start): 1 day, 3 days, 8 days, 20 days, 50 days. A swipe
left sets the interval back to zero, counts a lapse, and lowers the ease, so
every future interval for that word is shorter too. Intervals are whole days
and fall due at the start of a day, so the app never asks you the same word
twice in one evening. At 21 days a card counts as *sicher* — that is the number
the progress bars show.

A word you swipe left is then pushed at you in three separate ways:

1. **It comes back inside the same round**, three cards later, up to twice.
2. **It jumps the review queue.** Among cards that are due, each lapse moves a
   word half a day forward in the order, up to five lapses' worth — so a word
   you keep forgetting is served before words you merely have not seen for a
   while. The boost is capped so one stubborn word cannot monopolise a session.
3. **It is listed on Schwächen**, with how often it has escaped you, and one
   button turns the next round into a drill of nothing else.

**New cards are rationed**, 12 per track per day by default (a slider in
Settings, 0–40). Due work always comes first; new words fill the rest of the
round, interleaved so you never meet twenty unknown words in a row.

**The log is the truth.** One row per card — timestamp, which card, which
track, which way you swiped, what you typed if anything, how long you took.
Every interval, ease and due date is replayed from it, which is why *Daten
sichern* / *Daten laden* moves your whole history between devices without
losing a day.

## The screens

**Lernen** — the three tracks and the stack.

**Schwächen** — every word you have swiped left, worst first, with how many
times it has gone missing and which track it went missing in. One button
("Nur diese N üben") restricts the next round to exactly those words; a red
banner on the study screen reminds you that you are in that mode, and one tap
leaves it.

**Fortschritt** — one panel per track (sicher / im Aufbau / fällig / neu /
Schwächen), the last 60 days of activity, then progress and accuracy broken
down by word class and by lesson. A short bar on a lesson is a lesson you have
not learned; a short bar on a word class is a habit.

**Liste** — all 1,194 cards, searchable from either side (umlauts optional),
with a dot per track showing what is new (○), in progress (◐) or solid (●).

**Einstellungen** — the note on the back on or off, typing mode, the daily
ration of new cards, and filters: study one lesson before a test, or only the
verbs, or only *L12 Ehrenamt* and *L13 Umwelt*. Nothing selected means
everything.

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

Edit, commit, push. Bump `CACHE` in `sw.js` (`vokabeltrainer-v2` → `-v3`) and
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

Twenty-one tests, all cheap, all able to fail:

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
| 19 | **A swipe left and a swipe right each mean exactly one thing** |
| 20 | **Words swiped left are collected, sorted, and can be drilled alone** |
| 21 | **A missed word jumps the review queue — but only so far** |

Tests 2, 4, 8, 16 and 19–21 are the ones that matter. They say that no card can
hand you its own answer, that the gender drill is always fair, that your history
is never silently lost, and that a left swipe really does what the screen claims:
test 16 drives a simulated learner who fails exactly one word and shows it coming
back in 35% of questions against an even share of 3.7%, while the other 26 words
of that lesson all reach the 21-day mark, and test 21 shows the queue-jump is
bounded, so one stubborn word cannot eat a session.

`node tests.js` covers the data and the engine. The gesture itself is checked
separately by driving a real browser with real pointer drags — a short pull
springs back, a long pull turns the card over, a card you knew advances by
itself, a card you missed waits, and the missed word reappears later in the
same round.

## Files

```
index.html     four screens
styles.css     no web fonts, so nothing to fetch offline
vocab.js       the 1,194 cards — the content of the app, generated from the PDFs
engine.js      scheduling, weakness ordering, answer checking, storage, reports
app.js         the card stack, the drag, the screens, settings, install prompt
tests.js       21 tests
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
