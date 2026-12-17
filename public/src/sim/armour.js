// Infantry against tanks in buildings (Dec 17, Yusuf: "when there's an anti-tank team in a house and a tank approaches,
// they always just get killed"). Three rules:
//  - Windows: a man inside a building is seen from outside (and sees out) only near the wall that faces the looker
//    (within WINDOW m of it, about one 4 m room), so men deeper in or on the far side are hidden (game.js canSee).
//  - Hiding: a soldier with no anti-tank weapon never fires at a tank, and when an enemy tank can see him at his
//    window he moves (same floor) to a spot of the building it can't see, and goes back once it has gone.
//  - Anti-tank gunners hunt: when any of his side sees an enemy tank in his weapon's range, he moves to a window
//    that faces it, fires, then steps back from the window while he reloads.
import { holdsFixedPost } from './field.js';
import { findPath, T } from './terrain.js';
const buildingAt = (t, x, y) => { const i = t.at(x, y); return i >= 0 && t.type[i] === T.BUILDING ? t.building[i] : null; };

export const WINDOW = 4.5;
const SEARCH = 22;          // how far through the building a man looks for a new spot (m)
const TANK_SEES = 560;      // a tank further away than this is not a threat to men at windows
const CLEAR = 10;           // seconds with no tank able to see his old spot before a hidden man goes back

// How far a man at (x, y) inside building `bi` is from the outside, looking towards (tx, ty).
export function depthTowards(t, x, y, bi, tx, ty) {
  const d = Math.hypot(tx - x, ty - y) || 1, ux = (tx - x) / d, uy = (ty - y) / d;
  for (let s = 0.5; s < 40; s += 0.75) if (buildingAt(t, x + ux * s, y + uy * s) !== bi) return s;
  return 40;
}
export const atWindow = (t, u, x, y) => u.building == null || depthTowards(t, u.x, u.y, u.building, x, y) <= WINDOW;

const enemyTanks = (s, u) => s.units.filter(e => e.alive && e.kind === 'tank' && e.team !== u.team);
const indoorMan = u => u.alive && !u.kind && !u.mounted && !u.broken && u.building != null && !u.shelter && !u.ride && !u.board && !u.work && !u.patientOf && !u.rescue;

// The nearest cell of his building (same floor) that passes `ok`.
function spotIn(t, u, ok) {
  const [cx, cy] = t.toCell(u.x, u.y), r = Math.ceil(SEARCH / 4); let best = null, bd = Infinity;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (!t.inside(cx + dx, cy + dy)) continue; const i = (cy + dy) * t.w + cx + dx; if (t.building[i] !== u.building) continue;
    const [x, y] = t.cellCentre(cx + dx, cy + dy), d = Math.hypot(x - u.x, y - u.y); if (d < bd && d <= SEARCH && ok(x, y)) { bd = d; best = [x, y]; }
  }
  return best;
}
function moveInside(s, t, u, x, y, why) {
  if (Math.hypot(u.x - x, u.y - y) < 1) return true;
  const path = findPath(t, u.x, u.y, x, y, [u.building], { startLayer: u.layer || 0, indoor: u.building }); if (!path) return false;
  u.order = { kind: 'move', x, y, building: u.building, floor: u.floor, mode: 'hurry', [why]: true }; u.path = path; u.targetId = null;
  return true;
}
// Could this tank see a man standing at (x, y) of u's building and floor?
const seenFrom = (s, ctx, canSee, tank, u, x, y) => Math.hypot(tank.x - x, tank.y - y) < TANK_SEES && depthTowards(ctx.terrain, x, y, u.building, tank.x, tank.y) <= WINDOW &&
  canSee(ctx.terrain, tank, { x, y, building: u.building, floor: u.floor, layer: u.layer || 0, kind: null }, s);

