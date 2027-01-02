// Scenarios (Yusuf, Jan 2): small self-contained battles on small made-up maps, using the same soldiers, orders and
// combat as the Lancaster game. Each entry in SCENARIOS has a map(), a setup() that puts both sides on it, and a step()
// that runs the computer's side and decides who has won. To add another one: write those three and list it here.
//
// Ambush: a road through a forest. The player places a rifle squad and an RPG-7 team during preparation. Then the
// computer's convoy (two technicals in front, a truck full of soldiers behind) drives down the road. Numbers are my picks.
import { applyCommand, groupOf, ridersOf, rng, unloadTruck, WEAPONS } from './game.js';
import { inPrep, pointInPoly } from './invasion.js';
import { freshIntel } from './intel.js';
import { MOVE_COST } from './terrain.js';
import { level } from './npc.js';
import { LESSON, LESSON_STEPS, lessonMap, setupLesson, lessonCommand, stepLesson } from './lesson.js';

const BBOX = { south: 54, west: -2.8, north: 54.004, east: -2.796 };   // only so the shared code has a projection: this place is made up
export const AMBUSH = {
  prep: 180,            // seconds to place the squads
  instant: true,        // while setting up, squads are in their new places at once: the ambush is taken as prepared (Yusuf, Jan 2)
  w: 250, h: 400,       // the map, metres
  start: 72,            // the convoy's end of the road: the player can't go north of this
  speed: 7, close: 4, gap: { easy: 20, normal: 26, hard: 38 },   // convoy speed (m/s), speed when bunched up, and the spacing it keeps (harder: more spread out)
  hear: 300,            // a shot this close warns the convoy
  spot: 35, hidden: 15, // how near a man lying still in the trees has to be before he is noticed (until he fires); before the ambush is sprung he can lie this close, inside killing range
  exit: 22,             // a vehicle this near the end of the road has got away
  quiet: 30,            // seconds without contact before surviving technicals drive on
  rush: 4, fast: 11,    // ambushed: the technicals speed up for this long before they stop and fight
  few: 2, beaten: 12,               // this many soldiers still fighting and no technicals, for this many seconds: they are beaten
  limit: 900,           // seconds of fighting before the convoy gives up
  zone: { min: 5, max: 60, hw: 14, hh: 22 },   // a kill zone's half width and half height, metres: limits, and the size a tap gives
  join: 1, wait: 5, surprise: 12,      // the others fire this long after the first squad's first shot (or after `wait` if it finds nothing to shoot at); how long the ambush bonus lasts
  bound: 20, swap: 9,   // how far a team moves at a time, and how often the moving and firing teams change over
};
const ROAD = [[150, 0], [150, 70], [149, 150], [150, 235], [155, 272], [170, 304], [195, 328], [222, 341], [250, 347]];
// The glade on the west side of the road, and the verges: everything else is trees.
const GLADE = [[96, 70], [116, 62], [143, 66], [162, 62], [161, 150], [162, 232], [168, 266], [181, 295], [202, 316], [226, 329], [251, 334],
  [251, 360], [218, 354], [188, 342], [163, 322], [146, 300], [118, 292], [101, 268], [96, 200], [90, 140]];
const NORTH_VERGE = [[141, -1], [159, -1], [161, 64], [141, 68]];

// Scattered trees with real gaps between the trunks: from one or two rows in a man can see and shoot out, and from
// deeper in he can't. The same list is what is drawn.
function forest(W, H, clear) {
  const trees = [], S = 6, hash = (a, b, c) => { let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let j = 0; j * S < H; j++) for (let i = 0; i * S < W; i++) {
    const x = (i + 0.5 + (hash(i, j, 1) - 0.5) * 0.7) * S, y = (j + 0.5 + (hash(i, j, 2) - 0.5) * 0.7) * S;
    if (!clear(x, y)) trees.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, r: Math.round((2.6 + hash(i, j, 3) * 1.9) * 10) / 10, trunk: 1.1, h: 9, wood: true });
  }
  return trees;
}
export function ambushMap() {
  const { w, h } = AMBUSH, open = (x, y) => pointInPoly(x, y, GLADE) || pointInPoly(x, y, NORTH_VERGE);
  // the wood in two pieces, either side of the road and the glade
  const west = [[0, 0], [141, 0], [141, 66], [116, 62], [96, 70], [90, 140], [96, 200], [101, 268], [118, 292], [146, 300], [163, 322], [188, 342], [218, 354], [w, 360], [w, h], [0, h]];
  const east = [[159, 0], [w, 0], [w, 334], [226, 329], [202, 316], [181, 295], [168, 266], [162, 232], [161, 150], [162, 62]];
  return {
    format: 7, scenario: 'ambush', look: 'night', attribution: '', bbox: BBOX, bounds: { minX: 0, minY: 0, maxX: w, maxY: h }, grid: { x0: 0, y0: h }, boundary: [],
    roads: [{ id: 's1', name: 'Forest road', kind: 'dirt', width: 8, lanes: 1, line: ROAD }],
    rails: [], platforms: [], stations: [], bridges: [], bridgeAreas: [], buildings: [], hedges: [], walls: [], treeRows: [], water: [], rivers: [], areas: [], gardens: [], railFences: [],
    trees: forest(w, h, open),
    woods: [west, east].map(poly => ({ poly, open: true })),   // open: the trees themselves block the view, not the ground under them
  };
}

