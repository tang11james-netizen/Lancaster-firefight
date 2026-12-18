// Objective withdrawals alternate short walks with stationary watches.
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
const say = (s,msg) => s.log.push({ team: roleTeam(s,'defender'),t:s.time,msg});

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

// Re-evaluate who can walk each tick. A lone survivor need not wait for a
// dead, diverted or sheltered partner. The overlap gives both groups time
// to stop before the other starts. Only orders still on this plan take part.
export function rotateWatch(s,terrain,clear,toss) {
  for (const z of s.plans || []) {
    const w=z.withdrawal;
    if (!w) continue;
    const men=s.units.filter(u=>u.alive && u.order?.withdrawal===w.id && !u.broken);
    if (!men.length) continue;
    // One screen per party on departure. Renew only during continuing
    // contact, alternating throwers and retaining the original routes.
    if(toss && s.time>=(w.checkSmoke||0)) {
      w.checkSmoke=s.time+2;
      w.screen ||= {};
      for(const party of [0,1]) {
        const group=men.filter(u=>u.order.party===party);
        const underFire=group.find(u=>s.time-(u.shotAt??-100)<8 && u.contact?.until>s.time);
        if(w.screen[party]!=null && (!underFire || s.time-w.screen[party]<24)) continue;
        const target=underFire?.contact || {x:w.ox,y:w.oy};
        for(const u of group) {
          if(!u.smoke || u.building!=null || u.shelter || u.cooldown>0 || u.sup>65) continue;
          const dist=Math.hypot(target.x-u.x,target.y-u.y);
          const a=dist>7 ? Math.atan2(target.y-u.y,target.x-u.x) : Math.atan2(w.oy-w.y,w.ox-w.x);
          const x=u.x+12*Math.cos(a), y=u.y+12*Math.sin(a);
          if(terrain.at(x,y)<0 || !clear(terrain,u,x,y) ||
              s.smoke?.some(g=>Math.hypot(g.x-x,g.y-y)<14)) continue;
          toss(s,u,x,y); w.screen[party]=s.time; break;
        }
      }
    }
    const both=men.some(u=>u.order.party===0) && men.some(u=>u.order.party===1);
    const elapsed=s.time-(w.start || 0), turn=Math.floor(elapsed/6);
    for (const u of men) {
      const o=u.order;
      o.watching=both && (turn%2!==o.party || elapsed%6>=5.5);
      if (o.watching) {
        if (u.path.length) { o.departPath=u.path; u.path=[]; }
        u.facing=Math.atan2(w.oy-u.y,w.ox-u.x);
      } else if (o.departPath) { u.path=o.departPath; delete o.departPath; }
    }
  }
}

export function withdrawalStatus(s,w) {
  let waiting=0,moving=0,arrived=0;
  for (const u of s.units) {
    if (!u.alive || !w.units.includes(u.id)) continue;
    const o=pending(u);
    if (o?.withdrawal===w.id) {
      if (o.watching || u.shelter || u.reaction) waiting++;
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
  const w={id:s.nextId++,x,y,start:s.time,ox:o.x,oy:o.y,units:[],radius:5,blocked:0};
  const occupied=s.units.filter(u=>u.alive && !u.mounted && distance(u,w)<86);
  const assignments=[];
  // Keep the same lateral order from departure to arrival. Offset alternate
  // rows and spread the rally across a wider frontage than its depth.
  const a=Math.atan2(y-o.y,x-o.x), dx=Math.cos(a), dy=Math.sin(a);
  const side=p=>(p.y-y)*dx-(p.x-x)*dy;
  men.sort((a,b)=>side(a)-side(b) || a.id-b.id);
  const slots=[];
  for (let r=-9;r<=9;r++) for (let k=-11;k<=11;k++) {
    const across=(k+(r%2)*.5)*8, along=r*7;
    const px=x+dx*along-dy*across, py=y+dy*along+dx*across;
    if (Math.hypot(across,along)>78 || !rallyGround(s,ctx,px,py) ||
        occupied.some(v=>Math.hypot(px-v.x,py-v.y)<6)) continue;
    slots.push({x:px,y:py,rank:Math.hypot(along*1.55,across)});
  }
  slots.sort((a,b)=>a.rank-b.rank);
  const line=slots.splice(0,men.length).sort((a,b)=>side(a)-side(b));
  for (const u of men) {
    let path,p;
    // If the first choice is cut off, try a different part of the rally area.
    const choices=[...line.slice(0,4),...slots.slice(0,5),...line.slice(-2)];
    for (const site of choices) {
      path=walkOut(s,ctx,u,site,team);
      if (!path) continue;
      const list=line.includes(site)?line:slots;
      list.splice(list.indexOf(site),1);
      p={x:site.x,y:site.y};
      break;
    }
    if (!p) { w.blocked++; continue; }
    w.radius=Math.max(w.radius,distance(p,w)+2);
    const order={kind:'move', ...p, building:null, floor:0, mode:'sneak', through:true,
      face:Math.atan2(o.y-p.y,o.x-p.x),withdrawal:w.id,party:w.units.length%2};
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
  rotateWatch(s);
  say(s,o.name+' · '+w.units.length+' withdrawing in groups'+(w.blocked?' · '+w.blocked+' blocked':''));
}
