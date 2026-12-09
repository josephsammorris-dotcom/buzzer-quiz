#!/usr/bin/env node
/* Generates a fresh batch of quiz questions and inserts the ones that aren't near-duplicates of what's
 * already in Supabase. Run by .github/workflows/generate-questions.yml on a schedule.
 *
 * Needs three secrets (set as GitHub repo secrets, never committed):
 *   ANTHROPIC_API_KEY         — to generate the questions, via Anthropic's API (console.anthropic.com,
 *                                 pay-as-you-go usage credits, no subscription needed).
 *   SUPABASE_URL              — e.g. https://xxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY — service-role key (insert bypasses RLS; never expose this key to the game client)
 * Plus one more, optional — without it the video round just doesn't get topped up (everything else still runs):
 *   YOUTUBE_API_KEY — YouTube Data API v3 key, used only to resolve a search phrase to a real, embeddable
 *                     video ID. The model can write a good *description* of a famous clip ("Bohemian Rhapsody
 *                     music video") but can't reliably hallucinate a real YouTube video ID, so this is a
 *                     genuine lookup, not a generation step — same spirit as imageQuery being resolved against
 *                     Wikipedia's API at display time rather than baked in by the model.
 *
 * NOTE on "current affairs": this script asks the model for recent, well-known events, which is limited by
 * the model's own knowledge — it does not search the web. For genuinely up-to-the-week current-affairs
 * questions, point this at a news/sports API (an obvious next step, given the Fold Finder / Premier League
 * stats projects already pull from API-Football) and pass real headlines into the prompt as source material.
 */
const fs = require('fs');
const path = require('path');

const CATEGORIES = ['General Knowledge', 'Sport', 'Music', 'Film & TV', 'History', 'Geography', 'Science & Nature', 'Food & Drink', 'Showbiz & Celebrity', 'Art & Literature'];
const PER_CATEGORY = Number(process.env.QUESTIONS_PER_CATEGORY || 6);
const MIX_CURRENT = 0.3; // roughly this fraction of each batch asks for recent/current-affairs questions

// Video questions only make sense for categories with well-known, findable clips. Sport is deliberately
// excluded: almost all findable goal/highlight footage is sourced from broadcast rebroadcasts with a
// permanent on-screen scoreboard and player name graphic, which gives the answer away and can't be
// filtered out by a text search — there's no reliable "clean" source to point this at instead.
const VIDEO_CATEGORIES = ['Music', 'Film & TV', 'Showbiz & Celebrity'];
const PER_VIDEO_CATEGORY = Number(process.env.QUESTIONS_PER_VIDEO_CATEGORY || 3);

// Per-category guidance for what kind of clip to ask for, so the video round covers more than just songs
// (see README for the full rundown of clip types). Categories not listed here fall back to the generic
// description below. "mute" tells the client to strip audio from the embed (no commentary) so the clip
// itself, not a commentator naming it, gives away the answer.
const VIDEO_CLIP_GUIDANCE = {
  'Music': 'The clip must be an official narrative/performance music video. The "videoSearch" phrase must specifically ask for the "official music video" — never "official audio", "lyric video", or "visualizer", since those upload formats display the song title as on-screen text for the entire video and would give the answer away instantly.',
  'Film & TV': 'Mix these clip types across the batch: (a) official film trailers; (b) a single iconic scene or line of dialogue, phrased as "Which film is this line/scene from?"; (c) a TV show\'s official opening title sequence, phrased as "Which TV show is this the intro to?". Use only clips well-known and findable enough to have a genuine YouTube upload (an official channel, or a licensed clip channel like Movieclips).',
  'Showbiz & Celebrity': 'Mix these clip types across the batch: (a) well-known viral internet video moments, with the question asking "What year did this go viral?" or "What year was this filmed?" rather than naming the clip; (b) memorable TV game-show moments, phrased as "Which game show is this from?".'
};

// Geography (map) round. Stored under the same 'Geography' category as regular trivia, distinguished by
// having geo_country_iso set.
const GEO_CATEGORY = 'Geography';
const PER_GEO = Number(process.env.QUESTIONS_PER_GEO || 5);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const YOUTUBE_KEY = process.env.YOUTUBE_API_KEY;

