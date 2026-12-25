// Rules tests for the quiz engine. Run: node tests/tests.js
const E = require('../src/engine.js');
let passed = 0, failed = 0;
function ok(name, cond) { if (cond) { passed++; } else { failed++; console.error('FAIL:', name); } }

function question(correct) {
  return { category: 'Test', question: 'Q?', answers: ['a', 'b', 'c', 'd'], correctIndex: correct, value: 1000 };
}

// pointBuilder: correct answer scores, wrong scores nothing
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }, { name: 'B', phone: 'p2' }], rounds: [{ type: 'pointBuilder', questions: [question(1), question(0)] }] });
  E.startRound(state);
  ok('starts in intro', state.phase === 'intro');
  E.nextQuestion(state);
  ok('first question live', state.phase === 'question' && !!state.question);
  const a1 = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 1 });
  ok('legal correct answer accepted', !!a1);
  E.apply(state, a1);
  const a2 = E.legalAction(state, { type: 'answer', player: 1, id: 'p2', index: 2 });
  ok('legal wrong answer accepted', !!a2);
  E.apply(state, a2);
  const dup = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0 });
  ok('second answer from same player rejected', dup === null);
  const wrongId = E.legalAction(state, { type: 'answer', player: 1, id: 'wrong-id', index: 0 });
  ok('answer with mismatched phone id rejected', wrongId === null);
  E.revealQuestion(state);
  ok('correct answer scored positively', state.players[0].score > 0);
  ok('wrong answer scores nothing', state.players[1].score === 0);
}

// bigPoints: stake is risked, capped at the question value
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }], rounds: [{ type: 'bigPoints', questions: [question(2)] }] });
  E.startRound(state); E.nextQuestion(state);
  const over = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 2, stake: 5000 });
  ok('stake above question value rejected', over === null);
  const a = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 2, stake: 400 });
  ok('valid stake accepted', !!a);
  E.apply(state, a); E.revealQuestion(state);
  ok('correct stake adds exactly the stake', state.players[0].score === 400);
}

// fastestFinger: only the quickest correct answer gets the full bonus
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }, { name: 'B', phone: 'p2' }], rounds: [{ type: 'fastestFinger', questions: [question(0)] }] });
  E.startRound(state); E.nextQuestion(state);
  const slow = E.legalAction(state, { type: 'answer', player: 1, id: 'p2', index: 0 });
  slow.elapsedMs = 2000; E.apply(state, slow);
  const fast = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0 });
  fast.elapsedMs = 400; E.apply(state, fast);
  E.revealQuestion(state);
  ok('fastest correct answer scores more than a slower correct answer', state.players[0].score > state.players[1].score);
}

// stealOrShare: stake is capped at the player's own current score, not a fixed question value
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }], rounds: [{ type: 'stealOrShare', questions: [question(0)] }] });
  state.players[0].score = 300;
  E.startRound(state); E.nextQuestion(state);
  const tooMuch = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0, stake: 1000 });
  ok('stake above current score rejected', tooMuch === null);
  const a = E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 1, stake: 300 });
  E.apply(state, a); E.revealQuestion(state);
  ok('wrong answer never drops score below zero', state.players[0].score === 0);
}

// lastPlace: scores like Point Builder, and flags the current lowest scorer for the visual gag
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }, { name: 'B', phone: 'p2' }], rounds: [{ type: 'lastPlace', questions: [question(0)] }] });
  state.players[0].score = 500; state.players[1].score = 100;
  E.startRound(state); E.nextQuestion(state);
  E.apply(state, E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 1 })); // wrong
  E.apply(state, E.legalAction(state, { type: 'answer', player: 1, id: 'p2', index: 0 })); // correct
  E.revealQuestion(state);
  ok('lowest scorer is flagged for the hit', state.hitPlayer === state.players[0].id); // B's correct, fast answer overtakes A's unchanged (wrong-answer) score
}

