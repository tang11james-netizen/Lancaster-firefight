// Range-estimation training: the ground, the target, the sight's marks and the scoring. No drawing here, so it can be tested.
// Everything is seen from one fixed spot (the eye, at height 0). Directions are angles in radians: az to the right,
// el up. Distances and heights are in metres.

// The board: a Figure 11 style target, 19 inches wide (what the ACOG's marks are made for) and 1.14 m tall. Standing, its
// wooden posts put the top 1.7 m above the ground, but range is always measured from the bottom edge of the white paper.
export const TARGET = { w: 0.4826, h: 1.14 };
export const POSES = { stand: { high: 1.7, name: 'standing' }, crouch: { high: 1.14, name: 'crouching' } };
// Where the muzzle is on a soldier's picture: sideways from the middle and up from the ground, metres.
export const MUZZLE = { stand: { x: 0.31, y: 0.74 }, crouch: { x: 0.29, y: 0.75 } };
// What a target looks like: picture, size, gap under it, and the height of its aiming point above the ground. Soldiers are
// as tall as their pose; their pictures are wider than the shoulders because of the elbows and the rifle.
export const shape = ({ pose, real }) => real ? { pic: pose, w: pose === 'stand' ? 0.62 : 0.6, h: POSES[pose].high, clear: 0, aim: pose === 'stand' ? 1.2 : 0.68 }
  : { pic: 'board', w: TARGET.w, h: TARGET.h, clear: POSES[pose].high - TARGET.h, aim: POSES[pose].high - TARGET.h / 2 };
// The height to measure for range: a soldier from the feet, the board from the bottom edge of the paper (not its posts).
export const tall = mark => shape(mark).h;
export const STEP = 10;
export const LEVELS = {
  basic: { name: 'Basic', min: 100, max: 800, real: false, holo: [50, 400] },
  real: { name: 'Realistic targets', min: 100, max: 1200, real: true, holo: [50, 600] },
  hard: { name: 'Hard', min: 400, max: 1200, real: true, flash: true, holo: [200, 600] },
  timed: { name: 'Timed challenge', min: 100, max: 400, real: false, timed: true, holo: [50, 250] },
  chevrons: { name: 'Chevron lesson', min: 500, max: 1200, real: true, lesson: true },
};

// Where each range's mark sits below the chevron's tip (thousandths of a radian): Trijicon's own figures for the 4x32 .223
// chevron reticle zeroed at 100 m (4.4, 7.8, 12.6, 18.7, 26.4 and 35.8 minutes of angle). It has no mark for 200 m; that is the drop.
export const DROP = { 100: 0, 200: 0.42, 300: 1.28, 400: 2.27, 500: 3.67, 600: 5.44, 700: 7.68, 800: 10.41 };
export const BARS = [400, 500, 600, 700, 800];
// The marks measure range too: each bar is exactly as wide as the target at that range, and so is the foot of the
// chevron at 300 m.
export const wide = range => TARGET.w / range;   // radians the target spans from side to side

// --- The ground ---
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
}
// Lone bushes: az, distance, radius, height.
export const BUSHES = [[-0.235, 148, 1.5, 1.3], [0.19, 262, 1.9, 1.7], [-0.09, 455, 2.6, 2.1], [-0.075, 462, 2, 1.6], [0.31, 390, 2.4, 1.9], [0.085, 690, 3, 2.6], [-0.33, 610, 3.2, 2.6], [-0.18, 860, 4, 3.2], [0.235, 905, 5, 3.6]]
  .map(([az, d, r, h]) => ({ x: az * d, y: d, r, h }));

// Bare ground: falling away from the firer, gently rolling, then long low hills behind 1 km.
export function ground(x, y) {
  const roll = smooth(30, 160, y) * (0.75 * Math.sin(y / 88 + x / 130) + 0.5 * Math.sin(x / 52 - y / 150 + 1) + 0.25 * Math.sin(x / 23 + y / 61));
  const far = smooth(900, 2600, y);
  const hills = far ? far * (16 + 15 * Math.sin(x / 420 + 1.3) + 9 * Math.sin(y / 380 - x / 610)) + smooth(2400, 5200, y) * (48 + 34 * Math.sin(x / 760 + 2.2) + 17 * Math.sin(x / 290 + y / 900)) : 0;
  return -7 + roll + hills;
}
// Bushes and distant tree lines standing on it (0 in the open).
export function growth(x, y) {
  if (y < 950) {
    for (const b of BUSHES) {
      const dx = x - b.x, dy = y - b.y; if (Math.abs(dx) > b.r || Math.abs(dy) > b.r) continue;
      const q = 1 - (dx * dx + dy * dy) / (b.r * b.r);
      if (q > 0) return b.h * Math.sqrt(q) * (0.72 + 0.5 * noise(x * 3.1, y * 3.1));
    }
    return 0;
  }
  if (y > 4200) return 0;
  const n = noise(x / 150 + 40, y / 75) * 0.75 + noise(x / 31, y / 24 + 9) * 0.25;
  return n > 0.69 ? Math.min(1, (n - 0.69) * 55) * (4 + 4.5 * Math.sqrt(noise(x / 4.5, y / 14)) + 1.2 * noise(x / 1.1, y / 20)) : 0;
}

