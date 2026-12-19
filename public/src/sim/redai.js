// The attacking AI (Yusuf, Dec 16): when you play the defender alone, the attackers try to take Objective 1 (then the
// next one) once the preparation time is over. They buy with the attackers' money like a player would, at their
// Morecambe base or on a road coming in over the north edge of the map. When most of a wave is down they buy another
// while the money lasts. The host runs it (it lives in state.ai).
//
// How they attack (Dec 17, Yusuf: "they shouldn't clump together"):
// - Every squad gets its own line of approach, fanned out round the side of the objective they come from, and a
//   staging point on it. They move through houses (in one door, out another) and wider apart (AI.spacing).
// - About a third of the rifle squads (weapons squads first) are a base of fire: they find a spot with a
//   view of the objective and suppress it, then whatever their side has reported (intel.js), while the rest go in.
// - The others close in by bounds: a short leg in a formation that suits the ground (line or arrowhead in the open,
//   column or double column between buildings), a pause to fire, the next leg. Pinned down, they wait longer.
// - Where one of them is shot dead, that ground is marked; the others' routes keep away from it, and a squad whose
//   route runs past a fresh mark stops and picks another way.
// - A mortar section bought with the first wave fires HE into the objective (never close to their own men) and
//   smoke between the assault squads and the defenders as they get near.
// All numbers are my picks.
import { findPath, lineOfSight, coverAt, T, CELL } from './terrain.js';
import { level } from './npc.js';
import { inZone } from './zones.js';
import { inPrep, roleTeam, inNoEntry } from './invasion.js';
import { freshIntel } from './intel.js';
import { applyCommand, formationSlots, musterOf, rng, nearestVehicleSpot, CATALOGUE, ART, smokeShare, GL } from './game.js';

export const AI = {
  lead: 20,            // seconds before the preparation time ends that the first wave is bought (it can't move until then)
  think: 2,            // seconds between decisions
  // the opening wave: every rifle squad with its own HMG team (Dec 17, Yusuf; not on Easy)
  first: ['rifle', 'hmg_team', 'rifle', 'hmg_team', 'rifle_rpg', 'hmg_team', 'rifle_wpn', 'hmg_team', 'rifle', 'hmg_team', 'rifle', 'hmg_team', 'm252', 'tank', 'apc'],
  next: ['rifle', 'hmg_team', 'rifle', 'hmg_team', 'rifle_rpg', 'hmg_team', 'rifle', 'hmg_team'],   // each later wave (plus a tank if none is left and it can pay)
  again: 0.45,         // buy the next wave when fewer than this share of the last one is still fighting
  gap: 150,            // and at least this many seconds after the last one
  edgeIn: 200,         // a north-edge entry starts this far in along its road
  approach: 250,       // within this of the objective the squads slow down from hurrying
  stage: 230,          // staging points: this far out from the objective
  fan: 1.45,            // squads' lines of approach spread over up to this many radians either side
  leg: 70,             // one bound
  pause: [6, 12],      // seconds between bounds
  pinned: 55,          // average suppression that makes a squad wait (up to AI.wait s)
  wait: 25,
  assault: 50,         // from this close to the target the movement group rushes it
  bound: [50, 35, 65], // lengths of one bound of the movement group (m), best first
  groupGap: 20,        // no two groups' positions closer than this (position reservation)
  beaten: 12,          // radius of the beaten zone fired into the target
  blind: 15,           // a support group or HMG with no view this long finds another spot
  regroup: 90,         // fire teams further apart than this close up
  hmgBand: [200, 160, 240, 120, 280, 90],
  fireRange: 180,      // the support group's rifles and M249s fire from within this of the target
  supBand: [170, 150, 130, 185, 110, 90],   // where the support group looks for a firing position, best first   // the HMG's distance from the target, best first (a long view down a street is rare)
  patience: 150,       // waiting this long for covering fire with nobody shooting at them for 20 s: they move anyway
  spacing: 8,          // metres between men (the player's default is 3)
  quiet: 5,            // fire superiority: seconds without being shot at
  stall: 75,           // after this long waiting for it, a squad that is mostly not under fire moves anyway
  apart: 35,           // bounds never end closer than this to another squad
  support: [110, 190], // base of fire: distance band from the objective (inside rifle and M249 range)
  danger: { r: 30, w: 8, keep: 240, max: 24, near: 25 },
  mortar: { start: 700, he: 70, smoke: 100, close: 50, heRounds: 6, smokeRounds: 6, refill: 120, smokeStart: 12 },
};
const cost = id => CATALOGUE.find(c => c.id === id)?.cost ?? Infinity;
const alive = (s, q) => q.unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && u.alive);
const centre = mem => [mem.reduce((a, u) => a + u.x, 0) / mem.length, mem.reduce((a, u) => a + u.y, 0) / mem.length];
const wrapA = a => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
const r1 = v => Math.round(v * 10) / 10;

// Roads that cross the north edge, one entry per road, each with a point AI.edgeIn metres in along it.
export function aiEntries(s, ctx) {
  if (s.ai?.entries) return s.ai.entries;
  const { terrain } = ctx, B = ctx.map.bounds, o = s.invasion.objectives[0], out = [];
  let run = [];
  const flush = () => { if (!run.length) return; const x = run[run.length >> 1], y = B.minY + 6; run = [];
    if (out.some(e => Math.abs(e.ex - x) < 300)) return;
    const path = o && findPath(terrain, x, y, o.drop?.x ?? o.x, o.drop?.y ?? o.y, [], { vehicle: true }); if (!path) return;
    let d = 0, p = [x, y]; for (const q of path) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; if (d >= AI.edgeIn) break; }
    out.push({ id: 'north-' + out.length, ex: Math.round(x), ey: Math.round(y), x: Math.round(p[0] * 10) / 10, y: Math.round(p[1] * 10) / 10 }); };
  const closed = terrain.closed;
  for (let x = B.minX + 30; x < B.maxX - 30; x += 4) {
    const i = terrain.at(x, B.minY + 6), road = i >= 0 && terrain.carRoad[i] && !(terrain.deckId && terrain.deckId[i] >= 0) && !(closed && closed[i]);
    if (road) run.push(x); else flush();
  }
  flush();
  // Dec 17 (Yusuf): roads coming out of the no-player zone (its edge stands in for the map edge there).
  if (closed) { const { w, h } = terrain, edge = [];
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (closed[k] || !terrain.carRoad[k] || (terrain.deckId && terrain.deckId[k] >= 0)) continue;
      if (closed[k - 1] || closed[k + 1] || closed[k - w] || closed[k + w]) edge.push(terrain.cellCentre(i, j)); }
    const groups = []; for (const p of edge) { const g = groups.find(q => Math.hypot(q[0][0] - p[0], q[0][1] - p[1]) < 60); if (g) g.push(p); else groups.push([p]); }
    for (const g of groups) { const [x, y] = g[g.length >> 1];
      if (out.some(e => Math.hypot(e.ex - x, e.ey - y) < 300)) continue;
      const path = o && findPath(terrain, x, y, o.drop?.x ?? o.x, o.drop?.y ?? o.y, [], { vehicle: true }); if (!path) continue;
      let d = 0, p = [x, y]; for (const q of path) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; if (d >= AI.edgeIn) break; }
      out.push({ id: 'edge-' + out.length, ex: Math.round(x), ey: Math.round(y), x: Math.round(p[0] * 10) / 10, y: Math.round(p[1] * 10) / 10 }); } }
  if (s.ai) s.ai.entries = out;
  return out;
}

