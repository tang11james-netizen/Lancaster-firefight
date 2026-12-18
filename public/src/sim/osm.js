// OpenStreetMap -> game map conversion. Pure JS, no DOM: runs in the browser and in Node.
// Map data (c) OpenStreetMap contributors, ODbL. https://www.openstreetmap.org/copyright

// Lancaster: the River Lune on the north and west, the M6 on the east, just past Lancaster
// University (Bailrigg) on the south. This rectangle is generous; osmToGameMap() then trims it to
// the real river and M6 lines found in the data (see clipPolygons). Edit here to change the area.
export const LANCASTER_BBOX = { south: 53.9985, west: -2.8600, north: 54.0850, east: -2.7050 }; // south edge: 1 km south of the north of Lancaster University (Dec 15; was 54.0075)
export const REFERENCE_POINT = { lat: 54.0496, lon: -2.8024 }; // Lancaster Castle: which side of the river / M6 to keep

// Dec 18 (Yusuf, Apple Maps screenshots IMG_0349/0350): extra street detail in two areas: brick walls and fences from
// OpenStreetMap (barrier=wall/fence/...), and brick walls round the back yards of the terraced houses there.
// Castle Hill, Meeting House Lane, Fenton Street and Dallas Road; and Moorlands (Balmoral Road, Melrose Street,
// Stirling Road, Argyle / Elgin / Dumbarton Road, East Road and the cemetery). Downloaded by scripts/fetch-barriers.mjs.
export const DETAIL_AREAS = [
  { name: 'Castle Hill and Fenton Street', south: 54.04591, west: -2.80820, north: 54.05116, east: -2.80178 },
  { name: 'Moorlands', south: 54.04473, west: -2.79566, north: 54.04790, east: -2.78831 },
];
// What a wall or fence is (drawn in its own colour; see-through ones don't block the view): stone, brick, retaining
// (a drop on one side), railings / metal fences, wooden fences. Heights are typical ones (my picks) unless OSM gives one.
const WALL_KINDS = { wall: 1, fence: 1, retaining_wall: 1, city_wall: 1, guard_rail: 1, handrail: 1, jersey_barrier: 1 };
export const WALL_HEIGHT = { stone: 1.5, brick: 1.8, retaining: 1.2, railing: 1.2, fence: 1.6 };
export function wallKind(t) {
  const mat = (t.material || t.wall || '').toLowerCase(), ft = (t.fence_type || '').toLowerCase();
  if (t.barrier === 'retaining_wall') return 'retaining';
  if (t.barrier === 'wall' || t.barrier === 'city_wall' || t.barrier === 'jersey_barrier') return mat === 'brick' ? 'brick' : 'stone';   // Lancaster's old walls are mostly sandstone
  if (/rail|metal|chain|bar|wire|mesh|pales|steel|iron/.test(ft + mat) || t.barrier === 'guard_rail' || t.barrier === 'handrail') return 'railing';
  return 'fence';
}
const inDetailArea = el => !!el.geometry && el.geometry.some(g => g && DETAIL_AREAS.some(a => g.lat >= a.south && g.lat <= a.north && g.lon >= a.west && g.lon <= a.east));
export const BARRIER_QUERY = bb => `way["barrier"~"^(wall|fence|retaining_wall|city_wall|guard_rail|handrail|jersey_barrier|kerb)$"]${bb};way["man_made"="embankment"]${bb};`;
export const STOREY_HEIGHT=2, ROOF_RISE=2;
const homes=new Set(['house','detached','semidetached_house','terrace','residential','bungalow','farm','apartments','cabin']);
export const residential=type=>homes.has(type);
import { addDetail } from './detail.js';
// Across the river (Skerton and the far bank) only the roads and railways are kept, up to this far from the
// river, on a plain background. Beyond the M6 stays blank.
export const FAR_BAND = 1500;
// Only part of the rectangle is generated: nothing in the leftmost 0.5 km (Dec 12, for a faster load). Since Dec 14 the
// map runs the full height again, up to 54.085 N (past the A683 everywhere). Since Dec 15 north of the A683 (Morecambe,
// Slyne, Halton) is generated in full detail too, like the rest of the map.
// Grid numbers keep the full rectangle's south-west corner as their origin, so a place keeps the same grid reference.
// Set to null to generate everything.
// Dec 16 (Yusuf): 1 km off the west edge, 0.5 km off the east and 0.5 km off the north, then another 250 m off the
// north and 500 m off the south (north = metres up from the full south edge, south = metres in from it;
// the full rectangle is 9564.6 m tall).
// Dec 17 (Yusuf, IMG_0347): the south edge moved up to grid northing 1.4 km, so the roundabout at Lancaster University is off the map.
export const CROP = { west: 1500, north: 8814.6, east: 6500, south: 1400 };   // metres from the full rectangle's west edge / south edge (Dec 15: 7 km east of grid 0)

const TILE = (b, nx, ny) => { const out = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push({ south: b.south + (b.north - b.south) * j / ny, north: b.south + (b.north - b.south) * (j + 1) / ny, west: b.west + (b.east - b.west) * i / nx, east: b.west + (b.east - b.west) * (i + 1) / nx }); return out; };
const BB = b => `(${b.south.toFixed(5)},${b.west.toFixed(5)},${b.north.toFixed(5)},${b.east.toFixed(5)})`;

// Several smaller Overpass queries instead of one huge one. Each task is a query body for a box; if the
// server times out or runs out of memory (it then returns HTTP 200 with a "remark" and only PART of the
// data) the box is split into four and retried, so a failure never leaves a silent hole in the map.
export function overpassTasks(b = LANCASTER_BBOX) {
  const roads = bb => `way["highway"]${bb};way["railway"~"^(rail|light_rail|narrow_gauge|tram|platform)$"]${bb};node["railway"="station"]${bb};way["man_made"="bridge"]${bb};relation["man_made"="bridge"]${bb};way["waterway"~"^(river|canal|stream|drain|riverbank|dock)$"]${bb};way["natural"="water"]${bb};relation["natural"="water"]${bb};way["landuse"~"^(basin|reservoir)$"]${bb};`;
  const buildings = bb => `way["building"]${bb};relation["building"]${bb};`;
  const land = bb => `way["landuse"]${bb};relation["landuse"]${bb};way["leisure"~"^(park|garden|pitch|playground|golf_course|recreation_ground|nature_reserve|sports_centre|track|common)$"]${bb};way["amenity"~"^(parking|school|university|college|hospital|grave_yard|place_of_worship)$"]${bb};way["natural"~"^(wood|scrub|heath|grassland|wetland|mud|sand|beach|bare_rock)$"]${bb};relation["natural"~"^(wood|scrub|heath|grassland|wetland)$"]${bb};way["aeroway"]${bb};`;
  const nature = bb => `way["barrier"="hedge"]${bb};node["natural"="tree"]${bb};way["natural"="tree_row"]${bb};`;
  const tasks = [];
  const add = (label, body, nx, ny) => TILE(b, nx, ny).forEach((t, i) => tasks.push({ name: `${label} ${i + 1}/${nx * ny}`, body, bbox: t }));
  add('roads, rail, rivers, bridges', roads, 2, 2); add('buildings', buildings, 3, 3); add('land use', land, 2, 2); add('hedges and trees', nature, 3, 3);
  for (const a of DETAIL_AREAS) if (a.south < b.north && a.north > b.south && a.west < b.east && a.east > b.west) tasks.push({ name: `walls and fences, ${a.name}`, body: BARRIER_QUERY, bbox: a });   // Dec 18
  return tasks;
}
const qlFor = (body, bb) => `[out:json][timeout:120];(${body(BB(bb))});out geom;`;
export function overpassQueries(b = LANCASTER_BBOX) { return overpassTasks(b).map(t => ({ name: t.name, ql: qlFor(t.body, t.bbox) })); }
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const wait = ms => new Promise(r => setTimeout(r, ms));

