// Squads told to defend the whole objective (Yusuf, Dec 18). They are not tied to one building:
// - they prefer buildings, spread over every building and floor (areas.js inObjective);
// - a man in a quiet building moves to one that needs more fire support;
// - once attackers are inside the objective, a few men go out to a wall or sandbags that flanks them, only if one does;
// - a man at a wall or sandbags steps up on its footing and lobs a grenade over at where the enemy is thought to be;
// - when a building's floor runs low on ammunition, a man carries packs over to it from a floor that has spare.
// Only squads with a whole-objective area do any of this. Numbers are my picks.
import { freshIntel } from './intel.js';
import { inZone } from './zones.js';
import { T } from './terrain.js';
import { objectiveBuildings, buildingCells, inBuilding } from './areas.js';
import { middle } from './stores.js';
import { roleTeam } from './invasion.js';

export const OBJ_DEFENCE = {
  every: 4,          // seconds between looks at the whole objective
  threat: 120,       // enemy reports this close to a building count against it
  moveCool: 40,      // a man who has just moved is left alone this long
  moveMax: 2,        // men moved to another building per squad per look
  flankMax: 2,       // men out at walls per squad
  flankNear: 12, flankFar: 70, flankAngle: 0.8,   // distance band to the enemy, and the angle off the buildings' line (rad)
  throwMin: 8, throwMax: 30, throwEvery: 18,      // grenades over a wall
  lowAmmo: 0.5,      // a floor whose men are under half their ammunition is running low
  carry: 4,          // refill packs one man carries
};

// game.js hands over its combat helpers when it loads (importing it here would make a loading loop).
const G = {};
export const useCombat = f => Object.assign(G, f);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const centre = cells => ({ x: cells.reduce((a, p) => a + p.x, 0) / cells.length, y: cells.reduce((a, p) => a + p.y, 0) / cells.length });

// Where the defenders think the enemy is: reported areas, plus anyone they are shooting at or can see.
function threats(s, ctx, o, team, men) {
  const out = freshIntel(s, team).map(a => ({ x: a.x, y: a.y, seen: false }));
  for (const u of men) {
    const e = u.targetId != null && s.units.find(v => v.id === u.targetId && v.alive);
    if (e) out.push({ x: e.x, y: e.y, seen: true, id: e.id });
  }
  return out;
}
// Attackers the defenders know are inside the objective.
function intruders(s, ctx, o, team, all) {
  const known = new Set();
  for (const u of all) if (u.targetId != null) known.add(u.targetId);
  return s.units.filter(e => e.alive && e.team !== team && !e.mounted && !G.isVehicle(e) && inZone(o, e.x, e.y) &&
    (known.has(e.id) || freshIntel(s, team).some(a => Math.hypot(a.x - e.x, a.y - e.y) < Math.max(10, a.r))));
}

// Outdoor spots in the objective right behind a wall, fence or sandbags (cached per objective; sandbags change).
const coverCache = new WeakMap();
function wallSpots(ctx, o, stamp) {
  const hit = coverCache.get(o); if (hit && hit.stamp === stamp) return hit.list;
  const t = ctx.terrain, xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]), list = [];
  const [a, b] = t.toCell(Math.min(...xs), Math.min(...ys)), [c, d] = t.toCell(Math.max(...xs), Math.max(...ys));
  const wall = i => i >= 0 && (t.type[i] === T.FENCE || t.bagCells?.has(i));
  for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
    if (!t.inside(i, j)) continue;
    const k = j * t.w + i, [x, y] = t.cellCentre(i, j);
    if (wall(k) || ![T.OPEN, T.ROAD, T.TREE].includes(t.type[k]) || !inZone(o, x, y)) continue;
    const by = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([di, dj]) => t.inside(i + di, j + dj) && wall((j + dj) * t.w + i + di));
    if (by.length) list.push({ x, y, wall: Math.atan2(by[0][1], by[0][0]) });
  }
  coverCache.set(o, { stamp, list });
  return list;
}
const nearWall = (t, u) => {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const i = t.at(u.x + dx * 1.2, u.y + dy * 1.2);
    if (i >= 0 && (t.type[i] === T.FENCE || t.bagCells?.has(i))) return true;
  }
  return false;
};

