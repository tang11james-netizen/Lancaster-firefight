import { HASCO, offset, supported, wallRun } from './fortifications.js';
import { setAccess } from './access.js';
import { withdraw } from './withdrawal.js';
// The host owns plans, personnel assignments and truck reservations. The UI sends intent only.
import { DEFENDER_LIMIT, defenderCount, fitsDrop } from './capacity.js';
import { changeKit, releaseStation, staffPositions, rescueStep } from './garrison.js';
import { T, findPath, vehPassable } from './terrain.js';
import { inZone } from './zones.js';
import { areaCommand, runAreas } from './areas.js';
import { roleTeam, inNoEntry, inNoAttack, inNoPlayer, inPrep } from './invasion.js';
import { ENG, supplyFor, pieceNeed, taskCost, buildingAt, segDist, cleanLine, lineOk, engTasks, makeLoad, ART, seatsTaken, rearSeats, seatCap, TRUCK,
  driveTo, driveDestination, dropCrate, unloadTruck, ridersOf, supplyBase, loadText, freeCrates, reserveTube, releaseTube } from './game.js';
import { HELI, landingSpot } from './air.js';
import { floorNodes } from './nodes.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const inside = (o, p) => inZone(o, p.x, p.y);
const say = (s,team,msg) => s.log.push({ team, t:s.time, msg });
const uid = s => s.nextId++;
const unit = (s, id) => s.units.find(u => u.id === id);
const valid = (s, cmd) => s.plans && cmd.team === roleTeam(s,'defender') &&
  Number.isInteger(cmd.zone) && cmd.zone >= s.inv.cur && cmd.zone < s.plans.length;

const POINTS = ['mines','traps','shelter','hasco'];
const rotatable = what => what==='shelter' || what==='hasco';
export const plansFor=(s,team)=>team===roleTeam(s,'attacker') ? s.attackPlans : s.plans;
export function buildStock(s,o,team) {
  return s.crates.filter(k=>k.team===team && k.ammo==='supplies' && k.n>0 && inside(o,k) &&
    !k.reserved && !s.units.some(u=>u.alive && u.run?.retrieve===k.id));
}
export function footprint(what,x,y,angle) {
  const h={x,y,angle}, wall=what==='hasco', half=wall ? HASCO.length/2 : 3.5;
  const lo=wall ? -.55 : -2, hi=wall ? 1.85 : 2;
  return [[-half,lo],[half,lo],[half,hi],[-half,hi],[-half,lo],[half,hi]].map(([a,b])=>offset(h,a,b));
}
export function blueprintLine(what, points) {
  if ((what==='traps' || rotatable(what)) && points?.length!==1) return null;
  const line = rotatable(what) ? null : cleanLine(points);
  if (line || !POINTS.includes(what)) return line;
  const p = points?.[0];
  if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
  return [[p[0],p[1]], [p[0],p[1]]];
}

function lineInside(zone, line) {
  for (let i = 1; i < line.length; i++) {
    const [x,y] = line[i-1], [a,b] = line[i], n = Math.max(1, Math.ceil(Math.hypot(a-x,b-y)));
    for (let k = 0; k <= n; k++) if (!inZone(zone, x+(a-x)*k/n, y+(b-y)*k/n)) return false;
  }
  return true;
}

// Take the nearest waiting piece at each point of an eraser stroke. The client
// previews these hits and the host repeats the test against the current plans.
export function eraserHits(z, points, radius) {
  const hits = new Set();
  if (!Array.isArray(points) || !Number.isFinite(radius) || radius<=0) return hits;
  const available=z.jobs.flatMap(j=>j.tasks.filter(t=>t.s===0 || t.s===3));
  for (const p of points.slice(0,400)) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    let near=null, best=Math.min(radius,10);
    for (const t of available) {
      const d=t.p ? Math.hypot(t.p[0]-p[0],t.p[1]-p[1]) : segDist(p[0],p[1],t.a,t.b)[0];
      if (d<best) { near=t; best=d; }
    }
    if (near) hits.add(near);
  }
  return hits;
}

function erasePlans(s,z,cmd) {
  const hits=eraserHits(z,cmd.line,cmd.radius);
  if (!hits.size) return;
  for (const job of z.jobs) {
    if (!job.tasks.some(t=>hits.has(t))) continue;
    const keep=[], index=[];
    for (const t of job.tasks) {
      index.push(keep.length);
      if (!hits.has(t)) keep.push(t);
    }
    job.tasks=keep;
    // Workers refer to claimed pieces by array index. Keep those assignments
    // valid when earlier waiting pieces are removed during construction.
    const g=job.squad && s.squads.find(q=>q.id===job.squad && q.job?.planId===job.id);
    if (!g) continue;
    g.job.tasks=keep;
    for (const u of s.units) if (u.work?.key===String(g.id)) {
      if (u.work.tasks) u.work.tasks=u.work.tasks.map(i=>index[i]);
      if (!keep.length) { u.work=null; u.order=null; u.path=[]; }
    }
    if (!keep.length) g.job=null;
  }
  z.jobs=z.jobs.filter(j=>j.tasks.length || j.status==='Built');
  say(s,cmd.team,hits.size===1 ? 'Blueprint section erased' : hits.size+' blueprint sections erased');
}

