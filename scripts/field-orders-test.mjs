import assert from 'node:assert/strict';
import { makeFixture,FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, syncBarriers, lineOfSight } from '../public/src/sim/terrain.js';
import { shotCasualty, shelteredShot } from '../public/src/sim/rescue.js';
import { guestView } from '../public/src/net/online.js';
import { traceRoute,resolveLeg } from '../public/src/assault-routes.js';
import { observers,visibleCell } from '../public/src/prep-view.js';
import * as G from '../public/src/sim/game.js';
const map=osmToGameMap(makeFixture(),FIXTURE_BBOX);
map.buildings=[{type:'house',levels:3,poly:[[0,12],[28,12],[28,32],[0,32],[0,12]]}];
for(const k of ['hedges','woods','trees','water','rivers','fences','railFences']) map[k]=[];
const terrain=buildTerrain(map),ctx={map,terrain};
function game(prep=0,redArmy={rifle:1}) {
  const s=G.createGame(map,terrain,{seed:4,muster:true,prep,redArmy});
  s.paused=false;
  s.invasion.noEntry=[];s.invasion.noAttack=[];s.invasion.noPlayer=[];
  for(const u of s.units) Object.assign(u,{x:375,y:-300,ammo:0,frags:0,building:null});
  Object.assign(s.sides.blue.base,{x:-135,y:0});
  Object.assign(s.sides.red.base,{x:-105,y:0});
  s.crates=[];
  syncBarriers(terrain,s);
  return s;
}
const place=(u,x,y,floor=0)=>Object.assign(u,{x,y,floor,building:G.buildingAt(terrain,x,y),order:null,path:[],layer:0,atBase:false});
const send=(s,type,cmd={})=>G.applyCommand(s,ctx,{type,team:'blue',...cmd});
function buy(s,item) {
  const i=s.units.length;send(s,'buy',{at:'base',item});
  const men=s.units.slice(i);assert(men.length,item);return men;
}
function run(s,sec,stop=()=>false) {for(let i=0;i<sec*20 && !stop();i++) G.step(s,ctx);}
const down=(s,u)=>{s.rng=1;shotCasualty(s,u,{x:70,y:0},false);assert.equal(u.casualty?.phase,'down');};
{
  const s=game(), k=G.makeLoad('supplies'), before=G.fundsLeft(s,'blue');
  assert.equal(k.n,500);
  assert(G.issueStock(s,'blue',[k,k,G.makeLoad('infantry')]));
  assert.equal(G.fundsLeft(s,'blue'),before-1000);
  s.musters.blue.money=.0004;
  assert(!G.issueStock(s,'blue',[k]));
  assert.equal(G.fundsLeft(s,'blue'),400);
}
{
  const s=game(),v=buy(s,'truck')[0],groups=[String(v.squad)];
  place(v,-90,0);
  const before=s.musters.blue.spent;
  send(s,'resupply',{groups,loads:[{ammo:'supplies'},{ammo:'supplies'},{ammo:'infantry'}]});
  run(s,240,()=>!v.run);assert(!v.run);
  assert.equal(v.loads.filter(k=>k.ammo==='supplies').length,2,JSON.stringify(s.log.slice(-5)));
  send(s,'dropCrate',{groups});
  assert.equal(s.crates.filter(k=>k.ammo==='supplies').length,1);
  assert.equal(Math.round((s.musters.blue.spent-before)*1e6),1000);
}
{
  const s=game(),eng=buy(s,'engineer'),groups=[String(eng[0].squad)];
  eng.forEach((u,i)=>place(u,-40-i,-40));
  assert(eng.every(u=>u.c4===1 && u.mines===2));
  send(s,'lay',{what:'mines',groups,line:[[-42,-43]],personal:true});
  run(s,40);
  assert.equal(s.mines.length,1);
  assert.equal(eng.reduce((n,u)=>n+u.mines,0),eng.length*2-1);
  const k={...G.makeLoad('supplies'),id:998,team:'blue',x:-135,y:-40};
  s.crates.push(k);
  const group=s.squads.find(q=>q.id===eng[0].squad);
  send(s,'lay',{what:'sandbags',groups,line:[[-42,-43],[17,-43]]});
  assert(!group.job,'outside the work radius');
  send(s,'lay',{what:'sandbags',groups,line:[[-42,-45],[-32,-45]]});
  run(s,170);
  assert.equal(k.n,400);
  assert(s.sandbags.length>0);
  const wall={id:991,x:-25,y:-35,angle:0,team:'red'};
  s.hasco=[wall];syncBarriers(terrain,s);
  const clear=()=>lineOfSight(terrain,-25,-40,1.5,-25,-27,1.5).clear;
  assert(!clear());
  send(s,'wallAttack',{groups,wall:991,tool:'c4'});
  run(s,30);
  assert(clear(),JSON.stringify(s.log.slice(-4)));
  assert.equal(eng.filter(u=>!u.c4).length,1);
  s.hasco=[{...wall,hits:0}];syncBarriers(terrain,s);
  const rpg=buy(s,'rifle_rpg').filter(u=>u.at?.kind==='rpg7');
  assert.equal(rpg.length,2);
  for(const gunner of rpg) {
    place(gunner,-25,-70);s.rng=1;
    send(s,'wallAttack',{unitIds:[gunner.id],wall:991,tool:'rpg'});
    assert.equal(gunner.at.n,4);
    assert.equal(clear(),gunner===rpg[1]);
  }
  console.log('Warehouse charges, field construction, carried mines, C4 and two RPG impacts OK');
}
{
  const s=game(),u=buy(s,'rifle')[0];
  const source={x:100,y:-30};
  place(u,10,20);assert(shelteredShot(s,u,source));
  place(u,0,-30);u.prone=true;assert(shelteredShot(s,u,source));
  u.prone=false;assert(!shelteredShot(s,u,source));
  for(const covered of [false,true]) {
    let dead=0;
    for(let k=0;k<5000;k++) {
      const v={...u};shotCasualty(s,v,source,covered);
      if(!v.casualty) dead++;
    }
    assert(Math.abs(dead/5000-(covered?.6:.4))<.025);
  }
  down(s,u);
  s.time+=299.8;run(s,.1);assert(u.casualty);
  run(s,.2);assert(!u.casualty && !u.alive);
}
for(const vehicle of ['truck','chinook','tank']) {
  const s=game(), med=buy(s,'medic'), patient=buy(s,'rifle')[0];
  const v=buy(s,vehicle)[0];
  assert(med.length===3 && med.every(u=>u.smoke===4));
  for(const [i,u] of med.entries()) place(u,-30-i*3,-20);
  place(patient,-10,-20);
  send(s,'extraction',{x:-15,y:-55});
  send(s,'extraction',{x:100,y:-90});
  assert.equal(s.extractions.length,2);
  assert.deepEqual(guestView(s,terrain,'red').extractions,[]);
  down(s,patient);
  run(s,65,()=>patient.casualty?.phase==='carry');
  assert.equal(patient.casualty?.phase,'carry',JSON.stringify(s.log.slice(-5)));
  assert.equal(patient.casualty.until,undefined);
  assert.equal(med.filter(m=>m.carrying).length,2);
  assert(med.some(m=>m.focus?.medical));
  assert(med.some(m=>m.smoke===3));
  run(s,120,()=>patient.casualty?.phase==='waiting');
  assert.equal(patient.casualty?.phase,'waiting');
  assert.equal(patient.casualty.site,1);
  s.time+=305;
  run(s,1);assert(patient.casualty);
  send(s,'evacuate',{site:1,vehicle:v.id,team:'red'});assert(!v.evacTrip);
  send(s,'evacuate',{site:1,vehicle:v.id});assert(v.evacTrip);
  if(vehicle==='tank') {
    run(s,100,()=>patient.casualty?.phase==='aboard');
    assert.equal(patient.casualty?.phase,'aboard');
    v.immobile=true;run(s,.1);
    assert(!v.evacTrip && !patient.mounted && patient.casualty.phase==='waiting');
    const backup=buy(s,'truck')[0];
    send(s,'evacuate',{site:patient.casualty.site,vehicle:backup.id});
    assert(backup.evacTrip);
  }
  run(s,200,()=>patient.alive);
  assert(patient.alive && !patient.casualty && patient.atBase,JSON.stringify([s.log.slice(-5),v.x,v.y,v.evacTrip]));
  assert.equal(patient.hp,100);assert.equal(patient.ammo,patient.maxAmmo);
  assert(!v.evacTrip && Math.hypot(patient.x+135,patient.y)<20);
  console.log(vehicle,'stretcher pickup, smoke, cover, extraction and recovery OK');
}
{
  const s=game(360,{rifle:2,truck:1}), units=s.units.filter(u=>u.team==='red' && !u.kind);
  const v=s.units.find(u=>u.kind==='truck'),squads=s.squads.filter(q=>q.team==='red' && q.type==='rifle');
  for(const [i,u] of units.entries()) place(u,-105+i%5,-7);
  place(v,-95,0);
  const legs=[{squad:squads[0].id,vehicle:v.id,formation:'line',road:[[-40,0],[40,0]],foot:[[50,-25],[90,-25]]},
    {squad:squads[1].id,formation:'double',foot:[[-60,-35],[0,-35]]}];
  send(s,'assault',{rally:'base',legs});assert(!s.assaults);
  send(s,'assault',{team:'red',rally:'base',legs});
  assert.equal(s.assaults[0].legs.length,2);run(s,2);assert.equal(s.assaults[0].legs[0].phase,'Queued');
  assert(!guestView(s,terrain,'blue').assaults.length);
  send(s,'resupply',{team:'red',groups:[String(v.squad)],ammo:'supplies'});
  assert(!v.run && v.assault,'the convoy cannot accept a second assignment');
  s.time=359.95;
  run(s,80,()=>v.path.length && units.some(u=>u.mounted));
  assert(units.some(u=>u.mounted),JSON.stringify([s.log.slice(-6),s.assaults]));
  run(s,130,()=>!s.assaults.length);
  assert(!s.assaults.length,JSON.stringify([s.log.slice(-6),s.assaults]));
  assert(units.every(u=>!u.mounted && !u.assault));
  assert.equal(squads[0].formation,'line');assert.equal(squads[1].formation,'double');
  assert.deepEqual(squads[0].via,[[50,-25]]);
  assert(units.some(u=>u.path.length && u.x>0));
  console.log('Two squad rally, delayed launch, convoy drop and formation advance OK');
}
// Upstairs rescue, lost carrier, replacement pair, and explicit interruption.
{
  const s=game(),m=buy(s,'medic'),p=buy(s,'rifle')[0];
  place(p,12,20,2);
  for(const [i,u] of m.entries()) place(u,-20-i,20);
  send(s,'extraction',{x:-50,y:20});
  down(s,p);
  run(s,100,()=>p.casualty?.phase==='carry');
  assert.equal(p.casualty?.phase,'carry',JSON.stringify([p.casualty,m.map(u=>[u.x,u.y,u.floor,u.building,u.order])]));
  assert(m.filter(u=>u.carrying).every(u=>u.floor===2 && u.building===0));
  const left=p.casualty.remaining;
  m.find(u=>u.carrying).alive=false;
  run(s,.1);
  assert(!m.some(u=>u.carrying));
  assert(Math.abs(p.casualty.until-s.time-left)<.2);
  run(s,100,()=>p.casualty?.phase==='carry');
  assert.equal(p.casualty.phase,'carry');
  send(s,'stop',{groups:[String(m[1].squad)]});run(s,.1);
  assert(!m.some(u=>u.carrying || u.evac || u.partner));
  assert.equal(p.casualty.phase,'down');
  run(s,160,()=>p.casualty?.phase==='waiting');
  assert.equal(p.casualty?.phase,'waiting');
  console.log('Upstairs casualty, lost carrier and recovery after interruption OK');
}

