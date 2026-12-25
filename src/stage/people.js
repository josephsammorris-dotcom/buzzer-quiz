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

// ---- the host's showman outfit. The sequin jacket's colour, tilt and shine are painted into his textures (see
// scripts/people/hosttex.py); this adds the live sparkle, plus a satin bow tie and pocket square.
function sequins(m) {
  m.envMapIntensity = 1.5; m.metalness = 1;
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { float cloth = smoothstep(.5, .9, texture2D(metalnessMap, vMetalnessMapUv).b); vec2 cell = floor(vMapUv * 300.);
      vec3 r = fract(sin(vec3(dot(cell, vec2(12.98, 78.23)), dot(cell, vec2(39.34, 11.13)), dot(cell, vec2(73.15, 52.23)))) * 43758.54);
      vec3 vn = normalize(vNormal), vd = normalize(vViewPosition); float a = dot(normalize(r - .5), vd * 9. + vn * 11.);
      float glint = pow(.5 + .5 * sin(a * 3. + r.x * 6.283), 150.); totalEmissiveRadiance += mix(vec3(1., .72, .3), vec3(1., .96, .88), r.y) * glint * cloth * 6.; }`); };
  m.customProgramCacheKey = () => 'sequins';
}
function bowTie() {
  const g = new THREE.Group(), mat = new THREE.MeshPhysicalMaterial({ color: '#d80f5c', roughness: .5, sheen: .4, sheenColor: new THREE.Color('#ff7ab0'), envMapIntensity: .5 });
  for (const s of [-1, 1]) { const geo = new THREE.SphereGeometry(1, 24, 16), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) * .5 + .5; const pinch = .3 + .9 * Math.pow(x, .8); p.setXYZ(i, x * .056 * s, p.getY(i) * .029 * pinch * (1 + .06 * Math.sin(p.getZ(i) * 9)), p.getZ(i) * .009 * (.6 + .6 * x)); } geo.computeVertexNormals(); if (s < 0) geo.index.array.reverse(), geo.computeVertexNormals(); const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m); }
  const k = new THREE.Mesh(new THREE.SphereGeometry(.0125, 16, 12), mat); k.scale.set(.85, 1.15, 1); g.add(k); return g;
}

function specs() { // chunky round frames
  const g = new THREE.Group(), m = new THREE.MeshPhysicalMaterial({ color: '#ff2a86', roughness: .2, clearcoat: 1, envMapIntensity: 1.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: .05, roughness: .03, metalness: .2, envMapIntensity: 1.6, depthWrite: false });
  for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(.0265, .0034, 10, 40), m); r.position.x = s * .0335; r.rotation.y = s * .1; const l = new THREE.Mesh(new THREE.CircleGeometry(.0255, 32), glass); l.position.copy(r.position); l.rotation.y = r.rotation.y; const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.0026, .1, 4, 8), m); arm.rotation.x = Math.PI / 2; arm.rotation.z = s * .07; arm.position.set(s * .0655, .006, -.056); r.castShadow = arm.castShadow = true; g.add(r, l, arm); }
  const b = new THREE.Mesh(new THREE.TorusGeometry(.0095, .0028, 8, 16, Math.PI), m); b.position.y = .003; g.add(b); return g;
}
const TIE = { y: -.033, z: .016 }, SPECS = { y: .096, z: .024 };
export class Person {
  constructor() { this.warmth = 0; this.root = new THREE.Group(); this.actions = {}; this.cur = null; this.face = 'neutral'; this.w = {}; this.blink = rnd(1, 4); this.look = null; this.lookW = 0; this.yaw = 0; this.targetYaw = 0; this.walk = null; this.ready = false; this.faces = []; }
  async load(url, sex, showman) {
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
    if (showman) { this.dress(B); this.warmth = 1; }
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
  // pin the bow tie to the front of the collar while he is still in his neutral pose, so it follows the chest
  dress(B) {
    this.root.updateWorldMatrix(true, true); this.model.traverse(o => { if (o.isMesh && o.material.name === 'body') sequins(o.material); if (o.isMesh && o.material.name === 'head') o.material.color.setScalar(.8); });
    const n = this.neck.getWorldPosition(new THREE.Vector3()), ray = new THREE.Raycaster(), t = bowTie(); const y = n.y + TIE.y;
    ray.set(new THREE.Vector3(n.x, y, n.z + 1), new THREE.Vector3(0, 0, -1)); const hit = ray.intersectObject(this.model, true)[0]; t.position.set(n.x, y, (hit ? hit.point.z : n.z + .09) + TIE.z); this.model.worldToLocal(t.position); t.rotation.x = -.3; this.model.add(t); t.updateMatrixWorld(true); this.neck.attach(t);
    const h = this.head.getWorldPosition(new THREE.Vector3()), eye = h.y + SPECS.y; ray.set(new THREE.Vector3(h.x, eye, h.z + 1), new THREE.Vector3(0, 0, -1)); const nose = ray.intersectObject(this.model, true)[0]; const s = specs(); s.position.set(h.x, eye, (nose ? nose.point.z : h.z + .1) + SPECS.z); this.model.worldToLocal(s.position); this.model.add(s); s.updateMatrixWorld(true); this.head.attach(s);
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
    for (const o of this.faces) for (const k in o.morphTargetDictionary) { let v = F[k] || 0; if (this.warmth && /smile|squint/.test(k) && this.face !== 'sad' && this.face !== 'shock') v = Math.max(v * 1.25, k[1] === 'q' ? .35 : 1.1) * this.warmth; if (this.warmth && k === 'jaw' && this.face === 'smile') v = .22; if (this.face === 'joy' && k === 'jaw') v *= .55 + .6 * wob; this.w[k] = damp(this.w[k] || 0, v, 7, dt / this.faces.length); let x = this.w[k]; if (k === 'blinkL' || k === 'blinkR') x = Math.max(x, bl); o.morphTargetInfluences[o.morphTargetDictionary[k]] = x; }
  }
  dispose() { this.root.removeFromParent(); this.root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); const m = o.material; for (const k in m) if (m[k]?.isTexture && k !== 'envMap') m[k].dispose(); m.dispose(); } }); }
}