export function planCommand(s, ctx, cmd, stopWork) {
  const attack=cmd.team===roleTeam(s,'attacker');
  if (attack) {
    if (!Number.isInteger(cmd.zone) || !s.attackPlans?.[cmd.zone] || cmd.zone<s.inv.cur ||
        !['build','erase','remove'].includes(cmd.action)) return;
  } else if (!valid(s,cmd)) return;
  if (cmd.action==='access') return setAccess(s,ctx,cmd);
  if (cmd.action==='retreat' || cmd.action==='haltRetreat') return withdraw(s,ctx,cmd,stopWork);
  const z = plansFor(s,cmd.team)[cmd.zone], o = s.invasion.objectives[cmd.zone];
  if (cmd.action === 'kit') return changeKit(s,z,o,cmd);
  if (cmd.action === 'area' || cmd.action === 'unarea') return areaCommand(s,ctx,z,o,cmd);
  if (cmd.action === 'erase') return erasePlans(s,z,cmd);
  if (cmd.action === 'remove') {
    const a = z.areas?.find(a => a.id === cmd.id);
    if (a) return areaCommand(s,ctx,z,o,{ ...cmd, action:'unarea', squad:a.squad });
    const p = z.posts.find(p => p.id === cmd.id);
    if (p) {
      releaseStation(s,p);
      z.posts = z.posts.filter(q => q !== p);
    }
    z.jobs = z.jobs.filter(j => j.id !== cmd.id || j.squad || !j.tasks.length);
    return;
  }
  if (cmd.action === 'post') {
    if (z.posts.length>=DEFENDER_LIMIT) return say(s,cmd.team,'This objective already has 75 positions');
    const { x, y, floor } = cmd;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isInteger(floor) || !inZone(o,x,y)) return;
    const i = ctx.terrain.at(x,y), building = buildingAt(ctx.terrain,x,y);
    if (i < 0 || [T.WATER,T.RAILFENCE,T.VOID].includes(ctx.terrain.type[i])) return;
    if (floor < 0 || floor >= (ctx.map.buildings[building]?.levels || 1)) return say(s,cmd.team,'Choose an available floor');
    if (z.posts.some(p => p.floor === floor && distance(p, cmd) < 0.7)) return say(s,cmd.team,'Post already marked');
    const slot=cmd.slot ?? 'guard';
    if (!['guard','hmg','sniper','medic','reserve'].includes(slot) || (['medic','reserve'].includes(slot) && building==null)) return;
    if (cmd.building!=null && cmd.building!==building) return;
    let px = x, py = y, face = Number.isFinite(cmd.face) ? cmd.face : null;
    if ((slot === 'hmg' || slot === 'sniper') && building != null) {   // Dec 17 (Yusuf): a gun or sniper post looks out of a window: the nearest one on that floor
      let best = null, bd = 12;
      for (const n of floorNodes(ctx, building, floor)) { if (n.tag !== 'window') continue; const d = Math.hypot(n.x - x, n.y - y); if (d < bd && !z.posts.some(p => p.floor === floor && Math.hypot(p.x - n.x, p.y - n.y) < 0.7)) { bd = d; best = n; } }
      if (best) { px = best.x; py = best.y; if (face == null) face = best.face; }
    }
    z.posts.push({ id: uid(s), x: px, y: py, floor, building, slot, face, unit: null });
    return;
  }
  if (cmd.action!=='build' || !['wire','mines','sandbags','traps','shelter','hasco'].includes(cmd.what)) return;
  // The host derives and validates every segment, including its full
  // footprint, before accepting any part of a dragged blueprint.
  if (cmd.what==='hasco' && cmd.line?.length===2) {
    const tasks=wallRun(o,cmd.line,cmd.flip);
    if (!tasks.length) return say(s,cmd.team,'Drag a straight line at least 3.5 m long');
    const others=(s.hasco||[]).map(h=>[h.x,h.y]).concat(z.jobs.filter(j=>j.what==='hasco').flatMap(j=>j.tasks.map(t=>t.p)));
    for (const t of tasks) {
      const outline=footprint('hasco',...t.p,t.angle);
      if (!lineInside(o,outline) || !lineOk(ctx.terrain,outline) ||
          others.some(([x,y])=>Math.hypot(t.p[0]-x,t.p[1]-y)<2))
        return say(s,cmd.team,'Leave clear space inside the objective for the whole wall');
    }
    z.jobs.push({id:uid(s),what:'hasco',tasks,status:'Waiting'});
    return;
  }
  const line = blueprintLine(cmd.what,cmd.line);
  if (!line || !lineInside(o,line) || !lineOk(ctx.terrain,line)) return say(s,cmd.team,cmd.what==='traps' || rotatable(cmd.what) ? 'Tap clear ground inside the objective' : 'Draw a clear line inside the objective');
  const angle=Number.isFinite(cmd.angle) ? cmd.angle%(2*Math.PI) : 0;
  const [x,y]=line[0];
  if(rotatable(cmd.what)) {
    const outline=footprint(cmd.what,x,y,angle);
    if(!lineInside(o,outline) || !lineOk(ctx.terrain,outline))
      return say(s,cmd.team,'Leave clear space inside the objective for the whole structure');
  }
  if (cmd.what==='traps' || rotatable(cmd.what)) {
    const gap=cmd.what==='shelter' ? 8 : cmd.what==='hasco' ? 2 : 1;
    const near=(a,b)=>Math.hypot(x-a,y-b)<gap;
    const marked=cmd.what==='traps' ? s.traps : cmd.what==='hasco' ? s.hasco : s.shelters;
    if (marked.some(p=>near(p.x,p.y)) || z.jobs.some(j=>j.what===cmd.what && j.tasks.some(t=>near(...t.p))))
      return say(s,cmd.team,'Too close to another structure');
  }
  const tasks=engTasks(cmd.what,line);
  if (rotatable(cmd.what)) tasks[0].angle=angle;
  if (tasks.length) z.jobs.push({ id: uid(s), what: cmd.what, tasks, status: 'Waiting' });
}

