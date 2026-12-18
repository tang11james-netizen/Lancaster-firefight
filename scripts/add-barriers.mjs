// Merge the walls and fences fetched by the "Fetch walls" workflow (public/data/lancaster-barriers.json) into the saved
// raw OpenStreetMap download (public/data/lancaster-raw.json.gz) and rebuild public/data/lancaster.json from it, without
// downloading anything.   Usage: npm run add-barriers
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { LANCASTER_BBOX, osmToGameMap, summariseMap } from '../public/src/sim/osm.js';
const at = f => new URL('../public/data/' + f, import.meta.url);
const raw = JSON.parse(gunzipSync(readFileSync(at('lancaster-raw.json.gz'))));
const bar = JSON.parse(readFileSync(at('lancaster-barriers.json'), 'utf8'));
const seen = new Set(raw.elements.map(e => e.type + e.id)); let n = 0;
for (const e of bar.elements) if (!seen.has(e.type + e.id)) { raw.elements.push(e); n++; }
if (n) writeFileSync(at('lancaster-raw.json.gz'), gzipSync(JSON.stringify(raw), { level: 9 }));
const map = osmToGameMap(raw, LANCASTER_BBOX);
writeFileSync(at('lancaster.json'), JSON.stringify(map));
console.log(`${n} new walls and fences merged; map rebuilt with ${map.walls.length} walls (${map.walls.filter(w => w.yard).length} back-yard walls)`, JSON.stringify(summariseMap(map)).slice(0, 200));
