import { createTracers } from './tracers.js';
import { DOOR } from './sim/air.js';
import { preparationMap } from './sim/drone.js';
import { COLLECT, defenceZone } from './sim/stores.js';
import { CRAM, HOLE_RADIUS, SUPPLY_RADIUS, SHELTER } from './sim/field.js';
import { BASE_RADIUS } from './sim/attack.js';
import { gridRef } from './grid.js';
// Top-down canvas renderer. Reads game state, never changes it.
import { centroid, isPinned, gunSpot, GUN, ENG, SMOKE } from './sim/game.js';
import { contourSegments } from './sim/dem.js';
import { offsetChain } from './sim/osm.js';

// Draw order of road classes: a junction always shows the bigger road running straight through.
const ROAD_RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 2, service: 1 };
const roadRank = k => ROAD_RANK[String(k).replace(/_link$/, '')] ?? 0;
const COLOURS = {
  ground: '#aebf8d', water: '#8fb5d6', roadEdge: '#8f8a7c', hedge: '#3f7a2c', tree: 'rgba(46,107,46,.75)', treeEdge: '#24521f',
  blue: '#2a5cb8', red: '#c0392b', offmap: '#56605c', farSide: '#cdcabf', garden: '#9dbd78', fence: '#86623d',
  window: '#a9cfe6', door: '#5a3a22', roller: '#7c8287',
  road: { motorway: '#7e8aa6', trunk: '#d0995a', primary: '#d9b66a', secondary: '#dcc58b', dirt: '#7b6447', default: '#a8a8a2', footway: '#cfc9b8' },
};
// Land-use fills. Towns are paved (concrete), industry is darker, green only where OSM says green.
export const AREA_STYLE = {
  residential: ['#c3c0b5', 'Residential'], commercial: ['#bcbab2', 'Commercial / retail'], industrial: ['#9d968a', 'Industrial'],
  institutional: ['#c4c6bd', 'Education / institution'], railway: ['#9a9186', 'Railway land'], parking: ['#9b9c9c', 'Parking'],
  brownfield: ['#b3a58a', 'Brownfield / construction'], farmyard: ['#b8aa8c', 'Farmyard'], quarry: ['#b5a98f', 'Quarry'],
  farmland: ['#c2b66c', 'Farmland'], meadow: ['#a9c585', 'Meadow / pasture'], grass: ['#9fc27c', 'Park / grass'], orchard: ['#9bba74', 'Orchard'],
  cemetery: ['#a5bf8e', 'Cemetery'], allotments: ['#9db36f', 'Allotments'], pitch: ['#85b86a', 'Sports pitch'], heath: ['#a99b75', 'Heath / scrub'],
  university: ['#9a9a98', 'University'], sand: ['#e0d4a8', 'Sand / beach'],
};
const FIELD_FLAT = ['#d3c576', '#8a6a4a', '#7d5e43', '#c9bd74', '#b8ab82', '#93704c'];
const FIELD_TEX = [0, 1, 2, 4, 5, 6];  // indexes into assets.fields: wheat, ploughed, ploughed, wheat, dry, ploughed
// Labels the map does not show (railway line names, streets that are not river crossings).
export const HIDDEN_LABELS = /west coast main line|penny street/i;
const URBAN = new Set(['residential', 'commercial', 'industrial', 'institutional', 'railway', 'parking', 'brownfield', 'farmyard', 'quarry']);