function sendToPost(t, u, p, indoor=null) {
  const path = findPath(t,u.x,u.y,p.x,p.y,[u.building,p.building],{ startLayer:u.layer, goalLayer:0, indoor, team:u.team });
  if (!path) return false;
  u.order = { kind:'move', x:p.x, y:p.y, face:p.face, building:p.building, floor:p.floor, mode:'normal', post:p.id };
  u.path = path; u.stairsLeft = 0;
  return true;
}
const fit = u => u && u.alive && !u.kind && !u.mounted && !u.broken && !u.board && !u.shelter && !u.reaction &&
  !u.work && !u.breach && !u.runner && !u.vehicle && !u.pickup && !u.medic && !u.patientOf;
export function runRescues(s,t,dt) {
  for (const m of s.units) if (m.rescue) rescueStep(s,t,m,dt,sendToPost);
}

// A zone’s indoor cells are static. Keep this cache out of multiplayer snapshots.
const roomsByZone = new WeakMap();
function indoorRooms(t, o) {
  if (roomsByZone.has(o)) return roomsByZone.get(o);
  const rooms = [], xs = o.poly.map(p=>p[0]), ys = o.poly.map(p=>p[1]);
  const [a,b] = t.toCell(Math.min(...xs), Math.min(...ys)), [c,d] = t.toCell(Math.max(...xs), Math.max(...ys));
  for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
    if (!t.inside(i,j) || t.type[j*t.w+i] !== T.BUILDING) continue;
    const [x,y] = t.cellCentre(i,j);
    if (inZone(o,x,y)) rooms.push({ x, y, building:t.building[j*t.w+i], floor:0 });
  }
  roomsByZone.set(o, rooms);
  return rooms;
}

function assignPosts(s, ctx, o, z, team, soldiers) {
  const t = ctx.terrain, assigned = staffPositions(s,t,z,team,soldiers,sendToPost);
  const waiting = soldiers.filter(u => !u.eng && !u.area && fit(u) && !u.order && !assigned.has(u.id) &&
    (u.building == null || z.posts.some(p => p.floor === u.floor && distance(p,u) < 1)));
  if (!waiting.length) return;
  const occupied = new Set([...z.posts,...soldiers.map(u => u.order || u)]
    .filter(p => !p.floor).map(p => t.at(p.x,p.y)));
  const rooms = indoorRooms(t,o);
  for (const u of waiting) {
    const options = rooms.filter(r => !occupied.has(t.at(r.x,r.y)));
    options.sort((a,b) => distance(a,u) - distance(b,u));
    for (const room of options.slice(0,8)) if (sendToPost(t,u,room)) {
      u.order.reserve = true; occupied.add(t.at(room.x,room.y)); break;
    }
  }
}