// Called once a second from areas.js runAreas for each whole-objective area. `list` = the squad's men, in spot order.
// Sets u.duty = { kind, spot } for men given something else to do; runAreas sends them to duty.spot instead of their
// own spot. Returns nothing.
export function objectiveTactics(s, ctx, index, o, a, list, free) {
  const t = ctx.terrain, team = list[0]?.team;
  if (!team || team !== roleTeam(s, 'defender')) return;
  // Duties that are over.
  for (const u of list) if (u.duty && (!u.alive || u.duty.until < s.time || !free(u))) endDuty(s, u);
  ferrySteps(s, ctx, index, list);
  for (const u of list) if (u.alive && u.duty?.kind !== 'ferry') throwOver(s, ctx, o, u);
  if ((a.tacT || 0) > s.time) return;
  a.tacT = s.time + OBJ_DEFENCE.every;
  const all = s.units.filter(u => u.alive && u.team === team && !u.kind && !u.mounted && inZone(o, u.x, u.y));
  const seen = threats(s, ctx, o, team, all), inside = intruders(s, ctx, o, team, all);
  const idle = u => free(u) && !u.duty && !(u.dutyCool > s.time) && !u.targetId;
  supportMoves(s, ctx, o, list, all, seen, idle);
  if (inside.length) flank(s, ctx, o, list, all, inside, idle);
  else for (const u of list) if (u.duty?.kind === 'flank') endDuty(s, u, u.name + ' returns indoors');
  planFerry(s, ctx, index, o, list, idle);
}

export function endDuty(s, u, msg) {
  if (u.duty?.kind === 'ferry' && u.duty.packs) dropPacks(s, u);
  u.duty = null; u.node = null; u.dutyCool = s.time + OBJ_DEFENCE.moveCool / 2;
  if (u.order?.area) { u.order = null; u.path = []; }
  if (msg) s.log.push({ team: u.team, t: s.time, msg });
}

// Fire support: the building with the most enemy round it for the men in it gets men from a quiet one.
function supportMoves(s, ctx, o, list, all, seen, idle) {
  if (!seen.length) return;
  const blds = objectiveBuildings(ctx, o).map(id => {
    const cells = buildingCells(ctx.terrain, o, id), c = centre(cells);
    const threat = seen.filter(p => distance(p, c) < OBJ_DEFENCE.threat).length;
    const men = all.filter(u => u.building === id).length;
    return { id, c, threat, men, need: threat / (men + 1) };
  });
  if (blds.length < 2) return;
  const worst = blds.reduce((x, y) => y.need > x.need ? y : x);
  if (!worst.threat || worst.men >= 8) return;
  const quiet = new Set(blds.filter(b => b.id !== worst.id && b.threat === 0 && b.men >= 2).map(b => b.id));
  const movers = list.filter(u => idle(u) && quiet.has(u.building)).sort((x, y) => distance(x, worst.c) - distance(y, worst.c)).slice(0, OBJ_DEFENCE.moveMax);
  if (!movers.length) return;
  const taken = all.map(u => ({ x: u.x, y: u.y, floor: u.floor || 0 }));
  const spots = inBuilding(ctx, o, worst.id, Math.max(6, worst.men + movers.length + 2))
    .filter(p => !taken.some(q => q.floor === p.floor && distance(q, p) < 2.5));
  // the windows that face the enemy first
  const toward = seen.filter(p => distance(p, worst.c) < OBJ_DEFENCE.threat);
  const aim = centre(toward);
  spots.sort((p, q) => distance(p, aim) - distance(q, aim));
  movers.forEach((u, k) => {
    const p = spots[k]; if (!p) return;
    u.duty = { kind: 'support', spot: { ...p, face: Math.atan2(aim.y - p.y, aim.x - p.x) }, until: s.time + 240 };
    u.dutyCool = s.time + OBJ_DEFENCE.moveCool; u.node = null;
    s.log.push({ team: u.team, t: s.time, msg: u.name + ' moves to give fire support from another building' });
  });
}