// Where the computer sets up its guns and mortars: the HQ, except on the small map (Dec 18), where the HQ is inside the
// defenders' no-entry zone and attacking artillery must be outside it: the nearest entry road outside it.
function artyPoint(s, ctx) {
  if (!s.invasion?.small) return { at: 'base' };
  const b = s.sides[s.ai.team]?.base; let best = null, bd = Infinity;
  for (const e of aiEntries(s, ctx)) { if (inNoEntry(s, ctx, e.x, e.y)) continue; const d = b ? Math.hypot(e.x - b.x, e.y - b.y) : 0; if (d < bd) { bd = d; best = e; } }
  return best ? { at: 'entry', x: best.x, y: best.y } : { at: 'base' };
}
export function setupAI(s,artillery=true) {
  s.ai = { artillery, team: roleTeam(s, 'attacker'), wave: 0, bought: 0, last: -1e9, next: 0, t: 0, squads: [], danger: [], dead: [], fan: 0, arty: { he: -1e9, smoke: -1e9, refill: 0 } };
}

// Somewhere a man can stand (or a building he can go into), near (x, y).
function standable(t, x, y) {
  const ok = (px, py) => { const i = t.at(px, py); return i >= 0 && t.type[i] !== T.WATER && t.type[i] !== T.VOID && t.type[i] !== T.RAILFENCE; };
  if (ok(x, y)) return [r1(x), r1(y)];
  for (let r = CELL; r <= 40; r += CELL) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (ok(px, py)) return [r1(px), r1(py)]; }
  return null;
}

// A point inside the objective that troops can stand on.
function spotIn(s, ctx, o, vehicle) {
  if (vehicle && o.drop) return [o.drop.x, o.drop.y];
  const xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]), t = ctx.terrain;
  for (let k = 0; k < 40; k++) {
    const x = Math.min(...xs) + rng(s) * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + rng(s) * (Math.max(...ys) - Math.min(...ys));
    const i = t.at(x, y); if (!inZone(o, x, y) || i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID) continue;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }
  return [o.x, o.y];
}
// The only evidence for a reinforced approach is repeated reports and
// friendly losses. A single sighting can draw fire without diverting a squad.
export function approachRisk(hazards,from,to) {
  const dx=to.x-from.x, dy=to.y-from.y, length=dx*dx+dy*dy || 1;
  let risk=0;
  for (const h of hazards) {
    const t=Math.max(0,Math.min(1,((h.x-from.x)*dx+(h.y-from.y)*dy)/length));
    const d=Math.hypot(h.x-from.x-dx*t,h.y-from.y-dy*t);
    if (d<h.r) risk+=h.w*(1-d/h.r)*(.25+.75*t);
  }
  return risk;
}

// Score different entry points, retaining a separate direction for each
// squad. A fire target never becomes the whole wave's movement destination.
function chooseEntry(s,ctx,A,o,q,bearing,from=null) {
  const others=s.squads.filter(v=>v!==q && v.team===A.team && v.ai?.zone===s.inv.cur &&
    A.squads.includes(v.id) && Number.isFinite(v.ai.gx));
  const t=ctx.terrain;
  let best=null,score=Infinity;
  for (let k=0;k<48;k++) {
    const [gx,gy]=spotIn(s,ctx,o,false);
    const a=Math.atan2(gy-o.y,gx-o.x), diff=Math.abs(wrapA(a-bearing));
    const i=t.at(gx,gy);
    if (i<0 || t.type[i]===T.RAILFENCE || !inZone(o,gx,gy)) continue;
    const start=from || {x:o.x+AI.stage*Math.cos(bearing),y:o.y+AI.stage*Math.sin(bearing)};
    const risk=approachRisk(A.hazards,start,{x:gx,y:gy});
    let cost=diff*36 + risk*20 - Math.hypot(gx-o.x,gy-o.y)*.16;
    for (const {ai:r} of others)
      cost+=Math.max(0,AI.apart-Math.hypot(gx-r.gx,gy-r.gy))*4;
    if (cost<score) { best={gx,gy,risk}; score=cost; }
  }
  return best;
}

function reconsider(s,ctx,A,o,q,c) {
  const P=q.ai;
  if (!A.hazards.length || s.time<(P.review||0) || inZone(o,...c)) return;
  P.review=s.time+14;
  const from={x:c[0],y:c[1]}, current=approachRisk(A.hazards,from,{x:P.gx,y:P.gy});
  if (current<2.5) return;
  const alt=chooseEntry(s,ctx,A,o,q,P.bearing,from);
  if (!alt || alt.risk+1.5>=current) return;
  P.gx=alt.gx; P.gy=alt.gy;
  P.bearing=Math.atan2(P.gy-o.y,P.gx-o.x);
  P.supT=null; P.waitSince=null; P.redirected=(P.redirected||0)+1;
  // Redirect a long approach now. Short bounds finish before the next
  // order, so a new report cannot keep interrupting the same team.
  if (P.phase==='approach' && Math.hypot(c[0]-o.x,c[1]-o.y)>AI.stage) {
    P.sx=r1(o.x+Math.cos(P.bearing)*AI.stage);
    P.sy=r1(o.y+Math.sin(P.bearing)*AI.stage);
    P.tries=0;
    return true;
  }
}

function buyWave(s, ctx, items) {
  const A = s.ai, m = musterOf(s, A.team); if (!m) return;
  const entries = aiEntries(s, ctx), points = [{ at: 'base' }, ...entries.map(e => ({ at: 'entry', x: e.x, y: e.y }))];
  const before = new Set(s.squads.map(q => q.id));
  let k = A.wave, lastAt = null;
  for (const item of items) {
    if (item === 'hmg_team' && !level(s).hmg) continue;
    if (cost(item) > m.money + 1e-9) continue;
    const vehicle = item === 'tank' || item==='apc';
    // tanks come in by road from the north edge where there is one; mortars set up at the base; infantry from every entry in turn
    for (let tries = 0; tries < points.length; tries++) {
      // an HMG team comes in with the squad bought just before it
      const p = item === 'hmg_team' && lastAt && tries === 0 ? lastAt : vehicle && entries.length ? points[1 + (k % entries.length)] : item === 'm252' ? artyPoint(s, ctx) : points[k++ % points.length];
      const n = s.squads.length; applyCommand(s, ctx, { team: A.team, type: 'buy', item, ...p });
      if (s.squads.length > n) { if (item !== 'hmg_team') lastAt = p; break; }
    }
  }
  const fresh = s.squads.filter(q => !before.has(q.id) && q.team === A.team);
  for (const q of fresh) {
    A.squads.push(q.id);
    if (q.kind === 'mortar') { const tube = s.units.find(u => u.id === q.tube); if (tube) tube.smokeShells = Math.max(tube.smokeShells || 0, AI.mortar.smokeStart); }
  }
  A.wave++; A.last = s.time; A.bought = fresh.reduce((a, q) => a + alive(s, q).length, 0);
  if (fresh.length) s.log.push({ team: A.team, t: s.time, msg: `Reinforcements are arriving (wave ${A.wave})` });
}

