// Shared by the map and the host. Coordinates are game metres.
import { CELL, vehPassable } from './terrain.js';
import { inNoEntry, inNoPlayer, inRally, roleTeam, inPrep } from './invasion.js';
import { inZone } from './zones.js';

export const BASE_RADIUS = 100;
export const attacking = (s, team) => !!s.invasion && team === roleTeam(s, 'attacker');
// Open before the clock starts and all through the preparation time (Dec 16).
export const openingDeployment = s => !!s.inv && (!s.tick || inPrep(s)) && !s.inv.cur && !s.winner;
export const captured = (s, zone) => Number.isInteger(zone) && zone >= 0 && zone < s.inv?.cur;
export const baseAt = (s, zone) => s.musters?.[roleTeam(s,'attacker')]?.posts.find(p => p.zone === zone);
export const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

// Measure to the actual boundary, including courtyards and irregular sites.
export function withinBaseArea(o, x, y) {
  if (inZone(o,x,y)) return true;
  for (const loop of [o.poly,...(o.holes || [])]) {
    let [ax,ay] = loop[loop.length-1];
    for (const [bx,by] of loop) {
      const dx=bx-ax, dy=by-ay;
      const f = Math.max(0,Math.min(1, ((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy || 1)));
      if (Math.hypot(x-ax-f*dx,y-ay-f*dy) <= BASE_RADIUS) return true;
      ax=bx; ay=by;
    }
  }
  return false;
}

// Snap only to a vehicle road on the same permitted side of the boundary.
export function roadPin(s, ctx, x, y, zone = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (zone === null ? !openingDeployment(s) : !captured(s,zone)) return null;
  const t = ctx.terrain, [cx,cy] = t.toCell(x,y);
  const allowed = zone === null ? (a,b) => inRally(s,ctx,a,b) && !inNoPlayer(s,ctx,a,b)
    : (a,b) => withinBaseArea(s.invasion.objectives[zone],a,b);
  if (!t.inside(cx,cy) || !allowed(x,y)) return null;
  const radius = 18, n = Math.ceil(radius/CELL);
  let best = null, dist = radius;
  for (let j=cy-n;j<=cy+n;j++) for (let i=cx-n;i<=cx+n;i++) {
    if (!t.inside(i,j)) continue;
    const k = j*t.w+i;
    if (!t.carRoad[k] || t.deckId[k]>=0 || !vehPassable(t,k)) continue;
    const [a,b] = t.cellCentre(i,j), d = Math.hypot(x-a,y-b);
    if (d <= dist && allowed(a,b)) { dist=d; best={x:a,y:b}; }
  }
  return best;
}

// Suggested starting pins avoid overlapping labels. The player can also tap another protected road.
export function openingPins(s,ctx) {
  const home = s.sides[roleTeam(s,'attacker')].base, pins=[];
  const roads = ctx.map.roads.filter(r=>!r.foot && !r.area && !r.bridge && r.width>=5)
    .sort((a,b)=>b.width-a.width);
  const B = ctx.map.bounds, edge = (x,y) => B && Math.min(x-B.minX, B.maxX-x, y-B.minY, B.maxY-y) < 400;   // room for a column
  for (const road of roads) for (const [x,y] of road.line) {
    if (!inRally(s,ctx,x,y) || inNoPlayer(s,ctx,x,y) || edge(x,y) || distance({x,y},home)<220 || pins.some(p=>distance(p,{x,y})<440)) continue;
    const p = roadPin(s,ctx,x,y);
    if (p) pins.push(p);
  }
  // Start one screen inland from the map edge so the purchase panel doesn't cover the roads.
  const focus = {x:home.x+650,y:home.y};
  return pins.sort((a,b)=>distance(a,focus)-distance(b,focus));
}

export function supplySites(s, team) {
  if (!attacking(s,team)) return [];
  const sites=[];
  for (const o of s.invasion.objectives.slice(0,s.inv.cur)) {
    if (o.drop) sites.push({ ...o.drop, name:o.name, zone:o.n-1, r:5 });
  }
  return sites;
}
export function closest(points, from) {
  return points.reduce((p,q) => !p || (from && distance(q,from)<distance(p,from)) ? q : p, null);
}
