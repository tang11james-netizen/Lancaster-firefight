// Prototype Range: the rules. Everything here is invented: the gadgets, their sights, how their shots fly and the weather.
// Distances are in "strides", 20 to 80. Directions are angles from straight ahead (az right, el up). No drawing, so it can be tested.
import { ground } from './range.js';

export const NEAR = 20, FAR = 80, RADIUS = 0.8;   // every target is the same size, so how big it looks tells how far it is
export const PIP = 0.013, CURL = 0.05, PETAL = 0.014;   // what one wind bar does to a pulse, how far a curler swings, one bead on a petal

// speed: strides a second. cells: shots before a refill. gap: seconds between shots. blast: how near a miss still counts, strides.
export const WEAPONS = {
  pulsar: { name: 'Pulsar', sight: 'Three-wedge sight', stars: 0, speed: 240, gap: 0.25, cells: 8, refill: 1.2, blast: 0, color: '#4fe3d2', about: 'Quick, straight pulses. Wind nudges them sideways.' },
  curler: { name: 'Curler', sight: 'Swoop sight', stars: 2, speed: 130, gap: 0.35, cells: 6, refill: 1.3, blast: 0.25, color: '#ff7ab8', about: 'Spinning discs that swing left, then right, then left. Wind can\'t move them.' },
  floater: { name: 'Floater', sight: 'Petal sight', stars: 5, speed: 62, gap: 0.5, cells: 4, refill: 1.4, blast: 0.9, color: '#b9a2ff', about: 'Slow bubbles that drift with the wind and burst wide.' },
  jar: { name: 'Thunderjar', sight: 'Closing ring sight', stars: 8, speed: 0, gap: 0.4, cells: 0, refill: 0, blast: 0.4, color: '#ffd84a', about: 'Hold to charge, let go to send lightning exactly that far.' },
};
export const KEYS = Object.keys(WEAPONS);

export const WEATHER = {
  clear: { name: 'Clear', every: 0, max: 0, haze: 0 },
  breeze: { name: 'Breeze', every: 11, max: 3, haze: 0 },
  fog: { name: 'Fog', every: 0, max: 0, haze: 0.82 },
  storm: { name: 'Storm', every: 7, max: 3, haze: 0.5 },
};
// Wind blows one of six ways (0 right, 1 up and right, and so on round to 5) at 0 to 3 bars.
export const windAngle = wind => wind.way * Math.PI / 3;
export const sideways = wind => wind.force * (Math.cos(windAngle(wind)) > 0 ? 1 : -1);
export const seen = (weather, d) => 1 - WEATHER[weather].haze * Math.max(0, Math.min(1, (d - NEAR) / (FAR - NEAR)));

export const CHALLENGES = [
  { id: 'first', name: 'First sparks', stars: 0, place: 'grass', weather: 'clear', time: 60, up: 3, kinds: ['board'], goals: [80, 200, 360], about: 'Boards standing still.' },
  { id: 'rails', name: 'Off the rails', stars: 1, place: 'desert', weather: 'clear', time: 60, up: 3, kinds: ['board', 'rail', 'rail'], goals: [80, 200, 360], about: 'Boards sliding from side to side.' },
  { id: 'wind', name: 'Kite weather', stars: 3, place: 'grass', weather: 'breeze', time: 60, up: 3, kinds: ['board', 'balloon'], goals: [80, 200, 360], about: 'Balloons, and a wind that keeps changing.' },
  { id: 'fog', name: 'Lost in the fog', stars: 5, place: 'grass', weather: 'fog', time: 60, up: 4, kinds: ['board', 'rail', 'balloon'], goals: [80, 220, 400], about: 'The far ones are hard to see, and worth the most.' },
  { id: 'dust', name: 'Dust devil', stars: 7, place: 'desert', weather: 'storm', time: 60, up: 4, kinds: ['rail', 'balloon'], goals: [80, 220, 400], about: 'Everything moves, in a sandstorm.' },
  { id: 'gold', name: 'Gold rush', stars: 10, place: 'desert', weather: 'breeze', time: 45, up: 4, kinds: ['gold', 'rail', 'balloon'], goals: [100, 260, 440], about: 'Fast gold targets worth triple, and only 45 seconds.' },
];
export const MAX_STARS = CHALLENGES.length * 3;
export const starsFor = (challenge, points) => challenge.goals.filter(n => points >= n).length;

