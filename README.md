# Buzzer Quiz

A browser party quiz in the spirit of *Buzz!* (PlayStation 2) — multiple-choice rounds, a wagering finale, and
a running leaderboard — but played on a TV with everyone's own phone standing in for the wired buzzer
controllers the original shipped with. Built with three.js and plain JavaScript. The TV is a
full 3D studio with a host, a live audience and a contestant for every player.

## Playing

1. On the computer connected to the TV, open the game and press **Play on a TV with phones** (or go to
   `?tv` directly).
2. Each player scans the QR code (or types the address shown) on their phone and enters a name.
3. Press **Start game** on the TV once everyone's in. Up to 8 players.

The stage, scoreboard and questions play out on the TV. Each phone shows that player's own answer buttons
(and, in the Big Points round, a stake slider) — nothing is ever shown to a phone before everyone's locked
in their answer.

How it works: the TV is the sole authority on the game state (unlike Hotel's lockstep engine, there's
nothing here to replay deterministically, since questions come from a remote pool) — it fetches questions,
scores answers and broadcasts the whole game state after every change. `src/worker.js` is the relay: the
same Cloudflare Durable Object-per-room-code pattern as Hotel, completely game-agnostic, reused as-is.

## Rounds

All five from the [design doc](https://claude.ai/artifact/QCpSn2kNBT2jaYNhA9iXeo) are implemented, plus two
more added since:

- **Point Builder** — straight multiple choice, speed-scored.
- **Fastest Finger** — everyone answers the same question; only the quickest *correct* answer gets the full
  bonus, slower correct answers get a small consolation. (Simplification: this ranks by elapsed time at
  reveal rather than live-locking out a wrong buzz the instant it happens — a true hardware-buzzer feel
  would need the TV to broadcast a lock the moment the first buzz lands, which is a reasonable next step.)
- **Steal or Share** — same wager shape as Big Points, but the stake is capped by the player's own current
  score rather than a fixed question value.
- **Roll the Clip** (video round) — a YouTube clip plays on the TV only, then it's multiple choice, scored
  exactly like Point Builder. See "Video round" below for how clips are sourced.
- **Where In The World** (geography round) — a label-free map plays on the TV only, with a pin on the target
  country, then it's multiple choice, scored exactly like Point Builder. See "Geography round" below for how
  the maps are generated.
- **Last Place Takes the Hit** — scores like Point Builder; the current lowest scorer also gets flagged
  (`state.hitPlayer`) for a cosmetic "hit" on their podium — no extra score penalty.
- **Big Points** (finale) — players choose how much of the question's value to stake before answering.

A full match runs all seven in sequence. Adding another round means one more `type` in
`revealQuestion()`/`legalAction()` in `src/engine.js`, not a rewrite.

## Project layout

| Path | What it is |
| --- | --- |
| `src/engine.js` | The rules: host-authoritative game state machine (no graphics) |
| `src/questions.js` | Question supply: Supabase first, a small local fallback bank if it's not configured |
| `src/index.html`, `src/styles.css` | The page and all on-screen graphics (TV and phone) |
| `src/main.js` | Networking, the running order of a show, TV graphics, phone controller |
| `src/stage/board.js` | Draws the question, answers and who picked what onto the studio's LED wall |
| `src/globe.js` | The spinning globe for the geography round |
| `src/stage/` | The 3D studio, only downloaded by the TV: `index.js` (camera direction and cues), `set.js`, `lights.js`, `ledwall.js`, `floor.js`, `people.js`, `crowd.js`, `fx.js` |
| `scripts/people/` | How the character and animation files were converted from Microsoft Rocketbox |
| `assets/licenses.txt` | Credits and licences for third-party work |
| `src/worker.js` | Cloudflare Worker: serves the game and runs the TV-to-phones relay |
| `assets/world-countries.json` | Label-free world borders (Natural Earth, via `world-atlas`) with a precomputed centroid + bbox per country, used by the geography round |
| `supabase/schema.sql` | The `questions` table (run once against the Supabase project) |
| `scripts/generate-questions.js` | Generates new questions with Claude, skips near-duplicates, inserts into Supabase |
| `.github/workflows/generate-questions.yml` | Runs the generator hourly (and on demand) |
| `build.mjs` | Bundles everything into `dist/` |
| `tests/tests.js` | Rules tests |

## Building and testing

Needs Node.js.

```sh
npm install
npm run build   # writes dist/, which is committed because Cloudflare serves it directly
npm test
```

**Graphics quality** adjusts itself: it starts on High and steps down if the computer can't keep up. Force a
level by adding `&q=ultra`, `high`, `medium`, `low` or `potato` to the `?tv` address. `&skip` skips the opening titles.

## Question pool (Supabase)

1. Run `supabase/schema.sql` once against your Supabase project (SQL editor, or `supabase db push`).
2. In `src/main.js`, set `SUPA.url` and `SUPA.anonKey` to your project's URL and anon key (both
   are safe to ship client-side — the table's Row Level Security only lets the anon key read questions and
   mark them used, never insert).
