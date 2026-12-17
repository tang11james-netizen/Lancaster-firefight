// The attacking AI (Yusuf, Dec 16): when you play the defender alone, the attackers try to take Objective 1 (then the
// next one) once the preparation time is over. They buy with the attackers' money like a player would, at their
// Morecambe base or on a road coming in over the north edge of the map. When most of a wave is down they buy another
// while the money lasts. The host runs it (it lives in state.ai).
//
// How they attack (Dec 17, Yusuf: "they shouldn't clump together"):
// - Every squad gets its own line of approach, fanned out round the side of the objective they come from, and a
//   staging point on it. They move through houses (in one door, out another) and wider apart (AI.spacing).
// - About a third of the rifle squads (weapons and marksman squads first) are a base of fire: they find a spot with a
//   view of the objective and suppress it, then whatever their side has reported (intel.js), while the rest go in.
// - The others close in by bounds: a short leg in a formation that suits the ground (line or arrowhead in the open,
//   column or double column between buildings), a pause to fire, the next leg. Pinned down, they wait longer.
// - Where one of them is shot dead, that ground is marked; the others' routes keep away from it, and a squad whose
//   route runs past a fresh mark stops and picks another way.
// - A mortar section bought with the first wave fires HE into the objective (never close to their own men) and
//   smoke between the assault squads and the defenders as they get near.
// All numbers are my picks.
import { findPath, lineOfSight, T, CELL } from './terrain.js';
import { inZone } from './zones.js';
import { inPrep, roleTeam } from './invasion.js';
import { freshIntel } from './intel.js';
import { applyCommand, musterOf, rng, nearestVehicleSpot, CATALOGUE, ART, smokeShare } from './game.js';

export const AI = {
  lead: 20,            // seconds before the preparation time ends that the first wave is bought (it can't move until then)
  think: 2,            // seconds between decisions
  first: ['rifle', 'rifle', 'rifle_cg', 'rifle_wpn', 'rifle', 'rifle_mk', 'm252', 'tank'],   // the opening wave
  next: ['rifle', 'rifle', 'rifle_cg', 'rifle'],                         // each later wave (plus a tank if none is left and it can pay)
  again: 0.45,         // buy the next wave when fewer than this share of the last one is still fighting
  gap: 150,            // and at least this many seconds after the last one
  edgeIn: 200,         // a north-edge entry starts this far in along its road
  approach: 250,       // within this of the objective the squads slow down from hurrying
  stage: 230,          // staging points: this far out from the objective
  fan: 1.2,            // squads' lines of approach spread over up to this many radians either side
  leg: 70,             // one bound
  pause: [6, 12],      // seconds between bounds
  pinned: 55,          // average suppression that makes a squad wait (up to AI.wait s)
  wait: 25,
  assault: 75,         // from this close the squad goes straight in
  spacing: 7,          // metres between men (the player's default is 3)
  quiet: 5,            // fire superiority: seconds without being shot at
  stall: 75,           // after this long waiting for it, a squad that is mostly not under fire moves anyway
  apart: 35,           // bounds never end closer than this to another squad
  support: [110, 190], // base of fire: distance band from the objective (inside rifle and M249 range)
  danger: { r: 30, w: 8, keep: 240, max: 24, near: 25 },
  mortar: { start: 700, he: 70, smoke: 100, close: 50, heRounds: 6, smokeRounds: 6, refill: 120, smokeStart: 12 },
};
const cost = id => CATALOGUE.find(c => c.id === id)?.cost ?? Infinity;
const alive = (s, q) => q.unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && u.alive);
const centre = mem => [mem.reduce((a, u) => a + u.x, 0) / mem.length, mem.reduce((a, u) => a + u.y, 0) / mem.length];
const wrapA = a => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
const r1 = v => Math.round(v * 10) / 10;

