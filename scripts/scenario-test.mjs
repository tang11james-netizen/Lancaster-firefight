// Scenarios (Jan 2): Ambush and the assault lesson. Fire beyond grenade range never kills. The map, preparation, the convoy's drive, kill zones, the order to fire, own fire, and every way it can end.
import assert from 'node:assert/strict';
import { canKill, smokeBlocks, createGame, applyCommand, step, groupOf, SMOKE } from '../public/src/sim/game.js';
import { buildTerrain, lineOfSight, findPath, T } from '../public/src/sim/terrain.js';
import { LESSON } from '../public/src/sim/lesson.js';
import { SCENARIOS, AMBUSH, ambushScore } from '../public/src/sim/scenarios.js';
import { inPrep } from '../public/src/sim/invasion.js';

const A = SCENARIOS.ambush, fresh = (seed, aiLevel = 'normal') => {
  const map = A.map(), terrain = buildTerrain(map), ctx = { map, terrain }, s = createGame(map, terrain, { seed, scenarioId: 'ambush', aiLevel });
  return { map, terrain, ctx, s, go: c => applyCommand(s, ctx, { team: 'blue', ...c }), run: (until, max = 1200) => { while (!s.winner && !until?.() && s.time < max) step(s, ctx); } };
};
const men = (s, team) => s.units.filter(u => u.team === team && !u.kind), car = (s, n) => s.units.find(u => u.name === n);
const place = g => {
  // in the trees on the east side, 21 m from the road: near enough to kill, far enough not to be seen
  g.go({ type: 'squadMove', groups: ['1'], x: 171, y: 165, facing: Math.PI, formation: 'line', spacing: 4 });
  g.go({ type: 'squadMove', groups: ['2'], x: 171, y: 212, facing: Math.PI, formation: 'line', spacing: 4 });
  for (const [k, x, y] of [['3', 171, 190], ['4', 171, 148], ['5', 182, 280]]) g.go({ type: 'squadMove', groups: [k], x, y, facing: Math.PI });
  g.go({ type: 'killZone', groups: ['1'], x: 150, y: 190, hw: 12, hh: 12 }); const z = g.s.scenario.zones[0];
  g.go({ type: 'killZone', zone: z.id, groups: ['2', '3', '4', '5'] });    // the others join it
  g.go({ type: 'killZone', zone: z.id, x: 150, y: 190, hw: 30, hh: 50 });  // then it is dragged and sized
};
// the player's finger on the button: fire once the first technical is in the zone
const spring = g => g.run(() => { const c = car(g.s, 'Technical 1'); if (!g.s.scenario.fire && c?.y > 218) g.go({ type: 'openFire' }); });