function need(name, v) { if (!v) { console.error(`Missing ${name} — set it as a repo secret.`); process.exit(1); } }
need('SUPABASE_URL', SUPABASE_URL); need('SUPABASE_SERVICE_ROLE_KEY', SUPABASE_KEY); need('ANTHROPIC_API_KEY', ANTHROPIC_KEY);
if (!YOUTUBE_KEY) console.log('No YOUTUBE_API_KEY set — skipping the video round top-up this run.');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Plain fetch() never times out on its own — if a request just hangs (no response, connection stalls,
// etc.) rather than cleanly erroring, we'd wait forever. Every outbound call in this script goes through
// this wrapper so a hung request fails after `ms` and can be retried/reported like any other error.
async function fetchWithTimeout(url, options = {}, ms = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Request timed out after ${ms / 1000}s: ${url}`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Single shared call into Anthropic's Messages API (the model never sees or invents real-world IDs/facts
// directly trusted into the DB - see the YouTube/geography comments below for how those stay verified).
// Asks for a plain JSON array in the system prompt and parses it the same way regardless of caller.
// Anthropic occasionally returns 429 (rate limited) or 529 (temporarily overloaded), or a request can just
// hang — all transient, so retry a few times with backoff before giving up, rather than failing (or hanging)
// the whole run over what's usually a few seconds of congestion.
async function callModel(sys, prompt, label, attempt = 1) {
  let res;
  try {
    res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-sonnet-5', max_tokens: 2000, system: sys, messages: [{ role: 'user', content: prompt }] })
    }, 30000);
  } catch (e) {
    if (attempt < 4) {
      const delayMs = attempt * 5000;
      console.log(`Anthropic API call failed for ${label} (${e.message}), attempt ${attempt}/4, retrying in ${delayMs / 1000}s...`);
      await sleep(delayMs);
      return callModel(sys, prompt, label, attempt + 1);
    }
    throw e;
  }
  if (!res.ok) {
    const bodyText = await res.text();
    if ((res.status === 529 || res.status === 429) && attempt < 4) {
      const delayMs = attempt * 5000; // 5s, 10s, 15s
      console.log(`Anthropic API ${res.status} for ${label} (attempt ${attempt}/4), retrying in ${delayMs / 1000}s...`);
      await sleep(delayMs);
      return callModel(sys, prompt, label, attempt + 1);
    }
    throw new Error(`Anthropic API failed for ${label}: ${res.status} ${bodyText}`);
  }
  const data = await res.json();
  const text = (data.content || []).map(b => b.text || '').join('');
  let items; try { items = JSON.parse(text.trim().replace(/^```json\s*|```$/g, '')); } catch (e) { console.error(`Could not parse model output for ${label}:\n`, text); return []; }
  return Array.isArray(items) ? items : [];
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function similar(a, b) {
  // cheap near-duplicate check: same normalised text, or one contains most of the other's words
  const na = norm(a), nb = norm(b);
  if (na === nb) return true;
  const wa = new Set(na.split(' ')), wb = new Set(nb.split(' '));
  const overlap = [...wa].filter(w => wb.has(w)).length;
  return overlap / Math.max(wa.size, wb.size, 1) > 0.8;
}

async function existingQuestions(category) {
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/questions?category=eq.${encodeURIComponent(category)}&select=question`, {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
  });
  if (!res.ok) throw new Error(`Supabase read failed for ${category}: ${res.status}`);
  return (await res.json()).map(r => r.question);
}

