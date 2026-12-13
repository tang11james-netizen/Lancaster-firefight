// Download Lancaster (River Lune north/west, M6 east, Lancaster University south) from OpenStreetMap
// (Overpass API) and save the game map.   Usage: npm run fetch-map   (writes public/data/lancaster.json)
// Takes 1-3 minutes: it runs several smaller queries one after another. Optional: pass a saved raw
// Overpass JSON file instead of downloading, or --bbox south,west,north,east to change the area.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { LANCASTER_BBOX, fetchOverpass, osmToGameMap, summariseMap } from '../public/src/sim/osm.js';

const args = process.argv.slice(2);
const bi = args.indexOf('--bbox');
let bbox = LANCASTER_BBOX;
if (bi >= 0) { const [south, west, north, east] = args[bi + 1].split(',').map(Number); bbox = { south, west, north, east }; args.splice(bi, 2); }
const input = args[0];
let raw;
if (input) raw = JSON.parse(await readFile(input, 'utf8'));
else {
  raw = await fetchOverpass(bbox, { onProgress: m => console.log(m), fetchFn: (u, o) => fetch(u, { ...o, headers: { ...o.headers, 'User-Agent': 'lancaster-firefight-prototype' } }) });
  await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
  await writeFile(new URL('../public/data/lancaster-raw.json', import.meta.url), JSON.stringify(raw)); // handy to re-convert without downloading again
}
const map = osmToGameMap(raw, bbox);
await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/data/lancaster.json', import.meta.url), JSON.stringify(map));
console.log('Saved public/data/lancaster.json', JSON.stringify(summariseMap(map), null, 1));
if (!map.boundary.length) console.log('Note: could not find the River Lune or the M6 in the data, so the map is the plain rectangle.');
try { const { buildDemFile } = await import('./fetch-dem.mjs'); await buildDemFile(); }
catch (e) { console.log('Elevation download failed (' + e.message + '); the browser will try again, or run: npm run fetch-dem'); }
