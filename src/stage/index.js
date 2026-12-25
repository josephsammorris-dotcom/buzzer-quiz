// The studio director: owns the renderer, picks camera shots, and turns game events into television.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect, ToneMappingEffect, ToneMappingMode, SMAAEffect, SMAAPreset, DepthOfFieldEffect, HueSaturationEffect, BrightnessContrastEffect, NoiseEffect, BlendFunction, Effect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { U, NO_REFLECT, PLAYER_COLS, damp, easeInOut, lerp, smooth } from './shared.js';
import { createFloor } from './floor.js';
import { createLedWall } from './ledwall.js';
import { buildSet, Desk, deskSlots } from './set.js';
import { createLights, studioEnvironment } from './lights.js';
import { Person, CAST } from './people.js';
import { createCrowd } from './crowd.js';
import { createFx } from './fx.js';

// Heaviest first. The page starts on 'high' and steps itself up or down from measured frame times.
export const QUALITY = {
  ultra: { dpr: 1.5, refl: .75, ao: true, dof: true, crowd: 1, shadow: 2048, msaa: 4, conf: 1 },
  high: { dpr: 1, refl: .5, ao: true, dof: true, crowd: 1, shadow: 2048, msaa: 4, conf: 1 },
  medium: { dpr: 1, refl: .4, ao: false, dof: false, crowd: .75, shadow: 1024, msaa: 2, conf: .7 },
  low: { dpr: .75, refl: .3, ao: false, dof: false, crowd: .5, shadow: 1024, msaa: 0, conf: .45 },
  potato: { dpr: .55, refl: 0, ao: false, dof: false, crowd: .3, shadow: 0, msaa: 0, conf: .3 },
};
const TIERS = Object.keys(QUALITY);

// One invalid pixel (a divide by zero deep in some material) would be smeared over the entire picture by the
// bloom and turn the TV black. This runs straight after the scene is drawn and stops that ever happening.
class SafePixels extends Effect { constructor() { super('SafePixels', 'float ok(float v){ return (v >= 0. && v < 4000.) ? min(v, 60.) : 0.; } void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){ o = vec4(ok(c.r), ok(c.g), ok(c.b), 1.); }', { blendFunction: BlendFunction.SRC }); } }

