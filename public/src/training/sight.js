// Pictures for the range training: the Figure 11 style target, the sight's housing and its reticle. All drawn here in code.
import { CHEVRONS } from './ballistics.js';
import { TARGET, DROP, BARS, FINDER, wide, shape, reading } from './range.js';
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const CHEVRON = 1.28;   // height of the chevron, thousandths of a radian

// A charging soldier on a cut-out board, with the 7-8-9-10 scoring boxes. 300 px wide.
export function drawTarget() {
  const W = 300, H = Math.round(W * TARGET.h / TARGET.w), c = canvasOf(W, H), g = c.getContext('2d');
  const shape = pts => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); };
  const blob = pts => { g.beginPath(); const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; g.moveTo(...m(pts.at(-1), pts[0])); pts.forEach((p, i) => g.quadraticCurveTo(...p, ...m(p, pts[(i + 1) % pts.length]))); g.closePath(); };
  const ink = '#15171a', paper = '#eeece2';
  // board
  const board = new Path2D(); board.moveTo(2, 136); board.quadraticCurveTo(10, 116, 40, 112); board.lineTo(74, 106); board.quadraticCurveTo(86, 96, 86, 70); board.bezierCurveTo(90, -18, 232, -18, 236, 70); board.quadraticCurveTo(234, 112, 240, 128); board.lineTo(284, 148); board.quadraticCurveTo(298, 154, 298, 168); board.lineTo(298, H - 56); board.lineTo(246, H - 2); board.lineTo(54, H - 2); board.lineTo(2, H - 58); board.closePath();
  g.fillStyle = paper; g.fill(board); g.save(); g.clip(board);
  // body, legs
  g.fillStyle = ink;
  blob([[-20, 130], [60, 92], [150, 84], [250, 110], [330, 150], [310, 330], [290, 480], [232, 560], [262, H + 20], [170, H + 30], [168, 560], [150, 500], [140, 600], [88, 660], [40, 610], [22, 500], [0, 430]]); g.fill();
  blob([[84, 84], [84, -6], [160, -22], [240, -4], [238, 90], [216, 190], [160, 220], [104, 186]]); g.fill();
  // face under the helmet rim
  g.fillStyle = paper;
  g.beginPath(); g.moveTo(90, 102); g.quadraticCurveTo(160, 76, 232, 116); g.quadraticCurveTo(160, 90, 90, 102); g.fill();
  blob([[104, 124], [132, 116], [142, 130], [128, 144], [124, 162], [108, 148]]); g.fill(); blob([[162, 128], [192, 126], [196, 142], [180, 150], [178, 168], [166, 146]]); g.fill();
  blob([[146, 118], [156, 116], [160, 140], [152, 148], [140, 140]]); g.fill(); blob([[130, 160], [150, 154], [168, 164], [166, 196], [148, 206], [132, 198]]); g.fill();
  g.fillStyle = ink; blob([[136, 168], [150, 162], [162, 170], [158, 186], [146, 190], [136, 184]]); g.fill();
  // rifle across the chest, both hands
  g.fillStyle = paper; shape([[196, 250], [304, 186], [304, 197], [202, 262]]); g.fill();
  shape([[38, 336], [84, 306], [88, 314], [42, 346]]); g.fill(); shape([[132, 282], [190, 248], [194, 256], [138, 290]]); g.fill();
  blob([[84, 290], [110, 268], [140, 268], [158, 300], [170, 366], [150, 386], [136, 350], [106, 326], [88, 330]]); g.fill();
  blob([[4, 350], [34, 364], [74, 392], [70, 412], [28, 416], [0, 396]]); g.fill();
  g.strokeStyle = ink; g.lineWidth = 3; for (const k of [0, 1, 2]) { g.beginPath(); g.moveTo(98 + k * 13, 276 - k * 2); g.lineTo(102 + k * 13, 308 - k * 2); g.stroke(); }
  // folds in the uniform
  g.fillStyle = paper;
  for (const q of [[[12, 160], [34, 142], [56, 156], [34, 150]], [[36, 190], [44, 176], [42, 220], [34, 214]], [[0, 250], [26, 244], [36, 256], [14, 262]], [[240, 180], [256, 196], [250, 222], [240, 226]], [[222, 320], [270, 250], [296, 226], [286, 276], [250, 312]], [[180, 366], [214, 372], [240, 396], [206, 400], [184, 404]], [[246, 346], [286, 340], [262, 352]], [[160, 560], [188, 500], [250, 470], [222, 500], [258, 512], [214, 530], [232, 568], [196, 546], [158, 580]], [[146, 480], [151, 478], [146, 600], [140, 596]], [[262, 600], [300, 480], [302, 640]], [[-4, 470], [14, 520], [20, 590], [-4, 620]]]) { blob(q); g.fill(); }
  g.restore();
  g.strokeStyle = ink; g.lineWidth = 3; g.stroke(board);
  g.strokeStyle = '#f6f4ec'; g.lineWidth = 2.4;
  for (const [x, y, w, h] of [[54, 225, 192, 253], [89, 276, 123, 152], [120, 327, 57, 53]]) g.strokeRect(x, y, w, h);
  g.fillStyle = '#f6f4ec'; g.font = 'bold 13px system-ui,sans-serif'; for (const [t, x, y] of [[7, 30, 530], [8, 70, 456], [9, 105, 410], [8, 222, 262], [9, 186, 306]]) g.fillText(t, x, y);
  c.outline = board; return c;
}

