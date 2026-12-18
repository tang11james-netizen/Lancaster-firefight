import { offset, HASCO } from './fortifications.js';
// Squad defence areas (Yusuf, Dec 16): instead of marking every post, the defender can hand a whole rifle squad one
// floor of a building, a whole building, or the whole objective, and the squad spreads itself over it as well as it
// can: men along the outside walls (where the windows are) facing out, spread apart, floors shared out in turn.
// The host owns the assignments. A squad holds one area at a time; any direct order to the squad ends it.
import { T } from './terrain.js';
import { inPrep } from './invasion.js';
import { inZone } from './zones.js';
import { floorNodes, areaNodes, nodeStep } from './nodes.js';

export const AREA_SCOPES = ['room', 'floor', 'building', 'objective'];
export const ROOM = 6;   // a room: the part of a floor within this many metres of the spot chosen (my pick; the map has no inner walls)
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const byId = (s, id) => s.units.find(u => u.id === id);
export const areaSquad = (s, q, team) => !!q && q.team === team && !q.kind && typeof q.type === 'string' && q.type.startsWith('rifle');
const men = (s, q) => q.unitIds.map(id => byId(s, id)).filter(u => u && u.alive && !u.kind && !u.mounted);

// Where a squad's area is, in words: "Floor 1, building", "Whole building", "Whole objective".
export function areaLabel(a) {
  const fl = a.floor ? 'floor ' + a.floor : 'ground floor';
  return a.scope === 'objective' ? 'Whole objective' : a.scope === 'building' ? 'Whole building' : a.scope === 'room' ? 'Room, ' + fl : (a.floor ? 'Floor ' + a.floor : 'Ground floor');
}

export function areaCommand(s, ctx, z, o, cmd) {
  z.areas ||= [];
  const q = s.squads.find(g => g.id === cmd.squad);
  if (cmd.action === 'unarea') { dropArea(s, cmd.squad); return; }
  if (!areaSquad(s, q, cmd.team) || !AREA_SCOPES.includes(cmd.scope)) return;
  const area = { id: s.nextId++, squad: q.id, scope: cmd.scope, building: null, floor: 0 };
  if (cmd.scope !== 'objective') {
    const b = ctx.map.buildings[cmd.building];
    if (!b || !buildingCells(ctx.terrain, o, cmd.building).length) return s.log.push({ team: cmd.team, t: s.time, msg: 'Choose a building inside the objective' });
    area.building = cmd.building;
    if (cmd.scope === 'floor' || cmd.scope === 'room') {
      if (!Number.isInteger(cmd.floor) || cmd.floor < 0 || cmd.floor >= (b.levels || 1)) return;
      area.floor = cmd.floor;
    }
    if (cmd.scope === 'room') {
      if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y) || ctx.terrain.building[ctx.terrain.at(cmd.x, cmd.y)] !== cmd.building) return s.log.push({ team: cmd.team, t: s.time, msg: 'Tap inside the building to choose the room' });
      Object.assign(area, { x: Math.round(cmd.x * 10) / 10, y: Math.round(cmd.y * 10) / 10, r: ROOM });
    }
  }
  dropArea(s, q.id);
  z.areas.push(area);
  s.log.push({ team: cmd.team, t: s.time, msg: q.name + ' defends: ' + areaLabel(area) + (o ? ' · ' + o.name : '') });
}

// Take a squad off its area (a new order, or reassigned). Men already on their spots just stay where they are.
export function dropArea(s, squad) {
  for (const z of s.plans || []) if (z.areas) z.areas = z.areas.filter(a => a.squad !== squad);
  for (const u of s.units) if (u.squad === squad && u.area) {
    if (u.order && u.order.area) { u.order = null; u.path = []; }
    u.area = null; u.node = null;
  }
}

// The cells of a building inside the objective, and which of them lie on its outside wall.
const cellsCache = new WeakMap();
export function buildingCells(t, o, id) {
  let byZone = cellsCache.get(o); if (!byZone) cellsCache.set(o, byZone = new Map());
  if (byZone.has(id)) return byZone.get(id);
  const out = [], xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]);
  const [a, b] = t.toCell(Math.min(...xs), Math.min(...ys)), [c, d] = t.toCell(Math.max(...xs), Math.max(...ys));
  for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
    if (!t.inside(i, j)) continue;
    const k = j * t.w + i; if (t.type[k] !== T.BUILDING || t.building[k] !== id) continue;
    const [x, y] = t.cellCentre(i, j); if (!inZone(o, x, y)) continue;
    let edge = false;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (j + dj) * t.w + i + di; if (!t.inside(i + di, j + dj) || t.type[n] !== T.BUILDING || t.building[n] !== id) edge = true; }
    out.push({ x, y, edge });
  }
  byZone.set(id, out);
  return out;
}
const zoneBuildings = (t, o) => {
  const ids = new Set(), xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]);
  const [a, b] = t.toCell(Math.min(...xs), Math.min(...ys)), [c, d] = t.toCell(Math.max(...xs), Math.max(...ys));
  for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) if (t.inside(i, j)) { const k = j * t.w + i; if (t.type[k] === T.BUILDING && inZone(o, ...t.cellCentre(i, j))) ids.add(t.building[k]); }
  return [...ids];
};

