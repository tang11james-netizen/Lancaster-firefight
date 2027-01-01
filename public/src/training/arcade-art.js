import { RINGS, TANK, ringSize } from './arcade.js';
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const FONT = 'px system-ui,sans-serif';

// Desert arcade artwork. Preserve the procedural scene while assets load.
function picture(file) {
  const image = new Image();
  image.src = new URL('../../assets/training/' + file, import.meta.url);
  return image;
}
const basin = picture('basin.jpg'), rover = picture('rover.png');
export const artReady = Promise.allSettled([basin.decode(), rover.decode()]);

export const ZOOM = 2.7;

// Redraw from the original sprite so the magnified tank stays sharp.
export function drawGlass(g, x, y, radius, scene, type) {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, radius, 0, Math.PI * 2);
  g.clip();
  g.save();
  g.scale(ZOOM, ZOOM);
  g.translate(-x, -y);
  scene(false);
  g.restore();
  g.scale(radius / 250, radius / 250);
  const lens = g.createRadialGradient(0, 0, 82, 0, 0, 250);
  for (const [n, color] of [[0,'#73979527'], [.7,'#42595755'], [.9,'#152323ae'], [.98,'#070c0dfc'], [1,'#020405']])
    lens.addColorStop(n, color);
  g.fillStyle = lens;
  g.fillRect(-250, -250, 500, 500);
  // Decorative broken lattice with a clear window in the middle.
  g.beginPath();
  const line = (a,b,c,d) => { g.moveTo(a,b); g.lineTo(c,d); };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const u = side * (68 + i*22);
      line(u, -44, u, 44);
      line(side*58, i*18-36, side*166, i*18-36);
    }
    for (const v of [82, 119]) {
      line(side*18, v, side*132, v);
      for (let i = 1; i < 6; i++) line(side*i*22, v, side*i*22, v-6);
    }
  }
  g.strokeStyle = '#101d20c9';
  g.lineWidth = 1.6;
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#0e181ce6';
  g.beginPath(); g.roundRect(-51,-193,102,39,14); g.fill();
  g.fillStyle = '#f4f9ee'; g.font = 'bold 24px system-ui';
  g.fillText(ZOOM + '×', 0, -173);
  g.fillStyle = '#0e181ce6';
  g.beginPath(); g.roundRect(-108,146,216,45,16); g.fill();
  g.font = 'bold 22px system-ui';
  g.fillStyle = type.color;
  g.fillText(type.symbol + '  ' + type.name.toUpperCase(), 0, 168);
  g.strokeStyle = type.color; g.lineWidth = 5;
  g.shadowColor = '#000'; g.shadowBlur = 3;
  g.beginPath();
  for (const side of [-1, 1]) {
    const u = side * 174;
    g.moveTo(u-side*13,-48); g.lineTo(u,-48); g.lineTo(u,48); g.lineTo(u-side*13,48);
  }
  g.stroke();
  g.font = 'bold 27px system-ui';
  g.fillText(type.symbol, 0, 0);
  g.restore();
  g.save();
  g.beginPath(); g.arc(x,y,radius,0,Math.PI*2);
  g.lineWidth = 9; g.strokeStyle = '#0b1011'; g.stroke();
  g.lineWidth = 1; g.strokeStyle = '#485052'; g.stroke();
  g.restore();
}

