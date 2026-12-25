// Confetti, confetti cannons, pyro fountains, floating dust, and custard pies.
import * as THREE from 'three';
import { U, noReflect, seeded, PLAYER_COLS } from './shared.js';

export function createFx(scene) {
  const R = seeded(3), foil = ['#ffd257', '#ffb02e', '#fff3cf', '#5b7dff', '#b07bff', '#ff5b8a', '#ffe9a6', '#f2f4ff'].map(c => new THREE.Color(c));
  const inst = (n, geo) => { const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.setAttribute('position', geo.attributes.position); g.setAttribute('uv', geo.attributes.uv); const s = new Float32Array(n * 4), c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { s.set([R(), R(), R(), R()], i * 4); const k = foil[Math.floor(R() * foil.length)]; c.set([k.r, k.g, k.b], i * 3); } g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); g.setAttribute('col', new THREE.InstancedBufferAttribute(c, 3)); g.instanceCount = n; return g; };
  const SPIN = `mat3 rot(vec3 a,float t){ float s=sin(t),c=cos(t),o=1.-c; return mat3(o*a.x*a.x+c,o*a.x*a.y-a.z*s,o*a.z*a.x+a.y*s,o*a.x*a.y+a.z*s,o*a.y*a.y+c,o*a.y*a.z-a.x*s,o*a.z*a.x-a.y*s,o*a.y*a.z+a.x*s,o*a.z*a.z+c); }`;
  const FS = `varying vec3 vC,vN,vV; void main(){ vec3 n=normalize(vN); float f=abs(dot(n,normalize(vec3(.3,.8,.5)))); float sp=pow(abs(dot(reflect(-normalize(vV),n),normalize(vec3(-.3,.75,.6)))),18.); gl_FragColor=vec4(vC*(.22+.75*f)+vec3(1.,.93,.8)*sp*2.6,1.); }`;
  const uR = { time: U.time, on: { value: 1e9 }, off: { value: 1e9 }, speedK: { value: 1 } };
  const rain = new THREE.Mesh(inst(1500, new THREE.PlaneGeometry(.075, .12)), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: uR, fragmentShader: FS, vertexShader: SPIN + `attribute vec4 seed; attribute vec3 col; uniform float time,on,off; varying vec3 vC,vN,vV;
    void main(){ float H=11.; float sp=.85+seed.z*.75; float ph=mod(time*sp+seed.y*H,H); float start=time-ph/sp; vC=col; float vis=step(on,start)*step(start,off);
      vec3 c=vec3((seed.x-.5)*19., 9.8-ph, (seed.w-.5)*15.+1.); c.x+=sin(time*1.1+seed.y*40.)*.35; c.z+=cos(time*.9+seed.x*40.)*.3; mat3 m=rot(normalize(seed.xyz-.5),time*(2.+seed.w*5.)+seed.x*20.);
      vec3 p=c+m*position*vis; vN=normalize(m*vec3(0.,0.,1.)); vV=cameraPosition-p; if(c.y<0.02) p.y=.02; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }` }));
  const uC = { time: U.time, t0: { value: -99 } };
  const cannon = new THREE.Mesh(inst(1100, new THREE.PlaneGeometry(.08, .13)), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: uC, fragmentShader: FS, vertexShader: SPIN + `attribute vec4 seed; attribute vec3 col; uniform float time,t0; varying vec3 vC,vN,vV;
    void main(){ float t=time-t0-seed.w*.25; vC=col; float s=seed.x<.5?-1.:1.; float vis=step(0.,t)*step(t,7.); vec3 v=vec3(-s*(1.5+seed.y*6.5),9.+seed.z*7.5,-1.+seed.w*7.); float k=1.5; float e=(1.-exp(-k*t))/k;
      vec3 c=vec3(s*8.6,.2,-1.6+seed.y*1.2)+v*e; c.y-=1.05*max(0.,t-.25)*min(1.,t); c.x+=sin(t*2.+seed.y*30.)*.25*min(1.,t); mat3 m=rot(normalize(seed.xyz-.5),t*(4.+seed.w*7.)); vec3 p=c+m*position*vis*step(.02,c.y); vN=normalize(m*vec3(0.,0.,1.)); vV=cameraPosition-p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }` }));
  // pyro
  const J = 8, NP = 2600, pg = new THREE.BufferGeometry(); { const p = new Float32Array(NP * 3), s = new Float32Array(NP * 4); for (let i = 0; i < NP; i++) { const j = i % J, a = (j / (J - 1) - .5) * 2.2; p.set([Math.sin(a) * 8.6, .05, -Math.cos(a) * 6.4 + 1.2], i * 3); s.set([R(), R(), R(), R()], i * 4); } pg.setAttribute('position', new THREE.BufferAttribute(p, 3)); pg.setAttribute('seed', new THREE.BufferAttribute(s, 4)); }
  const uP = { time: U.time, on: { value: 1e9 }, off: { value: 1e9 }, ph: { value: 900 } };
  const pyro = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: uP, vertexShader: `attribute vec4 seed; uniform float time,on,off,ph; varying float vK; void main(){ float L=.75+seed.x*.7; float t=mod(time+seed.y*L,L); float st=time-t; float vis=step(on,st)*step(st,off); vK=(1.-t/L); vec3 p=position+vec3((seed.z-.5)*2.1*t,(6.2+seed.w*3.2)*t-5.2*t*t,(seed.x-.5)*2.1*t); if(p.y<0.) vis=0.; vec4 m=viewMatrix*vec4(p,1.); gl_PointSize=(.018+.03*vK)*ph/-m.z; gl_Position=vis>.5?projectionMatrix*m:vec4(2.,2.,2.,1.); }`, fragmentShader: `varying float vK; void main(){ float d=length(gl_PointCoord-.5); vec3 c=mix(vec3(1.,.32,.05),vec3(1.,.9,.62),vK); gl_FragColor=vec4(c*vK*5.*(1.-smoothstep(.1,.5,d)),1.); }` }));
  // dust drifting through the beams
  const ND = 500, dg = new THREE.BufferGeometry(); { const p = new Float32Array(ND * 3); for (let i = 0; i < ND; i++) p.set([(R() - .5) * 18, R() * 7, (R() - .5) * 16 + 2], i * 3); dg.setAttribute('position', new THREE.BufferAttribute(p, 3)); }
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: U.time, colA: U.colA, power: U.power, ph: uP.ph }, vertexShader: `uniform float time,ph; varying float vA; void main(){ vec3 p=position; p.x+=sin(time*.13+position.y*3.)*.8; p.y=mod(p.y+time*.05,7.); p.z+=cos(time*.11+position.x)*.7; vA=.5+.5*sin(time+position.x*9.); vec4 m=viewMatrix*vec4(p,1.); gl_PointSize=clamp(.018*ph/-m.z,1.,5.); gl_Position=projectionMatrix*m; }`, fragmentShader: `uniform vec3 colA; uniform float power; varying float vA; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(mix(vec3(1.),colA,.5)*vA*.16*power*(1.-smoothstep(.0,.5,d)),1.); }` }));
  for (const o of [rain, cannon, pyro, dust]) { o.frustumCulled = false; noReflect(o); scene.add(o); } pyro.layers.set(0);

  // ---- custard pie
  const cream = new THREE.MeshPhysicalMaterial({ color: '#cdbd9c', roughness: .5, clearcoat: .25, clearcoatRoughness: .3, sheen: .4, envMapIntensity: .5 });
  const lump = (r, det = 24, amt = .16, sd = 1) => { const g = new THREE.SphereGeometry(r, det, det), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = Math.sin(v.x / r * 3.1 + sd) * Math.cos(v.y / r * 2.7 + sd * 2) + .5 * Math.sin(v.z / r * 6 + sd * 3 + v.x / r * 5); v.multiplyScalar(1 + n * amt); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; };
  const pie = new THREE.Group(); { const tin = new THREE.Mesh(new THREE.CylinderGeometry(.17, .13, .045, 40), new THREE.MeshStandardMaterial({ color: '#b9bcc6', metalness: 1, roughness: .3 })); const crust = new THREE.Mesh(new THREE.TorusGeometry(.155, .024, 10, 40), new THREE.MeshStandardMaterial({ color: '#c98a3c', roughness: .75 })); crust.rotation.x = Math.PI / 2; crust.position.y = .024; pie.add(tin, crust); for (let i = 0; i < 9; i++) { const l = new THREE.Mesh(lump(.055, 14, .12, i), cream); const a = i / 8 * Math.PI * 2; l.position.set(i < 8 ? Math.cos(a) * .09 : 0, .05 + (i === 8 ? .02 : 0), i < 8 ? Math.sin(a) * .09 : 0); pie.add(l); } pie.traverse(o => { o.castShadow = true; }); pie.visible = false; scene.add(pie); }
  const ND2 = 90, drops = new THREE.InstancedMesh(lump(.011, 10, .18, 2), cream, ND2); drops.frustumCulled = false; drops.visible = false; scene.add(drops); const dv = Array.from({ length: ND2 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1 })), M = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3();
  let job = null, mess = null, dropT = 9;
  const clean = () => { if (mess) { mess.removeFromParent(); mess = null; } };
  return {
    rain(on) { if (on) { uR.on.value = U.time.value; uR.off.value = 1e9; } else uR.off.value = Math.min(uR.off.value, U.time.value); }, cannon() { uC.t0.value = U.time.value; },
    pyro(sec) { uP.on.value = U.time.value; uP.off.value = U.time.value + sec; }, setPix(h, fov) { uP.ph.value = h / (2 * Math.tan(fov * Math.PI / 360)); }, density(k) { rain.geometry.instanceCount = Math.round(1500 * k); cannon.geometry.instanceCount = Math.round(1100 * k); },
    clean, warm(v) { pie.visible = v; drops.visible = v; },
    throwPie(person, onHit) { clean(); job = { t: 0, dur: .62, person, onHit, from: new THREE.Vector3(person.root.position.x + 2.4, 1.5, person.root.position.z + 5.2) }; pie.visible = true; },
    tick(dt) {
      if (job) {
        job.t += dt; const k = Math.min(1, job.t / job.dur), to = job.person.headPos(); to.z += .12; pie.position.lerpVectors(job.from, to, k); pie.position.y += Math.sin(k * Math.PI) * .55; pie.lookAt(to.x, to.y, to.z); pie.rotateX(Math.PI / 2); pie.rotateY(k * 9);
        if (k >= 1) {
          pie.visible = false; mess = new THREE.Group(); const yaw = job.person.yaw, f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), sd = new THREE.Vector3(f.z, 0, -f.x), hp = job.person.headPos(new THREE.Vector3()); hp.y -= .02;
          const add = (r, a, b, c, sx = 1, sy = 1, sz = .55, s = 1) => { const m = new THREE.Mesh(lump(r, 24, .15, s), cream); m.position.copy(hp).addScaledVector(sd, a).addScaledVector(f, c); m.position.y += b; m.rotation.y = yaw; m.scale.set(sx, sy, sz); m.castShadow = true; mess.add(m); };
          add(.095, 0, .015, .075, 1.0, 1.2, .62, 1); add(.06, 0, .055, .105, 1.1, .8, .6, 8); add(.05, .055, .07, .05, 1, 1, .6, 2); add(.045, -.06, .06, .048, 1, 1, .6, 3); add(.04, -.045, -.085, .06, .8, 1.5, .6, 4); add(.036, .05, -.1, .055, .7, 1.7, .6, 5); add(.045, .0, .13, .02, 1.3, .7, .9, 6); add(.03, .0, -.05, .105, 1, 1, .7, 7);
          scene.add(mess); job.person.head.attach(mess); drops.visible = true; dropT = 0; dv.forEach(d => { d.p.copy(hp).addScaledVector(f, .1); const a = Math.random() * 6.28, r = .6 + Math.random() * 2; d.v.set(sd.x * Math.cos(a) * r + f.x * Math.random() * 1.6, Math.sin(a) * r + .9, sd.z * Math.cos(a) * r + f.z * Math.random() * 1.6); d.s = .4 + Math.random() * 1.5; }); const h = job.onHit; job = null; h?.();
        }
      }
      if (dropT < 2.5) { dropT += dt; dv.forEach((d, i) => { if (d.p.y > .02) { d.v.y -= 7.5 * dt; d.p.addScaledVector(d.v, dt); } else d.p.y = .02; M.compose(d.p, q, S.setScalar(d.s)); drops.setMatrixAt(i, M); }); drops.instanceMatrix.needsUpdate = true; if (dropT >= 2.5) drops.visible = false; }
    },
  };
}
