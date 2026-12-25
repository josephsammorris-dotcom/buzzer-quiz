// Geography round: a globe that spins to the target country and zooms in. Borders and a pin only, never a
// place name. Drawn on a 2D canvas from assets/world-countries.json (Natural Earth).
let dataP = null;
const load = () => dataP || (dataP = fetch('world-countries.json').then(r => r.json()).catch(() => { dataP = null; return { features: [] }; }));
let token = 0;
export function stopGlobe() { token++; }
// onFrame is called after every repaint so the wall can pick up the new picture
export async function showGlobe(cv, iso, onFrame) {
  const my = ++token, x = cv.getContext('2d'), W = cv.width, H = cv.height, rad = Math.PI / 180;
  const feats = (await load()).features; if (my !== token) return true; const target = feats.find(f => f.properties.iso === iso); if (!target) return false;
  const [lon1, lat1] = target.properties.centroid, b = target.properties.bbox, size = Math.max((b[2] - b[0]) * Math.cos(lat1 * rad), b[3] - b[1], 5);
  const R0 = H * .44, R1 = Math.min(H * 7, Math.max(H * .62, H * .42 / Math.sin(Math.min(80, size * 1.15) * rad))), lon0 = lon1 - 170, lat0 = 18, polys = feats.map(f => ({ t: f === target, rings: (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat(), c: f.properties.centroid }));
  const t0 = performance.now(), DUR = 2300;
  const draw = () => {
    if (my !== token) return; const k = Math.min(1, (performance.now() - t0) / DUR), e = 1 - Math.pow(1 - k, 4), z = k < .35 ? 0 : (k - .35) / .65, ez = z * z * (3 - 2 * z);
    const lo = (lon0 + (lon1 - lon0) * e) * rad, la = (lat0 + (lat1 - lat0) * e) * rad, R = R0 * Math.pow(R1 / R0, ez), cx = W / 2, cy = H / 2, sl = Math.sin(la), cl = Math.cos(la);
    x.fillStyle = '#04030d'; x.fillRect(0, 0, W, H);
    const halo = x.createRadialGradient(cx, cy, R * .96, cx, cy, R * 1.16); halo.addColorStop(0, 'rgba(90,150,255,.55)'); halo.addColorStop(1, 'rgba(90,150,255,0)'); x.fillStyle = halo; x.fillRect(0, 0, W, H);
    x.beginPath(); x.arc(cx, cy, R, 0, 7); const sea = x.createRadialGradient(cx - R * .35, cy - R * .4, R * .1, cx, cy, R); sea.addColorStop(0, '#1d4c9c'); sea.addColorStop(.7, '#0c2461'); sea.addColorStop(1, '#050f30'); x.fillStyle = sea; x.fill();
    const P = (lon, lat) => { const l = lon * rad - lo, f = lat * rad, cf = Math.cos(f), c = sl * Math.sin(f) + cl * cf * Math.cos(l); let px = cf * Math.sin(l), py = cl * Math.sin(f) - sl * cf * Math.cos(l); if (c < 0) { const m = Math.hypot(px, py) || 1; px /= m; py /= m; } return [cx + px * R, cy - py * R, c]; };
    x.lineJoin = 'round';
    const paint = q => { x.beginPath(); for (const ring of q.rings) { let vis = false; const step = k < 1 && ring.length > 60 ? 2 : 1; const pts = []; for (let i = 0; i < ring.length; i += step) { const p = P(ring[i][0], ring[i][1]); if (p[2] > 0) vis = true; pts.push(p); } if (!vis) continue; pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); }
      x.fillStyle = q.t ? '#ffc24a' : '#3f8f6b'; x.fill('evenodd'); x.strokeStyle = q.t ? '#fff4d2' : 'rgba(6,30,40,.75)'; x.lineWidth = q.t ? 3 : 1.4; x.stroke(); };
    let tq; for (const q of polys) q.t ? tq = q : paint(q); paint(tq);
    const sh = x.createRadialGradient(cx - R * .4, cy - R * .45, R * .3, cx, cy, R * 1.02); sh.addColorStop(0, 'rgba(255,255,255,.10)'); sh.addColorStop(.6, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,12,.6)'); x.fillStyle = sh; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
    if (k < 1) { onFrame(); requestAnimationFrame(draw); return; }
    const still = document.createElement('canvas'); still.width = W; still.height = H; still.getContext('2d').drawImage(cv, 0, 0); const p = P(lon1, lat1), t1 = performance.now();
    (function pulse() { if (my !== token) return; const f = ((performance.now() - t1) / 1300) % 1; x.drawImage(still, 0, 0); x.lineWidth = 7 * (1 - f); x.strokeStyle = `rgba(255,45,95,${1 - f})`; x.beginPath(); x.arc(p[0], p[1], 18 + f * 42, 0, 7); x.stroke(); x.fillStyle = '#ff2d5f'; x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.arc(p[0], p[1], 17, 0, 7); x.fill(); x.stroke(); onFrame(); setTimeout(pulse, 60); })();
  };
  draw(); return true;
}