// --- What the player has done, kept on the device: { best: { challenge: points }, learnt: { weapon: true } } ---
export function readSave(text) {
  const save = { best: {}, learnt: {} };
  try {
    const from = JSON.parse(text) || {};
    for (const c of CHALLENGES) if (Number.isFinite(from.best?.[c.id]) && from.best[c.id] > 0) save.best[c.id] = from.best[c.id];
    for (const k of KEYS) if (from.learnt?.[k] === true) save.learnt[k] = true;
  } catch {}
  return save;
}
export const totalStars = save => CHALLENGES.reduce((n, c) => n + starsFor(c, save.best[c.id] || 0), 0);
export const isOpen = (thing, save) => totalStars(save) >= thing.stars;
// Everything the last result has just opened.
export const opened = (before, after) => [...Object.values(WEAPONS), ...CHALLENGES].filter(x => x.stars > before && x.stars <= after).map(x => x.name);

// --- Targets ---
// Where the ground is, as an angle. The grassland is the training ground seen from its own hill, 3.5 m to a stride.
export const foot = (place, az, d) => place === 'grass' ? ground(az * d * 3.5, d * 3.5) / (d * 3.5) : -2.4 / d;
const TALL = 1.35;   // from the ground to the middle of a board
export function targetAt(target, t, place) {
  const { kind, d, az, span, pace, phase } = target, a = (t - target.born) * pace + phase;
  if (kind === 'board') return { az, el: foot(place, az, d) + TALL / d };
  if (kind === 'rail' || (kind === 'gold' && target.low)) { const x = az + span * Math.sin(a); return { az: x, el: foot(place, az, d) + TALL / d }; }
  return { az: az + span * Math.sin(a), el: target.high + 0.012 * Math.sin(a * 2) };
}
export function makeTarget(kind, half, t, rnd = Math.random, fixed = {}) {
  const d = NEAR + rnd() * (FAR - NEAR), moving = kind !== 'board', gold = kind === 'gold';
  const room = Math.min(half * 0.6, (gold ? 7 : 5) / d), span = moving ? room * (0.6 + rnd() * 0.4) : 0;
  return { kind, d, span, az: (rnd() * 2 - 1) * (half - span), pace: (gold ? 1.5 : 0.8) * (0.8 + rnd() * 0.4), phase: rnd() * 6.28,
    high: -0.01 + rnd() * 0.06, low: rnd() < 0.5, born: t, until: t + (gold ? 7 : 11), ...fixed };
}

// --- Shots ---
// Where a shot ends up compared with the middle of the sight. It is the same at every distance, so one mark always works.
export function swing(key, { wind, side }) {
  if (key === 'pulsar') return { az: sideways(wind) * PIP, el: 0 };
  if (key === 'curler') return { az: side * CURL, el: 0 };
  if (key === 'floater') return { az: Math.cos(windAngle(wind)) * wind.force * PETAL, el: Math.sin(windAngle(wind)) * wind.force * PETAL };
  return { az: 0, el: 0 };
}
// A shot on its way, d strides out: it has finished swinging before it reaches the nearest target.
export function shotAt(shot, d) {
  const q = Math.min(1, d / (NEAR - 2)), e = q * q * (3 - 2 * q), back = shot.key === 'curler' ? Math.sign(shot.off.az) * 0.05 * Math.sin(Math.PI * q) : 0;
  return { az: shot.az + shot.off.az * e - back, el: shot.el + shot.off.el * e };
}
// How far a Thunderjar reaches after being held for so long: out to the far end and back again.
export const SWEEP = 2.4;
export const reachAfter = held => { const p = held / SWEEP % 2; return NEAR + (FAR - NEAR) * (p < 1 ? p : 2 - p); };
export const JAR_SLACK = 9;   // strides too near or too far that still count

export function worth(off, d, kind, streak) {   // off: from the middle, in target radiuses
  const ring = off <= 0.4 ? 10 : off <= 1 ? 7 : 5, far = d >= 60 ? 2 : d >= 40 ? 1.5 : 1;
  return Math.round(ring * far * (kind === 'gold' ? 3 : 1)) + Math.min(5, streak);
}