// Run all tasks one after another (polite to the public server), retrying, splitting and merging results.
export async function fetchOverpass(bbox = LANCASTER_BBOX, { fetchFn = fetch, onProgress = () => {}, endpoints = ENDPOINTS } = {}) {
  const tasks = overpassTasks(bbox), seen = new Set(), elements = []; let splits = 0;
  const run = async (task, bb, depth, label) => {
    const ql = qlFor(task.body, bb);
    let data = null, err = null;
    for (let attempt = 0; attempt < 8 && !data; attempt++) {
      try {
        const res = await fetchFn(endpoints[attempt % endpoints.length], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(ql), signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(200000) : undefined });   // a stuck connection is retried, not waited on for ever
        if (res.status === 429 || res.status >= 500) { err = new Error(`Overpass returned ${res.status}`); await wait(Math.min(30000, 3000 * (attempt + 1))); continue; }
        if (!res.ok) { err = new Error(`Overpass returned ${res.status}`); await wait(2000); continue; }
        const text = await res.text();
        if (!text.trimStart().startsWith('{')) { err = new Error('Overpass sent an error page instead of data'); await wait(Math.min(30000, 3000 * (attempt + 1))); continue; } // some mirrors answer 200 with XML
        const j = JSON.parse(text);
        if (j.remark && /runtime error|timed out|out of memory|too much/i.test(j.remark)) { err = new Error('Overpass: ' + j.remark); break; } // partial data: do not use it, split the area instead
        data = j;
      } catch (e) { err = e; await wait(3000); }
    }
    if (!data) {
      if (depth >= 3) throw err || new Error('Overpass failed');
      splits++; onProgress(`${label}: server struggled, splitting the area (${splits})…`);
      for (const part of TILE(bb, 2, 2)) await run(task, part, depth + 1, label);
      return;
    }
    for (const el of data.elements || []) { const k = el.type + el.id; if (!seen.has(k)) { seen.add(k); elements.push(el); } }
  };
  for (const [i, t] of tasks.entries()) { onProgress(`Downloading map data (${i + 1}/${tasks.length}): ${t.name}…`); await run(t, t.bbox, 0, t.name); await wait(600); }
  return { elements, splits };
}
export const OVERPASS_URL = ENDPOINTS[0];
export function overpassQuery(b = LANCASTER_BBOX) { return overpassQueries(b)[0].ql; } // kept for older callers

// Local tangent-plane projection: metres east (x) and south (y) of the bbox centre.
export function makeProjection(b = LANCASTER_BBOX) {
  const lat0 = (b.south + b.north) / 2, lon0 = (b.west + b.east) / 2;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
  return {
    lat0, lon0,
    toXY: (lat, lon) => [(lon - lon0) * kx, -(lat - lat0) * ky],
    toLatLon: (x, y) => [lat0 - y / ky, lon0 + x / kx],
  };
}

// Typical carriageway widths in metres (kerb to kerb) by OSM highway class. Overridden by the
// `width` tag, or by `lanes` (3.0 m a lane) when those are mapped.
const ROAD_WIDTH = {
  motorway: 14, trunk: 12, primary: 9, secondary: 7.5, tertiary: 6.5, unclassified: 5.5, residential: 5.5,
  motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 5.5, tertiary_link: 5,
  service: 3.5, living_street: 4.5, pedestrian: 5, footway: 1.8, path: 1.2, cycleway: 2.2,
  steps: 1.6, track: 3, bridleway: 2,
};
const FOOT_KINDS = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track', 'bridleway']);
const SIDEWALK_W = 1.8;

export function roadWidth(t) {
  const w = parseFloat(String(t.width || '').replace(',', '.'));
  if (Number.isFinite(w) && w > 0.5 && w < 40) return w;
  const lanes = parseInt(t.lanes, 10);
  // Motorway carriageway: lanes of 3.65 m, a 3.3 m hard shoulder and a 1 m strip by the central reservation.
  if (t.highway === 'motorway' && t.oneway === 'yes') return (lanes > 0 && lanes < 7 ? lanes : 3) * 3.65 + 3.3 + 1.0;
  const base = (t.highway === 'motorway' || t.highway === 'trunk') && t.oneway === 'yes' ? 7.5 : ROAD_WIDTH[t.highway] ?? 4.5;
  if (!FOOT_KINDS.has(t.highway) && lanes > 0 && lanes < 8) return Math.max(base * 0.7, lanes * 3.0 + (t.parking === 'yes' ? 2 : 0));
  return base;
}
function sidewalkCount(t) {
  const v = t.sidewalk || '';
  if (v === 'both') return 2; if (v === 'left' || v === 'right' || v === 'yes') return 1;
  return 0;
}

// Storeys when building:levels is missing: use height, else guess from building type.
const LEVELS_BY_TYPE = {
  house: 2, detached: 2, semidetached_house: 2, terrace: 2, residential: 3, apartments: 4,
  commercial: 3, retail: 2, office: 4, university: 4, college: 3, school: 2, hospital: 4,
  hotel: 4, church: 2, cathedral: 3, chapel: 1, castle: 3, civic: 3, public: 3,
  industrial: 2, warehouse: 2, garage: 1, garages: 1, shed: 1, roof: 1, hut: 1,
  kiosk: 1, toilets: 1, service: 1, parking: 3, train_station: 2, transportation: 1,
};

export function estimateLevels(tags) {
  const lv = parseFloat(tags['building:levels']);
  if (Number.isFinite(lv) && lv > 0) return { levels: Math.min(20, Math.round(lv)), source: 'osm' };
  const h = parseFloat(tags.height || tags['building:height']);
  if (Number.isFinite(h) && h > 0) return { levels: Math.max(1, Math.round(residential(tags.building) ? (h-ROOF_RISE)/STOREY_HEIGHT : h/STOREY_HEIGHT)), source: 'height' };
  return { levels: LEVELS_BY_TYPE[tags.building] ?? 2, source: 'type' };
}