// The buildings of an objective big enough to hold men, biggest first.
export const objectiveBuildings = (ctx, o) => zoneBuildings(ctx.terrain, o).map(id => ({ id, n: buildingCells(ctx.terrain, o, id).length })).filter(b => b.n >= 2).sort((a, b) => b.n - a.n).map(b => b.id);

// n points from a list, spread as far apart as possible (farthest-point sampling from the first).
function spread(list, n) {
  if (!list.length || n <= 0) return [];
  const out = [list[0]], best = list.map(p => distance(p, list[0]));
  while (out.length < Math.min(n, list.length)) {
    let k = 0; for (let i = 1; i < list.length; i++) if (best[i] > best[k]) k = i;
    out.push(list[k]); for (let i = 0; i < list.length; i++) best[i] = Math.min(best[i], distance(list[i], list[k]));
  }
  return out;
}
const centre = poly => ({ x: poly.reduce((a, p) => a + p[0], 0) / poly.length, y: poly.reduce((a, p) => a + p[1], 0) / poly.length });
function onFloor(ctx, o, id, floor, n, room = null) {
  // window and door nodes first (nodes.js), then the outside wall
  const inRoom = p => !room || Math.hypot(p.x - room.x, p.y - room.y) <= room.r;
  const nodes = floorNodes(ctx, id, floor).filter(p => p.tag !== 'cover' && inRoom(p) && inZone(o, p.x, p.y));
  if (nodes.length >= Math.min(n, 2)) { const pick = spread(nodes, n); while (pick.length < n) pick.push(...spread(floorNodes(ctx, id, floor).filter(p => inRoom(p)), n - pick.length)); return pick.slice(0, n).map(p => ({ x: p.x, y: p.y, building: id, floor, face: p.face ?? 0 })); }
  const cells = buildingCells(ctx.terrain, o, id).filter(inRoom), edge = cells.filter(c => c.edge), c = centre(ctx.map.buildings[id].poly);
  return spread(edge.length ? edge : cells, n).map(p => ({ x: p.x, y: p.y, building: id, floor, face: Math.atan2(p.y - c.y, p.x - c.x) }));
}
function inBuilding(ctx, o, id, n) {
  const levels = Math.max(1, ctx.map.buildings[id].levels || 1), per = Array(levels).fill(0);
  for (let k = 0; k < n; k++) per[k % levels]++;   // ground floor first, then up, round again
  return per.flatMap((m, f) => onFloor(ctx, o, id, f, m));
}
// The whole objective: the biggest buildings first, a share of the men each, every building that can hold some.
function inObjective(ctx, o, n) {
  const t = ctx.terrain, ids = zoneBuildings(t, o).map(id => ({ id, cells: buildingCells(t, o, id).length })).filter(b => b.cells >= 2).sort((a, b) => b.cells - a.cells);
  if (!ids.length) {   // open ground: round the inside of the outline, facing out
    const c = centre(o.poly), ring = o.poly.map(([x, y]) => { const d = Math.hypot(x - c.x, y - c.y) || 1, k = Math.max(0, d - 6) / d; return { x: c.x + (x - c.x) * k, y: c.y + (y - c.y) * k }; })
      .filter(p => { const i = t.at(p.x, p.y); return i >= 0 && t.type[i] !== T.WATER && t.type[i] !== T.VOID && t.type[i] !== T.RAILFENCE; });
    return spread(ring, n).map(p => ({ x: p.x, y: p.y, building: null, floor: 0, face: Math.atan2(p.y - c.y, p.x - c.x) }));
  }
  const use = ids.slice(0, Math.max(1, Math.min(ids.length, Math.ceil(n / 2)))), share = Array(use.length).fill(0);
  for (let k = 0; k < n; k++) share[k % use.length]++;
  return use.flatMap((b, i) => inBuilding(ctx, o, b.id, share[i]));
}
export function areaSpots(ctx, o, a, n) {
  if (a.scope === 'objective') return inObjective(ctx, o, n);
  if (a.scope === 'building') return inBuilding(ctx, o, a.building, n);
  if (a.scope === 'room') return onFloor(ctx, o, a.building, a.floor, n, a);
  return onFloor(ctx, o, a.building, a.floor, n);
}

