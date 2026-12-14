// Synthetic Overpass-format data for offline tests only (NOT real Lancaster geometry).
// It sits inside the Lancaster bbox so the scenario spawn points land on it.
export const FIXTURE_BBOX = { south: 54.0440, west: -2.8075, north: 54.0520, east: -2.7940 };
export function makeFixture({ boundary = false, riverFy = 0.2, riverGap = false, a683 = false } = {}) {
  const els = []; let id = 1;
  const lat0 = 54.0440, lon0 = -2.8075, dLat = 0.0080, dLon = 0.0135;
  const ll = (fy, fx) => ({ lat: lat0 + dLat * (1 - fy), lon: lon0 + dLon * fx });
  // streets every 0.1 of the box
  for (let i = 0.05; i < 1; i += 0.1) {
    els.push({ type: 'way', id: id++, tags: { highway: i > 0.4 && i < 0.6 ? 'primary' : 'residential', name: `Test St ${id}` }, geometry: [ll(i, 0), ll(i, 1)] });
    els.push({ type: 'way', id: id++, tags: { highway: 'residential' }, geometry: [ll(0, i), ll(1, i)] });
  }
  // buildings in each block, a range of storey sources
  let k = 0;
  for (let by = 0.07; by < 0.95; by += 0.1) for (let bx = 0.07; bx < 0.95; bx += 0.1) {
    k++; if (k % 4 === 0) continue; // leave some open blocks
    const s = 0.035, tags = { building: ['house', 'retail', 'apartments', 'commercial'][(k + 1) % 4] };
    if (k % 3 === 0) tags['building:levels'] = String(1 + (k % 5)); else if (k % 5 === 0) tags.height = '13';
    if (k === 47) tags.name = 'Test Town Hall';
    els.push({ type: 'way', id: id++, tags, geometry: [ll(by, bx), ll(by, bx + s), ll(by + s, bx + s), ll(by + s, bx), ll(by, bx)] });
    els.push({ type: 'way', id: id++, tags: { barrier: 'hedge' }, geometry: [ll(by + 0.06, bx), ll(by + 0.06, bx + 0.07)] });
    els.push({ type: 'node', id: id++, tags: { natural: 'tree' }, ...ll(by + 0.072, bx + 0.05) });
  }
  els.push({ type: 'way', id: id++, tags: { natural: 'tree_row' }, geometry: [ll(0.02, 0.1), ll(0.02, 0.6)] });
  els.push({ type: 'way', id: id++, tags: { waterway: 'river' }, geometry: [ll(-0.02, 0), ll(-0.02, 1)] });
  els.push({ type: 'way', id: id++, tags: { leisure: 'park' }, geometry: [ll(0.71, 0.71), ll(0.71, 0.79), ll(0.79, 0.79), ll(0.79, 0.71), ll(0.71, 0.71)] });
  els.push({ type: 'way', id: id++, tags: { landuse: 'industrial' }, geometry: [ll(0.5, 0.3), ll(0.5, 0.6), ll(0.8, 0.6), ll(0.8, 0.3), ll(0.5, 0.3)] });
  els.push({ type: 'way', id: id++, tags: { landuse: 'farmland' }, geometry: [ll(0.85, 0.05), ll(0.85, 0.5), ll(0.98, 0.5), ll(0.98, 0.05), ll(0.85, 0.05)] });
  els.push({ type: 'way', id: id++, tags: { railway: 'rail', electrified: 'contact_line' }, geometry: [ll(0.315, 0), ll(0.315, 1)] });
  els.push({ type: 'way', id: id++, tags: { railway: 'rail', bridge: 'yes', name: 'Test Viaduct' }, geometry: [ll(0.45, 0.15), ll(0.45, 0.3)] });
  els.push({ type: 'way', id: id++, tags: { highway: 'residential', bridge: 'yes', layer: '1', name: 'Test Bridge' }, geometry: [ll(0.29, 0.42), ll(0.34, 0.42)] });
  // a terrace row (one OSM way for the whole row) facing the street at fy 0.05
  // a pair of semi-detached houses and a detached house on the same street
  const box = (y0, x0, y1, x1) => [ll(y0, x0), ll(y0, x1), ll(y1, x1), ll(y1, x0), ll(y0, x0)];
  els.push({ type: 'way', id: id++, tags: { building: 'semidetached_house' }, geometry: box(0.06, 0.775, 0.07, 0.783) });
  els.push({ type: 'way', id: id++, tags: { building: 'semidetached_house' }, geometry: box(0.06, 0.783, 0.07, 0.791) });
  els.push({ type: 'way', id: id++, tags: { building: 'house' }, geometry: box(0.06, 0.80, 0.07, 0.81) });
  els.push({ type: 'way', id: id++, tags: { natural: 'wood' }, geometry: box(0.16, 0.26, 0.21, 0.31) });
  // a second terrace backing onto it, 40 m away, facing the street at fy 0.15, with a shed in between
  els.push({ type: 'way', id: id++, tags: { building: 'terrace', name: 'Back row' }, geometry: box(0.115, 0.375, 0.125, 0.425) });
  // a cobbled back alley just behind the front row (its yards are small; the land across the alley is garden too)
  els.push({ type: 'way', id: id++, tags: { highway: 'service', service: 'alley', surface: 'sett' }, geometry: [ll(0.0745, 0.36), ll(0.0745, 0.44)] });
  // an unnamed back alley behind the back row, closer to it than its street: the houses must still face the street
  els.push({ type: 'way', id: id++, tags: { highway: 'service', service: 'alley' }, geometry: [ll(0.105, 0.36), ll(0.105, 0.44)] });
  els.push({ type: 'way', id: id++, tags: { building: 'shed' }, geometry: box(0.09, 0.39, 0.093, 0.393) });
  els.push({ type: 'way', id: id++, tags: { building: 'terrace' }, geometry: [ll(0.06, 0.375), ll(0.06, 0.425), ll(0.07, 0.425), ll(0.07, 0.375), ll(0.06, 0.375)] });
  els.push({ type: 'way', id: id++, tags: { amenity: 'university', name: 'Lancaster University' }, geometry: [ll(0.6, 0.62), ll(0.6, 0.98), ll(0.98, 0.98), ll(0.98, 0.62), ll(0.6, 0.62)] });
  els.push({ type: 'way', id: id++, tags: { natural: 'wetland' }, geometry: [ll(0.0, 0.0), ll(0.0, 0.1), ll(0.05, 0.1), ll(0.05, 0.0), ll(0.0, 0.0)] });
  if (boundary) {
    if (!riverGap) els.push({ type: 'way', id: id++, tags: { waterway: 'river', name: 'River Lune' }, geometry: [ll(riverFy, -0.05), ll(riverFy, 0.5), ll(riverFy, 1.05)] });
    else {   // the Lune way stops (a weir), the water area carries on and the next way bends south: a straight extension would cut the corner
      els.push({ type: 'way', id: id++, tags: { waterway: 'river', name: 'River Lune' }, geometry: [ll(0.2, -0.05), ll(0.2, 0.5)] });
      els.push({ type: 'way', id: id++, tags: { natural: 'water', water: 'river' }, geometry: [ll(0.19, 0.49), ll(0.24, 0.81), ll(0.26, 0.81), ll(0.21, 0.49), ll(0.19, 0.49)] });
      els.push({ type: 'way', id: id++, tags: { waterway: 'river', name: 'River Lune' }, geometry: [ll(0.25, 0.8), ll(0.35, 1.05)] });
      els.push({ type: 'way', id: id++, tags: { building: 'house', name: 'Across the bend' }, geometry: box(0.22, 0.83, 0.23, 0.84) });
      els.push({ type: 'way', id: id++, tags: { building: 'house', name: 'Near bank' }, geometry: box(0.3, 0.8, 0.31, 0.81) });
    }
    els.push({ type: 'way', id: id++, tags: { highway: 'motorway', ref: 'M6', oneway: 'yes', lanes: '3' }, geometry: [ll(-0.05, 0.9), ll(0.5, 0.9), ll(1.05, 0.9)] });
    els.push({ type: 'way', id: id++, tags: { building: 'house', name: 'Beyond the M6' }, geometry: [ll(0.5, 0.95), ll(0.5, 0.96), ll(0.51, 0.96), ll(0.51, 0.95), ll(0.5, 0.95)] });
    els.push({ type: 'way', id: id++, tags: { highway: 'motorway', ref: 'M6', oneway: 'yes', lanes: '3' }, geometry: [ll(1.05, 0.875), ll(0.5, 0.875), ll(-0.05, 0.875)] });
  }
  if (a683) {   // the A683 north of the river (in two ways with a small gap at a junction): north of it is plain, roads only
    els.push({ type: 'way', id: id++, tags: { highway: 'trunk', ref: 'A683', name: 'Bay Gateway' }, geometry: [ll(0.1, -0.05), ll(0.09, 0.5)] });
    els.push({ type: 'way', id: id++, tags: { highway: 'trunk', ref: 'A683', name: 'Caton Road' }, geometry: [ll(0.0905, 0.505), ll(0.12, 1.05)] });
    els.push({ type: 'way', id: id++, tags: { building: 'house', name: 'Between river and A683' }, geometry: [ll(0.15, 0.31), ll(0.15, 0.32), ll(0.16, 0.32), ll(0.16, 0.31), ll(0.15, 0.31)] });
    els.push({ type: 'way', id: id++, tags: { building: 'house', name: 'North of the A683' }, geometry: [ll(0.03, 0.31), ll(0.03, 0.32), ll(0.04, 0.32), ll(0.04, 0.31), ll(0.03, 0.31)] });
  }
  return { elements: els };
}
