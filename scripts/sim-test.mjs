// Headless check of the simulation: map conversion, pathing into a building, stairs, combat.
import assert from 'node:assert/strict';
import { gridRef } from '../public/src/grid.js';
import { osmToGameMap, summariseMap, estimateLevels } from '../public/src/sim/osm.js';
import { buildTerrain, findPath, T, groundLayer, roadCentre } from '../public/src/sim/terrain.js';
import { createGame, applyCommand, step, buildingAt, centroid, nearestVehicleSpot as nvs } from '../public/src/sim/game.js';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { decodeTerrarium, sampleDem, contourSegments, tilesForBbox, lonLatToTilePx } from '../public/src/sim/dem.js';
import { lineOfSight } from '../public/src/sim/terrain.js';
import { LANCASTER_BBOX, roadWidth } from '../public/src/sim/osm.js';

assert.equal(estimateLevels({ building: 'house', 'building:levels': '3' }).levels, 3);
assert.equal(estimateLevels({ building: 'yes', height: '12' }).levels, 6);
assert.equal(estimateLevels({ building: 'apartments' }).source, 'type');

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX);
const sum = summariseMap(map); console.log('map', sum);
assert(sum.roads > 10 && sum.buildings > 40 && sum.hedges > 10 && sum.trees > 40);
const terrain = buildTerrain(map); const ctx = { map, terrain };
assert.equal(gridRef({ grid: { x0: -200, y0: 500 } }, 250, 1), '004 004');
assert.equal(gridRef({ bounds: { minX: 100, maxY: 1000 } }, 300, 700), '002 003');
const state = createGame(map, terrain, { seed: 7 });
const blue = state.units.filter(u => u.team === 'blue' && !u.kind), red = state.units.filter(u => u.team === 'red');
console.log('units', blue.length, 'blue,', red.length, 'red; red floors', red.map(u => u.floor).join(','));
assert.equal(blue.length, 9); assert.equal(state.units.filter(u => u.kind === 'tank' && u.team === 'blue').length, 1, 'one tank'); assert(red.length >= 2); assert(red.every(u => u.building != null && buildingAt(terrain, u.x, u.y) === u.building));
JSON.parse(JSON.stringify(state)); // state must be plain JSON for the network

// Pick a multi-storey building near the blue squad and send one soldier in, then upstairs.
const u = blue[0];
let bi = -1, bd = Infinity;
map.buildings.forEach((b, i) => { const [x, y] = centroid(b.poly); const d = Math.hypot(x - u.x, y - u.y); if (b.levels >= 3 && b.cells > 20 && d < bd) { bd = d; bi = i; } });
const [cx, cy] = centroid(map.buildings[bi].poly);
assert(findPath(terrain, u.x, u.y, cx, cy, [bi]), 'path into building');
assert.equal(findPath(terrain, u.x, u.y, cx, cy, []), null, 'buildings block movement unless entered');
state.paused = false;
applyCommand(state, ctx, { team: 'blue', type: 'move', unitIds: [u.id], x: cx, y: cy });
applyCommand(state, ctx, { team: 'red', type: 'move', unitIds: [u.id], x: 0, y: 0 }); // wrong team: ignored
for (let i = 0; i < 20 * 120 && u.order; i++) step(state, ctx);
assert.equal(u.building, bi, 'entered building'); assert.equal(u.floor, 0);
applyCommand(state, ctx, { team: 'blue', type: 'floor', unitIds: [u.id], delta: +2 });
for (let i = 0; i < 20 * 10; i++) step(state, ctx);
assert.equal(u.floor, 2, 'climbed two storeys'); console.log(`soldier in building ${bi} (${map.buildings[bi].levels} storeys) on floor ${u.floor} at t=${state.time.toFixed(1)}s`);
// Leaving: walks down then out.
applyCommand(state, ctx, { team: 'blue', type: 'move', unitIds: [u.id], x: blue[1].x, y: blue[1].y });
for (let i = 0; i < 20 * 120 && u.order; i++) step(state, ctx);
assert.equal(u.building, null); assert.equal(u.floor, 0); console.log('left building at', state.time.toFixed(1), 's');
// Attack: send the squad at the red position and run until someone dies.
const [rx, ry] = [red[0].x, red[0].y];
applyCommand(state, ctx, { team: 'blue', type: 'move', unitIds: blue.map(b => b.id), x: rx, y: ry });
for (let i = 0; i < 20 * 300 && !state.winner; i++) step(state, ctx);
console.log('after assault t=%ss: blue alive %d, red alive %d, winner %s, log %d', state.time.toFixed(0), blue.filter(b => b.alive).length, red.filter(b => b.alive).length, state.winner, state.log.length);
assert(!blue.some(b=>b.weapon==='gren'), 'no grenade launchers in the assault');
assert(state.log.length > 0, 'combat happened');

// --- roads: widths from OSM tags ---
assert.equal(roadWidth({ highway: 'residential' }), 5.5);
assert.equal(roadWidth({ highway: "primary", lanes: "2" }), 6.3);
assert.equal(roadWidth({ highway: 'primary', width: '11.5' }), 11.5);
assert(roadWidth({ highway: 'footway' }) < 2.5);

// --- elevation: Terrarium decoding, tiles, contours ---
const px = new Uint8Array([128, 10, 128, 255]); // 128*256+10+0.5-32768 = 10.5 m
assert.equal(decodeTerrarium(px)[0], 10.5);
assert(tilesForBbox(LANCASTER_BBOX).length >= 1 && lonLatToTilePx(54.048, -2.8, 15)[0] > 0);
function hillMap() {
  const m = osmToGameMap({ elements: [] }, FIXTURE_BBOX);   // empty OSM map: only the terrain matters here
  const { minX, minY, maxX, maxY } = m.bounds, sp = 4;
  const w = Math.ceil((maxX - minX) / sp) + 1, h = Math.ceil((maxY - minY) / sp) + 1, data = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = minX + i * sp, y = minY + j * sp; data.push(Math.round(20 * Math.exp(-((x * x + y * y) / (2 * 60 * 60))) * 10) / 10); } // 20 m hill at the centre
  m.dem = { minX, minY, spacing: sp, w, h, min: Math.min(...data), max: Math.max(...data), data };
  return m;
}
const hm = hillMap(); const ht = buildTerrain(hm);
assert(Math.abs(sampleDem(hm.dem, 0, 0) - 20) < 0.5, 'hill peak');
assert(contourSegments(hm.dem, 2).length >= 8, 'contour levels');
assert.equal(lineOfSight(ht, -100, 0, 1.5, 100, 0, 1.5).clear, false, 'hill blocks sight across the crest');
assert.equal(lineOfSight(ht, -100, 0, 1.5, -100, 90, 1.5).clear, true, 'flat side is clear');
assert.equal(lineOfSight(ht, 0, 0, 1.5, 45, 0, 1.5).clear, true, 'standing on the summit you see down the slope');
const nodemT = buildTerrain({ ...hm, dem: null });
assert.equal(lineOfSight(nodemT, -100, 0, 1.5, 100, 0, 1.5).clear, true, 'flat map: nothing in the way');
// uphill is slower than flat
const flatCtx = { map: hm, terrain: nodemT }, hillCtx = { map: hm, terrain: ht };
function timeToWalk(ctx, x0, y0, x1, y1) {
  const st = { version: 1, time: 0, tick: 0, paused: false, rng: 1, nextId: 2, units: [], effects: [], log: [], winner: null };
  st.units.push({ id: 1, team: 'blue', name: 'T', x: x0, y: y0, building: null, floor: 0, hp: 100, alive: true, weapon: 'rifle', ammo: 90, sup: 0, morale: 90, broken: false, facing: 0, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 9, targetId: null });
  st.units.push({ id: 99, team: 'red', name: 'R', x: 9999, y: 9999, building: null, floor: 0, hp: 100, alive: true, weapon: 'rifle', ammo: 90, sup: 0, morale: 90, broken: false, facing: 0, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 9, targetId: null });
  applyCommand(st, ctx, { team: 'blue', type: 'move', unitIds: [1], x: x1, y: y1 });
  for (let i = 0; i < 20 * 300 && st.units[0].order; i++) step(st, ctx);
  return st.time;
}
const tFlat = timeToWalk(flatCtx, -80, 0, -10, 0), tUp = timeToWalk(hillCtx, -80, 0, -10, 0);
console.log('walk 70 m flat %ss, uphill %ss', tFlat.toFixed(1), tUp.toFixed(1));
assert(tUp > tFlat * 1.15, 'climbing is slower');

// --- suppression and morale: an LMG hosing a rifleman ---
{
  const st = createGame(map, terrain, { seed: 4 }); st.paused = false;
  const gun = st.units.find(u => u.team === 'red' && u.weapon === 'lmg') || st.units.find(u => u.team === 'red');
  const v = st.units.find(u => u.team === 'blue'); v.x = gun.x + 30; v.y = gun.y; v.building = null;
  gun.building = null; gun.floor = 0;
  let maxSup = 0, minMorale = 100;
  for (let i = 0; i < 20 * 40 && v.alive; i++) { step(st, ctx_for(st)); maxSup = Math.max(maxSup, v.sup); minMorale = Math.min(minMorale, v.morale); }
  console.log('suppression peak %d, morale low %d, alive %s', maxSup, minMorale.toFixed(0), v.alive);
  assert(maxSup > 30, 'fire suppresses');
}
function ctx_for() { return ctx; }

