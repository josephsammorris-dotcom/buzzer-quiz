// The giant curved LED wall behind the players. Background is generated in the shader; words, logos,
// round titles and the winner's photo are drawn to a canvas and laid on top.
import * as THREE from 'three';
import { U, damp } from './shared.js';
import { drawBoard, preloadFace, BW, BH, MEDIA } from './board.js';

export function curvedPanel(w, h, R, sx = 48, sy = 1) {
  const g = new THREE.PlaneGeometry(w, h, sx, sy), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = p.getX(i) / R; p.setX(i, Math.sin(a) * R); p.setZ(i, p.getZ(i) + R - Math.cos(a) * R); }
  g.computeVertexNormals(); return g;
}

export const WALL = { w: 13.6, h: 5.9, R: 17, y: 4.35, z: -6.6 };
const CW = BW, CH = BH, HI = 1.25; // everything is drawn in a 2048 x 888 space, onto a slightly sharper canvas

export function createLedWall(scene) {
  const cv = document.createElement('canvas'); cv.width = CW * HI; cv.height = CH * HI; const x = cv.getContext('2d'); x.scale(HI, HI);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const u = { time: U.time, colA: U.colA, colB: U.colB, power: U.power, pulse: U.pulse, map: { value: tex }, show: { value: 0 }, ratio: { value: WALL.w / WALL.h }, rays: { value: 1 }, ribbons: { value: 1 }, burst: { value: 9 }, calm: { value: 0 }, zoom: { value: 1 }, gain: { value: 1.65 }, dots: { value: 1 }, bar: { value: -1 }, hot: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec3 colA,colB; uniform float time,power,pulse,show,ratio,rays,ribbons,burst,calm,zoom,gain,dots,bar,hot;
      float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      void main(){
        vec2 p = (vUv-.5)*vec2(ratio,1.); float r = length(p), a = atan(p.y,p.x);
        vec3 deep = mix(vec3(.006,.006,.022), colB*.10, smoothstep(1.3,.1,r));
        vec3 c = deep;
        // slow silk ribbons
        float rib = 0.; for(int i=0;i<5;i++){ float f=float(i); float y = p.y + .16*sin(p.x*(1.5+.35*f)+time*(.32+.07*f)+f*1.9) + .09*sin(p.x*3.1-time*.41+f*2.7) + (f-2.)*.085; rib += (.0055+.002*sin(time*.5+f))/(abs(y)+.006); }
        c += mix(colB,colA,smoothstep(-.9,.9,p.x*.7+.35*sin(time*.23)))*rib*.34*ribbons;
        // sunburst
        float ry = pow(.5+.5*sin(a*14.+time*.22),3.)*.55 + pow(.5+.5*sin(a*22.-time*.31),6.)*.6;
        c += mix(colA,colB,smoothstep(.15,.95,r))*ry*smoothstep(.02,.35,r)*(1.-smoothstep(.55,1.5,r))*.42*rays;
        // drifting gold dust
        for(int k=0;k<2;k++){ float fk=float(k); vec2 g=p*(9.+fk*7.)+vec2(time*(.10+.07*fk),time*.05); vec2 id=floor(g),q=fract(g)-.5; float h=h21(id+fk*17.); q+=(vec2(h,fract(h*7.3))-.5)*.6; float tw=.5+.5*sin(time*(1.+h*3.)+h*50.); c+=mix(colA,vec3(1.),.5)*smoothstep(.04,.0,length(q))*tw*step(.8,h)*.8; }
        // expanding burst on cues
        float b = exp(-pow((r-burst*1.7)*5.,2.))*(1.-smoothstep(.5,1.,burst)); c += mix(colA,vec3(1.),.4)*b*1.8;
        c *= mix(1.,.45,calm);
        vec2 z = (vUv-.5)/zoom+.5; vec4 t = texture2D(map,z); if(z.x<0.||z.x>1.||z.y<0.||z.y>1.) t=vec4(0.);
        c = mix(c*(1.-.45*show*smoothstep(0.,.5,t.a)), t.rgb*gain, t.a*show);
        // time left, along the top edge where nobody stands in front of it
        if(bar>=0. && vUv.y>.972) c = vUv.x<bar ? mix(vec3(.25,.55,1.6),vec3(1.8,.12,.3),hot) : vec3(.05,.05,.12);
        // LED pixel structure, fades out with distance so it never shimmers
        vec2 px = vUv*vec2(ratio,1.)*150.; vec2 fw = fwidth(px); float k = 1.-smoothstep(.25,.75,max(fw.x,fw.y));
        vec2 cell = fract(px)-.5; float dotm = 1.-smoothstep(.3,.5,length(cell)); c *= mix(1.,dotm*1.75,k*dots);
        // cabinet seams
        vec2 cab = abs(fract(vUv*vec2(16.,7.))-.5); float seam = step(.494,max(cab.x,cab.y)); c *= 1.-.35*seam*dots;
        float edge = smoothstep(0.,.012,min(min(vUv.x,1.-vUv.x),min(vUv.y,1.-vUv.y)*ratio*.6)); c*=edge;
        gl_FragColor = vec4(c*mix(1.,power*(1.05+pulse*.5),dots),1.); }`,
  });
  const wall = new THREE.Mesh(curvedPanel(WALL.w, WALL.h, WALL.R), mat); wall.position.set(0, WALL.y, WALL.z); scene.add(wall);

  // a separate panel for the picture or globe, so an animated globe doesn't re-upload the whole wall
  const at = (px, py, lift = .03) => { const a = (px / CW - .5) * WALL.w / WALL.R, r = WALL.R - lift; return new THREE.Vector3(Math.sin(a) * r, WALL.y + (.5 - py / CH) * WALL.h, WALL.z + WALL.R - Math.cos(a) * r); };
  const mg = new THREE.PlaneGeometry(1, 1, 16, 1); { const p = mg.attributes.position, uv = mg.attributes.uv; for (let i = 0; i < p.count; i++) { const v = at(MEDIA.x + uv.getX(i) * MEDIA.w, MEDIA.y + (1 - uv.getY(i)) * MEDIA.h); p.setXYZ(i, v.x, v.y, v.z); } }
  const pic = document.createElement('canvas'); pic.width = MEDIA.w; pic.height = MEDIA.h; const picTex = new THREE.CanvasTexture(pic); picTex.colorSpace = THREE.SRGBColorSpace; picTex.anisotropy = 8;
  const picMesh = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ map: picTex, fog: false })); picMesh.frustumCulled = false; picMesh.visible = false; scene.add(picMesh); let board = null;

  const tgt = { show: 0, rays: 1, ribbons: 1, calm: 0 };
  const F = (wt, px, st = 125, it = false) => { x.font = `${it ? 'italic ' : ''}${wt} ${px}px Archivo, "Arial Black", sans-serif`; try { x.fontStretch = st >= 120 ? 'expanded' : st <= 75 ? 'condensed' : 'normal'; } catch (e) {} };
  const fit = (txt, wt, px, max, st, it) => { F(wt, px, st, it); const w = x.measureText(txt).width; if (w > max) { px *= max / w; F(wt, px, st, it); } return px; };
  function goldText(txt, cx, cy, px, max, { fill = ['#fff7dc', '#ffd36b', '#e88a14', '#ffe9ae'], it = true } = {}) {
    px = fit(txt, 900, px, max, 125, it); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    x.save(); x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = px * .12; x.shadowOffsetY = px * .07; x.lineWidth = px * .17; x.strokeStyle = '#170a2e'; x.strokeText(txt, cx, cy); x.restore();
    x.lineWidth = px * .06; x.strokeStyle = '#8a4a08'; x.strokeText(txt, cx, cy + px * .025);
    const g = x.createLinearGradient(0, cy - px * .42, 0, cy + px * .42); g.addColorStop(0, fill[0]); g.addColorStop(.46, fill[1]); g.addColorStop(.54, fill[2]); g.addColorStop(1, fill[3]); x.fillStyle = g; x.fillText(txt, cx, cy); return px;
  }
  const mode = q => { u.gain.value = q ? 1.02 : 1.65; u.dots.value = q ? .12 : 1; if (!q) { board = null; picMesh.visible = false; u.bar.value = -1; } };
  const paintBoard = () => { if (!board) return; drawBoard(x, board, F); tex.needsUpdate = true; picMesh.visible = board.media === 'img' || board.media === 'map'; };
  const api = {
    pic, picTouched() { picTex.needsUpdate = true; }, corner: at,
    // show or update the question board; pass only what changed
    board(o, fresh) { if (fresh) { mode(true); board = {}; u.zoom.value = .95; u.show.value = 0; } if (!board) return; Object.assign(board, o); (o.picks || []).flat().forEach(p => preloadFace(p.src, paintBoard)); paintBoard(); tgt.show = 1; },
    timer(k, hot) { u.bar.value = k; u.hot.value = hot ? 1 : 0; },
    mesh: wall, uniforms: u, canvas: cv,
    clear() { tgt.show = 0; if (board) mode(false); },
    logo() { mode(false); x.clearRect(0, 0, CW, CH); drawLogo(x, CW, CH, goldText, F); tex.needsUpdate = true; tgt.show = 1; u.zoom.value = .86; },
    title(top, main, sub) {
      mode(false);
      x.clearRect(0, 0, CW, CH);
      if (top) { F(800, 62, 125); x.textAlign = 'center'; x.textBaseline = 'middle'; try { x.letterSpacing = '14px'; } catch (e) {} x.fillStyle = '#fff'; x.fillText(top.toUpperCase(), CW / 2, CH * .24); try { x.letterSpacing = '0px'; } catch (e) {} }
      const words = main.toUpperCase().split(' '); let lines = [main.toUpperCase()];
      if (main.length > 13) { let best = 1, bd = 1e9; for (let i = 1; i < words.length; i++) { const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (d < bd) { bd = d; best = i; } } lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; }
      const px = lines.length > 1 ? 210 : 290; lines.forEach((l, i) => goldText(l, CW / 2, CH * .5 + (i - (lines.length - 1) / 2) * px * 1.02, px, CW * .84));
      if (sub) { F(600, 52, 100); x.fillStyle = 'rgba(255,255,255,.92)'; x.textAlign = 'center'; x.fillText(sub, CW / 2, CH * .83); }
      tex.needsUpdate = true; tgt.show = 1; u.zoom.value = .7;
    },
    winner(name, score, photo, col) {
      mode(false);
      const paint = img => {
        x.clearRect(0, 0, CW, CH); F(800, 60, 125); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; try { x.letterSpacing = '18px'; } catch (e) {} x.fillText('CHAMPION', CW / 2, CH * .14); try { x.letterSpacing = '0px'; } catch (e) {}
        const ox = img ? CW * .62 : CW / 2, mx = img ? CW * .62 : CW * .86;
        if (img) { const R = CH * .3, cx = CW * .2, cy = CH * .54; x.save(); x.beginPath(); x.arc(cx, cy, R, 0, 7); x.clip(); x.drawImage(img, cx - R, cy - R, R * 2, R * 2); x.restore(); x.lineWidth = 16; x.strokeStyle = '#ffd36b'; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke(); x.lineWidth = 6; x.strokeStyle = col; x.beginPath(); x.arc(cx, cy, R + 16, 0, 7); x.stroke(); }
        goldText(name.toUpperCase(), ox, CH * .48, 270, mx); F(900, 130, 125); x.fillStyle = '#fff'; x.fillText(score.toLocaleString('en-GB'), ox, CH * .77); tex.needsUpdate = true;
      };
      paint(null); if (photo) { const im = new Image(); im.onload = () => paint(im); im.src = photo; } tgt.show = 1; u.zoom.value = .7;
    },
    set(o) { Object.assign(tgt, o); }, burst() { u.burst.value = 0; },
    tick(dt) { for (const k in tgt) u[k].value = damp(u[k].value, tgt[k], k === 'show' ? 7 : 3, dt); u.zoom.value = damp(u.zoom.value, 1, 5, dt); u.burst.value = Math.min(9, u.burst.value + dt * .8); },
  };
  return api;
}

export function drawLogo(x, W, H, goldText, F) {
  // buzzer dome sitting behind the wordmark
  const cx = W / 2, cy = H * .47, s = W / 2048;
  x.save(); const g0 = x.createRadialGradient(cx, cy, 60 * s, cx, cy, 760 * s); g0.addColorStop(0, 'rgba(255,190,70,.5)'); g0.addColorStop(1, 'rgba(255,120,20,0)'); x.fillStyle = g0; x.fillRect(0, 0, W, H); x.restore();
  goldText('BUZZING!', cx, cy, 380 * s, W * .86);
  F(800, 54 * s, 125); x.textAlign = 'center'; x.fillStyle = '#fff'; try { x.letterSpacing = 16 * s + 'px'; } catch (e) {} x.fillText('THE BIG NIGHT QUIZ', cx + 8 * s, H * .8); try { x.letterSpacing = '0px'; } catch (e) {}
}