// Roads that cross the north edge, one entry per road, each with a point AI.edgeIn metres in along it.
export function aiEntries(s, ctx) {
  if (s.ai?.entries) return s.ai.entries;
  const { terrain } = ctx, B = ctx.map.bounds, o = s.invasion.objectives[0], out = [];
  let run = [];
  const flush = () => { if (!run.length) return; const x = run[run.length >> 1], y = B.minY + 6; run = [];
    if (out.some(e => Math.abs(e.ex - x) < 300)) return;
    const path = o && findPath(terrain, x, y, o.drop?.x ?? o.x, o.drop?.y ?? o.y, [], { vehicle: true }); if (!path) return;
    let d = 0, p = [x, y]; for (const q of path) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; if (d >= AI.edgeIn) break; }
    out.push({ id: 'north-' + out.length, ex: Math.round(x), ey: Math.round(y), x: Math.round(p[0] * 10) / 10, y: Math.round(p[1] * 10) / 10 }); };
  for (let x = B.minX + 30; x < B.maxX - 30; x += 4) {
    const i = terrain.at(x, B.minY + 6), road = i >= 0 && terrain.carRoad[i] && !(terrain.deckId && terrain.deckId[i] >= 0);
    if (road) run.push(x); else flush();
  }
  flush();
  if (s.ai) s.ai.entries = out;
  return out;
}

export function setupAI(s) {
  s.ai = { team: roleTeam(s, 'attacker'), wave: 0, bought: 0, last: -1e9, next: 0, t: 0, squads: [], danger: [], dead: [], fan: 0, arty: { he: -1e9, smoke: -1e9, refill: 0 } };
}

// Somewhere a man can stand (or a building he can go into), near (x, y).
function standable(t, x, y) {
  const ok = (px, py) => { const i = t.at(px, py); return i >= 0 && t.type[i] !== T.WATER && t.type[i] !== T.VOID && t.type[i] !== T.RAILFENCE; };
  if (ok(x, y)) return [r1(x), r1(y)];
  for (let r = CELL; r <= 40; r += CELL) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (ok(px, py)) return [r1(px), r1(py)]; }
  return null;
}

// A point inside the objective that troops can stand on.
function spotIn(s, ctx, o, vehicle) {
  if (vehicle && o.drop) return [o.drop.x, o.drop.y];
  const xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]), t = ctx.terrain;
  for (let k = 0; k < 40; k++) {
    const x = Math.min(...xs) + rng(s) * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + rng(s) * (Math.max(...ys) - Math.min(...ys));
    const i = t.at(x, y); if (!inZone(o, x, y) || i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID) continue;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }
  return [o.x, o.y];
}
// The point of the objective nearest a bearing from its centre (so each squad goes for its own side of it).
function spotTowards(s, ctx, o, bearing) {
  let best = null, bd = Infinity;
  for (let k = 0; k < 16; k++) { const p = spotIn(s, ctx, o, false), a = Math.atan2(p[1] - o.y, p[0] - o.x), d = Math.abs(wrapA(a - bearing)) * 60 - Math.hypot(p[0] - o.x, p[1] - o.y) * 0.3;
    if (d < bd) { bd = d; best = p; } }
  return best || [o.x, o.y];
}

function buyWave(s, ctx, items) {
  const A = s.ai, m = musterOf(s, A.team); if (!m) return;
  const entries = aiEntries(s, ctx), points = [{ at: 'base' }, ...entries.map(e => ({ at: 'entry', x: e.x, y: e.y }))];
  const before = new Set(s.squads.map(q => q.id));
  let k = A.wave;
  for (const item of items) {
    if (cost(item) > m.money + 1e-9) continue;
    const vehicle = item === 'tank';
    // tanks come in by road from the north edge where there is one; mortars set up at the base; infantry from every entry in turn
    for (let tries = 0; tries < points.length; tries++) {
      const p = vehicle && entries.length ? points[1 + (k % entries.length)] : item === 'm252' ? points[0] : points[k % points.length]; k++;
      const n = s.squads.length; applyCommand(s, ctx, { team: A.team, type: 'buy', item, ...p });
      if (s.squads.length > n) break;
    }
  }
  const fresh = s.squads.filter(q => !before.has(q.id) && q.team === A.team);
  for (const q of fresh) {
    A.squads.push(q.id);
    if (q.kind === 'mortar') { const tube = s.units.find(u => u.id === q.tube); if (tube) tube.smokeShells = Math.max(tube.smokeShells || 0, AI.mortar.smokeStart); }
  }
  A.wave++; A.last = s.time; A.bought = fresh.reduce((a, q) => a + alive(s, q).length, 0);
  if (fresh.length) s.log.push({ t: s.time, msg: `Enemy reinforcements are arriving (wave ${A.wave})` });
}