function setupAmbush(state, ctx, { add, spawnForce }) {
  const { start, prep, h, w } = AMBUSH;
  Object.assign(state.scenario, { prep, phase: 'prep', closed: [[[-10, -10], [w + 10, -10], [w + 10, start], [-10, start]]], exit: [245, 346], zones: [], nextZone: 1, first: null, fire: null, contactAt: null, aboard: 0, away: 0 });
  state.sides = { blue: { role: 'defender', base: null, entries: [] }, red: { role: 'attacker', base: null, entries: [] } };
  state.ai = { team: 'red' };   // the computer's side (difficulty, reactions); scenarioStep runs it, not the Invasion AI
  let sid = spawnForce('blue', { rifle: 1 }, 112, 165, Math.PI, 1)[2];
  spawnForce('blue', { rifle_rpg: 1 }, 112, 232, Math.PI, sid);
  const S = state.scenario, face = Math.PI / 2;
  const vehicle = (y, extra, crew) => {
    const id = state.nextId, sq = 201 + state.squads.filter(q => q.team === 'red').length;
    const v = add('red', 150, y, { kind: 'truck', fireteam: null, smoke: 0, building: null, morale: 100, speed: 0, facing: face, turret: face, squad: sq, loads: [], run: null, weapon: 'carbine', ammo: 0, ...extra });
    const men = crew.map((role, i) => add('red', v.x, v.y, { kind: 'crew', role, name: role, driver: i === 0, tag: i ? 'MG' : 'D', vehicle: id, weapon: 'carbine', ammo: WEAPONS.carbine.rounds, smoke: 0, building: null, squad: sq, mounted: true }));
    state.squads.push({ id: sq, team: 'red', kind: 'truck', apc: !!extra.apc, name: v.name, unitIds: [v.id, ...men.map(m => m.id)], formation: 'column', facing: face, spacing: 3, x: v.x, y: v.y, teams: [] });
    return v;
  };
  const tech = n => ({ apc: true, technical: true, name: `Technical ${n}`, role: 'Technical (.50 cal)', weapon: 'hmg', ammo: WEAPONS.hmg.rounds });
  S.vehicles = [vehicle(58, tech(1), ['Driver', 'Gunner']), vehicle(36, tech(2), ['Driver', 'Gunner'])].map(v => v.id);
  const truck = vehicle(12, { name: 'Convoy truck', role: 'Logistics truck' }, ['Driver']);
  S.vehicles.push(truck.id); S.truck = truck.id;
  spawnForce('red', { rifle: 2 }, 150, 12, -Math.PI / 2, 301);
  for (const u of state.units) if (u.team === 'red' && !u.kind) { Object.assign(u, { mounted: true, ride: truck.id, x: truck.x, y: truck.y, name: 'Enemy ' + u.name }); S.aboard++; }
  for (const q of state.squads) if (q.id > 300) q.name = 'Enemy ' + q.name;
}

const active = u => u.alive && !u.kind && !u.broken;
const say = (s, msg) => s.log.push({ team: 'all', t: s.time, msg });
function halt(v) { v.path = []; v.order = null; v.speed = 0; }
function end(s, team, why) { s.winner = team; s.winReason = why; }

