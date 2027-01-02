// The assault lesson (Yusuf, Jan 2): a scenario that is really a tutorial. A squad on a road is shot at across a field.
// At that range nobody can be killed by fire, only pinned down, so one fire team keeps the enemy's heads down while the
// other goes round through the trees, closes to grenade range from the side and clears the position. The player gives
// the real orders. The steps follow published squad drills (FM 7-8 squad attack, the USMC and British section attack): a
// base of fire wins the firefight, the assault team takes a covered way to an assault position on the flank, smoke hides
// its approach, the base of fire shifts, the assault goes in on line by pairs with grenades, then everyone consolidates.
// This file watches what happens, moves on to the next step and says what to do. Numbers are my picks.
import { pointInPoly, inPrep } from './invasion.js';
import { applyCommand, groupOf, WEAPONS, SMOKE, isPinned, smokeBlocks } from './game.js';
import { findPath } from './terrain.js';

export const LESSON = {
  hurry: 1, spot: 35, run: 1.5, walk: 1.3,   // men hurry and walk this much faster than in the big battles, so that the way round isn't a long wait
  w: 270, h: 176,
  enemy: { x: 177, y: 58, r: 12 },      // the two riflemen, at the edge of the trees
  flank: { x: 168, y: 120, r: 13 },     // where the assault team forms up: the edge of the trees, on the enemy's side
  through: { x: 177, y: 44, r: 13 },    // the far side of the enemy's position
  pinned: 0.8, steady: 5,               // the enemy counts as pinned at this much of full suppression, for this many seconds
  there: 0.6,                           // this share of a team in place is enough
  shift: { r: 8, by: 13, ahead: 16, reach: 50, clear: 20 },   // shifted fire: its radius, how far past the enemy it starts, how far in front of the assault it stays, how far from the enemy the player can drag it, and how near to it the assault can come before it moves on
  screen: { x: 172, y: 90, r: 8, wait: 12 },   // where the smoke goes, between the assault position and the enemy, and the longest wait for it to thicken
  rush: 4, secure: 4,                   // seconds each pair rushes for; seconds to set up all-round security at the end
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
  S.roles[key] = role; S.shift = null; aim(key, role === 'pin');
  [S.base, S.assault] = (role === 'pin') === (key === 'A') ? ['A', 'B'] : ['B', 'A'];
  if (S.step > 3 && S.step < 7 && !inRing(menOf(s, S.assault), LESSON.flank)) S.step = 3;   // the teams changed places: the new one has to go round first
}
// Shift fire (Yusuf, Jan 2): the pinning team goes on shooting, but moves its aim off the enemy to the side away from the
// assault team, and keeps it just ahead of them as they come through. The player can order it at any time once a team is
// pinning, drag the circle to choose where the fire goes, and press Pin to bring it back onto the enemy.
function shiftFire(s, ctx, at) {
  const S = s.scenario, E = LESSON.enemy, W = LESSON.shift, men = menOf(s, S.assault); if (!men.length || S.roles[S.base] !== 'pin') return;
  if (!S.shift) { const F = S.step < 4 ? LESSON.flank : { x: men.reduce((a, u) => a + u.x, 0) / men.length, y: men.reduce((a, u) => a + u.y, 0) / men.length }, d = Math.hypot(E.x - F.x, E.y - F.y) || 1;   // not round yet: away from where they will come from
    S.shift = { ux: (E.x - F.x) / d, uy: (E.y - F.y) / d, at: -99 }; say(s, `${team(s, S.base).name} shifts its fire`); }
  const Q = S.shift, near = (x, y) => men.some(u => Math.hypot(u.x - x, u.y - y) < W.clear);
  if (at) { const dx = at.x - E.x, dy = at.y - E.y, k = Math.min(1, W.reach / (Math.hypot(dx, dy) || 1)), x = E.x + dx * k, y = E.y + dy * k; if (near(x, y)) return; Object.assign(Q, { own: true, x, y }); }   // (never onto their own men)
  else if (Q.own && !near(Q.x, Q.y)) return;
  else { if (Q.own) { Q.own = false; Q.at = -99; }
    const go = Math.max(W.by, W.ahead + Math.max(...men.map(u => (u.x - E.x) * Q.ux + (u.y - E.y) * Q.uy))); if (go < Q.at + 1.5) return;
    Object.assign(Q, { at: go, x: E.x + Q.ux * go, y: E.y + Q.uy * go }); }
  Q.r = W.r; applyCommand(s, ctx, { type: 'focus', team: 'blue', groups: ['1' + S.base], mode: 'suppress', x: Q.x, y: Q.y, r: Q.r });
  for (const u of menOf(s, S.base)) if (u.focus) u.focus.shifted = true;
}
// Before Start nobody can be given orders. An order to the forming-up circle goes by the covered path, not across the field.
export function lessonCommand(s, c, ctx) {
  if (inPrep(s)) return c.type !== 'beginScenario' && c.type !== 'pause';
  const S = s.scenario, F = LESSON.flank;
  if (c.type === 'role' && c.role === 'smoke') {   // the pinning team's grenadier: smoke between the assault team and the enemy
    const q = LESSON.screen, n = s.smoke?.length || 0; if (c.team !== 'blue' || S.step < 3 || S.step > 6 || c.groups?.[0] !== '1' + S.base || S.roles[S.base] !== 'pin') return true;
    applyCommand(s, ctx, { type: 'smoke', team: 'blue', groups: ['1' + S.base], x: q.x, y: q.y, r: q.r }); if ((s.smoke?.length || 0) > n) S.smoked = s.time; return true;
  }
  if (c.type === 'role' && c.role === 'shift') { if (c.team === 'blue' && S.step < 7 && c.groups?.[0] === '1' + S.base) shiftFire(s, ctx, Number.isFinite(c.x) && Number.isFinite(c.y) ? c : null); return true; }
  if (c.type === 'role') { if (c.team === 'blue') for (const g of (c.groups || []).slice(0, 1)) setRole(s, ctx, String(g).slice(1), c.role); return true; }
  if (c.type === 'squadMove' && (S.step === 4 || S.step === 5) && !S.shift && Math.hypot(c.x - LESSON.flank.x, c.y - LESSON.flank.y) > LESSON.flank.r && c.groups?.some(g => g !== '1' + S.base)) { S.nag = s.time + 5; return true; }   // not into its own side's fire
  if (c.type === 'squadMove' && (S.step === 4 || S.step === 5) && S.shift && c.groups?.includes('1' + S.assault) && Math.hypot(c.x - F.x, c.y - F.y) > F.r) { S.step = 6; S.good = 0; }   // the fire is out of the way: the assault can go in, smoke or not
  if (c.type === 'formation') S.formed = true;   // the player has chosen: leave it alone
  if (c.type === 'squadMove' && S.step <= 3 && c.groups?.length === 1 && c.groups[0] === '1' + S.assault && !c.via?.length && Math.hypot(c.x - F.x, c.y - F.y) < F.r + 6) {
    const men = menOf(s, S.assault), x = men.reduce((a, u) => a + u.x, 0) / men.length, y = men.reduce((a, u) => a + u.y, 0) / men.length;
    c.via = PATH.slice(0, -1).filter(p => p[0] > x - 2 && Math.hypot(p[0] - x, p[1] - y) > 6);
  }
  return false;
}
// In the assault every man has his own lane beside the leader's route, so that one pair can run past the other.
function lanes(s, ctx, g, men) {
  for (const u of men) { const o = u.order; if (!o || o.follow == null) continue;
    const lead = men.find(v => v.id === o.follow), pts = (g.via || []).filter(p => lead?.path.some(q => q[0] === p[0] && q[1] === p[1])), all = [[lead?.x ?? u.x, lead?.y ?? u.y], ...pts, [o.x, o.y]]; let path = [], x = u.x, y = u.y;
    pts.forEach(([px, py], i) => { const h = Math.atan2(all[i + 2][1] - all[i][1], all[i + 2][0] - all[i][0]), tx = px - Math.sin(h) * o.off[1], ty = py + Math.cos(h) * o.off[1], leg = findPath(ctx.terrain, x, y, tx, ty, []); if (leg) { path.push(...leg); x = tx; y = ty; } });
    const end = findPath(ctx.terrain, x, y, o.x, o.y, []); if (!end) continue;
    o.follow = null; o.pace = 1; u.path = path.concat(end); }
}
export function stepLesson(s, ctx) {
  const S = s.scenario, L = LESSON, E = L.enemy; if (inPrep(s)) return;
  if (S.phase === 'prep') { S.phase = 'fight'; S.step = 1; say(s, 'Contact! Two riflemen at the tree line to the east'); }
  const foes = s.units.filter(u => u.team === 'red' && fit(u));
  for (const u of foes) u.morale = 100;   // the two riflemen stay where they are until they are killed
  // While the enemy is pinned the assault team keeps moving through the odd stray shot; when he isn't, it stops and takes cover.
  if (S.step >= 3 && S.heads >= L.pinned && S.roles[S.assault] === 'assault') for (const u of menOf(s, S.assault)) { delete u.groupHit; u.replyUntil = 0; u.nextReaction = s.time + 2; }
  // The assault goes in by pairs: half the team rushes for a few seconds while the other half stays down and fires.
  // Told to hurry, they all run at once: quicker, but nobody is covering them.
  { const g = team(s, S.assault), men = menOf(s, S.assault); if (S.step === 6) lanes(s, ctx, g, men);
    const on = S.step === 6 && men.length > 1 && (g.mode || 'normal') !== 'hurry' && men.some(u => u.path.length); if (on) S.rush ??= s.time; else S.rush = null;
    for (const u of s.units) if (u.team === 'blue') { if (on && men.includes(u)) { u.rest = men.indexOf(u) % 2 !== Math.floor((s.time - S.rush) / L.rush) % 2; if (u.rest && u.targetId == null) u.facing = Math.atan2(E.y - u.y, E.x - u.x); u.dash = !u.rest && g.mode !== 'sneak'; } else if (u.rest != null) { delete u.rest; delete u.dash; } } }
  if (s.tick % 10) return;
  S.heads = foes.length ? Math.min(1, foes.reduce((a, u) => a + u.sup, 0) / foes.length / 65) : 1;
  const next = n => { S.step = n; S.good = 0; S.tip = ''; };
  for (const k of ['A', 'B']) if (!menOf(s, k).length) { s.winner = 'red'; s.winReason = `${team(s, k).name} team is out of action, and an assault needs both teams`; return; }

  if (!foes.length && S.step < 7) { next(7); applyCommand(s, ctx, { type: 'focus', team: 'blue', groups: ['1' + S.base], mode: null }); S.shift = null; S.roles = {}; }   // cease fire
  if (S.step === 1) {                       // a team is told to suppress: it becomes the base of fire
    const on = ['A', 'B'].filter(k => firing(s, k));
    if (on.length) { S.base = on[0]; S.assault = S.base === 'A' ? 'B' : 'A'; S.roles[S.base] = 'pin'; next(2); }
  }
  const base = menOf(s, S.base), attack = menOf(s, S.assault), B = team(s, S.base).name, A = team(s, S.assault).name;
  S.names = [B, A];
  if (S.step === 2) { S.good = S.heads >= L.pinned ? S.good + 0.5 : 0; if (S.good >= L.steady) next(3); }
  else if (S.step === 3 && S.roles[S.assault] === 'assault' && inRing(attack, L.flank) && !attack.some(u => u.path.length)) {
    next(4); if (!S.formed) applyCommand(s, ctx, { type: 'squadMove', team: 'blue', groups: ['1' + S.assault], x: L.flank.x, y: L.flank.y, facing: Math.atan2(E.y - L.flank.y, E.x - L.flank.x), formation: 'line', spacing: 5 });   // on line, facing him
  }
  else if (S.step === 4 && S.smoked != null && (smokeBlocks(s, L.flank.x, L.flank.y, E.x, E.y) || s.time - S.smoked > L.screen.wait)) next(5);
  else if (S.step === 5 && S.shift) next(6);
  else if (S.step === 7 && S.secure == null && inRing(base, { ...E, r: E.r + 6 })) { S.secure = s.time; say(s, 'All-round security: every man takes a sector'); }
  if (S.secure != null) {   // consolidate: everyone faces outward, then the report on men and ammunition
    const men = s.units.filter(u => u.team === 'blue' && u.alive), all = s.units.filter(u => u.team === 'blue').length, x = men.reduce((a, u) => a + u.x, 0) / men.length, y = men.reduce((a, u) => a + u.y, 0) / men.length;
    for (const u of men) if (!u.path.length) u.facing = Math.atan2(u.y - y, u.x - x);
    if (s.time - S.secure >= L.secure) { const lost = all - men.length, ammo = Math.round(men.reduce((a, u) => a + u.ammo / u.maxAmmo, 0) / men.length * 100); s.winner = 'blue';
      s.winReason = `position taken${lost ? ` for ${lost} ${lost > 1 ? 'casualties' : 'casualty'}` : ' without losing anyone'}. Report: ${men.length} of ${all} men fit, ${ammo}% of the ammunition left`; return; } }

  if (S.shift && S.step < 7) shiftFire(s, ctx);

  // through the position: turn on anyone still lying there
  if (S.step >= 4 && S.step <= 6) for (const u of attack) if (!u.path.length && !u.order) { const e = foes.slice().sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0]; const d = e ? Math.hypot(e.x - u.x, e.y - u.y) : Infinity; if (d > SMOKE.range) continue;
    u.facing = Math.atan2(e.y - u.y, e.x - u.x);
    if (u.targetId == null && d > 6 && s.tick % 60 === 0) applyCommand(s, ctx, { type: 'move', team: 'blue', unitIds: [u.id], x: e.x + (u.x - e.x) * 5 / d, y: e.y + (u.y - e.y) * 5 / d }); }   // can't see him for the trees: closer

  // --- What is going wrong, if anything ---
  const close = attack.some(u => Math.hypot(u.x - E.x, u.y - E.y) < SMOKE.range);
  S.tip = '';
  if (S.shift && S.step < 4 && S.heads < L.pinned) S.tip = `${B} is still firing, but away from the enemy, so he can shoot back. Press Pin to bring the fire back onto him.`;
  else if (S.step === 6 && !S.shift && firing(s, S.base)) S.tip = `${B} is firing where ${A} is going. Select ${B} and press Shift fire.`;
  else if (S.step >= 2 && S.step <= 6 && !S.shift && !firing(s, S.base) && !close) S.tip = `Nobody is pinning the enemy. Select ${B} and press Pin.`;
  else if (S.step === 3 && attack.some(u => pointInPoly(u.x, u.y, OPEN))) S.tip = `${A} is moving in the open, where it can be hit from any range. Send it through the trees instead.`;
  else if (S.step >= 3 && S.step <= 6 && attack.filter(isPinned).length * 2 > attack.length) S.tip = `${A} is pinned. Let ${B} win the firefight back before it moves on.`;
  else if ((S.step === 4 || S.step === 5) && !S.shift && s.time < S.nag) S.tip = `${A} would walk into ${B}'s fire. Use smoke, then Shift fire, before you send it in.`;
  const way = line => attack.some(u => u.path.length) ? [] : [{ kind: 'way', line }];   // on the move: its own route shows instead
  S.ready = S.roles[S.assault] === 'assault';
  S.guide = S.step === 1 || S.step === 2 || (S.step === 3 && !S.ready) ? [{ ...E, kind: 'target', label: 'ENEMY' }]
    : S.step === 3 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.flank, kind: 'go', label: `${A.toUpperCase()} TO HERE` }, ...way(PATH)]
    : S.step === 4 || S.step === 5 ? [{ ...E, kind: 'target', label: 'ENEMY' }, ...(S.smoked == null ? [{ ...L.screen, kind: 'smoke', label: 'SMOKE' }] : [])]
    : S.step === 6 ? [{ ...E, kind: 'target', label: 'ENEMY' }, { ...L.through, kind: 'go', label: 'ASSAULT TO HERE' }, ...way([[L.flank.x, L.flank.y], [L.through.x, L.through.y + 14]])]
    : [{ ...E, r: E.r + 2, kind: 'go', label: `${B.toUpperCase()} TO HERE` }];
  if (S.shift) S.guide.push({ x: S.shift.x, y: S.shift.y, r: S.shift.r, kind: 'shift', label: 'SHIFTED' });
}