// The map and the forces
{ const { map, terrain: t, s } = fresh(1);
  assert(map.trees.length > 800 && map.woods.length === 2);
  assert(map.trees.every(q => t.type[t.at(q.x, q.y)] !== T.ROAD), 'no tree on the road');
  for (const [x, y] of map.roads[0].line.slice(1, -1)) assert(t.carRoad[t.at(x, y)], 'the road is drivable');
  assert(lineOfSight(t, 100, 180, 1.5, 148, 180, 1.5).clear, 'the glade is open from the trees to the road');
  const through = [...Array(40)].filter((_, i) => lineOfSight(t, 30, 100 + i * 4, 1.5, 148, 100 + i * 4, 1.5).clear).length;
  assert(through <= 2, `nearly nobody sees through the forest (${through} of 40)`);
  assert.deepEqual(s.squads.filter(q => q.team === 'blue').map(q => [q.type, q.unitIds.length]), [['rifle', 9], ['rifle_8', 8], ['at_soldier', 1], ['mg_team', 2], ['mg_team', 2]]);
  assert.deepEqual(men(s, 'blue').filter(u => u.at).map(u => [u.squad, u.at.kind]), [[3, 'rpg7']], 'one anti-tank soldier'); assert.deepEqual(men(s, 'blue').filter(u => u.squad > 3).map(u => u.weapon), ['carbine', 'm240', 'carbine', 'm240']);
  assert.deepEqual(ambushScore(s), { killed: 0, need: 19, lost: 0, fail: 3 }, '80% of 23, and 10% of 22');
  assert(s.units.filter(u => u.technical).length === 2 && men(s, 'red').length === 18 && men(s, 'red').every(u => u.ride === s.scenario.truck));
  const ys = ['Technical 1', 'Technical 2', 'Convoy truck'].map(n => car(s, n).y); assert(ys[0] > ys[1] && ys[1] > ys[2], 'two technicals in front, the truck behind');
  assert.equal(findPath(Object.assign(t, { closed: null }), 150, 20, 245, 346, [], { vehicle: true })?.length > 0, true);
}
// Preparation: the convoy waits, nobody shoots, the squads walk where they are told but not onto the enemy's side
{ const g = fresh(2), { s } = g, x = car(s, 'Technical 1').x, y = car(s, 'Technical 1').y; step(s, g.ctx);
  g.go({ type: 'squadMove', groups: ['1'], x: 120, y: 30, facing: 0 }); place(g); g.run(() => !inPrep(s) || s.time > 60);
  assert(inPrep(s)); const q = groupOf(s, '1').unitIds.map(id => s.units.find(u => u.id === id));
  assert(q.every(u => Math.abs(u.x - 171) < 8 && !u.path.length), 'the squad is in place within a minute');
  g.run(() => !inPrep(s)); assert.equal(s.time, AMBUSH.prep); assert(s.units.every(u => u.lastShot < 0) && men(s, 'blue').every(u => u.y > AMBUSH.start));
  assert.deepEqual([car(s, 'Technical 1').x, car(s, 'Technical 1').y], [x, y]);
  const S = s.scenario, squad = id => s.units.filter(u => u.team === 'blue' && u.squad === id);
  assert.equal(S.zones.length, 1); assert(men(s, 'blue').every(u => u.focus.zone === S.zones[0].id && u.focus.x === 150 && u.focus.y === 190 && u.focus.hw === 30 && u.focus.hh === 50));
  // nobody fires, even with the convoy in the kill zone, until the order; then the chosen squad starts and the other follows
  g.go({ type: 'fireFirst', squad: 3 }); g.run(() => S.fire || car(s, 'Technical 1').y > 200);
  assert(!S.fire && men(s, 'blue').every(u => u.lastShot < 0), 'held fire with the convoy in the zone');
  g.go({ type: 'openFire' }); g.run(() => men(s, 'blue').some(u => u.lastShot > 0)); const t0 = s.time;
  assert(squad(3)[0].lastShot > 0 && [1, 2, 4, 5].every(i => squad(i).every(u => u.lastShot < 0))); g.run(() => squad(1).some(u => u.lastShot > 0)); assert(s.time - t0 >= AMBUSH.join, 'the other squad waits for the first shot');
}
// Clearing a squad's order removes an unused kill zone; moving the squad keeps the order; the size is limited
{ const { s, go } = fresh(6), S = s.scenario; go({ type: 'killZone', groups: ['1'], x: 150, y: 200, hw: 500, hh: 1 }); assert.deepEqual([S.zones[0].hw, S.zones[0].hh], [AMBUSH.zone.max, AMBUSH.zone.min]);
  go({ type: 'squadMove', groups: ['1'], x: 100, y: 150 }); assert(groupOf(s, '1').focus.zone); go({ type: 'killZone', groups: ['1'], x: 150, y: 120, hw: 20, hh: 20 }); assert.equal(S.zones.length, 1); assert.equal(S.zones[0].y, 120);
  go({ type: 'openFire' }); assert(!S.fire, 'not during preparation'); }
// Squads facing each other across the area they are suppressing pin one another, and men who stay still are hit only within grenade range
for (const gap of [26, 50]) { let hit = 0; for (let seed = 1; seed <= 3; seed++) { const { s, go, ctx } = fresh(seed); s.units.forEach(u => { if (u.team === 'red') u.alive = u.kind ? u.alive : false; });
    for (const id of [1, 2]) s.units.filter(u => u.team === 'blue' && u.squad === id).forEach((u, k) => Object.assign(u, { x: 125 + (id === 1 ? -gap : gap) / 2, y: 160 + k * 4, path: [], order: null, facing: id === 1 ? 0 : Math.PI }));
    for (const q of ['1', '2']) go({ type: 'focus', groups: [q], mode: 'suppress', x: 125, y: 176, r: 8 }); go({ type: 'beginScenario' }); go({ type: 'openFire' }); s.scenario.phase = 'test';
    for (let i = 0; i < 400; i++) { s.winner = null; const moving = s.units.filter(u => u.path.length).map(u => u.name), n = s.log.length; step(s, ctx); hit += s.log.slice(n).filter(l => /own side/.test(l.msg) && (gap <= SMOKE.range || !moving.some(m => l.msg.startsWith(m)))).length; } assert(men(s, 'blue').some(u => u.ownFire > 0)); }
  console.log(`hit by their own side across ${gap} m:`, hit); assert(gap > SMOKE.range ? hit === 0 : hit >= 1); }