// Flanking: attackers are in the objective. A wall or sandbag spot off to their side, with a view of them, that is
// not too close and not just in line behind the buildings. If there is none, nobody goes out.
function flank(s, ctx, o, list, all, inside, idle) {
  const out = list.filter(u => u.duty?.kind === 'flank').length;
  if (out >= OBJ_DEFENCE.flankMax) return;
  const stamp = (s.sandbags || []).length + ':' + (s.hasco || []).length;
  const e = centre(inside), held = all.filter(u => u.building != null);
  if (!held.length) return;
  const h = centre(held), base = Math.atan2(h.y - e.y, h.x - e.x);
  const used = list.filter(u => u.duty?.spot).map(u => u.duty.spot);
  const good = wallSpots(ctx, o, stamp).filter(p => {
    const d = distance(p, e); if (d < OBJ_DEFENCE.flankNear || d > OBJ_DEFENCE.flankFar) return false;
    let off = Math.abs(Math.atan2(p.y - e.y, p.x - e.x) - base); if (off > Math.PI) off = 2 * Math.PI - off;
    if (off < OBJ_DEFENCE.flankAngle || used.some(q => distance(q, p) < 4)) return false;
    const eye = { x: p.x, y: p.y, building: null, floor: 0, layer: 0, team: list[0].team };
    return inside.some(v => G.canSee(ctx.terrain, eye, v, s));
  }).sort((p, q) => Math.abs(distance(p, e) - 30) - Math.abs(distance(q, e) - 30));
  for (const p of good) {
    if (list.filter(u => u.duty?.kind === 'flank').length >= OBJ_DEFENCE.flankMax) break;
    const u = list.filter(idle).sort((x, y) => distance(x, p) - distance(y, p))[0]; if (!u) break;
    u.duty = { kind: 'flank', spot: { x: p.x, y: p.y, building: null, floor: 0, face: Math.atan2(e.y - p.y, e.x - p.x), fort: true }, until: s.time + 120 };
    u.dutyCool = s.time + OBJ_DEFENCE.moveCool; u.node = null;
    s.log.push({ team: u.team, t: s.time, msg: u.name + ' goes out to flank from behind a wall' });
  }
}

// A man outdoors at a wall or sandbags, nothing in sight, but the enemy reported just the other side: he steps up on
// the footing and lobs a grenade over at the spot.
function throwOver(s, ctx, o, u) {
  if (!u.frags || u.building != null || u.path?.length || u.targetId || (u.cooldown || 0) > 0 || (u.overT || 0) > s.time || !nearWall(ctx.terrain, u)) return;
  const friends = s.units.filter(f => f.alive && f.team === u.team && !f.kind);
  const spot = freshIntel(s, u.team).map(a => ({ x: a.x, y: a.y, d: distance(a, u) }))
    .filter(p => p.d >= OBJ_DEFENCE.throwMin && p.d <= OBJ_DEFENCE.throwMax && G.throwClear(ctx.terrain, u, p.x, p.y) &&
      !friends.some(f => distance(f, p) < 12))
    .sort((p, q) => p.d - q.d)[0];
  if (!spot) return;
  u.overT = s.time + OBJ_DEFENCE.throwEvery;
  s.log.push({ team: u.team, t: s.time, msg: u.name + ' throws a grenade over the wall' });
  G.throwFrag(s, ctx, u, spot, spot.d, s.units.filter(v => v.alive));
}