// --- A round: a challenge, free range or a lesson. The screen calls step() and fire() and shows what is in events. ---
export function createRound({ place = 'grass', weather = 'clear', time = Infinity, up = 3, kinds = ['board'], half = 0.2, rnd = Math.random, lesson = false }) {
  const r = { place, weather, time, half, t: 0, points: 0, streak: 0, best: 0, hits: 0, fired: 0, side: -1, wind: { way: 0, force: 0 }, windAt: 0, targets: [], shots: [], events: [], over: false,
    packs: Object.fromEntries(KEYS.map(k => [k, { left: WEAPONS[k].cells, ready: 0, full: 0 }])), nextUp: 0 };
  const blow = () => { const w = WEATHER[weather]; if (!w.every || lesson) return; const was = r.wind; do r.wind = { way: Math.floor(rnd() * 6), force: 1 + Math.floor(rnd() * w.max) }; while (r.wind.way === was.way && r.wind.force === was.force); r.windAt = r.t + w.every; r.events.push({ type: 'wind' }); };
  blow();
  r.add = (kind, fixed) => { const x = makeTarget(kind, r.half, r.t, rnd, fixed); r.targets.push(x); return x; };
  function spawn() {
    let x; const kind = kinds[Math.floor(rnd() * kinds.length)];
    for (let n = 0; n < 30; n++) { x = makeTarget(kind, r.half, r.t, rnd); const p = targetAt(x, r.t, place); if (r.targets.every(o => { const q = targetAt(o, r.t, place); return Math.hypot(p.az - q.az, p.el - q.el) > 0.05 && Math.abs(x.d - o.d) > 4; })) break; }
    r.targets.push(x); r.nextUp = r.t + 0.45;
  }
  function hit(x, off, shot) {
    r.targets.splice(r.targets.indexOf(x), 1);
    const points = worth(off, x.d, x.kind, r.streak), p = targetAt(x, r.t, place);
    r.points += points; r.hits++; r.streak++; r.best = Math.max(r.best, r.streak); shot.hit = true;
    r.events.push({ type: 'hit', points, target: x, ...p, centre: off <= 0.4, key: shot.key });
  }
  // The nearest-to-the-middle target among those the shot is passing.
  function strike(shot, those, slack) {
    let pick = null, least = 1e9;
    for (const x of those) { const p = targetAt(x, r.t, place), s = shotAt(shot, x.d), far = Math.hypot(s.az - p.az, s.el - p.el) * x.d; if (far <= RADIUS + slack && far < least) { pick = x; least = far; } }
    if (pick) hit(pick, least / RADIUS, shot);
    return !!pick;
  }
  const missed = shot => { r.streak = 0; r.events.push({ type: 'miss', shot, ...shotAt(shot, shot.to || FAR) }); };
  r.canFire = key => !r.over && r.t >= r.packs[key].ready && r.t >= r.packs[key].full;
  r.fire = (key, aim, reach = 0) => {
    const w = WEAPONS[key], pack = r.packs[key]; if (!r.canFire(key)) return null;
    const shot = { key, az: aim.az, el: aim.el, off: swing(key, r), d: 0, at: r.t, to: reach };
    r.fired++; pack.ready = r.t + w.gap; if (key === 'curler') r.side *= -1;
    if (w.cells && --pack.left === 0) { pack.full = r.t + w.refill; pack.left = w.cells; }
    if (key === 'jar') { r.events.push({ type: 'bolt', shot }); if (!strike(shot, r.targets.filter(x => Math.abs(x.d - reach) <= JAR_SLACK), w.blast)) missed(shot); }
    else r.shots.push(shot);
    return shot;
  };
  r.step = dt => {
    if (r.over) return;
    r.t += dt;
    for (const shot of [...r.shots]) {
      const from = shot.d; shot.d += WEAPONS[shot.key].speed * dt;
      for (const x of r.targets.filter(x => x.d > from && x.d <= shot.d).sort((a, b) => a.d - b.d)) if (strike(shot, [x], WEAPONS[shot.key].blast)) break;
      if (shot.hit || shot.d > FAR + 5) { r.shots.splice(r.shots.indexOf(shot), 1); if (!shot.hit) missed(shot); }
    }
    if (lesson) return;
    if (r.windAt && r.t >= r.windAt) blow();
    r.targets = r.targets.filter(x => x.until > r.t);
    if (r.targets.length < up && r.t >= r.nextUp) spawn();
    if (r.t >= time) { r.over = true; r.events.push({ type: 'over' }); }
  };
  return r;
}

