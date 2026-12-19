// Dec 16 (Yusuf): preparation time, own wire / sandbags, indirect fire shelters, building straight from supplies in the
// objective, squad defence areas and fixed HMG / sniper positions.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, findPath, syncBarriers } from '../public/src/sim/terrain.js';
import { INVASION, inPrep } from '../public/src/sim/invasion.js';
import { supported } from '../public/src/sim/fortifications.js';
import { objectiveNeeds } from '../public/src/sim/operations.js';
import { SHELTER, takeCover } from '../public/src/sim/field.js';
import * as G from '../public/src/sim/game.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX);
map.buildings = [{ type: 'house', levels: 3, poly: [[0, 12], [28, 12], [28, 32], [0, 32], [0, 12]] }];
for (const key of ['hedges', 'woods', 'trees', 'water', 'rivers', 'fences', 'railFences']) map[key] = [];
const terrain = buildTerrain(map), ctx = { map, terrain };
const box = x => [[x - 65, -65], [x + 65, -65], [x + 65, 65], [x - 65, 65]];
const start = (prep = 0) => {
  const s = G.createGame(map, terrain, { muster: true, prep, redArmy: { rifle: 1 } });
  s.paused = false; s.invasion.noEntry = [];
  for (let i = 0; i < 2; i++) { const x = i * 150; Object.assign(s.invasion.objectives[i], { x, y: 0, poly: box(x), holes: [], drop: { x, y: 0 } }); }
  for (const u of s.units) Object.assign(u, { x: 375, y: -300, ammo: 0, frags: 0, grenades: 0, building: null });
  Object.assign(s.sides.blue.base, { x: -135, y: 0 });
  Object.assign(s.sides.blue.warehouse, { x: -80, y: -90 });
  return s;
};
const run = (s, sec) => { for (let i = 0; i < 20 * sec; i++) G.step(s, ctx); };
const send = (s, type, fields = {}) => G.applyCommand(s, ctx, { team: 'blue', type, zone: 0, ...fields });
const buy = (s, item) => { const n = s.units.length; send(s, 'buy', { at: 'base', item }); return s.units.slice(n); };
const sq = units => String(units[0].squad);

// Prices and supplies.
assert.equal(G.ENG.supplies.crate,500);
assert.equal(G.CATALOGUE.find(c => c.id === 'truck').cost, 1, 'logistics truck £1M');
assert.equal(G.supplyFor('sandbags'),G.supplyFor('wire'));
assert(INVASION.income === 0.05 && INVASION.prep === 360);

// Preparation time: attackers can't move, defenders can; the clock starts after it.
{
  const s = start(INVASION.prep), red = s.units.filter(u => u.team === 'red'), blue = buy(s, 'rifle');
  assert(inPrep(s) && s.invasion.limit === INVASION.prep + INVASION.minutes * 60);
  for (const u of red) Object.assign(u, { x: 200, y: -200 });
  const r0 = red.map(u => [u.x, u.y]), b0 = blue.map(u => [u.x, u.y]);
  G.applyCommand(s, ctx, { team: 'red', type: 'squadMove', groups: [String(red[0].squad)], x: 260, y: -200 });
  send(s, 'squadMove', { groups: [sq(blue)], x: -60, y: -40 });
  run(s, 20);
  assert(red.every((u, i) => u.x === r0[i][0] && u.y === r0[i][1]), 'attackers frozen during preparation');
  assert(blue.some((u, i) => Math.hypot(u.x - b0[i][0], u.y - b0[i][1]) > 5), 'defenders move during preparation');
  s.time = INVASION.prep - 0.01; run(s, 10);
  assert(!inPrep(s) && s.log.some(l => /Preparation time is over/.test(l.msg)));
  assert(red.some((u, i) => Math.hypot(u.x - r0[i][0], u.y - r0[i][1]) > 3), 'attackers move once it ends');
  console.log('preparation time: attackers held for %d s, then moved', INVASION.prep);
}