// Where the computer's own men have just been shot dead: keep away from there for a while.
function markDanger(s, A) {
  const D = AI.danger, seen = new Set(A.dead);
  for (const u of s.units) {
    if (u.alive || u.team !== A.team || u.kind || seen.has(u.id)) continue;
    A.dead.push(u.id);
    if (u.mounted || u.ride) continue;
    A.danger.push({ x: r1(u.x), y: r1(u.y), r: D.r, w: D.w, t: s.time, squad: u.squad });
  }
  if (A.dead.length > 400) A.dead = A.dead.slice(-300);
  A.danger = A.danger.filter(d => s.time - d.t < D.keep).slice(-D.max);
}
const avoidList = A => A.danger.map(d => ({ x: d.x, y: d.y, r: d.r, w: d.w }));
// Does the walk still ahead of this squad pass close to a mark made after it set off?
function pathHitsDanger(A, mem, since) {
  const fresh = A.danger.filter(d => d.t > since); if (!fresh.length) return null;
  for (const u of mem) for (const p of (u.path || []).slice(0, 30)) for (const d of fresh)
    if (Math.hypot(p[0] - d.x, p[1] - d.y) < AI.danger.near && Math.hypot(p[0] - u.x, p[1] - u.y) > 4) return d;
  return null;
}

// The ground round a point: built-up (buildings close by) or open.
function builtUp(t, x, y) {
  let n = 0; const [cx, cy] = t.toCell(x, y);
  for (let dy = -5; dy <= 5; dy += 2) for (let dx = -5; dx <= 5; dx += 2) { if (!t.inside(cx + dx, cy + dy)) continue; if (t.type[(cy + dy) * t.w + cx + dx] === T.BUILDING) n++; }
  return n >= 6;
}
function formationFor(s, t, x, y, k) {
  if (builtUp(t, x, y)) return k % 2 ? 'double' : 'column';
  return ['arrow', 'line', 'arrow', 'double'][k % 4];
}

function move(s, ctx, A, q, x, y, mode, formation) {
  const p = standable(ctx.terrain, x, y); if (!p) return false;
  const key = String(q.id);
  for (const u of alive(s, q)) if (u.order?.group === key) u.order.stale = true;
  applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [key], x: p[0], y: p[1], mode, formation, spacing: AI.spacing, through: true, avoid: avoidList(A) });
  q.ai.legT = s.time; q.ai.tx = p[0]; q.ai.ty = p[1];
  return alive(s, q).some(u => u.order && u.order.group === key && !u.order.stale);
}

// A spot for the base of fire: on the squad's side, in the distance band, with a clear view of the objective.
function supportSpot(ctx, o, bearing, skip = 0) {
  const t = ctx.terrain, [lo, hi] = AI.support, ob = [];
  const ti = t.at(o.x, o.y); if (ti >= 0 && t.type[ti] === T.BUILDING) ob.push(t.building[ti]);
  const seen = (x, y) => { let n = 0; for (const [ox, oy] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) if (lineOfSight(t, x + ox, y + oy, 1.5, o.x, o.y, 2, ob).clear) n++; return n >= 3; };
  for (const d of [lo + 30, lo + 60, lo, hi])
    for (const da of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1]) {
      const a = bearing + da, x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d, i = t.at(x, y);
      if (i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID || t.type[i] === T.BUILDING) continue;
      if (seen(x, y) && skip-- <= 0) return [r1(x), r1(y)];
    }
  return null;
}

