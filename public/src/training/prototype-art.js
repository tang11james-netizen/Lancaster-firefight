// Prototype Range: pictures. Targets, gadgets, their sights, shots, bursts and weather, all drawn in code and all made up.
import { RADIUS, NEAR, FAR, PIP, CURL, PETAL, WEAPONS, WEATHER, windAngle } from './prototype.js';
export const ZOOM = 1.7, GLASS = 0.14;   // the sight enlarges this much; its radius on the screen, radians

const TAU = Math.PI * 2;
const disc = (g, x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); g.fill(); };
const ring = (g, x, y, r, color, width) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); g.stroke(); };
// A line that shows up on grass, sand and sky alike: dark underneath, bright on top.
function twice(g, color, width, path) { g.lineCap = g.lineJoin = 'round'; for (const [c, w] of [['#0b1c22d0', width + 3], [color, width]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); path(); g.stroke(); } }
function star(g, x, y, r, color) { g.fillStyle = color; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fill(); }

// x, y: its middle; s: pixels to a stride; floor: where the ground is under it, on the screen.
export function drawTarget(g, kind, x, y, s, floor, flying, t) {
  const r = RADIUS * s, gold = kind === 'gold';
  if (flying) {
    const top = y - r * 2.5; g.strokeStyle = '#4a3a30'; g.lineWidth = Math.max(1, s * 0.05); g.beginPath(); g.moveTo(x - r * 0.5, y - r * 0.8); g.lineTo(x - r * 0.35, top + r * 0.9); g.moveTo(x + r * 0.5, y - r * 0.8); g.lineTo(x + r * 0.35, top + r * 0.9); g.stroke();
    g.save(); g.beginPath(); g.ellipse(x, top, r * 1.05, r * 1.2, 0, 0, TAU); g.clip(); g.fillStyle = gold ? '#ffcf33' : '#f26a4b'; g.fillRect(x - r * 2, top - r * 2, r * 4, r * 4);
    g.fillStyle = '#fff4dc'; for (const i of [-1, 1]) { g.beginPath(); g.ellipse(x + i * r * 0.55, top, r * 0.24, r * 1.25, 0, 0, TAU); g.fill(); } g.fillStyle = '#ffffff40'; g.beginPath(); g.ellipse(x - r * 0.35, top - r * 0.4, r * 0.3, r * 0.5, 0.4, 0, TAU); g.fill(); g.restore();
  } else {
    g.fillStyle = '#00000038'; g.beginPath(); g.ellipse(x, floor, r * 1.1, r * 0.16, 0, 0, TAU); g.fill();
    g.fillStyle = '#7a5436'; g.fillRect(x - s * 0.09, y, s * 0.18, floor - y);
    if (kind !== 'board') { g.fillStyle = '#3c4a50'; g.fillRect(x - r * 0.8, floor - s * 0.16, r * 1.6, s * 0.12); for (const i of [-0.55, 0.55]) disc(g, x + i * r, floor - s * 0.04, s * 0.11, '#1f2a2e'); }
  }
  disc(g, x, y, r, '#3b2b25'); disc(g, x, y, r * 0.93, gold ? '#ffcf33' : '#fff4dc'); disc(g, x, y, r * 0.72, gold ? '#fff1b0' : '#178f8a'); disc(g, x, y, r * 0.4, gold ? '#e28a00' : '#ffb02e');
  if (gold) star(g, x, y, r * 0.3 * (1 + 0.12 * Math.sin(t * 6)), '#fff8dc');
}
export function drawRail(g, x1, y1, x2, y2, s) { g.strokeStyle = '#3c4a50'; g.lineWidth = Math.max(1, s * 0.07); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }

