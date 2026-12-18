import { HASCO, offset, wallBlock } from './fortifications.js';
// Terrain grid derived from the game map: movement cost, line-of-sight heights, cover.
// Derived data only (rebuilt from the map on client and server), never sent over the network.
import { STOREY_HEIGHT } from './osm.js';
import { sampleDem } from './dem.js';
import { bridgeVehicleRule } from './bridges.js';

export const CELL = 4; // metres per grid cell (the whole town is ~30 km2)

// VOID = outside the playable area (beyond the M6). RAIL = track bed. FENCE = garden fence: passable, but slowly
// (climbing over / crawling round). RAILFENCE = the metal lineside fence either side of a railway: soldiers can't get
// over it (Dec 15, Yusuf), only onto the line at a level crossing, a station platform or a gap; a vehicle flattens it.
// Bridge decks are a second layer on top of the ground (see findPath).
export const T = { OPEN: 0, ROAD: 1, BUILDING: 2, HEDGE: 3, TREE: 4, WATER: 5, WOOD: 6, VOID: 7, RAIL: 8, FENCE: 9, RAILFENCE: 10 };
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
  for (const f of map.fences || []) if (!f.low) strokeLine(f.line, 0.3, fence(1.4));   // garden fences (the low front walls / gates are no obstacle)
  // Walls and fences (Dec 18): climbed over slowly like a garden fence; walls and wooden fences block the view up to their
  // height, railings are see-through.
  for (const wl of map.walls || []) strokeLine(wl.line, 0.4, fence(wl.kind === 'railing' ? 0 : wl.h));
  // Bridge decks: a second layer. Ramps are the deck cells at the ends of a bridge (not where two bridge ways join).
  const deckId = new Int32Array(w * h).fill(-1), deckCells = [], ramp = new Uint8Array(w * h);
  const vr = bridgeVehicleRule(map);   // which decks a vehicle may use (over the Lune: Yusuf's rules, see bridges.js)
  const bridges = [...map.roads.filter(r => r.bridge && !r.area).map(r => ({ line: r.line, rad: Math.max(1.2, r.width / 2), veh: vr.road(r) })), ...map.rails.filter(r => r.bridge).map(r => ({ line: r.line, rad: 2.2, veh: vr.rail(r), rail: r.kind !== 'tram' }))];
  const ek = p => Math.round(p[0]) + ',' + Math.round(p[1]), ends = new Map();
  for (const b of bridges) for (const p of [b.line[0], b.line[b.line.length - 1]]) ends.set(ek(p), (ends.get(ek(p)) || 0) + 1);
  const deckVehL = [], deckRailL = [];   // can a vehicle drive on this deck cell (a road bridge, not a footbridge or a railway bridge); is it a railway bridge
  for (const b of bridges) strokeLine(b.line, b.rad, (cx, cy) => { if (inside(cx, cy) && deckId[cy * w + cx] < 0) { deckId[cy * w + cx] = deckCells.length; deckCells.push(cy * w + cx); deckVehL.push(b.veh ? 1 : 0); deckRailL.push(b.rail ? 1 : 0); } });
  const deckVeh = Uint8Array.from(deckVehL), deckRail = Uint8Array.from(deckRailL);
  for (const b of bridges) for (const p of [b.line[0], b.line[b.line.length - 1]]) if (ends.get(ek(p)) === 1)
    strokeLine([p, p], b.rad + CELL * 0.75, (cx, cy) => { if (inside(cx, cy) && deckId[cy * w + cx] >= 0) ramp[cy * w + cx] = 1; });
  for (const tr of map.trees) strokeLine([[tr.x, tr.y], [tr.x, tr.y]], 1.5, (cx, cy) => set(cx, cy, T.TREE, 5));
  // Lineside fences (after the trees, so a tree never opens a gap): see-through steel palisade, a wall to soldiers. Drawn as an unbroken (4-connected) chain of cells, so
  // there is no diagonal gap to slip through between two cells that only touch at a corner.
  const railFence = (cx, cy) => { if (!inside(cx, cy)) return; const i = cy * w + cx, t = type[i]; if (t === T.OPEN || t === T.TREE || t === T.WOOD || t === T.HEDGE || t === T.FENCE || t === T.RAIL) { type[i] = T.RAILFENCE; height[i] = 0; } };
  for (const f of map.railFences || []) { let pc = null;
    for (let i = 1; i < f.line.length; i++) { const [ax, ay] = f.line[i - 1], [bx, by] = f.line[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5) + 1;
      for (let s = 0; s <= n; s++) { const c = toCell(ax + (bx - ax) * s / n, ay + (by - ay) * s / n);
        if (pc && c[0] !== pc[0] && c[1] !== pc[1]) railFence(c[0], pc[1]);   // a diagonal step: fill the corner
        if (!pc || c[0] !== pc[0] || c[1] !== pc[1]) railFence(c[0], c[1]); pc = c; } } }
  // Where a railway goes onto a bridge the fences stop (the bridge has parapets): the embankment / abutment at each end
  // closes the gap, so nobody walks along the ground under the end of the bridge and onto the line.
  for (const b of bridges) if (b.rail) for (const p of [b.line[0], b.line[b.line.length - 1]]) if (ends.get(ek(p)) === 1)
    strokeLine([p, p], 6, (cx, cy) => { if (!inside(cx, cy)) return; const i = cy * w + cx, t = type[i]; if (t === T.OPEN || t === T.TREE || t === T.WOOD || t === T.HEDGE || t === T.FENCE) { type[i] = T.RAILFENCE; height[i] = 0; } });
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
  // Road centre lines, bucketed, so paths can run straight down the middle of a road instead of weaving across it.
  const roadSegs = [], roadGrid = new Map(), RB = 16;
  for (const r of map.roads) { if (r.area || !r.line || r.line.length < 2 || r.kind === 'steps') continue;
    const car = r.bridge ? vr.road(r) : !r.foot, hw = Math.max(1.2, r.width / 2), deck = r.bridge ? 1 : 0;
    for (let k = 1; k < r.line.length; k++) { const [ax, ay] = r.line[k - 1], [bx, by] = r.line[k], id = roadSegs.length;
      roadSegs.push({ ax, ay, bx, by, hw, car, deck });
      const x0 = Math.floor((Math.min(ax, bx) - hw - 2) / RB), x1 = Math.floor((Math.max(ax, bx) + hw + 2) / RB), y0 = Math.floor((Math.min(ay, by) - hw - 2) / RB), y1 = Math.floor((Math.max(ay, by) + hw + 2) / RB);
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) { const kk = gx + ',' + gy; let l = roadGrid.get(kk); if (!l) roadGrid.set(kk, l = []); l.push(id); } } }
  const roadIndex = { segs: roadSegs, grid: roadGrid, B: RB };
  return { w, h, minX, minY, type, height, building, ground, dem, groundAt, hasDem: !!dem, toCell, inside, deckId, deckCells, deckVeh, deckRail, ramp, door, hasDoor, carRoad, roadIndex,
    cellCentre: (cx, cy) => [minX + (cx + 0.5) * CELL, minY + (cy + 0.5) * CELL],
    at(x, y) { const [cx, cy] = toCell(x, y); return inside(cx, cy) ? cy * w + cx : -1; },
  };
}