{
  const s=game(360),v=buy(s,'rifle')[0],zone={poly:[[-90,-80],[-20,-80],[-20,50],[-90,50]]};
  place(v,-50,20);v.facing=0;
  const units=observers(s,'blue',zone);
  assert.deepEqual(units,[v]);
  assert.deepEqual(observers(s,'red',zone),[]);
  const test=(x,y,all=false)=>visibleCell(terrain,s,units,{x,y,building:null,floor:0},all);
  assert(test(-10,20));
  assert(!test(65,20),'a house blocks the preview');
  assert(!test(-75,20) && test(-75,20,true),'current facing vs turning around');
  s.time=360;
  assert(!observers(s,'blue',zone).length);
  console.log('Defender preparation view, facing, obstruction and expiry OK');
}
{
  const s=game(), before=G.fundsLeft(s,'blue'),med=buy(s,'medic');
  assert.equal(before-G.fundsLeft(s,'blue'),500000);
  const [far,near,excluded]=buy(s,'rifle');
  med.forEach((u,i)=>place(u,-240+i,-80));
  place(far,210,-80);place(near,10,-80);place(excluded,300,-80);
  for(const u of [far,near,excluded]) down(s,u);
  run(s,1);
  assert(near.casualty.pair && !far.casualty.pair && !excluded.casualty.pair);
  assert(med.every(u=>u.evac===near.id),'nearer casualty takes precedence over spawn order');
  console.log('Medic cost and nearest casualty over 150 m away OK');
}
{
  const s=game(),med=buy(s,'medic'),patient=buy(s,'rifle')[0];
  med.forEach((m,i)=>place(m,-310-i,-20));place(patient,210,-20);down(s,patient);
  run(s,3);assert(!patient.casualty.pair,'over 500 m away');
  place(patient,180,-20);
  run(s,3);assert(patient.casualty.pair,'just within 500 m');
}
{
  const s=game(),gun=buy(s,'l118').find(u=>u.wpn==='l118'),truck=s.units.find(v=>v.fixedGun===gun.id);
  const mortar=buy(s,'m252').find(u=>u.wpn==='m252');
  for(const [g,n] of [[gun,24],[mortar,72]]) {
    assert.equal(G.makeLoad('smoke',g.wpn).n,n);
    assert.equal(G.makeLoad('he',g.wpn).n,2*n);
    assert.equal(g.smokeShells+g.smokeReserve,n);
  }
  place(gun,-90,0);place(truck,-75,0);
  Object.assign(s.sides.blue.warehouse,{x:95,y:0});
  const initial=truck.loads.length;
  send(s,'resupply',{groups:[String(truck.squad)],loads:[{ammo:'smoke'}]});
  assert(truck.run?.autoDrop);
  run(s,210,()=>!truck.run);
  assert(!truck.run && !truck.loads.length,JSON.stringify([s.log.slice(-4),truck.x,truck.y,truck.run]));
  const dropped=s.crates.filter(k=>k.ammo==='smoke');
  assert.equal(dropped.length,1);
  assert.equal(dropped[0].n,24);
  assert(Math.hypot(dropped[0].x-gun.x,dropped[0].y-gun.y)<G.SUPPLY.crateRange);
  assert.equal(s.log.filter(l=>l.msg.includes('dropped')).length,initial+1);
  console.log('Smoke stock, unchanged HE stock and automatic unloading OK');
}
{
  const sample=Array.from({length:51},(_,i)=>[i*4,i<25?i*3:150-i*3]);
  assert.deepEqual(traceRoute(sample,1),[sample[0],sample[25],sample[50]]);
  const s=game(360,{rifle:1,apc:1});
  const v=s.units.find(u=>u.apc),q=s.squads.find(q=>q.team==='red' && !q.kind);
  const men=s.units.filter(u=>u.squad===q.id);
  for(const [i,u] of men.entries()) place(u,-105+i%5,-7);
  place(v,-95,0);
  const leg={vehicle:v.id,squad:q.id,formation:'line',road:[],foot:[[50,-25],[90,-25]]};
  assert.deepEqual(resolveLeg(leg,[40,0]).road,[[40,0]]);
  const custom=resolveLeg({...leg,road:[[40,0]],park:[145,0]},[100,0]);
  assert.deepEqual(custom.park,[145,0]);
  send(s,'assault',{team:'red',rally:'base',legs:[{...custom,park:[NaN,10]}]});
  assert(!s.assaults?.length && !v.assault);
  send(s,'assault',{team:'red',rally:'base',legs:[custom]});
  assert(v.assault);
  s.time=360;run(s,90,()=>men.every(u=>u.ride===v.id));
  assert(men.every(u=>u.ride===v.id),'full rifle squad in APC');
  run(s,100,()=>!v.assault);
  assert(!v.assault && men.every(u=>!u.mounted));
  assert.equal(q.formation,'line');
  assert(v.order && v.order.x>100,'vehicle continues beyond passenger drop');
  assert(!s.log.some(l=>l.msg.startsWith('Cancel the assault')),'no conflicting automatic dismount order');
  console.log('Drawn route, shared destination, APC boarding, dismount and separate parking OK');
}
{
  const s=game(360,{});
  s.invasion.rally=[[[-400,-300],[350,-300],[350,300],[-400,300]]];
  send(s,'rallyPost',{team:'red',x:60,y:0});
  const post=s.musters.red.posts[0];
  assert(post,JSON.stringify(s.log.slice(-1)));
  for(const item of ['rifle','rifle_wpn','engineer','apc']) send(s,'buy',{item,team:'red',at:post.id});
  const named=s.squads.filter(q=>q.team==='red');
  assert.equal(named.length,4,JSON.stringify(s.log.slice(-5)));
  assert(named.every(q=>q.spawnPoint===post.id && q.name.endsWith(' RP1')));
  const [blue]=buy(s,'rifle_wpn');
  assert.match(s.squads.find(q=>q.id===blue.squad).name,/Weapons Squad$/);
  assert.equal(s.units.find(u=>u.apc).name,named.find(q=>q.apc).name);
  console.log('Unit names and rally of origin OK');
}