// --- The sights. k: pixels to a radian inside the glass; round: what the weapon needs to show ({ wind, side, reach, charging }). ---
const MARKS = {
  // Three wedges pointing at the middle, and three dots each way for the wind.
  pulsar(g, k, R, round, color) {
    for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + Math.PI / 2, c = Math.cos(a), s = Math.sin(a), far = R * 0.36, near = R * 0.09, w = R * 0.075; twice(g, color, 2.5, () => { g.moveTo(c * near, s * near); g.lineTo(c * far - s * w, s * far + c * w); g.lineTo(c * far + s * w, s * far - c * w); g.closePath(); }); }
    for (const side of [-1, 1]) for (const n of [1, 2, 3]) { const x = side * n * PIP * k; disc(g, x, 0, 4.5, '#0b1c22d0'); disc(g, x, 0, 3, '#fff'); }
  },
  // Two swoops from below. The bright one shows where the next disc lands.
  curler(g, k, R, round, color) {
    for (const side of [-round.side, round.side]) {
      const x = side * CURL * k, on = side === round.side; g.globalAlpha = on ? 1 : 0.35;
      twice(g, on ? color : '#dfe8ea', on ? 3 : 2, () => { g.moveTo(0, R * 0.7); g.bezierCurveTo(-side * R * 0.34, R * 0.3, x * 0.5, R * 0.1, x - side * 12, 3); });
      disc(g, x, 0, on ? 8 : 5, '#0b1c22d0'); disc(g, x, 0, on ? 5.5 : 3, on ? color : '#dfe8ea'); if (on) ring(g, x, 0, 14, color, 2);
    }
    g.globalAlpha = 1;
  },
  // Six petals with three beads each. The lit bead is where the wind will carry the bubble.
  floater(g, k, R, { wind }, color) {
    const long = PETAL * 3.7 * k;
    for (let i = 0; i < 6; i++) { const on = wind.force && i === wind.way, a = -i * Math.PI / 3; g.save(); g.rotate(a); g.globalAlpha = on ? 1 : 0.75; twice(g, on ? color : '#eef', on ? 2.5 : 1.5, () => { g.moveTo(4, 0); g.quadraticCurveTo(long * 0.55, -long * 0.34, long, 0); g.quadraticCurveTo(long * 0.55, long * 0.34, 4, 0); }); for (const n of [1, 2, 3]) { disc(g, n * PETAL * k, 0, 3.5, '#0b1c22d0'); disc(g, n * PETAL * k, 0, 2, '#fff'); } g.restore(); }
    const a = windAngle(wind), x = Math.cos(a) * wind.force * PETAL * k, y = -Math.sin(a) * wind.force * PETAL * k;
    disc(g, x, y, 8, '#0b1c22d0'); disc(g, x, y, 5.5, '#ffe45c'); ring(g, x, y, 12, '#ffe45c', 2);
  },
  // A spark, and a ring as big as a target at the distance the charge has reached.
  jar(g, k, R, { reach, charging }, color) {
    const r = RADIUS / (charging ? reach : NEAR) * k; twice(g, color, 2.5, () => { g.moveTo(3, -9); g.lineTo(-3, 1); g.lineTo(3, -1); g.lineTo(-3, 9); });
    g.setLineDash(charging ? [] : [5, 8]); twice(g, charging ? color : '#eef', charging ? 3 : 1.5, () => g.arc(0, 0, r, 0, TAU)); g.setLineDash([]);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + r / 40, c = Math.cos(a), s = Math.sin(a); twice(g, color, 2, () => { g.moveTo(c * (r + 6), s * (r + 6)); g.lineTo(c * (r + 14) - s * 6, s * (r + 14) + c * 6); }); }
    if (charging) { const p = (reach - NEAR) / (FAR - NEAR); g.strokeStyle = '#0b1c22c0'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, R * 0.88, Math.PI * 0.75, Math.PI * 2.25); g.stroke(); g.strokeStyle = color; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, R * 0.88, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * p)); g.stroke(); }
  },
};
// The glass: the scene again, larger, with the weapon's own marks over it. Each gadget has its own frame.
export function drawSight(g, key, x, y, R, ppr, scene, round) {
  const color = WEAPONS[key].color, k = ppr * ZOOM;
  g.save(); g.translate(x, y); g.beginPath(); frame(g, key, R); g.clip();
  if (scene) { g.save(); g.scale(ZOOM, ZOOM); g.translate(-x, -y); scene(); g.restore(); }
  const rim = g.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.1); rim.addColorStop(0, '#0b1c2200'); rim.addColorStop(1, '#0b1c2299'); g.fillStyle = rim; g.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);
  MARKS[key](g, k, R, round, color); g.restore();
  g.save(); g.translate(x, y); for (const [c, w] of [['#0b1c22', R * 0.07], [color, R * 0.022]]) { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); frame(g, key, R); g.stroke(); } g.restore();
}
function frame(g, key, R) {
  if (key === 'pulsar') { for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + Math.PI / 6; g.lineTo(Math.cos(a) * R * 1.06, Math.sin(a) * R * 1.06); } g.closePath(); }
  else if (key === 'curler') g.ellipse(0, 0, R * 1.08, R * 0.86, 0, 0, TAU);
  else if (key === 'floater') { for (let i = 0; i <= 72; i++) { const a = i * TAU / 72, r = R * (0.97 + 0.05 * Math.cos(a * 6)); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
  else g.arc(0, 0, R * 0.98, 0, TAU);
}

// --- The gadgets, pointing up, about 200 tall, with the muzzle at 0,0. ---
const GADGETS = {
  pulsar(g, t, lit) {
    g.fillStyle = '#c98a3c'; g.beginPath(); g.moveTo(-26, 70); g.lineTo(26, 70); g.lineTo(40, 220); g.lineTo(-40, 220); g.fill(); g.fillStyle = '#e7b467'; g.fillRect(-18, 74, 8, 140);
    for (const s of [-1, 1]) { g.strokeStyle = '#1f6e73'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(s * 6, 72); g.quadraticCurveTo(s * 30, 40, s * 13, 2); g.stroke(); disc(g, s * 13, 2, 7, '#ffcf6b'); }
    for (let i = 0; i < 3; i++) { g.strokeStyle = lit ? '#fff' : ['#4fe3d2', '#35b9b4', '#268e92'][(i + Math.floor(t * 4)) % 3]; g.lineWidth = 9; g.beginPath(); g.ellipse(0, 92 + i * 32, 31 + i * 4, 9, 0, 0, TAU); g.stroke(); }
  },
  curler(g, t, lit) {
    g.fillStyle = '#5b3b8c'; g.beginPath(); g.roundRect(-20, 60, 40, 170, 12); g.fill(); g.fillStyle = '#7d57b8'; g.fillRect(-12, 66, 8, 150);
    g.lineCap = 'round'; g.strokeStyle = '#ffb02e'; g.lineWidth = 15; g.beginPath(); g.arc(0, 30, 36, Math.PI * 0.95, Math.PI * 2.05, true); g.stroke(); g.save(); g.translate(0, 22); g.rotate(t * 5); disc(g, 0, 0, 24, lit ? '#fff' : '#ff7ab8'); for (let i = 0; i < 4; i++) { g.rotate(TAU / 4); g.fillStyle = '#fff4dc'; g.fillRect(8, -3, 13, 6); } disc(g, 0, 0, 7, '#5b3b8c'); g.restore();
  },
  floater(g, t, lit) {
    g.fillStyle = '#3f6f5c'; g.beginPath(); g.roundRect(-15, 80, 30, 150, 10); g.fill(); g.fillStyle = '#d9a441'; g.beginPath(); g.moveTo(-12, 100); g.quadraticCurveTo(-16, 40, -46, 8); g.lineTo(46, 8); g.quadraticCurveTo(16, 40, 12, 100); g.fill(); g.fillStyle = '#f4cf7c'; g.beginPath(); g.ellipse(0, 8, 46, 11, 0, 0, TAU); g.fill(); g.fillStyle = '#5b4020'; g.beginPath(); g.ellipse(0, 8, 37, 7, 0, 0, TAU); g.fill();
    for (let i = 0; i < 3; i++) { const q = (t * 0.5 + i / 3) % 1; bubble(g, Math.sin(i * 9) * 20, 6 - q * 30, 5 + q * 7, 1 - q); } g.fillStyle = lit ? '#fff' : '#b9a2ff'; g.beginPath(); g.roundRect(-24, 128, 48, 46, 16); g.fill();
  },
  jar(g, t, lit) {
    g.fillStyle = '#6b4a2f'; g.beginPath(); g.roundRect(-24, 150, 48, 90, 10); g.fill(); g.fillStyle = '#bfe7ef66'; g.beginPath(); g.roundRect(-40, 44, 80, 112, 20); g.fill(); g.strokeStyle = '#e3f8fb'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#b9772f'; g.beginPath(); g.roundRect(-28, 32, 56, 18, 6); g.fill(); g.strokeStyle = '#b9772f'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 34); g.lineTo(0, 6); g.stroke(); disc(g, 0, 4, 9, lit ? '#fff' : '#ffd84a');
    for (let i = 0; i < (lit ? 4 : 2); i++) zigzag(g, -24 + (i * 17) % 48, 60, 22 - (i * 23) % 44, 146, '#ffd84a', 3, t * 9 + i * 7);
  },
};
export function drawGadget(g, key, x, y, size, turn, t, lit) { g.save(); g.translate(x, y); g.rotate(turn); g.scale(size / 200, size / 200); GADGETS[key](g, t, lit); g.restore(); }

// --- Shots and bursts ---
function bubble(g, x, y, r, alpha = 1) { g.save(); g.globalAlpha *= alpha; disc(g, x, y, r, '#cdbcff55'); ring(g, x, y, r, '#f0eaff', Math.max(1, r * 0.12)); g.fillStyle = '#ffffffc0'; g.beginPath(); g.ellipse(x - r * 0.35, y - r * 0.4, r * 0.22, r * 0.12, -0.7, 0, TAU); g.fill(); g.restore(); }
function zigzag(g, x1, y1, x2, y2, color, width, seed) { const n = 9, dx = x2 - x1, dy = y2 - y1, wob = Math.hypot(dx, dy) * 0.06, pts = Array.from({ length: n + 1 }, (_, i) => { const w = i && i < n ? Math.sin(i * 12.9 + Math.floor(seed) * 4.1) * wob : 0; return [x1 + dx * i / n - dy / (wob * 16 || 1) * w, y1 + dy * i / n + dx / (wob * 16 || 1) * w]; }); for (const [c, w] of [[color + '55', width * 3.5], [color, width], ['#fff', width * 0.4]]) { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); pts.forEach(p => g.lineTo(...p)); g.stroke(); } }
// trail: the last few places on the screen, newest first, each [x, y, size].
export function drawShot(g, key, trail, t) {
  const [x, y, s] = trail[0], color = WEAPONS[key].color;
  if (key !== 'floater') { g.save(); g.lineCap = 'round'; for (let i = trail.length - 1; i > 0; i--) { g.globalAlpha = 0.5 * (1 - i / trail.length); g.strokeStyle = color; g.lineWidth = trail[i][2] * 0.9; g.beginPath(); g.moveTo(trail[i][0], trail[i][1]); g.lineTo(trail[i - 1][0], trail[i - 1][1]); g.stroke(); } g.restore(); }
  if (key === 'pulsar') { disc(g, x, y, s, color + '66'); disc(g, x, y, s * 0.55, '#fff'); }
  else if (key === 'curler') { g.save(); g.translate(x, y); g.rotate(t * 22); g.scale(1, 0.8); disc(g, 0, 0, s, color); g.fillStyle = '#fff4dc'; g.fillRect(-s * 0.8, -s * 0.16, s * 1.6, s * 0.32); g.restore(); }
  else bubble(g, x, y + Math.sin(t * 9) * s * 0.1, s * 1.3);
}
export const drawBolt = (g, x1, y1, x2, y2, age) => { g.save(); g.globalAlpha = Math.max(0, 1 - age / 0.28); zigzag(g, x1, y1, x2, y2, '#ffd84a', 5, age * 40); g.restore(); };
const PAINT = ['#4fe3d2', '#ff7ab8', '#ffd84a', '#f26a4b', '#b9a2ff', '#fff4dc'];
export function drawBurst(g, x, y, s, age, big) {   // a target goes up in confetti
  if (age > 1) return; g.save(); g.globalAlpha = Math.min(1, 2 - age * 2); const out = 1 - Math.exp(-5 * age);
  if (age < 0.25) ring(g, x, y, s * (0.8 + age * 9), '#ffffff', s * 0.25 * (1 - age * 4) + 0.5);
  for (let i = 0; i < (big ? 34 : 22); i++) { const a = i * 2.4, d = s * (1 + i % 5 * 0.55) * out * 1.5, w = Math.max(2, s * 0.2); g.fillStyle = PAINT[i % PAINT.length]; g.save(); g.translate(x + Math.cos(a) * d, y + Math.sin(a) * d + s * 3 * age * age); g.rotate(a + age * 9); g.fillRect(-w / 2, -w / 4, w, w / 2); g.restore(); }
  g.restore();
}
export function drawPuff(g, x, y, r, age, color) { if (age > 0.5) return; g.save(); g.globalAlpha = 1 - age * 2; ring(g, x, y, r * (0.5 + age * 2), color, 2); g.restore(); }

