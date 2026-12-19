import { offset } from './fortifications.js';
// Orders that temporarily interrupt a soldier's normal movement.
// Only geometry is cached across games. Damage and openings belong to a match.
import { defenceZone } from './stores.js';
import { T, findPath } from './terrain.js';

export const SUPPLY_RADIUS = 3;
export const COVER_TIME = 60;
export const HOLE_RADIUS = 3;
export const CRAM = { radius: 350, chance: 0.6, capacity: 12 };
export const SHELL_PRICE = { he: 1000, smoke: 1500 };
export const SHELTER = { cost: 300, dig: 60, cap: 10, r: 3.5, seek: 200 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const onFoot = u => u.hammer && u.alive && !u.mounted;
const available = u => onFoot(u) && !u.broken && !u.shelter && !u.fetch && !u.work && u.board == null;
const log = (s, team, msg) => s.log.push({ team, t: s.time, msg });

export function structureLimits(b) {
  return ['industrial', 'warehouse', 'retail', 'commercial', 'factory', 'supermarket'].includes(b.type)
    ? { roof: 5, floor: 2 } : { roof: 2, floor: 1 };
}

// The impact that opens a layer stops there. A later hit must overlap the opening.
export function damageBuilding(state, b, id, x, y) {
  const limits = structureLimits(b);
  const damage = state.damage[id] ||= { hits: 0, holes: [] };
  const hole = damage.holes.find(h => distance(h, { x, y }) <= HOLE_RADIUS);
  if (!hole) {
    if (++damage.hits >= limits.roof) {
      damage.hits = 0;
      damage.holes.push({ x, y, floor: b.levels - 1, hits: 0 });
    }
    return null;
  }
  const floor = hole.floor;
  if (floor > 0 && ++hole.hits >= limits.floor) { hole.floor--; hole.hits = 0; }
  return floor;
}

const wallCache = new WeakMap();
// Reject narrow gaps and corner contacts that look like shared walls on the 4 m grid.
function sharesEdge(a, b) {
  for (let i = 0; i < a.length; i++) {
    const [x, y] = a[i], [ex, ey] = a[(i + 1) % a.length];
    const len = Math.hypot(ex - x, ey - y);
    if (len < 1) continue;
    const dx = (ex - x) / len, dy = (ey - y) / len;
    const along = ([px, py]) => (px - x) * dx + (py - y) * dy;
    const near = ([px, py]) => Math.abs((px - x) * dy - (py - y) * dx) < 0.3;
    for (let j = 0; j < b.length; j++) {
      const p = b[j], q = b[(j + 1) % b.length];
      if (!near(p) || !near(q)) continue;
      const lo = Math.min(along(p), along(q)), hi = Math.max(along(p), along(q));
      if (Math.min(len, hi) - Math.max(0, lo) >= 1) return true;
    }
  }
  return false;
}

export function sharedWalls({ terrain: t, map }, from) {
  if (from == null || !map.buildings[from]) return [];
  if (!wallCache.has(t)) wallCache.set(t, new Map());
  const cache = wallCache.get(t);
  if (cache.has(from)) return cache.get(from);
  const poly = map.buildings[from].poly, cells = poly.map(p => t.toCell(...p));
  const xs = cells.map(p => p[0]), ys = cells.map(p => p[1]), byId = new Map();
  const maxX = Math.max(...xs), maxY = Math.max(...ys);
  for (let i = Math.min(...xs); i <= maxX; i++) for (let j = Math.min(...ys); j <= maxY; j++) {
    if (!t.inside(i, j) || t.building[j * t.w + i] !== from) continue;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      if (!t.inside(i + dx, j + dy)) continue;
      const to = t.building[(j + dy) * t.w + i + dx];
      if (to < 0 || to === from) continue;
      const [ax, ay] = t.cellCentre(i, j), [bx, by] = t.cellCentre(i + dx, j + dy);
      if (!byId.has(to)) byId.set(to, []);
      byId.get(to).push({ from, to, ax, ay, bx, by, x: (ax + bx) / 2, y: (ay + by) / 2 });
    }
  }
  const walls = [];
  for (const [to, edges] of byId) if (sharesEdge(poly, map.buildings[to].poly)) {
    // Choose the same edge when approaching from either house.
    edges.sort((a, b) => a.x - b.x || a.y - b.y);
    walls.push(edges[Math.floor(edges.length / 2)]);
  }
  cache.set(from, walls);
  return walls;
}

export const connects = (w, a, b) => (w.from === a && w.to === b) || (w.to === a && w.from === b);
export const opening = (s, a, b, floor) => s.breaches?.find(w => w.floor === floor && connects(w, a, b));
const halt = u => { u.order = null; u.path = []; u.stairsLeft = 0; u.board = null; };
const objective = u => {
  const o = u.order;
  if (!o || !['move', 'floor'].includes(o.kind)) return null;
  if (o.group || o.withdrawal) {
    const resume={...o};
    delete resume.departPath;
    if (o.lead) resume.trail=[[u.x,u.y]];
    return resume;
  }
  const { x, y, building, floor, mode = 'normal', face, group } = o;
  return { x, y, building, floor, mode, face, group };
};