// --- Kill zones and the order to fire (Yusuf, Jan 2) ---
// A kill zone is a rectangle on the map that one or more squads lie in wait for. Every squad holds its fire until the
// player presses Fire (or the enemy shoots first). One squad can be told to shoot first: the others follow its first shot.
const waiting = (s, z) => s.units.filter(u => u.team === 'blue' && u.alive && u.focus?.zone === z.id);
function setZone(s, z) { for (const g of s.squads.flatMap(q => [q, ...(q.teams || [])]).concat(s.units)) if (g.focus?.zone === z.id) Object.assign(g.focus, { x: z.x, y: z.y, hw: z.hw, hh: z.hh }); }
function dropZones(s) { const S = s.scenario; if (S.zones.length) S.zones = S.zones.filter(z => waiting(s, z).length); }
function ambushCommand(s, c) {
  const S = s.scenario, R = AMBUSH.zone, clampTo = (v, a, b) => Math.max(a, Math.min(b, v)); if (c.team !== 'blue') return false;
  if (c.type === 'killZone') {   // zone: an existing one (to join, move or size it); groups: who lies in wait for it
    let z = S.zones.find(q => q.id === c.zone);
    if (!z) { if (!Number.isFinite(c.x + c.y) || !c.groups?.length) return true; z = { id: S.nextZone++, hw: R.hw, hh: R.hh }; S.zones.push(z); }
    if (Number.isFinite(c.x + c.y)) { z.x = clampTo(c.x, 0, AMBUSH.w); z.y = clampTo(c.y, 0, AMBUSH.h); }
    if (Number.isFinite(c.hw + c.hh)) { z.hw = clampTo(c.hw, R.min, R.max); z.hh = clampTo(c.hh, R.min, R.max); }
    for (const key of c.groups || []) { const g = groupOf(s, key), sq = s.squads.find(q => q.id === parseInt(key, 10)); if (!g || sq?.team !== 'blue') continue;
      for (const t of g.teams || []) t.focus = null;
      if (g !== sq) sq.focus = null;
      const f = () => ({ x: z.x, y: z.y, hw: z.hw, hh: z.hh, mode: 'watch', zone: z.id }); g.focus = f();
      for (const id of g.unitIds) { const u = s.units.find(v => v.id === id); if (u?.alive) Object.assign(u, { focus: f(), supStopped: false, supActive: false }); } }
    setZone(s, z); dropZones(s); return true;
  }
  if (c.type === 'fireFirst') { S.first = s.squads.some(q => q.team === 'blue' && q.id === c.squad) ? c.squad : null; return true; }
  if (c.type === 'openFire') { if (!S.fire && !inPrep(s)) openFire(s, S.first); return true; }
  return false;
}
function openFire(s, first) {
  const S = s.scenario, q = first != null && s.squads.find(a => a.id === first), able = q && q.unitIds.some(id => s.units.some(u => u.id === id && active(u)));
  S.fire = { at: s.time, first: able ? first : null, rest: able ? s.time + AMBUSH.wait : s.time };
  say(s, able ? `Fire! ${q.name} shoots first` : 'Fire! Every squad opens up');
}
export const holdsFire = (s, u) => { const F = s.scenario.fire; return F !== undefined && u.team === 'blue' && (!F || (s.time < F.rest && u.squad !== F.first)); };
export const ambushBonus = s => { const F = s.scenario?.fire; return !!F && s.time < F.rest + AMBUSH.surprise; };

