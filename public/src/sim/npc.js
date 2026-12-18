// NPC behaviour shared by both sides (Dec 17, Yusuf): difficulty, behaviour parameters, every soldier's own state
// machine, reloading, steady aim, position reservation and keeping fire off friends.
//
// How the AI is layered:
//   wave commander (redai.js aiStep: buys, picks the objective)
//     -> squad controller (redai.js squadStep: support group + movement group, an HMG team attached)
//       -> group orders (squadMove / focus / smoke through applyCommand, the same commands a player gives)
//         -> each soldier's finite-state machine (below: fsmStep), which the game loop acts on
// Defenders (nodes.js) use the same soldier state machine, with nodes at windows, doors and inside the house.
// Movement uses the game's walking grid (terrain.js findPath: A* over 2 m cells, floors, stairs, doors and bridge
// decks), which does the job a navmesh would.

// Difficulty (lobby): how well the computer's men shoot, how fast they react and think, how patient they are.
export const LEVELS = {
  easy:   { name: 'Easy',   aim: 0.75, react: 1.5, think: 3,   quiet: 7, hmg: false },
  normal: { name: 'Normal', aim: 1,    react: 1,   think: 2,   quiet: 5, hmg: true },
  hard:   { name: 'Hard',   aim: 1.2,  react: 0.7, think: 1.5, quiet: 4, hmg: true },
};
// Behaviour parameters (all my picks; change them here).
export const NPC = {
  steady: { after: 1.5, aim: 1.3 },   // standing still this long (s): aim this much better
  reserve: 1.4,                       // metres: no two men are sent to stand closer than this
  friend: 1.3,                        // metres: a friend this close to the line of fire blocks the shot
  every: 10,                          // ticks between state-machine updates (2 a second)
  cover: { sup: 60, calm: 25, back: 5 },                 // defenders: duck away from the window above sup, back after calm for back s
  relocate: { blind: 8, gap: 12, arc: 1.1 },              // defenders: no target for blind s, move at most every gap s to a window facing within arc rad
};
export const level = s => LEVELS[s.aiLevel] || LEVELS.normal;
const aiTeam = (s, u) => (s.ai && u.team === s.ai.team) || (s.defenderAI && u.team === s.defenderAI.team);
export const aimMult = (s, u) => aiTeam(s, u) ? level(s).aim : 1;
export const reactMult = (s, u) => aiTeam(s, u) ? level(s).react : 1;

// --- Reloading. Every weapon has a magazine (or belt): when it runs dry the man reloads before he fires again. ---
export const MAGS = { rifle: [30, 2.5], carbine: [30, 2.5], smg: [30, 2.5], lmg: [100, 6], m249: [200, 7], m240: [100, 7], hmg: [100, 8], dmr: [20, 3], sniper: [5, 3.5] };
export function reloading(s, u) {
  const M = MAGS[u.weapon]; if (!M || u.kind) return false;
  if (u.reloadUntil > s.time) return true;
  if (u.reloadUntil) { u.reloadUntil = 0; u.mag = Math.min(M[0], u.ammo); }
  if (u.mag == null) u.mag = Math.min(M[0], u.ammo);
  if (u.mag <= 0 && u.ammo > 0) { u.reloadStart=s.time; u.reloadUntil = s.time + M[1] * (1 + (u.sup || 0) / 200); return true; }
  return false;
}
export function spend(u,n) {
  if (MAGS[u.weapon] && u.mag!=null) {
    n=Math.min(n,u.mag);
    u.mag-=n;
  }
  return n;
}

// Aim: steadier the longer he has stood still.
export function steadyAim(s, u) {
  if (u.path && u.path.length) { u.stillSince = null; return 1; }
  u.stillSince ??= s.time;
  return s.time - u.stillSince >= NPC.steady.after ? NPC.steady.aim : 1;
}

// Would a shot from u towards (x, y) pass close to one of his own side? (No firing through friends.)
export function friendInLine(alive, u, x, y) {
  const dx = x - u.x, dy = y - u.y, L = Math.hypot(dx, dy); if (L < 3) return false;
  for (const f of alive) {
    if (f === u || !f.alive || f.team !== u.team || f.mounted || f.kind === 'truck' || f.heli) continue;
    const t = ((f.x - u.x) * dx + (f.y - u.y) * dy) / (L * L); if (t <= 0 || t >= 1) continue;
    if (t * L < 2) continue;   // right beside him: shoulder to shoulder
    if (Math.abs((f.x - u.x) * dy - (f.y - u.y) * dx) / L < NPC.friend && Math.abs((f.layer || 0) - (u.layer || 0)) < 1 && (f.floor || 0) === (u.floor || 0)) return true;
  }
  return false;
}

// Position reservation: a spot nobody else of his side stands on or is walking to. Nudges the point round in a
// small spiral until it is clear (the caller checks it is walkable).
export function claimed(s, u, x, y, ok, floor = 0, gap = NPC.reserve, unassigned = null) {
  const busy = (px, py) => s.units.some(o => o !== u && !unassigned?.has(o) && o.alive && o.team === u.team && !o.kind && !o.mounted &&
    ((o.order && o.order.kind === 'move' && (o.order.floor || 0) === floor && Math.hypot(o.order.x - px, o.order.y - py) < gap) ||
     (!o.path?.length && !o.order && (o.floor || 0) === floor && Math.hypot(o.x - px, o.y - py) < gap)));
  if (!busy(x, y)) return [x, y];
  for (let r = gap; r <= gap * 4; r += gap * 0.7)
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + r, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (ok(px, py) && !busy(px, py)) return [px, py]; }
  return [x, y];
}

// --- Each soldier's state machine. The game loop does the shooting and walking; this decides which state he is in,
// remembers since when, and the squad controllers and defender nodes act on it.
// States: broken, pinned, reload, cover, relocate, bound, move, assault, suppress, engage, hold, idle.
export const STATES = ['broken', 'pinned', 'reload', 'cover', 'relocate', 'bound', 'move', 'assault', 'suppress', 'engage', 'hold', 'idle'];
export function fsmStep(s, u) {
  if (u.kind || u.mounted) return;
  const moving = u.path && u.path.length;
  let st;
  if (u.broken) st = 'broken';
  else if (u.sup >= 65 && !moving) st = 'pinned';
  else if (u.reloadUntil > s.time) st = 'reload';
  else if (u.hide || u.order?.kind === 'cover' || u.node?.cover) st = 'cover';
  else if (u.response && !u.order?.reacting) st=u.response.mode;
  else if (moving && u.node) st = 'relocate';
  else if (moving) st = u.npcRole === 'movement' ? 'bound' : u.npcRole === 'assault' ? 'assault' : 'move';
  else if (u.supActive || u.areaUntil > s.time) st = 'suppress';
  else if (u.targetId != null) st = 'engage';
  else if (u.area || u.npcRole) st = 'hold';
  else st = 'idle';
  const f = u.fsm || (u.fsm = { s: st, t: s.time });
  if (f.s !== st) { f.prev = f.s; f.s = st; f.t = s.time; }
  const d = u.order && Number.isFinite(u.order.x) ? [Math.round(u.order.x), Math.round(u.order.y)] : null;
  f.role = u.npcRole || (u.area ? 'defend' : null); f.dest = d;
}
