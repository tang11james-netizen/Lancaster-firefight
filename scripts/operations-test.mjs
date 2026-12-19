import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, findPath, trapCell } from '../public/src/sim/terrain.js';
import { controlRate, invasionStep } from '../public/src/sim/invasion.js';
import { behindBags, idleTruck } from '../public/src/sim/operations.js';
import { inZone } from '../public/src/sim/zones.js';
import { defenderCount, heldDefenders, OBJECTIVE_LIMIT, DEFENDER_LIMIT } from '../public/src/sim/capacity.js';
import * as G from '../public/src/sim/game.js';

const map = osmToGameMap(makeFixture(),FIXTURE_BBOX);
map.buildings = [{type:'house',levels:3,poly:[[0,12],[28,12],[28,32],[0,32],[0,12]]}];
for (const key of ['hedges','woods','trees','water','rivers','fences','railFences']) map[key] = [];
const terrain = buildTerrain(map), ctx = {map,terrain};
const box = x => [[x-65,-65],[x+65,-65],[x+65,65],[x-65,65]];
const start = () => {
  const s = G.createGame(map,terrain,{muster:true, prep:0,redArmy:{rifle:1}});
  s.paused=false;
  s.invasion.noEntry=[];
  for (let i=0;i<2;i++) {
    const x = i*150;
    Object.assign(s.invasion.objectives[i],{x,y:0,poly:box(x),holes:[],drop:{x,y:0}});
  }
  for (const u of s.units) Object.assign(u,{x:375,y:-300,ammo:0,frags:0,grenades:0,building:null});
  Object.assign(s.sides.blue.base,{x:-135,y:0});
  Object.assign(s.sides.blue.warehouse,{x:-80,y:-90});
  return s;
};
const run = (s,sec) => { for(let i=0;i<20*sec;i++) G.step(s,ctx); };
const send = (s,type,fields={}) => G.applyCommand(s,ctx,{team:'blue',type,zone:0,...fields});
const buy = (s,item) => {
  const n=s.units.length;
  send(s,'buy',{at:'base',item});
  return s.units.slice(n);
};
{
  const s=start(), initial=s.units.length;
  s.paused=true;
  const deploy={at:'objective-1',item:'rifle',x:-20,y:-15};
  send(s,'buy',{...deploy,team:'red'});
  send(s,'buy',{...deploy,x:90});
  send(s,'buy',{...deploy,x:12,y:17}); // inside a house
  assert.equal(s.units.length,initial);
  assert.equal(G.fundsLeft(s,'blue'),70e6);
  send(s,'buy',deploy);
  const squad=s.units.slice(initial);
  assert.equal(squad.length,9);
  assert(squad.every(u=>Math.hypot(u.x+20,u.y+15)<20 && u.ammo>0));
  send(s,'buy',{at:'objective-1',item:'l118'});
  assert.equal(G.fundsLeft(s,"blue"),67.5e6);
  assert.equal(s.units.find(u=>u.kind==='gun').cargo,0);
  assert.deepEqual(s.units.find(u=>u.kind==='truck').loads,[]);
  const line=[[-20,-15],[-8,-15]], plan={action:'build',what:'wire',line};
  send(s,'plan',{...plan,team:'red'});
  send(s,'plan',{...plan,line:[[50,-15],[75,-15]]});
  send(s,'plan',{...plan,action:'setup'}); // obsolete instant construction command
  assert.equal(s.plans[0].jobs.length,0);
  for (const what of ['wire','sandbags','mines','traps']) {
    send(s,'plan',{...plan,what,line:['mines','traps'].includes(what)?[[-9,-8]]:line});
    assert.equal(s[what].length,0);
  }
  assert.equal(s.plans[0].jobs.length,4);
  assert(s.plans[0].jobs.every(j=>j.status==='Waiting'));
  assert.equal(G.fundsLeft(s,"blue"),67.5e6);
  const n=s.units.length;
  s.paused=false; run(s,2); s.paused=true;
  const funds=G.fundsLeft(s,'blue');
  send(s,'buy',deploy);
  send(s,'plan',{action:'remove',id:s.plans[0].jobs[0].id});
  assert.equal(s.units.length,n);
  assert.equal(s.plans[0].jobs.length,3);
  assert.equal(G.fundsLeft(s,'blue'),funds);
  for (const what of ['wire','sandbags','mines','traps']) assert.equal(s[what].length,0);
}
{
  const s=start(), o=s.invasion.objectives[0];
  s.paused=true;
  const deploy=item=>send(s,'buy',{at:'objective-1',item});
  // Dec 18 (Yusuf): 48 defenders at most in one objective, 75 in all of them together
  assert.equal(OBJECTIVE_LIMIT,48); assert.equal(DEFENDER_LIMIT,75);
  for (let i=0;i<4;i++) deploy('rifle');
  deploy('hmg_team'); deploy('sniper_team'); deploy('medic');
  assert.equal(defenderCount(s,o),43);
  const budget=G.fundsLeft(s,'blue');
  deploy('rifle');
  assert.equal(G.fundsLeft(s,'blue'),budget);
  deploy('medic'); deploy('cram'); deploy('truck');
  assert.equal(defenderCount(s,o),48,'Opening dismounts count, cab passengers do not');
  deploy('hmg_team');
  assert.equal(defenderCount(s,o),48,'full: no room for two more');
  assert(s.units.some(u=>u.kind==='truck' && !u.fixedGun));
  for (let i=0;i<49;i++) send(s,'plan',{action:'post',x:-40+i%10*4,y:-40+Math.floor(i/10)*4,floor:0});
  assert.equal(s.plans[0].posts.length,48);
  send(s,'plan',{action:'post',zone:1,x:160,y:0,floor:0});
  assert.equal(s.plans[1].posts.length,1);
}
{
  const s=start(), [o,second]=s.invasion.objectives;
  s.invasion.objectives.length=s.plans.length=2;
  const troops=Array.from({length:8},()=>buy(s,'rifle')).flat().concat(buy(s,'medic'),buy(s,'hmg_team'),buy(s,'sniper_team')), v=buy(s,'truck')[0];
  for (const u of troops.slice(0,48)) Object.assign(u,{x:1,y:-30,building:null,atBase:false});
  for (const u of troops.slice(48,75)) Object.assign(u,{x:150,y:-30,building:null,atBase:false});
  const [walker,...riders]=troops.slice(75);
  Object.assign(walker,{x:-65.02,y:-30,building:null,order:{kind:'move',x:-45,y:-30,floor:0,building:null,mode:'normal'},path:[[-45,-30,0]]});
  Object.assign(v,{x:0,y:-30});
  for (const u of riders) Object.assign(u,{ride:v.id,mounted:true,x:v.x,y:v.y});
  run(s,0.5);
  assert.equal(defenderCount(s,o),48); assert.equal(heldDefenders(s),75);
  assert(walker.x<-65 && walker.order,'A full objective holds walkers at the boundary');
  Object.assign(troops[0],{x:150,y:-30});
  run(s,0.5);
  assert.equal(defenderCount(s,second),28); assert.equal(defenderCount(s,o),47);
  assert(walker.x<-65 && walker.order,'Room in this objective, but all the objectives together are full');
  Object.assign(troops[1],{x:400,y:-30});
  run(s,0.5);
  assert(walker.x>-65,'Pending move resumes when a place opens');
  assert.equal(defenderCount(s,o),47); assert.equal(heldDefenders(s),75);
  const unload=()=>send(s,'unload',{groups:[String(v.squad)]});
  troops[2].alive=false;
  unload();
  assert(riders.every(u=>u.mounted),'No partial delivery');
  troops[3].alive=false; troops[4].alive=false;
  unload();
  assert(riders.every(u=>!u.mounted));
  assert.equal(defenderCount(s,o),47); assert.equal(heldDefenders(s),75);
}
{
  const s=start(), o=s.invasion.objectives[0];
  s.invasion.objectives.length=s.plans.length=2;
  const v=buy(s,'truck')[0], incoming=buy(s,'rifle');
  const here=Array.from({length:4},()=>buy(s,'rifle')).flat().concat(buy(s,'medic'),buy(s,'hmg_team'),buy(s,'sniper_team'));
  for (const u of here) Object.assign(u,{x:-10,y:-30,building:null,atBase:false});
  const dispatch=()=>send(s,'dispatch',{truck:v.id,cargo:'troops',squad:incoming[0].squad});
  dispatch();
  assert(!v.trip,'Cannot dispatch a squad of nine to five spaces');
  send(s,'pickupSoldiers',{truck:v.id,group:String(incoming[0].squad)});
  assert(v.trip);
  send(s,'dropSoldiers',{truck:v.id,x:10,y:-25});
  assert(!v.trip.drop,'Check capacity even before boarding');
  send(s,'stop',{groups:[String(v.squad)]});
  for (const u of here.slice(0,4)) u.x=-80;
  dispatch();
  for (let i=0;i<2000 && v.trip?.phase!=='Delivering';i++) G.step(s,ctx);
  assert.equal(v.trip.phase,'Delivering');
  for (const u of here.slice(0,2)) u.x=10; // Only seven places remain by the time the truck arrives.
  for (let i=0;i<3000 && v.trip;i++) G.step(s,ctx);
  assert(!v.trip && G.ridersOf(s,v).length===9);
  assert.equal(defenderCount(s,o),41);
  for (const u of here.slice(0,2)) u.x=-80;
  send(s,'unload',{groups:[String(v.squad)]});
  assert.equal(defenderCount(s,o),48);
}
{
  const s=start();
  assert.equal(s.invasion.limit,7200);
  s.time=35*60; invasionStep(s,0.05);
  assert(!s.winner);
  s.time=7199.99; invasionStep(s,0.05);
  assert(!s.winner);
  s.time=7200; invasionStep(s,0.05);
  assert.equal(s.winner,'blue');
}
{
  const s=start(), red=s.units.slice(), blue=buy(s,'rifle'), truck=buy(s,'truck')[0];
  const enter = u => Object.assign(u,{x:10,y:0,building:null});
  enter(truck); enter(red[0]); enter(blue[0]); enter(blue[1]); blue[1].mounted=true;
  invasionStep(s,2);
  assert.equal(s.inv.def,1); assert.equal(s.inv.att,1); assert.equal(s.inv.hold,0);
  enter(red[1]); invasionStep(s,2); assert(s.inv.hold>0);
  const progress=s.inv.hold;
  blue[1].mounted=false; invasionStep(s,1); assert.equal(s.inv.hold,progress);
  enter(blue[2]); invasionStep(s,1); assert(s.inv.hold<progress);
  assert(controlRate(4,1)>controlRate(2,1));
  assert.equal(controlRate(4,2), controlRate(2,1));
  assert.equal(controlRate(4,2), -controlRate(2,4));
  assert.equal(controlRate(2,1), 0.5);
  for (const u of red) enter(u);
  for(let n=0;n<400 && !s.inv.cur;n++) invasionStep(s,0.05);
  assert.equal(s.inv.cur,1,'captured with surviving defenders');
}
{
  const s=start();
  const post={action:'post',x:10,y:20,floor:2,face:1};
  send(s,'plan',{...post,team:'red'}); send(s,'plan',{...post,floor:3}); send(s,'plan',{...post,x:180});
  assert.equal(s.plans[0].posts.length,0);
  send(s,'plan',post); send(s,'plan',{...post,floor:0});
  const [p,q]=s.plans[0].posts;
  run(s,1); assert(!p.unit);
  const men=buy(s,'rifle');
  for(const m of men) Object.assign(m,{x:0,y:0,building:null});
  run(s,45);
  const occupant = p => men.find(u=>u.id===p.unit);
  assert(occupant(p) && occupant(q));
  assert.equal(occupant(p).floor,2); assert.equal(occupant(q).floor,0);
  assert.equal(occupant(p).facing,1);
  assert(men.every(u=>u.building===0),'reserves indoors');
  assert.equal(new Set(men.map(u=>u.x+' '+u.y+' '+u.floor)).size,men.length,'one place per reserve');
  const a=occupant(p), b=occupant(q);
  a.hp=20; b.alive=false; run(s,40);
  assert(occupant(p) && occupant(p)!==a && occupant(p).floor===2);
  assert(occupant(q) && occupant(q)!==b && occupant(q).floor===0);
  assert.equal(a.floor,0,'injured soldier leaves upper post');
  send(s,'plan',{action:'remove',id:p.id}); assert.equal(s.plans[0].posts.length,1);
}
{
  const wing={...map,buildings:[{levels:3,type:'house',poly:[[0,0],[48,0],[48,48],[36,48],[36,12],[12,12],[12,48],[0,48],[0,0]]}]};
  const t=buildTerrain(wing);
  const path=findPath(t,5,40,43,40,[0],{indoor:0});
  assert(path?.length && path.some(p=>p[1]<12),'route follows the connected wings');
  let [a,b]=[5,40];
  for (const [x,y] of path) {
    for (let i=0;i<=40;i++) assert.equal(G.buildingAt(t,a+(x-a)*i/40,b+(y-b)*i/40),0);
    a=x; b=y;
  }
}
{
  const s=start(), men=buy(s,'rifle'), medics=buy(s,'medic');
  for (const [i,u] of [...men,...medics].entries()) Object.assign(u,{x:3+i,y:18,floor:1,building:0,atBase:false});
  const post=(slot,x,floor=1)=>send(s,'plan',{action:'post',slot,x,y:20,floor,building:0});
  post('guard',3); post('reserve',13); post('medic',17); post('guard',3,2);
  post('reserve',-5); post('unknown',14);
  const z=s.plans[0], [guard,spare,station,upstairs]=z.posts;
  assert.equal(z.posts.length,4);
  const byId=id=>s.units.find(u=>u.id===id);
  send(s,'plan',{action:'kit',post:guard.id,kit:'sniper'});
  run(s,22);
  const hurt=byId(guard.unit), next=byId(spare.unit), medic=byId(station.unit);
  assert(medic?.medic && next && hurt);
  assert.equal(hurt.weapon,'sniper');
  assert.equal(byId(upstairs.unit).floor,2);
  const change=kit=>send(s,'plan',{action:'kit',unit:next.id,kit});
  send(s,'plan',{action:'kit',unit:next.id,kit:'sniper',team:'red'});
  assert.notEqual(next.weapon,'sniper');
  change('antiTank'); assert(next.at);
  next.at.n=0; change('rifle'); change('antiTank');
  assert.equal(next.at.n,0,'changing roles cannot refill supplies');
  hurt.hp=31;
  run(s,2);
  assert.equal(guard.unit,next.id,'local reserve takes the post');
  assert.equal(next.weapon,'sniper');
  assert.equal(hurt.patientOf,medic.id);
  let dragged=false;
  for (let i=0;i<90*20;i++) {
    G.step(s,ctx);
    if (medic.rescue?.phase==='drag' && hurt.x>6) {
      dragged=true;
      assert(Math.hypot(hurt.x-medic.x,hurt.y-medic.y)<1);
      assert.equal(hurt.floor,1);
    }
  }
  assert(dragged,'medic physically brings the casualty to the medical post');
  assert.equal(hurt.hp,G.MEDIC.cap);
  assert(!hurt.patientOf && !medic.rescue);
  assert(Math.hypot(hurt.x-station.x,hurt.y-station.y)<1);
  assert.equal(guard.unit,next.id);
  next.hp=10; run(s,2); assert(next.patientOf);
  medic.alive=false; run(s,0.15); assert(!next.patientOf);
}
{
  const s=start(), eng=buy(s,'engineer'), v=buy(s,'truck')[0], z=s.plans[0];
  for (const u of eng) Object.assign(u,{x:-12,y:-20,building:null});
  const draw={action:'build',what:'traps',line:[[-20,-20]]};
  s.paused=true;
  send(s,'plan',{...draw,team:'red'});
  send(s,'plan',{...draw,line:[[90,-20]]});
  send(s,'plan',{...draw,line:[[-30,-20],[20,-20]]}); // drags cannot place traps
  assert.equal(z.jobs.length,0);
  send(s,'plan',draw);
  send(s,'plan',draw);
  send(s,'plan',{...draw,line:[[-8,-20]]});
  assert.deepEqual(z.jobs.map(j=>j.tasks.map(t=>t.p)),[[[-20,-20]],[[-8,-20]]]);
  send(s,'plan',{action:'erase',line:[[-8,-20]],radius:2});
  assert.equal(z.jobs.length,1);
  send(s,'plan',{...draw,line:[[-8,-20]]});
  s.paused=false;
  s.crates.push({id:s.nextId++,team:'blue',x:-12,y:-20,...G.makeLoad('supplies')});
  run(s,3);
  assert(!s.traps.length && !trapCell(terrain,terrain.at(-20,-20)));
  send(s,'dispatch',{truck:v.id,cargo:'supplies',ammo:'traps'});
  run(s,220);
  assert.equal(s.traps.length,2,JSON.stringify([z.jobs,s.log.slice(-4)]));
  assert.equal(s.crates.find(c=>c.ammo==='traps').n,8);
  assert(z.jobs.every(j=>j.status==='Built'));
  send(s,'plan',{action:'erase',line:[[-8,-20]],radius:2});
  assert.equal(s.traps.length,2);
  assert(trapCell(terrain,terrain.at(-20,-20)));
  assert(findPath(terrain,-30,-20,-20,-20,[]) && !findPath(terrain,-30,-20,-20,-20,[],{vehicle:true}));
  const cells=findPath(terrain,-30,-20,35,-20,[],{vehicle:true,cells:true});
  assert(cells && cells.every(([i,layer])=>!trapCell(terrain,i,layer)));
  assert(G.cleanLine([[1,0],[3.5,0],[4.75,0]]),'keep a short final stroke');
}
for (const item of ['truck','tank']) {
  const s=start(), v=buy(s,item)[0];
  Object.assign(v,{x:-45,y:-37,facing:0});
  send(s,'squadMove',{groups:[String(v.squad)],x:40,y:-37});
  assert(v.path.length);
  s.traps.push({id:s.nextId++,team:'blue',x:0,y:-37});
  for (let i=0;i<20*100 && v.order;i++) {
    G.step(s,ctx);
    assert(!trapCell(terrain,terrain.at(v.x,v.y),v.layer),'an old route cannot drive over a new trap');
  }
  assert(v.x>25,JSON.stringify([item,v.x,v.y,s.log.slice(-2)]));
}
{
  const s=start(), z=s.plans[0];
  const draw=(what,line)=>send(s,'plan',{action:'build',what,line});
  const erase=(line,extra={})=>send(s,'plan',{action:'erase',line,radius:2,...extra});
  draw('wire',[[-30,-20],[15,-20]]);
  draw('sandbags',[[-24,-30],[-12,-30]]);
  draw('mines',[[-25,-10]]);
  erase([[-8,-20]],{team:'red'}); erase([[-8,-20]],{zone:1});
  assert.equal(z.jobs[0].tasks.length,3);
  erase([[-8,-20]]);
  assert.deepEqual(z.jobs[0].tasks.map(t=>t.a[0]),[-30,0]);
  erase([[-25,-10],[-22,-30],[-14,-30]]);
  assert.equal(z.jobs.length,1);
  erase([[-20,-30],[-29,-20],[2,-20]]);
  assert.equal(z.jobs.length,0);
}
{
  const s=start(), eng=buy(s,'engineer');
  for (const u of eng) Object.assign(u,{x:-19,y:-12,building:null});
  send(s,'plan',{action:'build',what:'wire',line:[[-30,-15],[15,-15]]});
  s.crates.push({id:s.nextId++,team:'blue',x:-19,y:-12,...G.makeLoad('supplies')});
  run(s,1);
  const job=s.plans[0].jobs[0];
  assert(job.squad);
  send(s,'plan',{action:'erase',line:[[-9,-15]],radius:2});
  assert.equal(job.tasks.length,2);
  run(s,6);
  assert(job.tasks.some(t=>t.s===1));
  send(s,'plan',{action:'erase',line:[[-25,-15],[6,-15]],radius:2});
  assert.equal(job.tasks.length,2,'leave claimed pieces with their workers');
  run(s,100);
  assert.equal(job.status,'Built');
  assert.equal(s.wire.length,2);
}
{   // Dec 17 (Yusuf): every engineer builds while there is work; out of supplies, they take cover inside
  const setup=(metres)=>{
    const s=start(), eng=[...buy(s,'engineer'),...buy(s,'engineer')];
    for (const u of eng) Object.assign(u,{x:-19,y:-12,building:null,order:null,path:[]});
    for (const y of [-40,-48,-56]) send(s,'plan',{action:'build',what:'wire',line:[[-60,y],[40,y]]});
    const k={id:s.nextId++,team:'blue',x:-19,y:-12,...G.makeLoad('supplies')}; k.n=10*metres; s.crates.push(k);
    return {s,eng};
  };
  let {s,eng}=setup(600);
  run(s,3);
  const working=eng.filter(u=>u.work).length;
  console.log('engineers building:',working,'of',eng.length);
  assert(working>=eng.length-1,'both engineer squads build');
  ({s,eng}=setup(60));
  run(s,30);
  assert(!s.crates.some(c=>c.ammo==='supplies'),'the crate ran out');
  const idle=eng.filter(u=>u.alive && !u.work), inside=idle.filter(u=>u.building!=null || u.order?.engCover).length;
  console.log('out of wire: idle engineers inside or going in:',inside,'of',idle.length);
  assert(idle.length>=10 && inside===idle.length,'out of supplies they take cover inside');
}
{
  const s=start(), eng=buy(s,'engineer');
  for(const what of ['sandbags','wire','mines']) send(s,'plan',{action:'build',what,line:[[-20,-15],[-8,-15]]});
  send(s,'plan',{action:'build',what:'mines',line:[[-9,-8]]});
  assert.equal(s.plans[0].jobs[3].tasks.length,1);
  run(s,2);
  assert(s.plans[0].jobs.every(j=>!j.squad));
  for(const u of eng) Object.assign(u,{x:-23,y:-10,building:null});
  run(s,2); assert(s.plans[0].jobs.slice(0,2).every(j=>!j.squad),'walls wait for supplies');
  assert(s.plans[0].jobs.some(j=>j.what==='mines' && j.squad),'engineers can start with carried mines');
  for(const ammo of ['supplies','mines']) s.crates.push({id:s.nextId++,team:'blue',x:-19,y:-12,...G.makeLoad(ammo)});
  s.crates.find(k=>k.ammo==='supplies').n=20;
  run(s,50);
  assert(s.plans[0].jobs[0].tasks.length,'partial delivery leaves work outstanding');
  s.crates.push({id:s.nextId++,team:'blue',x:-19,y:-12,...G.makeLoad('supplies')});
  run(s,180);
  assert.equal(s.sandbags.reduce((sum,w)=>sum+Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]),0),12);
  assert(s.plans[0].jobs.every(j=>j.status==='Built'),JSON.stringify(s.plans[0]));
  assert(s.wire.length && s.mines.length && s.sandbags.length);
  assert(behindBags(s,{x:-18,y:-14},{x:-18,y:-30}));
  assert(!behindBags(s,{x:-18,y:-14},{x:-18,y:0}));
}
{
  const s=start(), v=buy(s,'truck')[0], men=buy(s,'rifle');
  for (const [i,u] of men.entries()) Object.assign(u,{x:15+i,y:-32,atBase:false,building:null});
  const pickup={truck:v.id,group:String(men[0].squad)}, dest={truck:v.id,x:115,y:-36};
  send(s,'pickupSoldiers',{...pickup,team:'red'}); assert(!v.trip);
  send(s,'pickupSoldiers',{...pickup,group:String(s.units[0].squad)}); assert(!v.trip);
  send(s,'pickupSoldiers',pickup);
  assert(v.trip && men.every(u=>u.pickup===v.id));
  send(s,'stop',{groups:[String(v.squad)]});
  assert(!v.trip && !men.some(u=>u.pickup));
  v.loads=[G.makeLoad('infantry')];
  send(s,'pickupSoldiers',pickup);
  send(s,'dropSoldiers',{...dest,x:NaN});
  s.invasion.noEntry=[box(350)];
  send(s,'dropSoldiers',{...dest,x:350});
  assert(!v.trip.drop,'reject invalid and restricted destinations');
  send(s,'dropSoldiers',dest);
  assert(v.trip.drop);
  s.inv.cur=1; // map destinations are independent of the active objective
  run(s,180);
  assert(idleTruck(s,v,'blue'),JSON.stringify(s.log.slice(-6)));
  assert.equal(v.loads.length,1);
  assert(men.every(u=>!u.pickup && !u.mounted && !u.ride && Math.hypot(u.x-dest.x,u.y-dest.y)<45),JSON.stringify(men.map(u=>Math.round(Math.hypot(u.x-dest.x,u.y-dest.y)))));
  { const d=men.map(a=>Math.min(...men.filter(b=>b!==a).map(b=>Math.hypot(a.x-b.x,a.y-b.y)))); assert(Math.min(...d)>2.5,"dropped-off men spread out: "+d.map(Math.round)); }
}
{
  const s=start(), v=buy(s,'truck')[0], men=buy(s,'rifle');
  const squad=String(men[0].squad);
  for (const [i,u] of men.entries()) Object.assign(u,{x:8+i,y:18,building:0,floor:2,atBase:false});
  v.loads=[G.makeLoad('infantry'),G.makeLoad('infantry')];
  send(s,'pickupSoldiers',{truck:v.id,group:squad}); assert(!v.trip);
  send(s,'pickupSoldiers',{truck:v.id,group:squad+'A'}); assert(v.trip);
  run(s,130);
  const riders=G.ridersOf(s,v);
  assert(!v.trip && riders.length===5 && riders.every(u=>u.fireteam==='A'),JSON.stringify(s.log.slice(-6)));
  send(s,'dropSoldiers',{truck:v.id,x:70,y:-25});
  run(s,150);
  assert(idleTruck(s,v,'blue') && v.loads.length===2);
  assert(riders.every(u=>!u.ride && Math.hypot(u.x-70,u.y+25)<45));
}
{
  const s=start(), v=buy(s,'truck')[0], men=buy(s,'rifle');
  const order = (cargo,fields) => send(s,'dispatch',{truck:v.id,cargo,...fields});
  order('supplies',{ammo:'supplies'}); assert.equal(v.trip.from.x,s.sides.blue.warehouse.x);
  order('troops',{squad:men[0].squad}); assert.equal(v.trip.type,'supplies');
  run(s,160);
  assert(idleTruck(s,v,'blue'),JSON.stringify(v.trip));
  assert(s.crates.length && inZone(s.invasion.objectives[0],s.crates[0].x,s.crates[0].y),JSON.stringify(s.log.slice(-5)));
  const crate=s.crates[0]; crate.n=53;
  order('transfer',{source:0,zone:1,crate:crate.id}); assert.equal(crate.reserved,v.id);
  send(s,'stop',{groups:[String(v.squad)]}); assert(!crate.reserved && !v.trip);
  order('transfer',{source:0,zone:1,crate:crate.id}); run(s,140);
  assert.equal(s.crates.length,1); assert.equal(s.crates[0].n,53);
  assert(inZone(s.invasion.objectives[1],s.crates[0].x,s.crates[0].y));
  order('troops',{squad:men[0].squad});
  assert.equal(v.trip.from.x,s.sides.blue.base.x); run(s,240);
  assert(men.every(u=>!u.mounted && !u.pickup && inZone(s.invasion.objectives[0],u.x,u.y)),JSON.stringify(s.log.slice(-6)));
}
{
  const s=start(), v=buy(s,'truck')[0], squad=buy(s,'rifle')[0].squad;
  send(s,'dispatch',{truck:v.id,cargo:'troops',squad});
  assert(s.units.some(u=>u.pickup===v.id));
  s.inv.cur=1; run(s,1);
  assert(!v.trip && !s.units.some(u=>u.pickup===v.id),'lost objective cancels pending troop collection');
  send(s,'plan',{action:'post',x:10,y:20,floor:0});
  assert.equal(s.plans[0].posts.length,0);
}
{
  const s=start(), g=buy(s,'l118')[0], truck=s.units.find(u=>u.id===g.transport), spare=buy(s,'truck')[0];
  assert(truck && truck.fixedGun===g.id && !idleTruck(s,truck,'blue'));
  run(s,35); truck.alive=false;
  send(s,'squadMove',{groups:[String(g.squad)],x:0,y:0});
  assert(!g.towTruck && !spare.towGun && !g.order);
  send(s,'supply',{groups:[String(spare.squad)],ammo:'he',x:g.x,y:g.y});
  assert(spare.run,'ordinary trucks still supply an immobilised gun');
  const money=G.fundsLeft(s,'blue');
  send(s,'replaceTruck',{gun:g.id}); assert(g.transport!==truck.id && g.transport!==spare.id);
  assert.equal(G.fundsLeft(s,'blue'),money-1000000);
  Object.assign(g,{x:0,y:0});
  G.crewOf(s,g).forEach(u=>u.alive=false);
  send(s,'replaceCrew',{gun:g.id}); send(s,'replaceCrew',{gun:g.id});
  assert.equal(G.crewOf(s,g).filter(u=>u.alive).length,6);
  assert.equal(G.fundsLeft(s,'blue'),money-1375000);
  assert.equal(s.units.find(u=>u.id===g.transport).trip.crewGun,g.id);
  let rode=false;
  for(let i=0;i<150;i++) {
    run(s,1);
    if (G.crewOf(s,g).some(c=>c.alive && c.ride===g.transport)) rode=true;
  }
  assert(rode && G.crewWork(s,g)>0,'new crew rode in assigned truck and joined unit');
  G.crewOf(s,g).forEach(u=>u.alive=false);
  const enemy=s.units.find(u=>u.team==='red');
  Object.assign(enemy,{x:g.x,y:g.y,building:null});
  run(s,6); assert.equal(g.team,'red');
  send(s,'replaceCrew',{gun:g.id}); assert.equal(G.crewWork(s,g),0);
  assert.equal(G.groupOwner(s,String(g.squad)),'red');
}
{
  const s=start(), g=buy(s,'cram')[0], v=s.units.find(u=>u.id===g.transport);
  assert(v.fixedGun===g.id && v.loads[0].ammo==='cram');
  send(s,'dispatch',{truck:v.id,cargo:'supplies',ammo:'supplies'});
  assert(!v.trip);
  send(s,'supply',{groups:[String(v.squad)],ammo:'supplies',x:g.x,y:g.y});
  assert(!v.run);
  send(s,'supply',{groups:[String(v.squad)],ammo:'cram',x:g.x,y:g.y});
  assert(v.run);
  run(s,45);
  assert(!v.run && s.crates.some(k=>k.ammo==='cram'));
}
console.log('48-per-objective / 75-in-all defender limits, reinforcements and point traps with physical crate delivery OK');
console.log('Floor posts, individual kits, reserves, medic rescues and vehicle barriers OK');
console.log('120-minute clock, capture, posts, reserves, blueprint erasure, passenger trips, transfers and crew replacement OK');
