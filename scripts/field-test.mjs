// Headless regression tests for temporary orders, shared walls, supply and game economy.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain } from '../public/src/sim/terrain.js';
import { CRAM, sharedWalls, structureLimits } from '../public/src/sim/field.js';
import * as G from '../public/src/sim/game.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX);
const house = (x, type = 'house') => ({
  type, levels: 3, poly: [[x, 10], [x+20, 10], [x+20, 30], [x, 30], [x, 10]]
});
map.buildings = [house(0), house(20, 'commercial'), house(42), house(350)];
for (const key of ['hedges','woods','trees','water','rivers','fences','railFences']) map[key] = [];
const terrain = buildTerrain(map), ctx = { map, terrain };
const start = (army = { rifle: 1 }) => {
  const s = G.createGame(map, terrain, { army, seed: 13 });
  s.paused = false;
  for (const u of s.units.filter(u => u.team === 'red')) {
    Object.assign(u, { x: 360, y: 20, building: 3, ammo: 0, frags: 0, grenades: 0 });
  }
  return s;
};
const send = (s, type, fields, squad = 1) => G.applyCommand(s, ctx, { team: 'blue', groups: [String(squad)], type, ...fields });
const ticks = (s, seconds) => { for (let i = 0; i < seconds * 20; i++) G.step(s, ctx); };
const impact = (s, x, y, ammo = 'he') => G.shellImpact(s, ctx, { team: 'red', x, y, wpn: 'l118', ammo });
const infantry = s => s.units.filter(u => u.team === 'blue' && !u.kind);
const place = (u, x, y, floor = 0) => Object.assign(u, { x, y, floor, building: G.buildingAt(terrain, x, y) });
{
  const s = start();
  const a = place({layer:0},-20,-40), b = place({layer:0},20,-40);
  assert(G.canSee(terrain,a,b,s));
  impact(s,0,-40);
  const dust=s.smoke.find(c=>c.dust);
  assert(dust);
  assert.equal(G.smokeDensity(dust,dust.t0-1),0);
  ticks(s,1);
  assert(!G.canSee(terrain,a,b,s), 'dust temporarily obscures sight');
  assert(!G.smokeBlocks(s,-20,-60,20,-60), 'nearby sight line stays clear');
  ticks(s,8);
  assert(G.canSee(terrain,a,b,s));
  assert(!s.smoke.includes(dust));
}
{
  const s = start(), men = infantry(s);
  assert(men.every(u => u.hammer === 1));
  const walls = sharedWalls(ctx, 1);
  assert.deepEqual(walls.map(w => w.to), [0], 'no crossing the alley');
  for (const u of men) place(u, 12, 20, 1);
  const other = place({ layer: 0 }, 25, 20, 1);
  assert(!G.canSee(terrain, men[0], other, s));
  send(s, 'breach', { from: 0, to: 1, floor: 1 });
  ticks(s, 2); assert.equal(s.breaches.length, 0);
  ticks(s, 16); assert.equal(s.breaches.length, 1);
  assert(men.every(u => u.building === 1 && u.floor === 1 && !u.order));
  assert(G.canSee(terrain, place({}, 15, 20, 1), other, s));
  assert(!G.canSee(terrain, place({}, 15, 20), place({}, 25, 20), s));
  send(s, 'breach', { from: 1, to: 0, floor: 1 }); ticks(s, 5);
  assert(men.every(u => u.building === 0 && u.floor === 1));
  assert.equal(s.breaches.length, 1);
  assert.equal(start().breaches.length, 0, 'geometry is shared, openings are per match');
}
for (const type of ['house', 'industrial', 'retail', 'commercial']) {
  map.buildings[0].type = type;
  const s = start(), [top, middle, ground] = infantry(s);
  place(top, 8, 18, 2); place(middle, 8, 18, 1); place(ground, 8, 18);
  const roof = type === 'house' ? 2 : 5, floor = type === 'house' ? 1 : 2;
  assert.deepEqual(structureLimits(map.buildings[0]), { roof, floor });
  impact(s, 8, 18, 'smoke'); assert(!s.damage[0]);
  for (let n = 1; n <= roof; n++) {
    impact(s, 8, 18);
    assert.equal(s.damage[0].holes.length, n === roof ? 1 : 0);
    assert.equal(top.hp, 100);
  }
  impact(s, 16, 18); assert.equal(top.hp, 100, 'missed the opening');
  for (let i = 0; i < floor; i++) impact(s, 8, 18);
  assert(!top.alive && middle.hp === 100 && ground.hp === 100);
  for (let i = 0; i < floor; i++) impact(s, 8, 18);
  assert(!middle.alive && ground.hp === 100);
  impact(s, 8, 18); assert(!ground.alive);
}
{
  const s = start({ rifle: 2 }), group = infantry(s).filter(u => u.squad === 1);
  for (const u of infantry(s)) place(u, u.squad === 1 ? -10 : -250, 20);
  place(group[8], -12, 20);
  send(s, 'squadMove', { x: -140, y: 20 });
  impact(s, 40.5, 20, 'smoke'); assert(!group[0].shelter);
  impact(s, 40, 20, 'smoke');
  assert(group.every(u => u.shelter && u.order.mode === 'hurry' && u.order.building === 0));
  assert(infantry(s).filter(u => u.squad === 2).every(u => !u.shelter));
  ticks(s, 30);
  assert(group.every(u => u.building === 0));
  impact(s, 10, 20, 'smoke'); ticks(s, 59);
  assert(group.every(u => u.shelter && u.building === 0));
  ticks(s, 2); assert(group.every(u => !u.shelter && u.order?.x < -120));
  ticks(s, 155); assert(group.every(u => !u.order && u.x < -120));
}
{
  const s = start({ rifle: 1, truck: 1 }), men = infantry(s), truck = s.units.find(u => u.kind === 'truck');
  for (const u of men) { place(u, -100, -90); u.ammo = u.smoke = u.frags = 0; }
  place(truck, 55.0, -90); truck.facing = 0;
  truck.loads = [{ ammo: 'infantry', n: 512 }];
  place(men[0], -49, -90);
  const enemy = s.units.find(u => u.team === 'red');
  place(enemy, 60, -90); enemy.ammo = 0;
  send(s, 'dropCrate', {}, truck.squad);
  assert.equal(men[0].ammo,0,'field crates require collection');
  const box=s.crates.find(k=>k.ammo==='infantry');
  place(men[0],box.x,box.y); place(enemy,box.x,box.y);
  ticks(s,1);
  assert.equal(men[0].ammo, men[0].maxAmmo);
  assert.equal(men[1].ammo, 0);
  assert.equal(enemy.ammo, enemy.maxAmmo, 'captured infantry supplies');
  place(enemy, 360, 20);
  place(men[0], -100, -90);
  send(s, 'runner'); send(s, 'runner');
  assert.equal(men.filter(u => u.runner).length, 1);
  const runner = men.find(u => u.runner);
  for (let n = 0; n < 3000 && !runner.runner?.carry; n++) G.step(s, ctx);
  assert(runner.runner?.carry && men[1].ammo === 0, 'wait for the runner to return');
  ticks(s, 150);
  assert(men.every(u => !u.runner && u.ammo === u.maxAmmo && u.frags === 2 && u.smoke === u.maxSmoke));
}
console.log('Shared walls, roofs, cover, capture and runner OK');
{
  const s = start({ l118: 1, rifle: 1 });
  const gun = s.units.find(u => u.wpn === 'l118');
  ticks(s, 36); assert.equal(gun.deploy, 'ready');
  gun.smokeShells = 4;
  const mission = ammo => send(s, 'fireMission', { ammo, x: gun.x + 420, y: gun.y, r: 15, rounds: 3 }, gun.squad);
  const before = G.fundsLeft(s, 'blue');
  mission('he'); send(s, 'ceaseFire', {}, gun.squad); ticks(s, 2); assert.equal(s.shellSpend.blue, 0);
  mission('he'); ticks(s, 40); assert.equal(s.shellSpend.blue, 3000);
  mission('smoke'); ticks(s, 45); assert.equal(s.shellSpend.blue, 7500);
  assert.equal(G.fundsLeft(s, 'blue'), before - 7500);
  s.shellSpend.blue = before - 999;
  mission('he'); ticks(s, 20);
  assert(!gun.mission && G.fundsLeft(s, 'blue') === 999);
  s.crates = [{ id: 777, x: gun.x + 5, y: gun.y, n: 2, ammo: 'he', cal: 'l118', team: 'red' }];
  gun.shells = 0;
  ticks(s, 35); assert.equal(gun.shells, 2, 'crew collects captured shells');
}
{
  const s = start({ cram: 1, truck: 1 });
  const unit = s.units.find(u => u.wpn === 'cram'), truck = s.units.find(u => u.kind === 'truck');
  assert.equal(G.fundsLeft(s, 'blue'), 61000000);
  assert.equal(G.fundsLeft(s, 'red'), 100000000);
  assert.equal(truck.loads[0].ammo, 'cram');
  ticks(s, 32); assert.equal(unit.deploy, 'ready');
  send(s, 'fireMission', { x: unit.x + 220, y: unit.y, rounds: 3 }, unit.squad);
  assert(!unit.mission);
  const incoming = (d, team = 'red') => {
    s.incoming.push({ x: unit.x + d, y: unit.y, t: s.time, team, ammo: 'smoke', wpn: 'l118' });
    G.step(s, ctx);
  };
  incoming(CRAM.radius + 10); incoming(90, 'blue');
  assert.equal(unit.shells, CRAM.capacity);
  for (let n = 0; n < CRAM.capacity; n++) incoming(85);
  assert(unit.stopped > 0 && unit.stopped < CRAM.capacity, 'both interceptions and misses');
  assert.equal(unit.shells, 0);
  const clouds = () => s.smoke.filter(c=>!c.haze).length, before=clouds();
  incoming(85); assert.equal(clouds(), before + 1);
  assert(s.smoke.some(c=>c.haze),"clustered rounds build haze");
  s.crates.push({ id: 450, x: unit.x + 4, y: unit.y, team: 'red', n: 4, ammo: 'cram', cal: 'cram' });
  ticks(s, 40); assert.equal(unit.shells, 4, 'dedicated resupply');
  s.aircraft.push({ x: unit.x, y: unit.y, team: 'red', vx: 1, vy: 0 });
  s.rng = 0; ticks(s, 1); assert.equal(unit.shells, 3); assert.equal(s.aircraft.length, 0);
  s.aircraft.push({ x: unit.x, y: unit.y, team: 'red', vx: 1, vy: 0 });
  s.rng = 1; ticks(s, 1); assert.equal(unit.shells, 2); assert.equal(s.aircraft.length, 1);
  send(s, 'squadMove', { x: unit.x + 60, y: unit.y }, unit.squad);
  assert.equal(unit.towTruck, truck.id);
  ticks(s, 180);
  assert(!unit.towTruck && !truck.towGun && unit.deploy === 'ready', 'truck released after move');
}
{
  const s = start({ rifle: 1 });
  const u = infantry(s)[0], enemy = s.units.find(v => v.team === 'red');
  place(u, 15, 20); place(enemy, 21, 20);
  u.targetId = enemy.id; u.cooldown = 0; u.facing = 0;
  s.tick = u.id % 5;
  G.step(s, ctx);
  assert(!u.targetId && u.ammo === u.maxAmmo, 'clear an old target behind a closed wall');
  enemy.mounted = true; u.targetId = enemy.id;
  G.step(s, ctx); assert(!u.targetId && u.ammo === u.maxAmmo);
}
console.log('Budget, fire missions, C-RAM, towing and stale targets OK');
{
  // Check the live reinforcement purse, including a charge below £10,000 on the guest.
  const { Encoder, applyDelta } = await import('../public/src/net/sync.js');
  const s = G.createGame(map, terrain, { muster: true, prep: 0, invasion: false });
  send(s, 'buy', { at: 'base', item: 'l118' });
  const gun = s.units.find(u => u.wpn === 'l118');
  assert.equal(G.fundsLeft(s, 'blue'), 68500000);
  s.paused = false; ticks(s, 40); gun.smokeShells = 3;
  s.musters.blue.money = 1.5015;
  const enc = new Encoder(), guest = enc.full(s);
  send(s, 'fireMission', { ammo: 'smoke', x: gun.x + 410, y: gun.y, rounds: 3 }, gun.squad);
  for (let i = 0; i < 800 && !s.shellSpend.blue; i++) G.step(s, ctx);
  assert.equal(G.fundsLeft(s, 'blue'), 1500000);
  applyDelta(guest, enc.delta(s));
  assert.equal(G.fundsLeft(guest, 'blue'), 1500000);
  send(s, 'buy', { at: 'base', item: 'medic' });
  assert.equal(G.fundsLeft(s, 'blue'), 0);
  ticks(s, 20); assert.equal(s.shellSpend.blue, 1500);
}
for (const seed of [0, 1]) {
  const s = start({ cram: 1 });
  const unit = s.units.find(u => u.wpn === 'cram');
  place(unit, -60, -120);
  ticks(s, 30);
  const enemy = s.units.find(u => u.team === 'red');
  place(enemy, 60, -120);
  Object.assign(enemy, { at: { kind: 'javelin', n: 1 }, atCd: 0, facing: Math.PI });
  for (const u of s.units) u.ammo = u.frags = 0;
  s.tick = (enemy.id + 4) % 5; s.rng = seed;
  G.step(s, ctx);
  assert.equal(enemy.at.n, 0);
  assert.equal(unit.shells, CRAM.capacity - 1, 'incoming missile used a charge');
  const result = s.effects.find(e => e.kind === 'intercept');
  assert.equal(result.success, seed === 0);
  assert.equal(unit.hp, result.success ? 100 : 0);
}
console.log('Live budget, multiplayer charge precision and missile event OK');
