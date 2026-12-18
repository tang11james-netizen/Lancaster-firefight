// The defender sets one two-way gate and one landing area per objective.
// Only logistics routes involving that objective are constrained.
import { CELL, findPath, vehPassable } from './terrain.js';
import { inZone } from './zones.js';
import { roleTeam, inNoPlayer, inNoEntry } from './invasion.js';
import { landingSpot } from './air.js';

const footprints=new WeakMap();
function footprint(t,o) {
  if (footprints.has(o)) return footprints.get(o);
  const cells=new Set(), xs=o.poly.map(p=>p[0]), ys=o.poly.map(p=>p[1]);
  const [x0,y0]=t.toCell(Math.min(...xs),Math.min(...ys));
  const [x1,y1]=t.toCell(Math.max(...xs),Math.max(...ys));
  for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++)
    if (t.inside(x,y) && inZone(o,...t.cellCentre(x,y))) cells.add(y*t.w+x);
  footprints.set(o,cells);
  return cells;
}

const clear=(s,ctx,x,y)=>!inNoEntry(s,ctx,x,y) && !inNoPlayer(s,ctx,x,y);
export function accessPoint(s,ctx,zone,key,x,y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const o=s.invasion.objectives[zone], t=ctx.terrain;
  if (!o || t.at(x,y)<0 || !clear(s,ctx,x,y)) return null;
  if (key==='lz') {
    const p=landingSpot(s,t,x,y,null,30,(a,b)=>inZone(o,a,b) && clear(s,ctx,a,b));
    return p && {x:p[0],y:p[1]};
  }
  if (key!=='gate') return null;
  // Snap to a passable pair of cells straddling the boundary. Prefer a
  // road crossing to nearby grass, and keep the marker on the inside.
  const cells=footprint(t,o);
  let best=null, score=Infinity;
  for (const i of cells) {
    const [a,b]=t.cellCentre(i%t.w,Math.floor(i/t.w)), d=Math.hypot(a-x,b-y);
    if (d>25 || d>=score || !vehPassable(t,i) || t.deckId[i]>=0) continue;
    for (const j of [i-1,i+1,i-t.w,i+t.w]) {
      if (j<0 || j>=t.w*t.h || cells.has(j) || t.deckId[j]>=0 || !vehPassable(t,j)) continue;
      const rank=d+(t.carRoad[i] && t.carRoad[j]?0:7);
      if (rank>=score || !clear(s,ctx,a,b) || !clear(s,ctx,...t.cellCentre(j%t.w,Math.floor(j/t.w)))) continue;
      best={x:a,y:b}; score=rank;
    }
  }
  return best;
}

// Apply the same crossing rule to the map preview and the actual vehicle.
// Test grid edges so a route cannot enter on the far side just to visit the gate.
export function truckPath(s,ctx,x,y,tx,ty,layer=0,avoid=null) {
  const t=ctx.terrain, masks=[];
  for (const [i,z] of (s.plans||[]).entries()) {
    if (!z.gate || i<s.inv.cur) continue;
    const o=s.invasion.objectives[i], cells=footprint(t,o);
    if (!cells.has(t.at(x,y)) && !cells.has(t.at(tx,ty))) continue;
    const [gx,gy]=t.toCell(z.gate.x,z.gate.y);
    masks.push((a,b)=>cells.has(a)===cells.has(b) ||
      Math.hypot(b%t.w-gx,Math.floor(b/t.w)-gy)*CELL<=9);
  }
  const crossing=masks.length ? (a,b)=>masks.every(test=>test(a,b)) : null;
  return findPath(t,x,y,tx,ty,[],{vehicle:true,startLayer:layer,crossing,avoid:avoid?.length ? avoid : undefined});
}

export function setAccess(s,ctx,cmd) {
  const z=s.plans[cmd.zone], o=s.invasion.objectives[cmd.zone], key=cmd.key;
  if (key!=='gate' && key!=='lz') return;
  if (cmd.reset) { delete z[key]; return; }
  const p=accessPoint(s,ctx,cmd.zone,key,cmd.x,cmd.y);
  const say=msg=>s.log.push({ team: cmd.team,t:s.time,msg});
  if (!p) return say(key==='gate'?'Choose a drivable edge of the objective':'Choose a clear landing area');
  if (key==='gate') {
    const from=s.sides[roleTeam(s,'defender')].warehouse, prev=z.gate;
    z.gate=p;
    if (!o.drop || !from || !truckPath(s,ctx,from.x,from.y,o.drop.x,o.drop.y) ||
        !truckPath(s,ctx,o.drop.x,o.drop.y,from.x,from.y)) {
      z.gate=prev;
      return say('No two-way route to the warehouse through this gate');
    }
  }
  z[key]=p;
  say(o.name+' · '+(key==='gate'?'Truck entrance and exit':'Chinook landing area')+' set for new orders');
}