// Completed wire stops both sides. Sandbags slow everyone.
{
  const s = start();
  s.wire = [{ id: 1, team: 'blue', a: [-40, -50], b: [-40, 0] }];
  syncBarriers(terrain, s);
  const own = findPath(terrain, -55, -25, -25, -25, [], { team: 'blue' }), foe = findPath(terrain, -55, -25, -25, -25, [], { team: 'red' });
  assert(own && foe);
  const crosses = p => { let prev = -55; for (const [x, y] of p) { if ((prev < -40) !== (x < -40) && y > -50 && y < 0) return true; prev = x; } return false; };
  assert(!crosses(own) && !crosses(foe), 'both teams route around wire');
  const men = buy(s, 'rifle'); for (const u of men) Object.assign(u, { x: -55, y: -25, building: null, order: null, path: [] });
  send(s, 'squadMove', { groups: [sq(men)], x: -25, y: -25 });
  let caught = 0; for (let i = 0; i < 20 * 90; i++) { G.step(s, ctx); for (const u of men) if (Math.abs(u.x + 40) < 1 && u.y > -50 && u.y < 0) caught++; }
  assert.equal(caught, 0, 'never stepped onto own wire');
  assert(men.filter(u => u.x > -40).length >= 7, 'got round it: ' + men.map(u => Math.round(u.x)).join(','));
  s.sandbags = [{ a: [-10, -60], b: [-10, -45] }]; syncBarriers(terrain, s);
  assert(G.inBags(s, -10, -50) && !G.inBags(s, -5, -50));
  console.log('both teams route around wire; sandbags slow (x%s)', G.ENG.sandbags.slow);
}

// Shelter: planned, built straight from supplies inside the objective (no trips to the crate), men run into it.
{
  const s = start(), eng = buy(s, 'engineer'), z = s.plans[0];
  for (const u of eng) Object.assign(u, { x: -50, y: -45, building: null });
  send(s, 'plan', { action: 'build', what: 'shelter', line: [[-30, -40]] });
  send(s, 'plan', { action: 'build', what: 'shelter', line: [[-28, -40]] });   // too close to the first
  send(s, 'plan', { action: 'build', what: 'sandbags', line: [[-50, -10], [-20, -10]] });
  assert.deepEqual(z.jobs.map(j => j.what), ['shelter', 'sandbags']);
  const crate = { id: s.nextId++, team: 'blue', x: 40, y: 40, ...G.makeLoad('supplies') };   // far side of the objective
  s.crates.push(crate,{...crate,id:s.nextId++});
  let nearCrate = 0; for (let i = 0; i < 20 * 240; i++) { G.step(s, ctx); for (const u of eng) if (u.alive && Math.hypot(u.x - crate.x, u.y - crate.y) < 15) nearCrate++; }
  assert.equal(s.shelters.length, 1, JSON.stringify(s.log.slice(-5)));
  assert.equal(nearCrate, 0, 'nobody walked to the crate');
  assert(s.sandbags.length >= 4, 'sandbag wall built');
  const left=s.crates.filter(c=>c.ammo==='supplies' && c.x===40).reduce((n,c)=>n+c.n,0);
  assert.equal(left,1000-SHELTER.cost-30*10);
  // shellfire: a rifle squad nearby runs to the shelter; inside only a direct hit hurts
  const men = buy(s, 'rifle'); for (const [i, u] of men.entries()) Object.assign(u, { x: -45 + i, y: 10, building: null, order: null, path: [] });
  G.shellImpact(s, ctx, { id: 991, x: -45, y: 50, team: 'red', by: 'test', wpn: 'm252' });
  run(s, 40);
  const h = s.shelters[0], inside = men.filter(u => Math.hypot(u.x - h.x, u.y - h.y) <= SHELTER.r);
  assert(inside.length === 9 && G.inShelter(s, inside[0]), 'squad took shelter: ' + inside.length + ' ' + JSON.stringify(men.map(u => [Math.round(u.x), Math.round(u.y), u.shelter, u.order && u.order.kind, u.building])) + JSON.stringify(h));
  const hp = inside.map(u => u.hp);
  G.shellImpact(s, ctx, { id: 992, x: h.x + 9, y: h.y, team: 'red', by: 'test', wpn: 'm252' });
  assert.deepEqual(inside.map(u => u.hp), hp, 'a near miss does nothing to men in the shelter');
  console.log('shelter: built from the crate where the engineers stood; %d men sheltered and unhurt by a 9 m near miss', inside.length);
}