// The desert behind everything. ppr: pixels per radian; the skyline is at y0.
export function drawDesert(c, W, H, y0, ppr) {
  c.width = W; c.height = H; const g = c.getContext('2d'), rnd = rng(77), fill = (y1, y2, ...st) => { const q = g.createLinearGradient(0, y1, 0, y2); st.forEach((s, i) => q.addColorStop(i / (st.length - 1), s)); return q; };
  if (basin.naturalWidth) {
    const w = Math.max(W, H * basin.naturalWidth / basin.naturalHeight), h = w * basin.naturalHeight / basin.naturalWidth;
    g.drawImage(basin, (W-w)/2, Math.max(H-h, Math.min(0, y0-h*.43)), w,h);
    return;
  }
  g.fillStyle = fill(0, y0, '#3f8fc9', '#9fd0e0', '#fbe3b4'); g.fillRect(0, 0, W, y0 + 1);
  g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(W * 0.8, y0 - ppr * 0.1, ppr * 0.018, 0, 7); g.fill();
  const ridge = (base, tall, color, flat) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, y0 + 2); let x = -ppr * 0.05; while (x < W + ppr * 0.1) { const w = ppr * (0.04 + rnd() * 0.09), h = ppr * tall * (0.35 + rnd() * 0.65), y = y0 - ppr * base; g.lineTo(x, y); if (flat) { g.lineTo(x + w * 0.18, y - h); g.lineTo(x + w * 0.8, y - h * 0.96); g.lineTo(x + w, y); } else g.quadraticCurveTo(x + w / 2, y - h, x + w, y); x += w * (flat ? 1.5 : 0.95); } g.lineTo(W, y0 + 2); g.fill(); };
  ridge(0.001, 0.036, '#c98d76', true); ridge(0, 0.022, '#b9694a', true); ridge(0, 0.008, '#dca863');
  g.fillStyle = fill(y0, H, '#e2b36b', '#e9bd76', '#d69a50'); g.fillRect(0, y0, W, H - y0);
  // dune crests: nearer ones are larger and further apart
  for (let d = 120; d > 7; d *= 0.84) {
    const y = y0 + 2.4 / d * ppr; if (y > H + 40) break; const s = ppr / d, off = rnd() * 9;
    g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, y + Math.sin(x / s / 5 + off) * s * 0.11 + Math.sin(x / s / 2.1 + off * 3) * s * 0.04);
    g.lineTo(W, y + s * 0.5); g.lineTo(0, y + s * 0.5); g.closePath(); g.fillStyle = fill(y - s * 0.1, y + s * 0.5, 'rgba(150,84,38,.34)', 'rgba(150,84,38,0)'); g.fill();
  }
  // rocks and cacti, far ones first
  const things = Array.from({ length: Math.round(26 * Math.max(1, W / ppr / 0.5)) }, () => ({ d: 14 + rnd() ** 1.5 * 110, x: rnd() * W, cactus: rnd() < 0.4, k: 0.6 + rnd() * 0.7 })).sort((a, b) => b.d - a.d);
  for (const { d, x, cactus, k } of things) {
    const s = ppr / d * k, y = y0 + 2.4 / d * ppr; g.fillStyle = 'rgba(110,58,28,.3)'; g.beginPath(); g.ellipse(x + s * 0.35, y, s * 0.6, s * 0.09, 0, 0, 7); g.fill();
    if (cactus) { g.strokeStyle = '#4c7a43'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = s * 0.17; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s); g.moveTo(x, y - s * 0.4); g.lineTo(x - s * 0.3, y - s * 0.4); g.lineTo(x - s * 0.3, y - s * 0.7); g.moveTo(x, y - s * 0.3); g.lineTo(x + s * 0.28, y - s * 0.3); g.lineTo(x + s * 0.28, y - s * 0.55); g.stroke(); }
    else { g.fillStyle = '#a7714b'; g.beginPath(); g.moveTo(x - s * 0.4, y); g.lineTo(x - s * 0.28, y - s * 0.24); g.lineTo(x + s * 0.05, y - s * 0.36); g.lineTo(x + s * 0.36, y - s * 0.16); g.lineTo(x + s * 0.44, y); g.fill(); g.fillStyle = '#cf9a6b'; g.beginPath(); g.moveTo(x - s * 0.28, y - s * 0.24); g.lineTo(x + s * 0.05, y - s * 0.36); g.lineTo(x, y - s * 0.14); g.fill(); }
  }
}

