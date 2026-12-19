// Supply missions (Yusuf, Dec 16): instead of one truck bringing one crate, the defender picks an objective and any
// number of idle logistics trucks. The requested crate count is filled in order of objective needs
// (unbuilt defences first, then ammunition for the soldiers and guns there), then drive one shared route to it, park
// apart and set every crate down. The route is made at once and shown on the map; dragging one of its points to
// another reachable spot changes it for every truck on the mission. The host owns all of this.
import { truckPath } from './access.js';
import { inZone } from './zones.js';
import { roleTeam, inNoEntry, inNoPlayer } from './invasion.js';
import { issueStock, ENG, ART, TRUCK, makeLoad, loadText, rearSeats, rearTaken, seatsTaken, ridersOf, supplyBase, driveVia, dropCrate, driveDestination, nearestVehicleSpot, boardTruck, unloadTruck, freeCrates } from './game.js';
import { HELI, aloft, landingSpot } from './air.js';
import { objectiveRoom } from './capacity.js';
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
export const missionCraft = (s, v, team) => idleTruck(s, v, team) || (!!v?.heli && !v.evacTrip && !v.assault && v.alive && v.team === team && !v.run && !v.trip && !v.convoy && !v.order && !aloft(v) && !seatsTaken(s, v));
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
  let room = o ? objectiveRoom(s, o) : 0;
  const plan = {}, left = [];
  for (const id of [...new Set(squadIds || [])]) {
    const q = s.squads.find(g => g.id === id), n = q && waiting.has(id) ? menOf(s, q).length : 0;
    const v = n && n <= room && trucks.find(t => seats.get(t.id) >= n);
    if (!v) { if (q) left.push(q.name); continue; }
    seats.set(v.id, seats.get(v.id) - n); room -= n; (plan[v.id] ||= []).push(id);
  }
  return { plan, left };
}
const ENG_KINDS = ['supplies','traps','mines'];

// What a mission to this objective would load, in order, for `slots` crate spaces.
export function missionLoads(s, zone, slots) {
  const N = objectiveNeeds(s, zone); if (!N || slots <= 0) return [];
  const coming = {};   // already on the way in other missions
  for (const v of s.units) if (v.alive && v.convoy && s.missions?.find(m => m.id === v.convoy.id)?.zone === zone) for (const l of [...v.loads.slice(0,v.convoy.onboard), ...v.convoy.loads]) {
    const k=l.cal ? l.cal+'/'+l.ammo : l.ammo;
    coming[k]=(coming[k]||0)+l.n;
  }
  const out = [];
  for (const k of ENG_KINDS) { const short = (N.need[k] || 0) - (N.site[k] || 0) - (coming[k] || 0); for (let n = Math.ceil(Math.max(0, short - 0.05) / ENG[k].crate); n > 0 && out.length < slots; n--) out.push(makeLoad(k)); }
  const guns = Object.keys(N.guns), soldiers = N.men + N.postCount + N.areaMen > 0;
  if (soldiers && !N.ammo.infantry && !coming.infantry && out.length < slots) out.push(makeLoad('infantry'));
  for (const cal of guns) if (out.length < slots && !N.ammo[cal + '/he'] && !coming[cal+'/he']) out.push(makeLoad('he', cal));
  // fill what is left: ammunition first (soldiers will come), then building stores
  const filler = ['infantry', ...guns.map(c => 'he/' + c), 'supplies'];
  for (let i = 0; out.length < slots && filler.length; i++) { const [a, cal] = filler[i % filler.length].split('/'); out.push(makeLoad(a, cal)); }
  return out;
}

// Used by the host and the preview in the objective panel. Count existing
// freight first. A partial delivery leaves unrequested cargo aboard.
// These keys also identify the sliders. The host creates the actual loads
// from its own catalogue, including ammunition type and calibre.
export const crateTypes=()=>['/supplies','/infantry','/mines','/traps','/cram',
  ...Object.keys(ART).filter(k=>k!=='cram').flatMap(k=>[k+'/he',k+'/smoke'])];