// Once a second on the host, for every soldier indoors.
export function armourStep(s, ctx, canSee, AT) {
  const t = ctx.terrain;
  for (const u of s.units) {
    if (!indoorMan(u) || u.reaction || holdsFixedPost(s,u) || (u.order && !u.order.hide && !u.order.hunt)) continue;
    const tanks = enemyTanks(s, u); if (!tanks.length && !u.hide) continue;
    const armed = u.at && u.at.n > 0 && AT[u.at.kind];
    if (armed) { huntStep(s, ctx, canSee, u, tanks, armed); continue; }
    const threat = tanks.filter(k => seenFrom(s, ctx, canSee, k, u, u.x, u.y));
    if (threat.length) {   // he is at a window a tank can see: away from it
      const spot = spotIn(t, u, (x, y) => !tanks.some(k => seenFrom(s, ctx, canSee, k, u, x, y)));
      if (spot && moveInside(s, t, u, spot[0], spot[1], 'hide')) { if (!u.hide) { u.hide = { x: u.x, y: u.y, face: u.facing, t: s.time }; s.log.push({ t: s.time, msg: `${u.name} pulls back from the window: tank` }); } u.hide.t = s.time; }
      continue;
    }
    if (u.hide && !u.order) {   // hidden: go back once no tank could see his old spot for a while
      if (tanks.some(k => seenFrom(s, ctx, canSee, k, u, u.hide.x, u.hide.y))) u.hide.t = s.time;
      else if (s.time - u.hide.t >= CLEAR) { const h = u.hide; u.hide = null; moveInside(s, t, u, h.x, h.y, 'back'); if (u.order) u.order.face = h.face; }
    }
  }
}
// An anti-tank gunner indoors: to a window facing a tank his side can see; after a shot, back from it to reload.
function huntStep(s, ctx, canSee, u, tanks, A) {
  const t = ctx.terrain;
  const known = tanks.filter(k => { const d = Math.hypot(k.x - u.x, k.y - u.y); return d >= A.min && d <= A.max &&
    s.units.some(f => f.alive && f.team === u.team && !f.mounted && Math.hypot(f.x - k.x, f.y - k.y) < 900 && canSee(t, f, k, s)); });
  if (!known.length) { if (u.hide && !u.order && s.time - u.hide.t >= CLEAR) { const h = u.hide; u.hide = null; moveInside(s, t, u, h.x, h.y, 'back'); } return; }
  known.sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y));
  const k = known[0], reloading = (u.atCd || 0) > 1.5;
  if (!u.hide) u.hide = { x: u.x, y: u.y, face: u.facing, t: s.time };
  u.hide.t = s.time;
  if (reloading) {   // shoot and scoot: out of the tank's sight while he reloads
    if (seenFrom(s, ctx, canSee, k, u, u.x, u.y)) { const spot = spotIn(t, u, (x, y) => !tanks.some(q => seenFrom(s, ctx, canSee, q, u, x, y))); if (spot) moveInside(s, t, u, spot[0], spot[1], 'hunt'); }
    return;
  }
  if (atWindow(t, u, k.x, k.y) && canSee(t, u, k, s)) { if (!u.order) u.facing = Math.atan2(k.y - u.y, k.x - u.x); return; }   // ready: the fire step takes the shot
  const view = { x: 0, y: 0, building: u.building, floor: u.floor, layer: u.layer || 0, kind: null };
  const spot = spotIn(t, u, (x, y) => depthTowards(t, x, y, u.building, k.x, k.y) <= WINDOW && canSee(t, Object.assign(view, { x, y }), k, s));
  if (spot && moveInside(s, t, u, spot[0], spot[1], 'hunt') && u.order) u.order.face = Math.atan2(k.y - spot[1], k.x - spot[0]);
}

// A broken man inside a building (Dec 17: defenders prefer to stay in their buildings): he backs away from the enemy
// to a spot of the same floor that the nearest enemy can't see, instead of running out into the open.
export function fleeIndoors(s, ctx, u) {
  if (u.building == null) return false;
  let foe = null, fd = Infinity;
  for (const e of s.units) if (e.alive && e.team !== u.team && !e.mounted) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < fd) { fd = d; foe = e; } }
  if (!foe || fd < 12) return false;   // the enemy is at the door: run
  const t = ctx.terrain, spot = spotIn(t, u, (x, y) => depthTowards(t, x, y, u.building, foe.x, foe.y) > WINDOW + 1);
  return !!spot && moveInside(s, t, u, spot[0], spot[1], 'flee');
}