export function runPlans(s, ctx) {
  runSide(s,ctx,roleTeam(s,'defender'),s.plans,false);
  if (s.attackPlans && !inPrep(s)) runSide(s,ctx,roleTeam(s,'attacker'),s.attackPlans,true);
}
function runSide(s,ctx,team,plans,attack) {
  for (const [index,z] of plans.entries()) {
    if (!z.posts.length && !z.jobs.length && !z.areas?.length) continue;
    const o = s.invasion.objectives[index];
    if (!attack && index < s.inv.cur) {
      if (!z.closed) {
        for (const p of z.posts) releaseStation(s,p);
        for (const u of s.units) if (u.area?.zone === index) { if (u.order?.area) { u.order = null; u.path = []; } u.area = null; }
        z.areas = [];
        for (const u of s.units) {
          if (u.order?.post && z.posts.some(p => p.id === u.order.post)) { u.order = null; u.path = []; }
          if (u.work && z.jobs.some(j => j.squad === u.squad)) { u.work = null; u.order = null; u.path = []; }
        }
        z.closed = true;
      }
      continue;
    }
    const soldiers = s.units.filter(u => u.alive && !u.kind && !u.mounted && u.team === team && inside(o,u));
    // Dec 16 (Yusuf): once the preparation time is over, builders who hold a post or a squad area drop their tools
    // and take it up; only idle engineers and idle troops carry on building.
    const prep = inPrep(s), holder = new Map(z.posts.filter(p=>p.unit!=null).map(p=>[p.unit,p]));
    if (!prep) for (const u of soldiers) if (u.work?.plan && (holder.has(u.id) || (u.area && !u.eng))) {   // (Dec 17: engineers keep building)
      u.work = null; u.order = null; u.path = [];
      if (holder.has(u.id)) sendToPost(ctx.terrain,u,holder.get(u.id));
    }
    if (!attack) runAreas(s,ctx,index,o,z,sendToPost);
    if (z.posts.length) assignPosts(s,ctx,o,z,team,soldiers);
    for (const job of z.jobs) {
      if (job.squad || !job.tasks.length) continue;
      const stock=supplyFor(job.what)==='supplies' && buildStock(s,o,team);
      const paid=job.tasks.some(t=>t.s===0 && t.paid);
      const crate=stock ? (paid || stock.reduce((n,k)=>n+k.n,0)>=pieceNeed(job.what)) && (stock[0]||{}) :
        s.crates.find(k => !inUse(s,k) && k.team === team && k.ammo === supplyFor(job.what) && k.n >= pieceNeed(job.what) - 1e-6 && inside(o,k));
      // Any soldier on foot in the objective can build; only combat engineers lay mines. During the preparation time
      // soldiers holding posts or squad areas help too; afterwards only idle ones do.
      const idle = u => !u.order || (prep && (u.order.post || u.order.area || u.order.reserve)) || (u.eng && (u.order.engCover || u.order.area || u.order.reserve));
      const busy = u => !prep && (holder.has(u.id) || (u.area && !u.eng));
      const engineers = soldiers.filter(u => (u.eng || job.what !== 'mines') && fit(u) && idle(u) && !busy(u) && !s.squads.find(q => q.id === u.squad)?.job)
        .sort((a,b) => (b.eng?1:0) - (a.eng?1:0));
      if (!crate || !engineers.length) {
        const need = stock ? 'supplies' : 'crate', who = job.what==='mines' ? 'engineers' : 'builders';
        job.status = !crate && !engineers.length ? 'Needs '+who+' and '+need : !crate ? 'Needs '+need : 'Needs '+who;
        continue;
      }
      const g = s.squads.find(q => q.id === engineers[0].squad);
      // Split long unclaimed runs between idle members of this crew when
      // other work is queued. Preserve the material cost across the cut.
      if (job.what==='wire' && z.jobs.some(j=>j!==job && !j.squad && j.tasks.length)) {
        const size=engineers.filter(u=>u.squad===g.id).length;
        while(job.tasks.length<size) {
          const t=job.tasks.find(t=>!t.paid && t.s===0 && taskCost(job.what,t)>=100);
          if(!t) break;
          const cost=taskCost(job.what,t), f=Math.floor(cost/2)/cost, end=t.b;
          t.b=t.a.map((v,i)=>v+(end[i]-v)*f);
          t.cost=Math.floor(cost/2);
          job.tasks.push({a:t.b,b:end,cost:cost-t.cost,s:0});
        }
      }
      job.squad = g.id; job.status = 'Building';
      g.job = { what: job.what, crate: crate.id, tasks: job.tasks, planId: job.id, zone: index };
      for (const u of engineers.filter(p => p.squad === g.id && (p.eng || job.what !== 'mines'))) {
        u.work = { key:String(g.id), phase:'fetch', plan:true }; u.focus = null; u.order = null; u.path = [];
      }
    }
    engineersAtWork(s, ctx, index, o, z, soldiers, holder, prep, team);
  }
}

// Dec 17 (Yusuf): while there is anything to build at the objective every combat engineer there builds: one whose
// squad has no job of its own joins a job under way (same pieces, same crate). With nothing he can build (no job, or
// no supplies left), he doesn't stand about: he goes into the nearest building in the objective and takes cover there.
function engineersAtWork(s, ctx, index, o, z, soldiers, holder, prep, team) {
  const t = ctx.terrain, crateOk = j => { const k = s.crates.find(c => c.id === j.crate); return k && k.n >= pieceNeed(j.what) - 1e-6; };
  const running = s.squads.filter(q => q.team===team && q.job && q.job.zone === index && q.job.planId && q.job.tasks.some(p => p.s === 0) && crateOk(q.job));
  const men = soldiers.filter(u => u.eng && fit(u) && !u.work && !holder.has(u.id) && (!u.order || u.order.reserve || u.order.area || (u.order.engCover && !u.path.length)));
  if (!men.length) return;
  const occupied = new Set(soldiers.filter(u => u !== null).map(u => u.order || u).filter(p => !p.floor).map(p => t.at(p.x, p.y)));
  let rooms = null;
  for (const u of men) {
    const q = s.squads.find(g => g.id === u.squad); if (!q) continue;
    let job = q.job && q.job.zone === index && q.job.tasks.some(p => p.s === 0) && crateOk(q.job) ? q.job : null;
    if (!job && !q.job) { const at = j => { const p = j.tasks.find(k => k.s === 0) || j.tasks[0], c = p.p || p.a; return { x: c[0], y: c[1] }; };
      const r = running.slice().sort((a, b) => distance(at(a.job), u) - distance(at(b.job), u))[0];
      if (r) { job = q.job = { what: r.job.what, crate: r.job.crate, tasks: r.job.tasks, planId: r.job.planId, zone: index, shared: r.id };
        s.log.push({ team:q.team, t: s.time, msg: `${q.name} joins the ${ENG[r.job.what]?.name || r.job.what} work` }); } }
    if (job) {
      u.work = { key: String(q.id), phase: 'fetch', plan: true }; u.focus = null; u.order = null; u.path = []; continue; }
    // nothing to build: into cover in a building, unless he is already inside one (or holding an area)
    if (u.building != null || u.area || u.order?.engCover) continue;
    rooms ||= indoorRooms(t, o);
    const options = rooms.filter(r => !occupied.has(t.at(r.x, r.y))).sort((a, b) => distance(a, u) - distance(b, u));
    for (const room of options.slice(0, 8)) if (sendToPost(t, u, room)) {
      u.order.reserve = true; u.order.engCover = true; occupied.add(t.at(room.x, room.y));
      if (!z.coverSaid || s.time - z.coverSaid > 20) { z.coverSaid = s.time; s.log.push({ team:q.team, t: s.time, msg: `${q.name}: nothing left to build with, taking cover inside` }); }
      break; }
  }
}