// Is the whole target in view from the eye, and standing in the open?
export function inView(az, range) {
  const foot = (ground(az * range, range) + 0.12) / range;
  if (growth(az * range, range)) return false;
  for (let d = 20; d < range - 0.5; d += Math.max(0.5, d / 250)) for (const side of [-0.3, 0, 0.3]) {
    const x = az * d + side * d / range;
    if ((ground(x, d) + growth(x, d) + 0.05) / d > foot) return false;
  }
  return true;
}

// The next target: any range in 10 m steps, well away from the last one and not near the two before it, standing or crouching
// (unless one pose is asked for), within halfWidth of straight ahead. recent: the last few targets, newest first.
export function nextTarget(halfWidth, recent = [], level = LEVELS.basic, random = Math.random, pose = null) {
  const span = level.max - level.min, steps = Math.floor(span / STEP) + 1;
  for (let tries = 0; tries < 3000; tries++) {
    const range = level.min + STEP * Math.floor(random() * steps), az = (random() * 2 - 1) * halfWidth;
    if (recent[0] && Math.abs(az - recent[0].az) < halfWidth * 0.2 || recent.slice(0, 3).some((m, i) => Math.abs(range - m.range) < span * (i ? 0.08 : 0.2))) continue;
    if (inView(az, range)) return place(az, range, pose || (random() < 0.5 ? 'crouch' : 'stand'), level.real);
  }
  return place(0, level.min, pose || 'stand', level.real);
}
// base: the ground under it, as an angle.
// Anyone crouching is a soldier's picture, also on Basic: the board can't crouch.
export const place = (az, range, pose = 'stand', real = false) => ({ az, range, pose, real: real || pose === 'crouch', base: ground(az * range, range) / range });

// The PSO-1's rangefinder: a figure 1.7 m tall, standing on the lower line, touches the curve at its range. Thousandths of a
// radian from the top chevron's tip; the places follow the picture Yusuf sent, the curve's height is exact.
export const FINDER = { base: 23.9, x: range => -4.9 - (range - 200) / 800 * 19.8, up: range => 1.7 / range * 1000 };
export const reading = mark => mark.range * 1.7 / tall(mark);   // what the curve says: too far for anything shorter than 1.7 m
export function tellPso(mark) {
  const r = reading(mark), low = tall(mark) < 1.7, paper = !mark.real, say = (r / 100).toFixed(1).replace('.0', '');
  if (r < 200) return `The ${paper ? 'paper' : 'target'} is taller than the rangefinder can measure: it is nearer than ${low ? 'about 130' : 200} m.`;
  if (r > 1000) return low ? `${paper ? 'The white paper' : 'A crouching soldier'} at ${mark.range} m is smaller than the 10 mark. Two thirds of 1000 is about 670, so it is further than 670 m.` : 'The target is shorter than the gap at the 10 mark, so it is further than 1000 m.';
  return low ? `${paper ? 'With its bottom edge on the lower line, the white paper' : 'The crouching target'} touches the curve at about ${say}. Take off a third: ${Math.round(r / 10) * 10} becomes ${mark.range} m.` : `Stood on the lower line, the target touches the curve ${mark.range % 200 ? `between ${Math.floor(r / 200) * 2} and ${Math.ceil(r / 200) * 2}` : `at ${r / 100}`}.`;
}
// The holographic sight's reticle, thousandths of a radian: a 68 minute ring and a 1 minute dot (its maker's figures); the
// four ticks outside the ring are as long as in the picture Yusuf sent, about 11 minutes.
export const HOLO = { ring: 68 / 2 * Math.PI / 10.8, dot: 1 / 2 * Math.PI / 10.8, tick: 11.2 * Math.PI / 10.8 };
// The range at which a target is exactly as tall as the gap from the dot to the ring, and what share of it it fills.
export const gapRange = mark => Math.round(tall(mark) / HOLO.ring * 100) * 10;
export const share = mark => tall(mark) / mark.range * 1000 / HOLO.ring;
export function tellHolo(mark) {
  const s = share(mark), who = mark.real ? `A ${POSES[mark.pose].name} target` : 'The white paper';
  return s > 1.15 ? `${who} at ${mark.range} m is ${s.toFixed(1)} times as tall as the gap from the dot to the ring. The whole ring is 2 gaps.`
    : `With ${mark.real ? 'the feet' : 'the bottom edge of the white paper'} on the dot, the target fills ${Math.round(s * 100)}% of the gap up to the ring. ${who} fills all of it at ${gapRange(mark)} m.`;
}
// How long after the flash the shot's bang arrives, and the sum that gives the range.
export const SOUND = 340;
export const tellFlash = range => `The bang came ${(range / SOUND).toFixed(1)} seconds after the flash. ${(range / SOUND).toFixed(1)} × 340 is about ${range} m.`;

