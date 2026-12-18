// Supply missions (Yusuf, Dec 16): instead of one truck bringing one crate, the defender picks an objective and any
// number of idle logistics trucks. The trucks fill themselves at the supply warehouse with what that objective needs
// (unbuilt defences first, then ammunition for the soldiers and guns there), then drive one shared route to it, park
// apart and set every crate down. The route is made at once and shown on the map; dragging one of its points to
// another reachable spot changes it for every truck on the mission. The host owns all of this.
import { truckPath } from './access.js';
import { inZone } from './zones.js';
import { roleTeam, inNoEntry, inNoPlayer } from './invasion.js';
import { ENG, TRUCK, makeLoad, loadText, rearSeats, rearTaken, seatsTaken, ridersOf, supplyBase, driveVia, dropCrate, driveDestination, nearestVehicleSpot, boardTruck, unloadTruck, freeCrates } from './game.js';
import { HELI, aloft, landingSpot } from './air.js';
import { DEFENDER_LIMIT, defenderCount } from './capacity.js';
import { idleTruck, objectiveNeeds, parkingSpot, atBase } from './operations.js';

const say = (s, msg) => s.log.push({ team: roleTeam(s,'defender'), t: s.time, msg });
const unit = (s, id) => s.units.find(u => u.id === id);
const r1 = v => Math.round(v * 10) / 10;
// A Chinook's crates hang in their own space (6 inside, 2 slung): its seats are separate.
export const crateRoom = (s, v, extraMen = 0) => v.heli ? Math.max(0, freeCrates(s, v)) : Math.max(0, Math.floor((rearSeats(v) - Math.max(0, seatsTaken(s, v) + extraMen - TRUCK.front)) / TRUCK.crateSeats));
const menOf = (s, q) => q.unitIds.map(id => unit(s, id)).filter(u => u && u.alive && !u.broken && !u.kind && !u.ride);
export const freeSeats = (s, v) => v.heli ? HELI.seats - seatsTaken(s, v) : TRUCK.seats + TRUCK.front - v.loads.length * TRUCK.crateSeats - seatsTaken(s, v);
// Dec 17 (Yusuf): a Chinook can be sent on a supply mission too. It flies straight from point to point (no route) and
// lands on the clear ground nearest each stop.
export const missionCraft = (s, v, team) => idleTruck(s, v, team) || (!!v?.heli && v.alive && v.team === team && !v.run && !v.trip && !v.convoy && !v.order && !aloft(v) && !seatsTaken(s, v));
// Send a truck (by road, through the route points) or a Chinook (straight there) to (x, y).
function go(s, ctx, v, x, y, via) {
  if (!v.heli) return driveVia(s, ctx, v, x, y, via);
  const M = v.convoy; if (M.dest && M.dest[0] === x && M.dest[1] === y && (v.order || aloft(v))) return true;
  M.dest = [x, y]; return driveVia(s, ctx, v, x, y, []);
}
// Has it got there: a truck within r m; a Chinook landed at the spot it was sent to for (x, y).
const reached = (v, x, y, r) => v.heli ? !aloft(v) && !v.order && !!v.asked && Math.hypot(v.asked[0] - x, v.asked[1] - y) < 1 : Math.hypot(v.x - x, v.y - y) <= r;
// Troops to take along (Dec 16, Yusuf): squads waiting at the army base, each put in one truck with room for all of it;
// the seats they take come off that truck's crates. Returns { truckId: [squad ids] } and the squads left behind.
export function seatTroops(s, trucks, squadIds, team, zone) {
  const o = s.invasion?.objectives[zone], waiting = new Set(atBase(s, team).map(q => q.id)), seats = new Map(trucks.map(v => [v.id, freeSeats(s, v)]));
  let room = o ? DEFENDER_LIMIT - defenderCount(s, o) : 0;
  const plan = {}, left = [];
  for (const id of [...new Set(squadIds || [])]) {
    const q = s.squads.find(g => g.id === id), n = q && waiting.has(id) ? menOf(s, q).length : 0;
    const v = n && n <= room && trucks.find(t => seats.get(t.id) >= n);
    if (!v) { if (q) left.push(q.name); continue; }
    seats.set(v.id, seats.get(v.id) - n); room -= n; (plan[v.id] ||= []).push(id);
  }
  return { plan, left };
}
const ENG_KINDS = ['sandbags', 'wire', 'traps', 'mines'];

