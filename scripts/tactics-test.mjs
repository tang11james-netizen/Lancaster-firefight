// Dec 17 (Yusuf): hidden shooters, reported areas and area fire; routes through houses and round places where
// friends fell; near misses; shell smoke; mortars riding in trucks and Chinooks; Go to; Pick up troops.
import assert from 'node:assert/strict';
import { makeFixture, FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap } from '../public/src/sim/osm.js';
import { buildTerrain, findPath, lineOfSight, T } from '../public/src/sim/terrain.js';
import { contact } from '../public/src/sim/reactions.js';
import { INTEL, concealment, freshIntel } from '../public/src/sim/intel.js';
import { createGame, step, applyCommand, notices, shellImpact, smokeCloud, smokeOn, canSee, SMOKE, SHAKE, ART, rearSeats, freeCrates, ridersOf, seatsTaken, TRUCK } from '../public/src/sim/game.js';
import { pickupGroups, goToPlaces } from '../public/src/sim/operations.js';

const map = osmToGameMap(makeFixture(), FIXTURE_BBOX), terrain = buildTerrain(map), ctx = { map, terrain };
const run = (s, sec) => { for (let i = 0; i < sec * 20; i++) step(s, ctx); };
function pair(seed = 3) {
  const s = createGame(map, terrain, { seed, army: { rifle: 1 }, redArmy: { rifle: 1 } });
  const [a, b] = ['blue', 'red'].map(team => s.units.find(u => u.team === team));
  s.units = [a, b]; s.paused = false;
  return [s, a, b];
}
const clearRun = (L = 120) => { for (let i = 0; i < terrain.type.length; i += 7) { if (terrain.type[i] !== T.OPEN) continue; const [x, y] = terrain.cellCentre(i % terrain.w, (i / terrain.w) | 0), j = terrain.at(x + L, y);
  if (j >= 0 && terrain.type[j] === T.OPEN && lineOfSight(terrain, x, y, 1.5, x + L, y, 0.5, []).clear) return [x, y]; } };
const openCell = () => { for (let i = 0; i < terrain.type.length; i++) if (terrain.type[i] === T.OPEN) { const x = i % terrain.w, y = (i / terrain.w) | 0; if (x > 40 && y > 40) return terrain.cellCentre(x, y); } };

