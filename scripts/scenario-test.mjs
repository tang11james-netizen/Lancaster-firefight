// Scenarios (Jan 2): Ambush. The map, preparation, the convoy's drive, kill zones, the order to fire, own fire, and every way it can end.
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, groupOf } from '../public/src/sim/game.js';
import { buildTerrain, lineOfSight, findPath, T } from '../public/src/sim/terrain.js';
import { SCENARIOS, AMBUSH } from '../public/src/sim/scenarios.js';
import { inPrep } from '../public/src/sim/invasion.js';

const A = SCENARIOS.ambush, fresh = (seed, aiLevel = 'normal') => {
  const map = A.map(), terrain = buildTerrain(map), ctx = { map, terrain }, s = createGame(map, terrain, { seed, scenarioId: 'ambush', aiLevel });
  return { map, terrain, ctx, s, go: c => applyCommand(s, ctx, { team: 'blue', ...c }), run: (until, max = 1200) => { while (!s.winner && !until?.() && s.time < max) step(s, ctx); } };
};
const men = (s, team) => s.units.filter(u => u.team === team && !u.kind), car = (s, n) => s.units.find(u => u.name === n);
const place = g => {
  g.go({ type: 'squadMove', groups: ['1'], x: 93, y: 180, facing: 0, formation: 'line', spacing: 5 });
  g.go({ type: 'squadMove', groups: ['2'], x: 98, y: 245, facing: -0.3, formation: 'line', spacing: 4 });
  g.go({ type: 'killZone', groups: ['1'], x: 150, y: 190, hw: 12, hh: 12 }); const z = g.s.scenario.zones[0];
  g.go({ type: 'killZone', zone: z.id, groups: ['2'] });                  // the second squad joins it
  g.go({ type: 'killZone', zone: z.id, x: 150, y: 205, hw: 30, hh: 38 });  // then it is dragged and sized
};
// the player's finger on the button: fire once the first technical is in the zone
const spring = g => g.run(() => { const c = car(g.s, 'Technical 1'); if (!g.s.scenario.fire && c?.y > 208) g.go({ type: 'openFire' }); });

// The map and the forces
{ const { map, terrain: t, s } = fresh(1);
  assert(map.trees.length > 800 && map.woods.length === 2);
  assert(map.trees.every(q => t.type[t.at(q.x, q.y)] !== T.ROAD), 'no tree on the road');
  for (const [x, y] of map.roads[0].line.slice(1, -1)) assert(t.carRoad[t.at(x, y)], 'the road is drivable');
  assert(lineOfSight(t, 100, 180, 1.5, 148, 180, 1.5).clear, 'the glade is open from the trees to the road');
  const through = [...Array(40)].filter((_, i) => lineOfSight(t, 30, 100 + i * 4, 1.5, 148, 100 + i * 4, 1.5).clear).length;
  assert(through <= 2, `nearly nobody sees through the forest (${through} of 40)`);
  assert.deepEqual(s.squads.filter(q => q.team === 'blue').map(q => q.type), ['rifle', 'rifle_rpg']);
  assert.equal(men(s, 'blue').filter(u => u.at?.kind === 'rpg7').length, 2);
  assert(s.units.filter(u => u.technical).length === 2 && men(s, 'red').length === 18 && men(s, 'red').every(u => u.ride === s.scenario.truck));
  const ys = ['Technical 1', 'Technical 2', 'Convoy truck'].map(n => car(s, n).y); assert(ys[0] > ys[1] && ys[1] > ys[2], 'two technicals in front, the truck behind');
  assert.equal(findPath(Object.assign(t, { closed: null }), 150, 20, 245, 346, [], { vehicle: true })?.length > 0, true);
}
// Preparation: the convoy waits, nobody shoots, the squads walk where they are told but not onto the enemy's side
{ const g = fresh(2), { s } = g, x = car(s, 'Technical 1').x, y = car(s, 'Technical 1').y; step(s, g.ctx);
  g.go({ type: 'squadMove', groups: ['1'], x: 120, y: 30, facing: 0 }); place(g); g.run(() => !inPrep(s) || s.time > 60);
  assert(inPrep(s)); const q = groupOf(s, '1').unitIds.map(id => s.units.find(u => u.id === id));
  assert(q.every(u => Math.abs(u.x - 93) < 8 && !u.path.length), 'the squad is in place within a minute');
  g.run(() => !inPrep(s)); assert.equal(s.time, AMBUSH.prep); assert(s.units.every(u => u.lastShot < 0) && men(s, 'blue').every(u => u.y > AMBUSH.start));
  assert.deepEqual([car(s, 'Technical 1').x, car(s, 'Technical 1').y], [x, y]);
  const S = s.scenario, squad = id => s.units.filter(u => u.team === 'blue' && u.squad === id);
  assert.equal(S.zones.length, 1); assert(men(s, 'blue').every(u => u.focus.zone === S.zones[0].id && u.focus.x === 150 && u.focus.y === 205 && u.focus.hw === 30 && u.focus.hh === 38));
  // nobody fires, even with the convoy in the kill zone, until the order; then the chosen squad starts and the other follows
  g.go({ type: 'fireFirst', squad: 2 }); g.run(() => S.fire || car(s, 'Technical 1').y > 200);
  assert(!S.fire && men(s, 'blue').every(u => u.lastShot < 0), 'held fire with the convoy in the zone');
  g.go({ type: 'openFire' }); g.run(() => men(s, 'blue').some(u => u.lastShot > 0)); const t0 = s.time;
  assert(squad(1).every(u => u.lastShot < 0)); g.run(() => squad(1).some(u => u.lastShot > 0)); assert(s.time - t0 >= AMBUSH.join, 'the other squad waits for the first shot');
}
// Clearing a squad's order removes an unused kill zone; moving the squad keeps the order; the size is limited
{ const { s, go } = fresh(6), S = s.scenario; go({ type: 'killZone', groups: ['1'], x: 150, y: 200, hw: 500, hh: 1 }); assert.deepEqual([S.zones[0].hw, S.zones[0].hh], [AMBUSH.zone.max, AMBUSH.zone.min]);
  go({ type: 'squadMove', groups: ['1'], x: 100, y: 150 }); assert(groupOf(s, '1').focus.zone); go({ type: 'killZone', groups: ['1'], x: 150, y: 120, hw: 20, hh: 20 }); assert.equal(S.zones.length, 1); assert.equal(S.zones[0].y, 120);
  go({ type: 'openFire' }); assert(!S.fire, 'not during preparation'); }
