// Exercise actual purchases and orders through the same simulation as an online game.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain } from '../public/src/sim/terrain.js';
import { createGame, step, applyCommand, AT, atHitChance, armourStrike, crewOf,
  seatsTaken, canLiftGun, freeCrates, CATALOGUE } from '../public/src/sim/game.js';
import { guestView } from '../public/src/net/online.js';
import { Encoder, applyDelta, teamLog } from '../public/src/net/sync.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX), terrain = buildTerrain(map), ctx = { map, terrain };
const run = (s, sec) => { for (let i = 0; i < sec * 20; i++) step(s, ctx); };
const prices=Object.fromEntries(CATALOGUE.map(c=>[c.id,c.cost]));
for (const [id,cost] of Object.entries({rifle:1,rifle_rpg:2,hmg_team:.5,sniper_team:.5}))
  assert.equal(prices[id],cost);
assert.deepEqual(CATALOGUE.filter(c=>/mortar/i.test(c.name)).map(c=>c.id),['m252']);
for (const gone of ['rifle_mk','rifle_cg','m120','m224']) assert(!(gone in prices));
assert(AT.rpg7.max<AT.javelin.max);
assert(atHitChance(AT.rpg7,200,{speed:8})<.3*atHitChance(AT.rpg7,200,{}));

{
  const s=createGame(map,terrain,{seed:6,army:{rifle_rpg:1},redArmy:{chinook:1}});
  const h=s.units.find(v=>v.heli), men=s.units.filter(v=>v.team==='blue');
  assert.equal(men.length,9);
  const gunners=men.filter(c=>c.at);
  assert.deepEqual(gunners.map(c=>[c.fireteam,c.at.kind,c.at.n]),[['A','rpg7',5],['B','rpg7',5]]);
  s.paused=false;
  for (const c of men) Object.assign(c,{x:-183,y:-132,facing:0,building:null});
  Object.assign(h,{x:-53,y:-132,alt:60,facing:0,order:{kind:'move',fly:true},path:[[200,-132,0]]});
  run(s,1);
  assert(!h.alive && h.alt>0,'a direct RPG hit destroyed the airborne Chinook');
  assert.equal(gunners.reduce((n,c)=>n+c.at.n,0),9);
  assert(teamLog(s,'blue').some(l=>l.msg.includes('RPG-7')));
  assert(!teamLog(s,'red').some(l=>l.msg.includes('RPG-7')));
  assert(teamLog(s,'red').some(l=>l.msg.includes('destroyed')));
}
{
  // Reconnect, reveal, then lose contact. No opposing private log, unit or squad.
  const s=createGame(map,terrain,{seed:6,army:{rifle:1},redArmy:{rifle:1}});
  s.log=[{team:'red',msg:'private'},{team:'all',msg:'shared'},{msg:'unassigned'}];
  for (const u of s.units) Object.assign(u,{x:u.team==='blue'?-180:200,y:-132,building:null});
  const view=()=>guestView(s,terrain,'blue'), enc=new Encoder(), remote=enc.full(view());
  assert.deepEqual(remote.log,[{team:'all',msg:'shared'}]);
  assert(remote.squads.every(q=>q.team==='blue'));
  assert(remote.units.every(u=>u.team==='blue'));
  const enemy=s.units.find(u=>u.team==='red');
  enemy.x=-179;
  applyDelta(remote,enc.delta(view()));
  assert(remote.units.some(u=>u.id===enemy.id));
  enemy.x=200;
  s.log.push({team:'red',msg:'private orders'},{team:'blue',msg:'reinforcements'});
  applyDelta(remote,enc.delta(view()));
  assert(remote.units.every(u=>u.team==='blue'));
  assert.deepEqual(remote.log.map(l=>l.msg),['shared','reinforcements']);
}
{
  const s=createGame(map,terrain,{seed:6,army:{chinook:1,l118:3},redArmy:{rifle:1}});
  s.paused=false;
  const h=s.units.find(v=>v.heli), guns=s.units.filter(v=>v.wpn==='l118');
  assert.equal(guns.length,3);
  const send=(type,extra={})=>applyCommand(s,ctx,{type,groups:[String(h.squad)],team:h.team,...extra});
  run(s,35);
  const stock=g=>g.shells+g.cargo+s.crates.filter(k=>k.src===g.id).reduce((n,k)=>n+k.n,0);
  const ammo=guns.map(stock), trucks=guns.map(g=>g.transport);
  send('liftGun',{team:'red',gun:guns[0].id});
  assert(!h.run);
  h.loads=Array.from({length:8},()=>({ammo:'he',cal:'l118',n:48}));
  assert(!canLiftGun(s,h,guns[0]));
  h.loads.pop();
  for (const g of guns.slice(0,2)) {
    assert(canLiftGun(s,h,g));
    send('liftGun',{gun:g.id});
    run(s,65);
    assert.equal(g.lift,h.id);
    assert(crewOf(s,g).every(c=>c.mounted));
    send('fireMission',{groups:[String(g.squad)],x:g.x+300,y:g.y});
    assert(!g.mission);
    assert.equal(freeCrates(s,h),0);
    if (g===guns[0]) {
      assert(!canLiftGun(s,h,guns[1]));
      h.loads.pop();
    }
  }
  assert.equal(seatsTaken(s,h),12);
  send('liftGun',{gun:guns[2].id});
  assert(!h.run);
  send('squadMove',{x:h.x+220,y:h.y+75}); run(s,6);
  assert(h.alt>0);
  send('dropGuns');
  assert.equal(h.slings.length,2);
  const copy=structuredClone(s), lost=copy.units.find(v=>v.heli);
  armourStrike(copy,ctx,copy.units.find(u=>u.team==='red'),AT.rpg7,lost,copy.units);
  for (const g of copy.units.filter(u=>h.slings.includes(u.id))) {
    assert(!g.alive && !g.lift && crewOf(copy,g).every(c=>!c.alive));
    assert(!copy.units.find(v=>v.id===g.transport).fixedGun);
  }
  run(s,45);
  assert(!h.alt && !h.order);
  send('dropGuns'); run(s,55);
  assert(!h.slings.length && !seatsTaken(s,h));
  assert.equal(h.loads.length,6);
  assert.deepEqual(guns.map(stock),ammo);
  assert.deepEqual(guns.map(g=>g.transport),trucks);
  for (const g of guns.slice(0,2)) {
    assert(!g.mounted && !g.lift && g.deploy==='ready');
    assert(crewOf(s,g).every(c=>c.alive && !c.mounted));
    assert(Math.hypot(g.x-h.x,g.y-h.y)<40);
  }
  assert(Math.hypot(guns[0].x-guns[1].x,guns[0].y-guns[1].y)>=12);
}
console.log('RPG-7 squad, helicopter engagement, private multiplayer log and visibility, two-gun lift, loss and redeployment OK');
