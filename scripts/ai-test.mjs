import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, T } from '../public/src/sim/terrain.js';
import { updatePressure, contact } from '../public/src/sim/reactions.js';
import { INTEL } from '../public/src/sim/intel.js';
import { createGame, step, applyCommand, WEAPONS, visibleEnemies, notices } from '../public/src/sim/game.js';

const map=osmToGameMap(makeFixture(),FIXTURE_BBOX);
for (const key of ['buildings','hedges','woods','trees','water','rivers','fences','railFences']) map[key]=[];
const terrain=buildTerrain(map), ctx={map,terrain};
const run=(s,sec)=>{for(let i=0;i<sec*20;i++) step(s,ctx);};
const send=(s,team,type,data)=>applyCommand(s,ctx,{team,type,...data});
function encounter(seed=5) {
  const s=createGame(map,terrain,{seed,army:{rifle:1},redArmy:{rifle:1}});
  const pair=['blue','red'].map((team,i)=>s.units.find(u=>u.team===team));
  s.units=pair; s.paused=false;
  for(const [i,u] of pair.entries()) Object.assign(u,{x:i?42:-42,y:0,building:null,floor:0,layer:0,hp:10000,
    facing:0,weapon:'carbine',ammo:210,frags:0,order:null,path:[],cooldown:0});
  return [s,...pair];
}

assert(!WEAPONS.gren);
for(const team of ['blue','red']) {
  const [s,a,b]=encounter();
  const [walker,other]=team==='blue'?[a,b]:[b,a];
  walker.facing=other.facing=walker===a?Math.PI:0;
  send(s,team,'move',{unitIds:[walker.id],x:walker.x*3,y:0});
  run(s,6);
  assert(walker.lastShot>0 && other.lastShot>0,'both teams return fire on the move');
  const goal=walker.order?.x;
  other.ammo=0;
  run(s,13);
  assert.equal(walker.order?.x,goal);
  assert(Math.abs(walker.x)>49,'original movement resumes');
}
{
  const [s,u,opponent]=encounter();
  opponent.ammo=0;
  const old={x:opponent.x,y:opponent.y};
  contact(s,u,opponent);
  opponent.x=350;
  run(s,2);
  assert(u.areaUntil>s.time && u.lastImpact,'uses a short area response after losing sight');
  assert(Math.hypot(u.lastImpact.x-old.x,u.lastImpact.y-old.y)<20);
  run(s,8);
  assert(!u.contact,'contact memory fades');
  assert(Math.hypot(u.lastImpact.x-old.x,u.lastImpact.y-old.y)<30,'area fire stays on the reported area, not the moved enemy');
  run(s,INTEL.keep);
  const quiet=u.lastShot; run(s,5);
  assert.equal(u.lastShot,quiet,'no endless blind fire once the report is old');
}
{
  const [s,u,v]=encounter();
  s.time=10;
  const incoming=Array.from({length:4},()=>({...v,lastImpact:{x:u.x,y:u.y},lastShot:10}));
  contact(s,u,v); updatePressure(s,u,[u,...incoming]);
  assert.equal(u.pressure,1);
  const help=incoming.map(o=>({...o,team:u.team,x:u.x}));
  updatePressure(s,u,[u,...help,...incoming]);
  assert.equal(u.pressure,0,'nearby return fire reduces pressure');
  s.time=15; updatePressure(s,u,[u,...incoming]);
  assert.equal(u.pressure,0,'stale activity does not count');
}
{
  const [s,u,tank]=encounter();
  Object.assign(tank,{kind:'tank',turret:Math.PI,weapon:'coax',ammo:0,shells:0,mainCd:10,speed:0});
  const cell=terrain.at(u.x-9,u.y), saved=terrain.type[cell];
  terrain.type[cell]=T.WOOD;
  run(s,1);
  assert(u.reaction?.armour && u.order?.reacting,'observed tank triggers a cover response');
  assert.equal(u.ammo,210);
  terrain.type[cell]=saved;
}
{
  const [s,u,tank]=encounter();
  s.time=12;
  Object.assign(tank,{kind:'tank',turret:Math.PI,x:190});
  u.building=0;
  const d=tank.x-u.x;
  assert(!notices(s,tank,u,d),'stationary troops in a building are concealed at distance');
  u.lastShot=s.time;
  assert(notices(s,tank,u,d),'shooting reveals the occupied building');
  s.time+=7;
  assert(!notices(s,tank,u,d));
  u.path=[[u.x+1,u.y]];
  assert(notices(s,tank,u,d),'movement exposes a soldier');
}
{
  const [s,u,tank]=encounter();
  Object.assign(tank,{kind:'tank',turret:Math.PI,weapon:'coax',ammo:0,shells:0,mainCd:10,speed:0});
  Object.assign(u,{at:{kind:'rpg7',n:2},atCd:0});
  send(s,u.team,'move',{unitIds:[u.id],x:0,y:0});
  run(s,3);
  assert.equal(u.at.n,1,'specialist can respond during a movement pause');
  assert.equal(u.order?.x,0,'keeps the order');
}
{
  // Several seeds and both teams. All shots use the real game step.
  const hits={blue:0,red:0}, misses={blue:0,red:0};
  for(let seed=1;seed<=30;seed++) {
    const [s,a,b]=encounter(seed); b.facing=Math.PI;
    for (let i=0;i<40;i++) {
      step(s,ctx);
      for(const fx of s.effects) if(fx.kind==='shot') (fx.hit?hits:misses)[fx.team]++;
      s.effects=[];
    }
  }
  for(const team of ['blue','red']) assert(hits[team] && misses[team]);
}
console.log('Return fire, imperfect accuracy, contact memory, vehicle reactions and pressure OK');
{
  const [s,observer,shooter]=encounter();
  observer.facing=shooter.facing=Math.PI;
  for (let i=0;i<60 && !(shooter.lastShot>0);i++) step(s,ctx);
  assert(shooter.lastShot>0 && observer.contact);
  assert(!visibleEnemies(s,terrain,'blue').has(shooter.id),'hearing incoming fire does not identify the shooter');
  run(s,4);
  assert(observer.lastShot>0,'response after contact');
}
{
  const [s,walker,enemy]=encounter();
  enemy.x=385; enemy.ammo=0;
  send(s,'blue','move',{unitIds:[walker.id],x:62,y:0});
  s.units.push({...walker,id:999,alive:false,x:0,y:0});
  run(s,2);
  assert(walker.divertedUntil>s.time && walker.path.some(([,y])=>Math.abs(y)>6),'the next soldier detours around a recent loss');
}

