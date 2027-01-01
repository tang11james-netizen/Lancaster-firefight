// Screen-space arcade game. Depth only controls sprite size and placement.
export const TANK = { long: 4, tall: 1.5 }, EYE = 2.4, NEAR = 20, FAR = 80, TANKS = 10, TRIES = 3;
const PACE = 2.4;
export const ringSize = depth => TANK.long / 2 / depth;
export const ROCKETS = {
  comet: { name:'Comet', symbol:'◆', color:'#ff524c', points:10, duration:.55, margin:.55 },
  firefly: { name:'Firefly', symbol:'✦', color:'#5da7ff', points:12, duration:.68, margin:.3 },
  bumble: { name:'Bumblebee', symbol:'●', color:'#ffda35', points:15, duration:.8, margin:.1 }
};
export function tankAt(tank, t) {
  if (!tank.moving) return { x: tank.x, dir: tank.dir };
  const w = tank.span * 2, from = tank.dir > 0 ? tank.x + tank.span : w * 2 - tank.x - tank.span, p = (from + PACE * t) % (w * 2);   // to and fro
  return p < w ? { x: p - tank.span, dir: 1 } : { x: w * 2 - p - tank.span, dir: -1 };
}
export function nextTank(half, count, last, rnd = Math.random) {
  const moving = count >= 2 && rnd() < 0.5, from = moving ? 35 : NEAR; let range;
  do range = from + Math.floor(rnd() * (FAR - from + 1)); while (last && Math.abs(range - last.range) < 8);
  const span = Math.max(0.5, Math.min(half - ringSize(range), 0.24) * range);
  return { range, moving, span, x: (rnd() * 2 - 1) * span, dir: rnd() < 0.5 ? -1 : 1 };
}

// Compare the cursor and toy sprite on the frame the player pressed Launch.
export function overlaps(cursor, tank, position, type) {
  const dx = cursor.az * tank.range - position.x;
  const dy = cursor.el * tank.range + EYE - TANK.tall / 2;
  return Math.abs(dx) <= TANK.long / 2 + type.margin && Math.abs(dy) <= TANK.tall / 2 + type.margin;
}