// Where the computer's own men have just been shot dead: keep away from there for a while.
function markDanger(s, A) {
  const D = AI.danger, seen = new Set(A.dead);
  for (const u of s.units) {
    if (u.alive || u.team !== A.team || u.kind || seen.has(u.id)) continue;
    A.dead.push(u.id);
    if (u.mounted || u.ride) continue;
    A.danger.push({ x: r1(u.x), y: r1(u.y), r: D.r, w: D.w, t: s.time, squad: u.squad });
  }
  if (A.dead.length > 400) A.dead = A.dead.slice(-300);
  A.danger = A.danger.filter(d => s.time - d.t < D.keep).slice(-D.max);
}
function avoidList(A,key,from,x,y) {
  const route=[...A.hazards];
  // Give routes a modest cost around other groups' destinations. Roads and
  // narrow crossings remain usable if there is only one way through.
  for (const p of A.spots||[]) if (p.q!==key)
    route.push({x:p.x,y:p.y,r:18,w:3});
  const start={x:from[0],y:from[1]};
  return route.filter(p=>approachRisk([p],start,{x,y})>0).slice(0,24);
}
// Does the walk still ahead of this squad pass close to a mark made after it set off?
function pathHitsDanger(A, mem, since) {
  const fresh = A.danger.filter(d => d.t > since); if (!fresh.length) return null;
  for (const u of mem) for (const p of (u.path || []).slice(0, 30)) for (const d of fresh)
    if (Math.hypot(p[0] - d.x, p[1] - d.y) < AI.danger.near && Math.hypot(p[0] - u.x, p[1] - u.y) > 4) return d;
  return null;
}

// The ground round a point: built-up (buildings close by) or open.
function builtUp(t, x, y) {
  let n = 0; const [cx, cy] = t.toCell(x, y);
  for (let dy = -5; dy <= 5; dy += 2) for (let dx = -5; dx <= 5; dx += 2) { if (!t.inside(cx + dx, cy + dy)) continue; if (t.type[(cy + dy) * t.w + cx + dx] === T.BUILDING) n++; }
  return n >= 6;
}
function formationFor(s, t, x, y, k) {
  if (builtUp(t, x, y)) return k % 2 ? 'double' : 'column';
  return ['arrow', 'line', 'arrow', 'double'][k % 4];
}


// --- The squad controller (Dec 17, Yusuf): every squad splits into a support group and a movement group (its two
// fire teams), and gets a heavy machine gun team of its own. The HMG and the support group take a position with a
// view of the place being attacked (a reported enemy position, else the building or ground the squad is going for)
// and lay down suppressive fire; only while that fire is going in (or smoke hides them) does the movement group
// bound to the next position, preferring cover (houses, hedges, trees) that nobody else has taken. Then they swap:
// the group that moved starts firing and the other one moves (leapfrogging). Shot at on the way, the movers stop,
// take cover and fire, and the squad waits until it has fire superiority again. Teams too far apart close up; a team
// too small to work alone joins the other and the whole squad moves under the HMG's (or another squad's) fire.
// Close enough, the movers rush the target and the others follow once they are in.

// A spot with a view of the target, near (x, y) (or on a bearing out from the target), not taken by another group.
function viewSpot(s, ctx, A, tgt, near, opts = {}) {
  const t = ctx.terrain, ob = [tgt.b].filter(b => b != null), taken = A.spots || [];
  // Check the line of fire from each prospective position along the
  // formation instead of testing only the centre of the marker.
  const frontage=(x,y)=>{
    const a=Math.atan2(tgt.y-y,tgt.x-x);
    const slots=formationSlots('line',opts.size||2,x,y,a,AI.spacing);
    let n=0;
    for (const [px,py] of slots) {
      const i=t.at(px,py);
      if (i<0 || [T.WATER,T.VOID,T.RAILFENCE,T.BUILDING].includes(t.type[i])) continue;
      if (lineOfSight(t,px,py,1.5,tgt.x,tgt.y,1.5,ob).clear) n++;
    }
    return n;
  };
  const cands = [];
  if (opts.bearing != null) for (const d of opts.band) for (const da of [0, 0.2, -0.2, 0.45, -0.45, 0.75, -0.75, 1.05, -1.05]) cands.push([tgt.x + Math.cos(opts.bearing + da) * d, tgt.y + Math.sin(opts.bearing + da) * d]);
  else for (let r = 0; r <= opts.r; r += 8) for (let k = 0; k < (r ? 10 : 1); k++) { const a = k * Math.PI / 5 + r * 0.1; cands.push([near[0] + Math.cos(a) * r, near[1] + Math.sin(a) * r]); }
  let best = null, bs = -Infinity;
  for (const [x, y] of cands) {
    const i = t.at(x, y); if (i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID || t.type[i] === T.RAILFENCE || t.type[i] === T.BUILDING) continue;
    const dT = Math.hypot(x - tgt.x, y - tgt.y); if (opts.min && dT < opts.min) continue;
    if (taken.some(p => p.q !== opts.owner && Math.hypot(p.x - x, p.y - y) < AI.groupGap)) continue;   // reserved by another group
    if (A.danger.some(d => Math.hypot(d.x - x, d.y - y) < d.r)) continue;
    const guns=frontage(x,y);
    if (!guns) continue;
    const turn=opts.bearing==null ? 0 : Math.abs(wrapA(Math.atan2(y-tgt.y,x-tgt.x)-opts.bearing));
    const sc=guns*30+coverAt(t,x,y)*40-turn*24-(near ? Math.hypot(x-near[0],y-near[1])*.28 : 0);
    if (sc > bs) { bs = sc; best = [r1(x), r1(y)]; }
  }
  return best;
}
// The next bound for the movement group: 30-60 m towards the target, into cover where there is some, free, and off
// the danger marks. Houses count as cover (they go in).
function boundSpot(s, ctx, A, owner, from, tgt, apart) {
  const t = ctx.terrain, taken = A.spots || [], a0 = Math.atan2(tgt.y - from[1], tgt.x - from[0]), D = Math.hypot(tgt.x - from[0], tgt.y - from[1]);
  let best = null, bs = -Infinity;
  for (const L of AI.bound) for (const da of [0, 0.3, -0.3, 0.6, -0.6]) {
    const len = Math.min(L, D - AI.assault * 0.6); if (len < 8) continue;
    const x = from[0] + Math.cos(a0 + da) * len, y = from[1] + Math.sin(a0 + da) * len, i = t.at(x, y);
    if (i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID || t.type[i] === T.RAILFENCE) continue;
    if (taken.some(p => p.q !== owner && Math.hypot(p.x - x, p.y - y) < AI.groupGap)) continue;
    if (apart && Math.hypot(apart[0] - x, apart[1] - y) < AI.groupGap) continue;
    if (A.danger.some(d => Math.hypot(d.x - x, d.y - y) < d.r)) continue;
    const cover = t.type[i] === T.BUILDING ? 1 : coverAt(t, x, y) * 1.6;
    const crowd=taken.reduce((n,p)=>n+(p.q===owner ? 0 : Math.max(0,AI.apart-Math.hypot(x-p.x,y-p.y))),0);
    const risk=approachRisk(A.hazards,{x:from[0],y:from[1]},{x,y});
    const sc=cover*30+(D-Math.hypot(tgt.x-x,tgt.y-y))*.65-Math.abs(da)*10-crowd-risk*6;
    if (sc > bs) { bs = sc; best = [r1(x), r1(y)]; }
  }
  return best;
}
const reserve = (A, owner, x, y) => { A.spots = (A.spots || []).filter(p => p.q !== owner); A.spots.push({ q: owner, x, y }); };

