// Opening purchases at the first objective. All validation and accounting run on the host.
import { openingDeployment } from './attack.js';
import { roleTeam, inPrep } from './invasion.js';
import { inZone } from './zones.js';
import { T, CELL, vehPassable } from './terrain.js';

export function firstObjectiveSetup(s, team, zone) {
  return zone === 0 && (s.paused || inPrep(s)) && openingDeployment(s) && !!s.musters?.[team] &&
    team === roleTeam(s,'defender') && !!s.invasion?.objectives[0]?.drop;
}

export function setupGround(t,o,x,y) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !inZone(o,x,y)) return false;
  const k=t.at(x,y);
  return k>=0 && t.deckId[k]<0 && (t.type[k]===T.OPEN || t.type[k]===T.ROAD || !!t.carRoad[k]) &&
    vehPassable(t,k);
}

// Search outwards from the chosen point. A purchase includes its entire squad and any
// assigned transport, so placement must succeed for every member before charging.
export function layoutAtObjective(s,t,pt,squads,firstUnit) {
  const o=s.invasion.objectives[0], [cx,cy]=t.toCell(pt.x,pt.y);
  const taken = s.units.slice(0,firstUnit).filter(u=>u.alive && !u.mounted && !u.carried);
  const vehicle=u=>u.kind==='truck'||u.kind==='gun'||u.kind==='tank';
  const candidates=[];
  const limit=Math.ceil(100/CELL);
  for (let j=-limit;j<=limit;j++) for (let i=-limit;i<=limit;i++) {
    if (!t.inside(cx+i,cy+j)) continue;
    const [x,y]=t.cellCentre(cx+i,cy+j);
    const d=Math.hypot(x-pt.x,y-pt.y);
    if (d<=100 && setupGround(t,o,x,y)) candidates.push({x,y,d,road:t.carRoad[t.at(x,y)]});
  }
  const byId=id=>s.units.find(u=>u.id===id);
  for (const q of squads) {
    const members=q.unitIds.map(byId), vehicles=vehicle(q);
    const score=p=>p.d+(vehicles && !p.road ? 12 : 0);
    candidates.sort((a,b)=>score(a)-score(b));
    for (const u of members) {
      const p = u.mounted ? members[0] : candidates.find(c=>taken.every(v=>
        Math.hypot(c.x-v.x,c.y-v.y) >= (vehicles ? 5 : 1.5)+(vehicle(v) ? 5 : 1.5)));
      if (!p) return false;
      Object.assign(u,{x:p.x,y:p.y,building:null,floor:0,layer:0});
      if (!u.mounted) taken.push(u);
    }
    if (q.tube) {
      const g=members.find(u=>u.role==='Gunner')||members[0];
      Object.assign(byId(q.tube),{x:g.x,y:g.y,building:null,floor:0,layer:0});
    }
    q.x=members.reduce((a,u)=>a+u.x,0)/members.length;
    q.y=members.reduce((a,u)=>a+u.y,0)/members.length;
    q.startZone=0;
  }
  return true;
}