// Start now ends preparation early; an enemy order does not
{ const { s, go, ctx } = fresh(3); step(s, ctx); go({ type: 'beginScenario' }); assert(!inPrep(s)); step(s, ctx); assert.equal(s.scenario.phase, 'drive'); }
// Left alone and seeing nobody, the convoy drives out of the far end, in order and never bunched up: defeat
for (const aiLevel of ['easy', 'hard']) { const g = fresh(4, aiLevel), { s } = g; s.units.filter(u => u.team === 'blue').forEach((u, k) => { u.x = 6 + k * 2; u.y = 390; u.at = null; }); g.go({ type: 'beginScenario' });
  let near = 99; g.run(() => { const c = s.units.filter(u => u.kind === 'truck'); for (let i = 1; i < c.length; i++) near = Math.min(near, Math.hypot(c[i].x - c[i - 1].x, c[i].y - c[i - 1].y)); return false; }, 400);
  assert.equal(s.winner, 'red'); assert.match(s.winReason, /got away: 0 of 23/); assert(near > 12, `spacing ${near}`); }
// Where they start, nobody is seen. Men standing in the open are: the convoy turns round without a shot, drives back, and the game is over
{ const g = fresh(1); g.go({ type: 'beginScenario' }); g.run(() => car(g.s, 'Technical 1').y > 200); assert.equal(g.s.scenario.phase, 'drive');
  const h = fresh(1), { s } = h; h.go({ type: 'squadMove', groups: ['1'], x: 125, y: 190, facing: 0 }); h.go({ type: 'beginScenario' }); h.run(() => s.scenario.phase === 'turn'); assert.equal(s.scenario.phase, 'turn'); const y = car(s, 'Convoy truck').y, y1 = car(s, 'Technical 1').y; h.go({ type: 'openFire' }); assert(!s.scenario.fire, 'too late');
  h.run(); assert(s.winner === 'red' && /turned back/.test(s.winReason)); assert(car(s, 'Technical 1').y < y1 - 5 && car(s, 'Convoy truck').y <= y + 8, `driving back ${y1} ${car(s, 'Technical 1').y}`); assert(s.units.every(u => u.alive && u.lastShot < 0)); }
// Shot at, what is left of the convoy speeds up down the road
{ const g = fresh(3), { s } = g; g.go({ type: 'beginScenario' }); let slow = 0, fast = 0; g.run(() => { const v = car(s, 'Technical 1'); if (v.y > 120 && !s.scenario.fire) { slow = v.speed; for (const u of men(s, 'blue')) u.at = null; g.go({ type: 'openFire' }); s.units.find(u => u.team === 'blue').lastShot = s.time; } if (s.scenario.phase === 'rush') fast = Math.max(fast, v.speed); return v.y > 260; }, 90); console.log('convoy speed', slow.toFixed(1), 'then', fast.toFixed(1)); assert(slow <= AMBUSH.speed + 0.1 && fast > AMBUSH.speed * 1.4); }
// A prepared ambush mostly meets the objective. Every fight ends, and the result fits the numbers.
{ const ends = { blue: 0, red: 0 }; let won = 0; const fits = g => { const T = ambushScore(g.s); assert.equal(g.s.winner, T.lost < T.fail && T.killed >= T.need ? 'blue' : 'red'); };
  for (let seed = 1; seed <= 6; seed++) { const g = fresh(seed, ['normal', 'easy'][seed % 2]); place(g); spring(g); fits(g); won += g.s.winner === 'blue'; console.log('prepared ambush', g.s.winner, g.s.winReason); }
  assert(won >= 4, `${won} of 6 won`);
  for (let seed = 1; seed <= 3; seed++) { const g = fresh(seed); g.go({ type: 'beginScenario' }); spring(g); assert(g.s.winner, 'it ends'); fits(g); ends[g.s.winner]++; }
  console.log('unprepared squads:', ends); }