// Kept for callers that query the directional cover bonus.
export const behindBags = supported;

export const idleTruck = (s,t,team) => t?.alive && t.team === team && t.kind === 'truck' && !t.heli && !t.apc && !t.fixedGun &&
  !t.towGun && !t.run && !t.trip && !t.convoy && !t.order && !t.immobile && !seatsTaken(s,t);
export function atBase(s,team) {
  const b = s.sides[team].base;
  if (!b) return [];
  const claimed=new Set(s.units.filter(v=>v.alive && v.convoy).flatMap(v=>v.convoy.squads));
  return s.squads.filter(q => {
    if (claimed.has(q.id)) return false;
    if (q.team !== team || q.kind) return false;
    const men = q.unitIds.map(id => unit(s,id)).filter(u => u?.alive);
    return men.length && men.every(u => !u.order && !u.work && !u.mounted && !u.broken && !u.shelter &&
      !u.pickup && !u.board && !u.runner && (distance(u,b) < 100 || u.atBase));
  });
}

// Direct passenger orders use the same seat reservations, boarding and unload steps
// as objective deliveries. Every logistics truck and Chinook can take them, on either side (Dec 17, Yusuf).
export function passengerTruck(s, v, team) {
  return !!s.invasion && !s.winner && v?.alive &&
    v.team === team && v.kind === 'truck' && !v.fixedGun && !v.towGun && !v.immobile && !v.run && !v.convoy;
}
// Defenders can't drive into the no-entry zone; the attackers' vehicles can go anywhere.
const barred = (s, ctx, team, x, y) => team === roleTeam(s,'defender') ? inNoEntry(s,ctx,x,y) : !!s.invasion && (inNoAttack(s,ctx,x,y) || inNoPlayer(s,ctx,x,y));   // Dec 17: attackers not south of the defenders-only line
// Where a truck stops (a road) or a Chinook lands (clear ground) to be near (x, y).
function stopNear(s, ctx, v, x, y) {
  if (!v.heli) return driveDestination(ctx.terrain,x,y);
  return landingSpot(s, ctx.terrain, x, y, v, 400, (px, py) => !barred(s, ctx, v.team, px, py));
}

export function pickupGroups(s, v, team) {
  const choices = [];
  if (!passengerTruck(s,v,team) || v.trip || v.order || v.alt > 0) return choices;
  const space = seatCap(v) - seatsTaken(s,v);
  if (space <= 0 || s.units.some(u=>u.alive && u.board===v.id)) return choices;
  const base = s.sides[team]?.base;
  for (const q of s.squads) {
    if (q.team!==team || (q.kind && q.kind!=='mortar')) continue;
    // a mortar section goes as a whole, with its mortar (one crate's space)
    const tube = q.kind==='mortar' ? unit(s,q.tube) : null;
    if (q.kind==='mortar' && (v.apc || !tube?.alive || tube.ride!=null || (v.heli ? freeCrates(s,v)<1 : space-TRUCK.crateSeats<1))) continue;
    for (const g of q.kind==='mortar' ? [q] : [q,...(q.teams||[])]) {
      const men = g.unitIds.map(id=>unit(s,id)).filter(u=>u?.alive);
      const room = tube && !v.heli ? space-TRUCK.crateSeats : space;
      if (!men.length || men.length>room || men.some(u=>u.team!==team || u.kind || (u.vehicle && !tube) ||
          u.mounted || u.broken || u.board || u.pickup || u.patientOf || u.rescue || u.work || u.shelter || u.runner || u.breach)) continue;
      const x=men.reduce((sum,u)=>sum+u.x,0)/men.length, y=men.reduce((sum,u)=>sum+u.y,0)/men.length;
      const idle=men.every(u=>u.atBase || (base && distance(u,base)<100)) && men.every(u=>!u.order);
      choices.push({key:String(q.id)+(g.key||''), name:q.name+(g.key?' · '+g.name:''), men, x, y, base:idle, tube:tube?.id});
    }
  }
  return choices.sort((a,b)=>(b.base?1:0)-(a.base?1:0));   // troops idling at the army base first
}

export function canDropSoldiers(s,v,team) {
  if (!passengerTruck(s,v,team)) return false;
  if (v.trip) return v.trip.type==='passengers' && ['Collecting','Boarding'].includes(v.trip.phase);
  return ridersOf(s,v).length>0 && !s.units.some(u=>u.alive && u.board===v.id);
}