// The tank: three big round wheels, a bubble dome and a stubby trumpet of a gun. Exactly 4 hops long and 1.5 tall.
// x, y: the middle of its foot; s: pixels per hop; out: popped, with its flag up.
export function drawTank(g, x, y, s, dir = 1, roll = 0, out = false) {
  g.save(); g.translate(x, y); g.fillStyle = 'rgba(95,48,22,.35)'; g.beginPath(); g.ellipse(0, 0, s * 2.1, s * 0.13, 0, 0, 7); g.fill(); g.scale(s * dir, s);
  if (rover.naturalWidth) {
    if (out) g.filter = 'brightness(.4) grayscale(1)';
    g.drawImage(rover, -2.04, -1.77 + .012*Math.sin(roll*3), 4.08, 1.8);
    g.restore();
    return;
  }
  const body = out ? '#6b6f78' : '#178f8a', dark = out ? '#4b4e56' : '#0d5f63', lit = out ? '#8b9099' : '#35bdb2';
  g.fillStyle = dark; g.beginPath(); g.roundRect(-2, -0.78, 4, 0.34, 0.16); g.fill();   // the whole length, for measuring
  g.fillStyle = body; g.beginPath(); g.moveTo(-1.75, -0.5); g.quadraticCurveTo(-1.8, -0.98, -1.3, -0.98); g.lineTo(1.1, -0.98); g.quadraticCurveTo(1.75, -0.95, 1.85, -0.5); g.fill();
  g.fillStyle = '#ffb02e'; g.fillRect(-1.55, -0.86, 2.9, 0.1);
  for (const w of [-1.3, 0, 1.3]) { g.fillStyle = '#2b2d36'; g.beginPath(); g.arc(w, -0.43, 0.43, 0, 7); g.fill(); g.fillStyle = '#ffb02e'; g.beginPath(); g.arc(w, -0.43, 0.2, 0, 7); g.fill(); g.strokeStyle = '#2b2d36'; g.lineWidth = 0.06; g.beginPath(); for (const a of [0, 1.57]) { g.moveTo(w + Math.cos(roll + a) * 0.2, -0.43 + Math.sin(roll + a) * 0.2); g.lineTo(w - Math.cos(roll + a) * 0.2, -0.43 - Math.sin(roll + a) * 0.2); } g.stroke(); }
  g.save(); if (out) { g.translate(-0.1, -0.1); g.rotate(-0.16); }
  g.fillStyle = dark; g.beginPath(); g.moveTo(0.4, -1.2); g.lineTo(1.35, -1.24); g.lineTo(1.6, -1.36); g.lineTo(1.6, -0.98); g.lineTo(1.35, -1.08); g.lineTo(0.4, -1.04); g.fill();
  g.fillStyle = lit; g.beginPath(); g.arc(-0.1, -0.94, 0.56, Math.PI, 0); g.fill(); g.fillStyle = '#d8fbff'; g.beginPath(); g.ellipse(0.1, -1.18, 0.2, 0.12, 0.3, 0, 7); g.fill(); g.restore();
  if (out) { g.strokeStyle = '#5b4632'; g.lineWidth = 0.06; g.beginPath(); g.moveTo(-1, -0.95); g.lineTo(-1, -2.2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-1, -2.2); g.quadraticCurveTo(-0.6, -2.35, -0.2, -2.15); g.lineTo(-0.2, -1.7); g.quadraticCurveTo(-0.6, -1.9, -1, -1.75); g.fill(); }
  g.restore();
}

