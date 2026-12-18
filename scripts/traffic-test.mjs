// Dec 18 (Yusuf): vehicles never on top of each other; a logistics truck that sees an enemy tank does not drive
// towards it; squads defending the whole objective prefer buildings, spread over buildings and floors, carry
// ammunition to a floor running low and lob grenades over a wall.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, T } from '../public/src/sim/terrain.js';
import * as G from '../public/src/sim/game.js';
import { overlaps, TANK_WATCH, grounded } from '../public/src/sim/traffic.js';
import { areaSpots } from '../public/src/sim/areas.js';
import { objectiveTactics } from '../public/src/sim/objdefence.js';
import { report } from '../public/src/sim/intel.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX), terrain = buildTerrain(map), ctx = { map, terrain };
const len = l => l.reduce((s, p, i) => i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0);
const road = map.roads.filter(r => !r.bridge && !r.area && !r.foot && r.width >= 4).sort((a, b) => len(b.line) - len(a.line))[0];
const [a, b] = [road.line[0], road.line[road.line.length - 1]];
const at = t => G.nearestVehicleSpot(terrain, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 10, true);
const anyOverlap = s => { const v = s.units.filter(grounded); for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (overlaps(v[i], v[j])) return [v[i].name, v[j].name]; return null; };
const move = (s, v, p) => G.applyCommand(s, ctx, { team: v.team, type: 'squadMove', groups: [String(v.squad)], x: p[0], y: p[1] });

// 1. Two trucks sent to the same spot: they never overlap, and park apart.
{
  const s = G.createGame(map, terrain, { seed: 3, army: { truck: 2 } });
  const [t1, t2] = s.units.filter(u => u.kind === 'truck' && u.team === 'blue');
  [t1.x, t1.y] = at(0.2); [t2.x, t2.y] = at(0.25); t1.facing = t2.facing = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const goal = at(0.6);
  move(s, t1, goal); move(s, t2, goal);
  let bad = null;
  for (let i = 0; i < 20 * 120 && (t1.order || t2.order); i++) { G.step(s, ctx); bad ||= anyOverlap(s); }
  assert(!bad, 'vehicles overlapped: ' + bad);
  assert(!t1.order && !t2.order, 'both trucks arrived');
  assert(Math.hypot(t1.x - t2.x, t1.y - t2.y) > 5, 'parked apart');
  console.log('two trucks to one spot: parked %s m apart, never overlapping', Math.hypot(t1.x - t2.x, t1.y - t2.y).toFixed(1));
}

// 2. A truck following a tank that stops in the road: it never drives into it and gets past.
{
  const s = G.createGame(map, terrain, { seed: 3, army: { truck: 1, tank: 1 } });
  const tk = s.units.find(u => u.kind === 'tank' && u.team === 'blue'), tr = s.units.find(u => u.kind === 'truck' && u.team === 'blue');
  for (const u of s.units) if (u.team === 'red') u.x = u.y = -1e6;
  const h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  [tk.x, tk.y] = at(0.3); [tr.x, tr.y] = at(0.22); tk.facing = tr.facing = h;
  move(s, tk, at(0.45)); move(s, tr, at(0.7));
  let bad = null;
  for (let i = 0; i < 20 * 240 && tr.order; i++) { G.step(s, ctx); bad ||= anyOverlap(s); }
  assert(!bad, 'vehicles overlapped: ' + bad);
  assert(!tr.order && Math.hypot(tr.x - at(0.7)[0], tr.y - at(0.7)[1]) < 12, 'the truck got past the stopped tank');
  console.log('truck behind a stopped tank: got past without touching it');
}

// 3. A logistics truck driving at an enemy tank it can see: it changes route or pulls back.
{
  const s = G.createGame(map, terrain, { seed: 3, army: { truck: 1 }, redArmy: { tank: 1 } });
  const tr = s.units.find(u => u.kind === 'truck' && u.team === 'blue'), et = s.units.find(u => u.kind === 'tank' && u.team === 'red');
  for (const u of s.units) if (u.team === 'red' && u !== et) u.x = u.y = -1e6;
  for (const u of s.units) { u.shells = 0; u.ammo = 0; }
  [tr.x, tr.y] = at(0.1); tr.facing = Math.atan2(b[1] - a[1], b[0] - a[0]);
  [et.x, et.y] = at(0.55);
  move(s, tr, at(0.9));
  const start = Math.hypot(tr.x - et.x, tr.y - et.y);
  let near = start;
  for (let i = 0; i < 20 * 120; i++) { G.step(s, ctx); near = Math.min(near, Math.hypot(tr.x - et.x, tr.y - et.y)); }
  const said = s.log.filter(l => /enemy tank seen/.test(l.msg)).map(l => l.msg);
  assert(said.length, 'the truck reacted to the tank');
  assert(near > Math.min(TANK_WATCH.danger, start) - 40, `the truck kept away from the tank (closest ${near.toFixed(0)} m, started ${start.toFixed(0)} m)`);
  console.log('truck sees an enemy tank %s m away: "%s", closest %s m', start.toFixed(0), said[0], near.toFixed(0));
}

