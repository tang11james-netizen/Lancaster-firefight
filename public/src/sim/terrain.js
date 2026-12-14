// Terrain grid derived from the game map: movement cost, line-of-sight heights, cover.
// Derived data only (rebuilt from the map on client and server), never sent over the network.
import { STOREY_HEIGHT } from './osm.js';
import { sampleDem } from './dem.js';
import { bridgeVehicleRule } from './bridges.js';

export const CELL = 4; // metres per grid cell (the whole town is ~30 km2)

// VOID = outside the playable area (beyond the M6). RAIL = track bed. FENCE = garden or lineside fence: passable,
// but slowly (climbing over / crawling round). Bridge decks are a second layer on top of the ground (see findPath).
export const T = { OPEN: 0, ROAD: 1, BUILDING: 2, HEDGE: 3, TREE: 4, WATER: 5, WOOD: 6, VOID: 7, RAIL: 8, FENCE: 9 };
export const DECK_HEIGHT = 6;   // a soldier on a bridge deck stands this far above the ground under it

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function buildTerrain(map) {
  const { minX, minY, maxX, maxY } = map.bounds;
  const w = Math.ceil((maxX - minX) / CELL), h = Math.ceil((maxY - minY) / CELL);
  const type = new Uint8Array(w * h);
  const height = new Float32Array(w * h);     // obstacle height in metres (LOS)
  const building = new Int32Array(w * h).fill(-1); // index into map.buildings
  const ground = new Float32Array(w * h);          // terrain height above sea level (m), from the DEM
  const dem = map.dem || null;
  if (dem) for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) ground[cy * w + cx] = sampleDem(dem, minX + (cx + 0.5) * CELL, minY + (cy + 0.5) * CELL);
  const toCell = (x, y) => [Math.floor((x - minX) / CELL), Math.floor((y - minY) / CELL)];
  const inside = (cx, cy) => cx >= 0 && cy >= 0 && cx < w && cy < h;
  const set = (cx, cy, t, hgt) => { if (inside(cx, cy)) { const i = cy * w + cx; if (type[i] !== T.BUILDING && type[i] !== T.VOID) { type[i] = t; height[i] = Math.max(height[i], hgt); } } };

  // Cells whose centre is inside the polygon (even-odd rule, like pointInPoly), found row by row: each row's edge
  // crossings are worked out once, so a big polygon (the Lune estuary, a wood) costs rows x vertices, not cells x vertices.
  const fillPoly = (poly, fn) => {
    let by0 = Infinity, by1 = -Infinity;
    for (const p of poly) { if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1]; }
    const n = poly.length, xs = [];
    for (let cy = Math.max(0, Math.floor((by0 - minY) / CELL)); cy <= Math.min(h - 1, Math.floor((by1 - minY) / CELL)); cy++) {
      const y = minY + (cy + 0.5) * CELL; xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) { const yi = poly[i][1], yj = poly[j][1]; if ((yi > y) !== (yj > y)) { const xi = poly[i][0], xj = poly[j][0]; xs.push((xj - xi) * (y - yi) / (yj - yi) + xi); } }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        let cx = Math.max(0, Math.ceil((xs[k] - minX) / CELL - 0.5) - 1);
        for (; cx < w; cx++) { const x = minX + (cx + 0.5) * CELL; if (x >= xs[k + 1]) break; if (x >= xs[k]) fn(cx, cy); }
      }
    }
  };
  // Every cell within `radius` of the line (sampled every half cell). The disc of cell offsets is worked out once per radius.
  const discs = new Map();
  const disc = radius => { let d = discs.get(radius); if (d) return d; d = []; const r = Math.ceil(radius / CELL);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) * CELL <= Math.max(radius, CELL * 0.5)) d.push(dx, dy);
    discs.set(radius, d); return d; };
  const strokeLine = (line, radius, fn) => {
    const d = disc(radius);
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)) + 1;
      for (let s = 0; s <= steps; s++) {
        const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
        const cx = Math.floor((x - minX) / CELL), cy = Math.floor((y - minY) / CELL);
        for (let k = 0; k < d.length; k += 2) fn(cx + d[k], cy + d[k + 1]);
      }
    }
  };

  // Beyond the M6 is impassable void (the far bank of the river is plain but walkable). Scanline fill keeps this cheap.
  const voidBounds = (map.boundary || []).filter(b => b.void !== false);
  if (voidBounds.length) {
    const count = new Uint8Array(w * h);
    for (const b of voidBounds) {
      const poly = b.poly;
      for (let cy = 0; cy < h; cy++) {
        const y = minY + (cy + 0.5) * CELL, xs = [];
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y)) xs.push((xj - xi) * (y - yi) / (yj - yi) + xi); }
        xs.sort((a, c) => a - c);
        for (let k = 0; k + 1 < xs.length; k += 2) { const c0 = Math.max(0, Math.ceil((xs[k] - minX) / CELL - 0.5)), c1 = Math.min(w - 1, Math.floor((xs[k + 1] - minX) / CELL - 0.5)); for (let cx = c0; cx <= c1; cx++) count[cy * w + cx]++; }
      }
    }
    for (let i = 0; i < count.length; i++) if (count[i] < voidBounds.length) type[i] = T.VOID;
  }
  for (const wd of map.woods) fillPoly(wd.poly, (cx, cy) => set(cx, cy, T.WOOD, 4));
  for (const wt of map.water) fillPoly(wt.poly, (cx, cy) => set(cx, cy, T.WATER, 0));
  for (const r of map.rivers) if (r.kind === 'river' || r.kind === 'canal') strokeLine(r.line, r.width / 2, (cx, cy) => set(cx, cy, T.WATER, 0));
  for (const r of map.rails) if (!r.bridge && r.kind !== 'tram') strokeLine(r.line, 1.8, (cx, cy) => set(cx, cy, T.RAIL, 0));
  const carRoad = new Uint8Array(w * h);   // roads a vehicle drives fast on (not footpaths)
  for (const r of map.roads) if (!r.area && !r.bridge) strokeLine(r.line, r.width / 2, (cx, cy) => { if (inside(cx, cy) && type[cy * w + cx] !== T.BUILDING && (type[cy * w + cx] !== T.VOID || r.m6)) { type[cy * w + cx] = T.ROAD; height[cy * w + cx] = 0; if (!r.foot && r.kind !== 'steps') carRoad[cy * w + cx] = 1; } });
  for (const hd of map.hedges) strokeLine(hd.line, 0.8, (cx, cy) => set(cx, cy, T.HEDGE, 1.8));
  // Fences only stand on open ground (never across a road, track or water).
  const fence = hgt => (cx, cy) => { if (!inside(cx, cy)) return; const i = cy * w + cx, t = type[i]; if (t === T.OPEN || t === T.TREE || t === T.WOOD || t === T.HEDGE) { type[i] = T.FENCE; height[i] = Math.max(t === T.HEDGE ? height[i] : 0, hgt); } };
  for (const f of map.railFences || []) strokeLine(f.line, 0.3, fence(0));                  // see-through palisade
  for (const f of map.fences || []) if (!f.low) strokeLine(f.line, 0.3, fence(1.4));   // garden fences (the low front walls / gates are no obstacle)
  // Bridge decks: a second layer. Ramps are the deck cells at the ends of a bridge (not where two bridge ways join).
  const deckId = new Int32Array(w * h).fill(-1), deckCells = [], ramp = new Uint8Array(w * h);
  const vr = bridgeVehicleRule(map);   // which decks a vehicle may use (over the Lune: Yusuf's rules, see bridges.js)
  const bridges = [...map.roads.filter(r => r.bridge && !r.area).map(r => ({ line: r.line, rad: Math.max(1.2, r.width / 2), veh: vr.road(r) })), ...map.rails.filter(r => r.bridge).map(r => ({ line: r.line, rad: 2.2, veh: vr.rail(r) }))];
  const ek = p => Math.round(p[0]) + ',' + Math.round(p[1]), ends = new Map();
  for (const b of bridges) for (const p of [b.line[0], b.line[b.line.length - 1]]) ends.set(ek(p), (ends.get(ek(p)) || 0) + 1);
  const deckVehL = [];   // can a vehicle drive on this deck cell (a road bridge, not a footbridge or a railway bridge)
  for (const b of bridges) strokeLine(b.line, b.rad, (cx, cy) => { if (inside(cx, cy) && deckId[cy * w + cx] < 0) { deckId[cy * w + cx] = deckCells.length; deckCells.push(cy * w + cx); deckVehL.push(b.veh ? 1 : 0); } });
  const deckVeh = Uint8Array.from(deckVehL);
  for (const b of bridges) for (const p of [b.line[0], b.line[b.line.length - 1]]) if (ends.get(ek(p)) === 1)
    strokeLine([p, p], b.rad + CELL * 0.75, (cx, cy) => { if (inside(cx, cy) && deckId[cy * w + cx] >= 0) ramp[cy * w + cx] = 1; });
  for (const tr of map.trees) strokeLine([[tr.x, tr.y], [tr.x, tr.y]], 1.5, (cx, cy) => set(cx, cy, T.TREE, 5));
  map.buildings.forEach((b, bi) => {
    let n = 0;
    fillPoly(b.poly, (cx, cy) => {
      const i = cy * w + cx; type[i] = T.BUILDING; height[i] = b.levels * STOREY_HEIGHT; building[i] = bi; n++;
    });
    b.cells = n;
  });
  // Doors: soldiers go in and out of a building only through a door cell (a building with no doors: anywhere).
  const door = new Uint8Array(w * h), hasDoor = new Uint8Array(map.buildings.length);
  map.buildings.forEach((b, bi) => {
    const o = b.open || [];
    for (let k = 0; k < o.length; k += 4) { if (!o[k + 3]) continue;
      const x = o[k] - Math.cos(o[k + 2]) * 1.0, y = o[k + 1] - Math.sin(o[k + 2]) * 1.0; let [cx, cy] = toCell(x, y);
      if (!inside(cx, cy) || building[cy * w + cx] !== bi) { // tiny building: nearest cell of it
        let found = false; for (let dy = -1; dy <= 1 && !found; dy++) for (let dx = -1; dx <= 1 && !found; dx++) { const [ax, ay] = toCell(o[k], o[k + 1]); if (inside(ax + dx, ay + dy) && building[(ay + dy) * w + ax + dx] === bi) { cx = ax + dx; cy = ay + dy; found = true; } }
        if (!found) continue; }
      door[cy * w + cx] = 1; hasDoor[bi] = 1; }
  });
  const groundAt = (x, y) => dem ? sampleDem(dem, x, y) : 0;
  return { w, h, minX, minY, type, height, building, ground, dem, groundAt, hasDem: !!dem, toCell, inside, deckId, deckCells, deckVeh, ramp, door, hasDoor, carRoad,
    cellCentre: (cx, cy) => [minX + (cx + 0.5) * CELL, minY + (cy + 0.5) * CELL],
    at(x, y) { const [cx, cy] = toCell(x, y); return inside(cx, cy) ? cy * w + cx : -1; },
  };
}

