// Fog of war and "where we think they are" (Dec 17, Yusuf): a shot no longer gives the shooter's exact position
// away. A man firing from a window, a hedge or a wood is only seen once he has fired a few times and the watcher is
// fairly close; until then the other side only knows roughly where the shots came from. Every soldier who is shot at
// (or sees the impacts round him) reports that rough area to his side, and soldiers with nobody in sight put bursts
// into it (game.js areaFire) instead of waiting for a target to show itself. Numbers are my picks.
import { coverAt } from './terrain.js';

export const INTEL = {
  keep: 25,        // seconds a reported area is kept after the last report
  merge: 24,       // reports this close together become one area
  max: 30,         // areas remembered per side
  flashMax: 6,     // muzzle flash: how many recent shots count towards giving a shooter away
  flashDecay: 0.5, // shots forgotten per second
  hear: 300,       // the report of a weapon carries this far
};

// How well a man is hidden where he stands: 0 in the open, up to about 0.85 lying in a hedge or at a window.
export function concealment(terrain, u, pinned = false) {
  if (u.kind || u.mounted) return 0;
  const base = u.building != null ? 0.7 : Math.min(0.7, coverAt(terrain, u.x, u.y) * 1.25);
  return Math.min(0.85, base + (pinned ? 0.15 : 0));
}

export const flashNow = (s, e) => Math.max(0, (e.flash || 0) - (s.time - (e.flashT || 0)) * INTEL.flashDecay);
export function markShot(s, u, n = 1) { u.flash = Math.min(INTEL.flashMax, flashNow(s, u) + n); u.flashT = s.time; }

// How far away a shooter's last shots give him away. In the open the first burst does it at a few hundred metres;
// a hidden man has to keep firing, and even then only nearby watchers can pick him out.
export function shotReveal(s, e) {
  const f = flashNow(s, e), c = e.kind ? 0 : (e.conc || 0);
  if (e.kind) return INTEL.hear;
  if (c < 0.1) return INTEL.hear * Math.min(1, 0.35 + f / 4);
  return 30 + (INTEL.hear - 30) * (1 - c) * Math.min(1, f / INTEL.flashMax);
}

// A rough position: the further away and the better hidden the shooter, the worse the guess. Repeated reports about
// the same shooter home in on him slowly.
export function estimate(s, rng, u, source, old) {
  const d = Math.hypot(source.x - u.x, source.y - u.y), c = source.kind ? 0 : (source.conc || 0);
  const err0 = Math.min(45, (4 + d * 0.07) * (0.6 + c));
  const err = old ? Math.max(3, Math.min(err0, old.err * 0.85)) : err0;
  const a = rng() * Math.PI * 2, k = rng() * err, nx = source.x + Math.cos(a) * k, ny = source.y + Math.sin(a) * k;
  const x = old ? old.x + (nx - old.x) * 0.35 : nx, y = old ? old.y + (ny - old.y) * 0.35 : ny;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, err: Math.round(err * 10) / 10, r: Math.round((10 + err * 0.7) * 10) / 10 };
}

// Tell the side about it. Close reports join up; old ones are dropped.
export function report(s, team, x, y, r) {
  const all = s.intel || (s.intel = {}), list = (all[team] || (all[team] = [])).filter(a => s.time - a.t < INTEL.keep);
  let best = null, bd = INTEL.merge;
  for (const a of list) { const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; } }
  if (best) { best.x = Math.round((best.x * 0.7 + x * 0.3) * 10) / 10; best.y = Math.round((best.y * 0.7 + y * 0.3) * 10) / 10;
    best.r = Math.round(Math.max(8, Math.min(best.r, r) * 0.95) * 10) / 10; best.t = s.time; best.n = (best.n || 1) + 1; }
  else { s.nextIntel = (s.nextIntel || 0) + 1; list.push({ id: s.nextIntel, x, y, r, t: s.time, t0: s.time, n: 1 }); }
  if (list.length > INTEL.max) list.sort((a, b) => b.t - a.t).length = INTEL.max;
  all[team] = list;
}
export const freshIntel = (s, team) => (s.intel && s.intel[team] || []).filter(a => s.time - a.t < INTEL.keep);
