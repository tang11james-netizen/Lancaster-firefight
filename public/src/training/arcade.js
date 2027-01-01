// Rules of the desert launcher arcade: an invented tank, invented rockets and an invented unit of distance, the hop.
// Every number here is made up so that the game and its ring sight are easy to read. None of it describes a real weapon.
export const TANK = { long: 4, tall: 1.5 }, EYE = 2.4, NEAR = 20, FAR = 80, TANKS = 10, TRIES = 3;   // sizes and eye height in hops, distances in hops
const PACE = 2.4;   // how fast a tank drives, hops per second
// Ring n fits round a tank exactly `hops` away. A rocket's colour is also the ring that leads a moving tank for it.
export const RINGS = [{ hops: 20, color: '#ffda35' }, { hops: 40, color: '#5da7ff' }, { hops: 60, color: '#ff524c' }, { hops: 80, color: '#a4ff4d' }];
export const ringSize = hops => TANK.long / 2 / hops;   // radius in radians
const rocket = (name, symbol, hops, bend, splash, points, words) => ({ name, symbol, hops, bend, splash, points, words, color: RINGS.find(r => r.hops === hops).color, speed: PACE / ringSize(hops) });
// bend: how far the path turns down, radians per hop; splash: how far the pop reaches, hops.
export const ROCKETS = {
  comet: rocket('Comet', '◆', 60, 0.0011, 0.3, 10, 'Fastest and flattest, with a small pop. It forgives a poor distance.'),
  firefly: rocket('Firefly', '✦', 40, 0.002, 0.6, 12, 'Medium speed, medium drop, medium pop.'),
  bumble: rocket('Bumblebee', '●', 20, 0.0034, 1.2, 15, 'Slow, flies in a high curve and makes a big pop. It needs a good distance.'),
};

// Where the tank's middle is, hops to the right of straight ahead, after t seconds; dir is the way it drives then.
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
// Setting a distance tips the launcher up by itself, so the rocket comes down through the star exactly that far away.
export const rise = (r, guess, d) => r.bend * (guess - d);
export const path = (shot, d) => ({ az: shot.az, el: shot.el + rise(shot.rocket, shot.guess, d) - 1.5 / d * Math.max(0, 1 - d / 12) });

// Flies a shot fired at time t0 and says how it ends: hit, near (the pop reaches the tank), short, over or wide.
export function fly(shot, tank, t0) {
  const { rocket: r } = shot, D = tank.range, at = d => path(shot, d).el * d, when = d => d / r.speed;
  const dx = shot.az * D - tankAt(tank, t0 + when(D)).x, dz = at(D) + EYE - TANK.tall / 2;
  const outX = Math.max(0, Math.abs(dx) - TANK.long / 2), outZ = Math.max(0, Math.abs(dz) - TANK.tall / 2), miss = Math.hypot(outX, outZ);
  if (miss <= r.splash) return { kind: miss ? 'near' : 'hit', d: D, time: when(D), dx, dz };
  let d = 12; while (d < 200 && at(d) > -EYE) d += 0.25;
  return { kind: outX > outZ ? 'wide' : dz < 0 ? 'short' : 'over', d, time: when(d), dx, dz };
}
export const rangePoints = (guess, range) => Math.max(0, 10 - Math.ceil(Math.max(0, Math.abs(guess - range) - 2) / 2));
export const hitPoints = (kind, r) => kind === 'hit' ? r.points : kind === 'near' ? Math.ceil(r.points / 2) : 0;
export function advice(end, shot, tank) {   // one hint after a miss
  const off = shot.guess - tank.range;
  if (end.kind === 'wide') return tank.moving ? `It passed the tank on the ${end.dx > 0 ? 'right' : 'left'}. Put the tank on the ${shot.rocket.name} ring, driving towards the star.` : `It passed on the ${end.dx > 0 ? 'right' : 'left'}. Put the star on the middle of the tank.`;
  const low = end.kind === 'short';
  if (low ? off < -2 : off > 2) return low ? 'It fell short. Set a bigger distance.' : 'It flew over. Set a smaller distance.';
  return low ? 'It fell short. Aim the star higher.' : 'It flew over. Aim the star lower.';
}