// --- big-map features: land use, roofs, rails, bridges, field hedges, river/M6 trimming ---
import { pointInPoly, centroidOf, roofColour, classifyArea, ROOF } from '../public/src/sim/osm.js';
import { isHome } from '../public/src/sim/detail.js';
const st0 = map.roads.find(r => r.kind === 'primary'), u0 = { x: (st0.line[0][0] + st0.line[1][0]) / 2, y: st0.line[0][1] };   // standing in a street
{
  const m = osmToGameMap(makeFixture(), FIXTURE_BBOX), sm = summariseMap(m);
  assert(m.areas.some(a => a.kind === 'industrial') && m.areas.some(a => a.kind === 'farmland'), 'industrial and farmland areas');
  assert(m.rails.length === 2 && m.bridges.some(b => b.rail && b.name === 'Test Viaduct') && m.bridges.some(b => !b.rail), 'railway and bridges');
  assert(m.hedges.some(h => h.syn), 'farmland gets hedgerows');
  assert(m.buildings.every(b => /^#[0-9a-f]{6}$/.test(b.roof)), 'every building has a roof colour');
  // Gardens: every house has a yard or garden; shops and offices do not.
  const homes = m.buildings.map((b, i) => [b, i]).filter(([b]) => isHome(b));
  assert(homes.length >= 4, 'fixture has houses');
  for (const [b, i] of homes) assert(m.gardens.filter(g => g.b === i && !g.across).length === (b.homes || 1), `house ${b.id} has a garden per home`);
  assert(m.gardens.every(g => !['commercial', 'retail', 'apartments'].includes(m.buildings[g.b].type)), 'no gardens for shops / offices');
  const semi = m.buildings.find(b => b.type === 'semidetached_house'); assert.equal(semi.homeKind, 'semi', 'semi-detached detected by its party wall');
  // Terrace row split into single houses: each with a front and back door and 2+ windows front and back.
  const ter = m.buildings.find(b => b.type === 'terrace' && !b.name);
  assert(ter.homes >= 6 && ter.split.length / 4 === ter.homes - 1, 'terrace split into houses');
  const kinds = []; for (let k = 0; k < ter.open.length; k += 4) kinds.push(ter.open[k + 3]);
  assert.equal(kinds.filter(v => v === 1).length, ter.homes * 2, 'front + back door per terraced house');
  assert(kinds.filter(v => v === 0).length >= ter.homes * 4, '2 windows front + 2 back per terraced house');
  // Back-to-back rows: the back gardens meet half way (no concrete gap), with trees in them.
  const ti = m.buildings.indexOf(ter), tg = m.gardens.filter(g => g.b === ti && !g.across);
  const depth = g => Math.max(...g.poly.map(p => p[1])) - Math.min(...g.poly.map(p => p[1]));
  console.log('terrace garden depth', depth(tg[0]).toFixed(1), 'm');
  assert(tg.every(g => g.back < 5 && g.stop === 'r'), 'small yards up to the cobbled alley');
  const br = m.buildings.findIndex(b => b.name === 'Back row'), bg = m.gardens.filter(g => g.b === br && !g.across);
  console.log('back row: back gardens', bg.map(g => g.back).join(','), 'front', bg[0].front);
  assert(bg.every(g => g.back > 6 && g.back < 10 && g.stop === 'r' && g.front), 'back row faces its street, its yards stop at the back alley');
  // Across the alleys: the space between them is gardens from both rows, meeting in the middle (no concrete gap).
  const acA = m.gardens.filter(g => g.b === ti && g.across), acB = m.gardens.filter(g => g.b === br && g.across);
  console.log('across-alley gardens', acA.length, acA.map(g => g.back)[0], acB.length, acB.map(g => g.back)[0]);
  assert(acA.length === ter.homes && acB.length === 8 && acA.every(g => g.back > 6) && acB.every(g => g.back > 6), 'gardens across the alleys');
  const gys = g => g.poly.map(p => p[1]); const aMax = Math.max(...acA.flatMap(gys)), bMin = Math.min(...acB.flatMap(gys));
  assert(bMin - aMax > -1.2 && bMin - aMax < 1.5, `they meet in the middle (gap ${(bMin - aMax).toFixed(1)} m)`);
  assert(m.trees.filter(t => t.garden).length >= 4, 'trees in back gardens');
  assert.equal(m.fences.length, 0, 'no garden (wooden) fences since Dec 12');
  const com = m.buildings.find(b => b.type === 'commercial' && !b.uni);
  assert(com.open.length / 4 > 10 && com.open.some((v, k) => k % 4 === 3 && v === 1), 'commercial buildings have many windows and a door');
  assert(m.buildings.every(b => b.open.length / 4 >= 1 || b.cells === 0 || b.far), 'every building has at least a door');
  // Railway: electrified, lineside fences on both sides, broken at level crossings.
  assert(m.rails.some(r => r.electrified), 'electrified line');
  assert(m.railFences.length >= 4, 'railway fences');
  const crossing = m.roads.find(r => !r.bridge && Math.abs(r.line[0][0] - r.line[1][0]) < 1);   // a north-south street crossing the line
  assert(m.railFences.every(f => f.line.every(([x]) => Math.abs(x - crossing.line[0][0]) > 3)), 'no fence across a level crossing');
  assert.equal(roofColour({ building: 'house', 'roof:colour': '#112233' }, 'x', 80), ROOF.house, 'house roofs are all one brown (OSM colour tags ignored)');
  assert.equal(roofColour({ building: 'terrace' }, 'y', 300), ROOF.house); assert.equal(roofColour({ building: 'yes' }, 'z', 90), ROOF.house);
  assert(new Set(m.buildings.map(b => b.roof)).size <= 6, 'only a few roof colours');
  assert(m.buildings.some(b => b.zone === 'industrial'), 'buildings know their land use');
  const uni = m.areas.find(a => a.kind === 'university'); assert(uni, 'university area');
  const uniB = m.buildings.filter(b => pointInPoly(...centroidOf(b.poly), uni.poly));
  assert(uniB.length > 0 && uniB.every(b => { const n = parseInt(b.roof.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, bl = n & 255; return b.uni && Math.abs(r - g) < 4 && Math.abs(g - bl) < 6 && r > 120 && r < 160; }), 'university keeps plain grey buildings');
  assert(m.gardens.every(g => !m.buildings[g.b].uni), 'no gardens on campus');
  assert(!m.areas.some(a => a.sub === 'wetland'), 'wetlands left out');
  assert.equal(classifyArea({ landuse: 'residential' }), 'residential'); assert.equal(classifyArea({ landuse: 'meadow' }), 'meadow');
  const c = osmToGameMap(makeFixture({ boundary: true }), FIXTURE_BBOX);
  console.log('with river + M6:', c.boundary.map(b => b.name).join(', '), c.buildings.length, 'of', m.buildings.length, 'buildings kept');
  assert.equal(c.boundary.length, 2, 'river and M6 both trim the map');
  console.log('kept', c.buildings.length, 'of', m.buildings.length); assert(c.buildings.length > 20 && !c.buildings.some(b => b.name === 'Beyond the M6'), 'buildings beyond the M6 are dropped');
  const riverB = c.boundary.find(b => b.name === 'river'), m6B = c.boundary.find(b => b.name === 'm6');
  assert(!riverB.void && m6B.void, 'only the M6 side is blank');
  assert(c.buildings.every(b => pointInPoly(...centroidOf(b.poly), m6B.poly)), 'no buildings beyond the M6');
  const far = c.buildings.filter(b => !pointInPoly(...centroidOf(b.poly), riverB.strict));
  assert.equal(far.length, 0, 'no buildings across the river');
  assert(c.roads.some(r => r.far), 'roads across the river are kept');
  const m6roads = c.roads.filter(r => r.m6); const ys = m6roads.flatMap(r => r.line.map(p => p[1]));
  assert(m6roads.length === 2 && Math.min(...ys) <= c.bounds.minY && Math.max(...ys) >= c.bounds.maxY, 'the M6 is kept from the top of the map to the bottom');
  assert(m6roads.every(r => r.width > 14), 'motorway carriageway: 3 lanes + hard shoulder');
  const ct = buildTerrain(c); const [vx, vy] = [c.bounds.maxX - 5, c.bounds.minY + 5];
  assert.equal(ct.type[ct.at(vx, vy)], 7, 'beyond the M6 is void');
  assert(findPath(ct, ...c.bounds.minX && [c.bounds.minX + 5, c.bounds.maxY - 5], vx, vy) === null, 'cannot walk into the void');
  assert.notEqual(ct.type[ct.at(c.bounds.minX + 5, c.bounds.minY + 5)], 7, 'the far bank is not void');
  // the far bank is found even where the Lune way has a gap and bends (as at Skerton): no buildings across it
  const g = osmToGameMap(makeFixture({ boundary: true, riverGap: true }), FIXTURE_BBOX);
  console.log('river with a gap: kept', g.buildings.length, 'buildings; across the bend kept:', g.buildings.some(b => b.name === 'Across the bend'), '; near bank kept:', g.buildings.some(b => b.name === 'Near bank'), '; far grid', !!g.farGrid);
  assert(!g.buildings.some(b => b.name === 'Across the bend'), 'a house across the river beyond the gap is dropped');
  assert(g.buildings.some(b => b.name === 'Near bank'), 'a house on the near bank is kept');
  assert(g.farGrid && g.farGrid.runs.reduce((a, b) => a + b, 0) === g.farGrid.w * g.farGrid.h, 'far grid covers the map');
  const m6r = m6roads[0]; assert.equal(ct.type[ct.at(m6r.line[0][0], c.bounds.minY + 3)], 1, 'M6 is road all the way');
  // Since Dec 15: the A683 is no longer an edge either: north of it is generated in full detail (Morecambe, Slyne, Halton)
  const n = osmToGameMap(makeFixture({ boundary: true, a683: true }), FIXTURE_BBOX);
  console.log('with the A683:', n.boundary.length, 'boundaries,', n.buildings.length, 'buildings;', n.roads.filter(r => r.far).length, 'plain roads');
  assert.equal(n.boundary.length, 0, 'no edge boundary: the whole rectangle is generated');
  assert(n.chains && n.chains.a683 && n.chains.a683.length > 2, 'the A683 line is still found');
  assert(n.buildings.some(b => b.name === 'Beyond the M6'), 'buildings beyond the M6 are generated');
  assert(n.buildings.some(b => b.name === 'Between river and A683'), 'across the river, south of the A683: generated');
  assert(n.buildings.some(b => b.name === 'North of the A683' && !b.far), 'north of the A683: buildings in full detail');
  assert(!n.roads.some(r => r.far) && !n.buildings.some(b => b.far), 'nothing is plain any more');
  assert(n.bankGrid && !n.farGrid, 'the Lune north bank grid is kept; no far (plain) grid');
  const nt = buildTerrain(n); assert.notEqual(nt.type[nt.at(n.bounds.maxX - 5, n.bounds.minY + 40)], 7, 'nothing is void any more');
}

// --- bridges: you cannot drop off a bridge onto the railway below, and fences slow you down ---
{
  const br = map.roads.find(r => r.name === 'Test Bridge'), rail = map.rails.find(r => !r.bridge);
  const ry = rail.line[0][1], bx = br.line[0][0];
  const tt = terrain;
  assert(tt.deckCells.length > 0 && tt.ramp.some(v => v), 'bridge deck with ramps at the ends');
  assert.equal(tt.type[tt.at(bx, ry)], 8, 'the track under the bridge is railway');
  // from the middle of the bridge (on the deck) to the track 6 m further along it
  const p = findPath(tt, bx, ry, bx + 6, ry, [], { startLayer: 1 });
  let len = 0, prev = [bx, ry]; for (const q of p) { len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  console.log('bridge to track below: path %d m (straight line 6 m), layers %s', len.toFixed(0), [...new Set(p.map(q => q[2]))].join('/'));
  assert(len > 30, 'must walk off the end of the bridge and round, not drop down');
  assert.equal(p[p.length - 1][2], 0, 'ends on the ground');
  const up = findPath(tt, bx + 6, ry, bx, ry, []);
  assert.equal(up[up.length - 1][2], 1, 'clicking on a bridge means on the bridge');
  // the ground under the bridge is still walkable along the track
  const under = findPath(tt, bx - 20, ry, bx + 20, ry, [], { goalLayer: 0 });
  assert(under && under.every(q => !q[2]), 'walk under the bridge along the line');
  assert(tt.type.some(v => v === T.RAILFENCE), 'lineside fence cells in the terrain');
  // Lineside fences (Dec 15, Yusuf): soldiers can't get over them; across the line only at a level crossing.
  {
    const f = map.railFences.find(q => q.line.length >= 2), fx = (f.line[0][0] + f.line[f.line.length - 1][0]) / 2;   // half way along a fence run
    const across = findPath(tt, fx, ry - 14, fx, ry + 14, []);
    let al = 0, ap = [fx, ry - 14], onFence = 0;
    if (across) for (const q of across) { const n = Math.ceil(Math.hypot(q[0] - ap[0], q[1] - ap[1]) / 0.25);
      for (let k = 1; k <= n; k++) { const i = tt.at(ap[0] + (q[0] - ap[0]) * k / n, ap[1] + (q[1] - ap[1]) * k / n); if (i >= 0 && tt.type[i] === T.RAILFENCE && !(tt.deckId[i] >= 0 && q[2])) onFence++; }
      al += Math.hypot(q[0] - ap[0], q[1] - ap[1]); ap = q; }
    console.log('across the railway at a fence: path %s m (straight line 28 m), %d samples on the fence', across ? al.toFixed(0) : 'none', onFence);
    assert(!across || (al > 50 && onFence === 0), 'soldiers go round to a crossing (or a bridge), never over the lineside fence');
    const onto = findPath(tt, fx, ry - 14, fx, ry, [], { goalLayer: 0 });
    let ol = 0; ap = [fx, ry - 14]; if (onto) for (const q of onto) { ol += Math.hypot(q[0] - ap[0], q[1] - ap[1]); ap = q; }
    assert(!onto || ol > 40, 'onto the track only through a gap, not over the fence');
    const tank = findPath(tt, fx, ry - 14, fx, ry + 14, [], { vehicle: true });
    assert(tank, 'a vehicle can still flatten the fence and cross');
  }
  // Stuck-on-bridge bug (Dec 14): a soldier up on the bridge who has drifted just off its deck (cutting a corner)
  // must carry on along the deck from the nearest deck cell, not be left with no way on or off.
  let ox = bx; while (tt.deckId[tt.at(ox, ry)] >= 0) ox += 1;
  assert.equal(groundLayer(tt, ox, ry, 1), 1, 'just off the deck mid-bridge: still up on the bridge');
  const drift = findPath(tt, ox, ry, bx, ry + 60, [], { startLayer: 1 });
  assert(drift && drift[0][2] === 1, 'drifted off the deck: carries on along the bridge');
  let fl = 0, fp = [ox, ry]; for (const q of drift) { fl += Math.hypot(q[0] - fp[0], q[1] - fp[1]); fp = q; }
  assert(fl > 30, 'and still walks off the end, not down onto the track');
  // the end of the bridge: on walkable ground beside a ramp means stepped off
  const rc = tt.ramp.findIndex((v, i) => v && tt.deckId[i] >= 0); let off = null;
  for (let dy = -1; dy <= 1 && !off; dy++) for (let dx = -1; dx <= 1 && !off; dx++) { const j = rc + dy * tt.w + dx; if (tt.deckId[j] < 0 && tt.type[j] !== 5 && tt.type[j] !== 2 && tt.type[j] !== 7) off = tt.cellCentre(j % tt.w, (j / tt.w) | 0); }
  if (off) assert.equal(groundLayer(tt, off[0], off[1], 1), 0, 'stepped off the end of the bridge: on the ground');
  // every point of a path along a deck is a deck cell, so a walker never cuts across off the bridge
  assert(drift.filter(q => q[2] === 1).every(q => tt.deckId[tt.at(q[0], q[1])] >= 0), 'deck path points all on the deck');
  console.log('bridge drift: back on the deck, %d m to get off', fl.toFixed(0));
}

// --- roads: paths go straight down the middle of a road, not weaving from side to side (Yusuf, Dec 15) ---
{
  const len = l => l.reduce((a, p, i) => i ? a + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0);
  const road = map.roads.filter(r => !r.bridge && !r.area && !r.foot && r.width >= 4).sort((a, b) => len(b.line) - len(a.line))[0];
  const a = road.line[0], b = road.line[road.line.length - 1];
  for (const vehicle of [true, false]) {
    const p = findPath(terrain, a[0], a[1], b[0], b[1], [], { vehicle }), raw = findPath(terrain, a[0], a[1], b[0], b[1], [], { vehicle, raw: true });
    assert(p && raw, 'a path along the road');
    const off = p.slice(0, -1).map(q => { const c = roadCentre(terrain, q[0], q[1], 0, vehicle); return c ? Math.hypot(q[0] - c[0], q[1] - c[1]) : 99; });
    console.log('along a %d m road (%s): %d turns (grid path %d), furthest off the centre line %s m', len(road.line).toFixed(0), vehicle ? 'vehicle' : 'on foot', p.length, raw.length, Math.max(0, ...off).toFixed(1));
    assert(off.every(d => d < 0.5), 'every turn on the road centre line');
    assert(p.length <= road.line.length + 1, 'turns only where the road does');
  }
  const traffic = createGame(map, terrain, { army: { tank: 1, truck: 1 } });
  const vehicles = traffic.units.filter(u => u.team === 'blue' && ['truck','tank'].includes(u.kind));
  const point = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const ends = [point(.4), point(.6)];
  for (let i = 0; i < 2; i++) {
    const v = vehicles[i], [x,y] = ends[1 - i];
    [v.x, v.y] = ends[i]; v.facing = Math.atan2(y - v.y, x - v.x);
    applyCommand(traffic, ctx, {team: 'blue', type: 'squadMove', groups: [String(v.squad)], x, y});
    assert(v.order);
  }
  let closest = Infinity;
  for (let i = 0; i < 1200 && vehicles.some(v => v.order); i++) {
    step(traffic, ctx);
    closest = Math.min(closest, Math.hypot(vehicles[0].x - vehicles[1].x, vehicles[0].y - vehicles[1].y));
  }
  console.log('Truck and tank passing clearance', closest);
  assert(closest > 3 && vehicles.every((v,i) => !v.order && Math.hypot(v.x - ends[1-i][0], v.y - ends[1-i][1]) < 4));

}

// --- doors: soldiers go in and out of buildings through doors ---
{
  const tt = terrain; let checked = 0;
  for (const [bi, b] of map.buildings.entries()) {
    if (!tt.hasDoor[bi] || b.cells < 6 || checked >= 5) continue;
    const [cx, cy] = centroidOf(b.poly);
    const cells = findPath(tt, u0.x, u0.y, cx, cy, [bi], { cells: true }); if (!cells) continue;
    const first = cells.find(([c]) => tt.building[c] === bi && tt.type[c] === 2);
    assert(first && tt.door[first[0]], `enters building ${b.id} through a door`); checked++;
  }
  assert(checked >= 3, 'door checks ran'); console.log('doors checked on', checked, 'buildings');
}
// --- squads: fire teams, formations, moving in formation, buildings ---
{
  const { formationSlots, FORMATIONS, planFormation, groupOf } = await import('../public/src/sim/game.js');
  assert.deepEqual(Object.keys(FORMATIONS), ['line', 'column', 'double', 'arrow']);
  for (const f of Object.keys(FORMATIONS)) {
    const sl = formationSlots(f, 6, 100, 100, 0);
    assert.equal(sl.length, 6);
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) assert(Math.hypot(sl[i][0] - sl[j][0], sl[i][1] - sl[j][1]) > 1.5, `${f}: slots apart`);
  }
  const ln = formationSlots('line', 5, 0, 0, 0, 4); assert(ln.every(p => Math.abs(p[0]) < 1e-6), 'line lies across the facing');
  assert(Math.abs(Math.max(...ln.map(p => p[1])) - Math.min(...ln.map(p => p[1])) - 16) < 1e-6, 'spacing stretches the line');
  const col = formationSlots('column', 4, 0, 0, 0); assert(col.every(p => Math.abs(p[1]) < 1e-6), 'column lies along the facing');
  const arr = formationSlots('arrow', 5, 0, 0, 0); assert(arr[0][0] > Math.max(...arr.slice(1).map(p => p[0])), 'arrowhead leader at the point');

  const fresh = () => { const st = createGame(map, terrain, { seed: 11 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; } return st; };
  const st = fresh();
  const sq = st.squads.find(q => q.id === 1); assert(sq && sq.unitIds.length === 9 && sq.team === 'blue');
  assert.equal(groupOf(st, '1A').unitIds.length, 5, 'Alpha: squad leader + 4'); assert.equal(groupOf(st, '1B').unitIds.length, 4, 'Bravo: 4');
  assert(!groupOf(st, '1A').unitIds.some(id => groupOf(st, '1B').unitIds.includes(id)), 'Alpha and Bravo are different men');
  const roles = k => groupOf(st, k).unitIds.map(id => st.units.find(u => u.id === id).role);
  console.log('Alpha:', roles('1A').join(', '), '| Bravo:', roles('1B').join(', '));
  assert.deepEqual(roles('1A'), ['Squad Leader', 'Team Leader', 'Automatic Rifleman', 'Grenadier', 'Rifleman (marksman)']);
  assert.deepEqual(roles('1B'), ['Team Leader', 'Automatic Rifleman', 'Rifleman', 'Rifleman']);
  assert.equal(st.units.filter(u=>u.squad===1 && u.role==='Rifleman' && u.weapon==='carbine').length,2);
  { const g = st.units.filter(u => u.squad === 1 && u.role === 'Grenadier'); assert.equal(g.length, 1, 'one grenadier per rifle squad'); assert.equal(g[0].glHe, 1); assert.equal(g[0].glSmoke, 4); }
  assert(st.units.filter(u => u.squad === 1 && u.role === 'Automatic Rifleman').every(u => u.weapon === 'm249'), 'automatic riflemen carry the M249');
  const c = st.units.filter(u => u.squad === 1);
  const centre = us => [us.reduce((a, u) => a + u.x, 0) / us.length, us.reduce((a, u) => a + u.y, 0) / us.length];
  const openAll = pts => pts.every(p => { const k = terrain.at(p[0], p[1]); return k >= 0 && terrain.type[k] === 0; });
  const findOpen = (cx, cy, dist, f, n, fac, S) => { for (let a = 0; a < 6.3; a += 0.2) { const x = cx + Math.cos(a) * dist, y = cy + Math.sin(a) * dist; if (openAll(formationSlots(f, n, x, y, fac, S)) && openAll([[x, y]])) return [x, y]; } return null; };
  const [cx, cy] = centre(c);
  // a long move in line: they travel in formation behind the leader, then take their slots facing the drag direction
  const T1 = findOpen(cx, cy, 110, 'line', 9, Math.PI / 2, 4); assert(T1, 'open target for the squad');
  applyCommand(st, ctx, { team: 'red', type: 'squadMove', groups: ['1'], x: T1[0], y: T1[1], facing: 0 });
  assert(c.every(u => !u.order), 'other team cannot order the squad');
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1'], x: T1[0], y: T1[1], facing: Math.PI / 2, formation: 'line', spacing: 4 });
  assert.equal(sq.formation, 'line'); assert.equal(sq.spacing, 4);
  assert(c.every(u => u.order), 'every member has an order'); assert(c.filter(u => u.order.follow != null).length === 8, 'eight follow the leader');
  let spreadMid = 0, samples = 0, maxFromLeader = 0; const modes = {};
  const L = st.units.find(u => u.id === sq.unitIds[0]);
  for (let i = 0; i < 20 * 200 && c.some(u => u.order); i++) {
    step(st, ctx);
    if (i % 20 === 0 && L.order && L.order.lead && L.order.lane) modes[L.order.lane.mode] = (modes[L.order.lane.mode] || 0) + 1;
    if (i % 20 === 0 && i > 20 * 15 && L.order && L.order.lead && L.order.lane && L.order.lane.mode === 'open') { samples++; const lat = c.map(u => (u.x - L.x) * -Math.sin(L.facing) + (u.y - L.y) * Math.cos(L.facing)); spreadMid += Math.max(...lat) - Math.min(...lat); maxFromLeader = Math.max(maxFromLeader, ...c.filter(u => u.order && u.order.follow != null).map(u => Math.hypot(u.x - L.x, u.y - L.y) - Math.hypot(...u.order.off))); }
  }
  const slots = formationSlots('line', 9, T1[0], T1[1], Math.PI / 2, 4);
  const worst = Math.max(...c.map(u => Math.min(...slots.map(p => Math.hypot(p[0] - u.x, p[1] - u.y)))));
  console.log('line move 110 m: arrived t=%ss, side-to-side spread while travelling %s m (line is 32 m), worst lag behind his place %s m, worst slot error %s m',
    st.time.toFixed(1), (spreadMid / Math.max(1, samples)).toFixed(1), maxFromLeader.toFixed(1), worst.toFixed(2));
  console.log('  travel formations along the way (samples):', JSON.stringify(modes));
  assert(samples < 5 || spreadMid / samples > 8, 'in the open it travels spread out in line, not in a blob or file');
  assert(modes.file > 0, 'between fenced gardens there is no room for a 32 m line: single file');
  assert(maxFromLeader < 20, 'stays together while travelling');
  assert(c.every(u => !u.order), 'squad arrives'); assert(worst < 1.5, 'each soldier on a formation slot');
  assert(c.every(u => Math.abs(u.facing - Math.PI / 2) < 1e-6), 'faces the dragged direction');
  // fire teams move independently
  const A = c.filter(u => u.fireteam === 'A'), B = c.filter(u => u.fireteam === 'B');
  const TA = findOpen(T1[0], T1[1], 40, 'arrow', 5, 0, 3), TB = findOpen(T1[0], T1[1], 40, 'column', 4, Math.PI, 3);
  assert(TA && TB);
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1A'], x: TA[0], y: TA[1], facing: 0, formation: 'arrow' });
  assert(A.every(u => u.order) && B.every(u => !u.order), 'ordering Alpha leaves Bravo alone');
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1B'], x: TB[0], y: TB[1], facing: Math.PI, formation: 'column' });
  for (let i = 0; i < 20 * 120 && c.some(u => u.order); i++) step(st, ctx);
  const ca = centre(A), cb = centre(B);
  console.log('fire teams: Alpha %s m from its point, Bravo %s m from its point', Math.hypot(ca[0] - TA[0], ca[1] - TA[1]).toFixed(2), Math.hypot(cb[0] - TB[0], cb[1] - TB[1]).toFixed(2));
  assert(Math.hypot(ca[0] - TA[0], ca[1] - TA[1]) < 1.5 && Math.hypot(cb[0] - TB[0], cb[1] - TB[1]) < 1.5, 'each team at its own place');
  assert(B.every(u => Math.abs(u.facing - Math.PI) < 1e-6) && A.every(u => Math.abs(u.facing) < 1e-6), 'each team faces its own way');
  // re-form in place
  applyCommand(st, ctx, { team: 'blue', type: 'formation', groups: ['1B'], formation: 'line' });
  for (let i = 0; i < 20 * 60 && c.some(u => u.order); i++) step(st, ctx);
  assert.equal(groupOf(st, '1B').formation, 'line');
  JSON.parse(JSON.stringify(st));

  // a formation laid over houses: the men go inside, spread along the houses the line covers
  const doors = new Set(); for (let i = 0; i < terrain.door.length; i++) if (terrain.door[i]) doors.add(terrain.building[i]);
  let pair = null;
  for (const i of doors) for (const j of doors) { if (j <= i || pair) continue; const a = centroid(map.buildings[i].poly), b = centroid(map.buildings[j].poly), d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d > 4.5 && d < 18 && Math.hypot(a[0] - cx, a[1] - cy) < 600) pair = [i, j, a, b, d]; }
  assert(pair, 'two neighbouring houses with doors');
  const [bi, bj, pa, pb, dd] = pair, mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2, ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) - Math.PI / 2;
  const plan = planFormation(terrain, 'line', 9, mx, my, ang, dd / 8);
  console.log('line over houses %d and %d (%s m apart): covers buildings %s, targets in buildings %d/9', bi, bj, dd.toFixed(1), plan.buildings.join(','), plan.building.filter(b => b != null).length);
  assert(plan.buildings.includes(bi) && plan.buildings.includes(bj), 'both houses under the line are used');
  assert(plan.building.every(b => b != null), 'nobody is left outside');
  const st2 = fresh(); const c2 = st2.units.filter(u => u.squad === 1);
  { const P = findOpen(mx, my, 45, 'arrow', 9, 0, 3); assert(P, 'open start near the houses'); formationSlots('arrow', 9, P[0], P[1], 0, 3).forEach((p, k) => { c2[k].x = p[0]; c2[k].y = p[1]; c2[k].building = null; }); }
  applyCommand(st2, ctx, { team: 'blue', type: 'squadMove', groups: ['1'], x: mx, y: my, facing: ang, formation: 'line', spacing: dd / 8 });
  for (let i = 0; i < 20 * 300 && c2.some(u => u.order); i++) step(st2, ctx);
  const inside = c2.map(u => u.building);
  console.log('after the move, buildings:', inside.join(','));
  assert(inside.every(b => b === bi || b === bj) && inside.includes(bi) && inside.includes(bj), 'all nine inside, in both houses');
  // a line laid along the inside of a wall of windows: the men stand at the windows
  { let done = false;
    for (let b = 0; b < map.buildings.length && !done; b++) { const op = map.buildings[b].open; if (!op) continue;
      const by = new Map(); for (let k = 0; k < op.length; k += 4) if (op[k + 3] === 0) { const a = Math.round(op[k + 2] * 100); (by.get(a) || by.set(a, []).get(a)).push([op[k], op[k + 1], op[k + 2]]); }
      const wall = [...by.values()].sort((p, q) => q.length - p.length)[0]; if (!wall || wall.length < 3) continue;
      const ang = wall[0][2], mx = wall.reduce((s, w) => s + w[0], 0) / wall.length - Math.cos(ang) * 1.5, my = wall.reduce((s, w) => s + w[1], 0) / wall.length - Math.sin(ang) * 1.5;
      const ext = Math.max(...wall.map(w => Math.abs((w[0] - mx) * -Math.sin(ang) + (w[1] - my) * Math.cos(ang))));
      const n = Math.min(4, wall.length), wp = planFormation(terrain, 'line', n, mx, my, ang, Math.max(1.5, 2 * ext / (n - 1)), map);
      const atWin = wp.targets.filter(t => t && wall.some(w => Math.hypot(w[0] - t[0], w[1] - t[1]) < 1.3)).length;
      console.log('line along the windows of building %d: %d of %d men at a window', b, atWin, n);
      assert(atWin >= n - 1, 'a line along a wall of windows lines the windows'); done = true; }
    assert(done, 'found a house with a wall of windows'); }
  const one = planFormation(terrain, 'arrow', 3, ...centroid(map.buildings[bi].poly), 0, 1.5);
  assert(one.building.every(b => b === bi), 'a small formation on one house all goes into that house');
}

// --- facing, flanks, hearing, sneaking, watching and suppressing ---
{
  const { notices, suppressedZone, inFront, MOVE_MODES } = await import('../public/src/sim/game.js');
  const fctx = { map: hm, terrain: nodemT };
  const mk = (id, team, x, y, facing, weapon = 'carbine') => ({ id, team, name: team + id, role: 'Rifleman', x, y, layer: 0, building: null, floor: 0, hp: 100, alive: true, weapon, ammo: 210,
    sup: 0, morale: 95, broken: false, facing, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 0.5, targetId: null });
  const duel = redFacing => { const st = { version: 2, time: 0, tick: 0, paused: false, rng: 5, nextId: 3, units: [mk(1, 'blue', -60, 0, 0), mk(2, 'red', 0, 0, redFacing)], squads: [], effects: [], log: [], winner: null };
    let firstRed = null; for (let i = 0; i < 20 * 20 && st.units[0].alive && st.units[1].alive; i++) { step(st, fctx); if (firstRed == null && st.units[1].lastShot > 0) firstRed = st.time; }
    return { redHp: st.units[1].hp, blueHp: st.units[0].hp, firstRed, t: st.time }; };
  const faceOn = duel(Math.PI), fromBehind = duel(0);
  console.log('duel: red facing blue -> red hp %d, red first shot %ss; red caught from behind -> red hp %d, red first shot %ss',
    faceOn.redHp, faceOn.firstRed?.toFixed(1), fromBehind.redHp, fromBehind.firstRed?.toFixed(1));
  assert(fromBehind.firstRed == null || (faceOn.firstRed != null && fromBehind.firstRed > faceOn.firstRed + 1), 'caught from behind he needs time to turn before firing back');
  assert(fromBehind.redHp <= faceOn.redHp, 'caught from behind he takes more damage');
  // hearing: a soldier facing away hears a hurrying enemy far off, a sneaking one only close
  const st = { time: 10, units: [] }, guard = mk(1, 'red', 0, 0, 0);
  const walker = (x, mode) => ({ ...mk(2, 'blue', x, 0, 0), path: [[x + 5, 0]], order: { kind: 'move', mode } });
  assert(!inFront(guard, -50, 0) && inFront(guard, 50, 0), 'the view zone is in front');
  assert(notices(st, guard, walker(-60, 'hurry'), 60), 'a hurrying enemy is heard 60 m behind');
  assert(!notices(st, guard, walker(-20, 'sneak'), 20), 'a sneaking enemy 20 m behind is not heard');
  assert(notices(st, guard, walker(-10, 'sneak'), 10), '...but is noticed close up');
  assert(MOVE_MODES.sneak.speed < 1 && MOVE_MODES.hurry.speed > 1, 'sneak is slower, hurry faster');
  // watching an area (ambush): hold fire for an enemy outside it, open up when he walks in
  { const s2 = { version: 2, time: 0, tick: 0, paused: false, rng: 9, nextId: 3, units: [mk(1, 'blue', -80, 0, 0), mk(2, 'red', 0, 0, Math.PI / 2)], squads: [], effects: [], log: [], winner: null };
    s2.units[0].focus = { x: 0, y: 60, r: 12, mode: 'watch' };
    for (let i = 0; i < 20 * 5; i++) step(s2, fctx);
    const held = s2.units[0].lastShot < 0;
    s2.units[1].y = 60; s2.units[1].x = 0;
    for (let i = 0; i < 20 * 5; i++) step(s2, fctx);
    console.log('ambush: held fire while the enemy was outside the area: %s; fired once he entered: %s', held, s2.units[0].lastShot > 5);
    assert(held && s2.units[0].lastShot > 5, 'watching: holds fire, then fires into the area'); }
  // suppressive fire into an area: spends ammunition, keeps a reserve, and makes enemies in the area less accurate
  { const s3 = { version: 2, time: 0, tick: 0, paused: false, rng: 4, nextId: 3, units: [mk(1, 'blue', -80, 0, 0, 'm249'), mk(2, 'red', 900, 900, 0)], squads: [], effects: [], log: [], winner: null };
    s3.units[0].ammo = 600; s3.units[0].focus = { x: 0, y: 0, r: 10, mode: 'suppress' };
    for (let i = 0; i < 20 * 10; i++) step(s3, fctx);
    const used = 600 - s3.units[0].ammo; const r = s3.units[1]; r.x = 2; r.y = 0; r.facing = 0;
    console.log('suppressive fire: %d rounds in 10 s; enemy in the area counts as suppressed: %s', used, suppressedZone(s3, r));
    assert(used > 20 && s3.units[0].supActive && suppressedZone(s3, r), 'suppressive fire');
    for (let i = 0; i < 20 * 300; i++) step(s3, fctx);
    assert(s3.units[0].ammo >= 600 * 0.25 - 4, 'keeps a quarter of his ammunition'); }
}
// --- the tank: roads fast, grass slow, never woods / water / buildings; turret must swing round; focus areas ---
{
  const { TANK, groupOf, nearestVehicleSpot } = await import('../public/src/sim/game.js');
  const { vehSpeedAt, VEH_SPEED } = await import('../public/src/sim/terrain.js');
  const st = createGame(map, terrain, { seed: 3 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; }
  const tk = st.units.find(u => u.kind === 'tank'); assert(tk && groupOf(st, '2') && groupOf(st, '2').kind === 'tank', 'Tank 1 is group 2');
  assert(terrain.carRoad[terrain.at(tk.x, tk.y)], 'the tank starts on a road');
  const drive = (x, y, limit = 240) => { applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['2'], x, y }); const t0 = st.time, x0 = tk.x, y0 = tk.y, path = tk.path.slice(); let bad = 0;
    for (let i = 0; i < 20 * limit && tk.order; i++) { step(st, ctx); const c = terrain.at(tk.x, tk.y); if (!tk.layer && [T.BUILDING, T.WATER, T.WOOD, T.VOID].includes(terrain.type[c])) bad++; }
    let L = 0, px = x0, py = y0; for (const [qx, qy] of path) { L += Math.hypot(qx - px, qy - py); px = qx; py = qy; }
    return { t: st.time - t0, L, v: L / Math.max(0.1, st.time - t0), bad, done: !tk.order, d: Math.hypot(tk.x - x, tk.y - y) }; };
  // a long straight stretch of car road from the tank, then a stretch of open grass
  let road = null; for (const r of map.roads) { if (r.foot || r.bridge || r.area) continue; const a = r.line[0], b = r.line[r.line.length - 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 250 && (!road || L > road.L)) road = { a, b, L }; }
  assert(road, 'a long road');
  const start = nearestVehicleSpot(terrain, ...road.a, 30, true); tk.x = start[0]; tk.y = start[1]; tk.facing = Math.atan2(road.b[1] - road.a[1], road.b[0] - road.a[0]); tk.turret = tk.facing;
  const end = nearestVehicleSpot(terrain, road.a[0] + (road.b[0] - road.a[0]) * 0.9, road.a[1] + (road.b[1] - road.a[1]) * 0.9, 30, true);
  const onRoad = drive(...end);
  let grass = null; for (let k = 0; k < terrain.w * terrain.h && !grass; k += 3) { const cx = k % terrain.w, cy = (k / terrain.w) | 0; if (cx < 2 || cy < 2 || cx > terrain.w - 40) continue; let ok = true;
    for (let d = 0; d <= 16 && ok; d++) for (let e = 0; e <= 0 && ok; e++) if (terrain.type[(cy + e) * terrain.w + cx + d] !== T.OPEN) ok = false; if (ok) grass = [terrain.cellCentre(cx, cy), terrain.cellCentre(cx + 16, cy)]; }
  assert(grass, 'a 64 m stretch of open grass');
  tk.x = grass[0][0]; tk.y = grass[0][1]; tk.facing = 0; tk.order = null; tk.path = []; tk.speed = 0;
  const onGrass = drive(...grass[1]);
  console.log('tank on the road: %s m in %ss (%s m/s); across grass: %s m in %ss (%s m/s)', onRoad.L.toFixed(0), onRoad.t.toFixed(1), onRoad.v.toFixed(1), onGrass.L.toFixed(0), onGrass.t.toFixed(1), onGrass.v.toFixed(1));
  assert(onRoad.done && onGrass.done && onRoad.v > 7 && onGrass.v < 4.2 && onRoad.v > 2 * onGrass.v, 'fast on roads, slow on grass');
  // woods, water and buildings: it never drives into them; an order into a wood stops at its edge
  const wood = map.woods[0], wc = centroid(wood.poly);
  assert.equal(findPath(terrain, tk.x, tk.y, wc[0], wc[1], [], { vehicle: true }), null, 'no path into a wood');
  const toWood = drive(...wc); const wcell = terrain.at(tk.x, tk.y);
  assert(toWood.bad === 0 && terrain.type[wcell] !== T.WOOD, 'an order into the wood stops outside it');
  const hb = map.buildings.findIndex(b => b.cells > 10), hc = centroid(map.buildings[hb].poly); const toHouse = drive(...hc);
  assert(toHouse.bad === 0 && buildingAt(terrain, tk.x, tk.y) == null, 'never into a building');
  const across = drive(tk.x, terrain.minY + 6);   // the river runs along the top of the test map
  assert(across.bad === 0, 'never into the river');
  // bridges: the road bridge carries it, the railway viaduct does not
  let roadDeck = 0, railDeck = 0; for (let d = 0; d < terrain.deckCells.length; d++) terrain.deckVeh[d] ? roadDeck++ : railDeck++;
  assert(roadDeck > 0 && railDeck > 0, 'road bridge decks are for vehicles, the railway viaduct is not');
  console.log('tank: woods / buildings / river avoided; bridge decks for vehicles %d, not %d', roadDeck, railDeck);

  // turret: an enemy in front gets fired on at once; one behind needs the crew to hand him over and the turret to swing
  const fctx = { map: hm, terrain: nodemT };
  const mkT = (facing) => ({ id: 1, team: 'blue', kind: 'tank', name: 'Tank 1', x: 0, y: 0, layer: 0, building: null, floor: 0, hp: 100, alive: true, weapon: 'coax', ammo: 6000, shells: 40, mainCd: 0, turret: facing, speed: 0,
    sup: 0, morale: 100, broken: false, facing, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 0, targetId: null, grenades: 0 });
  const mkS = (id, team, x, y, facing) => ({ id, team, name: team + id, role: 'Rifleman', x, y, layer: 0, building: null, floor: 0, hp: 100, alive: true, weapon: 'carbine', ammo: 210,
    sup: 0, morale: 95, broken: false, facing, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 0.5, targetId: null });
  const tankDuel = ex => { const s2 = { version: 2, time: 0, tick: 0, paused: false, rng: 9, nextId: 9, units: [mkT(0), mkS(2, 'red', ex, 0, ex > 0 ? Math.PI : 0), mkS(3, 'blue', ex / 2, 25, 0)], squads: [], effects: [], log: [], winner: null };
    s2.units[2].hp = 1e9;   // a friendly the enemy shoots at (so the tank hears him); he can't die in this test
    let first = null; for (let i = 0; i < 20 * 30 && s2.units[1].alive && first == null; i++) { step(s2, fctx); if (s2.units[0].lastShot > 0) first = s2.time; }
    return { first, tankHp: s2.units[0].hp }; };
  const front = tankDuel(150), behind = tankDuel(-150);
  console.log('tank: enemy in front fired on after %ss; enemy behind after %ss (hand-over %ss + turret 180 degrees in %ss)', front.first?.toFixed(1), behind.first?.toFixed(1), TANK.react, (Math.PI / TANK.turretTurn).toFixed(1));
  assert(front.first != null && front.first < 1.5, 'fires straight away at an enemy in its sights');
  assert(behind.first != null && behind.first > front.first + TANK.react + 4, 'from behind: hand-over plus the turret swinging round');
  assert(front.tankHp === 100 && behind.tankHp === 100, 'rifle fire does not hurt the tank');
  // suppress an area: coax into it, and the odd main gun round; anyone inside is suppressed
  const s3 = { version: 2, time: 0, tick: 0, paused: false, rng: 4, nextId: 9, units: [mkT(Math.PI / 2), mkS(2, 'red', 200, 0, Math.PI)], squads: [], effects: [], log: [], winner: null };
  s3.units[0].focus = { x: 200, y: 0, r: 12, mode: 'suppress' }; s3.units[1].hp = 1e9;
  // Use a continuous stream of targets. A single accurate shot now
  // takes a rifleman out even when the test gives him extra HP.
  s3.units.push(mkS(4,'red',10000,10000,0));
  const a0 = s3.units[0].ammo; let peak = 0, mains = 0; for (let i = 0; i < 20 * 20; i++) { if(!s3.units[1].alive) s3.units[1]=mkS(2,'red',200,0,Math.PI);
    const sh = s3.units[0].shells; step(s3, fctx); if (s3.units[0].shells < sh) mains++; peak = Math.max(peak, s3.units[1].sup); }
  console.log('tank suppressing: %d coax rounds, %d main gun rounds in 20 s, enemy suppression peak %d', a0 - s3.units[0].ammo, mains, Math.round(peak));
  assert(a0 - s3.units[0].ammo > 100 && mains >= 1 && peak > 65, 'tank suppressive fire');
  // watch an area: holds fire at an enemy outside it
  const s4 = { version: 2, time: 0, tick: 0, paused: false, rng: 4, nextId: 9, units: [mkT(0), mkS(2, 'red', 150, 60, Math.PI)], squads: [], effects: [], log: [], winner: null };
  s4.units[0].focus = { x: 150, y: -60, r: 15, mode: 'watch' }; for (let i = 0; i < 20 * 5; i++) step(s4, fctx);
  const held = s4.units[0].lastShot < 0; s4.units[1].y = -60; for (let i = 0; i < 20 * 5; i++) step(s4, fctx);
  console.log('tank watching: held fire outside the area %s, fired once he entered %s', held, s4.units[0].lastShot > 0);
  assert(held && s4.units[0].lastShot > 0, 'tank ambush');
  JSON.parse(JSON.stringify(st));
}
// --- routes through the player's own points; an impossible route moves nobody ---
{
  const { groupOf, routePath } = await import('../public/src/sim/game.js');
  const st = createGame(map, terrain, { seed: 5 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; }
  const g = groupOf(st, '1A'), L = st.units.find(u => u.id === g.unitIds[0]);
  const free = (x, y) => { const i = terrain.at(x, y); return i >= 0 && [T.OPEN, T.ROAD].includes(terrain.type[i]); };
  let wp = null, dest = null; for (let r = 40; r < 200 && !(wp && dest); r += 4) { if (!wp && free(L.x, L.y - r)) wp = [L.x, L.y - r]; if (wp && !dest && free(L.x + r, L.y)) dest = [L.x + r, L.y]; }
  assert(wp && dest, 'open spots for a route');
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1A'], x: dest[0], y: dest[1], facing: 0, via: [wp] });
  assert(L.path.some(p => p[0] === wp[0] && p[1] === wp[1]), 'the leader\'s path goes through the route point');
  let near = Infinity; for (let i = 0; i < 20 * 120 && st.units.some(u => g.unitIds.includes(u.id) && u.order); i++) { step(st, ctx); near = Math.min(near, Math.hypot(L.x - wp[0], L.y - wp[1])); }
  console.log('route via a point: leader passed within %s m of it, ended %s m from the marker', near.toFixed(1), Math.hypot(L.x - dest[0], L.y - dest[1]).toFixed(1));
  assert(near < 1 && Math.hypot(L.x - dest[0], L.y - dest[1]) < 8, 'walked the route');
  // a route point in the river (or off the map): refused, nobody moves, the marker stays where it was
  const wet = (() => { for (let i = 0; i < terrain.type.length; i++) if (terrain.type[i] === T.WATER) { const cx = i % terrain.w, cy = (i / terrain.w) | 0; return terrain.cellCentre(cx, cy); } return [terrain.minX - 50, terrain.minY - 50]; })();   // water (or off the map)
  const gx = g.x, gy = g.y, before = st.units.filter(u => g.unitIds.includes(u.id)).map(u => [u.x, u.y]);
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1A'], x: wp[0], y: wp[1], via: [wet] });
  assert(st.units.filter(u => g.unitIds.includes(u.id)).every(u => !u.order) && g.x === gx && g.y === gy, 'an impossible route is refused');
  assert.equal(routePath(terrain, L.x, L.y, [wet], ...wp), null, 'routePath: no way through water');
  // the tank too: through a road point, and never via a wood
  const tk = st.units.find(u => u.kind === 'tank'), tg = groupOf(st, '2'), wc = centroid(map.woods[0].poly);
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['2'], x: tk.x + 60, y: tk.y, via: [wc] });
  assert(!tk.order, 'a tank route through a wood is refused');
  console.log('impossible routes refused (river for the squad, wood for the tank)');
}
// --- travel formations: chosen formation down a wide street, file where space is tight ---
{
  const { groupOf, laneAt, formationSlots } = await import('../public/src/sim/game.js');
  const travel = (st, c2, key, x, y, formation, cx) => { applyCommand(st, cx, { team: 'blue', type: 'squadMove', groups: [key], x, y, facing: 0, formation });
    const g = groupOf(st, key), mem = g.unitIds.map(id => st.units.find(u => u.id === id)), L = mem[0], out = { modes: {}, spread: [], offRoad: 0, onRoad: 0, sides: 0, n: 0 };
    for (let i = 0; i < 20 * 240 && mem.some(u => u.order); i++) { step(st, cx);
      if (i % 20 || !L.order || !L.order.lead || !L.order.lane || i < 20 * 8) continue; const m = L.order.lane.mode; out.modes[m] = (out.modes[m] || 0) + 1;
      const h = Math.atan2(L.path[0] ? L.path[0][1] - L.y : 0, L.path[0] ? L.path[0][0] - L.x : 1), lat = mem.map(u => (u.x - L.x) * -Math.sin(h) + (u.y - L.y) * Math.cos(h));
      out.spread.push(Math.max(...lat) - Math.min(...lat));
      if (m === 'open') { out.n++; const left = mem.filter((u, k) => k && lat[k] < -1).length, right = mem.filter((u, k) => k && lat[k] > 1).length; if (left >= 2 && right >= 2) out.sides++;
        for (const u of mem) { const t = cx.terrain.type[cx.terrain.at(u.x, u.y)]; if (t === T.BUILDING || t === T.FENCE) out.offRoad++; else out.onRoad++; } } }
    out.avgSpread = out.spread.reduce((a, b) => a + b, 0) / Math.max(1, out.spread.length); return out; };
  // open ground: an empty, flat map
  { const fctx = { map: hm, terrain: nodemT }, st = createGame(hm, nodemT, { seed: 2 }); st.paused = false;
    const L = st.units.find(u => u.id === groupOf(st, '1').unitIds[0]); const r = travel(st, null, '1', L.x + 150, L.y, 'arrow', fctx);
    console.log('open field, arrowhead: formations %s, spread while travelling %s m', JSON.stringify(r.modes), r.avgSpread.toFixed(1));
    assert(!r.modes.file && !r.modes.two && r.avgSpread > 8, 'in the open it keeps its arrowhead'); }
  // a street: the long primary road of the test map
  { const st = createGame(map, terrain, { seed: 6 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; }
    const road = map.roads.filter(r => r.kind === 'primary' && !r.bridge).sort((a, b) => b.line.length - a.line.length)[0], [a, b] = [road.line[0], road.line[road.line.length - 1]];
    const mem = groupOf(st, '1').unitIds.map(id => st.units.find(u => u.id === id)), h = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const s0 = [a[0] + (b[0] - a[0]) * 0.15, a[1] + (b[1] - a[1]) * 0.15]; formationSlots('column', 9, s0[0], s0[1], h, 2).forEach((p, k) => { mem[k].x = p[0]; mem[k].y = p[1]; mem[k].building = null; mem[k].facing = h; });
    const r = travel(st, null, '1', a[0] + (b[0] - a[0]) * 0.75, a[1] + (b[1] - a[1]) * 0.75, 'arrow', ctx);
    console.log('street, arrowhead ordered: formations %s, men on both sides %d of %d samples, in buildings / fences %d of %d', JSON.stringify(r.modes), r.sides, r.n, r.offRoad, r.offRoad + r.onRoad);
    assert(r.n>20 && r.sides >= r.n * 0.8 && r.offRoad === 0, 'an open road preserves the selected formation'); }
  assert.equal(laneAt(terrain, 0, 0, 0, 1).mode, 'file', 'on a bridge: single file');
  // over a bridge: single file, nobody left at the bridge end (they used to dither between two ramp cells)
  { const st = createGame(map, terrain, { seed: 6 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; }
    const br = map.roads.filter(r => r.bridge)[0], [a, b] = [br.line[0], br.line[br.line.length - 1]], h = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mem = groupOf(st, '1').unitIds.map(id => st.units.find(u => u.id === id));
    formationSlots('column', 9, a[0] - Math.cos(h) * 40, a[1] - Math.sin(h) * 40, h, 2).forEach((p, k) => { mem[k].x = p[0]; mem[k].y = p[1]; mem[k].building = null; mem[k].facing = h; });
    applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['1'], x: b[0] + Math.cos(h) * 40, y: b[1] + Math.sin(h) * 40, facing: h, formation: 'arrow' });
    let i = 0, onDeck = 0; for (; i < 20 * 200 && mem.some(u => u.order); i++) { step(st, ctx); if (i % 20 === 0) onDeck = Math.max(onDeck, mem.filter(u => u.layer).length); }
    console.log('over a %s m bridge: whole squad across in %s s, up to %d men on the deck at once', Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(0), (i / 20).toFixed(0), onDeck);
    assert(i < 20 * 130 && onDeck >= 6, 'the squad files over the bridge without stalling at its end'); }
}
// --- smoke grenades: thrown within range, block sight while thick, gone after about 1.5 minutes ---
{
  const { SMOKE, smokeBlocks, smokeCloud, groupOf, canSee } = await import('../public/src/sim/game.js');
  const st = createGame(map, terrain, { seed: 3 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = 1e6; u.building = null; }
  const mem = groupOf(st, '1').unitIds.map(id => st.units.find(u => u.id === id)), A = mem[0];
  const before = mem.reduce((a, u) => a + u.smoke, 0); assert.equal(before, 12, '2 smoke grenades per leader (3), 1 for the other 6');
  applyCommand(st, ctx, { team: 'blue', type: 'smoke', groups: ['1'], x: A.x + 200, y: A.y, r: 0 });
  assert.equal(st.smoke.length, 0, 'too far: nothing thrown');
  const tx = A.x + 25, ty = A.y;
  applyCommand(st, ctx, { team: 'blue', type: 'smoke', groups: ['1'], x: tx, y: ty, r: 0 });
  assert.equal(st.smoke.length, 1, 'one grenade thrown'); assert.equal(mem.reduce((a, u) => a + u.smoke, 0), before - 1);
  const c = st.smoke[0]; assert(Math.hypot(c.x - tx, c.y - ty) < 2.5, 'lands near the aim point');
  const across = (t) => { const k = smokeCloud(c, t); return smokeBlocks({ smoke: st.smoke, time: t }, k.x - 25, k.y, k.x + 25, k.y); };
  assert(!across(c.t0 - 0.5), 'not yet smoking'); assert(across(c.t0 + 8), 'blocks once it has built up'); assert(across(c.t0 + 70), 'still blocks after 70 s');
  assert(!across(c.t0 + SMOKE.burn + SMOKE.fade + 1), 'gone after it burns out and drifts away');
  const a = { x: c.x - 25, y: c.y, building: null, floor: 0, layer: 0 }, b = { x: c.x + 25, y: c.y, building: null, floor: 0, layer: 0 };
  for (let i = 0; i < 20 * 12; i++) step(st, ctx);
  assert(!canSee(terrain, a, b, st), 'canSee is blocked by the smoke');
  // a spot where no building is in the way of any of the 3 throws (tried on a copy of the game)
  const tries = (x, y) => { const c2 = JSON.parse(JSON.stringify(st)), k0 = c2.smoke.length; applyCommand(c2, ctx, { team: 'blue', type: 'smoke', groups: ['1'], x, y, r: 16 }); return c2.smoke.length - k0; };
  const [sx2, sy2] = [[20, 5], [-20, 5], [5, 20], [5, -20], [15, 15], [-15, -15], [15, -15], [-15, 15]].map(([dx, dy]) => [A.x + dx, A.y + dy]).find(([x, y]) => tries(x, y) === 3) || [A.x + 20, A.y + 5];
  const n0 = st.smoke.length; applyCommand(st, ctx, { team: 'blue', type: 'smoke', groups: ['1'], x: sx2, y: sy2, r: 16 });
  let on = null, off = null; for (let t = c.t0 - SMOKE.fuse; t < c.t0 + 120; t += 0.5) { const bl = across(t); if (bl && on == null) on = t; if (!bl && on != null && off == null) off = t; }
  console.log('smoke: %d grenade(s) for a 16 m area; one grenade blocks sight from %s s to %s s after it lands', st.smoke.length - n0, (on - c.t0 + SMOKE.fuse).toFixed(1), (off - c.t0 + SMOKE.fuse).toFixed(0));
  assert.equal(st.smoke.length - n0, 3, 'a wide area gets 3 grenades');
  for (let i = 0; i < 20 * 120; i++) step(st, ctx);
  JSON.parse(JSON.stringify(st));
  assert(st.smoke.every(k => smokeCloud(k, st.time).d > 0) && st.smoke.length < 4, 'burnt-out smoke is removed');
}
// --- smoke can't be thrown over a building taller than the throw (a low shed is fine) ---
{
  const { throwClear } = await import('../public/src/sim/game.js');
  const across = (bi) => { const P = map.buildings[bi].poly, xs = P.map(p => p[0]), ys = P.map(p => p[1]), cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const man = { x: Math.min(...xs) - 3, y: cy, building: null, floor: 0, layer: 0, sup: 0 }; return { man, x: Math.max(...xs) + 3, y: cy, w: Math.max(...xs) - Math.min(...xs) }; };
  const tall = map.buildings.findIndex((b, i) => b.levels >= 3 && across(i).w < 40 && across(i).w > 10), low = map.buildings.findIndex((b, i) => b.levels === 1 && across(i).w < 8);
  const T1 = across(tall), L1 = across(low);
  console.log('smoke over buildings: over a %d-storey (%s m wide) %s; over a 1-storey (%s m) %s', map.buildings[tall].levels, T1.w.toFixed(0), throwClear(terrain, T1.man, T1.x, T1.y) ? 'clears' : 'blocked', L1.w.toFixed(0), throwClear(terrain, L1.man, L1.x, L1.y) ? 'clears' : 'blocked');
  assert(!throwClear(terrain, T1.man, T1.x, T1.y), 'smoke cannot go over a tall building'); assert(throwClear(terrain, L1.man, L1.x, L1.y), 'smoke goes over a shed');
  const up = { ...T1.man, x: T1.man.x + 4, building: tall, floor: map.buildings[tall].levels - 1 };   // a man upstairs throwing out of his own window: his own building doesn't count
  assert(throwClear(terrain, up, T1.man.x - 15, T1.man.y), 'out of his own window');
}
// --- artillery: Gun 1 (L118): drives, sets up, fire missions, craters, damage, suppression ---
{
  const { GUN, HE105, SUPPLY, groupOf, craterKind, shellImpact, gunSpot, crewOf } = await import('../public/src/sim/game.js');
  const st = createGame(map, terrain, { seed: 5 }); st.paused = false;
  const gun = st.units.find(u => u.kind === 'gun'), g = groupOf(st, '3');
  assert(gun && g && g.kind === 'gun' && gun.wpn === 'l118' && !gun.towTruck, 'Gun 1 starts independent of transport');
  assert(terrain.carRoad[terrain.at(gun.x, gun.y)], 'the gun starts on a road');
  // what each kind of ground leaves behind
  const bi0 = st.units.find(u => u.team === 'red').building, roadCell = terrain.type.findIndex((t, i) => terrain.carRoad[i] && !(terrain.deckId && terrain.deckId[i] >= 0));
  const cellXY = i => terrain.cellCentre(i % terrain.w, Math.floor(i / terrain.w));
  const woodCell = terrain.type.findIndex(t => t === T.WOOD);
  const gd = map.gardens.find(q => { const [x, y] = centroid(q.poly); return terrain.type[terrain.at(x, y)] === T.OPEN; });
  const kinds = { roof: craterKind(ctx, ...centroid(map.buildings[bi0].poly)), road: craterKind(ctx, ...cellXY(roadCell)), wood: craterKind(ctx, ...cellXY(woodCell)), garden: gd && craterKind(ctx, ...centroid(gd.poly)) };
  console.log('artillery: crater kinds', JSON.stringify(kinds));
  assert(kinds.roof === 'roof' && kinds.road === 'concrete' && kinds.wood === 'woods' && (!gd || kinds.garden === 'mud'), 'roof / road / wood / garden craters');
  // too close: refused
  applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: ['3'], x: gun.x + 50, y: gun.y, r: 20, rounds: 6 });
  assert(!gun.mission, 'a fire mission closer than the minimum range is refused');
  // on the red defenders' house
  for (const u of st.units) if (u.team === 'red') u.hp = 1e6;   // watch the suppression, not the kills
  const reds = st.units.filter(u => u.team === 'red' && u.building === bi0), [hx, hy] = centroid(map.buildings[bi0].poly);
  const dist = Math.hypot(hx - gun.x, hy - gun.y); assert(dist >= GUN.minRange, 'red house far enough for a fire mission (' + dist.toFixed(0) + ' m)');
  applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: ['3'], x: hx, y: hy, r: 10, rounds: 6 });
  assert(gun.mission && gun.mission.left === 6, 'fire mission accepted');
  const times = [], cues = new Map();
  let readyAt = null, first = null, peak = 0;
  for (let i = 0; i < 20 * 140; i++) { step(st, ctx);
    if (gun.lastShot > 0 && gun.lastShot !== times[times.length - 1]) times.push(gun.lastShot);
    for (const e of st.effects) if (e.kind === 'crew' && e.gun === gun.id) cues.set(e.id, e.cue);
    if (gun.deploy === 'ready' && readyAt == null) readyAt = st.time; if (st.craters.length && first == null) first = st.time; for (const r of reds) peak = Math.max(peak, r.sup); }
  assert.equal(times.length, 6);
  assert(times.slice(1).every((t, i) => t - times[i] >= 7.5 - 1e-7), 'at most eight rounds per minute');
  assert(times.slice(1).every((t, i) => t - times[i] <= 10 + 1e-7), 'at least six while continuously firing');
  assert(times.slice(1).some((t, i) => t - times[i] > 8), 'varied intervals below maximum rate');
  assert.deepEqual([...cues.values()], ['grid', ...Array(6).fill(['load', 'fire']).flat()]);
  const roofs = st.craters.filter(c => c.kind === 'roof');
  console.log('artillery: %d m away, gun set up after %ss, first round landed at %ss, %d craters (%s), %d on roofs, red in the house: suppression peak %d', dist.toFixed(0), readyAt?.toFixed(1), first?.toFixed(1), st.craters.length, [...new Set(st.craters.map(c => c.kind))].join('/'), roofs.length, Math.round(peak));
  assert(readyAt >= GUN.emplace && readyAt < GUN.emplace + 10, 'the crew get out and take ~20 s to set the gun up');
  assert(!gun.mission && gun.shells >= SUPPLY.standby - 6 && st.craters.length >= 5, 'six rounds fired, craters left');   // (the crew top up from the truck's crate)
  assert(peak >= 100 || roofs.length === 0, 'a shell through the roof pins the men inside');
  // a direct hit on the house pins everyone inside and hurts the top floor most
  { const s2 = createGame(map, terrain, { seed: 5 }); const inH = s2.units.filter(u => u.team === 'red' && u.building === bi0); inH.forEach(u => { u.sup = 0; u.hp = 100; });
    shellImpact(s2, ctx, { id: 1, x: hx, y: hy, team: 'blue', by: 'test' });
    assert(inH.every(u => u.sup === 100), 'everyone in the house hit is suppressed'); assert(s2.craters[0].kind === 'roof' && s2.craters[0].b === bi0, 'roof damage marked on that building');
    console.log('artillery: direct hit on the house: red hp %s, suppression %s', inH.map(u => Math.round(u.hp)).join(','), inH.map(u => u.sup).join(','));
    // in the open: dead close in, hurt further out, only suppressed beyond the wound radius
    const openAt = (x, y) => terrain.type[terrain.at(x, y)] === T.OPEN;
    const oi = terrain.type.findIndex((t, i) => { const [x, y] = cellXY(i); return t === T.OPEN && [0, 2, 12, 30].every(dx => openAt(x + dx, y)); }), [ox, oy] = cellXY(oi);
    const mk = (id, dx) => ({ id, team: 'red', name: 'R' + id, x: ox + dx, y: oy, layer: 0, building: null, floor: 0, hp: 100, alive: true, sup: 0, morale: 80, path: [], facing: 0 });
    const s3 = { ...s2, units: [mk(901, 2), mk(902, 12), mk(903, 30)], craters: [], effects: [], log: [] };
    assert(oi >= 0); { shellImpact(s3, ctx, { id: 2, x: ox, y: oy, team: 'blue', by: 'test' }); assert(s3.craters[0].kind === 'mud' || s3.craters[0].kind === 'concrete');
      console.log('artillery: in the open at 2 / 12 / 30 m: hp %s, suppression %s', s3.units.map(u => Math.round(u.hp)).join(' / '), s3.units.map(u => Math.round(u.sup)).join(' / '));
      assert(!s3.units[0].alive && s3.units[1].alive && s3.units[1].hp < 100 && s3.units[2].hp === 100 && s3.units[2].sup > 20, 'damage falls off with distance'); } }
  // crew: six men per gun (4 work it at full speed); in a supply truck while towing, at the gun once it is set up; two guns
  { const { crewOf, crewWork, spotterFor, missionArea } = await import('../public/src/sim/game.js');
    const guns = st.units.filter(u => u.kind === 'gun'); assert.equal(guns.length, 2, 'two guns'); assert(groupOf(st, '4') && groupOf(st, '4').kind === 'gun', 'Gun 2 is group 4');
    const crew = crewOf(st, gun), drv = st.units.find(u => u.vehicle === st.units.find(t => t.kind === 'truck').id && u.driver);
    assert.equal(crew.length, 6); assert(drv && drv.mounted, 'the driver stays in the supply truck');
    assert(crew.every(c => !c.mounted && c.atGun) && crewWork(st, gun) === 1, 'the crew are out at the gun');
    // red can shoot the crew at the gun but not the gun or the men inside the supply truck
    const r0 = st.units.find(u => u.team === 'red' && u.alive); const sm = { ...st, units: [{ ...r0, x: gun.x + 60, y: gun.y, building: null, floor: 0, facing: Math.PI, cooldown: 0, targetId: null, hp: 1e9 }, gun, drv, ...crew] };
    for (let i = 0; i < 20 * 20; i++) step(sm, ctx);
    console.log('artillery crew: a red rifleman 60 m away: gun hp %d, driver hp %d, crew hp %s; crew fired back: %s', gun.hp, drv.hp, crew.map(c => Math.round(c.hp)).join(','), crew.some(c => c.lastShot > 0));
    assert(gun.hp === 100 && drv.hp === 100, 'small arms do not hurt the gun or the driver'); assert(crew.some(c => c.lastShot > 0), 'the crew shoot back');
    // spotting: someone who can see the target makes the rounds land in the marked circle; nobody, much wider
    const far = [gun.x + 5000, gun.y]; assert.equal(spotterFor(st, terrain, 'blue', far[0], far[1]), null, 'nobody sees 5 km away');
    const me = st.units.find(u => u.team === 'blue' && !u.kind), seen = [me.x + 30, me.y]; assert(spotterFor(st, terrain, 'blue', ...seen), 'a soldier sees 30 m in front of him');
    const area = (km, landed, spotter = 'Scout') => missionArea(gun, { x: gun.x, y: gun.y + km * 1000, r: 25, landed, spotter });
    const firstArea = area(5, false), later = area(5, true);
    assert.deepEqual(firstArea, area(5, true, null), 'no correction before impact or without a soldier');
    assert(firstArea.spread > later.spread && later.spread > area(4, true).spread);
    assert(firstArea.spread > area(4, false).spread && firstArea.spread > firstArea.across && later.spread > later.across);
    assert.equal(firstArea.angle, Math.PI / 2);
    // The first impact belongs to one mission, even if another starts while it is in flight.
    const copy = JSON.parse(JSON.stringify(st)), piece = copy.units.find(u => u.id === gun.id);
    const mission = { team: 'blue', type: 'fireMission', groups: ['3'], x: hx, y: hy, r: 15, rounds: 3 };
    applyCommand(copy, ctx, mission);
    for (let i = 0; i < 600 && !copy.incoming.length; i++) step(copy, ctx);
    const shot = copy.incoming[0];
    assert(shot && !shot.observed && piece.mission.firstShot === shot.id && !piece.mission.landed);
    const replaced = JSON.parse(JSON.stringify(copy));
    applyCommand(replaced, ctx, mission);
    for (let i = 0; i < 200 && copy.time < shot.t; i++) { step(copy, ctx); step(replaced, ctx); }
    assert(piece.mission.landed, 'first impact registered');
    assert(!replaced.units.find(u => u.id === gun.id).mission.landed, 'old impact ignored');
    const spread = (obs) => {   // average miss distance of 12 rounds at the red house, with or without someone watching it
      const s4 = JSON.parse(JSON.stringify(st)), G = s4.units.find(u => u.id === gun.id); G.shells = 99;
      s4.units.filter(u => u.team === 'red').forEach(u => { u.hp = 1e9; u.ammo = 0; });
      for (const u of s4.units) if (u.team === 'blue' && !isVehicleT(u) && u.vehicle !== G.id) { if (obs) { u.x = OP[0]; u.y = OP[1]; u.building = null; u.layer = 0; } else { u.x = G.x + 3000; } u.order = null; u.path = []; }
      if (obs) s4.units.filter(u => u.team === 'blue' && !u.kind).forEach((u, k) => { u.y = hy + k * 0.5; });
      const sp = spotterFor(s4, terrain, 'blue', hx, hy); if (!!sp !== obs) return null; s4.craters = [];
      applyCommand(s4, ctx, { team: 'blue', type: 'fireMission', groups: ['3'], x: hx, y: hy, r: 15, rounds: 12 });
      for (let i = 0; i < 20 * 160; i++) step(s4, ctx);
      // Only later rounds get the bonus. Exclude the opening round from both samples.
      const ds = s4.craters.slice(1).map(c => Math.hypot(c.x - hx, c.y - hy)); return ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length); };
    const isVehicleT = u => u.kind === 'tank' || u.kind === 'gun';
    let OP = null;   // an observation post 70-150 m from the house with a clear view of it
    for (let d = 70; d <= 150 && !OP; d += 20) for (let k = 0; k < 16 && !OP; k++) { const x = hx + Math.cos(k * Math.PI / 8) * d, y = hy + Math.sin(k * Math.PI / 8) * d;
      if (terrain.type[terrain.at(x, y)] === T.OPEN && spotterFor({ units: [{ alive: true, team: 'blue', x, y, building: null, floor: 0, layer: 0, sup: 0 }], smoke: [] }, terrain, 'blue', hx, hy)) OP = [x, y]; }
    const un = spread(false), ob = OP && spread(true);
    console.log('fire mission on a house %d m away, 15 m marked: rounds land on average %s m from the aim point unobserved, %s m with a soldier watching', dist.toFixed(0), un?.toFixed(0), ob?.toFixed(0));
    assert(un != null && un > 20, 'without a spotter the rounds spread wide');
    if (ob != null) assert(ob < un * 0.6 && ob < 15, 'a spotter brings them in tight');
    // a crew member down: slower; all down: no fire
    crew.slice(0, 2).forEach(c => c.alive = false); assert.equal(crewWork(st, gun), 1, 'four men left: still full speed'); crew[2].alive = false; assert.equal(crewWork(st, gun), 0.75, 'three men: three quarters speed');
    crew.forEach(c => c.alive = false); assert.equal(crewWork(st, gun), 0, 'no crew, no fire'); crew.forEach(c => { c.alive = true; c.hp = 100; });
  }
  // moving: hitch up first, then drive; the mission is cancelled
  applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: ['3'], x: hx, y: hy, r: 30, rounds: 3 });
  const [tx, ty] = nearestVehicleSpotT(gun.x + 60, gun.y);
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: ['3'], x: tx, y: ty });
  assert(!gun.mission, 'moving the gun cancels its fire mission');
  const tow = st.units.find(t => t.id === gun.towTruck);
  assert(tow && tow.kind === 'truck' && tow.towGun === gun.id);
  const busy = JSON.parse(JSON.stringify(st));
  const other = busy.units.find(t => t.kind === 'truck' && !t.towGun);
  other.run = { phase: 'loading', t: 10 };
  applyCommand(busy, ctx, { team: 'blue', type: 'squadMove', groups: ['4'], x: tx, y: ty });
  assert(!busy.units.find(u => u.squad === 4 && u.kind === 'gun').order && !other.towGun, 'busy trucks cannot be reassigned');
  applyCommand(busy, ctx, { team: 'blue', type: 'stop', groups: ['3'] });
  step(busy, ctx);
  assert(!busy.units.find(t => t.id === tow.id).towGun, 'stopping pickup frees the truck');
  for (let i = 0; i < 20 * 60 && gun.deploy === 'ready'; i++) step(st, ctx);
  assert(gun.deploy === 'limbering' && gun.speed === 0, 'hitching up before it moves');
  for (let i = 0; i < 20 * 60 && gun.deploy !== 'towing'; i++) step(st, ctx);
  assert(gun.deploy === 'towing' && tow.x === gun.x && crewOf(st, gun).every(c => c.mounted));
  for (let i = 0; i < 20 * 60 && (gun.order || gun.deploy !== 'ready'); i++) step(st, ctx);
  assert(Math.hypot(gun.x - tx, gun.y - ty) < 12 && gun.deploy !== 'towing', 'drove there and is setting up again');
  assert(crewOf(st, gun).some(c => !c.mounted), 'the crew got out again');
  assert(!tow.towGun && !gun.towTruck, 'transport released');
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: [String(tow.squad)], ammo: 'he', x: gun.x, y: gun.y });
  assert(tow.run, 'same truck can make a supply run');
  const parked = [gun.x, gun.y];
  for (let i = 0; i < 20 * 60 && tow.run; i++) step(st, ctx);
  assert(!tow.run && !tow.loads.length && gun.deploy === 'ready');
  assert.deepEqual([gun.x, gun.y], parked, 'gun stays in place during delivery');
  JSON.parse(JSON.stringify(st));
  function nearestVehicleSpotT(x, y) { return nvs(terrain, x, y, 80, true) || [x, y]; }
}
// --- sides, supply bases, supply trucks, crates, gun crews carrying shells, smoke shells, trucks lost with their load ---
{
  const { SUPPLY, TRUCK, groupOf, gunSpot, shellImpact } = await import('../public/src/sim/game.js');
  const st = createGame(map, terrain, { seed: 9 }); st.paused = false; for (const u of st.units) if (u.team === 'red') { u.x = u.y = -1e6; u.building = null; u.ammo = 0; }
  assert(st.sides.blue.role === 'defender' && st.sides.blue.base && st.sides.red.role === 'attacker' && st.sides.red.base, 'each side has a role and a supply base');
  assert(st.sides.blue.base.y > st.sides.red.base.y && st.sides.blue.base.x > st.sides.red.base.x, 'the defenders\' base (Lancaster University) is south-east of the attackers\' (Morecambe)');
  console.log('sides: defender base at (%d, %d), attacker base at (%d, %d)', st.sides.blue.base.x, st.sides.blue.base.y, st.sides.red.base.x, st.sides.red.base.y);
  const trucks = st.units.filter(u => u.kind === 'truck'); assert.equal(trucks.length, 4, 'two dedicated and two general trucks'); assert.equal(trucks.filter(v=>v.fixedGun).length,2); assert(groupOf(st, '5').kind === 'truck');
  const [t1] = trucks, gun = st.units.find(u => u.kind === 'gun'); assert(t1.loads.length && t1.loads[0].n === TRUCK.pallet && t1.loads[0].ammo === 'he', 'starts with a pallet of HE');
  for (let i = 0; i < 20 * 30; i++) step(st, ctx); assert.equal(gun.deploy, 'ready');
  assert(st.crates.some(k => k.src === gun.id && k.n === 48), 'the tow truck set its own crates down by the gun'); st.crates = [];   // this part checks the supply truck's crate
  const [gx, gy] = gunSpot(gun);
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: ['5'], ammo: 'he', x: gx + 200, y: gy }); assert(!t1.run, 'a drop point far from any gun is refused');
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: ['5'], ammo: 'he', x: gx + 12, y: gy + 4 }); assert(t1.run && t1.run.phase === 'toDrop', 'loaded: straight to the guns');
  let i = 0; for (; i < 20 * 180 && !st.crates.length; i++) step(st, ctx);
  const crate = st.crates[0]; assert(crate && crate.n === TRUCK.pallet && !t1.loads.length, 'crate set down near the gun');
  console.log('supply: crate of %d HE set down %s m from Gun 1 after %s s', crate.n, Math.hypot(crate.x - gx, crate.y - gy).toFixed(0), (i / 20).toFixed(0));
  gun.shells = 0; let j = 0; for (; j < 20 * 240 && gun.shells < SUPPLY.standby; j++) step(st, ctx);
  console.log('gun crew carried %d shells to the gun in %s s (crate now %d)', gun.shells, (j / 20).toFixed(0), crate.n);
  assert(gun.shells === SUPPLY.standby && crate.n === TRUCK.pallet - SUPPLY.standby, 'the crew fill the gun to 10 ready from the crate');
  for (let k = 0; k < 20 * 30; k++) step(st, ctx); assert.equal(gun.shells, SUPPLY.standby, 'never more than 10 on standby');
  // empty truck, smoke: off to the base, load, back, crate down
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: ['5'], ammo: 'smoke', x: gx - 10, y: gy + 6 }); assert(t1.run && t1.run.phase === 'toBase', 'empty: to the base first');
  let sawLoading = false; for (i = 0; i < 20 * 600 && st.crates.filter(c => c.ammo === 'smoke').length === 0; i++) { step(st, ctx); if (t1.run && t1.run.phase === 'loading') sawLoading = true; }
  assert(sawLoading && st.crates.some(c => c.ammo === 'smoke'), 'smoke pallet fetched from the base and dropped');
  console.log('supply run to the base and back: %s s', (i / 20).toFixed(0));
  // a smoke fire mission: the crew fetch smoke shells, the gun fires them, they make big clouds
  const tgt = [gx + 300, gy]; applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: ['3'], x: tgt[0], y: tgt[1], r: 20, rounds: 2, ammo: 'smoke' });
  const sm0 = st.smoke.length; for (i = 0; i < 20 * 150 && gun.mission; i++) step(st, ctx); for (i = 0; i < 20 * 5; i++) step(st, ctx);
  assert(!gun.mission && st.smoke.length - sm0 === 2 && st.smoke.every(c => (c.size || 1) > 1 || c.team), 'two smoke shells, two big clouds');
  console.log('smoke mission: %d clouds, gun has HE %d smoke %d ready', st.smoke.length - sm0, gun.shells, gun.smokeShells);
  // ambush: a truck destroyed with its load
  const t2 = trucks[1]; assert(t2.loads.length && t2.loads[0].n > 0); shellImpact(st, ctx, { id: 99999, x: t2.x, y: t2.y, team: 'red', by: 'test' });
  assert(!t2.alive && !t2.loads.length && st.log.some(l => /rounds lost/.test(l.msg)), 'a destroyed truck loses its load'); assert(!st.units.find(u => u.vehicle === t2.id).alive, 'and its driver');
  JSON.parse(JSON.stringify(st));
}
// --- buying the defending force: budget, sections, mortars, anti-tank, marksmen, medics ---
{
  const G = await import('../public/src/sim/game.js');
  const { CATALOGUE, BUDGET, cleanArmy, armyCost, DEFAULT_ARMY, groupOf, gunOfGroup, crewOf, crewWork, ART, AT, MEDIC, isVehicle } = G;
  assert.equal(armyCost(DEFAULT_ARMY), 26); assert(armyCost(cleanArmy({ tank: 8, rifle: 8 })) <= BUDGET, 'never over budget');
  assert.deepEqual(cleanArmy({ tank: 6 }), { tank: 5 }, 'five tanks is the whole budget'); assert.deepEqual(cleanArmy({ rifle: 99 }), { rifle: 8 }, 'at most 8 of each');
  const army = { rifle: 2, rifle_rpg: 1, rifle_wpn: 1, sniper_team: 1, engineer: 1, medic: 1, m252: 1, l118: 1, truck: 2 };
  console.log('bought: £%sM of £%sM', armyCost(army), BUDGET); assert(armyCost(army) <= BUDGET);
  const st = createGame(map, terrain, { seed: 4, army }); st.paused = false;
  const blueSq = st.squads.filter(q => q.team === 'blue'), ids = new Set(st.squads.map(q => q.id));
  assert.equal(ids.size, st.squads.length, 'group ids unique'); assert(st.squads.filter(q => q.team === 'red').every(q => q.id > 100), 'red groups 101+');
  const types = blueSq.map(q => q.type || q.kind); console.log('blue groups:', blueSq.map(q => `${q.id} ${q.name}`).join(', '));
  assert.equal(types.filter(t => t && t.startsWith('rifle')).length, 4); assert(types.includes('engineer') && types.includes('medic'));
  assert.equal(st.units.filter(u => u.kind === 'gun').length, 2, 'L118 and one medium mortar'); assert.equal(st.units.filter(u => u.kind === 'truck').length, 3);
  for (const q of blueSq.filter(q => q.kind === 'mortar' || q.kind === 'gun')) { const men = q.unitIds.length - (q.kind === 'gun' ? 1 : 0); assert.equal(men, q.kind === 'mortar' ? 9 : st.units.find(u => u.id === q.unitIds[0]).wpn === 'l118' ? 6 : 8, q.name); }
  const veh = st.units.filter(u => isVehicle(u) && !u.carried);
  for (const a of veh) for (const b of veh) if (a !== b) assert(Math.hypot(a.x - b.x, a.y - b.y) >= 11.9, 'vehicles parked apart');
  const at = st.units.filter(u => u.at); assert.deepEqual(at.map(u => u.at.kind).sort(), ['javelin', 'javelin', 'rpg7', 'rpg7']); assert(at.filter(u => u.at.kind === 'javelin').every(u => u.at.n === 2), 'two missiles per Javelin gunner'); assert.equal(st.units.filter(u => u.weapon === 'm240').length, 2, 'two M240s'); assert.equal(st.units.filter(u => u.weapon === 'sniper').length, 1);
  const engSq = blueSq.find(q => q.type === 'engineer'); assert(engSq.teams.length === 2 && engSq.unitIds.length === 9);
  JSON.parse(JSON.stringify(st));
  for (const u of st.units) if (u.team === 'red') { u.x = u.y = -1e6; u.building = null; u.ammo = 0; }
  // the 81 mm mortar: carried, set up where the section stops, fires a mission
  const mq = blueSq.find(q => q.wpn === 'm252'), tube = gunOfGroup(st, mq), mk = String(mq.id);
  assert(tube.carried && tube.deploy === 'carried'); let i = 0;
  for (; i < 20 * 30 && tube.deploy !== 'ready'; i++) step(st, ctx);
  console.log('81 mm mortar: set up after %s s, %d men at it, work %s', (i / 20).toFixed(1), crewOf(st, tube).filter(c => c.atGun).length, crewWork(st, tube));
  assert.equal(tube.deploy, 'ready'); assert(i / 20 >= ART.m252.emplace && i / 20 < ART.m252.emplace + 8);
  const tx = tube.x + 400, ty = tube.y; const cr0 = st.craters.length;
  applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: [mk], x: tx, y: ty, r: 20, rounds: 6 });
  assert(tube.mission, 'mortar takes the mission');
  for (i = 0; i < 20 * 80 && (tube.mission || st.incoming.length); i++) step(st, ctx);
  const cr = st.craters.slice(cr0); console.log('81 mm: 6 rounds fired, done after %s s, %d craters, size %s', (i / 20).toFixed(0), cr.length, cr[0] && cr[0].s);
  assert(!tube.mission && cr.length >= 5 && cr.every(c => c.s === ART.m252.crater), 'six smaller craters');
  applyCommand(st, ctx, { team: 'blue', type: 'fireMission', groups: [mk], x: tube.x + 30, y: tube.y, r: 20, rounds: 3 }); assert(!tube.mission, 'too close for the mortar');
  // moving the section: the mortar goes with the gunner
  const mem = mq.unitIds.map(id => st.units.find(u => u.id === id)), gunner = mem.find(u => u.role === 'Gunner');
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: [mk], x: gunner.x - 40, y: gunner.y });
  for (i = 0; i < 20 * 3; i++) step(st, ctx); assert.equal(tube.deploy, 'carried'); assert(Math.hypot(tube.x - gunner.x, tube.y - gunner.y) < 0.01, 'carried by the gunner');
  // supply: a truck brings 81 mm rounds for the mortar (calibre follows the weapon it is dropped by)
  for (i = 0; i < 20 * 60 && tube.deploy !== 'ready'; i++) step(st, ctx);
  assert.deepEqual(Object.keys(G.ART).sort(),['cram','l118','m252']);
  assert(at.filter(u=>u.at.kind==='rpg7').every(u=>u.at.n===5));
  // medics treat the wounded nearby
  const mdq = blueSq.find(q => q.type === 'medic'), medics = mdq.unitIds.map(id => st.units.find(u => u.id === id));
  const pat = st.units.find(u => u.squad === 1 && u.role === 'Rifleman'); const m0 = medics[0]; pat.x = m0.x + 12; pat.y = m0.y; pat.building = null; pat.order = null; pat.path = []; pat.hp = 30;
  const p2 = st.units.find(u => u.squad === 1 && u.role === 'Rifleman'); p2.hp = 50;   // further away than MEDIC.range?
  for (i = 0; i < 20 * 40 && pat.hp < MEDIC.cap; i++) step(st, ctx);
  console.log('medic: patched up a man from 30 to %d hp in %s s', Math.round(pat.hp), (i / 20).toFixed(0)); assert(pat.hp >= MEDIC.cap && pat.hp <= MEDIC.cap + 0.01);
  // anti-tank: a Javelin kills an enemy vehicle; an RPG-7 fires at enemies in a building
  const mkU = (id, team, x, y, extra = {}) => ({ id, team, name: `u${id}`, role: 'Rifleman', x, y, layer: 0, building: null, floor: 0, hp: 100, alive: true, weapon: 'carbine', ammo: 210, sup: 0, morale: 90, broken: false, facing: 0, lastShot: -9, order: null, path: [], stairsLeft: 0, cooldown: 0, targetId: null, ...extra });
  { const jav = at.find(u => u.at.kind === 'javelin'), B = mkU(1, 'blue', jav.x, jav.y, { building: jav.building, floor: jav.floor, at: { kind: 'javelin', n: 3 }, atCd: 0 });
    let spot = null;
    for (let d = 120; d <= 240 && !spot; d += 30) for (let k = 0; k < 24 && !spot; k++) { const x = jav.x + Math.cos(k * Math.PI / 12) * d, y = jav.y + Math.sin(k * Math.PI / 12) * d, c = terrain.at(x, y);
      if (c >= 0 && (terrain.type[c] === T.ROAD || terrain.type[c] === T.OPEN) && G.canSee(terrain, B, { ...B, id: 2, x, y, building: null, kind: 'truck' }, { smoke: [] })) spot = [x, y]; }
    assert(spot, 'a spot the Javelin gunner can see');
    B.facing = Math.atan2(spot[1] - jav.y, spot[0] - jav.x);
    const s5 = { version: 3, time: 0, tick: 0, paused: false, rng: 3, nextId: 9, units: [B, mkU(2, 'red', spot[0], spot[1], { kind: 'truck', name: 'Red truck', facing: 0, speed: 0, run: null, load: null })], squads: [], effects: [], log: [], winner: null, smoke: [], incoming: [], craters: [], crates: [] };
    for (i = 0; i < 20 * 30 && s5.units[1].alive; i++) step(s5, ctx);
    console.log('Javelin vs a truck %d m away: destroyed %s after %s s, missiles left %d', Math.hypot(spot[0] - jav.x, spot[1] - jav.y), !s5.units[1].alive, (i / 20).toFixed(1), B.at.n);
    assert(!s5.units[1].alive && B.at.n <= 2, 'a Javelin kills the truck'); }
  // an RPG-7 at enemies holding a building
  { const s6 = createGame(map, terrain, { seed: 4, army: { rifle_rpg: 1 } }); s6.paused = false;
    const g = s6.units.find(u => u.at), others = s6.units.filter(u => u.team === 'blue' && u !== g); others.forEach(u => { u.x = g.x - 2000; u.y = g.y; u.building = null; });
    const reds = s6.units.filter(u => u.team === 'red'), r = reds[0]; let fired = 0, spot = null;
    for (let d = 60; d <= 160 && !spot; d += 20) for (let k = 0; k < 24 && !spot; k++) { const x = r.x + Math.cos(k * Math.PI / 12) * d, y = r.y + Math.sin(k * Math.PI / 12) * d, c = terrain.at(x, y);
      if (c >= 0 && (terrain.type[c] === T.ROAD || terrain.type[c] === T.OPEN) && G.canSee(terrain, { ...g, x, y, building: null, floor: 0 }, r, { smoke: [] })) spot = [x, y]; }
    assert(spot, 'a spot with a view of the red house');
    g.x = spot[0]; g.y = spot[1]; g.building = null; g.floor = 0; g.order = null; g.path = []; g.facing = Math.atan2(r.y - g.y, r.x - g.x); g.hp = 1e9;
    for (i = 0; i < 20 * 30 && !fired; i++) { step(s6, ctx); fired = 5 - g.at.n; }
    for (let j = 0; j < 20 * 3; j++) step(s6, ctx);
    console.log('RPG-7: fired at the held building after %s s; red in it: hp %s, suppression %s', (i / 20).toFixed(1), reds.filter(u => u.building === r.building).map(u => Math.round(u.hp)).join(','), reds.filter(u => u.building === r.building).map(u => Math.round(u.sup)).join(','));
    assert(fired > 0, 'the RPG-7 fires at enemies in a building');
  }
  // marksmen see and shoot further
  const sn = st.units.find(u => u.weapon === 'sniper'); assert.equal(G.viewRange(sn), G.SNIPER_VIEW);
  void AT; void groupOf;
}