// New objective (or a new squad): lines of approach fanned out round the side they come from, roles handed out.
function plan(s, ctx, A, o, zone, squads) {
  const fresh = squads.filter(q => q.kind !== 'tank' && q.kind !== 'mortar' && (!q.ai || q.ai.zone !== zone));
  if (!fresh.length) return;
  const all = squads.filter(q => q.kind !== 'tank' && q.kind !== 'mortar');
  const supports = all.filter(q => q.ai && q.ai.zone === zone && q.ai.role === 'support').length;
  const want = all.length >= 3 ? Math.max(1, Math.floor(all.length / 3)) : 0;
  const pref = q => (q.type === 'rifle_wpn' ? 0 : q.type === 'rifle_mk' ? 1 : 2);
  let need = want - supports;
  const bears = fresh.map(q => { const c = centre(alive(s, q)); return Math.atan2(c[1] - o.y, c[0] - o.x); });
  const mean = Math.atan2(bears.reduce((a, b) => a + Math.sin(b), 0), bears.reduce((a, b) => a + Math.cos(b), 0));
  const order = fresh.map((q, i) => ({ q, b: bears[i] })).sort((a, b) => wrapA(a.b - mean) - wrapA(b.b - mean));
  const n = order.length, spread = Math.min(AI.fan, 0.45 * (n - 1));
  const roleOrder = [...fresh].sort((a, b) => pref(a) - pref(b));
  const sup = new Set(); for (const q of roleOrder) { if (need <= 0) break; sup.add(q.id); need--; }
  order.forEach(({ q }, i) => {
    let bearing = n > 1 ? mean - spread + 2 * spread * i / (n - 1) : mean;
    if (all.length > n) { const off = [0, 0.5, -0.5, 0.9, -0.9, 0.25, -0.25][A.fan++ % 7]; bearing = mean + off; }   // a later arrival takes a gap in the fan
    const role = sup.has(q.id) ? 'support' : 'assault';
    const goal = spotTowards(s, ctx, o, bearing), stage = [o.x + Math.cos(bearing) * AI.stage, o.y + Math.sin(bearing) * AI.stage];
    const fire = role === 'support' ? supportSpot(ctx, o, bearing) : null;
    q.ai = { zone, role, bearing, phase: 'approach', gx: goal[0], gy: goal[1], sx: r1(fire ? fire[0] : stage[0]), sy: r1(fire ? fire[1] : stage[1]), legs: 0, hold: 0, t: s.time, legT: s.time, tries: 0 };
  });
}