// What a mission to this objective would load, in order, for `slots` crate spaces.
export function missionLoads(s, zone, slots) {
  const N = objectiveNeeds(s, zone); if (!N || slots <= 0) return [];
  const coming = {};   // already on the way in other missions
  for (const v of s.units) if (v.alive && v.convoy && s.missions?.find(m => m.id === v.convoy.id)?.zone === zone) for (const l of v.convoy.loads || []) coming[l.ammo] = (coming[l.ammo] || 0) + l.n;
  const out = [];
  for (const k of ENG_KINDS) { const short = (N.need[k] || 0) - (N.site[k] || 0) - (coming[k] || 0); for (let n = Math.ceil(Math.max(0, short - 0.05) / ENG[k].crate); n > 0 && out.length < slots; n--) out.push(makeLoad(k)); }
  const guns = Object.keys(N.guns), soldiers = N.men + N.postCount + N.areaMen > 0;
  if (soldiers && !N.ammo.infantry && !coming.infantry && out.length < slots) out.push(makeLoad('infantry'));
  for (const cal of guns) if (out.length < slots && !N.ammo[cal + '/he']) out.push(makeLoad('he', cal));
  // fill what is left: ammunition first (soldiers will come), then building stores
  const filler = ['infantry', ...guns.map(c => 'he/' + c), 'sandbags', 'wire'];
  for (let i = 0; out.length < slots && filler.length; i++) { const [a, cal] = filler[i % filler.length].split('/'); out.push(makeLoad(a, cal)); }
  return out;
}

// The route: the road path from the warehouse to the objective, with a few points the player can drag.
function routeLine(s, ctx, from, points, to) {
  const pts = [...points, [to.x, to.y]], line = [[from.x, from.y]]; let ax = from.x, ay = from.y;
  for (const [x, y] of pts) { const leg = truckPath(s,ctx,ax,ay,x,y); if (!leg) return null; for (const p of leg) line.push([r1(p[0]), r1(p[1])]); [ax, ay] = [x, y]; }
  return line;
}
function makeRoute(s, ctx, from, to) {
  const path = truckPath(s,ctx,from.x,from.y,to.x,to.y); if (!path) return null;
  const cum = [0]; let prev = [from.x, from.y];
  for (const p of path) { cum.push(cum[cum.length - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1])); prev = p; }
  const total = cum[cum.length - 1], n = Math.max(1, Math.min(8, Math.round(total / 350))), points = [];
  const t = ctx.terrain, ground = p => { const c = t.at(p[0], p[1]); return c >= 0 && t.carRoad[c] && !(t.deckId && t.deckId[c] >= 0); };   // never a point on a bridge
  for (let k = 1; k <= n; k++) { const want = total * k / (n + 1); let i = Math.max(1, cum.findIndex(c => c >= want));
    for (let d = 0; d < 40; d++) { const j = [i - d, i + d].find(j => j >= 1 && j <= path.length && ground(path[j - 1])); if (j) { i = j; break; } }
    const p = path[i - 1]; if (ground(p)) points.push([r1(p[0]), r1(p[1])]); }
  // keep only points the route can really go through (else the straight road route, with no points)
  const keep = []; let a = [from.x, from.y];
  for (const p of points) if (truckPath(s,ctx,a[0],a[1],p[0],p[1])) { keep.push(p); a = p; }
  return routeLine(s, ctx, from, keep, to) ? keep : [];
}

// cmd { type: 'mission', zone, trucks: [ids] }
export function createMission(s, ctx, cmd) {
  const team = cmd.team, o = s.invasion?.objectives[cmd.zone];
  if (!o || team !== roleTeam(s, 'defender') || cmd.zone < s.inv.cur || !o.drop) return;
  const trucks = [...new Set(cmd.trucks || [])].map(id => unit(s, id)).filter(v => missionCraft(s, v, team));
  if (!trucks.length) return say(s, 'Choose at least one idle logistics truck or Chinook');
  const from = supplyBase(s, team); if (!from) return;
  const air=trucks.every(v=>v.heli);
  const park=(air && s.plans[cmd.zone].lz) || parkingSpot(s,ctx,trucks[0],o);
  const points = air ? [] : makeRoute(s, ctx, from, park); if (!points) return say(s, 'No road from the warehouse to ' + o.name);
  const m = { id: s.nextId++, team, zone: cmd.zone, name: 'Supply mission to ' + o.name, from: { x: r1(from.x), y: r1(from.y) }, to: { x: park.x, y: park.y }, points, trucks: trucks.map(v => v.id), ...(air ? { air: true } : {}) };
  m.line = air ? [[m.from.x, m.from.y], [m.to.x, m.to.y]] : routeLine(s, ctx, m.from, m.points, m.to); if (!m.line) return say(s, 'No road from the warehouse to ' + o.name);
  const { plan: troops, left } = seatTroops(s, trucks, cmd.squads, team, cmd.zone);
  const men = v => (troops[v.id] || []).reduce((a, id) => a + menOf(s, s.squads.find(q => q.id === id)).length, 0);
  const plan = missionLoads(s, cmd.zone, trucks.reduce((a, v) => a + crateRoom(s, v, men(v)), 0));
  if (left.length) say(s, 'No seat or no room at ' + o.name + ' for ' + left.join(', '));
  for (const v of trucks) {
    const loads = plan.splice(0, crateRoom(s, v, men(v))), squads = troops[v.id] || [];
    v.convoy = { id: m.id, phase: squads.length ? 'toBase' : 'toWarehouse', loads, squads, t: 0 };
    v.order = null; v.path = [];
  }
  (s.missions ||= []).push(m);
  const word = v => v.heli ? 'Chinook' : 'truck', kinds = [...new Set(trucks.map(word))];
  say(s, m.name + ': ' + trucks.length + ' ' + kinds.map(k => k + (trucks.filter(v => word(v) === k).length > 1 ? 's' : '')).join(' and ') + (Object.keys(troops).length ? ' collecting troops, then to the warehouse' : ' heading to the warehouse'));
}

