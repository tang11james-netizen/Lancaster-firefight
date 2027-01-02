// Shot casualties stay on their squad roster, but leave the active simulation
// until the base receives them. Each rescue and transport uses ordinary map paths.
import { T, findPath } from './terrain.js';
import { inNoEntry, inNoAttack, inNoPlayer, inPrep, roleTeam } from './invasion.js';
import { supported } from './fortifications.js';
import { aloft } from './air.js';
import { driveTo, seatCap, seatsTaken, throwClear, rng, isPinned, isVehicle, AT } from './game.js';
import { refill } from './field.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const unit=(s,id)=>s.units.find(u=>u.id===id);
const say=(s,team,msg)=>s.log.push({team,t:s.time,msg});
const stop=u=>{u.order=null;u.path=[];u.stairsLeft=0;};
export const shelteredShot=(s,u,from)=>u.building!=null || u.ducked || u.crouching || u.prone ||
  isPinned(u) || u.order?.mode==='sneak' || supported(s,u,from);

export function shotCasualty(s,u,from,protectedHit=shelteredShot(s,u,from)) {
  if (!u.alive || isVehicle(u)) return;
  const fatal=rng(s)<(protectedHit ? .6 : .4);
  stop(u);
  Object.assign(u,{alive:false,hp:0,focus:null,targetId:null,work:null,board:null,runner:null,demolition:null});
  if(!fatal) {
    u.casualty={phase:'down',until:s.time+300,threat:Math.atan2(from.y-u.y,from.x-u.x)};
    say(s,u.team,u.name+(s.scenario ? ' is down, out of the fight' : ' down · 5 min to reach with two medics'));
  } else say(s,u.team,u.name+' was killed');
}

