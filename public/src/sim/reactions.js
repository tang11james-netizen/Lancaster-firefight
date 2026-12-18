// Game-only contact memory. The estimate is a snapshot, never a live enemy position.
import { holdsFixedPost } from './field.js';
import { findPath, T } from './terrain.js';
import { estimate, report } from './intel.js';
import { rng } from './game.js';

// Dec 17: the position is a guess (intel.js estimate), worse the further and the better hidden the shooter, and it
// goes to the whole side as a reported area.
export function contact(s, u, source) {
  if (!u.alive || u.kind || u.mounted || u.team===source.team) return;
  const old=u.contact, fresh=!old || old.until<s.time;
  const behind=(source.x-u.x)*Math.cos(u.facing)+(source.y-u.y)*Math.sin(u.facing)<0;
  const ready=fresh ? s.time+0.45+(u.id%7)*0.13+(behind ? 0.7 : 0) : old.ready;
  const armour=source.kind==='tank';
  const guess=estimate(s,()=>rng(s),u,source,!fresh && old.source===source.id ? old : null);
  u.contact={source:source.id,armour,ready,until:s.time+6,...guess};
  if (!armour) report(s,u.team,guess.x,guess.y,guess.r);
  if (armour) u.armourUntil=s.time+7;
  // A short pause lets a moving character turn. Continuous contact must not
  // restart that pause every frame or erase the player's movement order.
  if (fresh || s.time>(u.replyUntil || 0)+3) u.replyUntil=Math.max(ready,s.time)+3.8+(u.id%3)*.35;
}

export function notifySquad(s,alive,u,source) {
  contact(s,u,source);
  if (u.squad==null) return;
  for (const v of alive) if (v!==u && v.team===u.team && v.squad===u.squad &&
    Math.hypot(v.x-u.x,v.y-u.y)<45) contact(s,v,source);
}

// Compare nearby participants with recent activity. The bonus fades on its own
// and is identical for both colours. No bonus to damage or to seeing enemies.
export function updatePressure(s,u,alive) {
  if (u.kind || !u.contact || u.contact.until<=s.time) { u.pressure=0; return; }
  let support=0, incoming=0;
  for (const v of alive) {
    if (!v.alive || v.mounted || v.kind || v.lastShot==null || s.time-v.lastShot>3) continue;
    if (v.team===u.team) {
      if (Math.hypot(v.x-u.x,v.y-u.y)<45) support++;
    } else if (v.lastImpact && Math.hypot(v.lastImpact.x-u.x,v.lastImpact.y-u.y)<24) incoming++;
  }
  u.pressure=Math.min(1,Math.max(0,incoming-support)/4);
}

export const replying=(s,u)=>u.contact && s.time>=u.contact.ready && s.time<u.replyUntil &&
  !u.shelter && !u.broken && !u.runner && !u.breach && !u.work && !u.board && !u.pickup &&
  !u.rescue && !u.patientOf && !u.medic && (u.ammo>0 || u.at?.n>0);

// A brief reaction to a nearby vehicle or heavy pressure can interrupt a walk.
// Keep the original goal so normal orders resume. Fixed posts stay put.
export function react(s,t,u) {
  if (u.reaction) {
    if (s.time<u.reaction.until && (!u.order || u.order.reacting)) return;
    const goal=u.reaction.goal;
    u.reaction=null;
    if (u.order && !u.order.reacting) return;
    u.order=null; u.path=[];
    if (goal) {
      const path=findPath(t,u.x,u.y,goal.x,goal.y,[u.building,goal.building],{startLayer:u.layer,through:goal.through});
      if (path) { u.order=goal; u.path=path; }
    }
  }
  if (u.kind || u.hide || u.mounted || u.broken || u.shelter || u.work || u.pickup ||
    u.board || u.runner || u.breach || u.station || u.rescue || u.patientOf || u.building!=null || u.area ||   // defenders stay inside their area
    u.layer || u.fetch || u.medic || u.order?.kind==='cross' || s.time<u.nextReaction) return;
  const armour=s.time<u.armourUntil;
  if (!armour && !(u.sup>=52 && u.contact?.until>s.time)) return;
  u.nextReaction=s.time+14+(u.id%5);
  if (holdsFixedPost(s,u) || armour && u.at?.n>0) return;
  const path=findPath(t,u.x,u.y,u.x,u.y,[],{seekCover:true,startLayer:u.layer});
  if (!path?.length) return;
  const [x,y]=path[path.length-1],i=t.at(x,y), d=Math.hypot(x-u.x,y-u.y);
  if (d>23 || d<1) return;
  const building=t.type[i]===T.BUILDING?t.building[i]:null;
  const goal=u.order?.kind==='move'?{...u.order}:null;
  if (goal) delete goal.departPath;
  u.reaction={until:s.time+Math.max(8,d+4),goal,armour};
  u.order={kind:'cover',x,y,building,floor:0,mode:'hurry',reacting:true};
  u.path=path;
}