function squadStep(s, ctx, A, q, o, zone) {
  const mem = alive(s, q), P = q.ai, t = ctx.terrain;
  if (!mem.length || mem.some(u => u.ride || u.shelter || u.hide || u.rescue || u.reaction)) return;
  const c = centre(mem), moving = mem.some(u => (u.path && u.path.length) || (u.order && u.order.kind === 'move'));
  const dGoal = Math.hypot(c[0] - P.gx, c[1] - P.gy), dObj = Math.hypot(c[0] - o.x, c[1] - o.y);
  const sup = mem.reduce((a, u) => a + (u.sup || 0), 0) / mem.length;
  if (P.lost == null) P.lost = 0;
  const lostNow = q.unitIds.length - mem.length;
  // A man of this squad has just been shot: stop, find cover, think again (the route goes round the spot next time).
  if (lostNow > P.lost) { P.lost = lostNow; if (P.phase !== 'fire' && moving && dGoal > 30) { applyCommand(s, ctx, { team: A.team, type: 'stop', groups: [String(q.id)] }); P.hold = s.time + 4 + rng(s) * 4; P.phase = P.phase === 'approach' ? 'approach' : 'bound'; return; } }
  // Moving along a route past where somebody has just been killed: pick another way now.
  if (moving) {
    const d = pathHitsDanger(A, mem, P.legT);
    if (d && P.tx != null) {
      const side = Math.sign(wrapA(Math.atan2(P.ty - d.y, P.tx - d.x) - Math.atan2(c[1] - d.y, c[0] - d.x))) || 1;
      const a = Math.atan2(P.ty - c[1], P.tx - c[0]) + side * 0.6;
      const L = Math.min(AI.leg, Math.hypot(P.tx - c[0], P.ty - c[1]));
      move(s, ctx, A, q, c[0] + Math.cos(a) * L, c[1] + Math.sin(a) * L, q.mode || 'normal', formationFor(s, t, c[0], c[1], P.legs + 1));
      P.rerouted = (P.rerouted || 0) + 1;
    }
    if (P.phase === 'approach' && dObj < AI.approach && q.mode === 'hurry') applyCommand(s, ctx, { team: A.team, type: 'pace', groups: [String(q.id)], mode: 'normal' });
    return;
  }
  if (s.time < P.hold) return;
  // Fired on while still on the way: a base of fire sets up where it is; an assault squad starts its bounds from here.
  if (P.phase === 'approach' && dObj < AI.stage + 150 && mem.some(u => u.contact && u.contact.until > s.time && !u.contact.armour)) {
    P.phase = P.role === 'support' ? 'fire' : 'bound'; P.hold = s.time + 3; return;
  }
  if (P.phase === 'approach') {
    const dStage = Math.hypot(c[0] - P.sx, c[1] - P.sy);
    if (dStage > 40 && dObj > AI.stage * 0.8 && P.tries < 4) {
      P.tries++;
      if (!move(s, ctx, A, q, P.sx, P.sy, dObj > AI.approach + 200 ? 'hurry' : 'normal', builtUp(t, c[0], c[1]) ? 'column' : 'double')) { P.sx = r1((P.sx + o.x) / 2); P.sy = r1((P.sy + o.y) / 2); }
      return;
    }
    P.phase = P.role === 'support' ? 'fire' : 'bound'; P.hold = s.time + 3; return;
  }
  if (P.phase === 'fire') {
    // No view from here after a while (the men spread round the spot): try the next spot, twice; then join the assault.
    if (mem.some(u => u.supSees)) P.blind = null; else if ((P.blind ??= s.time) < s.time - 15) {
      P.moves = (P.moves || 0) + 1; P.blind = null;
      const sp = P.moves <= 2 && supportSpot(ctx, o, P.bearing, P.moves);
      applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [String(q.id)], mode: null });
      if (sp) { P.sx = sp[0]; P.sy = sp[1]; P.phase = 'approach'; P.tries = 0; } else { P.role = 'assault'; P.phase = 'bound'; }
      return;
    }
    // Base of fire: suppress the objective (or the reported area nearest it) until the assault squads are in.
    const intel = freshIntel(s, A.team).filter(a => Math.hypot(a.x - o.x, a.y - o.y) < 200 && Math.hypot(a.x - c[0], a.y - c[1]) < 260)
      .sort((a, b) => Math.hypot(a.x - c[0], a.y - c[1]) - Math.hypot(b.x - c[0], b.y - c[1]))[0];
    const fx = intel ? intel.x : o.x, fy = intel ? intel.y : o.y;
    const cur = q.focus;
    if (!cur || Math.hypot(cur.x - fx, cur.y - fy) > 15 || s.time - (P.focusT || 0) > 30) {
      applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [String(q.id)], mode: 'suppress', x: r1(fx), y: r1(fy), r: 35 });
      P.focusT = s.time;
    }
    const assault = A.squads.map(id => s.squads.find(g => g.id === id)).filter(g => g && g.ai && g.ai.zone === zone && g.ai.role === 'assault');
    const inside = assault.flatMap(g => alive(s, g)).filter(u => inZone(o, u.x, u.y)).length, total = assault.reduce((a, g) => a + alive(s, g).length, 0);
    if (!total || inside >= total * 0.4) { P.role = 'assault'; P.phase = 'bound'; applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [String(q.id)], mode: null }); }
    return;
  }
  if (P.phase === 'bound' || P.phase === 'assault') {
    // Fire superiority first (Dec 17, Yusuf): a squad only moves while the enemy is kept down: little or no fire
    // coming at it, and someone suppressing them (the base of fire, another squad, the mortar) or a smoke screen in
    // between. Until then it fires itself from where it is. After AI.stall s it goes anyway if mostly unhurt.
    const ready = superiority(s, A, q, mem, o, c);
    if (!ready.go) {
      P.waitSince ??= s.time;
      if (s.time - P.waitSince < AI.stall || ready.incoming > mem.length / 3) { layFire(s, ctx, A, q, mem, o, c); P.hold = s.time + 3; return; }
    }
    P.waitSince = null;
  }
  if (P.phase === 'bound') {
    if (dGoal <= AI.assault || mem.some(u => inZone(o, u.x, u.y))) { P.phase = 'assault'; }
    else {
      const open = !builtUp(t, c[0], c[1]);
      // across open ground: a smoke grenade screen first (towards the enemy), then they run
      if (open && !P.smoked && throwScreen(s, ctx, A, q, mem, o, c)) { P.smoked = true; P.hold = s.time + 6; return; }
      P.smoked = false;
      const a = Math.atan2(P.gy - c[1], P.gx - c[0]), L = Math.min(AI.leg * (0.8 + rng(s) * 0.5), dGoal - AI.assault * 0.5);
      let ex = c[0] + Math.cos(a) * L, ey = c[1] + Math.sin(a) * L;
      // never onto another squad: slide the end of the bound sideways
      for (const g of A.squads.map(id => s.squads.find(x => x.id === id))) { if (!g || g === q || !g.ai || g.kind) continue; const m2 = alive(s, g); if (!m2.length) continue; const c2 = centre(m2);
        if (Math.hypot(c2[0] - ex, c2[1] - ey) < AI.apart) { const side = Math.sign((ex - c2[0]) * -Math.sin(a) + (ey - c2[1]) * Math.cos(a)) || 1; ex += -Math.sin(a) * side * AI.apart; ey += Math.cos(a) * side * AI.apart; } }
      P.legs++;
      if (!move(s, ctx, A, q, ex, ey, open ? 'hurry' : 'normal', formationFor(s, t, c[0], c[1], P.legs + q.id))) {
        // no way along the straight line: try the goal itself
        if (!move(s, ctx, A, q, P.gx, P.gy, 'normal', 'column')) { const g = spotIn(s, ctx, o, false); P.gx = g[0]; P.gy = g[1]; }
      }
      P.hold = s.time + AI.pause[0] + rng(s) * (AI.pause[1] - AI.pause[0]);
      return;
    }
  }
  if (P.phase === 'assault') {
    if (mem.some(u => inZone(o, u.x, u.y)) && dGoal < 20) return;   // in: hold it
    if (s.time - (P.assaultT || -1e9) < 8) return;
    P.assaultT = s.time;
    if (!move(s, ctx, A, q, P.gx, P.gy, 'hurry', 'arrow')) { const g = spotIn(s, ctx, o, false); P.gx = g[0]; P.gy = g[1]; }
  }
}

