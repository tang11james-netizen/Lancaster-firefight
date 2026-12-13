// Prints what the downloaded Lancaster data contains, to check the map edges (river, M6, bridges).
// Usage: node scripts/diagnose-map.mjs [path/to/lancaster-raw.json]   (default: public/data/lancaster-raw.json)
import { readFile } from 'node:fs/promises';
import { LANCASTER_BBOX, osmToGameMap, summariseMap } from '../public/src/sim/osm.js';

const file = process.argv[2] || new URL('../public/data/lancaster-raw.json', import.meta.url);
const raw = JSON.parse(await readFile(file, 'utf8'));
const ext = els => { let a = 90, b = -90, c = 180, d = -180; for (const e of els) for (const g of e.geometry || []) { if (!g) continue; a = Math.min(a, g.lat); b = Math.max(b, g.lat); c = Math.min(c, g.lon); d = Math.max(d, g.lon); } return `lat ${a.toFixed(4)}..${b.toFixed(4)}, lon ${c.toFixed(4)}..${d.toFixed(4)}`; };
const ways = raw.elements.filter(e => e.type === 'way');
console.log('bbox used:', JSON.stringify(LANCASTER_BBOX), '| elements:', raw.elements.length);
const m6 = ways.filter(w => w.tags?.highway === 'motorway' && w.tags.ref === 'M6');
console.log(`M6 ways: ${m6.length}`, m6.length ? ext(m6) : '');
const lune = ways.filter(w => w.tags?.waterway === 'river' && /lune/i.test(w.tags.name || ''));
console.log(`River Lune ways: ${lune.length}`, lune.length ? ext(lune) : '');
console.log('other rivers:', [...new Set(ways.filter(w => w.tags?.waterway === 'river' && !/lune/i.test(w.tags.name || '')).map(w => w.tags.name || '(unnamed)'))].join(', '));
const banks = raw.elements.filter(e => e.tags && (e.tags.waterway === 'riverbank' || e.tags.natural === 'water')); console.log(`water areas: ${banks.length}`, banks.length ? ext(banks.filter(e => e.type === 'way')) : '');
const bld = raw.elements.filter(e => e.tags?.building && e.type === 'way'); console.log(`buildings: ${bld.length}`, ext(bld));
const rails = ways.filter(w => w.tags?.railway === 'rail'); console.log(`rail ways: ${rails.length}`, rails.length ? ext(rails) : '');
const br = ways.filter(w => w.tags?.bridge && w.tags.bridge !== 'no' && (w.tags.highway || w.tags.railway));
console.log(`bridge ways (road/rail): ${br.length}; named:`, br.filter(w => w.tags.name).map(w => w.tags.name).slice(0, 30).join('; '));
const map = osmToGameMap(raw, LANCASTER_BBOX);
console.log('game map:', JSON.stringify(summariseMap(map)));
console.log('bridges kept:', map.bridges.length, '| named:', map.bridges.filter(b => b.name).map(b => b.name).join('; '));
console.log('boundary polygons:', map.boundary.map(b => `${b.name} (${b.poly.length} pts)`).join(', ') || 'NONE (river / M6 not found)');
// Checks: every kept building inside the boundary, and the height range inside the boundary only.
import { pointInPoly, centroidOf } from '../public/src/sim/osm.js';
import { sampleDem } from '../public/src/sim/dem.js';
const inside = (x, y) => map.boundary.every(b => pointInPoly(x, y, b.strict || b.poly));
console.log('buildings outside the boundary:', map.buildings.filter(b => !b.far && !inside(...centroidOf(b.poly))).length, 'of', map.buildings.length, `(plus ${map.buildings.filter(b => b.far).length} kept plain across the river)`);
const beyondM6 = map.buildings.filter(b => map.boundary.filter(x => x.void).some(x => !pointInPoly(...centroidOf(b.poly), x.strict))).length;
console.log('buildings beyond the M6 (should be 0):', beyondM6);
// Skerton (across the Lune from the castle): must have no buildings. The flood-fill far grid decides it.
{ const { makeProjection } = await import('../public/src/sim/osm.js'); const P = makeProjection(LANCASTER_BBOX);
  const [sx, sy] = P.toXY(54.0590, -2.7985); const near = map.buildings.filter(b => { const [x, y] = centroidOf(b.poly); return Math.hypot(x - sx, y - sy) < 400; }).length;
  const g = map.farGrid; let farCells = 0, k = 0, f = 0; if (g) for (const n of g.runs) { if (f) farCells += n; k += n; f ^= 1; }
  console.log(`Skerton check: buildings within 400 m of Skerton (54.0590, -2.7985) (should be 0): ${near}; far grid ${g ? `${g.w}x${g.h}, ${(farCells * g.cell * g.cell / 1e6).toFixed(2)} km2 across the river` : 'MISSING'}`); }
