// The CH-47 Chinook (Dec 17, Yusuf): a helicopter bought at the army base for £50M. It flies straight to where it is
// sent at up to 300 km/h, over everything, and lands on the nearest clear open ground. Inside: 33 seats for soldiers
// (besides the 2 pilots and the 2 door gunners), 6 crates in the cabin and 2 more slung underneath. Crates take no
// seats. It is a "truck" to the rest of the game (kind 'truck', heli: true), so boarding, unloading, crates and the
// Resupply menu work the same; only the driving is different.
// A sling can carry one L118 instead of an external crate. Its crew travel in cabin seats.
import { T, CELL } from './terrain.js';

export const HELI = { name: 'CH-47 Chinook', seats: 33, crates: 6, sling: 2, speed: 300 / 3.6, accel: 4, climb: 8, cruise: 60, lift: 12, turn: 0.8,
  len: 30, wid: 3.8, rotor: 9.1, boardR: 10, ramp: 9, clear: 10, apart: 32, armour: 0.35, eye: 2.5 };
// Local offsets behind the cockpit. Canvas +Y points to the right of the nose.
export const DOOR={forward:4.5,out:1.85,barrel:2.1};
export function doorPosition(h,side) {
  const c=Math.cos(h.facing), s=Math.sin(h.facing);
  return [h.x+c*DOOR.forward-s*side*DOOR.out,h.y+s*DOOR.forward+c*side*DOOR.out];
}
export const aloft = u => (u?.alt || 0) > 2;
export const crateSlots = v => v.heli ? HELI.crates + HELI.sling - (v.slings?.length || 0) : 3;

const wrapA = a => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };

// Clear ground for the rotors: open ground or road (no buildings, water, woods, trees, fences) for HELI.clear
// metres round the centre, off any bridge, and away from other landed helicopters.
export function clearGround(terrain, x, y) {
  const [cx, cy] = terrain.toCell(x, y), R = Math.ceil(HELI.clear / CELL);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    if (dx * dx + dy * dy > R * R) continue;
    const nx = cx + dx, ny = cy + dy; if (!terrain.inside(nx, ny)) return false;
    const i = ny * terrain.w + nx, t = terrain.type[i];
    if (t !== T.OPEN && t !== T.ROAD) return false;
    if (terrain.deckId && terrain.deckId[i] >= 0) return false;
  }
  return true;
}
export function landingSpot(state, terrain, x, y, self = null, maxR = 400, allowed = null) {
  const others = state.units.filter(u => u.alive && u.heli && u !== self && (!aloft(u) || u.order?.fly));
  const taken = (px, py) => others.some(o => Math.hypot(o.x - px, o.y - py) < HELI.apart || (o.order && o.path?.length && Math.hypot(o.path[0][0] - px, o.path[0][1] - py) < HELI.apart));
  const ok = (px, py) => clearGround(terrain, px, py) && !taken(px, py) && (!allowed || allowed(px, py));
  if (ok(x, y)) return [x, y];
  for (let r = CELL; r <= maxR; r += CELL) { const n = Math.max(8, Math.round(2 * Math.PI * r / CELL));
    let best = null, bd = Infinity;
    for (let k = 0; k < n; k++) { const a = k * 2 * Math.PI / n, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (ok(px, py)) { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = [px, py]; } } }
    if (best) return best; }
  return null;
}
// Flying: lift off, turn towards the landing spot, speed up to 300 km/h (slowing in time to stop over it), come down,
// then turn to face the way it was told. Sent nowhere while in the air: it lands at the nearest clear ground.
export function heliMove(state, ctx, u, dt) {
  u.sup = 0; u.morale = 100; u.broken = false; u.layer = 0; u.alt = u.alt || 0;
  if (!u.order && u.alt > 0) {
    const sp = landingSpot(state, ctx.terrain, u.x, u.y, u);
    if (sp) { u.order = { kind: 'move', x: sp[0], y: sp[1], building: null, floor: 0, face: u.facing, mode: 'normal', fly: true }; u.path = [[sp[0], sp[1], 0]]; }
  }
  const o = u.order;
  if (!o) { u.speed = 0; return; }
  if (u.path.length) {
    const [px, py] = u.path[0], dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
    if (u.alt < HELI.cruise) u.alt = Math.min(HELI.cruise, u.alt + HELI.climb * dt);
    if (d < 0.5 && (u.speed || 0) < 1) { u.x = px; u.y = py; u.speed = 0; u.path = []; return; }
    if (u.alt < HELI.lift) { u.speed = 0; return; }   // clear of the ground before it moves off
    const goal = Math.atan2(dy, dx), off = wrapA(goal - u.facing), turn = Math.sign(off) * Math.min(Math.abs(off), HELI.turn * dt);
    u.facing = wrapA(u.facing + turn);
    let vmax = Math.min(HELI.speed, Math.sqrt(2 * HELI.accel * Math.max(0, d - 0.3)));
    if (Math.abs(off) > 0.6) vmax = Math.min(vmax, 8);   // turns on the spot (nearly) before it speeds off
    u.speed = (u.speed || 0) + Math.max(-HELI.accel * 1.5 * dt, Math.min(HELI.accel * dt, vmax - (u.speed || 0)));
    const s = Math.min(d, u.speed * dt), m = Math.atan2(dy, dx);   // flies along the line to the spot, the nose follows
    u.x += Math.cos(m) * s; u.y += Math.sin(m) * s;
    return;
  }
  u.speed = 0;
  if (u.alt > 0) { u.alt = Math.max(0, u.alt - HELI.climb * dt); return; }
  if (!Number.isFinite(o.face)) { u.order = null; return; }
  const off = wrapA(o.face - u.facing), turn = Math.sign(off) * Math.min(Math.abs(off), HELI.turn * 0.5 * dt);
  u.facing = wrapA(u.facing + turn);
  if (Math.abs(off - turn) < 0.01) u.order = null;
}