// ---------- land use classes, roofs, clipping ----------
// Class of an area polygon, from its OSM tags. null = not a land-use area we draw.
export function classifyArea(t) {
  const lu = t.landuse, le = t.leisure, am = t.amenity, na = t.natural;
  if (am === 'university' || ((lu === 'education' || am === 'college') && /university/i.test(t.name || ''))) return 'university';
  if (na === 'wetland' || na === 'mud' || t.wetland) return null;   // wetlands / salt marsh are left out of the map
  if (lu === 'farmland' || lu === 'orchard' || lu === 'vineyard' || lu === 'greenhouse_horticulture' || lu === 'plant_nursery') return lu === 'orchard' ? 'orchard' : 'farmland';
  if (lu === 'meadow' || lu === 'pasture') return 'meadow';
  if (lu === 'farmyard') return 'farmyard';
  if (lu === 'residential') return 'residential';
  if (lu === 'commercial' || lu === 'retail') return 'commercial';
  if (lu === 'industrial' || lu === 'depot' || lu === 'port' || lu === 'harbour' || lu === 'quarry' && false) return 'industrial';
  if (lu === 'quarry') return 'quarry';
  if (lu === 'education' || lu === 'institutional' || lu === 'religious' || lu === 'military' || am === 'school' || am === 'university' || am === 'college' || am === 'hospital') return 'institutional';
  if (lu === 'railway') return 'railway';
  if (lu === 'garages' || am === 'parking') return 'parking';
  if (lu === 'construction' || lu === 'brownfield' || lu === 'landfill') return 'brownfield';
  if (lu === 'cemetery' || am === 'grave_yard') return 'cemetery';
  if (lu === 'allotments') return 'allotments';
  if (lu === 'grass' || lu === 'village_green' || lu === 'recreation_ground' || le === 'park' || le === 'garden' || le === 'common' || le === 'recreation_ground' || le === 'nature_reserve' || na === 'grassland') return 'grass';
  if (le === 'pitch' || le === 'playground' || le === 'track' || le === 'sports_centre' || le === 'golf_course') return le === 'golf_course' ? 'grass' : 'pitch';
  if (na === 'heath' || na === 'scrub') return 'heath';
  if (na === 'sand' || na === 'beach' || na === 'bare_rock') return 'sand';
  if (t.aeroway) return 'institutional';
  return null;
}
export const URBAN_CLASSES = new Set(['residential', 'commercial', 'industrial', 'institutional', 'railway', 'parking', 'brownfield', 'farmyard', 'quarry']);

const hash01 = id => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// Roof colours (Dec 12, Yusuf: fewer roof colours): every house roof is one brown; other buildings get one of
// a few flat colours by type. OSM roof:colour / roof:material tags are not used.
export const ROOF = { house: '#7a5642', metal: '#a2a9ad', flat: '#7d7d7a', church: '#6a6d73', glass: '#a9c7c9', uni: '#8f8f8c' };
export function roofColour(t, id, areaM2 = 0) {
  const b = t.building;
  if (['industrial', 'warehouse', 'factory', 'manufacture', 'hangar', 'storage', 'train_station', 'transportation'].includes(b)) return ROOF.metal;
  if (['church', 'chapel', 'cathedral', 'monastery', 'temple', 'castle', 'ruins'].includes(b)) return ROOF.church;
  if (['greenhouse', 'conservatory'].includes(b)) return ROOF.glass;
  if (['apartments', 'dormitory', 'commercial', 'retail', 'supermarket', 'office', 'hotel', 'university', 'college', 'school', 'hospital', 'civic', 'public', 'government', 'kindergarten', 'garage', 'garages', 'carport', 'roof', 'service', 'toilets', 'kiosk'].includes(b) || t['roof:shape'] === 'flat' || (b === 'yes' && areaM2 > 600)) return ROOF.flat;   // big untyped blocks: flat roofs
  return ROOF.house;   // houses, terraces, farm buildings, sheds and the rest
}

// ---------- geometry helpers ----------
export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Join polylines end to end by shared nodes; returns chains of points, longest first.
function joinLines(lines) {
  const key = p => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  const pool = lines.filter(l => l.length >= 2).map(l => l.slice()), chains = [];
  while (pool.length) {
    let chain = pool.shift(), grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i];
        if (key(l[0]) === key(chain[chain.length - 1])) { chain = chain.concat(l.slice(1)); pool.splice(i, 1); grew = true; break; }
        if (key(l[l.length - 1]) === key(chain[chain.length - 1])) { chain = chain.concat(l.slice(0, -1).reverse()); pool.splice(i, 1); grew = true; break; }
        if (key(l[l.length - 1]) === key(chain[0])) { chain = l.slice(0, -1).concat(chain); pool.splice(i, 1); grew = true; break; }
        if (key(l[0]) === key(chain[0])) { chain = l.slice(1).reverse().concat(chain); pool.splice(i, 1); grew = true; break; }
      }
    }
    chains.push(chain);
  }
  return chains.sort((a, b) => b.length - a.length);
}
const chainLen = c => { let l = 0; for (let i = 1; i < c.length; i++) l += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return l; };
// Like joinLines, but also bridges small gaps (a way split at a junction, a missing node) up to `tol` metres.
function joinLinesTol(lines, tol) {
  let chains = joinLines(lines);
  for (let guard = 0; guard < 500; guard++) {
    let best = null;
    for (let i = 0; i < chains.length; i++) for (let j = i + 1; j < chains.length; j++) for (const [ei, ej] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      const a = chains[i][ei ? chains[i].length - 1 : 0], b = chains[j][ej ? chains[j].length - 1 : 0], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (d < tol && (!best || d < best.d)) best = { d, i, j, ei, ej };
    }
    if (!best) break;
    const A = best.ei ? chains[best.i] : chains[best.i].slice().reverse(), B = best.ej ? chains[best.j].slice().reverse() : chains[best.j];
    chains = chains.filter((_, k) => k !== best.i && k !== best.j); chains.push(A.concat(B));
  }
  return chains.sort((a, b) => chainLen(b) - chainLen(a));
}
// Where does the ray from p in direction d leave the rectangle?
function rayToRect(p, d, R) {
  let best = Infinity;
  for (const [axis, v] of [[0, R.minX], [0, R.maxX], [1, R.minY], [1, R.maxY]]) {
    if (Math.abs(d[axis]) < 1e-9) continue;
    const t = (v - p[axis]) / d[axis]; if (t <= 0) continue;
    const q = [p[0] + d[0] * t, p[1] + d[1] * t];
    if (q[0] >= R.minX - 1 && q[0] <= R.maxX + 1 && q[1] >= R.minY - 1 && q[1] <= R.maxY + 1) best = Math.min(best, t);
  }
  return best === Infinity ? p : [p[0] + d[0] * best, p[1] + d[1] * best];
}
const perimT = (p, R) => { const W = R.maxX - R.minX, H = R.maxY - R.minY, e = 3;
  if (Math.abs(p[1] - R.minY) < e) return p[0] - R.minX; if (Math.abs(p[0] - R.maxX) < e) return W + p[1] - R.minY;
  if (Math.abs(p[1] - R.maxY) < e) return W + H + R.maxX - p[0]; return 2 * W + H + R.maxY - p[1]; };