3. Add three **repository secrets** (Settings → Secrets and variables → Actions) so the generation workflow
   can run: `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (the service-role key, not the
   anon key — keep it out of the client code entirely).
4. Trigger the **Generate quiz questions** workflow once manually (Actions tab → Run workflow) to seed the
   pool before the first game night; after that it tops itself up automatically once an hour, so the
   pool keeps growing with fresh questions whether or not anyone's actively playing.

Leaving `SUPA.url`/`SUPA.anonKey` blank runs the game entirely on the ~20-question local fallback bank in
`src/questions.js` — fine for testing, but it will repeat quickly with a real group.

### Video round

The video round ("Roll the Clip") needs one more, optional, repository secret: `YOUTUBE_API_KEY` (a YouTube
Data API v3 key — free, see Google Cloud Console → APIs & Services → enable "YouTube Data API v3" →
Credentials → Create API key). Without it, the generation workflow just skips topping up the video round and
everything else still runs as normal; the round itself still plays using the fallback clips in
`src/questions.js` either way.

The model can't reliably invent a real YouTube video ID, so it only proposes a search phrase for a famous
clip; the script resolves that to a real, embeddable video via the YouTube Data API and only stores the row
if a match was found.

Clips cover more than just songs — depending on category: official music videos; film trailers; an iconic
single scene or line ("which film is this from?"); a TV show's opening title sequence ("which show is this
the intro to?"); viral internet moments ("what year did this happen?"); and game-show moments ("which show
is this?"). There's deliberately no Sport video round: almost all findable goal/highlight footage is
broadcast rebroadcast footage with a permanent on-screen scoreboard and player name, which gives the answer
away and can't be filtered out by search — there's no reliably "clean" source to point this at instead.
Sport stays a normal (non-video) trivia category.

Each clip plays a fixed 20-second window, based on the real video length from YouTube's API rather than
always starting at 0:00 — this skips most opening studio-logo/intro padding and most closing title cards,
though it's a heuristic, not a guarantee, since the pipeline never actually watches the clip. Music is
handled a little differently: rather than a percentage-based offset (which for a long song would land well
past its recognisable opening), it starts just a few seconds in, close to where the song itself actually
begins. Music video questions also specifically ask for the *official music video* upload, never "official
audio"/"lyric video"/"visualizer", since those formats burn the song title into the frame for the whole
video and would give the answer away outright.

### Geography round

No extra secret or API needed — the round runs entirely from a bundled, label-free world borders dataset
(`assets/world-countries.json`, built once from [Natural Earth](https://www.naturalearthdata.com/) via the
`world-atlas` npm package and checked into the repo). The client fetches it once, projects the target
country's region (a padded bounding box, not a tight shape-only crop) with a simple equirectangular
projection, and draws borders plus a single pin — never any place names.

Same principle as the video round: the model is never trusted to invent or place a country. The generation
script samples a real country (with its real ISO code, centroid and bounding box) straight from the bundled
dataset, and only asks the model to write the question text and plausible same-region wrong answers for that
already-chosen country. `QUESTIONS_PER_GEO` (repo variable, default 5) controls how many new geography
questions get generated per run. The round still plays without any Supabase setup, using the 8 fixed
fallback countries in `src/questions.js`.

## Characters

The host is a Rocketbox character re-tailored by `scripts/people/hosttex.py` (sequin jacket, satin lapels); his
bow tie, glasses and live sparkle are in `people.js`. The host, the 12 contestants, the audience and all their motion-captured animations come from the
[Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) (MIT licence), converted
to compact GLB files by the scripts in `scripts/people/`. To add a contestant: convert one more Rocketbox avatar,
add it to `CAST` in `src/stage/people.js`, add its portrait as `assets/img/c<n>.webp`, and raise `CAST_N` in
`src/main.js`.

`scripts/meshy-generate.js` and its workflow (used for the previous host and audience) are still here for
one-off props, but nothing in the game currently depends on them.

## Hosting

`wrangler.jsonc` configures Cloudflare Workers to serve `dist/` as a static site, plus the Durable Object
relay. Two one-off manual steps, same as the other games:

1. **Tag the repo** `game` on GitHub (Settings → General → Topics) so it appears automatically on the games
   hub.
2. **Connect it in Cloudflare** (Workers & Pages → Create application → Connect to Git → pick this repo).
   Every push to `main` then deploys automatically.

## Credits

Original *Buzz!* © Sony/Relentless Software; this is an original, unaffiliated recreation of the format for
personal play — no names, characters or assets from the original are reused.
