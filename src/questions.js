/* Question supply: Supabase first, a small local fallback bank if Supabase isn't configured or fails.
 * See supabase/schema.sql for the `questions` table this reads from, and
 * .github/workflows/generate-questions.yml for how new rows get added over time.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.QuizQuestions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORIES = ['General Knowledge', 'Sport', 'Music', 'Film & TV', 'History', 'Geography', 'Science & Nature', 'Food & Drink', 'Showbiz & Celebrity', 'Art & Literature'];

  // A small starter bank so the game is playable with zero setup. Not meant to be the long-term source —
  // real volume and freshness (current affairs) comes from Supabase, kept topped up by the generation Action.
  const FALLBACK = [
    { category: 'General Knowledge', question: 'How many sides does a hexagon have?', answers: ['5', '6', '7', '8'], correctIndex: 1, imageQuery: 'Hexagon' },
    { category: 'General Knowledge', question: 'What is the capital of Australia?', answers: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], correctIndex: 2, imageQuery: 'Canberra' },
    { category: 'Sport', question: 'How many players are on a football (soccer) team on the pitch at once?', answers: ['9', '10', '11', '12'], correctIndex: 2, imageQuery: 'Association football' },
    { category: 'Sport', question: 'In which sport would you perform a "slam dunk"?', answers: ['Volleyball', 'Basketball', 'Handball', 'Netball'], correctIndex: 1, imageQuery: 'Slam dunk' },
    { category: 'Music', question: 'Which instrument has 88 keys?', answers: ['Organ', 'Piano', 'Accordion', 'Harpsichord'], correctIndex: 1, imageQuery: 'Piano' },
    { category: 'Music', question: 'Which decade did punk rock emerge in the UK?', answers: ['1950s', '1960s', '1970s', '1980s'], correctIndex: 2, imageQuery: null },
    { category: 'Film & TV', question: 'Who directed "Jaws" (1975)?', answers: ['George Lucas', 'Steven Spielberg', 'Martin Scorsese', 'Francis Ford Coppola'], correctIndex: 1, imageQuery: 'Steven Spielberg' },
    { category: 'Film & TV', question: 'What is the name of the coffee shop in "Friends"?', answers: ['Central Perk', 'The Grind', 'Java Joe’s', 'Coffee Bean'], correctIndex: 0, imageQuery: 'Friends' },
    { category: 'History', question: 'In which year did the Second World War end?', answers: ['1943', '1944', '1945', '1946'], correctIndex: 2, imageQuery: 'Victory in Europe Day' },
    { category: 'History', question: 'Who was the first Prime Minister of the United Kingdom?', answers: ['William Pitt', 'Robert Walpole', 'Winston Churchill', 'Benjamin Disraeli'], correctIndex: 1, imageQuery: 'Robert Walpole' },
    { category: 'Geography', question: 'Which is the longest river in the world?', answers: ['Amazon', 'Yangtze', 'Mississippi', 'Nile'], correctIndex: 3, imageQuery: 'Nile' },
    { category: 'Geography', question: 'Which country has the most time zones?', answers: ['Russia', 'USA', 'France', 'China'], correctIndex: 2, imageQuery: 'Flag of France' },
    { category: 'Science & Nature', question: 'What gas do plants absorb from the atmosphere for photosynthesis?', answers: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], correctIndex: 2, imageQuery: 'Photosynthesis' },
    { category: 'Science & Nature', question: 'What is the chemical symbol for gold?', answers: ['Go', 'Gd', 'Au', 'Ag'], correctIndex: 2, imageQuery: 'Gold' },
    { category: 'Food & Drink', question: 'Which country does the dish "paella" originate from?', answers: ['Italy', 'Spain', 'Portugal', 'Greece'], correctIndex: 1, imageQuery: 'Paella' },
    { category: 'Food & Drink', question: 'What type of pastry is used to make profiteroles?', answers: ['Shortcrust', 'Puff', 'Filo', 'Choux'], correctIndex: 3, imageQuery: 'Profiterole' },
    { category: 'Showbiz & Celebrity', question: 'Which actor played Iron Man in the Marvel Cinematic Universe?', answers: ['Chris Evans', 'Chris Hemsworth', 'Robert Downey Jr.', 'Mark Ruffalo'], correctIndex: 2, imageQuery: 'Robert Downey Jr.' },
    { category: 'Showbiz & Celebrity', question: 'Which singer is known as the "Queen of Pop"?', answers: ['Whitney Houston', 'Madonna', 'Mariah Carey', 'Celine Dion'], correctIndex: 1, imageQuery: 'Madonna (entertainer)' },
    { category: 'Art & Literature', question: 'Who wrote "Pride and Prejudice"?', answers: ['Charlotte Brontë', 'Emily Brontë', 'Jane Austen', 'George Eliot'], correctIndex: 2, imageQuery: 'Jane Austen' },
    { category: 'Art & Literature', question: 'Who painted the "Mona Lisa"?', answers: ['Michelangelo', 'Raphael', 'Leonardo da Vinci', 'Donatello'], correctIndex: 2, imageQuery: 'Mona Lisa' }
  ];

  // A handful of famous, long-lived YouTube videos so the video round is playable with zero Supabase setup,
  // same spirit as FALLBACK above. Each videoId is a real, verified upload (not model-guessed) - same
  // principle as the generation script resolving a search phrase through the YouTube Data API rather than
  // trusting a hallucinated ID.
  const FALLBACK_VIDEO = [
    { category: 'Music', question: 'What is the title of this song?', answers: ['Never Gonna Give You Up', 'Total Eclipse of the Heart', 'Take On Me', "Don't Stop Believin'"], correctIndex: 0, videoId: 'dQw4w9WgXcQ', videoStartSeconds: 0 },
    { category: 'Music', question: 'Which song is this dance from?', answers: ['Gangnam Style', 'Macarena', 'Harlem Shake', 'Uptown Funk'], correctIndex: 0, videoId: '9bZkp7q19f0', videoStartSeconds: 0 },
    { category: 'Music', question: 'What is the title of this song?', answers: ['Despacito', 'Bailando', 'La Bicicleta', 'Danza Kuduro'], correctIndex: 0, videoId: 'kJQP7kiw5Fk', videoStartSeconds: 0 },
    { category: 'Music', question: 'Who sings this song?', answers: ['Shawn Mendes', 'Niall Horan', 'Ed Sheeran', 'Sam Smith'], correctIndex: 2, videoId: 'JGwWNGJdvx8', videoStartSeconds: 0 },
    { category: 'Music', question: 'What is the title of this song?', answers: ['Treasure', 'Grenade', 'Uptown Funk', '24K Magic'], correctIndex: 2, videoId: 'OPf0YbXqDm0', videoStartSeconds: 0 },
    { category: 'Music', question: 'Who is the artist in this video?', answers: ['Prince', 'Stevie Wonder', 'Michael Jackson', 'James Brown'], correctIndex: 2, videoId: 'Zi_XLOBDo_Y', videoStartSeconds: 0 },
    { category: 'Showbiz & Celebrity', question: 'What year did this video go viral?', answers: ['2005', '2007', '2009', '2011'], correctIndex: 1, videoId: '_OBlgSz8sSM', videoStartSeconds: 0 }
  ];

  // A handful of fixed geography questions (real ISO codes, matching assets/world-countries.json) so the
  // round is playable with zero Supabase setup, same spirit as FALLBACK above.
  const FALLBACK_GEO = [
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Spain', 'France', 'Germany', 'Italy'], correctIndex: 1, geoCountryIso: '250', geoCountryName: 'France' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['South Korea', 'China', 'Japan', 'Taiwan'], correctIndex: 2, geoCountryIso: '392', geoCountryName: 'Japan' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Argentina', 'Brazil', 'Peru', 'Colombia'], correctIndex: 1, geoCountryIso: '076', geoCountryName: 'Brazil' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Libya', 'Sudan', 'Egypt', 'Israel'], correctIndex: 2, geoCountryIso: '818', geoCountryName: 'Egypt' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Vietnam', 'Myanmar', 'Cambodia', 'Thailand'], correctIndex: 3, geoCountryIso: '764', geoCountryName: 'Thailand' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Tanzania', 'Kenya', 'Uganda', 'Ethiopia'], correctIndex: 1, geoCountryIso: '404', geoCountryName: 'Kenya' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Mexico', 'Guatemala', 'Cuba', 'Honduras'], correctIndex: 0, geoCountryIso: '484', geoCountryName: 'Mexico' },
    { category: 'Geography', question: 'Which country is pinned on the map?', answers: ['Sweden', 'Finland', 'Norway', 'Denmark'], correctIndex: 2, geoCountryIso: '578', geoCountryName: 'Norway' }
  ];

  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // The local fallback banks have no `id` column to key off, but the exclusion mechanism below (see
  // `excludeIds` on fetchQuestions/fetchVideoQuestions/fetchGeoQuestions) needs one, so each bank gets
  // stable synthetic ids here - negative, and offset per bank, so they can never collide with a real
  // Supabase bigserial id (always positive) or with each other.
  function withFallbackIds(bank, offset) { return bank.map((q, i) => Object.assign({ id: -(offset + i + 1) }, q)); }
  const FALLBACK_IDED = withFallbackIds(FALLBACK, 0);
  const FALLBACK_VIDEO_IDED = withFallbackIds(FALLBACK_VIDEO, 100000);
  const FALLBACK_GEO_IDED = withFallbackIds(FALLBACK_GEO, 200000);

  // A single game calls fetchQuestions/fetchVideoQuestions/fetchGeoQuestions once per round, one round
  // after another (see tvStart), passing forward the ids every earlier round in that same game already
  // drew as `excludeIds` - this list is what keeps e.g. Point Builder and Fastest Finger from drawing the
  // exact same General Knowledge question in one game (see the comment on `perCat` below for why that
  // could otherwise happen).
  function excludeClause(excludeIds) { return (excludeIds && excludeIds.length) ? `&id=not.in.(${excludeIds.join(',')})` : ''; }

  // Clip and map questions make no sense without their clip or map ("Which country is pinned?"), so the text
  // rounds explicitly skip rows that carry one.
  //
  // Fetches a batch from Supabase (least-recently-used first, per category), falling back to the local
  // bank on any error or if no Supabase URL/key is configured. `supa` = { url, anonKey } or null.
  //
  // `perCat` used to be just `ceil(count / CATEGORIES.length)`, which for every round in this game (all
  // <=10 questions, same as the category count) came out to exactly 1 - i.e. "the single least-recently-
  // used row in this category". Since last_used_at only gets updated once per game (after every round's
  // question set has already been assembled - see tvStart), that made every round within one game ask
  // Supabase the same question ("what's the oldest-unused General Knowledge row?") and get back the same
  // answer, so the same handful of text questions kept turning up in round after round, and the pool barely
  // advanced game to game either. Pulling a wider window per category and excluding ids already drawn by an
  // earlier round this game (via `excludeIds`) fixes both: there's now room for different rounds to land on
  // different rows even before last_used_at is updated.
  async function fetchQuestions(supa, count, rng, excludeIds) {
    if (supa && supa.url && supa.anonKey) {
      try {
        const perCat = Math.max(3, Math.ceil(count / CATEGORIES.length) * 3);
        const exclude = excludeClause(excludeIds);
        const lists = await Promise.all(CATEGORIES.map(async cat => {
          const url = `${supa.url}/rest/v1/questions?category=eq.${encodeURIComponent(cat)}&video_id=is.null&geo_country_iso=is.null${exclude}&order=last_used_at.asc.nullsfirst&limit=${perCat}`;
          const res = await fetch(url, { headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + supa.anonKey } });
          if (!res.ok) return [];
          const rows = await res.json();
          return rows.map(r => ({ id: r.id, category: r.category, question: r.question, answers: r.answers, correctIndex: r.correct_index, value: r.value || null, imageQuery: r.image_query || null }));
        }));
        const all = lists.flat();
        if (all.length) return shuffle(rng, all).slice(0, count);
      } catch (e) { /* fall through to local bank */ }
    }
    const excluded = excludeIds && excludeIds.length ? new Set(excludeIds) : null;
    const pool = excluded ? FALLBACK_IDED.filter(q => !excluded.has(q.id)) : FALLBACK_IDED;
    return shuffle(rng, pool).slice(0, count).map(q => Object.assign({}, q));
  }

  // Same idea as fetchQuestions, but for the video round: pulls only rows that actually have a video_id set,
  // least-recently-used first. Not spread per-category (video questions are naturally sparser than text
  // trivia, and forcing a per-category split would just starve the round when few categories have one yet).
  async function fetchVideoQuestions(supa, count, rng, excludeIds) {
    if (supa && supa.url && supa.anonKey) {
      try {
        const exclude = excludeClause(excludeIds);
        const url = `${supa.url}/rest/v1/questions?video_id=not.is.null${exclude}&order=last_used_at.asc.nullsfirst&limit=${count * 3}`;
        const res = await fetch(url, { headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + supa.anonKey } });
        if (res.ok) {
          const rows = await res.json();
          if (rows.length) return shuffle(rng, rows.map(r => ({
            id: r.id, category: r.category, question: r.question, answers: r.answers, correctIndex: r.correct_index,
            videoId: r.video_id, videoStartSeconds: r.video_start_seconds || 0, videoMuted: !!r.video_muted, imageQuery: null
          }))).slice(0, count);
        }
      } catch (e) { /* fall through to local bank */ }
    }
    const excluded = excludeIds && excludeIds.length ? new Set(excludeIds) : null;
    const pool = excluded ? FALLBACK_VIDEO_IDED.filter(q => !excluded.has(q.id)) : FALLBACK_VIDEO_IDED;
    return shuffle(rng, pool).slice(0, count).map(q => Object.assign({}, q));
  }

  // Same idea again, for the geography round: pulls only rows with a geo_country_iso set, least-recently-used
  // first. Not spread per-category, same reasoning as fetchVideoQuestions.
  async function fetchGeoQuestions(supa, count, rng, excludeIds) {
    if (supa && supa.url && supa.anonKey) {
      try {
        const exclude = excludeClause(excludeIds);
        const url = `${supa.url}/rest/v1/questions?geo_country_iso=not.is.null${exclude}&order=last_used_at.asc.nullsfirst&limit=${count * 3}`;
        const res = await fetch(url, { headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + supa.anonKey } });
        if (res.ok) {
          const rows = await res.json();
          if (rows.length) return shuffle(rng, rows.map(r => ({
            id: r.id, category: r.category, question: r.question, answers: r.answers, correctIndex: r.correct_index,
            geoCountryIso: r.geo_country_iso, geoCountryName: r.geo_country_name || null, imageQuery: null
          }))).slice(0, count);
        }
      } catch (e) { /* fall through to local bank */ }
    }
    const excluded = excludeIds && excludeIds.length ? new Set(excludeIds) : null;
    const pool = excluded ? FALLBACK_GEO_IDED.filter(q => !excluded.has(q.id)) : FALLBACK_GEO_IDED;
    return shuffle(rng, pool).slice(0, count).map(q => Object.assign({}, q));
  }

  // Tells Supabase which questions were just used, so `last_used_at` keeps the pool from repeating —
  // best-effort: a failure here never blocks the game.
  async function markUsed(supa, ids) {
    if (!supa || !supa.url || !supa.anonKey || !ids.length) return;
    try {
      await fetch(`${supa.url}/rest/v1/questions?id=in.(${ids.join(',')})`, {
        method: 'PATCH',
        headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + supa.anonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ last_used_at: new Date().toISOString(), times_used: undefined })
      });
    } catch (e) { /* best-effort */ }
  }

  const api = { CATEGORIES, FALLBACK, FALLBACK_VIDEO, FALLBACK_GEO, fetchQuestions, fetchVideoQuestions, fetchGeoQuestions, markUsed };
  if (typeof module !== 'undefined') module.exports = api;
  return api;
});
