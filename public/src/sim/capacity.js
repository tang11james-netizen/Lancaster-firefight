// Defender limits (Yusuf, Dec 18): at most 48 defenders inside any one objective still held, and at most 75 inside
// all the held objectives together.
import { roleTeam, inNoEntry } from './invasion.js';
import { inZone } from './zones.js';
import { T } from './terrain.js';

export const OBJECTIVE_LIMIT=48;   // Dec 18 (Yusuf): 48, to keep the game running smoothly
export const DEFENDER_LIMIT=75;
export const deploymentSize = item => ['truck','tank'].includes(item.id) ? 0 : item.men;

const bounds = new WeakMap();
function inside(o,x,y) {
  let b=bounds.get(o.poly);
  if (!b) {
    const xs=o.poly.map(p=>p[0]), ys=o.poly.map(p=>p[1]);
    b=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
    bounds.set(o.poly,b);
  }
  return x>=b[0] && x<=b[2] && y>=b[1] && y<=b[3] && inZone(o,x,y);
}
function occupies(s,u,team) {
  if (u.team!==team || !u.alive || (u.kind && u.kind!=='crew')) return false;
  // Opening sections dismount on the first tick. Reserve their places upfront.
  return !u.mounted || (!s.tick && u.kind==='crew' && !u.cab && !u.driver && !u.ride);
}
export function defenderCount(s,o,exclude) {
  const team=roleTeam(s,'defender');
  let n=0;
  for (const u of s.units) if (occupies(s,u,team) && !exclude?.has(u.id) && inside(o,u.x,u.y)) n++;
  return n;
}

const held = s => s.invasion ? s.invasion.objectives.slice(s.inv.cur) : [];
// Defenders inside any held objective (each man counted once).
export function heldDefenders(s,exclude) {
  const team=roleTeam(s,'defender'), objs=held(s);
  let n=0;
  for (const u of s.units) if (occupies(s,u,team) && !exclude?.has(u.id) && objs.some(o=>inside(o,u.x,u.y))) n++;
  return n;
}
// How many more defenders this objective can take under both limits.
export function objectiveRoom(s,o,exclude) {
  return Math.min(OBJECTIVE_LIMIT-defenderCount(s,o,exclude), DEFENDER_LIMIT-heldDefenders(s,exclude));
}

// Check the entire party before unloading. Nobody is left behind on a partial delivery.
export function fitsDrop(s,team,positions,party) {
  if (!s.invasion || team!==roleTeam(s,'defender')) return true;
  let total=0;
  for (const o of held(s)) {
    let arriving=0;
    for (const p of positions) if (inside(o,p.x,p.y)) arriving++;
    if (arriving && defenderCount(s,o,party)+arriving>OBJECTIVE_LIMIT) return false;
  }
  for (const p of positions) if (held(s).some(o=>inside(o,p.x,p.y))) total++;
  return !total || heldDefenders(s,party)+total<=DEFENDER_LIMIT;
}

function capacityNotice(s) {
  const last=s.inv.fullAt;
  s.inv.fullAt=s.time;
  if (last!=null && s.time-last<3) return;
  s.log.push({ team: roleTeam(s,'defender'),t:s.time,msg:`Objective full · Maximum ${OBJECTIVE_LIMIT} defenders in one objective, ${DEFENDER_LIMIT} in all objectives. Reinforcements will wait outside.`});
}

// A forced dismount (for example a lost truck) may have no previous foot position.
function outsidePoint(s,ctx,u) {
  const t=ctx.terrain, [cx,cy]=t.toCell(u.x,u.y);
  for (let r=1;r<Math.max(t.w,t.h);r++) {
    for (let d=-r;d<r;d++) for (const [i,j] of [[d,-r],[r,d],[-d,r],[-r,-d]]) {
      if (!t.inside(cx+i,cy+j)) continue;
      const [x,y]=t.cellCentre(cx+i,cy+j);
      if (![T.ROAD,T.OPEN].includes(t.type[t.at(x,y)]) || inNoEntry(s,ctx,x,y)) continue;
      if (!s.invasion.objectives.some(o=>inside(o,x,y))) return [x,y,0,0,null];
    }
  }
}

// Resolve simultaneous arrivals after movement. Keep existing occupants first.
// Restore an entrant's last step so the order resumes when a place opens.
export function enforceCapacity(s,ctx,before) {
  if (!before || !s.invasion || s.units.length<=OBJECTIVE_LIMIT) return;
  const team=roleTeam(s,'defender');
  const soldiers=s.units.filter(u=>occupies(s,u,team));
  if (soldiers.length<=OBJECTIVE_LIMIT) return;
  const objs=held(s);
  const priority=(o,u)=>{
    const p=before.get(u.id);
    return p && (o ? inside(o,p[0],p[1]) : objs.some(q=>inside(q,p[0],p[1]))) ? 0 : p ? 2 : 1;
  };
  const evict=(list,o,limit)=>{
    if (list.length<=limit) return false;
    list.sort((a,b)=>priority(o,a)-priority(o,b));
    for (const u of list.slice(limit)) {
      const p=priority(o,u)===2 ? before.get(u.id) : outsidePoint(s,ctx,u);
      if (!p) continue;
      [u.x,u.y,u.layer,u.floor,u.building]=p;
      if (u.order && p[5] && u.path[0]!==p[5]) u.path.unshift(p[5]);
    }
    return true;
  };
  let full=false;
  for (const o of objs) full=evict(soldiers.filter(u=>inside(o,u.x,u.y)),o,OBJECTIVE_LIMIT) || full;
  full=evict(soldiers.filter(u=>objs.some(o=>inside(o,u.x,u.y))),null,DEFENDER_LIMIT) || full;
  if (full) capacityNotice(s);
}