// Is the enemy kept down enough for this squad to move? incoming: its men shot at in the last few seconds.
function superiority(s, A, q, mem, o, c) {
  const incoming = mem.filter(u => s.time - (u.shotAt ?? -1e9) < AI.quiet).length;
  const covering = s.units.some(u => u.alive && u.team === A.team && u.squad !== q.id && !u.mounted && s.time - (u.lastShot ?? -1e9) < 4 && (u.supActive || u.areaUntil > s.time || u.targetId != null) && Math.hypot(u.x - o.x, u.y - o.y) < 450);
  const shells = s.ai.arty && s.time - Math.max(s.ai.arty.he, s.ai.arty.smoke) < 40;
  const screened = smokeShare(s, c[0], c[1], o.x, o.y) > 0.8;
  return { go: incoming <= 1 && (covering || shells || screened), incoming };
}
// The squad lays down fire itself: on the reported area nearest it (or the objective) that is within reach.
function layFire(s, ctx, A, q, mem, o, c) {
  const near = freshIntel(s, A.team).filter(a => Math.hypot(a.x - c[0], a.y - c[1]) < 230).sort((a, b) => Math.hypot(a.x - c[0], a.y - c[1]) - Math.hypot(b.x - c[0], b.y - c[1]))[0];
  const f = near || (Math.hypot(o.x - c[0], o.y - c[1]) < 230 ? o : null); if (!f) return;
  if (q.focus && Math.hypot(q.focus.x - f.x, q.focus.y - f.y) < 12) return;
  applyCommand(s, ctx, { team: A.team, type: 'focus', groups: [String(q.id)], mode: 'suppress', x: r1(f.x), y: r1(f.y), r: 25 });
}
// Smoke grenades thrown 20-30 m out towards the nearest reported enemy (or the objective). False if nobody has one.
function throwScreen(s, ctx, A, q, mem, o, c) {
  if (!mem.some(u => u.smoke > 0)) return false;
  const near = freshIntel(s, A.team).filter(a => Math.hypot(a.x - c[0], a.y - c[1]) < 300)[0] || o;
  const a = Math.atan2(near.y - c[1], near.x - c[0]), d = 24;
  const n = s.smoke?.length || 0;
  applyCommand(s, ctx, { team: A.team, type: 'smoke', groups: [String(q.id)], x: r1(c[0] + Math.cos(a) * d), y: r1(c[1] + Math.sin(a) * d), r: 14 });
  return (s.smoke?.length || 0) > n || s.effects.some(e => e.kind === 'toss' && e.team === A.team);
}