// The ring sight: four coloured rings round a star. Each ring fits round the tank at its own distance. lit: one ring to stress.
export function drawRings(g, x, y, ppr, lit = 0) {
  g.save(); g.translate(x, y); g.textAlign = 'center'; g.textBaseline = 'middle'; const small = ppr < 1500, f = small ? 11 : 14; g.font = `700 ${f}${FONT}`;
  for (const { hops, color } of RINGS) { const r = ringSize(hops) * ppr, on = lit === hops; g.beginPath(); g.arc(0, 0, r, 0, 7); g.strokeStyle = 'rgba(28,16,48,.85)'; g.lineWidth = on ? 6.5 : 4; g.stroke(); g.strokeStyle = color; g.lineWidth = on ? 3.5 : 1.8; g.stroke(); }
  const at = [-0.9, -2.24, 0.9, 2.24];
  RINGS.forEach(({ hops, color }, i) => { const r = ringSize(hops) * ppr + (i ? f * 0.45 : 0), a = at[i], tx = Math.cos(a) * r, ty = Math.sin(a) * r; g.fillStyle = 'rgba(28,16,48,.92)'; g.beginPath(); g.roundRect(tx - f * 0.85, ty - f * 0.65, f * 1.7, f * 1.3, f * 0.5); g.fill(); g.fillStyle = color; g.fillText(hops, tx, ty + 0.5); });
  const s = Math.max(6, ppr * 0.0045); g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? s * 0.34 : s; g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } g.closePath(); g.lineWidth = 3; g.strokeStyle = 'rgba(28,16,48,.9)'; g.stroke(); g.fillStyle = '#ffe14d'; g.fill();
  g.restore();
}
// The launcher's toy-like frame round the glass, with a lamp for each rocket left.
export function drawFrame(g, x, y, R, left, total, color, bottom) {
  g.save(); g.translate(x, y); const q = g.createLinearGradient(-R, 0, R, 0); [[0, '#4a2c84'], [0.5, '#8b5fd6'], [1, '#3d2470']].forEach(([o, c]) => q.addColorStop(o, c));
  g.fillStyle = q; g.beginPath(); g.moveTo(-R * 0.3, R * 1.05); g.lineTo(R * 0.3, R * 1.05); g.lineTo(R * 0.46, bottom - y + 4); g.lineTo(-R * 0.46, bottom - y + 4); g.fill();
  g.fillStyle = color; g.fillRect(-R * 0.34, R * 1.28, R * 0.68, R * 0.07);
  g.lineWidth = R * 0.12; g.strokeStyle = q; g.beginPath(); g.arc(0, 0, R * 1.06, 0, 7); g.stroke(); g.lineWidth = R * 0.025; g.strokeStyle = '#ffb02e'; g.beginPath(); g.arc(0, 0, R * 1.0, 0, 7); g.stroke();
  for (let i = 0; i < total; i++) { const a = -Math.PI / 2 + (i - (total - 1) / 2) * 0.17; g.beginPath(); g.arc(Math.cos(a) * R * 1.065, Math.sin(a) * R * 1.065, R * 0.038, 0, 7); g.fillStyle = i < left ? '#ffe14d' : '#2a1850'; g.fill(); }
  g.restore();
}
// A small picture for the guide: the tank seen in the sight. ring: the tank is led on that ring, driving towards the star.
export function drawLesson(c, dpr, range, ring = 0) {
  const r = c.getBoundingClientRect(), W = r.width, H = r.height, g = (c.width = W * dpr, c.height = H * dpr, c.getContext('2d')), R = Math.min(W, H) / 2 - 3, ppr = R / (ring ? 0.16 : Math.min(0.11, ringSize(range) * 1.7)), s = ppr / range; g.scale(dpr, dpr);
  g.beginPath(); g.arc(W / 2, H / 2, R, 0, 7); g.save(); g.clip(); const sky = H / 2 - TANK.tall / 2 * s - (2.4 - 1.5) * s; g.fillStyle = '#e6bb76'; g.fillRect(0, 0, W, H); g.fillStyle = '#b5dbe3'; g.fillRect(0, 0, W, sky); g.fillStyle = '#c47d58'; g.fillRect(0, sky - 4, W, 4);
  const x = W / 2 - (ring ? ringSize(ring) * ppr : 0), y = H / 2 + TANK.tall / 2 * s; drawTank(g, x, y, s); drawRings(g, W / 2, H / 2, ppr, ring || range);
  if (ring) { g.strokeStyle = '#3a1d6b'; g.lineWidth = 3; g.lineCap = 'round'; const ay = y + 16, n = Math.min(26, R * 0.35); g.beginPath(); g.moveTo(x - n, ay); g.lineTo(x + n, ay); g.lineTo(x + n - 6, ay - 5); g.moveTo(x + n, ay); g.lineTo(x + n - 6, ay + 5); g.stroke(); }
  g.restore(); g.lineWidth = 4; g.strokeStyle = '#6a44b0'; g.beginPath(); g.arc(W / 2, H / 2, R, 0, 7); g.stroke();
}
