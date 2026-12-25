// The page: networking, the TV's running order, on-screen graphics, and the phone controller.
// The 3D studio lives in src/stage/ and is only downloaded by the TV.
import E from './engine.js';
import Q from './questions.js';
import { showGlobe, stopGlobe } from './globe.js';
import { CLIP } from './stage/board.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => Math.round(n).toLocaleString('en-GB');
const COLS = ['#ff3d6e', '#23b5ff', '#ffb02e', '#9a6bff', '#22e08a', '#ff6a2b', '#29e6dd', '#f4e04a']; // seat colours, same as the desks
const ANSWER_COLS = ['#2f6df6', '#ee7a12', '#1fa84f', '#d9a900'], KEYS = ['A', 'B', 'C', 'D'];
const CAST_N = 12;
const show = (id, on) => $(id).classList.toggle('hidden', !on);

// Set these to use Supabase; leave blank to run entirely on the local fallback question bank.
const SUPA = { url: 'https://ebzumqffgggivczgbxcw.supabase.co', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVienVtcWZmZ2dnaXZjemdieGN3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM5MDQyNzMsImV4cCI6MjEwOTQ4MDI3M30._lUOoFiQymrxX5fEnEra2vKujpeUqNZxJd2_ytA5FgY' };

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() { let c = ''; for (const x of crypto.getRandomValues(new Uint32Array(4))) c += CODE_CHARS[x % CODE_CHARS.length]; return c; }
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
const cleanName = s => String(s || '').replace(/[<>&"]/g, '').trim().slice(0, 16) || 'Player';
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const QS = new URLSearchParams(location.search);
const NET = {
  mode: QS.has('tv') ? 'host' : QS.get('join') ? 'player' : 'none', code: QS.get('join') ? cleanCode(QS.get('join')) : null,
  id: null, ws: null, open: false, hostOn: false, seats: new Array(E.MAX_PLAYERS).fill(null), online: {}, lobby: null, started: false,
};
let state = null, tickTimer = null, stage = null;

const ROUNDS = {
  pointBuilder: { title: 'Point Builder', how: 'The faster you answer, the more you score', ms: 12000 },
  fastestFinger: { title: 'Fastest Finger', how: 'Quickest correct answer takes the bonus', ms: 10000 },
  stealOrShare: { title: 'Steal or Share', how: 'Stake your own points. Right wins it, wrong loses it', ms: 12000 },
  videoRound: { title: 'Roll the Clip', how: 'Watch the big screen, then answer fast', ms: 20000 },
  geoRound: { title: 'Where in the World', how: 'Name the country on the globe', ms: 15000 },
  lastPlace: { title: 'Last Place Takes the Hit', how: 'Whoever is bottom gets a pie in the face', ms: 12000 },
  bigPoints: { title: 'Big Points', how: 'Stake up to 1,000 on every question', ms: 15000 },
};
const STAKE_TYPES = new Set(['bigPoints', 'stealOrShare']);
const roundType = () => state && state.round ? state.round.type : '';
const face = p => p.photo || `img/c${p.char || 0}.webp`;

// ---------------------------------------------------------------- sound effects (Mixkit, free license)
const SFX = { join: ['player-join', .55], roundIntro: ['round-intro', .7], countdownTension: ['countdown-tension', .45], answerTap: ['answer-tap', .5], revealSting: ['reveal-sting', .6], correct: ['correct-answer', .75], wrong: ['wrong-buzzer', .7], pieHit: ['pie-hit', .85], bonusReveal: ['bonus-reveal', .75], recap: ['winner-melody', .6], winner: ['winner-crowd', .8] };
function sfx(n) { const s = SFX[n]; if (!s) return; try { const a = new Audio(s[0] + '.mp3'); a.volume = s[1]; a.play().catch(() => { if (NET.mode === 'host') show('soundHint', true); }); } catch (e) {} }

// ---------------------------------------------------------------- networking (the TV owns the state and broadcasts all of it)
function netSend(m) { if (NET.ws && NET.ws.readyState === 1) { NET.ws.send(JSON.stringify(m)); return true; } return false; }
const snap = to => { if (state) netSend(Object.assign({ t: 'snap', state, now: Date.now() }, to ? { to } : {})); };
function netConnect() {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${NET.code}?role=${NET.mode === 'host' ? 'host' : 'player'}&id=${encodeURIComponent(NET.id)}`;
  let ws; try { ws = new WebSocket(url); } catch (e) { return setTimeout(netConnect, 1500); }
  NET.ws = ws;
  ws.onopen = () => { NET.open = true; netStatus(); };
  ws.onmessage = e => { if (e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch (er) { return; } if (NET.mode === 'host') hostMsg(m); else phoneMsg(m); };
  ws.onclose = ev => { NET.open = false; netStatus(); if (ev.code !== 4000 && ev.code !== 4001) setTimeout(netConnect, 1500); };
  ws.onerror = () => {};
}
setInterval(() => { if (NET.ws && NET.ws.readyState === 1) { try { NET.ws.send('ping'); } catch (e) {} } }, 8000);
function netStatus() { const t = !NET.open ? 'Connecting…' : NET.mode === 'player' && !NET.hostOn ? 'Waiting for the big screen…' : ''; $('netBar').textContent = t; show('netBar', !!t); }

// ================================================================ THE TV
function lobbyMsg() { return { t: 'lobby', code: NET.code, started: NET.started, seats: NET.seats.map(s => s ? { name: s.name, id: s.id, photo: s.photo || null, char: s.char, online: !!NET.online[s.id] } : null) }; }
function lobbyChanged() { netSend(lobbyMsg()); renderTvLobby(); syncStage(); }
function hostMsg(m) {
  if (m.t === 'welcome') { (m.players || []).forEach(id => { NET.online[id] = true; }); lobbyChanged(); if (NET.started) snap(); return; }
  if (m.t === 'join') { NET.online[m.id] = true; lobbyChanged(); if (NET.started) snap(m.id); return; }
  if (m.t === 'leave') { NET.online[m.id] = false; lobbyChanged(); return; }
  if (m.t !== 'from') return;
  const id = m.id, x = m.m || {};
  if (x.t === 'hello') return seatPhone(id, x);
  if (x.t === 'photo') { const s = NET.seats.find(s => s && s.id === id); if (s) { s.photo = okPhoto(x.photo) ? x.photo : null; lobbyChanged(); } return; }
  if (x.t === 'act' && state) { const a = E.legalAction(state, Object.assign({}, x.a, { id })); if (a) { E.apply(state, a); stage?.locked(a.player); snap(); checkAllIn(); } }
}
function okPhoto(x) { return typeof x === 'string' && x.length < 60000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x); }
function freeChar(want, id) { const used = new Set(NET.seats.filter(s => s && s.id !== id).map(s => s.char)); want = Number.isInteger(want) && want >= 0 && want < CAST_N ? want : Math.floor(Math.random() * CAST_N); for (let i = 0; i < CAST_N; i++) if (!used.has((want + i) % CAST_N)) return (want + i) % CAST_N; return want; }
function seatPhone(id, x) {
  let at = NET.seats.findIndex(s => s && s.id === id); const isNew = at < 0;
  if (isNew && NET.started) return; // late arrivals wait for the next show
  if (isNew) at = NET.seats.findIndex(s => !s); if (at < 0) { netSend({ t: 'full', to: id }); return; }
  NET.online[id] = true;
  NET.seats[at] = { id, name: cleanName(x.name), photo: okPhoto(x.photo) ? x.photo : null, char: NET.started ? NET.seats[at].char : freeChar(x.char, id) };
  if (isNew) sfx('join'); lobbyChanged(); if (isNew) stage?.joined(id);
}
const seated = () => NET.seats.map((s, i) => s && { ...s, seat: i }).filter(Boolean);
function syncStage() { if (!stage) return; stage.setPlayers(seated().map(s => { const p = state?.players.find(p => p.phone === s.id); return { key: s.id, seat: s.seat, name: s.name, char: s.char, photo: s.photo, score: p ? p.score : 0 }; })); }

const ROUND_DEFS = [
  ['pointBuilder', (r, x) => Q.fetchQuestions(SUPA, 6, r, x)], ['fastestFinger', (r, x) => Q.fetchQuestions(SUPA, 5, r, x)], ['stealOrShare', (r, x) => Q.fetchQuestions(SUPA, 5, r, x)],
  ['videoRound', (r, x) => Q.fetchVideoQuestions(SUPA, 5, r, x)], ['geoRound', (r, x) => Q.fetchGeoQuestions(SUPA, 5, r, x)], ['lastPlace', (r, x) => Q.fetchQuestions(SUPA, 5, r, x)],
  ['bigPoints', (r, x) => Q.fetchQuestions(SUPA, 3, r, x).then(qs => qs.map(q => Object.assign({}, q, { value: q.value || 1000 })))],
].map(([type, fetch]) => ({ type, fetch }));
function renderRoundPicker() {
  let saved; try { saved = JSON.parse(lsGet('quizRoundPicks') || 'null'); } catch (e) { saved = null; }
  $('roundPickerList').innerHTML = ROUND_DEFS.map(r => `<label><input type="checkbox" data-type="${r.type}" ${!saved || saved.includes(r.type) ? 'checked' : ''}>${esc(ROUNDS[r.type].title)}</label>`).join('');
  $('roundPickerList').onchange = () => lsSet('quizRoundPicks', JSON.stringify(selectedRounds()));
}
function selectedRounds() { const p = [...$('roundPickerList').querySelectorAll('input:checked')].map(c => c.dataset.type); return p.length ? p : ROUND_DEFS.map(r => r.type); } // nothing ticked = everything
let fetching = false;
function renderTvLobby() {
  $('lobbyCode').textContent = NET.code; $('lobbyUrl').textContent = location.host;
  const s = seated(); $('lobbySeats').innerHTML = s.map(p => `<span class="${NET.online[p.id] ? '' : 'off'}" style="--pc:${COLS[p.seat]}"><img src="${face(p)}" alt="">${esc(p.name)}</span>`).join('');
  $('startBtn').disabled = !s.length || fetching || !stage;
  $('lobbyNote').textContent = fetching ? 'Picking the questions…' : !s.length ? 'Waiting for the first player' : `${s.length} player${s.length === 1 ? '' : 's'} ready`;
}
function mulberry(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// how long each beat holds, in ms
const T = { firstIntro: 5200, intro: 4600, revealCard: 3200, reveal: 6600, revealPie: 8600, recap: 6200 };
async function tvStart() {
  const seats = seated(); if (!seats.length || fetching || NET.started) return;
  fetching = true; renderTvLobby(); stopOpening();
  const rng = mulberry(Date.now()), picked = ROUND_DEFS.filter(r => selectedRounds().includes(r.type));
  // One round at a time, passing forward what earlier rounds drew, so no question appears twice in a game.
  const used = [], sets = [];
  for (const r of picked) { const qs = await r.fetch(rng, used); sets.push(qs); for (const q of qs) if (q.id != null) used.push(q.id); }
  Q.markUsed(SUPA, sets.flat().map(q => q.id).filter(id => id != null && id > 0)); // ids <= 0 are the built-in fallback bank
  fetching = false;
  const rounds = picked.map((r, i) => ({ type: r.type, questions: sets[i] })).filter(r => r.questions.length);
  state = E.createGame({ players: seats.map(s => ({ name: s.name, phone: s.id, photo: s.photo, char: s.char })), rounds });
  NET.started = true; prevRank = null; tvScreen('tvGame'); beginRound(true); netSend(lobbyMsg()); clearInterval(tickTimer); tickTimer = setInterval(tick, 100);
}
function beginRound(first) {
  E.startRound(state); state._until = Date.now() + (first ? T.firstIntro : T.intro); const r = ROUNDS[roundType()];
  hideCards(); $('introTitle').textContent = r.title; $('introHow').textContent = r.how; show('introCard', true);
  sfx('roundIntro'); stage.intro(state.roundIndex + 1, state.rounds.length, r.title, ''); snap();
}
function hideCards() { for (const c of ['introCard', 'starCard', 'recapCard', 'finishedCard']) show(c, false); }
function tick() {
  if (!state) return; const now = Date.now();
  if (state.phase === 'question') {
    if (!state._tense && state.deadline - now <= 5000) { state._tense = true; sfx('countdownTension'); stage.tense(); stage.board({ hot: true }); }
    if (now >= state.deadline) reveal(); else checkAllIn();
  } else if (now >= state._until) {
    if (state.phase === 'intro' || state.phase === 'reveal') {
      E.nextQuestion(state); if (state.phase === 'recap') recap(); else ask();
    } else if (state.phase === 'recap') { if (state.roundIndex < state.rounds.length) beginRound(false); else finale(); }
  }
}
function checkAllIn() { if (state.phase === 'question' && !state._allIn && state.players.every(p => !p.active || state.answers[p.id])) { state._allIn = true; setTimeout(() => { if (state && state.phase === 'question') reveal(); }, 700); } }
function ask() {
  state._tense = state._allIn = false; const q = state.question, r = roundType(); hideCards(); secs = ROUNDS[r].ms / 1000;
  stage.question(r); stage.board({ mode: 'ask', round: ROUNDS[r].title, n: state.qIndex + 1, of: state.rounds[state.roundIndex].questions.length, category: q.category, text: q.question, answers: q.answers, secs, hot: false, media: null }, true); loadMedia(q); snap();
}
function reveal() {
  if (state.phase !== 'question') return; const q = state.question; E.revealQuestion(state); const type = roundType(), ps = state.players, mine = state, qi = state.qIndex;
  const right = ps.filter(p => p.lastCorrect === true), pie = state.hitPlayer != null && (ps.length > 1 || ps[0].lastCorrect !== true) ? state.hitPlayer : null; if (pie == null) state.hitPlayer = null;
  state._until = Date.now() + (pie != null ? T.revealPie : T.reveal);
  stage.timer(-1); stage.board({ mode: 'reveal', right: q.correctIndex, picks: q.answers.map((_, i) => ps.filter(p => state.answers[p.id] && state.answers[p.id].index === i).map(p => ({ src: face(p), col: COLS[seatOf(p)] }))), ...(heldPic ? { media: 'img' } : {}) });
  if (right.length) sfx(STAKE_TYPES.has(type) ? 'bonusReveal' : 'correct'); else sfx(ps.some(p => p.lastCorrect === false) ? 'wrong' : 'revealSting');
  const star = right.length ? right.slice().sort((a, b) => b.lastDelta - a.lastDelta)[0].id : null;
  stage.reveal(ps.map(p => ({ correct: p.lastCorrect, delta: p.lastDelta, score: p.score })), star, pie, T.revealCard / 1000); stage.onPie = () => sfx('pieHit');
  // the wall keeps the answer and its picture in full view first; then the cameras go to the players
  setTimeout(() => { if (state !== mine || state.phase !== 'reveal' || state.qIndex !== qi) return; if (clipOn) { stopClip(); stage.board({ media: null }); } const p = pie != null ? ps[pie] : star != null ? ps[star] : null; if (!p) return; $('starName').textContent = p.name; $('starPts').textContent = pie != null ? 'Last place takes the hit' : p.lastDelta > 0 ? `+${fmt(p.lastDelta)}` : 'Correct'; show('starCard', true); }, T.revealCard); snap();
}
const seatOf = p => NET.mode === 'host' ? NET.seats.findIndex(s => s && s.id === p.phone) : (NET.lobby ? NET.lobby.seats.findIndex(s => s && s.id === p.phone) : p.id);
let prevRank = null;
function boardHTML(list, old) { return list.map((p, i) => { const up = old ? old.findIndex(o => o === p.id) - i : 0; return `<li class="${i ? '' : 'lead'}" data-id="${p.id}" style="--pc:${COLS[seatOf(p)]}"><span class="pos">${i + 1}</span><img src="${face(p)}" alt=""><span class="nm">${esc(p.name)}</span>${up > 0 ? `<span class="up">▲${up}</span>` : ''}<span class="sc">${fmt(p.score)}</span></li>`; }).join(''); }
function recap() {
  state._until = Date.now() + T.recap; hideCards(); stopMedia(); const list = E.byScore(state), old = prevRank || state.players.map(p => p.id); $('recapList').innerHTML = boardHTML(list, prevRank); show('recapCard', true);
  // start each row where it was after the last round, then let it climb or fall into its new place
  const rows = [...$('recapList').children], h = rows[0].offsetHeight; rows.forEach((el, i) => { el.style.transition = 'none'; el.style.transform = `translateY(${(old.indexOf(+el.dataset.id) - i) * h}px)`; }); setTimeout(() => rows.forEach(el => { el.style.transition = ''; el.style.transform = ''; }), 900);
  prevRank = list.map(p => p.id); sfx('recap'); stage.recap(list[0].id); snap();
}
function finale() {
  state.phase = 'finished'; state.winner = E.byScore(state)[0]; hideCards(); $('finishedList').innerHTML = boardHTML(E.byScore(state)); show('finishedCard', true); sfx('winner'); stage.finale(state.winner.id, state.winner.name, state.winner.score, state.winner.photo); snap();
}
function playAgain() { clearInterval(tickTimer); state = null; NET.started = false; hideCards(); tvScreen('tvLobby'); stage.setPlayers([]); stage.lobby(); lobbyChanged(); }

// ---- pictures, clips and the globe (TV only)
const words = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'film', 'album', 'song', 'band', 'series', 'entertainer'].includes(w));
function givesAway(q) { const a = words(q.answers[q.correctIndex]), b = words(q.imageQuery), t = new Set(words(q.question)); return a.some(w => !t.has(w) && b.some(v => v === w || (w.length > 4 && (v.startsWith(w) || w.startsWith(v)) && v.length > 4))); }
const IMG = {}; let mediaTok = 0, clipOn = false, heldPic = false, secs = 0;
function stopClip() { clipOn = false; show('clip', false); const f = $('qVideoFrame'); if (f.src && f.src !== 'about:blank') f.src = 'about:blank'; }
function stopMedia() { mediaTok++; heldPic = false; stopGlobe(); stopClip(); }
function loadMedia(q) {
  stopMedia(); const my = mediaTok, pic = stage.wall.pic;
  if (q.videoId) { const s = q.videoStartSeconds || 0; clipOn = true; $('qVideoFrame').src = `https://www.youtube.com/embed/${encodeURIComponent(q.videoId)}?autoplay=1&start=${s}&end=${s + 20}&controls=0&rel=0&modestbranding=1&playsinline=1${q.videoMuted ? '&mute=1' : ''}`; stage.board({ media: 'vid' }); return; }
  if (q.geoCountryIso) { stage.board({ media: 'map' }); showGlobe(pic, q.geoCountryIso, stage.wall.picTouched).then(ok => { if (!ok && my === mediaTok) stage.board({ media: null }); }); return; }
  if (!q.imageQuery) return;
  const spoiler = givesAway(q); // a photo OF the answer waits for the reveal; anything else illustrates the question
  const put = src => { if (!src || my !== mediaTok) return; const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => {
    if (my !== mediaTok || !state || (state.phase !== 'question' && !(spoiler && state.phase === 'reveal'))) return; const x = pic.getContext('2d'), W = pic.width, H = pic.height; x.fillStyle = '#04030d'; x.fillRect(0, 0, W, H);
    // blurred fill behind, whole picture in front: nothing gets cropped off
    const c = Math.max(W / im.width, H / im.height), f = Math.min(W / im.width, H / im.height); x.save(); x.filter = 'blur(26px) brightness(.5)'; x.drawImage(im, (W - im.width * c * 1.1) / 2, (H - im.height * c * 1.1) / 2, im.width * c * 1.1, im.height * c * 1.1); x.restore(); x.drawImage(im, (W - im.width * f) / 2, (H - im.height * f) / 2, im.width * f, im.height * f);
    stage.wall.picTouched(); if (spoiler && state.phase === 'question') heldPic = true; else stage.board({ media: 'img' }); }; const big = src.replace(/\/\d+px-/, '/960px-'); im.onerror = () => { im.onerror = null; im.src = src; }; im.src = big; }; // sharper copy if there is one
  if (IMG[q.imageQuery] !== undefined) return put(IMG[q.imageQuery]);
  fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.imageQuery)}`).then(r => r.ok ? r.json() : null).then(d => { put(IMG[q.imageQuery] = d && ((d.thumbnail && d.thumbnail.source) || (d.originalimage && d.originalimage.source)) || null); }).catch(() => {});
}
// every frame: run the clock on the wall, and keep the clip player glued to its spot as the camera drifts
function wallFrame() {
  requestAnimationFrame(wallFrame); if (!state || !stage) return;
  if (state.phase === 'question') { const left = Math.max(0, state.deadline - Date.now()), s = Math.ceil(left / 1000); stage.timer(Math.min(1, left / ROUNDS[roundType()].ms), left < 5000); if (s !== secs) { secs = s; stage.board({ secs }); } }
  if (clipOn) { const on = stage.shot === 'question'; show('clip', on); if (on) $('clip').style.transform = quadTransform(CLIP.w, CLIP.h, stage.project(CLIP)); }
}
// CSS matrix that maps a w x h box onto any four corners (clockwise from top left)
function quadTransform(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1 || 1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  return `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].join()})`;
}

// ---- opening titles, cut to the music
let opening = null;
function startOpening() {
  const a = new Audio('buzzing.mp3'); a.volume = .85; const cues = [[2.6, () => stage.build()], [6, () => stage.drop()], [10, () => stage.hostEntrance()]]; const t0 = performance.now(); let blocked = false;
  const me = opening = { a, stop() { clearInterval(me.id); const v = a.volume, s = performance.now(); const f = setInterval(() => { const k = Math.min(1, (performance.now() - s) / 1800); a.volume = v * (1 - k); if (k >= 1) { clearInterval(f); a.pause(); } }, 50); } };
  me.id = setInterval(() => { const t = blocked || a.paused ? (performance.now() - t0) / 1000 : a.currentTime; while (cues.length && t >= cues[0][0]) cues.shift()[1](); if (t > 31.5) { opening = null; me.stop(); } }, 60);
  a.play().catch(() => { blocked = true; show('soundHint', true); });
}
function stopOpening() { if (opening) { opening.stop(); opening = null; } if (stage && stage.phase !== 'lobby') stage.lobby(); }
function tvScreen(n) { for (const s of ['tvLobby', 'tvGame']) show(s, s === n); }
async function startHost() {
  NET.mode = 'host'; NET.id = 'tv'; NET.code = lsGet('quizRoom') || newCode(); lsSet('quizRoom', NET.code);
  show('splash', false); show('loading', true); show('stage', true); show('tvTools', true); document.body.classList.add('show');
  let mt; addEventListener('mousemove', () => { document.body.classList.add('mouse'); clearTimeout(mt); mt = setTimeout(() => document.body.classList.remove('mouse'), 2500); });
  renderRoundPicker(); renderTvLobby(); netConnect(); wallFrame();
  $('startBtn').onclick = tvStart; $('againBtn').onclick = playAgain; $('fsBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
  $('soundHint').onclick = () => { show('soundHint', false); if (opening) opening.a.play().catch(() => {}); };
  loadQR().then(q => { if (!q) return; const qr = q(0, 'M'); qr.addData(location.origin + location.pathname + '?join=' + NET.code); qr.make(); $('lobbyQR').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); });
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch (e) {}
  const { createStage } = await import('./stage/index.js');
  try { stage = await createStage($('stage'), { quality: QS.get('q'), manual: QS.has('manual'), onProgress: k => { $('loadFill').style.width = 8 + k * 92 + '%'; } }); }
  catch (e) { console.error(e); $('loading').querySelector('p').textContent = 'This browser could not start the 3D studio. Try Chrome or Edge with hardware acceleration switched on.'; return; }
  window.__stage = stage; syncStage(); renderTvLobby(); $('loading').classList.add('out'); setTimeout(() => show('loading', false), 900); tvScreen('tvLobby');
  if (QS.has('skip')) stage.lobby(); else startOpening();
}

// ================================================================ THE PHONES
let clockSkew = 0, pick = +(lsGet('quizChar') ?? -1), joined = false, stakePct = .5;
const buzz = p => { try { navigator.vibrate?.(p); } catch (e) {} };
function phoneMsg(m) {
  if (m.t === 'welcome' || m.t === 'host') { NET.hostOn = m.t === 'welcome' ? m.host : m.on; if (NET.hostOn && joined) hello(); netStatus(); renderPhoneLobby(); return; }
  if (m.t === 'full') { joined = false; renderPhoneLobby('This show is full. Eight players is the limit.'); return; }
  if (m.t === 'lobby') { NET.lobby = m; const mine = m.seats.find(s => s && s.id === NET.id); if (mine) { joined = true; pick = mine.char; } if (!m.started && state) { state = null; lastKey = ''; } if (!state) { phoneScreen('phoneLobby'); renderPhoneLobby(); } return; }
  if (m.t === 'snap') { if (m.now) clockSkew = m.now - Date.now(); state = m.state; if (myIndex() < 0) { state = null; renderPhoneLobby('A show is already running. You can join the next one.'); return; } phoneScreen('phoneGame'); renderPhone(); }
}
const now = () => Date.now() + clockSkew, myIndex = () => state ? state.players.findIndex(p => p.phone === NET.id) : -1;
function phoneScreen(n) { for (const s of ['phoneLobby', 'phoneGame']) show(s, s === n); }
function hello() { const n = cleanName($('phoneName').value); lsSet('quizName', n); lsSet('quizChar', pick); netSend({ t: 'hello', name: n, photo: lsGet(PHOTO_KEY) || undefined, char: pick }); }
function renderPhoneLobby(msg) {
  const L = NET.lobby, taken = new Set(L ? L.seats.filter(s => s && s.id !== NET.id).map(s => s.char) : []); const mine = L && L.seats.find(s => s && s.id === NET.id);
  if (pick < 0 || pick >= CAST_N || taken.has(pick)) { const free = [...Array(CAST_N).keys()].filter(i => !taken.has(i)); pick = free[Math.floor(Math.random() * free.length)] ?? 0; }
  $('phoneCode').textContent = NET.code; const g = $('castGrid'); if (!g.children.length) g.innerHTML = Array.from({ length: CAST_N }, (_, i) => `<button type="button" data-i="${i}" aria-label="Contestant ${i + 1}"><img src="img/c${i}.webp" alt="" draggable="false"></button>`).join('');
  [...g.children].forEach((b, i) => { b.classList.toggle('sel', i === pick); b.disabled = taken.has(i); });
  $('phoneJoin').disabled = !!mine || !NET.hostOn; $('phoneJoin').textContent = mine ? "You're in" : 'Join the show';
  $('phoneNote').textContent = msg || (!NET.hostOn ? 'Open the game on the big screen first' : mine ? 'Watch the big screen. You can still switch contestant.' : '');
}
let lastKey = '';
function renderPhone() {
  const me = state.players[myIndex()], rank = E.byScore(state).findIndex(p => p.id === me.id) + 1, col = COLS[Math.max(0, seatOf(me))], M = $('pMid'), ph = state.phase, q = state.question, a = state.answers[me.id], type = roundType();
  $('phoneGame').style.setProperty('--pc', col); $('meFace').src = face(me); $('meName').textContent = me.name; $('mePos').textContent = state.players.length > 1 ? `${ORD(rank)} of ${state.players.length}` : 'Solo'; $('meScore').textContent = fmt(me.score);
  const key = [ph, state.roundIndex, state.qIndex, a ? 1 : 0].join(); if (key === lastKey) return; const fresh = key.split(',').slice(0, 3).join() !== lastKey.split(',').slice(0, 3).join(); lastKey = key;
  if (ph === 'intro') { const r = ROUNDS[type]; M.innerHTML = `<div class="big"><h2>${esc(r.title)}</h2><p>${esc(r.how)}</p></div>`; buzz(60); }
  else if (ph === 'question') {
    const cap = type === 'bigPoints' ? (q.value || 1000) : me.score, isStake = STAKE_TYPES.has(type);
    if (fresh) {
      buzz(30); const stake = () => Math.round(cap * stakePct / 10) * 10 > cap ? cap : Math.round(cap * stakePct / 10) * 10;
      M.innerHTML = `<p class="pq">${esc(q.question)}</p><div class="pTime"><i></i></div>${isStake ? `<div class="stake"><div><span>${cap ? 'Your stake' : 'Nothing to stake yet, just for pride'}</span><b id="stakeVal">${fmt(stake())}</b></div>${cap ? `<div class="stakeBtns">${[0, .25, .5, .75, 1].map(k => `<button data-k="${k}" class="${k === stakePct ? 'sel' : ''}">${k === 0 ? 'None' : k === 1 ? 'All' : k * 100 + '%'}</button>`).join('')}</div>` : ''}</div>` : ''}<div class="pBtns">${q.answers.map((t, i) => `<button data-i="${i}" style="--c:${ANSWER_COLS[i % 4]}"><i>${KEYS[i]}</i><span>${esc(t)}</span></button>`).join('')}</div><p class="lockMsg"></p>`;
      M.querySelectorAll('.stakeBtns button').forEach(b => b.onclick = () => { stakePct = +b.dataset.k; buzz(10); M.querySelectorAll('.stakeBtns button').forEach(o => o.classList.toggle('sel', o === b)); $('stakeVal').textContent = fmt(stake()); });
      M.querySelectorAll('.pBtns button').forEach(b => b.onclick = () => { if (M.querySelector('.pBtns').classList.contains('done')) return; const act = { type: 'answer', player: me.id, index: +b.dataset.i }; if (isStake) act.stake = stake(); if (!netSend({ t: 'act', a: act })) return; sfx('answerTap'); buzz([25, 40, 60]); lockIn(+b.dataset.i); });
    }
    if (a) lockIn(a.index);
  } else if (ph === 'reveal') {
    const hit = state.hitPlayer === me.id, ok = me.lastCorrect === true, d = me.lastDelta; buzz(ok ? [60, 50, 60, 50, 140] : hit ? 600 : 260);
    M.innerHTML = `<div class="big ${ok ? 'ok' : 'no'}"><h2>${hit ? 'Pied!' : ok ? 'Correct' : me.lastCorrect === false ? 'Wrong' : 'Too slow'}</h2><p>${d > 0 ? '+' + fmt(d) + ' points' : d < 0 ? '−' + fmt(-d) + ' points' : ok ? 'No points staked' : 'It was ' + esc(q.answers[q.correctIndex])}</p></div>`;
  } else if (ph === 'recap') M.innerHTML = `<div class="big"><img src="${face(me)}" alt=""><h2>${ORD(rank)}</h2><p>${rank === 1 ? 'Top of the board. Stay there.' : `${fmt(E.byScore(state)[0].score - me.score)} behind ${esc(E.byScore(state)[0].name)}`}</p></div>`;
  else if (ph === 'finished') { const w = state.winner && state.winner.id === me.id; buzz(w ? [100, 60, 100, 60, 400] : 80); M.innerHTML = `<div class="big ${w ? 'win' : ''}"><img src="${face(me)}" alt=""><h2>${w ? 'You win!' : ORD(rank)}</h2><p>${fmt(me.score)} points</p></div>`; }
}
function lockIn(i) { const b = $('pMid').querySelector('.pBtns'); if (!b) return; b.classList.add('done'); [...b.children].forEach((o, k) => { o.classList.toggle('mine', k === i); }); $('pMid').querySelectorAll('.stakeBtns button').forEach(o => { o.disabled = true; }); $('pMid').querySelector('.lockMsg').textContent = 'Locked in'; }
const ORD = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
const PHOTO_KEY = 'buzzer-quiz-photo';
async function photoFromFile(f) { // square selfie, shrunk to about 10 KB
  let img; try { img = await createImageBitmap(f); } catch (e) { img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(f); }); }
  const w = img.width, h = img.height, k = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = 200; c.getContext('2d').drawImage(img, (w - k) / 2, (h - k) * .35, k, k, 0, 0, 200, 200); return c.toDataURL('image/jpeg', .82);
}
function startPhone() {
  NET.id = lsGet('quizPhoneId') || ('p' + newCode() + newCode()); lsSet('quizPhoneId', NET.id); phoneScreen('phoneLobby'); $('phoneName').value = lsGet('quizName') || ''; renderPhoneLobby(); netConnect();
  const showPhoto = () => { const p = lsGet(PHOTO_KEY); $('pPic').style.backgroundImage = p ? `url(${p})` : ''; $('pPic').classList.toggle('has', !!p); show('unsnap', !!p); };
  $('pPic').onclick = () => $('pFile').click(); $('pFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const u = await photoFromFile(f); lsSet(PHOTO_KEY, u); showPhoto(); if (joined) netSend({ t: 'photo', photo: u }); } catch (er) {} };
  $('unsnap').onclick = () => { lsSet(PHOTO_KEY, null); showPhoto(); if (joined) netSend({ t: 'photo', photo: null }); }; showPhoto();
  $('castGrid').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; pick = +b.dataset.i; buzz(12); if (joined) hello(); renderPhoneLobby(); };
  $('phoneJoin').onclick = () => { if (!$('phoneName').value.trim()) { $('phoneName').focus(); renderPhoneLobby('Add your name first'); return; } joined = true; hello(); buzz(40); try { navigator.wakeLock?.request('screen').catch(() => {}); } catch (e) {} };
  (function f() { requestAnimationFrame(f); if (!state || state.phase !== 'question') return; const t = $('pMid').querySelector('.pTime'); if (!t) return; const left = Math.max(0, state.deadline - now()); t.firstChild.style.transform = `scaleX(${Math.min(1, left / ROUNDS[roundType()].ms)})`; t.classList.toggle('hot', left < 5000); })();
}
function loadQR() { return new Promise(res => { if (window.qrcode) return res(window.qrcode); const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js'; s.onload = () => res(window.qrcode || null); s.onerror = () => res(null); document.head.appendChild(s); }); }

// ================================================================ start-up
if (NET.mode === 'host') startHost();
else if (NET.mode === 'player') { show('splash', false); startPhone(); }
else {
  // starting here rather than by loading a new page keeps the click, so the browser lets the music play
  $('btnTv').onclick = () => { history.replaceState(null, '', location.pathname + '?tv'); document.documentElement.requestFullscreen?.().catch(() => {}); startHost(); };
  $('joinCard').onsubmit = e => { e.preventDefault(); const c = cleanCode($('joinCodeInput').value); if (c) location.href = location.pathname + '?join=' + c; };
}