// The part of the rectangle on the same side of `chain` (a river or motorway line) as `ref`.
export function sidePolygon(chain, R, ref) {
  // Clip the line to the rectangle (a river may cross it with no vertex inside), keeping the longest piece.
  const clipSeg = (p, q) => { let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [pp, qq] of [[-dx, p[0] - R.minX], [dx, R.maxX - p[0]], [-dy, p[1] - R.minY], [dy, R.maxY - p[1]]]) {
      if (Math.abs(pp) < 1e-12) { if (qq < 0) return null; } else { const r = qq / pp; if (pp < 0) { if (r > t1) return null; t0 = Math.max(t0, r); } else { if (r < t0) return null; t1 = Math.min(t1, r); } } }
    return t0 > t1 ? null : [[p[0] + dx * t0, p[1] + dy * t0], [p[0] + dx * t1, p[1] + dy * t1]]; };
  const pieces = []; let cur = [];
  for (let i = 1; i < chain.length; i++) { const c = clipSeg(chain[i - 1], chain[i]);
    if (!c) { if (cur.length) { pieces.push(cur); cur = []; } continue; }
    if (!cur.length) cur.push(c[0]); cur.push(c[1]);
    if (c[1][0] !== chain[i][0] || c[1][1] !== chain[i][1]) { pieces.push(cur); cur = []; } }
  if (cur.length) pieces.push(cur);
  pieces.sort((x, y) => y.length - x.length);
  const line0 = pieces[0]; if (!line0 || line0.length < 2) return null;
  const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  // Extend each end to the rectangle along the line's overall heading over its last ~200 m (not the last short segment).
  const endDir = atEnd => { const pts = atEnd ? line0.slice().reverse() : line0; let acc = 0; for (let i = 1; i < pts.length; i++) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (acc >= 200 || i === pts.length - 1) return dir(pts[i], pts[0]); } return dir(pts[1], pts[0]); };
  const a = rayToRect(line0[0], endDir(false), R), b = rayToRect(line0[line0.length - 1], endDir(true), R);
  const line = [a, ...line0, b];
  const W = R.maxX - R.minX, H = R.maxY - R.minY, total = 2 * W + 2 * H;
  const corners = [[0, [R.minX, R.minY]], [W, [R.maxX, R.minY]], [W + H, [R.maxX, R.maxY]], [2 * W + H, [R.minX, R.maxY]]];
  const ta = perimT(a, R), tb = perimT(b, R);
  const walk = fwd => { const pts = []; let t0 = tb, t1 = ta; // from the end b round to the start a
    const span = fwd ? ((t1 - t0) % total + total) % total : ((t0 - t1) % total + total) % total;
    for (const [t, c] of corners) { const d = fwd ? ((t - t0) % total + total) % total : ((t0 - t) % total + total) % total; if (d > 1e-6 && d < span) pts.push([d, c]); }
    return pts.sort((x, y) => x[0] - y[0]).map(q => q[1]); };
  for (const fwd of [true, false]) { const poly = [...line, ...walk(fwd)]; if (pointInPoly(ref[0], ref[1], poly)) return poly; }
  return null;
}

// Flood fill on a 10 m grid from the reference point, with the Lune (every way named Lune, and every water area
// it runs through) and the M6 as walls. Returns far(x, y) and a run-length packed copy for drawing.
export const FAR_CELL = 10;
export function farMask(map, luneLines, m6Lines, ref, R) {
  const C = FAR_CELL, w = Math.ceil((R.maxX - R.minX) / C) + 1, h = Math.ceil((R.maxY - R.minY) / C) + 1;
  if (w * h > 4e6 || !luneLines.length) return null;
  const wall = new Uint8Array(w * h), cx = x => Math.floor((x - R.minX) / C), cy = y => Math.floor((y - R.minY) / C);
  const mark = (i, j) => { if (i >= 0 && j >= 0 && i < w && j < h) wall[j * w + i] = 1; };
  const drawLine = ln => { for (let k = 1; k < ln.length; k++) { const [ax, ay] = ln[k - 1], [bx, by] = ln[k], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / (C * 0.4)));
    for (let t = 0; t <= n; t++) { const x = ax + (bx - ax) * t / n, y = ay + (by - ay) * t / n; mark(cx(x), cy(y)); } } };
  luneLines.forEach(drawLine); m6Lines.forEach(drawLine);
  // water areas the Lune runs through (its riverbank / estuary polygons)
  const lunePts = luneLines.flat();
  for (const wa of map.water) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of wa.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (!lunePts.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInPoly(x, y, wa.poly))) continue;
    for (let j = Math.max(0, cy(y0)); j <= Math.min(h - 1, cy(y1)); j++) {          // scanline fill
      const yy = R.minY + (j + 0.5) * C, xs = [];
      for (let k = 0, n = wa.poly.length; k < n; k++) { const [ax, ay] = wa.poly[k], [bx, by] = wa.poly[(k + 1) % n]; if ((ay > yy) !== (by > yy)) xs.push(ax + (yy - ay) / (by - ay) * (bx - ax)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, cx(xs[k])); i <= Math.min(w - 1, cx(xs[k + 1])); i++) wall[j * w + i] = 1;
    }
    drawLine([...wa.poly, wa.poly[0]]);
  }
  // flood from the castle
  const seen = new Uint8Array(w * h), q = new Int32Array(w * h); let qh = 0, qt = 0;
  let s0 = -1, best = Infinity; const ri = cx(ref[0]), rj = cy(ref[1]);
  for (let r = 0; r < 30 && s0 < 0; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const i = ri + di, j = rj + dj; if (i < 0 || j < 0 || i >= w || j >= h || wall[j * w + i]) continue; const d = di * di + dj * dj; if (d < best) { best = d; s0 = j * w + i; } }
  if (s0 < 0) return null;
  seen[s0] = 1; q[qt++] = s0;
  while (qh < qt) { const c = q[qh++], i = c % w;
    for (const n of [c - w, c + w, i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1]) if (n >= 0 && n < w * h && !seen[n] && !wall[n]) { seen[n] = 1; q[qt++] = n; } }
  if (qt < w * h * 0.05) return null;                     // the castle is boxed in: something is wrong, do not use it
  // wall cells take the side of the bank they touch (near wins), so buildings on the near bank are never lost
  const far = new Uint8Array(w * h);
  for (let c = 0; c < w * h; c++) {
    if (seen[c]) continue;
    if (wall[c]) { const i = c % w; let near = false; for (const n of [c - w, c + w, i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1]) if (n >= 0 && n < w * h && seen[n]) near = true; if (near) continue; }
    far[c] = 1;
  }
  const runs = []; let cur = 0, len = 0;                   // run lengths, starting with a run of near cells
  for (let c = 0; c < w * h; c++) { if (far[c] === cur) len++; else { runs.push(len); cur = far[c]; len = 1; } }
  runs.push(len);
  return { far: (x, y) => { const i = cx(x), j = cy(y); return i >= 0 && j >= 0 && i < w && j < h && far[j * w + i] === 1; },
    packed: { x0: R.minX, y0: R.minY, cell: C, w, h, runs } };
}

