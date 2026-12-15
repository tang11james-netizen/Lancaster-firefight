// Small-scale detail generated from the OSM geometry (no imagery): house gardens and yards (no fences since Dec 12),
// terraces split into single houses, doors and windows, and railway lineside fences.
// Pure JS (runs in Node and in the browser). Called by osmToGameMap() once the map is trimmed.

const pip = (x, y, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
};
const hash01 = id => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10;
const segDist = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); };

// Bucket grid over line segments: "what is the nearest road / rail to this point?"
function segIndex(items, getLine, C = 40, pad = 12) {
  const g = new Map(), key = (i, j) => i * 100003 + j;
  for (const o of items) { const L = getLine(o); for (let k = 1; k < L.length; k++) { const [ax, ay] = L[k - 1], [bx, by] = L[k];
    const s = { ax, ay, bx, by, o };
    // padded, so a point's own bucket holds every segment within `pad` metres of it
    for (let i = Math.floor((Math.min(ax, bx) - pad) / C); i <= Math.floor((Math.max(ax, bx) + pad) / C); i++) for (let j = Math.floor((Math.min(ay, by) - pad) / C); j <= Math.floor((Math.max(ay, by) + pad) / C); j++) { const kk = key(i, j); (g.get(kk) || g.set(kk, []).get(kk)).push(s); } } }
  return {
    // nearest segment within maxR whose object passes `ok`; returns { d, o } or null. d = distance to the centre line.
    nearest(x, y, maxR, ok = () => true) {
      let best = null, bd = maxR; const seen = new Set();
      for (let i = Math.floor((x - maxR) / C); i <= Math.floor((x + maxR) / C); i++) for (let j = Math.floor((y - maxR) / C); j <= Math.floor((y + maxR) / C); j++)
        for (const s of g.get(key(i, j)) || []) { if (seen.has(s) || !ok(s.o)) continue; seen.add(s); const d = segDist(x, y, s.ax, s.ay, s.bx, s.by); if (d < bd) { bd = d; best = s.o; } }
      return best ? { d: bd, o: best } : null;
    },
    // is any segment's edge (centre line minus half its width) within `pad` of the point?
    touches(x, y, halfW, pad, ok = () => true) {
      for (const s of g.get(key(Math.floor(x / C), Math.floor(y / C))) || []) { if (!ok(s.o)) continue; if (segDist(x, y, s.ax, s.ay, s.bx, s.by) < halfW(s.o) + pad) return s.o; }
      return null;
    },
  };
}
// Bucket grid over building polygons: "is this point inside a building other than mine?"
function buildingIndex(buildings, C = 30) {
  const g = new Map(), key = (i, j) => i * 100003 + j, BBs = [];
  buildings.forEach((b, bi) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of b.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    BBs[bi] = [x0, y0, x1, y1];
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(y0 / C); j <= Math.floor(y1 / C); j++) { const k = key(i, j); (g.get(k) || g.set(k, []).get(k)).push(bi); } });
  return (x, y, exclude = -1) => {
    for (const bi of g.get(key(Math.floor(x / C), Math.floor(y / C))) || []) { if (bi === exclude) continue; const b = buildings[bi], bb = BBs[bi];
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (pip(x, y, b.poly)) return bi; }
    return -1;
  };
}
// Minimum-area bounding rectangle, in a frame centred on the polygon's mean point.
function obb(poly) {
  let cx = 0, cy = 0; for (const [x, y] of poly) { cx += x; cy += y; } cx /= poly.length; cy /= poly.length;
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], l = Math.hypot(bx - ax, by - ay); if (l < 0.5) continue;
    const ux = (bx - ax) / l, uy = (by - ay) / l, vx = -uy, vy = ux;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of poly) { const u = (x - cx) * ux + (y - cy) * uy, v = (x - cx) * vx + (y - cy) * vy; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0); if (!best || area < best.area) best = { area, cx, cy, ux, uy, vx, vy, u0, u1, v0, v1 };
  }
  return best;
}
// Distance along a ray from (px, py) to the first polygon edge (or Infinity).
function rayHit(poly, px, py, dx, dy) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i], ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - px) * ey - (ay - py) * ex) / den, s = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t > 1e-6 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
}
// Douglas-Peucker line simplification.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]); if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  return pts.filter((_, i) => keep[i]);
}