// The words on the bar for each step. b: the team that fires, a: the team that moves, tap / hold: how to press on this device.
export const LESSON_STEPS = [
  ['Under fire', () => 'Two riflemen open fire on your squad from the trees 80 m away. Past 35 m, shooting only pins men who stay still. So one team is the supporting element: it pins the enemy. The other is the moving element: it goes round and attacks from the side. Just before it goes in, the supporting element shifts its fire: it keeps shooting, but away from the moving element.'],
  ['Return fire', (b, a, tap) => `${tap} Alpha or Bravo, then press Pin. That team keeps the enemy's heads down with its fire.`],
  ['Win the firefight', b => `${b} is firing. Wait until the enemy is pinned. If you move too early, they shoot back.`],
  ['Go round the side', (b, a, tap, hold, S) => S.ready ? `Leave ${b} firing. ${tap} ${a}, then ${hold} the yellow circle. It goes through the trees, out of sight. Drag the dots to change its path, and press Hurry to make it run.` : `The enemy is pinned. ${tap} ${a}, then press Assault to tell it that it is about to attack.`],
  ['Smoke', (b, a, tap) => `${a} is in its assault position, the last cover before the enemy. ${tap} ${b}, then press Smoke. It hides ${a} while it crosses the last stretch.`],
  ['Shift fire', (b, a, tap) => `${tap} ${b}, then press Shift fire. It keeps shooting, but moves its fire away from ${a}, so ${a} can go in. Drag its circle to choose where the fire goes.`],
  ['Assault', (b, a, tap, hold) => `${tap} ${a}, then ${hold} the yellow circle to go straight through the enemy. It rushes in pairs, one firing while the other runs, then throws grenades. Hurry sends everyone at once, with nobody covering.`],
  ['Hold the ground', (b, a, tap, hold) => `The position is yours. ${tap} ${b}, then ${hold} the yellow circle to bring it up. Then the squad faces outward and reports its men and ammunition.`],
];
