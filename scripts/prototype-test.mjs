import assert from 'node:assert/strict';
import { WEAPONS, KEYS, CHALLENGES, LESSONS, MAX_STARS, NEAR, FAR, RADIUS, JAR_SLACK, SWEEP, createRound, targetAt, swing, shotAt, reachAfter, worth, starsFor, totalStars, readSave, isOpen, opened, seen } from '../public/src/training/prototype.js';
let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

// A shot aimed with its mark on a still board hits it, for every weapon, side, wind and distance.
for (const key of KEYS) for (const d of [20, 33, 50, 80]) for (let way = 0; way < 6; way++) for (const force of [0, 1, 3]) for (const side of [-1, 1]) {
  const r = createRound({ lesson: true, rnd }); r.wind = { way, force }; r.side = side;
  const x = r.add('board', { d, az: 0.03 }), p = targetAt(x, 0, 'grass'), off = swing(key, r);
  assert(r.fire(key, { az: p.az - off.az, el: p.el - off.el }, d)); for (let i = 0; i < 200; i++) r.step(1 / 60);
  assert.equal(r.hits, 1, `${key} ${d} ${way} ${force}`); assert.equal(r.events.find(e => e.type === 'hit').centre, true);
}
// Ignoring the mark misses, and so does the wrong charge.
for (const [key, set, reach] of [['pulsar', { wind: { way: 0, force: 3 } }, 0], ['curler', {}, 0], ['floater', { wind: { way: 3, force: 3 } }, 0], ['jar', {}, 50 + JAR_SLACK + 1]]) {
  const r = createRound({ lesson: true, rnd, place: 'desert' }); Object.assign(r, set); const x = r.add('board', { d: 50, az: 0 });
  r.fire(key, targetAt(x, 0, 'desert'), reach); for (let i = 0; i < 200; i++) r.step(1 / 60);
  assert.equal(r.hits, 0, key); assert(r.events.some(e => e.type === 'miss'));
}
assert.equal(reachAfter(0), NEAR); assert.equal(Math.round(reachAfter(SWEEP)), FAR); assert.equal(Math.round(reachAfter(SWEEP * 2)), NEAR);
assert.deepEqual([worth(0, 20, 'board', 0), worth(1, 65, 'board', 2), worth(0, 45, 'gold', 9)], [10, 16, 50]);
assert(seen('fog', FAR) > 0.1 && seen('clear', FAR) === 1);

// Cells run out, refill, and curlers change side.
{ const r = createRound({ lesson: true }); let n = 0; for (let i = 0; i < 60 * 4; i++) { if (r.fire('curler', { az: 0, el: 0 })) n++; r.step(1 / 60); if (n === WEAPONS.curler.cells && i < 60 * 2.5) assert(!r.canFire('curler')); } assert(n > WEAPONS.curler.cells && n < 12); }

// Saves: rubbish is ignored; stars open things in an order that can't get stuck.
for (const bad of [null, '', '{', 'null', '[]', '{"best":{"first":"x","zzz":9}}']) assert.equal(totalStars(readSave(bad)), 0);
{ const save = readSave('{}'); let went = true; while (went) { went = false; for (const c of CHALLENGES) if (isOpen(c, save) && !save.best[c.id]) { save.best[c.id] = c.goals[1]; went = true; } } assert.equal(Object.keys(save.best).length, CHALLENGES.length, 'two stars each open everything'); assert(KEYS.every(k => isOpen(WEAPONS[k], save))); }
assert(MAX_STARS === 18); assert.deepEqual(opened(0, 3), ['Curler', 'Off the rails', 'Kite weather']);

// Every lesson step can be done: the target stays in a narrow phone's view.
for (const k of KEYS) { assert.equal(LESSONS[k].length, 5); for (const s of LESSONS[k]) assert(Math.abs(s.target.az) + (s.target.span || 0) < 0.13, k); }

// Play every challenge: a steady player who leads properly, one shot every 1.4 s, gets three stars; a sloppy one still gets one.
function play(c, key, every, wobble) {
  const r = createRound({ ...c, half: 0.2, rnd }); let next = 1;
  while (!r.over) {
    r.step(1 / 60); assert(r.targets.length <= c.up);
    for (const x of r.targets) { const p = targetAt(x, r.t, c.place); assert(Math.abs(p.az) <= 0.2 + 1e-9 && p.el > -0.15 && p.el < 0.08); }
    if (r.t > next && r.targets.length) {
      const x = r.targets.filter(x => x.until > r.t + 1.5)[0]; if (!x) continue;
      const p = targetAt(x, r.t + (WEAPONS[key].speed ? x.d / WEAPONS[key].speed : 0), c.place), o = swing(key, r), w = () => (rnd() * 2 - 1) * wobble / x.d;
      r.fire(key, { az: p.az - o.az + w(), el: p.el - o.el + w() }, x.d); next = r.t + every;
    }
  }
  return r;
}
for (const c of CHALLENGES) {
  const good = play(c, 'pulsar', 1.4, 0.5), poor = play(c, 'pulsar', 2.5, 1.1);
  console.log(c.name.padEnd(16), 'steady', good.points, 'sloppy', poor.points, 'stars', starsFor(c, good.points), starsFor(c, poor.points));
  assert.equal(starsFor(c, good.points), 3); assert(starsFor(c, poor.points) >= 1 && starsFor(c, poor.points) < 3);
}
console.log('Prototype range checks passed');
