// Pictures for the range training: the Figure 11 style target, the sight's housing and its reticle. All drawn here in code.
import { TARGET, DROP, BARS, wide } from './range.js';
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const CHEVRON = 1.5;   // height of the chevron, thousandths of a radian

// A charging soldier on a cut-out board, with the 7-8-9-10 scoring boxes. 300 px wide.
export function drawTarget() {
  const W = 300, H = Math.round(W * TARGET.h / TARGET.w), c = canvasOf(W, H), g = c.getContext('2d');
  const shape = pts => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); };
  const blob = pts => { g.beginPath(); const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; g.moveTo(...m(pts.at(-1), pts[0])); pts.forEach((p, i) => g.quadraticCurveTo(...p, ...m(p, pts[(i + 1) % pts.length]))); g.closePath(); };
  const ink = '#15171a', paper = '#eeece2';
  // board
  const board = () => { g.beginPath(); g.moveTo(2, 136); g.quadraticCurveTo(10, 116, 40, 112); g.lineTo(74, 106); g.quadraticCurveTo(86, 96, 86, 70); g.bezierCurveTo(90, -18, 232, -18, 236, 70); g.quadraticCurveTo(234, 112, 240, 128); g.lineTo(284, 148); g.quadraticCurveTo(298, 154, 298, 168); g.lineTo(298, H - 56); g.lineTo(246, H - 2); g.lineTo(54, H - 2); g.lineTo(2, H - 58); g.closePath(); };
  board(); g.fillStyle = paper; g.fill(); g.save(); g.clip();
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
  board(); g.strokeStyle = ink; g.lineWidth = 3; g.stroke();
  g.strokeStyle = '#f6f4ec'; g.lineWidth = 2.4;
  for (const [x, y, w, h] of [[54, 225, 192, 253], [89, 276, 123, 152], [120, 327, 57, 53]]) g.strokeRect(x, y, w, h);
  g.fillStyle = '#f6f4ec'; g.font = 'bold 13px system-ui,sans-serif'; for (const [t, x, y] of [[7, 30, 530], [8, 70, 456], [9, 105, 410], [8, 222, 262], [9, 186, 306]]) g.fillText(t, x, y);
  return c;
}

// The sight's body seen from behind, out of focus because it is close to the eye: drawn small, then enlarged.
// 400 x 440 units, the lens 100 units in radius at (200, 220).
export const BODY = { w: 400, h: 470, cx: 200, cy: 220, r: 100 };
export function drawBody() {
  const S = 0.62, c = canvasOf(BODY.w * S, BODY.h * S), g = c.getContext('2d'), G = (x0, y0, x1, y1, ...st) => { const q = g.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, k]) => q.addColorStop(o, k)); return q; };
  const box = (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  g.scale(S, S);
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

// The reticle with its chevron tip at 0,0. mil = pixels per thousandth of a radian. lit = range whose mark to pick out.
export function drawReticle(g, mil, { lit = 0, labels = true } = {}) {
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
    if (labels && (b % 200 === 0 || on)) { g.fillStyle = on ? '#c31510' : '#0b0c0a'; g.fillText(b / 100, w + Math.max(4, mil * 0.5), y); }
  }
  // Its outside corners are exactly as far apart as the target is wide at 300 m.
  const t = half * 0.42; g.fillStyle = '#f0231c'; g.beginPath(); g.moveTo(0, 0); g.lineTo(half, tall); g.lineTo(half - t, tall); g.lineTo(0, tall * 0.46); g.lineTo(-half + t, tall); g.lineTo(-half, tall); g.closePath(); g.fill();
  g.restore();
}

// Where the target's centre goes for a range: on that range's mark.
export const holdOver = range => { const a = Math.floor(range / 100) * 100, b = Math.min(800, a + 100); return (DROP[a] + (DROP[b] - DROP[a]) * (range - a) / 100) / 1000; };

// One small picture of the target behind the reticle, for the guide.
export function drawExample(canvas, target, range, dpr) {
  const w = canvas.clientWidth || 84, h = canvas.clientHeight || 130; canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d'), mil = 8.2; g.scale(dpr, dpr); g.fillStyle = '#b9c69a'; g.fillRect(0, 0, w, h); g.translate(w / 2, 40);
  const tw = wide(range) * 1000 * mil, th = TARGET.h / range * 1000 * mil, y = holdOver(range) * 1000 * mil; g.imageSmoothingQuality = 'high';
  g.drawImage(target, -tw / 2, y - th / 2, tw, th); drawReticle(g, mil, { lit: range });
}