// Movement cost per cell type (seconds-ish multiplier). Infinity = impassable.
const COST = [1.2, 1, Infinity, 4, 1.5, Infinity, 2, Infinity, 1.4, 6];
export const MOVE_COST = COST;
// Vehicles (tanks): fast on roads, slow across grass, through fences and hedges (it flattens them) slower still.
// Never through buildings, water or woods. VEH_SPEED is m/s on each kind of ground; the path cost follows it.
export const VEH_SPEED = { car: 12, [T.ROAD]: 5, [T.OPEN]: 4, [T.RAIL]: 3, [T.FENCE]: 3, [T.HEDGE]: 2, [T.TREE]: 2.5 };
export const vehSpeedAt = (terrain, i) => i < 0 ? 0 : terrain.carRoad[i] ? VEH_SPEED.car : VEH_SPEED[terrain.type[i]] || 0;
export const vehPassable = (terrain, i) => i >= 0 && vehSpeedAt(terrain, i) > 0;

// The layer a walker is really on. Up on a bridge (1) but standing on walkable ground right beside one of its ramps:
// he has stepped off the end, so he is on the ground (0). Followers re-plan before they reach the next path point,
// and without this one still counted as "on the bridge" was pulled back up onto it, and stepped off, over and over.
export function groundLayer(terrain, x, y, layer, vehicle = false) {
  if (!layer || !terrain.deckCells || !terrain.deckCells.length) return layer ? 1 : 0;
  const [cx, cy] = terrain.toCell(x, y); if (!terrain.inside(cx, cy)) return 1;
  const { w, deckId, ramp, type } = terrain, i = cy * w + cx;
  if (deckId[i] >= 0 && (!vehicle || terrain.deckVeh[deckId[i]])) return 1;
  const ok = vehicle ? vehPassable(terrain, i) : COST[type[i]] !== Infinity && type[i] !== T.BUILDING;
  if (!ok) return 1;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = (cy + dy) * w + cx + dx;
    if (terrain.inside(cx + dx, cy + dy) && ramp[j] && deckId[j] >= 0) return 0; }
  return 1;
}