// --- Weather over the scene: haze first (behind the targets), then what falls or blows (in front of them). ---
export function drawHaze(g, W, H, horizon, weather, place) {
  if (!WEATHER[weather].haze) return; const c = place === 'desert' ? '214,160,98' : '205,213,214', a = weather === 'fog' ? 0.9 : 0.72, q = g.createLinearGradient(0, 0, 0, H), h = horizon / H;
  q.addColorStop(0, `rgba(${c},${a * 0.9})`); q.addColorStop(h, `rgba(${c},${a})`); q.addColorStop(Math.min(1, h + 0.16), `rgba(${c},${a * 0.5})`); q.addColorStop(1, `rgba(${c},${a * 0.12})`); g.fillStyle = q; g.fillRect(0, 0, W, H);
}
export function drawBlowing(g, W, H, t, weather, wind, place) {
  if (weather === 'clear' || weather === 'fog' || !wind.force) return; const a = windAngle(wind), vx = Math.cos(a) * (120 + wind.force * 190), vy = -Math.sin(a) * (40 + wind.force * 60), storm = weather === 'storm', n = storm ? 90 : 16, wrap = (v, m) => ((v % m) + m) % m;
  g.save(); g.lineCap = 'round';
  for (let i = 0; i < n; i++) { const k = 0.6 + (i * 37 % 10) / 12, x = wrap(i * 173.3 + vx * k * t, W + 80) - 40, y = wrap(i * 97.7 + vy * k * t + Math.sin(t * 2 + i) * 8, H + 40) - 20; if (storm) { g.strokeStyle = place === 'desert' ? '#f3d3a080' : '#dfeaf080'; g.lineWidth = 1 + k; g.beginPath(); g.moveTo(x, y); g.lineTo(x - vx * 0.045, y - vy * 0.045); g.stroke(); } else { g.fillStyle = place === 'desert' ? '#8a6238a0' : '#8fa04ec0'; g.beginPath(); g.ellipse(x, y, 5 * k, 2.2 * k, t * 3 + i, 0, TAU); g.fill(); } }
  g.restore();
}
