// Bridges: which ones cross the River Lune, what they are called, and what can cross them.
// Yusuf (Dec 14): the cycle bridges and the Lune Aqueduct take infantry only (Dec 16: the Carlisle railway bridge too); every other bridge over the Lune takes
// anything (tanks, trucks, towed guns and infantry). Away from the Lune a bridge takes vehicles if it carries a proper
// road, and only men on foot if it is a footbridge, a cycle bridge, steps or a railway.
// Pure functions of the game map, used by the terrain (which deck cells a vehicle may drive on), the deploy points
// and the bridge information card.

const segX = (p, q, r, t, e = 0) => { const d = (q[0] - p[0]) * (t[1] - r[1]) - (q[1] - p[1]) * (t[0] - r[0]); if (!d) return false;
  const a = ((r[0] - p[0]) * (t[1] - r[1]) - (r[1] - p[1]) * (t[0] - r[0])) / d, b = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d; return a >= e && a <= 1 - e && b >= e && b <= 1 - e; };
// e > 0: only a real crossing, not two lines that just meet at an end
export const linesCross = (a, b, e = 0) => { for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) if (segX(a[i - 1], a[i], b[j - 1], b[j], e)) return true; return false; };
const segDist = (x, y, p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / L)) : 0; return Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y); };
export const lineDist = (x, y, line) => { let d = Infinity; for (let i = 1; i < line.length; i++) d = Math.min(d, segDist(x, y, line[i - 1], line[i])); return line.length === 1 ? Math.hypot(x - line[0][0], y - line[0][1]) : d; };
export const lineLength = line => { let s = 0; for (let i = 1; i < line.length; i++) s += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return s; };
const mid = l => { let h = lineLength(l) / 2;   // half way along the line (a curved bridge's ends' midpoint can be well off it)
  for (let i = 1; i < l.length; i++) { const d = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (d >= h && d > 0) return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * h / d, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * h / d]; h -= d; }
  return l[l.length - 1]; };

const FOOT = new Set(['footway', 'path', 'cycleway', 'bridleway', 'steps', 'pedestrian']);
const isFootOnly = b => !b.rail && (FOOT.has(b.kind) || b.kind === 'steps');
// A bridge that a vehicle could use anywhere (the terrain's own rule before Yusuf's Lune rules).
const roadVeh = r => !r.foot && r.kind !== 'steps' && r.width >= 4;

// The Lune Millennium Bridge (foot and cycle, 2001), between Carlisle Bridge and Greyhound Bridge; OSM has no name on it.
const MILLENNIUM = { lat: 54.0526, lon: -2.8022 };
function millennium(map, g) {
  if (!map.bbox) return false; const b = map.bbox, lat0 = (b.south + b.north) / 2, lon0 = (b.west + b.east) / 2;   // same projection as osm.js makeProjection
  const x = (MILLENNIUM.lon - lon0) * 111320 * Math.cos(lat0 * Math.PI / 180), y = -(MILLENNIUM.lat - lat0) * 110574;
  return Math.hypot(g.mx - x, g.my - y) < 150;
}
const cache = new WeakMap();
// The bridges over the Lune, grouped into crossings (a road bridge and the footway along its side are one crossing).
// Each crossing: { id, name, kind: 'road' | 'rail' | 'cycle' | 'aqueduct', infantryOnly, ids: [bridge ids], lines, mx, my, length }.
export function luneCrossings(map) {
  if (cache.has(map)) return cache.get(map);
  const lune = (map.rivers || []).filter(r => r.kind === 'river' && /Lune/i.test(r.name || '') && r.line && r.line.length > 1);
  const aqueducts = (map.rivers || []).filter(r => r.bridge && r.line && r.line.length > 1);   // the canal carried over the river
  const over = (map.bridges || []).filter(b => b.line && b.line.length > 1 && lune.some(r => linesCross(b.line, r.line)));
  const nearAq = b => aqueducts.some(a => lineDist(...mid(b.line), a.line) < 30);
  const carriers = over.filter(b => !isFootOnly(b) && !nearAq(b)), paths = over.filter(b => !carriers.includes(b));
  const groups = [];
  const join = (b, kind) => { const m = mid(b.line), g = groups.find(q => q.kind === kind && Math.hypot(q.mx - m[0], q.my - m[1]) < 160);
    if (g) g.list.push(b); else groups.push({ kind, mx: m[0], my: m[1], list: [b] }); };
  for (const b of carriers) join(b, b.rail ? 'rail' : 'road');
  for (const b of paths) {   // a footway or cycle path along the side of a road or railway bridge belongs to that crossing
    const m = mid(b.line), host = groups.find(g => g.kind !== 'cycle' && g.kind !== 'aqueduct' && g.list.some(c => lineDist(m[0], m[1], c.line) < 30));
    if (host) host.list.push(b); else join(b, nearAq(b) ? 'aqueduct' : 'cycle'); }
  const roadName = list => { const n = list.map(b => b.name).find(n => n && !/^(footway|cycleway)$/i.test(n)); return n || null; };
  const out = groups.map(g => {
    const names = g.list.map(b => b.name || '').join(' ');
    let name;
    if (g.kind === 'rail') name = 'Carlisle Bridge (railway)';
    else if (g.kind === 'aqueduct') name = 'Lune Aqueduct (canal towpath)';
    else if (/Greyhound/i.test(names)) name = 'Greyhound Bridge';
    else if (/Owen Road/i.test(names)) name = 'Skerton Bridge';
    else if (g.kind === 'road' && g.list.some(b => b.kind === 'motorway')) name = g.list.some(b => b.kind === 'trunk') ? 'M6 and Bay Gateway bridges' : 'M6 bridge';
    else if (g.kind === 'road' && g.list.some(b => /Bay Gateway/i.test(b.name || ''))) name = 'Bay Gateway bridge';
    else if (g.kind === 'road') name = roadName(g.list) ? `${roadName(g.list)} bridge` : 'Road bridge';
    else if (millennium(map, g)) name = 'Millennium Bridge (foot and cycle)';
    else name = roadName(g.list) || 'Cycle bridge';
    const ids = g.list.map(b => b.id), lines = g.list.map(b => b.line), length = Math.round(Math.max(...lines.map(lineLength)));
    return { id: 'bridge-' + Math.round(g.mx) + '-' + Math.round(g.my), name, kind: g.kind, infantryOnly: g.kind === 'cycle' || g.kind === 'aqueduct' || g.kind === 'rail', ids, lines, mx: g.mx, my: g.my, length, list: g.list };
  });
  out.sort((a, b) => a.mx - b.mx);
  const same = n => out.filter(o => o.name === n);
  for (const [n, list] of new Map(out.map(o => [o.name, same(o.name)]))) if (list.length > 1) list.forEach((c, i) => { c.name = `${n} (${i + 1})`; });   // two of the same kind: numbered west to east
  cache.set(map, out); return out;
}

