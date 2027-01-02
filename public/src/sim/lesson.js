// The assault lesson (Yusuf, Jan 2): a scenario that is really a tutorial. A squad on a road is shot at across a field.
// At that range nobody can be killed by fire, only pinned down, so one fire team keeps the enemy's heads down while the
// other goes round through the trees, closes to grenade range from the side and clears the position. The player gives
// the real orders; this file watches what happens, moves on to the next step and says what to do. Numbers are my picks.
import { pointInPoly, inPrep } from './invasion.js';
import { groupOf, WEAPONS, SMOKE, isPinned } from './game.js';

export const LESSON = {
  hurry: 1, spot: 35,
  w: 230, h: 190,
  enemy: { x: 142, y: 66, r: 14 },      // the copse the enemy holds
  flank: { x: 142, y: 127, r: 14 },     // where the assault team forms up: the edge of the trees, on the enemy's side
  through: { x: 142, y: 54, r: 16 },    // the far side of the enemy's position
  pinned: 0.8, steady: 5,               // the enemy counts as pinned at this much of full suppression, for this many seconds
  there: 0.6,                           // this share of a team in place is enough
  ammo: 3,                              // times the usual load, so that a slow learner never runs dry
};
const ROAD = [[52, -2], [52, 60], [54, 120], [50, 192]];
const PATH = [[54, 136], [72, 145], [104, 148], [132, 142], [142, 132]];   // the covered way round
const FIELD = [[60, 16], [110, 10], [168, 18], [174, 70], [170, 122], [120, 126], [60, 122]];
const COPSE = [[135, 57], [149, 56], [152, 66], [148, 76], [136, 76], [132, 66]];
const OPEN = [[66, 16], [118, 16], [118, 124], [66, 120]];                 // ground in front of the enemy

const near = (x, y, line, w) => line.some((a, i) => { const b = line[i + 1]; if (!b) return false; const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < w; });
export function lessonMap(forest, bbox) {
  const { w, h } = LESSON;
  const clear = (x, y) => near(x, y, ROAD, 8) || near(x, y, PATH, 4) || (pointInPoly(x, y, FIELD) && !pointInPoly(x, y, COPSE)) || Math.hypot(x - LESSON.flank.x, y - LESSON.flank.y) < 9;
  const west = [[0, 0], [44, 0], [44, 60], [46, 120], [42, h], [0, h]];
  const east = [[60, 0], [w, 0], [w, h], [58, h], [60, 122], [120, 126], [170, 122], [174, 70], [168, 18], [110, 10], [60, 16]];
  return {
    format: 7, scenario: 'assault', look: 'night', attribution: '', bbox, bounds: { minX: 0, minY: 0, maxX: w, maxY: h }, grid: { x0: 0, y0: h }, boundary: [],
    roads: [{ id: 's1', name: 'Road', kind: 'dirt', width: 9, lanes: 1, line: ROAD }, { id: 's2', name: 'Path', kind: 'path', width: 2.5, lanes: 1, line: PATH }],
    rails: [], platforms: [], stations: [], bridges: [], bridgeAreas: [], buildings: [], hedges: [], walls: [], treeRows: [], water: [], rivers: [], areas: [], gardens: [], railFences: [],
    trees: forest(w, h, clear), woods: [west, east, COPSE].map(poly => ({ poly, open: true })),
  };
}

