// Elevation (DEM) helpers. Pure JS, no DOM: used by the browser loader, the renderer, the
// terrain grid and the Node tests. Heights are metres above sea level.
import { makeProjection } from './osm.js';

export const DEM_ZOOM = 14;           // Terrarium tile zoom (~5.6 m per pixel at Lancaster)
export const DEM_SPACING = 10;        // metres between DEM grid points in the game map
export const TERRARIUM_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export function lonLatToTilePx(lat, lon, z) {
  const n = 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * n * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256];
}

export function tilesForBbox(b, z = DEM_ZOOM) {
  const [x0, y0] = lonLatToTilePx(b.north, b.west, z), [x1, y1] = lonLatToTilePx(b.south, b.east, z);
  const tiles = [];
  for (let ty = Math.floor(y0 / 256) - 0; ty <= Math.floor(y1 / 256); ty++)
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor(x1 / 256); tx++) tiles.push([tx, ty]);
  return tiles;
}

// Terrarium PNG pixels (RGBA bytes) -> metres.
export function decodeTerrarium(rgba) {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  return out;
}

// tiles: Map of "x,y" -> Float32Array(256*256). Returns the DEM grid in game coordinates.
export function buildDem(map, tiles, z = DEM_ZOOM, spacing = DEM_SPACING) {
  const proj = makeProjection(map.bbox), { minX, minY, maxX, maxY } = map.bounds;
  const w = Math.ceil((maxX - minX) / spacing) + 1, h = Math.ceil((maxY - minY) / spacing) + 1;
  const px = (X, Y) => { // global pixel -> metres, nearest-clamped bilinear
    const tx = Math.floor(X / 256), ty = Math.floor(Y / 256), t = tiles.get(tx + ',' + ty);
    return t ? t[(Math.min(255, Math.max(0, Math.floor(Y - ty * 256)))) * 256 + Math.min(255, Math.max(0, Math.floor(X - tx * 256)))] : null;
  };
  const data = new Float32Array(w * h); let lo = Infinity, hi = -Infinity, miss = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [lat, lon] = proj.toLatLon(minX + i * spacing, minY + j * spacing);
    const [X, Y] = lonLatToTilePx(lat, lon, z);
    const x = X - 0.5, y = Y - 0.5, fx = x - Math.floor(x), fy = y - Math.floor(y), x0 = Math.floor(x), y0 = Math.floor(y);
    const a = px(x0 + 0.5, y0 + 0.5), b = px(x0 + 1.5, y0 + 0.5), c = px(x0 + 0.5, y0 + 1.5), d = px(x0 + 1.5, y0 + 1.5);
    if (a == null) { miss++; data[j * w + i] = NaN; continue; }
    const v = (a * (1 - fx) + (b ?? a) * fx) * (1 - fy) + ((c ?? a) * (1 - fx) + (d ?? a) * fx) * fy;
    data[j * w + i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  if (miss) for (let i = 0; i < data.length; i++) if (Number.isNaN(data[i])) data[i] = lo;
  return { minX, minY, spacing, w, h, min: lo, max: hi, data: Array.from(data, v => Math.round(v * 10) / 10) };
}

// Bilinear height at game coordinates (metres). Flat 0 when there is no DEM.
export function sampleDem(dem, x, y) {
  if (!dem) return 0;
  const gx = (x - dem.minX) / dem.spacing, gy = (y - dem.minY) / dem.spacing;
  const i = Math.max(0, Math.min(dem.w - 2, Math.floor(gx))), j = Math.max(0, Math.min(dem.h - 2, Math.floor(gy)));
  const fx = Math.max(0, Math.min(1, gx - i)), fy = Math.max(0, Math.min(1, gy - j)), d = dem.data, w = dem.w;
  return (d[j * w + i] * (1 - fx) + d[j * w + i + 1] * fx) * (1 - fy) + (d[(j + 1) * w + i] * (1 - fx) + d[(j + 1) * w + i + 1] * fx) * fy;
}

// Marching squares: line segments [x1,y1,x2,y2] for each contour level (every `interval` metres).
export function contourSegments(dem, interval = 2) {
  const out = []; if (!dem) return out;
  const { w, h, data: d, spacing: s, minX, minY } = dem;
  const lo = Math.ceil(dem.min / interval), hi = Math.floor(dem.max / interval);
  for (let k = lo; k <= hi; k++) {
    const L = k * interval, segs = [];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const v = [d[j * w + i], d[j * w + i + 1], d[(j + 1) * w + i + 1], d[(j + 1) * w + i]]; // tl tr br bl
      const pts = []; const X = i * s + minX, Y = j * s + minY;
      const edge = (a, b, pa, pb) => (v[a] < L) !== (v[b] < L) ? (() => { const t = (L - v[a]) / (v[b] - v[a]); return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]; })() : null;
      const c = [[X, Y], [X + s, Y], [X + s, Y + s], [X, Y + s]];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) { const p = edge(a, b, c[a], c[b]); if (p) pts.push(p); }
      if (pts.length === 2) segs.push([...pts[0], ...pts[1]]);
      else if (pts.length === 4) { segs.push([...pts[0], ...pts[1]], [...pts[2], ...pts[3]]); }
    }
    if (segs.length) out.push({ level: L, segs });
  }
  return out;
}