// Losing a tenth of your men: defeat at once
{ const g = fresh(5); g.go({ type: 'beginScenario' }); step(g.s, g.ctx); men(g.s, 'blue').slice(0, 2).forEach(u => { u.alive = false; }); g.run(null, 3); assert(!g.s.winner); men(g.s, 'blue')[5].alive = false; g.run(null, 5); assert.match(g.s.winReason, /too many of your men were lost: 0 of 23 enemies killed, 3 of your 22/); }
// Wiped out: defeat
{ const g = fresh(5); g.go({ type: 'beginScenario' }); step(g.s, g.ctx); for (const u of men(g.s, 'blue')) u.alive = false; g.run(null, 5); assert.equal(g.s.winner, 'red'); }
// Setting up, squads are in their new places at once, however they are moved or re-formed; once it starts they walk, in step and without stopping and starting
{ const map = SCENARIOS.ambush.map(), terrain = buildTerrain(map), ctx = { map, terrain }, s = createGame(map, terrain, { seed: 1, scenarioId: 'ambush', aiLevel: 'normal' }), go = c => applyCommand(s, ctx, { team: 'blue', groups: ['1'], ...c }), sq = groupOf(s, '1').unitIds.map(id => s.units.find(u => u.id === id)), still = () => sq.every(u => !u.order && !u.path.length);
  const mid = () => [sq.reduce((a, u) => a + u.x, 0) / 9, sq.reduce((a, u) => a + u.y, 0) / 9], wide = () => Math.max(...sq.map(u => u.y)) - Math.min(...sq.map(u => u.y));
  go({ type: 'squadMove', x: 171, y: 190, facing: Math.PI, formation: 'line', spacing: 4 }); assert(still() && Math.hypot(mid()[0] - 171, mid()[1] - 190) < 4 && sq.every(u => Math.abs(u.facing - Math.PI) < 0.01)); const w = wide();
  go({ type: 'spacing', spacing: 7 }); assert(still() && wide() > w * 1.3, 'stretched at once'); go({ type: 'formation', formation: 'column' }); assert(still() && wide() < w, 'turned to a column at once');
  go({ type: 'squadMove', x: 171, y: 190 }); assert(sq.every(u => Math.cos(u.facing) < -0.5), 'placed beside the road, they face it');
  const at = sq.map(u => [u.x, u.y]); go({ type: 'squadMove', x: 171, y: 60, facing: Math.PI, formation: 'arrow', spacing: 4 }); assert(still() && new Set(sq.map(u => u.x.toFixed(1) + u.y.toFixed(1))).size === 9 && at.some((p, i) => Math.hypot(p[0] - sq[i].x, p[1] - sq[i].y) > 50));
  go({ type: 'beginScenario' }); s.units = s.units.filter(u => u.team === 'blue'); let stops = 0; const was = new Map(); go({ type: 'squadMove', x: 175, y: 130 }); assert(!still());
  for (let i = 0; i < 700; i++) { const p = sq.map(u => [u.x, u.y]); step(s, ctx); s.winner = null; assert(sq.every((u, k) => Math.hypot(u.x - p[k][0], u.y - p[k][1]) < 0.3), 'on foot now'); if (i > 60) sq.forEach((u, k) => { const moving = Math.hypot(u.x - p[k][0], u.y - p[k][1]) > 1e-5; if (was.get(u.id) && !moving && u.order) stops++; was.set(u.id, moving); }); } assert(stops < 5, `${stops} stops`); }
// --- The assault lesson ---
const lesson = (seed, aiLevel = 'normal') => { const map = SCENARIOS.assault.map(), terrain = buildTerrain(map), ctx = { map, terrain }, s = createGame(map, terrain, { seed, scenarioId: 'assault', aiLevel });
  return { s, ctx, go: c => applyCommand(s, ctx, { team: 'blue', ...c }), run: (until, max) => { while (!s.winner && !until?.() && s.time < max) step(s, ctx); } }; };