export function legalSite(s,ctx,team,x,y) {
  if(!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const t=ctx.terrain, i=t.at(x,y);
  return i>=0 && ![T.WATER,T.BUILDING,T.VOID,T.RAILFENCE].includes(t.type[i]) && !t.wallCells?.has(i)
    && !inNoPlayer(s,ctx,x,y) && !(team===roleTeam(s,'attacker')?inNoAttack:inNoEntry)(s,ctx,x,y);
}
export const availableVehicle=(s,v,team)=>v?.team===team && v.alive && ['truck','tank'].includes(v.kind)
  && !v.immobile && !v.order && !v.path.length && !v.run && !v.trip && !v.convoy && !v.towGun &&
  !v.fixedGun && !v.slings?.length && !v.evacTrip && !v.assault && !seatsTaken(s,v) && !aloft(v);
const room=(s,v)=>v.kind==='tank'?1:Math.floor((seatCap(v)-seatsTaken(s,v))/2);
export function medicalCommand(s,ctx,c) {
  const team=c.team, sites=s.extractions ||= [];
  if (c.type==='extraction') {
    if(!legalSite(s,ctx,team,c.x,c.y) || sites.some(p=>p.team===team && distance(p,c)<12))
      return say(s,team,'Choose accessible open ground away from other sites');
    const id=s.nextSite=(s.nextSite||0)+1;
    sites.push({x:c.x,y:c.y,id,team,name:'Extraction '+id});
    return say(s,team,'Extraction '+id+' ready');
  }
  const site=sites.find(p=>p.id===c.site && p.team===team);
  if(!site) return;
  const patients=s.units.filter(u=>u.team===team && u.casualty?.site===site.id);
  if(c.type==='removeExtraction') {
    if(patients.length || s.units.some(v=>v.evacTrip?.site===site.id)) return say(s,team,'Site still in use');
    sites.splice(sites.indexOf(site),1);
    return;
  }
  const v=unit(s,c.vehicle);
  if(!availableVehicle(s,v,team) || room(s,v)<1 || !s.sides?.[team]?.base)
    return say(s,team,'Choose an idle vehicle with room for a stretcher');
  if(!patients.some(p=>p.casualty.phase==='waiting')) return say(s,team,'No casualties waiting here');
  if(s.units.some(w=>w.alive && w.evacTrip?.site===site.id)) return say(s,team,'Pickup already in progress');
  v.evacTrip={site:site.id,phase:'pickup',ids:[]};
  say(s,team,v.name+' assigned to '+site.name);
}

function walk(t,u,p,pace=1) {
  const building=p.building??null;
  const path=findPath(t,u.x,u.y,p.x,p.y,[u.building,building],{team:u.team,startLayer:u.layer||0,goalLayer:p.layer||0});
  if (!path) return false;
  u.path=path; u.stairsLeft=0;
  u.order={kind:'move',x:p.x,y:p.y,building,floor:p.floor||0,mode:pace===1?'hurry':'normal',pace,medical:true};
  return true;
}
function release(s,p) {
  for(const m of s.units) if(m.evac===p.id) {
    if(m.order?.medical) stop(m);
    if(m.focus?.medical) m.focus=null;
    delete m.evac; delete m.carrying; delete m.partner;
  }
  const c=p.casualty;
  if(c) {delete c.pair;delete c.guard;delete c.ready;}
}
export function cancelRescue(s,m) {
  const p=unit(s,m.evac);
  if(p?.casualty) interrupt(s,p);
}
function interrupt(s,p) {
  const c=p.casualty;
  release(s,p);
  if(c.phase==='carry') {c.phase='down';c.until=s.time+c.remaining;}
  delete c.site; c.retry=s.time+3;
}
const usable=m=>m?.alive && !m.mounted && !m.broken && !m.board && !m.shelter && !m.work && !m.pickup;
const near=(u,p)=>distance(u,p)<3 && u.building===(p.building??null) && u.floor===(p.floor||0) && (u.layer||0)===(p.layer||0);
export const RESCUE_RADIUS=500;

// Match the closest available pair to a casualty first, independent of
// roster order. Failed paths leave the team free to try the next casualty.
function dispatchMedics(s,t,smoke,patients) {
  const teams=new Map(), offers=[];
  for(const m of s.units) if(m.medic && usable(m) && !m.evac && !m.rescue &&
      !m.assault && (!m.order || m.order.treat || m.order.post || m.order.reserve)) {
    if(!teams.has(m.squad)) teams.set(m.squad,[]);
    teams.get(m.squad).push(m);
  }
  for(const p of patients) for(const members of teams.values()) {
    if(members[0].team!==p.team) continue;
    const q=members.filter(m=>distance(m,p)<=RESCUE_RADIUS).sort((a,b)=>distance(a,p)-distance(b,p));
    if(q.length>=2) offers.push({p,q,d:distance(q[1],p)});
  }
  offers.sort((a,b)=>a.d-b.d || a.p.casualty.until-b.p.casualty.until);
  for(const {p,q} of offers) {
    const c=p.casualty;
    if(c.pair || q.some(m=>m.evac)) continue;
    const pair=q.slice(0,2);
    if(!pair.every(m=>near(m,p)||walk(t,m,p))) {
      for(const m of pair) if(m.order?.medical) stop(m);
      continue;
    }
    for(const m of q) {
      m.evac=p.id; m.treat=null; m.focus=null; m.reaction=null; m.response=null;
      if(!m.order?.medical) stop(m);
    }
    c.pair=pair.map(m=>m.id);
    const guard=q[2];
    if(guard) {
      c.guard=guard.id;
      const a=c.threat;
      guard.facing=a;
      guard.focus={mode:'suppress',medical:true,x:p.x+Math.cos(a)*30,y:p.y+Math.sin(a)*30,r:10};
    }
    const caster=[guard,...pair].find(m=>m?.smoke>0 && !isPinned(m));
    if(caster) {
      const angle=distance(caster,p)>10 ? Math.atan2(p.y-caster.y,p.x-caster.x) : c.threat;
      const x=caster.x+Math.cos(angle)*12,y=caster.y+Math.sin(angle)*12;
      if(throwClear(t,caster,x,y)) smoke(s,caster,x,y);
    }
    say(s,p.team,'Stretcher party moving to '+p.name);
  }
  for(const p of patients) if(!p.casualty.pair) p.casualty.retry=s.time+2;
}
function rescue(s,t,p) {
  const c=p.casualty;
  if(s.scenario) return;   // no medics there, so nobody to reach him in time: no countdown (Yusuf, Jan 2)
  if(c.phase==='down' && s.time+1e-7>=c.until) {
    release(s,p);delete p.casualty;
    say(s,p.team,p.name+' bled out');return;
  }
  if(c.phase!=='down' && c.phase!=='carry') return;
  if(!c.pair) return;
  const [a,b]=c.pair.map(id=>unit(s,id));
  if(![a,b].every(m=>usable(m) && m.evac===p.id && (!m.order || m.order.medical))) return interrupt(s,p);
  if(c.phase==='down') {
    if(!near(a,p) || !near(b,p) || isPinned(a) || isPinned(b)) {
      delete c.ready;
      if(!(s.tick%20)) for(const m of [a,b]) if(!near(m,p) && !m.order && !walk(t,m,p)) return interrupt(s,p);
      return;
    }
    c.ready??=s.time+3;
    if(s.time<c.ready) return;
    stop(a);stop(b);a.carrying=b.carrying=true;b.partner=a.id;
    c.phase='carry';c.remaining=c.until-s.time;delete c.until;
    say(s,p.team,p.name+' on stretcher · bleeding stopped');
  }
  // Both carriers share the leader's route, stairs and layer.
  for(const u of [p,b]) Object.assign(u,{x:a.x,y:a.y,layer:a.layer,building:a.building,floor:a.floor,facing:a.facing});
  b.x-=Math.cos(a.facing)*1.2;b.y-=Math.sin(a.facing)*1.2;
  p.x=(a.x+b.x)/2;p.y=(a.y+b.y)/2;
  const site=s.extractions?.find(q=>q.id===c.site);
  if(site && near(a,site)) {
    release(s,p); c.phase='waiting';
    Object.assign(p,{x:site.x,y:site.y,building:null,floor:0,layer:0});
    say(s,p.team,p.name+' ready for pickup at '+site.name);return;
  }
  if(!a.order && !(s.tick%20)) {
    const sites=(s.extractions||[]).filter(q=>q.team===p.team).sort((x,y)=>distance(a,x)-distance(a,y));
    const next=sites.find(q=>walk(t,a,q,.65));
    c.site=next?.id;
    if(!next && !c.warned) {c.warned=true;say(s,p.team,'Stretcher waiting · place a reachable extraction site');}
  }
}
function restore(s,t,p,base) {
  const fields=['id','team','squad','role','name','fireteam','weapon','maxAmmo','maxSmoke','hammer','tag','medic','eng','kind','vehicle','at','glHe'];
  const fresh=Object.fromEntries(fields.filter(k=>p[k]!=null).map(k=>[k,p[k]]));
  if(fresh.at) fresh.at={kind:fresh.at.kind,n:AT[fresh.at.kind].rounds};
  if(fresh.eng) Object.assign(fresh,{mines:2,c4:1});
  for(const k of Object.keys(p)) delete p[k];
  Object.assign(p,fresh,{x:base.x,y:base.y,alive:true,hp:100,atBase:true,building:null,floor:0,layer:0,
    facing:0,lastShot:-100,order:null,path:[],stairsLeft:0,sup:0,morale:100,broken:false,cooldown:0,targetId:null});
  for(let k=0;k<30;k++) {
    const a=k*2.4+p.id, r=3+Math.sqrt(k)*2, x=base.x+Math.cos(a)*r,y=base.y+Math.sin(a)*r;
    if(t.type[t.at(x,y)]===T.OPEN || t.type[t.at(x,y)]===T.ROAD) {p.x=x;p.y=y;break;}
  }
  refill(p);
  say(s,p.team,p.name+' recovered at the army base');
}
function transport(s,ctx,v) {
  const trip=v.evacTrip, base=s.sides[v.team].base;
  const site=s.extractions.find(p=>p.id===trip.site);
  const aboard=trip.ids.map(id=>unit(s,id));
  if(!v.alive) {
    for(const p of aboard) {delete p.casualty;p.mounted=false;}
    if(aboard.length) say(s,v.team,'Evacuation vehicle lost with '+aboard.length+' casualties');
    delete v.evacTrip;return;
  }
  for(const p of aboard) {p.x=v.x;p.y=v.y;}
  if(v.immobile) {
    stop(v);delete v.evacTrip;
    if(!aboard.length) return say(s,v.team,v.name+' immobilised · assign another pickup');
    // Leave the stretchers where the vehicle stopped so another vehicle
    // can collect them. They remain stabilised throughout the handover.
    let here=s.extractions.find(q=>q.team===v.team && distance(v,q)<12);
    if(!here) {
      const id=++s.nextSite;
      here={id,team:v.team,x:v.x,y:v.y,name:'Extraction '+id};
      s.extractions.push(here);
    }
    for(const p of aboard) {
      p.mounted=false;p.casualty.phase='waiting';p.casualty.site=here.id;
    }
    say(s,v.team,v.name+' immobilised · send a replacement to '+here.name);
    return;
  }
  if(v.order || v.path.length || aloft(v) || s.tick%5) return;
  const goal=trip.phase==='pickup'?site:base;
  if(distance(v,goal)>(v.heli?45:20)) {
    if(trip.retry>s.time) return;
    if(!driveTo(s,ctx,v,goal.x,goal.y) || distance(v.order||v,goal)>(v.heli?45:20)) {
      stop(v);
      say(s,v.team,v.name+' cannot reach '+goal.name);
      if(!aboard.length) delete v.evacTrip;
      else trip.retry=s.time+10;
    }
    return;
  }
  trip.ready??=s.time+4;
  if(s.time<trip.ready) return;
  delete trip.ready;
  if(trip.phase==='pickup') {
    const patients=s.units.filter(p=>p.team===v.team && p.casualty?.phase==='waiting' && p.casualty.site===site.id).slice(0,room(s,v));
    if(!patients.length) {delete v.evacTrip;return;}
    for(const p of patients) {p.mounted=true;p.casualty.phase='aboard';trip.ids.push(p.id);}
    trip.phase='base';
    say(s,v.team,v.name+' taking '+patients.length+' to base');
  } else {
    for(const p of aboard) restore(s,ctx.terrain,p,base);
    delete v.evacTrip;
  }
}
export function medicalStep(s,ctx,smoke) {
  if(inPrep(s)) return;
  const patients=[];
  for(const u of s.units) {
    if(u.casualty) rescue(s,ctx.terrain,u);
    if(!(s.tick%10) && u.casualty?.phase==='down' && !u.casualty.pair && !(u.casualty.retry>s.time)) patients.push(u);
    if(u.evacTrip) transport(s,ctx,u);
  }
  if(patients.length) dispatchMedics(s,ctx.terrain,smoke,patients);
}
