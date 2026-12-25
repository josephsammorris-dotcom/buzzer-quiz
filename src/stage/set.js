// The studio itself: deck, staircase, light fins, halo rings, truss, audience stands, contestant desks.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, ledMaterial, noReflect, seeded, damp } from './shared.js';
import { DECK_R } from './floor.js';
import { WALL } from './ledwall.js';

export const MAT = {
  gloss: new THREE.MeshPhysicalMaterial({ color: '#0a0a11', roughness: .28, metalness: .2, clearcoat: 1, clearcoatRoughness: .12, envMapIntensity: .9 }),
  satin: new THREE.MeshStandardMaterial({ color: '#12121b', roughness: .55, metalness: .35 }),
  dark: new THREE.MeshStandardMaterial({ color: '#08080d', roughness: .85 }),
  gold: new THREE.MeshStandardMaterial({ color: '#e0a04a', roughness: .24, metalness: 1, envMapIntensity: 1.35 }),
  steel: new THREE.MeshStandardMaterial({ color: '#4a4d58', roughness: .38, metalness: .9 }),
};
const D = Math.PI / 180;

// flat ring segment lying in XZ, extruded up. phi is measured from the back of the stage (-Z), degrees.
export function ringSector(r0, r1, h, phi0, phi1, y = 0) {
  const a0 = (90 - phi1) * D, a1 = (90 - phi0) * D, s = new THREE.Shape();
  s.absarc(0, 0, r1, a0, a1, false); s.absarc(0, 0, r0, a1, a0, true);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 40 }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g;
}
export const polar = (r, phi, y = 0) => new THREE.Vector3(Math.sin(phi * D) * r, y, -Math.cos(phi * D) * r);
const mesh = (g, m, sh) => { const o = new THREE.Mesh(g, m); if (sh) { o.castShadow = o.receiveShadow = true; } return o; };