// A DEM that covers the map bounds, cut down to them (an older, bigger DEM still works). null if it does not cover them.
export function cropDem(d, B) {
  if (!d || !Number.isInteger(d.w) || !Number.isInteger(d.h) || d.w<2 || d.h<2 ||
      ![d.minX,d.minY,d.min,d.max,d.spacing].every(Number.isFinite) || d.spacing<=0 ||
      d.data?.length!==d.w*d.h || !d.data.every(Number.isFinite)) return null;
  const s = d.spacing, e = 0.01;
  if (d.minX > B.minX + e || d.minY > B.minY + e || d.minX + (d.w - 1) * s < B.maxX - s - e || d.minY + (d.h - 1) * s < B.maxY - s - e) return null;
  const i0 = Math.floor((B.minX - d.minX) / s + e), j0 = Math.floor((B.minY - d.minY) / s + e);
  if (i0 === 0 && j0 === 0) return d;
  const w = d.w - i0, h = d.h - j0, data = new Array(w * h); let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = d.data[(j + j0) * d.w + i + i0]; data[j * w + i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  return { ...d, minX: d.minX + i0 * s, minY: d.minY + j0 * s, w, h, min: lo, max: hi, data };
}
export const DEM_CACHE_KEY = 'lancaster-dem-v3';

// Browser only: download Terrarium tiles, decode them and build the DEM. Returns null on failure.
export async function loadDemInBrowser(map) {
  try { const r = await fetch('data/lancaster-dem.json'); if (r.ok) { const d = cropDem(await r.json(), map.bounds); if (d) return d; } } catch {} // built by npm run fetch-map
  try { const c = localStorage.getItem(DEM_CACHE_KEY); if (c) { const d = cropDem(JSON.parse(c), map.bounds); if (d) return d; } } catch {}
  try {
    const tiles = new Map(), list = tilesForBbox(map.bbox);
    await Promise.all(list.map(([tx, ty]) => new Promise((res, rej) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); tiles.set(tx + ',' + ty, decodeTerrarium(g.getImageData(0, 0, 256, 256).data)); res(); };
      img.onerror = () => rej(new Error('tile ' + tx + ',' + ty)); img.src = TERRARIUM_URL(DEM_ZOOM, tx, ty);
    })));
    const dem = cropDem(buildDem(map, tiles), map.bounds);
    if (!dem) throw new Error('Incomplete elevation grid');
    try { localStorage.setItem(DEM_CACHE_KEY, JSON.stringify(dem)); } catch {}
    return dem;
  } catch (e) { console.warn('Elevation data unavailable:', e.message); return null; }
}