// Movement cost per cell type (seconds-ish multiplier). Infinity = impassable.
const COST = [1.2, 1, Infinity, 4, 1.5, Infinity, 2, Infinity, 1.4, 6, Infinity];
export const MOVE_COST = COST;
// Vehicles (tanks): fast on roads, slow across grass, through fences and hedges (it flattens them) slower still.
// Never through buildings, water or woods. VEH_SPEED is m/s on each kind of ground; the path cost follows it.
export const VEH_SPEED = { car: 12, [T.ROAD]: 5, [T.OPEN]: 4, [T.RAIL]: 3, [T.FENCE]: 3, [T.RAILFENCE]: 3, [T.HEDGE]: 2, [T.TREE]: 2.5 };
// Keep dynamic barriers separate from the map so infantry and the layer under
// a bridge retain their normal paths. Never serialize this derived mask.
export function syncTraps(t,traps) {
  if (t.trapSource===traps && t.trapCount===(traps?.length||0)) return;
  t.trapSource=traps; t.trapCount=traps?.length||0;
  const cells=new Set();
  for (const {x,y} of traps || []) {
    const deck=t.deckVeh[t.deckId[t.at(x,y)]];
    for (const ox of [-1,0,1]) for (const oy of [-1,0,1]) {
      const i=t.at(x+ox,y+oy);
      if (i>=0) cells.add(i+(deck?t.w*t.h:0));
    }
  }
  t.vehicleBlocks=cells.size ? cells : null;
}
export const trapCell=(t,i,layer=0)=>!!t.vehicleBlocks?.has(i+(layer?t.w*t.h:0)) || (!layer && !!t.wallCells?.has(i));
// Completed wire blocks foot movement by either side. HASCO firing steps
// remain accessible from the inside for their owners.
export const TEAM_BIT = { blue: 1, red: 2 };
export const BAG_COST = 4;
export function syncBarriers(t, state) {
  if (t.hasco!==state.hasco || t.wallCount!==(state.hasco?.length||0)) {
    t.hasco=state.hasco; t.wallCount=t.hasco?.length||0;
    t.wallCells=t.wallCount ? new Set() : null;
    for(const h of t.hasco||[]) for(let i=-HASCO.length/2;i<=HASCO.length/2;i+=.5)
      t.wallCells.add(t.at(...offset(h,i)));
    t.barrierSig=null;
  }
  const wire = state.wire || [], bags = state.sandbags || [];
  let sig = bags.length * 7919;
  for (const w of wire) if (!w.to) sig += 1 + (w.id || 0) % 9973;
  if (t.barrierSig === sig && t.barrierN === wire.length) return;
  t.barrierSig = sig; t.barrierN = wire.length;
  const cells = new Map(), bagSet = new Set(t.wallCells);
  const trace = (a, b, f) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.75));
    for (let k = 0; k <= n; k++) { const i = t.at(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); if (i >= 0) f(i); } };
  const block=(a,b,mask)=>trace(a,b,i=>cells.set(i,(cells.get(i)||0)|mask));
  // The higher two bits track enemy wire for builders, who need access
  // to the end of a line of their own team's completed sections.
  for (const w of wire) if (!w.to) block(w.a,w.b,3 | ((3 ^ TEAM_BIT[w.team])<<2));
  for (const h of t.hasco||[]) {
    const mask=3 ^ TEAM_BIT[h.team];
    block(offset(h,-HASCO.length/2,-.44),offset(h,HASCO.length/2,-.44),mask | (mask<<2));
  }
  for (const g of bags) trace(g.a, g.b, i => bagSet.add(i));
  t.wireCells = cells.size ? cells : null; t.bagCells = bagSet.size ? bagSet : null;
}
const walkMask = (team,building) => (TEAM_BIT[team] || 3) << (building ? 2 : 0);
export const wireCell = (t,i,team,building=false) => !!(t.wireCells?.get(i) & walkMask(team,building));
let walkBit = 0;   // the walker's wire mask while a path is being smoothed
export const vehSpeedAt = (terrain, i) => i < 0 || trapCell(terrain,i) ? 0 : terrain.carRoad[i] ? VEH_SPEED.car : VEH_SPEED[terrain.type[i]] || 0;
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
  // Cover orders use a multi-goal search on the same graph, including doors and ramps.
  const seeking = !veh && opts.seekCover;
  // A rescue on one floor must stay inside the footprint, even when the street
  // would be a shorter path between two wings of the same building.
  let cost = opts.indoor!=null ? (i => type[i]===T.BUILDING && building[i]===opts.indoor ? 1 : Infinity)
    : veh ? (i => { const v = vehSpeedAt(terrain,i); return v ? VEH_SPEED.car / v : Infinity; })
    : (i => type[i] === T.BUILDING ? (seeking || allow.has(building[i]) ? 1.3 : opts.through ? 1.6 : Infinity) : COST[type[i]]);   // through: in one door and out another (Dec 17)
  // Ground to keep away from (where friends were just shot): a cell inside a circle costs up to 1 + w times as much.
  if (opts.avoid && opts.avoid.length && opts.indoor == null) { const base = cost, extra = new Map();
    for (const a of opts.avoid) { const [ax, ay] = terrain.toCell(a.x, a.y), R = Math.ceil(a.r / CELL);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const d = Math.hypot(dx, dy) * CELL; if (d > a.r || !terrain.inside(ax + dx, ay + dy)) continue;
        const k = (ay + dy) * w + ax + dx, m = (a.w || 6) * (1 - d / a.r); if (m > (extra.get(k) || 0)) extra.set(k, m); } }
    cost = i => { const c = base(i); return c === Infinity ? c : c * (1 + (extra.get(i) || 0)); }; }
  // Wire is a wall and sandbags are slow going for soldiers on foot. A man standing in his own wire can still step
  // out of it (the start cell is never tested).
  const team=opts.team ?? terrain.walker;
  const bit=!veh && opts.indoor==null && terrain.wireCells ? walkMask(team,opts.team==null && terrain.buildingWire) : 0;
  const bags = !veh && opts.indoor == null ? terrain.bagCells : null;
  if (bit || bags) { const base = cost;
    cost = i => { const c = base(i); if (c === Infinity) return c;
      if (bit && (terrain.wireCells.get(i) & bit)) return Infinity;
      return bags && bags.has(i) ? c * BAG_COST : c; }; }
  // Dec 17 (Yusuf): the no-player zone (terrain.closed, invasion.js) is a wall, unless he is already in it (then he can walk out).
  if (terrain.closed && !terrain.closed[scy * w + scx]) { const base = cost, closed = terrain.closed; cost = i => closed[i] ? Infinity : base(i); }
  if (opts.lanes?.size && !veh) {
    const base=cost;
    cost=i=>base(i)+(opts.lanes.get(i)||0);
  }
  const deckOK = d => opts.indoor==null && (!veh || (terrain.deckVeh && terrain.deckVeh[d] && !trapCell(terrain,deckCells[d],1)));
  // Sent onto a lineside fence (a tap right on it): go to the nearest spot beside it, on the near side.
  if (!veh && type[tcy * w + tcx] === T.RAILFENCE && !(deckId && deckId[tcy * w + tcx] >= 0)) { let best = null, bd = Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = tcx + dx, ny = tcy + dy; if (!terrain.inside(nx, ny) || COST[type[ny * w + nx]] === Infinity) continue;
      const [px, py] = terrain.cellCentre(nx, ny), d = Math.hypot(px - tx, py - ty) + 0.5 * Math.hypot(px - sx, py - sy); if (d < bd) { bd = d; best = [px, py]; } }
    if (best) return findPath(terrain, sx, sy, best[0], best[1], allowBuildings, opts);
  }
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
  let goalLayer = seeking ? 0 : opts.goalLayer;
  if (goalLayer == null) {
    goalLayer = onDeck(gc) ? 1 : 0;
    const p = findPath(terrain, sx, sy, tx, ty, allowBuildings, { ...opts, goalLayer });
    if (p || !onDeck(gc)) return p;
    return findPath(terrain, sx, sy, tx, ty, allowBuildings, { ...opts, goalLayer: 1 - goalLayer });   // e.g. the ground under a bridge
  }
  if (goalLayer && !onDeck(gc)) return null;
  let goal = seeking ? -1 : goalLayer ? N + deckId[gc] : gc;
  if (!seeking && !goalLayer && cost(gc) === Infinity) return null;
  const S = N + D;
  if (!bufs || bufs.n !== S) bufs = { n: S, g: new Float32Array(S), came: new Int32Array(S), closed: new Uint8Array(S), stamp: new Int32Array(S), run: 0 };
  const run = ++bufs.run, { stamp } = bufs;                       // reuse big buffers between searches: a stamp marks which cells are fresh
  const G = bufs.g, came = bufs.came, closed = bufs.closed;
  const gget = i => stamp[i] === run ? G[i] : Infinity;
  const heap = []; // binary heap of [f, state]
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const cellOf = st => st < N ? st : deckCells[st - N];
  const hFn = c => seeking ? 0 : Math.hypot((c % w) - tcx, ((c / w) | 0) - tcy);
  const relax = (cur, ni, nst, c) => { const ng = G[cur] + c; if (ng < gget(nst)) { if (stamp[nst] !== run) { stamp[nst] = run; closed[nst] = 0; } G[nst] = ng; came[nst] = cur; push(ng + hFn(ni), nst); } };
  // Going between a building cell and anything else needs a door on the building side.
  const doorOK = (a, b) => { const ba = type[a] === T.BUILDING ? building[a] : -1, bb = type[b] === T.BUILDING ? building[b] : -1;
    if (ba === bb) return true;
    if (ba >= 0 && bb >= 0) return false; // Storey-specific openings are handled by the crossing order.
    if (ba >= 0 && hasDoor && hasDoor[ba] && !door[a]) return false;
    if (bb >= 0 && hasDoor && hasDoor[bb] && !door[b]) return false;
    return true; };
  stamp[start] = run; G[start] = 0; came[start] = -1; closed[start] = 0; push(hFn(cellOf(start)), start);
  // Standing on a bridge end: step on (or off) right where you are. Without this the walker had to pick the
  // next ramp cell, and with two equal choices he could swap between them on every re-plan and never get on.
  // A small transition cost breaks ties that otherwise bounce traffic between
  // a short deck and the road underneath as their ramp areas overlap.
  const changeLayer = 0.75;
  // A railway bridge is joined or left only from the track itself (inside the lineside fences), never from the bank beside it.
  const deckRail = terrain.deckRail, railOK = (deckCell, groundCell) => veh || !deckRail || !deckRail[deckId[deckCell]] || type[groundCell] === T.RAIL;
  if (D && ramp[sc] && deckId[sc] >= 0 && deckOK(deckId[sc])) {
    if (start === sc) relax(start, sc, N + deckId[sc], changeLayer);
    else if (cost(sc) !== Infinity) relax(start, sc, sc, changeLayer);
  }
  let iter = 0;
  while (heap.length && iter++ < (seeking ? 20000 : 1500000)) {
    const [, cur] = pop();
    if (seeking && opts.coverLimit && G[cur]*CELL>opts.coverLimit) break;
    if (seeking && cur < N && (type[cur] === T.BUILDING || type[cur] === T.TREE ||
        type[cur] === T.WOOD || type[cur] === T.HEDGE) &&
        (!opts.coverFree || opts.coverFree(...terrain.cellCentre(cur%w,(cur/w)|0)))) {
      goal = cur;
      if (type[cur] === T.BUILDING) allow.add(building[cur]);
      [tx, ty] = terrain.cellCentre(cur % w, (cur / w) | 0);
      break;
    }
    if (cur === goal) break;
    if (closed[cur]) continue; closed[cur] = 1;
    const cc = cellOf(cur), up = cur >= N, cx = cc % w, cy = (cc / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx, dist = dx && dy ? 1.414 : 1;
      if (opts.crossing && !opts.crossing(cc,ni)) continue;
      if (up) {
        if (onDeck(ni)) { const nst = N + deckId[ni]; if (!closed[nst] || stamp[nst] !== run) relax(cur, ni, nst, dist); }     // along the deck
        if (ramp[cc] && railOK(cc, ni)) { const c = cost(ni); if (c !== Infinity && doorOK(cc, ni)) relax(cur, ni, ni, c * dist + changeLayer); } // step off at the end
        continue;
      }
      if (onDeck(ni) && ramp[ni] && railOK(ni, cc)) { const nst = N + deckId[ni]; relax(cur, ni, nst, dist + changeLayer); } // step onto a bridge at its end
      const c = cost(ni); if (c === Infinity || (stamp[ni] === run && closed[ni])) continue;
      if (dx && dy && (cost(cy * w + nx) === Infinity || cost(ny * w + cx) === Infinity)) continue; // no corner cutting
      if (!doorOK(cc, ni)) continue;
      const slope = (terrain.ground[ni] - terrain.ground[cc]) / (dist * CELL);   // rise over run
      if (slope > 1.0 || slope < -1.4) continue;                                  // cliffs: impassable
      // Discourage leaving a paved route just to save a few cells around a bend.
      const leaveRoad = veh && carRoad[cc] && !carRoad[ni] ? 8 : 0;
      relax(cur, ni, ni, leaveRoad + c * dist * (1 + (slope > 0 ? 5 * slope : 1.0 * slope * 0.3)));
    }
  }
  if (goal < 0 || stamp[goal] !== run || (came[goal] < 0 && goal !== start)) return null;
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
    // Retain the road entrance and exit even when the grid heading is unchanged.
    const edge = veh && st < N && ((n < N && carRoad[st] !== carRoad[n]) ||
      (k && states[k - 1] < N && carRoad[st] !== carRoad[states[k - 1]]));
    if (edge || d !== pd || n == null) { const c = cellOf(st); pts.push([...terrain.cellCentre(c % w, (c / w) | 0), st >= N ? 1 : 0]); }
    pd = d;
  }
  if (pts.length) pts[pts.length - 1] = [tx, ty, goalLayer]; else pts.push([tx, ty, goalLayer]);
  if (opts.raw || opts.indoor!=null) return pts;
  walkBit = bit;
  try {
    const route=alongRoads(terrain,pts,veh,allow,sx,sy,startLayer && onDeck(sc)?1:0);
    // String pulling can cut across a gated perimeter. Keep the original
    // grid bends if smoothing would create a forbidden crossing.
    if (opts.crossing) {
      let x=sx,y=sy,last=sc;
      for (const [a,b] of route) {
        const n=Math.ceil(Math.hypot(a-x,b-y));
        for (let j=1;j<=n;j++) {
          const next=terrain.at(x+(a-x)*j/n,y+(b-y)*j/n);
          if (next!==last && !opts.crossing(last,next)) return pts;
          last=next;
        }
        x=a; y=b;
      }
    }
    return route;
  } finally { walkBit = 0; }
}

