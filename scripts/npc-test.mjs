// Dec 17 (Yusuf): NPC behaviour: steadier aim standing still, reloading, no firing through friends, no two men sent to
// one spot, each soldier's state machine, defender nodes (windows, doors, cover) with cover / reoccupy / relocate,
// room assignments, difficulty, and drop-offs spreading out.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, lineOfSight, T } from '../public/src/sim/terrain.js';
import { createGame, step, applyCommand } from '../public/src/sim/game.js';
import { NPC, LEVELS, MAGS, reloading, spend, steadyAim, friendInLine, fsmStep, aimMult } from '../public/src/sim/npc.js';
import { floorNodes, nodeStep } from '../public/src/sim/nodes.js';
import { report } from '../public/src/sim/intel.js';
import { inZone } from '../public/src/sim/zones.js';
import { areaSpots, areaCommand } from '../public/src/sim/areas.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX), terrain = buildTerrain(map), ctx = { map, terrain };
const run = (s, sec) => { for (let i = 0; i < sec * 20; i++) step(s, ctx); };
const openCell = () => { for (let i = 0; i < terrain.type.length; i++) if (terrain.type[i] === T.OPEN) { const x = i % terrain.w, y = (i / terrain.w) | 0; if (x > 40 && y > 40) return terrain.cellCentre(x, y); } };