export async function createStage(canvas, { onProgress = () => {}, quality, manual = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#030308'); scene.fog = new THREE.FogExp2('#0a0820', .012); scene.environment = studioEnvironment(renderer); scene.environmentIntensity = 0;
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, .3, 80); camera.layers.enable(NO_REFLECT); scene.add(camera);

  const floor = createFloor(scene), wall = createLedWall(scene), set = buildSet(scene), lights = createLights(scene), fx = createFx(scene);
  let crowd = null;

  // ---------------- post
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: .25, intensity: .6, radius: .68 });
  const dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 10, worldFocusRange: 6, bokehScale: 2.3, resolutionScale: .5 });
  const grade = new BrightnessContrastEffect({ brightness: .012, contrast: .07 }), sat = new HueSaturationEffect({ saturation: .1 }), vig = new VignetteEffect({ offset: .28, darkness: .62 }), tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true }); noise.blendMode.opacity.value = .16;
  let ao = null, dofPass = null;
  function buildPasses(Q) {
    composer.removeAllPasses(); composer.multisampling = Q.msaa; composer.addPass(new RenderPass(scene, camera)); composer.addPass(new EffectPass(camera, new SafePixels())); ao = null; dofPass = null;
    if (Q.ao) { ao = new N8AOPostPass(scene, camera, 960, 540); Object.assign(ao.configuration, { aoRadius: .7, distanceFalloff: .6, intensity: 2.6, halfRes: true, depthAwareUpsampling: true, gammaCorrection: false, transparencyAware: false }); ao.setQualityMode('Medium'); composer.addPass(ao); }
    if (Q.dof) { dofPass = new EffectPass(camera, dof); composer.addPass(dofPass); }
    if (Q.ao || Q.dof) composer.addPass(new EffectPass(camera, new SafePixels())); // and again after AO/focus blur
    composer.addPass(new EffectPass(camera, bloom, vig, tone, sat, grade, noise)); if (!Q.msaa) composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.LOW })));
  }

  // ---------------- quality
  let tier = quality && QUALITY[quality] ? quality : 'high', W = 0, H = 0, ratio = 0;
  function applyQuality(name) {
    tier = name; const Q = QUALITY[name]; buildPasses(Q); lights.setShadow(Q.shadow); crowd?.setDensity(Q.crowd); fx.density(Q.conf); W = 0; resize();
  }
  function resize() {
    // measure the window, never the canvas: the canvas's own size is what we are about to set
    const w = innerWidth, h = innerHeight, r = devicePixelRatio || 1, Q = QUALITY[tier]; if (!w || !h || (w === W && h === H && r === ratio)) return; W = w; H = h; ratio = r;
    // cap at roughly 1440p worth of pixels so a 4K TV doesn't quadruple the work
    let dpr = Math.min(r, 2) * Q.dpr; const px = w * h * dpr * dpr, cap = name2cap[tier]; if (px > cap) dpr *= Math.sqrt(cap / px);
    renderer.setPixelRatio(dpr); composer.setSize(w, h, false); // false = leave the CSS size alone, so it always fills the screen
    floor.setScale(w * dpr, h * dpr, Q.refl); camera.aspect = w / h;
  }
  const name2cap = { ultra: 3840 * 2160 * .6, high: 1920 * 1080 * 1.15, medium: 1920 * 1080, low: 1280 * 720 * 1.1, potato: 960 * 540 * 1.2 };
  applyQuality(tier); addEventListener('resize', resize);

  // ---------------- cast
  const host = new Person(); scene.add(host.root); host.root.visible = false; host.root.position.set(-8.6, 0, 1.6);
  const players = []; // { person, desk, char, slot, ready }
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---------------- camera shots. Each returns where to stand, what to look at, lens, and how far to slide the
  // whole picture so the on-screen graphics have room (sx/sy are fractions of the frame).
  const span = () => { const s = players.map(p => p.slot); return s.length ? [Math.min(...s.map(a => a.x)), Math.max(...s.map(a => a.x))] : [-.5, .5]; };
  const focusP = V(0, 1.4, 0); let focusId = 0;
  const SHOTS = {
    dark: t => ({ p: V(Math.sin(t * .05) * 1.5, 1.5, 13.5 - t * .12), l: V(0, 3.2, -6), f: 34, dof: 20 }),
    build: t => ({ p: V(-6 + t * .9, 6.8 - t * .35, 17 - t * .55), l: V(0, 2.6, -2), f: 38, dof: 16 }),
    hostWalk: t => { const h = host.root.position; return { p: V(h.x + 1.9 - t * .06, 1.55, h.z + 5.4), l: V(h.x + .35, 1.18, h.z), f: 30, dof: 5.6 }; },
    lobby: t => { const [a, b] = span(), w = Math.max(7.6, b - a + 4.4); const d = w * .92; return { p: V(Math.sin(t * .11) * 1.1 - .5, 1.7 + Math.sin(t * .16) * .25, d + .4), l: V((a + b) / 2 * .9 + .15, 2.35, 0), f: 45, sx: .19, dof: d, range: 12 }; },
    join: t => ({ p: V(focusP.x + 1.1 - t * .16, 1.62, focusP.z + 3.3), l: V(focusP.x, 1.28, focusP.z), f: 31, sx: .2, dof: 3.3 }),
    intro: t => ({ p: V(5.4 - t * 1.7, 1.1 + t * .55, 9.4 - t * .8), l: V(0, 3.7 - t * .05, -6.4), f: 40, dof: 15 }),
    crane: t => ({ p: V(-7.5 + t * 1.5, 5.6 - t * .5, 17.8 - t * .8), l: V(0, 2.2, -2), f: 40, dof: 16 }),
    question: t => { // the whole LED wall, with everyone standing in front of its foot
      const [a, b] = span(), lo = a - 2.7, hi = b + .75, cy = 2.05, need = (hi - lo) / 2 + .1, cx = (lo + hi) / 2 * .45; let d = 12.4; const H_ = d => Math.max(Math.atan((7.05 + Math.abs(cx)) / (d + 5.3)), Math.atan((need + Math.abs((lo + hi) / 2 - cx)) / (d - .9)));
      while (d < 17.5 && Math.atan(7.05 / (d + 5.3)) < H_(d) - .005) d += .4;
      const top = Math.atan((7.62 - cy) / (d + 7)), bot = Math.atan((-.12 - cy) / (d - 1.1)), v = Math.max(top - bot, 2 * Math.atan(Math.tan(H_(d)) / camera.aspect)), mid = (top + bot) / 2, sway = Math.sin(t * .13) * .22;
      return { p: V(cx + sway, cy, d), l: V(cx + sway * .6, cy + Math.tan(mid) * 12, d - 12), f: v * 180 / Math.PI, dof: d + 3, range: 60 }; },
    single: t => ({ p: V(focusP.x + .95 - t * .13, 1.72 - t * .02, focusP.z + 2.75 - t * .06), l: V(focusP.x, 1.42, focusP.z), f: 32, sy: -.06, dof: 2.8 }),
    pie: t => ({ p: V(focusP.x + .75, 1.62, focusP.z + 2.15 - t * .05), l: V(focusP.x, 1.5, focusP.z), f: 34, sy: -.09, dof: 2.2 }),
    line: t => { const [a, b] = span(); return { p: V(b + 2.4 - t * .25, 1.75, 3.9), l: V((a + b) / 2 - .4, 1.25, .4), f: 35, sy: -.05, dof: 4.6 }; },
    recap: t => ({ p: V(focusP.x + 1.8 - t * .14, 1.35, focusP.z + 3.9), l: V(focusP.x, 1.45, focusP.z), f: 32, sx: -.2, dof: 4.1 }),
    final: t => ({ p: V(focusP.x + Math.sin(t * .22) * 2.3, 1.05 + Math.sin(t * .17) * .4, focusP.z + 4.7 + Math.cos(t * .22) * .5), l: V(focusP.x, 1.75, focusP.z), f: 34, sx: .17, dof: 4.8 }),
    finalWide: t => ({ p: V(Math.sin(t * .16) * 6, 3.4 + Math.sin(t * .2) * 1.2, 13.4), l: V(0, 2.8, -1.5), f: 44, sx: .16, dof: 13 }),
  };
  let shot = 'dark', shotT = 0, from = null, moveDur = 0; const live = { p: V(0, 1.5, 13), l: V(0, 3, 0), f: 34, sx: 0, sy: 0, dof: 14, range: 5 };
  function cut(name, move = 0) { if (name === shot && !move) return; from = move ? { p: live.p.clone(), l: live.l.clone(), f: live.f, sx: live.sx, sy: live.sy, dof: live.dof, range: live.range } : null; moveDur = move; shot = name; shotT = 0; }
  function camTick(dt, t) {
    shotT += dt; const s = SHOTS[shot](shotT); s.sx ??= 0; s.sy ??= 0;
    // shots are framed for 16:9. In a squarer window, widen the lens so the sides aren't cut off (the question
    // shot already works its distance out from the window shape)
    const squeeze = 16 / 9 / camera.aspect; if (squeeze > 1 && shot !== 'question') s.f = Math.min(88, Math.atan(Math.tan(s.f * Math.PI / 360) * squeeze) * 360 / Math.PI);
    s.range ??= 4.5;
    if (from && shotT < moveDur) { const k = easeInOut(shotT / moveDur); live.p.lerpVectors(from.p, s.p, k); live.l.lerpVectors(from.l, s.l, k); for (const q of ['f', 'sx', 'sy', 'dof', 'range']) live[q] = lerp(from[q], s[q], k); }
    else { from = null; live.p.copy(s.p); live.l.copy(s.l); live.f = s.f; live.sx = s.sx; live.sy = s.sy; live.dof = s.dof; live.range = s.range; }
    // gentle hand-held breathing
    const n = .012; camera.position.set(live.p.x + Math.sin(t * .9) * n + Math.sin(t * 2.3) * n * .4, live.p.y + Math.sin(t * 1.1 + 2) * n, live.p.z); camera.lookAt(live.l.x + Math.sin(t * .7 + 1) * n, live.l.y + Math.cos(t * .8) * n, live.l.z); camera.rotateZ(Math.sin(t * .35) * .0025);
    camera.fov = live.f; { const vw = 1000 * W / H; camera.setViewOffset(vw, 1000, -live.sx * vw, live.sy * 1000, vw, 1000); }; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    dof.cocMaterial.worldFocusDistance = live.dof; dof.cocMaterial.worldFocusRange = live.range; fx.setPix(renderer.domElement.height, live.f);
  }

  // ---------------- contestants
  function layout(instant) {
    const sl = deskSlots(Math.max(1, players.length)); players.forEach((p, i) => { p.slot = sl[i]; if (instant || !p.placed) { p.placed = true; p.x = sl[i].x; p.z = sl[i].z; p.yaw = sl[i].yaw; } });
  }
  function setPlayers(list) { // [{ key, name, char, photo, score }]
    const fresh = [];
    for (let i = players.length - 1; i >= 0; i--) if (!list.some(l => l.key === players[i].key)) { const p = players[i]; p.desk.group.removeFromParent(); p.desk.dispose(); p.person.dispose(); players.splice(i, 1); }
    list.forEach((l, i) => {
      let p = players.find(a => a.key === l.key);
      if (p && p.char !== l.char) { p.person.dispose(); p.person = null; }
      if (!p) { p = { key: l.key, desk: new Desk(PLAYER_COLS[l.seat ?? i]) }; scene.add(p.desk.group); players.push(p); fresh.push(p); }
      p.seat = l.seat ?? i;
      if (!p.person) { p.char = l.char; const c = CAST[l.char] || CAST[0], me = p.person = new Person(); me.root.visible = false; scene.add(me.root); me.load(`people/${c[0]}.glb`, c[2]).then(() => { if (p.person !== me) return; me.root.visible = true; p.appear = 1; me.setFace('smile'); me.play('wave', { onDone: () => me.setFace('neutral') }); lights.follow(null, 0); }).catch(e => console.error('contestant failed to load', e)); }
      p.desk.setPhoto(l.photo || null); p.desk.set({ name: l.name, score: l.score || 0 });
    });
    players.sort((a, b) => a.seat - b.seat); layout();
    return fresh;
  }
  const focus = i => { const p = players[i]; if (!p) return; focusId = i; focusP.set(p.slot.x, 1.4, p.slot.z - .62); };
  const at = i => players[i];

  // ---------------- cues, called by the game
  let phase = 'dark', joinTimer = 0, strobeT = 0, cueQ = []; const later = (s, f) => { const id = cueId; cueQ.push({ t: s, f: () => { if (id === cueId) f(); } }); };
  let hypeT = 0, beamSpeed = 1, cueId = 0; // cueId stops a delayed cue from one scene firing in the next
  const everyone = f => players.forEach((p, i) => p.person?.ready && f(p.person, i, p));
  const api = {
    renderer, scene, camera, players, host, lights, fx, wall, U, CAST, SHOTS,
    get tier() { return tier; }, setQuality(n) { auto.on = false; applyQuality(n); }, get phase() { return phase; }, get shot() { return shot; },
    setPlayers, cut,
    dark() { phase = 'dark'; lights.mood('dark', true); wall.set({ rays: 0, ribbons: .25, calm: 0 }); wall.clear(); cut('dark'); hypeT = 0; host.root.visible = false; },
    build() { if (phase !== 'dark') return; phase = 'build'; lights.mood('build'); lights.pattern('sweep'); strobeT = 3.2; wall.set({ rays: 1, ribbons: 1 }); wall.logo(); wall.burst(); U.pulse.value = 1; hypeT = .5; cut('build'); },
    drop() { fx.rain(true); fx.cannon(); fx.pyro(1.4); U.pulse.value = 1; hypeT = .9; cut('crane'); },
    hostEntrance() { phase = 'walkon'; host.root.visible = true; host.root.position.set(-7.6, 0, 3.1); host.yaw = Math.PI / 2; host.setFace('smile'); lights.mood('lobby'); lights.pattern('cross'); lights.follow(V(-4, 1, 3.1)); cut('hostWalk'); host.walkTo(-.2, 3.1, () => { host.targetYaw = 0; host.look = V(0, 1.6, 12); host.play('wave', { onDone: () => { host.play('talk', { onDone: () => api.hostHome() }); } }); fx.pyro(1.2); fx.cannon(); lights.follow(null, 0); later(4.2, () => { if (phase === 'walkon') api.lobby(); }); }); },
    hostHome() { const [a] = span(), x = Math.min(a, -.4) - 1.6; host.walkTo(x, 1.25, () => { host.targetYaw = .22; host.play('idle'); }); },
    lobby() { cueId++; phase = 'lobby'; lights.mood('lobby'); lights.pattern('drift'); wall.logo(); wall.set({ rays: .7, ribbons: 1, calm: 0 }); hypeT = .16; fx.rain(false); cut('lobby', 2.4); if (!host.root.visible) { host.root.visible = true; host.root.position.set(span()[0] - 1.6, 0, 1.25); host.yaw = host.targetYaw = .22; } },
    joined(key) { const i = players.findIndex(p => p.key === key); if (i < 0) return; focus(i); U.pulse.value = .8; floor.shock(PLAYER_COLS[players[i].seat]); hypeT = .5; if (phase === 'lobby') { lights.follow(V(focusP.x, 1, focusP.z)); cut('join'); joinTimer = 3.4; if (!host.walk) api.hostHome(); } },
    intro(n, total, title, sub) { cueId++; phase = 'intro'; fx.clean(); fx.rain(false); lights.mood('intro'); lights.pattern('sweep'); lights.follow(null, 0); wall.set({ rays: 1, ribbons: .8, calm: 0 }); wall.title(`Round ${n} of ${total}`, title, sub); wall.burst(); floor.shock('#ffd27a'); U.pulse.value = 1; strobeT = .7; hypeT = .55; cut('intro'); everyone(p => { p.look = null; p.setFace('smile'); p.play('clap'); }); host.setFace('smile'); host.look = V(0, 1.8, 12); host.root.position.set(span()[0] - 1.6, 0, 1.25); host.walk = null; host.targetYaw = .22; host.play('talk'); players.forEach(p => p.desk.set({ state: 'idle' })); },
    board: (o, fresh) => wall.board(o, fresh), timer: (k, hot) => wall.timer(k, hot),
    // where a rectangle of the wall currently sits on screen, in CSS pixels (used to pin the video player to it)
    project(r) { return [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([a, b]) => { const v = wall.corner(a, b).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; }); },
    question(kind) { cueId++; const first = phase !== 'question'; phase = 'question'; fx.clean(); fx.rain(false); lights.mood('question'); lights.pattern('drift'); lights.follow(null, 0); wall.set({ rays: .15, ribbons: .75, calm: .55 }); hypeT = 0; cut('question', first && shot === 'intro' ? 1.5 : 0); everyone(p => { p.look = Math.random() < .35 ? V(p.root.position.x * .3, 5, -6) : V(p.root.position.x * .5, 2.6, 11); p.setFace('focus'); p.play(Math.random() < .5 ? 'think' : 'idle'); }); players.forEach(p => p.desk.set({ state: 'idle' })); host.setFace('neutral'); host.look = V(1, 2.2, 10); host.play(Math.random() < .6 ? 'presL' : 'talk'); },
    tense() { lights.mood('tense'); lights.pattern('cross'); hypeT = .08; everyone((p, i, o) => { if (o.desk.data.state !== 'locked') p.setFace('shock'); }); },
    locked(i) { const p = at(i); if (!p) return; p.desk.set({ state: 'locked' }); if (p.person.ready) { p.person.setFace('smile'); p.person.look = null; } },
    // res: [{ correct: true|false|null, delta, score }], star = index to feature
    reveal(res, star, pieAt, hold = 0) {cueId++; 
      phase = 'reveal'; const any = res.some(r => r.correct === true); lights.mood(any ? 'good' : 'bad'); lights.pattern(any ? 'fan' : 'cross'); wall.burst(); wall.set({ rays: any ? .6 : .2, calm: .3 }); U.pulse.value = 1; floor.shock(any ? '#5dffa6' : '#ff3b5f'); hypeT = any ? .72 : .1;
      res.forEach((r, i) => { const p = at(i); if (!p) return; p.desk.set({ state: r.correct === true ? 'correct' : r.correct === false ? 'wrong' : 'idle', delta: r.delta, score: r.score }); const m = p.person; if (!m.ready) return; m.look = null; if (r.correct === true) { m.setFace('joy'); m.play('cheer'); } else if (r.correct === false) { m.setFace('sad'); m.play(Math.random() < .5 ? 'shrug' : 'sad', { onDone: () => m.play('sad') }); } else { m.setFace('shock'); m.play('shrug'); } });
      if (any) { later(hold, () => { if (phase === 'reveal') fx.cannon(); }); /* not before: nothing flies in front of the answer */ host.setFace('joy'); host.play(Math.random() < .5 ? 'clap' : 'cheer'); } else { host.setFace('sad'); host.play('shrug'); }
      if (pieAt != null && at(pieAt)) { focus(pieAt); later(hold, () => { if (phase === 'reveal') cut('line'); }); later(hold + 1.1, () => { if (phase !== 'reveal') return; cut('pie'); const v = at(pieAt).person; v.setFace('shock'); v.look = V(focusP.x + 1, 1.7, 6); v.play('idle', { fade: .25 }); lights.follow(V(focusP.x, 1.2, focusP.z)); fx.throwPie(v, () => { v.recoil = 1; v.setFace('sad'); hypeT = 1; U.pulse.value = 1; at(pieAt).desk.set({ state: 'hit' }); api.onPie?.(); later(.9, () => v.play('shrug', { onDone: () => v.play('sad') })); host.setFace('joy'); host.play('clap'); }); }); }
      else if (star != null && at(star)) { focus(star); lights.follow(V(focusP.x, 1, focusP.z)); later(hold, () => { if (phase === 'reveal') cut('single'); }); if (players.length > 1) later(hold + 2.3, () => { if (phase === 'reveal') { cut('line'); lights.follow(null, 0); } }); } else later(hold, () => { if (phase === 'reveal') cut('line'); });
    },
    recap(leader) { cueId++; phase = 'recap'; fx.clean(); lights.mood('recap'); lights.pattern('drift'); wall.set({ rays: .8, ribbons: 1, calm: .2 }); wall.clear(); hypeT = .45; focus(leader); lights.follow(V(focusP.x, 1, focusP.z)); cut('recap'); everyone((p, i) => { p.look = i === leader ? null : V(focusP.x, 1.5, focusP.z + 1); p.setFace(i === leader ? 'joy' : 'smile'); p.play(i === leader ? 'cheer' : 'clap'); }); players.forEach(p => p.desk.set({ state: 'idle' })); host.setFace('smile'); host.play('clap'); },
    finale(win, name, score, photo) { cueId++; phase = 'final'; fx.clean(); lights.mood('final'); lights.pattern('sweep'); strobeT = 1.6; wall.set({ rays: 1, ribbons: .7, calm: 0 }); wall.winner(name, score, photo, PLAYER_COLS[at(win)?.seat || 0]); wall.burst(); U.pulse.value = 1; hypeT = 1; fx.rain(true); fx.cannon(); fx.pyro(6); floor.shock('#ffe39a'); focus(win); lights.follow(V(focusP.x, 1, focusP.z)); cut('finalWide'); later(3.2, () => { if (phase === 'final') cut('final'); }); later(7, () => { if (phase === 'final') { fx.cannon(); fx.pyro(3); } }); { const loop = () => { if (phase !== 'final') return; cut(shot === 'final' ? 'finalWide' : 'final', 0); if (shot === 'finalWide') fx.pyro(2); later(9, loop); }; later(12, loop); } everyone((p, i) => { p.look = null; if (i === win) { p.setFace('joy'); p.party('cheer'); } else { p.setFace('smile'); p.play('clap'); } }); players.forEach((p, i) => p.desk.set({ state: i === win ? 'winner' : 'idle' })); host.setFace('joy'); host.party('dance'); },
    step, render: () => composer.render(1 / 60),
  };

  // ---------------- loading
  let done = 0; const total = 3, tickP = () => onProgress(++done / total);
  const loads = [host.load('host.glb', 'm', true).then(() => { host.actions.talk; tickP(); }), createCrowd(scene, set.seats, 1).then(c => { crowd = c; c.setDensity(QUALITY[tier].crowd); tickP(); }), (document.fonts?.load ? Promise.all([document.fonts.load('900 100px Archivo'), document.fonts.load('italic 900 100px Archivo'), document.fonts.load('600 40px Archivo')]) : Promise.resolve()).catch(() => {}).then(tickP)];
  await Promise.all(loads);

  // ---------------- main loop
  function step(dt) {
    U.time.value += dt; const t = U.time.value;
    for (let i = cueQ.length - 1; i >= 0; i--) { cueQ[i].t -= dt; if (cueQ[i].t <= 0) { const f = cueQ[i].f; cueQ.splice(i, 1); f(); } }
    if (joinTimer > 0) { joinTimer -= dt; if (joinTimer <= 0 && phase === 'lobby') { lights.follow(null, 0); hypeT = .16; cut('lobby', 1.8); api.hostHome(); } }
    strobeT = Math.max(0, strobeT - dt); lights.strobe = strobeT; U.hype.value = damp(U.hype.value, hypeT, 2.2, dt);
    for (const p of players) { p.x = damp(p.x, p.slot.x, 4, dt); p.z = damp(p.z, p.slot.z, 4, dt); p.desk.group.position.x = p.x; p.desk.group.position.z = p.z; p.desk.group.rotation.y = p.slot.yaw; p.desk.tick(dt, t); const m = p.person; const s = Math.sin(p.slot.yaw), c = Math.cos(p.slot.yaw); m.root.position.set(p.x - s * .62, 0, p.z - c * .62); m.targetYaw = p.slot.yaw; m.tick(dt, t); }
    if (host.root.visible) host.tick(dt, t);
    lights.hush = shot === 'question'; set.tick(t); wall.tick(dt); floor.tick(dt); fx.tick(dt); lights.tick(dt, t, beamSpeed); camTick(dt, t);
  }
  function frame(dt) { renderer.info.reset(); step(dt); floor.update(renderer, camera); composer.render(dt); }
  api.frame = frame;
  const auto = { on: !quality, acc: 0, n: 0, wait: 3 };
  const clock = new THREE.Clock(); let hidden = false;
  if (!manual) renderer.setAnimationLoop(() => {
    const raw = clock.getDelta(), dt = Math.min(raw, .2); resize(); frame(dt); api.fps = 1 / Math.max(raw, .001);
    // adaptive quality: judge on a rolling window, ignore hitches from loading and hidden tabs
    if (raw > 1) auto.wait = Math.max(auto.wait, 1); // came back from another tab
    else if (auto.on) { if (auto.wait > 0) auto.wait -= raw; else { auto.acc += raw; if (++auto.n >= 90 || auto.acc > 4) { const ms = auto.acc / auto.n * 1000, i = TIERS.indexOf(tier); auto.acc = auto.n = 0; if (ms > 26 && i < TIERS.length - 1) { applyQuality(TIERS[i + (ms > 60 && i < 3 ? 2 : 1)]); auto.wait = 2; auto.locked = true; } } } }
  });
  if (!manual) { // draw everything once behind the loading screen, so nothing stutters the first time it appears
    host.root.visible = true; fx.warm(true); lights.mood('final', true); wall.logo(); frame(.016); fx.warm(false); }
  api.dark(); step(.016); onProgress(1);
  return api;
}