// For the terrain: may a vehicle drive on this bridge deck? Bridges over the Lune follow Yusuf's rule; others the road.
export function bridgeVehicleRule(map) {
  const rule = new Map();
  for (const c of luneCrossings(map)) for (const b of c.list) rule.set(b.id, !c.infantryOnly);
  return { road: r => rule.has(r.id) ? rule.get(r.id) : roadVeh(r), rail: r => rule.has(r.id) ? rule.get(r.id) : false };
}

// What the player sees when tapping a bridge: the bridge (or Lune crossing) at (x, y), or null.
export function bridgeAt(map, x, y, reach = 4) {
  let best = null, bd = Infinity;
  for (const b of map.bridges || []) { if (!b.line || b.line.length < 2) continue; const d = lineDist(x, y, b.line) - (b.rail ? 2.2 : Math.max(1.2, (b.width || 3) / 2)); if (d < reach && d < bd) { bd = d; best = b; } }
  if (!best) return null;
  const c = luneCrossings(map).find(q => q.ids.includes(best.id));
  if (c) return { id: c.id, name: c.name, crosses: 'River Lune', infantryOnly: c.infantryOnly, length: c.length, lines: c.lines,
    what: c.kind === 'rail' ? 'Railway bridge (West Coast Main Line)' + (c.list.some(isFootOnly) ? ' with a footway' : '') : c.kind === 'aqueduct' ? 'Canal aqueduct: the Lancaster Canal and its towpath' : c.kind === 'cycle' ? 'Foot and cycle bridge' : 'Road bridge',
    takes: c.infantryOnly ? 'Infantry only (no vehicles)' : 'Anything: tanks, trucks, towed guns and infantry' };
  // Any other bridge: what it carries, and what it goes over.
  const under = [];
  for (const r of map.rivers || []) if (!r.bridge && r.line && linesCross(best.line, r.line, 1e-3)) under.push(r.name || (r.kind === 'canal' ? 'the canal' : r.kind === 'river' ? 'a river' : 'a stream'));
  for (const r of map.rails || []) if (!r.bridge && r.line && linesCross(best.line, r.line, 1e-3)) under.push(r.name || 'the railway');
  for (const r of map.roads || []) if (!r.bridge && !r.area && r.line && !FOOT.has(r.kind) && linesCross(best.line, r.line, 1e-3) && !(r.name && r.name === best.name)) under.push(r.name || r.ref || 'a road');
  const veh = best.rail ? false : roadVeh(best), names = [...new Set(under)];
  return { id: best.id, name: best.name || (best.rail ? 'Railway bridge' : isFootOnly(best) ? (best.kind === 'cycleway' ? 'Cycle bridge' : 'Footbridge') : 'Road bridge'),
    crosses: names.length ? names.slice(0, 3).join(', ') : null, infantryOnly: !veh, length: Math.round(lineLength(best.line)), lines: [best.line],
    what: best.rail ? 'Railway bridge' : isFootOnly(best) ? (best.kind === 'cycleway' ? 'Cycle bridge' : 'Footbridge') : `Road bridge (${best.kind.replace(/_/g, ' ')})`,
    takes: veh ? 'Anything: tanks, trucks, towed guns and infantry' : 'Infantry only (no vehicles)' };
}