const m6k = map.roads.filter(r => r.m6), ys = m6k.flatMap(r => r.line.map(p => p[1]));
if (m6k.length) console.log(`M6: ${m6k.length} ways, from y=${Math.min(...ys).toFixed(0)} to y=${Math.max(...ys).toFixed(0)} (map ${map.bounds.minY} to ${map.bounds.maxY})`);
const homes = map.buildings.filter(b => b.homeKind).length, withG = new Set((map.gardens || []).map(g => g.b)).size;
console.log(`houses: ${homes}, with a garden or yard: ${withG}; gardens ${map.gardens.length}; doors+windows ${map.buildings.reduce((s, b) => s + (b.open || []).length / 4, 0)}; railway fences ${map.railFences.length}; university buildings ${map.buildings.filter(b => b.uni).length}`);
try {
  const dem = JSON.parse(await readFile(new URL('../public/data/lancaster-dem.json', import.meta.url), 'utf8'));
  let lo = Infinity, hi = -Infinity;
  for (let y = map.bounds.minY; y < map.bounds.maxY; y += 25) for (let x = map.bounds.minX; x < map.bounds.maxX; x += 25) if (inside(x, y)) { const h = sampleDem(dem, x, y); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  console.log(`heights inside the boundary: ${lo.toFixed(0)} to ${hi.toFixed(0)} m (whole rectangle ${dem.min.toFixed(0)} to ${dem.max.toFixed(0)} m)`);
} catch { console.log('no elevation file yet'); }

// Back gardens: how deep, and what stops them (b = half way to the next building, r = road / alley, t = railway, o = nothing behind).
{ const gs = map.gardens || [], backs = gs.map(g => g.back).filter(v => v != null).sort((a, b) => a - b), stop = {};
  for (const g of gs) stop[g.stop] = (stop[g.stop] || 0) + 1;
  if (backs.length) console.log(`back gardens: median ${backs[backs.length >> 1]} m, deeper than 10 m: ${backs.filter(v => v > 10).length} of ${backs.length}; stopped by`, stop);
  const { makeProjection } = await import('../public/src/sim/osm.js'); const pr = makeProjection(map.bbox), [cx, cy] = pr.toXY(54.0465, -2.788);
  const near = gs.filter(g => Math.hypot(g.poly[0][0] - cx, g.poly[0][1] - cy) < 350), nb = near.map(g => g.back).sort((a, b) => a - b), ns = {};
  for (const g of near) ns[g.stop] = (ns[g.stop] || 0) + 1;
  if (nb.length) console.log(`  Grasmere / Windermere Rd area: ${nb.length} gardens, back median ${nb[nb.length >> 1]} m, stopped by`, ns);
  const kinds = {}; for (const r of map.roads) if (r.line.some(([x, y]) => Math.hypot(x - cx, y - cy) < 350)) { const k = r.kind + (r.name ? '' : ' (unnamed)') + (r.area ? ' area' : ''); kinds[k] = (kinds[k] || 0) + 1; }
  console.log('  roads and paths in that area:', kinds);
  // Which roads / paths end the back gardens there, and how far behind the house?
  const byId = new Map(map.roads.map(r => [r.id, r])), st = {};
  for (const g of near) if (g.by) { const r = byId.get(g.by); const k = `${r.kind}${r.sub ? '=' + r.sub : ''}${r.name ? ' "' + r.name + '"' : ''} w${r.width}${r.sidewalk ? ' +sidewalk' : ''}`;
    (st[k] = st[k] || { n: 0, backs: [], ids: new Set() }).n++; st[k].backs.push(g.back); st[k].ids.add(r.id); }
  for (const [k, v] of Object.entries(st).sort((a, b) => b[1].n - a[1].n).slice(0, 12)) { v.backs.sort((a, b) => a - b);
    console.log(`  gardens stopped by ${k}: ${v.n} (median back ${v.backs[v.backs.length >> 1]} m), e.g. OSM ${[...v.ids].slice(0, 4).map(i => (i[0] === 'w' ? 'way/' : i) + i.slice(1)).join(', ')}`); } }
