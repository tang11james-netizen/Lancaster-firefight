// The two rifles and how their bullets fly: drag by the standard G7 curve, gravity, still air at sea level (15 °C).
// Metres, seconds and radians. Pure arithmetic, so it can be tested.

// Drag coefficient of the G7 standard bullet by Mach number.
const G7 = [[0, .1198], [.5, .1194], [.6, .1194], [.7, .1202], [.75, .1215], [.8, .1242], [.825, .1266], [.85, .1306], [.875, .1368], [.9, .1464], [.925, .166], [.95, .2054], [.975, .2993], [1, .3803], [1.025, .4015], [1.05, .4043], [1.075, .4034], [1.1, .4014], [1.15, .3955], [1.2, .3884], [1.25, .381], [1.3, .3732], [1.35, .3657], [1.4, .358], [1.5, .344], [1.6, .3315], [1.7, .3209], [1.8, .3117], [1.9, .3042], [2, .298], [2.2, .2864], [2.4, .2752], [2.6, .2643], [2.8, .2533], [3, .2424]];
const cd = m => { let i = 1; while (i < G7.length - 1 && G7[i][0] < m) i++; const [a, p] = G7[i - 1], [b, q] = G7[i]; return p + (q - p) * (m - a) / (b - a); };
const G = 9.80665, AIR = 1.225, SOUND = 340.3, PER = Math.PI / 8 * AIR / 703.07;   // 703.07: lb/in² to kg/m²

// speed: muzzle velocity. bc: G7 ballistic coefficient (lb/in²). high: sight line above the bore.
// spread: standard deviation of a shot up-down and sideways (radians) for the rifle, its service ammunition and the firer.
export const GUNS = {
  m4: { name: 'M4', sight: 'Trijicon ACOG', ammo: '5.56 mm M855', speed: 905, vary: 5, bc: 0.151, high: 0.066, zero: 100, spread: [0.00036, 0.00036], scope: 'acog', power: 4 },
  holo: { name: 'M4', sight: 'Holographic', ammo: '5.56 mm M855', speed: 905, vary: 5, bc: 0.151, high: 0.066, zero: 50, spread: [0.00036, 0.00036], scope: 'holo', power: 1 },
  ak: { name: 'AK-47', sight: 'PSO-1', ammo: '7.62×39 mm 57-N-231', speed: 718, vary: 5, bc: 0.152, high: 0.085, zero: null, spread: [0.0006, 0.00042], scope: 'pso', power: 4 },
};

// The far shooter of the muzzle flash level: an SVD with LPS ball (bc approximate). Returns when his bullet goes past, whether it still
// cracks (faster than sound), and when the bang arrives. Seconds after the flash.
const SVD = { speed: 830, bc: 0.19 };
export function incoming(range) { const p = fly(SVD, range + 2).at(-2); return { pass: p.t, crack: p.v > SOUND, bang: range / SOUND }; }
// How far below the sight's own tip the target must sit for this range: [drum setting, radians]. The drum turns in 50 m steps up to 1000 m, so it is set to the
// step below and the rest of the drop is held.
export function hold(gun, range) { const zero = gun.zero || Math.min(1000, Math.floor(range / 50) * 50); return { zero, below: range <= zero ? 0 : -onLine(gun, zero, range).y / range }; }

// Where the holographic sight's dot goes for a target, in words: the bullet's height there with the sight set for 50 m.
export function dotWords(gun, range) {
  const y = onLine(gun, gun.zero, range).y, far = Math.abs(y) < 0.995 ? `${Math.round(Math.abs(y) * 20) * 5} cm` : `${Math.abs(y).toFixed(1)} m`;
  return Math.abs(y) < 0.07 ? 'on the middle of the chest' : `${far} ${y < 0 ? 'above' : 'below'} the middle of the chest`;
}

// The PSO-1's chevrons, thousandths below the tip of the top one, and the range each is right for with the drum at `zero`.
export const CHEVRONS = [0, 3.6, 7, 11.3], NAMES = ['top', 'second', 'third', 'lowest'];
export function chevronRange(gun, zero, n) { let a = zero, b = FAR - 1; if (n) while (b - a > 0.5) { const m = (a + b) / 2; if (-onLine(gun, zero, m).y / m * 1000 < CHEVRONS[n]) a = m; else b = m; } return Math.round(a); }
// Where a hold lies among the chevrons, in words. below: thousandths.
export function chevronWords(below) {
  if (below <= 0.5) return 'just under the tip of the top chevron';
  const n = CHEVRONS.findIndex(c => Math.abs(c - below) <= 0.5); if (n >= 0) return `on the ${NAMES[n]} chevron`;
  const over = CHEVRONS.findIndex(c => c > below); return over < 0 ? 'just below the lowest chevron' : `between the ${NAMES[over - 1]} and ${NAMES[over]} chevrons`;
}

// Flies a level shot to `far` metres: a list of { x, y (below the bore line, negative), t, v } every metre.
export function fly(gun, far, speed = gun.speed) {
  const out = [{ x: 0, y: 0, t: 0, v: speed }]; let x = 0, y = 0, vx = speed, vy = 0, t = 0;
  while (x < far) {
    const dt = 0.25 / vx, v = Math.hypot(vx, vy), k = PER / gun.bc * v * cd(v / SOUND), mx = vx - vx * k * dt / 2, my = vy - (G + vy * k) * dt / 2;   // midpoint step
    const w = Math.hypot(mx, my), q = PER / gun.bc * w * cd(w / SOUND);
    x += mx * dt; y += my * dt; vx -= mx * q * dt; vy -= (G + my * q) * dt; t += dt;
    if (x >= out.length) out.push({ x, y, t, v: Math.hypot(vx, vy) });
  }
  return out;
}
const at = (path, x) => { const i = Math.min(path.length - 2, Math.max(0, Math.floor(x))), a = path[i], b = path[i + 1], k = (x - a.x) / (b.x - a.x); return { y: a.y + (b.y - a.y) * k, t: a.t + (b.t - a.t) * k, v: a.v + (b.v - a.v) * k }; };
const normal = new Map(), FAR = 1700, usual = gun => { if (!normal.has(gun)) normal.set(gun, fly(gun, FAR)); return normal.get(gun); };

// Angle between the bore and the sight line that makes the bullet cross the line of sight at `zero` metres.
export const sightUp = (gun, zero) => (gun.high - at(usual(gun), zero).y) / zero;
// The bullet's height above the line of sight at x, with the sight set for `zero`, and its time and speed there.
export function onLine(gun, zero, x, path = usual(gun)) { const p = at(path, x); return { y: sightUp(gun, zero) * x + p.y - gun.high, t: p.t, v: p.v }; }

const bell = random => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
// One shot: where it is at any distance, as { up, side } from the line of sight.
export function shoot(gun, zero, random = Math.random) {
  const path = fly(gun, FAR, gun.speed + gun.vary * bell(random)), up = gun.spread[0] * bell(random), side = gun.spread[1] * bell(random);
  return x => { const p = onLine(gun, zero, x, path); return { up: p.y + up * x, side: side * x, t: p.t, v: p.v }; };
}
