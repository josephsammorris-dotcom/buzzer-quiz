/* Buzzer Quiz — rules engine. No graphics. Works in Node and the browser.
 *
 * Unlike a lockstep game (every screen replaying the same deterministic moves), this engine has ONE
 * owner: the TV. Questions come from a remote pool (Supabase, or the local fallback bank) and aren't
 * seeded, so there's nothing for a phone to replay. Instead the TV holds the single `state` object,
 * applies actions to it with `apply()`, and broadcasts the whole thing after every change. Phones just
 * render the latest snapshot and ask for things with `legalAction()`-checked messages.
 *
 * Rounds (state.phase):
 *   lobby       waiting in the lobby, seats being filled
 *   intro       round title card showing on the TV
 *   question    a question is live; players may answer (and stake, for rounds that use it)
 *   reveal      the correct answer and this question's scoring are showing
 *   recap       between-round leaderboard
 *   finished    match over, final standings
 *
 * state.round.type selects the round's shape:
 *   'pointBuilder'  multiple choice, speed-scored, no elimination
 *   'bigPoints'     multiple choice, player chooses a stake up to the question's value
 *   'videoRound'    multiple choice, speed-scored exactly like pointBuilder - the question's clip is
 *                   shown on the TV only (see loadQuestionVideo in game.template.html); scoring doesn't
 *                   need to know or care that a video was involved
 *   'geoRound'      multiple choice, speed-scored exactly like pointBuilder - a label-free map with a pin
 *                   on the target country is shown on the TV only (see loadQuestionMap in
 *                   game.template.html); scoring doesn't need to know or care that a map was involved
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.QuizEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_PLAYERS = 8;
  const ANSWER_MS = { pointBuilder: 12000, bigPoints: 15000, fastestFinger: 10000, stealOrShare: 12000, lastPlace: 12000, videoRound: 20000, geoRound: 15000 };
  const STAKE_ROUNDS = new Set(['bigPoints', 'stealOrShare']);

  function rand(state) {
    state.rng = (state.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ---------- setup ----------
  // `rounds` is a list of { type, questions: [...] } blocks already pulled from the question pool —
  // fetching/shuffling/deduping against recent use happens before createGame, not inside the engine.
  function createGame(opts) {
    opts = opts || {};
    const seed = (opts.seed === undefined ? (Math.random() * 2 ** 31) | 0 : opts.seed) | 0;
    const players = (opts.players || []).map((p, i) => ({
      id: i, name: p.name || 'Player ' + (i + 1), phone: p.phone || null, photo: p.photo || null, char: p.char || 0,
      score: 0, active: true, lastAnswer: null, lastCorrect: null, lastDelta: 0
    }));
    if (players.length < 1 || players.length > MAX_PLAYERS) throw new Error('1 to ' + MAX_PLAYERS + ' players');
    const rounds = opts.rounds || [];
    if (!rounds.length) throw new Error('need at least one round');
    const state = {
      version: 1, seed, rng: seed, players, rounds,
      roundIndex: 0, qIndex: -1, phase: 'lobby',
      round: null, question: null, deadline: 0, answers: {}, log: [], winner: null
    };
    return state;
  }

  // ---------- helpers ----------
  const alive = s => s.players.filter(p => p.active);
  const byScore = s => [...s.players].sort((a, b) => b.score - a.score);
  function push(state, line) { state.log.push(line); if (state.log.length > 60) state.log.shift(); }
  function currentRound(state) { return state.rounds[state.roundIndex] || null; }
  function currentQuestion(state) {
    const r = currentRound(state);
    return r ? r.questions[state.qIndex] : null;
  }
  function redactedQuestion(state) {
    // what a phone/TV sees while a question is LIVE: never the correct answer ahead of reveal
    const q = currentQuestion(state);
    if (!q) return null;
    return { category: q.category, text: q.question, answers: q.answers };
  }

  // ---------- host-only transitions ----------
  function startRound(state) {
    const r = currentRound(state);
    if (!r) { state.phase = 'finished'; state.winner = byScore(state)[0] || null; push(state, 'Match over.'); return; }
    state.round = { type: r.type };
    state.qIndex = -1;
    state.phase = 'intro';
    push(state, 'Round: ' + r.type);
  }
  function nextQuestion(state) {
    const r = currentRound(state);
    state.qIndex += 1;
    if (!r || state.qIndex >= r.questions.length) {
      state.roundIndex += 1; state.phase = 'recap'; state.question = null; return;
    }
    state.question = currentQuestion(state);
    state.answers = {};
    state.players.forEach(p => { p.lastAnswer = null; p.lastCorrect = null; p.lastDelta = 0; });
    state.phase = 'question';
    state.deadline = Date.now() + (ANSWER_MS[r.type] || 12000);
  }
  function revealQuestion(state) {
    const q = currentQuestion(state);
    if (!q) return;
    const type = currentRound(state).type;
    // Fastest Finger ranks correct answers by elapsed time: only the quickest gets the full bonus.
    const correctByTime = type === 'fastestFinger'
      ? Object.entries(state.answers).filter(([, a]) => a.index === q.correctIndex).sort((a, b) => (a[1].elapsedMs || 0) - (b[1].elapsedMs || 0)).map(([pid]) => pid)
      : [];
    for (const [pid, a] of Object.entries(state.answers)) {
      const p = state.players[pid]; if (!p) continue;
      const correct = a.index === q.correctIndex;
      let delta = 0;
      if (type === 'pointBuilder' || type === 'lastPlace' || type === 'videoRound' || type === 'geoRound') {
        delta = correct ? Math.max(100, 1000 - Math.round((a.elapsedMs || 0) / 20)) : 0;
      } else if (type === 'bigPoints') {
        const stake = Math.max(0, Math.min(a.stake || 0, q.value || 1000));
        delta = correct ? stake : -stake;
      } else if (type === 'stealOrShare') {
        const stake = Math.max(0, Math.min(a.stake || 0, p.score));
        delta = correct ? stake : -stake;
      } else if (type === 'fastestFinger') {
        delta = correct ? (pid === correctByTime[0] ? 500 : 100) : 0;
      }
      p.score = Math.max(0, p.score + delta);
      p.lastAnswer = a.index; p.lastCorrect = correct; p.lastDelta = delta;
    }
    if (type === 'lastPlace') {
      const lowest = byScore(state).filter(p => p.active).slice(-1)[0];
      state.hitPlayer = lowest ? lowest.id : null;
    } else state.hitPlayer = null;
    state.phase = 'reveal';
  }

  // ---------- the one thing a phone asks for ----------
  // `act` is what a player's phone sends up; the TV calls legalAction() before apply()-ing anything.
  function legalAction(state, act) {
    if (!act || typeof act !== 'object') return null;
    if (act.type === 'answer') {
      if (state.phase !== 'question') return null;
      const p = state.players[act.player];
      if (!p || !p.active || p.phone !== act.id) return null;
      if (state.answers[act.player]) return null; // one answer per question
      const q = currentQuestion(state);
      if (!q || !Number.isInteger(act.index) || act.index < 0 || act.index >= q.answers.length) return null;
      const type = currentRound(state).type;
      const elapsedMs = Date.now() - (state.deadline - (ANSWER_MS[type] || 12000));
      if (STAKE_ROUNDS.has(type)) {
        const cap = type === 'bigPoints' ? (q.value || 1000) : p.score;
        const stake = Math.round(+act.stake);
        if (!Number.isFinite(stake) || stake < 0 || stake > cap) return null;
        return { type: 'answer', player: act.player, index: act.index, stake, elapsedMs };
      }
      return { type: 'answer', player: act.player, index: act.index, elapsedMs };
    }
    return null;
  }
  function apply(state, a) {
    if (a.type === 'answer') { state.answers[a.player] = a; push(state, state.players[a.player].name + ' answered'); return; }
    throw new Error('unknown action ' + a.type);
  }

  if (typeof module !== 'undefined') module.exports = {
    MAX_PLAYERS, createGame, startRound, nextQuestion, revealQuestion,
    legalAction, apply, redactedQuestion, currentQuestion, currentRound, byScore, alive
  };
  return {
    MAX_PLAYERS, createGame, startRound, nextQuestion, revealQuestion,
    legalAction, apply, redactedQuestion, currentQuestion, currentRound, byScore, alive
  };
});