// 4. Whole-objective defenders: buildings first, spread over the buildings and the floors.
{
  const blds = map.buildings.map((B, id) => ({ id, B })).filter(({ B }) => (B.levels || 1) >= 2);
  const c = blds[0].B.poly[0], poly = [[c[0] - 120, c[1] - 120], [c[0] + 120, c[1] - 120], [c[0] + 120, c[1] + 120], [c[0] - 120, c[1] + 120]];
  const o = { poly, holes: [], x: c[0], y: c[1] };
  const spots = areaSpots(ctx, o, { scope: 'objective' }, 18);
  const indoors = spots.filter(p => p.building != null), where = new Set(indoors.map(p => p.building)), floors = new Set(indoors.map(p => p.building + '/' + p.floor));
  assert(indoors.length >= 16, 'almost all of them inside buildings');
  assert(where.size >= 3 && floors.size > where.size, 'spread over several buildings and floors');
  console.log('whole objective, 18 men: %d indoors in %d buildings, %d building floors', indoors.length, where.size, floors.size);
}

// 5. Ammunition carried to a floor running low, and a grenade over the wall.
{
  const m2 = osmToGameMap(makeFixture(), FIXTURE_BBOX);
  m2.buildings = [{ type: 'house', levels: 3, poly: [[0, 12], [28, 12], [28, 32], [0, 32], [0, 12]] }];
  for (const key of ['hedges', 'woods', 'trees', 'water', 'rivers', 'fences', 'railFences']) m2[key] = [];
  const t2 = buildTerrain(m2), c2 = { map: m2, terrain: t2 };
  const s = G.createGame(m2, t2, { muster: true, prep: 0, redArmy: { rifle: 1 } });
  s.paused = false; s.invasion.noEntry = [];
  for (let i = 0; i < 2; i++) Object.assign(s.invasion.objectives[i], { x: i * 150, y: 0, poly: [[i * 150 - 65, -65], [i * 150 + 65, -65], [i * 150 + 65, 65], [i * 150 - 65, 65]], holes: [], drop: { x: i * 150, y: 0 } });
  Object.assign(s.sides.blue.base, { x: -135, y: 0 }); Object.assign(s.sides.blue.warehouse, { x: -80, y: -90 });
  for (const u of s.units) Object.assign(u, { x: 375, y: -300, building: null });
  const n = s.units.length;
  s.paused = true;   // the opening deployment, before the game starts
  G.applyCommand(s, c2, { team: 'blue', type: 'buy', zone: 0, at: 'objective-1', item: 'rifle' });
  const men = s.units.slice(n).filter(u => !u.kind), q = s.squads.find(g => g.id === men[0].squad);
  s.paused = false;
  G.applyCommand(s, c2, { team: 'blue', type: 'plan', zone: 0, action: 'area', squad: q.id, scope: 'objective' });
  for (let i = 0; i < 20 * 60; i++) G.step(s, c2);
  const upstairs = men.filter(u => u.building === 0 && u.floor >= 1);
  assert(men.every(u => u.building === 0), 'the squad holds the house');
  assert(new Set(men.map(u => u.floor)).size >= 2, 'on more than one floor');
  // the men upstairs run low; the ground floor has a store of spare packs
  const top = Math.max(...men.map(u => u.floor)), low = men.filter(u => u.floor === top);
  for (const u of low) u.ammo = Math.floor(u.maxAmmo * 0.2);
  for (const k of s.crates.filter(k => k.cache === 0)) k.n = 0;
  s.crates.push({ x: 14, y: 22, building: 0, floor: 0, men: 3, team: 'blue', ammo: 'infantry', cache: 0, n: 10, a: 0, layer: 0, id: 9999 });
  for (let i = 0; i < 20 * 90 && !s.crates.some(k => k.cache === 0 && k.floor === top && k.n > 0); i++) G.step(s, c2);
  assert(s.log.some(l => /taking ammunition/.test(l.msg)), 'a man set off with ammunition');
  assert(s.crates.some(k => k.cache === 0 && k.floor === top && k.building === 0 && k.n > 0), 'packs arrived on the floor running low');
  console.log('ammunition carried up to floor %d: %s', top, s.log.filter(l => /ammunition/.test(l.msg)).map(l => l.msg).join(' / '));
  // a man outdoors by a garden wall, enemy reported just the other side of it
  const u = men.find(m => !m.duty);
  let spot = null;
  for (let y = -50; y < 50 && !spot; y += 2) for (let x = -50; x < 50 && !spot; x += 2) {
    const i = t2.at(x, y); if (i < 0 || t2.type[i] !== T.OPEN) continue;
    if (t2.type[t2.at(x + 1.5, y)] === T.OPEN && t2.type[t2.at(x - 20, y)] === T.OPEN) spot = [x, y];
  }
  assert(spot, 'open ground for the wall test');
  t2.type[t2.at(spot[0] + 1.2, spot[1])] = T.FENCE;
  Object.assign(u, { x: spot[0], y: spot[1], building: null, floor: 0, layer: 0, path: [], order: null, targetId: null, cooldown: 0, frags: 2 });
  for (const e of s.units) if (e.team === 'blue' && e !== u && Math.hypot(e.x - spot[0] - 18, e.y - spot[1]) < 14) e.x += 40;
  report(s, 'red', 0, 0, 10); report(s, 'blue', spot[0] + 18, spot[1], 10);
  const a2 = s.plans[0].areas.find(a => a.squad === q.id), before = u.frags;
  objectiveTactics(s, c2, 0, s.invasion.objectives[0], a2, [u], () => true);
  assert.equal(u.frags, before - 1, 'a grenade lobbed over the wall');
  assert(s.log.some(l => /grenade over the wall/.test(l.msg)));
  console.log('grenade over the wall at a reported enemy 18 m away');
}
console.log('traffic and whole-objective defence OK');
