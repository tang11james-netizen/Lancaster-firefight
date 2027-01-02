// The assault lesson (Yusuf, Jan 2): a scenario that is really a tutorial. A squad on a road is shot at across a field.
// At that range nobody can be killed by fire, only pinned down, so one fire team keeps the enemy's heads down while the
// other goes round through the trees, closes to grenade range from the side and clears the position. The player gives
// the real orders; this file watches what happens, moves on to the next step and says what to do. Numbers are my picks.
import { pointInPoly, inPrep } from './invasion.js';
import { applyCommand, groupOf, WEAPONS, SMOKE, isPinned } from './game.js';

export const LESSON = {
  hurry: 1, spot: 35,
  w: 270, h: 176,
  enemy: { x: 177, y: 58, r: 12 },      // the two riflemen, at the edge of the trees
  flank: { x: 168, y: 120, r: 13 },     // where the assault team forms up: the edge of the trees, on the enemy's side
  through: { x: 177, y: 44, r: 13 },    // the far side of the enemy's position
  pinned: 0.8, steady: 5,               // the enemy counts as pinned at this much of full suppression, for this many seconds
  there: 0.6,                           // this share of a team in place is enough
  ammo: 3,                              // times the usual load, so that a slow learner never runs dry
};
// Laid out like the picture Yusuf sent: a straight road at night with the squad staggered along it, dark open ground to
// the east, trees on both sides, and two riflemen at the far tree line.
const ROAD = [[95, -2], [95, 178]];
const PATH = [[97, 124], [110, 132], [136, 135], [158, 130], [168, 122]];   // the covered way round: a gap between the trees
const FIELD = [[88, -2], [122, -2], [126, 9], [150, 13], [172, 20], [175, 60], [174, 90], [176, 116], [140, 119], [102, 117], [102, 178], [88, 178]];
const FOES = [[-2, -5], [-1, 5]].map(([x, y]) => [LESSON.enemy.x + x, LESSON.enemy.y + y]);
const OPEN = [[110, 12], [150, 14], [150, 106], [110, 106]];                 // ground in front of the enemy

const near = (x, y, line, w) => line.some((a, i) => { const b = line[i + 1]; if (!b) return false; const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < w; });
export function lessonMap(forest, bbox) {
  const { w, h } = LESSON;
  const clear = (x, y) => FOES.some(f => Math.hypot(x - f[0], y - f[1]) < 4.5) || near(x, y, ROAD, 8) ||   // (nobody stands inside a trunk)
     near(x, y, PATH, 4) || pointInPoly(x, y, FIELD) || Math.hypot(x - LESSON.flank.x, y - LESSON.flank.y) < 9 || Math.hypot(x - LESSON.through.x, y - LESSON.through.y) < 6;
  const west = [[0, 0], [86, 0], [86, h], [0, h]];
  const east = [[122, 0], [w, 0], [w, h], [103, h], [102, 117], [140, 119], [176, 116], [174, 90], [175, 60], [172, 20], [150, 13], [126, 9]];
  return {
    format: 7, scenario: 'assault', look: 'night', attribution: '', bbox, bounds: { minX: 0, minY: 0, maxX: w, maxY: h }, grid: { x0: 0, y0: h }, boundary: [],
    roads: [{ id: 's1', name: 'Road', kind: 'dirt', width: 9, lanes: 1, line: ROAD }],
    rails: [], platforms: [], stations: [], bridges: [], bridgeAreas: [], buildings: [], hedges: [], walls: [], treeRows: [], water: [], rivers: [], areas: [], gardens: [], railFences: [],
    trees: forest(w, h, clear), woods: [west, east].map(poly => ({ poly, open: true })),
  };
}

export function setupLesson(state, ctx, { add, spawnForce }) {
  const E = LESSON.enemy;
  // prep: nothing happens until the player presses Start
  Object.assign(state.scenario, { prep: 1e6, phase: 'prep', step: 0, heads: 0, good: 0, base: 'A', assault: 'B', roles: {}, tip: '', guide: [] });
  state.sides = { blue: { role: 'attacker', base: null, entries: [] }, red: { role: 'defender', base: null, entries: [] } };
  state.ai = { team: 'red' };
  spawnForce('blue', { rifle: 1 }, 95, 80, Math.PI, 1);
  const men = state.units.filter(u => u.team === 'blue');
  men.push(...men.splice(0, 1)); men.splice(4, 0, men.pop());   // Alpha's four, the squad leader in the middle, then Bravo
  Object.assign(men[7], { role: 'Grenadier', glHe: 1, glSmoke: 4 });
  men.forEach((u, k) => Object.assign(u, { x: k % 2 ? 98.5 : 91.5, y: 46 + k * 6.5, facing: 0, ammo: WEAPONS[u.weapon].rounds * LESSON.ammo, maxAmmo: WEAPONS[u.weapon].rounds * LESSON.ammo }));
  const sq = state.squads[0]; for (const g of [sq, ...sq.teams]) g.facing = 0;
  const foes = FOES.map(([x, y]) =>
    add('red', x, y, { role: 'Rifleman', weapon: 'carbine', squad: 201, facing: Math.PI, nextReaction: Infinity }));   // they hold their ground
  state.squads.push({ id: 201, team: 'red', type: 'rifle', name: 'Enemy team', unitIds: foes.map(u => u.id), formation: 'line', facing: Math.PI, spacing: 6, x: E.x, y: E.y, teams: [] });
}

