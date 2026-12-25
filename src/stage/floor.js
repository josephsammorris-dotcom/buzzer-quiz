// The gloss-black stage floor: a real planar reflection of the set, softened by a scratched-lacquer
// roughness pattern, with gold inlays and LED rings let into the surface.
import * as THREE from 'three';
import { U, NO_REFLECT } from './shared.js';

export const DECK_R = 9.8;

export function createFloor(scene) {
  const rt = new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const vcam = new THREE.PerspectiveCamera();
  const texMat = new THREE.Matrix4();
  const uni = { tRefl: { value: rt.texture }, texMat: { value: texMat }, reflOn: { value: 1 }, time: U.time, colA: U.colA, colB: U.colB, power: U.power, pulse: U.pulse, ringT: { value: 9 }, ringCol: { value: new THREE.Color('#fff') } };

  const mat = new THREE.MeshStandardMaterial({ color: '#050508', roughness: .92, metalness: 0, envMapIntensity: .1 });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vRef; varying vec3 vW; uniform mat4 texMat;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wp = modelMatrix*vec4(transformed,1.); vW = wp.xyz; vRef = texMat*wp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vRef; varying vec3 vW; uniform sampler2D tRefl; uniform float time,power,pulse,reflOn,ringT; uniform vec3 colA,colB,ringCol;
        float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
        float aLine(float d,float w){ float a=fwidth(d); return 1.-smoothstep(w-a,w+a,abs(d)); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float r = length(vW.xz); float ang = atan(vW.x, vW.z);
        // panels: 32 wedges with fine joints
        float seg = 6.2831853/32.; float wd = (fract(ang/seg+.5)-.5)*seg*r;
        float joint = aLine(wd,.006)*step(3.62,r) + aLine(r-4.9,.006)+aLine(r-7.5,.006);
        float gold = aLine(r-3.6,.022)+aLine(r-3.48,.008)+aLine(r-6.2,.016)+aLine(r-9.55,.03);
        float star = 0.; { float s = abs(fract(ang/(6.2831853/8.)+.5)-.5)*2.; float e = mix(3.2,1.05,s); star = aLine(r-e,.018)*step(r,3.4); }
        gold = clamp(gold+star,0.,1.);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34,.2,.06), gold);
        diffuseColor.rgb *= 1.-joint*.8;
        float smudge = vn(vW.xz*1.7)*.6+vn(vW.xz*7.)*.3+vn(vW.xz*vec2(60.,3.))*.1;
        // reflection
        vec2 ruv = vRef.xy/vRef.w; vec2 wob = vec2(vn(vW.xz*3.)-.5, vn(vW.zx*3.+7.)-.5)*.006;
        float lod = 1.2+smudge*2.6;
        vec3 refl = textureLod(tRefl, ruv+wob, lod).rgb*.6 + textureLod(tRefl, ruv+wob*2., lod+2.).rgb*.4;
        float cosv = clamp(dot(normalize(cameraPosition-vW), vec3(0.,1.,0.)),0.,1.);
        float fres = .2+.7*pow(1.-cosv+1e-4,3.);
        totalEmissiveRadiance += min(refl,vec3(9.))*fres*(1.-joint*.7)*reflOn*mix(vec3(1.),vec3(1.,.72,.35),gold);
        // LED rings let into the deck
        float ch = .45+.55*smoothstep(.3,1.,fract(ang/6.2831853*3.-time*.12)); float ch2=.45+.55*smoothstep(.3,1.,fract(-ang/6.2831853*4.-time*.1));
        float led1 = aLine(r-3.54,.03), led2 = aLine(r-6.32,.03), led3 = aLine(r-9.35,.045);
        vec3 led = colA*led1*ch*2.4 + colB*led2*ch2*2.6 + colA*led3*2.4;
        // shockwave ring fired on big cues
        float sw = exp(-pow((r-ringT*9.)*1.6,2.))*(1.-smoothstep(.75,1.15,ringT));
        led += ringCol*sw*1.4;
        totalEmissiveRadiance += led*power*(1.+pulse*1.5);
        `)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;`);
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(DECK_R, 96).rotateX(-Math.PI / 2), mat);
  floor.receiveShadow = true; floor.layers.set(NO_REFLECT); scene.add(floor);

  const n = new THREE.Vector3(0, 1, 0), camPos = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3(), rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  function update(renderer, camera) {
    if (!uni.reflOn.value) return;
    camPos.setFromMatrixPosition(camera.matrixWorld); if (camPos.y <= 0) return;
    rot.extractRotation(camera.matrixWorld);
    view.copy(camPos).negate().reflect(n).negate(); view.set(camPos.x, -camPos.y, camPos.z);
    look.set(0, 0, -1).applyMatrix4(rot).add(camPos); tgt.set(look.x, -look.y, look.z);
    vcam.position.copy(view); vcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); vcam.lookAt(tgt);
    vcam.near = camera.near; vcam.far = camera.far; vcam.updateMatrixWorld(); vcam.projectionMatrix.copy(camera.projectionMatrix);
    texMat.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
    // oblique near plane so nothing under the deck leaks into the mirror
    plane.setFromNormalAndCoplanarPoint(n, new THREE.Vector3(0, .005, 0)).applyMatrix4(vcam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = vcam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    vcam.projectionMatrixInverse.copy(vcam.projectionMatrix).invert();
    const prev = renderer.getRenderTarget(), sa = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // the main pass already refreshes shadows
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, vcam);
    renderer.setRenderTarget(prev); renderer.shadowMap.autoUpdate = sa;
  }
  return {
    mesh: floor, update,
    setScale(w, h, k) { uni.reflOn.value = k > 0 ? 1 : 0; if (k > 0) rt.setSize(Math.max(64, Math.round(w * k)), Math.max(64, Math.round(h * k))); },
    shock(col) { uni.ringT.value = 0; uni.ringCol.value.set(col); },
    tick(dt) { uni.ringT.value = Math.min(9, uni.ringT.value + dt * .85); },
  };
}