// The far side of a boundary polygon (everything outside it) on the same 10 m grid as farMask.
export function outsideMask(poly, R) {
  const C = FAR_CELL, w = Math.ceil((R.maxX - R.minX) / C) + 1, h = Math.ceil((R.maxY - R.minY) / C) + 1, far = new Uint8Array(w * h).fill(1);
  for (let j = 0; j < h; j++) { const yy = R.minY + (j + 0.5) * C, xs = [];
    for (let k = 0, n = poly.length; k < n; k++) { const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % n]; if ((ay > yy) !== (by > yy)) xs.push(ax + (yy - ay) / (by - ay) * (bx - ax)); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - R.minX) / C - 0.5)); i <= Math.min(w - 1, Math.floor((xs[k + 1] - R.minX) / C - 0.5)); i++) far[j * w + i] = 0; }
  const runs = []; let cur = 0, len = 0;
  for (let c = 0; c < w * h; c++) { if (far[c] === cur) len++; else { runs.push(len); cur = far[c]; len = 1; } }
  runs.push(len);
  const cx = x => Math.floor((x - R.minX) / C), cy = y => Math.floor((y - R.minY) / C);
  return { far: (x, y) => { const i = cx(x), j = cy(y); return i >= 0 && j >= 0 && i < w && j < h && far[j * w + i] === 1; }, packed: { x0: R.minX, y0: R.minY, cell: C, w, h, runs } };
}
// One line for the A683 across the map, west to east: the shortest way along the road's ways from its westmost end to
// its eastmost end (so a dual carriageway or a junction loop is followed once, never there and back). Ways meet where
// they share an end; small gaps (up to 150 m, e.g. a roundabout tagged without the ref) are bridged.
export function northEdgeChain(lines0, R, ref) {
  const lines = lines0.filter(l => l.length >= 2); if (!lines.length) return null;
  const nodes = [], nodeAt = p => { for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1]) < 2) return i; nodes.push(p); return nodes.length - 1; };
  const edges = [];   // [a, b, length, points a->b]
  for (const l of lines) edges.push([nodeAt(l[0]), nodeAt(l[l.length - 1]), chainLen(l), l]);
  const deg = nodes.map(() => 0); for (const [a, b] of edges) { deg[a]++; deg[b]++; }
  for (let i = 0; i < nodes.length; i++) if (deg[i] === 1) for (let j = 0; j < nodes.length; j++) if (j !== i) {   // bridge small gaps from loose ends
    const d = Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]); if (d < 150) edges.push([i, j, d * 1.5, [nodes[i], nodes[j]]]); }
  const adj = nodes.map(() => []); edges.forEach((e, k) => { adj[e[0]].push(k); adj[e[1]].push(k); });
  let s = 0, t = 0; nodes.forEach((p, i) => { if (p[0] < nodes[s][0]) s = i; if (p[0] > nodes[t][0]) t = i; });
  const dist = new Float64Array(nodes.length).fill(Infinity), via = new Int32Array(nodes.length).fill(-1), done = new Uint8Array(nodes.length); dist[s] = 0;
  for (;;) { let u = -1; for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === t) break; done[u] = 1;
    for (const k of adj[u]) { const e = edges[k], v = e[0] === u ? e[1] : e[0]; if (dist[u] + e[2] < dist[v]) { dist[v] = dist[u] + e[2]; via[v] = k; } } }
  if (dist[t] === Infinity) return null;
  let chain = [nodes[t]];
  for (let v = t; v !== s;) { const e = edges[via[v]], fwd = e[1] === v, pts = fwd ? e[3] : e[3].slice().reverse(); chain = pts.slice(0, -1).concat(chain); v = fwd ? e[0] : e[1]; }
  const side = sidePolygon(chain, R, ref);
  return side && !selfIntersects(side) ? chain : null;
}
// Shift a polyline sideways by d metres (vertex normals), so the kept area includes both banks of a river / both carriageways.
export function offsetChain(chain, d) {
  return chain.map((p, i) => { const a = chain[Math.max(0, i - 1)], b = chain[Math.min(chain.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [p[0] + (-dy / l) * d, p[1] + (dx / l) * d]; });
}
export function distToChain(x, y, chain) {
  let best = Infinity;
  for (let i = 1; i < chain.length; i++) { const [ax, ay] = chain[i - 1], [bx, by] = chain[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t)); }
  return best;
}
// Does the polygon cross itself? (A bad clip polygon would blank out parts of the town, so such a clip is not used.)
export function selfIntersects(poly0) {
  const poly = poly0.filter((p, i) => i === 0 || Math.hypot(p[0] - poly0[i - 1][0], p[1] - poly0[i - 1][1]) > 0.01), n = poly.length;
  const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = poly[i], b = poly[(i + 1) % n], c = poly[j], d = poly[(j + 1) % n];
    if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;   // proper crossing only: touching / collinear edges are fine
  }
  return false;
}
const r1 = v => Math.round(v * 10) / 10;
function wayCoords(geom) { return (geom || []).filter(Boolean).map(g => [g.lat, g.lon]); }
function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a / 2);
}
function joinRings(segments) {
  const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const rings = [], pool = segments.map(s => s.slice());
  while (pool.length) {
    let ring = pool.shift(), guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 2000) {
      const end = key(ring[ring.length - 1]);
      const i = pool.findIndex(s => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (i < 0) break;
      let sg = pool.splice(i, 1)[0];
      if (key(sg[0]) !== end) sg = sg.reverse();
      ring = ring.concat(sg.slice(1));
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
const RAIL_KINDS = new Set(['rail', 'light_rail', 'narrow_gauge', 'tram']);
const WATER_LINE_WIDTH = { river: 30, canal: 9, stream: 3, drain: 2, dock: 20 };

// Convert raw Overpass JSON into a compact, JSON-serialisable game map.
export function osmToGameMap(raw, bbox = LANCASTER_BBOX, { clip = true, crop } = {}) {
  if (crop === undefined) crop = ['south', 'west', 'north', 'east'].every(k => bbox[k] === LANCASTER_BBOX[k]) ? CROP : null;   // the crop is for the Lancaster map only
  const proj = makeProjection(bbox);
  const P = ([lat, lon]) => proj.toXY(lat, lon).map(r1);
  const [x0, y0] = proj.toXY(bbox.north, bbox.west), [x1, y1] = proj.toXY(bbox.south, bbox.east);
  const map = {
    format: 7, attribution: '© OpenStreetMap contributors (ODbL)',
    bbox, bounds: { minX: r1(x0), minY: r1(y0), maxX: r1(x1), maxY: r1(y1) }, boundary: [],
    roads: [], rails: [], platforms: [], stations: [], bridges: [], bridgeAreas: [], buildings: [], hedges: [], walls: [], trees: [], woods: [],
    treeRows: [], water: [], rivers: [], areas: [],
  };
  const riverLines = [], allRiverLines = [], m6Lines = [], a683Lines = [];
  for (const el of raw.elements || []) {
    const t = el.tags || {}, id = `${el.type[0]}${el.id}`;
    const rings = () => {
      if (el.type === 'way') { const c = wayCoords(el.geometry); return c.length >= 4 ? [c] : []; }
      if (el.type === 'relation') return joinRings((el.members || []).filter(m => m.type === 'way' && m.role !== 'inner').map(m => wayCoords(m.geometry)).filter(c => c.length >= 2));
      return [];
    };
    const line = () => wayCoords(el.geometry).map(P);
    if (t.building && t.building !== 'no') {
      const { levels, source } = estimateLevels(t);
      for (const ring of rings()) {
        const poly = ring.map(P); const area = polyArea(poly);
        if (area < 6) continue;
        map.buildings.push({ id, name: t.name || null, type: t.building, levels, levelsSource: source, roof: roofColour(t, id, area), area: Math.round(area), poly });
      }
    } else if (t.highway && el.type === 'way') {
      if (['construction', 'proposed', 'platform', 'bus_stop', 'elevator'].includes(t.highway)) continue;
      const ln = line(); if (ln.length < 2) continue;
      if (t.tunnel && t.tunnel !== 'no') continue; // underground: not on the surface map
      const foot = FOOT_KINDS.has(t.highway), lanes = parseInt(t.lanes, 10) || null;
      const m6 = t.highway === 'motorway' && /\bM6\b/.test(t.ref || '');
      if (m6) m6Lines.push(wayCoords(el.geometry).map(P));
      if (/\bA683\b/.test(t.ref || '') && !/_link$/.test(t.highway)) a683Lines.push(wayCoords(el.geometry).map(P));
      map.roads.push({ id, kind: t.highway, sub: t.footway || t.service || null, name: t.name || null, ref: t.ref || null, width: r1(roadWidth(t)), area: t.area === 'yes', m6,
        foot, lanes: lanes || (foot ? 0 : t.highway === 'motorway' ? 3 : ['primary', 'trunk', 'secondary', 'tertiary', 'unclassified', 'residential'].includes(t.highway) ? 2 : 1),
        oneway: t.oneway === 'yes', sidewalk: sidewalkCount(t), bridge: !!(t.bridge && t.bridge !== 'no'), layer: parseInt(t.layer, 10) || 0,
        surface: t.surface || null, line: ln });
    } else if (t.railway && el.type === 'way' && RAIL_KINDS.has(t.railway)) {
      if (t.tunnel && t.tunnel !== 'no') continue;
      if (['abandoned', 'disused', 'razed'].includes(t.railway)) continue;
      const ln = line(); if (ln.length >= 2) map.rails.push({ id, kind: t.railway, name: t.name || null, service: t.service || null, electrified: !!(t.electrified && t.electrified !== 'no'), bridge: !!(t.bridge && t.bridge !== 'no'), layer: parseInt(t.layer, 10) || 0, line: ln });
    } else if (t.railway === 'platform' && el.type === 'way') {
      const ring = rings()[0]; if (ring) map.platforms.push({ id, poly: ring.map(P) });
    } else if (t.railway === 'station' && el.type === 'node') {
      const [x, y] = P([el.lat, el.lon]); map.stations.push({ id, name: t.name || 'Station', x, y });
    } else if (t.man_made === 'bridge') {
      for (const ring of rings()) map.bridgeAreas.push({ id, name: t.name || null, poly: ring.map(P) });
    } else if (WALL_KINDS[t.barrier] && el.type === 'way' && !t.leisure && !t.landuse && !t.amenity && inDetailArea(el)) {   // Dec 18: walls and fences, only in the street-detail areas
      const ln = line(); if (ln.length < 2) continue;
      const kind = wallKind(t), h = parseFloat(t.height); map.walls.push({ id, kind, h: r1(h > 0 && h < 6 ? h : WALL_HEIGHT[kind]), line: ln });
    } else if (t.barrier === 'hedge' && el.type === 'way') {
      const ln = line(); if (ln.length >= 2) map.hedges.push({ id, line: ln });
    } else if (t.natural === 'tree' && el.type === 'node') {
      const [x, y] = P([el.lat, el.lon]); map.trees.push({ id, x, y, r: 3 });
    } else if (t.natural === 'tree_row' && el.type === 'way') {
      map.treeRows.push({ id, line: line() });
    } else if (t.natural === 'wood' || t.landuse === 'forest') {
      for (const ring of rings()) map.woods.push({ id, kind: 'wood', poly: ring.map(P) });
    } else if (t.natural === 'wetland' && t.wetland === 'tidalflat') {   // the Lune estuary's bed (mapped as tidal flats, not water): drawn as river
      for (const ring of rings()) map.water.push({ id, tidal: true, poly: ring.map(P) });
    } else if (t.natural === 'water' || t.waterway === 'riverbank' || t.waterway === 'dock' && el.type === 'way' && false || t.landuse === 'basin' || t.landuse === 'reservoir') {
      for (const ring of rings()) map.water.push({ id, poly: ring.map(P) });
    } else if (t.waterway && el.type === 'way') {
      if (t.tunnel && t.tunnel !== 'no' || t.waterway === 'dock') { if (t.waterway === 'dock') for (const ring of rings()) map.water.push({ id, poly: ring.map(P) }); continue; }
      const ln = line();
      if (t.waterway === 'river') allRiverLines.push(ln);
      if (t.waterway === 'river' && /lune/i.test(t.name || '')) riverLines.push(ln);
      map.rivers.push({ id, kind: t.waterway, name: t.name || null, width: WATER_LINE_WIDTH[t.waterway] ?? 3, bridge: !!(t.bridge || t.man_made === 'aqueduct'), line: ln });
    } else {
      const cls = classifyArea(t);
      if (cls) for (const ring of rings()) { const poly = ring.map(P); map.areas.push({ id, kind: cls, name: t.name || null, sub: t.landuse || t.leisure || t.amenity || t.natural || t.aeroway, surface: t.surface || null, field: Math.floor(hash01(id) * 6), area: Math.round(polyArea(poly)), poly }); }
    }
  }

  // One road, one width: the ways of a named / numbered road (same class, same one-way-ness) all get the width most of
  // its length has, so a road does not swell or narrow from one way to the next (an odd lanes tag on one short piece).
  { const groups = new Map();
    for (const r of map.roads) { if (r.foot || r.m6 || !(r.ref || r.name)) continue; const k = r.kind + '|' + (r.ref || r.name) + '|' + r.oneway; (groups.get(k) || groups.set(k, []).get(k)).push(r); }
    for (const list of groups.values()) { if (list.length < 2) continue; const len = new Map();
      for (const r of list) len.set(r.width, (len.get(r.width) || 0) + chainLen(r.line));
      const w = [...len.entries()].sort((a, b) => b[1] - a[1])[0][0]; for (const r of list) r.width = w; } }
  // --- Trim to the river (north and west) and the M6 (east), keeping the side with Lancaster Castle. ---
  const R = map.bounds, ref = proj.toXY(REFERENCE_POINT.lat, REFERENCE_POINT.lon); let m6c = null;
  let river = null, northLine = null;
  if (clip) {
    const chains = [];
    river = joinLinesTol(riverLines, 250)[0];
    if (!river) river = joinLinesTol(allRiverLines, 250)[0];                      // no way named Lune: use the longest river
    // Since Dec 14 the map runs north to the A683 (the Bay Gateway, Morecambe - M6) and right across the M6: everything
    // south of the A683 is generated in full, everything north of it is plain with roads only (as Skerton was).
    northLine = a683Lines.length ? northEdgeChain(a683Lines, R, ref) : null;
    // Dec 15: the A683 is no longer an edge: north of it is generated in full too. Its line is still kept (map.chains.a683).
    if (northLine) { map.chains = { a683: northLine.map(p => [r1(p[0]), r1(p[1])]) }; }
    else {   // older maps (and the test fixture): the river is the north edge, the M6 the east edge
      if (river) chains.push(['river', river, 45, false]);   // river: the far bank is kept, but plain
      m6c = joinLinesTol(m6Lines, 120); const longest = m6c.length ? chainLen(m6c[0]) : 0;
      const m6 = m6c.filter(c => chainLen(c) > longest * 0.5).sort((a, b) => b.reduce((s, p) => s + p[0], 0) / b.length - a.reduce((s, p) => s + p[0], 0) / a.length)[0]; // eastmost carriageway
      if (m6) chains.push(['m6', m6, 25, true]);              // M6: beyond it is blank (void)
    }
    for (const [name, ch, margin, isVoid] of chains) {
      // strict = exactly up to the line (buildings and land stop here); poly = a margin beyond it, so bridges and both carriageways end properly.
      const strict = sidePolygon(ch, R, ref); let poly = null;
      if (!strict || selfIntersects(strict)) { (map.warnings = map.warnings || []).push(`${name}: could not build a clean boundary, map not trimmed on that side`); continue; }
      for (const sign of [1, -1]) { const cand = sidePolygon(offsetChain(ch, sign * margin), R, ref); if (cand && pointInPoly(...ch[Math.floor(ch.length / 2)], cand)) { poly = cand; break; } }
      if (!poly || selfIntersects(poly)) poly = strict;   // a margin that folds over itself is not used
      if (poly) { const f = q => q.map(p => [r1(p[0]), r1(p[1])]); map.boundary.push({ name, void: isVoid, poly: f(poly), strict: f(strict || poly) }); map.chains = map.chains || {}; map.chains[name] = ch.map(p => [r1(p[0]), r1(p[1])]); }
    }
  }
  // Inside the M6 (void boundaries) everything is kept. Across the river only a plain band is kept: buildings,
  // roads and railways (flagged far), no land use, trees, hedges or gardens.
  const voids = map.boundary.filter(b => b.void), banks = map.boundary.filter(b => !b.void), riverCh = river, farCh = map.chains && (map.chains.a683 || map.chains.river);
  const inWide = (x, y) => voids.every(b => pointInPoly(x, y, b.poly)), inStrict = (x, y) => voids.every(b => pointInPoly(x, y, b.strict));
  // The river polygon alone can cut corners (a Lune way that stops at a weir or an island is extended in a straight
  // line), so the far bank is also found by flooding out from the castle: anything the flood cannot reach without
  // crossing the Lune (any of its ways, or its water area) is across the river.
  const northB = map.boundary.find(b => b.name === 'a683');
  const mask = northB ? outsideMask(northB.strict, R) : clip && riverCh && !northLine ? farMask(map, riverLines, [], ref, R) : null;
  if (mask) map.farGrid = mask.packed;
  if (northB || northLine) { const bank = farMask(map, riverLines, [], ref, R); if (bank) map.bankGrid = bank.packed; }   // the Lune's north bank (the defenders' base)
  const nearSide = (x, y) => banks.every(b => pointInPoly(x, y, b.strict)) && (!mask || !mask.far(x, y));
  const inBand = (x, y) => !farCh || map.chains.a683 || distToChain(x, y, farCh) < FAR_BAND;   // north of the A683 every road is kept, up to the map edge (no roads stopping in the middle of nowhere)
  const inBounds = (x, y) => inStrict(x, y) && nearSide(x, y);
  const anyIn = pts => !map.boundary.length || pts.some(([x, y]) => inBounds(x, y));
  const nearRiver = pts => riverCh && pts.some(([x, y]) => distToChain(x, y, riverCh) < 150);
  const inRect = (x, y) => x >= R.minX && x <= R.maxX && y >= R.minY && y <= R.maxY;
  if (map.boundary.length) {
    map.buildings = map.buildings.filter(b => { const [x, y] = centroidOf(b.poly); if (!inStrict(x, y)) return false; return nearSide(x, y); });   // across the river: no buildings, only roads and railways
    for (const k of ['roads', 'rails']) map[k] = map[k].filter(o => {
      if (o.m6) return o.line.some(([x, y]) => inRect(x, y));                         // the M6 is always kept, end to end
      if (!o.line.some(([x, y]) => inWide(x, y))) return false;
      if (o.bridge && nearRiver(o.line)) return true;                                   // every bridge over the Lune stays
      if (o.line.some(([x, y]) => nearSide(x, y))) return true;
      if (o.foot || o.service === 'yard' || o.service === 'siding') return false;      // far side: main roads and lines only
      if (!o.line.some(([x, y]) => inBand(x, y))) return false;
      o.far = true; return true;
    });
    for (const k of ['hedges', 'treeRows']) map[k] = map[k].filter(o => anyIn(o.line));
    for (const k of ['woods', 'areas', 'platforms']) map[k] = map[k].filter(o => anyIn(o.poly));
    map.bridgeAreas = map.bridgeAreas.filter(o => anyIn(o.poly) || nearRiver(o.poly));
    map.water = map.water.filter(o => o.poly.some(([x, y]) => inWide(x, y)));
    map.trees = map.trees.filter(t => inBounds(t.x, t.y)); map.stations = map.stations.filter(t => inBounds(t.x, t.y));
  }

  // --- Crop to the generated part of the map (CROP): drop everything wholly outside it, before the detail pass. ---
  if (crop) cropMap(map, crop);

  // Universities (Lancaster, Cumbria) are kept simple: a grey campus with plain grey flat-roofed buildings,
  // no trees, hedges, paths or gardens, only the through roads.
  const unis = map.areas.filter(a => a.kind === 'university' && a.area > 5000);
  if (unis.length) {
    const inUni = (x, y) => unis.some(u => pointInPoly(x, y, u.poly));
    const allIn = pts => pts.every(([x, y]) => inUni(x, y));
    for (const b of map.buildings) if (inUni(...centroidOf(b.poly))) { b.uni = true; b.roof = ROOF.uni; }
    map.trees = map.trees.filter(t => !inUni(t.x, t.y));
    map.treeRows = map.treeRows.filter(r => !allIn(r.line)); map.hedges = map.hedges.filter(h => !allIn(h.line));
    map.woods = map.woods.filter(w => !allIn(w.poly));
    map.areas = map.areas.filter(a => a.kind === 'university' || !allIn(a.poly));
    const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'unclassified']);
    map.roads = map.roads.filter(r => MAJOR.has(r.kind) || r.bridge || !allIn(r.line));
  }
  // Tree rows become individual trees every ~7 m so they act as cover.
  for (const row of map.treeRows) for (let i = 1; i < row.line.length; i++) {
    const [ax, ay] = row.line[i - 1], [bx, by] = row.line[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 7));
    for (let k = 0; k < n; k++) map.trees.push({ id: `${row.id}_${i}_${k}`, x: r1(ax + (bx - ax) * k / n), y: r1(ay + (by - ay) * k / n), r: 3 });
  }
  // Hedgerows around fields: farmland and meadows get a hedge along edges that have none mapped.
  const real = new Set(); const cellKey = (x, y) => Math.floor(x / 12) + ',' + Math.floor(y / 12);
  for (const h of map.hedges) for (let i = 1; i < h.line.length; i++) { const [ax, ay] = h.line[i - 1], [bx, by] = h.line[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 6); for (let k = 0; k <= n; k++) real.add(cellKey(ax + (bx - ax) * k / n, ay + (by - ay) * k / n)); }
  let syn = 0;
  for (const a of map.areas) if ((a.kind === 'farmland' || a.kind === 'meadow') && a.area > 2500 && syn < 8000) {
    for (let i = 0; i < a.poly.length; i++) {
      const p = a.poly[i], q = a.poly[(i + 1) % a.poly.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 10) continue;
      let covered = 0, n = Math.ceil(len / 6); for (let k = 0; k <= n; k++) if (real.has(cellKey(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n))) covered++;
      if (covered / (n + 1) < 0.4) { map.hedges.push({ id: `${a.id}_h${i}`, syn: true, line: [p, q] }); syn++; }
    }
  }
  // Bridges (any road, path or railway on a bridge) for the map key and labels.
  for (const r of map.roads) if (r.bridge) map.bridges.push({ id: r.id, name: r.name, kind: r.kind, rail: false, width: r.width, line: r.line });
  for (const r of map.rails) if (r.bridge) map.bridges.push({ id: r.id, name: r.name, kind: r.kind, rail: true, width: 4, line: r.line });
  // Which land use is each building in? (for the paved surround in towns)
  const idx = new Map(); const ck = (i, j) => i + ',' + j;
  for (const [ai, a] of map.areas.entries()) { if (!URBAN_CLASSES.has(a.kind) && !['farmland', 'meadow', 'grass', 'orchard', 'cemetery', 'allotments', 'pitch', 'heath', 'wetland', 'sand'].includes(a.kind)) continue;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9; for (const [x, y] of a.poly) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
    a.bb = [bx0, by0, bx1, by1].map(r1);
    for (let i = Math.floor(bx0 / 300); i <= Math.floor(bx1 / 300); i++) for (let j = Math.floor(by0 / 300); j <= Math.floor(by1 / 300); j++) { const k = ck(i, j); (idx.get(k) || idx.set(k, []).get(k)).push(ai); } }
  for (const b of map.buildings) {
    const [cx, cy] = centroidOf(b.poly); let best = null, ba = Infinity;
    for (const ai of idx.get(ck(Math.floor(cx / 300), Math.floor(cy / 300))) || []) { const a = map.areas[ai]; if (cx < a.bb[0] || cx > a.bb[2] || cy < a.bb[1] || cy > a.bb[3] || a.area >= ba) continue; if (pointInPoly(cx, cy, a.poly)) { best = a; ba = a.area; } }
    b.zone = best ? best.kind : null;
  }
  // Gardens and yards with fences, terraces split into houses, doors and windows, railway fences.
  addDetail(map);
  yardWalls(map, proj);
  return map;
}
// Shrink map.bounds to the CROP rectangle and drop what lies wholly outside it. The river / M6 boundaries were already
// worked out on the full rectangle (so the clip is the same as before); the far-bank grid is cut down to the new bounds.
export function cropMap(map, crop) {
  const F = map.bounds;
  map.grid = { x0: F.minX, y0: F.maxY };                       // grid origin: the full map's south-west corner
  const R = { minX: r1(F.minX + crop.west), minY: r1(Math.max(F.minY, F.maxY - crop.north)), maxX: crop.east ? r1(Math.min(F.maxX, F.minX + crop.east)) : F.maxX, maxY: r1(F.maxY - (crop.south || 0)) };
  return cropToBounds(map, R);
}
// Shrink map.bounds to R and drop what lies wholly outside it (also used on a finished map: the small map, Dec 18).
export function cropToBounds(map, R) {
  map.bounds = R;
  const PAD = 30;                                               // keep things that poke a little over the edge
  const hit = pts => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return c >= R.minX - PAD && a <= R.maxX + PAD && d >= R.minY - PAD && b <= R.maxY + PAD; };
  const inR = ([x, y]) => x >= R.minX && x <= R.maxX && y >= R.minY && y <= R.maxY;
  for (const k of ['roads', 'rails', 'hedges', 'treeRows', 'rivers', 'fences', 'railFences', 'walls']) if (map[k]) map[k] = map[k].filter(o => o.m6 || hit(o.line));
  for (const k of ['woods', 'areas', 'platforms', 'bridgeAreas', 'water']) if (map[k]) map[k] = map[k].filter(o => hit(o.poly));
  if (map.buildings && map.gardens) {   // gardens point at their house by index: keep the pairs together
    const keep = map.buildings.map(b => inR(centroidOf(b.poly))), idx = []; let n = 0; for (const k of keep) idx.push(k ? n++ : -1);
    map.gardens = map.gardens.filter(g => g.b == null ? hit(g.poly) : keep[g.b]).map(g => g.b == null ? g : { ...g, b: idx[g.b] });
    map.buildings = map.buildings.filter((b, i) => keep[i]);
  } else if (map.buildings) map.buildings = map.buildings.filter(b => inR(centroidOf(b.poly)));
  for (const k of ['trees', 'stations']) if (map[k]) map[k] = map[k].filter(t => inR([t.x, t.y]));
  for (const key of ['farGrid', 'bankGrid']) { const G = map[key];
  if (G) {   // re-pack the far-side grid for the cropped rectangle
    const full = new Uint8Array(G.w * G.h); let k = 0, f = 0; for (const n of G.runs) { if (f) full.fill(1, k, k + n); k += n; f ^= 1; }
    const i0 = Math.max(0, Math.floor((R.minX - G.x0) / G.cell)), j0 = Math.max(0, Math.floor((R.minY - G.y0) / G.cell));
    const w = G.w - i0, h = G.h - j0, runs = []; let cur = 0, len = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = full[(j + j0) * G.w + i + i0]; if (v === cur) len++; else { runs.push(len); cur = v; len = 1; } }
    runs.push(len);
    map[key] = { x0: G.x0 + i0 * G.cell, y0: G.y0 + j0 * G.cell, cell: G.cell, w, h, runs };
  } }
  return map;
}
// Dec 18 (Yusuf's Apple Maps views of Balmoral Road and Fenton Street): the terraced houses' back yards there are walled
// in brick, which OpenStreetMap doesn't map. In the street-detail areas only, each small house plot gets brick walls
// along both sides of its back yard and across the back (with a 1 m gate in the middle), unless OSM already has a wall
// there. From the plots in detail.js (OSM building outlines), so nothing is invented beyond the yard edges.
const YARD_TYPES = new Set(['terrace', 'house', 'residential', 'yes', 'semidetached_house']);
function yardWalls(map, proj) {
  if (!map.gardens || !map.walls) return;
  const boxes = DETAIL_AREAS.map(a => { const [x0, y0] = proj.toXY(a.north, a.west), [x1, y1] = proj.toXY(a.south, a.east); return [x0, y0, x1, y1]; });
  const inBox = ([x, y]) => boxes.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  const near = [];   // OSM walls already there (midpoints, 1 m steps)
  for (const w of map.walls) for (let i = 1; i < w.line.length; i++) { const [ax, ay] = w.line[i - 1], [bx, by] = w.line[i], n = Math.ceil(Math.hypot(bx - ax, by - ay)); for (let k = 0; k <= n; k++) near.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]); }
  const grid = new Map(), key = (x, y) => Math.floor(x / 4) + ',' + Math.floor(y / 4);
  for (const p of near) { const k = key(...p); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
  const covered = (x, y) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get((Math.floor(x / 4) + i) + ',' + (Math.floor(y / 4) + j)) || []) if (Math.hypot(p[0] - x, p[1] - y) < 1.2) return true; return false; };
  const seen = new Set(), out = [];
  const add = (a, b, id) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.8) return;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = Math.round(m[0] * 2) + ',' + Math.round(m[1] * 2); if (seen.has(k) || covered(...m)) return; seen.add(k);
    out.push({ id, kind: 'brick', h: WALL_HEIGHT.brick, yard: true, line: [a.map(r1), b.map(r1)] }); };
  map.gardens.forEach((g, gi) => {
    const b = map.buildings[g.b]; if (g.across || !b || !YARD_TYPES.has(b.type) || b.area > 160 || !(g.back > 0.8 && g.back <= 14) || !inBox(g.poly[0])) return;
    const [p0, p1, p2, p3] = g.poly, along = (p, q, d) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + (q[0] - p[0]) * d / L, p[1] + (q[1] - p[1]) * d / L]; };
    add(p0, along(p0, p3, g.back), `${b.id}_y${gi}l`); add(p1, along(p1, p2, g.back), `${b.id}_y${gi}r`);
    const w = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (w > 3) { add(p0, along(p0, p1, w / 2 - 0.5), `${b.id}_y${gi}b`); add(along(p0, p1, w / 2 + 0.5), p1, `${b.id}_y${gi}c`); } else add(p0, p1, `${b.id}_y${gi}b`);
  });
  map.walls.push(...out);
}
export function centroidOf(poly) { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; }

export function summariseMap(m) {
  const src = { osm: 0, height: 0, type: 0 }, kinds = {};
  for (const b of m.buildings) src[b.levelsSource]++;
  for (const a of m.areas) kinds[a.kind] = (kinds[a.kind] || 0) + 1;
  return { roads: m.roads.length, rails: m.rails.length, bridges: m.bridges.length, buildings: m.buildings.length, farSide: m.buildings.filter(b => b.far).length, university: m.buildings.filter(b => b.uni).length, gardens: (m.gardens || []).length, openings: m.buildings.reduce((s, b) => s + (b.open ? b.open.length / 4 : 0), 0), railFences: (m.railFences || []).length, levelsFrom: src, hedges: m.hedges.length, trees: m.trees.length, woods: m.woods.length, water: m.water.length + m.rivers.length, areas: kinds, boundary: m.boundary.map(b => b.name) };
}
