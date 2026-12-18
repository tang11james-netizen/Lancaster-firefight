// Vehicle traffic rules (Yusuf, Dec 18).
// 1. Vehicles are never on top of each other: a moving vehicle brakes for one in its way, steers round one that has
//    stopped in its lane, never ends a move inside another, and is sent to a free spot when its destination is taken.
// 2. A logistics truck that sees an enemy tank does not drive towards it, even on a supply mission: it takes a route
//    round the tank, or, if every route leads past it, pulls back and waits until the tank has gone.
// Numbers are my picks.
import { TANK, TRUCK, GUN, isVehicle, canSee, nearestVehicleSpot } from './game.js';
import { aloft } from './air.js';
import { vehPassable } from './terrain.js';

export const TRAFFIC = {
  gap: 2,          // metres kept to the vehicle in front when stopped behind it
  margin: 0.4,     // extra clearance either side when deciding whether a vehicle is in the way
  stuck: 3,        // seconds held up by a stopped vehicle before steering round it
  free: 1.5,       // clearance round a destination spot that another vehicle is using
};
export const TANK_WATCH = {
  sight: 700,      // how far a truck crew picks out a tank
  remember: 90,    // seconds a sighting keeps the truck away
  danger: 350,     // a route that comes within this of a seen tank counts as driving towards it
  avoid: 450,      // radius the new route keeps clear of
  back: 250,       // how far a truck pulls back when every route leads past the tank
  wait: 30,        // seconds it then waits before trying again
};

export const vehicleSize = v => v.kind === 'tank' ? TANK : v.kind === 'gun' ? GUN : TRUCK;
const size = vehicleSize;
// A vehicle that takes up road space: alive, on the ground, not a mortar tube carried by its crew, not slung under a helicopter.
export const grounded = v => !!v && v.alive && isVehicle(v) && !v.carried && !v.lift && !v.heli && !aloft(v);
// A towed gun and its tow truck move as one (and the truck has to back right up to its gun to hitch it).
const paired = (a, b) => a.towTruck === b.id || b.towTruck === a.id || a.towGun === b.id || b.towGun === a.id ||
  (a.fixedGun != null && a.fixedGun === b.id) || (b.fixedGun != null && b.fixedGun === a.id);
const sameLevel = (a, b) => (a.layer || 0) === (b.layer || 0);
export const others = (state, u) => state.units.filter(v => v !== u && grounded(v) && sameLevel(u, v) && !paired(u, v) && Math.abs(v.x - u.x) < 40 && Math.abs(v.y - u.y) < 40);

// Two oriented rectangles overlap (separating axis test), each grown by `pad` metres.
function corners(v, pad = 0, x = v.x, y = v.y, f = v.facing || 0) {
  const S = size(v), l = S.len / 2 + pad, w = S.wid / 2 + pad, c = Math.cos(f), s = Math.sin(f);
  return [[l, w], [l, -w], [-l, -w], [-l, w]].map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
}
function separated(P, Q) {
  for (const poly of [P, Q]) for (let i = 0; i < 4; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4], nx = y1 - y2, ny = x2 - x1;
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const [x, y] of P) { const p = x * nx + y * ny; a = Math.min(a, p); b = Math.max(b, p); }
    for (const [x, y] of Q) { const p = x * nx + y * ny; c = Math.min(c, p); d = Math.max(d, p); }
    if (b < c || d < a) return true;
  }
  return false;
}
export const overlaps = (a, b, pad = 0) => grounded(a) && grounded(b) && a !== b && sameLevel(a, b) && !paired(a, b) && !separated(corners(a, pad / 2), corners(b, pad / 2));
// Footprints this vehicle overlaps right now.
export const touching = (state, u, list = others(state, u)) => list.filter(v => !separated(corners(u), corners(v)));

// The nearest vehicle in this one's lane ahead: { v, gap } with gap = metres of clear road between them.
export function inTheWay(state, u, look, list = others(state, u)) {
  const S = size(u), f = u.facing || 0, c = Math.cos(f), s = Math.sin(f);
  let best = null;
  for (const v of list) {
    const dx = v.x - u.x, dy = v.y - u.y, along = dx * c + dy * s, across = -dx * s + dy * c;
    const V = size(v), rel = (v.facing || 0) - f;
    const halfAlong = Math.abs(V.len / 2 * Math.cos(rel)) + Math.abs(V.wid / 2 * Math.sin(rel));
    const halfAcross = Math.abs(V.len / 2 * Math.sin(rel)) + Math.abs(V.wid / 2 * Math.cos(rel));
    const clear = S.wid / 2 + halfAcross + TRAFFIC.margin;
    if (along <= 0 || Math.abs(across) >= clear) continue;
    const gap = along - S.len / 2 - halfAlong;
    if (gap < look && (!best || gap < best.gap)) best = { v, gap, across, clear };
  }
  return best;
}
// Is this vehicle standing still (parked, or held up itself)?
export const standing = v => !v.order || !v.path?.length || (v.speed || 0) < 0.3;

