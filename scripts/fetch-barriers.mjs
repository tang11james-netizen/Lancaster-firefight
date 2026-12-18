// Download the walls and fences (OpenStreetMap barrier ways) in the street-detail areas (osm.js DETAIL_AREAS) and
// save them as public/data/lancaster-barriers.json. Run by the "Fetch walls" GitHub workflow (Overpass can't be
// reached from every machine). Then merge them into the raw map and rebuild it: npm run add-barriers
import { writeFile, mkdir } from 'node:fs/promises';
import { DETAIL_AREAS, BARRIER_QUERY } from '../public/src/sim/osm.js';
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const BB = b => `(${b.south},${b.west},${b.north},${b.east})`;
const elements = [], seen = new Set();
for (const a of DETAIL_AREAS) {
  const ql = `[out:json][timeout:120];(${BARRIER_QUERY(BB(a))});out geom;`;
  let data = null;
  for (let k = 0; k < 8 && !data; k++) {
    try {
      const r = await fetch(ENDPOINTS[k % 2], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'lancaster-firefight-prototype' }, body: 'data=' + encodeURIComponent(ql) });
      const t = await r.text(); if (r.ok && t.trimStart().startsWith('{')) data = JSON.parse(t); else console.log(a.name, 'try', k + 1, r.status);
    } catch (e) { console.log(a.name, 'try', k + 1, e.message); }
    if (!data) await new Promise(r => setTimeout(r, 5000 * (k + 1)));
  }
  if (!data) throw new Error('Overpass failed for ' + a.name);
  let n = 0; for (const e of data.elements) { const key = e.type + e.id; if (seen.has(key)) continue; seen.add(key); elements.push(e); n++; }
  console.log(a.name, n, 'ways');
}
await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/data/lancaster-barriers.json', import.meta.url), JSON.stringify({ areas: DETAIL_AREAS, elements }));
const kinds = {}; for (const e of elements) { const k = e.tags.barrier || e.tags.man_made; kinds[k] = (kinds[k] || 0) + 1; }
console.log('Saved public/data/lancaster-barriers.json', elements.length, kinds);
