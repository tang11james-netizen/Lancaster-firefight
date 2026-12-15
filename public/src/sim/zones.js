// Fit the hand-drawn sites to the same cells soldiers actually occupy.
import { T, CELL } from './terrain.js';
import { pointInPoly } from './osm.js';

export const inZone = (zone, x, y) => pointInPoly(x, y, zone.poly) &&
  !zone.holes?.some(loop => pointInPoly(x, y, loop));

export function fitZone(o, terrain, excluded) {
  const t = terrain, w = t.w;
  const cells = o.poly.map(p => t.toCell(...p));
  const xs = cells.map(p => p[0]), ys = cells.map(p => p[1]);
  const left = Math.max(1, Math.min(...xs) - 40), right = Math.min(w - 2, Math.max(...xs) + 40);
  const top = Math.max(1, Math.min(...ys) - 40), bottom = Math.min(t.h - 2, Math.max(...ys) + 40);
  const buildings = new Map(), inside = new Set();
  const centre = i => t.cellCentre(i % w, Math.floor(i / w));
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const i = y * w + x, type = t.type[i];
    if (type === T.VOID || type === T.WATER) continue;
    const p = centre(i), within = pointInPoly(...p, o.poly);
    if (type === T.BUILDING) {
      const id = t.building[i];
      if (!buildings.has(id)) buildings.set(id, { cells: [], hits: 0 });
      const b = buildings.get(id);
      b.cells.push(i);
      if (within) b.hits++;
    } else if (within) inside.add(i);
  }
  // Include whole building footprints if at least half the footprint belongs to this site.
  for (const b of buildings.values()) if (b.hits * 2 >= b.cells.length) for (const i of b.cells) inside.add(i);
  for (const i of inside) if (excluded.some(p => pointInPoly(...centre(i), p))) inside.delete(i);
  let site = [];
  for (const i of inside) {
    const part = [i]; inside.delete(i);
    for (const j of part) for (const k of [j - w, j + 1, j + w, j - 1]) if (inside.delete(k)) part.push(k);
    if (part.length > site.length) site = part;
  }
  if (site.length < 16) return false;
  const area = new Set(site), edges = new Map();
  function edge(from, to) {
    if (!edges.has(from)) edges.set(from, []);
    edges.get(from).push(to);
  }
  let best = Infinity;
  for (const i of site) {
    if (!area.has(i - w)) edge(i, i + 1);
    if (!area.has(i + 1)) edge(i + 1, i + 1 + w);
    if (!area.has(i + w)) edge(i + w + 1, i + w);
    if (!area.has(i - 1)) edge(i + w, i);
    if (t.deckId[i] >= 0 || ![T.ROAD,T.OPEN,T.TREE,T.WOOD].includes(t.type[i])) continue;
    const [x, y] = centre(i);
    const score = Math.hypot(o.x - x, o.y - y) + (t.carRoad[i] ? 0 : 200) +
      ([-3, 3, -3*w, 3*w].every(d => area.has(i + d)) ? 0 : 180);
    if (score < best) { o.drop = { x, y }; best = score; }
  }
  const loops = [];
  while (edges.size) {
    const start = edges.keys().next().value, loop = [];
    let cursor = start, previous;
    do {
      const options = edges.get(cursor), next = options.pop();
      if (!options.length) edges.delete(cursor);
      if (next - cursor !== previous) loop.push(centre(cursor).map(n => n - CELL / 2));
      previous = next - cursor; cursor = next;
    } while (cursor !== start);
    loops.push(loop);
  }
  const size = poly => Math.abs(poly.reduce((s, [x,y], i) => {
    const next = poly[(i+1) % poly.length];
    return s + x * next[1] - y * next[0];
  }, 0));
  loops.sort((a,b) => size(b) - size(a));
  o.poly = loops.shift(); o.holes = loops;
  if (o.drop && !inZone(o, o.x, o.y)) { o.x = o.drop.x; o.y = o.drop.y; }
  return !!o.drop;
}
