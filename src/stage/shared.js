// Things every part of the 3D studio shares: the clock, the live accent colours, small maths helpers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// One set of uniform objects, referenced by every light-emitting material in the set. Changing the colour
// here re-lights the whole studio at once (see MOODS in lights.js) - that is what makes a correct answer
// feel like the room reacts, not just the scoreboard.
export const U = {
  time: { value: 0 },
  colA: { value: new THREE.Color('#ffb02e') }, // lead accent
  colB: { value: new THREE.Color('#5b3dff') }, // supporting accent
  power: { value: 1 },                         // master dimmer for everything LED
  pulse: { value: 0 },                         // 0..1 kick on cues, decays on its own
  hype: { value: 0 },                          // 0..1 how wild the crowd is going
};

export const PLAYER_COLS = ['#ff3d6e', '#23b5ff', '#ffb02e', '#9a6bff', '#22e08a', '#ff6a2b', '#29e6dd', '#f4e04a'];
export const ANSWER_COLS = ['#2f7bff', '#ff8a1f', '#23c55e', '#ffd21f'];

export const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = k => { k = clamp01(k); return k * k * (3 - 2 * k); };
export const easeOut = k => 1 - Math.pow(1 - clamp01(k), 3);
export const easeInOut = k => { k = clamp01(k); return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
export const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Reflections skip anything on this layer (the floor itself, the crowd, small particles).
export const NO_REFLECT = 1;
export const noReflect = o => { o.traverse(n => n.layers.set(NO_REFLECT)); return o; };

// Unlit glowing strip that follows the studio's accent colours. mix: 0 = colA, 1 = colB.
export function ledMaterial({ mix = 0, gain = 2.2, chase = 0, axis = 'x', speed = 1, color = null } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { time: U.time, colA: U.colA, colB: U.colB, power: U.power, pulse: U.pulse, uMix: { value: mix }, gain: { value: gain }, chase: { value: chase }, speed: { value: speed }, fixedCol: { value: new THREE.Color(color || '#000') }, useFixed: { value: color ? 1 : 0 } },
    vertexShader: `varying vec3 vP; varying vec2 vUv2;
      void main(){ vP = position; vUv2 = uv;
      #ifdef USE_INSTANCING
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position,1.); vP = (instanceMatrix*vec4(position,1.)).xyz;
      #else
        vec4 mv = modelViewMatrix * vec4(position,1.);
      #endif
      gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float time,power,pulse,uMix,gain,chase,speed,useFixed; uniform vec3 colA,colB,fixedCol; varying vec3 vP; varying vec2 vUv2;
      void main(){ vec3 c = mix(mix(colA,colB,uMix), fixedCol, useFixed);
        float w = 1.; if(chase>0.) { float p = fract(vP.${axis}*chase - time*speed); w = .35 + 1.3*smoothstep(.55,1.,p); }
        gl_FragColor = vec4(c*gain*w*power*(1.+pulse*1.6), 1.); }`,
  });
}
