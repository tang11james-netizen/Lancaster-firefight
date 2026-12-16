// Supply missions (Yusuf, Dec 16): instead of one truck bringing one crate, the defender picks an objective and any
// number of idle logistics trucks. The trucks fill themselves at the supply warehouse with what that objective needs
// (unbuilt defences first, then ammunition for the soldiers and guns there), then drive one shared route to it, park
// apart and set every crate down. The route is made at once and shown on the map; dragging one of its points to
// another reachable spot changes it for every truck on the mission. The host owns all of this.
import { findPath } from './terrain.js';
import { inZone } from './zones.js';
import { roleTeam } from './invasion.js';
import { ENG, TRUCK, makeLoad, loadText, rearSeats, rearTaken, supplyBase, driveVia, dropCrate, driveDestination } from './game.js';
import { idleTruck, objectiveNeeds, parkingSpot } from './operations.js';

const say = (s, msg) => s.log.push({ t: s.time, msg });
const unit = (s, id) => s.units.find(u => u.id === id);
const r1 = v => Math.round(v * 10) / 10;
export const crateRoom = (s, v) => Math.max(0, Math.floor((rearSeats(v) - rearTaken(s, v)) / TRUCK.crateSeats));
const ENG_KINDS = ['sandbags', 'wire', 'traps', 'mines'];

// What a mission to this objective would load, in order, for `slots` crate spaces.
export function missionLoads(s, zone, slots) {
  const N = objectiveNeeds(s, zone); if (!N || slots <= 0) return [];
  const coming = {};   // already on the way in other missions
  for (const v of s.units) if (v.alive && v.mission && s.missions?.find(m => m.id === v.mission.id)?.zone === zone) for (const l of v.mission.loads || []) coming[l.ammo] = (coming[l.ammo] || 0) + l.n;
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
  for (const [x, y] of pts) { const leg = findPath(ctx.terrain, ax, ay, x, y, [], { vehicle: true }); if (!leg) return null; for (const p of leg) line.push([r1(p[0]), r1(p[1])]); [ax, ay] = [x, y]; }
  return line;
}
function makeRoute(s, ctx, from, to) {
  const path = findPath(ctx.terrain, from.x, from.y, to.x, to.y, [], { vehicle: true }); if (!path) return null;
  const cum = [0]; let prev = [from.x, from.y];
  for (const p of path) { cum.push(cum[cum.length - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1])); prev = p; }
  const total = cum[cum.length - 1], n = Math.max(1, Math.min(8, Math.round(total / 350))), points = [];
  for (let k = 1; k <= n; k++) { const want = total * k / (n + 1); let i = cum.findIndex(c => c >= want); if (i < 1) i = 1; const p = path[i - 1]; points.push([r1(p[0]), r1(p[1])]); }
  return points;
}

// cmd { type: 'mission', zone, trucks: [ids] }
export function createMission(s, ctx, cmd) {
  const team = cmd.team, o = s.invasion?.objectives[cmd.zone];
  if (!o || team !== roleTeam(s, 'defender') || cmd.zone < s.inv.cur || !o.drop) return;
  const trucks = [...new Set(cmd.trucks || [])].map(id => unit(s, id)).filter(v => idleTruck(s, v, team) && crateRoom(s, v) > 0);
  if (!trucks.length) return say(s, 'Choose at least one idle logistics truck');
  const from = supplyBase(s, team); if (!from) return;
  const park = parkingSpot(s, ctx, trucks[0], o);
  const points = makeRoute(s, ctx, from, park); if (!points) return say(s, 'No road from the warehouse to ' + o.name);
  const m = { id: s.nextId++, team, zone: cmd.zone, name: 'Supply mission to ' + o.name, from: { x: r1(from.x), y: r1(from.y) }, to: { x: park.x, y: park.y }, points, trucks: trucks.map(v => v.id) };
  m.line = routeLine(s, ctx, m.from, m.points, m.to);
  const plan = missionLoads(s, cmd.zone, trucks.reduce((a, v) => a + crateRoom(s, v), 0));
  for (const v of trucks) {
    const loads = plan.splice(0, crateRoom(s, v));
    v.mission = { id: m.id, phase: 'toWarehouse', loads, t: 0 };
    v.order = null; v.path = [];
  }
  (s.missions ||= []).push(m);
  say(s, m.name + ': ' + trucks.length + ' truck' + (trucks.length > 1 ? 's' : '') + ' heading to the warehouse');
}