export function passengerOrder(s,ctx,cmd) {
  const v=unit(s,cmd.truck);
  if (!passengerTruck(s,v,cmd.team)) return;
  if (cmd.type==='pickupSoldiers') {
    const g=pickupGroups(s,v,cmd.team).find(g=>g.key===cmd.group);
    if (!g) return say(s,cmd.team,'Choose an available squad or team that fits in this truck');
    const spot=stopNear(s,ctx,v,g.x,g.y);
    if (!spot || barred(s,ctx,v.team,...spot) || !driveTo(s,ctx,v,...spot)) return say(s,cmd.team,'Cannot reach this group');
    if (g.tube && !reserveTube(s,v,unit(s,g.tube),g.men.length)) { v.order=null; v.path=[]; return; }
    v.trip={type:'passengers',phase:'Collecting',from:{x:spot[0],y:spot[1]},
      men:g.men.map(u=>u.id),label:g.name,name:'Awaiting drop-off'};
    for (const u of g.men) {
      u.pickup=v.id; u.order=null; u.path=[]; u.stairsLeft=0; u.focus=null;
    }
    return say(s,cmd.team,v.name+' collecting '+g.name);
  }
  if (!canDropSoldiers(s,v,cmd.team)) return say(s,cmd.team,'No passengers available for drop-off');
  const {x,y}=cmd;
  if (!Number.isFinite(x) || !Number.isFinite(y) || ctx.terrain.at(x,y)<0) return;
  const spot=stopNear(s,ctx,v,x,y);
  if (!spot || barred(s,ctx,v.team,x,y) || barred(s,ctx,v.team,...spot)) return say(s,cmd.team,'Choose a reachable drop-off point');
  const drop={x:spot[0],y:spot[1]};
  const aboard=ridersOf(s,v).map(u=>u.id);
  const party=new Set([...aboard,...(v.trip?.men || [])]);
  // A pickup can still be in progress. Count those soldiers only at their destination.
  const arriving=[...party].filter(id=>unit(s,id)?.alive);
  if (!fitsDrop(s,cmd.team,arriving.map(()=>drop),party)) return say(s,cmd.team,'Not enough space at that objective');
  if (v.trip) {
    v.trip.drop=drop; v.trip.name='Map drop-off';
  } else {
    if (!driveTo(s,ctx,v,drop.x,drop.y)) return say(s,cmd.team,'No route to drop-off');
    const men=ridersOf(s,v).map(u=>u.id);
    v.trip={type:'passengers',phase:'Delivering',drop,men,label:men.length+' aboard',name:'Map drop-off'};
  }
  say(s,cmd.team,v.name+' · Drop-off set');
}

// Go to (Dec 17, Yusuf): send a truck or a Chinook to wait at the army base, the supply warehouse or an objective.
// It drives (or flies) there and idles until it gets another job.
export function goToPlaces(s, team) {
  const side = s.sides?.[team], out = [], att = team === roleTeam(s,'attacker');
  if (side?.base) out.push({ id:'base', name: att ? 'Attacker base' : 'Army base', x:side.base.x, y:side.base.y });
  if (side?.warehouse) out.push({ id:'warehouse', name:'Supply warehouse', x:side.warehouse.x, y:side.warehouse.y });
  for (const [i,o] of (s.invasion?.objectives || []).entries()) {
    if (att ? i >= s.inv.cur : i < s.inv.cur) continue;   // the defenders' objectives still to fight for; the attackers' ones taken
    const p = o.drop || o; out.push({ id:'obj-'+i, name:'Objective '+o.n+' · '+o.name, x:p.x, y:p.y });
  }
  for (const p of s.musters?.[team]?.posts || []) if (p.zone != null && att) out.push({ id:'post-'+p.zone, name:'Army base at Objective '+(p.zone+1), x:p.x, y:p.y });
  return out;
}
export function goTo(s, ctx, cmd) {
  const place = goToPlaces(s, cmd.team).find(p => p.id === cmd.dest);
  if (!place) return say(s,cmd.team,'Choose where to go');
  for (const id of cmd.trucks || []) {
    const v = unit(s,id);
    if (!v?.alive || v.team !== cmd.team || v.kind !== 'truck' || v.fixedGun || v.towGun || v.immobile) continue;
    if (v.trip || v.run || v.convoy) { say(s,cmd.team, v.name+' · finish or cancel its current job first'); continue; }
    if (s.units.some(u => u.alive && u.board === v.id)) { say(s,cmd.team, v.name+' · soldiers are still getting in'); continue; }
    const zone=place.id.startsWith('obj-') ? Number(place.id.slice(4)) : -1;
    const lz=v.heli && cmd.team===roleTeam(s,'defender') && s.plans?.[zone]?.lz;
    const spot = lz ? landingSpot(s,ctx.terrain,lz.x,lz.y,v,45,(x,y)=>inZone(s.invasion.objectives[zone],x,y) && !barred(s,ctx,v.team,x,y))
      : stopNear(s,ctx,v,place.x,place.y);
    if (!spot || barred(s,ctx,v.team,...spot) || !driveTo(s,ctx,v,...spot)) { say(s,cmd.team, v.name+' · cannot reach '+place.name); continue; }
    v.idleAt = { id: place.id, name: place.name };
    say(s,cmd.team, v.name+' · going to '+place.name+' to wait there');
  }
}

export function cancelTrip(s, truck, reason) {
  if (!truck.trip) return;
  for (const u of s.units) if (u.pickup === truck.id) { u.pickup = null; if (u.board === truck.id) { u.board = null; u.order = null; u.path = []; } }
  for (const g of s.units) if (g.carried && g.ride === truck.id && !s.units.some(c => c.alive && c.vehicle === g.id && c.ride === truck.id)) releaseTube(s, g);
  for (const k of s.crates) if (k.reserved === truck.id) k.reserved = null;
  truck.trip = null; truck.order = null; truck.path = []; truck.speed = 0;
  if (reason) say(s,truck.team, truck.name + ' · ' + reason);
}