// The sight's body seen from behind, out of focus because it is close to the eye: drawn small, then enlarged.
// 400 x 440 units, the lens 100 units in radius at (200, 220).
export const BODY = { w: 400, h: 680, cx: 200, cy: 220, r: 100 };
const begin = () => {
  const S = 0.62, c = canvasOf(BODY.w * S, BODY.h * S), g = c.getContext('2d'); g.scale(S, S);
  const G = (x0, y0, x1, y1, ...st) => { const q = g.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, k]) => q.addColorStop(o, k)); return q; };
  return { c, g, G, box: (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); } };
};
export const drawBody = scope => scope === 'pso' ? psoBody() : acogBody();

// The AK's receiver cover with its rear sight block, and the PSO-1: a round tube with a rubber eyecup, range drum on top,
// sideways drum on the right, lamp housing on the left, on a side rail.
function psoBody() {
  const { c, g, G, box } = begin(), { cx, cy, r } = BODY;
  // rifle
  g.fillStyle = G(112, 0, 288, 0, [0, '#101113'], [0.3, '#3c3e42'], [0.55, '#2a2c2f'], [1, '#0d0e10']); g.beginPath(); g.moveTo(112, 690); g.lineTo(112, 520); g.bezierCurveTo(112, 436, 288, 436, 288, 520); g.lineTo(288, 690); g.fill();
  g.strokeStyle = '#08090a'; g.lineWidth = 5; for (const y of [540, 580, 620]) { g.beginPath(); g.moveTo(118, y); g.quadraticCurveTo(200, y - 34, 282, y); g.stroke(); }
  g.fillStyle = G(280, 0, 330, 0, [0, '#44474c'], [1, '#17181a']); box(282, 560, 46, 17, 8); g.fill();   // bolt handle
  g.fillStyle = G(70, 0, 126, 0, [0, '#1a1b1d'], [0.5, '#33363a'], [1, '#141517']); g.beginPath(); g.moveTo(112, 350); g.lineTo(160, 360); g.lineTo(126, 690); g.lineTo(72, 690); g.lineTo(78, 470); g.fill();   // side rail
  // drums and lamp housing
  g.fillStyle = G(132, 0, 268, 0, [0, '#0e0f11'], [0.3, '#44474c'], [0.6, '#2c2e32'], [1, '#0c0d0e']); box(142, 6, 116, 92, 10); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3; for (let x = 150; x < 256; x += 9) { g.beginPath(); g.moveTo(x, 10); g.lineTo(x, 42); g.stroke(); }
  g.fillStyle = '#c9c7ba'; g.font = 'bold 17px system-ui,sans-serif'; g.textAlign = 'center'; for (const [t, x] of [[3, 162], [4, 188], [5, 214], [6, 240]]) { g.fillText(t, x, 74); g.fillRect(x - 1, 78, 2, 10); }
  g.fillStyle = G(0, 160, 0, 282, [0, '#33363a'], [0.4, '#4a4d52'], [1, '#0e0f11']); box(326, 168, 66, 104, 10); g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; for (let y = 176; y < 268; y += 9) { g.beginPath(); g.moveTo(362, y); g.lineTo(390, y); g.stroke(); }
  g.fillStyle = G(0, 250, 0, 350, [0, '#36393d'], [1, '#101113']); box(18, 262, 76, 66, 16); g.fill();
  // eyecup
  const q = g.createRadialGradient(cx - 18, cy - 30, r * 0.95, cx, cy, r * 1.52); q.addColorStop(0, '#040405'); q.addColorStop(0.4, '#121314'); q.addColorStop(0.75, '#303235'); q.addColorStop(1, '#131415');
  g.fillStyle = q; g.beginPath(); g.arc(cx, cy, r * 1.5, 0, 7); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4; for (const k of [1.2, 1.3, 1.4]) { g.beginPath(); g.arc(cx, cy, r * k, 0, 7); g.stroke(); }
  g.strokeStyle = 'rgba(170,175,180,.25)'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, r * 1.46, 3.6, 4.9); g.stroke();
  g.fillStyle = '#030304'; g.beginPath(); g.arc(cx, cy, r * 1.08, 0, 7); g.fill();
  return c;
}