// Squad defence areas and fixed positions.
{
  const s = start(), z = s.plans[0], a = buy(s, 'rifle'), b = buy(s, 'rifle'), g = buy(s, 'rifle');
  for (const u of [...a, ...b, ...g]) Object.assign(u, { x: -40, y: -30, building: null, order: null, path: [] });
  send(s, 'plan', { action: 'area', squad: a[0].squad, scope: 'floor', building: 0, floor: 1 });
  send(s, 'plan', { action: 'area', squad: b[0].squad, scope: 'building', building: 0 });
  send(s, 'plan', { action: 'area', squad: g[0].squad, scope: 'objective' });
  send(s, 'plan', { action: 'area', squad: a[0].squad, scope: 'floor', building: 0, floor: 9 });   // no such floor: ignored
  G.applyCommand(s, ctx, { team: 'red', type: 'plan', zone: 0, action: 'area', squad: a[0].squad, scope: 'objective' });
  assert.equal(z.areas.length, 3);
  run(s, 90);
  assert(a.every(u => u.building === 0 && u.floor === 1), 'whole squad on floor 1: ' + a.map(u => u.floor).join(','));
  const spread = list => Math.min(...list.flatMap((u, i) => list.slice(i + 1).filter(v => v.floor === u.floor).map(v => Math.hypot(u.x - v.x, u.y - v.y))));
  assert(spread(a) >= 3, 'spread along the walls');
  assert.deepEqual([...new Set(b.map(u => u.floor))].sort(), [0, 1, 2], 'floors shared out');
  assert(g.filter(u=>u.building==null).length>=5,'leave the occupied building to the other squads');
  assert(spread(g)>=3 && new Set(g.map(u=>(u.x>0)+':'+(u.y>0))).size===4,'whole objective covers all four approaches');
  // a direct order ends the area
  send(s, 'squadMove', { groups: [sq(a)], x: -40, y: -40 });
  assert.equal(z.areas.length, 2); assert(a.every(u => !u.area));
  // fixed HMG and sniper positions arm whoever holds them, and they stay put under shellfire
  const f = buy(s, 'rifle'); for (const u of f) Object.assign(u, { x: -45, y: -45, building: null, order: null, path: [] });
  send(s, 'plan', { action: 'post', slot: 'hmg', x: -30, y: -50, floor: 0, face: 0 });
  send(s, 'plan', { action: 'post', slot: 'sniper', x: -26, y: -50, floor: 0 });
  run(s, 40);
  const hmg = s.units.find(u => u.id === z.posts[0].unit), sn = s.units.find(u => u.id === z.posts[1].unit);
  assert(hmg && hmg.weapon === 'hmg' && sn && sn.weapon === 'sniper', JSON.stringify(z.posts));
  const at = [hmg.x, hmg.y];
  G.shellImpact(s, ctx, { id: 993, x: -30, y: -20, team: 'red', by: 'test', wpn: 'm252' });
  run(s, 5);
  assert(!hmg.shelter && Math.hypot(hmg.x - at[0], hmg.y - at[1]) < 0.1, 'the HMG holds its position');
  JSON.parse(JSON.stringify(s));
  console.log('squad areas: floor, building (floors %s) and objective; HMG and sniper positions hold', [...new Set(b.map(u => u.floor))].join('/'));
}

// A retreat releases fixed posts, takes stairs and survives an interruption by shelling.
{
  const s=start(), men=buy(s,'rifle'), z=s.plans[0];
  for (const [i,u] of men.entries())
    Object.assign(u,{x:4+i*2,y:18,floor:2,building:0,order:null,path:[],atBase:false});
  send(s,'plan',{action:'post',slot:'guard',x:8,y:18,floor:2});
  run(s,3);
  assert(z.posts[0].unit);
  send(s,'plan',{action:'retreat',x:-95,y:-20});
  assert(!z.posts[0].unit && z.withdrawal.units.length===9);
  run(s,1);
  assert(men.every(u=>u.building===0),'no teleporting off the upper floor');
  G.shellImpact(s,ctx,{id:4001,x:8,y:18,team:'red',wpn:'m252',ammo:'smoke'});
  assert(men.every(u=>u.shelter?.resume?.withdrawal));
  run(s,450);
  assert(men.every(u=>u.floor===0 && u.x<-70 && !u.order),'rallied after sheltering');
  assert(!z.posts[0].unit,'post stays unfilled until new arrivals');
}

