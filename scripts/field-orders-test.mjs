import assert from 'node:assert/strict';
import { makeFixture,FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, syncBarriers, lineOfSight } from '../public/src/sim/terrain.js';
import { shotCasualty, shelteredShot } from '../public/src/sim/rescue.js';
import { guestView } from '../public/src/net/online.js';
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
