import assert from 'node:assert/strict';
import {makeFixture,FIXTURE_BBOX} from '../test/fixture.mjs';
import {osmToGameMap} from '../public/src/sim/osm.js';
import {buildTerrain,T} from '../public/src/sim/terrain.js';
import {createGame,formationSlots,applyCommand,step,FORMATIONS} from '../public/src/sim/game.js';
import {takeCover} from '../public/src/sim/field.js';
import {inZone} from '../public/src/sim/zones.js';
import {suggestRally,withdrawalStatus} from '../public/src/sim/withdrawal.js';

const map=osmToGameMap(makeFixture(),FIXTURE_BBOX);
for (const key of ['buildings','roads','hedges','woods','trees','water','rivers','fences','railFences']) map[key]=[];
const terrain=buildTerrain(map), ctx={map,terrain};
const run=(s,sec)=>{for(let i=0;i<sec*20;i++)step(s,ctx);};
const cmd=(s,team,type,data)=>applyCommand(s,ctx,{team,type,...data});
function setup(team,form='column') {
  const s=createGame(map,terrain,{seed:5,army:{rifle:1},redArmy:{rifle:1}});
  const men=s.units.filter(u=>u.team===team);
  for (const u of s.units) if (u.team!==team) {u.x=410;u.y=380;u.ammo=0;}
  const start=formationSlots(form,men.length,-150,0,0,3);
  men.forEach((u,i)=>Object.assign(u,{x:start[i][0],y:start[i][1],building:null,layer:0,floor:0,facing:0}));
  return {s,men,groups:[String(men[0].squad)]};
}

// Check actual moving positions, including the through-houses orders used by the AI.
terrain.type.fill(T.ROAD);
for (const team of ['red','blue']) for (const form of Object.keys(FORMATIONS)) {
  const {s,men,groups}=setup(team);
  cmd(s,team,'squadMove',{groups,x:160,y:0,formation:form,spacing:3,through:team==='red'});
  run(s,36);
  const leader=men[0];
  assert(leader.x>-110 && leader.x<0 && leader.order.lead);
  const slots=formationSlots(form,men.length,0,0,0,3);
  for (const u of men.slice(1)) {
    assert.equal(u.order.follow,leader.id);
    const [x,y]=slots[u.order.rank];
    const err=Math.hypot(u.x-leader.x-x+slots[0][0],u.y-leader.y-y+slots[0][1]);
    assert(err<1.2,team+' '+form+' moving slot error '+err);
  }
}
terrain.type.fill(T.OPEN);
{
  // A four metre gap interrupts a line. The nine men must regain their
  // lateral spacing without a second order when they reach open ground.
  for (let j=0;j<terrain.h;j++) for (let i=0;i<terrain.w;i++) {
    const [x,y]=terrain.cellCentre(i,j);
    if (Math.abs(x)<20 && Math.abs(y)>2.1) terrain.type[j*terrain.w+i]=T.WATER;
  }
  const {s,men,groups}=setup('blue','line');
  cmd(s,'blue','squadMove',{groups,x:170,y:0,formation:'line',spacing:3});
  let file=false,reformed=false;
  for(let i=0;i<20*300 && men.some(u=>u.order);i++) {
    step(s,ctx);
    const L=men[0];
    if (Math.abs(L.x)<14 && L.order?.lane?.mode==='file') file=true;
    if (file && L.x>65 && L.x<140 && L.order?.lane?.mode==='open') {
      const ys=men.map(u=>u.y);
      if (Math.max(...ys)-Math.min(...ys)>22) reformed=true;
    }
  }
  assert(file && reformed && men.every(u=>u.x>160 && !u.order),'regain a line after crossing a narrow gap');
  terrain.type.fill(T.OPEN);
}
{
  const {s,men}=setup('blue');
  const man=men[0], enemy=s.units.find(u=>u.team==='red');
  Object.assign(enemy,{x:man.x-40,y:man.y});
  Object.assign(man,{morale:0,contact:{x:man.x+60,y:man.y,until:4}});
  step(s,ctx);
  assert(man.broken && man.order?.x<man.x,'he reacts to the reported direction, not an unseen enemy behind him');
}
{
  const {s,men,groups}=setup('red');
  cmd(s,'red','squadMove',{groups,x:135,y:0,formation:'line',through:true,via:[[-85,0]]});
  run(s,62);
  assert(men[0].x>-85);
  cmd(s,'red','formation',{groups,formation:'arrow'});
  assert(!men[0].path.some(([x])=>x===-85),'no backtracking on formation change');
  run(s,18);
  men[0].alive=false; men[0].order=null; men[0].path=[];
  run(s,6);
  const next=men.find(u=>u.alive && u.order?.lead);
  assert(next && men.filter(u=>u.order?.follow===next.id).length===7,'survivors regroup behind a new leader');
  takeCover(s,ctx,next,()=>{});
  assert(next.shelter);
  run(s,65);
  assert(next.order?.lead && men.some(u=>u.order?.follow===next.id),'regroup after shelling');
  run(s,190);
  assert(men.slice(1).every(u=>u.x>110 && !u.order),'survivors finish the move');
}
// Jan 2 (Yusuf): widening a wedge or a line on the march: nobody walks back, and they still spread out to the new shape.
for (const form of ['arrow','line']) for (const how of ['spacing','squadMove']) {
  const {s,men,groups}=setup('blue',form);
  cmd(s,'blue','squadMove',{groups,x:160,y:0,facing:0,formation:form,spacing:3});
  run(s,20);
  cmd(s,'blue',how,{groups,spacing:7,x:160,y:0,facing:0});
  let back=0, wide=false; const best=men.map(u=>u.x);
  for (let i=0;i<20*400 && men[0].order?.lead && men[0].x<135;i++) {
    step(s,ctx); men.forEach((u,k)=>{best[k]=Math.max(best[k],u.x); back=Math.max(back,best[k]-u.x);});
    const L=men[0], slots=formationSlots(form,9,0,0,0,7);
    if (men.slice(1).every(u=>u.order?.follow===L.id && Math.hypot(u.x-L.x-slots[u.order.rank][0]+slots[0][0],u.y-L.y-slots[u.order.rank][1]+slots[0][1])<1.5)) { if (!wide) console.log(form,how,'widened by x',Math.round(L.x),'furthest step back',back.toFixed(2)); wide=true; }
  }
  assert(wide,form+' reaches its new width on the march'); assert(back<.3,form+' walked back '+back);
}
console.log('Both sides keep all four formations, retain waypoints and regroup after losses and shelling');