export const inUse = (s,k) => k.cache!=null || k.reserved ||
  s.units.some(u=>u.alive && u.run?.retrieve===k.id) ||
  s.units.some(u => u.alive && (u.runner?.crate === k.id || u.fetch?.crate === k.id)) ||
  s.squads.some(q =>
  q.job?.crate === k.id || q.teams?.some(t => t.job?.crate === k.id));

export function dispatch(s, ctx, cmd) {
  if (!valid(s,cmd)) return;
  const v = unit(s,cmd.truck), o = s.invasion.objectives[cmd.zone];
  if (!idleTruck(s,v,cmd.team) || !o.drop) return say(s,cmd.team,'Select an idle logistics truck');
  const trip = { zone:cmd.zone, phase:'Collecting', name:o.name, type:cmd.cargo };
  let from;
  if (cmd.cargo === 'troops') {
    const q = atBase(s,cmd.team).find(g => g.id === cmd.squad);
    if (!q) return say(s,cmd.team,'Choose a squad waiting at the army base');
    const men = q.unitIds.map(id => unit(s,id)).filter(u => u.alive);
    if (men.length+defenderCount(s,o)>DEFENDER_LIMIT) return say(s,cmd.team,'Not enough space at that objective');
    if (men.length > seatCap(v)) return say(s,cmd.team,'Not enough seats for this squad');
    trip.men = men.map(u=>u.id); trip.label = q.name;
    from = s.sides[cmd.team].base;
  } else {
    if (rearSeats(v) < TRUCK.crateSeats) return say(s,cmd.team,'No space for another crate');
    if (cmd.cargo === 'transfer') {
      const src = s.invasion.objectives[cmd.source];
      const k = s.crates.find(k => k.id === cmd.crate && k.n > 0 && k.team === cmd.team && !inUse(s,k));
      if (!src || cmd.source < s.inv.cur || src === o || !k || !inside(src,k)) return say(s,cmd.team,'Crate unavailable');
      trip.crate = k.id; trip.label = loadText(k); trip.source = cmd.source;
      from = k;
    } else if (cmd.cargo === 'supplies') {
      trip.load = makeLoad(cmd.ammo,cmd.cal);
      if (!trip.load) return;
      trip.label = loadText(trip.load); from = supplyBase(s,cmd.team);
    } else return;
  }
  if (!from || !driveTo(s,ctx,v,from.x,from.y)) return say(s,cmd.team,'Pickup point unreachable');
  if (trip.men) for (const id of trip.men) unit(s,id).pickup = v.id;
  if (trip.crate) from.reserved = v.id;
  trip.from = { x:from.x, y:from.y }; v.trip = trip;
  say(s,cmd.team,v.name + ' assigned to ' + trip.name);
}

// Trucks arriving at an objective spread out (Yusuf, Dec 16): each takes its own parking spot near the delivery
// point, at least PARK_GAP metres from every other vehicle there or heading there, on drivable ground inside the zone.
const PARK_GAP = 11;
export function parkingSpot(s, ctx, v, o) {
  const t = ctx.terrain, d = o.drop, taken = [];
  for (const u of s.units) if (u !== v && u.alive && (u.kind === 'truck' || u.kind === 'tank' || u.kind === 'gun') && !u.carried) {
    taken.push(u); const dest = u.trip?.drop || u.convoy?.park; if (dest) taken.push(dest);
  }
  const ok = (x, y) => { const i = t.at(x, y); return i >= 0 && vehPassable(t, i) && inZone(o, x, y) && t.deckId[i] < 0 && taken.every(p => Math.hypot(p.x - x, p.y - y) >= PARK_GAP); };
  if (ok(d.x, d.y)) return { x: d.x, y: d.y };
  for (let r = 6; r <= 120; r += 6) {
    const n = Math.max(8, Math.round(2 * Math.PI * r / 6));
    const ring = []; for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI, x = d.x + Math.cos(a) * r, y = d.y + Math.sin(a) * r; if (ok(x, y)) ring.push({ x, y, road: t.carRoad[t.at(x, y)] ? 0 : 1 }); }
    ring.sort((a, b) => a.road - b.road);
    if (ring.length) return { x: Math.round(ring[0].x * 10) / 10, y: Math.round(ring[0].y * 10) / 10 };
  }
  return { x: d.x, y: d.y };
}

