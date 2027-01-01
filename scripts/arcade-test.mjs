// Checks the desert launcher arcade: its tanks, its ring sight against its rockets, and its points.
import assert from 'assert';
import { TANK, NEAR, FAR, RINGS, ROCKETS, ringSize, tankAt, nextTank, fly, rangePoints, hitPoints, advice } from '../public/src/training/arcade.js';
const middle = D => (TANK.tall / 2 - 2.4) / D;
// Each ring fits round the tank at its own distance.
for (const r of RINGS) assert(Math.abs(ringSize(r.hops) * r.hops * 2 - TANK.long) < 1e-9);
for (const r of Object.values(ROCKETS)) for (let D = NEAR; D <= FAR; D++) {
  // Star on a standing tank with the right distance, or the tank led on the rocket's ring: always a direct hit.
  const still = { range: D, moving: false, x: 1, dir: 1 }, shot = { rocket: r, guess: D, az: 1 / D, el: middle(D) };
  assert.strictEqual(fly(shot, still, 0).kind, 'hit', `${r.name} at ${D}`);
  for (const dir of [1, -1]) { const t = { range: D, moving: true, x: 0, dir, span: 50 }, led = { ...shot, az: dir * ringSize(r.hops) }, end = fly(led, t, 0); assert.strictEqual(end.kind, 'hit'); assert(Math.abs(end.dx) < 1e-6, 'the ring leads exactly'); }
  // Badly wrong distances miss on the side the hint says, and the hint helps.
  for (const off of [-35, 35]) { const s = { ...shot, guess: D + off }, e = fly(s, still, 0); if (e.kind === 'hit' || e.kind === 'near') { assert(r !== ROCKETS.bumble); continue; } assert.strictEqual(e.kind, off < 0 ? 'short' : 'over'); assert(advice(e, s, still).includes(off < 0 ? 'bigger' : 'smaller')); }
}
// Without leading, a driving tank is missed from far away by every rocket.
for (const r of Object.values(ROCKETS)) assert.strictEqual(fly({ rocket: r, guess: 75, az: 0, el: middle(75) }, { range: 75, moving: true, x: 0, dir: 1, span: 50 }, 0).kind, 'wide');
// The slower the rocket, the closer the distance has to be.
const slack = r => { let n = 0; while (fly({ rocket: r, guess: 60 + n, az: 0, el: middle(60) }, { range: 60, moving: false, x: 0, dir: 1 }, 0).kind !== 'over') n++; return n; };
assert(slack(ROCKETS.comet) > slack(ROCKETS.firefly) && slack(ROCKETS.firefly) > slack(ROCKETS.bumble) && slack(ROCKETS.bumble) > 4, 'slack ' + Object.values(ROCKETS).map(slack));
// Tanks stay whole on the screen, standing or driving, and do not repeat a distance.
for (const half of [0.166, 0.3, 0.6]) { let last = null, moving = 0; for (let i = 0; i < 2000; i++) { const t = nextTank(half, i, last); assert(t.range >= NEAR && t.range <= FAR); if (last) assert(Math.abs(t.range - last.range) >= 8); if (i < 2) assert(!t.moving); moving += t.moving; for (let s = 0; s < 40; s += 1.7) { const { x, dir } = tankAt(t, s); assert(Math.abs(x) <= t.span + 1e-9 && Math.abs(dir) === 1); assert((Math.abs(x) + 2) / t.range <= half + 0.006, `off screen at ${t.range}`); } last = t; } assert(moving > 800 && moving < 1200); }
const t0 = { range: 50, moving: true, x: 2, dir: -1, span: 5 }; assert.deepStrictEqual(tankAt(t0, 0), { x: 2, dir: -1 }); assert(Math.abs(tankAt(t0, 1).x + 0.4) < 1e-9);
for (const [g, p] of [[50, 10], [52, 10], [53, 9], [46, 9], [45, 8], [80, 0]]) assert.strictEqual(rangePoints(g, 50), p);
assert.strictEqual(hitPoints('hit', ROCKETS.bumble), 15); assert.strictEqual(hitPoints('near', ROCKETS.bumble), 8); assert.strictEqual(hitPoints('over', ROCKETS.comet), 0);
console.log('Arcade checks passed.', Object.values(ROCKETS).map(r => `${r.name} slack ${slack(r)}`).join(', '));
