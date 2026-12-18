import {suggestRally} from '../public/src/sim/withdrawal.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { openingPins, roadPin } from '../public/src/sim/attack.js';
import { createGame, DEFAULT_ARMY, step, applyCommand, buildingAt } from '../public/src/sim/game.js';
import { buildTerrain, findPath } from '../public/src/sim/terrain.js';
import { setupInvasion, CANDIDATES, inNoEntry } from '../public/src/sim/invasion.js';
import { inZone } from '../public/src/sim/zones.js';
import { defenderCount, OBJECTIVE_LIMIT } from '../public/src/sim/capacity.js';
const map = JSON.parse(readFileSync(new URL('../public/data/lancaster.json',import.meta.url)));
const t = buildTerrain(map), total = CANDIDATES.reduce((n,a)=>n+a.length,0);
const sites = new Map();
for (let i = 0; i < Math.max(...CANDIDATES.map(a=>a.length)); i++) {
  let k = 0;
  const v = setupInvasion({}, map, () => i / CANDIDATES[k++].length, t);
  for (const o of v.objectives) sites.set(o.name, o);
}
assert.equal(sites.size, total);
const game = createGame(map,t,{muster:true, prep:0}), ctx = {map,terrain:t};
const {base, warehouse} = game.sides.blue;
assert(Math.hypot(warehouse.x-base.x,warehouse.y-base.y) > base.r + warehouse.r);
for (const o of sites.values()) {
  assert(o.drop && inZone(o,o.drop.x,o.drop.y), o.name);
  const xs=o.poly.map(p=>p[0]),ys=o.poly.map(p=>p[1]);
  const [a,b]=t.toCell(Math.min(...xs),Math.min(...ys)),[c,d]=t.toCell(Math.max(...xs),Math.max(...ys));
  let upstairs;
  for(let y=b;y<=d && !upstairs;y++) for(let x=a;x<=c;x++) {
    const [px,py]=t.cellCentre(x,y), id=buildingAt(t,px,py);
    if (id!=null && map.buildings[id].levels>1 && inZone(o,px,py)) {
      upstairs={building:id,x:px,y:py}; break;
    }
  }
  assert(upstairs,'Upstairs position at '+o.name);
  const s=JSON.parse(JSON.stringify(game));
  s.invasion.objectives[o.n-1]=o;
  const point=suggestRally(s,ctx,o.n-1);
  assert(point && !inZone(o,point.x,point.y), 'reachable rally point for '+o.name);
  applyCommand(s,ctx,{type:'plan',action:'post',zone:o.n-1,team:'blue',slot:'reserve',floor:1,...upstairs});
  assert.equal(s.plans[o.n-1].posts[0]?.building,upstairs.building,o.name);
  const path = findPath(t,warehouse.x,warehouse.y,o.drop.x,o.drop.y,[],{vehicle:true});
  assert(path?.length, 'Warehouse route to ' + o.name);
  assert(!path.some(([x,y]) => inNoEntry(game,ctx,x,y)), 'Forbidden route to ' + o.name);
}
console.log(total,'sites with upstairs posts, warehouse routes and in-zone drop points');