// Nothing happens before Start. Then fire alone kills nobody on either side, however long it lasts, and nobody runs or bleeds out
{ const g = lesson(1), { s } = g; g.go({ type: 'squadMove', groups: ['1'], x: 100, y: 60 }); g.run(null, 5); assert(s.scenario.step === 0 && s.units.every(u => u.lastShot < 0 && !u.path.length));
  g.go({ type: 'beginScenario' }); g.go({ type: 'focus', groups: ['1A'], mode: 'suppress', x: LESSON.enemy.x, y: LESSON.enemy.y, r: 12 }); g.run(null, 240);
  assert(s.units.some(u => u.team === 'red' && u.lastShot > 0) && s.units.every(u => u.alive && !u.broken), 'four minutes of fire at 90 m'); assert(s.scenario.step === 3 && s.scenario.heads >= LESSON.pinned);
  // a man who is down stays down: no medic countdown
  const u = s.units[0]; Object.assign(u, { alive: false, hp: 0, casualty: { phase: 'down', until: s.time + 1 } }); g.run(null, 245); assert(u.casualty && !s.log.some(l => /bled out/.test(l.msg))); }
// Doing what the lesson says wins it with few losses, with either team as the one that fires; kills only happen up close
for (const [seed, lvl, base, attack] of [[1, 'easy', '1A', '1B'], [2, 'normal', '1A', '1B'], [3, 'hard', '1A', '1B'], [4, 'normal', '1B', '1A']]) {
  const g = lesson(seed, lvl), { s } = g, S = s.scenario, E = LESSON.enemy; g.go({ type: 'beginScenario' }); step(s, g.ctx); assert.equal(S.step, 1);
  g.go({ type: 'focus', groups: [base], mode: 'suppress', x: E.x, y: E.y, r: 12 }); g.run(() => S.step === 3, 60); assert.equal(S.step, 3);
  g.go({ type: 'role', groups: [attack], role: 'assault' }); g.go({ type: 'squadMove', groups: [attack], x: LESSON.flank.x, y: LESSON.flank.y }); let open = 0; g.run(() => { open += /in the open/.test(S.tip); return S.step === 4; }, 220); assert.equal(S.step, 4); assert.equal(open, 0, 'it goes through the trees');
  assert(s.units.every(u => u.alive)); const foes = men(s, 'red'), spot = foes.map(u => [u.x, u.y]), go = () => g.go({ type: 'squadMove', groups: [attack], x: LESSON.through.x, y: LESSON.through.y });
  // smoke, then shift fire first: until then the assault is held back. The fire then stays ahead of the assault team and off the enemy's near side
  const still = () => groupOf(s, attack).unitIds.every(id => !s.units.find(u => u.id === id).path.length); g.run(still, s.time + 15);   // first they shake out on line
  go(); g.run(null, s.time + 1); assert(S.step === 4 && /Use smoke, then Shift fire/.test(S.tip) && still());
  const line = groupOf(s, attack); assert.equal(line.formation, 'line', 'on line in the assault position');
  g.go({ type: 'role', groups: [attack], role: 'smoke' }); assert(!s.smoke?.length, 'only the pinning team'); g.go({ type: 'role', groups: [base], role: 'smoke' }); assert(s.smoke.length > 0); g.run(() => S.step === 5, s.time + 15); assert.equal(S.step, 5);
  assert(smokeBlocks(s, LESSON.flank.x, LESSON.flank.y, E.x, E.y), 'the smoke hides the assault team');
  g.go({ type: 'role', groups: [base], role: 'shift' }); g.run(() => S.step === 6, s.time + 1); assert(S.step === 6 && groupOf(s, base).focus.y < E.y); go(); let gap = 99, frags = s.units.reduce((a, u) => a + (u.team === 'blue' ? u.frags : 0), 0); const both = [0, 0];
  g.run(() => { const team = s.units.filter(u => u.alive && line.unitIds.includes(u.id) && u.path.length); if (team.length) both[team.some(u => u.rest) && team.some(u => !u.rest) ? 1 : 0]++; if (S.shift) gap = Math.min(gap, ...s.units.filter(u => u.alive && groupOf(s, attack).unitIds.includes(u.id)).map(u => Math.hypot(u.x - S.shift.x, u.y - S.shift.y) - S.shift.r)); return S.step === 7; }, 320); assert.equal(S.step, 7); assert(both[1] > 200 && both[1] > both[0], `half rush while half fire ${both}`); frags -= s.units.reduce((a, u) => a + (u.team === 'blue' ? u.frags : 0), 0); assert(gap > 2, `shifted fire ${gap} m from the assault team`);
  assert(foes.every((u, i) => !u.alive && Math.hypot(u.x - spot[i][0], u.y - spot[i][1]) < 0.1), 'both riflemen stay put until they are killed'); assert(!groupOf(s, base).focus, 'cease fire');
  g.go({ type: 'squadMove', groups: [base], x: E.x, y: E.y }); g.run(null, 500); assert.equal(s.winner, 'blue', s.winReason); assert.match(s.winReason, /Report: \d of 9 men fit, \d+% of the ammunition/); assert(s.units.every(u => !u.rest)); assert(men(s, 'blue').filter(u => u.alive).length >= 7);
  console.log('lesson', lvl, base, `grenades ${frags}`, Math.round(s.time) + ' s', s.winReason); }