export function buildSet(scene) {
  const set = { halos: [], tick: null };
  // ---- deck edge, steps, house floor
  const lip = mesh(new THREE.CylinderGeometry(DECK_R, DECK_R + .06, .5, 96, 1, true), MAT.gloss); lip.position.y = -.25; scene.add(lip);
  for (let i = 0; i < 2; i++) { const st = mesh(new THREE.CylinderGeometry(DECK_R + .5 * (i + 1), DECK_R + .5 * (i + 1), .17, 96), MAT.gloss); st.position.y = -.26 - i * .17; scene.add(noReflect(st)); }
  for (let i = 0; i < 3; i++) { const t = mesh(new THREE.TorusGeometry(DECK_R + .03 + .5 * i, .016, 6, 160), ledMaterial({ mix: i % 2, gain: 2.4 })); t.rotation.x = Math.PI / 2; t.position.y = -.03 - .165 * i; scene.add(t); }
  const house = mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), MAT.dark); house.position.y = -.62; scene.add(noReflect(house));

  // ---- grand staircase under the LED wall
  const steps = 6, sw = 6.4;
  for (let i = 0; i < steps; i++) {
    const h = .2 * (i + 1), z = WALL.z + 3.1 - i * .42;
    const st = mesh(new RoundedBoxGeometry(sw - i * .22, .2, .5, 2, .02), MAT.gloss, true); st.position.set(0, h - .1, z); scene.add(st);
    const l = mesh(new THREE.BoxGeometry(sw - i * .22 - .1, .028, .012), ledMaterial({ mix: i / steps, gain: 2.6, chase: .16, speed: .35 })); l.position.set(0, h - .05, z + .256); scene.add(l);
  }
  const plinth = mesh(new RoundedBoxGeometry(14.4, 1.25, 1.1, 2, .05), MAT.gloss, true); plinth.position.set(0, .62, WALL.z + .35); scene.add(plinth);
  for (const y of [.12, 1.27]) { const l = mesh(new THREE.BoxGeometry(14.2, .03, .02), ledMaterial({ mix: 0, gain: 2.2 })); l.position.set(0, y, WALL.z + .91); scene.add(l); }

  // ---- gold frame round the wall
  const half = WALL.w / 2 + .2, xe = Math.sin(half / WALL.R) * WALL.R, ze = WALL.R - Math.cos(half / WALL.R) * WALL.R;
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => { const a = (i / 24 * 2 - 1) * half / WALL.R; return new THREE.Vector3(Math.sin(a) * WALL.R, 0, WALL.R - Math.cos(a) * WALL.R); }));
  for (const y of [WALL.y - WALL.h / 2 - .1, WALL.y + WALL.h / 2 + .1]) { const t = mesh(new THREE.TubeGeometry(curve, 60, .085, 8), MAT.gold); t.position.set(0, y, WALL.z + .04); scene.add(t); }
  for (const s of [-1, 1]) { const c = mesh(new THREE.CylinderGeometry(.085, .085, WALL.h + .3, 10), MAT.gold); c.position.set(s * xe, WALL.y, WALL.z + ze + .04); scene.add(c); }
  const back = mesh(new THREE.BoxGeometry(15, 7, .3), MAT.dark); back.position.set(0, WALL.y, WALL.z - .4); scene.add(back);

  // ---- light fins marching off to each side
  const finG = [], finGold = [], finLed = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {
    const phi = (52 + i * 0) * 1; const x = s * (7.5 + i * .78), z = WALL.z + 2.2 + i * .62 + i * i * .03, h = 7.2 - i * .28, yaw = -s * (.28 + i * .09);
    M.compose(new THREE.Vector3(x, h / 2 - .1, z), q.setFromEuler(e.set(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
    finG.push(new RoundedBoxGeometry(.2, h, .95, 2, .03).applyMatrix4(M));
    for (const zz of [.48]) finGold.push(new THREE.BoxGeometry(.24, h, .03).translate(0, 0, zz).applyMatrix4(M));
    finLed.push(new THREE.BoxGeometry(.07, h - .3, .02).translate(0, 0, .505).applyMatrix4(M));
    finLed.push(new THREE.BoxGeometry(.012, h - .3, .05).translate(-s * .106, 0, .2).applyMatrix4(M));
  }
  scene.add(mesh(mergeGeometries(finG), MAT.gloss), mesh(mergeGeometries(finGold), MAT.gold), mesh(mergeGeometries(finLed), ledMaterial({ mix: .55, gain: 2.3, chase: .13, axis: 'y', speed: .35 })));

  // ---- three suspended halo rings: the signature of the room
  [[3.0, 6.9, .05], [4.7, 7.7, -.045], [6.5, 8.5, .035]].forEach(([r, y, tilt], i) => {
    const g = new THREE.Group();
    const tube = mesh(new THREE.TorusGeometry(r, .11, 10, 120), MAT.gold); const li = mesh(new THREE.TorusGeometry(r - .1, .045, 8, 120), ledMaterial({ mix: i === 1 ? .9 : 0, gain: 3 })); const lo = mesh(new THREE.TorusGeometry(r + .02, .03, 8, 120), ledMaterial({ mix: i === 1 ? .9 : .1, gain: 2.6 })); lo.position.z = -.12; // underside
    g.add(tube, li, lo); g.rotation.x = Math.PI / 2 + tilt; g.position.set(0, y, -.6);
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.035, 8, 6), ledMaterial({ mix: i === 1 ? 1 : 0, gain: 5 }), 36 + i * 14); for (let k = 0; k < bulbs.count; k++) { const a = k / bulbs.count * Math.PI * 2; M.makeTranslation(Math.cos(a) * r, Math.sin(a) * r, .13); bulbs.setMatrixAt(k, M); } g.add(bulbs);
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + i; const w = mesh(new THREE.CylinderGeometry(.008, .008, 6, 4), MAT.steel); w.position.set(Math.cos(a) * r, y + 3, Math.sin(a) * r - .6); scene.add(noReflect(w)); }
    scene.add(g); set.halos.push({ g, y, tilt, i });
  });

  // ---- overhead truss
  const bars = []; const bar = (a, b, r = .025) => { const d = new THREE.Vector3().subVectors(b, a), l = d.length(); M.compose(a.clone().addScaledVector(d, .5), q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(r, l, r)); bars.push(M.clone()); };
  const truss = (A, B, n) => {
    const dir = new THREE.Vector3().subVectors(B, A).normalize(), side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(.2), up = new THREE.Vector3(0, .2, 0);
    const c = [side.clone().add(up), side.clone().negate().add(up), side.clone().negate().sub(up), side.clone().sub(up)];
    c.forEach(o => bar(A.clone().add(o), B.clone().add(o), .03));
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) bar(A.clone().lerp(B, i / n).add(c[k]), A.clone().lerp(B, (i + 1) / n).add(c[(k + (i % 2 ? 1 : 3)) % 4]), .014);
  };
  truss(new THREE.Vector3(-13, 9.6, -5), new THREE.Vector3(13, 9.6, -5), 44); truss(new THREE.Vector3(-13, 9.6, 3.6), new THREE.Vector3(13, 9.6, 3.6), 44);
  truss(new THREE.Vector3(-9.5, 9.55, -7), new THREE.Vector3(-9.5, 9.55, 8), 26); truss(new THREE.Vector3(9.5, 9.55, -7), new THREE.Vector3(9.5, 9.55, 8), 26);
  const tm = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), MAT.steel, bars.length); bars.forEach((m, i) => tm.setMatrixAt(i, m)); scene.add(noReflect(tm));

  // ---- audience stands: horseshoe either side
  const tiers = 7, standG = [], stripG = [];
  for (const s of [-1, 1]) for (let r = 0; r < tiers; r++) {
    const a = s > 0 ? [58, 138] : [-138, -58]; standG.push(ringSector(11.2 + r * .95, 12.15 + r * .95, .5 + r * .46, a[0], a[1], -.6)); stripG.push(ringSector(11.19 + r * .95, 11.215 + r * .95, .035, a[0], a[1], -.6 + .42 + r * .46));
  }
  scene.add(noReflect(mesh(mergeGeometries(standG), MAT.dark)), noReflect(mesh(mergeGeometries(stripG), ledMaterial({ mix: 1, gain: 1.5 }))));
  set.seats = [];
  const R = seeded(7);
  for (const s of [-1, 1]) for (let r = 0; r < tiers; r++) { const rad = 11.72 + r * .95, n = Math.floor(80 * D * rad / .62); for (let i = 0; i < n; i++) { const phi = s * (59.5 + (77 * (i + .5)) / n) + (R() - .5) * .8; const p = polar(rad + (R() - .5) * .22, phi, -.1 + r * .46); set.seats.push({ p, yaw: Math.atan2(-p.x, -p.z + .5), row: r, front: false, rnd: R() }); } }
  // standing crowd in the pit, seen from behind on the big crane shots
  for (let r = 0; r < 4; r++) { const rad = 12.9 + r * 1.0, n = Math.floor(64 * D * rad / .72); for (let i = 0; i < n; i++) { const phi = 180 - 32 + 64 * (i + .5) / n + (R() - .5) * 1.4; const p = polar(rad + (R() - .5) * .3, phi, -.62); set.seats.push({ p, yaw: Math.atan2(-p.x, -p.z), row: r, front: true, rnd: R() }); } }

  // ---- far darkness with a star-cloth
  const cyc = mesh(new THREE.CylinderGeometry(24, 24, 18, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#04040a', side: THREE.BackSide, fog: false })); cyc.position.y = 6; scene.add(cyc);
  const N = 900, sp = new Float32Array(N * 3), sd = new Float32Array(N); for (let i = 0; i < N; i++) { const p = polar(23.4, R() * 360, 1 + Math.pow(R(), .8) * 12); sp.set([p.x, p.y, p.z], i * 3); sd[i] = R(); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  scene.add(noReflect(new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: U.time, colA: U.colA, colB: U.colB, power: U.power },
    vertexShader: 'attribute float seed; uniform float time; varying float vS; void main(){ vS=.35+.65*pow(.5+.5*sin(time*(.6+seed*2.)+seed*60.),4.); vec4 m=modelViewMatrix*vec4(position,1.); gl_PointSize=(1.5+seed*2.)*90./-m.z*.5; gl_Position=projectionMatrix*m; }',
    fragmentShader: 'uniform vec3 colA,colB; uniform float power; varying float vS; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(mix(vec3(1.),colB,.45)*vS*1.4*power*(1.-smoothstep(.1,.5,d)),1.); }' }))));

  set.tick = t => { for (const h of set.halos) { h.g.position.y = h.y + Math.sin(t * .35 + h.i * 1.7) * .07; h.g.rotation.x = Math.PI / 2 + h.tilt + Math.sin(t * .27 + h.i) * .02; h.g.rotation.y = Math.cos(t * .23 + h.i * 2) * .02; } };
  return set;
}