// Optional textures (public/assets). Every one is optional: missing files fall back to plain shapes.
function loadImg(src) { return new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
export async function loadAssets(base = 'assets/') {
  const A = { trees: [], roofs: [], hedge: null, tarmac: null, paving: null, grass: null, units: {}, sounds: {}, fields: [] };
  let man; try { const r = await fetch(base + 'manifest.json'); if (!r.ok) return A; man = await r.json(); } catch { return A; }
  // Tree sprites are no longer used (Dec 12: simple round trees load and draw faster).
  A.fields = (await Promise.all((man.fields || []).map(f => loadImg(base + f)))).filter(Boolean);
  for (const k of ['hedge', 'tarmac', 'paving', 'grass']) if (man[k]) A[k] = await loadImg(base + man[k]);
  for (const [team, f] of Object.entries(man.units || {})) { const i = await loadImg(base + f); if (i) A.units[team] = i; }
  A.vehicles = {}; for (const [k, v] of Object.entries(man.vehicles || {})) { const hull = await loadImg(base + v.hull), turret = await loadImg(base + v.turret); if (hull && turret) A.vehicles[k] = { hull, turret }; }
  A.craters = {}; for (const [k, list] of Object.entries(man.craters || {})) A.craters[k] = (await Promise.all(list.map(f => loadImg(base + f)))).filter(Boolean);
  A.soundFiles = Object.fromEntries(Object.entries(man.sounds || {}).map(([k, f]) => [k, base + f]));
  return A;
}
const TANK_LEN = 7.7, TANK_WID = 3.7;   // the M1A2's hull (matches TANK in sim/game.js)
// A small seeded random generator, so each crater always looks the same.
const seeded = seed => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hash = id => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const M_PER_PX = { tree: 0.085, hedge: 0.2, tarmac: 0.1, paving: 0.1, grass: 0.12, field: 0.16 };


// Wall and fence looks (Dec 18): w = real thickness (m), min = thinnest on screen (px), posts = gap between posts (m).
const WALL_STYLE = {
  retaining: { col: '#6f665a', edge: '#2e2a25', w: 0.55, min: 2, coping: '#968b7b' },
  stone: { col: '#8f7d60', edge: '#3a3126', w: 0.5, min: 1.8, coping: '#b3a185' },
  brick: { col: '#9a4632', edge: '#4a2016', w: 0.3, min: 1.6, coping: '#c27a5c' },
  railing: { col: '#2b2e33', edge: '#111214', w: 0.1, min: 1, posts: 0.12 },
  fence: { col: '#7a5a35', edge: '#3d2c18', w: 0.12, min: 1.1, posts: 2.2 },
};
export function makeRenderer(canvas, map, assets = {}) {
  let ctx = canvas.getContext('2d'); const mainCtx = ctx; let worldCanvas = null, worldKey = '';
  const cam = { x: 0, y: 0, zoom: 1.4 };
  const path = (pts, close) => { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); if (close) p.closePath(); return p; };
  // Vehicle roads are drawn as gentle curves through the OSM nodes (quadratic through midpoints).
  const smooth = pts => { const p = new Path2D(); if (pts.length < 3) { pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); return p; }
    p.moveTo(...pts[0]); p.lineTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    for (let i = 1; i < pts.length - 1; i++) p.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    p.lineTo(...pts[pts.length - 1]); return p; };
  const bbox = pts => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a, b, c, d]; };
  const withBB = (items, get, build) => items.map(o => ({ o, bb: bbox(get(o)), p: build(o) }));
  const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track', 'bridleway']);
  // Pre-build Path2D objects once (map is static). bb = [minX, minY, maxX, maxY] for culling.
  const P = {
    areas: withBB(map.areas.slice().sort((a, b) => b.area - a.area), a => a.poly, a => path(a.poly, true)),
    woods: withBB(map.woods, w => w.poly, w => path(w.poly, true)), water: withBB(map.water, w => w.poly, w => path(w.poly, true)),
    rivers: withBB(map.rivers.filter(r => r.kind !== 'drain' || true), r => r.line, r => path(r.line)),
    platforms: withBB(map.platforms, a => a.poly, a => path(a.poly, true)),
    bridgeAreas: withBB(map.bridgeAreas, a => a.poly, a => path(a.poly, true)),
    roads: withBB(map.roads.filter(r => !r.area).sort((a, b) => (a.layer || 0) - (b.layer || 0) || roadRank(a.kind) - roadRank(b.kind) || a.width - b.width), r => r.line, r => path(r.line)),   // bigger roads drawn last, so they run unbroken through junctions   // exact OSM geometry, no smoothing
    roadAreas: withBB(map.roads.filter(r => r.area && r.line.length > 3), r => r.line, r => path(r.line, true)),
    rails: withBB(map.rails.slice().sort((a, b) => (a.layer || 0) - (b.layer || 0)), r => r.line, r => path(r.line)),
    hedges: withBB(map.hedges, h => h.line, h => path(h.line)),
    buildings: withBB(map.buildings, b => b.poly, b => path(b.poly, true)),
  };
  P.buildings.forEach(q => { q.c = centroid(q.o.poly); });
  // Gardens and yards (plain green), terrace party walls, doors and windows.
  P.gardens = withBB(map.gardens || [], g => g.poly, g => path(g.poly, true));
  for (const q of P.buildings) {
    const b = q.o, o = b.open || [];
    if (b.split && b.split.length) { const p = new Path2D(); for (let k = 0; k < b.split.length; k += 4) { p.moveTo(b.split[k], b.split[k + 1]); p.lineTo(b.split[k + 2], b.split[k + 3]); } q.split = p; }
    if (!o.length) continue;
    const pw = new Path2D(), pd = new Path2D(), pr = new Path2D(); let nd = 0, nr = 0;
    for (let k = 0; k < o.length; k += 4) { const x = o[k], y = o[k + 1], a = o[k + 2], kind = o[k + 3], half = kind === 2 ? 1.5 : kind === 1 ? 0.45 : 0.55;
      const ex = -Math.sin(a) * half, ey = Math.cos(a) * half, tgt = kind === 2 ? pr : kind === 1 ? pd : pw;
      tgt.moveTo(x - ex, y - ey); tgt.lineTo(x + ex, y + ey); if (kind === 1) nd++; if (kind === 2) nr++; }
    q.win = pw; q.door = nd ? pd : null; q.roller = nr ? pr : null;
  }
  // Railway: two running rails 1.435 m apart, sleepers, overhead-line masts where electrified, lineside fences.
  const railDetail = r => { const g = { left: path(offsetChain(r.line, -0.72)), right: path(offsetChain(r.line, 0.72)), masts: null };
    if (r.electrified) { const m = new Path2D(); let acc = 25;
      for (let i = 1; i < r.line.length; i++) { const [ax, ay] = r.line[i - 1], [bx, by] = r.line[i], L = Math.hypot(bx - ax, by - ay); if (!L) continue; const nx = -(by - ay) / L, ny = (bx - ax) / L;
        while (acc < L) { const x = ax + (bx - ax) * acc / L, y = ay + (by - ay) * acc / L; m.rect(x + nx * 3 - 0.3, y + ny * 3 - 0.3, 0.6, 0.6); m.moveTo(x + nx * 3, y + ny * 3); m.lineTo(x - nx * 0.8, y - ny * 0.8); acc += 55; }
        acc -= L; }
      g.masts = m; }
    return g; };
  for (const q of P.rails) q.d = railDetail(q.o);
  P.railFences = withBB(map.railFences || [], f => f.line, f => path(f.line));
  // Walls and fences (Dec 18, from OpenStreetMap, in the street-detail areas), grouped by kind so each is one stroke.
  P.walls = {}; for (const k of Object.keys(WALL_STYLE)) P.walls[k] = withBB((map.walls || []).filter(w => w.kind === k), w => w.line, w => path(w.line));
  // The M6: dark asphalt, hard shoulder, lane lines, edge lines and the central barrier, drawn over the off-map mask.
  P.motorways = P.roads.filter(q => q.o.kind === 'motorway' || q.o.kind === 'motorway_link' || q.o.m6);
  for (const q of P.motorways) { const r = q.o, W = r.width, link = r.kind === 'motorway_link', lanes = Math.max(1, Math.min(r.lanes || 3, Math.floor((W - 3.3) / 3.65) || 1));
    const at = x => path(offsetChain(r.line, x - W / 2));          // x metres from the nearside (left, hard shoulder) edge
    if (link || !r.oneway) { q.solid = [at(0.3), at(W - 0.3)]; q.dashed = []; q.barrier = null; continue; }
    q.solid = [at(3.3), at(3.3 + lanes * 3.65 + 0.15)];
    q.dashed = []; for (let k = 1; k < lanes; k++) q.dashed.push(at(3.3 + k * 3.65));
    q.barrier = at(W + 1.3); }
  // Across the river: one plain fill (outside the river's strict line).
  const farPaths = (map.boundary || []).filter(b => b.void === false).map(bd => { const p = new Path2D(), B = map.bounds; p.rect(B.minX - 5000, B.minY - 5000, B.maxX - B.minX + 10000, B.maxY - B.minY + 10000); bd.strict.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; });
  // the far bank as found by the flood fill (follows the real river where the polygon cuts a corner)
  let farImg = null;
  if (map.farGrid && typeof document !== 'undefined') {
    const G = map.farGrid, c = document.createElement('canvas'); c.width = G.w; c.height = G.h; const g = c.getContext('2d'), img = g.createImageData(G.w, G.h);
    const col = [0xcd, 0xca, 0xbf]; let k = 0, far = 0;
    for (const n of G.runs) { if (far) for (let i = k; i < k + n; i++) { img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = 255; } k += n; far ^= 1; }
    g.putImageData(img, 0, 0); farImg = c;
  }
  const urbanApron = P.buildings.map(q => q.o.zone == null || URBAN.has(q.o.zone));
  // Labels for big land-use areas (zoomed out): industrial, farmland and so on.
  const labels = P.areas.filter(a => a.o.area > 40000 && AREA_STYLE[a.o.kind]).map(a => ({ text: AREA_STYLE[a.o.kind][1].toUpperCase(), x: (a.bb[0] + a.bb[2]) / 2, y: (a.bb[1] + a.bb[3]) / 2, size: Math.sqrt(a.o.area), kind: a.o.kind }));
  // Textures as repeating patterns scaled to metres.
  const mkPat = (img, k, rot = 0) => { if (!img) return null; const p = ctx.createPattern(img, 'repeat'); p.setTransform(new DOMMatrix().rotate(rot).scale(M_PER_PX[k])); return p; };
  const pat = { grass: mkPat(assets.grass, 'grass'), tarmac: mkPat(assets.tarmac, 'tarmac'), paving: mkPat(assets.paving, 'paving') };
  const fieldImgs = assets.fields || [];
  const fieldPats = fieldImgs.map(i => mkPat(i, 'field'));
  const visibleBB = (bb, v) => bb[2] >= v[0] && bb[0] <= v[2] && bb[3] >= v[1] && bb[1] <= v[3];
  // Trees (Dec 12, simpler for a faster load): plain round canopies, no sprites. Woods are filled with trees about
  // every 7 m (jittered so it never looks like a plantation grid), only inside the generated map.
  const treeList = map.trees.map(t => ({ x: t.x, y: t.y, r: t.r }));
  { const B = map.bounds, S = 7;
    const rnd = (a, b, c) => { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c, 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    for (const w of map.woods) { if (w.open) continue;   // (its trees are all in map.trees)
      const [x0, y0, x1, y1] = bbox(w.poly), P0 = w.poly, n = P0.length;
      for (let y = Math.max(y0, B.minY); y < Math.min(y1, B.maxY); y += S) {
        const xs = []; for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, yi] = P0[i], [xj, yj] = P0[j]; if ((yi > y) !== (yj > y)) xs.push((xj - xi) * (y - yi) / (yj - yi) + xi); }
        xs.sort((a, c) => a - c);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(B.minX, Math.ceil(xs[k] / S) * S); x < Math.min(xs[k + 1], x1, B.maxX); x += S) {
          if (treeList.length >= 150000) break;
          treeList.push({ x: x + (rnd(x, y, 1) - 0.5) * 4.5, y: y + (rnd(x, y, 2) - 0.5) * 4.5, r: 3.3 + rnd(x, y, 3) * 1.8 }); }
      }
    }
  }
  // What a unit on the ground can be under: a bridge deck or a tree's canopy. Trees bucketed by 10 m squares.
  const treeGrid = new Map(), TG = 10;
  for (const t of treeList) { const k = Math.floor(t.x / TG) + ',' + Math.floor(t.y / TG); let l = treeGrid.get(k); if (!l) treeGrid.set(k, l = []); l.push(t); }
  const treesNear = (x, y, r) => { const out = []; for (let gy = Math.floor((y - r - 6) / TG); gy <= Math.floor((y + r + 6) / TG); gy++) for (let gx = Math.floor((x - r - 6) / TG); gx <= Math.floor((x + r + 6) / TG); gx++) { const l = treeGrid.get(gx + ',' + gy); if (l) for (const t of l) if (Math.hypot(t.x - x, t.y - y) < t.r + r) out.push(t); } return out; };
  const coverBridges = [...map.roads.filter(r => r.bridge && !r.area), ...map.rails.filter(r => r.bridge)].filter(r => r.line && r.line.length > 1).map(r => ({ line: r.line, hw: Math.max(1.5, (r.width || 4) / 2 + 0.5), bb: bbox(r.line) }));
  const underBridge = (x, y) => coverBridges.some(b => { if (x < b.bb[0] - b.hw || x > b.bb[2] + b.hw || y < b.bb[1] - b.hw || y > b.bb[3] + b.hw) return false;
    for (let i = 1; i < b.line.length; i++) { const [ax, ay] = b.line[i - 1], [bx, by] = b.line[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < b.hw) return true; } return false; });
  // Elevation layers: hillshaded colour tint (offscreen image) and contour lines.
  const dem = map.dem;
  let shade = null, contours = [];
  if (dem) {
    // Hill shading: light from the north-west, drawn as a faint grey veil on slopes facing away from it.
    const c = document.createElement('canvas'); c.width = dem.w; c.height = dem.h; const g = c.getContext('2d'); const img = g.createImageData(dem.w, dem.h);
    const at = (i, j) => dem.data[Math.max(0, Math.min(dem.h - 1, j)) * dem.w + Math.max(0, Math.min(dem.w - 1, i))];
    const L = [-0.5, -0.5, 0.707];
    for (let j = 0; j < dem.h; j++) for (let i = 0; i < dem.w; i++) {
      const dzdx = (at(i + 1, j) - at(i - 1, j)) / (2 * dem.spacing) * 2.5, dzdy = (at(i, j + 1) - at(i, j - 1)) / (2 * dem.spacing) * 2.5;
      const n = Math.hypot(dzdx, dzdy, 1), lit = (-dzdx * L[0] - dzdy * L[1] + L[2]) / n;    // 0.707 on flat ground
      const o = (j * dem.w + i) * 4, d = Math.max(-1, Math.min(1, (0.707 - lit) * 3));
      if (d > 0) { img.data[o] = img.data[o + 1] = img.data[o + 2] = 20; img.data[o + 3] = Math.round(d * 70); }
      else { img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = Math.round(-d * 35); }
    }
    g.putImageData(img, 0, 0); shade = c;
    const interval = dem.max - dem.min > 40 ? 5 : 2;
    contours = contourSegments(dem, interval).map(c => { const p = new Path2D(); for (const [x1, y1, x2, y2] of c.segs) { p.moveTo(x1, y1); p.lineTo(x2, y2); }
      const labels = c.segs.filter((_, i) => i % 40 === 20).map(([x1, y1, x2, y2]) => [(x1 + x2) / 2, (y1 + y2) / 2]);
      return { level: c.level, major: Math.abs(c.level % (interval * 5)) < 1e-6, p, labels }; });
  }
  // Scenario forests (Jan 2): darker ground and trees, each tree with its own shade and shadow, and a dirt road.
  const FOREST = map.look === 'night' ? { night: true, ground: '#142820', floor: '#10221b', shade: 'rgba(3,9,8,.6)', canopy: ['#1a3629', '#1f3d2e', '#173024', '#244434'], rim: '#07120e', over: 'rgba(28,60,48,.55)', road: '#46423a' } : map.look === 'forest' ? { ground: '#4d6a4a', floor: '#2f4a37', shade: 'rgba(12,26,20,.5)', canopy: ['#2c5640', '#33614a', '#264b39', '#3a6a4e'], rim: '#1b3628', over: 'rgba(38,78,56,.62)' } : null;
  function drawForest() {
    const lists = FOREST.canopy.map(() => new Path2D()), dark = new Path2D(), light = new Path2D();
    for (const t of treeList) {
      if (t.x < vb[0] || t.x > vb[2] || t.y < vb[1] || t.y > vb[3]) continue;
      const put = (p, x, y, r) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, 6.2832); };
      put(dark, t.x + 0.9, t.y + 1.1, t.r + 0.3); put(lists[Math.floor(t.x * 7 + t.y * 13) % lists.length], t.x, t.y, t.r); put(light, t.x - t.r * 0.25, t.y - t.r * 0.28, t.r * 0.5);
    }
    ctx.fillStyle = FOREST.shade; ctx.fill(dark);
    ctx.strokeStyle = FOREST.rim; ctx.lineWidth = 0.35; lists.forEach((p, i) => { ctx.fillStyle = FOREST.canopy[i]; ctx.fill(p); ctx.stroke(p); });
    ctx.fillStyle = 'rgba(150,190,140,.13)'; ctx.fill(light);
  }
  const roadCol = k => { k = k.replace(/_link$/, ''); return COLOURS.road[k] || (FOOT.has(k) ? COLOURS.road.footway : COLOURS.road.default); };   // a slip road has its main road's colour

  function resize() { canvas.width = canvas.clientWidth * devicePixelRatio; canvas.height = canvas.clientHeight * devicePixelRatio; }
  const screenToWorld = (sx, sy) => [(sx - canvas.clientWidth / 2) / cam.zoom + cam.x, (sy - canvas.clientHeight / 2) / cam.zoom + cam.y];
  const worldToScreen = (x, y) => [(x - cam.x) * cam.zoom + canvas.clientWidth / 2, (y - cam.y) * cam.zoom + canvas.clientHeight / 2];

  function drawWater() {
    ctx.fillStyle = COLOURS.water; for (const q of P.water) if (visibleBB(q.bb, vb)) ctx.fill(q.p);
    ctx.strokeStyle = COLOURS.water; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const q of P.rivers) if (visibleBB(q.bb, vb)) { ctx.lineWidth = Math.max(q.o.width, 1.2); ctx.stroke(q.p); }
  }
  let vb = [0, 0, 0, 0]; // visible world box
  // Bridges: a soft shadow on what is underneath, dark parapets either side, and the deck in the road's own colour and
  // surface (so a road runs on over its bridge without a change of colour); never thinner than ~4 px on screen, so every
  // crossing stands out at any zoom.
  function drawBridges(alpha = 1, cover = false) {
    const z = cam.zoom, minW = 4 / z; ctx.globalAlpha = alpha;
    const bridgeRoads = P.roads.filter(q => q.o.bridge && !q.solid && visibleBB(q.bb, vb)), bridgeRails = P.rails.filter(q => q.o.bridge && visibleBB(q.bb, vb));
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    bridgeRoads.sort((a, b) => roadRank(a.o.kind) - roadRank(b.o.kind));   // a footway or cycle lane on the same bridge never paints over the road deck
    const sh = Math.max(1.2, 2 / z); ctx.save(); ctx.translate(sh * 0.6, sh); ctx.strokeStyle = cover ? 'rgba(0,0,0,0)' : 'rgba(25,30,35,.28)';   // (drawn over a unit underneath: no second shadow)
    // zoomed out a bridge is its road's own width (at least ~2.5 px) with a thin dark edge, so it reads as part of the road, not a blob
    const deckW = r => Math.max(r.width, (roadRank(r.kind) >= 3 ? 2.5 : 2) / z);
    for (const { o: r, p } of bridgeRoads) { ctx.lineWidth = Math.max(r.width + 3, deckW(r) + 3 / z); ctx.stroke(p); }
    for (const { p } of bridgeRails) { ctx.lineWidth = Math.max(7.5, minW + 3 / z); ctx.stroke(p); }
    ctx.restore();
    for (const { o: r, p } of bridgeRoads) { ctx.strokeStyle = '#3a3733'; ctx.lineWidth = Math.max(r.width + 2.2, deckW(r) + 2 / z); ctx.stroke(p); }
    for (const { p } of bridgeRails) { ctx.strokeStyle = '#3a3733'; ctx.lineWidth = Math.max(7, minW + 2 / z); ctx.stroke(p); }
    for (const q of bridgeRoads) { const { o: r, p } = q;   // deck: a road bridge exactly like its road; a foot / cycle bridge one plain grey
      ctx.strokeStyle = r.foot ? '#b4b0a6' : roadCol(r.kind); ctx.lineWidth = deckW(r); ctx.stroke(p);
      if (pat.tarmac && z > 0.55 && !r.foot) { ctx.globalAlpha = 0.9 * alpha; ctx.strokeStyle = pat.tarmac; ctx.stroke(p); ctx.globalAlpha = alpha; }
    }
    for (const { p, d } of bridgeRails) { ctx.strokeStyle = '#a49c8e'; ctx.lineWidth = Math.max(4.2, minW); ctx.stroke(p);
      if (z > 0.9) { ctx.lineCap = 'butt'; ctx.setLineDash([0.26, 0.36]); ctx.strokeStyle = '#6e5c49'; ctx.lineWidth = 2.6; ctx.stroke(p); ctx.setLineDash([]); ctx.lineCap = 'round'; }
      ctx.strokeStyle = '#2f2f31'; ctx.lineWidth = Math.max(0.13, 0.45 / z); if (z > 0.9) { ctx.stroke(d.left); ctx.stroke(d.right); } else ctx.stroke(p); }
    ctx.lineCap = 'round'; ctx.globalAlpha = 1;
  }

  function drawMotorways(onlyBridges = false, alpha = 1) {
    const z = cam.zoom, list = P.motorways.filter(q => visibleBB(q.bb, vb) && (!onlyBridges || q.o.bridge)); ctx.globalAlpha = alpha;
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#2f2d2a'; for (const q of list) if (q.o.bridge) { ctx.lineWidth = Math.max(q.o.width + 2.6, 5 / z); ctx.stroke(q.p); }   // bridge parapets
    ctx.strokeStyle = '#3e4043'; for (const q of list) { ctx.lineWidth = Math.max(q.o.width + 0.8, 3 / z); ctx.stroke(q.p); }
    for (const q of list) { ctx.strokeStyle = '#55585c'; ctx.lineWidth = Math.max(q.o.width, 2 / z); ctx.stroke(q.p);
      if (pat.tarmac && z > 0.55) { ctx.globalAlpha = .45 * alpha; ctx.strokeStyle = pat.tarmac; ctx.stroke(q.p); ctx.globalAlpha = alpha; } }
    if (z > 0.45) {
      ctx.strokeStyle = '#a9adb1'; ctx.lineWidth = 0.5; for (const q of list) if (q.barrier) ctx.stroke(q.barrier);          // central crash barrier
      ctx.strokeStyle = '#f2f2ee'; ctx.lineWidth = Math.max(0.2, 0.35 / z); for (const q of list) for (const p of q.solid) ctx.stroke(p);
      ctx.setLineDash([2, 7]); ctx.lineWidth = Math.max(0.15, 0.3 / z); for (const q of list) for (const p of q.dashed) ctx.stroke(p); ctx.setLineDash([]);
    }
    ctx.lineCap = 'round'; ctx.globalAlpha = 1;
  }

  function drawWorld(view) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = FOREST?.night ? '#070d0a' : COLOURS.offmap; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const s = cam.zoom * devicePixelRatio;
    ctx.setTransform(s, 0, 0, s, (-cam.x * cam.zoom + canvas.clientWidth / 2) * devicePixelRatio, (-cam.y * cam.zoom + canvas.clientHeight / 2) * devicePixelRatio);
    const [vx0, vy0] = screenToWorld(0, 0), [vx1, vy1] = screenToWorld(canvas.clientWidth, canvas.clientHeight);
    vb = [vx0 - 30, vy0 - 30, vx1 + 30, vy1 + 30];
    const z = cam.zoom, detail = z > 0.55, fine = z > 1.2;
    const b = map.bounds; ctx.save(); ctx.beginPath(); ctx.rect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); ctx.clip();   // nothing is drawn outside the generated area
    ctx.fillStyle = pat.grass || COLOURS.ground; ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    if (pat.grass) { ctx.fillStyle = 'rgba(190,200,150,.5)'; ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); }
    if (FOREST) { ctx.fillStyle = FOREST.ground; ctx.globalAlpha = FOREST.night ? 0.93 : 0.82; ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); ctx.globalAlpha = 1; }
    // Land use: biggest first so small areas sit on top. Fields get textures with a random furrow direction.
    for (const q of P.areas) {
      if (!visibleBB(q.bb, vb)) continue; const a = q.o, st = AREA_STYLE[a.kind]; if (!st) continue;
      if (a.kind === 'farmland' && fieldPats.length && detail) {
        const k = a.field % FIELD_TEX.length, base = fieldPats[FIELD_TEX[k] % fieldPats.length];
        base.setTransform(new DOMMatrix().rotate(hash(a.id) * 180).scale(M_PER_PX.field)); ctx.fillStyle = base; ctx.fill(q.p);
      } else { ctx.fillStyle = a.kind === 'farmland' ? FIELD_FLAT[a.field % FIELD_FLAT.length] : (a.kind === 'meadow' ? ['#a9c585', '#9cbb7c', '#b4c98f'][a.field % 3] : st[0]); ctx.fill(q.p);
        if (detail && pat.paving && URBAN.has(a.kind)) { ctx.globalAlpha = a.kind === 'industrial' ? 0.5 : 0.35; ctx.fillStyle = pat.paving; ctx.fill(q.p); ctx.globalAlpha = 1; } }
    }
    ctx.fillStyle = FOREST ? FOREST.floor : '#8db57a'; for (const q of P.woods) if (visibleBB(q.bb, vb)) ctx.fill(q.p);
    ctx.fillStyle = COLOURS.farSide; for (const p of farPaths) ctx.fill(p, 'evenodd');
    if (farImg) { const G = map.farGrid, sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = true; ctx.drawImage(farImg, G.x0, G.y0, G.w * G.cell, G.h * G.cell); ctx.imageSmoothingEnabled = sm; }                 // Skerton / far bank: plain
    // Hill shading (light, grey only: it never changes the map colours).
    if (shade && view.contours) { ctx.imageSmoothingEnabled = true; ctx.drawImage(shade, dem.minX - dem.spacing / 2, dem.minY - dem.spacing / 2, dem.w * dem.spacing, dem.h * dem.spacing); }
    // Gardens and yards: plain green plots (no fences since Dec 12).
    if (z > 0.3) { ctx.fillStyle = COLOURS.garden; for (const q of P.gardens) if (visibleBB(q.bb, vb)) ctx.fill(q.p); }
    drawWater();
    // Railway land / platforms
    ctx.fillStyle = '#b7b2a6'; for (const q of P.platforms) if (visibleBB(q.bb, vb)) ctx.fill(q.p);
    ctx.fillStyle = COLOURS.road.footway; for (const q of P.roadAreas) if (visibleBB(q.bb, vb)) ctx.fill(q.p);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Bridge structures (OSM man_made=bridge outlines): under the roads, so a deck is never covered by its own slab.
    ctx.fillStyle = '#8a867d'; for (const q of P.bridgeAreas) if (visibleBB(q.bb, vb)) ctx.fill(q.p);
    // Pavements, kerb line, road surface (OSM width / lanes) with tarmac texture. Bridges are drawn separately below.
    const roads = P.roads.filter(q => visibleBB(q.bb, vb) && !q.o.bridge && !q.solid);
    for (const { o: r, p } of roads) if (r.sidewalk) { ctx.strokeStyle = '#cdc7b5'; ctx.lineWidth = r.width + (r.sidewalk === 2 ? 3.6 : 1.8); ctx.stroke(p); }
    // Main roads (tertiary and up) never get thinner than ~1.6 px on screen, so zoomed out they still read as unbroken lines.
    const major = r => roadRank(r.kind) >= 3, minMajor = 1.6 / z;
    ctx.strokeStyle = FOREST?.night ? '#23261f' : COLOURS.roadEdge; for (const { o: r, p } of roads) { ctx.lineWidth = major(r) ? Math.max(r.width + 0.7, minMajor + 0.8 / z) : r.width + 0.7; ctx.stroke(p); }
    for (const { o: r, p } of roads) {
      const tex = r.foot ? pat.paving : pat.tarmac;
      ctx.strokeStyle = FOREST?.road || roadCol(r.kind); ctx.lineWidth = major(r) ? Math.max(r.width, minMajor) : r.width; ctx.stroke(p);
      if (r.kind === 'dirt') {   // wheel ruts either side of a grassy middle
        for (const side of [-1, 1]) { ctx.strokeStyle = 'rgba(66,50,34,.45)'; ctx.lineWidth = 1; ctx.stroke(path(offsetChain(r.line, side * 1.1))); }
        continue; }
      if (tex && detail) { ctx.globalAlpha = r.foot ? 0.8 : 0.9; ctx.strokeStyle = tex; ctx.stroke(p); ctx.globalAlpha = 1; }
    }
    if (z > 1.6) { ctx.lineCap = 'butt'; ctx.setLineDash([2.5, 4]); ctx.strokeStyle = 'rgba(245,245,235,.8)'; ctx.lineWidth = 0.25;
      for (const { o: r, p } of roads) if (!r.foot && !r.oneway && r.lanes >= 2 && r.width >= 5 && r.kind !== 'service') ctx.stroke(p);
      ctx.setLineDash([]); ctx.lineCap = 'round'; }
    // Railways: ballast bed, sleepers, two running rails, overhead-line masts; lineside fences. (Bridges: bridge pass.)
    const rails = P.rails.filter(q => visibleBB(q.bb, vb) && !q.o.bridge);
    const drawRails = list => { for (const q of list) { const r = q.o, p = q.p, w = r.kind === 'tram' ? 2.2 : r.service ? 3.0 : 3.8;
      ctx.strokeStyle = '#857e73'; ctx.lineWidth = w + 0.8; ctx.stroke(p);
      ctx.strokeStyle = '#a59d90'; ctx.lineWidth = w; ctx.stroke(p);
      if (z > 0.9) { ctx.lineCap = 'butt'; ctx.setLineDash([0.26, 0.36]); ctx.strokeStyle = '#6e5c49'; ctx.lineWidth = 2.6; ctx.stroke(p); ctx.setLineDash([]);
        ctx.strokeStyle = '#38393c'; ctx.lineWidth = Math.max(0.13, 0.45 / z); ctx.stroke(q.d.left); ctx.stroke(q.d.right); ctx.lineCap = 'round'; }
      else { ctx.strokeStyle = '#3d3d40'; ctx.lineWidth = Math.max(0.6, 1.1 / z); ctx.stroke(p); }
      if (q.d.masts && z > 1.1) { ctx.fillStyle = '#4a4c50'; ctx.strokeStyle = '#4a4c50'; ctx.lineWidth = 0.15; ctx.fill(q.d.masts); ctx.stroke(q.d.masts); } } };
    drawRails(rails);
    // Lineside fences: a steel palisade (soldiers can't climb it). Dark steel line, a lighter top rail, posts every 2.75 m.
    if (z > 0.25) { const fq = P.railFences.filter(q => visibleBB(q.bb, vb));
      ctx.strokeStyle = '#2f363b'; ctx.lineWidth = Math.max(0.35, 1.8 / z); for (const q of fq) ctx.stroke(q.p);
      if (z > 0.9) { ctx.strokeStyle = '#9aa4ab'; ctx.lineWidth = 0.12; for (const q of fq) ctx.stroke(q.p);
        ctx.strokeStyle = '#1f2427'; ctx.setLineDash([0.4, 2.35]); ctx.lineWidth = 0.75; ctx.lineCap = 'butt'; for (const q of fq) ctx.stroke(q.p); ctx.setLineDash([]); ctx.lineCap = 'round'; } }
    drawBridges();
    if (view.contours) {
      ctx.lineCap = 'round'; for (const c of contours) { ctx.strokeStyle = c.major ? 'rgba(200,30,25,.7)' : 'rgba(210,45,35,.42)'; ctx.lineWidth = (c.major ? 1.3 : 0.8) / cam.zoom; ctx.stroke(c.p); }
    }
    // Walls and fences: sandstone, brick, retaining walls (darker, a shadow on the low side), railings and wooden fences.
    if (z > 0.35) for (const [kind, st] of Object.entries(WALL_STYLE)) { const qs = P.walls[kind].filter(q => visibleBB(q.bb, vb)); if (!qs.length) continue;
      ctx.lineCap = 'butt'; ctx.strokeStyle = st.edge; ctx.lineWidth = Math.max(st.w + 0.12, (st.min + 0.5) / z); for (const q of qs) ctx.stroke(q.p);
      ctx.strokeStyle = st.col; ctx.lineWidth = Math.max(st.w, st.min / z); for (const q of qs) ctx.stroke(q.p);
      if (st.posts && z > 1.2) { ctx.strokeStyle = st.edge; ctx.setLineDash([0.18, st.posts]); ctx.lineWidth = st.w * 2.4; for (const q of qs) ctx.stroke(q.p); ctx.setLineDash([]); }
      if (st.coping && z > 1.2) { ctx.strokeStyle = st.coping; ctx.lineWidth = st.w * 0.35; for (const q of qs) ctx.stroke(q.p); }
      ctx.lineCap = 'round'; }
    // Hedges (real and field hedgerows)
    if (detail) {
      ctx.strokeStyle = COLOURS.hedge; ctx.lineWidth = 1.6; for (const q of P.hedges) if (visibleBB(q.bb, vb)) ctx.stroke(q.p);
      if (assets.hedge && fine) {
        const hw = assets.hedge.width * M_PER_PX.hedge, hh = assets.hedge.height * M_PER_PX.hedge * 1.6;
        for (const q of P.hedges) { if (!visibleBB(q.bb, vb)) continue; const hd = q.o;
          for (let i = 1; i < hd.line.length; i++) {
            const [ax, ay] = hd.line[i - 1], [bx, by] = hd.line[i]; const len = Math.hypot(bx - ax, by - ay), ang = Math.atan2(by - ay, bx - ax);
            const n = Math.max(1, Math.ceil(len / (hw * 0.8)));
            for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; ctx.save(); ctx.translate(ax + (bx - ax) * t, ay + (by - ay) * t); ctx.rotate(ang); ctx.drawImage(assets.hedge, -len / n * 0.6, -hh / 2, len / n * 1.2, hh); ctx.restore(); }
          } }
      }
    }
    // Buildings: paved surround in towns, a height shadow, then the roof in its real-life colour.
    const vis = []; P.buildings.forEach((q, i) => { if (visibleBB(q.bb, vb)) vis.push(i); });
    if (fine) { ctx.fillStyle = 'rgba(30,25,20,.22)'; for (const i of vis) { const q = P.buildings[i]; if (q.o.far) continue; const k = Math.min(q.o.levels, 8) * 0.45; ctx.save(); ctx.translate(k, k); ctx.fill(q.p); ctx.restore(); } }
    for (const i of vis) {
      const { o: b, p } = P.buildings[i];
      ctx.fillStyle = b.roof || '#7d7d7a'; ctx.fill(p);
      if (detail && !b.far) { ctx.strokeStyle = 'rgba(40,35,30,.8)'; ctx.lineWidth = 0.5; ctx.stroke(p); }
    }
    // Terraces: the party walls between houses, then doors on the walls (zoomed in).
    if (z > 0.9) { ctx.strokeStyle = 'rgba(35,30,28,.75)'; ctx.lineWidth = 0.3; for (const i of vis) { const q = P.buildings[i]; if (q.split) ctx.stroke(q.split); } }
    if (z > 1.5) { ctx.lineCap = 'butt';
      // windows are not drawn on the map: only on a house you tapped or one your troops are in (see draw)
      ctx.strokeStyle = COLOURS.door; ctx.lineWidth = 0.7; for (const i of vis) { const q = P.buildings[i]; if (q.door) ctx.stroke(q.door); }
      ctx.strokeStyle = COLOURS.roller; for (const i of vis) { const q = P.buildings[i]; if (q.roller) ctx.stroke(q.roller); }
      ctx.lineCap = 'round'; }
    // Trees on top (canopies overhang): simple round canopies, an edge line when zoomed in.
    ctx.fillStyle = COLOURS.tree; ctx.strokeStyle = COLOURS.treeEdge; ctx.lineWidth = 0.3;
    if (FOREST) drawForest();
    else if (z > 0.35) {
      const blob = new Path2D(), k = fine ? 1 : 1.4;
      for (const t of treeList) {
        if (t.x < vb[0] || t.x > vb[2] || t.y < vb[1] || t.y > vb[3]) continue;
        const rr = t.r * k; blob.moveTo(t.x + rr, t.y); blob.arc(t.x, t.y, rr, 0, 6.2832);
      }
      ctx.fill(blob); if (fine) ctx.stroke(blob);
    }
    // Off-map: beyond the river and the M6 (mask everything outside the playable boundary), then the river on top.
    for (const bd of (map.boundary || []).filter(x => x.void !== false)) { ctx.beginPath(); ctx.rect(b.minX - 5000, b.minY - 5000, (b.maxX - b.minX) + 10000, (b.maxY - b.minY) + 10000); bd.poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fillStyle = COLOURS.offmap; ctx.fill('evenodd'); }
    ctx.save(); ctx.beginPath(); ctx.rect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); ctx.clip();
    drawMotorways(); drawBridges();   // the M6 is drawn whole, top to bottom of the map, on top of the blank side
    ctx.restore(); ctx.restore();
    // No map labels (by request): names show in the hover tooltip only.
  }

  // Map grid: 1 km squares numbered from the map's south-west corner (like an OS map), finer lines as you zoom in.
  function drawGrid() {
    const B0 = map.bounds, G0 = map.grid || { x0: B0.minX, y0: B0.maxY }, B = { minX: G0.x0, maxY: G0.y0 }, z = cam.zoom, W = canvas.clientWidth, H = canvas.clientHeight;
    const minor = [25, 50, 100, 250, 500, 1000].find(sp => sp * z >= 70) || 1000, major = minor >= 1000 ? 5000 : 1000;
    const [wx0, wy0] = screenToWorld(0, 0), [wx1, wy1] = screenToWorld(W, H);
    const x0 = Math.max(B0.minX, wx0), x1 = Math.min(B0.maxX, wx1), y0 = Math.max(B0.minY, wy0), y1 = Math.min(B0.maxY, wy1);   // B = grid origin (full map's south-west corner)
    if (x0 >= x1 || y0 >= y1) return;
    ctx.save(); ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const lines = (isMajor) => { ctx.beginPath();
      for (let gx = Math.ceil((x0 - B.minX) / minor) * minor; B.minX + gx <= x1; gx += minor) { if ((Math.abs(gx % major) < 1e-6) !== isMajor) continue; const sx = Math.round(worldToScreen(B.minX + gx, 0)[0]) + 0.5; ctx.moveTo(sx, worldToScreen(0, y0)[1]); ctx.lineTo(sx, worldToScreen(0, y1)[1]); }
      for (let gy = Math.ceil((B.maxY - y1) / minor) * minor; B.maxY - gy >= y0; gy += minor) { if ((Math.abs(gy % major) < 1e-6) !== isMajor) continue; const sy = Math.round(worldToScreen(0, B.maxY - gy)[1]) + 0.5; ctx.moveTo(worldToScreen(x0, 0)[0], sy); ctx.lineTo(worldToScreen(x1, 0)[0], sy); }
      ctx.stroke(); };
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(25,35,50,.16)'; lines(false);
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(25,35,50,.38)'; lines(true);
    // Label the local cells directly. At low zoom label only the larger divisions.
    const step = [100, 200, 500, 1000, 2000].find(m => m % minor === 0 && m * z >= 145) || 2000;
    ctx.font = '600 11px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.strokeStyle = 'rgba(255,254,238,.8)'; ctx.lineWidth = 3; ctx.fillStyle = 'rgba(35,54,65,.85)';
    for (let e = Math.ceil((x0 - B.minX) / step) * step; B.minX + e < x1; e += step) {
      for (let n = Math.ceil((B.maxY - y1) / step) * step; B.maxY - n > y0; n += step) {
        const x = B.minX + e, y = B.maxY - n, [sx, sy] = worldToScreen(x, y);
        const ref = gridRef(map, x + 1, y - 1);
        ctx.strokeText(ref, sx + 5, sy - 4); ctx.fillText(ref, sx + 5, sy - 4);
      }
    }
    // Grid numbers along the left and bottom of the screen: km east and north of the map's south-west corner.
    const fmt = m => minor >= 1000 ? String(Math.round(m / 1000)).padStart(2, '0') : (m / 1000).toFixed(minor % 100 === 0 ? 1 : minor % 50 === 0 ? 2 : 3) + (Math.abs(m % 1000) < 1e-6 ? ' km' : '');
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    const tag = (text, x, y, align) => { ctx.textAlign = align; const w = ctx.measureText(text).width + 6; ctx.fillStyle = 'rgba(245,243,235,.85)'; ctx.fillRect(align === 'center' ? x - w / 2 : x, y - 8, w, 16); ctx.fillStyle = '#26303a'; ctx.fillText(text, align === 'center' ? x : x + 3, y); };
    const by = Math.min(H - 60, worldToScreen(0, y1)[1] - 12), lx = Math.max(4, worldToScreen(x0, 0)[0] + 4);
    for (let gx = Math.ceil((x0 - B.minX) / minor) * minor; B.minX + gx <= x1; gx += minor) tag(fmt(gx), worldToScreen(B.minX + gx, 0)[0], by, 'center');
    for (let gy = Math.ceil((B.maxY - y1) / minor) * minor; B.maxY - gy >= y0; gy += minor) { const sy = worldToScreen(0, B.maxY - gy)[1]; if (sy > 60 && sy < by - 18) tag(fmt(gy), lx, sy, 'left'); }
    ctx.restore();
  }

  // The map itself is drawn into a cached picture and only redrawn when the camera moves; units, shots and
  // highlights are drawn on top every frame. (Redrawing 20,000 buildings 60 times a second would not keep up.)
  function draw(state, view) {
    const { selected, visible, hoverBuilding, box, team, seenDead } = view;
    state=preparationMap(state,team);
    const key = [cam.x.toFixed(2), cam.y.toFixed(2), cam.zoom.toFixed(4), canvas.width, canvas.height, !!view.contours].join();
    if (key !== worldKey || !worldCanvas) {
      if (!worldCanvas) worldCanvas = document.createElement('canvas');
      if (worldCanvas.width !== canvas.width || worldCanvas.height !== canvas.height) { worldCanvas.width = canvas.width; worldCanvas.height = canvas.height; }
      ctx = worldCanvas.getContext('2d'); drawWorld(view); ctx = mainCtx; worldKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(worldCanvas, 0, 0);
    const sc = cam.zoom * devicePixelRatio;
    ctx.setTransform(sc, 0, 0, sc, (-cam.x * cam.zoom + canvas.clientWidth / 2) * devicePixelRatio, (-cam.y * cam.zoom + canvas.clientHeight / 2) * devicePixelRatio);
    // Highlights: building under the cursor, and buildings holding a selected soldier.
    const occupied = new Set(state.units.filter(u => selected.has(u.id) && u.alive && u.building != null).map(u => u.building));
    for (const i of occupied) { const q = P.buildings[i]; if (!q) continue; ctx.fillStyle = 'rgba(240,230,205,.8)'; ctx.fill(q.p); ctx.strokeStyle = '#2a5cb8'; ctx.lineWidth = 1.6 / cam.zoom * 2; ctx.stroke(q.p); }
    if (view.house != null && P.buildings[view.house]) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.min(0.4, 2.4 / cam.zoom); ctx.stroke(P.buildings[view.house].p); }
    // Windows (and doors) only on the house you tapped and the buildings your own troops are in.
    const room=view.planning?.room;
    if (room?.building!=null && P.buildings[room.building]) {
      const shape=P.buildings[room.building].p;
      ctx.fillStyle='#f8edcedd'; ctx.fill(shape); ctx.lineWidth=3/cam.zoom;
      ctx.strokeStyle='#145963'; ctx.stroke(shape);
    }
    const showWin = new Set(state.units.filter(u => u.team === team && u.alive && u.building != null).map(u => u.building));
    if (view.house != null) showWin.add(view.house);
    if (room?.building!=null) showWin.add(room.building);
    if (cam.zoom > 0.9 && showWin.size) { ctx.lineCap = 'butt';
      for (const i of showWin) { const q = P.buildings[i]; if (!q) continue;
        if (q.win) { ctx.strokeStyle = COLOURS.window; ctx.lineWidth = 0.6; ctx.stroke(q.win); }
        if (q.door) { ctx.strokeStyle = COLOURS.door; ctx.lineWidth = 0.8; ctx.stroke(q.door); }
        if (q.roller) { ctx.strokeStyle = COLOURS.roller; ctx.lineWidth = 0.8; ctx.stroke(q.roller); } }
      ctx.lineCap = 'round'; }
    if (hoverBuilding != null && P.buildings[hoverBuilding]) { ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1.6 / cam.zoom * 2; ctx.stroke(P.buildings[hoverBuilding].p); }
    drawTracks(view.tracks || []);
    drawCraters(state.craters || []);
    drawOpenings(state);
    for (const a of state.aircraft) {
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(a.vy, a.vx));
      ctx.fillStyle = COLOURS[a.team]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 / cam.zoom;
      const r = Math.max(5, 9 / cam.zoom);
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r, -r); ctx.lineTo(-r / 2, 0); ctx.lineTo(-r, r);
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    const overlay=view.planning?.coverage;
    if(overlay) {
      const {layer,left,top,step}=overlay;
      ctx.save();ctx.globalAlpha=.44;ctx.imageSmoothingEnabled=false;
      ctx.drawImage(layer,left,top,layer.width*step,layer.height*step);ctx.restore();
    }
    drawInvasion(state, team); drawScenario(state); drawBases(state, team); drawCrates(state,team,room); drawBridgeSel(view.bridge); drawRally(view.rally);
    drawJobs(view.jobs || [], view.drawLine);
    drawPlans(state,view.planning,team,view.logistics);
    drawWire(state.wire || []); drawMines((state.mines || []).filter(m => m.team === team));
    if (FOREST?.night) drawNight();
    if (view.grid) drawGrid();
    // Shots. A hidden enemy's shot (Dec 17): only the last few metres of the round's flight show, so it points the way
    // it came from without giving the shooter away.
    tracers.update(state.effects, state.paused, e => { if (e.kind !== 'shot' || e.team === team || e.src == null || visible.has(e.src) || state.scenario?.guide) return [[e.ax, e.ay], false];
      const L = Math.hypot(e.ax - e.bx, e.ay - e.by), k = Math.min(1, 18 / Math.max(1, L)); return [[e.bx + (e.ax - e.bx) * k, e.by + (e.ay - e.by) * k], true]; });
    for (const e of state.effects) {
      if (['toss', 'crew', 'shot', 'cannon', 'launch'].includes(e.kind)) continue;   // drawn further down, with the smoke or as tracers
      if (e.kind === 'intercept') {
        ctx.save(); ctx.globalAlpha = e.ttl; ctx.strokeStyle = e.success ? '#4ee4ff' : '#e39542';
        ctx.lineWidth = 3 / cam.zoom; ctx.beginPath(); ctx.arc(e.ax, e.ay, (2 - e.ttl) * 12 / cam.zoom, 0, 7); ctx.stroke();
        ctx.restore(); continue;
      }
      if (e.kind === 'blast') { if (e.ttl > e.show) continue; const t = 1 - e.ttl / e.show, sc = e.scale || (e.big ? 2 : 1), r = (1.5 + t * 6) * sc;   // grenade burst (a tank round: twice the size, a 105 mm shell: three times)
        if (sc >= 3) { const g = ctx.createRadialGradient(e.ax, e.ay, 0, e.ax, e.ay, r * 1.5), dust = e.water ? '220,235,245' : '120,105,85';   // a shell: dust (or spray) thrown up round the flash
          g.addColorStop(0, `rgba(${dust},${0.7 * (1 - t)})`); g.addColorStop(1, `rgba(${dust},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.ax, e.ay, r * 1.5, 0, 7); ctx.fill(); }
        ctx.fillStyle = e.water ? `rgba(235,245,255,${0.85 * (1 - t)})` : `rgba(255,${Math.round(200 - t * 120)},60,${0.85 * (1 - t) * (sc >= 3 ? Math.max(0, 1 - t * 2) : 1)})`; ctx.beginPath(); ctx.arc(e.ax, e.ay, sc >= 3 ? r * 0.6 : r, 0, 7); ctx.fill();
        ctx.strokeStyle = `rgba(60,50,40,${0.6 * (1 - t)})`; ctx.lineWidth = 0.6; ctx.stroke(); continue; }
      if (e.kind === 'artillery') { const t = 1 - e.ttl / 0.6, d = e.dir || 0, k = e.scale || 1;   // the gun firing: muzzle flash and a puff of smoke (a mortar: up, smaller)
        ctx.fillStyle = `rgba(255,225,130,${Math.max(0, 0.95 - t * 3)})`; ctx.beginPath(); ctx.arc(e.ax + Math.cos(d) * 1.5 * k, e.ay + Math.sin(d) * 1.5 * k, 2.2 * k, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(200,200,195,${0.6 * (1 - t)})`; ctx.beginPath(); ctx.arc(e.ax + Math.cos(d) * (2 + t * 5) * k, e.ay + Math.sin(d) * (2 + t * 5) * k, (2 + t * 4) * k, 0, 7); ctx.fill(); continue; }
      if (e.kind === 'trail') { const t = 1 - e.ttl / e.life, L = Math.hypot(e.bx - e.ax, e.by - e.ay) || 1, nx = -(e.by - e.ay) / L, ny = (e.bx - e.ax) / L;   // a rocket's smoke trail: thickens, drifts and fades
        const age = e.life - e.ttl, reach = e.fly ? Math.min(1, age / e.fly) : 1, n = Math.max(2, Math.min(120, Math.round(L * reach / 2))), w = 1.1 + t * 3.5; ctx.fillStyle = `rgba(232,232,226,${0.7 * (1 - t) ** 1.2})`; ctx.beginPath();
        for (let i = 0; i <= n; i++) { const k = i / n * reach, wob = Math.sin(k * 9 + e.id) * t * 2.5, x = e.ax + (e.bx - e.ax) * k + nx * wob, y = e.ay + (e.by - e.ay) * k + ny * wob; ctx.moveTo(x + w, y); ctx.arc(x, y, w * (0.6 + 0.4 * k), 0, 7); }
        ctx.fill(); continue; }
    }
    // Where your side believes enemy fire is coming from (intel.js): a dashed ring with a question mark, fading as the
    // report gets old. A rough area, not a position.
    for (const a of (!state.scenario?.guide && state.intel && state.intel[team]) || []) {
      const age = state.time - a.t; if (age >= 40) continue;
      const al = Math.max(0, 1 - age / 40);
      ctx.save(); ctx.setLineDash([2.5, 2]); ctx.strokeStyle = `rgba(214,58,40,${0.85 * al})`; ctx.fillStyle = `rgba(214,58,40,${0.10 * al})`; ctx.lineWidth = Math.max(0.35, 1.6 / cam.zoom);
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      const fs = Math.max(3, Math.min(a.r * 0.9, 16 / cam.zoom)); ctx.font = `bold ${fs}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = `rgba(214,58,40,${0.9 * al})`; ctx.fillText('?', a.x, a.y);
      ctx.restore();
    }
    // Orders for selected units.
    ctx.setLineDash([2, 2]); ctx.strokeStyle = 'rgba(42,92,184,.8)'; ctx.lineWidth = 0.5;
    for (const u of state.units) if (selected.has(u.id) && u.path.length && u.kind !== 'tank') { ctx.beginPath(); ctx.moveTo(u.x, u.y); for (const [x, y] of u.path) ctx.lineTo(x, y); ctx.stroke(); }
    ctx.setLineDash([]);
    // View zones of teams that have finished moving (each man's 120 degree arc, cut short by what blocks his view).
    for (const c of view.cones || []) { ctx.fillStyle = c.sel ? 'rgba(255,248,200,.16)' : 'rgba(255,248,200,.08)'; ctx.beginPath(); c.poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
      if (c.sel) { ctx.strokeStyle = 'rgba(255,240,170,.35)'; ctx.lineWidth = 1 / cam.zoom; ctx.stroke(); } }
    // Scenarios: one plain sector per squad, and the kill zones (drag the middle to move, a corner to size).
    for (const q of view.sectors || []) { const col = q.red ? '200,50,30' : '214,228,240'; ctx.beginPath(); if (q.pts) q.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); else { ctx.moveTo(q.x, q.y); ctx.arc(q.x, q.y, q.r, q.a - q.half, q.a + q.half); } ctx.closePath();
      ctx.fillStyle = `rgba(${col},${q.sel ? 0.2 : 0.1})`; ctx.fill(); ctx.strokeStyle = `rgba(${col},${q.sel ? 0.9 : 0.45})`; ctx.lineWidth = 1.5 / cam.zoom; ctx.stroke(); }
    for (const z of view.zones || []) { const k = 1 / cam.zoom; ctx.beginPath(); ctx.rect(z.x - z.hw, z.y - z.hh, z.hw * 2, z.hh * 2); ctx.fillStyle = z.picked ? 'rgba(214,60,40,.28)' : 'rgba(214,120,30,.16)'; ctx.fill(); ctx.strokeStyle = z.picked ? '#ff5a3c' : '#f0a050'; ctx.lineWidth = (z.picked ? 4 : 2.5) * k; ctx.stroke();
      ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(20,30,20,.75)'; ctx.fillStyle = '#ffe3c2'; const ty = z.y - Math.min(z.hh * 0.55, 24 * k + 6); ctx.strokeText('KILL ZONE', z.x, ty); ctx.fillText('KILL ZONE', z.x, ty);
      if (z.edit) for (const [i, j] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.arc(z.x + i * z.hw, z.y + j * z.hh, 7 * k, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#c86a14'; ctx.lineWidth = 2.5 * k; ctx.stroke(); } }
    // Focus areas: watch (ambush) in blue, suppress in red, with a line from the team.
    // While placing smoke: how far each man with a smoke grenade can throw.
    if ((view.throwRings || []).length) { const k = 1 / cam.zoom; ctx.strokeStyle = 'rgba(90,90,90,.55)'; ctx.lineWidth = 1.2 * k; ctx.setLineDash([3 * k, 3 * k]);
      for (const [x, y, rr] of view.throwRings) { ctx.beginPath(); ctx.arc(x, y, rr || view.smokeR, 0, 7); ctx.stroke(); } ctx.setLineDash([]); }
    for (const f of view.focus || []) { const k = 1 / cam.zoom, col = f.bad ? '210,40,30' : f.mode === 'fire' ? '225,115,20' : f.mode === 'supply' ? '130,95,40' : f.mode === 'smoke' ? '95,95,95' : f.mode === 'suppress' ? '200,50,30' : '40,110,210';
      ctx.fillStyle = `rgba(${col},${f.sel ? 0.18 : 0.08})`; ctx.strokeStyle = `rgba(${col},${f.sel ? 0.9 : 0.5})`; ctx.lineWidth = 2 * k; ctx.setLineDash([6 * k, 4 * k]);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill(); ctx.stroke();
      if (f.mode === 'fire' && f.spread > f.r + 1) { ctx.fillStyle = `rgba(${col},${f.sel ? 0.07 : 0.04})`; ctx.lineWidth = 1.2 * k; ctx.setLineDash([3 * k, 5 * k]); ctx.beginPath(); ctx.ellipse(f.x, f.y, f.spread, f.across, f.angle, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); ctx.setLineDash([6 * k, 4 * k]); ctx.lineWidth = 2 * k; }   // possible impacts
      if (f.c) { ctx.lineWidth = 1.2 * k; ctx.beginPath(); ctx.moveTo(f.c[0], f.c[1]); ctx.lineTo(f.x, f.y); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(${col},1)`; ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(f.mode === 'passengers' ? 'DROP OFF' : f.mode === 'supply' ? (f.bad ? (['infantry', 'cram', 'supplies', 'mines', 'traps'].includes(f.ammo) ? 'NO ROAD HERE' : `TOO FAR FROM A GUN`) : `DROP CRATES (${{ traps: 'TANK TRAPS', sandbags: 'SANDBAGS', infantry: 'INFANTRY', cram: 'C-RAM', smoke: 'SMOKE', wire: 'BARBED WIRE', supplies: 'SUPPLIES', mines: 'AT MINES' }[f.ammo] || 'HE'})`) : f.mode === 'fire' ? (f.bad ? 'TOO CLOSE' : `GRID ${gridRef(map, f.x, f.y)} · ${f.n} rd${f.n === 1 ? '' : 's'}`) : f.mode === 'smoke' ? (f.bad ? 'CAN\'T THROW THERE' : `SMOKE${f.n > 1 ? ' ×' + f.n : ''}`) : f.mode === 'suppress' ? 'SUPPRESS' : 'WATCH', f.x, f.y);
      if (f.mode === 'fire' && !f.bad) { ctx.font = `bold ${10 * k}px system-ui`; ctx.fillText(!f.spotter ? 'NO SPOTTER' : f.corrected ? `OBSERVED: ${f.spotter}` : 'WATCHED · awaiting first impact', f.x, f.y - 14 * k);
        if (f.danger) ctx.fillText('DANGER CLOSE: own troops near', f.x, f.y + 14 * k); } }
    // The tank's route: a line of dots (drag one to bend the route), bigger dots for the player's own route points; red if impossible.
    for (const rt of view.routes || []) { const k = 1 / cam.zoom, col = rt.bad ? '210,40,30' : '40,100,200';
      for (const [x, y] of rt.dots) { ctx.fillStyle = `rgba(${col},.9)`; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.2 * k; ctx.beginPath(); ctx.arc(x, y, 3.5 * k, 0, 7); ctx.fill(); ctx.stroke(); }
      for (const [x, y] of rt.via) { ctx.fillStyle = '#fff'; ctx.strokeStyle = `rgba(${col},1)`; ctx.lineWidth = 2.5 * k; ctx.beginPath(); ctx.arc(x, y, 7 * k, 0, 7); ctx.fill(); ctx.stroke(); } }
    // Placement markers (Firefight-style): a blue band through the formation, the buildings it puts men into,
    // each man's place, end handles (drag to stretch / swing), a middle handle (drag to move) and a facing arrow.
    for (const m of view.marks || []) {
      const k = 1 / cam.zoom, fx = Math.cos(m.facing), fy = Math.sin(m.facing), a = m.active ? 1 : 0.75;
      ctx.fillStyle = `rgba(70,140,230,${0.42 * a})`; ctx.strokeStyle = `rgba(40,100,200,${0.9 * a})`; ctx.lineWidth = 1.5 * k;
      for (const bi of m.buildings || []) { const poly = map.buildings[bi].poly; ctx.beginPath(); poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      if (m.tank) {   // a tank's marker: its outline where it will stop, a middle handle and the facing arrow (red when impossible)
        const [tx, ty] = m.targets[0], hl = (m.vlen || TANK_LEN) / 2, hw = (m.vwid || TANK_WID) / 2;
        ctx.save(); ctx.translate(tx, ty); ctx.rotate(m.facing); ctx.fillStyle = m.bad ? `rgba(220,70,60,${0.35 * a})` : `rgba(70,140,230,${0.3 * a})`; ctx.strokeStyle = m.bad ? `rgba(190,30,25,${0.9 * a})` : `rgba(40,100,200,${0.9 * a})`; ctx.lineWidth = 1.5 * k;
        ctx.fillRect(-hl, -hw, 2 * hl, 2 * hw); ctx.strokeRect(-hl, -hw, 2 * hl, 2 * hw); ctx.restore();
      } else {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = `rgba(70,140,235,${0.38 * a})`; ctx.lineWidth = Math.max(2.6, Math.min(m.spacing * 1.1, 6), 16 * k);
      if (!m.ends.length) { ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x, m.y); ctx.stroke(); } else {   // one man on his own: nothing to stretch
      ctx.beginPath(); ctx.moveTo(...m.ends[1]); if (m.formation === 'arrow' || m.formation === 'double') m.band.forEach(p => ctx.lineTo(...p)); ctx.lineTo(...m.ends[0]); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = k; ctx.setLineDash([3 * k, 3 * k]);
      m.targets.forEach(([tx, ty], i) => { const [sx, sy] = m.slots[i]; if (Math.hypot(tx - sx, ty - sy) > 0.5) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke(); } });
      ctx.setLineDash([]);
      const white = state.scenario && !state.scenario.guide; ctx.strokeStyle = white ? '#fff' : '#ffd23a'; ctx.fillStyle = white ? 'rgba(255,255,255,.3)' : 'rgba(255,210,58,.4)'; ctx.lineWidth = 1.5 * k;   // Ambush: no golden circles (Yusuf, Jan 2)
      for (const [x, y] of m.targets) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.7, 4 * k), 0, 7); ctx.fill(); ctx.stroke(); }
      }
      // handles
      const hr = 8 * k, HC = m.bad ? '190,30,25' : '40,100,200';
      for (const [ex, ey] of m.ends) { ctx.fillStyle = `rgba(${HC},.85)`; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.arc(ex, ey, hr, 0, 7); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(ex, ey, hr * 0.5, 0.6, 5.2); ctx.stroke();                    // a turn-and-stretch symbol
        const tx = ex + Math.cos(5.2) * hr * 0.5, ty = ey + Math.sin(5.2) * hr * 0.5; ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(tx + hr * 0.38, ty + hr * 0.05); ctx.lineTo(tx - hr * 0.1, ty - hr * 0.35); ctx.lineTo(tx - hr * 0.12, ty + hr * 0.3); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = `rgba(${HC},.95)`; ctx.beginPath(); ctx.arc(m.x, m.y, hr * 0.8, 0, 7); ctx.fill(); ctx.stroke();
      const [axx, ayy] = m.arrow, L = hr * 1.6;
      ctx.strokeStyle = `rgba(${HC},.9)`; ctx.lineWidth = 4 * k; ctx.beginPath(); ctx.moveTo(m.x + fx * hr, m.y + fy * hr); ctx.lineTo(axx - fx * L * 0.5, ayy - fy * L * 0.5); ctx.stroke();
      ctx.fillStyle = `rgba(${HC},.95)`; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * k;
      ctx.beginPath(); ctx.moveTo(axx + fx * L, ayy + fy * L); ctx.lineTo(axx - fy * L * 0.8 - fx * L * 0.4, ayy + fx * L * 0.8 - fy * L * 0.4); ctx.lineTo(axx + fy * L * 0.8 - fx * L * 0.4, ayy - fx * L * 0.8 - fy * L * 0.4); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Units: simple counters (a disc in the team colour, a tick showing which way the soldier faces).
    const r = Math.max(0.9, 6 / cam.zoom);
    // Under cover: a unit on the ground under a bridge deck, or under trees, is drawn first and the deck or the
    // canopy is drawn again over it (see-through), so it is plain to see that it is underneath; then everyone else.
    const shown = state.units.filter(u => !u.mounted && !u.casualty &&
      !(room?.building!=null && u.building===room.building && u.floor!==room.floor) && (u.team === team || visible.has(u.id) || (u.alive && state.scenario?.guide) || (seenDead && seenDead.has(u.id))));
    const poses = new Map(), gestures = [];
    if (cam.zoom >= 3) for (const gun of shown) {
      if (gun.wpn !== 'l118' || !gun.alive || gun.deploy !== 'ready') continue;
      const m = gun.mission, flash = state.time - gun.lastShot;
      if (flash >= 0.45 && (!m?.laid || m.cd > 5 || m.waiting || m.noCrew)) continue;
      const crew = shown.filter(c => c.vehicle === gun.id && c.atGun && c.alive && !c.broken && c.sup < 65);
      if (crew.length < 3) continue;
      const [caller, loader, passer] = crew;
      const cd = flash < 0.45 ? -flash : m.cd;
      const phase = (start, end) => Math.min(1, Math.max(0, (start - cd) / (start - end)));
      const reach = (c, to, t) => {
        const a = Math.atan2(to.y - c.y, to.x - c.x);
        const length = t * Math.min(1.35, Math.hypot(to.x - c.x, to.y - c.y) * 0.36);
        const pose = { ...c, x: c.x + length * Math.cos(a), y: c.y + length * Math.sin(a), facing: a };
        poses.set(c.id, pose);
        return pose;
      };
      const pass = phase(5, 3), load = phase(3, 1.65), fire = phase(1.1, 0);
      const a = reach(passer, loader, Math.sin(pass * Math.PI));
      const b = reach(loader, gun, Math.sin(load * Math.PI));
      const c = reach(caller, gun, Math.sin(fire * Math.PI * .7) * (1 - phase(0, -.45)));
      gestures.push(() => {
        ctx.save(); ctx.lineCap = 'round';
        if (cd > 1.65) {
          const from = cd > 3 ? a : b, to = cd > 3 ? b : gun, t = cd > 3 ? pass : load;
          const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t - .55 * Math.sin(t * Math.PI);
          ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
          ctx.strokeStyle = '#392b17'; ctx.lineWidth = .78; ctx.beginPath(); ctx.moveTo(-.55, 0); ctx.lineTo(.55, 0); ctx.stroke();
          ctx.strokeStyle = '#ffcd60'; ctx.lineWidth = .48; ctx.stroke(); ctx.restore();
        }
        const actor = cd > 3 ? a : cd > 1.1 ? b : c;
        const label = cd > 3 ? 'PASS' : cd > 1.1 ? 'LOAD' : 'FIRE!';
        if (actor === c) {
          ctx.strokeStyle = '#ffcf54'; ctx.lineWidth = .35; ctx.beginPath(); ctx.moveTo(c.x, c.y);
          ctx.lineTo(c.x + Math.cos(c.facing - fire) * 1.9, c.y + Math.sin(c.facing - fire) * 1.9); ctx.stroke();
        }
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.font = `bold ${11 / cam.zoom}px system-ui`;
        ctx.strokeStyle = '#23291e'; ctx.lineWidth = 3 / cam.zoom; ctx.fillStyle = '#ffe9a4';
        const y = actor.y - r - 3 / cam.zoom;
        ctx.strokeText(label, actor.x, y); ctx.fillText(label, actor.x, y);
        ctx.restore();
      });
    }
    const unitR = u => u.kind === 'tank' ? TANK_LEN * 0.6 : u.kind === 'truck' || u.kind === 'gun' ? 5 : r;
    const cover = new Map();
    const plain = !!state.scenario;   // scenarios: clear dots and diamonds, nobody hidden under a tree
    for (const u of shown) { if (plain || u.layer || (u.building != null) || u.heli) continue;
      if (underBridge(u.x, u.y)) cover.set(u.id, 'bridge'); else if (treesNear(u.x, u.y, 0).length) cover.set(u.id, 'tree'); }
    const under = shown.filter(u => cover.has(u.id)), over = shown.filter(u => !cover.has(u.id)).sort((a, b) => (a.alt || 0) - (b.alt || 0));   // helicopters in the air over everything
    for (const u of under) drawUnit(u);
    if (under.length) {
      const ub = under.filter(u => cover.get(u.id) === 'bridge');
      if (ub.length) { ctx.save(); ctx.beginPath(); for (const u of ub) { const rr = unitR(u) * 1.6; ctx.moveTo(u.x + rr, u.y); ctx.arc(u.x, u.y, rr, 0, 7); } ctx.clip();
        drawBridges(0.6, true); drawMotorways(true, 0.6); ctx.restore(); }
      const canopy = new Set(); for (const u of under) if (cover.get(u.id) === 'tree') for (const t of treesNear(u.x, u.y, unitR(u))) canopy.add(t);
      if (canopy.size) { const k = cam.zoom > 1.2 ? 1 : 1.4, blob = new Path2D(); for (const t of canopy) { blob.moveTo(t.x + t.r * k, t.y); blob.arc(t.x, t.y, t.r * k, 0, 6.2832); }
        ctx.fillStyle = FOREST ? FOREST.over : 'rgba(46,107,46,.72)'; ctx.fill(blob); ctx.strokeStyle = COLOURS.treeEdge; ctx.lineWidth = 0.3; if (cam.zoom > 1.2) ctx.stroke(blob); }
      // a dashed ring over each of your own men underneath, so you can still find (and pick) them
      ctx.setLineDash([r * 0.5, r * 0.4]); ctx.lineWidth = Math.max(0.25, 1.2 / cam.zoom);
      for (const u of under) if (u.team === team && u.alive) { ctx.strokeStyle = selected.has(u.id) ? '#ffd23a' : 'rgba(244,242,234,.9)'; ctx.beginPath(); ctx.arc(u.x, u.y, unitR(u) * 1.15, 0, 7); ctx.stroke(); }
      ctx.setLineDash([]);
    }
    for (const u of over) drawUnit(u);
    tracers.draw(cam.zoom, FOREST?.night);
    drawGuide(state, visible);
    for (const drawGesture of gestures) drawGesture();
    function drawUnit(u) {
      u = poses.get(u.id) || u;
      const sel = selected.has(u.id) || room?.selected?.unit===u.id;
      if (u.rescue) {
        const patient=state.units.find(v=>v.id===u.rescue.patient);
        if (patient && u.rescue.phase==='drag') {
          ctx.beginPath(); ctx.moveTo(u.x,u.y); ctx.lineTo(patient.x,patient.y);
          ctx.strokeStyle='#bf3729'; ctx.lineWidth=4/cam.zoom; ctx.stroke();
        }
        if (cam.zoom>2) {
          ctx.font='bold '+(12/cam.zoom)+'px system-ui'; ctx.textAlign='center';
          ctx.fillStyle='#81271b'; ctx.fillText(({drag:'Dragging',treat:'Treating',collect:'Collecting'})[u.rescue.phase],u.x,u.y-2.8*r);
        }
      }
      if (u.kind === 'tank') { drawTank(u, sel); return; }
      if (u.kind === 'gun') { drawGun(u, sel); return; }
      if (u.heli) { drawHeli(u, sel, state.units.filter(p => p.alive && (p.ride === u.id || (p.mounted && u.slings?.includes(p.vehicle))) && !p.carried).length, state.time); return; }
      if (u.kind === 'truck') { drawTruck(u, sel, state.units.filter(p => p.alive && p.ride === u.id && !p.carried).length); return; }
      if (u.mounted) return;   // riding in a truck
      ctx.globalAlpha = u.alive ? 1 : 0.6;
      if (u.tripod && u.alive) {   // his machine gun: on its stand once he has stopped, carried while he moves
        const f = u.facing || 0, at = (a, d) => [u.x + Math.cos(f + a) * d * r, u.y + Math.sin(f + a) * d * r], [gx, gy] = at(0, 1.7), still = !u.path.length;
        ctx.strokeStyle = '#d8dee0'; ctx.lineCap = 'round'; ctx.lineWidth = r * 0.22; ctx.beginPath(); if (still) for (const [a, d] of [[0.5, 2.3], [-0.5, 2.3], [0, 1]]) { ctx.moveTo(gx, gy); ctx.lineTo(...at(a, d)); } ctx.stroke();
        ctx.lineWidth = r * 0.42; ctx.beginPath(); ctx.moveTo(...at(0, 1)); ctx.lineTo(...at(0, 3)); ctx.stroke(); ctx.lineCap = 'butt';
      }
      ctx.fillStyle = !u.alive ? '#6b6b6b' : plain ? u.role === 'Squad Leader' ? state.scenario.guide ? '#e5b43c' : '#cfe6fb' : u.team === 'blue' ? '#5caaf3' : '#f0583c' : COLOURS[u.team]; ctx.strokeStyle = sel ? plain && !state.scenario.guide ? '#fff' : '#ffd23a' : plain ? '#07120e' : '#f4f2ea'; ctx.lineWidth = sel ? r * 0.4 : r * 0.25;
      ctx.beginPath(); if (plain && u.team === 'red') { ctx.moveTo(u.x, u.y - r * 1.2); ctx.lineTo(u.x + r * 1.2, u.y); ctx.lineTo(u.x, u.y + r * 1.2); ctx.lineTo(u.x - r * 1.2, u.y); ctx.closePath(); } else if (u.building != null) ctx.rect(u.x - r, u.y - r, 2 * r, 2 * r); else ctx.arc(u.x, u.y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (u.alive && plain) {} else if (u.alive) { const f = u.facing || 0; ctx.strokeStyle = '#f4f2ea'; ctx.lineWidth = r * 0.28; ctx.beginPath(); ctx.moveTo(u.x + Math.cos(f) * r * 0.75, u.y + Math.sin(f) * r * 0.75); ctx.lineTo(u.x + Math.cos(f) * r * 1.6, u.y + Math.sin(f) * r * 1.6); ctx.stroke(); }
      else { ctx.strokeStyle = '#111'; ctx.lineWidth = r * 0.3; ctx.beginPath(); ctx.moveTo(u.x - r * 0.6, u.y - r * 0.6); ctx.lineTo(u.x + r * 0.6, u.y + r * 0.6); ctx.moveTo(u.x + r * 0.6, u.y - r * 0.6); ctx.lineTo(u.x - r * 0.6, u.y + r * 0.6); ctx.stroke(); }
      if (u.building == null && u.alive && !plain && (u.fireteam || u.tag) && r * cam.zoom >= 5) { ctx.fillStyle = '#fff'; ctx.font = `bold ${r * 1.05}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(u.fireteam || u.tag, u.x, u.y + r * 0.06); }
      if (u.building != null && u.alive) { ctx.fillStyle = '#fff'; ctx.font = `bold ${r * 1.2}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(u.stairsLeft > 0 ? '↕' : String(u.floor), u.x, u.y + r * 0.08); }
      if (u.alive && u.medic && u.building!=null) {
        ctx.fillStyle='#fbf7ec'; ctx.fillRect(u.x-0.7*r,u.y-0.7*r,1.4*r,1.4*r);
        ctx.fillStyle='#b83535'; ctx.fillRect(u.x-0.55*r,u.y-0.16*r,1.1*r,0.32*r);
        ctx.fillRect(u.x-0.16*r,u.y-0.55*r,0.32*r,1.1*r);
      }
      if (u.alive && (u.hp < 100 || u.sup > 10)) { // health (green) and suppression (orange) bars
        const bw = 2.4 * r, by = u.y - r * 1.9;
        ctx.fillStyle = '#300'; ctx.fillRect(u.x - bw / 2, by, bw, r * 0.35); ctx.fillStyle = '#4c4'; ctx.fillRect(u.x - bw / 2, by, bw * u.hp / 100, r * 0.35);
        if (u.sup > 10) { ctx.fillStyle = '#442'; ctx.fillRect(u.x - bw / 2, by - r * 0.5, bw, r * 0.3); ctx.fillStyle = u.sup >= 65 ? '#e0662a' : '#e8b03a'; ctx.fillRect(u.x - bw / 2, by - r * 0.5, bw * u.sup / 100, r * 0.3); }
      }
      if (u.alive && u.team===team && (u.collect || u.reloadUntil>state.time)) {
        const k=1/cam.zoom, left=(u.collect?.until ?? u.reloadUntil)-state.time;
        const duration=u.collect ? COLLECT : u.reloadUntil-u.reloadStart;
        const progress=1-Math.max(0,Math.min(1,left/duration)), radius=r+3*k;
        ctx.save(); ctx.lineWidth=3*k;
        ctx.strokeStyle='#1e272b'; ctx.beginPath(); ctx.arc(u.x,u.y,radius,0,7); ctx.stroke();
        ctx.strokeStyle=u.collect?'#45f3cb':'#ffde47'; ctx.beginPath();
        ctx.arc(u.x,u.y,radius,-Math.PI/2,2*Math.PI*progress-Math.PI/2); ctx.stroke();
        if (cam.zoom>=6 || sel) {
          const text=(u.collect?'AMMO ':'RELOAD ')+Math.max(1,Math.ceil(left))+'s';
          ctx.font='bold '+10*k+'px system-ui'; ctx.textAlign='center'; ctx.textBaseline='middle';
          const w=ctx.measureText(text).width+8*k, y=u.y+radius+10*k;
          ctx.fillStyle='#162527'; ctx.fillRect(u.x-w/2,y-7*k,w,14*k);
          ctx.fillStyle=ctx.strokeStyle; ctx.fillText(text,u.x,y);
        }
        ctx.restore();
      }
      if (u.alive && u.broken) { ctx.fillStyle = '#fff'; ctx.font = `bold ${r * 1.6}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('!', u.x + r * 1.5, u.y - r); }
      ctx.globalAlpha = 1;
    }
    // Smoke clouds: soft grey puffs over everything under them (they hide what is inside).
    for (const k of view.smoke || []) {
      if (k.dust) {
        // Tan dust at the edge, with a smaller grey cloud drifting above it.
        for (let j=0;j<9;j++) {
          const angle=k.id*2.39+j*2.4+0.09*k.age;
          const outer=j<6, offset=k.r*(outer ? 0.42 : 0.19);
          const x=k.x+Math.cos(angle)*offset;
          const y=k.y+Math.sin(angle)*offset-(outer ? 0 : k.age*0.32);
          const radius=k.r*(outer ? 0.72 : 0.55);
          const rgb=outer ? '184,161,129' : '99,98,93';
          const g=ctx.createRadialGradient(x,y,0,x,y,radius);
          g.addColorStop(0,`rgba(${rgb},${k.d*0.65})`);
          g.addColorStop(0.48,`rgba(${rgb},${k.d*0.32})`);
          g.addColorStop(1,`rgba(${rgb},0)`);
          ctx.fillStyle=g; ctx.fillRect(x-radius,y-radius,2*radius,2*radius);
        }
        continue;
      }
      const a = 0.72 * Math.min(1, k.shell ? (2 * k.r * k.d) / 4 * 0.45 + 0.15 * k.fade : k.d * 1.3);   // a shell's cloud: as grey as it is thick through the middle, never quite gone until it fades
      for (let j = 0; j < 7; j++) { const ang = j * 1.0472 + k.x * 0.37, off = j ? k.r * 0.5 : 0, px = k.x + Math.cos(ang) * off, py = k.y + Math.sin(ang) * off, pr = k.r * (j ? 0.78 : 0.9);
        const g = ctx.createRadialGradient(px, py, 0, px, py, pr); g.addColorStop(0, `rgba(222,224,222,${a})`); g.addColorStop(0.6, `rgba(205,208,205,${a * 0.75})`); g.addColorStop(1, 'rgba(200,203,200,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill(); } }
    for (const e of state.effects) if (e.kind === 'toss') {   // a smoke grenade in the air
      const T0 = Math.hypot(e.bx - e.ax, e.by - e.ay) / 18 + 0.5, t = Math.max(0, Math.min(1, 1 - e.ttl / T0)), lift = Math.sin(t * Math.PI) * Math.min(8, T0 * 3);
      ctx.fillStyle = '#5d6b55'; ctx.strokeStyle = '#eee'; ctx.lineWidth = 0.3; ctx.beginPath(); ctx.arc(e.ax + (e.bx - e.ax) * t, e.ay + (e.by - e.ay) * t - lift, 0.7 + lift * 0.06, 0, 7); ctx.fill(); ctx.stroke(); }
    // Team pins when zoomed out: a map pin with a soldier, 'Infantry', and the squad / team.
    ctx.save();
    if ((view.pins || []).length) {
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      const [PD, PL] = view.team === 'red' ? ['#7a1f14', '#e0705a'] : ['#1d4f8a', '#4d9be6'];   // pins in the player's own colour
      for (const p of view.pins) { const [wx, wy] = worldToScreen(p.x, p.y), sx = p.sx ?? wx, sy = p.sy ?? wy, py = sy - 30;   // the pin's point is at (sx, sy), on the troops
        if (Math.hypot(sx - wx, sy - wy) > 3) { ctx.strokeStyle = PD; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(wx, wy); ctx.stroke(); }   // a lifted pin: a stem down to its team
        ctx.fillStyle = PD; ctx.beginPath(); ctx.arc(wx, wy, 2.5, 0, 7); ctx.fill();
        ctx.fillStyle = p.sel ? '#ffd23a' : PL; ctx.strokeStyle = PD; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, py, 13, Math.PI * 0.8, Math.PI * 2.2); ctx.lineTo(sx, sy); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = PD;
        if (p.kind === 'tank') { ctx.fillRect(sx - 7, py - 2, 14, 7); ctx.beginPath(); ctx.arc(sx, py - 2, 4, Math.PI, 0); ctx.fill(); ctx.fillRect(sx, py - 5, 9, 2); }   // a tank: hull, turret, gun
        else if (p.kind === 'heli') { ctx.fillRect(sx - 9, py - 2, 18, 5); ctx.lineWidth = 1.6; ctx.strokeStyle = PD; for (const hx of [-6, 6]) { ctx.beginPath(); ctx.moveTo(sx + hx - 7, py - 4); ctx.lineTo(sx + hx + 7, py - 4); ctx.stroke(); } }   // a helicopter: body and two rotors
        else if (p.kind === 'apc') {
          ctx.fillRect(sx-9,py-3,18,7);ctx.fillRect(sx-3,py-6,7,4);ctx.fillRect(sx+3,py-6,8,1.7);
          for(const x of [-7,-2,3,8]) {ctx.beginPath();ctx.arc(sx+x,py+5,2,0,7);ctx.fill();}
        }
        else if (p.kind === 'truck') { ctx.fillRect(sx - 9, py - 4, 12, 8); ctx.fillRect(sx + 4, py - 2, 5, 6); ctx.beginPath(); ctx.arc(sx - 5, py + 5, 2, 0, 7); ctx.arc(sx + 5, py + 5, 2, 0, 7); ctx.fill(); }   // a lorry
        else if (p.kind === 'gun') { ctx.beginPath(); ctx.arc(sx - 3, py + 3, 3.5, 0, 7); ctx.fill(); ctx.save(); ctx.translate(sx - 3, py + 1); ctx.rotate(-0.55); ctx.fillRect(0, -1.3, 12, 2.6); ctx.restore(); ctx.fillRect(sx - 9, py + 3, 8, 2); }   // a field gun: wheel, raised barrel, trail
        else if (p.kind === 'mortar') { ctx.save(); ctx.translate(sx, py + 4); ctx.rotate(-0.9); ctx.fillRect(0, -2, 13, 4); ctx.restore(); ctx.fillRect(sx - 7, py + 4, 11, 2.5); ctx.fillRect(sx + 2, py - 2, 1.6, 8); }   // a mortar: tube, base plate, bipod
        else if (p.kind === 'medic') { ctx.fillStyle = '#fff'; ctx.fillRect(sx - 8, py - 8, 16, 16); ctx.fillStyle = '#c0282d'; ctx.fillRect(sx - 2.5, py - 6.5, 5, 13); ctx.fillRect(sx - 6.5, py - 2.5, 13, 5); }   // a red cross
        else { ctx.beginPath(); ctx.arc(sx, py - 6, 3, 0, 7); ctx.fill(); ctx.fillRect(sx - 2.5, py - 3, 5, 8); ctx.fillRect(sx - 8, py - 1, 9, 2); }   // a soldier: head, body, rifle
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.fillStyle = PD;
        ctx.font = '12px system-ui'; ctx.strokeText(p.label, sx, py - 14); ctx.fillText(p.label, sx, py - 14);
        ctx.font = 'bold 13px system-ui'; ctx.strokeText(p.title, sx, py - 28); ctx.fillText(p.title, sx, py - 28); }
    }
    ctx.restore();
    // Keep the markers above the grid and team pins while choosing access.
    if (view.planning?.tab==='logistics' && team==='blue') drawAccess(state.plans[view.planning.zone]);
    drawDeploymentPins(view.rally);
    // Selection box (screen space).
    if (box) {
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1; ctx.fillStyle = 'rgba(255,210,58,.12)';
      ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    }
  }
  // A tank: the Abrams sprite (hull turned to its heading, turret to where the gun points) on a team-coloured
  // outline; when zoomed far out, a plain counter with the armour symbol instead.
  function drawTank(u, sel) {
    const V = assets.vehicles && assets.vehicles.abrams, px = TANK_LEN * cam.zoom, col = u.alive ? COLOURS[u.team] : '#6b6b6b';
    ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (px < 16) {   // counter: a rectangle with an oval track symbol
      const w = 9 / cam.zoom, h = 6 / cam.zoom; ctx.fillStyle = col; ctx.strokeStyle = sel ? '#ffd23a' : '#f4f2ea'; ctx.lineWidth = (sel ? 2 : 1.2) / cam.zoom;
      ctx.fillRect(u.x - w, u.y - h, 2 * w, 2 * h); ctx.strokeRect(u.x - w, u.y - h, 2 * w, 2 * h);
      ctx.strokeStyle = '#f4f2ea'; ctx.beginPath(); ctx.ellipse(u.x, u.y, w * 0.65, h * 0.5, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; return;
    }
    ctx.save(); ctx.translate(u.x, u.y); ctx.rotate(u.facing + Math.PI / 2);
    ctx.fillStyle = col; ctx.globalAlpha *= 0.55; ctx.fillRect(-TANK_WID / 2 - 0.4, -TANK_LEN / 2 - 0.4, TANK_WID + 0.8, TANK_LEN + 0.8); ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (sel) { ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = Math.max(0.3, 2 / cam.zoom); ctx.strokeRect(-TANK_WID / 2 - 0.6, -TANK_LEN / 2 - 0.6, TANK_WID + 1.2, TANK_LEN + 1.2); }
    if (V) {
      const s = TANK_LEN / 129;   // the hull is 129 px long in the sprite; the turret ring sits 8 px forward of the picture's centre
      ctx.drawImage(V.hull, -51 * s, -130 * s, 102 * s, 260 * s);
      ctx.translate(0, -8 * s); ctx.rotate((u.turret ?? u.facing) - u.facing); ctx.drawImage(V.turret, -50 * s, -122 * s, 102 * s, 260 * s);
    } else {
      ctx.fillStyle = '#56603f'; ctx.fillRect(-TANK_WID / 2, -TANK_LEN / 2, TANK_WID, TANK_LEN);
      ctx.rotate((u.turret ?? u.facing) - u.facing); ctx.fillStyle = '#47512f'; ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, 7); ctx.fill(); ctx.fillRect(-0.15, -6, 0.3, 5);
    }
    ctx.restore();
    if (!u.alive) { ctx.strokeStyle = '#111'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(u.x - 2, u.y - 2); ctx.lineTo(u.x + 2, u.y + 2); ctx.moveTo(u.x + 2, u.y - 2); ctx.lineTo(u.x - 2, u.y + 2); ctx.stroke(); }
    else if (u.hp < 100) { const bw = 6, by = u.y - TANK_LEN / 2 - 2; ctx.fillStyle = '#300'; ctx.fillRect(u.x - bw / 2, by, bw, 0.6); ctx.fillStyle = '#4c4'; ctx.fillRect(u.x - bw / 2, by, bw * u.hp / 100, 0.6); }
    ctx.globalAlpha = 1;
  }
  // The logistics truck is drawn independently.
  function drawGun(u, sel) {
    if (u.wpn === 'cram' && u.deploy !== 'towing') {
      const z = cam.zoom, r = Math.max(2.4, 9 / z);
      ctx.save(); ctx.translate(u.x, u.y);
      if (sel && u.alive) {
        ctx.strokeStyle = '#126670'; ctx.fillStyle = 'rgba(25,146,159,.09)';
        ctx.lineWidth = 2 / z; ctx.setLineDash([7 / z, 5 / z]);
        ctx.beginPath(); ctx.arc(0, 0, CRAM.radius, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = u.alive ? COLOURS[u.team] : '#777'; ctx.strokeStyle = sel ? '#ffd23a' : '#fff';
      ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, -r);
      ctx.quadraticCurveTo(r, r * 0.7, 0, r * 1.2); ctx.quadraticCurveTo(-r, r * 0.7, -r, -r);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold ' + r + 'px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('C', 0, -r * 0.12);
      ctx.restore(); return;
    }
    if (u.carried) {   // a light / medium mortar: nothing to draw while the gunner carries it; set up: base plate and tube
      if (u.deploy === 'carried' && u.alive) return;
      const z = cam.zoom, d = u.turret ?? u.facing ?? 0; ctx.globalAlpha = u.alive ? 1 : 0.6;
      if (z < 1.2) { ctx.fillStyle = '#3d3e2e'; ctx.beginPath(); ctx.arc(u.x, u.y, 2.2 / z * 1.5, 0, 7); ctx.fill(); ctx.globalAlpha = 1; return; }
      ctx.fillStyle = '#3d3e2e'; ctx.beginPath(); ctx.arc(u.x, u.y, 0.45, 0, 7); ctx.fill();
      ctx.strokeStyle = sel ? '#ffd23a' : '#2c2d22'; ctx.lineWidth = 0.18; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(u.x + Math.cos(d) * 1.1, u.y + Math.sin(d) * 1.1); ctx.stroke();
      ctx.globalAlpha = 1; return; }
    const col = u.alive ? COLOURS[u.team] : '#6b6b6b', z = cam.zoom, f = u.facing || 0;
    ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (GUN.len * z < 12) {   // counter: a rectangle with the artillery dot
      const w = 9 / z, h = 6 / z; ctx.fillStyle = col; ctx.strokeStyle = sel ? '#ffd23a' : '#f4f2ea'; ctx.lineWidth = (sel ? 2 : 1.2) / z;
      ctx.fillRect(u.x - w, u.y - h, 2 * w, 2 * h); ctx.strokeRect(u.x - w, u.y - h, 2 * w, 2 * h);
      ctx.fillStyle = '#f4f2ea'; ctx.beginPath(); ctx.arc(u.x, u.y, h * 0.4, 0, 7); ctx.fill(); ctx.globalAlpha = 1; return; }
    const gun = (x, y, a, towed) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a);   // a points along the barrel
      ctx.strokeStyle = '#4b4c38'; ctx.lineCap = 'butt';
      if (towed) { ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(3.4, 0); ctx.stroke(); }          // trail to the truck's hitch
      else { ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-3.4, 0); ctx.stroke(); ctx.fillStyle = '#3d3e2e'; ctx.fillRect(-3.8, -0.45, 0.5, 0.9); }   // trail spread behind, spade
      ctx.fillStyle = '#222'; ctx.fillRect(-0.45, -1.0, 0.9, 0.3); ctx.fillRect(-0.45, 0.7, 0.9, 0.3);                     // wheels
      ctx.fillStyle = '#585a42'; ctx.fillRect(-0.6, -0.7, 1.3, 1.4);                                                         // cradle / shield
      ctx.lineWidth = 0.28; ctx.strokeStyle = '#3f4130'; ctx.beginPath(); ctx.moveTo(0.2, 0); ctx.lineTo(towed ? 2.9 : 3.6, 0); ctx.stroke();   // barrel
      ctx.restore(); ctx.lineCap = 'round'; };
    const [gx, gy] = gunSpot(u), towing = u.deploy === 'towing';
    gun(gx, gy, towing ? f : u.turret ?? f, towing);
    if (sel) {
      ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1.6 / z;
      ctx.beginPath(); ctx.arc(gx, gy, 4.2, 0, 2 * Math.PI); ctx.stroke();
    }
    if (!u.alive) { ctx.strokeStyle = '#111'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(u.x - 1.6, u.y - 1.6); ctx.lineTo(u.x + 1.6, u.y + 1.6); ctx.moveTo(u.x + 1.6, u.y - 1.6); ctx.lineTo(u.x - 1.6, u.y + 1.6); ctx.stroke(); }
    else if (u.hp < 100 || u.sup > 10) { const bw = 5, by = u.y - 3.2; ctx.fillStyle = '#300'; ctx.fillRect(u.x - bw / 2, by, bw, 0.5); ctx.fillStyle = '#4c4'; ctx.fillRect(u.x - bw / 2, by, bw * u.hp / 100, 0.5);
      if (u.sup > 10) { ctx.fillStyle = u.sup >= 65 ? '#e0662a' : '#e8b03a'; ctx.fillRect(u.x - bw / 2, by - 0.7, bw * u.sup / 100, 0.4); } }
    ctx.globalAlpha = 1;
  }
  // A technical: a pickup with a heavy machine gun standing in the open bed.
  function drawTechnical(u,sel) {
    const col=u.alive ? COLOURS[u.team] : '#4a443c';
    ctx.save();ctx.translate(u.x,u.y);ctx.rotate(u.facing||0);
    const scale=Math.max(1,2.5/cam.zoom);ctx.scale(scale,scale);
    ctx.fillStyle='#1f2320';for(const i of [-1.9,1.3]) for(const side of [-1,1]) ctx.fillRect(i,side*1.05-.2,.9,.4);
    ctx.fillStyle=u.alive?'#b59a6b':'#39352e';ctx.strokeStyle=sel?'#ffd23a':col;ctx.lineWidth=.28;
    ctx.beginPath();ctx.moveTo(-2.7,-1.05);ctx.lineTo(2.1,-1.05);ctx.lineTo(2.7,-.7);ctx.lineTo(2.7,.7);ctx.lineTo(2.1,1.05);ctx.lineTo(-2.7,1.05);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle=u.alive?'#6d5b3e':'#25221d';ctx.fillRect(-2.5,-.85,2.4,1.7);      // open bed
    ctx.fillStyle='#2f3a40';ctx.fillRect(1,-.8,.45,1.6);ctx.fillRect(-.02,-.75,.22,1.5);   // windscreen, rear window
    ctx.translate(-1.3,0);ctx.rotate((u.turret??u.facing??0)-(u.facing||0));
    ctx.fillStyle='#191f20';ctx.fillRect(0,-.12,2.6,.24);
    ctx.fillStyle='#343934';ctx.fillRect(-.3,-.35,.9,.7);
    if(u.alive) { ctx.fillStyle=col;ctx.beginPath();ctx.arc(-.55,0,.42,0,7);ctx.fill(); }
    ctx.restore();
    if(u.alive && u.hp<100) { const bw=5,by=u.y-3.2; ctx.fillStyle='#300';ctx.fillRect(u.x-bw/2,by,bw,.5);ctx.fillStyle='#4c4';ctx.fillRect(u.x-bw/2,by,bw*u.hp/100,.5); }
  }
  function drawAPC(u,sel,riders) {
    const z=cam.zoom, col=u.alive ? COLOURS[u.team] : '#59554c';
    ctx.save();ctx.translate(u.x,u.y);ctx.rotate(u.facing);
    const scale=Math.max(1,2.5/z);
    ctx.scale(scale,scale);
    ctx.strokeStyle=sel?'#ffd23a':col;ctx.lineWidth=sel ? .4 : .25;
    ctx.fillStyle=u.alive?'#757a56':'#474333';
    ctx.beginPath();ctx.moveTo(-3.5,-1.4);ctx.lineTo(2.4,-1.4);ctx.lineTo(3.5,-.9);
    ctx.lineTo(3.5,.9);ctx.lineTo(2.4,1.4);ctx.lineTo(-3.5,1.4);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#282d29';
    for(const i of [-2.9,-1.3,.55,2]) for(const side of [-1,1]) ctx.fillRect(i,side*1.4-.18,1,.36);
    ctx.fillRect(2.28,-.97,.4,1.94);ctx.fillRect(-3.33,-1,.2,2);
    ctx.fillStyle='#53563e';ctx.fillRect(-2.9,-1,2.5,2);
    ctx.fillStyle='#e2dcb1';
    for(let i=0;i<riders;i++) ctx.fillRect(-2.6+(i%3)*.73,-.8+Math.floor(i/3)*.62,.45,.36);
    ctx.translate(.7,0);ctx.rotate((u.turret??u.facing)-u.facing);
    ctx.fillStyle='#343934';ctx.beginPath();ctx.arc(0,0,.8,0,7);ctx.fill();
    ctx.fillStyle=col;ctx.fillRect(-.45,-.5,1,.95);
    ctx.fillStyle='#191f20';ctx.fillRect(.35,-.14,2.85,.28);
    ctx.restore();
  }
  // An M1083 MTV truck: cab at the front, cargo bed behind, with the pallet on it when loaded (and soldiers when carrying them).
  function drawTruck(u, sel, riders = 0) {
    if (u.technical) return drawTechnical(u,sel);
    if (u.apc) return drawAPC(u,sel,riders);
    const col = u.alive ? COLOURS[u.team] : '#6b6b6b', z = cam.zoom, L = 7, W = 2.5;
    ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (L * z < 14) { const w = 9 / z, h = 6 / z; ctx.fillStyle = col; ctx.strokeStyle = sel ? '#ffd23a' : '#f4f2ea'; ctx.lineWidth = (sel ? 2 : 1.2) / z;
      ctx.fillRect(u.x - w, u.y - h, 2 * w, 2 * h); ctx.strokeRect(u.x - w, u.y - h, 2 * w, 2 * h); ctx.fillStyle = '#f4f2ea'; ctx.fillRect(u.x - w * 0.6, u.y - h * 0.2, w * 1.2, h * 0.4); ctx.globalAlpha = 1; return; }
    ctx.save(); ctx.translate(u.x, u.y); ctx.rotate(u.facing || 0);
    ctx.fillStyle = col; ctx.globalAlpha *= 0.5; ctx.fillRect(-L / 2 - 0.3, -W / 2 - 0.3, L + 0.6, W + 0.6); ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (sel) { ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = Math.max(0.2, 2 / z); ctx.strokeRect(-L / 2 - 0.5, -W / 2 - 0.5, L + 1, W + 1); }
    ctx.fillStyle = '#5f6247'; ctx.fillRect(L / 2 - 2.2, -W / 2, 2.2, W);                     // cab
    ctx.fillStyle = '#2f3a40'; ctx.fillRect(L / 2 - 1.0, -W / 2 + 0.2, 0.3, W - 0.4);          // windscreen
    ctx.fillStyle = '#6e6a4c'; ctx.fillRect(-L / 2, -W / 2, L - 2.4, W);                       // cargo bed
    ctx.strokeStyle = '#55523b'; ctx.lineWidth = 0.08; for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-L / 2 + k * 0.92, -W / 2); ctx.lineTo(-L / 2 + k * 0.92, W / 2); ctx.stroke(); }
    // Three equal rear bays. The two cab occupants are fixed.
    for (let i = 0; i < u.loads.length; i++) {
      ctx.save(); ctx.translate(-L / 2 + .8 + i * 1.5, 0); ctx.scale(.72, .72);
      crateShape(0, 0, u.loads[i].ammo, Math.PI / 2); ctx.restore();
    }
    if (u.alive) {
      ctx.fillStyle = col;
      for (const y of [-.55, .55]) { ctx.beginPath(); ctx.arc(1.95, y, .29, 0, 7); ctx.fill(); }
      for (let k = 0; k < riders; k++) {
        ctx.beginPath(); ctx.arc(.7 - Math.floor(k / 2) * .49, k % 2 ? .66 : -.66, .22, 0, 7); ctx.fill();
      }
    }
    ctx.restore();
    if (!u.alive) { ctx.strokeStyle = '#111'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(u.x - 1.6, u.y - 1.6); ctx.lineTo(u.x + 1.6, u.y + 1.6); ctx.moveTo(u.x + 1.6, u.y - 1.6); ctx.lineTo(u.x - 1.6, u.y + 1.6); ctx.stroke(); }
    else if (u.hp < 100) { const bw = 5, by = u.y - 3.2; ctx.fillStyle = '#300'; ctx.fillRect(u.x - bw / 2, by, bw, 0.5); ctx.fillStyle = '#4c4'; ctx.fillRect(u.x - bw / 2, by, bw * u.hp / 100, 0.5); }
    ctx.globalAlpha = 1;
  }
  // A CH-47 Chinook from above: a long olive fuselage, two big see-through rotor discs (front and back), its shadow
  // falling away to the south-east as it climbs, slung crates under it, and the soldiers aboard as dots in the cabin.
  function drawHeli(u, sel, riders = 0, time = 0) {
    const col = u.alive ? COLOURS[u.team] : '#6b6b6b', z = cam.zoom, L = 15.5, W = 3.8, R = 9.1, hub = 5.9, alt = u.alt || 0;
    ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (alt > 0.5) { const sh = alt * 0.35; ctx.save(); ctx.translate(u.x + sh, u.y + sh); ctx.rotate(u.facing || 0); ctx.fillStyle = 'rgba(20,24,20,.25)';
      ctx.fillRect(-L / 2, -W / 2, L, W); for (const hx of [-hub, hub]) { ctx.beginPath(); ctx.arc(hx, 0, R, 0, 7); ctx.fill(); } ctx.restore(); }
    if (L * z < 16) { const w = 11 / z, h = 5 / z; ctx.save(); ctx.translate(u.x, u.y); ctx.rotate(u.facing || 0); ctx.fillStyle = col; ctx.strokeStyle = sel ? '#ffd23a' : '#f4f2ea'; ctx.lineWidth = (sel ? 2 : 1.2) / z;
      ctx.fillRect(-w, -h / 2, 2 * w, h); ctx.strokeRect(-w, -h / 2, 2 * w, h);
      ctx.lineWidth = 1.2 / z; for (const hx of [-w * 0.75, w * 0.75]) { ctx.beginPath(); ctx.arc(hx, 0, w * 0.75, 0, 7); ctx.stroke(); }
      ctx.restore(); ctx.globalAlpha = 1; return; }
    ctx.save(); ctx.translate(u.x, u.y); ctx.rotate(u.facing || 0);
    ctx.fillStyle = col; ctx.globalAlpha *= 0.55; ctx.fillRect(-L / 2 - 0.4, -W / 2 - 0.4, L + 0.8, W + 0.8); ctx.globalAlpha = u.alive ? 1 : 0.7;
    if (sel) { ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = Math.max(0.25, 2 / z); ctx.strokeRect(-L / 2 - 0.6, -W / 2 - 0.6, L + 1.2, W + 1.2); }
    // Offset the two sling loads so the gun trails and cables show under the rotors.
    for (let i=0;i<(u.slings?.length||0);i++) {
      ctx.save(); ctx.translate(i ? 3.7 : -3.7, W/2+3);
      ctx.strokeStyle='#20251b'; ctx.lineWidth=.18;
      ctx.beginPath(); ctx.moveTo(-2,0); ctx.lineTo(0,-3); ctx.lineTo(1.8,0); ctx.stroke();
      ctx.fillStyle='#292c23'; ctx.fillRect(-.6,-1.4,1,2.8);
      ctx.fillStyle='#9b9f77'; ctx.fillRect(-1,-.65,1.7,1.3); ctx.fillRect(.6,-.2,2.6,.4);
      ctx.strokeStyle='#69714e'; ctx.lineWidth=.38;
      for (const side of [-1,1]) { ctx.beginPath(); ctx.moveTo(-.6,side*.3); ctx.lineTo(-3,side*.9); ctx.stroke(); }
      ctx.restore();
    }
    // slung crates (the 7th and 8th) hang under the middle; the cabin's six go in a row inside
    for (let i = 6; i < u.loads.length; i++) { ctx.save(); ctx.translate((i - 6.5) * 1.8, W / 2 + 1.4); ctx.scale(0.8, 0.8); crateShape(0, 0, u.loads[i].ammo, 0); ctx.restore(); }
    ctx.fillStyle = '#4d5140'; ctx.beginPath(); ctx.moveTo(L / 2, 0); ctx.lineTo(L / 2 - 1.2, -W / 2); ctx.lineTo(-L / 2 + 0.8, -W / 2); ctx.lineTo(-L / 2, -W / 2 + 0.6); ctx.lineTo(-L / 2, W / 2 - 0.6); ctx.lineTo(-L / 2 + 0.8, W / 2); ctx.lineTo(L / 2 - 1.2, W / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f3a40'; ctx.fillRect(L / 2 - 1.6, -W / 2 + 0.5, 0.6, W - 1);                       // cockpit glass
    ctx.fillStyle = '#3c4033'; ctx.fillRect(-L / 2 + 0.2, -W / 2 + 0.6, 4, W - 1.2); ctx.fillRect(L / 2 - 4.6, -0.6, 3, 1.2);   // engine pods / rear pylon
    for (let i = 0; i < Math.min(6, u.loads.length); i++) { ctx.save(); ctx.translate(-2.6 + i * 1.15, 0); ctx.scale(0.5, 0.5); crateShape(0, 0, u.loads[i].ammo, Math.PI / 2); ctx.restore(); }
    if (u.alive) { ctx.fillStyle = col; for (let k = 0; k < riders; k++) { ctx.beginPath(); ctx.arc(4.2 - Math.floor(k / 2) * 0.33, k % 2 ? 1.25 : -1.25, 0.17, 0, 7); ctx.fill(); } }
    if (u.alive) for (const side of [-1,1]) {
      const burst=u.doorFire?.[side], age=burst ? time-burst.t : Infinity;
      ctx.save(); ctx.translate(DOOR.forward,side*DOOR.out);
      ctx.fillStyle='#1a1e1b'; ctx.fillRect(-.78,-.6,1.56,1.2);
      ctx.rotate(age<1.2 ? burst.angle : side*Math.PI/2);
      ctx.fillStyle='#222828'; ctx.fillRect(.1,-.17,DOOR.barrel,.34);
      ctx.fillStyle='#ada78b'; ctx.beginPath(); ctx.arc(-.2,0,.44,0,7); ctx.fill();
      if (age<.18) {
        ctx.fillStyle='#ffdd78'; ctx.beginPath(); ctx.moveTo(DOOR.barrel,-.42);
        ctx.lineTo(DOOR.barrel+1.35,0); ctx.lineTo(DOOR.barrel,.42); ctx.fill();
      }
      ctx.restore();
    }
    // rotors: a pale disc each, and the blades (turning while it is running)
    const running = u.alive && (alt > 0 || u.order), spin = running ? time * 25 : 0.4;
    for (const [hx, dir] of [[hub, 1], [-hub, -1]]) {
      ctx.fillStyle = running ? 'rgba(225,225,215,.3)' : 'rgba(0,0,0,0)'; ctx.beginPath(); ctx.arc(hx, 0, R, 0, 7); ctx.fill(); if (running) { ctx.strokeStyle = 'rgba(30,30,30,.4)'; ctx.lineWidth = Math.max(0.12, 1 / z); ctx.stroke(); }
      ctx.strokeStyle = running ? 'rgba(40,40,40,.35)' : 'rgba(35,35,30,.85)'; ctx.lineWidth = 0.45;
      for (let b = 0; b < 3; b++) { const a = dir * spin + b * 2.094 + (dir < 0 ? 1 : 0); ctx.beginPath(); ctx.moveTo(hx, 0); ctx.lineTo(hx + Math.cos(a) * R, Math.sin(a) * R); ctx.stroke(); }
      ctx.fillStyle = '#2a2c24'; ctx.beginPath(); ctx.arc(hx, 0, 0.45, 0, 7); ctx.fill();
    }
    ctx.restore();
    if (!u.alive) { ctx.strokeStyle = '#111'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(u.x - 3, u.y - 3); ctx.lineTo(u.x + 3, u.y + 3); ctx.moveTo(u.x + 3, u.y - 3); ctx.lineTo(u.x - 3, u.y + 3); ctx.stroke(); }
    else if (u.hp < 100) { const bw = 8, by = u.y - R - 1; ctx.fillStyle = '#300'; ctx.fillRect(u.x - bw / 2, by, bw, 0.6); ctx.fillStyle = '#4c4'; ctx.fillRect(u.x - bw / 2, by, bw * u.hp / 100, 0.6); }
    ctx.globalAlpha = 1;
  }
  // A pallet of shell boxes (olive boxes for HE, grey-green with a white band for smoke), drawn at the current origin.
  function crateShape(x, y, ammo, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a || 0);
    ctx.fillStyle = '#a5844f'; ctx.fillRect(-1.1, -0.9, 2.2, 1.8);   // wooden pallet
    if (ammo === 'infantry' || ammo === 'cram') {
      ctx.fillStyle = ammo === 'infantry' ? '#356144' : '#2f597c'; ctx.fillRect(-1, -0.8, 2, 1.6);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 1.15px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ammo === 'infantry' ? 'IN' : 'C', 0, 0); ctx.restore(); return;
    }
    if(ammo==='supplies') {
      ctx.fillStyle='#82552e'; ctx.fillRect(-1,-.8,2,1.6);
      ctx.fillStyle='#e4c89b';
      for(const x of [-.8,.56]) ctx.fillRect(x,-.88,.24,1.76);
      ctx.fillStyle='#fff'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.font='bold 1.25px system-ui';
      ctx.fillText('S',0,0); ctx.restore(); return;
    }
    if (ammo === 'mines') { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = '#4f5a2c'; ctx.beginPath(); ctx.arc(-0.5 + i, -0.42 + j * 0.84, 0.4, 0, 7); ctx.fill(); ctx.fillStyle = '#2f3518'; ctx.beginPath(); ctx.arc(-0.5 + i, -0.42 + j * 0.84, 0.12, 0, 7); ctx.fill(); } ctx.restore(); return; }   // M15 mines
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { ctx.fillStyle = ammo === 'smoke' ? '#7b8577' : '#56602f'; ctx.fillRect(-1.0 + i * 1.02, -0.85 + j * 0.57, 0.96, 0.52);
      if (ammo === 'smoke') { ctx.fillStyle = '#e8e8e0'; ctx.fillRect(-1.0 + i * 1.02 + 0.4, -0.85 + j * 0.57, 0.12, 0.52); } }
    ctx.restore();
  }
  function drawCrates(state,team,room) {
    const list=state.crates || [], shown=new Set();   // Dec 18 (Yusuf): crates have no captions
    for (const c of list) { if (c.x < vb[0] || c.x > vb[2] || c.y < vb[1] || c.y > vb[3]) continue;
      if (c.cache!=null) {
        // Do not reveal how a defended building is staffed through its supplies.
        if ((state.inv.cur>c.cache ? c.team===team : c.team!==team) || cam.zoom<1.5) continue;
        const cut=room?.building!=null && room.building===c.building;
        if (cut && c.floor!==room.floor) continue;
        const group=c.building ?? 'outside'+c.cache;
        if (shown.has(group)) continue;
        shown.add(group);
        ctx.save(); ctx.translate(c.x,c.y); ctx.scale(.68,.68); crateShape(0,0,'infantry',0); ctx.restore();
        continue;
      }
      const local=c.ammo==='infantry' && defenceZone(state,c)>=0;
      if (c.ammo === 'infantry' && !local) {
        ctx.save(); ctx.strokeStyle = 'rgba(34,106,53,.7)'; ctx.lineWidth = 1.5 / cam.zoom;
        ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]); ctx.beginPath(); ctx.arc(c.x, c.y, SUPPLY_RADIUS, 0, 7); ctx.stroke(); ctx.restore();
      }
      if (cam.zoom < 0.8) { ctx.fillStyle = c.ammo === 'smoke' ? '#7b8577' : c.ammo === 'supplies' ? '#a87735' : '#56602f'; ctx.fillRect(c.x - 2.5, c.y - 2.5, 5, 5); continue; }
      crateShape(c.x, c.y, c.ammo, c.a);
    }
  }
  // Barbed wire: a concertina, drawn as a dark line with loops along it (the part still being laid grows as the man walks).
  function drawWire(list) {
    const k = 1 / cam.zoom;
    for (const w of list) { const [ax, ay] = w.a, [bx, by] = w.b, L = Math.hypot(bx - ax, by - ay); if (L < 0.2) continue;
      if (Math.max(ax, bx) < vb[0] || Math.min(ax, bx) > vb[2] || Math.max(ay, by) < vb[1] || Math.min(ay, by) > vb[3]) continue;
      if (cam.zoom < 0.8) { ctx.strokeStyle = '#3d3f42'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); continue; }
      const ux = (bx - ax) / L, uy = (by - ay) / L; ctx.strokeStyle = '#2f3134'; ctx.lineWidth = Math.max(0.1, 1.1 * k);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); for (let d = 0; d < L; d += 0.45) { const cx = ax + ux * d, cy = ay + uy * d; ctx.moveTo(cx + 0.5, cy); ctx.arc(cx, cy, 0.5, 0, 7); } ctx.stroke(); }
  }
  // Your own anti-tank mines (the enemy never sees them): an olive disc with a dark fuze.
  function drawMines(list) {
    const k = 1 / cam.zoom, r = Math.max(0.45, 3 * k);
    for (const m of list) { if (m.x < vb[0] || m.x > vb[2] || m.y < vb[1] || m.y > vb[3]) continue;
      ctx.fillStyle = '#5b6630'; ctx.strokeStyle = '#1f240f'; ctx.lineWidth = Math.max(0.06, 0.8 * k); ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1f240f'; ctx.beginPath(); ctx.arc(m.x, m.y, r * 0.3, 0, 7); ctx.fill(); }
  }
  // Defences drawn as what they are (Yusuf, Dec 16): built in their real colours, blueprints the same shape in blue.
  const BLUEPRINT = '#1f6fd6', BLUE_FILL = 'rgba(70,150,255,.28)';
  function wireShape(a, b, col) {
    const [ax, ay] = a, [bx, by] = b, L = Math.hypot(bx - ax, by - ay), k = 1 / cam.zoom; if (L < 0.2) return;
    ctx.strokeStyle = col; ctx.setLineDash([]);
    if (cam.zoom < 0.8) { ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); return; }
    const ux = (bx - ax) / L, uy = (by - ay) / L; ctx.lineWidth = Math.max(0.1, 1.1 * k);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); for (let d = 0; d < L; d += 0.45) { const cx = ax + ux * d, cy = ay + uy * d; ctx.moveTo(cx + 0.5, cy); ctx.arc(cx, cy, 0.5, 0, 7); } ctx.stroke();
  }
  function bagShape(a, b, dark, light) {
    const k = 1 / cam.zoom; ctx.setLineDash([]); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b);
    ctx.strokeStyle = dark; ctx.lineWidth = Math.max(4 * k, 1.25); ctx.stroke();
    ctx.strokeStyle = light; ctx.lineWidth = Math.max(2 * k, 0.95);
    ctx.setLineDash([0.85, 0.11]); ctx.stroke(); ctx.setLineDash([]);
  }
  function mineShape(x, y, body, fuze) {
    const k = 1 / cam.zoom, r = Math.max(0.45, 3 * k); ctx.setLineDash([]);
    ctx.fillStyle = body; ctx.strokeStyle = fuze; ctx.lineWidth = Math.max(0.06, 0.8 * k); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = fuze; ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, 7); ctx.fill();
  }
  // The shelter's open ends coincide with the entry and exit waypoints.
  function shelterShape(x,y,blueprint,angle=0) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(angle); ctx.setLineDash([]);
    const edge=blueprint || '#493a25', face=blueprint ? '#daeaff' : '#c9a868';
    ctx.fillStyle=blueprint ? BLUE_FILL : '#484237'; ctx.fillRect(-3.5,-1.75,7,3.5);
    ctx.fillStyle=blueprint ? '#94c6ff' : '#8b8271'; ctx.fillRect(-3,-1.5,6,3);
    for(const k of [-1,1]) {
      bagShape([-3.5,k*1.86],[3.5,k*1.86],edge,face);
      for(const end of [-3.3,3.3]) bagShape([end,k*1.9],[end,k*.85],edge,face);
    }
    ctx.strokeStyle=edge; ctx.lineWidth=.13;
    ctx.beginPath();ctx.moveTo(-3,0);ctx.lineTo(3,0);
    for(const k of [-1,1]) {
      ctx.moveTo(k*2.45,-.45);ctx.lineTo(k*3,0);ctx.lineTo(k*2.45,.45);
    }
    ctx.stroke();ctx.restore();
  }
  function hascoShape(x,y,blueprint,angle=0) {
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.setLineDash([]);
    const edge=blueprint || '#554d39';
    ctx.lineWidth=.1;ctx.strokeStyle=edge;
    for(const row of [1,0]) for(let i=0;i<7;i++) {
      const a=i-3.5,b=row ? .65 : -.65;
      ctx.fillStyle=blueprint ? (row?'#b7deff':'#71abe6') : row?'#d9c69b':'#a29373';
      ctx.fillRect(a,b,1,1.3);ctx.strokeRect(a,b,1,1.3);
      if(cam.zoom>6) {
        ctx.save();ctx.globalAlpha*=.45;ctx.lineWidth=.047;
        ctx.beginPath();
        for(let j=1;j<4;j++) {
          ctx.moveTo(a+j/4,b);ctx.lineTo(a+j/4,b+1.3);
          ctx.moveTo(a,b+j*.325);ctx.lineTo(a+1,b+j*.325);
        }
        ctx.stroke();ctx.restore();
      }
    }
    ctx.strokeStyle=edge; ctx.lineWidth=.2;ctx.beginPath();
    ctx.moveTo(-3.5,.65);ctx.lineTo(3.5,.65);ctx.stroke();
    wireShape([-3.5,-.44],[3.5,-.44],blueprint || '#2e332c');
    ctx.restore();
  }
  // A blueprint piece, drawn as the thing it will be, in blue (red while the eraser is over it).
  function blueprintPiece(what, t, col) {
    const fill = col === BLUEPRINT ? 'rgba(200,225,255,.95)' : 'rgba(255,215,210,.95)';
    if (what === 'traps') drawTrap(...t.p, col);
    else if (what === 'shelter') shelterShape(...t.p,col,t.angle);
    else if (what==='hasco') hascoShape(...t.p,col,t.angle);
    else if (what === 'mines') mineShape(...(t.p || t.a), fill, col);
    else if (what === 'wire') wireShape(t.a, t.b, col);
    else bagShape(t.a, t.b, col, fill);
  }
  // The engineers' plan (dashed: still to lay; red crosses: can't be reached) and the line being drawn.
  function drawTrap(x,y,blueprint) {
    const k=1/cam.zoom, r=Math.max(5*k,1.45);
    ctx.save(); ctx.translate(x,y);
    if (blueprint) {
      ctx.beginPath(); ctx.arc(0,0,1.65*r,0,Math.PI*2);
      ctx.fillStyle='rgba(255,255,255,.65)'; ctx.fill();
      ctx.setLineDash([3*k,2*k]); ctx.strokeStyle=blueprint; ctx.lineWidth=1.6*k; ctx.stroke();
    }
    ctx.setLineDash([]); ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-r,-r); ctx.lineTo(r,r); ctx.moveTo(-r,r); ctx.lineTo(r,-r);
    ctx.lineWidth=Math.max(blueprint ? 2.5*k : 4*k,0.75);
    ctx.strokeStyle=blueprint || '#232b2b'; ctx.stroke();
    if (!blueprint) { ctx.lineWidth=Math.max(1*k,0.25); ctx.strokeStyle='#d3d8c9'; ctx.stroke(); }
    ctx.restore();
  }
  function planLabel(x,y,text,col) {
    const k=1/cam.zoom;
    ctx.font = 'bold ' + 12*k + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12*k;
    ctx.fillStyle = col; ctx.fillRect(x-w/2,y-9*k,w,18*k);
    ctx.fillStyle = 'white'; ctx.fillText(text,x,y);
  }
  function drawAccess(z) {
    const k=1/cam.zoom;
    for (const [point,air] of [[z.gate,false],[z.lz,true]]) if (point) {
      const {x,y}=point, colour=air?'#11634f':'#224d90', radius=Math.max(10*k,air?10:9);
      ctx.save(); ctx.beginPath(); ctx.arc(x,y,radius,0,Math.PI*2);
      ctx.fillStyle='#fff9'; ctx.fill(); ctx.strokeStyle=colour; ctx.lineWidth=2*k; ctx.stroke();
      ctx.font='bold '+15*k+'px system-ui'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillStyle=colour; ctx.fillText(air?'H':'↔',x,y);
      const stacked=air && z.gate && Math.abs(x-z.gate.x)<110*k && Math.abs(y-z.gate.y)<32*k;
      planLabel(x,stacked?z.gate.y-Math.max(10*k,9)-34*k:y-radius-12*k,air?'CHINOOK':'TRUCK IN / OUT',colour);
      ctx.restore();
    }
  }
  function drawPlans(state,plan,team,logistics) {
    const k = 1/cam.zoom;
    ctx.save();
    for (const {x,y} of state.traps || []) drawTrap(x,y);
    for (const {a,b} of state.sandbags || []) bagShape(a, b, '#493a25', '#c9a868');
    for (const h of state.shelters || []) shelterShape(h.x,h.y,null,h.angle);
    for (const h of state.hasco || []) hascoShape(h.x,h.y,null,h.angle);
    const plans=team==='red'?state.attackPlans:state.plans;
    if (!plans) { ctx.restore(); return; }
    const label=planLabel;
    function stroke(line,col) {
      if (line.length === 2 && line[0][0] === line[1][0] && line[0][1] === line[1][1]) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(...line[0], 5*k, 0, 2*Math.PI); ctx.fill(); return;
      }
      ctx.beginPath(); for (const [x,y] of line) ctx.lineTo(x,y);
      ctx.setLineDash([7*k,4*k]); ctx.strokeStyle = col; ctx.lineWidth = 3*k; ctx.stroke(); ctx.setLineDash([]);
    }
    for (const [i,z] of plans.entries()) {
      if (i < state.inv.cur) continue;
      for (const j of z.jobs) for (const t of j.tasks) {
        const erase=plan?.erase?.has(t);
        if (t.s===2) continue;
        blueprintPiece(j.what, t, erase ? '#cd332f' : t.s===3 ? '#c0392b' : BLUEPRINT);
      }
      if (plan?.zone !== i && cam.zoom < 2) continue;
      for (const [n,p] of z.posts.entries()) {
        const room=plan?.room;
        if (room?.building!=null && (room.building!==p.building || room.floor!==p.floor)) continue;
        const prefix=p.slot==='medic' ? '+' : p.slot==='reserve' ? 'R' : p.slot==='hmg' ? 'HMG' : p.slot==='sniper' ? 'SN' : 'G';
        ctx.fillStyle = room?.selected?.post===p.id ? '#ad5e00' : p.slot==='medic' ? '#aa3232' :
          p.slot==='reserve' ? '#694784' : p.slot==='hmg' ? '#7a4b12' : p.slot==='sniper' ? '#3d5a1e' : p.unit ? '#27643e' : '#244e74';
        ctx.beginPath(); ctx.arc(p.x,p.y,4*k,0,7); ctx.fill();
        if (Number.isFinite(p.face)) {
          ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 2*k;
          ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x+Math.cos(p.face)*18*k,p.y+Math.sin(p.face)*18*k); ctx.stroke();
        }
        const overlap=z.posts.slice(0,n).filter(q=>Math.hypot(q.x-p.x,q.y-p.y)<15*k &&
          (room?.building==null || q.floor===p.floor)).length;
        label(p.x,p.y-(19+19*overlap)*k,prefix+(n+1)+(room?.building!=null?'':p.floor?' F'+p.floor:' G'),ctx.fillStyle);
      }
      // Squad defence areas: each man's spot, a small ring with a tick the way he will face.
      for (const a of z.areas || []) for (const p of a.spots || []) {
        const room=plan?.room;
        if (room?.building!=null && (room.building!==p.building || room.floor!==p.floor)) continue;
        ctx.strokeStyle='#1d6b4a'; ctx.lineWidth=2*k; ctx.beginPath(); ctx.arc(p.x,p.y,3*k,0,7); ctx.stroke();
        if (Number.isFinite(p.face)) { ctx.beginPath(); ctx.moveTo(p.x+Math.cos(p.face)*3*k,p.y+Math.sin(p.face)*3*k); ctx.lineTo(p.x+Math.cos(p.face)*9*k,p.y+Math.sin(p.face)*9*k); ctx.stroke(); }
      }
    }
    // Supply mission routes: one line per mission, with white points to drag (a dragged point shows where it will go).
    if (logistics) for (const m of state.missions || []) {
      if (m.team !== team || !m.line) continue;
      const drag = plan?.routeDrag?.mission === m.id ? plan.routeDrag : null;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); m.line.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 7*k; ctx.stroke();
      ctx.strokeStyle = '#1f6fd6'; ctx.lineWidth = 3.5*k; ctx.setLineDash([10*k,6*k]); ctx.stroke(); ctx.setLineDash([]);
      for (const [i,p] of m.points.entries()) {
        const [x,y] = drag?.index === i ? [drag.x,drag.y] : p;
        if (drag?.index === i) { ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(x,y); ctx.strokeStyle='#1f6fd6'; ctx.lineWidth=2*k; ctx.stroke(); }
        ctx.beginPath(); ctx.arc(x,y,7*k,0,7); ctx.fillStyle='white'; ctx.fill(); ctx.strokeStyle='#1f6fd6'; ctx.lineWidth=3*k; ctx.stroke();
      }
      const [ex,ey] = m.line[m.line.length-1]; label(ex,ey-22*k,'SUPPLY MISSION','#1f6fd6');
    }
    if (plan && plan.zone >= 0) {
      const o = state.invasion.objectives[plan.zone];
      if (o.drop && plan.tab === 'logistics') {
        const {x,y} = o.drop;
        ctx.beginPath(); ctx.arc(x,y,7*k,0,Math.PI*2);
        ctx.strokeStyle = '#6c471b'; ctx.lineWidth = 2*k; ctx.stroke();
        label(x,y+20*k,'DELIVERY','#6c471b');
      }
      if (plan.rally) {
        const {x,y}=plan.rally;
        ctx.save();
        ctx.strokeStyle='#923b18'; ctx.lineWidth=2*k;
        ctx.setLineDash([6*k,5*k]); ctx.beginPath(); ctx.moveTo(o.x,o.y); ctx.lineTo(x,y); ctx.stroke();
        if (plan.rally.radius>5) {
          ctx.beginPath(); ctx.arc(x,y,plan.rally.radius,0,2*Math.PI);
          ctx.fillStyle='rgba(177,99,37,.09)'; ctx.fill(); ctx.stroke();
        }
        ctx.setLineDash([]); ctx.fillStyle='#fff5df';
        ctx.beginPath(); ctx.arc(x,y,11*k,0,2*Math.PI); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x-5*k,y); ctx.lineTo(x+5*k,y); ctx.moveTo(x,y-5*k); ctx.lineTo(x,y+5*k); ctx.stroke();
        label(x,y+26*k,'RALLY HERE','#843411');
        ctx.restore();
      }
      if (plan.spawn) {
        const {x,y}=plan.spawn;
        ctx.beginPath(); ctx.arc(x,y,9*k,0,Math.PI*2);
        ctx.strokeStyle='#164969'; ctx.lineWidth=3*k; ctx.stroke();
        label(x,y+24*k,'DEPLOY HERE','#164969');
      }
      if (plan.line && plan.tool==='erase') {
        const [x,y]=plan.line[plan.line.length-1];
        ctx.beginPath(); ctx.arc(x,y,plan.radius,0,Math.PI*2);
        ctx.lineWidth=2*k; ctx.strokeStyle='#a22929'; ctx.stroke();
      } else if (plan.line && plan.tool==='traps') drawTrap(...plan.line[0],BLUEPRINT);
      else if (plan.line && plan.tool==='shelter') shelterShape(...plan.line[0],BLUEPRINT,plan.angle);
      else if (plan.walls) {
        for (const w of plan.walls) hascoShape(...w.p,BLUEPRINT,w.angle);
        if (plan.walls.length) {
          const a=plan.walls[0], b=plan.walls[plan.walls.length-1];
          ctx.save();ctx.translate((a.p[0]+b.p[0])/2,(a.p[1]+b.p[1])/2);
          ctx.rotate(a.angle);ctx.translate(0,-.9);ctx.scale(k,k);
          ctx.setLineDash([]);ctx.beginPath();
          ctx.moveTo(-4,-3);ctx.lineTo(-4,-20);ctx.lineTo(-11,-20);ctx.lineTo(0,-34);
          ctx.lineTo(11,-20);ctx.lineTo(4,-20);ctx.lineTo(4,-3);ctx.closePath();
          ctx.fillStyle='#c63a25';ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.fill();ctx.stroke();ctx.restore();
        }
      }
      else if (plan.line && plan.tool==='mines') { stroke(plan.line,'rgba(31,111,214,.5)'); let left=0;
        for (let i=1;i<plan.line.length;i++) { const [ax,ay]=plan.line[i-1],[bx,by]=plan.line[i],d=Math.hypot(bx-ax,by-ay);
          for (let q=left;q<=d;q+=ENG.mines.gap) mineShape(ax+(bx-ax)*q/d,ay+(by-ay)*q/d,'rgba(200,225,255,.95)',BLUEPRINT); left=(left-d)%ENG.mines.gap; if (left<0) left+=ENG.mines.gap; } }
      else if (plan.line && (plan.tool==='wire' || plan.tool==='sandbags')) { for (let i=1;i<plan.line.length;i++) blueprintPiece(plan.tool,{a:plan.line[i-1],b:plan.line[i]},BLUEPRINT); }
      else if (plan.line) stroke(plan.line,'#226499');

    }
    ctx.restore();
  }
  function drawJobs(jobs, draw) {
    const k = 1 / cam.zoom; ctx.lineCap = 'round';
    for (const j of jobs) for (const t of j.tasks) { if (t.s === 2) continue; const col = t.s === 3 ? 'rgba(210,40,30,.9)' : 'rgba(120,85,20,.95)';
      blueprintPiece(j.what, t, t.s === 3 ? 'rgba(210,40,30,.9)' : BLUEPRINT); }
    if (draw && draw.pts.length) { const col = draw.bad ? '210,40,30' : draw.what === 'wire' ? '70,70,75' : '90,105,40';
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 6 * k; ctx.beginPath(); draw.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
      ctx.strokeStyle = `rgba(${col},1)`; ctx.lineWidth = 3 * k; ctx.stroke();
      const [lx, ly] = draw.pts[draw.pts.length - 1]; ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)';
      const label = draw.bad ? 'NOT THROUGH BUILDINGS OR WATER' : `${draw.what === 'wire' ? 'BARBED WIRE' : 'AT MINES'} · ${Math.round(draw.len)} m`; ctx.strokeText(label, lx + 6 * k, ly - 4 * k); ctx.fillStyle = `rgba(${col},1)`; ctx.fillText(label, lx + 6 * k, ly - 4 * k); }
  }
  // Invasion: the defenders' no-entry zone (blue wash, dashed edge) and the five objectives (gold = the one being fought
  // for now, red = taken, grey-blue = still to come), each with its number and name; the compound's name when zoomed in.
  function drawInvasion(state, team) {
    const V = state.invasion, I = state.inv || { cur: 0 }; if (!V) return; const k = 1 / cam.zoom; ctx.lineJoin = 'round';
    const path = P => { ctx.beginPath(); P.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); };
    // the edge point nearest the middle of the map: where the zone's name goes
    const mid = [(map.bounds.minX + map.bounds.maxX) / 2, (map.bounds.minY + map.bounds.maxY) / 2], nearMiddle = Z => Z.reduce((b, p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < Math.hypot(b[0] - mid[0], b[1] - mid[1]) ? p : b, Z[0]);
    // Dec 17 (Yusuf): the no-player zone: nobody may go in. Dark red wash, solid red edge.
    (V.noPlayer || []).forEach((Z, zi) => { path(Z); ctx.fillStyle = 'rgba(120,20,20,.28)'; ctx.fill(); ctx.strokeStyle = 'rgba(200,30,30,.95)'; ctx.lineWidth = 4 * k; ctx.stroke();
      if (V.small && zi) return;   // the small map's extra piece joins the first one: one name is enough
      const at = nearMiddle(Z); ctx.font = `bold ${13 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.strokeText('NO-PLAYER ZONE', at[0], at[1] - 26 * k); ctx.fillStyle = 'rgba(170,20,20,1)'; ctx.fillText('NO-PLAYER ZONE', at[0], at[1] - 26 * k); });
    // Small map (Dec 18): the full map's blue zone is only where the attackers put their HQ and rally posts (dashed, no
    // wash; the defenders may go in). The defenders' no-entry zone is drawn with a solid edge.
    for (const Z of V.rally || []) { path(Z); ctx.setLineDash([14 * k, 8 * k]); ctx.strokeStyle = 'rgba(42,92,184,.75)'; ctx.lineWidth = 3 * k; ctx.stroke(); ctx.setLineDash([]);
      const at = nearMiddle(Z); ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)';
      const label = 'ATTACKERS\' RALLY ZONE'; ctx.strokeText(label, at[0], at[1] + 8 * k); ctx.fillStyle = 'rgba(42,92,184,1)'; ctx.fillText(label, at[0], at[1] + 8 * k); }
    // Dec 17 (Yusuf): south of the line only defenders may go. Red dashed edge and label, no wash.
    for (const Z of V.noAttack || []) { const y = Z[0][1]; ctx.beginPath(); ctx.moveTo(Z[0][0], y); ctx.lineTo(Z[1][0], y); ctx.setLineDash([14 * k, 8 * k]); ctx.strokeStyle = 'rgba(192,57,43,.9)'; ctx.lineWidth = 3 * k; ctx.stroke(); ctx.setLineDash([]);
      ctx.font = `bold ${13 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)';
      const label = team === 'blue' ? 'DEFENDERS ONLY' : 'DEFENDERS ONLY · NO ENTRY FOR ATTACKERS', x = (map.bounds.minX + map.bounds.maxX) / 2;
      ctx.strokeText(label, x, y + 8 * k); ctx.fillStyle = 'rgba(170,40,30,1)'; ctx.fillText(label, x, y + 8 * k); }
    for (const Z of V.noEntry || []) { path(Z); ctx.fillStyle = `rgba(42,92,184,${V.small ? .2 : .1})`; ctx.fill(); if (!V.small) ctx.setLineDash([14 * k, 8 * k]); ctx.strokeStyle = 'rgba(42,92,184,.9)'; ctx.lineWidth = 3 * k; ctx.stroke(); ctx.setLineDash([]);
      const at = nearMiddle(Z); ctx.font = `bold ${13 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)';
      const label = team === 'blue' ? 'NO ENTRY FOR DEFENDERS' : 'DEFENDERS\' NO-ENTRY ZONE'; ctx.strokeText(label, at[0], at[1] - 8 * k); ctx.fillStyle = 'rgba(42,92,184,1)'; ctx.fillText(label, at[0], at[1] - 8 * k); }
    for (const o of V.objectives) {
      const taken = o.n - 1 < I.cur, now = o.n - 1 === I.cur, col = taken ? '192,57,43' : now ? '230,160,0' : '70,90,120';
      path(o.poly);
      for (const hole of o.holes || []) { hole.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath(); }
      ctx.fillStyle = `rgba(${col},${now ? 0.22 : 0.12})`; ctx.fill(); ctx.strokeStyle = `rgba(${col},.95)`; ctx.lineWidth = (now ? 4 : 2.5) * k; if (!now && !taken) ctx.setLineDash([8 * k, 5 * k]); ctx.stroke(); ctx.setLineDash([]);
      let top = Infinity; for (const p of o.poly) top = Math.min(top, p[1]);
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3.5 * k; ctx.strokeStyle = 'rgba(255,255,255,.92)';
      const lines = [[`OBJ ${o.n} · ${o.name.toUpperCase()}${taken ? ' · TAKEN' : ''}`, `bold ${14 * k}px system-ui`]];
      if (cam.zoom > 0.6) lines.push([o.compound, `${11 * k}px system-ui`]);
      if (now && I.hold > 0) lines.push([Math.floor(I.hold/V.hold*100) + '% · ' + (I.rate > 0 ? Math.ceil((V.hold-I.hold)/I.rate) + ' s' : I.rate < 0 ? 'RECOVERING' : 'TIED'), `bold ${12 * k}px system-ui`]);
      let y = top - 4 * k; for (const [t, f] of lines.reverse()) { ctx.font = f; ctx.strokeText(t, o.x, y); ctx.fillStyle = `rgba(${col},1)`; ctx.fillText(t, o.x, y); y -= parseFloat(f.match(/([\d.]+)px/)[1]) * 1.15; }
    }
  }
  // Night ground: faint squares, and darkness closing in at the top and bottom of the map.
  const tracers = createTracers(ctx);
  function drawNight() {
    const B = map.bounds; ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1 / cam.zoom; ctx.beginPath();
    for (let x = B.minX + 15; x < B.maxX; x += 20) { ctx.moveTo(x, B.minY); ctx.lineTo(x, B.maxY); } for (let y = B.minY + 10; y < B.maxY; y += 20) { ctx.moveTo(B.minX, y); ctx.lineTo(B.maxX, y); } ctx.stroke();
    for (const [y0, y1] of [[B.minY, B.minY + 34], [B.maxY, B.maxY - 44]]) { const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(2,5,4,.85)'); g.addColorStop(1, 'rgba(2,5,4,0)'); ctx.fillStyle = g; ctx.fillRect(B.minX, Math.min(y0, y1), B.maxX - B.minX, Math.abs(y1 - y0)); }
  }
  // A lesson's marks: what to shoot at (red), where to go and which way (yellow), how close is close enough to kill, and who is who.
  const KILL_RANGE = SMOKE.range, SHORT = { 'Squad Leader': 'SL', 'Team Leader': 'TL', 'Automatic Rifleman': 'AR', Grenadier: 'GR', Rifleman: 'RM', 'Rifleman (marksman)': 'RM', 'Machine gunner': 'MG', 'Machine Gunner': 'MG', 'Gun Team Leader': 'TL', 'Anti-tank Soldier': 'AT' };
  function drawGuide(state, visible) {
    const S = state.scenario; if (!S) return;
    const k = 1 / cam.zoom; ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const words = (t, x, y, col, size = 12) => { ctx.font = `bold ${size * k}px system-ui`; ctx.lineWidth = 3.5 * k; ctx.strokeStyle = 'rgba(6,14,12,.9)'; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y); };
    const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 300);
    for (const g of S.guide || []) {
      if (g.kind === 'way') {
        ctx.strokeStyle = 'rgba(255,210,58,.85)'; ctx.lineWidth = 3 * k; ctx.setLineDash([9 * k, 7 * k]); ctx.beginPath(); g.line.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.setLineDash([]);
        const [[ax, ay], [bx, by]] = g.line.slice(-2), a = Math.atan2(by - ay, bx - ax), L = 11 * k; ctx.fillStyle = '#ffd23a';
        ctx.beginPath(); ctx.moveTo(bx + Math.cos(a) * L, by + Math.sin(a) * L); ctx.lineTo(bx + Math.cos(a + 2.3) * L, by + Math.sin(a + 2.3) * L); ctx.lineTo(bx + Math.cos(a - 2.3) * L, by + Math.sin(a - 2.3) * L); ctx.fill(); continue;
      }
      if (g.kind === 'smoke') { ctx.fillStyle = 'rgba(225,228,224,.16)'; ctx.strokeStyle = `rgba(235,238,232,${pulse})`; ctx.lineWidth = 2 * k; ctx.setLineDash([5 * k, 4 * k]); ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); words(g.label, g.x, g.y, '#eef0ea', 11); continue; }
      if (g.kind === 'shift') { ctx.setLineDash([5 * k, 4 * k]); ctx.strokeStyle = '#ff9d86'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 7); ctx.stroke(); ctx.setLineDash([]); ctx.textAlign = 'left'; words(g.label, g.x + g.r + 6 * k, g.y, '#ff9d86', 11); for (const i of [0, 1, 2, 3]) { const a = i * Math.PI / 2, q = g.r * .35, t = g.r * .6; ctx.fillStyle = '#ff9d86'; ctx.beginPath(); ctx.moveTo(g.x + Math.cos(a) * t, g.y + Math.sin(a) * t); ctx.lineTo(g.x + Math.cos(a + .5) * q, g.y + Math.sin(a + .5) * q); ctx.lineTo(g.x + Math.cos(a - .5) * q, g.y + Math.sin(a - .5) * q); ctx.fill(); } /* arrows: it can be dragged */ ctx.textAlign = 'center'; continue; }
      const go = g.kind === 'go', col = go ? '255,210,58' : '235,90,66';
      if (!go && S.step > 2) { ctx.setLineDash([5 * k, 6 * k]); ctx.strokeStyle = 'rgba(245,235,215,.55)'; ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.arc(g.x, g.y, KILL_RANGE, 0, 7); ctx.stroke(); ctx.setLineDash([]); words('35 m', g.x + KILL_RANGE * 0.75, g.y - KILL_RANGE * 0.75, '#f5ebd7', 11); }
      ctx.fillStyle = `rgba(${col},.13)`; ctx.strokeStyle = `rgba(${col},${pulse})`; ctx.lineWidth = 2.5 * k; ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 7); ctx.fill(); ctx.stroke();
      if (go) words(g.label, g.x, g.y + (g.y > S.guide[0].y ? 1 : -1) * (g.r + 10 * k), '#ffe08a'); else if (S.step !== 6 && !S.shift) words(g.label, g.x, g.y - g.r - 10 * k, '#ffb3a3');
    }
    const r = Math.max(0.9, 6 * k), men = state.units.filter(u => u.alive && u.team === 'blue' && SHORT[u.role]);
    // a filled tag on the left of a man: you, and the enemy
    const tag = (t, x, y, bg, col) => { ctx.font = `bold ${11 * k}px system-ui`; const w = ctx.measureText(t).width + 12 * k, h = 18 * k, x1 = x - r - 3 * k - w; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x1, y - h / 2, w, h, 3 * k); ctx.fill(); ctx.fillStyle = col; ctx.fillText(t, x1 + w / 2, y + 0.5 * k); };
    // each fire team: a bracket down its left side with its name
    const roomy = S.guide || cam.zoom >= 4.5;   // (zoomed out there is only room for the squads' names)
    for (const q of state.squads) if (q.team === 'blue') for (const t of roomy && q.teams?.length ? q.teams : [q]) {
      const m = men.filter(u => t.unitIds.includes(u.id) && (t === q || u.role !== 'Squad Leader')); if (!m.length) continue;
      const f = m.find(u => u.focus)?.focus, side = !S.guide && f && f.x < m[0].x ? 1 : -1;   // on the side away from where they are to shoot
      const x = (side < 0 ? Math.min : Math.max)(...m.map(u => u.x)) + side * (r + (roomy ? 30 : 8) * k), y0 = Math.min(...m.map(u => u.y)) - r - 5 * k, y1 = Math.max(...m.map(u => u.y)) + r + 5 * k;
      ctx.strokeStyle = '#5b9fe0'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.moveTo(x - side * 6 * k, y0); ctx.lineTo(x, y0); ctx.lineTo(x, y1); ctx.lineTo(x - side * 6 * k, y1); ctx.stroke();
      const role = S.roles?.[t.key]; ctx.textAlign = side < 0 ? 'right' : 'left'; words(t.name.toUpperCase().replace('MACHINE GUN', 'MG').replace('ANTI-TANK SOLDIER', 'ANTI-TANK'), x + side * 6 * k, (y0 + y1) / 2 - (role ? 8 * k : 0), '#6fb2f2', 13);
      if (role) words(role === 'pin' ? S.shift ? 'SHIFTED' : 'PINNING' : 'ASSAULT', x - 6 * k, (y0 + y1) / 2 + 8 * k, role === 'pin' ? '#ff9d86' : '#ffd23a', 11); ctx.textAlign = 'center';
    }
    for (const u of roomy ? men : []) {
      if (S.guide && u.role === 'Squad Leader') { tag('YOU (SL)', u.x, u.y, '#d9a934', '#14130c'); continue; }
      const mates = men.filter(o => o !== u && o.fireteam === u.fireteam), right = mates.length && u.x > mates.reduce((a, o) => a + o.x, 0) / mates.length;
      words(SHORT[u.role], u.x + (right ? 1 : -1) * (r + 11 * k), u.y, '#fff', 10);
    }
    for (const u of state.units) if (roomy && u.alive && u.team === 'red' && !u.kind && !u.mounted && (S.guide || visible.has(u.id))) tag(u.role.toUpperCase(), u.x, u.y, '#a8281c', '#fff');
    if (S.step === 0) words('ROAD · NIGHT', (map.bounds.minX + map.bounds.maxX) / 2, map.bounds.maxY - 26, '#f4f1e8', 34);
    ctx.restore();
  }
  // A scenario's closed ground (the convoy's end of the road): dark wash, dashed edge.
  function drawScenario(state) {
    const k = 1 / cam.zoom, B = map.bounds;
    for (const Z of state.scenario?.closed || []) {
      ctx.save(); ctx.beginPath(); ctx.rect(B.minX, B.minY, B.maxX - B.minX, B.maxY - B.minY); ctx.clip();
      ctx.beginPath(); Z.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
      ctx.fillStyle = 'rgba(20,10,8,.42)'; ctx.fill(); ctx.setLineDash([10 * k, 7 * k]); ctx.strokeStyle = 'rgba(224,92,66,.95)'; ctx.lineWidth = 2.5 * k; ctx.stroke(); ctx.setLineDash([]);
      const y = Math.max(...Z.map(p => p[1])) - 9 * k; ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(20,10,8,.85)';
      ctx.strokeText('ENEMY SIDE · NO ENTRY', 62, y); ctx.fillStyle = '#ffb39e'; ctx.fillText('ENEMY SIDE · NO ENTRY', 62, y); ctx.restore();
    }
  }
  // Supply bases (a ring and a flag in the side's colour) and the attackers' entry roads on the south edge (arrows).
  function drawBases(state, team) {
    const k = 1 / cam.zoom;
    for (const [t, side] of Object.entries(state.sides || {})) { const b = side.base; if (!b) continue; const col = t === 'blue' ? '42,92,184' : '192,57,43';
      ctx.fillStyle = `rgba(${col},.10)`; ctx.strokeStyle = `rgba(${col},.85)`; ctx.lineWidth = 2 * k; ctx.setLineDash([8 * k, 5 * k]); ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y - 22 * k); ctx.stroke();   // flag
      ctx.fillStyle = `rgba(${col},1)`; ctx.beginPath(); ctx.moveTo(b.x, b.y - 22 * k); ctx.lineTo(b.x + 14 * k, b.y - 18 * k); ctx.lineTo(b.x, b.y - 14 * k); ctx.fill();
      ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.85)';
      const label = `${side.warehouse ? 'ARMY BASE' : state.invasion && side.role==='attacker' ? 'ATTACKER HQ' : 'SUPPLY BASE'}${t === team ? '' : ' (enemy)'}`; ctx.strokeText(label, b.x, b.y + 4 * k); ctx.fillStyle = `rgba(${col},1)`; ctx.fillText(label, b.x, b.y + 4 * k);
      if (side.warehouse) {
        const {x,y,r} = side.warehouse;
        ctx.strokeStyle = '#704b10'; ctx.fillStyle = '#e8b14560'; ctx.lineWidth = 2*k;
        ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#845219'; ctx.fillRect(x-7*k,y-6*k,14*k,12*k);
        ctx.strokeStyle = 'white'; ctx.lineWidth = 3*k;
        ctx.strokeText('SUPPLY WAREHOUSE',x,y+9*k); ctx.fillText('SUPPLY WAREHOUSE',x,y+9*k);
      }
      for (const [ex, ey] of side.entries || []) { ctx.fillStyle = `rgba(${col},.9)`; ctx.beginPath(); ctx.moveTo(ex, ey - 16 * k); ctx.lineTo(ex - 8 * k, ey - 2 * k); ctx.lineTo(ex + 8 * k, ey - 2 * k); ctx.closePath(); ctx.fill(); }   // vehicles come in here
    }
  }
  // The bridge whose information card is open: a yellow outline along its deck.
  function drawBridgeSel(lines) {
    if (!lines) return; const k = 1 / cam.zoom; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [w, col] of [[10 * k + 4, 'rgba(255,210,58,.9)'], [3 * k, 'rgba(60,45,0,.9)']]) { ctx.strokeStyle = col; ctx.lineWidth = w;
      for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0][0], l[0][1]); for (const p of l) ctx.lineTo(p[0], p[1]); ctx.stroke(); } }
  }
  // Keep the labels legible over grid lines and unit markers at any zoom.
  function drawDeploymentPins(r) {
    if (!r) return;
    ctx.save(); ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.font='bold 13px system-ui';
    ctx.lineJoin='round'; ctx.lineWidth=2;
    for (const q of r.pickups) {
      const [x,y] = worldToScreen(q.x,q.y);
      ctx.fillStyle='#694716'; ctx.strokeStyle='white';
      ctx.fillRect(x-7,y-7,14,14); ctx.strokeRect(x-7,y-7,14,14);
      ctx.lineWidth=3;
      const label='Supplies '+(q.zone+1);
      ctx.strokeText(label,x,y-18); ctx.fillText(label,x,y-18);
    }
    for (const p of r.points) {
      if (!p.road && p.zone==null) continue;
      const [x,y] = worldToScreen(p.x,p.y);
      const active = r.at===p.id;
      ctx.fillStyle = active ? '#792716' : '#a63929';
      ctx.strokeStyle = active ? '#ffda75' : '#fff';
      ctx.lineWidth = active ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(x,y); ctx.lineTo(x-8,y+15); ctx.lineTo(x-55,y+15);
      ctx.lineTo(x-55,y+46); ctx.lineTo(x+55,y+46); ctx.lineTo(x+55,y+15);
      ctx.lineTo(x+8,y+15); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle='white'; ctx.fillText(p.name,x,y+31);
    }
    ctx.restore();
  }
  function drawRally(r) {
    if (!r) return; const k = 1 / cam.zoom;
    if (r.area) {
      ctx.save(); ctx.beginPath();
      for (const path of [r.area.poly,...r.area.holes]) {
        ctx.moveTo(...path[0]); for (const p of path.slice(1)) ctx.lineTo(...p); ctx.closePath();
      }
      ctx.lineJoin='round'; ctx.lineWidth=2*BASE_RADIUS;
      ctx.strokeStyle='#0f787037'; ctx.fillStyle='#0f787037';
      ctx.stroke(); ctx.fill('evenodd'); ctx.restore();
    }
    for (const q of r.points) {
      if (q.road || q.zone!=null) continue;
      if (q.id === r.at) { ctx.strokeStyle = 'rgba(255,210,58,.95)'; ctx.lineWidth = 4 * k; ctx.beginPath(); ctx.arc(q.x, q.y, q.base ? 40 : Math.max(10, 16 * k), 0, 7); ctx.stroke(); }
      if (q.base) continue;   // the base has its own flag (drawBases)
      ctx.fillStyle = 'rgba(42,92,184,.18)'; ctx.strokeStyle = 'rgba(42,92,184,.9)'; ctx.lineWidth = 2 * k; ctx.setLineDash([5 * k, 4 * k]); ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(6, 9 * k), 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - 24 * k); ctx.stroke();
      ctx.fillStyle = '#2a5cb8'; ctx.beginPath(); ctx.moveTo(q.x, q.y - 24 * k); ctx.lineTo(q.x + 16 * k, q.y - 24 * k); ctx.lineTo(q.x + 16 * k, q.y - 12 * k); ctx.lineTo(q.x, q.y - 12 * k); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${10 * k}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(q.n), q.x + 8 * k, q.y - 18 * k);
      ctx.font = `bold ${11 * k}px system-ui`; ctx.textBaseline = 'top'; ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,.85)'; const label = q.name;
      ctx.strokeText(label, q.x, q.y + 6 * k); ctx.fillStyle = '#2a5cb8'; ctx.fillText(label, q.x, q.y + 6 * k);
    }
  }
  // Track marks across soft ground (sim/tracks.js): two ruts per vehicle, darker and wider for a tank, with tread
  // bars when zoomed right in.
  function drawTracks(segs) {
    const z = cam.zoom; if (!segs.length || z < 0.3) return;
    const paths = { tank: new Path2D(), truck: new Path2D() }; let any = false;
    for (const s of segs) {
      if (Math.max(s.x0, s.x1) < vb[0] - 5 || Math.min(s.x0, s.x1) > vb[2] + 5 || Math.max(s.y0, s.y1) < vb[1] - 5 || Math.min(s.y0, s.y1) > vb[3] + 5) continue;
      const dx = s.x1 - s.x0, dy = s.y1 - s.y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L * s.g, ny = dx / L * s.g, p = paths[s.k] || paths.truck;
      p.moveTo(s.x0 + nx, s.y0 + ny); p.lineTo(s.x1 + nx, s.y1 + ny); p.moveTo(s.x0 - nx, s.y0 - ny); p.lineTo(s.x1 - nx, s.y1 - ny); any = true;
    }
    if (!any) return;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(38,29,18,.6)'; ctx.lineWidth = Math.max(0.62, 1.2 / z); ctx.stroke(paths.tank);
    ctx.strokeStyle = 'rgba(42,33,22,.52)'; ctx.lineWidth = Math.max(0.38, 1 / z); ctx.stroke(paths.truck);
    if (z > 1.5) { ctx.lineCap = 'butt'; ctx.setLineDash([0.16, 0.32]); ctx.strokeStyle = 'rgba(170,150,115,.45)'; ctx.lineWidth = 0.5; ctx.stroke(paths.tank); ctx.setLineDash([]); ctx.lineCap = 'round'; }   // tread bars pressed into the rut
  }
  // Shell craters, which stay for the rest of the game: a brown mud crater on grass and fields, a grey broken-concrete
  // crater on roads and paving, flattened trees in woods, and a hole torn in the roof of a building.
  function drawOpenings(state) {
    const z = cam.zoom;
    if (z < 0.35) return;
    for (const [bi, d] of Object.entries(state.damage)) for (const h of d.holes) {
      if (h.x < vb[0] || h.x > vb[2] || h.y < vb[1] || h.y > vb[3]) continue;
      ctx.save(); if (P.buildings[bi]) ctx.clip(P.buildings[bi].p);
      ctx.fillStyle = '#211915'; ctx.strokeStyle = '#d2a676'; ctx.lineWidth = 0.38;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, r = HOLE_RADIUS * (i % 2 ? 1 : 0.8);
        ctx.lineTo(h.x + r * Math.cos(a), h.y + r * Math.sin(a));
      }
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    for (const w of state.breaches) {
      ctx.save(); ctx.lineCap = 'round'; ctx.lineWidth = 1.8; ctx.strokeStyle = '#352818';
      ctx.beginPath(); ctx.moveTo(w.ax, w.ay); ctx.lineTo(w.bx, w.by); ctx.stroke();
      ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffdf84'; ctx.stroke(); ctx.restore();
    }
  }
  function drawCraters(list) {
    if (!list.length) return; const z = cam.zoom, CR = assets.craters || {};
    const one = c => {
      if (c.x < vb[0] - 15 || c.x > vb[2] + 15 || c.y < vb[1] - 15 || c.y > vb[3] + 15) return;
      if (z < 0.35) { ctx.fillStyle = c.kind === 'roof' ? '#2b2420' : c.kind === 'concrete' ? '#5d5d5a' : '#5a4632'; ctx.beginPath(); ctx.arc(c.x, c.y, 3, 0, 7); ctx.fill(); return; }
      const R = seeded(c.id || 1);
      const sprite = (list, size) => { const im = list && list.length ? list[(c.v || 0) % list.length] : null; if (!im) return false;
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a || 0); ctx.drawImage(im, -size / 2, -size / 2, size, size); ctx.restore(); return true; };
      const blob = (r, inner, outer) => { const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r); g.addColorStop(0, inner); g.addColorStop(0.55, inner); g.addColorStop(1, outer); ctx.fillStyle = g;
        ctx.beginPath(); for (let k = 0; k <= 20; k++) { const a = k / 20 * Math.PI * 2, rr = r * (0.85 + R() * 0.2); k ? ctx.lineTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr) : ctx.moveTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr); } ctx.fill(); };
      if (c.kind === 'mud') { if (!sprite(CR.mud, 7)) blob(3.4, 'rgba(70,52,34,.95)', 'rgba(110,85,55,0)'); return; }
      if (c.kind === 'concrete') {
        if (!sprite(CR.concrete, 6)) blob(3, 'rgba(70,70,68,.95)', 'rgba(110,110,105,0)');
        ctx.strokeStyle = 'rgba(40,40,38,.8)'; ctx.lineWidth = 0.12;   // cracks running out into the surface
        for (let k = 0; k < 6; k++) { let a = R() * Math.PI * 2, x = c.x + Math.cos(a) * 2, y = c.y + Math.sin(a) * 2; ctx.beginPath(); ctx.moveTo(x, y);
          for (let s2 = 0; s2 < 3; s2++) { a += (R() - 0.5) * 0.8; x += Math.cos(a) * (0.8 + R()); y += Math.sin(a) * (0.8 + R()); ctx.lineTo(x, y); } ctx.stroke(); }
        for (let k = 0; k < 10; k++) { const a = R() * Math.PI * 2, d = 2 + R() * 3.5, s2 = 0.2 + R() * 0.35, x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;   // chunks of broken concrete
          ctx.fillStyle = R() < 0.5 ? '#b9b7b0' : '#8f8d87'; ctx.beginPath(); ctx.moveTo(x - s2, y - s2 * 0.6); ctx.lineTo(x + s2 * 0.8, y - s2); ctx.lineTo(x + s2, y + s2 * 0.7); ctx.lineTo(x - s2 * 0.5, y + s2); ctx.closePath(); ctx.fill(); }
        return; }
      if (c.kind === 'woods' || c.kind === 'tree') {
        const big = c.kind === 'woods'; blob(big ? 6.5 : 4, 'rgba(105,98,62,.85)', 'rgba(105,98,62,0)');   // the canopy torn open: churned ground
        sprite(CR.mud, 4.5) || blob(2.2, 'rgba(70,52,34,.95)', 'rgba(70,52,34,0)');
        const n = c.n || (big ? 4 : 1);
        for (let k = 0; k < n; k++) {   // trees knocked flat, lying away from the blast, roots at the stump end
          const a = (c.a || 0) + k * Math.PI * 2 / n + (R() - 0.5) * 0.7, r0 = 1.8 + R() * 1.5, L = 6 + R() * 5, x0 = c.x + Math.cos(a) * r0, y0 = c.y + Math.sin(a) * r0, x1 = x0 + Math.cos(a) * L, y1 = y0 + Math.sin(a) * L;
          ctx.fillStyle = '#7a5d3e'; ctx.beginPath(); ctx.arc(x0, y0, 0.55, 0, 7); ctx.fill();                           // root plate
          ctx.strokeStyle = '#5b4128'; ctx.lineWidth = 0.55; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();   // trunk
          ctx.strokeStyle = '#6d5236'; ctx.lineWidth = 0.18; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.strokeStyle = '#5b4128'; ctx.lineWidth = 0.15;
          for (let b = 0; b < 4; b++) { const t = 0.45 + b * 0.13, bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t, ba = a + (b % 2 ? 0.7 : -0.7); ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(ba) * 1.6, by + Math.sin(ba) * 1.6); ctx.stroke(); }
          for (let b = 0; b < 4; b++) { const t = 0.7 + b * 0.1, px = x0 + (x1 - x0) * t + (R() - 0.5) * 1.4, py = y0 + (y1 - y0) * t + (R() - 0.5) * 1.4;   // the crown, lying on its side
            ctx.fillStyle = b % 2 ? 'rgba(52,92,40,.85)' : 'rgba(70,110,48,.8)'; ctx.beginPath(); ctx.arc(px, py, 0.9 + R() * 0.8, 0, 7); ctx.fill(); }
          ctx.fillStyle = '#c9a77a'; ctx.beginPath(); ctx.arc(c.x + Math.cos(a + 0.5) * (r0 + 1), c.y + Math.sin(a + 0.5) * (r0 + 1), 0.3, 0, 7); ctx.fill();   // a snapped-off stump
        }
        return; }
      if (c.kind === 'roof') {
        const q = c.b != null && P.buildings[c.b];
        ctx.save(); if (q) ctx.clip(q.p);
        { const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, 5); g.addColorStop(0, 'rgba(25,20,18,.55)'); g.addColorStop(1, 'rgba(25,20,18,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, 5, 0, 7); ctx.fill(); }   // scorched roof
        ctx.fillStyle = 'rgba(60,50,45,.55)'; ctx.beginPath(); for (let k = 0; k <= 14; k++) { const a = k / 14 * Math.PI * 2, rr = 3.2 + R() * 1.6; k ? ctx.lineTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr) : ctx.moveTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill();   // tiles stripped
        ctx.restore();
        for (let k = 0; k < 12; k++) { const a = R() * Math.PI * 2, d = 2.5 + R() * 5, x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d, s2 = 0.18 + R() * 0.25;   // tiles and bricks blown out around it
          ctx.fillStyle = R() < 0.5 ? '#7d5a48' : '#6c6862'; ctx.fillRect(x - s2, y - s2, s2 * 2, s2 * 1.4); }
      }
    };
    for (const c of list) { if (c.s && c.s !== 1) { ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.s, c.s); ctx.translate(-c.x, -c.y); one(c); ctx.restore(); } else one(c); }   // smaller mortar craters
  }
  // The camera borrows only the static map. Render a small allowlist of
  // observable objects on a separate canvas, never the tactical overlays.
  function drawDrone(screen,camera,o,feed) {
    const saved={...cam}, oldBounds=vb;
    const {zoom:z,x,y}=camera, ratio=devicePixelRatio, k=1/z;
    const key=['drone',x,y,z,canvas.width,canvas.height].join();
    try {
      Object.assign(cam,{x,y,zoom:z});
      if (!worldCanvas || worldKey!==key) {
        worldCanvas ||= document.createElement('canvas');
        worldCanvas.width=canvas.width; worldCanvas.height=canvas.height;
        ctx=worldCanvas.getContext('2d');
        drawWorld({});
        worldKey=key;
      }
      if (screen.width!==canvas.width || screen.height!==canvas.height) {
        screen.width=canvas.width; screen.height=canvas.height;
      }
      ctx=screen.getContext('2d');
      ctx.setTransform(1,0,0,1,0,0);
      ctx.drawImage(worldCanvas,0,0);
      ctx.save();
      ctx.setTransform(z*ratio,0,0,z*ratio,screen.width/2-x*z*ratio,screen.height/2-y*z*ratio);
      const region=new Path2D();
      for(const poly of [o.poly,...(o.holes||[])]) {
        region.moveTo(...poly[0]);
        for(const p of poly.slice(1)) region.lineTo(...p);
        region.closePath();
      }
      const shade=new Path2D(region);
      shade.rect(x-screen.width*k,y-screen.height*k,screen.width*2*k,screen.height*2*k);
      ctx.fillStyle='rgba(7,25,30,.43)'; ctx.fill(shade,'evenodd');
      ctx.setLineDash([8*k,5*k]);ctx.lineWidth=1.4*k;ctx.strokeStyle='#f2ffeb';ctx.stroke(region);ctx.setLineDash([]);
      ctx.clip(region,'evenodd');
      if (feed) {
        for(const h of feed.walls) hascoShape(h.x,h.y,null,h.angle);
        for(const h of feed.shelters) shelterShape(h.x,h.y,null,h.angle);
        for(const p of feed.traps) drawTrap(p.x,p.y);
        for(const p of feed.bags) bagShape(p.a,p.b,'#614b37','#dec69e');
        for(const p of feed.wire) wireShape(p.a,p.b,'#2b3129');
        for(const p of feed.crates) {
          const size=Math.max(9*k,2.4);
          ctx.fillStyle='#ffce6c';ctx.strokeStyle='#302a1c';ctx.lineWidth=1.5*k;
          ctx.fillRect(p.x-size/2,p.y-size/2,size,size);ctx.strokeRect(p.x-size/2,p.y-size/2,size,size);
          ctx.fillStyle='#846334';ctx.fillRect(p.x-.08*size,p.y-size/2,size*.16,size);
        }
        for(const p of feed.people) {
          ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.facing||0);
          const r=Math.max(.56,3.6*k);
          ctx.fillStyle='#101d22';ctx.fillRect(0,-r*.24,2*r,.48*r);
          ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);
          ctx.fillStyle=p.team==='blue'?'#55b6ff':'#ff684d';
          ctx.strokeStyle='#142325';ctx.lineWidth=1.8*k;ctx.fill();ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
      // Scale and north reference follow the camera, with a fixed pixel size.
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.save();ctx.strokeStyle='#fff';ctx.fillStyle='#fff';ctx.lineWidth=2;
      ctx.shadowColor='#0b1519';ctx.shadowBlur=3;ctx.font='bold 13px monospace';
      const len=[1,2,5,10,20,50,100,200].find(m=>m*z>=64)||200;
      const y0=screen.clientHeight-94;
      ctx.beginPath();ctx.moveTo(24,y0-6);ctx.lineTo(24,y0);ctx.lineTo(24+len*z,y0);ctx.lineTo(24+len*z,y0-6);ctx.stroke();
      ctx.fillText(len+' m',24,y0-11);
      ctx.translate(screen.clientWidth-37,107);ctx.textAlign='center';ctx.fillText('N',0,-12);
      ctx.beginPath();ctx.moveTo(0,-5);ctx.lineTo(7,14);ctx.lineTo(0,10);ctx.lineTo(-7,14);ctx.fill();
      ctx.restore();
    } finally {
      Object.assign(cam,saved);ctx=mainCtx;vb=oldBounds;
    }
  }

  return { cam, draw, drawDrone, resize, screenToWorld, worldToScreen };
}