// Supply missions: several trucks fill up with what the objective needs, follow one route, park apart, unload.
{
  const s = start(); s.crates = [];
  send(s, 'plan', { action: 'build', what: 'wire', line: [[-50, 30], [50, 30]] });
  send(s, 'plan', { action: 'build', what: 'shelter', line: [[20, -30]] });
  const trucks = [buy(s, 'truck')[0], buy(s, 'truck')[0]], men = buy(s, 'rifle');
  for (const u of men) Object.assign(u, { x: 10, y: 10 });
  for (const v of trucks) assert(v.kind === 'truck' && s.units.filter(u => u.ride === v.id || (u.mounted && u.vehicle === v.id)).length <= 1);
  send(s, 'mission', { trucks: trucks.map(v => v.id) });
  const m = s.missions[0];
  assert(m && m.points.length >= 1 && m.line.length > 2, 'route made at once');
  const loads = trucks.flatMap(v => v.convoy.loads.map(l => l.ammo));
  assert(loads.filter(l=>l==='supplies').length>=3 && loads.includes('infantry'), loads.join());
  // drag a point somewhere no truck can drive: route unchanged; to a good spot: changed
  const before = JSON.stringify(m.line);
  send(s, 'missionRoute', { mission: m.id, index: 0, x: 1e6, y: 1e6 });
  assert.equal(JSON.stringify(m.line), before);
  const p = m.points[0];
  send(s, 'missionRoute', { mission: m.id, index: 0, x: p[0] + 12, y: p[1] + 12 });
  assert(m.line.length > 2);
  run(s, 400);
  assert(!s.missions.length && trucks.every(v => !v.convoy && !v.loads.length), JSON.stringify(s.log.slice(-6)));
  const o = s.invasion.objectives[0], here = s.crates.filter(k => Math.abs(k.x - o.x) < 70 && Math.abs(k.y) < 70);
  assert.equal(here.filter(k=>k.ammo!=='infantry').length,loads.filter(a=>a!=='infantry').length);
  assert.equal(here.filter(k=>k.ammo==='infantry').reduce((sum,k)=>sum+k.n,0),
    loads.filter(a=>a==='infantry').length*G.makeLoad('infantry').n,'all infantry packs delivered');
  assert(Math.hypot(trucks[0].x - trucks[1].x, trucks[0].y - trucks[1].y) > 8, 'trucks parked apart');
  JSON.parse(JSON.stringify(s));
  console.log('supply mission: %d trucks, %d crates (%s), route with %d points', trucks.length, loads.length, [...new Set(loads)].join('/'), m.points.length);
}

// Round 3: supply missions carry troops from the army base and can be sent elsewhere; HMG and sniper teams.
{
  const s = start(); s.crates = [];
  const v = buy(s, 'truck')[0], men = buy(s, 'rifle'), q = s.squads.find(g => g.id === men[0].squad);
  for (const u of men) Object.assign(u, { x: s.sides.blue.base.x + 5, y: s.sides.blue.base.y + 5, building: null, atBase: true });
  send(s, 'mission', { trucks: [v.id], squads: [q.id] });
  const m = s.missions[0];
  assert(v.convoy.phase === 'toBase' && v.convoy.squads[0] === q.id, 'goes for the troops first');
  assert(v.convoy.loads.length === 1, 'nine riders leave room for one crate: ' + v.convoy.loads.length);
  send(s, 'missionDest', { mission: m.id, zone: 1 });
  assert(m.zone === 1 && s.invasion.objectives[1].poly && m.line.length > 2, 'new destination');
  run(s, 500);
  const o = s.invasion.objectives[1];
  assert(!s.missions.length && !v.convoy, JSON.stringify(s.log.slice(-6)));
  assert(men.every(u => !u.ride && Math.abs(u.x - o.x) < 70), 'troops got out at the new objective');
  assert(s.crates.some(k => Math.abs(k.x - o.x) < 70), 'crate set down there');
  const h = buy(s, 'hmg_team'), sn = buy(s, 'sniper_team');
  assert(h.length === 2 && h.some(u => u.weapon === 'hmg') && h.every(u => u.fixed), 'HMG team: gunner and assistant');
  assert(sn.length === 2 && sn.some(u => u.weapon === 'sniper') && sn.some(u => u.spotter) && G.viewRange(sn.find(u => u.spotter)) > G.VIEW_RANGE, 'sniper and spotter');
  console.log('supply mission with a squad aboard, redirected to Objective 2; HMG and sniper teams');
}
console.log('Preparation, wire, sandbags, shelters, direct building and squad areas, supply missions, troops, HMG and sniper teams OK');

// One pack is one full resupply. Four, two and three soldiers share a delivery.
{
  const s=start(), men=buy(s,'rifle');
  men.forEach((u,i)=>Object.assign(u,{x:5+2*i,y:i<6?20:-10,building:i<6?0:null,
    floor:i<4?0:i<6?1:0,order:null,path:[],atBase:false}));
  const a=men[0], b=men[4], c=men[6];
  for (const u of [a,b,c]) Object.assign(u,{ammo:0,mag:0,frags:0,smoke:0});
  const truck=buy(s,'truck')[0];
  Object.assign(truck,{x:0,y:-20,loads:[G.makeLoad('infantry')]});
  G.dropCrate(s,truck,0,terrain,s.invasion.objectives[0]);
  const stores=()=>s.crates.filter(k=>k.cache===0);
  run(s,10);
  assert(!stores().length && !a.ammo && !b.ammo && !c.ammo);
  run(s,4);
  assert.deepEqual(stores().map(k=>k.n),[228,113,171]);
  assert(stores().filter(k=>k.building===0).every(k=>Math.hypot(k.x-14,k.y-22)<3));
  assert(a.collect && b.collect && c.collect && !a.ammo);
  b.floor=2;
  run(s,6);
  assert(!b.ammo && !b.collect,'floor change cancels collection, no stock lost');
  assert(a.ammo===a.maxAmmo && a.frags===2 && a.smoke===a.maxSmoke && c.ammo===c.maxAmmo);
  assert(a.reloadUntil>s.time && !a.mag,'still has to load the weapon');
  assert.deepEqual(stores().map(k=>k.n),[227,113,170]);
  run(s,10);
  assert(a.mag>0 && !a.reloadUntil && b.ammo===0);
  b.floor=1;
  run(s,10);
  assert(b.ammo===b.maxAmmo && stores()[1].n===112);
  console.log('Timed issue, floor isolation, finite proportional supplies and magazine reload OK');
}