// ---------------------------------------------------------------- contestant positions + desks
const ARC = 15;
export function deskSlots(n) {
  const sp = n <= 2 ? 2.1 : n <= 4 ? 1.75 : n <= 6 ? 1.42 : 1.26;
  return Array.from({ length: n }, (_, i) => { const a = (i - (n - 1) / 2) * sp / ARC; return { x: Math.sin(a) * ARC, z: .4 + ARC - Math.cos(a) * ARC, yaw: -a }; });
}

const CW = 640, CH = 600;
export class Desk {
  constructor(col) {
    this.col = new THREE.Color(col); this.hex = col; this.group = new THREE.Group(); const g = this.group;
    const body = mesh(new RoundedBoxGeometry(.98, .98, .46, 4, .05), MAT.gloss, true); body.position.y = .53; g.add(body);
    const top = mesh(new RoundedBoxGeometry(1.12, .06, .62, 3, .028), MAT.gloss, true); top.position.set(0, 1.05, .02); g.add(top);
    const trim = mesh(new RoundedBoxGeometry(1.13, .018, .63, 2, .008), MAT.gold); trim.position.set(0, 1.015, .02); g.add(trim);
    for (const s of [-1, 1]) { const c = mesh(new RoundedBoxGeometry(.035, .96, .03, 2, .01), MAT.gold); c.position.set(s * .468, .53, .232); g.add(c); }
    this.led = new THREE.MeshBasicMaterial({ color: this.col.clone().multiplyScalar(2.6) });
    const us = mesh(new THREE.BoxGeometry(1.06, .014, .014), this.led); us.position.set(0, .996, .3); g.add(us);
    const ft = mesh(new THREE.BoxGeometry(1.0, .03, .5), this.led); ft.position.set(0, .03, 0); g.add(ft);
    this.cv = document.createElement('canvas'); this.cv.width = CW; this.cv.height = CH; this.x = this.cv.getContext('2d'); this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.scr = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(1.25, 1.25, 1.25) });
    const sc = mesh(new RoundedBoxGeometry(.88, .825, .02, 2, .008), MAT.dark); sc.position.set(0, .53, .228); g.add(sc);
    const pl = mesh(new THREE.PlaneGeometry(.86, .806), this.scr); pl.position.set(0, .53, .2405); g.add(pl);
    // the buzzer
    const base = mesh(new THREE.CylinderGeometry(.125, .15, .045, 32), MAT.gold, true); base.position.set(0, 1.1, .08); g.add(base);
    this.domeMat = new THREE.MeshPhysicalMaterial({ color: '#b10d14', roughness: .3, clearcoat: 1, clearcoatRoughness: .05, emissive: '#ff1a1a', emissiveIntensity: .35 });
    this.dome = mesh(new THREE.SphereGeometry(.105, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), this.domeMat, true); this.dome.position.set(0, 1.12, .08); this.dome.scale.y = .8; g.add(this.dome);
    this.press = 0; this.glow = 0; this.shown = 0; this.data = { name: '', score: 0, state: 'idle', photo: null }; this.dirty = true; this.rise = 0; this.riseT = 1; g.position.y = -1.7; g.scale.y = .92;
  }
  setPhoto(url) { if (this.data.photo === url) return; this.data.photo = url; this.img = null; if (url) { const im = new Image(); im.onload = () => { this.img = im; this.dirty = true; }; im.src = url; } this.dirty = true; }
  set(o) { for (const k in o) if (this.data[k] !== o[k]) { this.data[k] = o[k]; this.dirty = true; if (k === 'state' && o[k] === 'locked') { this.press = 1; this.glow = 1; } } }
  draw() {
    const { x, data: d } = this, st = d.state, c = this.hex; const bgs = { winner: ['#c8780a', '#3a1c02'], correct: ['#0f7a3c', '#04301a'], wrong: ['#8d1230', '#2c040f'], hit: ['#8d1230', '#2c040f'], locked: [c, '#0b0a18'] }[st] || ['#1b1838', '#07060f'];
    const g = x.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, bgs[0]); g.addColorStop(1, bgs[1]); x.fillStyle = g; x.fillRect(0, 0, CW, CH);
    x.save(); x.globalAlpha = .1; x.fillStyle = '#fff'; for (let i = -6; i < 14; i++) { x.beginPath(); x.moveTo(i * 90, 0); x.lineTo(i * 90 + 38, 0); x.lineTo(i * 90 - 162, CH); x.lineTo(i * 90 - 200, CH); x.fill(); } x.restore();
    x.fillStyle = c; x.fillRect(0, 0, CW, 16);
    x.textAlign = 'center'; x.textBaseline = 'middle'; const F = (w, p) => { x.font = `${w} ${p}px Archivo, Arial, sans-serif`; try { x.fontStretch = 'expanded'; } catch (e) {} };
    const fit = (t, w, p, m) => { F(w, p); const q = x.measureText(t).width; if (q > m) F(w, p * m / q); };
    let y = 118;
    if (this.img) { const R = 104; x.save(); x.beginPath(); x.arc(CW / 2, 140, R, 0, 7); x.clip(); x.drawImage(this.img, CW / 2 - R, 140 - R, 2 * R, 2 * R); x.restore(); x.lineWidth = 9; x.strokeStyle = c; x.beginPath(); x.arc(CW / 2, 140, R, 0, 7); x.stroke(); y = 300; }
    x.fillStyle = '#fff'; fit(d.name.toUpperCase(), 800, this.img ? 72 : 92, CW - 70); x.fillText(d.name.toUpperCase(), CW / 2, y);
    const lab = { locked: 'LOCKED IN', correct: d.delta > 0 ? '+' + d.delta.toLocaleString('en-GB') : 'CORRECT', wrong: d.delta < 0 ? '−' + Math.abs(d.delta).toLocaleString('en-GB') : 'WRONG', hit: 'PIE’D!', winner: 'CHAMPION' }[st];
    const sy = this.img ? 418 : 330; fit(Math.round(this.shown).toLocaleString('en-GB'), 900, this.img ? 140 : 205, CW - 60); x.fillText(Math.round(this.shown).toLocaleString('en-GB'), CW / 2, sy);
    if (lab) { x.fillStyle = st === 'locked' || st === 'winner' ? '#fff' : st === 'correct' ? '#7dffb4' : '#ffb3c4'; F(900, 62); x.fillText(lab, CW / 2, CH - 66); }
    this.tex.needsUpdate = true;
  }
  tick(dt, t) {
    if (Math.abs(this.shown - this.data.score) > .5) { this.shown = damp(this.shown, this.data.score, 5, dt); if (Math.abs(this.shown - this.data.score) <= 8) this.shown = this.data.score; this.dirty = true; }
    if (this.dirty) { this.dirty = false; this.draw(); }
    this.press = damp(this.press, 0, 5, dt); this.glow = damp(this.glow, this.data.state === 'locked' ? .55 : 0, 4, dt); this.dome.scale.y = .8 - this.press * .4;
    this.domeMat.emissiveIntensity = .1 + this.glow * 3 + this.press * 5; const s = this.data.state; const b = s === 'correct' || s === 'winner' ? 1.4 + .6 * Math.sin(t * 14) : s === 'wrong' || s === 'hit' ? .35 : 1; this.led.color.copy(s === 'correct' ? OK : s === 'wrong' || s === 'hit' ? BAD : this.col).multiplyScalar(2.6 * b * (1 + this.glow));
    this.rise = damp(this.rise, this.riseT, 3.4, dt); this.group.position.y = -1.7 * (1 - this.rise);
  }
  dispose() { this.tex.dispose(); this.led.dispose(); this.scr.dispose(); this.domeMat.dispose(); }
}
const OK = new THREE.Color('#25ff8a'), BAD = new THREE.Color('#ff2450');