const HOUSE_TYPES = new Set(['house', 'detached', 'semidetached_house', 'semi', 'terrace', 'terraced', 'bungalow', 'cottage', 'farm', 'residential']);
const SHED_TYPES = new Set(['garage', 'garages', 'shed', 'hut', 'carport', 'roof', 'kiosk', 'toilets', 'service', 'cabin', 'greenhouse', 'bunker', 'transformer_tower', 'container']);
const INDUSTRIAL_TYPES = new Set(['industrial', 'warehouse', 'factory', 'manufacture', 'hangar', 'storage', 'barn', 'farm_auxiliary', 'agricultural', 'cowshed', 'stable', 'depot']);
const BUSY_TYPES = new Set(['commercial', 'retail', 'office', 'supermarket', 'shop', 'hotel', 'apartments', 'dormitory', 'school', 'college', 'university', 'hospital', 'civic', 'public', 'government', 'train_station', 'pub', 'bank']);
const MAX_BACK = 42;   // metres: the longest back garden (Lancaster blocks run to ~95 m between streets)
export const isHome = b => !b.far && !b.uni && b.area <= 400 && (HOUSE_TYPES.has(b.type) || (b.type === 'yes' && b.area < 220 && (b.zone === 'residential' || b.zone == null)));

export function addDetail(map) {
  const B = map.buildings, inBuilding = buildingIndex(B);
  // Streets a house can face. Unnamed service roads are back alleys / driveways: a house backs onto those.
  const vehicle = map.roads.filter(r => !r.foot && r.kind !== 'motorway' && r.kind !== 'motorway_link' && (r.kind !== 'service' || r.name));
  const roadIdx = segIndex(vehicle, r => r.line);
  const allRoadIdx = segIndex(map.roads.filter(r => !r.bridge), r => r.line, 30);
  const railIdx = segIndex(map.rails.filter(r => r.kind !== 'tram'), r => r.line, 30);
  const roadEdge = r => r.width / 2 + (r.sidewalk ? 1.8 : 0);
  const minor = b => b.area < 40 || SHED_TYPES.has(b.type);
  // Clear distance from (x, y) along (dx, dy) before hitting another building, a road / path or a railway.
  const gap = (x, y, dx, dy, max, self, skip = null) => {
    for (let t = 0.4; t <= max; t += t < 12 ? 0.6 : 1.2) {
      const px = x + dx * t, py = y + dy * t;
      const hb = inBuilding(px, py, self); if (hb >= 0 && !minor(B[hb]) && !(skip && skip.has(hb))) return { t, what: 'building' };   // sheds in gardens do not stop a garden
      const hr = allRoadIdx.touches(px, py, roadEdge, 0.2); if (hr) return { t, what: 'road', by: hr };
      if (railIdx.touches(px, py, () => 3.5, 0)) return { t, what: 'rail' };
    }
    return { t: max, what: null };
  };
  map.gardens = [];
  const across = [];
  // Back alleys and paths: unnamed service roads and footpaths. Gardens on both sides of one meet in the middle.
  const minorWay = r => r.foot || (r.kind === 'service' && !r.name);
  // A tree or two in bigger gardens (they also give cover). Plot: s from sa to sb, from f = fNear back by depth.
  const gardenTrees = (id, W, sa, sb, fNear, depth) => {
    const gArea = depth * (sb - sa); if (depth <= 6 || gArea <= 45) return;
    const nT = Math.min(3, Math.floor(gArea / 70) + (hash01(id + 't') < 0.5 ? 1 : 0));
    for (let q = 0; q < nT; q++) { const hs = hash01(id + 'x' + q), hf = hash01(id + 'y' + q);
      const [tx, ty] = W(sa + (sb - sa) * (0.2 + 0.6 * hs), fNear - depth * (0.45 + 0.45 * hf));
      map.trees.push({ id: `${id}_${q}`, x: r1(tx), y: r1(ty), r: 2 + hash01(id + 'r' + q) * 1.5, garden: true }); } };
  for (const [bi, b] of B.entries()) {
    b.open = []; b.split = null; delete b.garden;
    if (b.far) continue;                                   // across the river: plain shapes only
    const o = obb(b.poly); if (!o) continue;
    const mid = (u, v) => [o.cx + o.ux * u + o.vx * v, o.cy + o.uy * u + o.vy * v];
    // The four sides of the rectangle: outward normal n, wall position and extent along the wall.
    const sides = [
      { n: [o.ux, o.uy], at: o.u1, a: [o.vx, o.vy], a0: o.v0, a1: o.v1, len: o.v1 - o.v0, p: mid(o.u1, (o.v0 + o.v1) / 2) },
      { n: [-o.ux, -o.uy], at: -o.u0, a: [-o.vx, -o.vy], a0: -o.v1, a1: -o.v0, len: o.v1 - o.v0, p: mid(o.u0, (o.v0 + o.v1) / 2) },
      { n: [o.vx, o.vy], at: o.v1, a: [-o.ux, -o.uy], a0: -o.u1, a1: -o.u0, len: o.u1 - o.u0, p: mid((o.u0 + o.u1) / 2, o.v1) },
      { n: [-o.vx, -o.vy], at: -o.v0, a: [o.ux, o.uy], a0: o.u0, a1: o.u1, len: o.u1 - o.u0, p: mid((o.u0 + o.u1) / 2, o.v0) },
    ];
    const touching = new Set();   // the houses either side (their rear extensions must not cut our garden short)
    for (const s of sides) {
      // party wall: just outside the middle of this wall is another building (terraces, semis, shops in a row)
      let hits = 0; for (const f of [0.25, 0.5, 0.75]) { const k = s.a0 + (s.a1 - s.a0) * f, wx = s.p[0] + s.a[0] * (k - (s.a0 + s.a1) / 2), wy = s.p[1] + s.a[1] * (k - (s.a0 + s.a1) / 2);
        const nb = inBuilding(wx + s.n[0] * 0.8, wy + s.n[1] * 0.8, bi); if (nb >= 0) { hits++; touching.add(nb); } }
      s.party = hits >= 2;
      const nr = roadIdx.nearest(s.p[0] + s.n[0] * 0.5, s.p[1] + s.n[1] * 0.5, 120);
      s.road = nr ? Math.max(0, nr.d - roadEdge(nr.o)) : 999;
      // is the road actually in front of this wall (not off to one side)?
      if (nr) { const g = gap(s.p[0], s.p[1], s.n[0], s.n[1], s.road + 6, bi); if (g.what !== 'road') s.road += 15; }
    }
    // Front = the open wall that faces the nearest street. Whole terrace rows face the street with a long side.
    const terraceRow = b.type === 'terrace' || b.type === 'terraced';
    const score = s => s.party ? 1e6 : s.road * (terraceRow && s.len < Math.max(...sides.map(q => q.len)) * 0.7 ? 3 : 1);
    const fi = sides.reduce((m, s, i) => score(s) < score(sides[m]) ? i : m, 0);
    const front = sides[fi], back = sides[fi ^ 1], left = sides[fi < 2 ? 3 : 1], right = sides[fi < 2 ? 2 : 0];
    // local frame: f = towards the street, s = along the front wall
    const f = front.n, sv = front.a, F1 = front.at, F0 = -back.at, S0 = front.a0, S1 = front.a1;
    const W = (s, ff) => [o.cx + sv[0] * s + f[0] * ff, o.cy + sv[1] * s + f[1] * ff];
    // which local s-side is "left" (S0) / "right" (S1)?
    const sideAt = sgn => { const t = sides.find((q, i) => i !== fi && i !== (fi ^ 1) && Math.sign(q.n[0] * sv[0] + q.n[1] * sv[1]) === sgn); return t || left; };
    const sL = sideAt(-1), sR = sideAt(1); void right;
    // Put a door / window on the real wall: start just outside the rectangle and walk in until the polygon edge.
    const onWall = (s, ff, dirSign, kind, list) => {
      const [x0, y0] = W(s, ff + dirSign * 1.0); const t = rayHit(b.poly, x0, y0, -f[0] * dirSign, -f[1] * dirSign);
      if (!Number.isFinite(t) || t > (F1 - F0) + 1.5) return;
      list.push(r1(x0 - f[0] * dirSign * t), r1(y0 - f[1] * dirSign * t), Math.round(Math.atan2(f[1] * dirSign, f[0] * dirSign) * 100) / 100, kind);
    };
    const onSide = (side, s0, s1, ffAt, kind, list) => { // side walls: along f between back and front
      const sg = side === sR ? 1 : -1, sx = sg > 0 ? S1 : S0; const [x0, y0] = W(sx + sg * 1.0, ffAt);
      const t = rayHit(b.poly, x0, y0, -sv[0] * sg, -sv[1] * sg); if (!Number.isFinite(t) || t > (S1 - S0) + 1.5) return;
      list.push(r1(x0 - sv[0] * sg * t), r1(y0 - sv[1] * sg * t), Math.round(Math.atan2(sv[1] * sg, sv[0] * sg) * 100) / 100, kind); void s0; void s1;
    };
    const depth = F1 - F0;
    if (isHome(b)) {
      // Split long terrace rows into single houses (~5.2 m frontage each).
      const width = S1 - S0, n = terraceRow && width > 9 ? Math.max(2, Math.round(width / 5.2)) : 1;
      const lw = sL.party, rw = sR.party, both = lw && rw, one = lw !== rw;
      const kind = n > 1 || both || terraceRow ? 'terrace' : one || b.type === 'semidetached_house' ? 'semi' : 'detached';
      if (n > 1) { b.split = []; for (let k = 1; k < n; k++) { const s = S0 + width * k / n, [ax, ay] = W(s, F0), [bx, by] = W(s, F1); b.split.push(r1(ax), r1(ay), r1(bx), r1(by)); } }
      b.homes = n; b.homeKind = kind;
      const want = { terrace: [2, 4.5, 1.2], semi: [3.5, 8, 2.5], detached: [4.5, 9, 3] }[kind];
      // Front garden: only if there is room before the pavement (many Lancaster terraces open straight onto it).
      const fr = Math.min(want[0], front.road - 0.4), frontD = fr >= 0.8 ? fr : 0;
      for (let k = 0; k < n; k++) {
        const s0 = S0 + width * k / n, s1 = S0 + width * (k + 1) / n;
        // Back yard: as deep as wanted, but stop half way to the next building and short of roads, alleys and railways.
        const sideW = (side, isEnd) => { if (!isEnd || side.party) return 0; const [x, y] = side === sL ? W(S0, (F0 + F1) / 2) : W(S1, (F0 + F1) / 2), dir = side === sL ? -1 : 1;
          const g = gap(x, y, sv[0] * dir, sv[1] * dir, want[2] * 2 + 1, bi); const lim = g.what === 'building' ? g.t / 2 : g.what ? g.t - 0.4 : want[2]; return Math.max(0, Math.min(want[2], lim)); };
        const gl = sideW(sL, k === 0), gr = sideW(sR, k === n - 1), gl0 = gl, gr0 = gr;
        // Back garden: runs back to meet the gardens of the next row (half way to the buildings behind, up to
        // MAX_BACK), or stops short of a road, alley or railway. With nothing behind, the usual depth.
        const lims = [], whys = [], bys = [];
        for (const fr2 of [0.25, 0.5, 0.75]) { const s = s0 + (s1 - s0) * fr2, [x, y] = W(s, F0 - 0.05);
          const g = gap(x, y, -f[0], -f[1], MAX_BACK * 2 + 1, bi, touching); lims.push(g.what === 'building' ? g.t / 2 - 0.05 : g.what ? g.t - 0.4 : want[1]); whys.push(g.what || 'open'); bys.push(g.by || null); }
        const order = [0, 1, 2].sort((a, c) => lims[a] - lims[c]);
        let backD = Math.min(MAX_BACK, lims[order[1]]);           // the middle of three rays: one odd shed or corner does not decide it
        const why = whys[order[1]], by = bys[order[1]];
        if (backD < 1.0) backD = 1.0;                                   // every house keeps at least a small yard
        gardenTrees(`${b.id}_g${k}`, W, s0 - gl0, s1 + gr0, F0, backD);
        void gl0; void gr0;
        const poly = [W(s0 - gl, F0 - backD), W(s1 + gr, F0 - backD), W(s1 + gr, F1 + frontD), W(s0 - gl, F1 + frontD)].map(p => [r1(p[0]), r1(p[1])]);
        map.gardens.push({ b: bi, poly, front: frontD > 0, back: r1(backD), stop: { building: 'b', road: 'r', rail: 't', open: 'o' }[why], ...(by ? { by: by.id } : {}) });   // what ends the back garden
        // Yard ends at a back alley: the land on the far side of the alley is this house's garden too (filled in below).
        if (why === 'road' && by && minorWay(by)) across.push({ bi, id: `${b.id}_a${k}`, W, f, s0: s0 - gl, s1: s1 + gr, F0, backD, road: by });
        // Doors and windows: front door + at least 2 windows at the front, back door + at least 2 windows at the back.
        const uw = s1 - s0, nWin = Math.max(2, Math.floor((uw - 1) / 3.5)), slots = nWin + 1, mirror = (k + Math.floor(hash01(b.id) * 2)) % 2;
        for (const [ff, dirSign, doorSlot] of [[F1, 1, mirror ? slots - 1 : 0], [F0, -1, mirror ? 0 : slots - 1]])
          for (let q = 0; q < slots; q++) onWall(s0 + uw * (q + 0.5) / slots, ff, dirSign, q === doorSlot ? 1 : 0, b.open);
        // detached and semi-detached houses also have windows on their open side walls
        if (kind !== 'terrace' && depth > 5) for (const side of [sL, sR]) if (!side.party && ((side === sL && k === 0) || (side === sR && k === n - 1)))
          for (let q = 1; q <= Math.floor(depth / 6); q++) onSide(side, s0, s1, F0 + depth * q / (Math.floor(depth / 6) + 1), 0, b.open);
      }
      continue;
    }
    // Everything else: windows along every open wall, doors on the street side.
    const ind = INDUSTRIAL_TYPES.has(b.type) || b.zone === 'industrial' && !BUSY_TYPES.has(b.type), shed = SHED_TYPES.has(b.type) || b.area < 25;
    const busy = BUSY_TYPES.has(b.type) || b.uni || b.zone === 'commercial';
    const spacing = shed ? 0 : ind ? 12 : busy ? 4.5 : ['church', 'chapel', 'cathedral'].includes(b.type) ? 7 : 5;   // Dec 11: fewer windows (Yusuf)
    const P = b.poly, ccw = (() => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] - P[i][0]) * (P[j][1] + P[i][1]); return a > 0; })();
    const edges = [];
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, by - ay); if (L < 1.5) continue;
      let nx = (by - ay) / L, ny = -(bx - ax) / L; if (!ccw) { nx = -nx; ny = -ny; }
      // make sure the normal points out of the building
      if (pip((ax + bx) / 2 + nx * 0.3, (ay + by) / 2 + ny * 0.3, P)) { nx = -nx; ny = -ny; }
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const party = inBuilding(mx + nx * 0.8, my + ny * 0.8, bi) >= 0;
      edges.push({ ax, ay, bx, by, L, nx, ny, party, facing: nx * f[0] + ny * f[1] });
    }
    const open = edges.filter(e => !e.party);
    if (!open.length) continue;
    const frontEdges = open.filter(e => e.facing > 0.7 && e.L > 2);
    const doorEdges = frontEdges.length ? frontEdges : [open.reduce((m, e) => e.facing > m.facing ? e : m)];
    const doorLen = doorEdges.reduce((s, e) => s + e.L, 0);
    let doorsLeft = shed ? 1 : Math.max(1, Math.round(doorLen / (ind ? 25 : 18)));
    for (const e of open) {
      const n = spacing ? Math.floor(e.L / spacing) : 0, isDoorEdge = doorEdges.includes(e);
      const doors = isDoorEdge ? Math.max(doorsLeft > 0 ? 1 : 0, Math.min(doorsLeft, Math.round(doorsLeft * e.L / doorLen))) : 0; doorsLeft -= doors;
      const slots = Math.max(n, doors), ang = Math.round(Math.atan2(e.ny, e.nx) * 100) / 100;
      const doorAt = new Set(); for (let d = 0; d < doors; d++) doorAt.add(Math.floor((d + 0.5) * slots / doors));
      for (let q = 0; q < slots; q++) { const t = (q + 0.5) / slots; b.open.push(r1(e.ax + (e.bx - e.ax) * t), r1(e.ay + (e.by - e.ay) * t), ang, doorAt.has(q) ? (ind && !shed ? 2 : 1) : 0); }
    }
    // bigger buildings also have a back / service door
    if (!shed && b.area > 150) { const r = open.reduce((m, e) => e.facing < m.facing ? e : m); if (r.facing < -0.3) b.open.push(r1((r.ax + r.bx) / 2), r1((r.ay + r.by) / 2), Math.round(Math.atan2(r.ny, r.nx) * 100) / 100, 1); }
  }

  // Gardens across the back alley: from the far side of the alley back to the middle of the space behind it
  // (half way to the next alley, path or building; up to the gardens already there; short of a main road).
  const inGarden = buildingIndex(map.gardens);
  const nearLine = (x, y, line) => { let d = Infinity; for (let i = 1; i < line.length; i++) d = Math.min(d, segDist(x, y, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1])); return d; };
  for (const c of across) {
    const sm = (c.s0 + c.s1) / 2, [x0, y0] = c.W(sm, c.F0), dx = -c.f[0], dy = -c.f[1];
    let tb = c.backD + 0.4; while (tb < c.backD + 20 && nearLine(x0 + dx * tb, y0 + dy * tb, c.road.line) < roadEdge(c.road) + 0.3) tb += 0.3;
    tb += 0.3;
    let ext = null, why = 'o';
    for (let u = 0.4; u <= MAX_BACK * 2 + 1; u += u < 12 ? 0.6 : 1.2) {
      const px = x0 + dx * (tb + u), py = y0 + dy * (tb + u);
      if (inGarden(px, py) >= 0) { ext = u - 0.1; why = 'g'; break; }
      const hb = inBuilding(px, py, c.bi); if (hb >= 0 && !minor(B[hb])) { ext = u / 2 - 0.05; why = 'b'; break; }
      const hr = allRoadIdx.touches(px, py, roadEdge, 0.2); if (hr && hr !== c.road) { ext = minorWay(hr) ? u / 2 - 0.1 : u - 0.4; why = 'r'; break; }
      if (railIdx.touches(px, py, () => 3.5, 0)) { ext = u - 0.4; why = 't'; break; }
    }
    if (ext == null) ext = 10;
    ext = Math.min(ext, MAX_BACK); if (ext < 2) continue;
    const poly = [c.W(c.s0, c.F0 - tb - ext), c.W(c.s1, c.F0 - tb - ext), c.W(c.s1, c.F0 - tb), c.W(c.s0, c.F0 - tb)].map(p => [r1(p[0]), r1(p[1])]);
    map.gardens.push({ b: c.bi, poly, front: false, across: true, back: r1(ext), stop: why });
    gardenTrees(c.id, c.W, c.s0, c.s1, c.F0 - tb, ext);
  }

  // No garden fences (Dec 12, Yusuf: remove all wooden fences for a faster load; hedgerows stay). Gardens are plain plots.
  map.fences = [];

  // Railway lineside fences: a steel palisade ~4 m either side of the track (through woods too), with gaps at level
  // crossings and platforms, none between parallel tracks, and none on bridges (bridges have parapets of their own).
  map.railFences = [];
  const platforms = map.platforms || [];
  for (const r of map.rails) {
    if (r.kind === 'tram' || r.bridge || r.far) continue;
    // The roads that really cross this line (a level crossing): their centre line passes over the track. Only these open
    // a gap in the fence; a path or road running alongside the line, or ending short of it, does not.
    const crossing = new Set();
    for (let i = 1; i < r.line.length; i++) { const [ax, ay] = r.line[i - 1], [bx, by] = r.line[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
      for (let k = 0; k <= n; k++) { const hit = allRoadIdx.nearest(ax + (bx - ax) * k / n, ay + (by - ay) * k / n, 1.2); if (hit) crossing.add(hit.o); } }
    for (const side of [1, -1]) {
      let run = [];
      const flush = () => { if (run.length >= 2) map.railFences.push({ id: `${r.id}_${side > 0 ? 'l' : 'r'}${map.railFences.length}`, line: simplify(run, 0.3).map(p => [r1(p[0]), r1(p[1])]) }); run = []; };
      for (let i = 1; i < r.line.length; i++) {
        const [ax, ay] = r.line[i - 1], [bx, by] = r.line[i], L = Math.hypot(bx - ax, by - ay); if (L < 0.01) continue;
        const nx = -(by - ay) / L * side, ny = (bx - ax) / L * side, n = Math.max(1, Math.ceil(L / 2));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) {
          const t = k / n, cx0 = ax + (bx - ax) * t, cy0 = ay + (by - ay) * t;
          let x = cx0 + nx * 4, y = cy0 + ny * 4;
          // a lane or path hard against the line: the fence stands between it and the track
          if (allRoadIdx.touches(x, y, q => q.width / 2, 0.8, q => !crossing.has(q))) { x = cx0 + nx * 2.6; y = cy0 + ny * 2.6; }
          const between = railIdx.nearest(x, y, 3.2, o => o !== r);
          const level = crossing.size && allRoadIdx.touches(x, y, q => q.width / 2, 2.5, q => crossing.has(q));
          const blocked = between || level || inBuilding(x, y) >= 0 || platforms.some(p => pip(x, y, p.poly));
          if (blocked) flush(); else run.push([x, y]);
        }
      }
      flush();
    }
  }
  return map;
}