function stepAmbush(s, ctx) {
  const S = s.scenario, unit = id => s.units.find(u => u.id === id);
  if (s.tick % 10 === 0) { dropZones(s); for (const z of S.zones) for (const u of waiting(s, z)) if (!S.fire && !u.path.length && !u.order) u.facing = Math.atan2(z.y - u.y, z.x - u.x); }   // in place: look at the kill zone
  if (inPrep(s)) return;
  if (S.fire?.first != null && s.time < S.fire.rest) for (const u of s.units) if (u.squad === S.fire.first && u.team === 'blue' && u.lastShot >= S.fire.at) S.fire.rest = Math.min(S.fire.rest, u.lastShot + AMBUSH.join);
  if (S.phase === 'prep') { S.phase = 'drive'; S.began = s.time; say(s, 'The convoy is on its way'); }
  if (s.tick % 10) return;
  const cars = S.vehicles.map(unit).filter(v => v && v.alive), truck = unit(S.truck);
  const shots = s.units.some(u => u.team === 'blue' && u.lastShot >= S.began && s.time - u.lastShot < 1 && cars.concat(s.units.filter(e => e.team === 'red' && active(e) && !e.mounted)).some(v => Math.hypot(v.x - u.x, v.y - u.y) < AMBUSH.hear));
  if (!S.fire && s.units.some(u => u.team === 'red' && u.lastShot >= S.began)) { openFire(s, null); S.fire.seen = true; say(s, 'The enemy has seen you and fired first'); }
  const lost = cars.length + S.away < S.vehicles.length && S.phase === 'drive';
  if (shots || lost || cars.some(v => v.targetId != null || v.hp < 100)) { S.contactAt = s.time; S.alarm ??= s.time + 1.2 * level(s).react; }

  // --- Driving ---
  const driving = v => S.phase === 'drive' || (v.technical && (S.resume || S.rush));
  cars.forEach((v, k) => {
    if (!driving(v)) return;
    const lead = cars[k - 1];
    v.convoyLimit = lead && driving(lead) && Math.hypot(lead.x - v.x, lead.y - v.y) < AMBUSH.gap[s.aiLevel] ? AMBUSH.close : S.rush ? AMBUSH.fast : AMBUSH.speed;
    if (Math.hypot(v.x - S.exit[0], v.y - S.exit[1]) < AMBUSH.exit) {   // off the end of the road: gone
      const inside = s.units.filter(u => u.ride === v.id || (u.vehicle === v.id && u.mounted)), men = inside.filter(u => !u.kind).length;
      const gone = new Set([v.id, ...inside.map(u => u.id)]);
      s.units = s.units.filter(u => !gone.has(u.id)); S.away++;
      say(s, `${v.name} got away`);
      if (men) end(s, 'red', `the truck got through with ${men} soldiers aboard`);
    } else if (!v.order && !v.path.length) applyCommand(s, ctx, { type: 'squadMove', team: 'red', groups: [String(v.squad)], x: S.exit[0], y: S.exit[1] });
  });
  if (s.winner) return;

  // --- Ambushed: the vehicles stop, the gunners fire and the soldiers jump down ---
  if (S.phase === 'drive' && S.alarm != null && s.time >= S.alarm) {
    S.phase = 'fight'; S.teams = {}; S.rush = s.time + AMBUSH.rush; if (truck?.alive) halt(truck);
    if (truck?.alive && ridersOf(s, truck).length) unloadTruck(s, ctx, [[String(truck.squad), groupOf(s, String(truck.squad))]]);
    say(s, 'The convoy has stopped');
  }
  if (S.phase === 'fight') {
    if (S.rush && s.time >= S.rush) { S.rush = 0; cars.filter(v => v.technical).forEach(halt); }   // the technicals try to drive clear before they stop and fight
    if (S.resume && s.time - S.contactAt < 2) { S.resume = false; cars.filter(v => v.technical).forEach(halt); }
    else if (!S.resume && s.time - S.contactAt > AMBUSH.quiet) S.resume = true;
    fight(s, ctx, S);
  }

  // --- Who has won ---
  const blue = s.units.some(u => u.team === 'blue' && active(u)), men = s.units.filter(u => u.team === 'red' && active(u)).length, guns = s.units.some(u => u.alive && u.technical);
  if (!blue) end(s, 'red', 'both your squads are out of action');
  else if (men > AMBUSH.few || guns || (truck?.alive && ridersOf(s, truck).length)) S.beaten = null;
  else if (s.time - (S.beaten ??= s.time) >= AMBUSH.beaten || !s.units.some(u => u.team === 'red' && u.alive && !u.kind)) end(s, 'blue', S.away ? `the truck was stopped, but ${S.away} technical${S.away > 1 ? 's' : ''} got away` : 'the whole convoy was stopped');
  if (!s.winner && s.time - S.began > AMBUSH.limit) end(s, 'blue', 'the convoy never got through');
}