// The M4's receiver and charging handle under the ACOG.
function acogBody() {
  const { c, g, G, box } = begin();
  g.fillStyle = G(128, 0, 272, 0, [0, '#0f1011'], [0.3, '#3a3c3f'], [0.6, '#27292b'], [1, '#0c0d0e']); g.beginPath(); g.moveTo(138, 690); g.lineTo(138, 500); g.quadraticCurveTo(140, 462, 168, 460); g.lineTo(232, 460); g.quadraticCurveTo(260, 462, 262, 500); g.lineTo(262, 690); g.fill();
  g.fillStyle = G(0, 496, 0, 536, [0, '#4b4e52'], [0.5, '#2c2e31'], [1, '#111213']); g.beginPath(); g.moveTo(104, 504); g.lineTo(296, 504); g.lineTo(290, 530); g.lineTo(228, 536); g.lineTo(172, 536); g.lineTo(110, 530); g.fill();   // charging handle
  g.fillStyle = '#0b0c0d'; box(170, 548, 60, 150, 26); g.fill(); g.fillStyle = G(160, 0, 240, 0, [0, '#151617'], [0.4, '#3d4043'], [1, '#101112']); g.beginPath(); g.arc(200, 628, 44, 0, 7); g.fill();   // buffer tube
  g.fillStyle = '#1b1c1e'; for (let y = 420; y < 462; y += 14) { box(150, y, 100, 9, 2); g.fill(); }   // rail
  // mount and rail, light-gathering tube, side caps
  g.fillStyle = G(0, 390, 0, 470, [0, '#171813'], [0.5, '#2b2c25'], [1, '#0d0e0b']); box(118, 384, 164, 90, 8); g.fill();
  g.fillStyle = '#3a3b33'; box(84, 440, 34, 40, 10); g.fill(); g.fillStyle = '#222319'; box(108, 436, 190, 14, 5); g.fill();
  g.fillStyle = G(140, 0, 262, 0, [0, '#1b1c16'], [0.25, '#4a4a3c'], [0.6, '#32332a'], [1, '#14150f']); box(140, 12, 122, 74, 24); g.fill();
  g.fillStyle = G(6, 0, 70, 0, [0, '#121310'], [0.5, '#35362e'], [1, '#191a15']); g.beginPath(); g.moveTo(66, 96); g.quadraticCurveTo(10, 160, 10, 222); g.quadraticCurveTo(12, 280, 66, 346); g.fill();
  g.fillStyle = G(330, 0, 396, 0, [0, '#1d1e18'], [0.55, '#303128'], [1, '#0e0f0c']); g.beginPath(); g.moveTo(334, 100); g.lineTo(374, 160); g.quadraticCurveTo(392, 166, 391, 190); g.lineTo(389, 292); g.quadraticCurveTo(388, 306, 366, 306); g.lineTo(334, 346); g.fill();
  // main block
  g.fillStyle = G(50, 60, 350, 400, [0, '#3b3c32'], [0.35, '#26271f'], [0.7, '#191a14'], [1, '#2a2b22']); g.beginPath();
  g.moveTo(74, 58); g.lineTo(326, 58); g.quadraticCurveTo(352, 60, 352, 92); g.lineTo(336, 124); g.lineTo(336, 318); g.lineTo(352, 352); g.quadraticCurveTo(352, 388, 318, 390); g.lineTo(82, 390); g.quadraticCurveTo(48, 388, 48, 352); g.lineTo(64, 318); g.lineTo(64, 124); g.lineTo(48, 92); g.quadraticCurveTo(48, 60, 74, 58); g.fill();
  g.strokeStyle = 'rgba(150,150,125,.28)'; g.lineWidth = 3; g.beginPath(); g.moveTo(76, 62); g.lineTo(324, 62); g.stroke();
  for (const [x, y] of [[74, 86], [326, 86], [74, 362], [326, 362]]) {
    g.fillStyle = '#7d7b6c'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); g.fillStyle = G(x - 14, y - 14, x + 14, y + 14, [0, '#1a1b16'], [1, '#55554a']); g.beginPath(); g.arc(x, y, 14.5, 0, 7); g.fill();
    g.fillStyle = '#0a0b08'; g.beginPath(); for (let k = 0; k < 6; k++) g.lineTo(x + 9 * Math.cos(k * Math.PI / 3 + 0.3), y + 9 * Math.sin(k * Math.PI / 3 + 0.3)); g.fill();
  }
  // eyepiece
  const { cx, cy, r } = BODY, q = g.createRadialGradient(cx - 16, cy - 26, r * 0.9, cx, cy, r * 1.55);
  q.addColorStop(0, '#050604'); q.addColorStop(0.45, '#15160f'); q.addColorStop(0.78, '#34352a'); q.addColorStop(1, '#1a1b14');
  g.fillStyle = q; g.beginPath(); g.arc(cx, cy, r * 1.52, 0, 7); g.fill();
  g.strokeStyle = 'rgba(165,165,140,.22)'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, r * 1.45, 0.35, 1.25); g.stroke(); g.beginPath(); g.arc(cx, cy, r * 1.45, 3.5, 4.5); g.stroke();
  g.fillStyle = '#040503'; g.beginPath(); g.arc(cx, cy, r * 1.1, 0, 7); g.fill();
  return c;
}

