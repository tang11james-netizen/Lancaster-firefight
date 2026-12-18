// Dec 17 (Yusuf): tank armour (weak sides and rear, glancing off the front), anti-tank hit chance by range and
// movement, shell suppression by floor, fixed HMG / sniper posts (down behind the wall while reloading or under
// overwhelming fire), the rifle squad's grenade launcher, and a Chinook on a supply mission.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, T } from '../public/src/sim/terrain.js';
import { createGame, step, applyCommand, AT, ARMOUR, GL, POST, SHELL_SUP, aspectOf, atHitChance, armourStrike, shellExposure, canSee, glReach } from '../public/src/sim/game.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX), terrain = buildTerrain(map), ctx = { map, terrain };
const run = (s, sec) => { for (let i = 0; i < sec * 20; i++) step(s, ctx); };

// 1. Which side of a tank a shot comes from: by the hull, not the turret.
{
  const v = { x: 0, y: 0, facing: 0, turret: Math.PI };
  assert.equal(aspectOf(v, 100, 5), 'front'); assert.equal(aspectOf(v, 0, 100), 'side'); assert.equal(aspectOf(v, -100, -3), 'rear');
}
// 2. Armour: front hits mostly glance off; RPG-7 takes two weak-side hits.
{
  const s = createGame(map, terrain, { seed: 4, army: { rifle: 1, tank: 1 }, redArmy: { rifle: 1 } });
  const tank = s.units.find(u => u.kind === 'tank'), gunner = s.units.find(u => u.team === 'red' && !u.kind), alive = s.units.filter(u => u.alive);
  const trial = (dx, dy, A, n = 300) => { let glance = 0, dead = 0;
    for (let k = 0; k < n; k++) { const v = { ...tank, hp: 100, alive: true, facing: 0, order: null, path: [] }, u = { ...gunner, x: v.x + dx, y: v.y + dy };
      const before = s.log.length; armourStrike(s, ctx, u, A, v, alive);
      if (s.log.slice(before).some(l => /glanced/.test(l.msg))) glance++; if (!v.alive) dead++; }
    s.log.length = 0; return { glance: glance / n, dead: dead / n }; };
  const front = trial(300, 0, AT.rpg7), side = trial(0, 300, AT.rpg7), rear = trial(-300, 0, AT.rpg7), jav = trial(0, -300, AT.javelin);
  console.log('RPG-7: front', front, 'side', side, 'rear', rear, '| Javelin side', jav);
  assert(front.glance > 0.6 && front.glance < 0.8 && front.dead < 0.05, 'the front glances most of the time and almost never kills');
  assert(!side.dead && !rear.dead && side.glance===0 && jav.dead>.65);
  for (const [dx,dy] of [[0,300],[-300,0]]) {
    const v={...tank,hp:100,alive:true,facing:0}, u={...gunner,x:v.x+dx,y:v.y+dy};
    armourStrike(s,ctx,u,AT.rpg7,v,alive); assert(v.alive && v.hp<=50);
    armourStrike(s,ctx,u,AT.rpg7,v,alive); assert(!v.alive);
  }
  // the round that glanced off bursts somewhere else, not on the tank
  const B = s.effects.filter(e => e.kind === 'blast' && e.big && Math.hypot(e.ax - tank.x, e.ay - tank.y) >= ARMOUR.glance[0] - 0.5);
  assert(B.length > 0, 'glancing rounds burst away from the tank');
  // a soft vehicle still goes with one hit
  const truck = { ...tank, kind: 'truck', hp: 100, alive: true }; armourStrike(s, ctx, gunner, AT.rpg7, truck, alive); assert(!truck.alive, 'a truck goes with one hit');
}
// 3. Hit chance: lower further away, lower again when the vehicle is moving.
{
  const still = { path: [], order: null }, moving = { path: [[1, 1]], order: { kind: 'move' } };
  const near = atHitChance(AT.rpg7, 100, still), far = atHitChance(AT.rpg7, 450, still), farMoving = atHitChance(AT.rpg7, 450, moving);
  console.log('RPG-7 hit chance: 100 m', near.toFixed(2), '| 450 m', far.toFixed(2), '| 450 m moving', farMoving.toFixed(2));
  assert(near > far && farMoving < far * .35 && AT.rpg7.max < AT.javelin.max, 'range and movement both lower the chance');
  assert(atHitChance(AT.javelin, 1500, moving) > atHitChance(AT.rpg7, 450, moving), 'the Javelin seeker copes better');
}
// 4. Shells suppress the top floor much more than the floors below, and men outside more still.
{
  const big = map.buildings.findIndex(b => (b.levels || 1) >= 3);
  assert(big >= 0, 'fixture has a building of 3 or more floors');
  const L = map.buildings[big].levels, at = f => shellExposure(ctx, { building: big, floor: f });
  assert.equal(shellExposure(ctx, { building: null }), SHELL_SUP.open);
  assert(at(L - 1) > at(1) && at(1) > at(0), 'top floor > middle > ground');
  assert(SHELL_SUP.open >= SHELL_SUP.top * 0.9 && SHELL_SUP.top > 1.4, 'top floor much more; outside about the same or more');
}
// 5. A fixed heavy machine gun post: shot at normally, down behind the wall while reloading or under overwhelming fire.
{
  const s = createGame(map, terrain, { seed: 6, army: { hmg_team: 1 }, redArmy: { rifle: 1 } }); s.paused = false;
  const g = s.units.find(u => u.team === 'blue' && u.weapon === 'hmg'), e = s.units.find(u => u.team === 'red' && !u.kind);
  const bi = map.buildings.findIndex(b => b.cells && b.cells.length > 20);
  // put him in a building, standing still
  for (let i = 0; i < terrain.type.length; i++) if (terrain.type[i] === T.BUILDING && terrain.building[i] === bi) { const [x, y] = terrain.cellCentre(i % terrain.w, (i / terrain.w) | 0); g.x = x; g.y = y; break; }
  g.building = bi; g.floor = 0; g.order = null; g.path = [];
  s.units.filter(u => u.team === 'red').forEach(u => { u.x = 1e5; u.y = 1e5; });   // nobody shooting
  g.sup = POST.hide + 5; run(s, 0.5);
  assert(g.hiding && g.ducked, 'overwhelming fire: he stops and ducks behind the wall');
  assert(!canSee(terrain, { ...e, x: g.x + 30, y: g.y, building: null, floor: 0, layer: 0 }, g, s), 'nobody can see (or shoot) him while he is down');
  const shots = s.effects.filter(x => x.kind === 'shot' && x.src === g.id).length; assert.equal(shots, 0, 'and he does not fire');
  g.sup = 0; run(s, 0.5); assert(!g.hiding && !g.ducked, 'back up once the fire eases');
  g.mag = 0; g.ammo = 500; run(s, 0.5); assert(g.ducked && g.reloadUntil > s.time, 'reloading: in cover');
  run(s, 10); assert(!g.ducked && g.mag > 0, 'reloaded and back at the window');
  console.log('HMG post: hides under heavy fire, ducks to reload, back after');
}
// 6. The grenade launcher: smoke beyond throwing range, 4 rounds; the HE grenade at men in a building.
{
  const s = createGame(map, terrain, { seed: 7, army: { rifle: 1 }, redArmy: { rifle: 1 } });
  const q = s.squads.find(q => q.team === 'blue' && q.type === 'rifle'), gr = s.units.find(u => u.squad === q.id && u.role === 'Grenadier');
  assert.equal(gr.glHe, GL.he); assert.equal(gr.glSmoke, GL.smoke);
  const men = s.units.filter(u => u.squad === q.id); men.forEach(u => { u.smoke = 0; });
  // a spot 120 m from him that he can reach
  let spot = null; for (let a = 0; a < 6.28 && !spot; a += 0.2) { const x = gr.x + Math.cos(a) * 120, y = gr.y + Math.sin(a) * 120; if (terrain.at(x, y) >= 0 && glReach(terrain, gr, x, y)) spot = [x, y]; }
  assert(spot, 'a reachable spot 120 m away');
  const n0 = (s.smoke || []).length; applyCommand(s, ctx, { team: 'blue', type: 'smoke', groups: [String(q.id)], x: spot[0], y: spot[1], r: 0 });
  assert.equal((s.smoke || []).length, n0 + 1, 'the launcher fires smoke 120 m'); assert.equal(gr.glSmoke, GL.smoke - 1);
  const c = s.smoke[s.smoke.length - 1]; const miss = Math.hypot(c.x - spot[0], c.y - spot[1]);
  assert(miss <= GL.err[0] + GL.err[1] * 120 + 0.01, 'accurate: ' + miss.toFixed(1) + ' m off');
  applyCommand(s, ctx, { team: 'blue', type: 'smoke', groups: [String(q.id)], x: gr.x + 400, y: gr.y, r: 0 });
  assert(/too far/.test(s.log[s.log.length - 1].msg), 'not beyond its range');
  console.log('Grenade launcher: smoke at 120 m landed', miss.toFixed(1), 'm off');
}
// 7. A Chinook on a supply mission (real map): troops from the army base, crates from the warehouse, flown in.
{
  const real = JSON.parse(readFileSync(new URL('../public/data/lancaster.json', import.meta.url))), t = buildTerrain(real), c2 = { map: real, terrain: t };
  const s = createGame(real, t, { muster: true, prep: 0 });
  applyCommand(s, c2, { team: 'blue', type: 'buy', at: 'base', item: 'chinook' }); applyCommand(s, c2, { team: 'blue', type: 'buy', at: 'base', item: 'rifle' });
  for (let i = 0; i < 40; i++) step(s, c2);
  const h = s.units.find(u => u.heli && u.team === 'blue'), q = s.squads.find(q => q.team === 'blue' && q.type === 'rifle');
  applyCommand(s, c2, { team: 'blue', type: 'mission', zone: 0, trucks: [h.id], squads: [q.id] });
  assert(h.convoy, 'the Chinook takes the mission');
  for (let i = 0; i < 20 * 600 && h.convoy; i++) step(s, c2);
  const o = s.invasion.objectives[0], near = (x, y) => Math.hypot(x - o.drop.x, y - o.drop.y) < 200;
  const crates = s.crates.filter(k => near(k.x, k.y)).length, men = s.units.filter(u => u.squad === q.id && u.alive && near(u.x, u.y)).length;
  console.log('Chinook mission:', crates, 'crates and', men, 'men delivered to', o.name, 'by', Math.round(s.time), 's');
  assert(!h.convoy && crates >= 6 && men >= 8, 'crates and troops flown in');
}
console.log('combat tests passed');