// Can the vehicle stand at (x, y) heading this way: drivable ground under its front, middle and back.
export function bodyFits(terrain, u, x, y, heading) {
  const hx = Math.cos(heading), hy = Math.sin(heading), L = size(u).len / 2;
  return [-L, 0, L].every(a => { const i = terrain.at(x + hx * a, y + hy * a); return u.layer ? i >= 0 && terrain.deckVeh?.[terrain.deckId[i]] : vehPassable(terrain, i); });
}
// How far to one side (dir +1 = right of its heading) the vehicle can move off its line onto any drivable ground,
// testing its whole length. Up to `need` metres.
export function sideRoom(terrain, u, dir, heading, need) {
  const lx = Math.sin(heading) * dir, ly = -Math.cos(heading) * dir, hx = Math.cos(heading), hy = Math.sin(heading), L = size(u).len / 2;
  const ok = k => [-L, 0, L].every(a => { const i = terrain.at(u.x + lx * k + hx * a, u.y + ly * k + hy * a); return u.layer ? i >= 0 && terrain.deckVeh?.[terrain.deckId[i]] : vehPassable(terrain, i); });
  let best = 0;
  for (let k = 0.5; k <= need + 1e-9; k += 0.5) { if (!ok(k + size(u).wid / 2 - 0.3)) break; best = k; }
  return best;
}

// A destination nobody else is using: the spot itself if free, otherwise the nearest drivable spot clear of other
// vehicles, where they stand and where they are heading.
export function freeSpot(state, ctx, u, spot) {
  if (!grounded(u) || !spot) return spot;
  const S = size(u), R = S.len / 2 + TRAFFIC.free;
  const rivals = state.units.filter(v => v !== u && grounded(v) && !paired(u, v) && (v.layer || 0) === (u.layer || 0));
  // a parked vehicle where it stands; one on the move where it is going (it will have left by the time this arrives)
  const clear = (x, y) => rivals.every(v => {
    const V = size(v), need = R + V.len / 2, o = v.order, going = o && Number.isFinite(o.x) && v.path?.length;
    return going ? Math.hypot(o.x - x, o.y - y) >= need : Math.hypot(v.x - x, v.y - y) >= need;
  });
  if (clear(spot[0], spot[1])) return spot;
  const t = ctx.terrain, road = t.carRoad?.[t.at(spot[0], spot[1])];
  for (let r = 4; r <= 80; r += 3) for (let k = 0; k < 12; k++) {
    const a = k * Math.PI / 6 + r * 0.37, p = nearestVehicleSpot(t, spot[0] + Math.cos(a) * r, spot[1] + Math.sin(a) * r, 4, !!road);
    if (p && Math.hypot(p[0] - spot[0], p[1] - spot[1]) <= 90 && clear(p[0], p[1])) return p;
  }
  return spot;
}

// Gently push apart vehicles already overlapping (an older save, a spawn or a forced stop): only one that is not
// driving is moved, only onto drivable ground.
export function untangle(state, ctx, dt) {
  const t = ctx.terrain, list = state.units.filter(grounded);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (Math.abs(a.x - b.x) > 12 || Math.abs(a.y - b.y) > 12 || !overlaps(a, b)) continue;
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d < 0.05) { dx = Math.cos((a.facing || 0) + Math.PI / 2); dy = Math.sin((a.facing || 0) + Math.PI / 2); d = 1; }
    const step = Math.min(0.5, 2 * dt), ux = dx / d * step, uy = dy / d * step;
    const move = (v, sx, sy) => { const i2 = t.at(v.x + sx, v.y + sy); if (!(v.layer ? i2 >= 0 && t.deckVeh?.[t.deckId[i2]] : vehPassable(t, i2))) return false; v.x += sx; v.y += sy; return true; };
    const aStill = !a.order || a.towGun, bStill = !b.order || b.towGun;
    if (bStill && !b.towTruck && move(b, ux, uy)) continue;
    if (aStill && !a.towTruck) move(a, -ux, -uy);
  }
}

// --- Logistics trucks keep away from enemy tanks ---
export const logistics = u => u.kind === 'truck' && !u.apc && !u.heli;
// Enemy tanks this truck can see now, added to the ones it remembers; old sightings are forgotten.
export function spotTanks(state, ctx, u) {
  const seen = u.tanksSeen || {};
  for (const e of state.units) {
    if (!e.alive || e.kind !== 'tank' || e.team === u.team) continue;
    const d = Math.hypot(e.x - u.x, e.y - u.y);
    if (d <= TANK_WATCH.sight && canSee(ctx.terrain, u, e, state)) seen[e.id] = { x: Math.round(e.x), y: Math.round(e.y), t: state.time };
  }
  for (const [id, s] of Object.entries(seen)) {
    const e = state.units.find(v => v.id === +id);
    if (state.time - s.t > TANK_WATCH.remember || !e || !e.alive) delete seen[id];
  }
  u.tanksSeen = Object.keys(seen).length ? seen : null;
  return u.tanksSeen ? Object.values(u.tanksSeen) : [];
}
// Ground for a truck's route planner to keep clear of.
export const tankAvoid = u => u?.tanksSeen ? Object.values(u.tanksSeen).map(s => ({ x: s.x, y: s.y, r: TANK_WATCH.avoid, w: 60 })) : [];
// Does this route lead towards a seen tank: come within the danger distance of it, and nearer than the truck is now?
export function towardsTank(u, path, tanks) {
  for (const k of tanks) {
    const now = Math.hypot(u.x - k.x, u.y - k.y);
    let near = now;
    for (const p of path) near = Math.min(near, Math.hypot(p[0] - k.x, p[1] - k.y));
    if (near < TANK_WATCH.danger && near < now - 15) return k;
  }
  return null;
}
