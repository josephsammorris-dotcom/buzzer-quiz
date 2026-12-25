// Lighting rig: PBR key/rim/fill lights, 26 robotic moving heads with visible beams, and the mood changes.
import * as THREE from 'three';
import { U, noReflect, damp, smooth, NO_REFLECT } from './shared.js';
import { MAT } from './set.js';

export const MOODS = {
  dark: { a: '#ff9a20', b: '#2a1cff', power: .12, key: 0, rim: 0, env: .03, beams: 0 },
  build: { a: '#ff9a20', b: '#4a2cff', power: .75, key: .12, rim: 1.1, env: .12, beams: 1.25 },
  lobby: { a: '#ffae2b', b: '#5535ff', power: 1, key: 1, rim: 1, env: 1, beams: .8 },
  intro: { a: '#ffae2b', b: '#7a2cff', power: 1.15, key: .55, rim: 1.3, env: .7, beams: 1.2 },
  question: { a: '#4aa3ff', b: '#4b2bff', power: .85, key: .82, rim: .9, env: .85, beams: .4 },
  tense: { a: '#ff5a3c', b: '#6a1cff', power: .9, key: .85, rim: 1, env: .7, beams: .6 },
  good: { a: '#ffcf5a', b: '#0fae6a', power: 1.15, key: .95, rim: 1.25, env: 1, beams: 1.1 },
  bad: { a: '#ff2d55', b: '#7a1030', power: .8, key: .7, rim: .9, env: .6, beams: .5 },
  recap: { a: '#ffb63b', b: '#2f6bff', power: 1, key: 1, rim: 1, env: .95, beams: .7 },
  final: { a: '#ffc648', b: '#ff5a1f', power: .95, key: .95, rim: 1.2, env: 1, beams: .6 },
};