// Every video_id already in the pool, across every category - not just the one we're generating for. The
// question-text similarity check in the per-category loops can't catch two differently-worded questions
// that turn out to point at the exact same clip (e.g. one question asking for the film behind an iconic
// Godfather line, another asking for the film behind its trailer, both resolving to the same YouTube
// upload), since the two question strings don't look alike at all. Checking the resolved video_id instead
// catches that directly, with no ambiguity.
async function existingVideoIds() {
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/questions?video_id=not.is.null&select=video_id`, {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
  });
  if (!res.ok) throw new Error(`Supabase read failed for existing video ids: ${res.status}`);
  return new Set((await res.json()).map(r => r.video_id));
}

// Rejects model output that leaked its own reasoning/self-correction into the question text instead of
// just the final question - seen in practice (e.g. "...or wait - pick iconic line: ..."). Defense in depth
// alongside the system prompt instruction telling the model not to do this in the first place.
const MALFORMED_QUESTION_RE = /\bor wait\b|\bwait[,—-]|\bactually,? (i|let|on second|scratch)|\blet me (reconsider|pick|think)|\bscratch that\b|\bon second thought\b/i;
function looksMalformed(question) {
  return !question || question.length > 220 || MALFORMED_QUESTION_RE.test(question);
}

async function generate(category, count, type) {
  const prompt = type === 'current'
    ? `Write ${count} multiple-choice quiz questions in the category "${category}", about genuinely recent, well-known events, releases or results (the kind a general audience would follow) rather than obscure trivia. Avoid anything likely to change or go stale within a few months.`
    : `Write ${count} multiple-choice quiz questions in the category "${category}", general-knowledge level, evergreen facts (not time-sensitive). Mix easy and medium difficulty.`;
  const sys = 'You write quiz questions for a party trivia game. Reply with ONLY a JSON array, no prose, no markdown fences. Each item: {"question": string, "answers": [string,string,string,string], "correctIndex": 0-3, "difficulty": 1-3, "imageQuery": string|null}. Exactly one correct answer per question, four plausible, non-overlapping answers, concise question text. "imageQuery" is the title of the Wikipedia article for the single clearest visual subject of the question (a person, place, film, animal, landmark, flag, etc.) - e.g. "Harrison Ford", "Eiffel Tower", "Bengal tiger" - exactly as it would appear as a Wikipedia page title, so a screenshot/photo of that subject makes sense next to the question. Use null when the question has no single clear visual subject (e.g. "which decade did X happen"). The "question" field must contain ONLY the final question text exactly as a player should read it on screen - never your reasoning, alternative phrasings you considered, or self-correction language like "wait", "actually", "on second thought" or "let me reconsider".';
  const items = await callModel(sys, prompt, `${category}/${type}`);
  return items.map(q => ({
    category, question: String(q.question || '').trim(),
    answers: Array.isArray(q.answers) && q.answers.length === 4 ? q.answers.map(String) : null,
    correct_index: Number.isInteger(q.correctIndex) ? q.correctIndex : null,
    difficulty: [1, 2, 3].includes(q.difficulty) ? q.difficulty : 2,
    image_query: q.imageQuery ? String(q.imageQuery).trim() : null,
    type
  })).filter(q => q.question && q.answers && q.correct_index !== null && !looksMalformed(q.question));
}

// Asks the model for video-question ideas (a quiz question plus a plain-English search phrase for the
// clip), then resolves each search phrase to a real YouTube video via the Data API. A candidate is dropped
// entirely if YouTube returns nothing — better to generate fewer video questions than to store a guessed ID.
async function generateVideoCandidates(category, count) {
  const guidance = VIDEO_CLIP_GUIDANCE[category] ||
    'Use a music video, film trailer, famous TV/movie scene, or well-known viral clip, not from the question text alone.';
  const prompt = `Write ${count} multiple-choice quiz questions in the category "${category}" that work as a "video round" - each one is answered after watching a short clip. ${guidance} Use only videos famous and well-established enough to have an official or clearly-the-real-thing YouTube upload.`;
  const sys = 'You write "video round" quiz questions for a party trivia game - the player watches a clip, then answers. Reply with ONLY a JSON array, no prose, no markdown fences. Each item: {"question": string, "answers": [string,string,string,string], "correctIndex": 0-3, "difficulty": 1-3, "videoSearch": string, "mute": boolean}. Exactly one correct answer, four plausible non-overlapping answers, concise question text. "videoSearch" is a plain search phrase a human would type into YouTube to find THIS EXACT clip (e.g. "Queen Bohemian Rhapsody official music video", "Jaws 1975 official trailer") - specific enough to find the real thing, not a generic description. "mute" is true only when the clip\'s own audio (commentary, narration, a host saying the answer) would give away or spoil the answer - false otherwise (e.g. music videos, trailers, dialogue scenes should stay unmuted). The "question" field must contain ONLY the final question text exactly as a player should read it on screen - never your reasoning, alternative phrasings you considered, or self-correction language like "wait", "actually", "on second thought" or "let me reconsider".';
  const items = await callModel(sys, prompt, `${category}/video`);
  return items.map(q => ({
    category, question: String(q.question || '').trim(),
    answers: Array.isArray(q.answers) && q.answers.length === 4 ? q.answers.map(String) : null,
    correct_index: Number.isInteger(q.correctIndex) ? q.correctIndex : null,
    difficulty: [1, 2, 3].includes(q.difficulty) ? q.difficulty : 2,
    videoSearch: q.videoSearch ? String(q.videoSearch).trim() : null,
    video_muted: q.mute === true,
    type: 'historical'
  })).filter(q => q.question && q.answers && q.correct_index !== null && q.videoSearch && !looksMalformed(q.question));
}

// Geography round: like the video round, the model is never trusted to invent the authoritative fact
// (here, a real country and where it is) - a real country is sampled from the same bundled dataset the
// game client uses (assets/world-countries.json, built from Natural Earth), and the model is only asked
// to write question text and plausible same-region wrong answers for that already-chosen country.
function loadCountryDataset() {
  const file = path.join(__dirname, '..', 'assets', 'world-countries.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (data.features || []).filter(f => f.properties && f.properties.iso && f.properties.name);
}

function pickRandomCountries(dataset, count) {
  const pool = dataset.slice();
  const picked = [];
  for (let i = 0; i < count && pool.length; i++) {
    picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return picked;
}

async function generateGeoCandidates(countries) {
  const names = countries.map(c => c.properties.name);
  const prompt = `For a geography quiz round, a map shows a pin on one country with all place names erased, and the player picks the country from 4 multiple-choice options. Write one question for EACH of these countries, in this exact order: ${names.join(', ')}. For each, provide 3 plausible WRONG answers - other real countries, ideally from the same region or continent, that someone could plausibly confuse with the correct one - plus the correct country placed at a random position among the 4 answers.`;
  const sys = 'You write "guess the country from the map" quiz questions for a party trivia game. Reply with ONLY a JSON array, no prose, no markdown fences, with exactly one item per country IN THE SAME ORDER given, each: {"country": string, "question": string, "answers": [string,string,string,string], "correctIndex": 0-3}. "country" must exactly match the country name given to you - never invent or alter it. "question" should read naturally for a "name the country pinned on a label-free map" question (vary the phrasing a little between questions). The "answers" array must include the given country\'s exact name once, at correctIndex, plus 3 other real, distinct, plausible country names. The "question" field must contain ONLY the final question text exactly as a player should read it on screen - never your reasoning, alternative phrasings you considered, or self-correction language like "wait", "actually", "on second thought" or "let me reconsider".';
  const items = await callModel(sys, prompt, 'geo round');
  const byName = new Map(countries.map(c => [c.properties.name, c]));
  return items.map(q => {
    const country = byName.get(q.country);
    if (!country) return null; // model didn't stick to a given country name - drop rather than guess which one it meant
    const answers = Array.isArray(q.answers) && q.answers.length === 4 ? q.answers.map(String) : null;
    const correctIndex = Number.isInteger(q.correctIndex) ? q.correctIndex : null;
    // verify the "correct" answer really is the chosen country's own name, rather than trusting the index blindly
    if (!answers || correctIndex === null || answers[correctIndex] !== country.properties.name) return null;
    if (looksMalformed(q.question)) return null;
    return {
      category: GEO_CATEGORY, question: String(q.question || 'Which country is pinned on the map?').trim(),
      answers, correct_index: correctIndex, difficulty: 2, type: 'historical',
      geo_country_iso: country.properties.iso, geo_country_name: country.properties.name
    };
  }).filter(Boolean);
}

// Parses a YouTube "contentDetails.duration" value (ISO 8601, e.g. "PT3M33S") into whole seconds.
function parseISODuration(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return null;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

// Resolves a search phrase to a real, embeddable video, and picks where in it to start playback. The
// client always plays a fixed 20-second window (start -> start+20, see game.template.html), so starting at
// 0 every time meant that window was always the clip's opening seconds — exactly where studio logos,
// countdown intros and (for trailers) the big closing title card tend to sit. Using the video's real
// duration, we instead aim for the middle of a "safe" window that leaves ~8% of the clip's length at the
// start and ~12% at the end, so both the intro padding and a likely closing title card are more often
// skipped. This is a heuristic, not a guarantee (we still can't see what's actually on screen).
async function resolveYouTubeVideo(searchPhrase, category) {
  const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&videoEmbeddable=true&q=${encodeURIComponent(searchPhrase)}&key=${YOUTUBE_KEY}`;
  const searchRes = await fetchWithTimeout(searchUrl);
  if (!searchRes.ok) { console.error(`YouTube search failed for "${searchPhrase}": ${searchRes.status} ${await searchRes.text()}`); return null; }
  const searchData = await searchRes.json();
  const videoId = searchData.items && searchData.items[0] && searchData.items[0].id && searchData.items[0].id.videoId;
  if (!videoId) return null;

  let startSeconds = 0;
  const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoId}&key=${YOUTUBE_KEY}`;
  const detailsRes = await fetchWithTimeout(detailsUrl);
  if (detailsRes.ok) {
    const detailsData = await detailsRes.json();
    const duration = parseISODuration(detailsData.items && detailsData.items[0] && detailsData.items[0].contentDetails && detailsData.items[0].contentDetails.duration);
    if (duration) {
      const CLIP_LEN = 20;
      if (category === 'Music') {
        // Music videos need the clip to start where the SONG begins, not partway through it. The
        // percentage-based margin below (used for everything else) scales with the video's total length,
        // which for a 3-4 minute song lands well past the recognisable opening and into the first verse
        // or chorus - worse for guessing, and not actually "closer to the start" in any useful sense. Most
        // official music video uploads open with at most a couple of seconds of a title/logo card before
        // the song itself kicks in, so a small flat offset gets much closer to the true start than a
        // percentage ever would.
        const MUSIC_START = 4;
        startSeconds = duration > MUSIC_START + CLIP_LEN ? MUSIC_START : 0;
      } else {
        const START_MARGIN = 0.08, END_MARGIN = 0.12;
        const earliestStart = Math.round(duration * START_MARGIN);
        const latestStart = Math.floor(duration * (1 - END_MARGIN) - CLIP_LEN);
        if (latestStart > earliestStart) startSeconds = Math.round((earliestStart + latestStart) / 2);
        else if (latestStart > 0) startSeconds = latestStart;
        // else: clip's too short to trim meaningfully either way, leave startSeconds at 0
      }
    }
  } else {
    console.error(`YouTube duration lookup failed for ${videoId}: ${detailsRes.status}`);
  }
  return { videoId, startSeconds };
}

async function insert(rows) {
  if (!rows.length) return;
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/questions`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'content-type': 'application/json', prefer: 'return=minimal,resolution=ignore-duplicates' },
    body: JSON.stringify(rows)
  });
  if (!res.ok) throw new Error(`Supabase insert failed: ${res.status} ${await res.text()}`);
}

