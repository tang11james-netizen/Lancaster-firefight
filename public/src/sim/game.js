import { HASCO, SUPPLIES, PER_METRE, wallRun, climbStep, offset, local, supported } from './fortifications.js';
// Authoritative game simulation. No DOM, no rendering: the same module can run in a
// Node/WebSocket server later. All game state is plain JSON (serialisable snapshot);
// players change it only by sending commands through applyCommand().
import { SMALL } from './smallmap.js';
import { assaultStep, assaultCommand } from './assault.js';
import { medicalCommand, medicalStep, cancelRescue, shotCasualty, shelteredShot } from './rescue.js';
import { DRONE_START } from './drone.js';
import { setupInvasion, invasionStep, noEntryBefore, noEntryAfter, inNoEntry, inNoPlayer, inNoAttack, inRally, closeCells, roleTeam, ATTACKER_BASE, frozen, inPrep } from './invasion.js';
import { STOREY_HEIGHT, makeProjection, pointInPoly } from './osm.js';
import { luneCrossings } from './bridges.js';
import { syncTraps, syncBarriers, wireCell, BAG_COST, trapCell, T, CELL, DECK_HEIGHT, findPath, groundLayer, lineOfSight, coverAt, VEH_SPEED, vehSpeedAt, vehPassable, roadCentre } from './terrain.js';

import { DEFENDER_LIMIT, OBJECTIVE_LIMIT, deploymentSize, defenderCount, objectiveRoom, fitsDrop, enforceCapacity } from './capacity.js';
import { firstObjectiveSetup, setupGround, layoutAtObjective } from './setup.js';
import { setupScenario, scenarioStep, scenarioRules, scenarioSpot, scenarioCommand, holdsFire, ambushBonus } from './scenarios.js';
import { attacking, openingDeployment, captured, baseAt, roadPin, supplySites, closest } from './attack.js';
import { inZone as inObjective } from './zones.js';
import { dropArea } from './areas.js';
import { createMission, moveRoutePoint, missionDest, cancelMission, leaveMission, missionStep } from './missions.js';
import { truckPath } from './access.js';
import { useCombat } from './objdefence.js';
import { TRAFFIC, TANK_WATCH, vehicleSize as size3, freeSpot, others, inTheWay, touching, standing, sideRoom, bodyFits, untangle, logistics as isLogistics, spotTanks, tankAvoid, towardsTank } from './traffic.js';
import { storeStep } from './stores.js';
import { rotateWatch } from './withdrawal.js';
import { contact, notifySquad, updatePressure, replying, react, respondTogether } from './reactions.js';
import { aimMult, reactMult, reloading, spend, steadyAim, friendInLine, claimed, fsmStep, NPC } from './npc.js';
import { concealment, markShot, shotReveal, INTEL, report } from './intel.js';
import { startDefender, defenderStep } from './defender.js';
import { recordLosses, divert } from './advance.js';
import { setupAI, aiStep, aiEntries } from './redai.js';
import { armourStep, fleeIndoors, depthTowards, WINDOW } from './armour.js';
import { HELI, doorPosition, aloft, crateSlots, landingSpot, heliMove } from './air.js';
import { buildStock, inUse, idleTruck, runPlans, runRescues, planCommand, dispatch, passengerOrder, tripStep, cancelTrip, goTo } from './operations.js';
import { CRAM, SHELL_PRICE, SHELTER, holdsFixedPost, breach, damageBuilding, fieldStep, opening, refill, sendRunner, supplyNearby, takeCover } from './field.js';

export const TICK = 1 / 20;          // fixed simulation step (s)
const SPEED = 1.7;                   // walking speed on open ground (m/s)
const STAIRS_TIME = 3;               // seconds per storey
const BASE_RANGE = 180;
export const RANGE_PER_FLOOR = 6;
// Weapon stats (rough, modelled on small-arms classes in Firefight's weapon files).
// interval: seconds between shots (an LMG "shot" is a short burst); acc: base hit chance at point blank;
// dmg: hp per hit; sup: suppression dealt (hit or near miss); rounds per magazine-load carried.
export const WEAPONS = {
  rifle: { name: 'Rifle', interval: 1.7, range: 180, acc: 0.6, dmg: 34, sup: 14, rounds: 90, burst: 1, snd: 'rifle' },
  lmg:   { name: 'LMG',   interval: 0.55, range: 240, acc: 0.38, dmg: 22, sup: 12, rounds: 300, burst: 4, snd: 'lmg' },
  smg:   { name: 'SMG',   interval: 0.9, range: 80, acc: 0.55, dmg: 26, sup: 9, rounds: 120, burst: 3, snd: 'smg' },
  // US Army rifle squad (c. 2023): M4A1 carbine, M249 light machine gun, M110A1 marksman rifle
  carbine: { name: 'M4A1 carbine', interval: 1.1, range: 210, acc: 0.6, dmg: 34, sup: 12, rounds: 210, burst: 1, snd: 'rifle' },
  m249:  { name: 'M249 light machine gun', interval: 0.5, range: 260, acc: 0.38, dmg: 24, sup: 14, rounds: 600, burst: 4, snd: 'lmg' },
  // weapons squad (Dec 17): M240 medium machine gun, 7.62 mm, belt fed. Longer reach than the M249. My numbers.
  m240:  { name: 'M240 machine gun', interval: 0.5, range: 600, acc: 0.38, dmg: 30, sup: 18, rounds: 800, burst: 5, snd: 'lmg' },
  door:  { name: 'Door HMG', interval: 0.55, range: 600, acc: 0.075, dmg: 50, sup: 27, rounds: 1200, burst: 6, snd: 'lmg' },
  dmr:   { name: 'M110A1 marksman rifle', interval: 2.2, range: 330, acc: 0.78, dmg: 48, sup: 14, rounds: 100, burst: 1, snd: 'rifle' },
  // marksman (sniper) team: M2010 .300 Win Mag bolt-action rifles, scoped, very accurate a long way out
  sniper: { name: 'M2010 sniper rifle', interval: 3.5, range: 900, acc: 0.92, dmg: 90, sup: 20, rounds: 60, burst: 1, snd: 'rifle' },
  // the tank's 7.62 mm machine gun, mounted beside the main gun (it points where the turret points)
  // Heavy machine gun position (Dec 16): an M2 .50 cal on a tripod, long reach and heavy suppression. My numbers.
  hmg:   { name: 'M2 .50 cal heavy machine gun', interval: 0.6, range: 1000, acc: 0.4, dmg: 60, sup: 26, rounds: 900, burst: 5, snd: 'lmg' },
  coax:  { name: 'M240 coaxial machine gun', interval: 0.45, range: 600, acc: 0.42, dmg: 30, sup: 16, rounds: 6000, burst: 5, snd: 'lmg' },
};
// M1A2 Abrams (sizes and turret speed from the RUW mod's vehicle file: hull 7.7 x 3.1 m, turret 360 degrees in 15 s).
// The crew sees out of the turret's sights: its view zone is the turret's 120 degree arc, out to 500 m. An enemy
// outside it needs a moment to be handed to the gunner, then the turret has to swing round before it can fire.
export const TANK = { name: 'M1A2 Abrams', len: 7.7, wid: 3.7, eye: 2.6, view: 500, hullTurn: 0.75, turretTurn: Math.PI * 2 / 15, react: 1.5, accel: 2.5, brake: 5, shells: 40 };
// 120 mm main gun, high-explosive (multi-purpose) rounds: one every 7 s; kills within ~6 m, wounds to 10 m,
// suppresses everyone within 25 m. Walls give little shelter from a round that hits the building you are in.
const MAIN = { every: 7, min: 20, max: 1500, kill: 6, wound: 10, sup: 25 };
const TANK_NOISE = { still: 60, sneak: 150, normal: 300, hurry: 500 };
const TANK_PACE = { sneak: 0.45, normal: 1, hurry: 1.3 };
export const isTank = u => u && u.kind === 'tank';
// Towed sections borrow an idle supply truck only for movement.
export const GUN = { name: 'L118 105 mm Light Gun', tow: 'M1083 MTV', len: 7, wid: 2.5, gunLen: 6.1, gunWid: 2.0, eye: 2,
  hullTurn: 0.9, accel: 2.5, brake: 5, emplace: 20, limber: 10, lay: 6, traverse: 0.35, every: 7.5, slowest: 10, minRange: 200, maxRange: 11500,
  shells: 36, minR: 10, maxR: 100, rounds: [3, 6, 12], crew: 6, need: 4, spot: 600 };
export const GUN_CREW = [{ role: 'Section Chief', rank: 'SSgt' }, { role: 'Gunner', rank: 'Sgt' }, { role: 'Assistant Gunner', rank: 'Cpl' }, { role: 'Ammunition Team Chief', rank: 'Spc' },
  { role: 'Cannoneer', rank: 'Spc' }, { role: 'Cannoneer', rank: 'Pfc' }];
// A medium mortar section: 9 men on foot carrying the mortar, its rounds and their rifles. The forward
// observer can spot for the mortar like anyone else who sees the target.
export const MORTAR_CREW = [{ role: 'Section Sergeant', rank: 'SSgt' }, { role: 'Squad Leader', rank: 'Sgt' }, { role: 'Gunner', rank: 'Cpl' }, { role: 'Assistant Gunner', rank: 'Spc' },
  { role: 'Ammunition Bearer', rank: 'Pfc' }, { role: 'Ammunition Bearer', rank: 'Pfc' }, { role: 'Ammunition Bearer', rank: 'Pvt' }, { role: 'Forward Observer', rank: 'Sgt' }, { role: 'Radio Operator', rank: 'Spc' }];
// Game balance only. The same footprint drives the map overlay and the seeded simulation.
export function missionArea(u, m) {
  const [x, y] = gunSpot(u), dx = m.x - x, dy = m.y - y, d = Math.hypot(dx, dy);
  const field = u.wpn === 'l118', corrected = !!m.spotter && (!field || !!m.landed);
  const km = d / 1000;
  const spread = corrected ? m.r + (field ? 8 * km : 0) : m.r + 30 + 30 * km;
  const across = field ? m.r + (spread - m.r) / (1 + km * 0.65) : spread;
  return { spread, across, angle: Math.atan2(dy, dx), corrected };
}
// A 105 mm high-explosive shell landing. In the open: kills close in, wounds out to `wound` m, suppresses out to `sup` m.
// A shell through a roof pins everyone in that building (the top floor gets the worst of it); other buildings
// shelter well.
export const HE105 = { kill: 6, wound: 18, sup: 45, house: 9 };
export const SHAKE = { reach: 2, time: 10, sup: 30, aim: 0.55 };
// Dec 17 (Yusuf): shells and mortar bombs suppress men on the top floor much more (only a roof over them), and men in
// the open even more. Ground floors with storeys above are best. Multiplies the suppression a shell causes.
// Dec 17 (Yusuf): fixed heavy machine gun and sniper posts look out of a window and can be shot there, except while
// they reload (down behind the wall) or once the fire on them is overwhelming (sup over `hide`: they stop shooting and
// stay down until it falls to `back`). Down behind the wall nobody can see or shoot them. Shells landing round them
// spoil their aim far more than other men's (`shaken`). Numbers are my picks.
export const POST = { hide: 85, back: 45, shaken: 0.25 };
export const postMan = (s, u) => !u.kind && !u.mounted && (!!u.fixed || ((u.weapon === 'hmg' || u.weapon === 'sniper') && holdsFixedPost(s, u)));
export const SHELL_SUP = { open: 1.5, top: 1.6, middle: 0.8, ground: 0.5 };
export function shellExposure(ctx, o) {
  if (o.building == null) return SHELL_SUP.open;
  const levels = Math.max(1, ctx.map.buildings[o.building]?.levels || 1), f = o.floor || 0;
  return f >= levels - 1 ? (levels > 1 ? SHELL_SUP.top : 1) : f === 0 ? SHELL_SUP.ground : SHELL_SUP.middle;
}   // near misses (Dec 17): felt out to 2x the suppression radius, aim x0.55 for 10 s
// The indirect-fire weapons a section can have. towed: drives behind an M1083 MTV truck (gun.js vehicle rules); otherwise the men
// carry it and set it up where they stop. Ranges in m, every = seconds per round (sustained), emplace / limber in s,
// traverse in rad/s, blast radii in m and power (1 = 105 mm), smoke = smoke cloud size, standby = rounds kept ready at
// the weapon, pallet = rounds a supply truck brings, need = men to work it at full speed, flight = time of flight (Dec 16: artillery crates hold twice the shells, Yusuf)
// [s at 0 m, m/s]. Rough figures for each weapon (the numbers are game picks, not doctrine).
export const ART = {
  cram: { name: 'C-RAM', short: 'C-RAM', cal: 'C-RAM', towed: true, emplace: 15, limber: 10, need: 2, standby: CRAM.capacity, pallet: CRAM.capacity },
  l118: { name: 'L118 105 mm Light Gun', short: 'L118 105 mm', cal: '105 mm', towed: true, minRange: 200, maxRange: 11500, every: GUN.every, emplace: 20, limber: 10, lay: 6, traverse: 0.35,
    minR: 10, maxR: 100, blast: { ...HE105, power: 1 }, smoke: 1.7, crater: 1, standby: 10, pallet: 48, need: 4, flight: [2, 320] },
  m252: { name: 'M252 81 mm medium mortar', short: 'M252 81 mm mortar', cal: '81 mm', towed: false, minRange: 80, maxRange: 5900, every: 4, emplace: 12, limber: 0, lay: 4, traverse: 1,
    minR: 8, maxR: 80, blast: { kill: 4, wound: 13, sup: 32, house: 6, power: 0.85 }, smoke: 1.3, crater: 0.75, standby: 24, pallet: 144, need: 3, flight: [6, 200] },
};
export const artOf = u => ART[(u && u.wpn) || 'l118'];
// The gun (or mortar tube) unit a group fires with: a gun section's first unit, a mortar section's tube.
export const gunOfGroup = (state, g) => !g ? null : g.kind === 'gun' ? state.units.find(v => v.id === g.unitIds[0]) || null : g.kind === 'mortar' ? state.units.find(v => v.id === g.tube) || null : null;
// Gunners retain their carbines. Apply the armour aspect multiplier to vsArmour
// for tanks. An RPG-7 uses damage only, bypassing the instant kill roll.
export const AT = {
  rpg7: { name: 'RPG-7', short: 'RPG-7', rounds: 5, every: 7, min: 15, max: 500, acc: 0.76, kill: 3, wound: 7, sup: 16, vsArmour: 0.4, speed: 250 },
  javelin: { name: 'FGM-148 Javelin', short: 'Javelin', rounds: 3, every: 20, min: 65, max: 2500, acc: 0.95, kill: 3.5, wound: 8, sup: 18, vsArmour: 1.05, speed: 140 },
};
// Dec 17 (Yusuf): tank armour. The front is thick and sloped: an anti-tank round or tank shell that strikes it will
// usually glance off (`ricochet`) and burst somewhere else. The sides and the rear are the weak spots: a hit there
// destroys the tank `kill` of the time, and otherwise does `dmg` times the weapon's usual damage. Facing is the hull's
// (not the turret's): front within `frontArc` of the nose, rear within `rearArc` of the tail.
// Hit chance falls with range (to `far` of the weapon's at its maximum range) and falls again when the vehicle is on
// the move (`moving`; the Javelin's seeker follows a moving target better). Numbers are my picks.
export const ARMOUR = { frontArc: 0.87, rearArc: 0.79, ricochet: 0.7, kill: { side: 0.75, rear: 0.9 }, dmg: { front: 0.6, side: 1.3, rear: 1.6 },
  far: 0.25, moving: 0.55, movingJavelin: 0.75, glance: [15, 45], burst: { kill: 3, wound: 7, sup: 14 } };
export const MAIN_AT = { short: '120 mm round', vsArmour: 0.9, acc: 0.9, max: 2400 };   // the tank's gun fired at another vehicle
export function aspectOf(v, x, y) {
  const a = angDiff(Math.atan2(y - v.y, x - v.x), v.facing || 0);
  return a <= ARMOUR.frontArc ? 'front' : a >= Math.PI - ARMOUR.rearArc ? 'rear' : 'side';
}
// The chance an anti-tank round (or a tank's gun) hits a vehicle at range d.
export function atHitChance(A, d, tgt, shooterMoving = false) {
  let p = A.acc * (1 - (1 - ARMOUR.far) * Math.min(1, d / A.max) ** 1.3);
  if (A===AT.rpg7 && tgt.heli) p=Math.max(p,.8);
  if ((tgt.path?.length && tgt.order) || tgt.speed>1)
    p *= A===AT.rpg7 ? (tgt.heli ? .45 : .25) : A===AT.javelin ? ARMOUR.movingJavelin : ARMOUR.moving;
  if (shooterMoving) p *= 0.8;
  return p;
}
// A round that has struck a vehicle. Soft vehicles go with one hit. A tank: glance off the front (burst elsewhere), or
// be knocked out / damaged by a side or rear hit. Returns true when the round was spent on the vehicle.
export function armourStrike(state, ctx, u, A, tgt, alive) {
  const name = A.short;
  if (tgt.kind !== 'tank') { tgt.hp = 0; } else {
    const side = aspectOf(tgt, u.x, u.y);
    if (side === 'front' && rng(state) < ARMOUR.ricochet) {   // glances off: bursts somewhere off to one side
      const inA = Math.atan2(tgt.y - u.y, tgt.x - u.x), out = inA + (rng(state) < 0.5 ? -1 : 1) * (0.5 + rng(state) * 0.7), r = ARMOUR.glance[0] + rng(state) * (ARMOUR.glance[1] - ARMOUR.glance[0]);
      const gx = tgt.x + Math.cos(out) * r, gy = tgt.y + Math.sin(out) * r;
      state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'cannon', ax: tgt.x, ay: tgt.y, bx: gx, by: gy, team: u.team, snd: 'ricochet', ttl: 0.3 });
      blastEffect(state, { id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', big: true, ax: gx, ay: gy, bx: gx, by: gy, team: u.team, snd: 'shell', ttl: 0.8 + r / 300, show: 0.8 });
      state.log.push({ team: u.team, t: state.time, msg: `${u.name}'s ${name} glanced off the front of ${tgt.name}` });
      burstAt(state, ctx, u, gx, gy, ARMOUR.burst, alive, `a ${name} that glanced off ${tgt.name}`);
      return;
    }
    if (A!==AT.rpg7 && side !== 'front' && rng(state) < ARMOUR.kill[side]) tgt.hp = 0;
    else { tgt.hp -= 100 * A.vsArmour * ARMOUR.dmg[side]; if (side !== 'front' && rng(state) < 0.4) { tgt.immobile = true; tgt.path = []; tgt.order = null; } }
    if (tgt.hp > 0) state.log.push({ team: tgt.team, t: state.time, msg: `${tgt.name} was hit in the ${side} by ${A===AT.rpg7 ? 'an' : 'a'} ${name} (${Math.round(tgt.hp)} hp left)` });
  }
  if (tgt.hp <= 0) { tgt.alive = false; tgt.hp = 0; tgt.order = null; tgt.path = []; lostVehicle(state, tgt); u.morale = Math.min(100, u.morale + 8);
    const side = tgt.kind === 'tank' ? aspectOf(tgt, u.x, u.y) : null;
    state.log.push({ team: tgt.team, t: state.time, msg: `${tgt.name} was destroyed${side && side !== 'front' ? ` (${side} hit)` : ''}` }); }
}
// A burst in the open (a round that glanced off armour or missed): hurts and pins men close by.
function burstAt(state, ctx, u, bx, by, B, alive, what) {
  for (const o of alive) {
    if (!o.alive || isVehicle(o) || o.mounted || aloft(o)) continue; const dist = Math.hypot(o.x - bx, o.y - by); if (dist > B.sup) continue;
    o.sup = Math.min(100, o.sup + 50 * (1 - dist / B.sup) * (o.building != null ? 0.4 : 1));
    if (o.building != null || dist >= B.wound || !canKill(state, u, o)) continue;
    const dmg = (dist < B.kill ? 90 : 35) * (1 - dist / B.wound) * (1 - coverAt(ctx.terrain, o.x, o.y) * 0.5);
    o.hp -= dmg; o.morale -= 10;
    if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; state.log.push({ team: o.team, t: state.time, msg: `${o.name} was killed in an explosion` });
      for (const q of alive) if (q.alive && q.team === o.team && Math.hypot(q.x - o.x, q.y - o.y) < 15) q.morale -= 14; }
  }
}
// The smoke a rocket or missile leaves along its flight (Dec 17): drifts and fades over a few seconds.
const trailEffect = (state, ax, ay, bx, by, team, fly) => state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'trail', ax, ay, bx, by, team, fly: Math.min(1.5, fly), ttl: 4 + Math.min(1.5, fly), life: 4 + Math.min(1.5, fly) });
// Grenade launcher (Dec 17, Yusuf): every rifle squad's grenadier has an M320 under his carbine, with 1 high-explosive
// grenade and 4 smoke grenades, fired accurately (miss err[0] + err[1] per metre) from `min` (the HE arms) to `range`.
// HE goes at enemies he can see in a building (through the window) or bunched up; smoke where he is told (beyond
// throwing range) or, for the attacking AI, onto the defenders' windows. Numbers are my picks.
export const GL = { name: 'M320', short: 'M320 grenade', he: 1, smoke: 4, min: 20, range: 200, err: [0.6, 0.01], speed: 76, every: 4,
  kill: 3, wound: 6, sup: 12 };
// Medics: each walks to the nearest wounded man of his side within `range` m (when he isn't under orders to move or
// pinned down), and patches him up at `rate` hp a second, as far as `cap` hp (no-one is good as new in the field).
export const MEDIC = { range: 40, rate: 4, cap: 80, reach: 2.2 };
const GUN_PACE = { sneak: 0.45, normal: 1, hurry: 1.25 };
const GUN_NOISE = { still: 30, sneak: 90, normal: 180, hurry: 300 };
export const isGun = u => u && u.kind === 'gun';
export const APC = { seats:9, name:'Armoured personnel carrier' };
export const isVehicle = u => u && (u.kind === 'tank' || u.kind === 'gun' || u.kind === 'truck');
// --- Sides and supply ---
// Each side has a role and a supply base: the defenders' at Lancaster University, the attackers' in Morecambe (Dec 15).
// A base has unlimited ammunition (and construction supplies, for later). Supply trucks drive there, load a pallet
// of 105 mm HE or smoke shells, drive back and set it down as a crate within SUPPLY.dropRange of a gun; the gun
// crew carry shells from the crate to the gun (SUPPLY.carry per trip), keeping at most SUPPLY.standby of each kind ready.
// A truck that is shot up (ambushed) is lost with its load.
// Yusuf (Dec 15, Invasion): the attackers' base is in Morecambe (the area he drew in red, west edge of the map), the
// defenders' at Lancaster University (south edge). Before that (Dec 14) the defenders' base was on the A6 at Slyne.
// Dec 17 (Yusuf, IMG_0347): the map's south edge moved up past the university roundabout, so the army base and the
// supply warehouse moved up to the spots he marked (snapped to the nearest road).
export const WAREHOUSE = { lat: 54.01686, lon: -2.79253, name: 'Supply warehouse' };
export const BASES = { defender: { lat: 54.01654, lon: -2.79391, name: 'Army base' }, attacker: { lat: ATTACKER_BASE.lat, lon: ATTACKER_BASE.lon, name: 'Attacker supply base (Morecambe)' } };
// The M1083 MTV (Medium Tactical Vehicle) cargo truck: shell pallets for the guns, and up to `seats` soldiers (two rifle
// squads, my pick) who climb in and get out where it stops.
// Dec 16 (Yusuf): one fixed driver, and two front seats for passengers as well as the 18 in the back.
export const TRUCK = { name: 'M1083 MTV truck', seats: 18, front: 2, crateSeats: 6, boardR: 6, len: 7, wid: 2.5, eye: 2.4, hullTurn: 0.8, accel: 2, brake: 4.5, load: 15, unload: 10, pallet: 48, armour: 0.5 };
export const SUPPLY = { dropRange: 40, crateRange: 60, carry: 2, standby: 10, handle: 3, baseR: 35 };
const TRUCK_PACE = { sneak: 0.45, normal: 1, hurry: 1.3 };
// Engineers share a single stores type for walls, wire and shelters.
export const ENG = {
  traps: { name:'tank traps', crate:10, carry:1, dig:12 },
  supplies: { name:'supplies', crate:SUPPLIES },
  sandbags: { name:'sandbag walls', supply:'supplies', coil:6, rate:.6, slow:.3, reach:.9 },
  wire: { name:'barbed wire', supply:'supplies', coil:15, rate:.4, slow:.12, reach:1.3 },
  hasco: { name:'HASCO walls', supply:'supplies', cost:HASCO.cost, carry:1, dig:32 },
  mines: { name: 'anti-tank mines', crate: 20, carry: 2, gap: 6, dig: 20, tank: 60 },
  shelter: { name:'indirect fire shelters', supply:'supplies', carry:1, ...SHELTER },
  range: 150, maxLine: 500, handle: 4,
};
export const isEngLoad = a => ['traps','supplies','mines'].includes(a);
export const supplyFor = what => ENG[what]?.supply || what;
export const pieceNeed = what => ENG[what]?.cost || 1;
export const taskCost = (what,t) => t.p ? pieceNeed(what) : t.cost;
// The far (north) bank of the Lune, from the map's flood-filled mask (run-length packed), as a lookup.
function farTest(map) {
  const G = map.bankGrid || map.farGrid; if (!G) return null; const a = new Uint8Array(G.w * G.h); let k = 0, f = 0; for (const n of G.runs) { if (f) a.fill(1, k, k + n); k += n; f ^= 1; }
  return (x, y) => { const i = Math.floor((x - G.x0) / G.cell), j = Math.floor((y - G.y0) / G.cell); return i >= 0 && j >= 0 && i < G.w && j < G.h && a[j * G.w + i] === 1; };
}
// A base: the nearest proper road to its spot (pulled inside the map if the spot is off it), on the right bank.
function placeBase(map, terrain, proj, def) {
  const B = map.bounds; let [x, y] = proj.toXY(def.lat, def.lon); x = Math.max(B.minX + 30, Math.min(B.maxX - 30, x)); y = Math.max(B.minY + 30, Math.min(B.maxY - 30, y));
  const far = def.far ? farTest(map) : null;
  for (let R = 60; R <= 1500; R *= 2) { const [cx, cy] = terrain.toCell(x, y), n = Math.ceil(R / CELL); let best = null, bd = Infinity;
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) { const ix = cx + dx, iy = cy + dy; if (!terrain.inside(ix, iy)) continue; const i = iy * terrain.w + ix;
      if (!terrain.carRoad[i] || (terrain.deckId && terrain.deckId[i] >= 0)) continue; const [px, py] = terrain.cellCentre(ix, iy); if (far && !far(px, py)) continue;
      const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = [px, py]; } }
    if (best) return { x: best[0], y: best[1], r: SUPPLY.baseR, name: def.name }; }
  return null;
}
const tough = (state, o) => isVehicle(o) ? scenarioRules(state)?.armour ?? 1 : 1;   // a scenario's vehicles can take more bullets and grenades (not rockets)
const smallArmsProof = e => e.apc && !e.technical || e.kind === 'tank' || e.kind === 'gun' || e.mounted || aloft(e);   // armour, or inside it: rifles can't hurt them, nobody shoots at them (a supply truck is soft-skinned: it can be shot up)
// Who can see where the shells land (the closest friendly soldier with a clear view of the spot), or null.
export function spotterFor(state, terrain, team, x, y) {
  let best = null, bd = Infinity; const ti = terrain.at(x, y), tb = ti >= 0 && terrain.type[ti] === T.BUILDING ? terrain.building[ti] : null;   // a house as the target: seeing the house is enough
  for (const u of state.units) {
    if (!u.alive || u.team !== team || u.mounted || isVehicle(u) || u.broken) continue;
    const d = Math.hypot(x - u.x, y - u.y); if (d > Math.max(GUN.spot, viewRange(u)) || d >= bd) continue;
    if (smokeBlocks(state, u.x, u.y, x, y)) continue;
    if (!lineOfSight(terrain, u.x, u.y, eyeHeight(u), x, y, 2, [u.building, tb].filter(b => b != null)).clear) continue;
    best = u; bd = d;
  }
  return best;
}
const FRAG = { kill: 5, sup: 12 };
// Awareness and facing. A soldier watches a 120 degree arc ahead (his view zone). Outside it he only notices an
// enemy he hears (footsteps: depends on how that enemy moves), one who fires nearby, or one very close. An enemy on
// his flank or behind hits harder and he needs a couple of seconds to turn before he can fire back.
export const FRONT_ARC = Math.PI / 3, VIEW_RANGE = 250;
export const MOVE_MODES = { sneak: { name: 'Sneak', speed: 0.5, hear: 12, aim: 0.6 }, normal: { name: 'Normal', speed: 1, hear: 35, aim: 0.5 }, hurry: { name: 'Hurry', speed: 1.45, hear: 90, aim: 0.3 } };
const STILL_HEAR = 8, CLOSE = 15, SHOT_HEAR = 300, SHOT_MEMORY = 4, REACT = 2.2;
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
export const lookDir = u => (u.kind === 'tank' || u.apc ? u.turret ?? u.facing : u.facing) || 0;   // where his eyes (a tank: its sights) point
export const inFront = (u, x, y) => angDiff(Math.atan2(y - u.y, x - u.x), lookDir(u)) <= FRONT_ARC;
export const SNIPER_VIEW = 450;   // a scoped rifle sees further ahead
export const viewRange = u => u.kind === 'tank' ? TANK.view : u.weapon === 'sniper' || u.spotter ? SNIPER_VIEW : VIEW_RANGE;
export const noiseOf = e => isVehicle(e) ? (e.path.length && e.order ? (e.kind === 'tank' ? TANK_NOISE : GUN_NOISE)[e.order.mode || 'normal'] : (e.kind === 'tank' ? TANK_NOISE : GUN_NOISE).still)
  : (e.path.length && e.order ? MOVE_MODES[e.order.mode || 'normal'].hear : STILL_HEAR);
export function notices(state, u, e, d) {
  const lying = state.scenario && !isVehicle(e) && !e.path.length && (e.conc || 0) >= 0.4;   // still, in the trees
  if (d < (lying ? Math.min(CLOSE, scenarioSpot(state)) : CLOSE)) return true;
  // Concealment applies to the player's view and the vehicle's targeting.
  if (u.kind==='tank' && e.building!=null && d>120 && !e.path.length &&
      !(state.time-e.lastShot<SHOT_MEMORY)) return false;
  // His shots give him away (Dec 17): at once in the open, only after several shots and from close by when he is hidden.
  if (state.time - e.lastShot < SHOT_MEMORY && d < Math.min(SHOT_HEAR, shotReveal(state, e))) return true;
  if (d < noiseOf(e)) return true;                                          // heard him moving
  // a vehicle is a big target: seen 2.4 times as far; through a Javelin's sight (the CLU) 8 times (Dec 17)
  if (lying && d > scenarioSpot(state)) return false;
  const big = isVehicle(e) && !u.kind ? (u.at?.kind === 'javelin' ? 8 : 2.4) : 1;
  const hid = isVehicle(e) ? 0 : (e.conc || 0) * (e.path.length ? 0.3 : 0.7);   // a still man in a hedge or at a window is hard to pick out
  if (!inFront(u, e.x, e.y)) return false;
  const haze = d > CLOSE ? smokeShare(state, u.x, u.y, e.x, e.y) : 0;   // thin smoke: he has to be closer to be picked out
  return d < (viewRange(u) * big * (1 - hid) + RANGE_PER_FLOOR * (u.building != null ? u.floor : 0)) * (1 - 0.8 * haze);
}
const inZone = (f, x, y) => f && (f.hw ? Math.abs(x - f.x) <= f.hw && Math.abs(y - f.y) <= f.hh : Math.hypot(x - f.x, y - f.y) <= f.r);   // a circle, or a kill zone (a rectangle)
// The rifle squad: Alpha = squad leader + team leader, automatic rifleman, rifleman, marksman; Bravo = team leader,
// automatic rifleman, rifleman, rifleman.
export const ROSTER = [
  { role: 'Squad Leader', rank: 'SSgt', weapon: 'carbine', team: 'A' },
  { role: 'Team Leader', rank: 'Sgt', weapon: 'carbine', team: 'A' },
  { role: 'Automatic Rifleman', rank: 'Spc', weapon: 'm249', team: 'A' },
  { role: 'Grenadier', rank: 'Spc', weapon: 'carbine', team: 'A', extra: { glHe: 1, glSmoke: 4 } },   // Dec 17 (Yusuf): the squad's grenade launcher (GL)
  { role: 'Rifleman (marksman)', rank: 'Spc', weapon: 'dmr', team: 'A' },
  { role: 'Team Leader', rank: 'Sgt', weapon: 'carbine', team: 'B' },
  { role: 'Automatic Rifleman', rank: 'Spc', weapon: 'm249', team: 'B' },
  { role: 'Rifleman', rank: 'Spc', weapon: 'carbine', team: 'B' },
  { role: 'Rifleman', rank: 'Pfc', weapon: 'carbine', team: 'B' },
];
// Keep the rifle section's two teams, sharing the launchers between them.
const RPG_TEAM = ROSTER.map((r,i)=>i===3 || i===7
  ? {role:'RPG-7 Gunner',rank:r.rank,weapon:'carbine',team:r.team,at:'rpg7'} : r);
const ENGINEERS = [{ role: 'Squad Leader', rank: 'SSgt', weapon: 'carbine', team: 'A' }, { role: 'Team Leader', rank: 'Sgt', weapon: 'carbine', team: 'A' }, { role: 'Automatic Rifleman', rank: 'Spc', weapon: 'm249', team: 'A' },
  { role: 'Combat Engineer', rank: 'Spc', weapon: 'carbine', team: 'A' }, { role: 'Combat Engineer', rank: 'Pfc', weapon: 'carbine', team: 'A' },
  { role: 'Team Leader', rank: 'Sgt', weapon: 'carbine', team: 'B' }, { role: 'Automatic Rifleman', rank: 'Spc', weapon: 'm249', team: 'B' },
  { role: 'Combat Engineer', rank: 'Spc', weapon: 'carbine', team: 'B' }, { role: 'Combat Engineer', rank: 'Pfc', weapon: 'carbine', team: 'B' }];
// Two-man support teams (Dec 16, Yusuf): a heavy machine gun team and a sniper with his spotter. Both hold their
// position under mortar and artillery fire, like a fixed post (field.js takeCover).
const HMG_TEAM = [{ role: 'HMG Gunner', rank: 'Spc', weapon: 'hmg', extra: { fixed: true, tag: 'H' } }, { role: 'Assistant Gunner', rank: 'Pfc', weapon: 'carbine', extra: { fixed: true } }];
const SNIPER_TEAM = [{ role: 'Sniper', rank: 'Sgt', weapon: 'sniper', extra: { fixed: true, tag: 'S' } }, { role: 'Spotter', rank: 'Spc', weapon: 'dmr', extra: { fixed: true, spotter: true } }];
// Weapons squad (Dec 17, Yusuf): squad leader + two Javelin gunners, each with a reusable launch unit (CLU) and
// 2 missiles, + a rifleman; Bravo = team leader, two M240 gunners and two riflemen.
const WEAPONS_SQUAD = [{ role: 'Squad Leader', rank: 'SSgt', weapon: 'carbine', team: 'A' },
  { role: 'Javelin Gunner', rank: 'Spc', weapon: 'carbine', team: 'A', at: 'javelin', atRounds: 2 }, { role: 'Javelin Gunner', rank: 'Spc', weapon: 'carbine', team: 'A', at: 'javelin', atRounds: 2 },
  { role: 'Rifleman', rank: 'Pfc', weapon: 'carbine', team: 'A' },
  { role: 'Team Leader', rank: 'Sgt', weapon: 'carbine', team: 'B' }, { role: 'Machine Gunner', rank: 'Spc', weapon: 'm240', team: 'B' }, { role: 'Machine Gunner', rank: 'Spc', weapon: 'm240', team: 'B' },
  { role: 'Rifleman', rank: 'Pfc', weapon: 'carbine', team: 'B' }, { role: 'Rifleman', rank: 'Pfc', weapon: 'carbine', team: 'B' }];
const MEDICS = [{ role: 'Senior Medic', rank: 'Sgt' }, { role: 'Combat Medic', rank: 'Spc' }, { role: 'Combat Medic', rank: 'Spc' }];
const TEAMS_AB = (b = 'Bravo') => [{ key: 'A', name: 'Alpha' }, { key: 'B', name: b }];
// Infantry-type sections: roster, fire teams, and what the squad is called.
export const SQUAD_TYPES = {
  rifle: { roster: ROSTER, teams: TEAMS_AB(), name: n => `${ordinal(n)} Rifle Squad` },
  rifle_rpg: { roster: RPG_TEAM, teams: TEAMS_AB(), name: n => `${ordinal(n)} RPG-7 Team` },
  rifle_wpn: { roster: WEAPONS_SQUAD, teams: [{ key: 'A', name: 'Alpha Javelin' }, { key: 'B', name: 'Bravo MG' }], name: n => `${ordinal(n)} Weapons Squad` },
  engineer: { roster: ENGINEERS.map(r => ({ ...r, extra: { eng: true } })), teams: TEAMS_AB(), name: n => `${ordinal(n)} Combat Engineer Squad` },
  // Ambush only (Yusuf, Jan 2): a second rifle squad without launchers, one anti-tank soldier on his own, and machine gun teams
  // of two, a leader with a rifle and a gunner with an M240L on its tripod. All of them move freely.
  rifle_8: { roster: RPG_TEAM.filter((r, i) => i !== 3).map(r => r.at ? { role: 'Rifleman', rank: r.rank, weapon: 'carbine', team: r.team } : r), teams: TEAMS_AB(), name: n => `${ordinal(n)} Rifle Squad` },
  at_soldier: { roster: [{ role: 'Anti-tank Soldier', rank: 'Spc', weapon: 'carbine', at: 'rpg7' }], teams: [], name: () => 'Anti-tank Soldier', formation: 'line' },
  mg_team: { roster: [{ role: 'Gun Team Leader', rank: 'Sgt', weapon: 'carbine' }, { role: 'Machine Gunner', rank: 'Spc', weapon: 'm240', extra: { tripod: true } }], teams: [], name: n => `Machine Gun Team ${n}`, formation: 'line' },
  hmg_team: { roster: HMG_TEAM, teams: [], name: n => `Heavy Machine Gun Team ${n}`, formation: 'line' },
  sniper_team: { roster: SNIPER_TEAM, teams: [], name: n => `Sniper Team ${n}`, formation: 'line' },
  medic: { roster: MEDICS.map(r => ({ ...r, weapon: 'carbine', extra: { medic: true, tag: '+' } })), teams: [], name: n => `Medic Team ${n}`, formation: 'line' },
  m252: { roster: MORTAR_CREW.map(r => ({ ...r, weapon: 'carbine', extra: { tag: 'M' } })), teams: [], name: n => `M252 Mortar Team ${n}`, kind: 'mortar', wpn: 'm252' },
};
function startingSmoke(key) {
  if(key==='cram') return {smokeShells:0};
  const smokeShells=ART[key].standby;
  return {smokeShells,smokeReserve:makeLoad('smoke',key).n-smokeShells};
}
function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
// --- Buying the defending force ---
// The defender starts with nothing and spends a budget ($ million) on sections. Costs are game picks.
export const DEFENDER_BUDGET = 70, BUDGET = 100, MAX_EACH = 8;
export const CATALOGUE = [
  { id: 'rifle', section: 'Rifle section', name: 'Rifle squad', cost: 1, men: 9, desc: 'Alpha (squad leader, team leader, M249 gunner, rifleman, marksman) + Bravo (team leader, M249, rifleman, rifleman).' },
  { id: 'rifle_rpg', section: 'Rifle section', name: 'RPG-7 team', cost: 2, men: 9, desc: 'Rifle squad with one RPG-7 per fire team and five rockets per launcher. Shorter range than Javelin. Moving targets are harder to hit.' },
  { id: 'rifle_wpn', section: 'Rifle section', name: 'Weapons squad', cost: 3, men: 9, desc: 'Squad leader, two Javelin gunners (reusable launch unit, 2 missiles each, 2.5 km, one hit kills a tank), two M240 machine gunners, a team leader and three riflemen.' },
  { id: 'engineer', section: 'Combat engineer section', name: 'Combat engineer squad', cost: 1.5, men: 9, desc: 'Two mines and one C4 each. Build within 150 m of field supplies or breach a HASCO wall.' },
  { id: 'l118', section: 'Artillery section', name: 'L118 105 mm Light Gun', cost: 1.5, men: 6, desc: 'British Army field gun with six crew, 6–8 rounds per minute. Includes its own transport truck. A soldier watching the target improves accuracy after the first impact.' },
  { id: 'm252', section: 'Artillery section', name: 'M252 81 mm medium mortar', cost: 5, men: 9, desc: 'Carried on foot by 9 men (incl. forward observer). 80 m - 5.9 km, 1 round / 4 s.' },
  { id: 'cram', section: 'Air defence', name: 'C-RAM', cost: 8, men: 2, desc: 'Automatic defence against incoming threats. Can miss. Includes its own truck and uses C-RAM crates.' },
  { id: 'truck', section: 'Logistics section', name: 'M1083 MTV truck', cost: 1, men: 1, desc: 'One driver. Two passenger seats in the cab, and three crates or 18 soldiers in the back. Each crate uses six back seats. Available for objective deliveries.' },
  { id: 'chinook', section: 'Logistics section', name: 'CH-47 Chinook helicopter', cost: 50, men: 4, desc: 'Two pilots and two side-mounted heavy machine guns for suppressive fire. Flies at up to 300 km/h and lands on clear open ground. 33 seats and 6 internal crates. Two external slings carry L118 guns or crates. Gun crews use cabin seats.' },
  { id: 'hmg_team', section: 'Support teams', name: 'HMG team', cost: 0.5, men: 2, desc: 'M2 .50 cal gunner and assistant. Holds its position under shellfire.' },
  { id: 'sniper_team', section: 'Support teams', name: 'Sniper team', cost: 0.5, men: 2, desc: 'Sniper with an M2010 rifle and a spotter who sees as far as he does. Holds its position under shellfire.' },
  { id: 'medic', section: 'Medical section', name: 'Medic team', cost: 0.5, men: 3, desc: 'Three medics with four smokes each. Collect casualties within 500 m and carry them to extraction.' },
  { id:'apc', section:'Armour', attackerOnly:true, name:'Armoured personnel carrier', cost:5, men:2,
    desc:'Carries 9 soldiers behind armour. Select Suppress area to direct its M2 heavy machine gun. Vulnerable to anti-tank fire.' },
  { id: 'tank', section: 'Armour', name: 'M1A2 Abrams tank', cost: 20, men: 4, desc: 'Crew of 4. Rifles can\'t hurt it; 120 mm gun and coaxial machine gun.' },
];
export const DEFAULT_ARMY = { rifle: 1, tank: 1, l118: 2, truck: 2 };   // the quick-start force (the old fixed scenario)
const count = (army, id) => Math.max(0, Math.min(MAX_EACH, Math.floor(+(army && army[id]) || 0)));
export const armyCost = army => Math.round(CATALOGUE.reduce((a, c) => a + c.cost * count(army, c.id), 0) * 10) / 10;
// Where the defender's purchases start (Yusuf, Dec 14): not in the city, but at the defenders' base on the north bank
// or at any bridge over the Lune (the railway's Carlisle Bridge included). An army for the shop is then
// { pointId: { itemId: n } }; a plain { itemId: n } (old saves, the attacker, tests) works as before.
export const isDeployed = army => !!army && Object.values(army).some(v => v && typeof v === 'object');
export const deployTotal = army => { const t = {}; for (const a of Object.values(army || {})) for (const [k, n] of Object.entries(a || {})) t[k] = (t[k] || 0) + (+n || 0); return t; };
export const deployCost = army => isDeployed(army) ? armyCost(deployTotal(army)) : armyCost(army);
// Keeps a deployed army within the budget and MAX_EACH of each in all (later points are cut first); unknown points go to the base.
export function cleanDeploy(army, pointIds = null) {
  const out = {}, used = {}; let left = DEFENDER_BUDGET + 1e-9;
  for (const [pid0, a] of Object.entries(army || {})) { if (!a || typeof a !== 'object') continue; const pid = !pointIds || pointIds.includes(pid0) ? pid0 : 'base';
    for (const c of CATALOGUE) { let n = Math.max(0, Math.floor(+a[c.id] || 0)); n = Math.min(n, MAX_EACH - (used[c.id] || 0)); while (n > 0 && c.cost * n > left) n--;
      if (n > 0) { (out[pid] || (out[pid] = {}))[c.id] = (out[pid][c.id] || 0) + n; used[c.id] = (used[c.id] || 0) + n; left -= c.cost * n; } } }
  return out;
}
export function deployPoints(map, terrain) {
  const proj = makeProjection(map.bbox), out = [];
  const base = placeBase(map, terrain, proj, BASES.defender);
  if (base) out.push({ id: 'base', name: "Defenders' supply base", x: base.x, y: base.y, back: -Math.PI / 2, base: true });
  // bridges that cross the River Lune, grouped (a road bridge and the footway beside it are one place): see bridges.js
  for (const g of luneCrossings(map)) {
    const ends = g.lines.flatMap(l => [l[0], l[l.length - 1]]), s = ends.reduce((a, p) => p[1] > a[1] ? p : a), n = ends.reduce((a, p) => p[1] < a[1] ? p : a);
    const d = Math.hypot(s[0] - n[0], s[1] - n[1]) || 1, ux = (s[0] - n[0]) / d, uy = (s[1] - n[1]) / d;   // along the bridge, north to south
    out.push({ id: g.id, name: g.name, x: s[0] + ux * DEPLOY_OFF, y: s[1] + uy * DEPLOY_OFF, back: Math.atan2(-uy, -ux), bx: s[0], by: s[1], infantryOnly: g.infantryOnly });
  }
  return out;
}
export const DEPLOY_OFF = 90;   // troops at a bridge start this far (m) south of its south end, facing south, their vehicles behind them
// What can actually be bought: at most MAX_EACH of each, and nothing past the budget (later items are cut first).
export function cleanArmy(army, budget = BUDGET) {
  const out = {}; let left = budget + 1e-9;
  for (const c of CATALOGUE) { let n = count(army, c.id); while (n > 0 && c.cost * n > left) n--; if (n) { out[c.id] = n; left -= c.cost * n; } }
  return out;
}
const SQUAD = ['smg', 'lmg', 'rifle', 'rifle', 'rifle', 'rifle'];   // leader, gunner, riflemen
const PINNED_AT = 65, BROKEN_AT = 20, RALLY_AT = 45;
const CELL_SLOW = { [T.OPEN]: 1.1, [T.ROAD]: 1, [T.HEDGE]: 3, [T.TREE]: 1.4, [T.WOOD]: 1.8, [T.BUILDING]: 1.3, [T.RAIL]: 1.3, [T.FENCE]: 3.5, [T.RAILFENCE]: 3.5 }; // fences: climbing over

export function rng(state) { // mulberry32, state.rng is the seed so replays/servers stay deterministic
  let t = (state.rng = (state.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// A cell of building bi next to its outside wall, the nearest one to (x, y) (k: the k-th nearest, for a second man).
function windowCell(t, bi, x, y, k = 0) {
  const cells = [];
  for (let i = 0; i < t.building.length; i++) if (t.building[i] === bi && t.type[i] === T.BUILDING) { const [px, py] = t.cellCentre(i % t.w, Math.floor(i / t.w)); cells.push([Math.hypot(px - x, py - y), px, py]); }
  cells.sort((a, b) => a[0] - b[0]); const c = cells[Math.min(k, cells.length - 1)]; return c ? [c[1], c[2]] : null;
}
export function buildingAt(terrain, x, y) {
  const i = terrain.at(x, y); return i >= 0 && terrain.type[i] === T.BUILDING ? terrain.building[i] : null;
}
export const isPinned = u => u.sup >= PINNED_AT;
// Eye height above the ground: upstairs adds storeys, being pinned means lying prone.
// On a bridge deck (layer 1) the soldier is well above the ground under the bridge.
export const eyeHeight = u => u.heli || u.door ? HELI.eye + (u.alt || 0) : u.kind === 'truck' ? TRUCK.eye + (u.layer ? DECK_HEIGHT : 0) : u.kind === 'gun' ? (u.carried ? 1 : GUN.eye) + (u.layer ? DECK_HEIGHT : 0) : u.kind === 'tank' ? TANK.eye + (u.layer ? DECK_HEIGHT : 0) : (u.building != null ? (u.floor || 0) * STOREY_HEIGHT + 1.5 : u.onStep ? 2.65 : isPinned(u) ? 0.5 : 1.5) + (u.layer ? DECK_HEIGHT : 0);

function nearestOpen(terrain, x, y) {
  const [cx, cy] = terrain.toCell(x, y);
  for (let r = 0; r < 200; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !terrain.inside(cx + dx, cy + dy)) continue;
    const t = terrain.type[(cy + dy) * terrain.w + cx + dx];
    if (t === T.ROAD || t === T.OPEN) return r === 0 ? [x, y] : terrain.cellCentre(cx + dx, cy + dy);
  }
  return [x, y];
}
function nearestBuilding(map, x, y, minLevels, exclude) {
  let best = null, bd = Infinity;
  map.buildings.forEach((b, i) => {
    if (b.levels < minLevels || exclude.has(i) || !b.cells) return;
    const [cx, cy] = centroid(b.poly); const d = Math.hypot(cx - x, cy - y);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}
export function centroid(poly) { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; }
function pointInBuilding(terrain, bi, x, y) {
  // A cell centre of building bi nearest to (x, y)
  let best = null, bd = Infinity; const { w, h, building } = terrain;
  const [cx, cy] = terrain.toCell(x, y);
  for (let r = 0; r < 60 && !best; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (building[ny * w + nx] === bi) { const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = terrain.cellCentre(nx, ny); } }
  }
  return best;
}

// --- Squads, fire teams and formations ---
// The player orders groups, not single soldiers. A group is a whole section ("1") or one of its two fire teams,
// Alpha ("1A") and Bravo ("1B"). An order is a formation, a place, a facing and a spacing. The group travels in that
// formation behind its leader, then each soldier walks to his own slot. Offsets are [forward, right] in metres.
export const FORMATIONS = { line: 'Line', column: 'Column', double: 'Double column', arrow: 'Arrowhead' };
export const SPACING = 3, MIN_SPACING = 1.5, MAX_SPACING = 12;
export function formationOffsets(formation, n, S = SPACING) {
  const o = [];
  for (let i = 0; i < n; i++) {
    const k = Math.ceil(i / 2), side = i === 0 ? 0 : i % 2 ? -1 : 1;
    if (formation === 'line') o.push([0, side * k * S]);                       // leader in the middle
    else if (formation === 'column') o.push([-i * S, 0]);
    else if (formation === 'double') o.push([-Math.floor(i / 2) * S, (i % 2 ? 1 : -1) * S / 2]);
    else o.push([-k * S * 0.8, side * k * S]);                                  // arrowhead: leader at the point
  }
  const mf = o.reduce((a, p) => a + p[0], 0) / n, mr = o.reduce((a, p) => a + p[1], 0) / n;
  return o.map(([f, r]) => [f - mf, r - mr]);
}
// World positions of the slots for a group at (x, y) facing angle `facing` (radians, 0 = east, y down).
export function formationSlots(formation, n, x, y, facing, S = SPACING) {
  const fx = Math.cos(facing), fy = Math.sin(facing), rx = -fy, ry = fx;
  return formationOffsets(formation, n, S).map(([f, r]) => [x + fx * f + rx * r, y + fy * f + ry * r]);
}
const passable = (terrain, x, y) => { const i = terrain.at(x, y); if (i < 0) return false; const t = terrain.type[i]; return t !== T.BUILDING && t !== T.WATER && t !== T.VOID && t !== T.RAILFENCE; };
// The nearest cell a tank can stand on (roadOnly: a proper road), searching out to maxR metres. Never on a bridge deck's underside.
export function nearestVehicleSpot(terrain, x, y, maxR = 60, roadOnly = false) {
  const [cx, cy] = terrain.toCell(x, y), R = Math.ceil(maxR / CELL);
  for (let r = 0; r <= R; r++) { let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = cx + dx, ny = cy + dy; if (!terrain.inside(nx, ny)) continue; const i = ny * terrain.w + nx;
      if (!vehPassable(terrain, i) || (roadOnly && !terrain.carRoad[i]) || (terrain.deckId && terrain.deckId[i] >= 0)) continue;
      const [px, py] = terrain.cellCentre(nx, ny), d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = [px, py]; } }
    if (best) return best; }
  return null;
}
function nearestPassable(terrain, x, y) {
  if (passable(terrain, x, y)) return [x, y];
  for (let r = 1; r <= 6; r++) for (let k = 0; k < 8 * r; k++) { const a = k / (8 * r) * Math.PI * 2, px = x + Math.cos(a) * r * CELL, py = y + Math.sin(a) * r * CELL; if (passable(terrain, px, py)) return [px, py]; }
  return [x, y];
}
// A free spot inside building bi near (x, y), at least 1.4 m from the spots already taken.
function spotInBuilding(terrain, bi, x, y, used, map, facing = null) {
  const { w, h, building, type } = terrain; const [cx, cy] = terrain.toCell(x, y);
  // a window (or door) near his place in the formation: stand just inside it, so a line along a wall of windows lines the windows
  const op = map && map.buildings[bi] && map.buildings[bi].open;
  if (op) {
    const wins = []; for (let k = 0; k < op.length; k += 4) if (op[k + 3] !== 2) wins.push([op[k], op[k + 1], op[k + 2]]);
    // windows in the wall the formation faces come first (a line facing out of a wall of windows lines that wall)
    const score = ([wx, wy, ang]) => Math.hypot(wx - x, wy - y) + (facing != null && Math.cos(ang - facing) < 0.7 ? 4 : 0);
    const near = wins.filter(([wx, wy]) => Math.hypot(wx - x, wy - y) <= 6).sort((a, b) => score(a) - score(b));
    for (const [wx, wy, ang] of near) {
      for (const sg of [1, -1]) { const nx = -Math.cos(ang) * sg, ny = -Math.sin(ang) * sg, qx = wx + nx * 0.9, qy = wy + ny * 0.9;
        if (buildingAt(terrain, qx, qy) === bi && used.every(([ux, uy]) => Math.hypot(ux - qx, uy - qy) >= 1.4)) return [qx, qy]; }
    }
  }
  const offs = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [1.2, 1.2], [-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2]];
  let fallback = null;
  for (let r = 0; r < 40; r++) {
    const ring = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx; if (type[i] === T.BUILDING && building[i] === bi) ring.push(terrain.cellCentre(nx, ny));
    }
    ring.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
    for (const [px, py] of ring) for (const [ox, oy] of offs) {
      const qx = px + ox, qy = py + oy; if (buildingAt(terrain, qx, qy) !== bi) continue;
      if (!fallback) fallback = [qx, qy];
      if (used.every(([ux, uy]) => Math.hypot(ux - qx, uy - qy) >= 1.4)) return [qx, qy];
    }
    if (fallback && r > 6) break;
  }
  return fallback;
}
// Where each slot of a formation really ends up. If the formation lies over buildings, the soldiers go inside:
// one building, or spread along the buildings the formation covers (in order along it), never left in the street.
export function planFormation(terrain, formation, n, x, y, facing, S = SPACING, map = null) {
  const slots = formationSlots(formation, n, x, y, facing, S);
  const fx = Math.cos(facing), fy = Math.sin(facing), rx = -fy, ry = fx;
  const along = slots.map(([sx, sy]) => [(sx - x) * fx + (sy - y) * fy, (sx - x) * rx + (sy - y) * ry]);
  const spread = k => Math.max(...along.map(a => a[k])) - Math.min(...along.map(a => a[k]));
  const axis = spread(1) >= spread(0) ? 1 : 0;
  const order = slots.map((_, i) => i).sort((a, b) => along[a][axis] - along[b][axis]);
  const hits = new Map();
  const sample = (px, py) => { const b = buildingAt(terrain, px, py); if (b == null) return; const a = (px - x) * (axis ? rx : fx) + (py - y) * (axis ? ry : fy); const h = hits.get(b); if (h) { h.n++; h.a = Math.min(h.a, a); } else hits.set(b, { b, n: 1, a }); };
  sample(x, y);
  for (let k = 0; k < order.length; k++) {
    const [ax, ay] = slots[order[k]]; sample(ax, ay);
    if (k + 1 < order.length) { const [bx, by] = slots[order[k + 1]], d = Math.hypot(bx - ax, by - ay); for (let t = 0.5; t < d; t += 0.5) sample(ax + (bx - ax) * t / d, ay + (by - ay) * t / d); }
  }
  if (!hits.size) return { slots, targets: slots.map(([sx, sy]) => nearestPassable(terrain, sx, sy)), building: slots.map(() => null), buildings: [] };
  let list = [...hits.values()];
  if (list.length > n) list = list.sort((a, b) => b.n - a.n).slice(0, n);
  list.sort((a, b) => a.a - b.a);
  const targets = new Array(n), building = new Array(n), used = new Map();
  let idx = 0;
  list.forEach((h, j) => {
    const cnt = Math.floor((j + 1) * n / list.length) - Math.floor(j * n / list.length);
    const u = used.get(h.b) || []; used.set(h.b, u);
    for (let c = 0; c < cnt; c++) {
      const si = order[idx++]; const p = spotInBuilding(terrain, h.b, ...slots[si], u, map, facing);
      if (p) { u.push(p); targets[si] = p; building[si] = h.b; } else { targets[si] = nearestPassable(terrain, ...slots[si]); building[si] = null; }
    }
  });
  return { slots, targets, building, buildings: list.map(h => h.b) };
}
// Group keys: "1" is section 1, "1A" / "1B" its Alpha / Bravo fire team.
export function groupOf(state, key) {
  const m = /^(\d+)([AB])?$/.exec(String(key)); if (!m) return null;
  const sq = (state.squads || []).find(q => q.id === +m[1]); if (!sq) return null;
  if (!m[2]) return sq;
  return (sq.teams || []).find(t => t.key === m[2]) || null;
}
export const groupOwner = (state, key) => { const sq = (state.squads || []).find(q => q.id === parseInt(key, 10)); return sq ? sq.team : null; };
export const squadCentre = (state, sq) => { const m = sq.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive); if (!m.length) return null; return [m.reduce((a, u) => a + u.x, 0) / m.length, m.reduce((a, u) => a + u.y, 0) / m.length]; };

const NAMES = ['Ash', 'Brook', 'Carr', 'Dale', 'Esk', 'Fell', 'Gill', 'Holm', 'Ings', 'Keld', 'Lund', 'Moss', 'Nab', 'Orme', 'Pike'];

// Lancaster Castle (blue start) and Dalton Square (red defenders): lat/lon so it is map-independent.
// Two-player games: the attackers start this far out from their Morecambe base towards the defenders (metres), so their rear stays on the map.
export const RED_START = 300;
export const SCENARIO = {
  blue: { lat: 54.0496, lon: -2.8024, count: 9 },
  red: { lat: 54.0472, lon: -2.7985, count: 6 },
};

// Making soldiers and vehicles for a team: used when the game starts and when the defender buys more during the game.
function forces(state, map, terrain) {
  const add = (team, x, y, extra = {}) => {
    const id = state.nextId++;
    const n = state.units.filter(u => u.team === team).length, wk = extra.weapon || (team === 'red' ? SQUAD[n % SQUAD.length] : 'carbine');
    const u = { id, team, name: `Enemy ${NAMES[(id - 1) % NAMES.length]}`, role: 'Rifleman', fireteam: null, smoke: 0,
      x, y, layer: 0, building: buildingAt(terrain, x, y), floor: 0, hp: 100, alive: true, weapon: wk, ammo: WEAPONS[wk].rounds,
      sup: 0, morale: 85 + (id * 7) % 15, broken: false, facing: team === 'blue' ? 0 : Math.PI, lastShot: -9,
      order: null, path: [], stairsLeft: 0, cooldown: 1 + (id % 5) * 0.2, targetId: null, ...extra };
    if (!isVehicle(u)) {
      u.hammer = 1; u.frags = 2; u.maxAmmo = WEAPONS[wk].rounds;
      u.maxSmoke = u.smoke = u.medic ? 4 : Math.max(1, u.smoke);
      if (u.eng) { u.mines=2; u.c4=1; }
    }
    state.units.push(u); return u;
  };
  // One soldier from a roster line (rank, role, fire team, weapon; smoke grenades: 2 for each leader, 1 for everyone else).
  const man = (team, x, y, ro, extra = {}) => add(team, x, y, { name: `${ro.rank} ${NAMES[(state.nextId - 1) % NAMES.length]}`, role: ro.role, fireteam: ro.team || null, weapon: ro.weapon || 'carbine',
    smoke: /Leader|Sergeant/.test(ro.role) ? 2 : 1, ...(ro.at ? { at: { kind: ro.at, n: ro.atRounds ?? AT[ro.at].rounds }, atCd: 0 } : {}), ...(ro.extra || {}), ...extra });
  const byId = id => state.units.find(u => u.id === id);
  const B = map.bounds, inMap = (x, y) => [Math.min(B.maxX - 20, Math.max(B.minX + 20, x)), Math.min(B.maxY - 20, Math.max(B.minY + 20, y))];
  // A bought force for one team: sections on foot around (ax, ay), vehicles on the roads behind them. back = the angle
  // that points to their rear (blue, the defenders at the castle: west; red, the attackers from the university: south).
  // Offsets below are written for blue (x forward = east, y = to the right) and turned to face the team's way.
  const counters = state.counters || (state.counters = { blue: {}, red: {} });   // squads, tanks, guns and trucks are numbered across all of a side's start points (and later purchases)
  const spawnForce = (team, buy, ax, ay, back, sid) => {
    const fx = -Math.cos(back), fy = -Math.sin(back), face = Math.atan2(fy, fx), rot = (ox, oy) => [ox * fx - oy * fy, ox * fy + oy * fx];
    const [bx0, by0] = nearestOpen(terrain, ...inMap(ax, ay));
    const spots = []; for (let i = -9; i <= 2; i++) for (let j = -7; j <= 7; j++) spots.push([i * 34, j * 34]);
    spots.sort((a, b) => (Math.hypot(a[0], a[1]) + Math.max(0, a[0]) * 1.5) - (Math.hypot(b[0], b[1]) + Math.max(0, b[0]) * 1.5));   // spread out behind the start point first
    let spotK = 0; const numbered = counters[team], first = state.squads.length;
    for (const type of ['rifle', 'rifle_8', 'rifle_rpg', 'at_soldier', 'mg_team', 'rifle_wpn', 'engineer', 'hmg_team', 'sniper_team', 'medic', 'm252']) for (let k = 0; k < (buy[type] || 0); k++) {
      const ST = SQUAD_TYPES[type], [ox, oy] = rot(...spots[spotK++ % spots.length]), [cx, cy] = nearestOpen(terrain, ...inMap(bx0 + ox, by0 + oy)), form = ST.formation || 'arrow';
      const nameKey = type === 'm252' ? 'mortar' : type; numbered[nameKey] = (numbered[nameKey] || 0) + 1;
      const slots = formationSlots(form, ST.roster.length, cx, cy, face), ids = ST.roster.map((ro, j) => { const [x, y] = nearestOpen(terrain, ...slots[j]); return man(team, x, y, ro, { squad: sid, facing: face }).id; });
      const mem = ids.map(byId), c = [mem.reduce((a, u) => a + u.x, 0) / mem.length, mem.reduce((a, u) => a + u.y, 0) / mem.length];
      const sq = { id: sid, team, type, name: ST.name(numbered[nameKey]), unitIds: ids, formation: form, facing: face, spacing: SPACING, x: c[0], y: c[1],
        teams: ST.teams.map(t => ({ key: t.key, name: t.name, unitIds: ids.filter(id => byId(id).fireteam === t.key), formation: form, facing: face, spacing: SPACING })) };
      if (ST.kind === 'mortar') {   // the mortar itself: carried by the gunner, set up wherever the section stops
        const A = ART[ST.wpn], g = mem.find(u => u.role === 'Gunner') || mem[0];
        const tube = add(team, g.x, g.y, { kind: 'gun', wpn: ST.wpn, carried: true, name: sq.name, role: A.name, fireteam: null, weapon: 'carbine', ammo: 0, smoke: 0, shells: A.standby, ...startingSmoke(ST.wpn),
          deploy: 'carried', deployT: 0, turret: face, facing: face, speed: 0, building: null, morale: 100, squad: sid, mission: null });
        for (const u of mem) u.vehicle = tube.id;
        sq.kind = 'mortar'; sq.wpn = ST.wpn; sq.tube = tube.id;
      }
      state.squads.push(sq); sid++;
    }
    // --- Vehicles: on proper roads behind the troops, never on top of each other ---
    const c0 = state.squads.length > first ? squadCentre(state, state.squads[first]) : [bx0, by0];
    const taken = (sp, gap) => state.units.some(u => isVehicle(u) && !u.carried && Math.hypot(u.x - sp[0], u.y - sp[1]) < gap);
    const roadSpot = (cx, cy, offs, gap) => {
      for (const o of offs) { const [ox, oy] = rot(...o), sp = nearestVehicleSpot(terrain, cx + ox, cy + oy, 300, true); if (sp && !taken(sp, gap)) return sp; }
      for (let R = 40; R <= 1200; R += 30) for (let a = 0; a < 16; a++) { const ang = back + (a % 2 ? 1 : -1) * Math.ceil(a / 2) * Math.PI / 8;   // behind first, then round the sides
        const sp = nearestVehicleSpot(terrain, cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 40, true); if (sp && !taken(sp, gap)) return sp; }
      return null;
    };
    const vsq = (kind, u, ids) => { state.squads.push({ id: u.squad, team, kind, name: u.name, unitIds: ids, formation: 'column', facing: face, spacing: SPACING, x: u.x, y: u.y, teams: [] }); };   // its marker starts where it stands
    // Use the passenger vehicle movement and boarding system, without
    // cargo bays or supply missions. The gunner controls a separate turret.
    for(let k=0;k<(buy.apc||0);k++) {
      const spot=roadSpot(c0[0],c0[1],[[-45,0]],12);
      if(!spot) break;
      numbered.apc=(numbered.apc||0)+1;
      const v=add(team,...spot.slice(0,2),{kind:'truck',apc:true,name:'APC '+numbered.apc,
        role:APC.name,fireteam:null,weapon:'hmg',ammo:WEAPONS.hmg.rounds,smoke:0,building:null,
        morale:100,speed:0,facing:face,turret:face,squad:sid++,loads:[],run:null});
      const crew=['Driver','HMG gunner'].map((role,i)=>add(team,v.x,v.y,{kind:'crew',role,
        name:'Spc '+NAMES[state.nextId%NAMES.length],driver:i===0,tag:i?'MG':'D',vehicle:v.id,
        weapon:'carbine',ammo:WEAPONS.carbine.rounds,smoke:0,building:null,squad:v.squad,mounted:true}));
      vsq('truck',v,[v.id,...crew.map(u=>u.id)]);
      state.squads[state.squads.length-1].apc=true;
    }
    // Tanks: M1A2 Abrams.
    for (let k = 0; k < (buy.tank || 0); k++) {
      const spot = roadSpot(c0[0], c0[1], k ? [] : [[-25, 0]], 14); if (!spot) break;
      numbered.tank = (numbered.tank || 0) + 1;
      const t = add(team, spot[0], spot[1], { kind: 'tank', name: `Tank ${numbered.tank}`, role: TANK.name, fireteam: null, weapon: 'coax', ammo: WEAPONS.coax.rounds, shells: TANK.shells, mainCd: 0,
        turret: face, facing: face, speed: 0, building: null, morale: 100, squad: sid++ });
      vsq('tank', t, [t.id]);
    }
    // Chinooks (Dec 17): on clear ground near the start point, two pilots and two door gunners aboard.
    for (let k = 0; k < (buy.chinook || 0); k++) {
      const spot = landingSpot(state, terrain, c0[0], c0[1], null, 600); if (!spot) break;
      numbered.chinook = (numbered.chinook || 0) + 1;
      const h = add(team, spot[0], spot[1], { kind: 'truck', heli: true, alt: 0, name: `Chinook ${numbered.chinook}`, role: HELI.name, fireteam: null, weapon: 'carbine', ammo: 0, smoke: 0, building: null, morale: 100, speed: 0, facing: face, squad: sid++, loads: [], run: null });
      const ids = [h.id];
      for (const [role, rank, door] of [['Pilot', 'CW3', 0], ['Co-pilot', 'CW2', 0], ['Door HMG Gunner', 'Sgt', -1], ['Door HMG Gunner', 'Spc', 1]]) {
        const c = add(team, h.x, h.y, { kind: 'crew', name: `${rank} ${NAMES[state.nextId % NAMES.length]}`, role, ...(door ? { door, weapon: 'door', ammo: WEAPONS.door.rounds, tag: 'G' } : { driver: true, weapon: 'carbine', ammo: WEAPONS.carbine.rounds, tag: 'P' }), fireteam: null, smoke: 0, building: null, squad: h.squad, vehicle: h.id, mounted: true });
        ids.push(c.id); }
      state.squads.push({ id: h.squad, team, kind: 'truck', name: h.name, unitIds: ids, formation: 'column', facing: face, spacing: SPACING, x: h.x, y: h.y, teams: [] });
    }
    // Start at the deployment point with crew and supplies, independent of transport.
    const GUN_OFFS = [[-70, 15], [-95, 15], [-70, 45], [-120, 15], [-70, -20], [-95, 45], [-150, 15]];
    const towed = [];
    for (const [type, wpn, crewList, label] of [['l118', 'l118', GUN_CREW, 'L118 Light Gun'], ['cram', 'cram', GUN_CREW.slice(0, 2), 'C-RAM']]) for (let k = 0; k < (buy[type] || 0); k++) {
      const spot = roadSpot(c0[0], c0[1], GUN_OFFS, 14); if (!spot) break;
      numbered[type] = (numbered[type] || 0) + 1;
      const A = ART[wpn], name = `${label} ${numbered[type]}`, gid = sid++;
      const g = add(team, spot[0], spot[1], { kind: 'gun', wpn, name, role: A.name, fireteam: null, weapon: 'carbine', ammo: 0, smoke: 0, shells: A.standby, ...startingSmoke(wpn), deploy: 'unpacking', deployT: 0, cargo: wpn === 'cram' ? 0 : A.pallet,
        turret: face, facing: face, speed: 0, building: null, morale: 100, squad: gid, mission: null });
      const ids = [g.id], crewMan = extra => { const c = add(team, g.x, g.y, { kind: 'crew', fireteam: null, tag: 'G', weapon: 'carbine', ammo: WEAPONS.carbine.rounds, smoke: 0, building: null, squad: gid, vehicle: g.id, mounted: true, ...extra }); ids.push(c.id); };
      for (const r of crewList) crewMan({ name: `${r.rank} ${NAMES[state.nextId % NAMES.length]}`, role: r.role });
      vsq('gun', g, ids); towed.push(g);
    }
    // Supply trucks: parked behind a gun each (or behind the troops), each starting with a pallet of HE for that gun.
    const allGuns = state.units.filter(u => u.kind === 'gun' && u.team === team);
    for (let k = 0; k < towed.length + (buy.truck || 0); k++) {
      const near = towed[k] || null, spot = near ? roadSpot(near.x, near.y, [[-35, 0], [-55, 0], [-35, 30], [-35, -30], [-80, 0], [-60, 40]], 12) : roadSpot(c0[0], c0[1], [[-50, 0]], 12); if (!spot) break;
      numbered.truck = (numbered.truck || 0) + 1;
      const cal = (near || allGuns[k % Math.max(1, allGuns.length)] || {}).wpn || 'l118', name = `Truck ${numbered.truck}`;
      const t = add(team, spot[0], spot[1], { kind: 'truck', name, role: TRUCK.name, fireteam: null, weapon: 'carbine', ammo: 0, smoke: 0, building: null, morale: 100, speed: 0, facing: face, squad: sid++, loads: allGuns.length ? [{ ammo: cal === 'cram' ? 'cram' : 'he', n: ART[cal].pallet, cal }] : [], run: null });
      const d = add(team, t.x, t.y, { kind: 'crew', name: `Spc ${NAMES[state.nextId % NAMES.length]}`, role: 'Driver', driver: true, tag: 'D', fireteam: null, weapon: 'carbine', ammo: WEAPONS.carbine.rounds, smoke: 0, building: null, squad: t.squad, vehicle: t.id, mounted: true });
      if (near) {
        near.transport = t.id; t.fixedGun = near.id;
        t.name = near.name + ' transport';
      } else if (state.musters) t.loads = [];
      vsq('truck', t, [t.id, d.id]);
    }
    return [bx0, by0, sid];
  };
  return { add, man, spawnForce };
}

export function createGame(map, terrain, { seed = 1234, scenario = SCENARIO, army = null, redArmy = null, muster = false, invasion = muster, prep = undefined, ai = false, aiArtillery = true, defendAI = false, aiLevel = 'normal', small = false, scenarioId = null } = {}) {
  const proj = makeProjection(map.bbox);
  const state = { version: 4, breaches: [], damage: {}, shellSpend: { blue: 0, red: 0 }, aircraft: (scenario.aircraft || []).map(a => ({ ...a })), time: 0, tick: 0, paused: false, rng: seed, nextId: 1, units: [], squads: [], effects: [], smoke: [], incoming: [], craters: [], crates: [], wire: [], mines: [], wind: 0.25 * Math.sin(seed * 12.9898), log: [], winner: null, aiLevel: ['easy', 'normal', 'hard'].includes(aiLevel) ? aiLevel : 'normal' };   // wind: the way smoke drifts (Lancaster: mostly westerly, so drifting east)
  if (scenarioId) { setupScenario(state, { map, terrain }, scenarioId, forces(state, map, terrain)); return state; }   // a small scenario (scenarios.js)
  const deployed = !muster && isDeployed(army) ? cleanDeploy(army) : null, buy = muster ? {} : deployed ? deployTotal(deployed) : cleanArmy(army || scenario.army || DEFAULT_ARMY, DEFENDER_BUDGET); state.army = buy; if (deployed) state.deploy = deployed;
  const redBuy = redArmy ? cleanArmy(redArmy) : null; if (redBuy) state.redArmy = redBuy;   // two players: the attacker bought a force too
  // Invasion players deploy on the map. Prebuilt armies are still supported for scenarios.
  if (muster && invasion && prep===0 && redBuy && !Object.keys(redBuy).length) state.paused = true;
  if (muster) { state.musters = { blue: newMuster('blue', DEFENDER_BUDGET) }; if (redBuy) state.musters.red = newMuster('red', Math.round((BUDGET - armyCost(redBuy)) * 10) / 10); }
  const aiOn = !!(ai && muster && invasion && !redBuy);   // playing the defender alone: the attackers are the computer's (redai.js)
  if (aiOn) { state.redArmy = {}; state.musters.red = newMuster('red', BUDGET); }
  const { add, spawnForce } = forces(state, map, terrain);
  const bases = small && invasion ? { defender: SMALL.defender, attacker: SMALL.attacker } : BASES;   // Dec 18: the small map's bases
  // --- Blue (defenders): the sections bought, on foot near the castle (the first rifle squad on the castle itself) ---
  let bx0, by0;
  if (muster) [bx0, by0] = proj.toXY(scenario.blue.lat, scenario.blue.lon);   // nothing yet: bought during the game
  else if (deployed) {   // each purchase at the point the defender chose: the base on the north bank or a Lune bridge
    const pts = deployPoints(map, terrain); let sid = 1;
    for (const [pid, a] of Object.entries(deployed)) { const pt = pts.find(q => q.id === pid) || pts[0]; if (!pt) continue;
      const r = spawnForce('blue', a, pt.x, pt.y, pt.back, sid); sid = r[2]; if (bx0 == null) [bx0, by0] = r; }
    if (bx0 == null) [bx0, by0] = proj.toXY(scenario.blue.lat, scenario.blue.lon);
  } else [bx0, by0] = spawnForce('blue', buy, ...proj.toXY(scenario.blue.lat, scenario.blue.lon), Math.PI, 1);
  if (redBuy) {   // --- Red (attackers, a second player): their own bought force, just out from their Morecambe base towards the defenders' ---
    const [ux, uy] = proj.toXY(bases.attacker.lat, bases.attacker.lon), [dx, dy] = proj.toXY(bases.defender.lat, bases.defender.lon), dd = Math.hypot(dx - ux, dy - uy) || 1;
    spawnForce('red', redBuy, ux + (dx - ux) / dd * RED_START, uy + (dy - uy) / dd * RED_START, Math.atan2(uy - dy, ux - dx), 201);
  } else if (!aiOn) {
    // Red defenders: pairs on the upper floors of buildings near Dalton Square.
    { const [rx, ry] = proj.toXY(scenario.red.lat, scenario.red.lon); const used = new Set();
      for (let i = 0; i < scenario.red.count; i++) {
        if (i % 2 === 0) { const bi = nearestBuilding(map, rx + (i - 2) * 25, ry, 2, used); if (bi == null) break; used.add(bi); state._b = bi; }
        const bi = state._b; const b = map.buildings[bi]; const p = windowCell(terrain, bi, bx0, by0, i % 2) || pointInBuilding(terrain, bi, ...centroid(b.poly));   // at a window facing the way the attack comes (Dec 17: only men near a wall see out)
        if (!p) continue;
        const u = add('red', p[0] + (i % 2) * 2, p[1], { building: bi, floor: Math.min(b.levels - 1, 1 + (i % 2)), squad: 101 + Math.floor(i / 2) });
        if (buildingAt(terrain, u.x, u.y) !== bi) { u.x = p[0]; u.y = p[1]; }
      }
      delete state._b; }
    { const bl = state.units.filter(u => u.team === 'blue'), bx = bl.length ? bl.reduce((a, u) => a + u.x, 0) / bl.length : bx0, by = bl.length ? bl.reduce((a, u) => a + u.y, 0) / bl.length : by0;
      for (const u of state.units) if (u.team === 'red') u.facing = Math.atan2(by - u.y, bx - u.x); }   // they watch the way the attack will come
  }
  // The two sides: who defends and who attacks, and where each one's supply base is.
  { const roles = scenario.sides || { blue: 'defender', red: 'attacker' }; state.sides = {};
    for (const [team, role] of Object.entries(roles)) { const base = placeBase(map, terrain, proj, bases[role]); state.sides[team] = { role, base, entries: [] }; } }   // (the attackers no longer come in from the south edge: their base is in Morecambe)
  if (invasion) {
    setupInvasion(state, map, () => rng(state), terrain, prep, small);
    if (aiOn) setupAI(state,aiArtillery);
    const side = state.sides[roleTeam(state, 'defender')], b = side.base;
    if (b) {
      let w = placeBase(map, terrain, proj, small ? SMALL.warehouse : WAREHOUSE);
      if (!w || Math.hypot(w.x - b.x, w.y - b.y) < 50) {   // (other maps: 260 m up the road from the base)
        const road = roadChain(terrain, b.x, b.y, b.x, b.y - 400, 340), [x,y] = road.at(Math.min(260, road.length)), p = nearestVehicleSpot(terrain, x, y, 50, true);
        w = p && { x: p[0], y: p[1] };
      }
      if (w) side.warehouse = { x: w.x, y: w.y, r: SUPPLY.baseR, name: 'Supply warehouse' };
    }
    // Dec 16 (Yusuf): every game starts with two general supplies crates at Objective 1 (only there).
    const o1 = state.invasion.objectives[0], team = roleTeam(state, 'defender');
    if (o1 && o1.drop) ['supplies', 'supplies'].forEach((ammo, k) => {
      let x = o1.drop.x + (k ? 3 : -3), y = o1.drop.y; if (!inObjective(o1, x, y) || !passable(terrain, x, y)) { x = o1.drop.x; y = o1.drop.y + (k ? 2 : -2); }
      state.crates.push({ ...makeLoad(ammo), layer: 0, id: state.nextEffect = (state.nextEffect || 0) + 1, team, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: 0, start: true });
    });
  }
  if (!redBuy) for (const u of state.units) if (u.team === 'red') { let sq = state.squads.find(q => q.id === u.squad); if (!sq) state.squads.push(sq = { id: u.squad, team: 'red', name: `Enemy pair ${u.squad - 100}`, unitIds: [], formation: 'column', facing: Math.PI, spacing: SPACING, teams: [] }); sq.unitIds.push(u.id); }
  if (defendAI && muster && invasion && redBuy) startDefender(state,{map,terrain},applyCommand);
  return state;
}

// On-map purchasing. Classic rally posts are only available outside Invasion.
export const RALLY = { max: 6, snap: 40, apart: 40, gap: 6 };
const newMuster = (team, money) => ({ team, posts: [], spent: 0, money, next: 1 });
export const musterOf = (state, team = 'blue') => (state.musters && state.musters[team]) || null;
export const musterPoints = (state, team = 'blue') => { const m = musterOf(state, team); if (!m) return []; const b = state.sides && state.sides[m.team] && state.sides[m.team].base;
  return [...(b ? [{ id: 'base', name: attacking(state,team) ? 'HQ' : state.sides[team].warehouse ? 'Army base' : 'Supply base', x: b.x, y: b.y, base: true }] : []), ...m.posts]; };
// Invasion includes income, purchases and capture bonuses. Other scenarios use a fixed opening balance.
export function fundsLeft(state, team) {
  const purse = musterOf(state, team);
  if (purse) return Math.floor(purse.money * 1e6 + 1e-5);
  const starting = team === 'blue' ? DEFENDER_BUDGET - armyCost(state.army) : BUDGET - armyCost(state.redArmy);
  return Math.round(starting * 1e6) - state.shellSpend[team];
}
export const musterLeft = (state, team = 'blue') => musterOf(state, team) ? fundsLeft(state, team) / 1e6 : 0;
// How many of a catalogue item the side has on the map now (bought ones with anyone still alive): at most MAX_EACH at once.
export const musterBought = (state, id, team = 'blue') => state.squads.filter(q => q.team === team && q.item === id && q.unitIds.some(uid => { const u = state.units.find(v => v.id === uid); return u && u.alive; })).length;
export const CHEAPEST = Math.min(...CATALOGUE.map(c => c.cost));
function applyMuster(state, ctx, cmd) {
  const { map, terrain } = ctx, m = musterOf(state, cmd.team); if (!m) return;
  const say = msg => state.log.push({ team: cmd.team, t: state.time, msg });
  const setup = cmd.type === 'buy' && cmd.at === 'objective-1';
  if (setup && !firstObjectiveSetup(state,m.team,0)) return;
  if (state.invasion && m.team === roleTeam(state,'defender') && !setup &&
      (cmd.type !== 'buy' || cmd.at !== 'base')) return;
  if (cmd.type === 'armyBase') {
    if (!attacking(state,m.team) || !captured(state,cmd.zone) || state.winner) return;
    if (baseAt(state,cmd.zone)) return say('This objective already has an army base');
    const p = roadPin(state,ctx,cmd.x,cmd.y,cmd.zone);
    if (!p) return say('Choose a road inside the objective or within 100 m of it');
    const n = cmd.zone + 1;
    m.posts.push({ ...p, id:'army-'+n, n, name:'Army base '+n, zone:cmd.zone });
    return say('Army base '+n+' ready. Collect supplies at the objective.');
  }
  // Dec 17 (Yusuf): in Invasion the attackers choose where their HQ goes (until play starts) and put rally posts
  // anywhere in the blue zone (the defenders' no-entry zone), instead of fixed deployment pins.
  const attackerZone = (x, y) => inRally(state, ctx, x, y) && !inNoPlayer(state, ctx, x, y);
  if (state.invasion && cmd.type !== 'buy' && !(attacking(state, m.team) && ['rallyPost', 'removePost', 'placeHQ'].includes(cmd.type))) return;
  if (cmd.type === 'placeHQ') {
    const b = state.sides[m.team]?.base;
    if (!b || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y) || !openingDeployment(state)) return;
    const sp = nearestVehicleSpot(terrain, cmd.x, cmd.y, RALLY.snap, true); if (!sp) return say('The HQ has to be on a road');
    if (!attackerZone(sp[0], sp[1])) return say('Put the HQ on a road in the blue zone');
    if (m.posts.some(q => q.zone == null && Math.hypot(q.x - sp[0], q.y - sp[1]) < RALLY.apart)) return say('Too close to a rally post');
    b.x = sp[0]; b.y = sp[1];
    return say('HQ placed');
  }
  if (cmd.type === 'rallyPost') {
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
    if (m.posts.filter(q => q.zone == null).length >= RALLY.max) { say(`All ${RALLY.max} rally posts are placed`); return; }
    const sp = nearestVehicleSpot(terrain, cmd.x, cmd.y, RALLY.snap, true); if (!sp) { say('A rally post has to be on a road'); return; }
    if (m.team === roleTeam(state, 'defender') && inNoEntry(state, ctx, sp[0], sp[1])) { say('Not in the defenders\' no-entry zone'); return; }
    if (state.invasion && attacking(state, m.team) && !attackerZone(sp[0], sp[1])) { say('Rally posts go on a road in the blue zone'); return; }
    if (inNoPlayer(state, ctx, sp[0], sp[1])) { say('Not in the no-player zone'); return; }
    if (musterPoints(state, m.team).some(q => Math.hypot(q.x - sp[0], q.y - sp[1]) < RALLY.apart)) { say('Too close to another rally post'); return; }
    let n = 1; while (m.posts.some(q => q.zone == null && q.n === n)) n++;
    m.posts.push({ id: 'post-' + m.next++, n, name: `RP${n}`, x: sp[0], y: sp[1] }); m.posts.sort((a, b) => a.n - b.n);
    say(`Rally post ${n} placed`); return;
  }
  if (cmd.type === 'removePost') { const q = m.posts.find(p => p.id === cmd.id && p.zone == null); if (q) { m.posts = m.posts.filter(p => p !== q); say(`${q.name} removed`); } return; }
  // buy one of a catalogue item at a point
  const c = CATALOGUE.find(x => x.id === cmd.item);
  let pt = musterPoints(state, m.team).find(q => q.id === cmd.at);
  if (cmd.at === 'entry' && state.ai?.team === m.team) {   // the attacking AI: a road in over the north edge
    const e = aiEntries(state, ctx).find(q => Math.hypot(q.x - cmd.x, q.y - cmd.y) < 1);
    if (e) pt = { x: e.x, y: e.y, name: 'the north edge', entry: e };
  }
  if (setup) {
    const o = state.invasion.objectives[0];
    const p = cmd.x == null && cmd.y == null ? o.drop : cmd;
    if (!setupGround(terrain,o,p.x,p.y)) return say('Choose open ground inside Objective 1');
    pt={x:p.x,y:p.y,name:o.name};
  }
  const initial = attacking(state,m.team) && openingDeployment(state) &&
    (cmd.at === 'road' || (pt && pt.zone == null && inRally(state,ctx,pt.x,pt.y)));
  if (initial && cmd.at === 'road') {
    const pin = roadPin(state,ctx,cmd.x,cmd.y);
    if (!pin) return say('Choose a road in the protected starting area');
    pt = { ...pin, name:'deployment pin' };
  }
  if (!c || !pt || state.winner || c.attackerOnly && !attacking(state,m.team)) return;
  // Small map (Dec 18, Yusuf): attacking artillery must be outside the defenders' no-entry zone (where the HQ starts).
  if (state.invasion?.small && attacking(state,m.team) && c.section === 'Artillery section' && inNoEntry(state,ctx,pt.x,pt.y))
    return say(`Artillery can't be placed in the defenders' no-entry zone: buy the ${c.name} at a rally post outside it`);
  if (setup && deploymentSize(c)>objectiveRoom(state,state.invasion.objectives[0]))
    return say(`Not enough room at Objective 1 · ${OBJECTIVE_LIMIT} defenders maximum`);
  const forward = pt.zone != null;
  if (forward && (!attacking(state,m.team) || !captured(state,pt.zone))) return;
  m.bought = m.bought || {};
  if (!cmd.replacement && musterBought(state, c.id, m.team) >= MAX_EACH) { say(`No more than ${MAX_EACH} of each on the map at once`); return; }
  if (c.cost > m.money + 1e-9) { say(`Not enough money left for a ${c.name}`); return; }
  const base = musterPoints(state, m.team).find(q => q.base), foe = Object.entries(state.sides || {}).find(([t]) => t !== m.team), fb = foe && foe[1].base;
  const away = base && fb ? (() => { const d = Math.hypot(base.x - fb.x, base.y - fb.y) || 1; return [pt.x + (base.x - fb.x) / d * 2000, pt.y + (base.y - fb.y) / d * 2000]; })() : [pt.x, pt.y + 2000];
  const rear = pt.entry ? [pt.entry.ex, pt.entry.ey] : pt.base || !base || Math.hypot(base.x - pt.x, base.y - pt.y) < 150 ? away : [base.x, base.y];   // the defenders' rear: back towards their base (at the base: away from the enemy's)
  const protectedRoad = initial ? (x,y) => inRally(state,ctx,x,y) && !inNoPlayer(state,ctx,x,y)
    : state.invasion ? (x,y) => !inNoPlayer(state,ctx,x,y) : null;   // Dec 17: never a column into the no-player zone
  const col = setup ? null : roadChain(terrain, pt.x, pt.y, rear[0], rear[1], 800, protectedRoad);
  const firstSq = state.squads.length, firstUnit = state.units.length;
  const before = { nextId:state.nextId, rng:state.rng, counters:{...state.counters[m.team]} };
  let sid = m.team === 'blue' ? 1 : 201;
  while (state.squads.some(q => q.id === sid || q.id === sid + 1)) sid++;
  forces(state, map, terrain).spawnForce(m.team, { [c.id]: 1 }, pt.x, pt.y, setup ? Math.PI/2 : col.heading(0) + Math.PI, sid);
  const fresh = state.squads.slice(firstSq); if (!fresh.length) { say(`No room for a ${c.name} at ${pt.name}`); return; }
  const air = c.id === 'chinook', onRoad = (initial || forward) && !air;   // a helicopter lands on clear ground by the base, not in the column
  const placed = air ? true : setup ? layoutAtObjective(state,terrain,pt,fresh,firstUnit)
    : layoutColumn(state,terrain,col,fresh,onRoad);
  if (!placed ||
      (onRoad && state.units.slice(firstUnit).some(u=>
        !terrain.carRoad[terrain.at(u.x,u.y)] || (initial && !protectedRoad(u.x,u.y))))) {
    state.squads.length = firstSq; state.units.length = firstUnit;
    state.nextId = before.nextId; state.rng = before.rng; state.counters[m.team] = before.counters;
    return say(setup ? 'No room here. Try another point in Objective 1.' : 'No room on this road. Move the column or choose another road.');
  }
  // Units keep their personal starting load. No spare crates spawn at a forward base.
  if (forward || setup) for (const u of state.units.slice(firstUnit)) {
    if (u.kind === 'gun') u.cargo = 0;
    if (u.kind === 'truck') u.loads = [];
  }
  for (const q of fresh) {
    if (q.kind !== 'truck' || c.id === 'truck' || c.id === 'chinook' || q.apc) q.item = c.id;
    // A rally label belongs to the original deployment. Moving a squad or
    // sending it through another rally does not change its name.
    if (attacking(state,m.team) && pt.id) {
      q.spawnPoint=pt.id;
      if (pt.zone==null && !pt.base && pt.n) {
        q.name+=' RP'+pt.n;
        const v=state.units.find(u=>u.squad===q.id && isVehicle(u));
        if (v) v.name=q.name;
      }
    }
    if (pt.base && !q.kind) for (const u of state.units) if (u.squad === q.id) u.atBase = true;
  }
  m.spent += c.cost; m.money -= c.cost; m.bought[c.id] = (m.bought[c.id] || 0) + 1; const army = m.team === 'blue' ? state.army : state.redArmy;
  army[c.id] = (army[c.id] || 0) + 1;
  say(`${fresh.map(q => q.name).join(', ')} arrived at ${pt.name}`);
}
// A line along the roads from (x, y) back towards (rx, ry), up to L metres: at(s) is the point s metres back from the head,
// heading(s) the way the column faces there (towards the head). Past the end of the road it carries on in a straight line.
export function roadChain(terrain, x, y, rx, ry, L = 800, allowed = null) {
  const { w } = terrain, ok = i => terrain.carRoad[i] && !(terrain.deckId && terrain.deckId[i] >= 0);
  const sp = nearestVehicleSpot(terrain, x, y, 60, true) || [x, y], [cx, cy] = terrain.toCell(sp[0], sp[1]), s0 = cy * w + cx;
  const dist = new Map([[s0, 0]]), prev = new Map(), queue = [s0];
  for (let qi = 0; qi < queue.length; qi++) { const i = queue[qi], d = dist.get(i), ix = i % w, iy = (i - ix) / w; if (d > L) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = ix + dx, ny = iy + dy; if (!terrain.inside(nx, ny)) continue; const j = ny * w + nx;
      if (dist.has(j) || !ok(j) || (allowed && !allowed(...terrain.cellCentre(nx,ny)))) continue; dist.set(j, d + (dx && dy ? 1.414 : 1) * CELL); prev.set(j, i); queue.push(j); } }
  let maxD = 0; for (const d of dist.values()) maxD = Math.max(maxD, d);
  let end = s0, best = Infinity; for (const [i, d] of dist) { if (d < Math.min(L, maxD) * 0.6) continue; const [px, py] = terrain.cellCentre(i % w, Math.floor(i / w)), sc = Math.hypot(px - rx, py - ry) - d * 0.2; if (sc < best) { best = sc; end = i; } }
  const cells = []; for (let i = end; i != null; i = prev.get(i)) cells.push(i); cells.reverse();
  let pts = cells.map(i => terrain.cellCentre(i % w, Math.floor(i / w))); pts[0] = sp.slice();
  pts = pts.map((p, k) => { if (!k || k === pts.length - 1) return p; const a = pts[Math.max(0, k - 2)], b = pts[Math.min(pts.length - 1, k + 2)]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });   // smooth the grid's zigzags
  const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const total = cum[cum.length - 1], last = pts.length > 1 ? Math.atan2(pts[pts.length - 1][1] - pts[pts.length - 2][1], pts[pts.length - 1][0] - pts[pts.length - 2][0]) : Math.atan2(ry - sp[1], rx - sp[0]);
  const at = s => { if (s >= total) { const e = pts[pts.length - 1], r = s - total; return [e[0] + Math.cos(last) * r, e[1] + Math.sin(last) * r]; }
    let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const t = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t]; };
  const heading = s => { const a = at(Math.max(0, s - 2)), b = at(s + 2); return Math.atan2(a[1] - b[1], a[0] - b[0]); };
  return { at, heading, length: total };
}
// Line up newly bought squads along a road chain, behind anyone already standing at its head.
function layoutColumn(state, terrain, col, squads, roadOnly = false) {
  const byId = id => state.units.find(u => u.id === id), mine = new Set(squads.flatMap(q => q.unitIds));
  for (const q of squads) if (q.tube) mine.add(q.tube);
  const others = state.units.filter(u => u.alive && !u.mounted && !mine.has(u.id));
  const vlen = v => v.kind === 'tank' ? TANK.len + 4 : v.kind === 'gun' ? (v.carried ? 0 : GUN.len * 2 + 2) : TRUCK.len + 3;   // a towed gun: truck + gun
  const need = squads.reduce((a, q) => { const v = isVehicle(q) ? byId(q.unitIds[0]) : null; return a + (v ? vlen(v) : q.unitIds.length * SPACING) + RALLY.gap; }, 0);
  const clear = (a, b) => { for (let s = a; s <= b; s += 2) { const [x, y] = col.at(s); if (others.some(u => Math.hypot(u.x - x, u.y - y) < (isVehicle(u) ? vlen(u) / 2 + 1 : 2.5))) return false; } return true; };
  let s = 0; while (s < 1500 && !clear(s, s + need)) s += 4;
  if (roadOnly && s + need - RALLY.gap > col.length) return false;
  const put = (u, at, face, veh) => { const [x0, y0] = col.at(at), [x, y] = roadOnly ? (nearestVehicleSpot(terrain,x0,y0,6,true) || [x0,y0]) : veh ? (nearestVehicleSpot(terrain, x0, y0, 60) || [x0, y0]) : nearestOpen(terrain, x0, y0);
    u.x = x; u.y = y; u.layer = 0; u.floor = 0; u.path = []; u.order = null; u.facing = face; if (u.turret != null) u.turret = face; u.building = buildingAt(terrain, x, y); };
  for (const q of squads) {
    const face = col.heading(s);
    if (isVehicle(q)) { const v = byId(q.unitIds[0]), L = vlen(v), f = col.heading(s + L / 2); put(v, s + L / 2, f, true);
      for (const id of q.unitIds.slice(1)) { const c = byId(id); if (c) { c.x = v.x; c.y = v.y; c.facing = f; c.building = null; c.layer = 0; } }
      q.x = v.x; q.y = v.y; q.facing = f; s += L + RALLY.gap; continue; }
    const mem = q.unitIds.map(byId).filter(Boolean);
    mem.forEach((u, k) => put(u, s + k * SPACING, col.heading(s + k * SPACING), false));
    const tube = q.tube && byId(q.tube); if (tube) { const g = mem.find(u => u.role === 'Gunner') || mem[0]; tube.x = g.x; tube.y = g.y; tube.facing = tube.turret = g.facing; }
    q.formation = 'column'; q.facing = face; q.x = mem.reduce((a, u) => a + u.x, 0) / mem.length; q.y = mem.reduce((a, u) => a + u.y, 0) / mem.length;
    for (const t of q.teams || []) { t.formation = 'column'; t.facing = face; }
    s += mem.length * SPACING + RALLY.gap;
  }
  return true;
}

// A route through the player's own points: one path per leg, joined. Null if any leg is impossible.
// Each leg ends exactly on its point, so the points can be found again in the path (to show the ones still ahead).
export function routePath(terrain, sx, sy, via, tx, ty, opts = {}) {
  const pts = [...(via || []), [tx, ty]], out = []; let ax = sx, ay = sy, layer = opts.startLayer || 0;
  for (let k = 0; k < pts.length; k++) {
    const last = k === pts.length - 1, allow = [k === 0 ? opts.fromBuilding : buildingAt(terrain, ax, ay), last ? opts.toBuilding : buildingAt(terrain, ...pts[k])];
    const leg = findPath(terrain, ax, ay, pts[k][0], pts[k][1], allow, { startLayer: layer, vehicle: opts.vehicle, through: opts.through, avoid: opts.avoid });
    if (!leg) return null;
    out.push(...leg); [ax, ay] = pts[k]; layer = leg.length ? leg[leg.length - 1][2] || 0 : layer;
  }
  return out;
}
const cleanAvoid = v => Array.isArray(v) && v.length ? v.filter(a => a && Number.isFinite(a.x) && Number.isFinite(a.y) && a.r > 0).slice(0, 24).map(a => ({ x: a.x, y: a.y, r: Math.min(60, a.r), w: Math.min(12, a.w || 6) })) : null;
const cleanVia = v => Array.isArray(v) ? v.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(0, 8).map(p => [p[0], p[1]]) : [];
// Send a group to (x, y) in its formation. Long moves: the leader leads, the others keep their places in the formation
// around him (squeezing into file where the way is narrow), then everyone walks to his own slot.
function orderGroup(state, ctx, key, g, mem, x, y, facing, floorCmd, via = [], fanOut = false) {
  const { map, terrain } = ctx; const S = g.spacing || SPACING;
  const plan = planFormation(terrain, g.formation, mem.length, x, y, facing, S, map);
  const offs = formationOffsets(g.formation, mem.length, S);
  // Match the men to their places at the start of the move. Using the distant
  // end point here reverses a column and sends the rear men through the front.
  const leader=mem[0], first=via[0] || [x,y];
  const h=Math.hypot(first[0]-leader.x,first[1]-leader.y)<3 ? facing :
    Math.atan2(first[1]-leader.y,first[0]-leader.x);
  const start=formationSlots(g.formation,mem.length,leader.x,leader.y,h,S);
  const cost=(u,k)=>(u.x-start[k][0])**2+(u.y-start[k][1])**2;
  const slotOf=new Map(mem.map((u,i)=>[u,i]));
  // Swap pairs only if the total crossing distance decreases. Keep the leader.
  for (let pass=0;pass<mem.length;pass++) {
    let changed=false;
    for (let i=1;i<mem.length;i++) for (let j=i+1;j<mem.length;j++) {
      const a=mem[i],b=mem[j],k=slotOf.get(a),l=slotOf.get(b);
      if (cost(a,l)+cost(b,k)+.01>=cost(a,k)+cost(b,l)) continue;
      slotOf.set(a,l); slotOf.set(b,k); changed=true;
    }
    if (!changed) break;
  }
  // Ignore this group's previous markers as it re-forms. Reserve each new
  // slot before routing to it, including the leader's.
  const unassigned=new Set(mem);
  const target = u => {
    const k=slotOf.get(u), b=plan.building[k];
    const floor=b==null ? 0 : Math.max(0,Math.min((map.buildings[b].levels||1)-1,
      floorCmd ?? (u.building===b ? u.floor : 0)));
    const valid=b!=null ? (px,py)=>buildingAt(terrain,px,py)===b : (px,py)=>passable(terrain,px,py);
    const gap=fanOut && b==null ? Math.min(3,S) : NPC.reserve;
    const [x,y]=claimed(state,u,...plan.targets[k],valid,floor,gap,unassigned);
    unassigned.delete(u);
    return {x,y,building:b,floor};
  };
  const lt=target(leader);
  // A dismount is a fan-out from the ramp, not a march behind the driver.
  const far = !fanOut && (Math.hypot(x-leader.x,y-leader.y)>8 || via.length>0) && mem.length>1;
  const through=!!g.through, avoid=g.avoid || null;
  const lpath=routePath(terrain, leader.x, leader.y, via, lt.x, lt.y, {
    startLayer:leader.layer, fromBuilding:leader.building, toBuilding:lt.building, through, avoid });
  if (!lpath) return false;   // the player's route can't be walked: nobody moves
  g.via = via;
  for (const u of mem) {
    const t=u===leader ? lt : target(u);
    u.stairsLeft = 0;
    const order = { kind: 'move', x: t.x, y: t.y, building: t.building, floor: t.floor, face: facing, group: key, mode: g.mode || 'normal', ...(through ? { through } : {}) };
    if (far && lpath && u !== leader) {
      const k = slotOf.get(u), o0 = offs[0];
      Object.assign(order, { follow: leader.id, off: [offs[k][0] - o0[0], offs[k][1] - o0[1]], rank: k });
      u.order = order; u.path = []; continue;
    }
    const path = u === leader ? lpath : findPath(terrain, u.x, u.y, t.x, t.y, [u.building, t.building], { startLayer: u.layer || 0, through, avoid });
    if (!path) continue;
    if (u === leader && far) Object.assign(order, { lead: true, spacing:S, trail: [[u.x, u.y]], pace:0.45 });
    u.order = order; u.path = path;
  }
  return true;
}

function nearestRoad(map, x, y) {
  let best = [x, y], bd = Infinity;
  for (const r of map.roads) for (let i = 1; i < r.line.length; i++) { const [ax, ay] = r.line[i - 1], dx = r.line[i][0] - ax, dy = r.line[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * t - x, ay + dy * t - y); if (d < bd) { bd = d; best = [ax + dx * t, ay + dy * t]; } }
  return best;
}
// --- Commands: the only way a client changes the game. Validated here (server-side later). ---
export function applyCommand(state, ctx, cmd, assaultId=null) {
  const { map, terrain } = ctx;
  syncTraps(terrain,state.traps); syncBarriers(terrain, state); terrain.walker = cmd.team; terrain.buildingWire=false;
  if (cmd.type==='assault' || cmd.type==='cancelAssault') return assaultCommand(state,ctx,cmd);
  if (['extraction','removeExtraction','evacuate'].includes(cmd.type)) return medicalCommand(state,ctx,cmd);
  if (cmd.type === 'plan') {
    planCommand(state,ctx,cmd,stopWork);
    syncTraps(terrain,state.traps);
    return;
  }
  if (cmd.type === 'pickupSoldiers' || cmd.type === 'dropSoldiers') return passengerOrder(state,ctx,cmd);
  if (cmd.type === 'goTo') return goTo(state, ctx, { ...cmd, trucks: Array.isArray(cmd.trucks) ? cmd.trucks.filter(Number.isInteger).slice(0, 20) : [] });
  if (cmd.type === 'dispatch') return dispatch(state, ctx, cmd);
  if (cmd.type === 'mission') return createMission(state, ctx, cmd);
  if (cmd.type === 'missionRoute') return moveRoutePoint(state, ctx, cmd);
  if (cmd.type === 'cancelMission') return cancelMission(state, cmd);
  if (cmd.type === 'missionDest') return missionDest(state, ctx, cmd);
  if (cmd.type === 'collectSupplies') {
    if (!attacking(state,cmd.team) || !captured(state,cmd.zone) || state.winner) return;
    const t = state.units.find(u=>u.id===cmd.truck);
    const pickup = supplyBase(state,cmd.team,t,cmd.zone);
    if (!pickup || !idleTruck(state,t,cmd.team) || freeCrates(state,t)<1 || !makeLoad(cmd.ammo,cmd.cal)) return;
    if (!driveTo(state,ctx,t,pickup.x,pickup.y)) {
      state.log.push({ team: cmd.team,t:state.time,msg:t.name+' cannot reach '+pickup.name}); return;
    }
    t.run = { phase:'toBase', pickup, collect:true, ammo:cmd.ammo, cal:cmd.cal };
    state.log.push({ team: cmd.team,t:state.time,msg:t.name+' collecting supplies from '+pickup.name});
    return;
  }
  if (cmd.type === 'replaceCrew' || cmd.type === 'replaceTruck') return replaceTeam(state, ctx, cmd);
  if (state.scenario && scenarioCommand(state, cmd, ctx)) return;
  if (cmd.type === 'beginScenario') { if (state.scenario && inPrep(state)) { state.scenario.prep = state.time; state.paused = false; } return; }   // ready early
  if (cmd.type === 'pause') {
    if (!cmd.paused && !state.invasion?.prep && openingDeployment(state) && state.musters?.red && !state.ai && !state.units.some(u=>u.team==='red')) {
      state.log.push({ team: cmd.team, t:state.time, msg:'Waiting for the attackers to deploy on a protected road' }); return;
    }
    state.paused = !!cmd.paused; return;
  }
  if (cmd.type === 'armyBase' || cmd.type === 'rallyPost' || cmd.type === 'removePost' || cmd.type === 'placeHQ' || cmd.type === 'buy') { applyMuster(state, ctx, { ...cmd, replacement:false }); return; }
  // Groups: cmd.groups (["1", "1A", ...]) or the older cmd.squadIds ([1, ...]); only your own.
  const keys = (cmd.groups || (cmd.squadIds || []).map(String)).filter(k => groupOf(state, k) && groupOwner(state, k) === cmd.team);
  const groups = keys.map(k => [k, groupOf(state, k)]);
  if (keys.length && !cmd.unitIds) cmd = { ...cmd, unitIds: [...new Set(groups.flatMap(([, g]) => g.unitIds))] };
  const units = (cmd.unitIds || []).map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive && u.team === cmd.team && !u.broken);
  if (cmd.type==='stop') {
    const active=new Set(units.map(u=>u.assault).filter(Boolean));
    for(const id of active) assaultCommand(state,ctx,{type:'cancelAssault',id,team:cmd.team});
  }
  if (units.some(u=>u.assault && u.assault!==assaultId)) {
    state.log.push({team:cmd.team,t:state.time,msg:'Cancel the assault or press Stop before reassigning these units'});
    return;
  }
  if (units.some(u=>u.evacTrip) || units.some(u=>u.carrying) && cmd.type!=='stop') return;
  if (cmd.type==='wallAttack') return wallOrder(state,ctx,cmd,units);
  if (cmd.type === 'breach') { breach(state, ctx, units, cmd); return; }
  if (cmd.type==='climb') {
    const free=units.filter(u=>!u.kind && !u.mounted && !u.work && !u.shelter && !u.rescue && !u.patientOf && !u.board && !u.station);
    const h=state.hasco?.filter(h=>h.team===cmd.team && free.some(u=>Math.hypot(u.x-h.x,u.y-h.y)<30))
      .sort((a,b)=>Math.hypot(a.x-free[0].x,a.y-free[0].y)-Math.hypot(b.x-free[0].x,b.y-free[0].y))[0];
    if(!h) return;
    for(const along of [0,-2.4,2.4]) {
      const [x,y]=offset(h,along,HASCO.step);
      if(state.units.some(v=>v.alive && !v.mounted && (Math.hypot(v.x-x,v.y-y)<1 ||
          v.order?.wall===h.id && Math.hypot(v.order.x-x,v.order.y-y)<1))) continue;
      const u=free.filter(v=>Math.hypot(v.x-h.x,v.y-h.y)<30 && !v.onStep)
        .sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
      if(!u) break;
      const path=findPath(terrain,u.x,u.y,x,y,[u.building],{team:u.team,startLayer:u.layer});
      free.splice(free.indexOf(u),1);
      if(!path) continue;
      if(u.area) dropArea(state,u.squad);
      u.path=path; u.reaction=u.response=null;
      u.order={kind:'move',wall:h.id,x,y,face:h.angle-Math.PI/2,floor:0,building:null,mode:'normal'};
    }
    return;
  }
  if (cmd.type === 'runner') { sendRunner(state, ctx, units); return; }
  if (['move', 'squadMove', 'formation', 'floor', 'spacing', 'board', 'lay', 'stop'].includes(cmd.type)) {
    if (cmd.type !== 'stop' && units.some(u => u.shelter)) {
      state.log.push({ team: cmd.team, t: state.time, msg: 'Taking cover until a minute passes without a nearby impact' });
      return;
    }
    for (const sq of new Set(units.filter(u => u.area).map(u => u.squad))) dropArea(state, sq);   // a direct order ends a squad's defence area
    for (const u of units) if (u.convoy) { leaveMission(state,u); state.log.push({ team: cmd.team, t: state.time, msg: u.name + ' left its supply mission' }); }
    for (const u of units) {
      delete u.rerouteAt;
      delete u.demolition;
      if(u.evac) cancelRescue(state,u);
      if (u.pickup) { const truck = state.units.find(t => t.id === u.pickup); if (truck) cancelTrip(state,truck,'Pickup cancelled'); }
      if (u.shelter) u.shelter.resume = null;
      u.reaction=null; u.hide=null; u.response=null; delete u.groupHit;
      // The computer's own halt under fire must not cancel the response.
      if (state.ai?.team!==u.team) u.replyUntil=0;
      if (u.breach || u.runner) { u.order = null; u.path = []; u.breach = null; u.runner = null; }
      u.stairsLeft = 0;
    }
  }
  if (cmd.type === 'focus') {
    // a place for the group to focus on: 'watch' (ambush), 'suppress' (suppressive fire), or null to clear
    for (const [, g] of groups) {
      if (g.kind === 'gun') continue;   // the gun has no direct fire: it takes fire missions instead
      const f = cmd.mode && Number.isFinite(cmd.x) ? { x: cmd.x, y: cmd.y, r: Math.max(5, Math.min(40, cmd.r || 12)), mode: cmd.mode === 'suppress' ? 'suppress' : 'watch' } : null;
      g.focus = f;
      for (const id of g.unitIds) { const u = state.units.find(v => v.id === id); if (!u || !u.alive) continue;
        u.focus = f ? { ...f } : null; u.supStopped = false; u.supActive = false;
        if (f) { const a = Math.atan2(f.y - u.y, f.x - u.x); if (u.kind === 'tank' || u.apc) u.turretGoal = a; else if (u.order) u.order.face = a; else u.facing = a; } }
    }
    return;
  }
  if (cmd.type === 'smoke') {
    // Throw smoke on an area: 1 grenade for a small area, 2 or 3 spread across a bigger one, each by the nearest
    // man who still has one and is within throwing range of his spot.
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
    const r = Math.max(0, Math.min(SMOKE.maxArea, cmd.r || 0)), n = r < 7 ? 1 : r < 14 ? 2 : 3;
    const men = units.filter(u => u.kind !== 'tank' && u.smoke > 0), launchers = units.filter(u => u.alive && !u.kind && !u.broken && !u.mounted && u.glSmoke > 0);
    if (!men.length && !launchers.length) { state.log.push({ team: cmd.team, t: state.time, msg: 'Smoke: nobody in that group has a smoke grenade left' }); return; }
    const all = men.length ? men : launchers, cx = all.reduce((a, u) => a + u.x, 0) / all.length, cy = all.reduce((a, u) => a + u.y, 0) / all.length, across = Math.atan2(cmd.y - cy, cmd.x - cx) + Math.PI / 2;
    const pts = n === 1 ? [[cmd.x, cmd.y]] : Array.from({ length: n }, (_, k) => { const f = (k / (n - 1) - 0.5) * 2 * r * 0.65; return [cmd.x + Math.cos(across) * f, cmd.y + Math.sin(across) * f]; });
    const used = new Set(); let thrown = 0;
    for (const [px, py] of pts) {
      const by = (pool) => pool.filter(u => u.smoke > 0 && Math.hypot(px - u.x, py - u.y) <= SMOKE.range && throwClear(terrain, u, px, py)).sort((a, b) => Math.hypot(px - a.x, py - a.y) - Math.hypot(px - b.x, py - b.y))[0];
      const u = by(men.filter(u => !used.has(u.id))) || by(men);
      if (u) { used.add(u.id); throwSmoke(state, u, px, py); thrown++; continue; }
      const g = launchers.filter(u => u.glSmoke > 0 && glReach(terrain, u, px, py)).sort((a, b) => Math.hypot(px - a.x, py - a.y) - Math.hypot(px - b.x, py - b.y))[0];   // beyond throwing range: the grenade launcher
      if (g) { launchSmoke(state, g, px, py); thrown++; }
    }
    if (!thrown) state.log.push({ team: cmd.team, t: state.time, msg: [...men, ...launchers].some(u => Math.hypot(cmd.x - u.x, cmd.y - u.y) <= (u.glSmoke > 0 ? GL.range : SMOKE.range)) ? 'Smoke: a building is in the way (too high to fire over)' : `Smoke: too far (${SMOKE.range} m thrown, ${GL.range} m with a grenade launcher)` });
    return;
  }
  if (cmd.type==='liftGun' || cmd.type==='dropGuns') {
    const h=units.find(u=>u.heli);
    if (!h || state.winner || h.order || h.run || h.trip || h.convoy || h.alt>0) return;
    if (cmd.type==='dropGuns') return dropGuns(state,ctx,h);
    const gun=state.units.find(u=>u.id===cmd.gun);
    if (!canLiftGun(state,h,gun)) return;
    if (Math.hypot(gun.x-h.x,gun.y-h.y)>40) {
      const spot=landingSpot(state,terrain,gun.x,gun.y,h,40,(x,y)=>liftArea(state,ctx,h,x,y));
      if (!spot || !driveTo(state,ctx,h,...spot)) {
        state.log.push({team:h.team,t:state.time,msg:h.name+' · No clear landing near '+gun.name});
        return;
      }
    }
    h.idleAt=null;
    h.run={phase:'lift',gun:gun.id,t:8};
    return;
  }
  if (cmd.type==='airPickup') {
    const v=units.find(u=>u.heli);
    if (!v || v.run || v.trip || v.convoy || v.order || v.alt>0 || !freeCrates(state,v) || state.winner) return;
    const k=state.crates.find(c=>c.id===cmd.crate && c.n>0 && c.team===v.team && !inUse(state,c));
    if (!k) return;
    // The pilot needs a clear landing close to the crate. A new move or a
    // stop cancels the run and releases the claim without touching the stock.
    if (Math.hypot(k.x-v.x,k.y-v.y)>HELI.ramp+5) {
      const spot=landingSpot(state,terrain,k.x,k.y,v,40,state.invasion && !attacking(state,v.team)
        ? (x,y)=>!inNoEntry(state,ctx,x,y) : null);
      if (!spot || !driveTo(state,ctx,v,...spot)) {
        state.log.push({ team: cmd.team,t:state.time,msg:v.name+' · No clear landing near this crate'});
        return;
      }
    }
    v.run={phase:'retrieve',retrieve:k.id,t:4};
    return;
  }
  if (cmd.type === 'dropCrate' || cmd.type === 'resupply') {
    for (const [, g] of groups) {
      if (g.kind !== 'truck') continue;
      const v = state.units.find(u => u.id === g.unitIds[0]);
      if (!v?.alive) continue;
      if (v.towGun || v.run || v.trip || v.convoy) { state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: already assigned` }); continue; }
      if (cmd.type === 'dropCrate') {
        if (!v.loads.length || v.heli && (v.order || v.alt>0)) continue;
        v.path = []; v.order = null; v.speed = 0;
        dropCrate(state, v, 0, ctx.terrain);
        continue;
      }
      const base = supplyBase(state, v.team, v);
      if (!base || freeCrates(state, v) < 1 || (v.fixedGun && v.loads.length >= 2)) { state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: no base or no free crate space` }); continue; }
      const fixed = v.fixedGun && state.units.find(g => g.id === v.fixedGun);
      // cmd.loads: up to three crates (a Chinook: eight) of any kinds, one per crate space (Dec 16, Yusuf); old cmd.ammo/cal = fill with one kind
      const pick = q => { const ammo = ['supplies', 'mines', 'traps', 'smoke', 'infantry', 'cram'].includes(q.ammo) ? q.ammo : 'he';
        if (fixed && (fixed.wpn === 'cram' ? ammo !== 'cram' : !['he','smoke'].includes(ammo))) return null;
        return { ammo, cal: fixed ? fixed.wpn : q.cal !== 'cram' && Object.keys(ART).includes(q.cal) ? q.cal : 'l118' }; };
      const mix = Array.isArray(cmd.loads) ? cmd.loads.slice(0, crateSlots(v)).map(q => q && pick(q)).filter(Boolean) : null;
      const one = mix ? mix[0] : pick(cmd); if (!one) continue;
      const { ammo, cal } = one;
      if (driveTo(state, ctx, v, base.x, base.y)) {
        const deliver=fixed?.wpn==='l118' && fixed.alive && fixed.team===v.team;
        v.run = { phase: 'toBase', pickup:base, x: deliver?fixed.x:v.x, y: deliver?fixed.y:v.y,
          autoDrop:deliver, refill: true, ammo, cal, ...(mix ? { mix } : {}) };
      } else state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: cannot reach base` });
    }
    return;
  }
  if (cmd.type === 'supply') {
    // A supply run: (to the base to load a pallet if the truck isn't already carrying that kind,) then to the drop point
    // to set the crate down. The drop point must be within SUPPLY.dropRange of one of your guns.
    // Artillery (HE, smoke): the drop point must be near a gun, and the calibre is that gun's. Combat engineering
    // (wire, mines): anywhere the truck can drive.
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
    const ammo = ['smoke', 'supplies', 'mines', 'traps', 'infantry', 'cram'].includes(cmd.ammo) ? cmd.ammo : 'he', eng = freeDrop(ammo);
    for (const [key, g] of groups) { if (g.kind !== 'truck') continue; const v = state.units.find(u => u.id === g.unitIds[0]); if (!v || !v.alive) continue;
      if (v.apc) continue;
      if (v.towGun || v.trip || v.run) { state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: already assigned` }); continue; }
      const fixed = v.fixedGun && state.units.find(g => g.id === v.fixedGun && g.alive);
      if (fixed && (Math.hypot(cmd.x-fixed.x, cmd.y-fixed.y) > SUPPLY.dropRange ||
          (fixed.wpn === 'cram' ? ammo !== 'cram' : eng))) {
        state.log.push({ team: cmd.team, t:state.time, msg:v.name + ' is reserved for ' + fixed.name }); continue;
      }
      const near = eng ? null : fixed || state.units.filter(u => u.alive && u.kind === 'gun' && !u.lift && u.wpn !== 'cram' && u.team === v.team && Math.hypot(cmd.x - gunSpot(u)[0], cmd.y - gunSpot(u)[1]) <= SUPPLY.dropRange)
        .sort((a, b) => Math.hypot(cmd.x - gunSpot(a)[0], cmd.y - gunSpot(a)[1]) - Math.hypot(cmd.x - gunSpot(b)[0], cmd.y - gunSpot(b)[1]))[0];
      const cal = near ? near.wpn || 'l118' : null, what = eng ? supplyName(ammo) : cal && `${ART[cal].cal} ${ammo === 'he' ? 'HE' : 'smoke'} rounds`;
      if (!eng && !near) { state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: shell crates go within ${SUPPLY.dropRange} m of a gun` }); continue; }
      const drop = nearestVehicleSpot(terrain, cmd.x, cmd.y, 30); if (!drop) { state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: can't drive there` }); continue; }
      const base = supplyBase(state, v.team, v);
      const index = v.loads.findIndex(l => l.ammo === ammo && (eng || l.cal === cal)), loaded = index >= 0;
      if (!loaded && (!base || rearTaken(state, v) > TRUCK.seats - TRUCK.crateSeats)) {
        state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: no base or no space for a crate` }); continue;
      }
      v.run = { ammo, cal, pickup:base, x: drop[0], y: drop[1], phase: loaded ? 'toDrop' : 'toBase', t: 0, index };
      if (!driveTo(state, ctx, v, ...(loaded ? drop : [base.x, base.y]))) { v.run = null; state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: no road there` }); continue; }
      const dest = near ? near.name : 'the drop point';
      state.log.push({ team: cmd.team, t: state.time, msg: loaded ? `${v.name}: taking ${loadText(v.loads[index])} to ${dest}` : `${v.name}: driving to ${base.name || 'the supply base'} for ${what} (for ${dest})` });
    }
    return;
  }
  if (cmd.type === 'lay') { layCommand(state, ctx, cmd, groups); return; }
  if (['squadMove', 'stop', 'board', 'formation'].includes(cmd.type)) stopWork(state, units);
  if (cmd.type === 'board') { boardTruck(state, ctx, cmd, groups); return; }
  if (cmd.type === 'unload') { for (const u of units) if (u.trip) cancelTrip(state,u); unloadTruck(state, ctx, groups); return; }
  if (cmd.type === 'fireMission' || cmd.type === 'ceaseFire') {
    for (const [, g] of groups) { const u = gunOfGroup(state, g); if (!u || !u.alive || u.lift || u.wpn === 'cram') continue; const A = artOf(u);
      if (cmd.type === 'ceaseFire') { if (u.mission) state.log.push({ team: cmd.team, t: state.time, msg: `${u.name}: cease fire` }); u.mission = null; continue; }
      if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) continue;
      const [gx, gy] = gunSpot(u), d = Math.hypot(cmd.x - gx, cmd.y - gy);
      if (d < A.minRange) { state.log.push({ team: cmd.team, t: state.time, msg: `${u.name}: too close for a fire mission (at least ${A.minRange} m)` }); continue; }
      if (d > A.maxRange) { state.log.push({ team: cmd.team, t: state.time, msg: `${u.name}: out of range (${(A.maxRange / 1000).toFixed(1)} km)` }); continue; }
      const ammo = cmd.ammo === 'smoke' ? 'smoke' : 'he', rounds = Math.max(1, Math.min(12, Math.round(cmd.rounds) || 6));
      u.mission = { x: cmd.x, y: cmd.y, r: Math.max(A.minR, Math.min(A.maxR, cmd.r || 25)), rounds, left: rounds, cd: 0, laid: false, ammo };
      if (u.wpn === 'l118') crewCue(state, u, 'grid');
      const have = ammo === 'smoke' ? u.smokeShells || 0 : u.shells;
      state.log.push({ team: cmd.team, t: state.time, msg: `${u.name}: fire mission, ${rounds} rounds ${ammo === 'smoke' ? 'smoke' : 'HE'}, ${Math.round(d)} m` + (u.deploy === 'ready' ? '' : ` (fires once the ${u.carried ? 'mortar' : 'gun'} is set up)`) + (have < rounds ? ` (${have} ready at the gun)` : '') });
    }
    return;
  }
  if (cmd.type === 'pace') {
    for (const [, g] of groups) { g.mode = MOVE_MODES[cmd.mode] ? cmd.mode : 'normal';
      for (const id of g.unitIds) { const u = state.units.find(v => v.id === id); if (u && u.order && u.order.kind === 'move') u.order.mode = g.mode; } }
    return;
  }
  if (cmd.type === 'squadMove' || cmd.type === 'formation' || cmd.type === 'spacing') {
    for (const [key, g] of groups) {
      if (cmd.mode && MOVE_MODES[cmd.mode]) g.mode = cmd.mode;
      if (cmd.type === 'squadMove' && g.focus && !g.focus.zone) { g.focus = null; for (const id of g.unitIds) { const u = state.units.find(v => v.id === id); if (u) u.focus = null; } }
      if (cmd.formation && FORMATIONS[cmd.formation]) g.formation = cmd.formation;
      if (Number.isFinite(cmd.spacing)) g.spacing = Math.max(MIN_SPACING, Math.min(MAX_SPACING, cmd.spacing));
      if (cmd.type === 'squadMove') { g.through = !!cmd.through; g.avoid = cleanAvoid(cmd.avoid); }
      const mem = g.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken); if (!mem.length) continue;
      if (mem.some(u => u.ride)) { const v = state.units.find(w => w.id === mem.find(u => u.ride).ride); state.log.push({ team: cmd.team, t: state.time, msg: `${g.name} ${g.unitIds.length > 5 ? 'are' : 'is'} in ${v ? v.name : 'a truck'}: let them out first` }); continue; }
      for (const u of mem) u.board = null;
      // Re-forming during a march must not send the leader back to a passed waypoint.
      const march=mem.find(u=>u.order?.group===key && (u.order.lead || isVehicle(g) || mem.length===1));
      const via = cmd.type === 'squadMove' ? cleanVia(cmd.via) :
        (g.via || []).filter(([x,y])=>march?.path.some(p=>p[0]===x && p[1]===y));
      if (isVehicle(g)) { const v = mem.find(isVehicle); if (!v) continue;
        if (v.fixedGun || v.towGun || v.trip || v.evacTrip || v.assault) { state.log.push({ team: cmd.team, t: state.time, msg: v.trip ? `${v.name}: stop the current trip first` : `${v.name}: move or stop the gun while towing` }); continue; }
        if (cmd.type === 'squadMove' && v.run) { v.run = null; state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: supply run cancelled` }); }
        if (cmd.type === 'squadMove') v.idleAt = null;
        if (cmd.type === 'squadMove' && orderTank(state, ctx, key, g, v, cmd.x, cmd.y, cmd.facing, via) && g.kind === 'gun' && v.mission && v.path.length) {
          v.mission = null; state.log.push({ team: cmd.team, t: state.time, msg: `${v.name}: moving, fire mission cancelled` }); } continue; }   // moving the gun ends its fire mission
      const c = squadCentre(state, g);
      let x = cmd.x, y = cmd.y, facing = cmd.facing;
      if (cmd.type !== 'squadMove') {
        // re-form: still on the way somewhere -> same destination in the new shape; otherwise where they stand
        const going = mem.some(u => u.order && u.order.group === key) && Number.isFinite(g.x);
        x = going ? g.x : c[0]; y = going ? g.y : c[1]; facing = g.facing ?? 0;
      }
      const setUp = state.scenario && inPrep(state) && scenarioRules(state).instant;
      if (setUp && !Number.isFinite(facing)) { const z = g.focus || state.squads.find(q => q.id === parseInt(key, 10))?.focus, [rx, ry] = z ? [z.x, z.y] : nearestRoad(map, x, y); if (Math.hypot(rx - x, ry - y) > 1) facing = Math.atan2(ry - y, rx - x); }   // an ambush faces its kill zone, or else the road
      if (!Number.isFinite(facing)) facing = Math.hypot(x - c[0], y - c[1]) < 2 ? g.facing ?? 0 : Math.atan2(y - c[1], x - c[0]);
      const prev = [g.facing, g.x, g.y];
      g.facing = facing; g.x = x; g.y = y;
      // one marker per group on the map: moving the whole squad clears the team markers, and the other way round
      const sq = state.squads.find(q => q.id === parseInt(key, 10));
      if (g === sq) for (const t of sq.teams || []) { t.x = t.y = null; } else { sq.x = sq.y = null; }
      if (orderGroup(state, ctx, key, g, mem, x, y, facing, cmd.floor, via, cmd.fanOut) === false) [g.facing, g.x, g.y] = prev;
      else if (setUp) for (const u of mem) { const o = u.order; if (!o) continue;   // setting an ambush: it is prepared already, so they are simply there
        Object.assign(u, { x: o.x, y: o.y, building: o.building, floor: o.floor || 0, layer: 0, facing: o.face, order: null, path: [], stairsLeft: 0 }); }
    }
    return;
  }
  if (cmd.type === 'move') {
    const tb = buildingAt(terrain, cmd.x, cmd.y);
    units.forEach((u, k) => {
      // spread a group around the click point (not inside buildings, where they can stack)
      let tx = cmd.x, ty = cmd.y;
      if (units.length > 1 && tb == null) {
        const a = k * 2.399, r = 2.2 * Math.sqrt(k);
        const ox = cmd.x + Math.cos(a) * r, oy = cmd.y + Math.sin(a) * r;
        const i = terrain.at(ox, oy); if (i >= 0 && terrain.type[i] !== T.BUILDING && terrain.type[i] !== T.WATER) { tx = ox; ty = oy; }
      } else if (tb != null && units.length > 1) {
        const ox = cmd.x + (k % 3 - 1) * 1.5, oy = cmd.y + (Math.floor(k / 3) - 1) * 1.5;
        if (buildingAt(terrain, ox, oy) === tb) { tx = ox; ty = oy; }
      }
      const levels = tb != null ? map.buildings[tb].levels : 1;
      const floor = tb == null ? 0 : Math.max(0, Math.min(levels - 1, cmd.floor ?? (u.building === tb ? u.floor : 0)));
      const path = findPath(terrain, u.x, u.y, tx, ty, [u.building, tb], { startLayer: u.layer || 0 });
      if (!path) return;
      u.order = { kind: 'move', x: tx, y: ty, building: tb, floor };
      u.path = path;
    });
  } else if (cmd.type === 'floor') {
    for (const u of units) {
      if (u.building == null) continue;
      const levels = map.buildings[u.building].levels;
      const base = u.order && u.order.kind === 'floor' ? u.order.floor : u.floor; // repeated presses stack
      const f = Math.max(0, Math.min(levels - 1, cmd.floor ?? base + (cmd.delta || 0)));
      u.order = { kind: 'floor', building: u.building, floor: f, x: u.x, y: u.y }; u.path = [];
    }
  } else if (cmd.type === 'stop') {
    for (const u of units) {
      if (u.kind === 'truck') { u.run = null; cancelTrip(state, u); }
      if (u.towGun) { const gun = state.units.find(g => g.id === u.towGun); gun.order = null; gun.path = []; }
      u.order = null; u.path = []; u.stairsLeft = 0; u.board = null;
    }
  }
}

// --- M1083 MTV trucks carrying soldiers ---
export const ridersOf = (state, v) => state.units.filter(p => p.alive && p.ride === v.id && !p.carried);   // (a mortar tube aboard is cargo, not a rider)
export const seatsTaken = (state, v) => state.units.filter(p => p.alive && !p.carried && (p.ride === v.id || p.board === v.id || (p.mounted && v.slings?.includes(p.vehicle)))).length;
// A mortar riding with its section (Dec 17, Yusuf) takes one crate's worth of space.
export const tubesAboard = v => (v.tubes || []).length;
export const rearSeats = v => v.technical ? 0 : v.apc ? APC.seats : v.heli ? HELI.seats : TRUCK.seats - (v.loads.length + tubesAboard(v)) * TRUCK.crateSeats;
export const seatCap = v => v.technical ? 0 : v.apc ? APC.seats : v.heli ? HELI.seats : rearSeats(v) + TRUCK.front;   // everyone a truck can carry now: the back (less crates) and the cab
export const rearTaken = (state, v) => v.heli ? seatsTaken(state, v) : Math.max(0, seatsTaken(state, v) - TRUCK.front);   // passengers fill the cab first
export const freeCrates = (state, v) => v.apc ? 0 : v.heli ? crateSlots(v) - v.loads.length - tubesAboard(v) : Math.floor((rearSeats(v) - rearTaken(state, v)) / TRUCK.crateSeats);
// cmd { type: 'board', groups: [squad or team keys], truck: unit id }: the men walk to the truck and climb in when it is
// standing still. A group that would not fit stays where it is.
export function boardTruck(state, ctx, cmd, groups, assaultId=null) {
  const v = state.units.find(u => u.id === cmd.truck); if (!v || !v.alive || v.kind !== 'truck' || v.team !== cmd.team) return;
  if (v.fixedGun || v.towGun || v.trip || v.evacTrip || v.assault && v.assault!==assaultId) { state.log.push({ team: v.team, t: state.time, msg: `${v.name}: reserved for another mission` }); return; }
  for (const [, g] of groups) {
    if (isVehicle(g)) { state.log.push({ team: v.team, t: state.time, msg: `${g.name}: can't ride in a truck` }); continue; }
    const men = g.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken && !u.kind && !u.ride);
    if (!men.length) continue;
    const tube = g.kind === 'mortar' ? state.units.find(u => u.id === g.tube && u.alive) : null;
    if (tube && !(v.tubes || []).includes(tube.id) && !reserveTube(state, v, tube, men.filter(u => u.board !== v.id).length)) continue;
    const seats = v.run ? 0 : seatCap(v);
    if (v.run || seatsTaken(state, v) + men.filter(u => u.board !== v.id).length > seats) { if (tube) releaseTube(state, tube); state.log.push({ team: v.team, t: state.time, msg: `${v.name}: cannot board ${g.name} (${seats} seats, including reservations)` }); continue; }
    for (const u of men) { u.board = v.id; u.order = null; u.path = []; u.focus = null; }
    g.x = g.y = null; state.log.push({ team: v.team, t: state.time, msg: `${g.name}: getting into ${v.name}` });
  }
}
// A mortar section's tube goes in with them and takes a crate's space. Returns false (and says why) if it won't fit.
export function reserveTube(state, v, tube, men = 0) {
  if (v.apc) return false;
  const room = v.heli ? freeCrates(state, v) >= 1 && seatsTaken(state, v) + men <= HELI.seats
    : rearSeats(v) - TRUCK.crateSeats >= Math.max(0, seatsTaken(state, v) + men - TRUCK.front);
  if (!room) { state.log.push({ team: v.team, t: state.time, msg: `${v.name}: no room for ${tube.name} (the mortar takes one crate space)` }); return false; }
  (v.tubes ||= []).push(tube.id); tube.ride = v.id;
  return true;
}
export function releaseTube(state, tube) {
  const v = state.units.find(w => w.id === tube.ride);
  if (v && v.tubes) v.tubes = v.tubes.filter(id => id !== tube.id);
  tube.ride = null; tube.mounted = false;
}
// Walking to the truck; in when close and it has stopped.
function boardStep(state, ctx, u) {
  const v = state.units.find(w => w.id === u.board);
  if (!v || !v.alive || u.broken) { u.board = null; return; }
  const d = Math.hypot(v.x - u.x, v.y - u.y);
  if (!u.floor && d < (v.heli ? HELI.boardR : TRUCK.boardR) + (u.path.length ? 0 : 3) && (v.speed || 0) < 0.5 && !(v.path && v.path.length) && !aloft(v)) { u.mounted = true; u.ride = v.id; u.board = null; u.order = null; u.path = []; u.building = null; u.floor = 0; u.stairsLeft = 0; u.atGun = false; return; }
  if (!u.path.length || state.tick % 40 === u.id % 40) {   // to the tailgate (or as near it as he can walk)
    const back = v.heli ? HELI.ramp : 4.5, [tx, ty] = nearestOpen(ctx.terrain, v.x - Math.cos(v.facing || 0) * back, v.y - Math.sin(v.facing || 0) * back);
    crewGoTo(state, ctx, u, tx, ty); if (!u.path.length) crewGoTo(state, ctx, u, v.x, v.y); }
}
// cmd { type: 'unload', groups: [truck keys] }: the truck stops and everyone in the back gets out behind it.
export function unloadTruck(state, ctx, groups) {
  for (const [, g] of groups) { if (g.kind !== 'truck') continue; const v = state.units.find(u => u.id === g.unitIds[0]); if (!v || !v.alive) continue;
    const rs = ridersOf(state, v); if (!rs.length) continue;
    if (v.heli && (aloft(v) || v.path.length)) { state.log.push({ team: v.team, t: state.time, msg: `${v.name}: lands first, then they get out` }); v.unloadOnLanding = true; continue; }
    v.path = []; v.order = null; v.speed = 0; if (v.run) { v.run = null; state.log.push({ team: v.team, t: state.time, msg: `${v.name}: supply run cancelled` }); }
    const f = v.facing || 0, bx = -Math.cos(f), by = -Math.sin(f), sx = -by, sy = bx, back = v.heli ? HELI.ramp + 2 : 5;
    const positions=rs.map((p, k) => { const row = Math.floor(k / 3), col = (k % 3) - 1, ox = v.x + bx * (back + row * 2) + sx * col * 2, oy = v.y + by * (5 + row * 2) + sy * col * 2;
      const [x,y]=nearestOpen(ctx.terrain,ox,oy); return {x,y};
    });
    if (!fitsDrop(state,v.team,positions) || !fitsDrop(state,v.team,rs.map(()=>v))) {
      state.log.push({ team: v.team,t:state.time,msg:v.name+' · Not enough space at this objective. Soldiers remain aboard.'});
      continue;
    }
    rs.forEach((p,k)=>{ const {x,y}=positions[k]; p.mounted = false; p.ride = null; p.x = x; p.y = y; p.layer = v.layer || 0; p.facing = f + Math.PI; p.order = null; p.path = []; });
    const out = state.squads.filter(q => q.unitIds.some(id => rs.some(p => p.id === id)));
    for (const q of out) { q.x = q.y = null; for (const t of q.teams || []) t.x = t.y = null; }
    state.log.push({ team: v.team, t: state.time, msg: `${v.name}: ${rs.length} men out` });
    // A rally plan supplies the dismount formation and path itself.
    if (!v.assault) spreadOut(state, ctx, v, out, rs);
  }
}

// Men who get out of a truck or helicopter don't stand about by it: each squad fans out away from the vehicle
// (behind it, then to the sides) in a wide line, going into a house when the line lands on one.
export const DROP = { out: 18, spacing: 5, fan: [0, 0.9, -0.9, 1.6, -1.6, 2.4, -2.4] };
function spreadOut(state, ctx, v, squads, rs) {
  const back = (v.facing || 0) + Math.PI, out = new Set(rs.map(p => p.id)), keys = [];
  for (const q of squads) { if (q.kind === 'mortar' || q.kind === 'gun' || q.kind === 'truck' || q.kind === 'tank') continue;
    const mem = q.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive);
    // the whole squad got out: move it as one; only a fire team: move just that team
    if (mem.every(u => out.has(u.id))) keys.push([q, String(q.id)]);
    else for (const f of ['A', 'B']) if (mem.some(u => out.has(u.id) && u.fireteam === f) && groupOf(state, q.id + f)) keys.push([q, q.id + f]); }
  keys.forEach(([q, key], k) => {
    const g = groupOf(state, key), a = back + DROP.fan[k % DROP.fan.length], r = DROP.out + 8 * Math.floor(k / DROP.fan.length);
    const [x, y] = nearestPassable(ctx.terrain, v.x + Math.cos(a) * r, v.y + Math.sin(a) * r);
    for (const id of g.unitIds) { const u = state.units.find(w => w.id === id); if (u && u.pickup === v.id) u.pickup = null; }   // they're out: not a cancelled pickup
    const keep = [g.formation, g.spacing, g.mode];   // the group's own formation settings stay for its next order
    applyCommand(state, ctx, { type: 'squadMove', team: q.team, groups: [key], x, y, facing: a, fanOut:true, formation: 'line', spacing: Math.max(DROP.spacing, g.spacing || SPACING) });
    [g.formation, g.spacing, g.mode] = keep;
  });
}
// A move can end on a road deck. Spawn and supply searches still need ground.
export function driveDestination(terrain, x, y) {
  const i = terrain.at(x, y);
  if (i >= 0) {
    const deck = terrain.deckVeh[terrain.deckId[i]] ? 1 : 0;
    if (deck || terrain.carRoad[i]) {
      const c = roadCentre(terrain, x, y, deck, true);
      const j = c ? terrain.at(...c) : -1;
      if (j >= 0 && (deck ? terrain.deckVeh[terrain.deckId[j]] : terrain.carRoad[j])) return c;
      return [x, y];
    }
  }
  return nearestVehicleSpot(terrain, x, y, 40);
}
// A tank drives to the nearest spot it can reach by (x, y): roads where it can (fast), never into buildings, water or woods.
function orderTank(state, ctx, key, g, u, x, y, facing, via = []) {
  if (u.lift) return false;
  if (u.heli) return orderHeli(state, ctx, key, g, u, x, y, facing);
  if (u.immobile) { state.log.push({ team: u.team, t: state.time, msg: `${u.name} can't move: its tracks were blown off` }); return false; }
  let spot = driveDestination(ctx.terrain, x, y); if (!spot) return false;
  { const want = spot; spot = freeSpot(state, ctx, u, spot);   // never park on top of another vehicle (Dec 18)
    u.movedFor = spot !== want ? [x, y, spot[0], spot[1]] : null; }   // where it was asked to go, and the free spot it took instead
  const legs = [], pts = [...via, spot]; let ax = u.x, ay = u.y, layer = u.layer || 0;
  const logistics=u.kind==='truck' && u.team===roleTeam(state,'defender');
  const avoid = isLogistics(u) ? tankAvoid(u) : [];   // round enemy tanks the truck has seen
  for (const [px, py] of pts) {
    const leg=logistics ? truckPath(state,ctx,ax,ay,px,py,layer,avoid)
      : findPath(ctx.terrain,ax,ay,px,py,[],{vehicle:true,startLayer:layer,avoid:avoid.length ? avoid : undefined});
    if (!leg) return false;
    legs.push(...leg); ax = px; ay = py; layer = leg.length ? leg[leg.length - 1][2] || 0 : layer; }
  if (legs.length && u.kind === 'gun' && !u.towTruck && !requestTow(state, ctx, u)) return false;
  const path = legs; g.via = via;
  u.side = u.offsetX = u.offsetY = u.pass = 0; u.passing = null;
  if (!Number.isFinite(facing)) facing = Math.hypot(spot[0] - u.x, spot[1] - u.y) < 2 ? u.facing : Math.atan2(spot[1] - u.y, spot[0] - u.x);
  g.x = spot[0]; g.y = spot[1]; g.facing = facing;
  u.order = { kind: 'move', x: spot[0], y: spot[1], building: null, floor: 0, face: facing, group: key, mode: g.mode || 'normal' }; u.path = path;
  return true;
}
// A helicopter: straight there over everything, down on the nearest clear ground (defenders: not in the no-entry zone).
function orderHeli(state, ctx, key, g, u, x, y, facing) {
  const spot = landingSpot(state, ctx.terrain, x, y, u, 400, (px,py)=>liftArea(state,ctx,u,px,py));
  if (!spot) { state.log.push({ team: u.team, t: state.time, msg: `${u.name}: no clear ground to land on there` }); return false; }
  if (!Number.isFinite(facing)) facing = Math.hypot(spot[0] - u.x, spot[1] - u.y) < 2 ? u.facing : Math.atan2(spot[1] - u.y, spot[0] - u.x);
  g.x = spot[0]; g.y = spot[1]; g.facing = facing; g.via = []; u.asked = [x, y];
  u.order = { kind: 'move', x: spot[0], y: spot[1], building: null, floor: 0, face: facing, group: key, mode: 'normal', fly: true };
  u.path = Math.hypot(spot[0] - u.x, spot[1] - u.y) < 0.5 ? [] : [[spot[0], spot[1], 0]];
  return true;
}
const wrapA = a => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
// Driving: the hull turns towards the next point (on the spot if it has to), speeds up to what the ground allows
// (roads fast, grass slow), slows for sharp corners and stops at the end, then turns to face the way it was told.
function tankMove(state, ctx, u, dt) {
  const { terrain } = ctx, o = u.order, V = u.kind === 'gun' ? GUN : u.kind === 'truck' ? TRUCK : TANK, PACE = u.kind === 'gun' ? GUN_PACE : u.kind === 'truck' ? TRUCK_PACE : TANK_PACE;
  const turnTo = (goal, rate) => { const d = wrapA(goal - u.facing), s = Math.sign(d) * Math.min(Math.abs(d), rate * dt); u.facing = wrapA(u.facing + s); return Math.abs(d - s); };
  if (!o || !u.path.length) { u.side = u.offsetX = u.offsetY = u.pass = 0; u.passing = null; }
  if (!o) { u.speed = 0; return; }
  if (u.immobile) { u.speed = 0; u.path = []; u.order = null; return; }   // tracks blown off by a mine: it can still turn its turret, not move
  if (!u.path.length) { u.speed = 0; u.dodge = null; u.held = 0; if (!Number.isFinite(o.face) || turnTo(o.face, V.hullTurn) < 0.01) u.order = null; return; }
  if (isLogistics(u) && (state.tick + u.id) % 20 === 0 && dodgeTanks(state, ctx, u)) return;
  // Traffic (Dec 18): the vehicles round this one, and the nearest in its lane ahead.
  const near = others(state, u), look = 4 + (u.speed || 0) ** 2 / (2 * V.brake) + TRAFFIC.gap;
  const blocker = inTheWay(state, u, look, near);
  if (blocker && blocker.gap < TRAFFIC.gap + 1 && standing(blocker.v) && (u.speed || 0) < 0.5) u.held = (u.held || 0) + dt; else if (!blocker) u.held = 0;
  // Held up behind a stopped vehicle: steer round it on whichever side has room (off the road if need be).
  if (blocker && u.held > TRAFFIC.stuck && (!u.dodge || u.dodge.id !== blocker.v.id)) {
    const clear = blocker.clear + 0.3, h = u.facing || 0, off = Math.abs(blocker.across);
    const prefer = blocker.across > 0 ? 1 : -1, need = d => d === prefer ? clear - off : clear + off;
    const dir = [prefer, -prefer].find(d => sideRoom(terrain, u, d, h, need(d) + 0.5) >= need(d)) || 0;
    if (dir) u.dodge = { id: blocker.v.id, dir, need: (u.side || 0) * dir + need(dir) };
  }
  if (blocker && u.held > TRAFFIC.stuck * 3 && !(u.rerouteT > state.time)) { u.rerouteT = state.time + 10; unblock(state, ctx, u, blocker.v); }
  if (u.dodge) { const v = state.units.find(w => w.id === u.dodge.id), S = size3(u);
    if (!v || !v.alive || ((v.x - u.x) * Math.cos(u.facing) + (v.y - u.y) * Math.sin(u.facing)) < -(S.len + size3(v).len) / 2 - 2) u.dodge = null; }
  // Down the middle of the road, pulling over to the left (UK) only while another vehicle comes the other way.
  if ((state.tick + u.id) % 5 === 0) { const v = oncoming(state, ctx, u); if (!v) { u.passing = null; u.pass = 0; } else if (u.passing !== v.id) { u.passing = v.id;
    // keep left (UK), unless the other one is already on this one's left: then away from it, to the right
    // (if the other one has already pulled over for this one, the same way as it, so they pass on opposite sides)
    const across = (v.x - u.x) * Math.sin(u.facing) - (v.y - u.y) * Math.cos(u.facing), dir = v.passing === u.id && v.pass ? Math.sign(v.pass) : across > 0.5 ? -1 : 1;
    u.pass = dir; } }
  // Follow the centre line independently of the passing offset. Moving only the next
  // waypoint barely separates vehicles when a straight road is hundreds of metres long.
  const beforeX=u.x, beforeY=u.y, beforeLayer=u.layer, beforeSide=[u.side, u.offsetX, u.offsetY, u.facing], wasTouching=touching(state, u, near).length, beforeLen=u.path.length, firstStep=u.path[0];
  u.x -= u.offsetX || 0; u.y -= u.offsetY || 0;
  const [px, py, pl] = u.path[0], dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
  const heading = Math.atan2(dy, dx);
  advanceVehicle();
  const side = u.side || 0;
  const goal = u.dodge && u.path.length ? u.dodge.dir * Math.min(u.dodge.need, sideRoom(terrain, u, u.dodge.dir, heading, u.dodge.need))
    : u.pass && u.path.length ? Math.sign(u.pass) * passRoom(terrain, u, Math.sign(u.pass), heading) : 0;
  u.side = side + Math.sign(goal - side) * Math.min(Math.abs(goal - side), 2 * dt);
  if (!u.path.length) u.side = 0;
  u.offsetX = Math.sin(heading) * u.side;
  u.offsetY = -Math.cos(heading) * u.side;
  if (u.side) {
    if (u.dodge ? !bodyFits(terrain, u, u.x + u.offsetX, u.y + u.offsetY, heading) : !inLane(terrain, u.x + u.offsetX, u.y + u.offsetY, u.layer)) u.side = u.offsetX = u.offsetY = 0;
  }
  u.x += u.offsetX; u.y += u.offsetY;
  // Never drive into another vehicle: if this step would put it on top of one, it stays where it was.
  if (touching(state, u, near).length > wasTouching) {
    u.x = beforeX; u.y = beforeY; u.layer = beforeLayer; [u.side, u.offsetX, u.offsetY, u.facing] = beforeSide; u.speed = 0;
    if (u.path.length < beforeLen) u.path.unshift(firstStep);
    return;
  }
  // A route may predate the obstacle. Check the actual movement, including
  // passing offsets, before committing it. Replan or stop on the near side.
  if (terrain.vehicleBlocks) {
    const steps=Math.max(1,Math.ceil(Math.hypot(u.x-beforeX,u.y-beforeY)*2));
    for (let i=1;i<=steps;i++) {
      const cell=terrain.at(beforeX+(u.x-beforeX)*i/steps,beforeY+(u.y-beforeY)*i/steps);
      if (!trapCell(terrain,cell,i===steps?u.layer:beforeLayer)) continue;
      u.x=beforeX; u.y=beforeY; u.layer=beforeLayer;
      u.offsetX=u.offsetY=u.side=u.speed=u.pass=0;
      const path=u.kind==='truck' && u.team===roleTeam(state,'defender')
        ? truckPath(state,ctx,u.x,u.y,o.x,o.y,u.layer)
        : findPath(terrain,u.x,u.y,o.x,o.y,[],{vehicle:true,startLayer:u.layer});
      if (path && !o.trapRetry) { u.path=path; o.trapRetry=true; }
      else {
        u.path=[]; u.order=null;
        if (u.trip) cancelTrip(state,u);
        u.run=null;
        state.log.push({ team: u.team,t:state.time,msg:u.name+' stopped at tank traps'});
      }
      return;
    }
  }

  function advanceVehicle() {
    if (d < 0.2) { u.x = px; u.y = py; u.layer = pl || 0; u.path.shift(); return; }
    // Look a few metres through a bend without cutting across the inside of it.
    let steer = heading;
    if (u.path.length > 1 && d < 6) {
      const [qx, qy] = u.path[1];
      const turn = wrapA(Math.atan2(qy - py, qx - px) - heading);
      if (Math.abs(turn) < 1.8) steer += turn * (6 - d) / 12;
    }
    const left = turnTo(steer, V.hullTurn);
    let vmax = (u.layer ? VEH_SPEED.car : vehSpeedAt(terrain, terrain.at(u.x, u.y)) || 2) * PACE[o.mode || 'normal'];
    if (blocker) vmax = Math.min(vmax, Math.sqrt(2 * V.brake * Math.max(0, blocker.gap - TRAFFIC.gap)), (blocker.v.speed || 0) + 2 * Math.max(0, blocker.gap - TRAFFIC.gap));   // keep its distance
    if (u.convoyLimit) vmax=Math.min(vmax,u.convoyLimit);
    const sl = u.layer ? 0 : slopeAt(terrain, u, dx, dy, d); if (sl > 0) vmax /= 1 + 2 * sl;
    if (left > 0.6) vmax = Math.min(vmax, 0.8); else if (left > 0.2) vmax *= 0.4;          // pivoting / steering hard
    if (u.pass) vmax = Math.min(vmax, 6);                                                   // slows down to pass oncoming traffic
    if (u.path.length > 1) { const [qx, qy] = u.path[1], turn = angDiff(Math.atan2(qy - py, qx - px), heading);    // brake for the next corner
      if (turn > 0.4) vmax = Math.min(vmax, Math.max(3, Math.sqrt(2 * V.brake * d) + 3 - turn * 2)); }
    else vmax = Math.min(vmax, Math.max(1, Math.sqrt(2 * V.brake * d)));                 // stop gently at the end
    u.speed = (u.speed || 0) + Math.max(-V.brake * dt, Math.min(V.accel * dt, vmax - (u.speed || 0)));
    const s = u.speed * dt;
    if (s >= d) { u.x = px; u.y = py; u.layer = pl || 0; u.path.shift(); } else { u.x += dx / d * s; u.y += dy / d * s; }
  }
}

// Still stuck behind a vehicle it can't steer round: find another way; failing that, a friendly vehicle that is just
// parked there drives forward out of the road.
function unblock(state, ctx, u, v) {
  const o = u.order, avoid = [{ x: v.x, y: v.y, r: 9, w: 300 }, ...(isLogistics(u) ? tankAvoid(u) : [])];
  const path = isLogistics(u) && u.team === roleTeam(state, 'defender') ? truckPath(state, ctx, u.x, u.y, o.x, o.y, u.layer || 0, avoid)
    : findPath(ctx.terrain, u.x, u.y, o.x, o.y, [], { vehicle: true, startLayer: u.layer || 0, avoid });
  // does a route pass within r m of a point (along its legs, not just at its turns)
  const passes = (p, x, y, r) => { let ax = u.x, ay = u.y;
    for (const [bx, by] of p) { const L = Math.hypot(bx - ax, by - ay) || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (L * L)));
      if (Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) < r) return true; ax = bx; ay = by; }
    return false; };
  const through = p => passes(p, v.x, v.y, 7);
  if (path && !through(path)) { u.path = path; u.dodge = null; u.held = 0; return; }
  if (v.team !== u.team || v.order || v.immobile || v.towGun || v.towTruck || v.run || v.trip || v.convoy || (v.kind === 'gun' && v.deploy !== 'towing')) return;
  const route = u.path;
  for (let r = 15; r <= 60; r += 9) for (let k = 0; k < 12; k++) {
    const a = (v.facing || 0) + k * Math.PI / 6, spot = nearestVehicleSpot(ctx.terrain, v.x + Math.cos(a) * r, v.y + Math.sin(a) * r, 5);
    if (!spot || passes(route, spot[0], spot[1], 9) || Math.hypot(o.x - spot[0], o.y - spot[1]) < 12) continue;
    if (driveVia(state, ctx, v, spot[0], spot[1], [])) { state.log.push({ team: v.team, t: state.time, msg: v.name + ' moves out of the way of ' + u.name }); return; }
  }
}

// Another vehicle driving towards this one along the road, close ahead: both pull over to their left to pass. Once
// passing, it keeps over until the other one is level with it or gone, so it does not swerve in and out.
function oncoming(state, ctx, u) {
  if (!u.path.length) return null;
  const fx = Math.cos(u.facing), fy = Math.sin(u.facing);
  const held = u.passing != null ? state.units.find(v => v.id === u.passing) : null;
  if (held && held.alive && held.path.length && (held.layer || 0) === (u.layer || 0)) { const rx = held.x - u.x, ry = held.y - u.y; if (rx * fx + ry * fy > -2 && Math.hypot(rx, ry) < 60) return held; }
  const i = ctx.terrain.at(u.x, u.y); if (!u.layer && (i < 0 || !ctx.terrain.carRoad[i])) return null;   // only starts on a road
  for (const v of state.units) {
    if (v === u || !v.alive || !isVehicle(v) || v.carried || v.heli || !v.path || !v.path.length || (v.speed || 0) < 0.5 || (v.layer || 0) !== (u.layer || 0)) continue;
    const rx = v.x - u.x, ry = v.y - u.y, d = Math.hypot(rx, ry); if (d < 1 || d > Math.max(40, ((u.speed || 0) + (v.speed || 0)) * 4)) continue;
    const towardV = (rx * fx + ry * fy) / d, towardU = -(rx * Math.cos(v.facing) + ry * Math.sin(v.facing)) / d;   // each one heading at the other (also round a bend)
    if (towardV > 0.8 && towardU > 0.8) return v;
  }
  return null;
}
// Passing stays on the same road surface, including where a street runs under a deck.
function inLane(terrain, x, y, layer) {
  const i = terrain.at(x, y);
  return i >= 0 && (layer ? terrain.deckVeh[terrain.deckId[i]] : vehPassable(terrain, i)) &&
    roadCentre(terrain, x, y, layer, true, -0.4);
}
function passRoom(terrain, u, dir = 1, heading = u.facing) {
  const lx = Math.sin(heading) * dir, ly = -Math.cos(heading) * dir;
  const ok = k => inLane(terrain, u.x + lx * k, u.y + ly * k, u.layer);
  for (const off of [2.2, 1.8, 1.4, 1]) if (ok(off)) return off;
  return 0;
}

// --- Moving in formation ---
const pathLength = (u, path) => { let d = 0, x = u.x, y = u.y; for (const [px, py] of path) { d += Math.hypot(px - x, py - y); x = px; y = py; } return d; };
// The direction the leader is heading: towards his path a few metres ahead (smooths the grid zig-zag).
function headingOf(L) {
  let x = L.x, y = L.y, d = 0;
  for (const [px, py] of L.path) { d += Math.hypot(px - x, py - y); x = px; y = py; if (d > 8) break; }
  return d > 0.5 ? Math.atan2(y - L.y, x - L.x) : L.facing;
}
// The leader slows down while the others are out of place, so the formation holds together.
function leadPace(state, L, o) {
  let lag = 0;
  for (const u of state.units) if (u.alive && u.order && u.order.follow === L.id) lag = Math.max(lag, u.order.gap || 0);
  // Let stragglers catch up after a corner or a change of formation.
  // A blocked or pinned man can slow his group, never stop it indefinitely.
  o.pace = lag > 12 ? 0.48 : lag > 6 ? 0.7 : lag > 3 ? 0.85 : 0.95;
}
// Room for the selected formation takes precedence over road type. Narrow
// the spacing first, then use two files or single file only at a bottleneck.
const LANE_BLOCK = new Set([T.BUILDING, T.FENCE, T.RAILFENCE, T.HEDGE, T.WATER, T.VOID, T.RAIL]);
export function laneAt(terrain, x, y, h, layer = 0, need = 6, n = 9, spacing = SPACING, right = need) {
  if (layer) return { mode: 'file', lat: 0 };                                  // on a bridge deck: single file
  const px = -Math.sin(h), py = Math.cos(h), at = (sg, d) => terrain.at(x + px * sg * d, y + py * sg * d);
  const reach = (sg, ok, max) => { let d = 0; for (let s = 1; s <= max; s++) { const i = at(sg, s); if (i < 0 || !ok(terrain.type[i])) break; d = s; } return d; };
  const clearL = reach(-1, t => !LANE_BLOCK.has(t), Math.max(20,Math.ceil(need))),
    clearR = reach(1, t => !LANE_BLOCK.has(t), Math.max(20,Math.ceil(right)));
  const scale=Math.min(1, need ? clearL/need : 1, right ? clearR/right : 1);
  if (scale*spacing>=MIN_SPACING) return {mode:'open',scale};
  // on a road (or its pavement): a road cell under him or within 3 m across
  let off = null; for (const d of [0, 1, -1, 2, -2, 3, -3]) { const i = terrain.at(x + px * d, y + py * d); if (i >= 0 && terrain.type[i] === T.ROAD) { off = d; break; } }
  if (off != null) {
    const isRoad = d => { const i = terrain.at(x + px * d, y + py * d); return i >= 0 && terrain.type[i] === T.ROAD; };
    let sL = 0, sR = 0; while (sL < 15 && isRoad(off - sL - 1)) sL++; while (sR < 15 && isRoad(off + sR + 1)) sR++;
    const roadL = Math.max(0, sL - off), roadR = Math.max(0, sR + off);   // metres of road to his left / right
    const sideL = Math.min(clearL, roadL + 3), sideR = Math.min(clearR, roadR + 3);   // the pavement / verge, up to the building line or wall
    if (sideL + sideR >= 5 && n >= 4) return { mode: 'two', left: -Math.max(0.5, sideL - 0.8), right: Math.max(0.5, sideR - 0.8) };
    return { mode: 'file', lat: (roadR - roadL) / 2 };
  }
  return { mode: 'file', lat: clearL + clearR < 4 ? (clearR - clearL) / 2 : 0 };
}
// Measure distance along the walked route, interpolating between samples.
function behindLeader(L,back,h) {
  const trail=L.order.trail;
  let x=L.x, y=L.y;
  for (let k=trail.length-1;k>=0 && back>0;k--) {
    const [tx,ty]=trail[k], d=Math.hypot(tx-x,ty-y);
    if (d>=back) return [x+(tx-x)*back/d,y+(ty-y)*back/d];
    back-=d; x=tx; y=ty;
  }
  // On departure the trail is still short. Keep the rear ranks separated.
  return [x-back*Math.cos(h),y-back*Math.sin(h)];
}

// If the leader is lost, the front surviving rank leads the remaining
// march. Its own final slot and everyone else's orders stay intact.
function regroup(state, terrain, old, key) {
  const members=state.units.filter(v=>v.alive && !v.mounted && !v.broken &&
    v.order?.follow===old.id && v.order.group===key).sort((a,b)=>a.order.rank-b.order.rank);
  const g=groupOf(state,key);
  if (!g || members.length<2) return false;
  const next=members[0], order=next.order;
  const avoid=[...(g.avoid || [])];
  if (!old.alive) avoid.push({x:old.x,y:old.y,r:14,w:12});
  const path=findPath(terrain,next.x,next.y,order.x,order.y,[next.building,order.building],
    {startLayer:next.layer,team:next.team,through:order.through,avoid,raw:true});
  if (!path) return false;
  const spacing=g.spacing || SPACING, slots=formationOffsets(g.formation,members.length,spacing);
  next.path=path;
  Object.assign(order,{follow:null,lead:true,trail:[[next.x,next.y]],spacing,pace:.45});
  for (let i=1;i<members.length;i++) {
    const v=members[i];
    v.path=[];
    Object.assign(v.order,{follow:next.id,rank:i,off:[slots[i][0]-slots[0][0],slots[i][1]-slots[0][1]]});
  }
  return true;
}

const WHEEL = 0.5;   // radians a second that a man's place swings round as his formation turns
function followStep(state, ctx, u, o) {
  const { terrain } = ctx;
  const L = state.units.find(v => v.id === o.follow);
  const lo = L && L.alive && !L.broken && L.order && L.order.group === o.group && L.order.lead ? L.order : null;
  const thr = { through:!!o.through,team:u.team };
  const toFinal = () => { o.follow = null; o.pace = 1; const p = findPath(terrain, u.x, u.y, o.x, o.y, [u.building, o.building], { startLayer: u.layer || 0, ...thr }); if (p) u.path = p; else { u.order = null; u.path = []; } };
  if (!lo && L?.alive && (L.reaction?.goal?.lead || L.shelter?.resume?.lead) &&
      !L.broken && !L.mounted) { u.path=[]; return; }
  if (L && (!L.alive || L.broken) && regroup(state,terrain,L,o.group)) return;
  if (!lo || !L.path.length) return toFinal();
  if (u.path.length && (state.tick + u.id) % 6) return;
  if (L.path.length<6 && pathLength(L,L.path)<5) return toFinal();
  let h = headingOf(L);
  if (lo.laneTick !== state.tick) {   // the leader's ground, worked out once per tick for the whole group
    const mem = state.units.filter(v => v.alive && v.order?.follow === L.id);
    const lateral=mem.map(v=>v.order.off[1]);
    const nl = laneAt(terrain, L.x, L.y, h, L.layer || 0, -Math.min(0,...lateral), mem.length+1, lo.spacing, Math.max(0,...lateral)), ticks = lo.laneTick == null ? 1e9 : state.tick - lo.laneTick; lo.laneTick = state.tick;
    // Steady files: the road's edges are read off a 4 m grid, so the raw answer jumps about from metre to metre and
    // flips between one file and two. Change the files only when the new shape has held for 1.5 s, and ease the
    // offsets, so the men walk straight down the road instead of weaving after every change.
    const cur = lo.lane;
    if (!cur || L.layer || ticks > 40) { lo.lane = nl; lo.laneNext = null; }
    else if (nl.mode !== cur.mode) { if (!lo.laneNext || lo.laneNext.mode !== nl.mode) lo.laneNext = { mode: nl.mode, since: state.tick };
      if (state.tick - lo.laneNext.since >= 30) { lo.lane = nl; lo.laneNext = null; } }
    else { lo.laneNext = null; const k = 1 - Math.exp(-ticks / 40), ease = (a, b) => a + (b - a) * k;
      lo.lane = nl.mode === 'two' ? { mode: 'two', left: ease(cur.left, nl.left), right: ease(cur.right, nl.right) } : nl.mode === 'file' ? { mode: 'file', lat: ease(cur.lat, nl.lat) } : {mode:'open',scale:ease(cur.scale,nl.scale)}; }
  }
  const lane=lo.lane, rank=o.rank, two=lane.mode==='two';
  const back=lane.mode==='open' ? -o.off[0] : two ? Math.ceil(rank/2)*3 : rank*2.5;
  const lat=lane.mode==='open' ? o.off[1]*lane.scale : two ? (rank%2 ? lane.left : lane.right) : lane.lat;
  let [bx,by]=behindLeader(L,back,h);
  // Scenarios (Jan 2, Yusuf: "the movement of troops needs to be right"): the formation wheels round a corner like men do.
  // Each man turns where the leader turned, not all at once when he does, and the front rank swings round gradually.
  if (state.scenario) { const want=back>1 ? (([ax,ay],[cx,cy]) => Math.atan2(ay-cy,ax-cx))(behindLeader(L,Math.max(0,back-3),h),behindLeader(L,back+3,h)) : h;
    const turn=Math.atan2(Math.sin(want-(o.h ?? want)),Math.cos(want-(o.h ?? want))), most=WHEEL*Math.min(20,state.tick-(o.hTick ?? state.tick))*TICK;
    h=o.h=(o.h ?? want)+Math.max(-most,Math.min(most,turn)); o.hTick=state.tick; }
  const fx=Math.cos(h), fy=Math.sin(h);
  let dx,dy,path;
  // Jan 2 (Yusuf): a place that is now behind him (the formation was widened on the march) is no reason to walk back.
  // He keeps going forward, slower than the leader, while he moves out to his side, and his place catches up with him.
  const sx=bx-fy*lat-u.x, sy=by+fx*lat-u.y, ahead=-(sx*fx+sy*fy), out=sy*fx-sx*fy;
  // In his place, or nearly: he walks on beside the leader at the leader's pace, a little faster or slower to stay level,
  // instead of stopping and starting each time he reaches the spot.
  if (state.scenario && Math.abs(ahead)<1.5 && Math.abs(out)<1.5) {
    const px=bx-fy*lat+fx*2.5, py=by+fx*lat+fy*2.5;
    path=passable(terrain,px,py) && findPath(terrain,u.x,u.y,px,py,[u.building,L.building],{startLayer:u.layer,raw:true,...thr});
    if (path && pathLength(u,path)<=Math.hypot(px-u.x,py-u.y)*1.3+1) { o.gap=Math.hypot(ahead,out); o.pace=Math.max(.3,Math.min(1.25,(lo.pace || .95)*(1-ahead*.35)+Math.abs(out)*.1)); u.path=path; return; }
    path=null;
  }
  if (ahead>.25) {
    const on=ahead>1.5 ? .5 : .8, side=Math.sign(out)*Math.min(.8,Math.abs(out)/2), px=u.x+(fx*on-fy*side)*4, py=u.y+(fy*on+fx*side)*4;
    path=passable(terrain,px,py) && findPath(terrain,u.x,u.y,px,py,[u.building,L.building],{startLayer:u.layer,raw:true,...thr});
    if (path && pathLength(u,path)<=Math.hypot(px-u.x,py-u.y)*1.3+1) { o.gap=Math.abs(out); o.pace=Math.hypot(on,side); u.path=path; return; }
    path=null;
  }
  for (const k of (lat ? [1,.65,.35] : [0])) {
    dx=bx-fy*lat*k; dy=by+fx*lat*k;
    if (k && !passable(terrain,dx,dy)) continue;
    // Short local paths should not snap back to the road centreline.
    path=findPath(terrain,u.x,u.y,dx,dy,[u.building,L.building],
      { startLayer:u.layer,raw:true,...thr });
    if (path && pathLength(u,path)<=Math.hypot(dx-u.x,dy-u.y)*1.8+6) break;
    path=null;
  }
  if (!path) {
    [dx,dy]=behindLeader(L,rank*2.5,h);
    path=findPath(terrain,u.x,u.y,dx,dy,[u.building,L.building],{startLayer:u.layer,...thr});
  }
  const gap = Math.hypot(dx - u.x, dy - u.y);
  o.gap=gap; o.pace=gap>5 ? 1.28 : gap>1.1 ? 1.12 : 0.99;
  u.path=path && gap>.18 ? path : [];
}

// --- Simulation step ---
const slopeAt = (terrain, u, dx, dy, d) => d < 1e-6 || !terrain.hasDem ? 0 : (terrain.groundAt(u.x + dx / d * 2, u.y + dy / d * 2) - terrain.groundAt(u.x, u.y)) / 2;

function startFlee(state, ctx, u) {
  // Breaking morale does not expose hidden enemies. Use personal sight,
  // the most recent report or the direction back to friendly ground.
  let threat=u.contact?.until>state.time ? u.contact : null;
  let nearest=threat ? Math.hypot(threat.x-u.x,threat.y-u.y) : Infinity;
  for (const e of state.units) {
    if (!e.alive || e.mounted || e.team===u.team) continue;
    const d=Math.hypot(e.x-u.x,e.y-u.y);
    if (d>=nearest || (d>CLOSE && !(u.sight?.[e.id]<=state.time) &&
        !(isVehicle(e) && inFront(u,e.x,e.y) && d<viewRange(u)))) continue;
    if (canSee(ctx.terrain,u,e,state)) { nearest=d; threat=e; }
  }
  u.order=null; u.path=[]; u.stairsLeft=0;
  if (fleeIndoors(state,ctx,u,threat)) return;
  const base=state.sides?.[u.team]?.base;
  const ang=threat ? Math.atan2(u.y-threat.y,u.x-threat.x) :
    base ? Math.atan2(base.y-u.y,base.x-u.x) : u.facing+Math.PI;
  for (const off of [0, 0.6, -0.6, 1.2, -1.2]) {
    const tx = u.x + Math.cos(ang + off) * 35, ty = u.y + Math.sin(ang + off) * 35;
    const [ox, oy] = nearestOpen(ctx.terrain, tx, ty);
    const path = findPath(ctx.terrain, u.x, u.y, ox, oy, [u.building], { startLayer: u.layer || 0 });
    if (path) { u.order = { kind: 'move', x: ox, y: oy, building: buildingAt(ctx.terrain, ox, oy), floor: 0 }; u.path = path; return; }
  }
}

export function step(state, ctx, dt = TICK) {
  if (state.paused || state.winner) return;
  const { map, terrain } = ctx;
  const wasPreparing=inPrep(state);
  syncTraps(terrain,state.traps); syncBarriers(terrain, state);
  state.time += dt; state.tick++;
  // Avoid a one-tick delay at the two preparation boundaries.
  for (const seconds of [DRONE_START,state.invasion?.prep ?? state.scenario?.prep]) if (Math.abs(state.time-seconds)<1e-8) state.time=seconds;
  const prep=inPrep(state), handover=wasPreparing && !prep;
  if (handover) {
    const helpers=state.units.filter(u=>u.work?.plan && !u.eng);
    stopWork(state,helpers);
    for (const u of helpers) { u.path=[]; u.order=null; u.stairsLeft=0; }
  }
  { const Z = state.invasion?.noPlayer || state.scenario?.closed || null; if (ctx.terrain._closedFor !== Z) { if (Z) closeCells(ctx.terrain, Z); else { ctx.terrain.closed = null; ctx.terrain._closedFor = null; } } }   // the no-player zone on this terrain (a reloaded or different game)
  if (!prep) respondTogether(state,terrain);
  rotateWatch(state,terrain,throwClear,prep ? null : throwSmoke);
  const ne = noEntryBefore(state, ctx);   // Invasion: defenders are kept out of the no-entry zone
  for (const u of state.units) {
    if (!u.alive) continue;
    if (frozen(state, u)) { if (u.speed) u.speed = 0; continue; }   // preparation time: the attackers can't move yet
    terrain.walker=u.team;
    terrain.buildingWire=!!u.work && state.squads.find(q=>q.id===u.squad)?.job?.what==='wire';
    if (u.kind === 'tank') { u.sup = 0; u.morale = 100; u.broken = false; tankMove(state, ctx, u, dt); continue; }   // armour: rifle fire does not pin a tank crew
    if (u.kind === 'gun') { gunMove(state, ctx, u, dt); continue; }
    if (u.kind === 'truck') { truckStep(state, ctx, u, dt); continue; }
    if (u.order || u.mounted) u.atBase = false;
    if (u.joining && !u.order && !u.pickup && !u.ride) u.joining = false;
    if (u.board != null && !u.mounted) boardStep(state, ctx, u);
    if (u.mounted) { const v = state.units.find(w => w.id === (u.ride ?? u.vehicle)); if (v) {
        if (u.door) { [u.x,u.y]=doorPosition(v,u.door); u.alt=v.alt; u.facing=v.facing+u.door*Math.PI/2; }
        else { u.x=v.x; u.y=v.y; u.facing=v.facing; }
        u.layer=v.layer||0;
      } u.sup = 0; u.order = null; u.path = []; u.building = null; continue; }   // riding in the truck
    // Suppression fades; morale recovers when the unit is calm, drains when it is under fire.
    u.sup = Math.max(0, u.sup - (u.building != null ? 9 : 6) * (1-0.4*(u.pressure||0)) * dt);
    if (u.sup > 55) { const m = u.morale - (u.sup - 55) * 0.06 * dt; if (!state.scenario || m > BROKEN_AT + 5) u.morale = m; } else if (u.sup < 20) u.morale = Math.min(100, u.morale + 1.2 * dt);
    if (!u.broken && !u.shelter && u.morale < BROKEN_AT && !holdsFixedPost(state,u)) { u.broken = true; u.targetId = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name} has broken and is fleeing` }); startFlee(state, ctx, u); }
    else if (u.broken && u.morale > RALLY_AT) { u.broken = false; u.order = null; u.path = []; state.log.push({ team: u.team, t: state.time, msg: `${u.name} has rallied` }); }
    else if (u.broken && !u.path.length && u.sup > 25) startFlee(state, ctx, u);
    if (u.demolition && demolitionStep(state,ctx,u,dt)) continue;
    climbStep(state,u,dt);
    fieldStep(state, ctx, u, dt);
    if (u.partner) continue;
    if (u.medic && !u.evac && !u.order?.withdrawal && !u.station && !u.pickup && !u.board && !u.shelter && !u.breach && !u.runner && u.order?.kind !== 'cross') medicStep(state, ctx, u, dt);
    if (u.work && engineerStep(state, ctx, u, dt)) continue;   // a combat engineer at the crate or laying wire / mines
    if (!prep && !u.evac && !u.shelter && !u.broken) react(state,terrain,u);
    if (u.order?.watching) continue;
    if (u.response && !u.shelter && !u.order?.reacting && !u.broken) {
      if (u.contact) u.facing=Math.atan2(u.contact.y-u.y,u.contact.x-u.x);
      continue;
    }
    if (!prep && divert(state,terrain,u)) continue;
    if (u.path.length && replying(state,u) && !u.order?.reacting && !u.hide && u.order?.kind==='move' && !u.stairsLeft) continue;
    if (u.rest) continue;   // his partner's turn to rush: he stays down and fires (lesson.js)
    const o = u.order;
    if (o && o.follow != null) { followStep(state, ctx, u, o); if (!u.order) continue; if (o.follow != null && !u.path.length && !(u.building != null && u.floor > 0)) continue; }   // keeping his place; nothing to walk yet
    if (o && o.lead && state.tick % 10 === u.id % 10) leadPace(state, u, o);
    if (o) {
      // Which floor do we need right now? Leaving a building means walking down first.
      const wantFloor = o.kind === 'cross' ? o.floor : (u.building != null && u.building !== o.building) ? 0
        : (u.building != null && u.building === o.building && (o.kind === 'floor' || u.path.length === 0)) ? o.floor : u.floor;
      if (wantFloor !== u.floor) {
        u.stairsLeft = (u.stairsLeft || STAIRS_TIME) - dt;
        if (u.stairsLeft <= 0) { u.floor += Math.sign(wantFloor - u.floor); u.stairsLeft = 0; }
        continue; // busy on the stairs
      }
      if (u.path.length) {
        const [px, py, pl] = u.path[0]; const dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
        const ci = terrain.at(u.x, u.y); const slow = u.layer ? 1 : ci >= 0 ? CELL_SLOW[terrain.type[ci]] ?? 1 : 1;
        const sl = u.layer ? 0 : slopeAt(terrain, u, dx, dy, d);                                // + uphill, - downhill
        const hill = sl > 0 ? 1 / (1 + 3.5 * sl) : 1 + Math.min(0.25, -sl * 0.6);   // slower up, a little faster down
        const crawl = isPinned(u) && !u.broken && !u.shelter ? 0.35 : 1, wired = !u.layer && !u.work && state.wire && state.wire.length && inWire(state, u.x, u.y) ? ENG.wire.slow : 1;   // getting through barbed wire
        const bagged = !u.layer && u.building == null && terrain.bagCells && inBags(state, u.x, u.y) ? ENG.sandbags.slow : 1;   // climbing over sandbags
        // About to step onto finished wire (it went up after he set off): find a way round, or stop.
        if (!u.layer && terrain.wireCells && d > 0.01) { const st = Math.min(d, 1.5), ni = terrain.at(u.x + dx / d * st, u.y + dy / d * st), ci0 = terrain.at(u.x, u.y);
          if (ni!==ci0 && wireCell(terrain,ni,u.team,terrain.buildingWire) && !wireCell(terrain,ci0,u.team,terrain.buildingWire)) {
            const end = u.path[u.path.length - 1], p = findPath(terrain, u.x, u.y, end[0], end[1], [u.building, o.building], { startLayer: 0, team: u.team });
            if (p && p.length && !(p[0][0] === px && p[0][1] === py)) { u.path = p; continue; }
            u.path = []; if (o.follow == null) u.order = null; continue; } }
        const s = SPEED / slow * hill * crawl * wired * bagged * (o.pace || 1) * MOVE_MODES[u.dash ? 'hurry' : o.mode || 'normal'].speed * (state.scenario ? (u.dash || o.mode === 'hurry' ? scenarioRules(state).run : o.mode !== 'sneak' && scenarioRules(state).walk) || 1 : 1) * dt;
        if (d <= s) { u.x = px; u.y = py; u.path.shift(); u.layer = pl || 0; } else { u.x += dx / d * s; u.y += dy / d * s; }
        if (u.layer && !pl) u.layer = groundLayer(terrain, u.x, u.y, 1);   // stepping off the end of a bridge: on the ground once off the deck
        u.facing = Math.atan2(dy, dx);
        if (o.trail) { const t = o.trail[o.trail.length - 1]; if (Math.hypot(t[0] - u.x, t[1] - u.y) > 1) { o.trail.push([u.x, u.y]); if (o.trail.length > 128) o.trail.shift(); } }
        const nb = u.layer ? null : buildingAt(terrain, u.x, u.y);
        if (nb !== u.building) { u.building = nb; u.floor = o.kind === 'cross' && nb === o.building ? o.floor : 0; }
      } else if (u.floor === wantFloor && o.follow == null) { if (Number.isFinite(o.face)) u.facing = o.face; u.order = null; }
    }
  }
  if (state.plans) runRescues(state,terrain,dt);
  medicalStep(state,ctx,throwSmoke);
  assaultStep(state,ctx);
  // Both vehicles share a route while hitched, even if the truck spawned before the gun.
  for (const gun of state.units) if (gun.alive && gun.deploy === 'towing' && gun.towTruck) {
    const truck = state.units.find(t => t.id === gun.towTruck);
    truck.x = gun.x; truck.y = gun.y; truck.layer = gun.layer;
    truck.facing = gun.facing; truck.speed = gun.speed;
  }
  terrain.buildingWire=false;
  untangle(state, ctx, dt);   // vehicles never left on top of each other (traffic.js)
  for (const u of state.units) if (isVehicle(u) && u.alive && !u.carried) vehicleHazards(state, ctx, u);   // wire flattened, mines set off
  if (state.tick % 20 === 0 || handover) {
    sweepJobs(state);
    if (state.plans) runPlans(state, ctx);
    if (!prep) armourStep(state, ctx, canSee, AT);
    claimAbandoned(state);
  }
  if (state.tick % 10 === 0 && state.crates) {
    storeStep(state,terrain,refill);
    for (const k of state.crates) supplyNearby(state, k);
    state.crates = state.crates.filter(k => k.n > 0);
  }
  // Spotting + firing, every unit, LOS through the terrain grid.
  const alive = state.units.filter(u => u.alive);
  for (const u of alive) {
    if (!u.kind && state.tick % NPC.every === u.id % NPC.every) fsmStep(state, u);   // each soldier's state machine (npc.js)
    if (!u.alive) continue;
    if (u.carrying || u.demolition) continue;
    if (u.collect && (u.order?.withdrawal || u.path.length || u.mounted || u.shelter)) u.collect=null;
    if (u.order?.reacting && u.path.length) { u.targetId=null; u.supActive=false; continue; }
    if (u.collect) { u.targetId=null; u.supActive=false; continue; }
    if (prep) { if (!frozen(state,u)) reloading(state,u); if (state.scenario && !u.kind) u.conc = Math.round(concealment(terrain, u) * 100) / 100; continue; }
    if (state.tick%5===u.id%5 && !u.mounted && (!u.kind || u.kind==='tank' || u.apc || u.kind==='crew')) {
      const old=u.sight || {}, next={};
      if (!u.broken && !u.stairsLeft && !u.shelter?.at) for (const e of alive) {
        if (e.team===u.team || !e.alive || e.mounted || isVehicle(e)) continue;
        const d=Math.hypot(e.x-u.x,e.y-u.y);
        if (d>viewRange(u)+RANGE_PER_FLOOR*(u.floor||0) || (d>CLOSE && !inFront(u,e.x,e.y)) ||
            !notices(state,u,e,d) || !canSee(terrain,u,e,state)) continue;
        const delay=d<CLOSE ? 0 : .35+d*.006+(e.building!=null ? Math.min(1.35,d*.006) : 0)+(isPinned(e)?.75:0)+(u.sup||0)/100;
        next[e.id]=old[e.id]??(state.time+delay);
      }
      u.sight=next;
    }

    u.cooldown -= dt;
    if (!u.kind && state.tick % 10 === u.id % 10) u.conc = Math.round(concealment(terrain, u, isPinned(u)) * 100) / 100;
    if (u.kind === 'tank' || u.apc) { tankFire(state, ctx, u, alive, dt); continue; }
    if (u.kind === 'gun') { if (u.wpn !== 'cram') gunFire(state, ctx, u, dt); continue; }
    if (u.heli) { heliFire(state, ctx, u, alive); continue; }
    if (u.kind === 'truck' || u.mounted || u.patientOf || u.rescue || (u.shelter?.at && inShelter(state,u))) continue;
    if (state.tick % 5 === u.id % 5) u.isPost = postMan(state, u);
    if (u.isPost && !u.path.length && u.building != null) {   // a fixed post at a window: down behind the wall while reloading or under overwhelming fire
      if (u.sup >= POST.hide && !u.hiding) { u.hiding = true; state.log.push({ team: u.team, t: state.time, msg: `${u.name} stops firing and ducks behind the wall` }); }
      else if (u.hiding && u.sup <= POST.back) u.hiding = false;
      u.ducked = u.hiding || u.reloadUntil > state.time;
      if (u.ducked) { u.targetId = null; u.supActive = false; reloading(state, u); continue; }
    } else if (u.ducked || u.hiding) { u.ducked = false; u.hiding = false; }
    if (reloading(state,u)) { u.supActive=false; u.targetId=null; continue; }
    if (u.stairsLeft > 0 || u.broken || u.runner || u.breach || u.order?.kind === 'cross' || (u.shelter && u.path.length)) {
      u.targetId = null; continue;
    }
    const W = WEAPONS[u.weapon];
    if (u.contact && u.contact.until<=state.time) { u.contact=null; u.pressure=0; }
    const responding=replying(state,u) && !u.hide && !u.order?.reacting;
    if (state.tick%10===u.id%10 && u.contact) updatePressure(state,u,alive);
    if (state.scenario && holdsFire(state, u)) { u.targetId = null; u.supActive = false; continue; }   // waiting for the order to fire
    // Upper floors see (and shoot) a little further. Hills are handled by line of sight.
    const range = W.range + RANGE_PER_FLOOR * (u.building != null ? u.floor : 0);
    if (state.tick % 5 === u.id % 5) { // re-target 4x per second
      let best = null, bd = Infinity, heard = null, hd = Infinity; const f = u.focus;
      for (const e of alive) {
        if (!e.alive || e.team===u.team || e.mounted) continue;
        const d = Math.hypot(e.x-u.x,e.y-u.y);
        if (d>Math.max(range,BASE_RANGE)) continue;
        if (smallArmsProof(e)) {
          if (e.kind==='tank' && !u.kind && d<viewRange(u) && !(state.time<u.armourUntil) &&
              notices(state,u,e,d) && canSee(terrain,u,e,state)) notifySquad(state,alive,u,e);
          continue;
        }
        const threat=u.contact?.source===e.id;
        if (!notices(state,u,e,d)) continue;   // being shot at tells him roughly where from, not who (Dec 17)
        if (!isVehicle(e) && d>CLOSE && !(u.sight?.[e.id]<=state.time)) {
          if (d<hd && !inFront(u,e.x,e.y)) { hd=d; heard=e; }
          continue;
        }
        // watching an area (ambush): hold fire for enemies outside it unless they are close or shooting at us
        if (f && f.mode === 'watch' && !f.zone && !inZone(f, e.x, e.y) && d > 40 && u.sup < 25 && !threat) { if (d < hd) { hd = d; heard = e; } continue; }
        const score = (threat ? 0.6 : 1)*(f && inZone(f,e.x,e.y)?d*0.5:d);      // the focus area comes first
        if (score >= bd) continue;
        if (canSee(terrain, u, e, state)) { best = e; bd = score; } else if (d < hd) { hd = d; heard = e; }
      }
      u.targetId = best ? best.id : null;
      // Dec 17 (Yusuf): what a man sees, his side remembers: once the enemy ducks out of sight they keep firing at
      // where he was, to keep him down and stop him moving.
      if (best && !isVehicle(best) && state.tick % 20 === u.id % 20) report(state, u.team, Math.round(best.x * 10) / 10, Math.round(best.y * 10) / 10, 9);
      // heard but not seen: turn towards it after a moment (if standing still and not told to watch somewhere)
      if (!best && heard && !u.path.length && !(f && f.mode === 'watch' && inZone(f, heard.x, heard.y)) && !inFront(u, heard.x, heard.y)) {
        if (u.alertFor !== heard.id) { u.alertFor = heard.id; u.alertPoint = { x:(u.contact||heard).x, y:(u.contact||heard).y }; u.alertT = (REACT + 1) * reactMult(state, u); }
      }
    }
    let tgt = u.targetId != null && state.units.find(e => e.id === u.targetId && e.alive && !e.mounted && e.team !== u.team);
    if (tgt && !canSee(terrain, u, tgt, state)) tgt = null;
    if (tgt && shifted(u) && Math.hypot(tgt.x - u.focus.x, tgt.y - u.focus.y) > u.focus.r && Math.hypot(tgt.x - u.x, tgt.y - u.y) > SMOKE.range) tgt = null;   // told to shift fire: he leaves the men there alone
    if (!tgt) u.targetId = null;
    if (tgt && u.frags && u.cooldown <= 0 && !isPinned(u) && (!u.path.length || u.rest) && inFront(u, tgt.x, tgt.y)) {
      const d = Math.hypot(tgt.x - u.x, tgt.y - u.y);
      if (d >= 15 && d <= SMOKE.range && throwClear(terrain, u, tgt.x, tgt.y) &&
        !alive.some(f => f.alive && f.team === u.team && Math.hypot(f.x - tgt.x, f.y - tgt.y) < 15)) {
        throwFrag(state, ctx, u, tgt, d, alive); continue;
      }
    }
    if (u.glHe > 0 && tgt && !isVehicle(tgt)) {   // grenadier: his one HE grenade, at men in a building or bunched up
      u.glCd = Math.max(0, (u.glCd || 0) - dt);
      if (u.glCd <= 0 && u.cooldown <= 0 && !isPinned(u) && !u.path.length && inFront(u, tgt.x, tgt.y) && state.tick % 5 === u.id % 5) {
        const d = Math.hypot(tgt.x - u.x, tgt.y - u.y), bunch = alive.filter(o => o.team === tgt.team && !isVehicle(o) && Math.hypot(o.x - tgt.x, o.y - tgt.y) < 5).length;
        if (d >= GL.min && d <= GL.range && (tgt.building != null || bunch >= 2) && glReach(terrain, u, tgt.x, tgt.y) &&
          !alive.some(f => f.team === u.team && f !== u && !f.mounted && Math.hypot(f.x - tgt.x, f.y - tgt.y) < 12)) { fireGL(state, ctx, u, tgt, d, alive); continue; }
      }
    }
    if (u.at && u.at.n > 0) {   // anti-tank gunner: enemy vehicles first, then enemies holding a building
      u.atCd = Math.max(0, (u.atCd || 0) - dt);
      if (u.atCd <= 0 && !isPinned(u) && (!u.path.length || responding) && u.stairsLeft <= 0 && state.tick % 5 === u.id % 5) {
        const A = AT[u.at.kind], ok = (e, d) => d >= A.min && d <= A.max && !alive.some(f => f.team === u.team && f !== u && Math.hypot(f.x - e.x, f.y - e.y) < 12);
        let at = null, ad = Infinity;
        for (const e of alive) { if (!e.alive || e.team === u.team || !isVehicle(e) || e.carried || e.mounted || (aloft(e) && A!==AT.rpg7)) continue;
          const d = Math.hypot(e.x - u.x, e.y - u.y, e.alt||0), rank = u.focus?.zone && !inZone(u.focus, e.x, e.y) ? d + 1000 : d;   // vehicles in his kill zone first
          if (rank < ad && ok(e, d) && notices(state, u, e, d) && canSee(terrain, u, e, state)) { at = e; ad = rank; } }
        if (at) ad = Math.hypot(at.x - u.x, at.y - u.y, at.alt||0);
        if (!at && tgt && tgt.building != null) { const d = Math.hypot(tgt.x - u.x, tgt.y - u.y); if (ok(tgt, d)) { at = tgt; ad = d; } }
        if (at) { fireAT(state, ctx, u, A, at, ad, alive); continue; }
      }
    }
    if (u.alertFor != null && !tgt) { u.alertT -= dt; if (u.alertT <= 0) { const h = u.alertPoint; if (h) u.facing = Math.atan2(h.y - u.y, h.x - u.x); u.alertFor = null; } }
    // A soldier returning fire can turn during a short movement pause.
    if (tgt && !inFront(u, tgt.x, tgt.y)) {
      if (u.path.length && !responding) continue;
      if (u.turnFor !== tgt.id) { u.turnFor = tgt.id; u.turnLeft = REACT * (1 + u.sup / 100) * reactMult(state, u); }
      u.turnLeft -= dt; if (u.turnLeft > 0) continue;
      u.facing = Math.atan2(tgt.y - u.y, tgt.x - u.x); u.turnFor = null;
    }
    const answering=responding && !u.contact.armour && !shifted(u);
    if (!tgt && u.focus?.mode==='suppress' && !(answering && (u.response || state.ai?.team===u.team))) { suppressiveFire(state, ctx, u, W, alive, dt); continue; }
    if (!tgt && answering) {
      suppressiveFire(state,ctx,u,W,alive,dt,u.contact);
      continue;
    }
    if (!tgt && areaFire(state, ctx, u, W, alive)) continue;
    if (!tgt || u.cooldown > 0 || u.ammo <= 0) continue;
    const d = Math.hypot(tgt.x - u.x, tgt.y - u.y);
    if (d > range) continue;
    if (isPinned(u) && rng(state) < 0.6) { u.cooldown = 0.6; continue; }           // heads down: often does not fire
    if (friendInLine(alive, u, tgt.x, tgt.y)) { u.cooldown = 0.4; u.blocked = state.time; continue; }   // a friend in the way: hold fire
    fireAt(state, ctx, u, tgt, W, range, d, alive);
  }
  if (state.incoming?.length) {
    const due = state.incoming.filter(sh => sh.t <= state.time);
    if (due.length) {
      state.incoming = state.incoming.filter(sh => sh.t > state.time);
      for (const sh of due) if (!intercept(state, sh, 'shell')) shellImpact(state, ctx, sh);
    }
  }
  for (const a of state.aircraft || []) {
    a.x += (a.vx || 0) * dt; a.y += (a.vy || 0) * dt;
    if (intercept(state, a, 'aircraft')) a.destroyed = true;
  }
  if (state.aircraft?.length) state.aircraft = state.aircraft.filter(a => !a.destroyed && terrain.at(a.x, a.y) >= 0);
  for (const e of state.effects) e.ttl -= dt;
  state.effects = state.effects.filter(e => e.ttl > 0);
  if (state.smoke && state.smoke.length && state.tick % 20 === 0) state.smoke = state.smoke.filter(c => state.time <= c.t0 || smokeDensity(c, state.time) > 0);
  if (!prep && state.tick%5===0) recordLosses(state);
  noEntryAfter(state, ctx, ne);
  enforceCapacity(state,ctx,ne);
  if (state.scenario) { scenarioStep(state, ctx); return; }   // it has its own computer player and its own rules for winning
  if (state.ai) aiStep(state, ctx, dt);
  if (state.defenderAI) defenderStep(state,ctx,applyCommand);
  invasionStep(state, dt); if (state.winner) return;
  // A side is out when nobody of it is left and (where it can buy) it can't afford anything more: money works as tickets.
  const onMap = new Set(state.units.filter(u => u.alive).map(u => u.team));
  const inGame = t => onMap.has(t) || (musterOf(state, t) && musterOf(state, t).money + 1e-9 >= CHEAPEST);
  const left = ['blue', 'red'].filter(inGame);
  if (left.length === 1) { state.winner = left[0]; if (state.invasion) state.winReason = `the ${state.sides && state.sides[left[0] === 'blue' ? 'red' : 'blue'] ? state.sides[left[0] === 'blue' ? 'red' : 'blue'].role + 's' : 'enemy'} have no one left and no money for more`; }
}

// Scenarios (Yusuf, Jan 2): fire alone can't kill, only manoeuvre can. Beyond hand grenade range bullets, grenades and
// rockets only keep men's heads down, for both sides (vehicles can still be knocked out); closer than that they kill.
// That holds for men who stay where they are. A man on the move with no cover or concealment can be killed at any range.
export const exposed = o => o.path.length > 0 && !o.rest && !isPinned(o) && o.building == null && (o.conc || 0) < 0.4;
export const canKill = (state, from, o) => !state.scenario || Math.hypot(from.x - o.x, from.y - o.y) <= SMOKE.range || exposed(o);
// One shot (or burst) at a target: hit chance from range, movement, facing, focus, suppression and cover.
function fireAt(state, ctx, u, tgt, W, range, d, alive) {
  const { terrain } = ctx;
  u.cooldown = W.interval * (0.8 + rng(state) * 0.4);
  u.ammo = Math.max(0, u.ammo - spend(u,W.burst)); u.lastShot = state.time; markShot(state, u, W.burst > 3 ? 2 : 1);
  if (u.kind !== 'tank' && !u.apc) u.facing = Math.atan2(tgt.y - u.y, tgt.x - u.x);
  let p = W.acc * (1 - d / (range * 1.2));
  if (!u.kind) p *= steadyAim(state, u) * aimMult(state, u);       // braced and still: better shots (Dec 17); difficulty
  if (u.path.length && !u.rest && (u.hide || u.order?.reacting || !replying(state,u))) p *= u.kind === 'tank' ? 0.85 : MOVE_MODES[(u.order && u.order.mode) || 'normal'].aim;   // shooting on the move (hurrying: badly; a tank's gun is stabilised)
  const flank = !inFront(tgt, u.x, u.y);                           // hit from the side or behind: caught out
  const ambush = u.focus && u.focus.mode === 'watch' && inZone(u.focus, tgt.x, tgt.y) && (!u.focus.zone || ambushBonus(state));
  if (flank) p *= 1.35; else if (!tgt.path.length) p *= 0.85;      // facing the threat makes him harder to hit
  if (ambush) p *= 1.5;                                            // he was waiting for them
  if (suppressedZone(state, u)) p *= 0.55;                         // under suppressive fire
  p *= 1 - Math.min(0.6, u.sup / 120);                             // suppressed shooters are poor shots
  if (u.shaken > state.time && !u.kind) p *= u.isPost ? POST.shaken : SHAKE.aim;   // shells landing round him: shaky aim (a fixed post far worse)
  if (state.smoke && state.smoke.length) p *= 1 - 0.7 * smokeShare(state, u.x, u.y, tgt.x, tgt.y);   // aiming at a flash in the smoke
  if (tgt.building != null) p *= 0.5;                              // target behind walls
  else p *= 1 - coverAt(terrain, tgt.x, tgt.y);                    // hedges / trees
  if (supported(state,tgt,u)) p*=tgt.onStep ? .23 : .32;
  if (!u.path.length && supported(state,u,tgt)) p*=u.onStep ? 1.85 : 1.6;
  const protectedHit=shelteredShot(state,tgt,u);
  if (isPinned(tgt) || tgt.prone || tgt.crouching || tgt.order?.mode==='sneak') p *= 0.65;                                    // prone targets are small
  if (tgt.kind === 'crew' && tgt.atGun) p *= 0.75;                 // behind the gun shield and ammunition boxes
  if (tgt.path.length) p *= 0.7;
  // Both sides can miss even when several bonuses stack.
  if (!u.kind) p*=0.8*(1-0.38*(u.pressure||0));
  const hit = rng(state) < Math.min(0.72,p) && (isVehicle(tgt) || canKill(state,u,tgt));
  const bx = tgt.x + (hit ? 0 : (rng(state) - 0.5) * 6), by = tgt.y + (hit ? 0 : (rng(state) - 0.5) * 6);
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'shot', ax: u.x, ay: u.y, bx, by, hit, team: u.team, src: u.door ? u.vehicle : u.id, snd: W.snd, n: W.burst, ttl: 0.15 });
  u.lastImpact={x:bx,y:by}; tgt.shotAt = state.time; if (state.scenario && !hit) strayRounds(state, ctx, u, W, bx, by, alive);
  notifySquad(state,alive,tgt,u);
  // Suppression: the target feels every round, even misses; others near the impact feel it too.
  const shelter = tgt.building != null ? 0.45 : 1 - coverAt(terrain, tgt.x, tgt.y) * 0.4;
  tgt.sup = Math.min(100, tgt.sup + W.sup * (hit ? 1.6 : 1) * shelter * (flank ? 1.3 : 1));
  const spray = u.weapon === 'hmg' || u.door ? [11, 0.75] : [6, 0.4];   // a heavy machine gun's burst keeps everyone round the target down
  for (const o of alive) if (o !== tgt && o.team === tgt.team && !o.mounted && Math.hypot(o.x - bx, o.y - by) < spray[0]) o.sup = Math.min(100, o.sup + W.sup * spray[1] * (o.building != null ? 0.45 : 1));
  if (hit) {
    if (!isVehicle(tgt)) shotCasualty(state,tgt,u,protectedHit);
    else tgt.hp -= W.dmg * (flank ? 1.5 : 1) * (ambush ? 1.3 : 1) * (tgt.heli ? HELI.armour : tgt.kind === 'truck' ? TRUCK.armour * tough(state, tgt) : 1);
    tgt.morale -= flank ? 10 : 6;
    if (tgt.hp <= 0) {
      tgt.alive = false; tgt.hp = 0; tgt.order = null; tgt.path = []; u.morale = Math.min(100, u.morale + 4); lostVehicle(state, tgt);
      if(isVehicle(tgt)) state.log.push({ team: tgt.team, t: state.time, msg: `${tgt.name} was killed` });
      for (const o of alive) if (o.alive && o.team === tgt.team && Math.hypot(o.x - tgt.x, o.y - tgt.y) < 15) o.morale -= 14; // seeing a friend fall
    }
  }
}
// The tank's guns. Same rules as the infantry for noticing and focus, but it looks out of the turret: a target outside
// the turret's arc takes TANK.react seconds to hand over, then the turret swings at 24 degrees a second, and only
// fires once it is on. The gun is stabilised, so it can turn and fire on the move. Main gun (HE) for enemies in
// buildings, in groups or far away; the coaxial machine gun for the rest.
// Each crew member has an independent side arc and belt. Most bursts
// suppress an area, including a brief continuation after losing sight.
function heliFire(state,ctx,h,alive) {
  if (state.tick%5!==h.id%5) return;
  const W=WEAPONS.door;
  const cos=Math.cos(h.facing), sin=Math.sin(h.facing);
  for (const c of alive) {
    if (!c.alive || c.vehicle!==h.id || !c.door || c.cooldown>0 || !c.ammo) continue;
    const inArc=(x,y)=>c.door*(cos*(y-c.y)-sin*(x-c.x))>Math.hypot(x-c.x,y-c.y)*.3;
    let target=null, range=W.range;
    for (const e of alive) {
      if (!e.alive || e.team===h.team || smallArmsProof(e) || isVehicle(e) || !inArc(e.x,e.y)) continue;
      const d=Math.hypot(e.x-c.x,e.y-c.y,c.alt||0);
      if (d>=range || !canSee(ctx.terrain,c,e,state)) continue;
      target=e; range=d;
    }
    if (target) c.sweep={x:target.x,y:target.y,r:6+range*.012,until:state.time+2.5};
    const f=c.sweep;
    if (!f || state.time>f.until || !inArc(f.x,f.y) ||
        alive.some(v=>v.alive && v.team===h.team && !v.mounted && Math.hypot(v.x-f.x,v.y-f.y)<f.r+4)) continue;
    const before=c.ammo;
    if (target && rng(state)<.3 && !friendInLine(alive,c,target.x,target.y))
      fireAt(state,ctx,c,target,W,W.range,range,alive);
    else suppressiveFire(state,ctx,c,W,alive,TICK,f);
    if (before!==c.ammo) {
      const b=c.lastImpact;
      (h.doorFire ||= {})[c.door]={angle:Math.atan2(b.y-c.y,b.x-c.x)-h.facing,t:state.time};
    }
  }
}
function tankFire(state, ctx, u, alive, dt) {
  const { terrain } = ctx, W = u.apc ? WEAPONS.hmg : WEAPONS.coax, f = u.focus; u.mainCd = Math.max(0, (u.mainCd || 0) - dt);
  if (u.turret == null) u.turret = u.facing || 0;
  if (u.apc) {
    u.supActive=false;
    if (f?.mode==='suppress') {
      u.targetId=null;
      u.turretGoal=Math.atan2(f.y-u.y,f.x-u.x);
      const da=wrapA(u.turretGoal-u.turret);
      u.turret=wrapA(u.turret+Math.sign(da)*Math.min(Math.abs(da),TANK.turretTurn*dt));
      if (Math.abs(da)<.08) suppressiveFire(state,ctx,u,W,alive,dt);
      return;
    }
  }
  if (state.tick % 5 === u.id % 5) {
    let best = null, bd = Infinity, heard = null, hd = Infinity;
    for (const e of alive) {
      if (!e.alive || e.team === u.team || e.mounted || aloft(e) || u.apc && isVehicle(e)) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y); if (d > (u.apc ? W.range : Math.max(TANK.view, W.range)) || !notices(state, u, e, d)) continue;
      if (f && f.mode === 'watch' && !inZone(f, e.x, e.y) && d > 40) { if (d < hd) { hd = d; heard = e; } continue; }
      const score = (f && inZone(f, e.x, e.y) ? d * 0.5 : d) + (inFront(u, e.x, e.y) ? 0 : 60);   // what is in the sights already comes first
      if (score >= bd) continue;
      if (canSee(terrain, u, e, state)) { best = e; bd = score; } else if (d < hd) { hd = d; heard = e; }
    }
    if ((best ? best.id : null) !== u.targetId) { u.targetId = best ? best.id : null; u.reactLeft = best && !inFront(u, best.x, best.y) ? TANK.react : 0; }
    if (!best && heard && !(f && inZone(f, heard.x, heard.y)) && !inFront(u, heard.x, heard.y) && u.alertFor !== heard.id) { u.alertFor = heard.id; u.alertT = TANK.react + 1; }
  }
  const tgt = u.targetId != null && state.units.find(e => e.id === u.targetId && e.alive && !e.mounted && canSee(terrain, u, e, state));
  if (!tgt) u.targetId = null;
  // where the turret should point: the target (once the crew has it), else the focus area, else a noise, else ahead
  if (tgt) { if (u.reactLeft > 0) u.reactLeft -= dt; else u.turretGoal = Math.atan2(tgt.y - u.y, tgt.x - u.x); }
  else if (u.alertFor != null) { u.alertT -= dt; if (u.alertT <= 0) { const h = state.units.find(e => e.id === u.alertFor); if (h && h.alive) u.turretGoal = Math.atan2(h.y - u.y, h.x - u.x); u.alertFor = null; } }
  else if (f) u.turretGoal = Math.atan2(f.y - u.y, f.x - u.x);
  else if (u.path.length) u.turretGoal = u.facing;
  else if (u.turretGoal == null) u.turretGoal = u.facing;
  if (!tgt && f && f.mode === 'suppress') {
    suppressiveFire(state, ctx, u, W, alive, dt);
    if (u.supActive && u.mainCd <= 0 && u.shells > 10) {   // now and then a main gun round into the area as well
      const a = rng(state) * Math.PI * 2, r = f.r * Math.sqrt(rng(state)); fireMain(state, ctx, u, f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, alive); u.mainCd = 15;
    }
  }
  const dA = wrapA(u.turretGoal - u.turret), step = TANK.turretTurn * dt; u.turret = wrapA(u.turret + Math.sign(dA) * Math.min(Math.abs(dA), step));
  if (!tgt || u.reactLeft > 0) return;
  const d = Math.hypot(tgt.x - u.x, tgt.y - u.y), bearing = Math.atan2(tgt.y - u.y, tgt.x - u.x);
  if (angDiff(u.turret, bearing) > 0.05) return;                                         // still swinging round
  if (u.apc) {
    if (u.cooldown<=0 && u.ammo>0 && d<=W.range && !friendInLine(alive,u,tgt.x,tgt.y))
      fireAt(state,ctx,u,tgt,W,W.range,d,alive);
    return;
  }
  const danger = alive.some(o => o.team === u.team && o !== u && Math.hypot(o.x - tgt.x, o.y - tgt.y) < 20);
  const group = alive.filter(o => o.team === tgt.team && Math.hypot(o.x - tgt.x, o.y - tgt.y) < 8).length;
  if (isVehicle(tgt)) { if (u.mainCd <= 0 && u.shells > 0 && d >= MAIN.min && d <= MAIN_AT.max) mainAtVehicle(state, ctx, u, tgt, d, alive); return; }   // the coaxial gun can't hurt a vehicle
  if (u.mainCd <= 0 && u.shells > 0 && !danger && d >= MAIN.min && d <= MAIN.max && (tgt.building != null || group >= 2 || d > 300)) { fireMain(state, ctx, u, tgt.x, tgt.y, alive, tgt.building != null ? tgt.floor || 0 : null); return; }
  if (u.cooldown > 0 || u.ammo <= 0 || d > W.range) return;
  fireAt(state, ctx, u, tgt, W, W.range, d, alive);
}
// A 120 mm high-explosive round: very accurate (stabilised gun, laser rangefinder). The blast kills close in and
// stuns everyone around; inside the building it hits, walls give little shelter; other buildings shelter well.
function fireMain(state, ctx, u, x, y, alive, floor = null) {
  const d = Math.hypot(x - u.x, y - u.y); u.shells--; u.mainCd = MAIN.every * (0.9 + rng(state) * 0.2); u.lastShot = state.time; u.cooldown = Math.max(u.cooldown, 0.8);
  const err = (0.4 + d * 0.002) * (u.path.length ? 1.5 : 1), a = rng(state) * Math.PI * 2, r = err * Math.sqrt(rng(state));
  const bx = x + Math.cos(a) * r, by = y + Math.sin(a) * r, flight = d / 1100, hitB = buildingAt(ctx.terrain, bx, by);
  const mx = u.x + Math.cos(u.turret) * 5, my = u.y + Math.sin(u.turret) * 5;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'cannon', ax: mx, ay: my, bx, by, team: u.team, snd: 'cannon', ttl: 0.3 });
  blastEffect(state,{ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', big: true, ax: bx, ay: by, bx, by, team: u.team, snd: 'shell', ttl: 0.9 + flight, show: 0.9 });
  for (const o of alive) {
    if (!o.alive || o.kind === 'tank' || o.mounted || aloft(o)) continue; const dist = Math.hypot(o.x - bx, o.y - by); if (dist > MAIN.sup) continue;
    if (!(o.armourUntil>state.time)) notifySquad(state,alive,o,u);
    const storeys = o.building === hitB && floor != null ? Math.max(0.12, 1 - 0.65 * Math.abs((o.floor || 0) - floor)) : 1;   // the round bursts on one floor: the floors above and below are shielded
    const walls = (o.building == null ? 1 - coverAt(ctx.terrain, o.x, o.y) * 0.4 : o.building === hitB ? 0.8 : 0.25) * storeys;
    o.sup = Math.min(100, o.sup + 70 * (1 - dist / MAIN.sup) * (o.building != null && o.building !== hitB ? 0.5 : 1));
    o.morale -= 8 * (1 - dist / MAIN.sup);
    if (dist < MAIN.wound) {
      const dmg = (dist < MAIN.kill ? 140 * (1 - dist / MAIN.kill) + 30 : 35 * (1 - (dist - MAIN.kill) / (MAIN.wound - MAIN.kill))) * walls;
      o.hp -= dmg; o.morale -= 10;
      if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; lostVehicle(state, o); state.log.push({ team: o.team, t: state.time, msg: `${o.name} was killed` });
        for (const p of alive) if (p.alive && p.team === o.team && Math.hypot(p.x - o.x, p.y - o.y) < 15) p.morale -= 14; }
    }
  }
}
// The tank's gun at an enemy vehicle (Dec 17): an anti-tank round with the armour rules; a miss bursts near it.
function mainAtVehicle(state, ctx, u, tgt, d, alive) {
  u.shells--; u.mainCd = MAIN.every * (0.9 + rng(state) * 0.2); u.lastShot = state.time; u.cooldown = Math.max(u.cooldown, 0.8); markShot(state, u, 4);
  const hit = rng(state) < atHitChance(MAIN_AT, d, tgt, !!u.path.length), a = rng(state) * Math.PI * 2, off = hit ? 0 : 4 + rng(state) * (6 + d * 0.01);
  const bx = tgt.x + Math.cos(a) * off, by = tgt.y + Math.sin(a) * off, mx = u.x + Math.cos(u.turret) * 5, my = u.y + Math.sin(u.turret) * 5;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'cannon', ax: mx, ay: my, bx, by, team: u.team, snd: 'cannon', ttl: 0.3 });
  state.log.push({ team: u.team, t: state.time, msg: `${u.name} fires its main gun at ${tgt.name} (${Math.round(d)} m)` });
  if (!hit) { blastEffect(state, { id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', big: true, ax: bx, ay: by, bx, by, team: u.team, snd: 'shell', ttl: 0.9 + d / 1700, show: 0.9 }); burstAt(state, ctx, u, bx, by, ARMOUR.burst, alive, `a 120 mm round from ${u.name}`); return; }
  armourStrike(state, ctx, u, MAIN_AT, tgt, alive);
}
export function throwFrag(state, ctx, u, tgt, d, alive) {
  u.frags--;
  u.cooldown = Math.max(u.cooldown, 1.5); u.lastShot = state.time; markShot(state, u, 1);
  u.facing = Math.atan2(tgt.y - u.y, tgt.x - u.x);
  const err = (1 + d * 0.035 * (1 + u.sup / 100)) * (u.path.length ? 1.6 : 1), a = rng(state) * Math.PI * 2, r = err * Math.sqrt(rng(state));
  const bx = tgt.x + Math.cos(a) * r, by = tgt.y + Math.sin(a) * r, flight = d / 76 + 0.3;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'launch', ax: u.x, ay: u.y, bx, by, team: u.team, ttl: Math.min(1.2, flight) });
  blastEffect(state,{ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', ax: bx, ay: by, bx, by, team: u.team, snd: 'blast', ttl: 0.7 + flight, show: 0.7 });
  for (const o of alive) {
    if (!o.alive || o.kind === 'tank' || o.mounted || aloft(o)) continue; const dist = Math.hypot(o.x - bx, o.y - by); if (dist > FRAG.sup) continue;
    const shelter = o.building != null ? 0.5 : 1 - coverAt(ctx.terrain, o.x, o.y) * 0.5;
    o.sup = Math.min(100, o.sup + 45 * (1 - dist / FRAG.sup) * (o.building != null ? 0.6 : 1));
    if (o.team !== u.team) o.morale -= 4 * (1 - dist / FRAG.sup);
    if (dist < FRAG.kill) {
      const dmg = 90 * (1 - dist / FRAG.kill) * shelter + 10;
      o.hp -= dmg * tough(state, o); o.morale -= 8;
      if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; lostVehicle(state, o); if (o.team !== u.team) u.morale = Math.min(100, u.morale + 4);
        state.log.push({ team: o.team, t: state.time, msg: `${o.name} was killed` });
        for (const p of alive) if (p.alive && p.team === o.team && Math.hypot(p.x - o.x, p.y - o.y) < 15) p.morale -= 14; }
    }
  }
}

// An anti-tank round (RPG-7) or missile (Javelin). At a vehicle: a hit takes AT.vsArmour of a tank's hp (more
// from the side or behind) and wrecks anything softer outright. At a building: it bursts inside, hurting and pinning
// the men in it (the floor it hits worst) and anyone close outside.
// A wall is one seven-metre section, including its wired face. Rebuild
// the obstacle grid immediately so movement and sight agree on the gap.
export function breachSection(s,t,h,team,charge=false) {
  if (!s.hasco?.includes(h)) return;
  h.hits=(h.hits||0)+(charge?2:1);
  if (h.hits>=2) {
    s.hasco=s.hasco.filter(w=>w!==h);
    syncBarriers(t,s);
    for(const u of s.units) if(u.stepWall===h.id) {u.onStep=false;delete u.stepWall;}
  }
  s.log.push({team,t:s.time,msg:h.hits>=2?'HASCO section breached':'HASCO wall damaged · one more RPG hit'});
}
function wallOrder(s,ctx,cmd,units) {
  const h=s.hasco?.find(w=>w.id===cmd.wall);
  const say=msg=>s.log.push({team:cmd.team,t:s.time,msg});
  if(!h || inPrep(s)) return say('Breach orders require a built wall after preparation');
  const distance=u=>Math.hypot(h.x-u.x,h.y-u.y);
  const men=units.filter(u=>!u.kind && !u.mounted && !u.work && !u.board && !u.demolition && !u.evac && !isPinned(u)).sort((a,b)=>distance(a)-distance(b));
  if(cmd.tool==='rpg') {
    const A=AT.rpg7;
    for(const u of men) if(u.at?.kind==='rpg7' && u.at.n && !(u.atCd>0) && !u.path.length && distance(u)>=A.min && distance(u)<=A.max) {
      const [x,y]=offset(h,0,Math.sign(local(h,u.x,u.y)[1])*.15);
      if(!canSee(ctx.terrain,u,{x,y,building:null},s)) continue;
      fireAT(s,ctx,u,A,{x:h.x,y:h.y,section:h},distance(u),s.units.filter(v=>v.alive));
      return;
    }
    return say('Need a ready RPG-7 gunner with a clear view, 15–500 m away');
  }
  if(cmd.tool!=='c4') return;
  for(const u of men) if(u.eng && u.c4>0) {
    const side=Math.sign(local(h,u.x,u.y)[1]) || 1;
    for (const gap of [2,3.5,4.5]) {
      const [x,y]=offset(h,0,side*gap);
      if(!passable(ctx.terrain,x,y) || !walkTo(s,ctx,u,x,y)) continue;
      u.demolition={wall:h.id,t:4}; u.order.demolition=true;
      return say(u.name+' moving to the HASCO wall');
    }
  }
  say('No available engineer with C4 can reach this section');
}
function demolitionStep(s,ctx,u,dt) {
  const h=s.hasco?.find(w=>w.id===u.demolition.wall);
  if(!h || !u.c4 || u.broken || u.mounted || u.order && !u.order.demolition) {delete u.demolition;return false;}
  if(u.path.length || u.floor) return false;
  if(Math.hypot(u.x-h.x,u.y-h.y)>5) {delete u.demolition;return false;}
  if(!isPinned(u) && (u.demolition.t-=dt)<=0) {
    u.c4--; delete u.demolition; u.order=null;
    breachSection(s,ctx.terrain,h,u.team,true);
    blastEffect(s,{id:s.nextEffect=(s.nextEffect||0)+1,kind:'blast',ax:h.x,ay:h.y,bx:h.x,by:h.y,team:u.team,snd:'blast',ttl:.85,show:.8});
  }
  return true;
}
function fireAT(state, ctx, u, A, tgt, d, alive) {
  u.at.n--; u.atCd = A.every * (0.9 + rng(state) * 0.2); u.cooldown = Math.max(u.cooldown, 2); u.lastShot = state.time; markShot(state, u, 4); u.facing = Math.atan2(tgt.y - u.y, tgt.x - u.x);
  const vehicle = isVehicle(tgt);
  let p = (vehicle ? atHitChance(A, d, tgt) : A.acc * (1 - d / (A.max * 2.5))) * (1 - Math.min(0.5, u.sup / 150));
  if (u.shaken > state.time) p *= SHAKE.aim;
  const hit = rng(state) < p, a = rng(state) * Math.PI * 2, off = hit ? 0 : 3 + rng(state) * (6 + d * 0.02), bx = tgt.x + Math.cos(a) * off, by = tgt.y + Math.sin(a) * off, flight = d / A.speed;
  const name = A.short;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'launch', ax: u.x, ay: u.y, bx, by, team: u.team, ttl: Math.min(1.5, flight) });
  trailEffect(state, u.x, u.y, bx, by, u.team, flight);
  if (A === AT.javelin && intercept(state, { team: u.team, x: bx, y: by }, 'missile')) return;
  blastEffect(state,{ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', big: true, ax: bx, ay: by, bx, by, team: u.team, snd: 'shell', ttl: 0.8 + flight, show: 0.8 });
  state.log.push({ team: u.team, t: state.time, msg: `${u.name} fires ${A===AT.rpg7 ? 'an' : 'a'} ${name} at ${vehicle ? tgt.name : tgt.section ? 'the HASCO wall' : 'the building'} (${Math.round(d)} m)${u.at.n ? '' : ', his last round'}` });
  if (tgt.section) {
    if(hit) breachSection(state,ctx.terrain,tgt.section,u.team);
    else state.log.push({team:u.team,t:state.time,msg:'RPG missed the wall'});
    return;
  }
  if (vehicle) {
    if (!hit) { if (aloft(tgt)) return; burstAt(state, ctx, u, bx, by, ARMOUR.burst, alive, `a ${name} from ${u.name}`); return; }
    armourStrike(state, ctx, u, A, tgt, alive);
    return;
  }
  atBurst(state, ctx, u, A, tgt, hit, bx, by, alive, name);
}
// A rocket or grenade bursting: in the building it went into (the floor it hit worst) or in the open.
function atBurst(state, ctx, u, A, tgt, hit, bx, by, alive, name) {
  const hitB = hit ? tgt.building : buildingAt(ctx.terrain, bx, by);
  for (const o of alive) {
    if (!o.alive || isVehicle(o) || o.mounted) continue; const dist = Math.hypot(o.x - bx, o.y - by), inside = hitB != null && o.building === hitB;
    if (dist > A.sup && !inside) continue;
    const near = inside ? (o.floor === tgt.floor ? 1 : 0.4) : 1;
    o.sup = Math.min(100, o.sup + (inside ? 70 * near : 50 * (1 - dist / A.sup) * (o.building != null ? 0.4 : 1)));
    let dmg = 0;
    if (inside && dist < A.wound) dmg = (dist < A.kill ? 110 : 45) * near * (1 - dist / (A.wound * 1.5));
    else if (!inside && o.building == null && dist < A.wound) dmg = (dist < A.kill ? 90 : 35) * (1 - dist / A.wound) * (1 - coverAt(ctx.terrain, o.x, o.y) * 0.5);
    if (dmg > 0 && canKill(state, u, o)) { o.hp -= dmg; o.morale -= 10;
      if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; if (o.team !== u.team) u.morale = Math.min(100, u.morale + 4); state.log.push({ team: o.team, t: state.time, msg: `${o.name} was killed` });
        for (const q of alive) if (q.alive && q.team === o.team && Math.hypot(q.x - o.x, q.y - o.y) < 15) q.morale -= 14; } }
  }
}
// A medic: unless he is under orders to move, pinned down or fleeing, he goes to the nearest wounded man of his side
// within MEDIC.range (not one another medic is already seeing to) and treats him.
function medicStep(state, ctx, u, dt) {
  if (u.broken || isPinned(u)) { if (u.treat && u.order && u.order.treat) { u.order = null; u.path = []; } u.treat = null; return; }
  if (u.order && !u.order.treat) { u.treat = null; return; }   // the player moved his team: that comes first
  const hurt = p => p && p.alive && !p.patientOf && p.team === u.team && !isVehicle(p) && !p.mounted && p.hp < MEDIC.cap;
  let p = u.treat != null ? state.units.find(v => v.id === u.treat) : null;
  if (u.treat != null && !hurt(p)) { u.treat = null; p = null; if (u.order && u.order.treat) { u.order = null; u.path = []; } }
  if (!p) {
    if (state.tick % 10 !== u.id % 10) return;
    const busy = new Set(state.units.filter(m => m.alive && m.medic && m !== u && m.treat != null).map(m => m.treat));
    let bd = MEDIC.range;
    for (const v of state.units) { if (!hurt(v) || busy.has(v.id)) continue; const d = Math.hypot(v.x - u.x, v.y - u.y); if (d < bd) { bd = d; p = v; } }
    if (!p) return;
    u.treat = p.id; state.log.push({ team: u.team, t: state.time, msg: `${u.name} goes to treat ${p.name === u.name ? 'himself' : p.name}` });
  }
  const there = p === u || (p.building === u.building && (p.building == null || p.floor === u.floor) && Math.hypot(p.x - u.x, p.y - u.y) <= MEDIC.reach + (p.building != null ? 2 : 0));
  if (there) {
    if (u.order && u.order.treat) { u.order = null; u.path = []; }
    if (p !== u) u.facing = Math.atan2(p.y - u.y, p.x - u.x);
    p.hp = Math.min(MEDIC.cap, p.hp + MEDIC.rate * dt); p.morale = Math.min(100, p.morale + 2 * dt);
    if (p.hp >= MEDIC.cap) { state.log.push({ team: u.team, t: state.time, msg: `${u.name} has patched up ${p === u ? 'himself' : p.name}` }); u.treat = null; }
    return;
  }
  if (!u.order || Math.hypot(u.order.x - p.x, u.order.y - p.y) > 2) {   // walk (again) to where he lies now
    const path = findPath(ctx.terrain, u.x, u.y, p.x, p.y, [u.building, p.building], { startLayer: u.layer || 0 });
    if (!path) { u.treat = null; return; }
    u.order = { kind: 'move', x: p.x, y: p.y, building: p.building, floor: p.building != null ? p.floor : 0, mode: 'hurry', treat: true }; u.path = path;
  }
}
// Scenarios (Yusuf, Jan 2): squads on opposite sides of a kill zone can suppress and hit each other. Rounds that miss
// fly on past the enemy: a man of the shooter's own side close to that line, with nothing solid in between, keeps his
// head down and may be hit. (A friend between the shooter and the target still stops him firing.) Numbers are my picks.
export const STRAY = { far: 200, near: 5, sup: 0.5, width: 1, hit: 0.14, burst: 0.22 };
function strayRounds(state, ctx, u, W, bx, by, alive) {
  const dx = bx - u.x, dy = by - u.y, L = Math.hypot(dx, dy); if (L < 3) return;
  for (const o of alive) {
    if (!o.alive || o === u || o.team !== u.team || o.mounted || o.kind) continue;
    const along = ((o.x - u.x) * dx + (o.y - u.y) * dy) / L - L; if (along < 1 || along > STRAY.far) continue;
    const side = Math.abs((o.x - u.x) * dy - (o.y - u.y) * dx) / L; if (side > STRAY.near) continue;
    if (!lineOfSight(ctx.terrain, bx, by, 1.2, o.x, o.y, 1.2).clear) continue;
    const open = 1 - coverAt(ctx.terrain, o.x, o.y);
    o.sup = Math.min(100, o.sup + W.sup * STRAY.sup * (0.6 + 0.4 * open)); o.ownFire = state.time;
    if (side > STRAY.width || !canKill(state, u, o) || rng(state) >= (W.burst > 3 ? STRAY.burst : STRAY.hit) * open * (isPinned(o) || o.prone || o.crouching ? 0.65 : 1)) continue;
    state.log.push({ team: u.team, t: state.time, msg: `${o.name} was hit by your own side's fire` }); shotCasualty(state, o, u); return;
  }
}
// Is this soldier inside an area the other side is pouring suppressive fire into?
export function suppressedZone(state, u) {
  return state.units.some(e => e.alive && e.team !== u.team && e.focus && e.focus.mode === 'suppress' && e.supActive && inZone(e.focus, u.x, u.y));
}
// Suppressive fire: no target in sight, so he fires into the focus area if he can see it, keeping a quarter of his
// ammunition in reserve. Anyone in the beaten zone keeps his head down; now and then a round finds someone.
const shifted = u => u.focus?.mode === 'suppress' && !!u.focus.shifted;
function suppressiveFire(state, ctx, u, W, alive, dt, memory=null) {
  const f = memory || u.focus; u.supActive = false;
  if (memory && (u.cooldown>0 || (!u.door && u.ammo<=W.rounds*0.25) || isPinned(u))) return;
  if (!memory && u.kind !== 'tank' && alive.some(o => o.team === u.team && o !== u && !o.mounted && !o.kind && Math.hypot(o.x - f.x, o.y - f.y) < f.r + 4)) { u.supActive = false; u.liftFor = state.time; return; }   // own men in (or at) the area: lift the fire
  if (!u.door && u.ammo <= W.rounds * 0.25) { if (!u.supStopped) { u.supStopped = true; state.log.push({ team: u.team, t: state.time, msg: `${u.name} is low on ammunition and stops suppressive fire` }); } return; }
  const d = Math.hypot(f.x - u.x, f.y - u.y); if (d > W.range * 1.1) return;
  let aim=null;
  if (memory) {
    // The automatic response is an area effect, never a hit on a hidden unit.
    // A corner may obscure the centre of a report. Try a few points
    // inside the estimate, never looking up the hidden shooter's location.
    if (alive.some(o=>o!==u && o.team===u.team && !o.mounted && Math.hypot(o.x-f.x,o.y-f.y)<f.r+2)) {
      u.blocked=state.time; u.cooldown=.35; return;
    }
    for (let i=0;i<5;i++) {
      const a=rng(state)*Math.PI*2, r=f.r*Math.sqrt(rng(state));
      const x=f.x+Math.cos(a)*r, y=f.y+Math.sin(a)*r;
      if (u.building!=null && depthTowards(ctx.terrain,u.x,u.y,u.building,x,y)>WINDOW) continue;
      if (!lineOfSight(ctx.terrain,u.x,u.y,eyeHeight(u),x,y,1.5,[u.building,buildingAt(ctx.terrain,x,y)].filter(b=>b!=null)).clear) continue;
      if (u.door && Math.cos(Math.atan2(y-u.y,x-u.x)-u.facing)<.3) continue;
      if (friendInLine(alive,u,x,y)) continue;
      aim=[x,y]; break;
    }
    if (!aim) { u.noAngle=state.time; u.cooldown=.35; return; }
    u.facing=Math.atan2(aim[1]-u.y,aim[0]-u.x);
  } else if (state.tick % 10 === u.id % 10) u.supSees = lineOfSight(ctx.terrain, u.x, u.y, eyeHeight(u), f.x, f.y, 1.5, [u.building, buildingAt(ctx.terrain, f.x, f.y)].filter(b => b != null)).clear;   // a house as the area: its walls are what they shoot at
  const blind = !memory && shifted(u);   // shifted fire only has to keep going, somewhere safe: trees in the way don't stop it
  if (!memory && !u.supSees && !blind) return;
  u.supActive = !memory;
  if (u.kind === 'tank') { u.turretGoal = Math.atan2(f.y - u.y, f.x - u.x); if (angDiff(u.turret, u.turretGoal) > 0.08) return; }   // the turret swings onto it first
  else if (!u.apc && !inFront(u, f.x, f.y) && !u.path.length) u.facing = Math.atan2(f.y - u.y, f.x - u.x);
  if (u.cooldown > 0) return;
  if (!aim) {
    const a=rng(state)*Math.PI*2, r=f.r*Math.sqrt(rng(state));
    aim=[f.x+Math.cos(a)*r,f.y+Math.sin(a)*r];
  }
  const [bx,by]=aim;
  if (!blind && !lineOfSight(ctx.terrain,u.x,u.y,eyeHeight(u),bx,by,1.5,
      [u.building,buildingAt(ctx.terrain,bx,by)].filter(b=>b!=null)).clear) { u.noAngle=state.time; return; }
  if (u.kind !== 'tank' && friendInLine(alive, u, bx, by)) { u.cooldown = 0.4; u.blocked = state.time; return; }   // a friend in the way
  u.cooldown = W.interval * (1.1 + rng(state) * 0.4); u.ammo = Math.max(0, u.ammo - spend(u,W.burst)); u.lastShot = state.time; markShot(state, u, W.burst > 3 ? 2 : 1);
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'shot', ax: u.x, ay: u.y, bx, by, hit: false, team: u.team, src: u.door ? u.vehicle : u.id, snd: W.snd, n: W.burst, ttl: 0.15 });
  u.lastImpact={x:bx,y:by}; if (state.scenario) strayRounds(state, ctx, u, W, bx, by, alive);
  if (memory) u.areaUntil=state.time+1.6;
  for (const o of alive) {
    if (!o.alive || o.team === u.team || smallArmsProof(o)) continue; const dd = Math.hypot(o.x - bx, o.y - by); if (dd > (u.door || u.apc ? 12 : 7)) continue;
    o.sup = Math.min(100, o.sup + W.sup * 0.9 * (o.building != null ? 0.5 : 1 - coverAt(ctx.terrain, o.x, o.y) * 0.4)); o.shotAt = state.time;
    // Nearby teammates can hear the report even if the shot missed them.
    if (state.ai?.team===o.team && !(o.contact?.until>state.time)) notifySquad(state,alive,o,u);
    else contact(state,o,u);
    if (memory || !canSee(ctx.terrain,u,o,state)) continue;
    if (dd < 1.2 && !o.ducked && (isVehicle(o) || canKill(state, u, o)) && rng(state) < (shelteredShot(state,o,u) ? 0.05 : 0.15)) {
      if(!isVehicle(o)) {shotCasualty(state,o,u);continue;}
      o.hp -= W.dmg * tough(state, o); o.morale -= 6;
      if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; lostVehicle(state, o); state.log.push({ team: o.team, t: state.time, msg: `${o.name} was killed` }); } }
  }
}

// Area fire (Dec 17, Yusuf): nobody in sight, not walking anywhere, and his side has reported enemy fire from an area
// he can see into: he puts a burst into it now and then, slower than aimed fire and keeping 40% of his rounds back.
// It never hits a hidden man, but keeps heads down there. Snipers and anti-tank gunners don't; a Watch focus (an
// ambush) holds it back.
export const AREA = { every: 1.4, keep: 0.3, hmgEvery: 1, hmgKeep: 0.15, look: 1.5, react: 1.5 };   // Dec 17: defenders were too quiet: faster, keep 30% back   // react: seconds before a new report is fired into
function areaFire(state, ctx, u, W, alive) {
  if (u.path.length || u.weapon === 'sniper' || u.at || u.hide || u.medic || u.work || u.order?.reacting || (u.focus?.mode === 'watch' && !u.focus.zone) || u.ammo <= W.rounds * (u.weapon === 'hmg' ? AREA.hmgKeep : AREA.keep)) { u.areaPick = null; return false; }
  const list = state.intel && state.intel[u.team]; if (!list || !list.length) { u.areaPick = null; return false; }
  if (state.tick % 20 === u.id % 20 || (u.areaPick != null && !list.some(a => a.id === u.areaPick))) {
    u.areaPick = null; let bd = W.range * 1.05;
    for (const a of list) {
      if (state.time - a.t >= INTEL.keep || state.time - (a.t0 ?? a.t) < AREA.react) continue;
      const d = Math.hypot(a.x - u.x, a.y - u.y); if (d >= bd || d < 12) continue;
      if (alive.some(o => o.team === u.team && !o.mounted && Math.hypot(o.x - a.x, o.y - a.y) < a.r + 6)) continue;
      if (u.building != null && depthTowards(ctx.terrain, u.x, u.y, u.building, a.x, a.y) > WINDOW) continue;
      if (!lineOfSight(ctx.terrain, u.x, u.y, eyeHeight(u), a.x, a.y, AREA.look, [u.building, buildingAt(ctx.terrain, a.x, a.y)].filter(b => b != null)).clear) continue;
      bd = d; u.areaPick = a.id;
    }
  }
  const a = u.areaPick != null && list.find(e => e.id === u.areaPick); if (!a) return false;
  if (u.cooldown > 0) return true;
  if (isPinned(u) && rng(state) < 0.6) { u.cooldown = 1; return true; }
  const before = u.lastShot;
  suppressiveFire(state, ctx, u, W, alive, 0, a);
  if (u.lastShot !== before) u.cooldown *= u.weapon === 'hmg' ? AREA.hmgEvery : AREA.every;   // Dec 17 (Yusuf): heavy machine guns on both sides are there to lay down suppressive fire
  return true;
}

// --- Smoke grenades (like the US M18): thrown by hand, up to about 35 m. It starts to pour out 1.5 s after it lands,
// the cloud is fully grown after about 10 s, the grenade burns for about 60 s (the M18 burns 50-90 s), then the
// cloud thins and is gone about 20 s later. It drifts slowly downwind. Thick smoke blocks sight both ways.
export const SMOKE = { range: 35, maxArea: 20, fuse: 1.5, grow: 10, burn: 60, fade: 20, radius: 9, drift: 0.12, block: 4 };
// Artillery smoke (Dec 17, Yusuf): it bursts into a small cloud so thick nothing can be seen through it, then slowly
// spreads and thins (the same smoke over a bigger area), so one old shell's cloud only dims the view; several shells
// together stay a fog for minutes. r0 = start radius per unit of the weapon's smoke size, spread = how many times
// wider it gets (about 63% of the way after `slow` s), d0 = start thickness (metres of smoke per metre).
export const SHELL_SMOKE = { r0: 6, spread: 4.5, slow: 60, d0: 0.7, pop: 1.5, burn: 180, fade: 45 };
// A short, thin dust plume shares the visibility calculation with ordinary smoke.
// Some animations are queued in advance. Start the cloud when the flash actually appears.
export const DUST = { grow:0.6, fade:7.4, peak:0.48 };
function blastEffect(state, effect) {
  state.effects.push(effect);
  if (effect.water) return;
  const size=effect.scale || (effect.big ? 2 : 1);
  (state.smoke ||= []).push({id:effect.id, dust:true, x:effect.bx,y:effect.by,
    t0:state.time+Math.max(0,effect.ttl-effect.show), wind:state.wind || 0,
    radius:3.5+1.5*size, team:effect.team});
}
export function smokeDensity(c,t) {
  const a=t-c.t0;
  if (a<0) return 0;
  if (c.shell) { const S=SHELL_SMOKE; return Math.max(0,Math.min(1,a/S.pop,1-(a-S.burn)/S.fade)); }   // (a shell cloud's own thinning is in smokeCloud)
  if (c.haze) return .32*Math.max(0,Math.min(a/3,(32-a)/22));
  if (c.dust) return DUST.peak*Math.max(0,Math.min(a/DUST.grow,1-(a-DUST.grow)/DUST.fade));
  if (a<SMOKE.grow) return a/SMOKE.grow;
  const burn=c.burn || SMOKE.burn;
  if (a<burn) return 1;
  return Math.max(0,1-(a-burn)/SMOKE.fade);
}
export const SMOKE_SHELL = { size: 1.7 };   // a 105 mm smoke shell's cloud is this much bigger than a hand grenade's
export function smokeCloud(c, t) {   // centre and radius of the cloud now
  const a = Math.max(0,t-c.t0);
  if (c.dust) {
    const drift=a*0.42, r=c.radius*(c.haze ? 0.5+Math.min(1,a/12) : 0.5+0.5*Math.min(1,a/DUST.grow)+a*0.04);
    return {id:c.id,dust:true,age:a,x:c.x+Math.cos(c.wind)*drift,y:c.y+Math.sin(c.wind)*drift,r,d:smokeDensity(c,t)};
  }
  if (c.shell) { const S = SHELL_SMOKE, r0 = S.r0 * (c.size || 1), r = r0 * (1 + (S.spread - 1) * (1 - Math.exp(-a / S.slow))), fade = smokeDensity(c, t);
    return { x: c.x + Math.cos(c.wind) * SMOKE.drift * a, y: c.y + Math.sin(c.wind) * SMOKE.drift * a, r, d: fade * S.d0 * (r0 / r) ** 2, shell: true, fade }; }
  const r = SMOKE.radius * (c.size || 1) * (0.3 + 0.7 * Math.min(1, a / SMOKE.grow)) + Math.max(0, a - (c.burn || SMOKE.burn)) * 0.1;
  return { x: c.x + Math.cos(c.wind) * SMOKE.drift * a, y: c.y + Math.sin(c.wind) * SMOKE.drift * a, r, d: smokeDensity(c, t) };
}
// Metres of smoke (weighted by how thick it is) on the straight line from a to b.
export function smokeOn(smoke, t, ax, ay, bx, by) {
  let tot = 0; const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
  if (L < 1e-6) return 0;
  for (const c of smoke) { const k = smokeCloud(c, t); if (k.d <= 0) continue;
    const fx = ax - k.x, fy = ay - k.y, B = fx * dx + fy * dy, C = fx * fx + fy * fy - k.r * k.r, disc = B * B - L2 * C; if (disc <= 0) continue;
    const q = Math.sqrt(disc), t1 = Math.max(0, (-B - q) / L2), t2 = Math.min(1, (-B + q) / L2); if (t2 > t1) tot += (t2 - t1) * L * k.d; }
  return tot;
}
export const smokeBlocks = (state, ax, ay, bx, by) => !!(state.smoke && state.smoke.length) && smokeOn(state.smoke, state.time, ax, ay, bx, by) >= SMOKE.block;
// Can he lob a grenade from where he is to (x, y)? A hand throw goes up in an arc (its top about a quarter of the
// distance above the start, like a 45 degree throw, and at least 4 m: a short throw is lobbed), so it clears a wall or a shed but not a building taller than
// the arc where it passes over it. A man upstairs throws from his window, so he clears more.
export function throwClear(terrain, u, x, y) {
  const d = Math.hypot(x - u.x, y - u.y); if (d < 2) return true;
  const g0 = terrain.groundAt(u.x, u.y), g1 = terrain.groundAt(x, y), h0 = g0 + eyeHeight(u), apex = Math.max(4, d / 4), n = Math.ceil(d / (CELL / 2)), own = u.building, tb = buildingAt(terrain, x, y);
  for (let k = 1; k < n; k++) { const t = k / n, i = terrain.at(u.x + (x - u.x) * t, u.y + (y - u.y) * t); if (i < 0 || terrain.type[i] !== T.BUILDING) continue;
    const b = terrain.building[i]; if (b === own || b === tb) continue;   // out of his own window / into the building he is aiming at
    const arc = h0 * (1 - t) + g1 * t + 4 * apex * t * (1 - t), top = terrain.groundAt(u.x + (x - u.x) * t, u.y + (y - u.y) * t) + terrain.height[i];
    if (top > arc) return false; }
  return true;
}
function throwSmoke(state, u, x, y) {
  const d = Math.hypot(x - u.x, y - u.y), miss = d * 0.06 * rng(state), ma = rng(state) * Math.PI * 2, lx = x + Math.cos(ma) * miss, ly = y + Math.sin(ma) * miss, flight = 0.5 + d / 18;
  u.smoke--; u.cooldown = Math.max(u.cooldown, 1.5); if (!u.order) u.facing = Math.atan2(y - u.y, x - u.x);
  if (!state.smoke) state.smoke = [];
  state.smoke.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, x: lx, y: ly, t0: state.time + flight + SMOKE.fuse, wind: state.wind || 0, team: u.team });
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'toss', ax: u.x, ay: u.y, bx: lx, by: ly, team: u.team, ttl: flight });
  state.log.push({ team: u.team, t: state.time, msg: `${u.name} throws smoke (${u.smoke} left)` });
}

// Can his grenade launcher reach (x, y): in range and the arc clears the buildings in between.
export const glReach = (terrain, u, x, y) => { const d = Math.hypot(x - u.x, y - u.y); return d <= GL.range && d >= 8 && !u.mounted && throwClear(terrain, u, x, y); };
const glMiss = (state, d) => (GL.err[0] + GL.err[1] * d) * Math.sqrt(rng(state));
export function launchSmoke(state, u, x, y) {
  const d = Math.hypot(x - u.x, y - u.y), miss = glMiss(state, d), ma = rng(state) * Math.PI * 2, lx = x + Math.cos(ma) * miss, ly = y + Math.sin(ma) * miss, flight = 0.4 + d / GL.speed;
  u.glSmoke--; u.cooldown = Math.max(u.cooldown, 2); u.lastShot = state.time; if (!u.order) u.facing = Math.atan2(y - u.y, x - u.x);
  (state.smoke ||= []).push({ id: state.nextEffect = (state.nextEffect || 0) + 1, x: lx, y: ly, t0: state.time + flight + SMOKE.fuse, wind: state.wind || 0, team: u.team });
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'toss', ax: u.x, ay: u.y, bx: lx, by: ly, team: u.team, snd: 'launcher', ttl: flight });
  state.log.push({ team: u.team, t: state.time, msg: `${u.name} fires a smoke grenade from his ${GL.name} (${Math.round(d)} m, ${u.glSmoke} left)` });
}
// His one HE grenade, at an enemy he can see: in through the window if the enemy is in a building.
function fireGL(state, ctx, u, tgt, d, alive) {
  u.glHe--; u.glCd = GL.every; u.cooldown = Math.max(u.cooldown, 2); u.lastShot = state.time; markShot(state, u, 2); u.facing = Math.atan2(tgt.y - u.y, tgt.x - u.x);
  const miss = glMiss(state, d) * (1 + u.sup / 100), a = rng(state) * Math.PI * 2, bx = tgt.x + Math.cos(a) * miss, by = tgt.y + Math.sin(a) * miss, flight = 0.4 + d / GL.speed;
  const hit = tgt.building != null && buildingAt(ctx.terrain, bx, by) === tgt.building;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'launch', ax: u.x, ay: u.y, bx, by, team: u.team, snd: 'launcher', ttl: Math.min(1.5, flight) });
  blastEffect(state, { id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', ax: bx, ay: by, bx, by, team: u.team, snd: 'blast', ttl: 0.7 + flight, show: 0.7 });
  state.log.push({ team: u.team, t: state.time, msg: `${u.name} fires his ${GL.name} grenade at ${tgt.building != null ? 'a window' : 'the enemy'} (${Math.round(d)} m)` });
  atBurst(state, ctx, u, GL, tgt, hit, bx, by, alive, GL.short);
}

// The endpoint building is transparent to the main ray through a window.
// A steep ray can hit the ceiling or floor first, particularly under aircraft.
function throughWindow(t,u,other) {
  if (depthTowards(t,u.x,u.y,u.building,other.x,other.y)>WINDOW) return false;
  const height=eyeHeight(u), floor=(u.floor||0)*STOREY_HEIGHT;
  const rise=t.groundAt(other.x,other.y)+eyeHeight(other)-t.groundAt(u.x,u.y)-height;
  if (!rise) return true;
  const fraction=(floor+(rise>0 ? STOREY_HEIGHT : 0)-height)/rise;
  if (fraction>=1 || fraction<0) return true;
  const x=u.x+(other.x-u.x)*fraction, y=u.y+(other.y-u.y)*fraction;
  for (let node=t.sight.get(t.at(x,y));node;node=node.next) {
    if (node.shape.id===u.building && pointInPoly(x,y,node.shape.poly)) return false;
  }
  return true;
}

export function canSee(terrain, a, b, state) {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  let outside = true;   // does the line between them go through the open air (false: only through a hole in a shared wall)
  if (a.building != null && b.building != null && a.building !== b.building) {
    // The ray must go outdoors or pass through an opening on this storey.
    outside = false;
    for (let i = 1; i < d; i++) {
      const bi = buildingAt(terrain, a.x + (b.x - a.x) * i / d, a.y + (b.y - a.y) * i / d);
      if (bi !== a.building && bi !== b.building) { outside = true; break; }
    }
    if (!outside && !(state && a.floor === b.floor && opening(state, a.building, b.building, a.floor))) return false;
  }
  if (b.ducked && !isVehicle(b) && a.team !== b.team) return false;   // a fixed post down behind the wall (reloading or hiding)
  if (a.building!=null && a.building===b.building && (a.floor||0)!==(b.floor||0)) return false;
  // Windows (Dec 17): from outside a building you see only the men near the wall that faces you, and they only see out that way.
  if (outside && b.building != null && a.building !== b.building && !isVehicle(b) && !throughWindow(terrain,b,a)) return false;
  if (outside && a.building != null && a.building !== b.building && !isVehicle(a) && !throughWindow(terrain,a,b)) return false;
  if (state && state.smoke && state.smoke.length) {   // thick smoke in the way
    const m = smokeOn(state.smoke, state.time, a.x, a.y, b.x, b.y);
    if (m >= SMOKE.block) {
      // Dec 17 (Yusuf): you still see a muzzle flash in the smoke, if you are looking from clear air (the half of the
      // line nearer you is thin) and the smoke isn't a solid wall. From inside the smoke you see nothing out.
      const flash = !isVehicle(b) && state.time - (b.lastShot ?? -1e9) < FLASH_SEEN && m < SMOKE.block * 4 &&
        smokeOn(state.smoke, state.time, a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2) < SMOKE.block * 0.5;
      if (!flash) return false;
    }
  }
  const ignore = [];
  if (a.building != null) ignore.push(a.building);
  if (b.building != null) ignore.push(b.building);
  return lineOfSight(terrain, a.x, a.y, eyeHeight(a), b.x, b.y, eyeHeight(b), ignore).clear;
}

export const FLASH_SEEN = 1.5;   // seconds a muzzle flash in smoke can be picked out
// How much smoke lies between two points, as a share of a full screen (0 clear .. 1 blocked). Thin smoke shortens
// how far a man can pick someone out and spoils aim (Dec 17).
export const smokeShare = (state, ax, ay, bx, by) => !(state.smoke && state.smoke.length) ? 0 : Math.min(1, smokeOn(state.smoke, state.time, ax, ay, bx, by) / SMOKE.block);
// Shared by the local view and the host when sending the remote view.
export function visibleEnemies(state, terrain, team) {
  const mine=state.units.filter(u=>u.alive && !u.mounted && u.team===team && !u.broken && !u.shelter?.at);
  const result=new Set();
  for (const e of state.units) {
    if (e.mounted || e.team===team) continue;
    if (mine.some(m=>{
      const d=Math.hypot(m.x-e.x,m.y-e.y);
      if (d>viewRange(m)+RANGE_PER_FLOOR*(m.floor||0) || (d>CLOSE && !inFront(m,e.x,e.y))) return false;
      if (!isVehicle(e) && e.alive && d>CLOSE && !(m.sight?.[e.id]<=state.time)) return false;
      return canSee(terrain,m,e,state);
    })) result.add(e.id);
  }
  return result;
}

export { CELL };

// --- Artillery ---
export const gunSpot = u => u.deploy !== 'towing' ? [u.x, u.y] :
  [u.x - Math.cos(u.facing) * GUN.len, u.y - Math.sin(u.facing) * GUN.len];
export const crewOf = (state, v) => state.units.filter(c => c.vehicle === v.id && !c.driver);
// How hard the crew can work the gun: 1 with enough men (artOf(v).need) at the gun and not pinned down, 0 with nobody.
export const crewWork = (state, v) => Math.min(1, crewOf(state, v).filter(c => c.alive && !c.broken && !c.shelter && !c.mounted && c.atGun && c.sup < 65).length / artOf(v).need);
function crewSlots(v) {   // where the men stand round the gun (four behind the shield, by the trail; the rest further back with the ammunition)
  const [gx, gy] = gunSpot(v), f = v.facing, c = Math.cos(f), s = Math.sin(f);
  return [[-1.2, 1.8], [-1.2, -1.8], [-3.6, 1.6], [-3.6, -1.6], [-6, 2.6], [-6, -2.6], [-7.6, 1.2], [-7.6, -1.2]].map(([a, b]) => [gx + c * a - s * b, gy + s * a + c * b]);
}
function crewGoTo(state, ctx, c, x, y) {
  if (c.shelter) return;
  if (Math.hypot(c.x - x, c.y - y) < 1) { c.order = null; c.path = []; return; }
  const path = findPath(ctx.terrain, c.x, c.y, x, y, [c.building, null], { startLayer: c.layer || 0 }); if (!path) return;
  c.order = { kind: 'move', x, y, building: null, floor: 0, mode: 'hurry' }; c.path = path;
}
// A mortar carried by its section: it goes where the gunner goes; when the section has stopped, they set it up
// (ART.emplace seconds of work) next to him, and it fires from there until they are told to move again.
function mortarStep(state, ctx, u, dt) {
  u.sup = 0; u.morale = 100; u.broken = false; const A = artOf(u);
  const crew = crewOf(state, u), able = crew.filter(c => c.alive && !c.broken);
  const moving = able.some(c => c.shelter || c.order && c.order.group != null && (c.path.length || c.order.follow != null));
  if (u.ride != null) {   // reserved in (or riding in) a truck or a Chinook
    const v = state.units.find(w => w.id === u.ride), aboard = crew.filter(c => c.alive && c.ride === u.ride && c.mounted), going = crew.some(c => c.alive && (c.board === u.ride || c.pickup === u.ride));
    if (v && v.alive && aboard.length) { u.mounted = true; u.x = v.x; u.y = v.y; u.layer = v.layer || 0; u.facing = v.facing || 0; u.deploy = 'carried'; u.deployT = 0; if (u.mission) { u.mission = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: loaded, fire mission cancelled` }); } return; }
    if (!(v && v.alive && going)) releaseTube(state, u);   // everyone out (or the ride is gone): the gunner has it again
    else { u.mounted = false; u.deploy = 'carried'; u.deployT = 0; u.mission = null;   // on the way to the vehicle: carried, not set up
      const g = able.find(c => c.role === 'Gunner') || able[0]; if (g) { u.x = g.x; u.y = g.y; u.layer = g.layer || 0; u.facing = g.facing || 0; } return; }
  }
  if (u.deploy === 'carried') {
    const g = able.find(c => c.role === 'Gunner') || able.find(c => c.role === 'Assistant Gunner') || able[0];
    if (!g) return;   // nobody left to carry it: it stays where it fell
    u.x = g.x; u.y = g.y; u.layer = g.layer || 0; u.facing = g.facing || 0;
    if (moving || g.path.length || g.stairsLeft > 0) return;
    const [x, y] = g.building != null ? nearestOpen(ctx.terrain, g.x, g.y) : [g.x, g.y];   // never fired from indoors
    u.x = x; u.y = y; u.deploy = 'emplacing'; u.deployT = 0; u.turret = u.facing;
    for (const c of crew) c.slot = c.alive ? [c.x, c.y] : null;
  }
  for (const c of crew) c.atGun = c.alive && !c.fetch && !c.path.length && c.building == null && Math.hypot(c.x - u.x, c.y - u.y) < 14;
  if (moving) { u.deploy = 'carried'; u.deployT = 0; if (u.mission) { u.mission = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: moving, fire mission cancelled` }); } return; }
  for (const c of crew) if (c.alive && !c.fetch && !c.path.length) c.slot = [c.x, c.y];   // wherever they settle is their place
  if (u.deploy === 'emplacing') { u.deployT += dt * crewWork(state, u); if (u.deployT >= A.emplace) { u.deploy = 'ready'; u.deployT = 0; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: mortar ready` + (u.mission ? ', firing' : '') }); } }
  crewSupply(state, ctx, u, crew, dt);
}
// Reserve one reachable idle logistics truck. Never redirect a supply run or passengers.
function requestTow(state, ctx, gun) {
  const distance = t => Math.hypot(t.x - gun.x, t.y - gun.y);
  if (crewOf(state, gun).some(c => c.alive && c.joining)) return false;
  const riders = crewOf(state, gun).filter(c => c.alive && !c.broken).length;
  if (!riders) { state.log.push({ team: gun.team, t: state.time, msg: gun.name + ' needs a replacement crew' }); return false; }
  const trucks = state.units.filter(t => t.id === gun.transport && t.fixedGun === gun.id && t.kind === 'truck' && seatCap(t) >= riders && t.team === gun.team && t.alive &&
    !t.towGun && !t.order && !t.run && !t.trip && !seatsTaken(state, t)).sort((a, b) => distance(a) - distance(b));
  for (const truck of trucks) {
    if (!driveTo(state, ctx, truck, gun.x, gun.y)) continue;
    gun.towTruck = truck.id;
    truck.towGun = gun.id;
    state.log.push({ team: gun.team, t: state.time, msg: `${truck.name}: collecting ${gun.name} and crew` });
    return true;
  }
  state.log.push({ team: gun.team, t: state.time, msg: `${gun.name}: assigned transport unavailable` });
  return false;
}

function releaseTow(gun, truck) {
  truck.towGun = null;
  truck.order = null;
  truck.path = [];
  truck.speed = 0;
  gun.towTruck = null;
}

function gunMove(state, ctx, u, dt) {
  if (u.lift) return;
  if (u.carried) { mortarStep(state, ctx, u, dt); return; }
  u.sup = 0; u.morale = 100; u.broken = false;   // the vehicle itself: its men are separate soldiers
  const A = artOf(u);
  const crew = crewOf(state, u), able = crew.filter(c => c.alive && !c.broken);
  for (const c of crew) if (c.alive && !c.mounted) { const sl = c.slot; c.atGun = !!sl && u.deploy !== 'towing' && Math.hypot(c.x - sl[0], c.y - sl[1]) < 3 && !c.path.length; } else c.atGun = false;
  const work = crewWork(state, u);
  const truck = u.towTruck && state.units.find(t => t.id === u.towTruck);
  if (truck && crew.some(c => c.alive && c.shelter)) return;
  if (truck && u.order && u.path.length && u.deploy !== 'towing') {
    if (truck.order) return; // wait for pickup
    if (Math.hypot(truck.x - u.x, truck.y - u.y) > TRUCK.boardR) {
      u.order = null; u.path = [];
      state.log.push({ team: u.team, t: state.time, msg: `${u.name}: pickup cancelled` });
    }
  }
  const wantsMove = !!(u.order && u.path.length);
  if (wantsMove) {
    if (u.deploy === 'unpacking') {
      if (u.cargo && rearSeats(truck) < Math.max(0, able.length - TRUCK.front) + TRUCK.crateSeats) {
        placeCrate(state, u, { ammo: 'he', cal: u.wpn, n: u.cargo }, ctx.terrain);
        u.cargo = 0;
      }
      u.deploy = 'towing';
    }
    if (u.deploy === 'ready' || u.deploy === 'emplacing') { u.deployT = u.deploy === 'ready' ? A.limber : Math.min(A.limber, u.deployT); u.deploy = 'limbering'; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: hitching up the gun` }); }
    if (u.deploy === 'limbering') {
      u.speed = 0;
      if (u.deployT > 0) { u.deployT -= dt * Math.max(work, 0.25); return; }   // with no crew left the driver hitches it up alone, slowly
      // hitched: everyone who can climbs back in (men who are fleeing are left behind)
      for (const c of able) if (!c.mounted) { c.fetch = null; if (Math.hypot(c.x - u.x, c.y - u.y) < 3.5) { c.mounted = true; c.order = null; c.path = []; c.atGun = false; } else if (!c.path.length) crewGoTo(state, ctx, c, u.x, u.y); }
      if (able.every(c => c.mounted) || u.deployT < -45) { u.deploy = 'towing'; u.deployT = 0;
        const [gx, gy] = gunSpot(u), own = (state.crates || []).filter(k => !k.reserved && k.src === u.id && k.n > 0 && Math.hypot(k.x - gx, k.y - gy) < 25);   // its own crates go back on the truck
        if (own.length && rearSeats(truck) >= Math.max(0, able.length - TRUCK.front) + TRUCK.crateSeats) { u.cargo = (u.cargo || 0) + own.reduce((a, k) => a + k.n, 0); state.crates = state.crates.filter(k => !own.includes(k)); } }
      else u.deployT -= dt;
      return;
    }
  }
  if (u.order) {
    tankMove(state, ctx, u, dt);
    return;
  }
  u.speed = 0;
  if (truck) releaseTow(u, truck);
  if (u.deploy === 'towing' && !u.layer) {
    const spot = nearestVehicleSpot(ctx.terrain, ...gunSpot(u), GUN.len);
    if (spot) [u.x, u.y] = spot;
  }
  if (u.deploy === 'unpacking' || u.deploy === 'towing' || u.deploy === 'limbering') {   // stopped: the crew get out and go to their places at the gun
    if (!fitsDrop(state,u.team,crew.filter(c=>c.alive && c.mounted).map(()=>u))) return;
    u.deploy = 'emplacing'; u.deployT = 0; u.turret = u.facing; const slots = crewSlots(u);
    if (u.cargo > 0) {   // the truck's crates of shells go down beside the gun, where the crew can reach them
      const [gx, gy] = gunSpot(u), sx = -Math.sin(u.facing), sy = Math.cos(u.facing); if (!state.crates) state.crates = [];
      state.crates.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, team: u.team, x: Math.round((gx + sx * 6) * 10) / 10, y: Math.round((gy + sy * 6) * 10) / 10, ammo: 'he', cal: u.wpn || 'l118', n: u.cargo, a: Math.round(u.facing * 100) / 100, src: u.id });
      u.cargo = 0; }
    crew.forEach((c, k) => { c.slot = slots[k % slots.length]; if (!c.alive || c.broken) return; if (c.mounted) { c.mounted = false; c.x = u.x; c.y = u.y; c.layer = u.layer || 0; c.facing = u.facing + Math.PI; } crewGoTo(state, ctx, c, ...c.slot); });
  }
  if (u.deploy === 'emplacing') { u.deployT += dt * work; if (u.deployT >= A.emplace) { u.deploy = 'ready'; u.deployT = 0; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: gun ready` + (u.mission ? ', firing' : '') }); } }
  // men who wandered off (fled and rallied) go back to their places
  crewSupply(state, ctx, u, crew, dt);
  if (state.tick % 20 === u.id % 20) for (const c of able) if (!c.mounted && !c.pickup && !c.fetch && !c.path.length && c.slot && Math.hypot(c.x - c.slot[0], c.y - c.slot[1]) > 3) crewGoTo(state, ctx, c, ...c.slot);
}
// Cosmetic events are part of the snapshot so both clients see the same sequence.
function crewCue(state, gun, cue) {
  const m = gun.mission;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'crew', cue,
    gun: gun.id, team: gun.team, ax: gun.x, ay: gun.y, bx: m.x, by: m.y, ttl: 1.25 });
}
function gunFire(state, ctx, u, dt) {
  const m = u.mission; if (!m) return; const A = artOf(u);
  if (state.tick % 10 === u.id % 10 || m.spotter === undefined) { const sp = spotterFor(state, ctx.terrain, u.team, m.x, m.y); m.spotter = sp ? sp.name : null; }
  if (u.deploy !== 'ready' || u.towTruck) return;
  const smokeM = m.ammo === 'smoke', have = smokeM ? u.smokeShells || 0 : u.shells;
  if (have <= 0) { if (!m.waiting) { m.waiting = true; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: waiting for ${smokeM ? 'smoke' : 'HE'} shells` }); } return; }
  m.waiting = false;
  const work = crewWork(state, u);
  if (!work) { if (!m.noCrew) { m.noCrew = true; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: no crew at the gun` }); } return; }
  m.noCrew = false;
  const [gx, gy] = gunSpot(u), goal = Math.atan2(m.y - gy, m.x - gx); if (u.turret == null) u.turret = u.facing;
  const dA = wrapA(goal - u.turret);
  if (Math.abs(dA) > 0.01) { u.turret = wrapA(u.turret + Math.sign(dA) * Math.min(Math.abs(dA), A.traverse * work * dt)); m.laid = false; return; }   // swinging the trail round
  if (!m.laid) { m.laid = true; m.cd = Math.max(m.cd || 0, A.lay); }
  // Preserve the setup delay. Once firing, the L118 uses a bounded game timer.
  const field = u.wpn === 'l118';
  m.cd -= dt * (field && m.left < m.rounds ? 1 : work);
  if (u.wpn === 'l118') {
    // Keep the cooldown across cancelled and replacement missions.
    if (u.nextRound != null) m.cd = Math.max(m.cd, u.nextRound - state.time);
    if (m.cd <= 2 && !m.loaded) { m.loaded = true; crewCue(state, u, 'load'); }
    if (m.cd <= 0.9 && !m.called) { m.called = true; crewCue(state, u, 'fire'); }
  }
  if (m.cd > 1e-8) return;
  const price = smokeM ? SHELL_PRICE.smoke : SHELL_PRICE.he;
  if (fundsLeft(state, u.team) < price) {
    u.mission = null;
    state.log.push({ team: u.team, t: state.time, msg: u.name + ' stopped. Insufficient funds for another shell.' });
    return;
  }
  const purse = musterOf(state, u.team);
  if (purse) purse.money -= price / 1e6;
  state.shellSpend[u.team] += price;
  const observer = spotterFor(state, ctx.terrain, u.team, m.x, m.y);
  m.spotter = observer ? observer.name : null;
  const { spread, across, corrected } = missionArea(u, m);
  const a = rng(state) * 2 * Math.PI, radius = Math.sqrt(rng(state));
  const along = spread * radius * Math.cos(a), side = across * radius * Math.sin(a);
  const d = Math.hypot(m.x - gx, m.y - gy), flight = A.flight[0] + d / A.flight[1];
  let bx, by;
  if (u.wpn === 'l118') {
    bx = m.x + along * Math.cos(goal) - side * Math.sin(goal);
    by = m.y + along * Math.sin(goal) + side * Math.cos(goal);
  } else {
    // Mortars retain their circular pattern and extra scatter.
    const scatter = 3 + d * 0.003;
    bx = m.x + along + (rng(state) + rng(state) - 1) * scatter;
    by = m.y + side + (rng(state) + rng(state) - 1) * scatter;
  }
  const mx = gx + Math.cos(u.turret) * (u.carried ? 0.6 : GUN.gunLen * 0.6), my = gy + Math.sin(u.turret) * (u.carried ? 0.6 : GUN.gunLen * 0.6);
  if (smokeM) u.smokeShells--; else u.shells--; m.left--;
  if (field) {
    const ticks = Math.round((GUN.slowest - A.every) / TICK);
    m.cd = A.every + Math.round(ticks * (1 - work * rng(state))) * TICK;
    u.nextRound = state.time + m.cd;
  } else m.cd = A.every * (0.9 + rng(state) * 0.2);
  m.loaded = m.called = false;
  u.lastShot = state.time;
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'artillery', mortar: !!u.carried, scale: u.carried ? 0.5 : 1, ax: mx, ay: my, bx: mx, by: my, dir: u.turret, team: u.team, snd: u.carried ? 'launcher' : 'cannon', ttl: 0.6 });
  if (!state.incoming) state.incoming = [];
  state.incoming.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, x: bx, y: by, t: state.time + flight, team: u.team, by: u.name, observed: corrected, ammo: m.ammo || 'he', wpn: u.wpn || 'l118' });
  if (u.wpn === 'l118' && m.left === m.rounds - 1) m.firstShot = state.nextEffect;
  if (m.left <= 0) { u.mission = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: rounds complete (HE ${u.shells}, smoke ${u.smokeShells || 0} ready)` }); }
}
// --- Supply trucks ---
export const freeDrop = ammo => isEngLoad(ammo) || ammo === 'cram' || ammo === 'infantry';
export const supplyName = ammo => ammo === 'infantry' ? 'infantry supplies' : ammo === 'cram' ? 'C-RAM ammunition' : ENG[ammo].name;
export const loadName = l => freeDrop(l?.ammo) ? supplyName(l.ammo) : `${ART[(l && l.cal) || 'l118'].cal} ${l && l.ammo === 'smoke' ? 'smoke' : 'HE'}`;
// Cargo descriptions are shared by the mission preview and the map.
export const loadText = l => !l ? 'nothing' : l.ammo === 'infantry' ? 'Infantry · bullets, frags, smoke' : l.ammo === 'cram' ? l.n + ' C-RAM charges' : l.ammo === 'traps' ? l.n+' tank trap'+(l.n===1?'':'s') : l.ammo === 'supplies' ? l.n+' supplies' : l.ammo === 'mines' ? `${l.n} anti-tank mine${l.n === 1 ? '' : 's'}` : `${l.n} ${loadName(l)} rounds`;
export function supplyBase(state, team, from, zone) {
  const sites = supplySites(state,team);
  if (zone != null) return sites.find(p=>p.zone===zone);
  if (sites.length) return closest(sites,from);
  return state.sides?.[team]?.warehouse || state.sides?.[team]?.base;
}
// Pay only for fresh stock at the warehouse. A crate already on the map
// or on a vehicle has been issued, even when it later changes hands.
export function issueStock(s,team,loads) {
  const pounds=loads.filter(l=>l?.ammo==='supplies').length*500;
  if(!pounds) return true;
  if (fundsLeft(s,team)<pounds) {
    s.log.push({team,t:s.time,msg:'Need £'+pounds+' to load the requested Supplies'});
    return false;
  }
  const purse=musterOf(s,team);
  if(purse) { purse.money-=pounds/1e6; purse.spent+=pounds/1e6; }
  else s.shellSpend[team]+=pounds;
  return true;
}
export function makeLoad(ammo, cal) {
  if (ammo === 'infantry') return { ammo, n: 512 };
  if (ammo === 'cram') return { ammo, cal: 'cram', n: ART.cram.pallet };
  if (isEngLoad(ammo)) return { ammo, n: ENG[ammo].crate };
  if ((ammo === 'he' || ammo === 'smoke') && cal !== 'cram' && Object.prototype.hasOwnProperty.call(ART, cal)) return { ammo, n: ART[cal].pallet / (ammo==='smoke' ? 2 : 1), cal };
  return null;
}
export function driveVia(state, ctx, v, x, y, via) { const g = state.squads.find(q => q.id === v.squad); return !!g && orderTank(state, ctx, String(v.squad), g, v, x, y, undefined, via) && (v.path.length > 0 || Math.hypot(v.x - x, v.y - y) < 8); }
export function driveTo(state, ctx, v, x, y) { const g = state.squads.find(q => q.id === v.squad); return !!g && orderTank(state, ctx, String(v.squad), g, v, x, y, undefined, []) && (v.path.length > 0 || Math.hypot(v.x - x, v.y - y) < 8 || (v.heli && landedFor(v, x, y))); }
// A helicopter lands on the clear ground nearest the point it was sent to: it has arrived once it is down there.
const landedFor = (v, x, y) => !!v.asked && !v.order && !aloft(v) && Math.hypot(v.asked[0] - x, v.asked[1] - y) < 1;
// (or parked at the nearest free spot because another vehicle was standing there)
const arrived = (v, x, y, r) => Math.hypot(v.x - x, v.y - y) <= r || (v.heli && landedFor(v, x, y)) ||
  (!v.order && !!v.movedFor && Math.hypot(v.movedFor[0] - x, v.movedFor[1] - y) < 1 && Math.hypot(v.movedFor[2] - v.x, v.movedFor[3] - v.y) < 3);
function placeCrate(state, v, load, terrain = null, zone = null) {
  const f=v.facing||0, back=v.heli ? HELI.ramp+4 : TRUCK.len/2+1.5;
  const origin={x:v.x-Math.cos(f)*back,y:v.y-Math.sin(f)*back};
  const spots=[origin];
  if (zone?.drop && !inObjective(zone,origin.x,origin.y)) spots.push(zone.drop);
  const free=(x,y)=> (!terrain || passable(terrain,x,y)) && (!zone || inObjective(zone,x,y)) &&
    !state.units.some(u=>u.alive && !u.mounted && isVehicle(u) && Math.hypot(x-u.x,y-u.y)<(u.heli ? HELI.ramp+3 : 4.9));
  let best=null, gap=-1;
  // Prefer wide gaps near the ramp. Confined yards use the clearest
  // walkable position instead of stacking the overflow at the marker.
  search: for (const p of spots) for (let r=0;r<=28;r+=2) {
    const samples=r ? r*3 : 1;
    for (let i=0;i<samples;i++) {
      const a=f+Math.PI/2+i*2*Math.PI/samples;
      const x=Math.round((p.x+r*Math.cos(a))*10)/10, y=Math.round((p.y+r*Math.sin(a))*10)/10;
      if (!free(x,y)) continue;
      let dist=Infinity;
      for (const k of state.crates) dist=Math.min(dist,Math.hypot(k.x-x,k.y-y));
      if (dist>gap) { gap=dist; best={x,y}; }
      if (gap>=7) break search;
    }
  }
  const {x,y}=best || zone?.drop || origin;
  state.crates.push({ ...load, layer: v.layer || 0, id: state.nextEffect = (state.nextEffect || 0) + 1, team: v.team,
    x, y, a: f });
  const crate = state.crates[state.crates.length - 1];
  supplyNearby(state,crate);
}

export function dropCrate(state, truck, index, terrain = null, zone = null) {
  const [load] = truck.loads.splice(index, 1);
  if (!load) return;
  placeCrate(state, truck, load, terrain, zone);
  state.log.push({ team: truck.team, t: state.time, msg: `${truck.name}: dropped ${loadText(load)}` });
}

// Each external hook takes either a crate or a gun. Keep crew assigned to
// their gun so an ordinary passenger unload cannot split the detachment.
export function canLiftGun(s,h,g) {
  if (!h.heli || !h.alive || !g?.alive || g.team!==h.team || g.wpn!=='l118' ||
      g.lift || g.towTruck || g.order || g.mission || g.layer ||
      (h.slings?.length||0)>=HELI.sling || freeCrates(s,h)<1) return false;
  if (s.units.some(v=>v!==h && v.alive && v.run?.phase==='lift' && v.run.gun===g.id)) return false;
  const crew=crewOf(s,g).filter(c=>c.alive);
  return crew.length>0 && seatsTaken(s,h)+crew.length<=HELI.seats &&
    crew.every(c=>!c.broken && !c.shelter && !c.joining && !c.pickup && !c.ride &&
      !c.board && !c.fetch && Math.hypot(c.x-g.x,c.y-g.y)<=35);
}

function attachGun(s,h,g) {
  const pallets=s.crates.filter(k=>k.src===g.id && k.team===h.team && k.n>0 &&
    !inUse(s,k) && Math.hypot(k.x-g.x,k.y-g.y)<25);
  g.cargo=(g.cargo||0)+pallets.reduce((n,k)=>n+k.n,0);
  s.crates=s.crates.filter(k=>!pallets.includes(k));
  (h.slings ||= []).push(g.id);
  Object.assign(g,{lift:h.id,mounted:true,x:h.x,y:h.y,deploy:'slung',deployT:0,path:[]});
  for (const c of crewOf(s,g)) if (c.alive)
    Object.assign(c,{mounted:true,x:h.x,y:h.y,atGun:false,order:null,path:[],slot:null});
  s.log.push({team:h.team,t:s.time,msg:h.name+' · '+g.name+' and crew aboard'});
}

const liftArea=(s,ctx,h,x,y)=>!s.invasion || (!inNoPlayer(s,ctx,x,y) &&
  (attacking(s,h.team) ? !inNoAttack(s,ctx,x,y) && !(s.invasion.small && h.slings?.length && inNoEntry(s,ctx,x,y)) : !inNoEntry(s,ctx,x,y)));   // small map: no attacking guns landed in the defenders' no-entry zone

function dropGuns(s,ctx,h) {
  if (!h.slings?.length || frozen(s,h)) return;
  const say=msg=>s.log.push({team:h.team,t:s.time,msg:h.name+' · '+msg});
  const guns=s.units.filter(g=>g.alive && g.lift===h.id);
  // Reserve separate sites for all the guns before detaching any of them.
  const sites=[], arrivals=[];
  for (const gun of guns) {
    let site;
    for (let i=0;i<48 && !site;i++) {
      const a=h.facing+Math.PI/2+(i%2)*Math.PI+Math.floor((i%16)/2)*Math.PI/8;
      const r=16+Math.floor(i/16)*8;
      const p=nearestVehicleSpot(ctx.terrain,h.x+Math.cos(a)*r,h.y+Math.sin(a)*r,4);
      if (!p || !liftArea(s,ctx,h,...p)) continue;
      const close=v=>Math.hypot(v.x-p[0],v.y-p[1])<12;
      if (sites.some(close) || s.units.some(v=>v.alive && !v.mounted && isVehicle(v) && close(v))) continue;
      site={x:p[0],y:p[1]};
    }
    if (!site) return say('No space for the guns. Land on more open ground.');
    sites.push(site);
    for (const c of crewOf(s,gun)) if (c.alive) arrivals.push(site);
  }
  if (!fitsDrop(s,h.team,arrivals)) return say('Objective full · No room for the gun crews');
  guns.forEach((g,i)=>{
    const pos={...sites[i],layer:0,facing:h.facing};
    Object.assign(g,pos,{lift:null,mounted:false,deploy:'unpacking',deployT:0});
    Object.assign(s.squads.find(q=>q.id===g.squad),pos);
    for (const c of crewOf(s,g)) if (c.alive) Object.assign(c,pos);
  });
  h.slings=[];
  say(guns.map(g=>g.name).join(' and ')+' delivered · Crew setting up');
}

// A logistics truck that sees an enemy tank (Dec 18, Yusuf): it doesn't drive towards it, even on a supply mission.
// It takes a route round the tank if there is one; otherwise it pulls back out of the way and waits. Returns true
// when it has changed what it is doing this tick.
function dodgeTanks(state, ctx, u) {
  const tanks = spotTanks(state, ctx, u), o = u.order;
  if (!tanks.length || !o || o.retreat || !u.path.length) return false;
  const k = towardsTank(u, u.path, tanks); if (!k) return false;
  const avoid = tankAvoid(u), logi = u.team === roleTeam(state, 'defender');
  const route = (x, y) => logi ? truckPath(state, ctx, u.x, u.y, x, y, u.layer || 0, avoid) : findPath(ctx.terrain, u.x, u.y, x, y, [], { vehicle: true, startLayer: u.layer || 0, avoid });
  const say = msg => state.log.push({ team: u.team, t: state.time, msg: u.name + ' · ' + msg });
  const round = route(o.x, o.y);
  if (round && !towardsTank(u, round, tanks)) { u.path = round; u.dodge = null; say('enemy tank seen, changing route'); return true; }
  // Every way on leads past it: back away from the tank and wait.
  const d = Math.hypot(u.x - k.x, u.y - k.y) || 1, bx = u.x + (u.x - k.x) / d * TANK_WATCH.back, by = u.y + (u.y - k.y) / d * TANK_WATCH.back;
  const spot = nearestVehicleSpot(ctx.terrain, bx, by, 120) || nearestVehicleSpot(ctx.terrain, u.x, u.y, 60);
  const back = spot && route(...spot);
  u.tankWait = state.time + TANK_WATCH.wait;
  if (back && !towardsTank(u, back, tanks)) { Object.assign(o, { x: spot[0], y: spot[1], face: undefined, retreat: true }); u.path = back; }
  else { u.path = []; u.order = null; u.speed = 0; }
  say('enemy tank seen, pulling back to wait');
  return true;
}

function truckStep(state, ctx, u, dt) {
  u.sup = 0; u.morale = 100; u.broken = false;
  if (u.trip?.zone != null && (u.trip.zone < state.inv.cur || u.trip.source < state.inv.cur)) cancelTrip(state,u,'Objective lost');
  const r = u.run;
  // Keep the selected objective for this run. An unloaded truck still heading to HQ
  // when the first objective falls must collect its supplies at that objective.
  if (r && r.pickup?.zone == null && (r.phase === 'toBase' || r.phase === 'loading') &&
      attacking(state,u.team) && supplySites(state,u.team).length) {
    r.pickup = supplyBase(state,u.team,u); r.phase = 'toBase';
    u.order = null; u.path = [];
  }
  if (u.heli) {
    heliMove(state, ctx, u, dt);
    if (u.slings?.length) for (const gun of state.units) if (gun.lift===u.id) {
      gun.x=u.x; gun.y=u.y; gun.facing=u.facing;
    }
    if (u.unloadOnLanding && !u.order && !aloft(u)) { u.unloadOnLanding = false; unloadTruck(state, ctx, [[String(u.squad), { kind: 'truck', unitIds: [u.id] }]]); }
    if (u.order || aloft(u)) return;
  }
  else if (u.order) { tankMove(state, ctx, u, dt); return; }
  u.speed = 0;
  if (u.tankWait > state.time) { if (state.tick % 20 === u.id % 20) spotTanks(state, ctx, u); return; }   // waiting for an enemy tank to go
  if (u.trip) return tripStep(state, ctx, u, dt);
  if (u.convoy) return missionStep(state, ctx, u, dt);
  if (!r) return;
  if (r.phase==='lift') {
    if ((r.t-=dt)>0) return;
    u.run=null;
    const gun=state.units.find(g=>g.id===r.gun);
    if (!canLiftGun(state,u,gun) || Math.hypot(gun.x-u.x,gun.y-u.y)>41) {
      state.log.push({team:u.team,t:state.time,msg:u.name+' · Gun pickup cancelled'});
      return;
    }
    attachGun(state,u,gun);
    return;
  }
  if (r.phase==='retrieve') {
    if ((r.t-=dt)>0) return;
    u.run=null;
    const index=state.crates.findIndex(k=>k.id===r.retrieve && k.team===u.team && k.n>0 &&
      Math.hypot(k.x-u.x,k.y-u.y)<=41 && !inUse(state,k));
    if (index<0 || !freeCrates(state,u)) {
      state.log.push({ team: u.team,t:state.time,msg:u.name+' · Pickup cancelled'});
      return;
    }
    const {ammo,cal,n,used}=state.crates.splice(index,1)[0];
    u.loads.push({ammo,cal,n,used});
    state.log.push({ team: u.team,t:state.time,msg:u.name+' collected '+loadText(u.loads.at(-1))});
    return;
  }
  const base = r.pickup || supplyBase(state,u.team,u);
  const atPickup = base && (base.zone == null ? arrived(u, base.x, base.y, base.r+8) :
    (u.heli ? arrived(u, base.x, base.y, 12) : Math.hypot(u.x-base.x,u.y-base.y) <= 12 &&
    inObjective(state.invasion.objectives[base.zone],u.x,u.y)));
  if (r.phase === 'toBase') {
    if (atPickup) { r.phase = 'loading'; r.t = TRUCK.load; }
    else if (!base || !driveTo(state, ctx, u, base.x, base.y)) { u.run = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: can't reach the supply base` }); }
  } else if (r.phase === 'loading') {
    r.t -= dt; if (r.t > 0) return;
    if (!atPickup) { r.phase='toBase'; return; }
    const cal = r.cal || 'l118';
    const crate = makeLoad(r.ammo, cal);
    if (r.collect) {
      if (freeCrates(state,u) > 0) {
        if (!issueStock(state,u.team,[crate])) { u.run=null; return; }
        u.loads.push(crate);
        state.log.push({ team: u.team,t:state.time,msg:u.name+' collected '+loadText(crate)+' at '+base.name});
      }
      u.run = null; return;
    }
    // A targeted delivery can exchange one full slot at base. Resupply only fills empty slots.
    const exchange=!r.refill && !freeCrates(state,u) && u.loads.length>0;
    const fixed = u.fixedGun && state.units.find(g => g.id === u.fixedGun);
    const loadSpace = fixed ? Math.min(Math.floor((rearSeats(u) - Math.max(0, (fixed.wpn === 'cram' ? 2 : GUN_CREW.length) - TRUCK.front)) / TRUCK.crateSeats), freeCrates(state,u)) : freeCrates(state,u);
    const count = r.refill ? Math.max(0,loadSpace) : 1;
    const got = r.mix ? r.mix.slice(0, count).map(q => makeLoad(q.ammo, q.cal)).filter(Boolean) : Array.from({ length: count }, () => ({ ...crate }));
    if (!issueStock(state,u.team,got)) { u.run=null; return; }
    if (exchange) u.loads.pop();
    r.index = u.loads.length;
    for (const l of got) u.loads.push(l);
    if (r.autoDrop && fixed?.alive && fixed.team===u.team) { r.x=fixed.x; r.y=fixed.y; }
    r.phase = 'toDrop';
    const named = {}; for (const l of got) named[loadText(l)] = (named[loadText(l)] || 0) + 1;
    state.log.push({ team: u.team, t: state.time, msg: `${u.name}: loaded ${Object.entries(named).map(([t, n]) => n + ' × ' + t).join(', ') || 'nothing (no free space)'}, heading back` });
    if (!driveTo(state, ctx, u, r.x, r.y)) { u.run = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: can't get back to the drop point` }); }
  } else if (r.phase === 'toDrop') {
    if (arrived(u, r.x, r.y, r.autoDrop ? 25 : 8)) {
      if (r.refill && !r.autoDrop) { u.run = null; return; }
      r.phase = 'unloading'; r.t = TRUCK.unload;
    }
    else if (!driveTo(state, ctx, u, r.x, r.y)) { u.run = null; state.log.push({ team: u.team, t: state.time, msg: `${u.name}: can't get to the drop point` }); }
  } else if (r.phase === 'unloading') {
    r.t -= dt; if (r.t > 0) return;
    if (r.autoDrop) {
      while (u.loads.length) dropCrate(state,u,0,ctx.terrain);
    } else dropCrate(state, u, r.index, ctx.terrain);
    u.run = null;
  }
}
// A vehicle destroyed: the men inside go with it, and so does any load it was carrying.
function lostVehicle(state, o) {
  if (!isVehicle(o)) return;
  if (o.slings?.length) {
    for (const gun of state.units) if (gun.lift===o.id) {
      gun.alive=false; gun.hp=0; gun.lift=null;
      lostVehicle(state,gun);
      state.log.push({team:o.team,t:state.time,msg:gun.name+' lost with '+o.name});
    }
    o.slings=[];
  }
  if (o.trip) cancelTrip(state, o);
  if (o.convoy) leaveMission(state,o);
  if (o.fixedGun) {
    const gun = state.units.find(v => v.id === o.fixedGun);
    if (gun) gun.transport = null;
  }
  if (o.transport) {
    const v = state.units.find(t => t.id === o.transport);
    if (v) {
      if (v.trip?.crewGun) cancelTrip(state,v);
      v.fixedGun = null;
    }
  }
  if (o.towTruck) releaseTow(o, state.units.find(t => t.id === o.towTruck));
  if (o.towGun) {
    const gun = state.units.find(g => g.id === o.towGun);
    gun.order = null; gun.path = []; gun.speed = 0;
    releaseTow(gun, o);
  }
  for (const p of state.units) if (p.alive && p.mounted && p.vehicle === o.id && !p.ride) { p.alive = false; p.hp = 0; }
  // soldiers riding in the back of a truck: about half are killed, the rest tumble out wounded
  const riders = state.units.filter(p => p.alive && p.ride === o.id);
  riders.forEach((p, k) => { if (rng(state) < 0.5) { p.alive = false; p.hp = 0; } else { p.hp = Math.min(p.hp, 20 + rng(state) * 40); p.sup = 100; p.morale -= 30; }
    p.mounted = false; p.ride = null; const a = (o.facing || 0) + Math.PI + (k - riders.length / 2) * 0.35; p.x = o.x + Math.cos(a) * 5; p.y = o.y + Math.sin(a) * 5; });
  for (const load of o.loads || []) state.log.push({ team: o.team, t: state.time, msg: `${o.name}: ${loadText(load)} lost` });
  if (o.loads) o.loads = [];
  o.run = null;
}
// The gun crew keep the gun supplied: while there are fewer than SUPPLY.standby shells ready at the gun and a crate
// within SUPPLY.crateRange, one man (the ammunition team chief if he can) walks to the crate, takes up to SUPPLY.carry
// shells and carries them back. A man hit while carrying drops them.
function crewSupply(state, ctx, u, crew, dt) {
  if (u.smokeReserve>0 && u.smokeShells<artOf(u).standby) {
    const topUp=Math.min(u.smokeReserve,artOf(u).standby-u.smokeShells);
    u.smokeReserve-=topUp;
    u.smokeShells+=topUp;
  }
  const [gx, gy] = gunSpot(u), stock = a => a === 'smoke' ? u.smokeShells || 0 : u.shells || 0, A = artOf(u), cal = u.wpn || 'l118';   // up to A.standby of each kind ready at the gun
  for (const c of crew) if (c.fetch && (!c.alive || c.broken || c.mounted)) c.fetch = null;
  let f = crew.find(c => c.fetch);
  if (!f && u.deploy !== 'towing' && u.deploy !== 'limbering') {
    const want = u.mission ? u.mission.ammo || 'he' : null;
    const crates = (state.crates || []).filter(k => !k.reserved && k.n > 0 &&
      (cal === 'cram' ? k.ammo === 'cram' : ['he', 'smoke'].includes(k.ammo) && (k.cal || 'l118') === cal) && stock(k.ammo) < A.standby && Math.hypot(k.x - gx, k.y - gy) <= SUPPLY.crateRange)
      .sort((a, b) => (b.ammo === want) - (a.ammo === want) || Math.hypot(a.x - gx, a.y - gy) - Math.hypot(b.x - gx, b.y - gy));
    const crate = crates[0];
    const men = crew.filter(c => c.alive && !c.broken && !c.shelter && !c.mounted && !c.joining && c.sup < 65);
    const man = men.find(c => c.role === 'Ammunition Team Chief') || men.find(c => c.role === 'Ammunition Bearer') || men[men.length - 1];
    if (crate && man) { man.fetch = { crate: crate.id, phase: 'go', n: 0, ammo: null }; crewGoTo(state, ctx, man, crate.x, crate.y); f = man; }
  }
  if (!f) return;
  const F = f.fetch, crate = (state.crates || []).find(k => !k.reserved && k.id === F.crate);
  if (F.phase === 'go') {
    if (!crate || crate.n <= 0) { f.fetch = null; return; }
    if (Math.hypot(f.x - crate.x, f.y - crate.y) < 2.5) { F.phase = 'take'; F.t = SUPPLY.handle; f.order = null; f.path = []; }
    else if (!f.path.length) { crewGoTo(state, ctx, f, crate.x, crate.y); if (!f.path.length) f.fetch = null; }
  } else if (F.phase === 'take') {
    F.t -= dt; if (F.t > 0) return;
    if (!crate || crate.n <= 0) { f.fetch = null; return; }
    const k = Math.min(u.carried ? SUPPLY.carry * 2 : SUPPLY.carry, crate.n, A.standby - stock(crate.ammo));   // mortar bombs are lighter: 4 a trip
    if (k <= 0) { f.fetch = null; return; }
    crate.n -= k; F.n = k; F.ammo = crate.ammo; F.phase = 'back';
    if (crate.n <= 0) state.crates = state.crates.filter(x => x !== crate);
    if (f.slot) crewGoTo(state, ctx, f, ...f.slot);
  } else if (F.phase === 'back') {
    if (f.slot && Math.hypot(f.x - f.slot[0], f.y - f.slot[1]) < 2.5) { if (F.ammo === 'smoke') u.smokeShells = (u.smokeShells || 0) + F.n; else u.shells = (u.shells || 0) + F.n; f.fetch = null; }
    else if (!f.path.length && f.slot) { crewGoTo(state, ctx, f, ...f.slot); if (!f.path.length) f.fetch = null; }
  }
}
// --- Combat engineers: laying barbed wire and anti-tank mines ---
// A line the player drew: finite points, keep the endpoint even after a short stroke, cut off at ENG.maxLine metres. null if too short.
export function cleanLine(line) {
  if (!Array.isArray(line)) return null; const out = []; let len = 0;
  for (const p of line.slice(0, 400)) { if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue; const q = out[out.length - 1];
    if (!q) { out.push([p[0], p[1]]); continue; } const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d<2 && (p!==line[line.length-1] || d<0.1)) continue;
    if (len + d > ENG.maxLine) { const f = (ENG.maxLine - len) / d; out.push([q[0] + (p[0] - q[0]) * f, q[1] + (p[1] - q[1]) * f]); len = ENG.maxLine; break; }
    out.push([p[0], p[1]]); len += d; }
  return out.length >= 2 && len >= 3 ? out : null;
}
export const lineLength = line => { let d = 0; for (let i = 1; i < line.length; i++) d += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return d; };
// Wire and mines go on open ground, roads, gardens, fields, woods and bridge decks: not through buildings, water or off the map.
export function lineOk(terrain, line) {
  for (let i = 1; i < line.length; i++) { const [ax, ay] = line[i - 1], [bx, by] = line[i], n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let k = 0; k <= n; k++) { const t = n ? k / n : 0, c = terrain.at(ax + (bx - ax) * t, ay + (by - ay) * t); if (c < 0) return false;
      const ty = terrain.type[c]; if (ty === T.BUILDING || ty === T.VOID || ty === T.RAILFENCE || (ty === T.WATER && !(terrain.deckId && terrain.deckId[c] >= 0))) return false; } }
  return true;
}
// Points every `step` metres along the line (both ends included).
function alongLine(line, step) {
  const out = [[...line[0]]]; let carry = 0;
  for (let i = 1; i < line.length; i++) { const [ax, ay] = line[i - 1], [bx, by] = line[i], d = Math.hypot(bx - ax, by - ay); let s = step - carry;
    while (s <= d + 1e-6) { out.push([ax + (bx - ax) * s / d, ay + (by - ay) * s / d]); s += step; } carry = d - (s - step); }
  const last = line[line.length - 1], q = out[out.length - 1];
  const remainder = Math.hypot(last[0] - q[0], last[1] - q[1]);
  if (remainder > step * 0.25 || (out.length === 1 && remainder > 0)) out.push([...last]);
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
// Wire and sandbags use segments. Mines and traps use points. Status 0 open, 1 in progress, 2 done, 3 unreachable.
export function engTasks(what, line) {
  if (what==='traps' || what==='shelter' || what==='hasco') return [{p:[...line[0]],s:0}];
  if(what==='mines') return alongLine(line,ENG.mines.gap).map(p=>({p,s:0}));
  // Preserve corners and short end pieces. Rounding the running distance
  // keeps the total price independent of the number of pieces.
  const tasks=[];
  let total=0;
  for(let i=1;i<line.length;i++) {
    const a=line[i-1],b=line[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const n=Math.ceil(length/ENG[what].coil);
    let start=a;
    for(let j=1;j<=n;j++) {
      const end=j===n ? b : a.map((v,k)=>v+(b[k]-v)*j/n);
      const next=total+length/n;
      const cost=Math.round(next*PER_METRE)-Math.round(total*PER_METRE);
      tasks.push({a:start,b:end,cost,s:0});
      total=next; start=end;
    }
  }
  return tasks;
}
const engSquad = (state, key) => (state.squads || []).find(q => q.id === parseInt(key, 10));
export const isEngineerGroup = (state, key) => { const sq = engSquad(state, key); return !!sq && sq.type === 'engineer'; };
// The supplies or mine crate an engineer group can use: its team's, nearest to its men, within ENG.range of one of them.
export function engCrate(state, g, what, line=[]) {
  const men = g.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive && !u.mounted); let best = null, bd = Infinity;
  for (const k of state.crates || []) { if (k.reserved || k.ammo !== supplyFor(what) || k.n <= 0 || k.team !== (men[0] && men[0].team)) continue;
    if (line.some(([x,y])=>Math.hypot(x-k.x,y-k.y)>ENG.range)) continue;
    for (const u of men) { const d = Math.hypot(u.x - k.x, u.y - k.y); if (d <= ENG.range && d < bd) { bd = d; best = k; } } }
  return best;
}
// cmd { type: 'lay', groups: [engineer squad or team keys], what: 'wire' | 'mines', line: [[x, y], ...] }
function layCommand(state, ctx, cmd, groups) {
  const what=cmd.what;
  if (!['wire','sandbags','mines','traps','hasco','shelter'].includes(what)) return;
  const point=cmd.line?.[0];
  const single=['mines','traps','shelter'].includes(what) && Array.isArray(point) && point.length===2 && point.every(Number.isFinite) && cmd.line.length===1;
  const line=single ? [point,point] : cleanLine(cmd.line), name=ENG[what].name;
  if (!line) { state.log.push({ team: cmd.team, t: state.time, msg: 'Engineers: draw a longer line' }); return; }
  if (!lineOk(ctx.terrain, line)) { state.log.push({ team: cmd.team, t: state.time, msg: `Engineers: ${name} can't go through buildings or water` }); return; }
  for (const [key, g] of groups) {
    if (!isEngineerGroup(state, key) || g.job?.planId) continue;
    const men = g.unitIds.map(id => state.units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken && !u.mounted && !u.kind);
    if (!men.length) continue;
    if (g.job || men.some(u=>u.work)) continue;
    const personal=what==='mines' && men.some(u=>u.mines>0);
    const crate=cmd.personal && personal ? null : engCrate(state,g,what,line);
    const say=msg=>state.log.push({team:cmd.team,t:state.time,msg});
    if(!crate && !personal) { say('Keep the team and the entire job within 150 m of a matching crate'); continue; }
    let tasks=what==='hasco' ? wallRun(men[0],line,!!cmd.flip) :
      single ? [{p:point,s:0}] : engTasks(what,line);
    if(!tasks.length) return say('Draw a longer section');
    if(what==='shelter') tasks[0].angle=Math.atan2(line.at(-1)[1]-point[1],line.at(-1)[0]-point[0]);
    if(what==='hasco' && tasks.some(t=>!lineOk(ctx.terrain,[offset({x:t.p[0],y:t.p[1],angle:t.angle},-3.5),offset({x:t.p[0],y:t.p[1],angle:t.angle},3.5)]) ||
      (state.hasco||[]).some(h=>Math.hypot(h.x-t.p[0],h.y-t.p[1])<6.9))) return say('Leave open space for the wall');
    if(!crate) tasks=tasks.slice(0,men.reduce((n,u)=>n+(u.mines||0),0));
    g.job={what,crate:crate?.id,tasks,n:Math.round(lineLength(line))};
    for(const u of men) if(crate || u.mines>0) {
      u.work={key,phase:'fetch'}; u.order=null; u.path=[]; u.board=null; u.focus=null;
    }
    say(g.name+' · '+tasks.length+' sections of '+name);
    return;   // one group does the job
  }
}
// The men stop laying (a new order).
function stopWork(state, units) { for (const u of units) if (u.work) { const g = groupOf(state, u.work.key); if (g && g.job) for (const i of u.work.tasks || []) if (g.job.tasks[i] && g.job.tasks[i].s === 1) g.job.tasks[i].s = 0; u.work = null; } }
function walkTo(state, ctx, u, x, y) {
  const path = findPath(ctx.terrain, u.x, u.y, x, y, [u.building], { startLayer: u.layer || 0 });
  if (!path) return false; u.order = { kind: 'move', x, y, building: null, floor: 0, mode: 'normal' }; u.path = path; return true;
}
// One engineer's turn: true when he is busy on the spot (taking from the crate, laying), so the usual walking is skipped.
function engineerStep(state, ctx, u, dt) {
  const W = u.work, g = groupOf(state, W.key), job = g && g.job;
  if (!job || u.broken) { u.work = null; return false; }
  const E=ENG[job.what], T_=job.tasks;
  // Reserve a piece only once, even if a worker is interrupted. Workers
  // share partial crates inside their objective, never across teams.
  const pooled=job.planId && E.supply==='supplies';
  const pool=pooled && (W.phase==='take' || W.phase==='fetch') ?
    buildStock(state,state.invasion.objectives[job.zone],u.team) : null;
  const crate=pool ? pool[0] : state.crates.find(k=>k.id===job.crate);
  const done = () => { u.work = null; if (T_.every(t => t.s >= 2) && !state.units.some(v => v.alive && v.work && v.work.key === W.key)) finishJob(state, g); };
  if (W.phase === 'fetch') {
    if (!T_.some(t => t.s === 0)) { done(); return false; }
    if (pooled || (job.what==='mines' && !crate && u.mines>0) || job.planId && T_.some(t=>t.s===0 && t.paid)) { W.phase='take'; W.t=1; u.order=null; u.path=[]; return true; }
    if (!crate || crate.n <= 0) { u.work = null; return false; }
    // Objective plans (Yusuf, Dec 16): while the supplies are inside the objective the engineers build straight from
    // them, wherever they are in it: no walking back and forth to the crate. The crate still runs down.
    const site = job.zone != null && state.invasion && state.invasion.objectives[job.zone];
    if (site && inObjective(site, crate.x, crate.y)) { W.phase = 'take'; W.t = 1; u.order = null; u.path = []; return true; }
    if (Math.hypot(u.x - crate.x, u.y - crate.y) < 2.5) { W.phase = 'take'; W.t = ENG.handle; u.order = null; u.path = []; return true; }
    if (!u.path.length && !walkTo(state, ctx, u, crate.x, crate.y)) u.work = null;
    return false;
  }
  if (W.phase === 'take') {
    W.t -= dt; if (W.t > 0) return true;
    W.tasks=[];
    if (E.supply==='supplies') {
      const i=T_.findIndex(t=>t.s===0 && (t.paid || !pooled || pool.length));
      if(i<0) { done(); return true; }
      const t=T_[i], cost=taskCost(job.what,t), stock=pool || (crate?[crate]:[]);
      const available=stock.reduce((n,k)=>n+k.n,0);
      if(!t.paid) {
        if(!available || (t.p && available<cost)) { u.work=null; return true; }
        if (available<cost) {
          const end=t.b, f=available/cost;
          t.b=t.a.map((v,k)=>v+(end[k]-v)*f);
          t.cost=available;
          T_.push({a:t.b,b:end,cost:cost-available,s:0});
        }
        let due=Math.min(cost,available);
        for(const k of stock) {
          const used=Math.min(due,k.n); k.n-=used; due-=used;
          if(!k.n) state.crates=state.crates.filter(c=>c!==k);
          if(!due) break;
        }
        t.paid=true;
      }
      t.s=1; W.tasks.push(i);
    } else {
      for(let i=0;i<T_.length && W.tasks.length<E.carry;i++) {
        const task=T_[i];
        if(task.s!==0) continue;
        if(!task.paid) {
          if(crate?.n>=1) crate.n--;
          else if(job.what==='mines' && u.mines>0) u.mines--;
          else continue;
          task.paid=true;
        }
        task.s=1; W.tasks.push(i);
      }
      if(crate && !crate.n) state.crates=state.crates.filter(k=>k!==crate);
    }
    if (!W.tasks.length) { done(); return true; }
    W.phase = 'go'; return true;
  }
  const t = T_[W.tasks[0]];
  if (!t) { W.phase = 'fetch'; W.tasks = []; return false; }
  if (W.phase === 'go') {
    const partial=t.partial!=null && state[job.what]?.find(w=>w.id===t.partial && w.to);
    const [sx,sy]=t.p || partial?.b || t.a;
    if (!u.floor && Math.hypot(u.x - sx, u.y - sy) < 1.5) { W.phase = 'lay'; W.t = t.remaining ?? E.dig ?? 0; u.order = null; u.path = []; u.building = null; u.floor = 0;
      if (partial) W.wire=partial;
      else if (!t.p) {
        const walls=state[job.what] ||= [];
        t.partial=state.nextEffect=(state.nextEffect||0)+1;
        walls.push(W.wire={id:t.partial,team:u.team,a:t.a,b:[...t.a],to:t.b});
      }
      return true; }
    if (!u.path.length && !walkTo(state, ctx, u, sx, sy)) { t.s = 3; W.tasks.shift(); W.phase = W.tasks.length ? 'go' : 'fetch'; }
    return false;
  }
  // laying: pinned down, he keeps his head down and stops
  if (isPinned(u)) return true;
  if (!t.p) {
    const w = (state[job.what] || []).find(x => x === W.wire || x.id === (W.wire && W.wire.id)), len = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
    if (!w) { t.s = 2; W.tasks.shift(); W.phase = 'fetch'; return true; }   // crushed while he laid it
    const sofar = Math.min(len, Math.hypot(w.b[0] - t.a[0], w.b[1] - t.a[1]) + E.rate * dt), f = len ? sofar / len : 1;
    w.b = [t.a[0] + (t.b[0] - t.a[0]) * f, t.a[1] + (t.b[1] - t.a[1]) * f]; u.x = w.b[0]; u.y = w.b[1]; u.facing = Math.atan2(t.b[1] - t.a[1], t.b[0] - t.a[0]);
    if (f >= 1) { w.b = [...t.b]; delete w.to;
      W.wire = null; t.s = 2; W.tasks.shift(); W.phase = W.tasks.length ? 'go' : 'fetch'; if (W.phase === 'fetch' && !T_.some(q => q.s === 0)) done(); }
    return true;
  }
  W.t -= dt; t.remaining=W.t; if (W.t > 0) return true;
  const pieces = job.what === 'shelter' ? (state.shelters ||= []) : (state[job.what] ||= []);
  pieces.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, team: u.team, x: t.p[0], y: t.p[1], angle:t.angle||0 });
  if (job.what==='traps') syncTraps(ctx.terrain,state.traps);
  if (job.what==='hasco') syncBarriers(ctx.terrain,state);
  t.s = 2; W.tasks.shift(); W.phase = W.tasks.length ? 'go' : 'fetch'; if (W.phase === 'fetch' && !T_.some(q => q.s === 0)) done();
  return true;
}
function finishJob(state, g) {
  const job = g.job; if (!job) return;
  if (job.shared != null) { g.job = null; return; }   // a squad that joined someone else's job (Dec 17): just stops
  if (job.planId) {   // others still on the same job: hand it over to one of them
    const keyOf = (sq, t) => t ? `${sq.id}${t.key}` : String(sq.id);
    for (const sq of state.squads) for (const h of [sq, ...(sq.teams || [])]) { if (h === g || !h.job || h.job.tasks !== job.tasks) continue;
      if (!state.units.some(u => u.alive && u.work && u.work.key === keyOf(sq, h === sq ? null : h))) continue;
      delete h.job.shared; const plan = [...state.plans,...(state.attackPlans||[])].flatMap(z => z.jobs).find(j => j.id === job.planId); if (plan) plan.squad = sq.id; g.job = null; return; }
  }
  const laid = job.tasks.filter(t => t.s === 2).length;
  if (laid) state.log.push({ team: state.units.find(v=>g.unitIds.includes(v.id))?.team, t: state.time, msg: job.what==='hasco' ? g.name+' built a HASCO wall' : job.what === 'traps' ? g.name+' built '+laid+' tank trap'+(laid===1?'':'s') : job.what === 'shelter' ? g.name+' built '+laid+' indirect fire shelter'+(laid===1?'':'s') : job.what === 'sandbags' ? g.name + ' finished ' + laid + ' sandbag sections' : job.what === 'wire' ? `${g.name}: barbed wire laid (${laid} of ${job.tasks.length} lengths)` : `${g.name}: ${laid} of ${job.tasks.length} anti-tank mines laid` });
  if (job.planId) {
    const plan = [...state.plans,...(state.attackPlans||[])].flatMap(z => z.jobs).find(j => j.id === job.planId);
    if (plan) {
      plan.squad = null;
      plan.tasks = job.tasks.filter(t => t.s !== 2).map(t => ({ ...t, s: 0 }));
      plan.status = plan.tasks.length ? 'Waiting' : 'Built';
    }
  }
  g.job = null;
}
// Every second: a job nobody is working on any more ends; pieces a man dropped (he was hit, or got a new order) open again.
function sweepJobs(state) {
  // Squads can share the same task array. Check reservations across all of
  // them before releasing a piece or transferring ownership of a job.
  const held=new Set(),busy=new Set();
  for(const u of state.units) if (u.alive && u.work) {
    const w=u.work, job=groupOf(state,w.key)?.job;
    busy.add(w.key);
    for (const i of w.tasks||[]) if (job) held.add(job.tasks[i]);
  }
  for (const sq of state.squads || []) for (const g of [sq,...(sq.teams||[])]) if (g.job) {
    for(const t of g.job.tasks) if(t.s===1 && !held.has(t)) t.s=0;
    if(!busy.has(g.key ? `${sq.id}${g.key}` : String(sq.id))) finishJob(state,g);
  }
  for (const u of state.units) if (u.work && !u.alive) u.work = null;
}
// Barbed wire: how far along a piece of wire is a point, and is it caught in it?
export const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2)) : 0; return [Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t), t]; };
function insideShelter(h,u) {
  const [x,y]=local(h,u.x,u.y);
  return Math.abs(x)<=SHELTER.r && Math.abs(y)<=2;
}
export const shelterAt = (state, u) => u.building == null ? (state.shelters || []).find(h => h.team===u.team && insideShelter(h,u)) : null;
export const inShelter = (state, u) => !!shelterAt(state, u);
export function inBags(state, x, y) { for (const g of state.sandbags || []) { if (Math.abs(x - g.a[0]) > 20 && Math.abs(x - g.b[0]) > 20) continue; if (segDist(x, y, g.a, g.b)[0] < ENG.sandbags.reach) return true; } return false; }
export function inWire(state, x, y) { for (const w of state.wire || []) { if (Math.abs(x - w.a[0]) > 20 && Math.abs(x - w.b[0]) > 20) continue; if (segDist(x, y, w.a, w.b)[0] < ENG.wire.reach) return true; } return false; }
// A vehicle on the move: it flattens any wire under it (a gap the width of the vehicle) and sets off the other side's
// anti-tank mines under its tracks or wheels.
function vehicleHazards(state, ctx, v) {
  if (!v.alive || !(v.speed > 0.3) || (!(state.mines || []).length && !(state.wire || []).length)) return;
  const V = v.kind === 'tank' ? TANK : v.kind === 'truck' ? TRUCK : GUN, c = Math.cos(v.facing), s = Math.sin(v.facing);
  if (state.wire && state.wire.length) { const out = []; let cut = false;
    for (const w of state.wire) { if (w.to) { out.push(w); continue; }   // still being laid
      const [d, t] = segDist(v.x, v.y, w.a, w.b); if (d > V.wid / 2 + 0.5) { out.push(w); continue; }
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), gap = (V.wid / 2 + 1) / Math.max(L, 0.01), at = (f) => [w.a[0] + (w.b[0] - w.a[0]) * f, w.a[1] + (w.b[1] - w.a[1]) * f];
      if ((t - gap) * L > 1) out.push({ ...w, id: state.nextEffect = (state.nextEffect || 0) + 1, b: at(t - gap) });
      if ((1 - t - gap) * L > 1) out.push({ ...w, id: state.nextEffect = (state.nextEffect || 0) + 1, a: at(t + gap) });
      cut = true; }
    if (cut) state.wire = out; }
  for (const m of state.mines || []) { if (m.team === v.team) continue;   // your own side knows where its mines are
    const dx = m.x - v.x, dy = m.y - v.y, along = dx * c + dy * s, across = -dx * s + dy * c;
    if (Math.abs(along) <= V.len / 2 && Math.abs(across) <= V.wid / 2 + 0.2) { mineBlast(state, ctx, m, v); return; } }
}
function mineBlast(state, ctx, m, v) {
  state.mines = state.mines.filter(x => x !== m);
  blastEffect(state,{ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', scale: 3, ax: m.x, ay: m.y, bx: m.x, by: m.y, team: m.team, snd: 'shell', ttl: 1.4, show: 1.4 });
  const kind = craterKind(ctx, m.x, m.y); if (kind && kind !== 'water' && kind !== 'roof') { if (!state.craters) state.craters = []; state.craters.push({ id: m.id, x: m.x, y: m.y, kind, b: null, a: 0, v: 0, n: 0, s: 0.6 }); }
  if (v.kind === 'tank') { v.hp -= ENG.mines.tank; v.immobile = true; v.path = []; v.order = null; v.speed = 0;
    if (v.hp <= 0) { v.alive = false; v.hp = 0; lostVehicle(state, v); state.log.push({ team: v.team, t: state.time, msg: `${v.name} was destroyed by an anti-tank mine` }); }
    else state.log.push({ team: v.team, t: state.time, msg: `${v.name} hit an anti-tank mine: tracks blown off, it can't move (turret still works)` }); }
  else { v.alive = false; v.hp = 0; v.order = null; v.path = []; lostVehicle(state, v); state.log.push({ team: v.team, t: state.time, msg: `${v.name} was destroyed by an anti-tank mine` }); }
  for (const o of state.units) { if (!o.alive || o.mounted || isVehicle(o)) continue; const d = Math.hypot(o.x - m.x, o.y - m.y); if (d < 8) { o.hp -= 60 * (1 - d / 8); o.sup = 100; if (o.hp <= 0) { o.alive = false; o.hp = 0; } } }
}
// What the ground is where a shell lands: a roof, woods or trees, a road or paving, water, or soft ground (mud).
const PAVED = new Set(['residential', 'commercial', 'industrial', 'institutional', 'railway', 'parking', 'brownfield', 'farmyard', 'quarry', 'university']);
export function craterKind(ctx, x, y) {
  const { terrain, map } = ctx, i = terrain.at(x, y); if (i < 0) return null;
  const t = terrain.type[i];
  if (t === T.BUILDING) return 'roof';
  if (t === T.VOID) return null;
  if (terrain.deckId && terrain.deckId[i] >= 0) return 'concrete';   // a bridge deck
  if (t === T.WATER) return 'water';
  if (t === T.WOOD) return 'woods';
  if (t === T.TREE) return 'tree';
  if (t === T.ROAD) return 'concrete';
  const inPoly = o => { const p = o.poly; if (!p) return false; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [px, py] of p) { if (px < a) a = px; if (py < b) b = py; if (px > c) c = px; if (py > d) d = py; } return x >= a && x <= c && y >= b && y <= d && pointInPoly(x, y, p); };
  if ((map.gardens || []).some(inPoly)) return 'mud';
  let best = null; for (const ar of map.areas || []) if ((!best || (ar.area || 0) < (best.area || 0)) && inPoly(ar)) best = ar;   // the smallest mapped area it is in
  if (best && PAVED.has(best.kind)) return 'concrete';
  return 'mud';
}
export function shellImpact(state, ctx, sh) {
  // A round from a cancelled or replaced mission cannot correct the new one.
  for (const u of state.units) if (sh.id != null && u.mission && u.mission.firstShot === sh.id) u.mission.landed = true;
  const { terrain, map } = ctx, { x, y } = sh, kind = craterKind(ctx, x, y), hitB = buildingAt(terrain, x, y), A = ART[sh.wpn || 'l118'], B = A.blast, P = B.power;
  takeCover(state, ctx, sh, stopWork);
  // Close bursts leave overlapping haze after the initial flashes fade.
  if (kind!=='water') {
    const recent=state.bursts=(state.bursts||[]).filter(b=>state.time-b.t<14);
    if (recent.filter(b=>Math.hypot(x-b.x,y-b.y)<60).length>=2) {
      (state.smoke ||= []).push({x,y,t0:state.time,wind:state.wind||0,team:sh.team,
        dust:true,haze:true,id:state.nextEffect=(state.nextEffect||0)+1,radius:24});
    }
    recent.push({x,y,t:state.time});
  }

  if (sh.ammo === 'smoke') {   // a smoke shell (base-ejection, like the M84): a small pop, then a big cloud
    state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', scale: 1, ax: x, ay: y, bx: x, by: y, team: sh.team, snd: 'blast', ttl: 0.7, show: 0.7 });
    if (!state.smoke) state.smoke = []; state.smoke.push({ id: sh.id, x, y, t0: state.time, wind: state.wind || 0, team: sh.team, size: A.smoke, shell: true });
    return;
  }
  blastEffect(state,{ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'blast', scale: (kind === 'water' ? 2 : 3) * Math.sqrt(A.crater), water: kind === 'water', ax: x, ay: y, bx: x, by: y, team: sh.team, snd: 'shell', ttl: 1.4, show: 1.4 });
  const exposed = hitB == null ? null : damageBuilding(state, map.buildings[hitB], hitB, x, y);
  if (kind && kind !== 'water') {   // the mark it leaves: stays for the rest of the game
    if (!state.craters) state.craters = [];
    state.craters.push({ id: sh.id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, kind, b: kind === 'roof' ? hitB : null, a: Math.round(rng(state) * 628) / 100, v: Math.floor(rng(state) * 6), n: kind === 'woods' ? 3 + Math.floor(rng(state) * 3) : kind === 'tree' ? 1 + Math.floor(rng(state) * 2) : 0, ...(A.crater !== 1 ? { s: A.crater } : {}) });
    if (state.craters.length > 800) state.craters.shift();
  }
  for (const o of state.units) {
    if (!o.alive || o.kind === 'tank' || o.mounted || aloft(o)) continue;   // a 105 mm near miss does not hurt an Abrams (men in an M1083 MTV truck go with it)
    const dist = Math.hypot(o.x - x, o.y - y), sameHouse = hitB != null && o.building === hitB;
    // Dec 17 (Yusuf): a shell that lands near enough to be felt but too far to hurt still makes men duck and spoils
    // their aim for a while: out to SHAKE.reach times the suppression radius.
    const expo = isVehicle(o) ? 1 : shellExposure(ctx, o);
    if (dist <= B.sup * SHAKE.reach && !isVehicle(o)) o.shaken = Math.max(o.shaken || 0, state.time + SHAKE.time * (dist <= B.sup ? 1 : 0.6) * Math.max(0.6, expo));
    if (dist > B.sup && dist <= B.sup * SHAKE.reach && !sameHouse && !isVehicle(o)) { o.sup = Math.min(100, o.sup + SHAKE.sup * (1 - (dist - B.sup) / (B.sup * (SHAKE.reach - 1))) * (o.building != null ? 0.6 : 1) * expo); continue; }
    if (dist > B.sup && !sameHouse) continue;
    const fall = Math.max(0, 1 - dist / B.sup); let dmg = 0;
    if (sameHouse) {   // Closed layers protect occupants from direct damage.
      o.sup = Math.min(100, o.sup + 100 * Math.min(1, P) * Math.min(1, expo)); o.morale -= 15;
      if (exposed === o.floor && dist < B.house) dmg = (60 + 60 * (1 - dist / B.house)) * P;
    } else if (!o.layer && inShelter(state, o)) {   // in an indirect fire shelter: only a direct hit hurts
      o.sup = Math.min(100, o.sup + 25 * fall);
      if (dist < Math.min(B.kill, ENG.shelter.r)) dmg = 80 * P;
    } else if (o.building != null) {   // in another building: the walls stop most of it
      o.sup = Math.min(100, o.sup + 60 * fall * expo); o.morale -= 4 * fall * expo;
      if (dist < B.wound) dmg = 30 * (1 - dist / B.wound) * P;
    } else {
      const cover = 1 - coverAt(terrain, o.x, o.y) * 0.5, low = isPinned(o) ? 0.6 : 1;   // lying flat helps
      o.sup = Math.min(100, o.sup + 90 * fall * expo * (1 - coverAt(terrain, o.x, o.y) * 0.3)); o.morale -= 8 * fall * (isVehicle(o) ? 1 : 1.3);
      if (dist < B.kill) dmg = (150 * (1 - dist / B.kill) + 50) * cover * low * P;
      else if (dist < B.wound) dmg = 50 * (1 - (dist - B.kill) / (B.wound - B.kill)) * cover * low * P;
    }
    if (dmg > 0) { o.hp -= dmg; o.morale -= 10;
      if (o.hp <= 0) { o.alive = false; o.hp = 0; o.order = null; o.path = []; state.log.push({ team: o.team, t: state.time, msg: isVehicle(o) ? `${o.name} was destroyed by artillery` : `${o.name} was killed by artillery` });
        lostVehicle(state, o);
        for (const p of state.units) if (p.alive && p.team === o.team && Math.hypot(p.x - o.x, p.y - o.y) < 15) p.morale -= 14; } }
  }
}

// Abstract game events. Only one roll per impact or aircraft pass, even with overlapping coverage.
function intercept(state, threat, kind) {
  if (threat.attempted) return false;
  const unit = state.units.find(u => u.wpn === 'cram' && u.alive && u.team !== threat.team &&
    u.deploy === 'ready' && !u.towTruck && u.shells > 0 &&
    Math.hypot(u.x - threat.x, u.y - threat.y) <= CRAM.radius && crewWork(state, u) > 0);
  if (!unit) return false;
  threat.attempted = true;
  unit.shells--;
  const success = rng(state) < CRAM.chance;
  if (success) unit.stopped = (unit.stopped || 0) + 1;
  state.log.push({ team: unit.team, t: state.time, msg: unit.name + (success ? ' stopped an incoming ' : ' missed an incoming ') + kind });
  state.effects.push({ id: state.nextEffect = (state.nextEffect || 0) + 1, kind: 'intercept',
    ax: threat.x, ay: threat.y, bx: threat.x, by: threat.y, team: unit.team, success, ttl: 1 });
  return success;
}

export const crewPrice = gun => CATALOGUE.find(c => c.id === gun.wpn).cost / 4;
const truckPrice = () => CATALOGUE.find(c => c.id === 'truck').cost;
function replaceTeam(s, ctx, cmd) {
  const g = s.units.find(u => u.id === cmd.gun);
  const purse = musterOf(s,cmd.team);
  const base = g && closest(musterPoints(s,cmd.team).filter(p=>p.base || p.zone != null),g);
  if (!purse || !base || !g?.alive || g.team !== cmd.team || !isGun(g) || g.carried || g.lift || g.towTruck || g.order) return;
  const say = msg => s.log.push({ team: g.team, t:s.time, msg:g.name + ' · ' + msg });
  const truck = s.units.find(t => t.id === g.transport && t.alive);
  if (cmd.type === 'replaceTruck') {
    if (truck) return;
    if (purse.money < truckPrice()) return say('Not enough money for a truck');
    const first = s.squads.length;
    applyMuster(s,ctx,{type:'buy', team:cmd.team, at:base.id, item:'truck', replacement:true});
    const squad = s.squads[first];
    if (!squad) return;
    const v = s.units.find(u => u.id === squad.unitIds[0]);
    v.fixedGun = g.id; g.transport = v.id; v.name = squad.name = g.name + ' transport';
    squad.item = null;
    say('Replacement truck ready at '+base.name);
    return;
  }
  if (crewOf(s,g).some(c => c.alive)) return;
  if (purse.money < crewPrice(g)) return say('Not enough money for a crew');
  const roster = g.wpn === 'cram' ? GUN_CREW.slice(0,2) : GUN_CREW;
  const squad = s.squads.find(q => q.id === g.squad);
  const { man } = forces(s,ctx.map,ctx.terrain);
  const slots = crewSlots(g);
  const pickup = truck && !truck.order && !truck.run && !truck.trip && !truck.immobile &&
    seatCap(truck) >= roster.length && driveTo(s,ctx,truck,base.x,base.y);
  const path = !pickup && findPath(ctx.terrain,base.x,base.y,g.x,g.y,[],{goalLayer:g.layer});
  if (!pickup && !path) return say('Crew cannot reach this location');
  squad.unitIds = [g.id];
  for (const [i,role] of roster.entries()) {
    const u = man(g.team,base.x,base.y,role,{ kind:'crew', tag:'G', squad:g.squad, vehicle:g.id, slot:slots[i], joining:true });
    if (pickup) u.pickup = truck.id;
    else {
      u.path = path.slice();
      u.order = { kind:'move', x:g.x, y:g.y, building:null, floor:0, mode:'hurry' };
    }
    squad.unitIds.push(u.id);
  }
  if (pickup) truck.trip = { crewGun:g.id, phase:'Collecting', from:{x:base.x,y:base.y},
    men:squad.unitIds.slice(1), label:'Replacement crew', name:g.name };
  purse.money -= crewPrice(g); purse.spent += crewPrice(g);
  g.deploy = 'emplacing'; g.deployT = 0; g.claim = 0;
  say((pickup ? 'Truck collecting crew at ' : 'New crew on foot from ')+base.name);
}

// Empty equipment keeps its position. A nearby uncontested opposing squad can claim it.
function claimAbandoned(s) {
  for (const g of s.units) {
    if (!g.alive || !isGun(g) || g.carried || g.lift) continue;
    if (crewOf(s,g).some(c => c.alive)) { g.claim = 0; continue; }
    g.mission = null; g.order = null; g.path = [];
    const truck = s.units.find(v => v.id === g.transport);
    if (g.towTruck && truck) releaseTow(g,truck);
    const nearby = s.units.filter(u => u.alive && !u.kind && !u.mounted && !u.broken &&
      u.layer === g.layer && u.building == null && Math.hypot(u.x-g.x,u.y-g.y) <= 8);
    if (!nearby.length || nearby.some(u => u.team === g.team)) { g.claim = 0; continue; }
    g.claim = (g.claim || 0) + 1;
    if (g.claim < 5) continue;
    const squad = s.squads.find(q => q.id === g.squad);
    if (!squad) continue;
    if (truck) {
      if (truck.trip) cancelTrip(s,truck);
      truck.fixedGun = null; truck.name = 'Former ' + truck.name;
      truck.run = null; truck.order = null; truck.path = []; truck.speed = 0;
      const transportGroup = s.squads.find(q => q.id === truck.squad);
      if (transportGroup) transportGroup.name = truck.name;
    }
    g.transport = null; g.claim = 0;
    g.team = squad.team = nearby[0].team;
    squad.unitIds = [g.id]; squad.x = g.x; squad.y = g.y;
    s.log.push({ team: g.team, t:s.time, msg:g.name + ' captured by ' + g.team });
  }
}

useCombat({ canSee, throwFrag, throwClear, isVehicle });