export function setupLesson(state, ctx, { add, spawnForce }) {
  const E = LESSON.enemy;
  // prep: nothing happens until the player presses Start
  Object.assign(state.scenario, { prep: 1e6, phase: 'prep', step: 0, heads: 0, good: 0, base: 'A', assault: 'B', tip: '', guide: [] });
  state.sides = { blue: { role: 'attacker', base: null, entries: [] }, red: { role: 'defender', base: null, entries: [] } };
  state.ai = { team: 'red' };
  spawnForce('blue', { rifle: 1 }, 52, 80, Math.PI, 1);
  const men = state.units.filter(u => u.team === 'blue');
  men.forEach((u, k) => Object.assign(u, { x: k % 2 ? 56 : 49.5, y: 50 + k * 6.5, facing: 0, ammo: WEAPONS[u.weapon].rounds * LESSON.ammo, maxAmmo: WEAPONS[u.weapon].rounds * LESSON.ammo }));
  const sq = state.squads[0]; for (const g of [sq, ...sq.teams]) g.facing = 0;
  const foes = [['Rifleman', 'carbine', -2, -7], ['Machine gunner', 'm249', -3, 0], ['Rifleman', 'carbine', -2, 7]].map(([role, weapon, x, y]) =>
    add('red', E.x + x, E.y + y, { role, weapon, squad: 201, facing: Math.PI, nextReaction: Infinity }));   // they hold their ground
  state.squads.push({ id: 201, team: 'red', type: 'rifle', name: 'Enemy team', unitIds: foes.map(u => u.id), formation: 'line', facing: Math.PI, spacing: 6, x: E.x, y: E.y, teams: [] });
}

const fit = u => u.alive && !u.broken;
const say = (s, msg) => s.log.push({ team: 'all', t: s.time, msg });
const team = (s, key) => groupOf(s, '1' + key);
const menOf = (s, key) => team(s, key).unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && fit(u));
const inRing = (men, g) => men.length > 0 && men.filter(u => Math.hypot(u.x - g.x, u.y - g.y) < g.r).length >= men.length * LESSON.there;
const firing = (s, key) => { const f = team(s, key).focus || s.squads[0].focus, E = LESSON.enemy; return f?.mode === 'suppress' && Math.hypot(f.x - E.x, f.y - E.y) < E.r + 6; };