const free = u => u.alive && !u.kind && !u.mounted && !u.broken && !u.board && !u.ride && !u.shelter && !u.work &&
  !u.breach && !u.runner && !u.pickup && !u.patientOf && !u.rescue && !u.hide && !u.reaction;
// Reserve distinct positions at completed walls for squads guarding the
// entire objective. A building or floor assignment stays indoors.
function coverSpots(s,t,o,z,a,team) {
  const spots=[];
  const occupied=z.areas.filter(v=>v!==a).flatMap(v=>v.spots||[]).concat(z.posts);
  function add(x,y,face) {
    const i=t.at(x,y);
    if(i<0 || !inZone(o,x,y) || [T.WATER,T.BUILDING,T.RAILFENCE,T.VOID].includes(t.type[i])) return;
    if(occupied.some(p=>distance(p,{x,y})<2) || spots.some(p=>distance(p,{x,y})<2)) return;
    spots.push({x,y,face,building:null,floor:0,fort:true});
  }
  for (const h of s.hasco||[]) if(h.team===team && inZone(o,h.x,h.y)) {
    for(const d of [-2.4,2.4,0]) add(...offset(h,d,HASCO.step),h.angle-Math.PI/2);
  }
  for(const {a:[x,y],b,team:owner,to} of s.sandbags||[]) {
    if(owner!==team || to || !inZone(o,x,y)) continue;
    const mx=(x+b[0])/2,my=(y+b[1])/2;
    let face=Math.atan2(b[1]-y,b[0]-x)-Math.PI/2;
    if((mx-o.x)*Math.cos(face)+(my-o.y)*Math.sin(face)<0) face+=Math.PI;
    add(mx-Math.cos(face)*1.4,my-Math.sin(face)*1.4,face);
  }
  return spots;
}
// Every second on the host: each squad with an area gets its spots, and an idle man who is not on his goes to it.
export function runAreas(s, ctx, index, o, z, walk) {
  if (!z.areas || !z.areas.length) return;
  for (const a of z.areas) {
    const q = s.squads.find(g => g.id === a.squad);
    const list = q ? men(s, q) : [];
    if (!list.length) continue;
    list.sort((x, y) => x.id - y.id);
    const stamp=a.scope==='objective' ? (s.hasco?.length||0)+':'+(s.sandbags||[]).filter(w=>!w.to).length : '';
    if (!a.spots || a.n!==list.length || stamp!==a.fortStamp) {
      const cover=stamp ? coverSpots(s,ctx.terrain,o,z,a,q.team).slice(0,Math.ceil(list.length/3)) : [];
      const base=areaSpots(ctx,o,a,list.length);
      a.spots=[...cover,...base].slice(0,list.length).map(p=>({...p,x:Math.round(p.x*10)/10,
        y:Math.round(p.y*10)/10,face:Math.round(p.face*100)/100}));
      a.n=list.length; a.fortStamp=stamp;
    }
    const nodes = areaNodes(ctx, a, () => zoneBuildings(ctx.terrain, o).filter(b => buildingCells(ctx.terrain, o, b).length >= 2)).filter(n => inZone(o, n.x, n.y));
    list.forEach((u, i) => {
      let p = a.spots[i % Math.max(1, a.spots.length)]; if (!p) return;
      u.area = { zone: index, id: a.id };
      if (!free(u) || (u.order && !u.order.area)) return;
      // once he is on his spot (or has moved between nodes), his own state machine picks his node (nodes.js)
      if(p.fort) u.node=null;
      const arrived = u.node || (u.building === p.building && (u.floor || 0) === p.floor && distance(u, p) < 1.5);
      if (arrived && !p.fort && !inPrep(s)) { const n = nodeStep(s, ctx, u, nodes, list); if (n) p = n; }
      const here = u.building === p.building && (u.floor || 0) === p.floor && distance(u,p)<(p.fort ? .4 :1.2);
      if (here) { if (!u.order && Number.isFinite(p.face) && !u.targetId && !(u.contact?.until>s.time)) u.facing = p.face; return; }
      if (u.order && u.order.area && Math.hypot(u.order.x - p.x, u.order.y - p.y) < 0.5) return;   // on his way
      if (walk(ctx.terrain, u, p)) { u.order.area = true; delete u.order.post; }
    });
  }
}