// cmd { type: 'missionRoute', mission, index, x, y }: move one route point. Kept only if the whole route still works.
export function moveRoutePoint(s, ctx, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team);
  if (!m || !Number.isInteger(cmd.index) || cmd.index < 0 || cmd.index >= m.points.length || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
  const spot = driveDestination(ctx.terrain, cmd.x, cmd.y); if (!spot) return say(s, 'Route points must be on ground a truck can drive');
  const points = m.points.map((p, i) => i === cmd.index ? [r1(spot[0]), r1(spot[1])] : p), line = routeLine(s, ctx, m.from, points, m.to);
  if (!line) return say(s, 'No road that way: the route is unchanged');
  m.points = points; m.line = line;
  for (const id of m.trucks) { const v = unit(s, id); if (v?.alive && v.mission?.phase === 'onRoute') followRoute(s, ctx, v, m); }
  say(s, m.name + ': route changed');
}
export function cancelMission(s, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team); if (!m) return;
  for (const id of m.trucks) { const v = unit(s, id); if (v?.mission?.id === m.id) { v.mission = null; v.order = null; v.path = []; v.speed = 0; } }
  s.missions = s.missions.filter(q => q !== m);
  say(s, m.name + ' cancelled');
}

// The route points still ahead of a truck (nearer the objective than it is).
function followRoute(s, ctx, v, m) {
  const left = Math.hypot(v.x - m.to.x, v.y - m.to.y), ahead = m.points.filter(p => Math.hypot(p[0] - m.to.x, p[1] - m.to.y) < left - 5);
  return driveVia(s, ctx, v, m.to.x, m.to.y, ahead);
}

// One truck's turn on its mission (called from the truck step while it has no order to drive).
export function missionStep(s, ctx, v, dt) {
  const M = v.mission, m = s.missions?.find(q => q.id === M.id), o = m && s.invasion.objectives[m.zone];
  const end = why => { v.mission = null; if (why) say(s, v.name + ' · ' + why); if (m && !m.trucks.some(id => unit(s, id)?.mission?.id === m.id)) s.missions = s.missions.filter(q => q !== m); };
  if (!m || !o) return end();
  if (m.zone < s.inv.cur) return end('Objective lost');
  if (M.phase === 'toWarehouse') {
    if (Math.hypot(v.x - m.from.x, v.y - m.from.y) <= 45) { M.phase = 'loading'; M.t = TRUCK.load; return; }
    if (!driveVia(s, ctx, v, m.from.x, m.from.y, [])) return end("can't reach the warehouse");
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
    if (inZone(o, v.x, v.y) && Math.hypot(v.x - m.to.x, v.y - m.to.y) < 60) {
      M.park = parkingSpot(s, ctx, v, o); M.phase = 'parking';
      if (Math.hypot(v.x - M.park.x, v.y - M.park.y) > 3 && driveVia(s, ctx, v, M.park.x, M.park.y, [])) return;
    } else { if (!followRoute(s, ctx, v, m)) return end('no route to ' + o.name); return; }
  }
  if (M.phase === 'parking') { M.phase = 'unloading'; M.t = TRUCK.unload; return; }
  if (M.phase === 'unloading') {
    if ((M.t -= dt) > 0) return;
    const n = v.loads.length; while (v.loads.length) dropCrate(s, v, 0, ctx.terrain, o);
    return end(n ? 'unloaded at ' + o.name : null);
  }
}