async function main() {
  let totalInserted = 0;
  for (const category of CATEGORIES) {
    try {
      const existing = await existingQuestions(category);
      const currentCount = Math.round(PER_CATEGORY * MIX_CURRENT);
      const historicalCount = PER_CATEGORY - currentCount;
      const candidates = [
        ...(historicalCount ? await generate(category, historicalCount, 'historical') : []),
        ...(currentCount ? await generate(category, currentCount, 'current') : [])
      ];
      const fresh = candidates.filter(c => !existing.some(e => similar(e, c.question)));
      await insert(fresh);
      console.log(`${category}: generated ${candidates.length}, inserted ${fresh.length} (skipped ${candidates.length - fresh.length} near-duplicates)`);
      totalInserted += fresh.length;
    } catch (e) {
      console.log(`${category} top-up failed, continuing with the rest:`, e.message);
    }
  }

  if (YOUTUBE_KEY) {
    // Shared across every video category (not refetched per-category) and added to as we go, so two
    // differently-worded questions that happen to resolve to the exact same clip - the same movie's
    // trailer asked about twice, say - get caught even when their question text looks nothing alike and
    // even when they're resolved in the same run.
    const seenVideoIds = await existingVideoIds();
    for (const category of VIDEO_CATEGORIES) {
      try {
        const existing = await existingQuestions(category);
        const candidates = await generateVideoCandidates(category, PER_VIDEO_CATEGORY);
        const fresh = candidates.filter(c => !existing.some(e => similar(e, c.question)));
        const resolved = [];
        for (const c of fresh) {
          const resolvedVideo = await resolveYouTubeVideo(c.videoSearch, category);
          if (!resolvedVideo) { console.log(`${category}/video: no YouTube match for "${c.videoSearch}", skipping`); continue; }
          if (seenVideoIds.has(resolvedVideo.videoId)) { console.log(`${category}/video: "${c.videoSearch}" resolved to a clip already in the pool (${resolvedVideo.videoId}), skipping`); continue; }
          seenVideoIds.add(resolvedVideo.videoId);
          const { videoSearch, ...row } = c;
          resolved.push(Object.assign(row, { video_id: resolvedVideo.videoId, video_start_seconds: resolvedVideo.startSeconds }));
        }
        await insert(resolved);
        console.log(`${category}/video: generated ${candidates.length}, resolved+inserted ${resolved.length}`);
        totalInserted += resolved.length;
      } catch (e) {
        console.log(`${category}/video top-up failed, continuing with the rest:`, e.message);
      }
    }
  }

  try {
    const dataset = loadCountryDataset();
    const countries = pickRandomCountries(dataset, PER_GEO);
    const candidates = await generateGeoCandidates(countries);
    // No near-duplicate text check here (unlike the categories above): geo-round questions legitimately
    // share near-identical phrasing across completely different countries ("Which country is pinned on the
    // map?"), so a text-similarity check would reject valid new questions. Exact (category, question,
    // country) duplicates are instead caught by the DB's unique index at insert time.
    await insert(candidates);
    console.log(`Geography round: generated ${candidates.length} (for ${countries.map(c => c.properties.name).join(', ')})`);
    totalInserted += candidates.length;
  } catch (e) {
    console.log('Geography round top-up failed, continuing without it:', e.message);
  }

  console.log(`Done — ${totalInserted} new questions added.`);
}

main().catch(e => { console.error(e); process.exit(1); });