// The dismounted squads: their fire teams take turns, some firing at where the enemy is thought to be while the others
// move closer. They only know what their side has seen or been shot at from (intel.js). With nothing to go on they search.
function fight(s, ctx, S) {
  const keys = [];
  for (const q of s.squads) if (q.team === 'red' && !q.kind) for (const t of q.teams) {
    const men = t.unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && active(u) && !u.mounted);
    if (men.length) keys.push([q.id + t.key, men]);
  }
  if (!keys.length) return;
  const think = level(s).think, known = freshIntel(s, 'red').filter(a => s.time - a.t < 25), turn = Math.floor((s.time - S.alarm) / AMBUSH.swap);
  keys.forEach(([key, men], k) => {
    const T = S.teams[key] ||= { next: s.time + 5 + k }; if (s.time < T.next) return; T.next = s.time + think + rng(s);
    const x = men.reduce((a, u) => a + u.x, 0) / men.length, y = men.reduce((a, u) => a + u.y, 0) / men.length;
    const goal = known.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    const send = (px, py, mode) => {
      px = Math.max(8, Math.min(AMBUSH.w - 8, px)); py = Math.max(AMBUSH.start + 8, Math.min(AMBUSH.h - 8, py));
      const at = ctx.terrain.at(px, py); if (at < 0 || !Number.isFinite(MOVE_COST[ctx.terrain.type[at]])) return;
      applyCommand(s, ctx, { type: 'focus', team: 'red', groups: [key], mode: null });
      applyCommand(s, ctx, { type: 'pace', team: 'red', groups: [key], mode });
      applyCommand(s, ctx, { type: 'squadMove', team: 'red', groups: [key], x: px, y: py, facing: Math.atan2(py - y, px - x), formation: 'line', spacing: 4 });
    };
    if (!goal) {   // lost them: walk through the trees on either side of the road
      if (men.some(u => u.path.length)) return;
      T.search = (T.search || 0) + 1;
      const from = S.last || { x: 100, y: 190 }, r = 25 + 12 * T.search, a = rng(s) * Math.PI * 2;
      send(from.x + Math.cos(a) * Math.min(r, 110), from.y + Math.sin(a) * Math.min(r, 110), 'normal'); return;
    }
    T.search = 0; S.last = { x: goal.x, y: goal.y };
    const d = Math.hypot(goal.x - x, goal.y - y), pinned = men.filter(u => u.sup > 55).length * 2 > men.length;
    const moves = (k + turn) % 2 === 0 || keys.length === 1;
    if (moves && !pinned && d > 14) {
      if (T.turn === turn) return; T.turn = turn;
      const a = Math.atan2(goal.y - y, goal.x - x) + (d > 45 ? (k % 4 < 2 ? 0.45 : -0.45) : 0), step = Math.min(AMBUSH.bound, d - 8);   // wide of it while it is still far off
      send(x + Math.cos(a) * step, y + Math.sin(a) * step, 'hurry');
    } else if (!men.some(u => u.path.length)) applyCommand(s, ctx, { type: 'focus', team: 'red', groups: [key], mode: 'suppress', x: goal.x, y: goal.y, r: Math.min(14, goal.r || 12) });
  });
}

export const SCENARIOS = {
  ambush: {
    name: 'Ambush', setup: setupAmbush, command: ambushCommand, step: stepAmbush, map: ambushMap, rules: AMBUSH,
    about: 'A road through a forest. Place your rifle squad and RPG-7 team, then stop the convoy before it gets through.',
    brief: 'Place your two squads: they are in position at once. Select one, press Ambush and drag out its kill zone on the road. Within 35 m (the pale area) your shots kill. Farther off they only kill men moving in the open, so get close to the road. Nobody shoots until you press Fire.',
    squads: [[null, 'Everyone'], [1, 'Rifle squad'], [2, 'RPG-7 squad']],   // who can be told to shoot first
    view: { x: 138, y: 212, w: 190, h: 300 },
  },
  assault: {
    name: 'How to assault', setup: setupLesson, command: lessonCommand, step: stepLesson, map: () => lessonMap(forest, BBOX), rules: LESSON,
    about: 'A lesson: your squad is shot at from across a field. Learn to pin the enemy with one team and assault with the other.',
    steps: LESSON_STEPS, teams: [['1A', 'Alpha'], ['1B', 'Bravo']],
    view: { x: 128, y: 84, w: 154, h: 172 },
  },
};
export const scenarioRules = s => s.scenario ? SCENARIOS[s.scenario.id].rules : null;
export const scenarioSpot = s => { const R = scenarioRules(s); return s.scenario.fire === null && R.hidden || R.spot; };
export function setupScenario(state, ctx, id, make) { state.scenario = { id }; SCENARIOS[id].setup(state, ctx, make); }
export function scenarioStep(state, ctx) { if (!state.winner) SCENARIOS[state.scenario.id].step(state, ctx); }
export const scenarioCommand = (state, c, ctx) => !!SCENARIOS[state.scenario.id].command?.(state, c, ctx);
