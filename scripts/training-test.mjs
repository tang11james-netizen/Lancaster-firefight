// Checks the range training: targets, marks, scoring and words.
import assert from 'assert';
import { TARGET, DROP, BARS, wide, nextTarget, inView, judge, tell, place, NEAREST, FURTHEST, STEP } from '../public/src/training/range.js';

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
console.log('Range training checks passed.');