// What a group is doing right now.
function groupInfo(s, q, key) {
  const g = key === String(q.id) ? q : (q.teams || []).find(t => String(q.id) + t.key === key);
  const mem = (g ? g.unitIds : []).map(id => s.units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken);
  if (!mem.length) return null;
  const c = centre(mem);
  return { key, g, mem, c, n: mem.length, moving: mem.some(u => (u.path && u.path.length) || (u.order && u.order.kind === 'move')),
    busy: mem.some(u => u.groupHit || u.response || u.ride || u.shelter || u.hide || u.rescue || u.reaction),
    incoming: mem.filter(u => s.time - (u.shotAt ?? -1e9) < 2.5).length,
    firing: mem.some(u => u.supActive && s.time - (u.lastShot ?? -1e9) < 4), sees: mem.some(u => u.supSees) };
}
function setRole(s, info, role) { if (info) for (const u of info.mem) u.npcRole = role; }
function groupMove(s, ctx, A, q, info, x, y, mode, formation, look=q.ai?.tgt) {
  const p = standable(ctx.terrain, x, y); if (!p) return false;
  for (const u of info.mem) if (u.order?.group === info.key) u.order.stale = true;
  applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [info.key], mode: null });
  const facing=look && Math.hypot(look.x-p[0],look.y-p[1])>6 ?
    Math.atan2(look.y-p[1],look.x-p[0]) : undefined;
  applyCommand(s,ctx,{team:A.team,type:'squadMove',groups:[info.key],x:p[0],y:p[1],
    mode,formation,facing,spacing:AI.spacing,through:true,avoid:avoidList(A,info.key,info.c,...p)});
  q.ai.legT = s.time;
  const moved=info.mem.some(u=>u.order?.group===info.key && !u.order.stale);
  if (moved) {
    // Release the old whole-squad marker when the teams split and vice versa.
    const obsolete=info.g===q ? [q.id+'A',q.id+'B'] : [String(q.id)];
    A.spots=A.spots.filter(p=>!obsolete.includes(p.q));
    reserve(A,info.key,...p);
  }
  return moved;
}
function groupFire(s, ctx, A, info, tgt, r) {
  const f = info.g.focus;
  if (f && f.mode === 'suppress' && Math.hypot(f.x - tgt.x, f.y - tgt.y) < 6) return;
  applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [info.key], mode: 'suppress', x: r1(tgt.x), y: r1(tgt.y), r: r || AI.beaten });
}
// Is suppressive fire going into the target now (by this squad's support, its HMG, another squad, the mortar)?
function targetSuppressed(s, A, tgt, not = null) {
  const T0 = s.time - 3;
  if (s.units.some(u => u.alive && u.team === A.team && !(not && not.includes(u)) && (u.lastShot ?? -1e9) > T0 && u.lastImpact && Math.hypot(u.lastImpact.x - tgt.x, u.lastImpact.y - tgt.y) < AI.beaten + 25)) return true;   // fire going into the target or right beside it
  return s.ai.arty && s.time - s.ai.arty.he < 25;
}
// Has the enemy shown himself near the target (so moving needs covering fire)?
function enemyKnown(s, A, q, tgt) {
  return freshIntel(s, A.team).some(a => Math.hypot(a.x - tgt.x, a.y - tgt.y) < 150) || alive(s, q).some(u => s.time - (u.shotAt ?? -1e9) < 20);
}
// The place this squad is attacking: the reported enemy position nearest its goal (inside or close to the
// objective), else the building its goal is in, else the goal itself.
function pickTarget(s, ctx, A, q, o) {
  const P = q.ai, c = centre(alive(s, q));
  // the reported position nearest the squad (the one that can hurt it most), on the objective side of it
  const t = ctx.terrain;
  const reps = freshIntel(s, A.team).filter(a => Math.hypot(a.x - o.x, a.y - o.y) < 300 && Math.hypot(a.x - c[0], a.y - c[1]) < 450)
    .sort((a, b) => Math.hypot(a.x - c[0], a.y - c[1]) - Math.hypot(b.x - c[0], b.y - c[1]));
  // one the squad can see (and so fire on) first
  const bOf = a => { const i = t.at(a.x, a.y); return i >= 0 && t.type[i] === T.BUILDING ? t.building[i] : null; };
  const rep = reps.slice(0, 4).find(a => lineOfSight(t, c[0], c[1], 1.5, a.x, a.y, 1.5, [bOf(a)].filter(b => b != null)).clear) || reps[0];
  if (rep) { const i = t.at(rep.x, rep.y); return { x: rep.x, y: rep.y, b: i >= 0 && t.type[i] === T.BUILDING ? t.building[i] : null, intel: true }; }
  const i = t.at(P.gx, P.gy);
  return { x: P.gx, y: P.gy, b: i >= 0 && t.type[i] === T.BUILDING ? t.building[i] : null, intel: false };
}

// New objective (or new squads): lines of approach fanned out round the side they come from; HMG teams paired up.
function plan(s, ctx, A, o, zone, squads) {
  const rifles = squads.filter(q => q.kind !== 'tank' && q.kind !== 'mortar' && q.type !== 'hmg_team');
  const hmgs = squads.filter(q => q.type === 'hmg_team');
  // pair each free HMG team with a squad that has none
  for (const h of hmgs) {
    if (h.ai?.parent && rifles.some(q => q.id === h.ai.parent)) continue;
    const hc = centre(alive(s, h)), free = rifles.filter(r => !r.hmg || !hmgs.some(x => x.id === r.hmg));   // the nearest squad without one
    const q = free.sort((a, b) => { const ca = centre(alive(s, a)), cb = centre(alive(s, b)); return Math.hypot(ca[0] - hc[0], ca[1] - hc[1]) - Math.hypot(cb[0] - hc[0], cb[1] - hc[1]); })[0];
    if (!q || !Number.isFinite(hc[0])) continue; q.hmg = h.id; h.ai = { parent: q.id, phase: 'approach', t: s.time };
  }
  const fresh = rifles.filter(q => !q.ai || q.ai.zone !== zone);
  if (!fresh.length) return;
  const bears = fresh.map(q => { const c = centre(alive(s, q)); return Math.atan2(c[1] - o.y, c[0] - o.x); });
  const mean = Math.atan2(bears.reduce((a, b) => a + Math.sin(b), 0), bears.reduce((a, b) => a + Math.cos(b), 0));
  const order = fresh.map((q, i) => ({ q, b: bears[i] })).sort((a, b) => wrapA(a.b - mean) - wrapA(b.b - mean));
  const n = order.length, spread = Math.min(AI.fan, 0.45 * (n - 1));
  order.forEach(({ q }, i) => {
    let bearing = n > 1 ? mean - spread + 2 * spread * i / (n - 1) : mean;
    if (rifles.length > n) { const off = [0, 0.5, -0.5, 0.9, -0.9, 0.25, -0.25][A.fan++ % 7]; bearing = mean + off; }   // a later arrival takes a gap in the fan
    const goal=chooseEntry(s,ctx,A,o,q,bearing) || {gx:o.x,gy:o.y};
    q.ai = { zone, bearing, phase: 'approach', gx: goal.gx, gy: goal.gy, sx: r1(o.x + Math.cos(bearing) * AI.stage), sy: r1(o.y + Math.sin(bearing) * AI.stage),
      t: s.time, legT: s.time, tries: 0, mover: 'B', fails: 0 };
  });
}