// Both craft in the same mission, with a controlled crossing away from
// the direct road to the warehouse. Check actual positions in both directions.
{
  const s=start(), z=s.plans[0], v=buy(s,'truck')[0], h=buy(s,'chinook')[0];
  const gate={action:'access',key:'gate',x:-65,y:40};
  send(s,'plan',{...gate,team:'red'});
  assert(!z.gate);
  send(s,'plan',gate);
  assert(z.gate,JSON.stringify(s.log.slice(-3)));
  send(s,'plan',{action:'access',key:'lz',x:35,y:-30});
  assert(z.lz);
  send(s,'mission',{trucks:[v.id,h.id]});
  const crossed=[];
  function track(seconds) {
    let inside=Math.abs(v.x)<65 && Math.abs(v.y)<65;
    for(let i=0;i<seconds*20;i++) {
      G.step(s,ctx);
      const next=Math.abs(v.x)<65 && Math.abs(v.y)<65;
      if(next!==inside) crossed.push(Math.hypot(v.x-z.gate.x,v.y-z.gate.y));
      inside=next;
    }
  }
  track(250);
  assert(!v.convoy && !h.convoy && !v.loads.length && !h.loads.length,JSON.stringify(s.log.slice(-5)));
  assert(Math.hypot(h.x-z.lz.x,h.y-z.lz.y)<2 && !h.alt,'Chinook used its own landing area');
  assert(crossed.length===1 && crossed[0]<13,'entrance '+crossed);
  send(s,'goTo',{dest:'warehouse',trucks:[v.id]});
  track(150);
  assert(crossed.length===2 && crossed[1]<13,'exit '+crossed);
  send(s,'plan',{...gate,reset:true});
  assert(!z.gate && z.lz);
  console.log('Mixed delivery, custom landing area and truck entrance and exit OK');
}

// Computer defence has to buy and route a real supply vehicle.
{
  const s=start(), men=buy(s,'rifle');
  s.defenderAI={team:'blue',next:0,buyAt:1e5,round:0};
  for (const [i,u] of men.entries()) Object.assign(u,{x:4+i*2,y:20,building:0,atBase:false,path:[],order:null});
  men[0].ammo=0;
  const trucks=()=>s.units.filter(v=>v.team==='blue' && v.kind==='truck');
  run(s,3);
  assert.equal(trucks().length,1);
  assert.equal(s.missions.length,1);
  run(s,20);
  assert.equal(trucks().length,1);
  assert.equal(s.missions.length,1);
  run(s,200);
  assert(!s.missions.length && men[0].ammo>0,'defending AI received ammunition');
  s.crates=[]; men[0].ammo=0;
  run(s,16);
  assert.equal(trucks().length,1);
  assert.equal(s.missions.length,1,'uses the idle vehicle again');
  console.log('Computer defender resupply and truck reuse OK');
}