// Fire pins men who stay still, but a man moving in the open can be killed at any range; not one in the trees or lying pinned
{ const { s } = lesson(7), a = s.units.find(u => u.team === 'red'), u = s.units.find(v => v.team === 'blue'), at = o => { Object.assign(u, { x: 97, y: 60, path: [[120, 60]], conc: 0, sup: 0, ...o }); return canKill(s, a, u); };
  assert(at({}) && !at({ path: [] }) && !at({ conc: 0.6 }) && !at({ sup: 90 }) && at({ path: [], x: 150 }));
  let dead = 0; for (let seed = 1; seed <= 4; seed++) { const g = lesson(seed); g.go({ type: 'beginScenario' }); step(g.s, g.ctx); g.go({ type: 'squadMove', groups: ['1'], x: 140, y: 60 }); g.run(null, 60); dead += g.s.units.filter(v => v.team === 'blue' && !v.alive).length; } console.log('killed crossing the open in a minute, 4 tries:', dead); assert(dead > 0); }
// Pin and Assault: either team can be told either, one team each, and the lesson waits for both orders
{ const g = lesson(6), { s } = g, S = s.scenario, f = k => groupOf(s, k).focus?.mode; g.go({ type: 'role', groups: ['1B'], role: 'pin' }); assert.deepEqual(S.roles, {}, 'not before Start'); g.go({ type: 'beginScenario' });
  g.go({ type: 'role', groups: ['1B'], role: 'pin' }); assert(f('1B') === 'suppress' && S.base === 'B' && S.assault === 'A'); g.run(() => S.step === 3, 60); assert.equal(S.step, 3);
  g.go({ type: 'squadMove', groups: ['1A'], x: LESSON.flank.x, y: LESSON.flank.y }); g.run(null, 200); assert(S.step === 3 && !S.ready, 'in place, but not told to assault');
  g.go({ type: 'role', groups: ['1A'], role: 'assault' }); g.run(() => S.step === 4, 205); assert.equal(S.step, 4);
  g.go({ type: 'role', groups: ['1A'], role: 'pin' }); assert.deepEqual(S.roles, { A: 'pin' }); assert(f('1A') === 'suppress' && !f('1B') && S.base === 'A' && S.step === 3, 'they change places');
  g.go({ type: 'role', groups: ['1A'], role: 'assault' }); assert(!f('1A')); g.run(null, s.time + 1); assert.match(S.tip, /Nobody is pinning/); }