const box=x=>[[x-50,-50],[x+50,-50],[x+50,50],[x-50,50]];
function defend() {
  const s=createGame(map,terrain,{muster:true,redArmy:{},seed:5,prep:1});
  s.invasion.noEntry=[];s.invasion.noPlayer=[];
  for(const [j,o] of s.invasion.objectives.entries()){
    const x=j*150;
    Object.assign(o,{x,y:0,drop:{x,y:0},poly:box(x),holes:[]});
  }
  cmd(s,'blue','buy',{item:'rifle',at:'objective-1'});
  const men=s.units;
  assert.equal(men.length,9);
  men.forEach((u,i)=>Object.assign(u,{x:0,y:i*3-12,building:null,order:null,path:[],atBase:false}));
  return {s,men,z:s.plans[0],zone:s.invasion.objectives[0]};
}
{
  const {s,men,z,zone}=defend(), point=suggestRally(s,ctx,0);
  assert(point && !inZone(zone,point.x,point.y));
  const retreat={zone:0,action:'retreat',...point};
  cmd(s,'red','plan',retreat);
  cmd(s,'blue','plan',{...retreat,x:0,y:0});
  assert(!z.withdrawal,'unauthorised or in-zone destination rejected');
  cmd(s,'blue','plan',{zone:0,action:'area',squad:men[0].squad,scope:'objective'});
  run(s,1);
  assert(z.areas.length);
  const old=men.map(u=>[u.x,u.y]), initialSmoke=men.reduce((n,u)=>n+u.smoke,0);
  cmd(s,'blue','plan',retreat);
  assert(!z.areas.length && z.withdrawal.units.length===9);
  run(s,4);
  const spent=initialSmoke-men.reduce((n,u)=>n+u.smoke,0);
  assert(spent>0 && spent<=2 && s.smoke.length===spent,'screen withdrawal and debit actual grenades');
  const moved=men.map((u,i)=>Math.hypot(u.x-old[i][0],u.y-old[i][1]));
  assert.equal(moved.filter(d=>d>.1).length,5);
  run(s,3);
  const first=men.map(u=>[u.x,u.y]);
  run(s,3);
  men.forEach((u,i)=>{
    if (moved[i]>.1) {
      assert.deepEqual([u.x,u.y],first[i]);
      assert.equal(u.facing,Math.atan2(zone.y-u.y,zone.x-u.x));
    } else assert(Math.hypot(u.x-first[i][0],u.y-first[i][1])>1,'watchers now walk');
  });
  assert(Math.max(...moved)<4,'walk slowly');
  const copy=JSON.parse(JSON.stringify(s));
  cmd(copy,'blue','plan',{zone:0,action:'haltRetreat'});
  assert(copy.units.every(u=>!u.order) && !copy.plans[0].withdrawal);
  cmd(copy,'blue','plan',retreat);
  cmd(copy,'blue','stop',{groups:[String(men[0].squad)]});
  run(copy,15);
  assert(copy.units.every(u=>!u.order),'stop overrides scheduled departures');
  run(s,330);
  assert(men.every(u=>!inZone(zone,u.x,u.y) && !u.order));
  assert.equal(withdrawalStatus(s,z.withdrawal).arrived,9);
  const gaps=men.flatMap(a=>men.filter(b=>b!==a).map(b=>Math.hypot(b.x-a.x,b.y-a.y)));
  assert(Math.min(...gaps)>6.5 && Math.max(...gaps)>25,'spread across the rally area');
}
console.log('Defender-only retreat, staged departures, halt, direct orders and rally OK');