// The reticle with its chevron tip at 0,0. mil = pixels per thousandth of a radian. lit = range whose mark to pick out, chevron = the PSO-1 chevron to pick out.
export const drawReticle = (g, mil, lit = 0, scope = 'acog', chevron = -1) => scope === 'pso' ? psoReticle(g, mil, lit, chevron) : acogReticle(g, mil, lit);
function acogReticle(g, mil, lit) {
  const line = Math.max(1, mil * 0.13), half = wide(300) * 500 * mil, tall = CHEVRON * mil;
  g.save(); g.strokeStyle = g.fillStyle = '#0b0c0a'; g.lineWidth = line; g.lineCap = 'butt';
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(s * 8 * mil, 0); g.lineTo(s * 24 * mil, 0); for (let k = 8; k <= 24; k += 4) { g.moveTo(s * k * mil, -1.1 * mil); g.lineTo(s * k * mil, 1.1 * mil); } g.stroke();
  }
  g.beginPath(); g.moveTo(0, tall * 1.12); g.lineTo(0, DROP[800] * mil); g.stroke();
  const px = Math.max(9, 0.95 * mil); g.font = `600 ${px}px system-ui,sans-serif`; g.textBaseline = 'middle';
  for (const b of BARS) {
    const y = DROP[b] * mil, w = wide(b) * 500 * mil, on = lit && Math.abs(lit - b) <= 50 && !(lit % 100 && lit < 400 && b > 400);
    g.strokeStyle = on ? '#e0201b' : '#0b0c0a'; g.lineWidth = on ? line * 1.35 : line; g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke();
    if (b % 200 === 0 || on) { g.fillStyle = on ? '#c31510' : '#0b0c0a'; g.fillText(b / 100, w + Math.max(4, mil * 0.5), y); }
  }
  // Its outside corners are exactly as far apart as the target is wide at 300 m.
  const t = half * 0.42; g.fillStyle = '#f0231c'; g.beginPath(); g.moveTo(0, 0); g.lineTo(half, tall); g.lineTo(half - t, tall); g.lineTo(0, tall * 0.46); g.lineTo(-half + t, tall); g.lineTo(-half, tall); g.closePath(); g.fill();
  g.restore();
}

