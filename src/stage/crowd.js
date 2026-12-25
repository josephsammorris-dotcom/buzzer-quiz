// ~300 animated audience members in a few dozen draw calls. Each character's clips are baked into a small
// bone-matrix texture once at load; after that the GPU does all the animating.
import * as THREE from 'three';
import { loader, U, noReflect, seeded } from './shared.js';

const FILES = [['Female_Adult_08', 'f'], ['Male_Adult_06', 'm'], ['Female_Adult_17', 'f'], ['Male_Adult_16', 'm'], ['Female_Adult_05', 'f'], ['Male_Adult_08', 'm'], ['Female_Adult_15', 'f'], ['Male_Adult_02', 'm'], ['Business_Female_01', 'f'], ['Business_Male_07', 'm'], ['Female_Adult_02', 'f'], ['Male_Adult_04', 'm']];
const CLIPS = [['idle', 0, 11, 12], ['clap', 1, 5, 24], ['cheerA', .4, 7.4, 20]]; // name, from, to, fps
const FR = CLIPS.map(c => Math.round((c[2] - c[1]) * c[3])), ROWS = FR.reduce((a, b) => a + b, 0);

const HEAD = `attribute vec4 skinIndex; attribute vec4 skinWeight; attribute vec2 iRnd; uniform sampler2D bones; uniform float time,hype;
  mat4 bm(float j,int row){ int x=int(j+.5)*3; vec4 a=texelFetch(bones,ivec2(x,row),0),b=texelFetch(bones,ivec2(x+1,row),0),c=texelFetch(bones,ivec2(x+2,row),0); return mat4(a.x,b.x,c.x,0.,a.y,b.y,c.y,0.,a.z,b.z,c.z,0.,a.w,b.w,c.w,1.); }
  int rowFor(){ float x = hype*1.35 - iRnd.y*.42; float t = time*(.92+iRnd.x*.16)+iRnd.x*30.;
    if(x<.1) return int(mod(t*12.,${FR[0]}.));
    if(x<.55){ float f=mod(t*24.,${FR[1] * 2 - 2}.); return ${FR[0]}+int(f<${FR[1]}.-1. ? f : ${FR[1] * 2 - 2}.-f); }
    return ${FR[0] + FR[1]}+int(mod(t*20.,${FR[2]}.)); }`;

export async function createCrowd(scene, seats, density = 1) {
  const [am, af] = await Promise.all(['m', 'f'].map(s => loader.loadAsync(`anims-${s}.glb`))); const clips = { m: am.animations, f: af.animations };
  const R = seeded(11), order = seats.map((s, i) => [R(), i]).sort((a, b) => a[0] - b[0]).map(a => seats[a[1]]).slice(0, Math.round(seats.length * density));
  const uni = { time: U.time, hype: U.hype }; const meshes = [];
  await Promise.all(FILES.map(async ([f, sex], fi) => {
    const g = await loader.loadAsync(`crowd/${f}.glb`); const mine = order.filter((_, i) => i % FILES.length === fi); if (!mine.length) return;
    let sk = null; const parts = []; g.scene.traverse(o => { if (o.isSkinnedMesh) { sk = sk || o.skeleton; parts.push(o); } });
    const nb = sk.bones.length, data = new Uint16Array(nb * 3 * ROWS * 4), mixer = new THREE.AnimationMixer(g.scene), m4 = new THREE.Matrix4(); let row = 0;
    const hip = g.scene.getObjectByName('Bip01'), rest = hip.position.y, h = THREE.DataUtils.toHalfFloat;
    for (let c = 0; c < CLIPS.length; c++) {
      const [n, t0, , fps] = CLIPS[c], clip = clips[sex].find(a => a.name === n).clone(), k = rest / clips[sex].find(a => a.name === 'idle').tracks.find(t => t.name === 'Bip01.position').values[1]; for (const t of clip.tracks) if (t.name === 'Bip01.position') { t.values = t.values.slice(); for (let i = 0; i < t.values.length; i += 3) { t.values[i] *= .5; t.values[i + 1] *= k; t.values[i + 2] *= .5; } } mixer.stopAllAction(); mixer.clipAction(clip).reset().play();
      for (let i = 0; i < FR[c]; i++, row++) {
        mixer.setTime(t0 + i / fps); g.scene.updateMatrixWorld(true);
        for (let b = 0; b < nb; b++) { const e = m4.multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]).elements, o = (row * nb + b) * 12; for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) data[o + r * 4 + q] = h(e[q * 4 + r]); }
      }
      await new Promise(r => setTimeout(r, 0));
    }
    const tex = new THREE.DataTexture(data, nb * 3, ROWS, THREE.RGBAFormat, THREE.HalfFloatType); tex.needsUpdate = true;
    const rn = new Float32Array(mine.length * 2), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color(); mine.forEach((s, i) => { rn[i * 2] = R(); rn[i * 2 + 1] = s.rnd; });
    for (const p of parts) {
      const geo = p.geometry.clone(); geo.setAttribute('iRnd', new THREE.InstancedBufferAttribute(rn, 2)); geo.morphAttributes = {};
      const mat = new THREE.MeshLambertMaterial({ map: p.material.map, side: p.material.side, alphaTest: p.material.name === 'opacity' ? .4 : 0 }); if (mat.map) mat.map.anisotropy = 2;
      mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, uni, { bones: { value: tex } });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD)
          .replace('#include <beginnormal_vertex>', 'int row_=rowFor(); mat4 sm_=bm(skinIndex.x,row_)*skinWeight.x+bm(skinIndex.y,row_)*skinWeight.y+bm(skinIndex.z,row_)*skinWeight.z; sm_/=max(.001,skinWeight.x+skinWeight.y+skinWeight.z); vec3 objectNormal = mat3(sm_)*normal;')
          .replace('#include <begin_vertex>', 'vec3 transformed = (sm_*vec4(position,1.)).xyz;');
        // stage light catches faces, colour of the room washes over everyone
        sh.uniforms.colA = U.colA; sh.uniforms.colB = U.colB; sh.uniforms.power = U.power;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 colA,colB; uniform float power;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n vec3 nn=normalize(vNormal); float up_=pow(clamp(nn.y*.6+.45,0.,1.),2.); float rm=pow(1.-abs(nn.z),2.5); totalEmissiveRadiance += diffuseColor.rgb*(mix(colB,colA,.35)*.20*up_+vec3(.045))*power + mix(colB,colA,step(0.,nn.x))*rm*.16*power;');
      };
      mat.customProgramCacheKey = () => 'crowd' + (mat.alphaTest ? 'a' : '');
      const im = new THREE.InstancedMesh(geo, mat, mine.length); im.frustumCulled = false; im.count = mine.length;
      mine.forEach((s, i) => { const k = .95 + s.rnd * .1; M.compose(s.p, q.setFromAxisAngle(up, s.yaw + (rn[i * 2] - .5) * .4), new THREE.Vector3(k, k, k)); im.setMatrixAt(i, M); const v = .62 + .38 * rn[i * 2]; col.setHSL(rn[i * 2] * 3 % 1, p.material.name === 'body' ? .22 : 0, v); im.setColorAt(i, col); });
      noReflect(im); scene.add(im); meshes.push(im);
    }
  }));
  return { meshes, setVisible(v) { meshes.forEach(m => { m.visible = v; }); }, setDensity(k) { meshes.forEach(m => { m.count = Math.ceil(m.instanceMatrix.count * k); }); } };
}
