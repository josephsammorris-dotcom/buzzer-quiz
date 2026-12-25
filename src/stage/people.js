// Host and contestants: realistic rigged characters (Microsoft Rocketbox, MIT) with motion-captured clips,
// facial expressions, blinking, and heads that look at whatever matters.
import * as THREE from 'three';
import { loader, damp, rnd } from './shared.js';

// id -> file, name shown on the phone picker, which motion set fits
export const CAST = [
  ['Female_Adult_01', 'Holly', 'f'], ['Male_Adult_17', 'Sami', 'm'], ['Female_Party_02', 'Tasha', 'f'], ['Delivery_Male_01', 'Rocco', 'm'],
  ['Female_Adult_12', 'Kit', 'f'], ['Male_Adult_12', 'Marcus', 'm'], ['Female_Adult_03', 'Yuki', 'f'], ['Male_Adult_13', 'Colin', 'm'],
  ['Chef_Female_01', 'Chef', 'f'], ['Pilot_Male_01', 'Captain', 'm'], ['Business_Female_02', 'Barbara', 'f'], ['Male_Adult_10', 'Ken', 'm'],
];
export const GROUPS = { cheer: ['cheerA', 'cheerB', 'cheerC', 'cheerD'], dance: ['danceA', 'danceB'], idle: ['idle', 'idle2'], talk: ['talkA', 'talkB'] };
const FACE = {
  neutral: {}, focus: { browDnL: .35, browDnR: .35, press: .2 }, smile: { smileL: 1.25, smileR: 1.25, squintL: .5, squintR: .5, browUp: .15 },
  joy: { smileL: 1.5, smileR: 1.5, jaw: .55, squintL: .8, squintR: .8, browUp: .45 }, sad: { frownL: 1.2, frownR: 1.2, browUp: 1, press: .35 },
  shock: { jaw: .8, wideL: 1, wideR: 1, browUp: 1, funnel: .4 },
};

let animCache = {};
async function anims(sex) {
  if (!animCache[sex]) animCache[sex] = loader.loadAsync(`anims-${sex}.glb`).then(g => { const m = {}; for (const c of g.animations) m[c.name] = c; return m; });
  return animCache[sex];
}
const fileCache = {};
const wait = ms => new Promise(r => setTimeout(r, ms));
const fetchModel = url => fileCache[url] || (fileCache[url] = loader.loadAsync(url).catch(() => wait(1200).then(() => loader.loadAsync(url))).catch(e => { delete fileCache[url]; throw e; })); // one retry covers a dropped connection

const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _e = new THREE.Euler();