// videoRound: scores exactly like pointBuilder (the clip itself is a TV-only display concern, not a rules one)
{
  const q = Object.assign(question(0), { videoId: 'dQw4w9WgXcQ', videoStartSeconds: 0 });
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }, { name: 'B', phone: 'p2' }], rounds: [{ type: 'videoRound', questions: [q] }] });
  E.startRound(state); E.nextQuestion(state);
  E.apply(state, E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0 })); // correct
  E.apply(state, E.legalAction(state, { type: 'answer', player: 1, id: 'p2', index: 1 })); // wrong
  E.revealQuestion(state);
  ok('video round: correct answer scores positively', state.players[0].score > 0);
  ok('video round: wrong answer scores nothing', state.players[1].score === 0);
}

// geoRound: scores exactly like pointBuilder (the map itself is a TV-only display concern, not a rules one)
{
  const q = Object.assign(question(0), { geoCountryIso: '250', geoCountryName: 'France' });
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }, { name: 'B', phone: 'p2' }], rounds: [{ type: 'geoRound', questions: [q] }] });
  E.startRound(state); E.nextQuestion(state);
  E.apply(state, E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0 })); // correct
  E.apply(state, E.legalAction(state, { type: 'answer', player: 1, id: 'p2', index: 1 })); // wrong
  E.revealQuestion(state);
  ok('geo round: correct answer scores positively', state.players[0].score > 0);
  ok('geo round: wrong answer scores nothing', state.players[1].score === 0);
}

// a round with no questions ends the match
{
  const state = E.createGame({ players: [{ name: 'A', phone: 'p1' }], rounds: [{ type: 'pointBuilder', questions: [question(0)] }] });
  E.startRound(state); E.nextQuestion(state);
  E.apply(state, E.legalAction(state, { type: 'answer', player: 0, id: 'p1', index: 0 }));
  E.revealQuestion(state);
  E.nextQuestion(state); // no more questions in the round -> recap
  ok('round end goes to recap', state.phase === 'recap');
}

// markUsed: PATCHes the right ids, with the right method, and never calls out when there's nothing to mark
// (regression test - this used to be defined but never actually called anywhere, so last_used_at never
// advanced and the small video/geo pools kept re-serving the same rows every game)
{
  const Q = require('../src/questions.js');
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true }; };
  (async () => {
    await Q.markUsed({ url: 'https://example.supabase.co', anonKey: 'anon-key' }, [3, 1, 2]);
    ok('markUsed hits the questions endpoint with the given ids', calls.length === 1 && /id=in\.\(3,1,2\)/.test(calls[0].url));
    ok('markUsed PATCHes', calls.length === 1 && calls[0].opts.method === 'PATCH');

    calls.length = 0;
    await Q.markUsed({ url: 'https://example.supabase.co', anonKey: 'anon-key' }, []);
    ok('markUsed is a no-op with no ids', calls.length === 0);

    calls.length = 0;
    await Q.markUsed(null, [1]);
    ok('markUsed is a no-op with no supabase config', calls.length === 0);

    // text rounds must never be handed a clip or map question, whose wording makes no sense without its media,
    // nor a question an earlier round in the same game already used
    calls.length = 0;
    global.fetch = async url => { calls.push({ url }); return { ok: true, json: async () => [] }; };
    await Q.fetchQuestions({ url: 'https://example.supabase.co', anonKey: 'anon-key' }, 6, Math.random, [11, 12]);
    ok('text questions exclude video and map rows', calls.length > 0 && calls.every(c => /video_id=is\.null/.test(c.url) && /geo_country_iso=is\.null/.test(c.url)));
    ok('text questions exclude ids already used this game', calls.every(c => /id=not\.in\.\(11,12\)/.test(c.url)));
    global.fetch = async () => { throw new Error('offline'); };
    const seen = []; for (let i = 0; i < 3; i++) (await Q.fetchQuestions({ url: 'x', anonKey: 'y' }, 6, Math.random, seen)).forEach(q => seen.push(q.id));
    ok('offline fallback never repeats a question within a game', seen.length === 18 && new Set(seen).size === 18);
    ok('createGame carries each player\'s chosen contestant', E.createGame({ players: [{ name: 'A', char: 7 }, { name: 'B' }], rounds: [{ type: 'pointBuilder', questions: [] }] }).players.map(p => p.char).join() === '7,0');

    global.fetch = realFetch;
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  })();
}