// The nearest point on a road's centre line to (x, y), if (x, y) is on that road: same layer (a bridge deck or the
// ground), and for a vehicle only roads it can drive on. Null when not on a road.
export function roadCentre(terrain, x, y, layer = 0, vehicle = false, margin = 1) {
  const R = terrain.roadIndex; if (!R) return null;
  const l = R.grid.get(Math.floor(x / R.B) + ',' + Math.floor(y / R.B)); if (!l) return null;
  let best = null, bd = Infinity;
  for (const id of l) { const g = R.segs[id]; if (g.deck !== (layer ? 1 : 0) || (vehicle && !g.car)) continue;
    const dx = g.bx - g.ax, dy = g.by - g.ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (y - g.ay) * dy) / L2));
    const qx = g.ax + dx * t, qy = g.ay + dy * t, d = Math.hypot(x - qx, y - qy);
    if (d <= g.hw + margin && d < bd) { bd = d; best = [qx, qy]; } }
  return best;
}
// Can a walker (or a vehicle) go in a straight line from a to b on this layer? Every cell on the way must be as easy
// as the ends (no cutting through a hedge, a fence or a wood the grid path went round), no cliff, and the line stays
// out of buildings, or inside the one building; on a deck, every cell must be a deck cell.
function straightOK(terrain, ax, ay, bx, by, layer, veh, allow) {
  const { type, building, deckId, ground } = terrain, d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / (CELL / 3)));
  const ia = terrain.at(ax, ay), ib = terrain.at(bx, by); if (ia < 0 || ib < 0) return false;
  if (layer) { for (let s = 0; s <= n; s++) { const i = terrain.at(ax + (bx - ax) * s / n, ay + (by - ay) * s / n); if (i < 0 || deckId[i] < 0 || (veh && (!terrain.deckVeh[deckId[i]] || trapCell(terrain,i,1)))) return false; } return true; }
  const cst = i => veh ? (vehSpeedAt(terrain, i) ? VEH_SPEED.car / vehSpeedAt(terrain, i) : Infinity) : type[i] === T.BUILDING ? 1.3 : COST[type[i]];
  const cap = Math.max(cst(ia), cst(ib)), inB = i => type[i] === T.BUILDING ? building[i] : -1, b0 = inB(ia);
  if (!Number.isFinite(cap) || (b0 >= 0 && !allow.has(b0))) return false;
  if (!veh && crossesRailFence(terrain, ax, ay, bx, by)) return false;
  if (!veh && (walkBit || terrain.bagCells)) {   // never a short cut over wire or across sandbags
    for (let s = 1; s <= n; s++) { const i = terrain.at(ax + (bx - ax) * s / n, ay + (by - ay) * s / n); if (i < 0 || i === ia) continue;
      if (terrain.bagCells && terrain.bagCells.has(i) && !terrain.bagCells.has(ia)) return false;
      if (walkBit && (terrain.wireCells.get(i) & walkBit)) return false; } }
  const roadLeg = veh && terrain.carRoad[ia] && terrain.carRoad[ib];
  let prev = ia;
  for (let s = 1; s <= n; s++) { const i = terrain.at(ax + (bx - ax) * s / n, ay + (by - ay) * s / n); if (i < 0) return false;
    if (roadLeg && !terrain.carRoad[i]) return false;
    if (roadLeg && !roadCentre(terrain, ax + (bx - ax) * s / n, ay + (by - ay) * s / n, 0, true, 0)) return false;
    if (!Number.isFinite(cst(i)) || inB(i) !== b0) return false;
    if (cst(i) > cap) { const t = type[i];   // the grid is coarse (4 m): a point on the road itself counts as road
      if (t === T.BUILDING || t === T.WATER || t === T.VOID || !roadCentre(terrain, ax + (bx - ax) * s / n, ay + (by - ay) * s / n, 0, veh)) return false; }
    if (i !== prev && Math.abs(ground[i] - ground[prev]) > CELL * 1.0) return false; prev = i; }
  return true;
}
// Does the straight line a-b pass through any lineside-fence cell? Every cell the line touches is checked (a grid walk),
// not samples along it, which could step over the corner of a fence cell.
function crossesRailFence(terrain, ax, ay, bx, by) {
  const { type, w, minX, minY } = terrain;
  let x = (ax - minX) / CELL, y = (ay - minY) / CELL; const ex = (bx - minX) / CELL, ey = (by - minY) / CELL;
  let cx = Math.floor(x), cy = Math.floor(y); const tx = Math.floor(ex), ty = Math.floor(ey);
  const dx = ex - x, dy = ey - y, sx = Math.sign(dx), sy = Math.sign(dy);
  const tdx = sx ? Math.abs(1 / dx) : Infinity, tdy = sy ? Math.abs(1 / dy) : Infinity;
  let tmx = sx ? (sx > 0 ? cx + 1 - x : x - cx) * tdx : Infinity, tmy = sy ? (sy > 0 ? cy + 1 - y : y - cy) * tdy : Infinity;
  for (let k = 0; k < 10000; k++) {
    if (terrain.inside(cx, cy) && type[cy * w + cx] === T.RAILFENCE) return true;
    if (cx === tx && cy === ty) return false;
    if (tmx < tmy) { tmx += tdx; cx += sx; } else { tmy += tdy; cy += sy; }
  }
  return false;
}
// Grid paths weave from side to side of a road (the A* has many equally short ways along it). Put every turn that is
// on a road onto the road's centre line, then pull the path straight wherever the straight line is as good, so the
// walker or vehicle goes straight down the road and only turns where the road does.
function alongRoads(terrain, pts, veh, allow, sx, sy, sl) {
  if (!terrain.roadIndex || !pts.length) return pts;
  const out = pts.map(p => p.slice()), last = out.length - 1;
  const orig = pts.map(p => p.slice()), moved = [];
  for (let k = 0; k < last; k++) { const [x, y, l] = out[k], i = terrain.at(x, y); if (i < 0) continue;
    // Keep layer transitions at their original ramp cells.
    if ((k ? pts[k - 1][2] : sl) !== l || pts[k + 1][2] !== l) continue;
    if (!l && (veh ? !terrain.carRoad[i] : terrain.type[i] !== T.ROAD)) continue;
    const c = roadCentre(terrain, x, y, l, veh); if (c) { out[k][0] = c[0]; out[k][1] = c[1]; moved.push(k); } }
  for (const k of moved) { const l = out[k][2], prev = k ? out[k - 1] : [sx, sy, sl || 0], next = out[k + 1];   // a turn that can't be reached straight from its neighbours goes back
    if ((prev && prev[2] === l && !straightOK(terrain, prev[0], prev[1], out[k][0], out[k][1], l, veh, allow)) || (next[2] === l && !straightOK(terrain, out[k][0], out[k][1], next[0], next[1], l, veh, allow))) out[k] = orig[k]; }
  // string-pull: from where he is, head for the furthest point ahead he can walk to in a straight line
  const keep = []; let ax = sx, ay = sy, al = sl ? 1 : 0, i = 0;
  while (i <= last) {
    let j = i;
    const paved = veh && !al && terrain.carRoad[terrain.at(ax, ay)];
    for (let k = i; k <= Math.min(last, i + 20); k++) {
      const [x, y, l] = out[k];
      if ((l || 0) !== al) break;
      // Never pull a long diagonal from grass across a bend to a road or vice versa.
      if (veh && !al && terrain.carRoad[terrain.at(x, y)] !== paved) break;
      if (straightOK(terrain, ax, ay, x, y, al, veh, allow)) j = k;
    }
    keep.push(out[j]); [ax, ay, al] = [out[j][0], out[j][1], out[j][2] || 0]; i = j + 1;
  }
  return veh ? roundRoadTurns(terrain, keep, sx, sy, sl) : keep;
}