// Exercise the suggested pins and physical pickup journeys on the bundled map.
const start = createGame(map,t,{muster:true, prep:0, redArmy:{}});
const firstSites=[...sites.values()].filter(o=>o.n===1);
assert.equal(firstSites.length,CANDIDATES[0].length);
for (const o of firstSites) {
  const s=JSON.parse(JSON.stringify(start));
  s.invasion.objectives[0]=o;
  for (const [item,n] of Object.entries(DEFAULT_ARMY)) for(let i=0;i<n;i++)
    applyCommand(s,ctx,{type:'buy',team:'blue',at:'objective-1',item});
  assert.equal(s.squads.length,8,'Opening deployment at '+o.name);
  assert(Math.abs(s.musters.blue.money-44)<1e-9);
  assert(s.units.every(u=>inZone(o,u.x,u.y)),o.name);
  assert(s.units.filter(u=>u.kind==='truck').every(u=>!u.loads.length));
  for (let i=DEFAULT_ARMY.l118;i<8;i++)
    applyCommand(s,ctx,{type:'buy',team:'blue',at:'objective-1',item:'l118'});
  // Dec 18: no more than 50 defenders in the objective, so the gun crews stop fitting before 8 guns
  const guns=s.units.filter(u=>u.wpn==='l118' && u.kind==='gun').length;
  assert(guns>DEFAULT_ARMY.l118 && guns<8 && defenderCount(s,o)<=OBJECTIVE_LIMIT,'Crowded deployment at '+o.name);
  assert(Math.abs(s.musters.blue.money-(44-(guns-DEFAULT_ARMY.l118)*1.5))<1e-9,'Rejected deployments are free');
  assert(s.units.every(u=>inZone(o,u.x,u.y)),o.name);
}
console.log(firstSites.length,'opening defender deployments OK');
const pins = openingPins(start,ctx);
assert(pins.length>1);
for (const p of pins) {
  const s=JSON.parse(JSON.stringify(start));
  for (const [item,n] of Object.entries(DEFAULT_ARMY)) for(let i=0;i<n;i++)
    applyCommand(s,ctx,{type:'buy',team:'red',at:'road',item,...p});
  assert.equal(s.squads.length,8, 'Quick start fits at '+JSON.stringify(p));
  assert(s.units.every(u=>inNoEntry(s,ctx,u.x,u.y) && t.carRoad[t.at(u.x,u.y)]));
}
for (const o of sites.values()) {
  const s=JSON.parse(JSON.stringify(start));
  s.inv.cur=1; s.tick=1; s.paused=false;
  s.invasion.objectives[0]={...o,n:1};
  const send=(type,fields)=>applyCommand(s,ctx,{team:'red',type,zone:0,...fields});
  let p;
  for (let d=80; d>0 && !p; d-=20) for (let j=0;j<16 && !p;j++) {
    const a=j*Math.PI/8;
    p=roadPin(s,ctx,o.drop.x+d*Math.cos(a),o.drop.y+d*Math.sin(a),0);
  }
  assert(p,'Army base road at '+o.name);
  send('armyBase',p);
  send('buy',{at:'army-1',item:'truck'});
  const truck=s.units[0];
  assert.equal(truck?.kind,'truck',o.name);
  send('collectSupplies',{truck:truck.id,ammo:'infantry'});
  for(let i=0;i<20*180 && truck.run;i++) step(s,ctx);
  assert(truck.loads.length===1 && inZone(o,truck.x,truck.y),'Supply pickup at '+o.name);
}
console.log(pins.length,'protected road pins and', sites.size, 'captured objective pickups OK');