// A computer halt and earlier suppression order cannot erase fresh return fire.
{
  const [s,target,u]=encounter();
  s.ai={team:u.team,t:60};
  u.focus={mode:'suppress',x:150,y:0,r:10};
  contact(s,u,target);
  const report={...u.contact};
  target.x=-370; target.ammo=0;
  send(s,u.team,'stop',{groups:[String(u.squad)]});
  run(s,4);
  assert(u.areaUntil>s.time && u.ammo<=208 && !u.targetId);
  assert(Math.hypot(u.lastImpact.x-report.x,u.lastImpact.y-report.y)<=report.r);
}
{
  const [s,target,u]=encounter();
  s.ai={team:u.team,t:60};
  const i=terrain.at(u.x+9,u.y), prev=terrain.type[i];
  terrain.type[i]=T.WOOD;
  contact(s,u,target);
  u.shotAt=s.time; u.ammo=target.ammo=0;
  run(s,2.5);
  assert(u.order?.reacting && u.order.mode==='hurry','exposed attacker unable to fire seeks cover');
  terrain.type[i]=prev;
}
console.log('Attacker responds to reported fire or runs to cover OK');

{
  const {notifySquad}=await import('../public/src/sim/reactions.js');
  const [s,source,u]=encounter();
  s.ai={team:u.team,t:50};
  const v={...u,id:100,squad:101,y:25,order:{kind:'move',x:130,y:25,floor:0},path:[[130,25,0]]};
  s.units.push(v);
  notifySquad(s,s.units,u,source);
  assert(v.contact && v.contact.source==null);
  const guess={...v.contact};
  source.x=-390; source.ammo=0;
  run(s,3.8);
  assert(v.lastShot>1 && !v.targetId && Math.hypot(v.lastImpact.x-guess.x,v.lastImpact.y-guess.y)<=guess.r);
  const held=v.x;
  run(s,5);
  assert(v.x>held+3,'helper resumes original route');
}

// A moving formation responds as one to an approximate report. The shooter
// isn't in the simulation so an individual target lock cannot make this pass.
for (const cover of [false,true]) {
  const s=createGame(map,terrain,{seed:9,army:{rifle:1},redArmy:{rifle:1}});
  const men=s.units.filter(u=>u.team==='blue');
  s.paused=false;
  for(const u of s.units) Object.assign(u,{x:350,y:100,building:null,layer:0,ammo:0,frags:0,order:null,path:[]});
  men.forEach((u,i)=>Object.assign(u,{x:-60,y:6*(i-4),facing:0,ammo:210}));
  const before=terrain.type.slice();
  if(cover) for(let y=-45;y<45;y++) terrain.type[terrain.at(-69,y)]=T.WOOD;
  const key=String(men[0].squad);
  send(s,'blue','squadMove',{groups:[key],x:100,y:0,formation:'line',spacing:6});
  men[0].shotAt=s.time;
  if(cover) men[0].sup=55;
  contact(s,men[0],{id:999,team:'red',x:40,y:0});
  run(s,2.5);
  assert(men.every(u=>u.response?.mode===(cover?'cover':'suppress')));
  if(cover) {
    assert.equal(new Set(men.map(u=>u.order?.x+','+u.order?.y)).size,men.length);
    assert(men.every(u=>u.reaction && u.x< -60),'separate runs to cover');
  } else {
    assert(men.every(u=>u.x===-60 && u.lastShot>0),'whole team stops and returns area fire');
  }
  run(s,14);
  assert(men.every(u=>!u.response && !u.reaction && u.order?.group===key),'resume the original formation');
  terrain.type.set(before);
}
console.log('Formation stops and suppresses or scrambles to separate cover, then resumes');
