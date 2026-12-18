// The limit applies separately to each objective still held by the defender.
import { roleTeam, inNoEntry } from './invasion.js';
import { inZone } from './zones.js';
import { T } from './terrain.js';

export const DEFENDER_LIMIT=50;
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

// Check the entire party before unloading. Nobody is left behind on a partial delivery.
export function fitsDrop(s,team,positions,party) {
  if (!s.invasion || team!==roleTeam(s,'defender')) return true;
  for (let i=s.inv.cur;i<s.invasion.objectives.length;i++) {
    const o=s.invasion.objectives[i];
    let arriving=0;
    for (const p of positions) if (inside(o,p.x,p.y)) arriving++;
    if (arriving && defenderCount(s,o,party)+arriving>DEFENDER_LIMIT) return false;
  }
  return true;
}

function capacityNotice(s) {
  const last=s.inv.fullAt;
  s.inv.fullAt=s.time;
  if (last!=null && s.time-last<3) return;
  s.log.push({ team: roleTeam(s,'defender'),t:s.time,msg:'Objective full · Maximum 50 defenders. Reinforcements will wait outside.'});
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
  if (!before || s.units.length<=DEFENDER_LIMIT) return;
  const team=roleTeam(s,'defender');
  const soldiers=s.units.filter(u=>occupies(s,u,team));
  if (soldiers.length<=DEFENDER_LIMIT) return;
  for (let i=s.inv.cur;i<s.invasion.objectives.length;i++) {
    const o=s.invasion.objectives[i], here=soldiers.filter(u=>inside(o,u.x,u.y));
    if (here.length<=DEFENDER_LIMIT) continue;
    const priority=u=>{
      const p=before.get(u.id);
      return p && inside(o,p[0],p[1]) ? 0 : p ? 2 : 1;
    };
    here.sort((a,b)=>priority(a)-priority(b));
    for (const u of here.slice(DEFENDER_LIMIT)) {
      const p=priority(u)===2 ? before.get(u.id) : outsidePoint(s,ctx,u);
      if (!p) continue;
      [u.x,u.y,u.layer,u.floor,u.building]=p;
      if (u.order && p[5] && u.path[0]!==p[5]) u.path.unshift(p[5]);
    }
    capacityNotice(s);
  }
}