// Before Start nobody can be given orders. An order to the forming-up circle goes by the covered path, not across the field.
export function lessonCommand(s, c) {
  if (inPrep(s)) return c.type !== 'beginScenario' && c.type !== 'pause';
  const S = s.scenario, F = LESSON.flank;
  if (c.type === 'squadMove' && (S.step === 3 || S.step === 5)) c.mode = 'hurry'; else if (c.type === 'squadMove') c.mode = 'normal';   // quick through cover and once it is over; steady in the assault
  if (c.type === 'squadMove' && S.step <= 3 && c.groups?.length === 1 && c.groups[0] === '1' + S.assault && !c.via?.length && Math.hypot(c.x - F.x, c.y - F.y) < F.r + 6) {
    const men = menOf(s, S.assault), x = men.reduce((a, u) => a + u.x, 0) / men.length, y = men.reduce((a, u) => a + u.y, 0) / men.length;
    c.via = PATH.slice(0, -1).filter(p => p[0] > x - 2 && Math.hypot(p[0] - x, p[1] - y) > 6);
  }
  return false;
}
export function stepLesson(s) {
  const S = s.scenario, L = LESSON, E = L.enemy; if (inPrep(s)) return;
  if (S.phase === 'prep') { S.phase = 'fight'; S.step = 1; say(s, 'Contact! Two riflemen and a machine gun in the trees to the east'); }
  const foes = s.units.filter(u => u.team === 'red' && fit(u));
  // whoever has run stays out of it: this is a lesson, not a chase
  for (const u of s.units) if (u.team === 'red' && u.alive && u.broken) u.morale = Math.min(u.morale, 15);
  // While the enemy is pinned the assault team keeps moving through the odd stray shot; when he isn't, it stops and takes cover.
  if (S.step >= 3 && S.heads >= L.pinned) for (const u of menOf(s, S.assault)) { delete u.groupHit; u.replyUntil = 0; u.nextReaction = s.time + 2; }
  if (s.tick % 10) return;
  S.heads = foes.length ? Math.min(1, foes.reduce((a, u) => a + u.sup, 0) / foes.length / 65) : 1;
  const next = n => { S.step = n; S.good = 0; S.tip = ''; };
  for (const k of ['A', 'B']) if (!menOf(s, k).length) { s.winner = 'red'; s.winReason = `${team(s, k).name} team is out of action, and an assault needs both teams`; return; }

  if (!foes.length && S.step < 5) next(5);
  if (S.step === 1) {                       // a team is told to suppress: it becomes the base of fire
    const on = ['A', 'B'].filter(k => firing(s, k));
    if (on.length) { S.base = on[0]; S.assault = S.base === 'A' ? 'B' : 'A'; next(2); }
  }
  const base = menOf(s, S.base), attack = menOf(s, S.assault), B = team(s, S.base).name, A = team(s, S.assault).name;
  S.names = [B, A];
  if (S.step === 2) { S.good = S.heads >= L.pinned ? S.good + 0.5 : 0; if (S.good >= L.steady) next(3); }
  else if (S.step === 3 && inRing(attack, L.flank) && !attack.some(u => u.path.length)) next(4);
  else if (S.step === 5 && inRing(base, { ...E, r: E.r + 6 })) { s.winner = 'blue'; const lost = s.units.filter(u => u.team === 'blue' && !u.alive).length; s.winReason = `position taken${lost ? ` for ${lost} ${lost > 1 ? 'casualties' : 'casualty'}` : ' without losing anyone'}. Fire pinned them, movement finished them`; return; }

  // --- What is going wrong, if anything ---
  const close = attack.some(u => Math.hypot(u.x - E.x, u.y - E.y) < SMOKE.range);
  S.tip = '';
  if (S.step >= 2 && S.step <= 4 && !firing(s, S.base) && !close) S.tip = `${B} has stopped suppressing. Select ${B}, press Suppress and tap the enemy again.`;
  else if (S.step === 3 && attack.some(u => pointInPoly(u.x, u.y, OPEN))) S.tip = `${A} is in the open in front of the enemy. Send it through the trees instead.`;
  else if (S.step >= 3 && S.step <= 4 && attack.filter(isPinned).length * 2 > attack.length) S.tip = `${A} is pinned. Let ${B} win the firefight back before it moves on.`;
  else if (S.step === 4 && close && base.some(u => s.time - (u.liftFor ?? -9) < 2)) S.tip = `${B} has lifted its fire so that it doesn't hit ${A}.`;
  S.guide = S.step === 1 || S.step === 2 ? [{ ...E, kind: 'target', label: 'SUPPRESS HERE' }]
    : S.step === 3 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.flank, kind: 'go', label: `${A.toUpperCase()} TO HERE` }, { kind: 'way', line: PATH }]
    : S.step === 4 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.through, kind: 'go', label: 'ASSAULT THROUGH TO HERE' }, { kind: 'way', line: [[L.flank.x, L.flank.y], [L.through.x, L.through.y + 14]] }]
    : [{ ...E, r: E.r + 2, kind: 'go', label: `${B.toUpperCase()} TO HERE` }];
}

// The words on the bar for each step. b: the team that fires, a: the team that moves, tap / hold: how to press on this device.
export const LESSON_STEPS = [
  ['Under fire', () => 'Your squad is on a road when three enemies open fire from a copse 90 m away. Past 35 m, shooting only pins men down, on both sides. To beat them, one team fires while the other moves in close.'],
  ['Return fire', (b, a, tap) => `${tap} Alpha, press Suppress, then ${tap.toLowerCase()} the red circle.`],
  ['Win the firefight', b => `${b} is firing. Wait until the enemy is pinned. If you move too early, they shoot back.`],
  ['Go round the side', (b, a, tap, hold) => `Leave ${b} firing. ${tap} ${a}, then ${hold} the yellow circle. It will go through the trees, out of sight.`],
  ['Assault', (b, a, tap, hold) => `${tap} ${a}, then ${hold} the yellow circle to go straight through the enemy. Inside the 35 m ring ${a} can kill.`],
  ['Hold the ground', (b, a, tap, hold) => `The position is yours. ${tap} ${b}, then ${hold} the yellow circle to bring it up.`],
];