export function tripStep(s,ctx,v,dt) {
  const r = v.trip, gun = r.crewGun && unit(s,r.crewGun);
  const fail = why => cancelTrip(s,v,why);
  if (r.crewGun && (!gun?.alive || gun.team !== v.team)) return fail('Unit unavailable');
  const direct = r.type==='passengers';
  const o = gun || direct ? null : s.invasion.objectives[r.zone], drop = gun || r.drop || o?.drop;
  if (o && r.zone < s.inv.cur) return fail('Objective lost');
  if (r.phase === 'Collecting') {
    if (distance(v,r.from) > 12) return fail('Pickup out of reach');
    r.phase = r.men ? 'Boarding' : 'Loading';
    r.time = r.men ? 300 : TRUCK.load;
    if (r.men) for (const id of r.men) {
      const u = unit(s,id);
      if (u.alive && u.pickup === v.id) u.board = v.id;
    }
  }
  if (r.phase === 'Boarding' || r.phase === 'Loading') {
    r.time -= dt;
    if (r.men) {
      const living = r.men.map(id => unit(s,id)).filter(u => u?.alive);
      if (!living.length || r.time < 0 || living.some(u => u.pickup !== v.id || (u.ride !== v.id && u.board !== v.id))) return fail('Boarding interrupted');
      if (living.some(u => u.ride !== v.id)) return;
      if (direct && !drop) return cancelTrip(s,v,'Soldiers aboard · Choose Drop off soldiers');
    } else {
      if (r.time > 0) return;
      if (r.crate) {
        const k = s.crates.find(k => k.id === r.crate && k.reserved === v.id && k.n > 0);
        if (!k || r.source < s.inv.cur) return fail('Crate no longer available');
        const { ammo, n, cal, used } = k;
        r.load = { ammo, n, cal, used }; delete r.source;
        s.crates = s.crates.filter(c => c !== k);
      }
      r.index = v.loads.length; v.loads.push(r.load);
    }
    r.phase = 'Delivering';
    if (o && !r.drop) { r.drop = parkingSpot(s,ctx,v,o); if (!driveTo(s,ctx,v,r.drop.x,r.drop.y)) r.drop = null; else return; }
    if (!driveTo(s,ctx,v,drop.x,drop.y)) return fail('No route to destination');
    return;
  }
  if (r.phase === 'Delivering') {
    if ((o && !inside(o,v)) || distance(v,drop)>12) return fail('Cannot reach destination');
    r.phase = 'Unloading'; r.time = TRUCK.unload;
  }
  if ((r.time -= dt) > 0) return;
  if (r.men) {
    const group = s.squads.find(q => q.id === v.squad);
    if (o && ridersOf(s,v).length+defenderCount(s,o)>DEFENDER_LIMIT)
      return fail('Objective full · Soldiers remain aboard');
    unloadTruck(s,ctx,[[String(group.id),group]]);
    if (ridersOf(s,v).length) return cancelTrip(s,v);
    if (direct) return cancelTrip(s,v,'Soldiers dropped off');
    if (gun) return cancelTrip(s,v,r.label + ' delivered to ' + gun.name);
    for (const id of r.men) {
      const u = unit(s,id); u.atBase = false;
      if (u.alive && !inside(o,u)) sendToPost(ctx.terrain,u,{...o.drop,building:null,floor:0});
    }
  } else dropCrate(s,v,r.index,ctx.terrain,o);
  cancelTrip(s,v,r.label + ' delivered to ' + o.name);
}

// What an objective asks for (Yusuf, Dec 16), shown when it is opened and used to fill supply missions:
// construction supplies its unbuilt blueprints still need, what is already on site, ammunition there, and the
// soldiers its posts and squad areas call for.
export function objectiveNeeds(s, zone, team=roleTeam(s,'defender')) {
  const z=plansFor(s,team)?.[zone], o=s.invasion?.objectives[zone];
  const need={supplies:0,mines:0,traps:0}, site={}, ammo={};
  if (!z || !o) return null;
  for(const j of z.jobs) for(const t of j.tasks) if(t.s!==2 && !t.paid && (t.s!==1 || !t.p))
    need[supplyFor(j.what)]+=taskCost(j.what,t);
  for (const k of s.crates) if (k.team === team && k.n > 0 && inside(o,k)) {
    const key = k.ammo === 'he' || k.ammo === 'smoke' ? k.cal + '/' + k.ammo : k.ammo;
    (k.ammo in need ? site : ammo)[key] = ((k.ammo in need ? site : ammo)[key] || 0) + k.n;
  }
  for (const v of s.units) if (v.alive && v.team === team && v.kind === 'truck' && inside(o,v)) for (const l of v.loads) {
    const key = l.ammo === 'he' || l.ammo === 'smoke' ? l.cal + '/' + l.ammo : l.ammo;
    (l.ammo in need ? site : ammo)[key] = ((l.ammo in need ? site : ammo)[key] || 0) + l.n;
  }
  const men = s.units.filter(u => u.alive && u.team === team && !u.kind && !u.mounted && inside(o,u));
  const rounds = men.reduce((a,u) => a + (u.ammo || 0), 0);
  const posts = {}; for (const p of z.posts) posts[p.slot || 'guard'] = (posts[p.slot || 'guard'] || 0) + 1;
  const filled = z.posts.filter(p => p.unit != null).length;
  const areaMen = (z.areas || []).reduce((a,ar) => a + (s.squads.find(q=>q.id===ar.squad)?.unitIds.filter(id=>s.units.some(u=>u.id===id && u.alive)).length || 0), 0);
  const guns = {}; for (const g of s.units) if (g.alive && g.team === team && g.kind === 'gun' && g.wpn !== 'cram' && inside(o,g)) guns[g.wpn] = (guns[g.wpn] || 0) + 1;
  const short = {}; for (const [k,v] of Object.entries(need)) if (v > (site[k] || 0) + 0.05) short[k] = v - (site[k] || 0);
  return { need, site, short, ammo, rounds, men: men.length, posts, postCount: z.posts.length, filled, areas: (z.areas || []).length, areaMen, guns };
}