// Two players: the attacker (red) buys a force too; the host's state reaches the other page exactly via deltas.
{
  const { Encoder, applyDelta, prepareFull, smooth } = await import('../public/src/net/sync.js');
  const st = createGame(map, terrain, { seed: 11, army: { rifle: 2, tank: 1 }, redArmy: { rifle: 2, rifle_wpn: 1, l118: 1, truck: 1 } });
  const red = st.units.filter(u => u.team === 'red'), redSq = st.squads.filter(q => q.team === 'red');
  assert(red.length > 30 && redSq.every(q => q.id >= 201), 'attacker force bought and numbered from 201');
  assert(redSq.some(q => q.kind === 'gun') && redSq.some(q => q.kind === 'truck'), 'attacker guns and trucks');
  const u = red.find(v => !v.kind), b = st.units.find(v => v.team === 'blue' && !v.kind);
  st.paused = false;
  applyCommand(st, ctx, { team: 'blue', type: 'move', groups: [String(u.squad)], x: 0, y: 0 });   // not his: ignored
  assert.equal(u.order, null, 'blue cannot order red');
  applyCommand(st, ctx, { team: 'red', type: 'move', groups: [String(u.squad)], x: b.x, y: b.y });
  const E = new Encoder(), copy = prepareFull(JSON.parse(JSON.stringify(E.full(st))));
  for (let i = 0; i < 20 * 60; i++) { step(st, ctx); E.collect(st); if (i % 2) applyDelta(copy, JSON.parse(JSON.stringify(E.delta(st)))); }
  smooth(copy, 10, 1);
  const plain = s => JSON.stringify({ ...s, effects: [], units: s.units.map(({ _tx, _ty, ...v }) => v) }, (k, v) => typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v);
  assert.equal(plain(copy), plain(st), 'other player sees the same game');
  console.log(`two players: red ${red.length} men in ${redSq.length} groups; state copied exactly after 60 s`);
}