// The HMG team: a spot well back on its squad's side with a view of the target; fire on it; a new spot if blind.
function hmgStep(s, ctx, A, h, q, tgt) {
  const info = groupInfo(s, h, String(h.id)); if (!info || info.busy) return;
  setRole(s, info, 'hmg');
  const H = h.ai ||= { t: s.time }; if (!q || !q.ai || q.ai.phase === 'approach' && Math.hypot(info.c[0] - tgt.x, info.c[1] - tgt.y) > AI.stage + 250) {
    // keep up with the squad on the way in
    const m = q && alive(s, q), p = m && m.length ? centre(m) : null;   // keep close behind the squad
    if (p && !info.moving && Math.hypot(p[0] - info.c[0], p[1] - info.c[1]) > 30) { const a = Math.atan2(info.c[1] - p[1], info.c[0] - p[0]); groupMove(s, ctx, A, h, info, p[0] + Math.cos(a) * 15, p[1] + Math.sin(a) * 15, 'hurry', 'line'); }
    return;
  }
  if (info.moving) return;
  if (!H.spot || (H.blind != null && s.time - H.blind > AI.blind)) {
    // a spot on the squad's side with a view of the target: the preferred distance first, closer each time it fails
    const band = AI.hmgBand.slice(0, 2 + Math.min(4, H.moves || 0));
    // first choice: right here or close by, if it has a view (an HMG walking about under fire is slow and exposed)
    let sp = !H.spot && Math.hypot(info.c[0] - tgt.x, info.c[1] - tgt.y) < 900 ? viewSpot(s, ctx, A, tgt, info.c, { r: 32, owner: info.key }) : null;
    sp ||= viewSpot(s, ctx, A, tgt, null, { bearing: Math.atan2(info.c[1] - tgt.y, info.c[0] - tgt.x), band, owner: info.key });
    // fallback: no view from anywhere on that side: next to the squad's support group
    if (!sp && q.ai.phase === 'fight' && q.unitIds) { const m = alive(s, q); if (m.length) sp = viewSpot(s, ctx, A, tgt, centre(m), { r: 50, owner: info.key }); }
    H.moves = (H.moves || 0) + 1; H.blind = null; H.walks = 0;
    if (sp && (!H.spot || Math.hypot(sp[0] - H.spot[0], sp[1] - H.spot[1]) > 5)) { H.spot = sp; groupMove(s, ctx, A, h, info, sp[0], sp[1], 'hurry', 'line', tgt); return; }
  }
  if (H.spot && Math.hypot(info.c[0] - H.spot[0], info.c[1] - H.spot[1]) > 15 && (H.walks = (H.walks || 0) + 1) < 4) { groupMove(s, ctx, A, h, info, H.spot[0], H.spot[1], 'normal', 'line', tgt); return; }
  groupFire(s, ctx, A, info, tgt);
  if (info.sees) H.blind = null; else H.blind ??= s.time;
}