// --- The lessons. Each step sets up the range and waits until the player has done it. need: aim, or a number of hits. ---
const still = (d, az = 0) => ({ kind: 'board', d, az }), rail = (d, pace = 0.7) => ({ kind: 'rail', d, az: 0, span: 4 / d, pace, phase: 0 });
export const LESSONS = {
  pulsar: [
    { say: 'Move the sight until the three wedges point at the middle of the board.', need: 'aim', target: still(30, -0.06) },
    { say: 'Now fire. A Pulsar goes straight to where the wedges point.', need: 1, target: still(30, 0.05), tip: 'Put the gap between the wedges right on the board.' },
    { say: 'The wind is blowing right at 2 bars, and it pushes pulses right. Put the second dot on the right over the board, then fire.', need: 1, target: still(40), wind: { way: 0, force: 2 }, tip: 'Count two dots to the right of the wedges, and put that dot on the board.' },
    { say: 'Now 3 bars to the left. Use the third dot on the left.', need: 1, target: still(35, 0.03), wind: { way: 3, force: 3 }, tip: 'The dot goes on the side the wind blows towards.' },
    { say: 'This one slides. Aim a little in front of it, or catch it where it turns round. Hit it twice.', need: 2, target: rail(45), tip: 'It moves while the pulse is flying, so aim slightly ahead.' },
  ],
  curler: [
    { say: 'Curlers swing sideways. The bright spot shows where the next one will land. Put the bright spot on the board.', need: 'aim', target: still(30) },
    { say: 'Fire, and watch it swing to the spot.', need: 1, target: still(30, 0.04), tip: 'Ignore the middle of the sight. Only the bright spot counts.' },
    { say: 'The next one swings the other way, so the bright spot has changed sides. Hit two more.', need: 2, target: still(40, -0.03), tip: 'Look for the bright spot again before every shot.' },
    { say: 'Wind can\'t move a Curler. It is blowing at 3 bars now: take no notice and hit the board.', need: 1, target: still(50, 0.05), wind: { way: 0, force: 3 }, tip: 'Just the bright spot on the board, as before.' },
    { say: 'Now a sliding board. A Curler takes longer to arrive, so put the spot further in front. Hit it twice.', need: 2, target: rail(40), tip: 'Try waiting near the end of its rail, where it slows down.' },
  ],
  floater: [
    { say: 'Floaters drift with the wind. With no wind, the lit bead is in the middle of the flower. Put it on the board.', need: 'aim', target: still(35, -0.04) },
    { say: 'Fire. The bubble is slow, but it bursts wide, so a near miss still counts.', need: 1, target: still(35, 0.04), tip: 'Put the lit bead on the board and wait for the bubble to arrive.' },
    { say: 'The wind is up. The bead slides along the petal that points downwind, one place for each bar. Put the lit bead on the board.', need: 1, target: still(40), wind: { way: 1, force: 3 }, tip: 'Not the middle of the flower: the lit bead.' },
    { say: 'The wind has turned. Find the lit bead again.', need: 1, target: still(50, 0.03), wind: { way: 4, force: 2 }, tip: 'The lit bead is on the lower left petal.' },
    { say: 'A sliding board. Bubbles are slow, so send one to where the board is going to be. Hit it twice.', need: 2, target: rail(35, 0.5), tip: 'Aim well in front, or at the end of the rail just before it turns.' },
  ],
  jar: [
    { say: 'The Thunderjar needs to know how far. Put the spark in the middle of the sight on the board.', need: 'aim', target: still(30) },
    { say: 'Hold Fire. The ring closes as the charge reaches further. Let go when the ring is the same size as the board.', need: 1, target: still(35), tip: 'Let go when the ring just touches the edge of the board all the way round.' },
    { say: 'A board far away looks small, so hold for longer until the ring is small too.', need: 1, target: still(68, 0.04), tip: 'If you hold too long the ring opens again. Keep holding and it comes back.' },
    { say: 'And a near one: let go early, while the ring is still big.', need: 1, target: still(23, -0.05), tip: 'A short press is enough. Match the ring to the board.' },
    { say: 'Lightning arrives at once, so never aim in front. Follow the sliding board while you charge. Hit it twice.', need: 2, target: rail(45), tip: 'Keep the spark on the board and match the ring at the same time.' },
  ],
};