// Formation and pace are the player's: a chosen formation is kept, hurrying is faster, and a hurried assault runs all at once
{ const took = {}; for (const mode of ['normal', 'hurry']) { const g = lesson(8), { s } = g, S = s.scenario, F = LESSON.flank, B = () => groupOf(s, '1B'), men4 = () => B().unitIds.map(id => s.units.find(u => u.id === id)), pick = (role, k) => g.go({ type: 'role', groups: [k], role });
    g.go({ type: 'beginScenario' }); pick('pin', '1A'); g.run(() => S.step === 3, 60); pick('assault', '1B'); g.go({ type: 'pace', groups: ['1B'], mode }); g.go({ type: 'formation', groups: ['1B'], formation: 'column' }); const t = s.time;
    g.go({ type: 'squadMove', groups: ['1B'], x: F.x, y: F.y }); g.run(() => S.step === 4, 260); assert.equal(S.step, 4); took[mode] = s.time - t; assert(B().formation === 'column' && B().mode === mode);
    pick('smoke', '1A'); g.run(() => S.step === 5, s.time + 15); pick('shift', '1A'); g.run(() => S.step === 6, s.time + 1); g.go({ type: 'squadMove', groups: ['1B'], x: LESSON.through.x, y: LESSON.through.y }); let rest = 0, passed = 0, first = null;
    g.run(() => { rest += men4().some(u => u.rest); const a = men4().filter(u => u.alive).sort((m, n) => m.y - n.y)[0]; if (first && a.id !== first) passed++; first = a.id; return S.step === 7; }, s.time + 150);
    assert(S.step === 7 && B().formation === 'column'); assert(mode === 'hurry' ? rest === 0 : rest > 100 && passed >= 2, `${mode}: ${rest} ${passed}`); }
  console.log('way round, seconds:', took); assert(took.hurry < took.normal * 0.7); }
// Shift fire is the player's choice at any time: the team keeps shooting but not at the enemy, goes where the circle is dragged, never near its own men, and Pin brings it back
{ const g = lesson(2), { s } = g, S = s.scenario, E = LESSON.enemy, role = (role, at) => g.go({ type: 'role', groups: ['1A'], role, ...at }), A = groupOf(s, '1A').unitIds;
  const shots = secs => { let n = 0, aimed = 0; const last = new Map(A.map(id => [id, s.units.find(u => u.id === id).lastShot])), end = s.time + secs; g.run(() => { for (const id of A) { const u = s.units.find(v => v.id === id); if (u.lastShot !== last.get(id)) { last.set(id, u.lastShot); n++; aimed += u.targetId != null; } } }, end); return [n, aimed]; };
  g.go({ type: 'beginScenario' }); role('pin'); g.run(() => S.step === 3, 60); const before = shots(10)[0]; role('shift'); let r = shots(10); assert(S.shift && S.step === 3 && r[0] > before * 0.6 && r[1] === 0, `shifted ${r} of ${before}`);
  for (const p of [{ x: 200, y: 20 }, { x: 215, y: 75 }, { x: 150, y: 20 }]) { role('shift', p); r = shots(10); assert(Math.hypot(S.shift.x - p.x, S.shift.y - p.y) < 1 && r[0] > before * 0.6 && r[1] === 0, `dragged to ${p.x},${p.y}: ${r} of ${before}`); }
  const b = s.units.find(u => u.id === groupOf(s, '1B').unitIds[0]); role('shift', { x: 130, y: 100 }); const at = [S.shift.x, S.shift.y]; Object.assign(b, { x: at[0] - 15, y: at[1] }); g.run(null, s.time + 1); assert(Math.hypot(S.shift.x - b.x, S.shift.y - b.y) > 20, 'it moves away from its own men'); role('shift', { x: b.x, y: b.y }); assert(Math.hypot(S.shift.x - b.x, S.shift.y - b.y) > 20);
  role('pin'); assert(!S.shift && Math.hypot(groupOf(s, '1A').focus.x - E.x, groupOf(s, '1A').focus.y - E.y) < 1 && !s.units.find(u => u.id === A[0]).focus.shifted); }
// A team's route can be bent: it walks through the player's point, and the lesson leaves that route alone
{ const g = lesson(5), { s } = g, E = LESSON.enemy; g.go({ type: 'beginScenario' }); g.go({ type: 'focus', groups: ['1A'], mode: 'suppress', x: E.x, y: E.y, r: 12 }); g.run(() => s.scenario.step === 3, 60);
  const via = [[97, 140], [140, 150]]; g.go({ type: 'role', groups: ['1B'], role: 'assault' }); g.go({ type: 'squadMove', groups: ['1B'], x: LESSON.flank.x, y: LESSON.flank.y, via }); assert.deepEqual(groupOf(s, '1B').via, via);
  const lead = s.units.find(u => u.order?.lead && u.fireteam === 'B'); let near = 99; g.run(() => { near = Math.min(near, Math.hypot(lead.x - 140, lead.y - 150)); return s.scenario.step === 4; }, 260); assert.equal(s.scenario.step, 4); assert(near < 2, `passed ${near} m from the point`); }
console.log('scenario tests passed');
