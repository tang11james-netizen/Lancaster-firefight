// Defensive position nodes (Dec 17, Yusuf): every floor of a building has tagged positions: 'window' (just inside
// each window, facing out), 'door' (just inside each door, ground floor) and 'cover' (inside, away from the windows).
// A squad given a building, a floor or a room (areas.js) holds window and door nodes; each man then runs his own
// state machine on top (npc.js fsmStep shows it):
//   hold     - on his node, engaging what he can see
//   cover    - fire too heavy at his window (suppression >= NPC.cover.sup): he steps back to a free cover node
//   reoccupy - calm again for NPC.cover.back s: back to a free window, the one facing the enemy first
//   relocate - nothing to shoot at for NPC.relocate.blind s while his side knows where the enemy is: he moves to a
//              free window facing that way (at most every NPC.relocate.gap s)
// When a man falls his node is free, and the others' choices take it again (windows facing the enemy first).
// Nodes are always inside the squad's own area: they never leave it unless ordered out. Walking between nodes uses
// the same paths as any order (doors, corridors, stairs).
import { T } from './terrain.js';
import { freshIntel } from './intel.js';
import { NPC } from './npc.js';

const cache = new WeakMap();
const r1 = v => Math.round(v * 10) / 10;
const inB = (t, x, y, b) => { const i = t.at(x, y); return i >= 0 && t.type[i] === T.BUILDING && t.building[i] === b; };
// All nodes of building b on one floor.
export function floorNodes(ctx, b, floor) {
  let per = cache.get(ctx.map); if (!per) cache.set(ctx.map, per = new Map());
  const key = b + '/' + floor; if (per.has(key)) return per.get(key);
  const t = ctx.terrain, B = ctx.map.buildings[b], out = [], op = (B && B.open) || [];
  for (let k = 0; k < op.length; k += 4) {
    const [wx, wy, ang, kind] = [op[k], op[k + 1], op[k + 2], op[k + 3]];
    if (kind && floor > 0) continue;   // doors only on the ground floor
    for (const sg of [1, -1]) { const x = wx - Math.cos(ang) * sg * 0.9, y = wy - Math.sin(ang) * sg * 0.9;
      if (inB(t, x, y, b)) { out.push({ key: key + '/' + out.length, x: r1(x), y: r1(y), building: b, floor, face: Math.round((sg > 0 ? ang : ang + Math.PI) * 100) / 100, tag: kind ? 'door' : 'window' }); break; } }
  }
  // cover nodes: inside cells at least 3 m from every window or door node, spread apart
  if (B && B.poly) {
    const xs = B.poly.map(p => p[0]), ys = B.poly.map(p => p[1]), inner = [];
    for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 2) for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 2)
      if (inB(t, x, y, b) && out.every(n => Math.hypot(n.x - x, n.y - y) >= 3) && inB(t, x + 1.2, y, b) && inB(t, x - 1.2, y, b) && inB(t, x, y + 1.2, b) && inB(t, x, y - 1.2, b)) inner.push([x, y]);
    const pick = [];
    while (pick.length < Math.min(6, inner.length)) { let best = null, bd = -1; for (const p of inner) { const d = pick.length ? Math.min(...pick.map(q => Math.hypot(q[0] - p[0], q[1] - p[1]))) : 0; if (d > bd) { bd = d; best = p; } } pick.push(best); }
    for (const [x, y] of pick) out.push({ key: key + '/' + out.length, x: r1(x), y: r1(y), building: b, floor, face: null, tag: 'cover' });
  }
  per.set(key, out);
  return out;
}
// The nodes of a squad's area (only buildings: 'objective' areas on open ground have none).
export function areaNodes(ctx, a, buildingsOf) {
  const levels = b => Math.max(1, ctx.map.buildings[b]?.levels || 1);
  if (a.scope === 'room') return floorNodes(ctx, a.building, a.floor).filter(n => Math.hypot(n.x - a.x, n.y - a.y) <= a.r);
  if (a.scope === 'floor') return floorNodes(ctx, a.building, a.floor);
  const bs = a.scope === 'building' ? [a.building] : buildingsOf();
  return bs.flatMap(b => Array.from({ length: levels(b) }, (_, f) => floorNodes(ctx, b, f)).flat());
}

// Where his side thinks the enemy is, from this man: his own contact, else the nearest fresh report within reach.
function threat(s, u) {
  if (u.contact && u.contact.until > s.time && Number.isFinite(u.contact.x)) return [u.contact.x, u.contact.y];
  let best = null, bd = 450;
  for (const a of freshIntel(s, u.team)) { const d = Math.hypot(a.x - u.x, a.y - u.y); if (d < bd) { bd = d; best = [a.x, a.y]; } }
  return best;
}
const facing = (n, th) => n.face != null && th && Math.cos(Math.atan2(th[1] - n.y, th[0] - n.x) - n.face) > Math.cos(NPC.relocate.arc);

// One man of a squad holding an area, once a second. Returns the node he should be on (or null: his home spot).
export function nodeStep(s, ctx, u, nodes, mates) {
  if (!nodes.length || u.fixed || u.weapon === 'hmg' || u.weapon === 'sniper') return null;
  const C = NPC.cover, R = NPC.relocate;
  const held = new Set(mates.filter(m => m !== u && m.alive && m.node).map(m => m.node.key));
  const free = n => !held.has(n.key) && !mates.some(m => m !== u && m.alive && !m.node && (m.floor || 0) === n.floor && Math.hypot(m.x - n.x, m.y - n.y) < NPC.reserve);
  const here = u.node && Math.hypot(u.x - u.node.x, u.y - u.node.y) < 1.5;
  const th = threat(s, u);
  const dist = n => Math.hypot(n.x - u.x, n.y - u.y) + Math.abs((n.floor || 0) - (u.floor || 0)) * 8;
  const best = (list, score) => list.filter(free).sort((a, b) => score(a) - score(b))[0] || null;
  if (u.sup < C.calm) u.calmSince ??= s.time; else u.calmSince = null;
  // under heavy fire at a window or door: step back into cover on the same floor
  if (u.sup >= C.sup && (!u.node || u.node.tag !== 'cover') && (u.building != null)) {
    const n = best(nodes.filter(n => n.tag === 'cover' && n.building === u.building && n.floor === (u.floor || 0)), dist);
    if (n) { u.node = { ...n, cover: true }; u.nodeT = s.time; return u.node; }
  }
  // Finish changing magazines or collecting ammunition before moving
  // to another window. The urgent cover reaction above still takes priority.
  if (u.collect || u.reloadUntil>s.time) return u.node || null;
  // in cover and calm again: back to a free window, the one facing the enemy first
  if (u.node?.tag === 'cover' && u.calmSince != null && s.time - u.calmSince >= C.back) {
    const n = best(nodes.filter(n => n.tag !== 'cover'), n => dist(n) - (facing(n, th) ? 30 : 0));
    if (n) { u.node = n; u.nodeT = s.time; return n; }
  }
  // nothing to shoot at for a while, but his side knows where the enemy is: a free window facing that way
  if (u.targetId == null) u.blindSince ??= s.time; else u.blindSince = null;
  if (th && (!u.node || here) && u.node?.tag !== 'cover' && u.blindSince != null && s.time - u.blindSince >= R.blind && s.time - (u.nodeT ?? -1e9) >= R.gap && !(u.node && facing(u.node, th))) {
    const n = best(nodes.filter(n => n.tag !== 'cover' && facing(n, th)), dist);
    if (n) { u.node = n; u.nodeT = s.time; u.blindSince = s.time; return n; }
  }
  return u.node || null;
}