export class Person {
  constructor() { this.root = new THREE.Group(); this.actions = {}; this.cur = null; this.face = 'neutral'; this.w = {}; this.blink = rnd(1, 4); this.look = null; this.lookW = 0; this.yaw = 0; this.targetYaw = 0; this.walk = null; this.ready = false; this.faces = []; }
  async load(url, sex) {
    const [g, clips] = await Promise.all([fetchModel(url), anims(sex)]);
    this.model = g.scene; delete fileCache[url]; // each file is used by one person only
    this.root.add(this.model);
    this.model.traverse(o => {
      if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; const m = o.material; m.envMapIntensity = .75;
      if (m.name === 'body' && /Chef/.test(url)) m.color.setScalar(.62); // pure white cloth blows out under stage light
      if (m.name === 'opacity') { m.alphaTest = .32; m.alphaToCoverage = true; m.side = THREE.DoubleSide; m.roughness = .7; }
      if (m.name === 'head') { m.envMapIntensity = .6; m.normalScale?.set(.9, .9); }
      for (const t of ['map', 'normalMap', 'roughnessMap']) if (m[t]) m[t].anisotropy = 8;
      if (o.morphTargetDictionary) this.faces.push(o);
    });
    const B = n => this.model.getObjectByName(n); this.hip = B('Bip01'); this.head = B('Bip01_Head'); this.neck = B('Bip01_Neck');
    const rest = this.hip.position.y; const base = clips.idle.tracks.find(t => t.name === 'Bip01.position').values[1]; const k = rest / base;
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const n in clips) {
      const c = clips[n].clone();
      for (const t of c.tracks) if (t.name === 'Bip01.position') { t.values = t.values.slice(); const x0 = t.values[0], z0 = t.values[2]; for (let i = 0; i < t.values.length; i += 3) { t.values[i] = (t.values[i] - x0) * (n === 'walk' ? 0 : .8); t.values[i + 1] *= k; t.values[i + 2] = (t.values[i + 2] - z0) * (n === 'walk' ? 0 : .8); } }
      this.actions[n] = this.mixer.clipAction(c);
    }
    this.mixer.addEventListener('finished', e => { if (e.action === this.cur) { const f = this.onDone; this.onDone = null; f ? f() : this.play('idle'); } });
    this.ready = true; this.play('idle', { fade: 0 }); this.mixer.setTime(rnd(6)); return this;
  }
  play(name, { fade = .35, loop, speed = 1, onDone, from = 0 } = {}) {
    if (!this.ready) return; const list = GROUPS[name]; const pick = list ? list.filter(n => this.actions[n]) : null; const n = pick ? pick[Math.floor(Math.random() * pick.length)] : name; const a = this.actions[n]; if (!a) return;
    const loops = loop ?? /^(idle|walk|think|clap|sad)/.test(n); if (this.cur === a && loops) return;
    a.reset(); a.time = from; a.setLoop(loops ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true; a.timeScale = speed; a.enabled = true; a.setEffectiveWeight(1);
    if (this.cur && this.cur !== a && fade) { a.fadeIn(fade); this.cur.fadeOut(fade); } else if (this.cur && this.cur !== a) this.cur.stop();
    a.play(); this.cur = a; this.clip = n; this.onDone = onDone || null;
  }
  // keep cheering/dancing until told otherwise
  party(group = 'dance') { this.play(group, { onDone: () => this.party(Math.random() < .5 ? 'cheer' : 'dance') }); }
  walkTo(x, z, onArrive, speed = 1.25) {
    const p = this.root.position, d = Math.hypot(x - p.x, z - p.z); if (d < .05) { onArrive?.(); return; }
    this.targetYaw = Math.atan2(x - p.x, z - p.z); this.walk = { x0: p.x, z0: p.z, x1: x, z1: z, t: 0, dur: d / speed, onArrive }; this.play('walk', { fade: .3 });
  }
  setFace(f) { this.face = f; }
  headPos(out = new THREE.Vector3()) { if (this.head) { this.head.getWorldPosition(out); out.y += .08; } else out.copy(this.root.position).setY(1.65); return out; }
  tick(dt, t) {
    if (!this.ready) return;
    if (this.walk) { const w = this.walk; w.t += dt; const k = Math.min(1, w.t / w.dur); this.root.position.x = w.x0 + (w.x1 - w.x0) * k; this.root.position.z = w.z0 + (w.z1 - w.z0) * k; if (k >= 1) { this.walk = null; this.play('idle', { fade: .4 }); w.onArrive?.(); } }
    const d = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw)); this.yaw += d * (1 - Math.exp(-6 * dt)); this.root.rotation.y = this.yaw;
    this.mixer.update(dt);
    // eyes/head toward the point of interest, on top of whatever the body is doing
    this.lookW = damp(this.lookW, this.look ? 1 : 0, 3, dt);
    if (this.lookW > .01 && this.head) {
      this.root.updateMatrixWorld(true); if (this.look) (this.lookP ||= this.look.clone()).lerp(this.look, 1 - Math.exp(-4 * dt)); this.head.getWorldPosition(_v); _v2.copy(this.lookP).sub(_v);
      let yaw = Math.atan2(_v2.x, _v2.z) - this.yaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); const pitch = Math.atan2(_v2.y, Math.hypot(_v2.x, _v2.z));
      const Y = THREE.MathUtils.clamp(yaw, -.85, .85) * this.lookW * .5, P = THREE.MathUtils.clamp(pitch, -.4, .5) * this.lookW * .5;
      for (const b of [this.neck, this.head]) { b.parent.getWorldQuaternion(_pq); _q.setFromAxisAngle(_v.set(0, 1, 0), Y); const r = _q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), -P)); b.quaternion.premultiply(_pq.clone().invert().multiply(r).multiply(_pq)); b.updateMatrixWorld(true); }
    }
    if (this.recoil > 0) { this.recoil = Math.max(0, this.recoil - dt * 1.1); const s = this.model.getObjectByName('Bip01_Spine1'); if (s) s.rotateZ(-Math.sin(Math.min(1, (1 - this.recoil) * 5) * Math.PI / 2) * this.recoil * .55); }
    // face
    this.blink -= dt; const bl = this.blink < .14 ? Math.sin(Math.max(0, this.blink) / .14 * Math.PI) : 0; if (this.blink <= 0) this.blink = rnd(1.6, 5.2);
    const F = FACE[this.face] || FACE.neutral; const wob = .5 + .5 * Math.sin(t * 1.3 + this.root.position.x * 3);
    for (const o of this.faces) for (const k in o.morphTargetDictionary) { let v = F[k] || 0; if (this.face === 'joy' && k === 'jaw') v *= .55 + .6 * wob; this.w[k] = damp(this.w[k] || 0, v, 7, dt / this.faces.length); let x = this.w[k]; if (k === 'blinkL' || k === 'blinkR') x = Math.max(x, bl); o.morphTargetInfluences[o.morphTargetDictionary[k]] = x; }
  }
  dispose() { this.root.removeFromParent(); this.root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); const m = o.material; for (const k in m) if (m[k]?.isTexture && k !== 'envMap') m[k].dispose(); m.dispose(); } }); }
}
