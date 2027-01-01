// Checks the training mode: targets, marks, scoring, words, and how the bullets fly.
import assert from 'assert';
import { GUNS, onLine, shoot } from '../public/src/training/ballistics.js';
import { TARGET, DROP, BARS, wide, nextTarget, inView, judge, tell, tellPso, FINDER, points, group, tellGroup, place, NEAREST, FURTHEST, STEP } from '../public/src/training/range.js';

// Every range gets a fair share of targets, always in full view and inside the screen, on phones and wide screens.
for (const half of [0.13, 0.27, 0.4]) {
  const seen = new Map(); let last = null;
  for (let i = 0; i < 3000; i++) {
    const t = nextTarget(half, last);
    assert(t.range >= NEAREST && t.range <= FURTHEST && t.range % STEP === 0); assert(Math.abs(t.az) <= half); assert(inView(t.az, t.range));
    if (last) assert.notStrictEqual(t.range, last.range);
    seen.set(t.range, (seen.get(t.range) || 0) + 1); last = t;
  }
  assert.strictEqual(seen.size, 15, `half width ${half}: only ${[...seen.keys()]}`);
  assert(Math.min(...seen.values()) > 40, `half width ${half}: a range is too rare ${JSON.stringify([...seen])}`);
}
// The width rule the lesson teaches.
for (const b of BARS) assert(Math.abs(wide(b) * b - TARGET.w) < 1e-9);
assert(Math.abs(wide(100) / wide(300) - 3) < 1e-9); assert(Math.abs(wide(150) / wide(300) - 2) < 1e-9); assert(Math.abs(wide(200) / wide(300) - 1.5) < 1e-9);
for (let r = 200; r <= 800; r += 100) assert(DROP[r] > DROP[r - 100]);
assert(place(0, 800).foot > place(0, 100).foot);   // further targets stand higher in the view

assert.deepStrictEqual(judge(600, 600), { off: 0, miss: 0, grade: 'Spot on', where: 'exactly right' });
assert.strictEqual(judge(550, 600).where, '50 m too near'); assert.strictEqual(judge(700, 600).where, '100 m too far'); assert.strictEqual(judge(300, 800).grade, 'Not this time');
for (let r = NEAREST; r <= FURTHEST; r += STEP) assert(/^At \d+ m the target is [a-z][^{}]*\.$/.test(tell(r)) && !/undefined|9 bar/.test(tell(r)), tell(r));

// --- Shooting ---
const near = (a, b, d, what) => assert(Math.abs(a - b) <= d, `${what}: ${a} should be within ${d} of ${b}`);
// The AK's published speeds (Soviet table for 57-N-231).
Object.entries({ 100: 624, 200: 539, 300: 462, 400: 395, 500: 342, 600: 303, 700: 282, 800: 268 }).forEach(([d, v]) => near(onLine(GUNS.ak, 300, +d).v, v, 14, `AK speed at ${d} m`));
// M855 from an M4 falls onto Trijicon's own marks.
for (const d of [200, 300, 400, 500, 600, 700, 800]) near(-onLine(GUNS.m4, 100, d).y / d * 1000, DROP[d], 0.12, `ACOG mark at ${d} m`);
for (const z of [100, 400, 800, 1000]) near(onLine(GUNS.ak, z, z).y, 0, 0.005, `PSO-1 drum at ${z} m`);
near(onLine(GUNS.ak, 300, 150).y, 0.29, 0.05, 'AK rise with the 300 m setting');
assert(onLine(GUNS.ak, 300, 500).t > onLine(GUNS.m4, 100, 500).t);
// The spread grows with range and is centred on the aim.
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const [gun, zero, d] of [[GUNS.m4, 100, 100], [GUNS.ak, 300, 300], [GUNS.ak, 800, 800]]) {
  const s = Array.from({ length: 400 }, () => shoot(gun, zero, rnd)(d)), mean = k => s.reduce((t, p) => t + p[k], 0) / s.length, sd = k => Math.sqrt(s.reduce((t, p) => t + (p[k] - mean(k)) ** 2, 0) / s.length);
  near(mean('up'), 0, d * 0.0001, 'mean height'); near(mean('side'), 0, d * 0.0001, 'mean side'); near(sd('side') / d, gun.spread[1], 0.00006, 'sideways spread'); assert(sd('up') / d >= gun.spread[0] * 0.88);
}
assert.strictEqual(points(148, 350), 10); assert.strictEqual(points(100, 300), 9); assert.strictEqual(points(60, 240), 8); assert.strictEqual(points(150, 30), 7);
const gr = group([{ x: 0.1, y: -0.2, score: 8 }, { x: 0.1, y: -0.1, score: 0 }]); assert.strictEqual(gr.hits, 1); near(gr.size, 0.1, 1e-9, 'group size'); assert.strictEqual(tellGroup(gr), 'The middle of your group is 15 cm low and 10 cm to the right. The shots spread over 10 cm.');
for (let r = NEAREST; r <= FURTHEST; r += STEP) assert(!/undefined|NaN/.test(tellPso(r)));
for (const r of [200, 400, 600, 800, 1000]) near(FINDER.up(r) * r, 1700, 1e-6, 'rangefinder curve');
console.log('Training checks passed.');
