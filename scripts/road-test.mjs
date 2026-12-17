// Regression checks against the bundled Lancaster map. Run with node scripts/road-test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerrain, findPath, roadCentre } from '../public/src/sim/terrain.js';
import { bridgeVehicleRule, lineLength } from '../public/src/sim/bridges.js';

const map = JSON.parse(readFileSync(new URL('../public/data/lancaster.json', import.meta.url)));
const terrain = buildTerrain(map), rules = bridgeVehicleRule(map);
const roads = map.roads.filter(r => !r.area && !r.foot && !r.bridge && r.width >= 5);
let bridges = 0, offMap = 0, underpasses = 0, routes = 0, metres = 0, outside = 0;

for (const r of map.roads.filter(r => r.bridge && rules.road(r) && lineLength(r.line) > 15)) {
  // The OSM file retains roads outside the reduced game bounds. For a
  // crossing on the map edge, test the entire playable section of the deck.
  let start=r.line[0], end=r.line.at(-1);
  if (terrain.at(...start)<0 || terrain.at(...end)<0) {
    const points=[...samples(r.line),end].filter(([x,y])=>terrain.at(x,y)>=0);
    if (points.length<2) { offMap++; continue; }
    start=points[0].slice(0,2); end=points.at(-1).slice(0,2);
  }
  const path = findPath(terrain, ...start, ...end, [], { vehicle: true, startLayer: 1, goalLayer: 1 });
  assert(path && path.every(p => p[2] === 1), `Left the deck on ${r.name || r.id}`);
  bridges++;
}

function* samples(line) {
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1], [tx, ty, layer] = line[i];
    const d = Math.hypot(tx - x, ty - y);
    for (let k = 0; k < d; k++) yield [x + (tx - x) * k / d, y + (ty - y) * k / d, layer || 0, d / Math.ceil(d)];
  }
}

// Check ground routes with clear road approaches on either side of a deck.
for (const r of roads) {
  let entry = null, crossed = false;
  for (const [x, y] of samples(r.line)) {
    const i = terrain.at(x, y);
    if (!terrain.carRoad[i]) { entry = null; crossed = false; continue; }
    if (terrain.deckId[i] >= 0) { if (!terrain.ramp[i]) crossed = true; continue; }
    if (entry && crossed) {
      const path = findPath(terrain, ...entry, x, y, [], { vehicle: true });
      assert(path && path.every(p => !p[2]), `Underpass changed layers on ${r.name || r.id}`);
      underpasses++;
    }
    entry = [x, y]; crossed = false;
  }
}

for (const r of roads.filter(r => lineLength(r.line) > 150).slice(0, 70)) {
  const a = r.line[0], b = r.line.at(-1);
  if (!terrain.carRoad[terrain.at(...a)] || !terrain.carRoad[terrain.at(...b)]) continue;
  const path = findPath(terrain, ...a, ...b, [], { vehicle: true, goalLayer: 0 });
  assert(path, `Route missing on ${r.name || r.id}`);
  routes++;
  for (const [x, y, layer, length] of samples([a, ...path])) {
    metres += length;
    if (!roadCentre(terrain, x, y, layer, true, 0)) outside += length;
  }
}
console.log({ bridges, offMap, underpasses, routes, metres: Math.round(metres), outside: Math.round(outside) });
assert(bridges && underpasses && routes && outside / metres < .01);