let bufs = null;
// A* on the grid, on two layers: the ground (layer 0) and bridge decks (layer 1). A deck can only be
// joined or left at its ramps (the ends of the bridge), so nobody drops off a bridge onto the railway or
// river below, or climbs up onto one from underneath. Buildings are impassable except the `allowBuildings`
// (the one you are in / heading to), and then only through a door.
// opts.startLayer: the layer the walker is on now. opts.goalLayer: 0 / 1, or undefined = on the bridge if the
// target is on a deck, else the ground. Returns points [x, y, layer], or null.
export function findPath(terrain, sx, sy, tx, ty, allowBuildings = [], opts = {}) {
  const { w, h, type, building, deckId, deckCells, ramp, door, hasDoor } = terrain, N = w * h, D = deckCells ? deckCells.length : 0;
  const allow = new Set(allowBuildings.filter(b => b != null));
  const [scx, scy] = terrain.toCell(sx, sy), [tcx, tcy] = terrain.toCell(tx, ty);
  if (!terrain.inside(scx, scy) || !terrain.inside(tcx, tcy)) return null;
  const veh = !!opts.vehicle, carRoad = terrain.carRoad;
  const cost = veh ? (i => { const v = carRoad[i] ? VEH_SPEED.car : VEH_SPEED[type[i]]; return v ? VEH_SPEED.car / v : Infinity; })
    : (i => type[i] === T.BUILDING ? (allow.has(building[i]) ? 1.3 : Infinity) : COST[type[i]]);
  const deckOK = d => !veh || (terrain.deckVeh && terrain.deckVeh[d]);
  let sc = scy * w + scx; const gc = tcy * w + tcx;
  const onDeck = i => D && deckId[i] >= 0 && deckOK(deckId[i]);
  // Up on a bridge but just off its deck (a walker cuts a corner of a narrow, diagonal bridge): carry on from the
  // nearest deck cell. Without this he was "on the bridge" over water with no way on or off, stuck for good.
  const startLayer = opts.startLayer ? groundLayer(terrain, sx, sy, 1, veh) : 0;
  if (startLayer && !onDeck(sc)) {
    let best = -1, bd = Infinity;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const nx = scx + dx, ny = scy + dy, d = dx * dx + dy * dy;
      if (d < bd && terrain.inside(nx, ny) && onDeck(ny * w + nx)) { bd = d; best = ny * w + nx; } }
    if (best >= 0) sc = best;
  }
  const start = startLayer && onDeck(sc) ? N + deckId[sc] : sc;
  let goalLayer = opts.goalLayer;
  if (goalLayer == null) {
    goalLayer = onDeck(gc) ? 1 : 0;
    const p = findPath(terrain, sx, sy, tx, ty, allowBuildings, { ...opts, goalLayer });
    if (p || !onDeck(gc)) return p;
    return findPath(terrain, sx, sy, tx, ty, allowBuildings, { ...opts, goalLayer: 1 - goalLayer });   // e.g. the ground under a bridge
  }
  if (goalLayer && !onDeck(gc)) return null;
  const goal = goalLayer ? N + deckId[gc] : gc;
  if (!goalLayer && cost(gc) === Infinity) return null;
  const S = N + D;
  if (!bufs || bufs.n !== S) bufs = { n: S, g: new Float32Array(S), came: new Int32Array(S), closed: new Uint8Array(S), stamp: new Int32Array(S), run: 0 };
  const run = ++bufs.run, { stamp } = bufs;                       // reuse big buffers between searches: a stamp marks which cells are fresh
  const G = bufs.g, came = bufs.came, closed = bufs.closed;
  const gget = i => stamp[i] === run ? G[i] : Infinity;
  const heap = []; // binary heap of [f, state]
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const cellOf = st => st < N ? st : deckCells[st - N];
  const hFn = c => Math.hypot((c % w) - tcx, ((c / w) | 0) - tcy);
  const relax = (cur, ni, nst, c) => { const ng = G[cur] + c; if (ng < gget(nst)) { if (stamp[nst] !== run) { stamp[nst] = run; closed[nst] = 0; } G[nst] = ng; came[nst] = cur; push(ng + hFn(ni), nst); } };
  // Going between a building cell and anything else needs a door on the building side.
  const doorOK = (a, b) => { const ba = type[a] === T.BUILDING ? building[a] : -1, bb = type[b] === T.BUILDING ? building[b] : -1;
    if (ba === bb) return true;
    if (ba >= 0 && hasDoor && hasDoor[ba] && !door[a]) return false;
    if (bb >= 0 && hasDoor && hasDoor[bb] && !door[b]) return false;
    return true; };
  stamp[start] = run; G[start] = 0; came[start] = -1; closed[start] = 0; push(hFn(cellOf(start)), start);
  // Standing on a bridge end: step on (or off) right where you are. Without this the walker had to pick the
  // next ramp cell, and with two equal choices he could swap between them on every re-plan and never get on.
  if (D && ramp[sc] && deckId[sc] >= 0 && deckOK(deckId[sc])) {
    if (start === sc) relax(start, sc, N + deckId[sc], 0.01);
    else if (cost(sc) !== Infinity) relax(start, sc, sc, 0.01);
  }
  let iter = 0;
  while (heap.length && iter++ < 1500000) {
    const [, cur] = pop();
    if (cur === goal) break;
    if (closed[cur]) continue; closed[cur] = 1;
    const cc = cellOf(cur), up = cur >= N, cx = cc % w, cy = (cc / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx, dist = dx && dy ? 1.414 : 1;
      if (up) {
        if (onDeck(ni)) { const nst = N + deckId[ni]; if (!closed[nst] || stamp[nst] !== run) relax(cur, ni, nst, dist); }     // along the deck
        if (ramp[cc]) { const c = cost(ni); if (c !== Infinity && doorOK(cc, ni)) relax(cur, ni, ni, c * dist); }               // step off at the end
        continue;
      }
      if (onDeck(ni) && ramp[ni]) { const nst = N + deckId[ni]; relax(cur, ni, nst, dist); }                                     // step onto a bridge at its end
      const c = cost(ni); if (c === Infinity || (stamp[ni] === run && closed[ni])) continue;
      if (dx && dy && (cost(cy * w + nx) === Infinity || cost(ny * w + cx) === Infinity)) continue; // no corner cutting
      if (!doorOK(cc, ni)) continue;
      const slope = (terrain.ground[ni] - terrain.ground[cc]) / (dist * CELL);   // rise over run
      if (slope > 1.0 || slope < -1.4) continue;                                  // cliffs: impassable
      relax(cur, ni, ni, c * dist * (1 + (slope > 0 ? 5 * slope : 1.0 * slope * 0.3)));
    }
  }
  if (stamp[goal] !== run || (came[goal] < 0 && goal !== start)) return null;
  const states = []; for (let i = goal; i !== -1 && i !== start; i = came[i]) states.push(i);
  states.reverse();
  if (opts.cells) return states.map(st => [cellOf(st), st >= N ? 1 : 0]);
  // Simplify: keep cells where the direction (or the layer) changes, then end exactly at the target.
  const pts = []; let pd = null;
  for (let k = 0; k < states.length; k++) {
    const st = states[k], n = states[k + 1];
    // On a bridge deck every cell is kept: a straight line between far-apart deck cells can leave a narrow,
    // diagonal deck and put the walker over the water.
    const d = n == null ? null : (n >= N) || (st >= N) ? 'L' + k : cellOf(n) - cellOf(st);
    if (d !== pd || n == null) { const c = cellOf(st); pts.push([...terrain.cellCentre(c % w, (c / w) | 0), st >= N ? 1 : 0]); }
    pd = d;
  }
  if (pts.length) pts[pts.length - 1] = [tx, ty, goalLayer]; else pts.push([tx, ty, goalLayer]);
  return pts;
}