// Dec 16 (Yusuf): defending alone, the attacking AI buys after preparation at its base and on roads over the north
// edge, then goes for Objective 1 (here undefended, so it takes it).
{
  const s = createGame(map,t,{muster:true, ai:true, seed:7}); assert(!s.paused);
  const { aiEntries, aiStep, approachRisk } = await import('../public/src/sim/redai.js');
  const entries = aiEntries(s,ctx), o = s.invasion.objectives[0];
  assert(entries.length >= 3 && entries.every(e => e.y > map.bounds.minY + 20), 'roads in over the north edge');
  assert(!s.units.some(u=>u.team==='red'), 'no attackers before they buy');
  while (s.time < s.invasion.prep) step(s,ctx);
  const red = s.units.filter(u=>u.team==='red');
  assert(red.length > 30 && red.some(u=>u.kind==='tank'), 'first wave bought: '+red.length);
  assert(s.log.some(l=>/arrived at HQ/.test(l.msg)) && s.log.some(l=>/arrived at the north edge/.test(l.msg)));
  // Dec 17 (Yusuf): spread out on their own lines of approach, a base of fire, a mortar on the objective
  for (let i=0;i<20*400;i++) step(s,ctx);
  // Dec 17 (Yusuf): every rifle squad has its own HMG team, and splits into a support group and a movement group
  const inf = s.squads.filter(q=>q.team==='red' && q.ai && q.ai.zone===0 && !q.kind && q.type!=='hmg_team');
  const hmgs = s.squads.filter(q=>q.team==='red' && q.type==='hmg_team');
  assert(inf.length >= 5 && hmgs.length >= 5 && inf.filter(q=>hmgs.some(h=>h.id===q.hmg)).length >= 5, 'an HMG team for each squad');
  assert(inf.every(q=>q.ai.mover==='A' || q.ai.mover==='B'), 'support and movement groups');
  const goals=inf.map(q=>q.ai);
  const gaps=goals.map(p=>Math.min(...goals.filter(a=>a!==p).map(a=>Math.hypot(p.gx-a.gx,p.gy-a.gy))));
  assert(gaps.filter(d=>d>=25).length>=goals.length-1,'separate objective entrances: '+gaps);
  // Exercise the decision in a copy so the original can still test an empty town.
  const test=JSON.parse(JSON.stringify(s));
  const lead=test.squads.find(q=>q.ai?.phase==='approach' && Number.isFinite(q.ai.gx));
  const goal={x:lead.ai.gx,y:lead.ai.gy}, from={x:lead.ai.sx,y:lead.ai.sy};
  test.intel={red:[{...goal,t:test.time,t0:test.time-5,n:16,r:10}]};
  test.ai.t=0;
  aiStep(test,ctx,.05);
  const hazards=test.ai.hazards, alternative={x:lead.ai.gx,y:lead.ai.gy};
  assert(lead.ai.redirected && approachRisk(hazards,from,alternative)<approachRisk(hazards,from,goal),
    'a moving squad changes its entry after repeated reports');
  const pts = inf.map(q=>[q.ai.sx,q.ai.sy]);
  const nn = pts.map(p=>Math.min(...pts.filter(q=>q!==p).map(q=>Math.hypot(p[0]-q[0],p[1]-q[1]))));
  assert(nn.filter(d=>d>=40).length >= nn.length-1, 'their staging points are spread out: '+nn.map(Math.round));
  assert(s.squads.some(q=>q.team==='red' && q.kind==='mortar'), 'a mortar section came with the first wave');
  for (let i=0;i<20*900 && !s.inv.cur;i++) step(s,ctx);
  assert(s.ai.fireZone===0 && s.shellSpend.red>0,'computer ordered HE gun support');
  assert(s.log.some(l=>/Mortar.*fire mission/.test(l.msg)), 'the computer fired mortar missions on the objective');
  assert(s.inv.cur === 1, 'the AI took the undefended Objective 1 ('+o.name+')');
  console.log('attacking AI: %d men from %d road entries and the base, Objective 1 taken %d s after preparation', red.length, entries.length, Math.round(s.time - s.invasion.prep));
}

{
  const s=createGame(map,t,{muster:true,redArmy:{},defendAI:true,seed:7});
  assert.equal(s.plans[0].areas.length,3);
  assert.equal(s.plans[1].areas.length,1);
  assert(s.musters.blue.money<70 && s.musters.red.money===100,'computer pays for its own troops');
  assert(!s.paused, 'preparation starts immediately');
  for (let i=0;i<20*22;i++) step(s,ctx);
  assert(s.units.some(u=>u.area && u.building!=null),'computer takes up indoor positions');
  s.inv.cur=1;
  for (let i=0;i<20*4;i++) step(s,ctx);
  assert(s.plans[1].areas.length>=3,'surviving defenders get a new assignment after capture');
  console.log('Computer defence, reserve and reassignment OK');
}