// Defender start points and trucks carrying soldiers (Dec 14).
{
  const G = await import('../public/src/sim/game.js');
  const pts = G.deployPoints(map, terrain); assert(pts[0] && pts[0].id === 'base', 'the defenders\' base is a start point');
  const st = createGame(map, terrain, { seed: 4, army: { base: { rifle: 3, truck: 1 } } }); st.paused = false;
  const blue = st.units.filter(u => u.team === 'blue'); assert(blue.length === 27 + 2, 'bought force deployed');
  assert(blue.every(u => Math.hypot(u.x - pts[0].x, u.y - pts[0].y) < 400), 'everyone starts at the base');
  assert.deepEqual(G.cleanDeploy({ base: { rifle: 6 }, x: { rifle: 6 } }, ['base']).base.rifle, 8, 'at most MAX_EACH in all; unknown points go to the base');
  const tr = st.units.find(u => u.kind === 'truck'), tk = String(tr.squad), run = s => { for (let i = 0; i < s * 20; i++) step(st, ctx); };
  applyCommand(st, ctx, { team: 'blue', type: 'board', groups: ['1', '2', '3'], truck: tr.id }); run(60);
  assert.equal(G.ridersOf(st, tr).length, G.TRUCK.seats, 'two squads in, the third did not fit');
  applyCommand(st, ctx, { team: 'red', type: 'unload', groups: [tk] }); assert.equal(G.ridersOf(st, tr).length, G.TRUCK.seats, 'only the owner can unload');
  applyCommand(st, ctx, { team: 'blue', type: 'unload', groups: [tk] });
  assert.equal(G.ridersOf(st, tr).length, 0, 'all out'); assert(st.units.filter(u => u.squad === 1).every(u => !u.mounted && Math.hypot(u.x - tr.x, u.y - tr.y) < 20), 'they get out behind the truck');
  const cab = st.units.filter(u => u.vehicle === tr.id);
  assert(cab.length === 1 && cab[0].mounted && cab[0].driver, 'one fixed driver');
  const command = (type, extra = {}) => applyCommand(st, ctx, { team: 'blue', type, groups: [tk], ...extra });
  const origin = [tr.x, tr.y];
  command('resupply', { ammo: 'supplies' });
  assert(tr.run?.refill);
  run(120);
  assert(!tr.run && tr.loads.length === 3 && tr.loads.every(l => l.ammo === 'supplies'));
  assert(Math.hypot(tr.x - origin[0], tr.y - origin[1]) < 8, 'returns to start with cargo');
  command('dropCrate');
  assert.equal(st.crates.length, 1);
  assert.equal(G.rearSeats(tr), 6);
  command('board', { groups: ['1'], truck: tr.id });
  assert(!st.units.some(u => u.board === tr.id), 'nine people cannot fit beside two crates');
  command('board', { groups: ['1A', '1B'], truck: tr.id });
  run(40);
  assert.equal(G.ridersOf(st, tr).length, 5, 'one fire team fits but cannot overbook the other seats');
  command('resupply');
  assert(!tr.run, 'passengers leave no space for another crate');
  command('unload');
  command('resupply', { ammo: 'smoke', cal: 'm252' });
  run(120);
  assert.deepEqual(tr.loads.map(l => l.ammo), ['supplies', 'supplies', 'smoke']);
  assert.equal(tr.loads[2].cal, 'm252');
  command('dropCrate');
  command('resupply');
  command('stop');
  run(2);
  assert(!tr.run && !tr.order && tr.loads.length === 2, 'stop cancels the supply trip');
  command('dropCrate'); command('dropCrate'); assert.equal(tr.loads.length, 0);
  command('resupply', { loads: [{ ammo: 'supplies' }, { ammo: 'he', cal: 'm252' }, { ammo: 'infantry' }] });
  run(120);
  assert.deepEqual(tr.loads.map(l => l.ammo + (l.cal ? '/' + l.cal : '')), ['supplies', 'he/m252', 'infantry'], 'three crates of different kinds in one trip');
  console.log(`start points: ${pts.map(p => p.name).join(', ')}; truck carried ${G.TRUCK.seats} men`);
}

