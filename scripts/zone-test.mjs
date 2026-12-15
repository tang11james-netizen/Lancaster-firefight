import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createGame } from '../public/src/sim/game.js';
import { buildTerrain, findPath } from '../public/src/sim/terrain.js';
import { setupInvasion, CANDIDATES, inNoEntry } from '../public/src/sim/invasion.js';
import { inZone } from '../public/src/sim/zones.js';
const map = JSON.parse(readFileSync(new URL('../public/data/lancaster.json',import.meta.url)));
const t = buildTerrain(map), total = CANDIDATES.reduce((n,a)=>n+a.length,0);
const sites = new Map();
for (let i = 0; i < Math.max(...CANDIDATES.map(a=>a.length)); i++) {
  let k = 0;
  const v = setupInvasion({}, map, () => i / CANDIDATES[k++].length, t);
  for (const o of v.objectives) sites.set(o.name, o);
}
assert.equal(sites.size, total);
const game = createGame(map,t,{muster:true}), ctx = {map,terrain:t};
const {base, warehouse} = game.sides.blue;
assert(Math.hypot(warehouse.x-base.x,warehouse.y-base.y) > base.r + warehouse.r);
for (const o of sites.values()) {
  assert(o.drop && inZone(o,o.drop.x,o.drop.y), o.name);
  const path = findPath(t,warehouse.x,warehouse.y,o.drop.x,o.drop.y,[],{vehicle:true});
  assert(path?.length, 'Warehouse route to ' + o.name);
  assert(!path.some(([x,y]) => inNoEntry(game,ctx,x,y)), 'Forbidden route to ' + o.name);
}
console.log(total,'sites with accessible warehouse routes and in-zone drop points');