function squadStep(s, ctx, A, q, o, zone) {
  const mem = alive(s, q), P = q.ai, t = ctx.terrain;
  if (!mem.length || mem.some(u => u.ride)) return;
  const c = centre(mem), dObj = Math.hypot(c[0] - o.x, c[1] - o.y);
  const whole = groupInfo(s, q, String(q.id)); if (!whole) return;
  const redirected=!whole.busy && reconsider(s,ctx,A,o,q,c);
  const tgt = P.phase === 'approach' ? { x: P.gx, y: P.gy, b: null } : (P.tgt = pickTarget(s, ctx, A, q, o));
  const h = q.hmg && s.squads.find(g => g.id === q.hmg);
  if (h && alive(s, h).length) hmgStep(s, ctx, A, h, q, tgt);

  // 1. Approach: the whole squad to its staging point (fired on before that: start fighting where it is).
  if (mem.some(u=>u.response || u.groupHit)) { P.why='responding to fire'; return; }
  if (whole.busy && mem.some(u=>u.reaction)) { P.why='taking cover'; return; }
  if (P.phase === 'approach') {
    setRole(s, whole, 'move');
    if (redirected && whole.moving && !mem.some(u=>u.contact?.until>s.time)) {
      groupMove(s,ctx,A,q,whole,P.sx,P.sy,dObj>AI.approach+200?'hurry':'normal','double');
      return;
    }
    if (whole.moving) {
      const d = pathHitsDanger(A, mem, P.legT);
      if (d) { const a = Math.atan2(P.sy - c[1], P.sx - c[0]) + 0.6; groupMove(s, ctx, A, q, whole, c[0] + Math.cos(a) * AI.leg, c[1] + Math.sin(a) * AI.leg, 'normal', 'double'); }
      if (dObj < AI.approach && q.mode === 'hurry') applyCommand(s, ctx, { team: A.team, type: 'pace', groups: [String(q.id)], mode: 'normal' });
      if (!mem.some(u => u.contact && u.contact.until > s.time && !u.contact.armour)) return;
    }
    const contactNow = mem.some(u => u.contact && u.contact.until > s.time && !u.contact.armour);
    const dStage = Math.hypot(c[0] - P.sx, c[1] - P.sy);
    if (!contactNow && dStage > 40 && dObj > AI.stage * 0.8 && P.tries < 4) {
      P.tries++;
      if (!groupMove(s, ctx, A, q, whole, P.sx, P.sy, dObj > AI.approach + 200 ? 'hurry' : 'normal', builtUp(t, c[0], c[1]) ? 'column' : 'double')) { P.sx = r1((P.sx + o.x) / 2); P.sy = r1((P.sy + o.y) / 2); }
      return;
    }
    if (whole.moving) applyCommand(s, ctx, { team: A.team, type: 'stop', groups: [String(q.id)] });
    P.phase = 'fight'; P.hold = s.time + 2; return;
  }
  if (s.time < (P.hold || 0)) return;

  // 2. Fight: support group + movement group (or the whole squad as one group if a team is too small).
  const A1 = groupInfo(s, q, q.id + 'A'), B1 = groupInfo(s, q, q.id + 'B');
  const split = A1 && B1 && A1.n >= 2 && B1.n >= 2;
  if (P.swapping && !whole.moving && !whole.busy) {
    if (split) P.mover=P.mover==='A'?'B':'A';
    P.swapping=false;
  }
  const mover = split ? (P.mover === 'A' ? A1 : B1) : whole, support = split ? (P.mover === 'A' ? B1 : A1) : null;
  // covering fire must come from someone other than the movers themselves
  const known = enemyKnown(s, A, q, tgt), cover = targetSuppressed(s, A, tgt, mover.mem) || smokeShare(s, mover.c[0], mover.c[1], tgt.x, tgt.y) > 0.8;
  if (mover.busy || (support && support.busy)) { P.why = 'busy (taking cover / reacting)'; return; }
  setRole(s, mover, 'movement'); if (support) setRole(s, support, 'support');
  const near = Math.hypot(mover.c[0] - P.gx, mover.c[1] - P.gy), inside = mem.some(u => inZone(o, u.x, u.y));

  // a team too far behind closes up first (under the same rule: only while the target is being suppressed)
  if (split && Math.hypot(A1.c[0] - B1.c[0], A1.c[1] - B1.c[1]) > AI.regroup && !A1.moving && !B1.moving) {
    const back = Math.hypot(A1.c[0] - tgt.x, A1.c[1] - tgt.y) > Math.hypot(B1.c[0] - tgt.x, B1.c[1] - tgt.y) ? A1 : B1, front = back === A1 ? B1 : A1;
    if (!known || cover) { setRole(s, back, 'regroup'); const a = Math.atan2(front.c[1] - back.c[1], front.c[0] - back.c[0]); groupMove(s, ctx, A, q, back, front.c[0] - Math.cos(a) * AI.groupGap, front.c[1] - Math.sin(a) * AI.groupGap, 'hurry', 'line'); P.hold = s.time + 4; P.why = 'closing up'; return; }
  }
  // the support group: a position with a view of the target, then fire on it
  if (support && !support.moving && !(inside && near<24)) {
    // out of range or no view: a firing position in range with a view of the target, on its own side (a short move
    // while nobody is shooting at it; under fire it shoots back from where it is)
    const dS = Math.hypot(support.c[0] - tgt.x, support.c[1] - tgt.y);
    if ((!support.sees || dS > AI.fireRange * 1.15) && (P.supT == null || s.time - P.supT > AI.blind) && support.incoming === 0) {
      P.supT = s.time;
      const sp = viewSpot(s, ctx, A, tgt, null, { bearing: Math.atan2(support.c[1] - tgt.y, support.c[0] - tgt.x), band: AI.supBand, owner: support.key, size:support.n }) || viewSpot(s, ctx, A, tgt, support.c, { r: 40, owner: support.key, size:support.n });
      if (sp && Math.hypot(sp[0] - support.c[0], sp[1] - support.c[1]) > 6) { groupMove(s, ctx, A, q, support, sp[0], sp[1], dS > AI.fireRange * 1.5 ? 'hurry' : 'normal', 'line'); P.why = 'support group moving to a firing position'; return; }
    }
    groupFire(s, ctx, A, support, tgt);
  }
  // the movement group, while moving: shot at or a man down -> stop, take cover, fire back; the squad waits
  if (mover.moving) {
    const lost = q.unitIds.length - mem.length;
    if ((mover.incoming >= 2 || lost > (P.lost ?? lost)) && near > AI.assault) {
      P.lost = lost;
      applyCommand(s, ctx, { team: A.team, type: 'stop', groups: [mover.key] });
      // Each soldier can now answer his own contact or run to nearby cover.
      // Do not replace that estimate with the objective or a new group move.
      P.interrupted = (P.interrupted || 0) + 1; P.hold = s.time + 3; P.why = 'movers shot at: taking cover'; return;
    }
    P.lost = lost;
    const d = pathHitsDanger(A, mover.mem, P.legT);
    if (d) { applyCommand(s, ctx, { team: A.team, type: 'stop', groups: [mover.key] }); P.hold = s.time + 2; }
    P.why = 'bounding'; return;
  }
  P.lost = q.unitIds.length - mem.length;
  // Each squad holds its own entry even when several squads see the
  // same threat. Bring up the other team to a separate position inside.
  if (inside && near<24) {
    if (tgt.intel) {
      groupFire(s,ctx,A,mover,tgt);
      if (support && !support.moving) groupFire(s,ctx,A,support,tgt);
    }
    if (support && !support.moving && !support.mem.some(u=>inZone(o,u.x,u.y))) {
      const a=P.bearing;
      for (const da of [2.1,-2.1,Math.PI,1.5,-1.5]) {
        const x=P.gx+Math.cos(a+da)*22,y=P.gy+Math.sin(a+da)*22;
        if (inZone(o,x,y) && !A.spots.some(p=>p.q!==support.key && Math.hypot(p.x-x,p.y-y)<15) &&
            groupMove(s,ctx,A,q,support,x,y,'normal','line',tgt)) break;
      }
    }
    P.why='holding the objective'; return;
  }
  // Fire superiority first: with the enemy known, the movers only go while fire is going into the target (or smoke
  // covers them); until then they fire on it too.
  if (known && !cover) {
    P.waitSince ??= s.time;
    const calm = mem.every(u => s.time - (u.shotAt ?? -1e9) > 20);
    if (!(calm && s.time - P.waitSince > AI.patience)) { groupFire(s, ctx, A, mover, tgt); P.why = 'waiting for covering fire'; return; }   // fallback: nobody is shooting at them and no cover comes
  }
  P.waitSince = null;
  if (mover.incoming >= 2) { groupFire(s, ctx, A, mover, tgt); P.why = 'under fire: firing back'; return; }
  // 3. Close enough: the movers rush the target, the support group follows once they are in.
  if (near <= AI.assault || inside) {
    setRole(s, mover, 'assault');
    if (!builtUp(t, mover.c[0], mover.c[1]) && !P.smoked && throwScreen(s, ctx, A, q, mover, tgt)) { P.smoked = true; P.hold = s.time + 5; P.why = 'throwing smoke'; return; }
    P.smoked = false;
    const g = [P.gx, P.gy];
    if (!groupMove(s, ctx, A, q, mover, g[0], g[1], 'hurry', 'arrow')) { const sp = spotIn(s, ctx, o, false); P.gx = sp[0]; P.gy = sp[1]; }
    P.hold = s.time + 6; P.why = 'assaulting'; return;
  }
  // 4. A bound: to the best free cover 30-60 m on; across open ground with a smoke screen first. Then swap roles.
  const sp = boundSpot(s, ctx, A, mover.key, mover.c, {x:P.gx,y:P.gy}, support ? support.c : null);
  const open = !builtUp(t, mover.c[0], mover.c[1]);
  if (open && known && !P.smoked && throwScreen(s, ctx, A, q, mover, tgt)) { P.smoked = true; P.hold = s.time + 5; P.why = 'throwing smoke'; return; }
  P.smoked = false;
  if (sp && groupMove(s, ctx, A, q, mover, sp[0], sp[1], open ? 'hurry' : 'normal', formationFor(s, t, mover.c[0], mover.c[1], (P.legs = (P.legs || 0) + 1) + q.id))) {
    P.fails = 0;
    if (split) P.swapping=true;
    P.hold = s.time + 2; P.why = 'bounding'; return;
  }
  // Fallback: no bound possible from here (no way through, every spot taken): try the goal, then a new goal.
  P.fails++;
  if (P.fails >= 2 && !groupMove(s, ctx, A, q, mover, P.gx, P.gy, 'normal', 'column')) { const g = spotIn(s, ctx, o, false); P.gx = g[0]; P.gy = g[1]; P.bearing += 0.4; }
  P.hold = s.time + 3;
}