// Line of sight between two points. ah / bh are eye heights above the ground.
// Hills block the ray (ground height from the DEM), as do buildings, hedges and trees on top of it.
// ignore: building indices the observers are inside (they can look out of / be seen through their windows).
export function lineOfSight(terrain, ax, ay, ah, bx, by, bh, ignore = []) {
  const { type, height, building } = terrain;
  const d = Math.hypot(bx - ax, by - ay); const steps = Math.ceil(d / (CELL / 2));
  const ea = terrain.groundAt(ax, ay) + ah, eb = terrain.groundAt(bx, by) + bh;
  let foliage = 0;
  for (let s = 1; s < steps; s++) {
    const t = s / steps; const px = ax + (bx - ax) * t, py = ay + (by - ay) * t; const i = terrain.at(px, py);
    if (i < 0) continue;
    const ray = ea + (eb - ea) * t, g = terrain.hasDem ? terrain.ground[i] : 0;
    if (g > ray) return { clear: false, hill: true, t };                       // a rise in the ground is in the way
    const top = g + height[i];
    if (type[i] === T.BUILDING) { if (!ignore.includes(building[i]) && top > ray) return { clear: false, t }; }
    else if ((type[i] === T.HEDGE || type[i] === T.FENCE) && top > ray) return { clear: false, t };
    else if ((type[i] === T.TREE || type[i] === T.WOOD) && top > ray) { foliage += CELL / 2; if (foliage > 12) return { clear: false, t }; }
  }
  return { clear: true, foliage };
}

// Cover value at a position (0 = none, up to 0.6): hedges/trees/woods within ~3 m.
export function coverAt(terrain, x, y) {
  const [cx, cy] = terrain.toCell(x, y); let best = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (!terrain.inside(cx + dx, cy + dy)) continue;
    const t = terrain.type[(cy + dy) * terrain.w + cx + dx];
    if (t === T.HEDGE) best = Math.max(best, 0.5); else if (t === T.FENCE && terrain.height[(cy + dy) * terrain.w + cx + dx] > 0) best = Math.max(best, 0.25); else if (t === T.TREE || t === T.WOOD) best = Math.max(best, 0.35);
  }
  return best;
}
