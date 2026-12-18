// A read-only overhead observation. No entity IDs, orders, floor stores,
// blueprint data or targeting information ever enter the camera feed.
import { inPrep, roleTeam } from './invasion.js';
import { inZone } from './zones.js';
import { pointInPoly } from './osm.js';

export const DRONE_START=180;
export function droneAvailable(s,team) {
  return inPrep(s) && s.time>=DRONE_START && team===roleTeam(s,'attacker');
}

// The tactical view used to draw every ground crate and fortification, even
// before the drone unlocked. Apply the same restriction to guests and hosts.
export function preparationMap(s,team) {
  if (!inPrep(s) || team!==roleTeam(s,'attacker')) return s;
  const view={...s};
  for(const key of ['crates','wire','mines','traps','sandbags','shelters','hasco']) {
    if (s[key]) view[key]=s[key].filter(item=>item.team===team);
  }
  return view;
}

function outdoors(t,p) {
  if (p.building!=null || p.floor>0 || p.shelter?.at || p.mounted || p.ride!=null) return false;
  const cell=t.at(p.x,p.y);
  if (cell<0 || t.building[cell]>=0 || (!p.layer && t.deckId?.[cell]>=0)) return false;
  // Walkable cells and the edges of the painted roofs can differ.
  for(let node=t.sight?.get(cell);node;node=node.next) {
    const poly=node.shape.poly;
    if(poly && pointInPoly(p.x,p.y,poly)) return false;
  }
  return true;
}

export function droneFeed(s,t,team) {
  if (!droneAvailable(s,team)) return;
  const people=s.units.filter(u=>u.alive && (!u.kind || u.kind==='crew') && outdoors(t,u));
  const boxes=s.crates.filter(k=>k.n>0 && outdoors(t,k));
  return s.invasion.objectives.map(o=>{
    const inside=p=>inZone(o,p.x,p.y);
    const structures=items=>(items||[]).filter(inside).map(({x,y,angle})=>({x,y,angle}));
    const lines=items=>(items||[]).filter(w=>!w.to && inZone(o,...w.a)).map(({a,b})=>({a,b}));
    return {
      people:people.filter(inside).map(({x,y,facing,team})=>({x,y,facing,team})),
      crates:boxes.filter(inside).map(({x,y})=>({x,y})),
      wire:lines(s.wire), bags:lines(s.sandbags), walls:structures(s.hasco),
      traps:structures(s.traps), shelters:structures(s.shelters)
    };
  });
}