// The PSO-1's: a sideways scale in thousandths, the main chevron and three more for 1100, 1200 and 1300 m, and the rangefinder.
function psoReticle(g, mil, lit, chevron) {
  const line = Math.max(1, mil * 0.2), L = (...p) => { g.beginPath(); g.moveTo(p[0] * mil, p[1] * mil); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * mil, p[i + 1] * mil); g.stroke(); };
  g.save(); g.strokeStyle = g.fillStyle = '#0b0c0a'; g.lineWidth = line; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${Math.max(9, 1.7 * mil)}px system-ui,sans-serif`;
  for (const s of [-1, 1]) {
    for (let k = 1; k <= 9; k++) if (k !== 5) L(s * k, -0.5, s * k, 0.75);
    L(s * 5, -0.5, s * 5, 2.5); L(s * 16.9, -0.75, s * 10, -0.75, s * 10, 2.6); g.fillText('10', s * 10 * mil, 4.3 * mil);
  }
  CHEVRONS.forEach((y, n) => { if (n === chevron) { g.strokeStyle = '#e0201b'; g.lineWidth = line * 1.5; } L(-1.6, y + 2.9, 0, y, 1.6, y + 2.9); g.strokeStyle = '#0b0c0a'; g.lineWidth = line; });
  L(0, 15.5, 0, 28.4);
  const { base, x, up } = FINDER;
  L(x(1000), base, x(200), base); for (let r = 200; r <= 1000; r += 100) L(x(r), base, x(r), base - (r % 200 ? 0.6 : 1.3));
  g.fillText('1.7', (x(200) + 1.1) * mil, (base - 2.7) * mil);
  g.setLineDash([mil * 0.7, mil * 0.45]); g.beginPath(); for (let r = 1000; r >= 200; r -= 20) g.lineTo(x(r) * mil, (base - up(r)) * mil); g.stroke(); g.setLineDash([]);
  for (let r = 200; r <= 1000; r += 200) { const y = base - up(r); L(x(r), y, x(r), y - 1.2); g.fillText(r / 100, x(r) * mil, (y - 2.4) * mil); }
  if (lit >= 200 && lit <= 1000) { const y = base - up(lit); g.strokeStyle = '#e0201b'; g.lineWidth = line * 1.5; L(x(lit), y, x(lit), y - 1.4); L(x(lit), base, x(lit), base + 1.4); }
  g.restore();
}

// Where the target's centre goes for a range: on that range's mark.
export const holdOver = range => { const a = Math.floor(range / 100) * 100, b = Math.min(800, a + 100); return (DROP[a] + (DROP[b] - DROP[a]) * (range - a) / 100) / 1000; };

const posts = (g, x, y, w, tall) => { g.fillStyle = '#57492f'; for (const s of [-1, 1]) g.fillRect(x + s * w * 0.27 - w * 0.05, y - tall, w * 0.1, tall); };

// One small picture of the board behind the reticle, for the guide.
export function drawExample(canvas, target, mark, dpr, scope, chevron = -1) {
  const w = canvas.clientWidth || 84, h = canvas.clientHeight || 130, { range } = mark, s = shape(mark); canvas.width = w * dpr; canvas.height = h * dpr;
  const pso = scope === 'pso', g = canvas.getContext('2d'), mil = pso ? Math.min(6.4, h / 25) : 8.2; g.scale(dpr, dpr); g.fillStyle = '#b9c69a'; g.fillRect(0, 0, w, h);
  const k = 1000 * mil / range, tw = s.w * k, th = s.h * k; g.imageSmoothingQuality = 'high';
  if (chevron >= 0) {   // the chest on one of the chevrons
    const big = h / 16, q = 1000 * big / range; g.translate(w / 2, 1.6 * big); g.drawImage(target, -s.w * q / 2, CHEVRONS[chevron] * big - (s.h - s.aim) * q, s.w * q, s.h * q);
    return drawReticle(g, big, 0, scope, chevron);
  }
  if (pso) {
    g.translate(w / 2 + 14.5 * mil, h - 26 * mil); const x = FINDER.x(reading(mark)) * mil, y = FINDER.base * mil;
    posts(g, x, y, tw, s.clear * k); g.drawImage(target, x - tw / 2, y - (s.clear + s.h) * k, tw, th);
  } else { g.translate(w / 2, 40); g.drawImage(target, -tw / 2, holdOver(range) * 1000 * mil - th / 2, tw, th); }
  drawReticle(g, mil, pso ? reading(mark) : range, scope);
}

// The target close up with the five holes, misses ringed in red beside it. shots: { x, y } metres from the aiming point, y up.
export function drawCard(canvas, target, mark, shots, dpr) {
  const w = canvas.clientWidth, h = canvas.clientHeight, s = shape(mark); canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#9fb07a'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
  const k = (h - 24) / 1.75, cx = w / 2, floor = h - 10, cy = floor - s.aim * k, tw = s.w * k, th = s.h * k;
  g.fillStyle = '#7d9153'; g.fillRect(0, h - 14, w, 14); posts(g, cx, floor, tw, s.clear * k);
  g.drawImage(target, cx - tw / 2, floor - s.clear * k - th, tw, th);
  g.font = '600 13px system-ui,sans-serif'; g.textBaseline = 'middle';
  shots.forEach((s, i) => {
    const X = cx + s.x * k, Y = cy - s.y * k, x = Math.min(w - 14, Math.max(14, X)), y = Math.min(h - 14, Math.max(14, Y)), off = x !== X || y !== Y;
    g.beginPath(); g.arc(x, y, 5, 0, 7); g.fillStyle = s.score ? '#f2c14e' : '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = s.score ? '#15171a' : '#c31510'; g.stroke();
    if (s.score) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.fillStyle = '#15171a'; g.fill(); }
    if (off) { const a = Math.atan2(Y - y, X - x); g.beginPath(); g.moveTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); g.lineTo(x + Math.cos(a + 0.6) * 7, y + Math.sin(a + 0.6) * 7); g.lineTo(x + Math.cos(a - 0.6) * 7, y + Math.sin(a - 0.6) * 7); g.fillStyle = '#c31510'; g.fill(); }
    const right = x < w - 30; g.textAlign = right ? 'left' : 'right'; g.lineWidth = 3; g.strokeStyle = '#15171a'; g.fillStyle = '#fff'; g.strokeText(i + 1, x + (right ? 9 : -9), y - 7); g.fillText(i + 1, x + (right ? 9 : -9), y - 7);
  });
}