const fit = u => u.alive && !u.broken;
const say = (s, msg) => s.log.push({ team: 'all', t: s.time, msg });
const team = (s, key) => groupOf(s, '1' + key);
const menOf = (s, key) => team(s, key).unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && fit(u));
const inRing = (men, g) => men.length > 0 && men.filter(u => Math.hypot(u.x - g.x, u.y - g.y) < g.r).length >= men.length * LESSON.there;
const firing = (s, key) => { const f = team(s, key).focus || s.squads[0].focus, E = LESSON.enemy; return f?.mode === 'suppress' && Math.hypot(f.x - E.x, f.y - E.y) < E.r + 6; };

// The player's two words of command (Yusuf, Jan 2): Pin makes a team the one that keeps the enemy's heads down, and it
// opens fire on him at once. Assault tells a team that it is about to attack. One team each; either can be either.
function setRole(s, ctx, key, role) {
  const S = s.scenario, E = LESSON.enemy, other = key === 'A' ? 'B' : 'A'; if (!['pin', 'assault'].includes(role) || !team(s, key)) return;
  const aim = (k, on) => applyCommand(s, ctx, { type: 'focus', team: 'blue', groups: ['1' + k], mode: on ? 'suppress' : null, x: E.x, y: E.y, r: E.r });
  if (S.roles[other] === role) { delete S.roles[other]; if (role === 'pin') aim(other, false); }
  if (S.roles[key] !== role) say(s, role === 'pin' ? `${team(s, key).name} is pinning the enemy` : `${team(s, key).name} is ready to assault`);
  S.roles[key] = role; aim(key, role === 'pin');
  [S.base, S.assault] = (role === 'pin') === (key === 'A') ? ['A', 'B'] : ['B', 'A'];
  if (S.step === 4 && !inRing(menOf(s, S.assault), LESSON.flank)) S.step = 3;   // the teams changed places: the new one has to go round first
}
// Before Start nobody can be given orders. An order to the forming-up circle goes by the covered path, not across the field.
export function lessonCommand(s, c, ctx) {
  if (inPrep(s)) return c.type !== 'beginScenario' && c.type !== 'pause';
  const S = s.scenario, F = LESSON.flank;
  if (c.type === 'role') { if (c.team === 'blue') for (const g of (c.groups || []).slice(0, 1)) setRole(s, ctx, String(g).slice(1), c.role); return true; }
  if (c.type === 'squadMove' && (S.step === 3 || S.step === 5)) c.mode = 'hurry'; else if (c.type === 'squadMove') c.mode = 'normal';   // quick through cover and once it is over; steady in the assault
  if (c.type === 'squadMove' && S.step <= 3 && c.groups?.length === 1 && c.groups[0] === '1' + S.assault && !c.via?.length && Math.hypot(c.x - F.x, c.y - F.y) < F.r + 6) {
    const men = menOf(s, S.assault), x = men.reduce((a, u) => a + u.x, 0) / men.length, y = men.reduce((a, u) => a + u.y, 0) / men.length;
    c.via = PATH.slice(0, -1).filter(p => p[0] > x - 2 && Math.hypot(p[0] - x, p[1] - y) > 6);
  }
  return false;
}
export function stepLesson(s, ctx) {
  const S = s.scenario, L = LESSON, E = L.enemy; if (inPrep(s)) return;
  if (S.phase === 'prep') { S.phase = 'fight'; S.step = 1; say(s, 'Contact! Two riflemen at the tree line to the east'); }
  const foes = s.units.filter(u => u.team === 'red' && fit(u));
  // whoever has run stays out of it: this is a lesson, not a chase
  for (const u of s.units) if (u.team === 'red' && u.alive && u.broken) u.morale = Math.min(u.morale, 15);
  // While the enemy is pinned the assault team keeps moving through the odd stray shot; when he isn't, it stops and takes cover.
  if (S.step >= 3 && S.heads >= L.pinned && S.roles[S.assault] === 'assault') for (const u of menOf(s, S.assault)) { delete u.groupHit; u.replyUntil = 0; u.nextReaction = s.time + 2; }
  if (s.tick % 10) return;
  S.heads = foes.length ? Math.min(1, foes.reduce((a, u) => a + u.sup, 0) / foes.length / 65) : 1;
  const next = n => { S.step = n; S.good = 0; S.tip = ''; };
  for (const k of ['A', 'B']) if (!menOf(s, k).length) { s.winner = 'red'; s.winReason = `${team(s, k).name} team is out of action, and an assault needs both teams`; return; }

  if (!foes.length && S.step < 5) next(5);
  if (S.step === 1) {                       // a team is told to suppress: it becomes the base of fire
    const on = ['A', 'B'].filter(k => firing(s, k));
    if (on.length) { S.base = on[0]; S.assault = S.base === 'A' ? 'B' : 'A'; S.roles[S.base] = 'pin'; next(2); }
  }
  const base = menOf(s, S.base), attack = menOf(s, S.assault), B = team(s, S.base).name, A = team(s, S.assault).name;
  S.names = [B, A];
  if (S.step === 2) { S.good = S.heads >= L.pinned ? S.good + 0.5 : 0; if (S.good >= L.steady) next(3); }
  else if (S.step === 3 && S.roles[S.assault] === 'assault' && inRing(attack, L.flank) && !attack.some(u => u.path.length)) next(4);
  else if (S.step === 5 && inRing(base, { ...E, r: E.r + 6 })) { s.winner = 'blue'; const lost = s.units.filter(u => u.team === 'blue' && !u.alive).length; s.winReason = `position taken${lost ? ` for ${lost} ${lost > 1 ? 'casualties' : 'casualty'}` : ' without losing anyone'}. Fire pinned them, movement finished them`; return; }

  // through the position: turn on anyone still lying there
  if (S.step === 4) for (const u of attack) if (!u.path.length && !u.order) { const e = foes.slice().sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0]; const d = e ? Math.hypot(e.x - u.x, e.y - u.y) : Infinity; if (d > SMOKE.range) continue;
    u.facing = Math.atan2(e.y - u.y, e.x - u.x);
    if (u.targetId == null && d > 6 && s.tick % 60 === 0) applyCommand(s, ctx, { type: 'move', team: 'blue', unitIds: [u.id], x: e.x + (u.x - e.x) * 5 / d, y: e.y + (u.y - e.y) * 5 / d }); }   // can't see him for the trees: closer

  // --- What is going wrong, if anything ---
  const close = attack.some(u => Math.hypot(u.x - E.x, u.y - E.y) < SMOKE.range);
  S.tip = '';
  if (S.step >= 2 && S.step <= 4 && !firing(s, S.base) && !close) S.tip = `Nobody is pinning the enemy. Select ${B} and press Pin.`;
  else if (S.step === 3 && attack.some(u => pointInPoly(u.x, u.y, OPEN))) S.tip = `${A} is in the open in front of the enemy. Send it through the trees instead.`;
  else if (S.step >= 3 && S.step <= 4 && attack.filter(isPinned).length * 2 > attack.length) S.tip = `${A} is pinned. Let ${B} win the firefight back before it moves on.`;
  else if (S.step === 4 && close && base.some(u => s.time - (u.liftFor ?? -9) < 2)) S.tip = `${B} has lifted its fire so that it doesn't hit ${A}.`;
  const way = line => attack.some(u => u.path.length) ? [] : [{ kind: 'way', line }];   // on the move: its own route shows instead
  S.ready = S.roles[S.assault] === 'assault';
  S.guide = S.step === 1 || S.step === 2 || (S.step === 3 && !S.ready) ? [{ ...E, kind: 'target', label: 'ENEMY' }]
    : S.step === 3 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.flank, kind: 'go', label: `${A.toUpperCase()} TO HERE` }, ...way(PATH)]
    : S.step === 4 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.through, kind: 'go', label: 'ASSAULT TO HERE' }, ...way([[L.flank.x, L.flank.y], [L.through.x, L.through.y + 14]])]
    : [{ ...E, r: E.r + 2, kind: 'go', label: `${B.toUpperCase()} TO HERE` }];
}

// The words on the bar for each step. b: the team that fires, a: the team that moves, tap / hold: how to press on this device.
export const LESSON_STEPS = [
  ['Under fire', () => 'Your squad is on a road at night when two riflemen open fire from the trees 80 m away. Past 35 m, shooting only pins men down, on both sides. To beat them, one team fires while the other moves in close.'],
  ['Return fire', (b, a, tap) => `${tap} Alpha or Bravo, then press Pin. That team keeps the enemy's heads down with its fire.`],
  ['Win the firefight', b => `${b} is firing. Wait until the enemy is pinned. If you move too early, they shoot back.`],
  ['Go round the side', (b, a, tap, hold, S) => S.ready ? `Leave ${b} firing. ${tap} ${a}, then ${hold} the yellow circle. It goes through the trees, out of sight. Drag the dots to change its path.` : `The enemy is pinned. ${tap} ${a}, then press Assault to tell it that it is about to attack.`],
  ['Assault', (b, a, tap, hold) => `${tap} ${a}, then ${hold} the yellow circle to go straight through the enemy. Inside the 35 m ring ${a} can kill.`],
  ['Hold the ground', (b, a, tap, hold) => `The position is yours. ${tap} ${b}, then ${hold} the yellow circle to bring it up.`],
];