function walk(t, u, goal) {
  const { x, y, building = null, floor = 0 } = goal;
  const path = findPath(t, u.x, u.y, x, y, [u.building, building],
    { startLayer: u.layer || 0, goalLayer: goal.layer, through:goal.through });
  if (!path) return false;
  halt(u);
  u.order = { kind: 'move', mode: 'hurry', ...goal, building, floor };
  u.path = path;
  return true;
}

export function breach(state, ctx, units, cmd) {
  const { from, to, floor } = cmd;
  const wall = sharedWalls(ctx, from).find(w => w.to === to);
  if (!wall || !Number.isInteger(floor) || floor < 0 || floor >= ctx.map.buildings[to].levels) return;
  for (const u of units) {
    if (!available(u) || u.kind === 'crew' || u.runner || u.building !== from || u.floor !== floor) continue;
    if (walk(ctx.terrain, u, { x: wall.ax, y: wall.ay, building: from, floor })) {
      u.breach = { from, to, floor, left: 4 };
    }
  }
}

function breachStep(s, ctx, u, dt) {
  const b = u.breach;
  if (u.order) return;
  const wall = sharedWalls(ctx, b.from).find(w => w.to === b.to);
  if (u.building !== b.from || u.floor !== b.floor || Math.hypot(u.x - wall.ax, u.y - wall.ay) > 1) { u.breach = null; return; }
  if (!opening(s, b.from, b.to, b.floor)) {
    if ((b.left -= dt) > 0) return;
    s.breaches.push({ ...wall, floor: b.floor });
    log(s, u.team, u.name + ' opened the shared wall');
  }
  u.breach = null;
  // Only this one edge bypasses exterior doors. Keep the current storey.
  u.order = { kind: 'cross', building: b.to, floor: b.floor, x: wall.bx, y: wall.by };
  u.path = [[wall.bx, wall.by, 0]];
}

function seekCover(t, u) {
  halt(u);
  if (u.building != null) return;
  const path = findPath(t, u.x, u.y, u.x, u.y, [], { seekCover: true, startLayer: u.layer, team:u.team });
  if (!path?.length) return;
  const [x, y] = path[path.length - 1], i = t.at(x, y);
  const building = t.type[i] === T.BUILDING ? t.building[i] : null;
  u.order = { kind: 'cover', x, y, building, floor: 0, mode: 'hurry' };
  u.path = path;
}

// Soldiers holding a fixed position (guard, heavy machine gun, sniper) stay put under shellfire (Yusuf, Dec 16).
export const FIXED_POSTS = ['guard', 'hmg', 'sniper'];
export const holdsFixedPost = (s, u) => !!u.fixed || !!s.plans && s.plans.some(z => z.posts.some(p => p.unit === u.id && FIXED_POSTS.includes(p.slot || 'guard')));
// The nearest indirect fire shelter of his side with room, within reach (Dec 16).
function freeShelter(s, t, u) {
  const list = (s.shelters || []).filter(h => h.team === u.team && distance(h, u) <= SHELTER.seek);
  list.sort((a, b) => distance(a, u) - distance(b, u));
  for (const h of list) {
    const inside = s.units.filter(v => v.alive && v !== u && v.shelter && v.shelter.at === h.id).length;
    if (inside >= SHELTER.cap) continue;
    const [x,y]=offset(h,(inside%5-2)*1.05,inside<5 ? -.72 : .72);
    const doors=[offset(h,-3.5),offset(h,3.5)].sort((a,b)=>
      Math.hypot(a[0]-u.x,a[1]-u.y)-Math.hypot(b[0]-u.x,b[1]-u.y));
    for (const door of doors) {
      const path=findPath(t,u.x,u.y,...door,[u.building],{startLayer:u.layer,goalLayer:0,team:u.team});
      if(!path) continue;
      path.push([x,y,0]);
      return {h,path,x,y};
    }
  }
  return null;
}
export function takeCover(s, ctx, hit, stopWork) {
  const affected = new Set(s.units.filter(u => onFoot(u) && distance(u, hit) <= 50).map(u => u.squad));
  if (!affected.size) return;
  for (const u of s.units) {
    if (!onFoot(u) || !affected.has(u.squad)) continue;
    if (u.shelter) { u.shelter.until = s.time + COVER_TIME; continue; }
    if (holdsFixedPost(s, u)) continue;
    const resume = u.reaction ? u.reaction.goal : u.runner ? u.runner.resume : u.breach || u.work || u.fetch || u.board != null ? null : objective(u);
    u.reaction=null;
    u.shelter = { since:s.time, until: s.time + COVER_TIME, resume };
    stopWork(s, [u]);
    u.runner = null; u.breach = null; u.fetch = null; u.targetId = null;
    const near = u.building == null && freeShelter(s, ctx.terrain, u);   // men in a building stay in it (Dec 17): its walls are their cover
    if (near) {   // into the shelter
      halt(u); u.shelter.at = near.h.id;
      u.order = { kind: 'cover', x: near.x, y: near.y, building: null, floor: 0, mode: 'hurry' };
      u.path = near.path;
    } else seekCover(ctx.terrain, u);
  }
}