// Smoke grenades thrown 20-30 m out towards the target. False if nobody in the group has one.
function throwScreen(s, ctx, A, q, info, tgt) {
  const n = s.smoke?.length || 0;
  if (!info.mem.some(u => u.smoke > 0)) {   // no hand smoke left: the grenadier's launcher blinds the windows they are firing from (Dec 17)
    if (!info.mem.some(u => u.glSmoke > 0 && Math.hypot(tgt.x - u.x, tgt.y - u.y) <= GL.range)) return false;
    applyCommand(s, ctx, { team: A.team, type: 'smoke', groups: [info.key], x: r1(tgt.x), y: r1(tgt.y), r: 0 });
    return (s.smoke?.length || 0) > n;
  }
  const c = info.c, a = Math.atan2(tgt.y - c[1], tgt.x - c[0]), d = 24;
  applyCommand(s, ctx, { team: A.team, type: 'smoke', groups: [info.key], x: r1(c[0] + Math.cos(a) * d), y: r1(c[1] + Math.sin(a) * d), r: 14 });
  return (s.smoke?.length || 0) > n || s.effects.some(e => e.kind === 'toss' && e.team === A.team);
}

// The mortar: HE into the objective while none of their own are close to it, smoke in front of the assault squads.
function mortarStep(s, ctx, A, q, o, squads) {
  const tube = s.units.find(u => u.id === q.tube); if (!tube || !tube.alive) return;
  const M = AI.mortar, spec = ART[tube.wpn], mem = alive(s, q); if (!mem.length) return;
  const d = Math.hypot(tube.x - o.x, tube.y - o.y);
  if (d > spec.maxRange * 0.9) {   // too far: walk closer first
    const moving = mem.some(u => u.path && u.path.length);
    if (!moving && s.time - (q.ai?.t || -1e9) > 20) { const a = Math.atan2(tube.y - o.y, tube.x - o.x), L = spec.maxRange * 0.6;
      q.ai = { zone: -1, t: s.time }; applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [String(q.id)], x: r1(o.x + Math.cos(a) * L), y: r1(o.y + Math.sin(a) * L), mode: 'normal' }); }
    return;
  }
  if (s.time - A.arty.refill > M.refill) { A.arty.refill = s.time; tube.shells = Math.min(spec.standby, (tube.shells || 0) + 8); if (tube.smokeShells<M.smokeStart) tube.smokeShells = Math.min(M.smokeStart, (tube.smokeShells || 0) + 6); }   // the ammunition bearers bring more from the base
  if (tube.mission || tube.deploy !== 'ready') return;
  const men = s.units.filter(u => u.alive && u.team === A.team && !u.kind && !u.mounted && u.squad !== q.id);
  const assault = squads.filter(g => g.ai && g.ai.zone === s.inv.cur && !g.kind && g.type !== 'hmg_team').map(g => ({ g, c: centre(alive(s, g)) })).filter(x => x.c && Number.isFinite(x.c[0]));
  const near = assault.filter(x => Math.hypot(x.c[0] - o.x, x.c[1] - o.y) < 360);
  // smoke: when assault squads are closing in, put it at the edge of the objective on their side
  if (near.length && (tube.smokeShells || 0) >= 3 && s.time - A.arty.smoke > M.smoke) {
    const [cx, cy] = [near.reduce((a, x) => a + x.c[0], 0) / near.length, near.reduce((a, x) => a + x.c[1], 0) / near.length];
    const dd = Math.hypot(cx - o.x, cy - o.y), k = Math.min(1, 25 / Math.max(1, dd)), sx = o.x + (cx - o.x) * k, sy = o.y + (cy - o.y) * k;   // on the defenders, a little to the near side
    if (!men.some(u => Math.hypot(u.x - sx, u.y - sy) < 35)) {
      A.arty.smoke = s.time; applyCommand(s, ctx, { team: A.team, type: 'fireMission', groups: [String(q.id)], x: r1(sx), y: r1(sy), r: 45, rounds: M.smokeRounds, ammo: 'smoke' });
      s.log.push({ team: A.team, t: s.time, msg: 'Smoke mission ordered' }); return;
    }
  }
  if (!A.artillery || (tube.shells || 0) < 2 || s.time - A.arty.he < M.he) return;
  if (!assault.some(x => Math.hypot(x.c[0] - o.x, x.c[1] - o.y) < M.start)) return;   // softening up starts as the assault squads draw near
  // HE: the freshest report from inside the objective, else its centre; never with their own men close (allowing
  // for how widely unobserved rounds fall), so it lifts as the assault squads get in
  const intel = freshIntel(s, A.team).filter(a => Math.hypot(a.x - o.x, a.y - o.y) < 140).sort((a, b) => b.n - a.n)[0];
  const tx = intel ? intel.x : o.x, ty = intel ? intel.y : o.y, spread = 30 + 30 + 30 * Math.hypot(tube.x - tx, tube.y - ty) / 1000;
  if (men.some(u => Math.hypot(u.x - tx, u.y - ty) < M.close + spread)) return;
  A.arty.he = s.time;
  applyCommand(s, ctx, { team: A.team, type: 'fireMission', groups: [String(q.id)], x: r1(tx), y: r1(ty), r: 30, rounds: M.heRounds, ammo: 'he' });
}

function gunSupport(s,ctx,o,nearest) {
  const a=s.ai;
  if (!a.artillery) return;
  const gun=s.units.find(u=>u.alive && u.team===a.team && u.wpn==='l118');
  if (!gun) return;
  const zone=s.inv.cur;
  const risk=nearest<110 || s.units.some(u=>u.alive && u.team===a.team && !u.kind && inZone(o,u.x,u.y));
  const send=type=>applyCommand(s,ctx,{team:a.team,type,groups:[String(gun.squad)],
    x:o.drop.x,y:o.drop.y,ammo:'he',rounds:Math.min(gun.shells,4),r:34});
  if (gun.mission && (risk || a.fireZone!==zone)) send('ceaseFire');
  if (!risk && a.fireZone!==zone && !gun.mission && gun.deploy==='ready' && gun.shells &&
      (nearest<650 || s.time-s.invasion.prep>120)) {
    send('fireMission');
    if (gun.mission) a.fireZone=zone;
  }
}