export const cargoKey=l=>(l.ammo==='he'||l.ammo==='smoke'?l.cal:'')+'/'+l.ammo;
export function missionPlan(s,team,zone,craft,squads,quantity,mix) {
  const {plan,left}=seatTroops(s,craft,squads,team,zone);
  const entries=craft.map(v=>{
    const ids=plan[v.id] || [];
    const soldiers=ids.flatMap(id=>menOf(s,s.squads.find(q=>q.id===id)));
    return {v,squads:ids,men:soldiers.length,room:crateRoom(s,v,soldiers.length)};
  });
  const capacity=entries.reduce((sum,e)=>sum+e.room+e.v.loads.length,0);
  if (mix!=null) {
    const types=crateTypes(), room=entries.reduce((n,e)=>n+e.room,0);
    const requested={}, carried={}, counts={}, limits={};
    for(const key of types) {
      const n=mix[key];
      requested[key]=Number.isInteger(n) ? Math.max(0,Math.min(n,capacity)) : 0;
      carried[key]=counts[key]=0;
    }
    for (const e of entries) {
      e.selected=[];
      for(const l of e.v.loads) {
        const k=cargoKey(l);
        carried[k]++;
        if(counts[k]<requested[k]) { e.selected.push(l); counts[k]++; }
      }
      e.onboard=e.selected.length;
    }
    const stock=[];
    for(const key of types) {
      const [cal,ammo]=key.split('/');
      while(counts[key]<requested[key] && stock.length<room) {
        stock.push(makeLoad(ammo,cal)); counts[key]++;
      }
    }
    for(const key of types) limits[key]=Math.max(carried[key],counts[key])+room-stock.length;
    for(const e of entries) e.loads=stock.splice(0,e.room);
    const count=Object.values(counts).reduce((n,k)=>n+k,0);
    return {capacity,count,left,counts,limits,entries:entries.filter(e=>e.men || e.onboard || e.loads.length)};
  }
  const count=Number.isInteger(quantity) ? Math.min(capacity,Math.max(0,quantity)) : capacity;
  let remaining=count;
  for (const e of entries) {
    e.onboard=Math.min(remaining,e.v.loads.length);
    remaining-=e.onboard;
  }
  const stock=missionLoads(s,zone,remaining);
  for (const e of entries) e.loads=stock.splice(0,e.room);
  return {capacity,count,left,entries:entries.filter(e=>e.men || e.onboard || e.loads.length)};
}

