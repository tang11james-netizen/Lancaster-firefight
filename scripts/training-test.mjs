// Checks the training mode: targets, marks, scoring, words, and how the bullets fly.
import assert from 'assert';
import { GUNS, CHEVRONS, onLine, shoot, hold, incoming, chevronRange, chevronWords, dotWords } from '../public/src/training/ballistics.js';
import { TARGET, LEVELS, DROP, BARS, wide, shape, reading, nextTarget, inView, judge, tell, tellPso, tellFlash, tellHolo, HOLO, gapRange, share, pointsAt, FINDER, RUN, clockText, betterRun, rangePoints, points, group, tellGroup, place, STEP } from '../public/src/training/range.js';

// Every range gets a fair share of targets, always in full view and near the middle, on phones and wide screens.
for (const [name, level] of Object.entries(LEVELS).filter(([, l]) => !l.lesson)) for (const half of [0.08, 0.15, 0.25]) {
  const seen = new Map(), all = new Set(), poses = { stand: 0, crouch: 0 }, span = level.max - level.min; let recent = [];
  for (let i = 0; i < 1000; i++) {
    const t = nextTarget(half, recent, level);
    assert(t.range >= level.min && t.range <= level.max && t.range % STEP === 0); assert(Math.abs(t.az) <= half); assert(inView(t.az, t.range)); assert.strictEqual(t.real, level.real || t.pose === 'crouch');
    recent.forEach((m, k) => assert(Math.abs(t.range - m.range) >= span * (k ? 0.08 : 0.2) - 1e-9));
    const k = Math.min(level.max - 100, Math.floor(t.range / 100) * 100); seen.set(k, (seen.get(k) || 0) + 1); all.add(t.range); poses[t.pose]++; recent = [t, ...recent].slice(0, 3);
  }
  assert.strictEqual(seen.size, span / 100); assert(Math.min(...seen.values()) > 1000 / seen.size / 4, `${name}, half width ${half}: a range is too rare ${JSON.stringify([...seen])}`);
  assert(all.size > span / STEP * 0.8, `${name}, half width ${half}: only ${all.size} ranges`); assert(Math.min(poses.stand, poses.crouch) > 380);
}
// Crouching: same shoulders, and the PSO-1 reads about half as far again.
for (const r of [200, 400, 600]) assert(Math.abs(reading(place(0, r, 'crouch')) - r * 1.5) < r * 0.01);
assert.strictEqual(reading(place(0, 600, 'stand', true)), 600);
// The white paper is measured from its own bottom edge, 1.14 m below the top, not from the foot of its posts.
for (const r of [200, 400, 600]) { assert(Math.abs(reading(place(0, r)) - r * 1.5) < r * 0.01); assert.strictEqual(share(place(0, r)), share(place(0, r, 'crouch'))); }
assert(/bottom edge.* at about 6\. .*becomes 400 m/.test(tellPso(place(0, 400)))); assert(/nearer than about 130 m/.test(tellPso(place(0, 100)))); assert(/further than 670 m/.test(tellPso(place(0, 800)))); assert(/bottom edge of the white paper on the dot/.test(tellHolo(place(0, 200))));
assert(/^Stood on the lower line/.test(tellPso(place(0, 400, 'stand', true)))); assert(/the feet on the dot/.test(tellHolo(place(0, 200, 'crouch'))));
 assert(Math.abs(shape(place(0, 600, 'crouch')).w - shape(place(0, 600, 'stand', true)).w) < 0.05);
for (const pose of ['stand', 'crouch']) { const s = shape(place(0, 300, pose)); assert(Math.abs(s.clear + s.h - (pose === 'stand' ? 1.7 : 1.14)) < 1e-9); }
// The width rule the lesson teaches.
for (const b of BARS) assert(Math.abs(wide(b) * b - TARGET.w) < 1e-9);
assert(Math.abs(wide(100) / wide(300) - 3) < 1e-9); assert(Math.abs(wide(150) / wide(300) - 2) < 1e-9); assert(Math.abs(wide(200) / wide(300) - 1.5) < 1e-9);
for (let r = 200; r <= 800; r += 100) assert(DROP[r] > DROP[r - 100]);
assert(place(0, 800).base > place(0, 100).base);   // further targets stand higher in the view