const N = 26, LEN = 15;
export function createLights(scene) {
  const key = new THREE.SpotLight('#fff1dc', 0, 34, .62, .75, 1.4); key.position.set(-3.5, 9.2, 10.5); key.target.position.set(0, .8, .6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 5; key.shadow.camera.near = 4; key.shadow.camera.far = 24;
  const fill = new THREE.SpotLight('#bcd0ff', 0, 34, .7, 1, 1.4); fill.position.set(6.5, 6.4, 11); fill.target.position.set(0, .9, .4);
  const rimA = new THREE.SpotLight('#fff', 0, 30, .8, .8, 1.3); rimA.position.set(-7, 8, -5.2); rimA.target.position.set(.5, .9, 1);
  const rimB = new THREE.SpotLight('#fff', 0, 30, .8, .8, 1.3); rimB.position.set(7, 8, -5.2); rimB.target.position.set(-.5, .9, 1);
  const hemi = new THREE.HemisphereLight('#8fa4ff', '#1a0d2e', 0);
  // the follow-spot that picks someone out on a big moment
  const spot = new THREE.SpotLight('#fff8ea', 0, 26, .13, .45, 1.3); spot.position.set(1.5, 9.3, 8.5); spot.target.position.set(0, 1, 0);
  // stand-in for the glow the LED wall throws forward onto backs and floor
  const wallGlow = new THREE.PointLight('#fff', 0, 13, 1.5); wallGlow.position.set(0, 3.4, -4.4);
  for (const l of [key, fill, rimA, rimB, spot]) scene.add(l, l.target); scene.add(hemi, wallGlow);
  const all = [key, fill, rimA, rimB, hemi, spot, wallGlow]; all.forEach(l => l.layers.enableAll());

  // ---- moving heads
  const pos = []; for (let i = 0; i < 9; i++) pos.push([-11 + i * 2.75, 9.25, -5]); for (let i = 0; i < 9; i++) pos.push([-11 + i * 2.75, 9.25, 3.6]); for (let i = 0; i < 4; i++) pos.push([-9.5, 9.2, -3.2 + i * 3.1 + .4]); for (let i = 0; i < 4; i++) pos.push([9.5, 9.2, -3.2 + i * 3.1 + .4]);
  const head = new THREE.InstancedMesh(new THREE.CylinderGeometry(.13, .17, .42, 16).translate(0, -.12, 0), MAT.steel, N), yoke = new THREE.InstancedMesh(new THREE.BoxGeometry(.42, .12, .2), MAT.satin, N), lens = new THREE.InstancedMesh(new THREE.CircleGeometry(.125, 20).rotateX(Math.PI / 2).translate(0, -.335, 0), new THREE.MeshBasicMaterial({ color: '#fff' }), N);
  const cone = new THREE.CylinderGeometry(.11, 1.05, LEN, 28, 1, true).translate(0, -LEN / 2 - .33, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { time: U.time },
    vertexShader: `attribute vec3 bcol; varying vec3 vN,vV,vC,vW; varying float vL; void main(){ vL = 1.-uv.y; vC=bcol; vec4 w = instanceMatrix*vec4(position,1.); vec4 mv = modelViewMatrix*w; vW=(modelMatrix*w).xyz; vN = normalize(normalMatrix*mat3(instanceMatrix)*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vN,vV,vC,vW; varying float vL; uniform float time;
      float h(vec3 p){ return fract(sin(dot(p,vec3(12.98,78.23,37.7)))*43758.5); } float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ float L_=clamp(vL,0.,1.); float f = pow(abs(dot(normalize(vN),normalize(vV)))+1e-4,2.6); float fall = pow(1.-L_+1e-4,1.7)*smoothstep(0.,.02,vL)+.35*exp(-vL*22.); float haze = .55+.75*n3(vW*.8+vec3(time*.12,-time*.05,time*.07));
        float gy = smoothstep(-.1,.6,vW.y); gl_FragColor = vec4(vC*f*fall*haze*gy,1.); }`,
  });
  const bcol = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); cone.setAttribute('bcol', bcol);
  const beams = new THREE.InstancedMesh(cone, beamMat, N); beams.renderOrder = 5;
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute vec3 bcol; varying vec2 vUv; varying vec3 vC; void main(){ vUv=uv; vC=bcol; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vUv; varying vec3 vC; void main(){ float d=length(vUv-.5)*2.; gl_FragColor=vec4(vC*(smoothstep(1.,.55,d)*.5+smoothstep(.75,.0,d)*.4)*.35,1.); }' }), N); pools.geometry.setAttribute('bcol', bcol);
  for (const o of [head, yoke, lens, beams, pools]) { o.frustumCulled = false; scene.add(o); } noReflect(head); noReflect(yoke); noReflect(pools);
  const st = pos.map((p, i) => ({ p: new THREE.Vector3(...p), aim: new THREE.Vector3(p[0] * .4, 0, 0), cur: new THREE.Vector3(p[0] * .4, 0, 0), i }));
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), dn = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();

  const L = { key: 0, rim: 0, env: 0, beams: 0, power: .1 }, cA = new THREE.Color(MOODS.dark.a), cB = new THREE.Color(MOODS.dark.b); let mood = MOODS.dark, pattern = 'drift', spotOn = 0; const spotPos = new THREE.Vector3();
  let beamK = 1;
  const api = {
    hush: false, // true while the wall is being read: beams stop washing across the text
    level: L, spotLight: spot, key,
    mood(name, now) { mood = MOODS[name]; cA.set(mood.a); cB.set(mood.b); if (now) { Object.assign(L, { key: mood.key, rim: mood.rim, env: mood.env, beams: mood.beams, power: mood.power }); U.colA.value.copy(cA); U.colB.value.copy(cB); } },
    pattern(p) { pattern = p; },
    follow(p, on = 1) { if (p) spotPos.copy(p); spotOn = on; },
    strobe: 0,
    tick(dt, t, speedy = 1) {
      for (const k in L) L[k] = damp(L[k], mood[k], 3.2, dt); const kc = 1 - Math.exp(-4 * dt); U.colA.value.lerp(cA, kc); U.colB.value.lerp(cB, kc); U.pulse.value = damp(U.pulse.value, 0, 2.6, dt);
      const fl = api.strobe > 0 ? (Math.sin(t * 46) > .1 ? 1.35 : .12) : 1; U.power.value = L.power * (api.strobe > 0 ? .55 + .5 * fl : 1);
      key.intensity = 255 * L.key * (spotOn ? .7 : 1); fill.intensity = 120 * L.key; hemi.intensity = .2 * L.env; rimA.intensity = 300 * L.rim * fl; rimB.intensity = 300 * L.rim * fl; rimA.color.copy(U.colB.value).lerp(W, .3); rimB.color.copy(U.colA.value).lerp(W, .3); wallGlow.color.copy(U.colB.value).lerp(U.colA.value, .35); wallGlow.intensity = 24 * U.power.value;
      spot.intensity = damp(spot.intensity, spotOn ? 70 : 0, 6, dt); spot.target.position.lerp(spotPos, 1 - Math.exp(-6 * dt)); scene.environmentIntensity = .42 * L.env;
      beamK = damp(beamK, api.hush ? .16 : 1, 5, dt);
      for (const s of st) {
        const i = s.i, side = Math.sign(s.p.x) || 1; const T = t * speedy;
        if (pattern === 'drift') s.aim.set(s.p.x * .55 + Math.sin(T * .32 + i * .9) * 3.2, 0, s.p.z * .3 + 1 + Math.cos(T * .27 + i * 1.3) * 3);
        else if (pattern === 'fan') s.aim.set(s.p.x * 1.55, 0, 9 + Math.sin(T * .8 + i * .5) * 2.5);
        else if (pattern === 'sweep') s.aim.set(Math.sin(T * 1.9 + i * .28) * 9, 0, 3 + Math.cos(T * 1.5 + i * .45) * 6);
        else if (pattern === 'cross') s.aim.set(-s.p.x * .7 + Math.sin(T * .7 + i) * .8, 0, 2 + Math.sin(T * .5 + i) * 2);
        else if (pattern === 'focus') s.aim.set(spotPos.x + Math.sin(i * 2.4) * .5, 0, spotPos.z + Math.cos(i * 2.4) * .5);
        s.cur.lerp(s.aim, 1 - Math.exp(-(pattern === 'sweep' ? 7 : 2.4) * dt)); v.subVectors(s.cur, s.p).normalize(); q.setFromUnitVectors(dn, v); M.compose(s.p, q, one); head.setMatrixAt(i, M); lens.setMatrixAt(i, M); beams.setMatrixAt(i, M);
        M.makeTranslation(s.p.x, s.p.y + .16, s.p.z); yoke.setMatrixAt(i, M); M.makeTranslation(s.cur.x, .012 + i * .0004, s.cur.z); if (Math.hypot(s.cur.x, s.cur.z) > 9.2) M.scale(v.set(0, 0, 0)); pools.setMatrixAt(i, M);
        const on = api.strobe > 0 ? (Math.sin(t * 31 + i * 2.1) > .15 ? 1.7 : .05) : 1; c.copy(i % 2 ? U.colA.value : U.colB.value).lerp(W, i % 3 === 0 ? .4 : .1).multiplyScalar(L.beams * beamK * .42 * on * (1 + U.pulse.value)); bcol.setXYZ(i, c.r, c.g, c.b); lens.setColorAt(i, c.multiplyScalar(3));
      }
      for (const o of [head, lens, beams, yoke, pools]) o.instanceMatrix.needsUpdate = true; bcol.needsUpdate = true; if (lens.instanceColor) lens.instanceColor.needsUpdate = true;
    },
    setBeams(on) { beams.visible = on; }, setShadow(size) { key.castShadow = size > 0; if (size) { key.shadow.mapSize.set(size, size); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } } },
  };
  return api;
}
const W = new THREE.Color('#fff');

// A little studio of softboxes, rendered once into an environment map: this is what gives the gold, lacquer
// and skin something believable to reflect.
export function studioEnvironment(renderer) {
  const s = new THREE.Scene(); s.background = new THREE.Color('#05050c'); const box = (c, i, w, h, p) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
  box('#ffe7c4', 16, 5, 2, [-5, 6, 6]); box('#d6e2ff', 9, 4, 2, [6, 4.5, 6]); box('#7b5bff', 9, 1, 7, [-8, 2, -3]); box('#ffb04a', 9, 1, 7, [8, 2, -3]); box('#5a49ff', 3.4, 12, 4.5, [0, 3, -9]); box('#ffffff', 7, 7, .5, [0, 9, 0]); box('#ffc36b', 5, 9, .3, [0, 7, 4]); box('#3a2a66', .8, 20, 20, [0, -6, 0]);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .025).texture; p.dispose(); return t;
}