// Host-side limits apply across the convoy, including cargo already aboard.
{
  const s=start(), [v]=buy(s,'truck'), [h]=buy(s,'chinook');
  s.crates=[];
  v.loads=Array.from({length:3},()=>G.makeLoad('supplies'));
  send(s,'mission',{trucks:[v.id],quantity:0});
  assert(!v.convoy,'no empty missions');
  send(s,'mission',{trucks:[v.id,h.id],quantity:1});
  assert(v.convoy.onboard===1 && !v.convoy.loads.length && !h.convoy);
  send(s,'dropCrate',{groups:[sq([v])]});
  assert.equal(v.loads.length,3,'reserved cargo stays aboard on a mission');
  run(s,240);
  assert(!v.convoy && v.loads.length===2 && s.crates.length===1,'spare crates stay aboard');
  send(s,'mission',{trucks:[h.id,h.id],quantity:2});
  assert.equal(h.convoy.loads.length,2);
  run(s,240);
  assert(!h.convoy && s.crates.length===3,'only requested crates unloaded');
}
{
  const s=start(), [v]=buy(s,'truck'), men=buy(s,'rifle');
  s.crates=[];
  for (const u of men) Object.assign(u,{x:-130,y:5,building:null,atBase:true});
  send(s,'mission',{trucks:[v.id],squads:[men[0].squad],quantity:0});
  assert(v.convoy && v.convoy.men===9 && !v.convoy.loads.length);
  run(s,300);
  assert(men.every(u=>!u.ride && Math.abs(u.x)<70) && !v.convoy && !s.crates.length,'troops only');
}
{
  const s=start(), [h]=buy(s,'chinook');
  s.crates=[];
  Object.assign(h,{x:0,y:-25,facing:0,loads:Array.from({length:8},()=>G.makeLoad('supplies'))});
  while(h.loads.length) G.dropCrate(s,h,0,terrain,s.invasion.objectives[0]);
  assert.equal(s.crates.length,8);
  for(const a of s.crates) for(const b of s.crates) if(a!==b)
    assert(Math.hypot(a.x-b.x,a.y-b.y)>=7,'unloaded crates have distinct spaces');
}
console.log('Partial deliveries, spare cargo, troops-only trips and crate spacing OK');

for (const what of ['wire','sandbags']) {
  const tasks=G.engTasks(what,[[0,0],[16,0],[16,7]]);
  assert.equal(tasks.reduce((n,t)=>n+G.taskCost(what,t),0),230);
  assert(tasks.some(t=>t.b[0]===16 && t.b[1]===0),'keep the corner');
  assert.deepEqual(tasks.at(-1).b,[16,7]);
}

