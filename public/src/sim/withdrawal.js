// Objective withdrawals are normal walking orders with staggered departures.
// Store the order on the soldier so shelter, other orders, and casualties
// interrupt it the same way as other movement. Only the host issues orders.
import { T, findPath, ownWireCell } from './terrain.js';
import { inNoEntry, inNoPlayer, roleTeam } from './invasion.js';
import { inZone } from './zones.js';
import { dropArea } from './areas.js';
import { releaseStation } from './garrison.js';

const ground = new Set([T.OPEN,T.ROAD,T.WOOD,T.TREE]);
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const pending = u => [u.order,u.shelter?.resume,u.reaction?.goal].find(o=>o?.withdrawal);
const say = (s,msg) => s.log.push({t:s.time,msg});

export function eligibleDefenders(s,zone) {
  const team=roleTeam(s,'defender'), o=s.invasion.objectives[zone];
  return s.units.filter(u=>u.team===team && u.alive && !u.kind && !u.vehicle && !u.mounted &&
    !u.ride && !u.board && !u.pickup && !u.patientOf && !u.rescue && !u.broken &&
    !u.runner && !u.breach && !pending(u) && inZone(o,u.x,u.y));
}

export function rallyGround(s,ctx,x,y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const t=ctx.terrain, i=t.at(x,y);
  return i>=0 && ground.has(t.type[i]) && t.deckId[i]<0 &&
    !ownWireCell(t,i,roleTeam(s,'defender')) && !inNoEntry(s,ctx,x,y) && !inNoPlayer(s,ctx,x,y) &&
    !s.invasion.objectives.some(o=>inZone(o,x,y));
}

// Suggest a point beyond the perimeter towards the next objective or base.
// Check the route as well as the endpoint (e.g. a bend of the river).
export function suggestRally(s,ctx,zone) {
  const objectives=s.invasion.objectives, o=objectives[zone], start=o.drop || o;
  const to=objectives[zone+1] || s.sides[roleTeam(s,'defender')].base;
  const h=Math.atan2(to.y-start.y,to.x-start.x);
  const radius=Math.max(...o.poly.map(([x,y])=>Math.hypot(x-start.x,y-start.y)));
  for (const turn of [0,.45,-.45,.9,-.9,1.5,-1.5,2,-2,Math.PI]) {
    const dx=Math.cos(h+turn), dy=Math.sin(h+turn);
    let last=0;
    for (let r=0;r<=radius;r+=5)
      if (inZone(o,start.x+dx*r,start.y+dy*r)) last=r;
    for (let r=last+38;r<=last+100;r+=6) {
      const x=Math.round(start.x+r*dx), y=Math.round(start.y+r*dy);
      if (!rallyGround(s,ctx,x,y)) continue;
      const path=walkOut(s,ctx,start,{x,y},roleTeam(s,'defender'));
      if (path) return {x,y};
      break;
    }
  }
  return null;
}

function walkOut(s,ctx,u,goal,team) {
  const path=findPath(ctx.terrain,u.x,u.y,goal.x,goal.y,[u.building],
    {startLayer:u.layer,goalLayer:0,team,through:true});
  if (!path) return null;
  let x=u.x,y=u.y;
  for (const [a,b] of path) {
    const n=Math.ceil(Math.hypot(a-x,b-y)/3);
    for (let j=1;j<=n;j++) if (inNoEntry(s,ctx,x+(a-x)*j/n,y+(b-y)*j/n)) return null;
    x=a; y=b;
  }
  return path;
}

export function withdrawalStatus(s,w) {
  let waiting=0,moving=0,arrived=0;
  for (const u of s.units) {
    if (!u.alive || !w.units.includes(u.id)) continue;
    const o=pending(u);
    if (o?.withdrawal===w.id) {
      if (s.time<o.departAt || u.shelter || u.reaction) waiting++;
      else moving++;
    } else if (distance(u,w)<w.radius) arrived++;
  }
  return {waiting,moving,arrived,active:waiting+moving>0};
}

export function withdraw(s,ctx,cmd,stopWork) {
  const {zone,team,x,y}=cmd, z=s.plans[zone], o=s.invasion.objectives[zone];
  if (s.winner) return;
  if (cmd.action==='haltRetreat') {
    if (!z.withdrawal) return;
    for (const u of s.units) {
      const order=pending(u);
      if (order?.withdrawal!==z.withdrawal.id) continue;
      if (u.order===order) { u.order=null; u.path=[]; u.stairsLeft=0; }
      if (u.shelter?.resume===order) u.shelter.resume=null;
      if (u.reaction?.goal===order) u.reaction.goal=null;
    }
    delete z.withdrawal;
    return say(s,'Withdrawal halted at '+o.name);
  }
  if (z.withdrawal && withdrawalStatus(s,z.withdrawal).active) return;
  if (!rallyGround(s,ctx,x,y)) return say(s,'Choose clear ground outside the objectives');
  const men=eligibleDefenders(s,zone);
  if (!men.length) return say(s,'No available foot soldiers in this objective');
  const w={id:s.nextId++,x,y,units:[],radius:5,blocked:0};
  const occupied=s.units.filter(u=>u.alive && !u.mounted && distance(u,w)<40);
  const assignments=[];
  // Nearby men step out first. Later groups can watch and return fire.
  men.sort((a,b)=>distance(a,w)-distance(b,w) || a.id-b.id);
  const slots=[];
  for (let i=0;i<320 && slots.length<men.length+12;i++) {
    const a=i*2.4, r=2.25*Math.sqrt(i), px=x+r*Math.cos(a), py=y+r*Math.sin(a);
    if (rallyGround(s,ctx,px,py) && occupied.every(v=>Math.hypot(px-v.x,py-v.y)>1.6))
      slots.push({x:px,y:py});
  }
  for (const u of men) {
    let path;
    const k=slots.slice(0,4).findIndex(p=>(path=walkOut(s,ctx,u,p,team)));
    if (k<0) { w.blocked++; continue; }
    const [p]=slots.splice(k,1);
    w.radius=Math.max(w.radius,distance(p,w)+2);
    const delay=Math.floor(w.units.length/3)*6+(w.units.length%3)*.7;
    const order={kind:'move', ...p, building:null, floor:0, mode:'sneak', through:true,
      face:Math.atan2(o.y-p.y,o.x-p.x),withdrawal:w.id,delay,departAt:s.time+delay};
    assignments.push({u,order,path});
    w.units.push(u.id);
  }
  z.withdrawal=w;
  if (!assignments.length) return say(s,'No route to the rally point. Choose another spot.');
  const participants=assignments.map(a=>a.u);
  stopWork(s,participants);
  for (const p of z.posts) if (w.units.includes(p.unit)) releaseStation(s,p);
  const squads=new Set(participants.map(u=>u.squad));
  for (const a of z.areas || []) if (squads.has(a.squad)) dropArea(s,a.squad);
  for (const {u,order,path} of assignments) {
    u.focus=null; delete u.rerouteAt;
    if (u.shelter) u.shelter.resume=order;
    else if (u.reaction) u.reaction.goal=order;
    else { u.order=order; u.path=path; u.stairsLeft=0; u.hide=null; }
  }
  say(s,o.name+' · '+w.units.length+' withdrawing in groups'+(w.blocked?' · '+w.blocked+' blocked':''));
}