// 1. A hidden shooter is not given away by one shot; firing a lot close by does it. In the open one burst does.
{
  const [s, a, b] = pair();
  const bi = map.buildings.findIndex(B => B.levels >= 1); const bb = map.buildings[bi];
  Object.assign(b, { x: bb.poly[0][0], y: bb.poly[0][1], building: bi, floor: 0, path: [], lastShot: 0 });
  b.conc = concealment(terrain, b);
  assert(b.conc >= 0.6, 'in a building: well hidden');
  s.time = 10; b.lastShot = 10; b.flash = 1; b.flashT = 10;
  Object.assign(a, { facing: Math.atan2(b.y - a.y, b.x - a.x) + Math.PI });   // looking away: only the shots can give him away
  assert(!notices(s, a, b, 150), 'one shot from a window at 150 m does not show where he is');
  b.flash = 6; assert(notices(s, a, b, 80) && !notices(s, a, b, 150), 'after several shots, close watchers pick him out');
  Object.assign(b, { building: null, conc: 0, flash: 1 });
  assert(notices(s, a, b, 150), 'a man firing in the open is seen at once');
}
// 2. Being shot at gives a rough area to the whole side, not the shooter's position; idle men fire into it.
{
  const [s, a, b] = pair(4);
  const [x, y] = clearRun();
  Object.assign(a, { x, y, building: null, facing: 0, ammo: 210, order: null, path: [] });
  Object.assign(b, { x: x + 120, y, building: null, ammo: 0, conc: 0.6, order: null, path: [] });
  contact(s, a, b);
  const area = freshIntel(s, 'blue')[0];
  assert(area && area.r > 10, 'reported as an area');
  assert(Math.hypot(area.x - b.x, area.y - b.y) <= 45 && (area.x !== b.x || area.y !== b.y), 'a guess near him, not his exact spot');
  b.x += 2000;   // he has gone; the report stays
  const before = a.ammo; run(s, 12);
  assert(a.ammo < before && a.lastImpact && Math.hypot(a.lastImpact.x - area.x, a.lastImpact.y - area.y) <= area.r + 1, 'fires into the reported area');
  run(s, INTEL.keep + 4); const quiet = a.lastShot; run(s, 6);
  assert.equal(a.lastShot, quiet, 'stops when the report is old');
}
// 3. Through houses (in one door, out the other) and round marked danger.
{
  const B = map.buildings.map((b, i) => ({ b, i })).find(({ b }) => b.poly.length >= 4);
  const xs = B.b.poly.map(p => p[0]), ys = B.b.poly.map(p => p[1]), cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const sx = Math.min(...xs) - 6, tx = Math.max(...xs) + 6;
  const len = p => p.reduce((a, q, k) => a + (k ? Math.hypot(q[0] - p[k - 1][0], q[1] - p[k - 1][1]) : 0), 0);
  const round = findPath(terrain, sx, cy, tx, cy, []), thru = findPath(terrain, sx, cy, tx, cy, [], { through: true });
  assert(round && thru && thru.some(p => terrain.type[terrain.at(p[0], p[1])] === T.BUILDING) && len(thru) < len(round), 'a route may go through a building (shorter than round it)');
  assert(!round.some(p => terrain.type[terrain.at(p[0], p[1])] === T.BUILDING), 'not unless asked');
  const [ox, oy] = openCell(), straight = findPath(terrain, ox, oy, ox + 120, oy, []);
  const mid = straight[Math.floor(straight.length / 2)], avoid = [{ x: mid[0], y: mid[1], r: 25, w: 10 }];
  const bent = findPath(terrain, ox, oy, ox + 120, oy, [], { avoid });
  const close = p => Math.min(...p.map(q => Math.hypot(q[0] - mid[0], q[1] - mid[1])));
  assert(close(bent) > close(straight) + 5, 'a route keeps away from where a friend fell');
}
// 4. A near miss beyond the blast still makes men duck and spoils their aim; shell smoke is big and lasts.
{
  const [s, a] = pair(5);
  const [x, y] = openCell(); Object.assign(a, { x, y, building: null, sup: 0 });
  const B = ART.l118.blast;
  shellImpact(s, ctx, { x: x + B.sup * 1.5, y, wpn: 'l118', ammo: 'he', team: 'red', by: 'test' });
  assert(a.alive && a.hp === 100 && a.sup > 5 && a.shaken > s.time, 'near miss: unhurt, suppressed, shaky aim');
  assert(SHAKE.aim < 1);
  shellImpact(s, ctx, { id: 99, x, y: y + 300, wpn: 'l118', ammo: 'smoke', team: 'red', by: 'test' });
  const c = s.smoke.find(k => k.id === 99), at = t => smokeCloud(c, t), thick = t => smokeOn([c], t, c.x - 200, c.y, c.x + 200, c.y);
  const t0 = s.time;
  assert(at(t0 + 3).r < at(t0 + 60).r && at(t0 + 60).r < at(t0 + 150).r, 'shell smoke spreads slowly');
  assert(thick(t0 + 3) > SMOKE.block * 2.5, 'at first: tiny and so thick nothing shows through');
  assert(thick(t0 + 30) >= SMOKE.block && thick(t0 + 30) < thick(t0 + 3), 'still a screen after 30 s, but thinner');
  assert(thick(t0 + 170) < SMOKE.block && thick(t0 + 170) > SMOKE.block * 0.3, 'one old shell only dims the view');
  const fog = [0, 1, 2, 3].map(k => ({ ...c, id: 200 + k, x: c.x + (k - 1.5) * 25 }));
  assert(smokeOn(fog, t0 + 170, c.x - 200, c.y, c.x + 200, c.y) >= SMOKE.block, 'several shells together: a lingering fog');
  // in the smoke: a man firing shows as a flash to watchers in clear air, but he can't see out
  const [s2, w, f] = pair(8), [ox, oy] = clearRun(160);
  Object.assign(w, { x: ox, y: oy, building: null, facing: 0, path: [] }); Object.assign(f, { x: ox + 150, y: oy, building: null, facing: Math.PI, path: [], lastShot: -99 });
  s2.time = 20; s2.smoke = [{ id: 1, x: ox + 140, y: oy, t0: 15, wind: 0, team: 'blue', size: 1.7, shell: true }];
  assert(!canSee(terrain, w, f, s2), 'nobody seen inside the smoke');
  f.lastShot = s2.time - 0.5;
  assert(canSee(terrain, w, f, s2), 'his muzzle flash is seen from clear air');
  w.lastShot = s2.time - 0.5;
  assert(!canSee(terrain, f, w, s2), 'from inside the smoke he sees nothing out, not even a flash');
}
// 5. Mortars ride in trucks and Chinooks (the mortar takes one crate's space); Pick up troops; Go to.
{
  const s = createGame(map, terrain, { seed: 6, muster: true, prep: 0 }); s.paused = false;
  const send = c => applyCommand(s, ctx, { team: 'blue', ...c });
  for (const item of ['m252', 'truck', 'chinook']) send({ type: 'buy', at: 'base', item });
  const mortar = s.squads.find(q => q.kind === 'mortar'), tube = s.units.find(u => u.id === mortar.tube);
  const truck = s.units.find(u => u.kind === 'truck' && !u.heli), heli = s.units.find(u => u.heli);
  assert(mortar && truck && heli, 'bought a mortar section, a truck and a Chinook');
  run(s, 30);
  const opts = pickupGroups(s, truck, 'blue');
  const mopt = opts.find(g => g.key === String(mortar.id));
  assert(mopt && mopt.tube === tube.id, 'Pick up troops offers the mortar section with its mortar');
  assert(opts[0].base, 'troops idling at the army base come first');
  send({ type: 'board', groups: [String(mortar.id)], truck: truck.id });
  assert.equal(rearSeats(truck), TRUCK.seats - TRUCK.crateSeats, 'the mortar takes one crate space in the truck');
  run(s, 60);
  assert.equal(ridersOf(s, truck).length, 9, 'the whole section is aboard');
  assert(tube.mounted && tube.x === truck.x && tube.deploy === 'carried', 'the mortar rides along');
  assert.equal(seatsTaken(s, truck), 9, 'the mortar is cargo, not a passenger');
  send({ type: 'unload', groups: [String(truck.squad)] }); run(s, 1);
  assert(!tube.mounted && tube.ride == null && !(truck.tubes || []).length, 'out again: the gunner has the mortar');
  run(s, 30); assert.equal(tube.deploy, 'ready', 'set up where they got out');
  // the Chinook: Pick up troops, the mortar in a crate space
  const f0 = freeCrates(s, heli);
  send({ type: 'pickupSoldiers', truck: heli.id, group: String(mortar.id) });
  assert.equal(freeCrates(s, heli), f0 - 1, 'the mortar takes a crate space in the Chinook');
  run(s, 120);
  assert(ridersOf(s, heli).length === 9 && tube.mounted, 'mortar section collected by the Chinook');
  // Go to: the truck waits at an objective
  const places = goToPlaces(s, 'blue'); assert(places.some(p => p.id === 'base') && places.some(p => p.id.startsWith('obj-')), 'Go to lists the base and objectives');
  const obj = places.find(p => p.id === 'warehouse') || places.find(p => p.id === 'base');   // (the fixture map is too small for the real objectives)
  assert(Math.hypot(truck.x - obj.x, truck.y - obj.y) > 60);
  send({ type: 'goTo', trucks: [truck.id], dest: obj.id });
  assert(truck.idleAt?.id === obj.id && truck.order, 'on its way to wait at ' + obj.name);
  run(s, 240);
  assert(!truck.order && Math.hypot(truck.x - obj.x, truck.y - obj.y) < 60, 'waiting at ' + obj.name);
  send({ type: 'goTo', trucks: [heli.id], dest: 'base' });
  assert(heli.idleAt?.id === 'base' && heli.order, 'the Chinook flies to the army base to wait');
}
console.log('Hidden shooters, reported areas and area fire, through houses, danger avoided, near misses, shell smoke, mortars in vehicles, Pick up troops and Go to OK');