// Selected types are authoritative. Deliver a partial crate already on
// board and a new crate without unloading the passenger's spare cargo.
{
  const s=start(), [v]=buy(s,'truck');
  s.crates=[];
  v.loads=[G.makeLoad('mines'),{ammo:'supplies',n:143}];
  send(s,'mission',{trucks:[v.id],mix:{'/traps':2}});
  assert(!v.convoy,'cannot repurpose a slot occupied by spare cargo');
  send(s,'mission',{trucks:[v.id],mix:{'/supplies':1,'l118/he':1}});
  assert.deepEqual(v.convoy.loads.map(l=>l.cal),['l118']);
  run(s,300);
  assert.deepEqual(v.loads.map(l=>l.ammo),['mines']);
  assert.deepEqual(s.crates.map(k=>[k.ammo,k.n]),[['supplies',143],['he',G.ART.l118.pallet]]);
}
{
  const s=start(), [h]=buy(s,'chinook');
  send(s,'mission',{trucks:[h.id],mix:{'/supplies':-1}});
  send(s,'mission',{trucks:[h.id],mix:{'/supplies':1.5}});
  send(s,'mission',{trucks:[h.id],mix:{'/wire':1}});
  assert(!h.convoy);
  send(s,'mission',{trucks:[h.id],mix:{'/supplies':3,'/traps':1,'/infantry':2,'m252/smoke':2}});
  assert.deepEqual(h.convoy.loads.map(l=>l.ammo),['supplies','supplies','supplies','infantry','infantry','traps','smoke','smoke']);
  send(s,'stop',{groups:[sq([h])]});
  assert(!h.convoy && !s.missions.length);
}
{
  const s=start(), workers=buy(s,'engineer');
  for (const u of workers) Object.assign(u,{x:-26,y:-21,building:null,atBase:false});
  const stock=n=>({id:s.nextId++,team:'blue',x:-45,y:30,ammo:'supplies',n});
  s.crates=[stock(120),stock(380)];
  const build=(what,line,angle)=>send(s,'plan',{action:'build',what,line,angle});
  build('hasco',[[-15,-20]],Math.PI/2);
  build('shelter',[[-35,-27]],Math.PI/2);
  build('wire',[[-25,-10],[-20,-10]]);
  build('hasco',[[64,0]],0);
  assert.equal(s.plans[0].jobs.length,3,'entire structure must fit the objective');
  assert.equal(objectiveNeeds(s,0).need.supplies,500);
  run(s,190);
  assert(!s.crates.length,'pooled partial crates cover exactly 150 + 300 + 50');
  assert.equal(s.hasco.length,1);
  assert.equal(s.shelters[0].angle,Math.PI/2);
  assert.equal(s.wire.length,1);
  const a={x:-25,y:-20,team:'blue',building:null,layer:0};
  const b={...a,x:-5,team:'red'};
  assert(!G.canSee(terrain,a,b,s) && !G.canSee(terrain,b,a,s),'2 m face blocks shots both ways');
  assert(G.canSee(terrain,{...a,y:-24},{...b,y:-24},s),'line clears the end of the wall');
  const men=buy(s,'rifle');
  men.forEach((u,i)=>Object.assign(u,{x:-24,y:-24+i,building:null,atBase:false}));
  send(s,'climb',{groups:[sq(men)]});
  run(s,14);
  const on=men.filter(u=>u.onStep);
  assert.equal(on.length,3,'three separate places on the step');
  assert(on.every(u=>G.canSee(terrain,u,b,s) && G.canSee(terrain,b,u,s) && supported(s,u,b)));
  assert(on.every(u=>!supported(s,u,a)),'no rear protection');
  assert(!supported(s,{...a,y:-20},{...b,y:-20}));
  const h=s.shelters[0];
  s.units=men.slice(0,2);
  for(const [i,u] of s.units.entries()) Object.assign(u,{x:h.x,y:h.y+(i?14:-14),path:[],order:null});
  takeCover(s,ctx,h,()=>{});
  for (const [i,u] of s.units.entries()) {
    assert.equal(u.shelter.at,h.id);
    const door=u.path.at(-2);
    assert(Math.abs(door[0]-h.x)<.01 && Math.abs(door[1]-h.y-(i?3.5:-3.5))<.01,'use the closer rotated door');
  }
}
{
  const s=start(), men=s.units.filter(u=>u.team==='red' && !u.kind);
  assert(men.length);
  for (const u of men) Object.assign(u,{x:130,y:-20,atBase:false});
  s.crates=[{...G.makeLoad('supplies'),id:s.nextId++,team:'blue',x:138,y:-16}];
  const build={team:'red',zone:1,action:'build',what:'sandbags',line:[[130,-25],[142,-25]]};
  send(s,'plan',build);
  assert.equal(s.attackPlans[1].jobs.length,0,'attacker cannot queue objective defences');
  assert(!s.plans[1].jobs.length);
  run(s,10);
  assert(!s.sandbags.length,'defender supplies stay private');
  s.crates.push({...G.makeLoad('supplies'),id:s.nextId++,team:'red',x:139,y:-14});
  run(s,5);
  assert(!s.sandbags.length && s.crates[1].n===500,'ordinary attackers cannot build after prep');
  send(s,'buy',{team:'red',item:'engineer',at:'base'});
  for (const u of s.units.filter(u=>u.team==='red' && u.eng)) Object.assign(u,{x:130,y:-20,atBase:false});
  run(s,5);
  assert.equal(s.sandbags.length,0);
  const eng=s.units.find(u=>u.team==='red' && u.eng);
  send(s,'lay',{team:'red',what:build.what,line:build.line,groups:[String(eng.squad)]});
  run(s,90);
  assert.equal(s.inv.cur,0,'no early capture');
  assert.equal(s.inv.hold,0);
  assert.equal(s.crates[1].n,380);
  assert.equal(s.sandbags.length,2);
  const a={x:132,y:-24},b={x:132,y:-40};
  assert(supported(s,a,b) && !supported(s,b,a));
  assert(!supported(s,a,{x:165,y:-26}),'no bonus past the end of the wall');
  assert(G.canSee(terrain,a,b,s),'can still shoot over sandbags');
}
console.log('Typed cargo, supplies pooling, shelter doors, wall sight lines, firing steps and defender-only objective plans OK');
// Dragged runs are charged as complete sections; reversing the drag
// preserves the enemy face. Flip swaps the wired edge and firing step.
{
  const s=start(), workers=buy(s,'engineer');
  for(const u of workers) Object.assign(u,{x:1,y:-22,building:null,atBase:false});
  const line=[[-14,-30],[7,-30]];
  const build=(line,flip=false)=>send(s,'plan',{action:'build',what:'hasco',line,flip});
  const funds=G.fundsLeft(s,'blue');
  s.crates=[{id:s.nextId++,team:'blue',x:-42,y:30,...G.makeLoad('supplies')}];
  build(line);
  const tasks=s.plans[0].jobs[0].tasks;
  assert.deepEqual(tasks.map(t=>t.p),[[-10.5,-30],[-3.5,-30],[3.5,-30]]);
  assert(tasks.every(t=>Math.cos(t.angle)>.99));
  assert.equal(objectiveNeeds(s,0).need.supplies,450);
  build([[-10,-62],[-10,-81]]);
  assert.equal(s.plans[0].jobs.length,1,'reject the entire out-of-zone run');
  run(s,120);
  assert.equal(s.hasco.length,3);
  assert.equal(s.crates[0].n,50);
  assert.equal(s.musters.blue.spent,1.5,'no second charge for stock already on the map');
  assert(G.fundsLeft(s,'blue')>=funds);
  build([[7,-40],[-14,-40]]);
  assert(s.plans[0].jobs.at(-1).tasks.every(t=>Math.cos(t.angle)>.99));
  build([[7,-50],[-14,-50]],true);
  assert(s.plans[0].jobs.at(-1).tasks.every(t=>Math.cos(t.angle)<-.99));
  const across=findPath(terrain,-5,-45,-5,-15,[],{team:'red'});
  assert(across?.some(p=>p[0]<-14 || p[0]>7),'enemy detours around the wired HASCO wall');
  console.log('Wired HASCO runs, orientation, stock accounting and prepaid stock OK');
}
{
  const s=start(), soldiers=s.units.filter(u=>u.team==='red' && !u.kind);
  Object.assign(s.sides.red.base,{x:-130,y:0});
  assert.equal(buy(s,'apc').length,0,'attacker shop only');
  send(s,'buy',{team:'red',at:'base',item:'apc'});
  const v=s.units.find(u=>u.apc);
  assert(v,'attacker can buy an APC');
  const groups=[String(v.squad)];
  assert.equal(G.seatCap(v),9);
  assert.equal(G.freeCrates(s,v),0);
  assert.equal(G.musterBought(s,'apc','red'),1);
  Object.assign(v,{x:-50,y:-40,facing:0,turret:0});
  for (const u of soldiers) Object.assign(u,{x:-52,y:-40,floor:0,building:null});
  send(s,'board',{team:'red',groups:[sq(soldiers)],truck:v.id});
  run(s,1);
  assert.equal(G.ridersOf(s,v).length,9);
  const enemy=buy(s,'rifle');
  for (const u of enemy) Object.assign(u,{x:45,y:-40,building:null,ammo:0});
  send(s,'focus',{team:'red',groups,mode:'suppress',x:45,y:-40,r:7});
  let peak=0;
  for(let i=0;i<80;i++){ G.step(s,ctx);peak=Math.max(peak,...enemy.map(u=>u.sup)); }
  assert(v.ammo<G.WEAPONS.hmg.rounds && v.lastImpact && peak>20,'APC fires suppressive bursts');
  assert(Math.hypot(v.lastImpact.x-45,v.lastImpact.y+40)<=7.01);
  send(s,'unload',{team:'red',groups});
  assert.equal(G.ridersOf(s,v).length,0);
  assert(soldiers.every(u=>!u.mounted && u.alive));
  Object.assign(soldiers[0],{x:45,y:-40});
  const ammo=v.ammo;
  run(s,2);
  assert.equal(v.ammo,ammo,'lift area fire for friendly infantry');
  console.log('Attacker APC, squad boarding, HMG area suppression, dismount and fire safety OK');
}