// The mortar: HE into the objective while none of their own are close to it, smoke in front of the assault squads.
function mortarStep(s, ctx, A, q, o, squads) {
  const tube = s.units.find(u => u.id === q.tube); if (!tube || !tube.alive) return;
  const M = AI.mortar, spec = ART[tube.wpn], mem = alive(s, q); if (!mem.length) return;
  const d = Math.hypot(tube.x - o.x, tube.y - o.y);
  if (d > spec.maxRange * 0.9) {   // too far: walk closer first
    const moving = mem.some(u => u.path && u.path.length);
    if (!moving && s.time - (q.ai?.t || -1e9) > 20) { const a = Math.atan2(tube.y - o.y, tube.x - o.x), L = spec.maxRange * 0.6;
      q.ai = { zone: -1, t: s.time }; applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [String(q.id)], x: r1(o.x + Math.cos(a) * L), y: r1(o.y + Math.sin(a) * L), mode: 'normal' }); }
    return;
  }
  if (s.time - A.arty.refill > M.refill) { A.arty.refill = s.time; tube.shells = Math.min(spec.standby, (tube.shells || 0) + 8); tube.smokeShells = Math.min(M.smokeStart, (tube.smokeShells || 0) + 6); }   // the ammunition bearers bring more from the base
  if (tube.mission || tube.deploy !== 'ready') return;
  const men = s.units.filter(u => u.alive && u.team === A.team && !u.kind && !u.mounted && u.squad !== q.id);
  const assault = squads.filter(g => g.ai && g.ai.role === 'assault' && g.ai.zone === s.inv.cur).map(g => ({ g, c: centre(alive(s, g)) })).filter(x => x.c && Number.isFinite(x.c[0]));
  const near = assault.filter(x => Math.hypot(x.c[0] - o.x, x.c[1] - o.y) < 360);
  // smoke: when assault squads are closing in, put it at the edge of the objective on their side
  if (near.length && (tube.smokeShells || 0) >= 3 && s.time - A.arty.smoke > M.smoke) {
    const [cx, cy] = [near.reduce((a, x) => a + x.c[0], 0) / near.length, near.reduce((a, x) => a + x.c[1], 0) / near.length];
    const dd = Math.hypot(cx - o.x, cy - o.y), k = Math.min(1, 25 / Math.max(1, dd)), sx = o.x + (cx - o.x) * k, sy = o.y + (cy - o.y) * k;   // on the defenders, a little to the near side
    if (!men.some(u => Math.hypot(u.x - sx, u.y - sy) < 35)) {
      A.arty.smoke = s.time; applyCommand(s, ctx, { team: A.team, type: 'fireMission', groups: [String(q.id)], x: r1(sx), y: r1(sy), r: 45, rounds: M.smokeRounds, ammo: 'smoke' });
      s.log.push({ t: s.time, msg: 'Enemy smoke rounds incoming' }); return;
    }
  }
  if ((tube.shells || 0) < 2 || s.time - A.arty.he < M.he) return;
  if (!assault.some(x => Math.hypot(x.c[0] - o.x, x.c[1] - o.y) < M.start)) return;   // softening up starts as the assault squads draw near
  // HE: the freshest report from inside the objective, else its centre; never with their own men close (allowing
  // for how widely unobserved rounds fall), so it lifts as the assault squads get in
  const intel = freshIntel(s, A.team).filter(a => Math.hypot(a.x - o.x, a.y - o.y) < 140).sort((a, b) => b.n - a.n)[0];
  const tx = intel ? intel.x : o.x, ty = intel ? intel.y : o.y, spread = 30 + 30 + 30 * Math.hypot(tube.x - tx, tube.y - ty) / 1000;
  if (men.some(u => Math.hypot(u.x - tx, u.y - ty) < M.close + spread)) return;
  A.arty.he = s.time;
  applyCommand(s, ctx, { team: A.team, type: 'fireMission', groups: [String(q.id)], x: r1(tx), y: r1(ty), r: 30, rounds: M.heRounds, ammo: 'he' });
}