function needs(u) {
  return u.ammo < u.maxAmmo || u.frags < 2 || u.smoke < u.maxSmoke || (u.glHe != null && (u.glHe < 1 || u.glSmoke < 4));
}
export function refill(u) {
  u.ammo = u.maxAmmo; u.frags = 2; u.smoke = u.maxSmoke; if (u.glHe != null) { u.glHe = 1; u.glSmoke = 4; }   // grenade launcher (game.js GL)
}
const unused = (k, u) => !k.used?.includes(u.id);
function issue(k, u) {
  (k.used ||= []).push(u.id);
  k.n--;
}
export function supplyNearby(s, k) {
  if (k.reserved || k.cache!=null || k.ammo !== 'infantry' || defenceZone(s,k)>=0) return;
  for (const u of s.units) {
    if (k.n <= 0) break;
    if (onFoot(u) && !u.runner && u.building==(k.building??null) && (u.layer||0)===(k.layer||0) && defenceZone(s,u)<0 && needs(u) && distance(u, k) <= SUPPLY_RADIUS && unused(k, u)) {
      issue(k, u);
      refill(u);
    }
  }
}
const members = (s, u) => s.units.filter(p => p.squad === u.squad && onFoot(p));
export function sendRunner(s, ctx, units) {
  for (const squad of new Set(units.filter(u => u.hammer && u.kind !== 'crew').map(u => u.squad))) {
    const group = members(s, { squad });
    if (group.some(u => u.runner || defenceZone(s,u)>=0)) continue;
    const u = group.slice().reverse().find(p => available(p) && !p.breach && !p.order?.lead);
    if (!u) continue;
    const crates = s.crates.filter(k => !k.reserved && k.cache==null && k.ammo === 'infantry' && defenceZone(s,k)<0 && k.n > 0 &&
      group.some(p => needs(p) && unused(k, p) && distance(p, k) > SUPPLY_RADIUS));
    crates.sort((a, b) => distance(a, u) - distance(b, u));
    const resume = objective(u), home = { x: u.x, y: u.y, building: u.building, floor: u.floor, layer: u.layer };
    const crate = crates.find(k => {
      const i = ctx.terrain.at(k.x, k.y);
      const building = ctx.terrain.type[i] === T.BUILDING ? ctx.terrain.building[i] : null;
      return walk(ctx.terrain, u, { x: k.x, y: k.y, building, layer: k.layer });
    });
    if (!crate) { log(s, u.team, 'No reachable infantry crate needed by this squad'); continue; }
    u.runner = { crate: crate.id, resume, home };
    log(s, u.team, u.name + ' is collecting infantry supplies');
  }
}

function runnerStep(s, ctx, u) {
  const r = u.runner;
  if (u.order) return;
  const group = members(s, u);
  if (!r.carry) {
    const k = s.crates.find(c => !c.reserved && c.id === r.crate);
    r.carry = [];
    if (k && distance(k, u) <= 3 && (k.layer || 0) === u.layer) {
      for (const p of group) if (k.n > 0 && needs(p) && unused(k, p)) {
        issue(k, p); r.carry.push(p.id);
      }
    }
  }
  const home = group.find(p => p !== u) || r.home;
  if (distance(u, home) > 4 || u.building !== home.building || u.floor !== home.floor || u.layer !== home.layer) {
    const { x, y, building, floor, layer } = home;
    if (walk(ctx.terrain, u, { x, y, building, floor, layer })) return;
    log(s, u.team, u.name + ' cannot reach the squad');
  } else {
    for (const p of group) if (r.carry.includes(p.id) && defenceZone(s,p)<0) refill(p);
    log(s, u.team, u.name + (r.carry.length ? ' resupplied the squad' : ' returned empty-handed'));
  }
  u.runner = null;
  if (r.resume) walk(ctx.terrain, u, r.resume);
}

export function fieldStep(s, ctx, u, dt) {
  if (u.broken) { u.runner = null; u.breach = null; return; }
  if (u.shelter) {
    if (s.time + 1e-8 < u.shelter.until) return;
    const { resume:goal,at } = u.shelter;
    const h=at && s.shelters?.find(h=>h.id===at && distance(h,u)<4);
    u.shelter = null;
    halt(u);
    if (h && goal) {
      const doors=[offset(h,-3.5),offset(h,3.5)].sort((a,b)=>
        Math.hypot(a[0]-goal.x,a[1]-goal.y)-Math.hypot(b[0]-goal.x,b[1]-goal.y));
      for(const [x,y] of doors) {
        const path=findPath(ctx.terrain,x,y,goal.x,goal.y,[goal.building],{team:u.team,through:goal.through});
        if(path) { u.path=[[x,y,0],...path]; u.order={kind:'move',mode:'hurry',...goal}; return; }
      }
    }
    if (goal && !walk(ctx.terrain, u, goal)) log(s, u.team, u.name + ' cannot return to the objective');
  }
  if (u.runner) runnerStep(s, ctx, u);
  if (u.breach) breachStep(s, ctx, u, dt);
}