// A guard can build, keeps the posting, and hands over the paid work at exactly 6:00.
{
  const s=start(360), men=buy(s,'rifle');
  s.time=345;
  for (const [i,u] of men.entries()) Object.assign(u,{
    x:i ? -110 : -25,y:-25,building:null,floor:0,order:null,path:[],atBase:false
  });
  send(s,'plan',{action:'post',slot:'guard',x:-25,y:-25,floor:0});
  run(s,2);
  const post=s.plans[0].posts[0];
  assert.equal(post.unit,men[0].id);
  s.crates.push({...G.makeLoad('supplies'),id:s.nextId++,team:'blue',x:-40,y:-25,n:SHELTER.cost});
  send(s,'plan',{action:'build',what:'shelter',line:[[-21,-25]]});
  run(s,8);
  assert(men[0].work?.plan);
  const job=s.plans[0].jobs[0];
  assert(job.tasks[0].remaining < SHELTER.dig);
  run(s,5);
  assert.equal(s.time,360);
  assert(!men[0].work);
  assert.equal(post.unit,men[0].id);
  const remaining=job.tasks[0].remaining;
  assert(remaining>0 && remaining<SHELTER.dig);
  run(s,12);
  assert.equal(job.tasks[0].remaining,remaining);
  assert(Math.hypot(men[0].x-post.x,men[0].y-post.y)<1);
  assert(!s.crates.some(k=>k.ammo==='supplies' && k.n>0));
  for (const u of buy(s,'engineer')) Object.assign(u,{x:-21,y:-25,building:null,order:null,path:[],atBase:false});
  run(s,remaining+4);
  assert.equal(s.shelters.length,1,'the engineer finishes without a second crate or a restart');
  assert.equal(job.status,'Built');
  console.log('Guard returned to post at handover, engineer finished the paid shelter');
}