// Short, sampled curves on the same carriageway only. Retain the original corner
// if the curve touches a verge, an underpass wall or a change of layer.
function roundRoadTurns(terrain, pts, sx, sy, sl) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = i ? pts[i - 1] : [sx, sy, sl], b = pts[i], c = pts[i + 1];
    const [x, y, layer] = b;
    if (!c || a[2] !== layer || c[2] !== layer) { out.push(b); continue; }
    const lane = (x, y) => {
      const j = terrain.at(x, y);
      return j >= 0 && !trapCell(terrain,j,layer) && (layer ? terrain.deckVeh[terrain.deckId[j]] : terrain.carRoad[j]);
    };
    const da = Math.hypot(a[0] - x, a[1] - y), dc = Math.hypot(c[0] - x, c[1] - y);
    const r = Math.min(6, da * .4, dc * .4);
    if (r < 1 || !lane(x, y)) { out.push(b); continue; }
    const curve = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = (1 - t) ** 2 * r / da, v = t * t * r / dc;
      const px = x + (a[0] - x) * u + (c[0] - x) * v;
      const py = y + (a[1] - y) * u + (c[1] - y) * v;
      if (!lane(px, py)) break;
      curve.push([px, py, layer]);
    }
    if (curve.length === 7) out.push(...curve); else out.push(b);
  }
  return out;
}

// Line of sight between two points. ah / bh are eye heights above the ground.
// Hills block the ray (ground height from the DEM), as do buildings, hedges and trees on top of it.
// ignore: building indices the observers are inside (they can look out of / be seen through their windows).
export function lineOfSight(terrain, ax, ay, ah, bx, by, bh, ignore = []) {
  const { type, height, building } = terrain;
  const d = Math.hypot(bx - ax, by - ay); const steps = Math.ceil(d / (CELL / 2));
  const ea = terrain.groundAt(ax, ay) + ah, eb = terrain.groundAt(bx, by) + bh;
  if(terrain.wallCount) {
    const wall=wallBlock(terrain,ax,ay,ea,bx,by,eb);
    if(wall) return wall;
  }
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
