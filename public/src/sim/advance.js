// Temporary costs for infantry routes. Keep walls, doors, wire and bridge rules
// in the terrain search. A crowded or dangerous route can still be the only one.
import { findPath, CELL } from './terrain.js';
import { holdsFixedPost } from './field.js';

function mark(t, costs, x, y, radius, weight) {
  const [a,b]=t.toCell(x,y), n=Math.ceil(radius/CELL);
  for(let j=b-n;j<=b+n;j++) for(let i=a-n;i<=a+n;i++) {
    if(!t.inside(i,j)) continue;
    const [px,py]=t.cellCentre(i,j), d=Math.hypot(x-px,y-py);
    if (d>=radius) continue;
    const k=j*t.w+i;
    costs.set(k,(costs.get(k)||0)+weight*(1-d/radius));
  }
}

export function routeCosts(s,t,team) {
  const costs=new Map();
  for(const p of s.losses||[]) if (p.team===team && p.until>s.time && !p.layer)
    mark(t,costs,p.x,p.y,14,16);
  return costs;
}

// Reserve only soft space. The next soldier prefers a parallel route where possible.
export function spreadRoute(t,costs,u,goal,avoid) {
  const path=findPath(t,u.x,u.y,goal.x,goal.y,[u.building,goal.building],
    {team:u.team,startLayer:u.layer,through:true,avoid,lanes:costs,raw:true});
  if (!path) return null;
  let x=u.x,y=u.y;
  for(const [px,py,layer] of path) {
    const n=Math.max(1,Math.ceil(Math.hypot(px-x,py-y)/CELL));
    if (!layer) for(let j=1;j<=n;j++) mark(t,costs,x+(px-x)*j/n,y+(py-y)*j/n,5,1.55);
    x=px; y=py;
  }
  return path;
}

// A new casualty interrupts nearby routes, including a file following a lost
// leader. Stagger the searches, and remember the original destination.
export function recordLosses(s) {
  const fallen=s.units.filter(u=>!u.alive && !u.kind && !u.lossRecorded);
  if (!fallen.length) return;
  const loss=s.losses=(s.losses||[]).filter(p=>p.until>s.time);
  for (const u of fallen) {
    u.lossRecorded=true;
    loss.push({x:u.x,y:u.y,team:u.team,layer:u.layer,until:s.time+65});
    for (const v of s.units) {
      if (!v.alive || v.kind || v.team!==u.team || v.mounted || v.order?.kind!=='move' ||
          v.order?.post || v.order?.aid || v.work || v.runner || v.pickup || v.board ||
          v.rescue || v.patientOf || v.shelter || v.hide || v.broken || holdsFixedPost(s,v)) continue;
      const dx=u.x-v.x, dy=u.y-v.y, d=Math.hypot(dx,dy);
      if (d>55 || d>12 && dx*(v.order.x-v.x)+dy*(v.order.y-v.y)<0) continue;
      v.rerouteAt=s.time+.35+(v.id%7)*.12;
    }
  }
}

export function divert(s,t,u) {
  if (!u.rerouteAt) return false;
  const o=u.order;
  if (!o || o.kind!=='move' || u.board || u.pickup || u.shelter || u.reaction || u.broken || u.work) {
    delete u.rerouteAt; return false;
  }
  if (s.time<u.rerouteAt) return true;
  delete u.rerouteAt;
  const costs=routeCosts(s,t,u.team);
  for (const v of s.units) if (v!==u && v.alive && v.team===u.team && !v.mounted &&
      Math.hypot(v.x-u.x,v.y-u.y)<35) {
    mark(t,costs,v.x,v.y,5,2);
    for (const [x,y] of v.path.slice(0,5)) mark(t,costs,x,y,5,2);
  }
  const path=spreadRoute(t,costs,u,o);
  if (path) {
    u.path=path; o.follow=null; o.lead=false; o.trail=null; o.pace=1;
    u.divertedUntil=s.time+7;
  }
  return false;
}
