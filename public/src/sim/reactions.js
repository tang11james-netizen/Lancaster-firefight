// Game-only contact memory. The estimate is a snapshot, never a live enemy position.
import { holdsFixedPost } from './field.js';
import { findPath, lineOfSight, T } from './terrain.js';
import { estimate, report } from './intel.js';
import { rng, WEAPONS, eyeHeight, buildingAt, groupOf, routePath } from './game.js';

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
  // Preserve the group's report even when the first casualty loses his order.
  if (u.order?.group && u.order.kind==='move' && s.time===u.shotAt)
    u.groupHit={key:u.order.group,report:u.contact};
  // A short pause lets a moving character turn. Continuous contact must not
  // restart that pause every frame or erase the player's movement order.
  const attacker=s.ai?.team===u.team;
  if (fresh || s.time>(u.replyUntil || 0)+(attacker ? 1.4 : 3))
    u.replyUntil=Math.max(ready,s.time)+(attacker ? 5 : 3.8)+(u.id%3)*.35;
}

export function notifySquad(s,alive,u,source) {
  contact(s,u,source);
  if (u.squad==null) return;
  const help=s.ai?.team===u.team && !u.contact?.armour && u.contact && s.time>=(u.callAgain||0);
  let helper=null, near=65;
  for (const v of alive) {
    if (v===u || !v.alive || v.team!==u.team || v.kind || v.mounted) continue;
    const d=Math.hypot(v.x-u.x,v.y-u.y);
    if (v.squad===u.squad) {
      if (d<45 && (!v.order?.group || v.order.group===u.order?.group)) contact(s,v,source);
    } else if (help && !v.order?.group && d<near && v.ammo>v.maxAmmo*.4 && !v.targetId && !v.broken &&
      !v.medic && !v.shelter && !v.reaction && !v.at && !(v.contact?.until>s.time)) {
      helper=v; near=d;
    }
  }
  if (helper) {
    // One nearby attacker can pause to help another squad. Copy the
    // reported area only, without a shooter ID or a live position.
    const {x,y,r}=u.contact;
    helper.contact={x,y,r,ready:s.time+1.2,until:s.time+4,armour:false};
    helper.replyUntil=s.time+4;
    u.callAgain=s.time+8;
  }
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

export const replying=(s,u)=>u.contact && s.time<u.contact.until && s.time>=u.contact.ready && s.time<u.replyUntil &&
  !u.shelter && !u.broken && !u.runner && !u.breach && !u.work && !u.board && !u.pickup &&
  !u.rescue && !u.patientOf && !u.medic && (u.ammo>0 || u.at?.n>0);

// A moving formation takes one decision on the next movement tick.
// A squad ordered as two independent teams can have two different responses.
export function respondTogether(s,t) {
  const hits=new Map();
  for (const u of s.units) {
    if (u.response && (s.time>=u.response.until || u.broken || u.shelter)) u.response=null;
    if (!u.groupHit) continue;
    const {key,report}=u.groupHit;
    delete u.groupHit;
    hits.set(key,report);
  }
  for (const [key,report] of hits) {
    const group=groupOf(s,key);
    if (!group) continue;
    const men=s.units.filter(u=>u.alive && !u.kind && !u.broken && !u.mounted &&
      u.order?.group===key && u.order.kind==='move' && !u.order.withdrawal &&
      !u.work && !u.pickup && !u.board && !u.rescue && !u.patientOf && !u.reaction &&
      !u.shelter && !u.hide && !u.medic && !u.runner && !u.station);
    if (!men.length || men.some(u=>u.response) || !men.some(u=>u.path.length || u.order.follow)) continue;
    const building=buildingAt(t,report.x,report.y);
    const ready=men.filter(u=>u.ammo>0 && u.sup<55 && !(u.reloadUntil>s.time) &&
      Math.hypot(report.x-u.x,report.y-u.y)<WEAPONS[u.weapon].range*1.1 &&
      lineOfSight(t,u.x,u.y,eyeHeight(u),report.x,report.y,1.5,
        [building,u.building].filter(b=>b!=null)).clear);
    const heavy=men.some(u=>u.sup>=50 || u.pressure>=.5) ||
      men.filter(u=>s.time-u.shotAt<2).length>=Math.max(2,men.length/3);
    const paths=new Map(), reserved=[];
    if (report.armour || heavy || ready.length*2<men.length) {
      for (const u of men) {
        if (u.building!=null || u.layer || report.armour && u.at?.n) continue;
        const path=findPath(t,u.x,u.y,u.x,u.y,[],{seekCover:true,team:u.team,coverLimit:30,
          coverFree:(x,y)=>reserved.every(p=>Math.hypot(x-p[0],y-p[1])>=3)});
        if (!path?.length) continue;
        const dest=path.at(-1);
        if (Math.hypot(dest[0]-u.x,dest[1]-u.y)>24) continue;
        reserved.push(dest);
        paths.set(u,path);
      }
    }
    const mode=paths.size ? 'cover' : 'suppress', until=s.time+(paths.size ? 11 : 5);
    for (const u of men) {
      u.response={mode,until};
      // Share the area, never assign an unseen soldier as a target.
      const {x,y,r,armour}=report;
      u.contact={x,y,r,armour,ready:s.time+.35+.07*(u.id%6),until};
      u.replyUntil=until;
      if (!paths.has(u)) continue;
      const goal=u.order, path=paths.get(u), [px,py]=path.at(-1);
      const via=goal.lead ? (group.via||[]).filter(([x,y])=>u.path.some(p=>p[0]===x && p[1]===y)) : [];
      u.reaction={until,goal,armour,via};
      u.order={kind:'cover',x:px,y:py,building:buildingAt(t,px,py),floor:0,
        face:Math.atan2(y-py,x-px),mode:'hurry',reacting:true};
      u.path=path;
    }
  }
}

// A brief reaction to a nearby vehicle or heavy pressure can interrupt a walk.
// Keep the original goal so normal orders resume. Fixed posts stay put.
export function react(s,t,u) {
  if (u.reaction) {
    if (s.time<u.reaction.until && (!u.order || u.order.reacting)) return;
    const {goal,via=[]}=u.reaction;
    u.reaction=null;
    if (u.order && !u.order.reacting) return;
    u.order=null; u.path=[];
    if (goal) {
      const path=routePath(t,u.x,u.y,via,goal.x,goal.y,{fromBuilding:u.building,
        toBuilding:goal.building,startLayer:u.layer,through:goal.through,avoid:groupOf(s,goal.group)?.avoid});
      if (goal.lead) goal.trail=[[u.x,u.y]];
      if (path) { u.order=goal; u.path=path; }
    }
  }
  if (u.response || u.kind || u.hide || u.mounted || u.broken || u.shelter || u.work || u.pickup ||
    u.board || u.runner || u.breach || u.station || u.order?.withdrawal || u.rescue || u.patientOf || u.building!=null || u.area ||   // defenders stay inside their area
    u.layer || u.fetch || u.medic || u.order?.kind==='cross' || s.time<u.nextReaction) return;
  const armour=s.time<u.armourUntil;
  const incoming=u.contact?.until>s.time && !u.contact.armour && s.time>=u.contact.ready;
  const exposed=s.ai?.team===u.team && s.time-u.shotAt<3;
  // Try nearby cover sooner if unable to answer or caught in the open.
  const cannotReply=!u.ammo || u.reloadUntil>s.time || s.time-u.blocked<1 || s.time-u.noAngle<1;
  if (!armour && !(incoming && (u.sup>=52 || (exposed && (cannotReply || u.sup>=28 || u.id%3===0))))) return;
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