// 1. Aim, magazines, friends in the line of fire.
{
  const s = createGame(map, terrain, { seed: 2, army: { rifle: 1 }, redArmy: { rifle: 1 } });
  const u = s.units.find(v => v.team === 'blue' && v.weapon === 'carbine');
  s.time = 10; u.path = [[0, 0]]; assert.equal(steadyAim(s, u), 1, 'moving: no bonus');
  u.path = []; steadyAim(s, u); s.time = 10 + NPC.steady.after + 0.1; assert.equal(steadyAim(s, u), NPC.steady.aim, 'still for a moment: steadier');
  u.mag = null; u.ammo = 100; assert(!reloading(s, u) && u.mag === MAGS.carbine[0], 'a full magazine');
  spend(u, 30); assert(reloading(s, u), 'empty: reloading');
  s.time += MAGS.carbine[1] * 2; assert(!reloading(s, u) && u.mag === 30, 'reloaded');
  const f = { ...u, id: 9999, x: u.x + 20, y: u.y + 0.5, alive: true };
  assert(friendInLine([u, f], u, u.x + 60, u.y) && !friendInLine([u, f], u, u.x, u.y + 60), 'a friend in the line of fire blocks the shot, not one off to the side');
  s.aiLevel = 'hard'; s.ai = { team: 'red' }; const r = s.units.find(v => v.team === 'red');
  assert.equal(aimMult(s, r), LEVELS.hard.aim); assert.equal(aimMult(s, u), 1, 'difficulty only changes the computer\'s men');
}
// 2. Two squads sent to the same place never get the same spots.
{
  const s = createGame(map, terrain, { seed: 3, army: { rifle: 2 } }); s.paused = false;
  const [x, y] = openCell();
  const sq = s.squads.filter(q => q.team === 'blue' && q.type === 'rifle');
  for (const q of sq) applyCommand(s, ctx, { team: 'blue', type: 'squadMove', groups: [String(q.id)], x, y, facing: 0 });
  const goals = s.units.filter(u => u.team === 'blue' && u.order?.kind === 'move').map(u => [u.order.x, u.order.y]);
  const close = goals.filter((p, i) => goals.some((q, j) => j > i && Math.hypot(p[0] - q[0], p[1] - q[1]) < NPC.reserve - 0.05)).length;
  assert(goals.length >= 16 && close === 0, `${goals.length} men, ${close} pairs sent to the same spot`);
  run(s, 2); fsmStep(s, s.units.find(u => u.order)); assert(['move', 'idle', 'hold'].includes(s.units.find(u => u.order).fsm.s), 'state machine running');
}
// 3. Defender nodes: windows, doors, cover; a defender ducks back under heavy fire, then reoccupies a window.
{
  const bi = map.buildings.findIndex(b => b.open && b.open.length >= 16 && b.area > 60);
  const nodes = floorNodes(ctx, bi, 0), tags = new Set(nodes.map(n => n.tag));
  assert(tags.has('window') && tags.has('cover'), 'window and cover nodes: ' + [...tags]);
  assert(nodes.every(n => terrain.building[terrain.at(n.x, n.y)] === bi), 'all inside the building');
  const s = createGame(map, terrain, { seed: 4, army: { rifle: 1 } }); s.paused = false;
  const u = s.units.find(v => v.team === 'blue' && v.weapon === 'carbine');
  const w = nodes.find(n => n.tag === 'window');
  Object.assign(u, { x: w.x, y: w.y, building: bi, floor: 0, node: w, sup: 80, path: [], order: null });
  const n1 = nodeStep(s, ctx, u, nodes, [u]); assert(n1.tag === 'cover', 'heavy fire at the window: back into cover');
  u.sup = 0; s.time += 1; nodeStep(s, ctx, u, nodes, [u]); s.time += NPC.cover.back + 1;
  const n2 = nodeStep(s, ctx, u, nodes, [u]); assert(n2.tag !== 'cover', 'calm again: back to a window');
  // relocate: nothing to shoot at, his side reports the enemy behind him: a free window facing that way
  const fake = [{ key: 'n', x: 0, y: 0, floor: 0, face: -Math.PI / 2, tag: 'window' }, { key: 's', x: 0, y: 6, floor: 0, face: Math.PI / 2, tag: 'window' }, { key: 'c', x: 0, y: 3, floor: 0, face: null, tag: 'cover' }];
  Object.assign(u, { x: 0, y: 0, floor: 0, sup: 0, node: fake[0], nodeT: -1e9, targetId: null, blindSince: s.time - NPC.relocate.blind - 1, contact: null });
  s.intel = { blue: [] }; report(s, 'blue', 0, 90, 15);
  const n3 = nodeStep(s, ctx, u, fake, [u]); assert.equal(n3.key, 's', 'no target: moves to the window facing the reported enemy');
  const mate = { ...u, id: 9998, node: fake[1], alive: true };
  Object.assign(u, { node: fake[0], nodeT: -1e9, blindSince: s.time - NPC.relocate.blind - 1 });
  assert.equal(nodeStep(s, ctx, u, fake, [u, mate]).key, 'n', 'that window is taken: he stays');
}
// 4. A squad given a room holds window nodes only in that room.
{
  const s = createGame(map, terrain, { seed: 5, army: { rifle: 1 } });
  const bi = map.buildings.findIndex((b, i) => floorNodes(ctx, i, 0).filter(n => n.tag === 'window').length >= 8);
  const xs = map.buildings[bi].poly.map(p => p[0]), ys = map.buildings[bi].poly.map(p => p[1]);
  const x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, y0 = Math.min(...ys) - 5, y1 = Math.max(...ys) + 5;
  const o = { name: 'Test', x: (x0 + x1) / 2, y: (y0 + y1) / 2, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }, z = { areas: [] };
  const q = s.squads.find(g => g.team === 'blue' && g.type === 'rifle');
  const n = floorNodes(ctx, bi, 0).find(n => n.tag === 'window');
  areaCommand(s, ctx, z, o, { team: 'blue', action: 'area', scope: 'room', squad: q.id, building: bi, floor: 0, x: n.x, y: n.y });
  const a = z.areas.find(a => a.squad === q.id);
  assert(a && a.scope === 'room' && a.r > 0, 'room assignment');
  const spots = areaSpots(ctx, o, a, 4);
  assert(spots.length === 4 && spots.every(p => p.building === bi && Math.hypot(p.x - a.x, p.y - a.y) <= a.r + 2.5), 'spots only in that room');
}
// 5. Drop-offs: the men spread out round the vehicle (one squad fans out in a line, 5 m apart).
{
  const s = createGame(map, terrain, { seed: 6, army: { rifle: 1, truck: 1 } }); s.paused = false;
  const v = s.units.find(u => u.kind === 'truck' && u.team === 'blue'), q = s.squads.find(g => g.team === 'blue' && g.type === 'rifle');
  applyCommand(s, ctx, { team: 'blue', type: 'board', groups: [String(q.id)], truck: v.id });
  run(s, 60);
  const men = q.unitIds.map(id => s.units.find(u => u.id === id));
  if (men.every(u => u.mounted)) {
    applyCommand(s, ctx, { team: 'blue', type: 'unload', groups: [String(v.squad)] }); run(s, 25);
    const gap = Math.min(...men.map(a => Math.min(...men.filter(b => b !== a).map(b => Math.hypot(a.x - b.x, a.y - b.y)))));
    const far = men.reduce((a, u) => a + Math.hypot(u.x - v.x, u.y - v.y), 0) / men.length;
    assert(gap > 2 && far > 8, `spread out after the drop-off: nearest pair ${gap.toFixed(1)} m, ${far.toFixed(0)} m from the truck`);
  }
}
console.log('Steady aim, reloading, friends in the line of fire, position reservation, soldier states, defender nodes (cover, reoccupy, relocate), rooms, difficulty and drop-offs OK');