// cmd { type: 'missionRoute', mission, index, x, y }: move one route point. Kept only if the whole route still works.
export function moveRoutePoint(s, ctx, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team);
  if (!m || !Number.isInteger(cmd.index) || cmd.index < 0 || cmd.index >= m.points.length || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
  const spot = driveDestination(ctx.terrain, cmd.x, cmd.y); if (!spot) return say(s, 'Route points must be on ground a truck can drive');
  const points = m.points.map((p, i) => i === cmd.index ? [r1(spot[0]), r1(spot[1])] : p), line = routeLine(s, ctx, m.from, points, m.to);
  if (!line) return say(s, 'No road that way: the route is unchanged');
  m.points = points; m.line = line;
  for (const id of m.trucks) { const v = unit(s, id); if (v?.alive && v.convoy?.phase === 'onRoute') followRoute(s, ctx, v, m); }
  say(s, m.name + ': route changed');
}
// cmd { type: 'missionDest', mission, zone }: send the whole mission to another objective still being defended. The
// route is made again from the warehouse; trucks already on the road turn towards the new one.
export function missionDest(s, ctx, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team), o = s.invasion?.objectives[cmd.zone];
  if (!m || !o || !o.drop || cmd.zone < s.inv.cur || cmd.zone === m.zone) return;
  const first = m.trucks.map(id => unit(s, id)).find(v => v?.alive && v.convoy?.id === m.id); if (!first) return;
  const park = (m.air && s.plans[cmd.zone].lz) || parkingSpot(s, ctx, first, o), points = m.air ? [] : makeRoute(s, ctx, m.from, park);
  if (!points) return say(s, 'No road from the warehouse to ' + o.name);
  Object.assign(m, { zone: cmd.zone, name: 'Supply mission to ' + o.name, to: { x: park.x, y: park.y }, points });
  m.line = m.air ? [[m.from.x, m.from.y], [m.to.x, m.to.y]] : routeLine(s, ctx, m.from, m.points, m.to);
  for (const id of m.trucks) { const v = unit(s, id); if (!v?.alive || v.convoy?.id !== m.id) continue;
    if (v.convoy.phase === 'parking' || v.convoy.phase === 'unloading') v.convoy.phase = 'onRoute';
    if (v.convoy.phase === 'onRoute') followRoute(s, ctx, v, m); }
  say(s, m.name + ': new destination');
}
export function cancelMission(s, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team); if (!m) return;
  for (const id of m.trucks) { const v = unit(s, id); if (v?.convoy?.id === m.id) { v.convoy = null; v.order = null; v.path = []; v.speed = 0; } }
  s.missions = s.missions.filter(q => q !== m);
  say(s, m.name + ' cancelled');
}

// The route points still ahead of a truck (nearer the objective than it is).
function followRoute(s, ctx, v, m) {
  if (v.heli) {
    const lz=s.plans[m.zone].lz;
    const p=lz ? landingSpot(s,ctx.terrain,lz.x,lz.y,v,45,(x,y)=>
      inZone(s.invasion.objectives[m.zone],x,y) && !inNoEntry(s,ctx,x,y) && !inNoPlayer(s,ctx,x,y))
      : [m.to.x,m.to.y];
    if (!p) return false;
    v.convoy.landing=p;
    return go(s,ctx,v,...p,[]);
  }
  const left = Math.hypot(v.x - m.to.x, v.y - m.to.y), ahead = m.points.filter(p => Math.hypot(p[0] - m.to.x, p[1] - m.to.y) < left - 5);
  return driveVia(s, ctx, v, m.to.x, m.to.y, ahead);
}

