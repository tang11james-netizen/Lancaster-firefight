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
// Dec 18 (Yusuf, IMG_0360/0361/0352): the castle cut down to the castle and Priory hill, Moorlands moved onto the
// terraced streets east of the mosque, and the high school grown east over its playing fields (his red outlines,
// traced against the grid lines in each screenshot).
const MOORLANDS = { name: 'Moorlands Islamic Centre', compound: 'terraced streets east of the mosque, Dumbarton Road', poly: [[54.04633,-2.79102],[54.04599,-2.79103],[54.04597,-2.79111],[54.04597,-2.79179],[54.04598,-2.79206],[54.04601,-2.79217],[54.04602,-2.79296],[54.04617,-2.79293],[54.04643,-2.79277],[54.04668,-2.79269],[54.04668,-2.7921],[54.04664,-2.79172],[54.04666,-2.79154],[54.04675,-2.79136],[54.04673,-2.79104]] };
const CASTLE = [[54.05009,-2.80434],[54.04994,-2.80433],[54.04989,-2.80428],[54.04984,-2.80434],[54.04979,-2.80435],[54.04932,-2.80428],[54.04913,-2.80434],[54.04916,-2.80468],[54.04915,-2.80506],[54.04924,-2.80541],[54.04926,-2.80578],[54.04934,-2.80603],[54.04935,-2.80633],[54.04948,-2.80652],[54.04994,-2.80695],[54.05021,-2.80702],[54.05038,-2.80701],[54.05056,-2.80695],[54.05078,-2.80675],[54.05098,-2.80646],[54.051,-2.80635],[54.05096,-2.80589],[54.05103,-2.80529],[54.05102,-2.80518],[54.05098,-2.80498],[54.05068,-2.80461],[54.05057,-2.80455],[54.0504,-2.80454],[54.05033,-2.8044]], SCHOOL = [[54.0542,-2.77992],[54.05384,-2.77992],[54.05375,-2.77994],[54.05366,-2.78002],[54.05353,-2.7805],[54.05327,-2.78167],[54.05326,-2.78221],[54.05328,-2.78273],[54.0534,-2.78397],[54.05347,-2.78434],[54.05353,-2.78452],[54.05361,-2.78464],[54.05379,-2.78478],[54.0541,-2.78479],[54.0543,-2.78486],[54.0544,-2.78477],[54.05455,-2.78441],[54.05474,-2.78404],[54.05478,-2.78391],[54.05488,-2.78308],[54.05521,-2.78187],[54.05523,-2.78162],[54.05519,-2.78092],[54.05522,-2.78024],[54.05517,-2.78007],[54.05463,-2.78005],[54.05446,-2.77997]];
// Dallas Road and Fenton Street perimeter traced from the local 036 054 grid.
const NOOR = { name: 'Masjid Noor', compound: 'Dallas Road and Fenton Street', poly: [[54.048291,-2.804984],[54.0484,-2.80451],[54.048516,-2.803991],[54.048584,-2.803438],[54.048591,-2.80323],[54.048434,-2.803138],[54.04825,-2.802826],[54.048018,-2.802515],[54.047882,-2.802815],[54.047514,-2.802791],[54.0475,-2.803011],[54.047391,-2.803034],[54.047357,-2.803576],[54.047316,-2.804453],[54.047282,-2.804741]] };

// The objective lists for setupInvasion: [candidates, pick] for each objective, objective 2 following objective 1.
export function smallObjectives(rand) {
  const castle = { ...find('Lancaster Castle'), name: 'Lancaster Castle and Priory', poly: CASTLE }, school = { ...find('Lancaster High School'), name: 'Central Lancaster High School', poly: SCHOOL };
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
