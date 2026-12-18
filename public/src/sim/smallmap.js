// Small map (Yusuf, Dec 18, IMG_0348): a shorter Invasion game on a cut-down map, chosen on the first screen.
// - The map loses everything west of grid easting 2 km and south of grid northing 3.5 km (he crossed them out).
// - The no-player zone grows by the piece he hatched in red: west of the West Coast Main Line, from the Bay Gateway
//   down to the Lune.
// - The attackers' HQ starts where he circled it (Skerton, east of the railway). Their rally posts still go anywhere in
//   the old blue zone (the full map's defenders' no-entry zone, the dashed blue line).
// - The defenders may go into that old blue zone. Their only no-entry zone is the piece he drew in blue: east of the
//   railway, west of a line at about easting 3.83 km, from the no-player zone down to his curved line south of the HQ.
//   Attacking artillery (guns and mortars) may not be bought or landed inside it.
// - The defenders' army base is at Jamea Al Kauthar, which is also the last objective.
// - Four objectives: 1 is Lancaster Castle and the Priory, or Central Lancaster High School (picked at random). After the
//   castle, 2 is Moorlands Islamic Centre and the buildings round it; after the high school, 2 is Masjid Noor, the
//   telephone exchange and the Royal Mail delivery office. 3 is always the Royal Lancaster Infirmary, 4 always
//   Jamea Al Kauthar.
// Outlines are lat/lon (traced from the screenshot with its grid labels: E km = 2 + (px - 204) / 282,
// N km = 7.5 - (py - 1025) / 282 on the 1470 x 2277 image; the railway edge and the objectives from the OSM data).
import { CANDIDATES } from './invasion.js';
import { cropToBounds } from './osm.js';

export const SMALL = {
  crop: { west: 2000, south: 3500 },   // metres east / north of the map grid's origin
  noPlayer: [[54.06235,-2.83093],[54.06588,-2.83093],[54.06904,-2.81664],[54.06712,-2.81472],[54.06554,-2.81342],[54.06455,-2.81267],[54.06349,-2.81196],[54.06246,-2.81132],[54.06142,-2.81069],[54.06061,-2.81034],[54.05977,-2.80991],[54.05623,-2.8166]],
  noEntry: [[54.06041,-2.81],[54.05959,-2.80684],[54.05863,-2.80358],[54.05809,-2.80141],[54.07257,-2.80141],[54.0725,-2.80271],[54.0729,-2.80376],[54.07231,-2.80485],[54.07201,-2.80592],[54.07138,-2.80701],[54.07108,-2.80808],[54.07023,-2.80913],[54.06976,-2.81022],[54.06935,-2.81129],[54.06919,-2.81238],[54.0687,-2.81345],[54.06841,-2.81533],[54.06713,-2.81444],[54.06554,-2.81314],[54.06455,-2.81242],[54.06349,-2.81172],[54.06246,-2.81108],[54.06142,-2.81045],[54.06061,-2.81007]],
  attacker: { lat: 54.06473, lon: -2.80765, name: 'Attacker HQ (Skerton)' },
  defender: { lat: 54.03439, lon: -2.80115, name: 'Army base (Jamea Al Kauthar)' },
  warehouse: { lat: 54.0326, lon: -2.8012, name: 'Supply warehouse' },
};

const find = name => CANDIDATES.flat().find(c => c.name === name);   // (looked up when a game starts: invasion.js imports this file)
const MOORLANDS = { name: 'Moorlands Islamic Centre', compound: 'mosque, school and the buildings round it, Dumbarton Road', poly: [[54.04685,-2.79358],[54.04685,-2.79165],[54.04596,-2.79165],[54.04596,-2.79358]] };
const NOOR = { name: 'Masjid Noor', compound: 'mosque, telephone exchange and Royal Mail delivery office, Dallas Road / Fenton Street', poly: [[54.04868,-2.80695],[54.04871,-2.80671],[54.04879,-2.80608],[54.0488,-2.806],[54.04848,-2.80364],[54.04812,-2.80297],[54.0481,-2.80297],[54.04752,-2.80285],[54.0475,-2.80307],[54.04751,-2.80328],[54.04814,-2.80679],[54.04816,-2.80682],[54.04818,-2.80685],[54.0482,-2.80686]] };

// The objective lists for setupInvasion: [candidates, pick] for each objective, objective 2 following objective 1.
export function smallObjectives(rand) {
  const castle = { ...find('Lancaster Castle'), name: 'Lancaster Castle and Priory' }, school = { ...find('Lancaster High School'), name: 'Central Lancaster High School' };
  const k = Math.min(1, Math.floor(rand() * 2));
  return [[[castle, school], k], [[k === 0 ? MOORLANDS : NOOR], 0], [[find('Royal Lancaster Infirmary')], 0], [[find('Jamea Al Kauthar')], 0]];
}

// Cut a loaded map down to the small map (in place). The grid keeps its origin, so grid references stay the same.
export function cropSmall(map) {
  const B = map.bounds, G = map.grid || { x0: B.minX, y0: B.maxY };
  map.grid = G;
  cropToBounds(map, { minX: Math.max(B.minX, G.x0 + SMALL.crop.west), minY: B.minY, maxX: B.maxX, maxY: Math.min(B.maxY, G.y0 - SMALL.crop.south) });
  map.small = true;
  return map;
}