// Only completed obstacles seen by a member of this wave affect routing.
// Remember them briefly, without looking at enemy orders or blueprints.
function observedCover(s,t,A) {
  const seen=(A.seenCover||[]).filter(h=>s.time-h.t<90);
  if((s.hasco?.length || s.sandbags?.length || s.wire?.length) && s.time>=(A.scanCover||0)) {
    A.scanCover=s.time+5;
    const eyes=s.units.filter(u=>u.team===A.team && u.alive && !u.kind && !u.mounted && !u.broken);
    for(const h of [...(s.hasco||[]),...(s.sandbags||[]),...(s.wire||[])]) {
      if(h.team===A.team || h.to) continue;
      const x=h.x??(h.a[0]+h.b[0])/2, y=h.y??(h.a[1]+h.b[1])/2;
      if(!eyes.some(u=>Math.hypot(x-u.x,y-u.y)<155 && smokeShare(s,u.x,u.y,x,y)<.5 &&
          lineOfSight(t,u.x,u.y,1.5,x,y,h.a?1:2.1,[u.building]).clear)) continue;
      const old=seen.find(p=>p.id===h.id);
      if(old) old.t=s.time;
      else seen.push({x,y,id:h.id,r:h.a?14:22,w:h.a?4:7,t:s.time});
    }
  }
  return A.seenCover=seen.slice(-32);
}

export function aiStep(s, ctx, dt) {
  const A = s.ai; if (!A || s.winner || !s.invasion) return;
  if ((A.t -= dt) > 0) return; A.t = level(s).think;
  A.danger ||= []; A.dead ||= []; A.arty ||= { he: -1e9, smoke: -1e9, refill: 0 }; A.fan ||= 0;
  const prep = s.invasion.prep || 0, m = musterOf(s, A.team);
  if (!A.wave) { if (s.time >= prep - AI.lead) {
    buyWave(s,ctx,AI.first);
    if (A.artillery) applyCommand(s,ctx,{team:A.team,type:'buy',...artyPoint(s,ctx),item:'l118'});
  } return; }
  if (inPrep(s)) return;
  markDanger(s, A);
  A.hazards=[...A.danger,...observedCover(s,ctx.terrain,A),...freshIntel(s,A.team).filter(r=>r.n>=3 && r.t>r.t0).map(r=>({
    x:r.x,y:r.y,r:Math.min(60,36+r.r),w:Math.min(10,2+Math.sqrt(r.n))
  }))];
  const squads = A.squads.map(id => s.squads.find(q => q.id === id)).filter(q => q && alive(s, q).length);
  A.squads = squads.map(q => q.id);
  const men = squads.reduce((a, q) => a + alive(s, q).length, 0);
  if (m && men < A.bought * AI.again && s.time - A.last >= AI.gap) {
    const tank = squads.some(q => q.kind === 'tank');
    buyWave(s, ctx, [...(!tank && m.money >= cost('tank') + 3 * cost('rifle') ? ['tank'] : []), ...AI.next]);
  }
  const zone = s.inv.cur, o = s.invasion.objectives[zone]; if (!o) return;
  // Slow the vehicle when it gets ahead of the infantry. It can catch
  // up again after a long road detour, and never has to wait indefinitely.
  const goal = o.drop || o;
  const distance = u => Math.hypot(goal.x - u.x, goal.y - u.y);
  const units = s.units.filter(u => u.alive && u.team === A.team && !u.mounted);
  const nearest = units.reduce((d, u) => u.kind ? d : Math.min(d, distance(u)), Infinity);
  gunSupport(s,ctx,o,nearest);
  for (const v of units) if (v.kind === 'tank' || v.apc) {
    const lead = nearest - distance(v);
    v.convoyLimit = !Number.isFinite(nearest) || lead < -55 ? null : lead > 45 ? 0.7 : 1.8;
  }
  const live = A.squads.map(id => s.squads.find(g => g.id === id));
  const owners=new Set(live.flatMap(q=>[String(q.id),q.id+'A',q.id+'B']));
  A.spots=(A.spots||[]).filter(p=>owners.has(p.q));
  plan(s, ctx, A, o, zone, live.filter(q => !q.apc && q.kind !== 'tank' && q.kind !== 'mortar'));
  for (const q of live) {
    if (q.kind === 'mortar') { mortarStep(s, ctx, A, q, o, live); continue; }
    if (q.type === 'hmg_team') {   // runs with its squad; on its own (its squad gone) it supports the attack on the objective
      if (!live.some(g => g.hmg === q.id && g.ai)) { const c = centre(alive(s, q)); hmgStep(s, ctx, A, q, { ai: { phase: 'fight', bearing: Math.atan2(c[1] - o.y, c[0] - o.x) } }, { x: o.x, y: o.y, b: null }); }
      continue; }
    if (q.apc) {
      const v=alive(s,q).find(u=>u.apc);
      if (!v) continue;
      if (q.ai?.zone!==zone) {
        q.ai={zone,gx:goal.x,gy:goal.y,t:-1e9};
        applyCommand(s,ctx,{team:A.team,type:'focus',groups:[String(q.id)]});
      }
      const tgt=pickTarget(s,ctx,A,q,o);
      const d=Math.hypot(tgt.x-v.x,tgt.y-v.y);
      // Cover a reported contact or the approach into the objective.
      // Do not keep driving through the infantry once a firing lane opens.
      const clear=d<420 && lineOfSight(ctx.terrain,v.x,v.y,2.4,tgt.x,tgt.y,1.5,tgt.b==null?[]:[tgt.b]).clear;
      if (clear) {
        if (v.order) applyCommand(s,ctx,{team:A.team,type:'stop',groups:[String(q.id)]});
        groupFire(s,ctx,A,{g:q,key:String(q.id)},tgt,14);
      } else if (!v.order && s.time-q.ai.t>8) {
        const [x,y]=nearestVehicleSpot(ctx.terrain,goal.x,goal.y,100) || [goal.x,goal.y];
        applyCommand(s,ctx,{team:A.team,type:'squadMove',groups:[String(q.id)],x,y,mode:'normal'});
        q.ai.t=s.time;
      }
      continue;
    }
    if (q.kind !== 'tank') { squadStep(s, ctx, A, q, o, zone); continue; }
    // The tank: straight for the objective's drop point, at the infantry's pace.
    const mem = alive(s, q); if (!mem.length) continue;
    const c = centre(mem), moving = mem.some(u => (u.path && u.path.length) || (u.order && u.order.kind === 'move'));
    const g = q.ai, near = Math.hypot(c[0] - o.x, c[1] - o.y) < AI.approach;
    if (!g || g.zone !== zone || (!moving && !mem.some(u => inZone(o, u.x, u.y)) && s.time - g.t > 6)) {
      const [x, y] = spotIn(s, ctx, o, true);
      const spot = nearestVehicleSpot(ctx.terrain, x, y, 80) || [x, y];
      q.ai = { zone, x: spot[0], y: spot[1], t: s.time, tries: (g && g.zone === zone ? g.tries || 0 : 0) + 1 };
      applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [String(q.id)], x: spot[0], y: spot[1], mode: near ? 'normal' : 'hurry' });
      continue;
    }
    if (near && q.mode === 'hurry') applyCommand(s, ctx, { team: A.team, type: 'pace', groups: [String(q.id)], mode: 'normal' });
  }
}
