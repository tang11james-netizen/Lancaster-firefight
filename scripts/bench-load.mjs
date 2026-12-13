// Map load benchmark: how long the map takes to build and load, and how big it is.
// Usage: npm run bench                      (this version, on public/data/lancaster-raw.json)
//        npm run bench -- --old <folder>    (also time an older copy of the game, e.g. an unzipped backup, on the same data)
//        npm run bench -- --raw <file>      (a different saved raw OpenStreetMap download)
import { readFile } from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const here = resolve(fileURLToPath(new URL('..', import.meta.url)));
const rawPath = opt('--raw') || join(here, 'public/data/lancaster-raw.json');
const raw = JSON.parse(await readFile(rawPath, 'utf8'));
let dem = null; try { dem = JSON.parse(await readFile(join(here, 'public/data/lancaster-dem.json'), 'utf8')); } catch {}
const ms = t => (performance.now() - t).toFixed(0) + ' ms', mb = n => (n / 1048576).toFixed(1) + ' MB';

async function bench(dir, label) {
  const imp = f => import(pathToFileURL(join(dir, 'public/src/sim', f)).href);
  const { osmToGameMap } = await imp('osm.js'), { buildTerrain } = await imp('terrain.js'), demMod = await imp('dem.js');
  let t = performance.now(); const map = osmToGameMap(raw); const tBuild = ms(t);
  const json = JSON.stringify(map), gz = zlib.gzipSync(json, { level: 6 });
  t = performance.now(); const m2 = JSON.parse(json); const tParse = ms(t);
  m2.dem = dem ? (demMod.cropDem ? demMod.cropDem(dem, m2.bounds) : dem) : null;
  t = performance.now(); const terr = buildTerrain(m2); const tTerrain = ms(t);
  // woods are filled with trees when drawn: count them roughly (old: every 4.5 m, new: every 7 m)
  const woodArea = m2.woods.reduce((s, w) => { let a = 0; const P = w.poly; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return s + Math.abs(a / 2); }, 0);
  const B = m2.bounds, G = m2.grid || { x0: B.minX, y0: B.maxY };
  console.log(`\n== ${label} (${dir})`);
  console.log(`  map area: ${((B.maxX - B.minX) / 1000).toFixed(2)} x ${((B.maxY - B.minY) / 1000).toFixed(2)} km (grid X ${((B.minX - G.x0) / 1000).toFixed(1)}-${((B.maxX - G.x0) / 1000).toFixed(1)}, Y 0-${((G.y0 - B.minY) / 1000).toFixed(1)} km)`);
  console.log(`  build map from OSM (npm run rebuild-map): ${tBuild}`);
  console.log(`  lancaster.json: ${mb(json.length)} (${mb(gz.length)} gzipped)   parse: ${tParse}   terrain grid: ${tTerrain} (${terr.w}x${terr.h} cells)`);
  console.log(`  buildings ${m2.buildings.length}, roof colours ${new Set(m2.buildings.map(b => b.roof)).size}, gardens ${(m2.gardens || []).length}, garden fences ${(m2.fences || []).length}, hedges ${m2.hedges.length}, trees ${m2.trees.length} + ~${Math.round(woodArea / (dir === here ? 49 : 20.25))} in woods, roads ${m2.roads.length}, bridges ${m2.bridges.length}`);
}
if (opt('--old')) await bench(resolve(opt('--old')), 'OLD');
await bench(here, 'NEW');