// Squads facing each other across the area they are suppressing pin and hit one another
{ let hit = 0; for (let seed = 1; seed <= 3; seed++) { const { s, go, ctx } = fresh(seed); s.units.forEach(u => { if (u.team === 'red') u.alive = u.kind ? u.alive : false; });
    for (const id of [1, 2]) s.units.filter(u => u.team === 'blue' && u.squad === id).forEach((u, k) => Object.assign(u, { x: id === 1 ? 100 : 150, y: 160 + k * 4, path: [], order: null, facing: id === 1 ? 0 : Math.PI }));
    for (const q of ['1', '2']) go({ type: 'focus', groups: [q], mode: 'suppress', x: 125, y: 176, r: 12 }); go({ type: 'beginScenario' }); go({ type: 'openFire' }); s.scenario.phase = 'test';
    for (let i = 0; i < 400; i++) { s.winner = null; step(s, ctx); } hit += s.log.filter(l => /own side/.test(l.msg)).length; assert(men(s, 'blue').some(u => u.ownFire > 0)); }
  console.log('hit by their own side in 3 x 20 s of crossfire:', hit); assert(hit >= 1 && hit < 40); }
// Start now ends preparation early; an enemy order does not
{ const { s, go, ctx } = fresh(3); step(s, ctx); go({ type: 'beginScenario' }); assert(!inPrep(s)); step(s, ctx); assert.equal(s.scenario.phase, 'drive'); }
// Left alone, the convoy drives out of the far end, in order and never bunched up: defeat
for (const aiLevel of ['easy', 'hard']) { const g = fresh(4, aiLevel), { s } = g; s.units.filter(u => u.team === 'blue').forEach((u, k) => { u.x = 6 + k * 2; u.y = 390; u.at = null; }); g.go({ type: 'beginScenario' });
  let near = 99; g.run(() => { const c = s.units.filter(u => u.kind === 'truck'); for (let i = 1; i < c.length; i++) near = Math.min(near, Math.hypot(c[i].x - c[i - 1].x, c[i].y - c[i - 1].y)); return false; }, 400);
  assert.equal(s.winner, 'red'); assert.match(s.winReason, /got through with 18/); assert(near > 12, `spacing ${near}`); }
// A prepared ambush wins; men stood in the open can lose. Every fight ends.
{ const ends = { blue: 0, red: 0 };
  for (let seed = 1; seed <= 4; seed++) { const g = fresh(seed, seed % 2 ? 'normal' : 'hard'); place(g); spring(g); assert.equal(g.s.winner, 'blue', `seed ${seed}: ${g.s.winReason}`); assert(men(g.s, 'blue').filter(u => u.alive).length >= 9); }
  for (let seed = 1; seed <= 4; seed++) { const g = fresh(seed); g.go({ type: 'beginScenario' }); spring(g); assert(g.s.winner, 'it ends'); ends[g.s.winner]++; }
  console.log('unprepared squads:', ends); }
// Wiped out: defeat
{ const g = fresh(5); g.go({ type: 'beginScenario' }); step(g.s, g.ctx); for (const u of men(g.s, 'blue')) u.alive = false; g.run(null, 5); assert.equal(g.s.winner, 'red'); }
console.log('scenario tests passed');