// Points for a hit, from its place on the 300 wide target picture.
const BOXES = [[10, 120, 327, 57, 53], [9, 89, 276, 123, 152], [8, 54, 225, 192, 253]];
export const pointsAt = far => far <= 0.1 ? 10 : far <= 0.18 ? 9 : far <= 0.28 ? 8 : 7;   // a soldier: metres from the aiming point
export const points = (px, py) => { for (const [n, x, y, w, h] of BOXES) if (px >= x && px <= x + w && py >= y && py <= y + h) return n; return 7; };

// The timed challenge: ten paper boards, thirty rounds. Any hit knocks the board down; its place decides the points, 7 to 10.
export const RUN = { boards: 10, rounds: 30 };
export const clockText = s => `${Math.floor(s / 60)}:${(Math.floor(s * 10) % 600 / 10).toFixed(1).padStart(4, '0')}`;
export const betterRun = (a, b) => !b || a.points > b.points || a.points === b.points && a.time < b.time;
// Points for the range entered before shooting: 10 within 10 m, then one less for every further 10 m.
export const rangePoints = (guess, range) => Math.max(0, 10 - Math.max(0, Math.ceil(Math.abs(guess - range) / 10) - 1));

// Sums up a string of shots, each { x, y } in metres from the target's centre (y up), with score 0 for a miss.
export function group(shots) {
  const n = shots.length, x = shots.reduce((s, p) => s + p.x, 0) / n, y = shots.reduce((s, p) => s + p.y, 0) / n; let size = 0;
  for (const a of shots) for (const b of shots) size = Math.max(size, Math.hypot(a.x - b.x, a.y - b.y));
  return { hits: shots.filter(p => p.score).length, score: shots.reduce((s, p) => s + p.score, 0), x, y, size };
}
const cm = v => Math.abs(v) < 1 ? `${Math.round(Math.abs(v) * 100)} cm` : `${Math.abs(v).toFixed(1)} m`;
export function tellGroup(g) {
  const up = Math.abs(g.y) >= 0.03 ? `${cm(g.y)} ${g.y > 0 ? 'high' : 'low'}` : '', side = Math.abs(g.x) >= 0.03 ? `${cm(g.x)} to the ${g.x > 0 ? 'right' : 'left'}` : '';
  return `The middle of your group is ${up || side ? [up, side].filter(Boolean).join(' and ') : 'on the centre'}. The shots spread over ${cm(g.size)}.`;
}

// How good was the guess?
export function judge(guess, range) {
  const off = guess - range, miss = Math.abs(off);
  return { off, miss, grade: miss <= 10 ? 'Spot on' : miss <= 50 ? 'Very close' : miss <= 100 ? 'Close' : 'Not this time',
    where: miss === 0 ? 'exactly right' : `${miss} m too ${off > 0 ? 'far' : 'near'}` };
}

// What the sight shows at a given range, in words.
export function tell(range) {
  if (range > 800) return `At ${range} m the shoulders are only ${Math.round(800 / range * 100)}% as wide as the 8 bar.`;
  const a = Math.floor(range / 100), foot = 'the foot of the red chevron';
  if (range < 300) return `At ${range} m the target is ${{ 100: 'three times', 150: 'twice', 200: 'one and a half times' }[range] || (range > 270 ? 'slightly more than' : `about ${(300 / range).toFixed(1)} times`)} the width of ${foot}.`;
  if (range === 300) return `At 300 m the target is as wide as ${foot}.`;
  if (range < 400) return `At ${range} m the target is narrower than ${foot} and wider than the 4 bar.`;
  if (range % 100 === 0) return `At ${range} m the target is exactly as wide as the ${a} bar.`;
  return `At ${range} m the target is narrower than the ${a} bar and wider than the ${a + 1} bar.`;
}
