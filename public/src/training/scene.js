// Draws the training ground once, as pictures: a wide one for the naked eye and a sharp strip for the view through the sight.
// Each picture column walks outwards over the ground and colours the pixels it uncovers.
import { ground, growth, noise } from './range.js';

const mix = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rest = () => new Promise(r => setTimeout(r, 0));
const fbm = (x, y, n) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); t += a; a *= 0.5; x = x * 2.03 + 17; y = y * 2.03 + 5; } return s / t; };
const shade = (x, y) => clamp((fbm(x / 520 + 3, y / 900 + 8, 2) - 0.4) * 4.5);   // 0 under a cloud, 1 in the sun

// Grey-bottomed clouds over blue, flatter and smaller towards the skyline. Soft, so it is drawn small and enlarged.
function sky(view) {
  const { az, el, w, h } = view, k = Math.max(1, Math.round(view.ppr / 420)), cw = Math.ceil(w / k), ch = Math.ceil(h / k), c = canvasOf(cw, ch), g = c.getContext('2d'), im = g.createImageData(cw, ch), p = im.data;
  for (let j = 0; j < ch; j++) {
    const e = el - j * k / view.ppr; if (e < -0.03) break;
    const up = Math.max(0.004, e + 0.035), dist = 1 / up;
    for (let i = 0; i < cw; i++) {
      const a = az + i * k / view.ppr, x = a * dist * 1.5 + 20, y = dist * 0.62;
      const n = fbm(x, y, 5), lit = fbm(x + 0.12, y - 0.22, 4), cover = clamp((n - 0.41) * 5.5), body = clamp((n - 0.47) * 4.5), edge = clamp(0.55 + (n - lit) * 3.2);
      const t = clamp(e / 0.3), near = clamp(1 - e / 0.07) * 0.6;
      const br = mix(176, 96, t), bg = mix(200, 138, t), bb = mix(216, 184, t);
      const cl = mix(246, 158, body * 0.8) + (edge - 0.5) * 44;
      let r = mix(br, cl - 3, cover), q = mix(bg, cl + 1, cover), b = mix(bb, cl + 8, cover);
      r = mix(r, 196, near); q = mix(q, 207, near); b = mix(b, 215, near);
      const o = (j * cw + i) * 4; p[o] = r; p[o + 1] = q; p[o + 2] = b; p[o + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0); return c;
}

// view: { az, el (top-left corner), ppr (pixels per radian), w, h }
export async function paint(view, progress = () => {}) {
  const { az, el, ppr, w, h } = view, c = canvasOf(w, h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(sky(view), 0, 0, w, h);
  await rest();
  const band = 48, low = el - h / ppr;
  for (let x0 = 0; x0 < w; x0 += band) {
    const bw = Math.min(band, w - x0), im = g.getImageData(x0, 0, bw, h), p = im.data;
    for (let i = 0; i < bw; i++) {
      const a = az + (x0 + i) / ppr;
      let row = h, d = Math.min(900, 5.2 / Math.max(0.0065, -low));
      while (d < 7500 && row > 0) {
        const x = a * d, gr = ground(x, d), gw = growth(x, d), y = Math.ceil((el - (gr + gw) / d) * ppr);
        if (y < row) {
          const e = Math.max(0.5, d * 0.004), slope = (gr - ground(x - e, d)) / e * 1.1 - (ground(x, d + e) - gr) / e * 0.5;
          const sun = shade(x, d), haze = 1 - Math.exp(-d / 5200), n1 = noise(x / 34, d / 40), n2 = noise(x / 5, d / 9 + 50), n3 = noise(x * 1.7, d * 0.9);
          const top = Math.max(0, y);
          for (let r = top; r < row; r++) {
            const blade = noise((x0 + i) * 0.8, r * 60 / (ppr * 0.35 / d + 60) * 0.5 + d) - 0.5;
            let R, G, B;
            if (gw > 0.15) { const up = (el - r / ppr) * d - gr, near = d < 950, leaf = near ? 0.5 + 0.35 * clamp(up / 2) + 0.55 * noise(x * 7, up * 7) : 0.5 + 0.34 * clamp(up / 9) + 0.42 * noise(x / 2.4, up / 1.8 + Math.floor(d / 30) * 7) + 0.26 * (noise(x * 2.3, up * 2.6) - 0.3); R = 52 * leaf; G = 70 * leaf; B = 36 * leaf; const li = mix(0.8, 1.15, sun); R *= li; G *= li; B *= li; }
            else {
              const dry = clamp(n1 * 0.75 + n2 * 0.35 - 0.22);
              R = mix(104, 158, dry); G = mix(132, 155, dry); B = mix(56, 88, dry);
              const l = (0.84 + n3 * 0.2 + blade * (d < 900 ? 0.3 : 0.1) + clamp(slope * 2.2, -0.16, 0.16)) * mix(0.7, 1.08, sun);
              R *= l; G *= l; B *= l;
            }
            const o = (r * bw + i) * 4; p[o] = mix(R, 150, haze); p[o + 1] = mix(G, 168, haze); p[o + 2] = mix(B, 182, haze); p[o + 3] = 255;
          }
          row = top;
        }
        d += Math.max(0.02, Math.min(d * (d < 900 ? 0.012 : 0.0035), d * d / (7 * ppr) * 0.9));
      }
    }
    g.putImageData(im, x0, 0);
    if (x0 / band % 4 === 0) { progress(x0 / w); await rest(); }
  }
  await grass(g, view); progress(1);
  return c;
}

// Blades of grass, far to near, thinning out with distance.
const TINTS = [[92, 118, 48], [122, 146, 66], [146, 160, 82], [186, 176, 110], [70, 96, 40]];
async function grass(g, { az, el, ppr, w, h }) {
  g.lineCap = 'round'; let seed = 7; const rnd = () => (seed = Math.imul(seed, 1664525) + 1013904223 | 0, (seed >>> 0) / 4294967296);
  const first = Math.max(0, Math.round((el + 7 / 420) * ppr)); let done = 0;
  for (let row = first; row < h + 40;) {
    const e = row / ppr - el, d = 7 / e, tall = 0.34 * ppr / d, step = Math.max(1.5, tall * 0.16);
    const n = Math.min(w / 2, w / Math.max(2.2, tall * 0.13)), fade = clamp((430 - d) / 250) * 0.75, sets = TINTS.map(() => []);
    for (let i = 0; i < n; i++) {
      const X = rnd() * w, a = az + X / ppr, x = a * d; if (growth(x, d) > 0) continue;
      const foot = (el - ground(x, d) / d) * ppr + (rnd() - 0.5) * step, t = noise(x / 5, d / 9 + 50) * 0.5 + rnd() * 0.6;
      sets[t > 0.86 ? 3 : t > 0.6 ? 2 : t > 0.35 ? 1 : t > 0.2 ? 0 : 4].push(X, foot, tall * (0.5 + rnd() * 0.75), (rnd() - 0.35) * tall * 0.55);
    }
    const sun = shade(az * d + w / 2 / ppr * d, d), li = mix(0.78, 1.06, sun);
    g.lineWidth = Math.max(0.6, tall * 0.035);
    sets.forEach((s, k) => {
      const q = TINTS[k]; g.strokeStyle = `rgba(${q[0] * li | 0},${q[1] * li | 0},${q[2] * li | 0},${fade.toFixed(2)})`; g.beginPath();
      for (let i = 0; i < s.length; i += 4) { g.moveTo(s[i], s[i + 1]); g.quadraticCurveTo(s[i] + s[i + 3] * 0.2, s[i + 1] - s[i + 2] * 0.6, s[i] + s[i + 3], s[i + 1] - s[i + 2]); }
      g.stroke();
    });
    row += step; if (++done % 25 === 0) await rest();
  }
}