// Exactly six passengers alongside two crates. Neither cab seat counts against the bed.
{
  const { ridersOf } = await import('../public/src/sim/game.js');
  const mixed = createGame(map, terrain, { army: { base: { medic: 2, truck: 1 } } });
  const truck = mixed.units.find(u => u.kind === 'truck');
  const teams = mixed.squads.filter(q => q.type === 'medic').map(q => String(q.id));
  truck.loads = [{ ammo: 'supplies', n: 300 }, { ammo: 'he', cal: 'l118', n: 24 }];
  applyCommand(mixed, ctx, { team: 'blue', type: 'board', groups: teams, truck: truck.id });
  for (let i = 0; i < 1200 && ridersOf(mixed, truck).length < 6; i++) step(mixed, ctx);
  assert.equal(ridersOf(mixed, truck).length, 6);
  assert.equal(truck.loads.length, 2);
  assert.equal(mixed.units.filter(u => u.mounted && u.vehicle === truck.id).length, 1);
}

// Truck resupply for combat engineers, barbed wire and anti-tank mines (Dec 14).
{
  const G = await import('../public/src/sim/game.js');
  const st = createGame(map, terrain, { seed: 5, army: { engineer: 1, truck: 2, tank: 1 }, redArmy: { tank: 1, truck: 1 } }); st.paused = false;
  const run = (s, until) => { let i = 0; for (; i < s * 20 && !(until && until()); i++) step(st, ctx); return i / 20; };
  const eng = st.squads.find(q => q.team === 'blue' && q.type === 'engineer'), ek = String(eng.id), men = eng.unitIds.map(id => st.units.find(u => u.id === id));
  const [t1, t2] = st.units.filter(u => u.kind === 'truck' && u.team === 'blue'), tk1 = String(t1.squad), tk2 = String(t2.squad);
  for (const u of st.units) { if (u.team === 'red' && !G.isVehicle(u) && !u.mounted) { u.x = u.y = -1e6; } u.ammo = 0; u.frags = 0; u.shells = 0; u.rounds = 0; }   // isolate the stores, wire and mines test from unrelated gunfire and grenades
  // the trucks start with HE (no guns: empty); wire and mines can go anywhere a truck can drive, no gun needed
  const ex = men[0].x, ey = men[0].y, drop = nvs(terrain, ex + 10, ey, 60, true);
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: [tk1], ammo: 'supplies', x: drop[0], y: drop[1] }); assert(t1.run && t1.run.ammo === 'supplies', 'wire run accepted without a gun nearby');
  applyCommand(st, ctx, { team: 'blue', type: 'supply', groups: [tk2], ammo: 'mines', x: drop[0], y: drop[1] }); assert(t2.run && t2.run.ammo === 'mines');
  const tw = run(1500, () => st.crates.filter(c => c.ammo === 'supplies' || c.ammo === 'mines').length === 2);
  const wc = st.crates.find(c => c.ammo === 'supplies'), mc = st.crates.find(c => c.ammo === 'mines');
  assert(wc && wc.n === G.ENG.supplies.crate && mc && mc.n === G.ENG.mines.crate && !wc.cal, 'wire and mine crates dropped');
  console.log(`engineer supplies: ${G.loadText(wc)} and ${G.loadText(mc)} set down after ${tw.toFixed(0)} s`);
  // engineers walk to within 30 m of the crates
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: [ek], x: wc.x + 6, y: wc.y + 6 }); run(120, () => men.every(u => !u.order));
  assert(G.engCrate(st, eng, 'wire') === wc, 'the engineers are within 30 m of the wire crate');
  // a 45 m line of wire across open ground near them
  let line = null; for (let a = 0; a < 16 && !line; a++) { const ang = a * Math.PI / 8, c = [wc.x + Math.cos(ang) * 25, wc.y + Math.sin(ang) * 25], L = [[c[0] - Math.sin(ang) * 22, c[1] + Math.cos(ang) * 22], c, [c[0] + Math.sin(ang) * 23, c[1] - Math.cos(ang) * 23]];
    const wa = Math.atan2(L[2][1] - L[0][1], L[2][0] - L[0][0]) + Math.PI / 2, open = d => terrain.type[terrain.at(L[1][0] + Math.cos(wa) * d, L[1][1] + Math.sin(wa) * d)] === T.OPEN;   // open ground either side (a tank drives across it below)
    // (on the far side from the mine crate: the two trucks park apart now, and the wire must not shut the engineers off from it)
    if (G.lineOk(terrain, L) && open(-15) && open(15) && Math.hypot(c[0] - mc.x, c[1] - mc.y) > 30 && findPath(terrain, men[0].x, men[0].y, ...L[0], [men[0].building])) line = L; }
  assert(line, 'found open ground for the wire');
  applyCommand(st, ctx, { team: 'red', type: 'lay', groups: [ek], what: 'wire', line }); assert(!eng.job, 'only the owner gives orders');
  applyCommand(st, ctx, { team: 'blue', type: 'lay', groups: [ek], what: 'wire', line }); assert(eng.job && eng.job.what === 'wire', 'wire job started');
  const tl = run(900, () => !eng.job);
  const laid = st.wire.reduce((a, w) => a + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0);
  console.log(`barbed wire: ${laid.toFixed(0)} m laid in ${st.wire.length} lengths after ${tl.toFixed(0)} s; crate ${wc.n} m left`);
  assert(!eng.job && Math.abs(laid - 45) < 2 && Math.abs(wc.n - (G.ENG.supplies.crate - 10*laid)) < 1, 'the whole line is wired and the crate went down by as much');
  assert(G.inWire(st, ...line[1]) && !G.inWire(st, line[1][0] + 30, line[1][1] + 30));
  // mines: a line laid along a road, then an enemy truck and an enemy tank drive down it
  const road = st.units.find(u => u.kind === 'truck' && u.team === 'red'), rt = st.units.find(u => u.kind === 'tank' && u.team === 'red'); assert(road && rt);
  let route = null;
  for (let a = 0; a < 16 && !route; a++) { const S = nvs(terrain, mc.x + Math.cos(a * 0.4) * 40, mc.y + Math.sin(a * 0.4) * 40, 30, true), D = S && nvs(terrain, S[0] + Math.cos(a * 0.4 + 1) * 90, S[1] + Math.sin(a * 0.4 + 1) * 90, 30, true);
    const P = D && findPath(terrain, S[0], S[1], D[0], D[1], [], { vehicle: true }); if (P && P.every(q => !q[2]) && G.lineLength([S, ...P]) > 60) route = { S, D, P: [S, ...P] }; }
  assert(route, 'found a road for the mines');
  const at_ = d => { let left = d; for (let i = 1; i < route.P.length; i++) { const [ax, ay] = route.P[i - 1], [bx, by] = route.P[i], L = Math.hypot(bx - ax, by - ay); if (left <= L) return [ax + (bx - ax) * left / L, ay + (by - ay) * left / L]; left -= L; } return route.P[route.P.length - 1].slice(0, 2); };
  const half = G.lineLength(route.P) / 2, mline = [-8, -4, 0, 4, 8].map(o => at_(half + o));
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: [ek], x: mc.x + 4, y: mc.y }); run(120, () => men.every(u => !u.order));
  applyCommand(st, ctx, { team: 'blue', type: 'lay', groups: [ek], what: 'mines', line: mline }); assert(eng.job && eng.job.what === 'mines', 'mine job started');
  const tm = run(900, () => !eng.job), nm = st.mines.length;
  console.log(`mines: ${nm} laid along ${G.lineLength(mline).toFixed(0)} m of road after ${tm.toFixed(0)} s; crate ${mc.n} left`);
  assert(nm >= 2 && mc.n === G.ENG.mines.crate - nm, 'mines laid from the crate');
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: [ek], x: wc.x, y: wc.y }); run(60);   // engineers off the road
  // own vehicles are safe (a blue truck drives over them)
  for (const [v, team] of [[t1, 'blue'], [road, 'red'], [rt, 'red']]) { v.x = route.S[0]; v.y = route.S[1]; v.layer = 0; v.path = []; v.order = null; v.run = null;
    applyCommand(st, ctx, { team, type: 'squadMove', groups: [String(v.squad)], x: route.D[0], y: route.D[1] }); run(90, () => !v.alive || v.immobile || !v.order);
    if (team === 'blue') { assert(t1.alive && st.mines.length === nm, 'own truck drives over its own mines safely'); continue; }
    v.x = v.alive && !v.immobile ? v.x : v.x; }
  assert(!road.alive && st.log.some(l => /destroyed by an anti-tank mine/.test(l.msg)), 'enemy truck destroyed by a mine');
  assert(rt.alive && rt.immobile && rt.hp === 100 - G.ENG.mines.tank && st.mines.length === nm - 2, 'enemy tank lost its tracks');
  const at = [rt.x, rt.y]; applyCommand(st, ctx, { team: 'red', type: 'squadMove', groups: [String(rt.squad)], x: route.S[0], y: route.S[1] }); run(5); assert(Math.hypot(rt.x - at[0], rt.y - at[1]) < 0.1, 'and it stays put');
  console.log(`mines: enemy truck destroyed, enemy tank immobilised (${rt.hp} hp)`);
  // a tank driving through the wire flattens a gap in it
  const bt = st.units.find(u => u.kind === 'tank' && u.team === 'blue'), n0 = st.wire.length, wd = Math.atan2(line[2][1] - line[0][1], line[2][0] - line[0][0]) + Math.PI / 2;
  bt.x = line[1][0] - Math.cos(wd) * 15; bt.y = line[1][1] - Math.sin(wd) * 15; bt.layer = 0; bt.facing = wd;
  applyCommand(st, ctx, { team: 'blue', type: 'squadMove', groups: [String(bt.squad)], x: line[1][0] + Math.cos(wd) * 15, y: line[1][1] + Math.sin(wd) * 15 });
  // Check the actual intersection. The route may bend between the start and destination.
  let crossing = null;
  run(60, () => {
    const distance = (bt.x - line[1][0]) * Math.cos(wd) + (bt.y - line[1][1]) * Math.sin(wd);
    if (distance >= 0 && !crossing) crossing = [bt.x, bt.y];
    return !bt.order;
  });
  assert(crossing && Math.hypot(crossing[0] - line[1][0], crossing[1] - line[1][1]) < 5);
  assert(!G.inWire(st, ...crossing) && st.wire.length >= n0, 'tank crushed a gap at its crossing');
  JSON.parse(JSON.stringify(st));
}
// The defender's start (Dec 14): only the supply base; rally posts on roads; troops bought there arrive in a column on the road.
{
  const G = await import('../public/src/sim/game.js'), B = await import('../public/src/sim/bridges.js');
  const st = createGame(map, terrain, { seed: 5, muster: true, prep: 0 }), send = c => applyCommand(st, ctx, { team: 'blue', ...c });
  assert.equal(st.units.filter(u => u.team === 'blue').length, 0, 'the defender starts with nothing');
  st.paused = false; for (let i = 0; i < 20; i++) step(st, ctx); assert.equal(st.winner, null, 'no defeat before buying anything');
  const roads = map.roads.filter(r => !r.bridge && !r.foot && !r.area && r.width >= 4), spot = roads[0].line[Math.floor(roads[0].line.length / 2)];
  send({ type:'rallyPost', x:spot[0], y:spot[1] });
  assert.equal(st.musters.blue.posts.length,0,'defender troops spawn only at the army base');
  const post = st.sides.blue.base;
  for (const item of ['rifle','truck','tank']) send({type:'buy', at:'base', item});
  assert(Math.abs(st.musters.blue.spent - 22) < 1e-9); assert(Math.abs(G.musterLeft(st) - 48) < 1e-9);
  const sq = st.squads.filter(q => q.team === 'blue'); assert.equal(sq.length, 3, 'squad, truck and tank');
  const men = st.units.filter(u => u.squad === sq[0].id); assert(men.every(u => Math.hypot(u.x - post.x, u.y - post.y) < 60), 'the squad is at the head of the column');
  assert.equal(sq[0].formation, 'column');
  const onRoad = u => { const i = terrain.at(u.x, u.y); return i >= 0 && terrain.carRoad[i]; };
  assert(st.units.filter(u => u.team === 'blue' && !u.mounted).filter(onRoad).length >= st.units.filter(u => u.team === 'blue' && !u.mounted).length * 0.7, 'lined up along the road');
  const tank = st.units.find(u => u.kind === 'tank' && u.team === 'blue'); assert(Math.hypot(tank.x - post.x, tank.y - post.y) > 25, 'the tank queues behind the others');
  for (let k = 0; k < 9; k++) send({ type: 'buy', at: 'base', item: 'rifle' }); assert.equal(G.musterBought(st, 'rifle'), G.MAX_EACH, 'at most MAX_EACH');
  send({ type: 'buy', at: 'base', item: 'tank' }); send({ type: 'buy', at: 'base', item: 'tank' }); assert(st.musters.blue.spent <= G.DEFENDER_BUDGET, 'never past the budget');
  assert(st.sides.blue.warehouse && Math.hypot(post.x-st.sides.blue.warehouse.x,post.y-st.sides.blue.warehouse.y)>50);
  JSON.parse(JSON.stringify(st));
  // bridges: a cycle bridge over the Lune takes infantry only; a road bridge over it takes anything
  const ry = 0, m2 = { rivers: [{ kind: 'river', name: 'River Lune', line: [[-500, ry], [800, ry]] }], roads: [], rails: [], bridges: [] };
  m2.bridges.push({ id: 'tc', name: null, kind: 'cycleway', rail: false, width: 2.2, line: [[0, ry - 30], [0, ry + 30]] }, { id: 'tr', name: 'Test Road', kind: 'tertiary', rail: false, width: 2, line: [[300, ry - 30], [300, ry + 30]] });
  const lc = B.luneCrossings(m2); assert.equal(lc.length, 2, 'two Lune crossings');
  assert(lc.find(c => c.ids.includes('tc')).infantryOnly && !lc.find(c => c.ids.includes('tr')).infantryOnly, 'cycle bridge: infantry only; road bridge (even a narrow one): anything');
  const rule = B.bridgeVehicleRule(m2); assert.equal(rule.road({ id: 'tr', kind: 'tertiary', width: 2 }), true); assert.equal(rule.road({ id: 'tc', kind: 'cycleway', width: 2.2, foot: true }), false);
  const info = B.bridgeAt(m2, 0, ry); assert(info && info.infantryOnly && info.crosses === 'River Lune', 'tapping the cycle bridge');
  console.log(`rally posts: ${sq.map(q => q.name).join(', ')} at the post; £${st.musters.blue.spent}M spent; bridge card: ${info.name}, ${info.takes}`);
}
// Invasion (Dec 15): five objectives picked from the candidates, taken in order when no defenders are left in them;
// the clock runs out -> the defenders win; defenders can't walk into the no-entry zone.
{
  const IV = await import('../public/src/sim/invasion.js');
  const st = createGame(map, terrain, { seed: 11, muster: true, prep: 0 }), V = st.invasion;
  assert(V && V.objectives.length === 5, 'five objectives'); V.objectives.forEach((o, k) => { assert.equal(o.n, k + 1); assert(o.pick >= 0 && o.pick < IV.CANDIDATES[k].length && o.name && o.compound && o.poly.length >= 3); });
  const picks = new Set(); for (let s = 1; s <= 40; s++) picks.add(createGame(map, terrain, { seed: s, muster: true, prep: 0 }).invasion.objectives[0].pick); assert(picks.size === IV.CANDIDATES[0].length && picks.size >= 2, 'objective 1 is picked at random');
  assert.equal(createGame(map, terrain, { seed: 3 }).invasion, undefined, 'only in the Invasion games (muster), not the old tests');
  st.paused = false; const send = c => applyCommand(st, ctx, { team: 'blue', ...c });
  const roads = map.roads.filter(r => !r.bridge && !r.foot && !r.area && r.width >= 4), spot = roads[0].line[Math.floor(roads[0].line.length / 2)];
  send({ type: 'buy', at: 'base', item: 'rifle' });
  const men = st.units.filter(u => u.team === 'blue' && u.alive); assert.equal(men.length, 9);
  for (const u of st.units) if (u.team === 'red') { u.x = u.y = -1e6; u.ammo = 0; }
  const red = st.units.find(u => u.team === 'red'), d0 = men[0], sq = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  // objective 1 around the first defender (the others well away from it)
  V.objectives[0].poly = sq(d0.x, d0.y, 30); for (const u of men.slice(1)) { u.x = d0.x + 400; u.y = d0.y; }
  red.x = d0.x + 10; red.y = d0.y; red.building = null; for (const u of men) { u.ammo = 0; }
  for (let i = 0; i < 20 * 15; i++) step(st, ctx);
assert.equal(st.inv.cur, 0, 'equal numbers hold the zone'); assert.equal(st.inv.def, 1); assert.equal(st.inv.att, 1);
  d0.alive = false; d0.hp = 0; for (let i = 0; i < 20 * 5; i++) step(st, ctx); assert.equal(st.inv.cur, 0, 'taken only after holding it');
  for (let i = 0; i < 20 * 6; i++) step(st, ctx); assert.equal(st.inv.cur, 1, 'taken: no defenders left'); assert.equal(st.inv.taken.length, 1);
  assert(st.log.some(l => /Objective 1/.test(l.msg)));
  // no-entry zone: a square just east of a defender; he is sent through it and stops at its edge
  const w = men[1]; for (const u of men.slice(2)) { u.alive = false; } const L = roads[0].line, at = t => [L[0][0] + (L[1][0] - L[0][0]) * t, L[0][1] + (L[1][1] - L[0][1]) * t];
  [w.x, w.y] = at(0.3); w.building = null; w.path = []; w.order = null;
  const goal = at(0.6), path = findPath(terrain, w.x, w.y, goal[0], goal[1], []); assert(path, 'a walk along the road');
  const mid = at(0.45); V.noEntry = [sq(mid[0], mid[1], 12)]; delete ctx._noEntry;
  applyCommand(st, ctx, { team: 'blue', type: 'move', unitIds: [w.id], x: goal[0], y: goal[1] }); assert(w.order, 'he sets off');
  for (let i = 0; i < 20 * 120; i++) { const px = w.x, py = w.y; step(st, ctx); assert(!IV.pointInPoly(w.x, w.y, V.noEntry[0]), 'never inside the no-entry zone'); }
  assert(st.log.some(l => /no-entry/.test(l.msg)), 'he was stopped at its edge');
  send({ type: 'rallyPost', x: mid[0], y: mid[1] }); assert.equal(st.musters.blue.posts.length, 0, 'no rally post in the zone');
  delete ctx._noEntry;
  // the clock
  st.time = V.limit - 0.01; step(st, ctx); assert.equal(st.winner, 'blue', 'time up: the defenders win'); assert(/time/.test(st.winReason));
  JSON.parse(JSON.stringify(st));
  console.log('invasion: objectives ' + V.objectives.map(o => `${o.n} ${o.name} (${o.pick + 1}/${o.of})`).join(', '));
}
// --- track marks (Dec 15, Yusuf): tanks and trucks leave ruts on grass, none on roads ---
{
  const { makeTracks } = await import('../public/src/sim/tracks.js');
  const tr = makeTracks(ctx);
  const farm = map.areas.find(a => a.kind === 'farmland'), xs = farm.poly.map(p => p[0]), ys = farm.poly.map(p => p[1]);
  const y0 = (Math.min(...ys) + Math.max(...ys)) / 2, x0 = Math.min(...xs) + 20;
  const tank = { id: 1, kind: 'tank', alive: true, layer: 0, x: x0, y: y0 }, other = { id: 2, kind: 'tank', alive: true, layer: 0, x: x0, y: y0 + 20 };
  for (let k = 0; k <= 30; k++) { tank.x = x0 + k; other.x = x0 + k; tr.update([tank, other], u => u.id === 1); }
  console.log('track marks after 30 m across a field: %d segments', tr.segs.length);
  assert(tr.segs.length >= 15 && tr.segs.every(q => q.k === 'tank'), 'a tank leaves tracks across a field');
  // a road: no marks
  const ri = terrain.carRoad.findIndex(v => v), [rx, ry2] = terrain.cellCentre(ri % terrain.w, (ri / terrain.w) | 0);
  assert(!tr.softAt(rx, ry2), 'roads take no track marks');
  const n0 = tr.segs.length, truck = { id: 3, kind: 'truck', alive: true, layer: 0, x: rx, y: ry2 };
  tr.update([truck]); truck.x += 2; tr.update([truck]);
  assert.equal(tr.segs.length, n0, 'no marks on the road');
}
// Invasion money (Dec 15): purses, attacker buying during the game, income for holding, bonus per capture, money as tickets.
{
  const G = await import('../public/src/sim/game.js'), IV = await import('../public/src/sim/invasion.js');
  const st = createGame(map, terrain, { seed: 21, muster: true, prep: 0, redArmy: { rifle: 2 } }); st.paused = false;
  assert.equal(st.musters.blue.money, G.DEFENDER_BUDGET); assert(Math.abs(st.musters.red.money - (G.BUDGET - 2)) < 1e-9, 'the attacker\'s opening force comes out of his purse');
  applyCommand(st, ctx, { team: 'red', type: 'buy', at: 'base', item: 'rifle' }); assert(Math.abs(G.musterLeft(st, 'red') - (G.BUDGET - 3)) < 1e-9, 'the attacker buys at his base during the game');
  assert.equal(st.squads.filter(q => q.team === 'red').length, 3);
  const roads = map.roads.filter(r => !r.bridge && !r.foot && !r.area && r.width >= 4), L = roads[0].line, at = t => [L[0][0] + (L[1][0] - L[0][0]) * t, L[0][1] + (L[1][1] - L[0][1]) * t];
  applyCommand(st, ctx, { team:'blue', type:'buy', at:'base', item:'rifle' });
  const blue = st.units.filter(u => u.team === 'blue'), red = st.units.filter(u => u.team === 'red'); for (const u of [...blue, ...red]) { u.ammo = 0; u.at = null; }
  const d0 = blue[0], sq = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  const V = st.invasion; V.objectives[0].poly = sq(d0.x, d0.y, 30); for (const u of red) { u.x = d0.x + 2000; u.y = d0.y; u.building = null; u.path = []; u.order = null; }
  const m0 = st.musters.blue.money; for (let i = 0; i < 20 * 60; i++) step(st, ctx);
  assert(Math.abs(st.musters.blue.money - (m0 + IV.INVASION.income)) < 0.05, `income for holding: ${m0} -> ${st.musters.blue.money}`);
  for (const u of blue) { u.alive = false; u.hp = 0; } const r0 = red[0]; r0.x = d0.x; r0.y = d0.y;
  const a0 = st.musters.red.money; for (let i = 0; i < 20 * 11; i++) step(st, ctx); assert.equal(st.inv.cur, 1); assert(Math.abs(st.musters.red.money - (a0 + IV.INVASION.bonus)) < 1e-6, 'bonus for the capture');
  assert.equal(st.winner, null, 'the defender has nobody left but still has money: still in it');
  for (let k = 0; k < 10; k++) applyCommand(st, ctx, { team: 'red', type: 'buy', at: 'base', item: 'medic' }); assert.equal(G.musterBought(st, 'medic', 'red'), G.MAX_EACH, 'at most MAX_EACH on the map at once');
  st.musters.blue.money = 0.2; step(st, ctx); assert.equal(st.winner, 'red', 'nobody left and no money: lost (money is tickets)');
  JSON.parse(JSON.stringify(st));
  console.log(`invasion money: defender $${st.musters.blue.money}M, attacker $${st.musters.red.money}M; winner ${st.winner} (${st.winReason})`);
}
// Chinook (Dec 17): bought for £50M, 2 pilots + 2 door gunners, 33 seats, 6 + 2 crates (no seats used), flies over
// everything at up to 300 km/h and lands on clear ground; door gunners suppress targets on their own side.
{
  const G = await import('../public/src/sim/game.js'), A = await import('../public/src/sim/air.js');
  assert.equal(G.CATALOGUE.find(c => c.id === 'chinook').cost, 50);
  const st = createGame(map, terrain, { seed: 5, army: { rifle: 2, chinook: 1 } }); st.paused = false;
  for (const u of st.units) if (u.team === 'red') { u.x = u.y = -1e6; u.building = null; u.ammo = 0; }
  const h = st.units.find(u => u.heli), hq = st.squads.find(q => q.id === h.squad), send = c => applyCommand(st, ctx, { team: 'blue', ...c });
  assert(hq.unitIds.length === 5 && A.clearGround(terrain, h.x, h.y), 'crew of 4, parked on clear ground');
  const sq = st.squads.filter(q => q.team === 'blue' && q.type === 'rifle');
  send({ type: 'board', groups: sq.map(q => String(q.id)), truck: h.id });
  let i; for (i = 0; i < 20 * 90 && G.ridersOf(st, h).length < 18; i++) step(st, ctx);
  assert.equal(G.ridersOf(st, h).length, 18); assert.equal(G.seatCap(h), 33); assert.equal(G.freeCrates(st, h), 8, 'crates take no seats');
  const tx = h.x > 0 ? -300 : 300, ty = h.y > 0 ? -300 : 300; const x0 = h.x, y0 = h.y; send({ type: 'squadMove', groups: [String(h.squad)], x: tx, y: ty });
  let top = 0, high = 0, hit = false; const t0 = st.time;
  for (i = 0; i < 20 * 120 && (h.order || h.alt > 0); i++) { step(st, ctx); top = Math.max(top, h.speed); high = Math.max(high, h.alt); if (h.alt > 10) hit ||= st.units.some(u => u.alive && u.team === 'red' && u.targetId === h.id); }
  console.log('Chinook: 18 men aboard, flew %d m in %s s (top %d km/h, %d m up), landed on clear ground %s', Math.round(Math.hypot(tx - x0, ty - y0)), (st.time - t0).toFixed(0), Math.round(top * 3.6), Math.round(high), A.clearGround(terrain, h.x, h.y));
  assert(!h.order && h.alt === 0 && A.clearGround(terrain, h.x, h.y) && top <= A.HELI.speed + 1e-9 && G.ridersOf(st, h).every(r => r.x === h.x && r.y === h.y));
  send({ type: 'unload', groups: [String(h.squad)] }); assert.equal(G.ridersOf(st, h).length, 0, 'everyone out once landed');
  send({ type: 'resupply', groups: [String(h.squad)], loads: Array.from({ length: 8 }, (_, k) => ({ cal: 'l118', ammo: k % 2 ? 'wire' : 'he' })) });
  for (i = 0; i < 20 * 300 && h.run; i++) step(st, ctx);
  assert.equal(h.loads.length, 8, 'a Chinook brings back eight crates');
  assert.equal(G.CATALOGUE.find(c=>c.id==='chinook').section,'Logistics section');
  const groups=[String(h.squad)];
  send({type:'dropCrate',groups});
  const crate=st.crates.at(-1);
  crate.n=7;
  const pickup={type:'airPickup',groups,crate:crate.id};
  send({...pickup,team:'red'});
  assert(!h.run && h.loads.length===7,'only the owning team can order a pickup');
  send(pickup);
  assert(h.run?.retrieve===crate.id);
  send({type:'stop',groups});
  assert(!h.run && st.crates.includes(crate),'cancelling keeps cargo on the ground');
  send(pickup);
  for (i=0;i<20*12 && h.run;i++) step(st,ctx);
  assert.equal(h.loads.length,8);
  assert.equal(h.loads.at(-1).n,7);
  assert(!st.crates.includes(crate),'a partial crate can only be loaded once');
  for (const q of sq) for (const id of q.unitIds) Object.assign(st.units.find(u => u.id === id), { x: -1e6, y: -1e6, order: null, path: [] });   // the riflemen it dropped off have spread out: out of this test
  const red = st.units.find(u => u.team === 'red' && u.alive && !u.kind);
  Object.assign(red, { x: h.x + Math.cos(h.facing + Math.PI / 2) * 150, y: h.y + Math.sin(h.facing + Math.PI / 2) * 150, building: null, floor: 0, layer: 0, hp: 100 });
  const gR = st.units.find(u => u.vehicle === h.id && u.door === 1), gL = st.units.find(u => u.vehicle === h.id && u.door === -1), aR = gR.ammo, aL = gL.ammo;
  for (const g of [gL,gR]) {
    const dx=g.x-h.x, dy=g.y-h.y, c=Math.cos(h.facing), s=Math.sin(h.facing);
    assert(Math.abs(dx*c+dy*s-4.5)<.01 && Math.abs(dy*c-dx*s-g.door*1.85)<.01,'gunner behind cockpit on own side');
  }
  let peak=0;
  for (i = 0; i < 20 * 20 && red.alive; i++) { step(st, ctx); peak=Math.max(peak,red.sup); }
  assert(peak>20 && gR.ammo < aR && gL.ammo === aL, 'the door HMG suppresses its own side only');
  JSON.parse(JSON.stringify(st));
}
console.log('ALL OK');