// --- Carrying ammunition between buildings ---
const caches = (s, index) => (s.crates || []).filter(k => k.cache === index && k.ammo === 'infantry');
function planFerry(s, ctx, index, o, list, idle) {
  if (list.some(u => u.duty?.kind === 'ferry')) return;
  const team = list[0].team, groups = new Map();
  for (const u of s.units) {
    if (!u.alive || u.team !== team || u.kind || u.mounted || u.building == null || !inZone(o, u.x, u.y) || !u.maxAmmo) continue;
    const key = u.building + '/' + (u.floor || 0), g = groups.get(key) || { building: u.building, floor: u.floor || 0, men: 0, ammo: 0 };
    g.men++; g.ammo += u.ammo / u.maxAmmo; groups.set(key, g);
  }
  const stock = caches(s, index);
  const low = [...groups.values()].filter(g => g.ammo / g.men < OBJ_DEFENCE.lowAmmo &&
    !stock.some(k => k.building === g.building && (k.floor || 0) === g.floor && k.n >= Math.ceil(g.men / 3)))
    .sort((x, y) => x.ammo / x.men - y.ammo / y.men)[0];
  if (!low) return;
  const from = stock.filter(k => k.n >= 2 && !(k.building === low.building && (k.floor || 0) === low.floor))
    .sort((x, y) => y.n - x.n)[0];
  if (!from) return;
  const u = list.filter(idle).sort((x, y) => distance(x, from) - distance(y, from))[0];
  if (!u) return;
  const dest = middle(ctx.terrain, o, low.building); if (!dest) return;
  u.duty = { kind: 'ferry', stage: 'fetch', from: from.id, to: { ...dest, building: low.building, floor: low.floor }, until: s.time + 300,
    spot: { x: from.x, y: from.y, building: from.building ?? null, floor: from.floor || 0, fort: true } };
  u.node = null;
  u.duty.where = from.building === low.building ? 'another floor' : 'another building';
  s.log.push({ team: u.team, t: s.time, msg: u.name + ' is taking ammunition to ' + u.duty.where });
}
function ferrySteps(s, ctx, index, list) {
  for (const u of list) {
    const D = u.duty; if (!D || D.kind !== 'ferry' || !u.alive) continue;
    const at = p => (u.building ?? null) === (p.building ?? null) && (u.floor || 0) === (p.floor || 0) && distance(u, p) < 2;
    if (D.stage === 'fetch' && at(D.spot)) {
      const k = caches(s, index).find(c => c.id === D.from);
      const n = k ? Math.min(OBJ_DEFENCE.carry, Math.floor(k.n / 2)) : 0;
      if (!n) { endDuty(s, u); continue; }
      k.n -= n; D.packs = n; D.stage = 'carry';
      D.spot = { x: D.to.x, y: D.to.y, building: D.to.building, floor: D.to.floor, fort: true };
      if (u.order?.area) { u.order = null; u.path = []; }
    } else if (D.stage === 'carry' && at(D.spot)) {
      dropPacks(s, u, index);
      s.log.push({ team: u.team, t: s.time, msg: u.name + ' brought ammunition to ' + (D.where || 'another building') });
      endDuty(s, u);
    }
  }
}
// Put the packs he carries down where he is, into that floor's store.
function dropPacks(s, u, index = s.invasion?.objectives.findIndex(o => inZone(o, u.x, u.y))) {
  const D = u.duty, n = D?.packs || 0; if (!n || index == null || index < 0) { if (D) D.packs = 0; return; }
  const building = u.building ?? null, floor = building == null ? 0 : u.floor || 0;
  const old = (s.crates || []).find(k => k.cache === index && k.ammo === 'infantry' && k.building === building && (k.floor || 0) === floor);
  if (old) old.n += n;
  else s.crates.push({ x: u.x, y: u.y, building, floor, men: 1, team: u.team, ammo: 'infantry', cache: index, n, a: 0, layer: 0, id: s.nextEffect = (s.nextEffect || 0) + 1 });
  D.packs = 0;
}