assert.deepStrictEqual(judge(600, 600), { off: 0, miss: 0, grade: 'Spot on', where: 'exactly right' });
assert.strictEqual(judge(550, 600).where, '50 m too near'); assert.strictEqual(judge(700, 600).where, '100 m too far'); assert.strictEqual(judge(300, 800).grade, 'Not this time');
for (let r = 100; r <= 1200; r += STEP) assert(/^At \d+ m the (target is|shoulders are) [a-z][^{}]*\.$/.test(tell(r)) && !/undefined|9 bar/.test(tell(r)), tell(r));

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
for (let r = 100; r <= 1200; r += STEP) for (const pose of ['stand', 'crouch']) for (const real of [false, true]) assert(!/undefined|NaN/.test(tellPso(place(0, r, pose, real)) + tellFlash(r)));
for (const r of [200, 400, 600, 800, 1000]) near(FINDER.up(r) * r, 1700, 1e-6, 'rangefinder curve');
// Far shots and the hidden shooter.
assert.deepStrictEqual(hold(GUNS.ak, 800), { zero: 800, below: 0 }); assert.strictEqual(hold(GUNS.ak, 1200).zero, 1000); assert.strictEqual(hold(GUNS.ak, 840).zero, 800);
for (const [gun, d] of [[GUNS.ak, 430], [GUNS.ak, 840], [GUNS.ak, 1100], [GUNS.ak, 1200], [GUNS.m4, 900], [GUNS.m4, 1200]]) { const h = hold(gun, d); near(h.below * d + onLine(gun, h.zero, d).y, 0, 1e-6, 'far hold'); assert(h.below > 0 && h.below < 0.03); }
near(hold(GUNS.ak, 1100).below * 1000, 7, 1.5, 'second chevron'); near(hold(GUNS.ak, 1200).below * 1000, 11.3, 1.5, 'lowest chevron');
for (let r = 600; r <= 1200; r += 50) { const i = incoming(r); assert(i.pass < i.bang); near(i.bang * 340, r, 2, 'flash to bang'); }
assert(incoming(600).crack && !incoming(1200).crack);
assert.strictEqual(pointsAt(0), 10); assert.strictEqual(pointsAt(0.5), 7);
// The chosen pose is always kept, and each chevron is right at its own range.
for (const pose of ['stand', 'crouch']) for (let i = 0; i < 100; i++) assert.strictEqual(nextTarget(0.2, [], LEVELS.hard, Math.random, pose).pose, pose);
for (const zero of [400, 1000]) for (const n of [1, 2, 3]) { const r = chevronRange(GUNS.ak, zero, n); assert(r > zero); near(-onLine(GUNS.ak, zero, r).y / r * 1000, CHEVRONS[n], 0.05, 'chevron'); for (const half of [0.08, 0.25]) assert(inView(nextTarget(half, [], { min: r, max: r, real: true }).az, r)); }
assert.strictEqual(chevronWords(7.2), 'on the third chevron'); assert.strictEqual(chevronWords(5.9), 'between the second and third chevrons'); assert.strictEqual(chevronWords(12.4), 'just below the lowest chevron');
// The holographic sight: the gap from dot to ring, the guide's pictures, its nearer targets, and where its bullets go.
near(HOLO.ring, 9.89, 0.01, 'half of 68 minutes'); near(HOLO.tick * 3, HOLO.ring, 0.15, 'a tick is a third of the gap');
assert.strictEqual(gapRange(place(0, 100, 'stand', true)), 170); assert.strictEqual(gapRange(place(0, 100, 'crouch')), 120);
for (const [pose, r, s] of [['stand', 90, 2], ['stand', 170, 1], ['stand', 340, 1 / 2], ['stand', 510, 1 / 3], ['crouch', 60, 2], ['crouch', 120, 1], ['crouch', 230, 1 / 2], ['crouch', 350, 1 / 3]]) near(share(place(0, r, pose, true)) / s, 1, 0.05, `${pose} at ${r} m`);
for (let r = 50; r <= 600; r += STEP) for (const pose of ['stand', 'crouch']) assert(!/undefined|NaN/.test(tellHolo(place(0, r, pose)) + dotWords(GUNS.holo, r)));
for (let r = 50; r <= 200; r += 10) assert.strictEqual(dotWords(GUNS.holo, r), 'on the middle of the chest');
assert.strictEqual(dotWords(GUNS.holo, 300), '30 cm above the middle of the chest'); assert.strictEqual(dotWords(GUNS.holo, 400), '80 cm above the middle of the chest');
for (const l of Object.values(LEVELS).filter(l => l.holo)) { let recent = []; const level = { ...l, min: l.holo[0], max: l.holo[1] }, all = new Set(); for (let i = 0; i < 400; i++) { const t = nextTarget(0.08, recent, level); assert(t.range >= level.min && t.range <= level.max && inView(t.az, t.range)); all.add(t.range); recent = [t, ...recent].slice(0, 3); } assert(all.size > (level.max - level.min) / STEP * 0.8); }
// The timed challenge's clock and best run.
assert.strictEqual(clockText(0), '0:00.0'); assert.strictEqual(clockText(65.27), '1:05.2'); assert.strictEqual(clockText(59.99), '0:59.9');
assert(betterRun({ points: 3, time: 90 }, undefined) && betterRun({ points: 4, time: 90 }, { points: 3, time: 20 }) && betterRun({ points: 4, time: 80 }, { points: 4, time: 90 }) && !betterRun({ points: 3, time: 10 }, { points: 4, time: 90 }));
for (const [g, p] of [[300, 10], [310, 10], [290, 10], [311, 9], [320, 9], [250, 6], [400, 1], [410, 0], [900, 0]]) assert.strictEqual(rangePoints(g, 300), p, `range points for ${g}`); for (const [x, y, p] of [[150, 350, 10], [100, 300, 9], [70, 240, 8], [30, 530, 7]]) assert.strictEqual(points(x, y), p, `hit points at ${x}, ${y}`);
console.log('Training checks passed.');