// The route: the road path from the warehouse to the objective, with a few points the player can drag.
function routeLine(s, ctx, from, points, to) {
  const pts = [...points, [to.x, to.y]], line = [[from.x, from.y]]; let ax = from.x, ay = from.y;
  for (const [x, y] of pts) { const leg = truckPath(s,ctx,ax,ay,x,y); if (!leg) return null; for (const p of leg) line.push([r1(p[0]), r1(p[1])]); [ax, ay] = [x, y]; }
  return line;
}
function makeRoute(s, ctx, from, to) {
  const path = truckPath(s,ctx,from.x,from.y,to.x,to.y); if (!path) return null;
  if (!path.length) return [];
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

// cmd { type: 'mission', zone, trucks: [ids], squads: [ids], quantity }
export function createMission(s, ctx, cmd) {
  const team = cmd.team, o = s.invasion?.objectives[cmd.zone];
  if (!o || team !== roleTeam(s, 'defender') || cmd.zone < s.inv.cur || !o.drop) return;
  if (cmd.mix!=null && (typeof cmd.mix!=='object' || Array.isArray(cmd.mix) ||
      Object.entries(cmd.mix).some(([k,v])=>!crateTypes().includes(k) || !Number.isInteger(v) || v<0))) return;
  if (s.winner || !Array.isArray(cmd.trucks) || (cmd.squads!=null && !Array.isArray(cmd.squads)) ||
      (cmd.quantity!=null && !Number.isInteger(cmd.quantity))) return;
  const craft=[...new Set(cmd.trucks)].map(id=>unit(s,id)).filter(v=>missionCraft(s,v,team));
  const {entries,left,counts}=missionPlan(s,team,cmd.zone,craft,cmd.squads,cmd.quantity,cmd.mix);
  if (cmd.mix && Object.keys(cmd.mix).some(k=>cmd.mix[k]!==counts[k]))
    return say(s,'Cargo no longer fits. Check transport and quantities.');
  const trucks=entries.map(e=>e.v);
  if (!trucks.length && craft.length) return say(s,'Select crates or troops for this objective');
  if (!trucks.length) return say(s, 'Choose at least one idle logistics truck or Chinook');
  const road=entries.filter(e=>!e.v.heli);
  const air=!road.length, routed=air ? entries : road;
  // A troops-only or preloaded trip starts where its passengers or cargo
  // are. It must work even when the warehouse road is cut.
  const from=routed.some(e=>e.loads.length) ? supplyBase(s,team)
    : routed.some(e=>e.men) ? s.sides[team].base : routed[0].v;
  if (!from) return;
  const park=(air && s.plans[cmd.zone].lz) || parkingSpot(s,ctx,road[0]?.v || trucks[0],o);
  const points = air ? [] : makeRoute(s, ctx, from, park); if (!points) return say(s, 'No road to ' + o.name);
  const m = { id: s.nextId++, team, zone: cmd.zone, name: 'Supply mission to ' + o.name, from: { x: r1(from.x), y: r1(from.y) }, to: { x: park.x, y: park.y }, points, trucks: trucks.map(v => v.id), ...(air ? { air: true } : {}) };
  m.line = air ? [[m.from.x, m.from.y], [m.to.x, m.to.y]] : routeLine(s, ctx, m.from, m.points, m.to); if (!m.line) return say(s, 'No road to ' + o.name);
  if (left.length) say(s, 'No seat or no room at ' + o.name + ' for ' + left.join(', '));
  for (const {v,loads,squads,onboard,men,selected} of entries) {
    if(selected) v.loads=[...selected,...v.loads.filter(l=>!selected.includes(l))];
    v.convoy={id:m.id,phase:men?'toBase':'toWarehouse',loads,onboard,squads,men,t:0};
    v.order = null; v.path = [];
  }
  (s.missions ||= []).push(m);
  say(s,m.name+' · '+trucks.map(v=>v.name).join(', ')+' · '+entries.reduce((n,e)=>n+e.men,0)+' troops · '+
    entries.reduce((n,e)=>n+e.loads.length+e.onboard,0)+' crates');
}

// cmd { type: 'missionRoute', mission, index, x, y }: move one route point. Kept only if the whole route still works.
export function moveRoutePoint(s, ctx, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team);
  if (!m || !Number.isInteger(cmd.index) || cmd.index < 0 || cmd.index >= m.points.length || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
  const spot = driveDestination(ctx.terrain, cmd.x, cmd.y); if (!spot) return say(s, 'Route points must be on ground a truck can drive');
  const points = m.points.map((p, i) => i === cmd.index ? [r1(spot[0]), r1(spot[1])] : p), line = routeLine(s, ctx, m.from, points, m.to);
  if (!line) return say(s, 'No road that way: the route is unchanged');
  m.points = points; m.line = line;
  for (const id of m.trucks) { const v = unit(s, id); if (v?.alive && v.convoy?.id===m.id && v.convoy.phase === 'onRoute') followRoute(s, ctx, v, m); }
  say(s, m.name + ': route changed');
}
// cmd { type: 'missionDest', mission, zone }: send the whole mission to another objective still being defended. The
// route is made again from the original pickup point; trucks already on the road turn towards the new one.
export function missionDest(s, ctx, cmd) {
  const m = s.missions?.find(q => q.id === cmd.mission && q.team === cmd.team), o = s.invasion?.objectives[cmd.zone];
  if (!m || !o || !o.drop || cmd.zone < s.inv.cur || cmd.zone === m.zone) return;
  const active=m.trucks.map(id=>unit(s,id)).filter(v=>v?.alive && v.convoy?.id===m.id);
  const first=active.find(v=>!v.heli) || active[0];
  if (!first) return;
  const park = (m.air && s.plans[cmd.zone].lz) || parkingSpot(s, ctx, first, o), points = m.air ? [] : makeRoute(s, ctx, m.from, park);
  if (!points) return say(s, 'No road to ' + o.name);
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

// A stopped or lost vehicle frees its request immediately. Keep the
// remaining delivery visible until the last vehicle finishes or leaves.
export function leaveMission(s,v) {
  const id=v.convoy.id;
  v.convoy=null;
  if (!s.units.some(u=>u.alive && u.convoy?.id===id))
    s.missions=(s.missions||[]).filter(m=>m.id!==id);
}

// One truck's turn on its mission (called from the truck step while it has no order to drive).
export function missionStep(s, ctx, v, dt) {
  const M = v.convoy, m = s.missions?.find(q => q.id === M.id), o = m && s.invasion.objectives[m.zone];
  const end = why => { leaveMission(s,v); if (why) say(s,v.name+' · '+why); };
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
    const n = M.men = ridersOf(s, v).length; if (n) say(s, v.name + ' · ' + n + ' soldiers aboard');
    M.phase = 'toWarehouse'; return;
  }
  if (M.phase==='toWarehouse' && !M.loads.length) {
    if (!M.onboard && !ridersOf(s,v).length) return end('No troops to collect');
    M.phase='onRoute';
    if (!followRoute(s,ctx,v,m)) return end('no route to '+o.name);
    return;
  }
  if (M.phase === 'toWarehouse') {
    if (reached(v, m.from.x, m.from.y, 45)) { M.phase = 'loading'; M.t = TRUCK.load; return; }
    if (!go(s, ctx, v, m.from.x, m.from.y, [])) return end("can't reach the warehouse");
    return;
  }
  if (M.phase === 'loading') {
    if ((M.t -= dt) > 0) return;
    const room = crateRoom(s, v); M.loads = M.loads.slice(0, room);
    // The requested cargo must come off first, ahead of spare cargo.
    if (!issueStock(s,v.team,M.loads)) return end('insufficient funds for Supplies');
    v.loads.splice(M.onboard,0,...M.loads.map(l=>({...l})));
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
    const n=M.onboard+M.loads.length;
    for (let i=0;i<n;i++) dropCrate(s,v,0,ctx.terrain,o);
    const g = s.squads.find(q => q.id === v.squad);
    if (g && ridersOf(s, v).length) unloadTruck(s, ctx, [[String(v.squad), g]]);
    return end(n || !ridersOf(s, v).length ? 'unloaded at ' + o.name : null);
  }
}