export function aiStep(s, ctx, dt) {
  const A = s.ai; if (!A || s.winner || !s.invasion) return;
  if ((A.t -= dt) > 0) return; A.t = AI.think;
  A.danger ||= []; A.dead ||= []; A.arty ||= { he: -1e9, smoke: -1e9, refill: 0 }; A.fan ||= 0;
  const prep = s.invasion.prep || 0, m = musterOf(s, A.team);
  if (!A.wave) { if (s.time >= prep - AI.lead) buyWave(s, ctx, AI.first); return; }
  if (inPrep(s)) return;
  markDanger(s, A);
  const squads = A.squads.map(id => s.squads.find(q => q.id === id)).filter(q => q && alive(s, q).length);
  A.squads = squads.map(q => q.id);
  const men = squads.reduce((a, q) => a + alive(s, q).length, 0);
  if (m && men < A.bought * AI.again && s.time - A.last >= AI.gap) {
    const tank = squads.some(q => q.kind === 'tank');
    buyWave(s, ctx, [...(!tank && m.money >= cost('tank') + 3 * cost('rifle') ? ['tank'] : []), ...AI.next]);
  }
  const zone = s.inv.cur, o = s.invasion.objectives[zone]; if (!o) return;
  // Slow the vehicle when it gets ahead of the infantry. It can catch
  // up again after a long road detour, and never has to wait indefinitely.
  const goal = o.drop || o;
  const distance = u => Math.hypot(goal.x - u.x, goal.y - u.y);
  const units = s.units.filter(u => u.alive && u.team === A.team && !u.mounted);
  const nearest = units.reduce((d, u) => u.kind ? d : Math.min(d, distance(u)), Infinity);
  for (const v of units) if (v.kind === 'tank') {
    const lead = nearest - distance(v);
    v.convoyLimit = !Number.isFinite(nearest) || lead < -55 ? null : lead > 45 ? 0.7 : 1.8;
  }
  const live = A.squads.map(id => s.squads.find(g => g.id === id));
  plan(s, ctx, A, o, zone, live.filter(q => q.kind !== 'tank' && q.kind !== 'mortar'));
  for (const q of live) {
    if (q.kind === 'mortar') { mortarStep(s, ctx, A, q, o, live); continue; }
    if (q.kind !== 'tank') { squadStep(s, ctx, A, q, o, zone); continue; }
    // The tank: straight for the objective's drop point, at the infantry's pace.
    const mem = alive(s, q); if (!mem.length) continue;
    const c = centre(mem), moving = mem.some(u => (u.path && u.path.length) || (u.order && u.order.kind === 'move'));
    const g = q.ai, near = Math.hypot(c[0] - o.x, c[1] - o.y) < AI.approach;
    if (!g || g.zone !== zone || (!moving && !mem.some(u => inZone(o, u.x, u.y)) && s.time - g.t > 6)) {
      const [x, y] = spotIn(s, ctx, o, true);
      const spot = nearestVehicleSpot(ctx.terrain, x, y, 80) || [x, y];
      q.ai = { zone, x: spot[0], y: spot[1], t: s.time, tries: (g && g.zone === zone ? g.tries || 0 : 0) + 1 };
      applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [String(q.id)], x: spot[0], y: spot[1], mode: near ? 'normal' : 'hurry' });
      continue;
    }
    if (near && q.mode === 'hurry') applyCommand(s, ctx, { team: A.team, type: 'pace', groups: [String(q.id)], mode: 'normal' });
  }
}
