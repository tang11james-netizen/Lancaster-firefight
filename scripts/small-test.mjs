// The small map (Dec 18): cut-down map, four objectives (2 follows 1), bases, zones and the attacking-artillery rule.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, TICK } from '../public/src/sim/game.js';
import { buildTerrain, findPath } from '../public/src/sim/terrain.js';
import { inNoEntry, inNoPlayer, inRally } from '../public/src/sim/invasion.js';
import { inZone } from '../public/src/sim/zones.js';
import { cropSmall } from '../public/src/sim/smallmap.js';
const full = readFileSync(new URL('../public/data/lancaster.json', import.meta.url), 'utf8');
const map = cropSmall(JSON.parse(full)), G = map.grid, B = map.bounds;
assert.equal(Math.round(B.minX - G.x0), 2000); assert.equal(Math.round(G.y0 - B.maxY), 3500);
assert(map.buildings.length > 5000 && map.gardens.every(g => g.b == null || map.buildings[g.b]), 'gardens still point at their houses');
assert(map.walls.length > 200, 'walls and fences kept');
const t = buildTerrain(map), ctx = { map, terrain: t };
const names = new Set();
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
  const s = createGame(map, t, { seed, muster: true, prep: 0, small: true, redArmy: {} });
  const o = s.invasion.objectives.map(o => o.name);
  assert.equal(o.length, 4);
  assert.deepEqual(o.slice(1), [o[0] === 'Lancaster Castle and Priory' ? 'Moorlands Islamic Centre' : 'Masjid Noor', 'Royal Lancaster Infirmary', 'Jamea Al Kauthar'], o.join(' / '));
  names.add(o[0]); names.add(o[1]);
  if(o[1]==='Masjid Noor') {
    // Screenshot landmarks against local easting/northing in metres.
    const at=(e,n)=>inZone(s.invasion.objectives[1],G.x0+e,G.y0-n);
    assert(at(3670,5460),'Dallas Road compound included');
    assert(!at(3530,5530),'the park west of the road stays outside');
    assert(!at(3700,5370),'southern road is outside');
  }
  for (const z of s.invasion.objectives) { assert(z.drop && inZone(z, z.drop.x, z.drop.y), z.name); assert(!inNoEntry(s, ctx, z.x, z.y) && !inNoPlayer(s, ctx, z.x, z.y), z.name); }
}
assert.deepEqual([...names].sort(), ['Central Lancaster High School', 'Lancaster Castle and Priory', 'Masjid Noor', 'Moorlands Islamic Centre']);
const s = createGame(map, t, { seed: 3, muster: true, prep: 0, small: true, redArmy: {} });
const def = s.sides.blue, att = s.sides.red, last = s.invasion.objectives[3];
assert(inZone(last, def.base.x, def.base.y) || Math.hypot(def.base.x - last.x, def.base.y - last.y) < 150, 'army base at Jamea Al Kauthar');
assert(def.warehouse && Math.hypot(def.warehouse.x - def.base.x, def.warehouse.y - def.base.y) > 50);
assert(inNoEntry(s, ctx, att.base.x, att.base.y) && inRally(s, ctx, att.base.x, att.base.y), 'attacker HQ in Skerton, inside the defenders\' no-entry zone');
// the defenders may go into the old blue zone outside the small no-entry zone (east Skerton, Standfast side)
let open = null;
for (let y = B.minY; y < B.maxY && !open; y += 40) for (let x = B.minX; x < B.maxX; x += 40) if (inRally(s, ctx, x, y) && !inNoEntry(s, ctx, x, y) && !inNoPlayer(s, ctx, x, y) && t.carRoad[t.at(x, y)]) { open = [x, y]; break; }
assert(open, 'some of the old blue zone is open to defenders');
// attacking artillery: not at the HQ (inside the no-entry zone), yes at a rally post outside it
const m = s.musters.red, money = m.money;
applyCommand(s, ctx, { team: 'red', type: 'buy', item: 'l118', at: 'base' });
assert.equal(m.money, money, 'no gun bought at the HQ');
assert(s.log.some(l => /no-entry zone/.test(l.msg)));
let post = null;
for (let y = B.minY; y < B.maxY && !post; y += 30) for (let x = B.minX; x < B.maxX; x += 30) if (inRally(s, ctx, x, y) && !inNoEntry(s, ctx, x, y) && !inNoPlayer(s, ctx, x, y) && t.carRoad[t.at(x, y)] && Math.hypot(x - att.base.x, y - att.base.y) > 600) { post = [x, y]; break; }
applyCommand(s, ctx, { team: 'red', type: 'rallyPost', x: post[0], y: post[1] });
const rp = m.posts.find(p => p.zone == null); assert(rp, 'rally post outside the defenders\' no-entry zone');
applyCommand(s, ctx, { team: 'red', type: 'buy', item: 'rifle', at: 'base' });
applyCommand(s, ctx, { team: 'red', type: 'buy', item: 'l118', at: rp.id });
assert(m.money < money - 1, 'gun and rifles bought');
for (let i = 0; i < 40; i++) step(s, ctx, TICK);
// defenders: a route from the army base to the first objective
const o1 = s.invasion.objectives[0], path = findPath(t, def.warehouse.x, def.warehouse.y, o1.drop.x, o1.drop.y, [], { vehicle: true });
assert(path?.length, 'warehouse route to objective 1');
// the AI attacker game starts on the small map too
const ai = createGame(map, t, { seed: 9, muster: true, small: true, ai: true, prep: 30 });
assert.equal(ai.invasion.objectives.length, 4);
for (let i = 0; i < 25 / TICK; i++) step(ai, ctx, TICK);
const guns = ai.units.filter(u => u.team === 'red' && u.alive && (u.wpn === 'l118' || u.wpn === 'm252' || u.kind === 'gun'));
assert(guns.length, 'the computer bought its artillery');
assert(guns.every(u => !inNoEntry(ai, ctx, u.x, u.y)), 'computer artillery outside the defenders\' no-entry zone');
console.log('small map: 4 objectives (', [...names].join(', '), '), bases, zones, artillery rule and AI start OK');
