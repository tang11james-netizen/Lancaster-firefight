// A plan groups independently routed squads at one rally point. The host
// validates the entire plan before assigning a single squad or vehicle.
import { inPrep, roleTeam, inNoAttack, inNoPlayer } from './invasion.js';
import { availableVehicle } from './rescue.js';
import { FORMATIONS, musterPoints, seatCap, driveVia, boardTruck, unloadTruck, applyCommand } from './game.js';
import { aloft } from './air.js';

const byId=(s,id)=>s.units.find(u=>u.id===id);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const say=(s,team,msg)=>s.log.push({team,t:s.time,msg});
const members=(s,q)=>q.unitIds.map(id=>byId(s,id)).filter(u=>u?.alive && !u.kind);
export function assaultCommand(s,ctx,c) {
  const team=c.team;
  if(!s.invasion || team!==roleTeam(s,'attacker')) return;
  if(c.type==='cancelAssault') {
    for(const plan of s.assaults||[]) if(plan.team===team && plan.id===c.id)
      for(const leg of plan.legs) release(s,leg,true);
    s.assaults=s.assaults?.filter(p=>p.legs.some(l=>!l.done));
    return;
  }
  const rally=musterPoints(s,team).find(p=>p.id===c.rally);
  if(!rally || !Array.isArray(c.legs) || !c.legs.length || c.legs.length>32) return say(s,team,'Choose a rally and at least one squad');
  const valid=path=>Array.isArray(path) && path.length>0 && path.length<=9 &&
    path.every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
      ctx.terrain.at(...p)>=0 && !inNoAttack(s,ctx,...p) && !inNoPlayer(s,ctx,...p));
  const legs=[];
  for(const l of c.legs) {
    const q=s.squads.find(q=>q.id===l?.squad && q.team===team && !q.kind);
    if(!q || q.assault || legs.some(e=>e.squad===q.id)) return say(s,team,'Select each available squad once');
    const troops=members(s,q);
    if(!troops.length || troops.some(u=>u.broken || u.mounted || u.board || u.pickup || u.evac || u.work || u.shelter))
      return say(s,team,q.name+' is unavailable');
    if(!valid(l.foot) || !Object.hasOwn(FORMATIONS,l.formation)) return say(s,team,'Mark a valid infantry route for '+q.name);
    if(l.vehicle!=null) {
      const v=byId(s,l.vehicle);
      if(!availableVehicle(s,v,team) || v.kind!=='truck' || seatCap(v)<troops.length || legs.some(e=>e.vehicle===v.id))
        return say(s,team,'Choose a separate idle transport with enough seats for '+q.name);
      if(l.park!=null && !valid([l.park])) return say(s,team,'Choose a valid vehicle destination');
      if(!valid(l.road)) return say(s,team,'Mark a vehicle route ending at the drop-off');
    }
    legs.push({squad:q.id,vehicle:l.vehicle,formation:l.formation,foot:l.foot,road:l.vehicle?l.road:[],park:l.vehicle?l.park:null,phase:'Queued'});
  }
  const id=s.nextAssault=(s.nextAssault||0)+1;
  const plan={id,team,rally:{id:rally.id,x:rally.x,y:rally.y,name:rally.name},legs};
  for(const l of legs) {
    const q=s.squads.find(q=>q.id===l.squad);
    q.assault=id;
    for(const u of members(s,q)) {u.assault=id;u.path=[];u.order=null;}
    if(l.vehicle) byId(s,l.vehicle).assault=id;
  }
  (s.assaults||=[]).push(plan);
  say(s,team,'Assault '+id+' at '+rally.name+' · '+legs.length+(legs.length===1?' squad':' squads')+(inPrep(s)?' · starts after preparation':''));
}
function release(s,l,halt=false) {
  if(l.done) return;
  const q=s.squads.find(q=>q.id===l.squad),v=byId(s,l.vehicle);
  if(q) {
    delete q.assault;
    for(const u of members(s,q)) {
      delete u.assault;
      if(halt) {u.path=[];u.order=null;u.board=null;}
    }
  }
  if(v) {
    delete v.assault;
    if(halt && !aloft(v)) {v.order=null;v.path=[];v.speed=0;}
  }
  l.done=true;
}
function move(s,ctx,q,l,point,via) {
  applyCommand(s,ctx,{type:'squadMove',team:q.team,groups:[String(q.id)],formation:l.formation,
    x:point.x,y:point.y,via,through:true},q.assault);
}
function advance(s,ctx,plan,l) {
  const q=s.squads.find(q=>q.id===l.squad),v=byId(s,l.vehicle),r=plan.rally;
  const men=q?members(s,q):[];
  const fail=why=>{release(s,l,true);say(s,plan.team,(q?.name||'Squad')+' · '+why);};
  if(!men.length || (l.vehicle && !v?.alive)) return fail('Assault interrupted');
  if(s.time-l.started>900) return fail('Unable to complete assembly or transport');
  if(l.phase==='Queued') {
    l.started=s.time;
    move(s,ctx,q,l,r,[]);
    if(v && distance(v,r)>12 && !driveVia(s,ctx,v,r.x,r.y,[])) return fail('No route to rally');
    l.phase='Assembling';return;
  }
  if(l.phase==='Assembling') {
    if(men.some(u=>distance(u,r)>35) || (v && (aloft(v) || v.order || v.path.length))) return;
    if(v) {
      boardTruck(s,ctx,{team:q.team,truck:v.id},[[String(q.id),q]],plan.id);
      if(men.some(u=>u.board!==v.id && u.ride!==v.id)) return fail('Boarding unavailable');
      l.phase='Boarding';return;
    }
    l.phase='Advance';
  }
  if(l.phase==='Boarding') {
    if(!men.every(u=>u.ride===v.id)) return;
    l.phase='Convoy';l.index=0;
  }
  if(l.phase==='Convoy') {
    if(v.order || v.path.length || aloft(v)) return;
    if(l.index<l.road.length) {
      const n=v.heli?l.index:l.road.length-1;
      const [x,y]=l.road[n];
      if(!driveVia(s,ctx,v,x,y,v.heli?[]:l.road.slice(0,n))) return fail('Vehicle route blocked');
      l.index=n+1;return;
    }
    const [x,y]=l.road.at(-1);
    if(Math.hypot(v.x-x,v.y-y)>(v.heli?60:35)) return fail('Drop-off unreachable');
    unloadTruck(s,ctx,[[String(v.squad),s.squads.find(q=>q.id===v.squad)]]);
    if(men.some(u=>u.ride)) return fail('Unable to dismount');
    l.phase='Advance';return;
  }
  if(l.phase==='Advance') {
    const [x,y]=l.foot.at(-1);
    release(s,l);
    if(v && l.park && !driveVia(s,ctx,v,l.park[0],l.park[1],[]))
      say(s,q.team,v.name+' cannot reach its parking point');
    move(s,ctx,q,l,{x,y},l.foot.slice(0,-1));
    say(s,q.team,q.name+' advancing · '+FORMATIONS[l.formation]);
  }
}
export function assaultStep(s,ctx) {
  if(!s.assaults?.length || inPrep(s) || s.tick%10) return;
  for(const plan of s.assaults) for(const l of plan.legs) if(!l.done) advance(s,ctx,plan,l);
  s.assaults=s.assaults.filter(p=>p.legs.some(l=>!l.done));
}