// One truck's turn on its mission (called from the truck step while it has no order to drive).
export function missionStep(s, ctx, v, dt) {
  const M = v.convoy, m = s.missions?.find(q => q.id === M.id), o = m && s.invasion.objectives[m.zone];
  const end = why => { v.convoy = null; if (why) say(s, v.name + ' · ' + why); if (m && !m.trucks.some(id => unit(s, id)?.convoy?.id === m.id)) s.missions = s.missions.filter(q => q !== m); };
  if (!m || !o) return end();
  if (m.zone < s.inv.cur) return end('Objective lost');
  if (M.phase === 'toBase') {   // fetch the troops from the army base first
    const qs = M.squads.map(id => s.squads.find(q => q.id === id)).filter(Boolean), mem = qs.flatMap(q => menOf(s, q));
    if (!mem.length) { M.phase = 'toWarehouse'; return; }
    const cx = mem.reduce((a, u) => a + u.x, 0) / mem.length, cy = mem.reduce((a, u) => a + u.y, 0) / mem.length;
    const spot = v.heli ? (M.dest || [r1(cx), r1(cy)]) : nearestVehicleSpot(ctx.terrain, cx, cy, 80, true) || [cx, cy];
    if (v.heli ? reached(v, spot[0], spot[1]) : Math.hypot(v.x - cx, v.y - cy) <= 35 && (v.speed || 0) < 0.5) {
      boardTruck(s, ctx, { truck: v.id, team: v.team }, qs.map(q => [String(q.id), q]));
      M.phase = 'boarding'; M.t = 120; return;
    }
    if (!go(s, ctx, v, spot[0], spot[1], [])) { M.phase = 'toWarehouse'; say(s, v.name + " · can't reach the troops at the army base"); }
    return;
  }
  if (M.phase === 'boarding') {
    const waiting = s.units.some(u => u.alive && u.board === v.id);
    if (waiting && (M.t -= dt) > 0) return;
    if (waiting) for (const u of s.units) if (u.board === v.id) u.board = null;   // whoever isn't in after two minutes stays behind
    const n = ridersOf(s, v).length; if (n) say(s, v.name + ' · ' + n + ' soldiers aboard');
    M.phase = 'toWarehouse'; return;
  }
  if (M.phase === 'toWarehouse') {
    if (reached(v, m.from.x, m.from.y, 45)) { M.phase = 'loading'; M.t = TRUCK.load; return; }
    if (!go(s, ctx, v, m.from.x, m.from.y, [])) return end("can't reach the warehouse");
    return;
  }
  if (M.phase === 'loading') {
    if ((M.t -= dt) > 0) return;
    const room = crateRoom(s, v); M.loads = M.loads.slice(0, room);
    for (const l of M.loads) v.loads.push({ ...l });
    say(s, v.name + ' loaded ' + (M.loads.length ? M.loads.map(loadText).join(', ') : 'nothing'));
    M.phase = 'onRoute';
    if (!followRoute(s, ctx, v, m)) return end('no route to ' + o.name);
    return;
  }
  if (M.phase === 'onRoute') {
    if (v.heli) { if (M.landing && reached(v,...M.landing)) { M.phase = 'unloading'; M.t = TRUCK.unload; return; } if (!followRoute(s, ctx, v, m)) return end('nowhere to land at ' + o.name); return; }
    if (inZone(o, v.x, v.y) && Math.hypot(v.x - m.to.x, v.y - m.to.y) < 60) {
      M.park = parkingSpot(s, ctx, v, o); M.phase = 'parking';
      if (Math.hypot(v.x - M.park.x, v.y - M.park.y) > 3 && driveVia(s, ctx, v, M.park.x, M.park.y, [])) return;
    } else { if (!followRoute(s, ctx, v, m)) return end('no route to ' + o.name); return; }
  }
  if (M.phase === 'parking') { M.phase = 'unloading'; M.t = TRUCK.unload; return; }
  if (M.phase === 'unloading') {
    if ((M.t -= dt) > 0) return;
    const n = v.loads.length; while (v.loads.length) dropCrate(s, v, 0, ctx.terrain, o);
    const g = s.squads.find(q => q.id === v.squad);
    if (g && ridersOf(s, v).length) unloadTruck(s, ctx, [[String(v.squad), g]]);
    return end(n || !ridersOf(s, v).length ? 'unloaded at ' + o.name : null);
  }
}
