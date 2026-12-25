// The question board: draws the question, its answers, and who picked what onto the studio's LED wall.
// Coordinates are a 2048 x 888 space covering the whole wall. The bottom strip is left clear because the
// contestants stand in front of it.
export const BW = 2048, BH = 888;
export const MEDIA = { x: 60, y: 142, w: 840, h: 650 }; // picture / globe / clip area
export const CLIP = { x: 60, y: 204, w: 840, h: 525 };  // clips are 16:10 inside that
const COLS = ['#2f6df6', '#ee7a12', '#1fa84f', '#d9a900'], KEYS = ['A', 'B', 'C', 'D'];

const faces = {};
export function preloadFace(src, done) { if (faces[src]) { if (faces[src].ok) done?.(); return faces[src]; } const im = faces[src] = new Image(); im.onload = () => { im.ok = true; done?.(); }; im.src = src; return im; }

export function drawBoard(x, q, F) {
  const rr = (a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
  const lines = (txt, w) => { const out = []; let cur = ''; for (const wd of txt.split(/\s+/)) { const t = cur ? cur + ' ' + wd : wd; if (cur && x.measureText(t).width > w) { out.push(cur); cur = wd; } else cur = t; } out.push(cur); return out; };
  // biggest size that fits the box, wrapped
  const fitText = (txt, wt, st, max, min, w, h, lh = 1.12) => { for (let px = max; ; px -= 3) { F(wt, px, st); const l = lines(txt, w); if ((l.length * px * lh <= h && l.every(s => x.measureText(s).width <= w)) || px <= min) return { l, px, lh }; } };
  const put = (f, cx, cy, align) => { x.textAlign = align; x.textBaseline = 'middle'; f.l.forEach((s, i) => x.fillText(s, cx, cy + (i - (f.l.length - 1) / 2) * f.px * f.lh)); };

  x.clearRect(0, 0, BW, BH);
  const bg = x.createLinearGradient(0, 0, 0, BH); bg.addColorStop(0, 'rgba(18,13,58,.93)'); bg.addColorStop(.8, 'rgba(7,5,26,.93)'); bg.addColorStop(1, 'rgba(7,5,26,.85)'); x.fillStyle = bg; x.fillRect(0, 0, BW, BH);

  // header: round, category, seconds left
  F(750, 36, 112); x.textBaseline = 'middle'; x.textAlign = 'left'; const chip = `${q.round}   ${q.n} of ${q.of}`; const cw = x.measureText(chip).width + 48; x.fillStyle = 'rgba(255,255,255,.13)'; rr(60, 42, cw, 66, 16); x.fill(); x.fillStyle = '#fff'; x.fillText(chip, 84, 77);
  F(850, 46, 118); x.textAlign = 'center'; x.fillStyle = '#ffc24a'; x.fillText(q.category, BW / 2, 77);
  if (q.mode === 'ask') { rr(BW - 60 - 150, 32, 150, 88, 22); x.fillStyle = q.hot ? '#e0214a' : 'rgba(255,255,255,.13)'; x.fill(); F(900, 66, 118); x.fillStyle = '#fff'; x.fillText(String(q.secs), BW - 135, 79); }

  const media = q.media; const X = media ? 944 : 60, W = BW - 60 - X;
  if (media) { const m = media === 'vid' ? CLIP : MEDIA; x.fillStyle = '#ffc24a'; rr(m.x - 7, m.y - 7, m.w + 14, m.h + 14, 14); x.fill(); x.fillStyle = '#04030d'; x.fillRect(m.x, m.y, m.w, m.h); }
  // question
  x.fillStyle = '#fff'; if (media) put(fitText(q.text, 800, 104, 72, 38, W - 10, 236), X + 4, 262, 'left'); else put(fitText(q.text, 800, 106, 100, 50, W - 60, 296), BW / 2, 290, 'center');
  // answers
  const cells = media ? q.answers.map((_, i) => [X, 398 + i * 100, W, 90]) : q.answers.map((_, i) => [60 + (i % 2) * 978, 462 + Math.floor(i / 2) * 166, 950, 148]);
  q.answers.forEach((a, i) => {
    const [ax, ay, aw, ah] = cells[i], right = q.mode === 'reveal' && i === q.right, dim = q.mode === 'reveal' && !right; const who = q.mode === 'reveal' ? q.picks[i] || [] : [];
    x.save(); x.globalAlpha = dim ? (who.length ? .5 : .24) : 1;
    if (right) { x.shadowColor = '#3dffa0'; x.shadowBlur = 50; } rr(ax, ay, aw, ah, 20); x.fillStyle = right ? '#0f9a55' : 'rgba(255,255,255,.12)'; x.fill(); x.shadowBlur = 0; if (right) { x.lineWidth = 7; x.strokeStyle = '#a4ffd0'; x.stroke(); } else { x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,.24)'; x.stroke(); }
    const kw = media ? 92 : 124; x.save(); rr(ax, ay, aw, ah, 20); x.clip(); x.fillStyle = COLS[i % 4]; x.fillRect(ax, ay, kw, ah); x.restore();
    F(900, media ? 52 : 74, 118); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(KEYS[i], ax + kw / 2, ay + ah / 2 + 3);
    const r = media ? 34 : 48, step = Math.min(r * 1.75, 330 / Math.max(1, who.length)), taken = who.length ? r * 2 + (who.length - 1) * step + 24 : 0;
    put(fitText(a, 750, 102, media ? 50 : 66, 26, aw - kw - 50 - taken, ah - 14, 1.05), ax + kw + 28, ay + ah / 2 + 2, 'left');
    x.globalAlpha = 1; who.forEach((p, k) => { const cx = ax + aw - 20 - r - k * step, cy = ay + ah / 2, im = faces[p.src]; x.fillStyle = '#1b1838'; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); if (im?.ok) { x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip(); const s = im.width, y0 = im.height > s ? (im.height - s) * .3 : 0; x.drawImage(im, 0, y0, s, s, cx - r, cy - r, r * 2, r * 2); x.restore(); } x.lineWidth = 6; x.strokeStyle = p.col; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); });
    x.restore();
  });
}
