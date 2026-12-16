// Invasion (Yusuf, Dec 15): the attackers come from their supply base in Morecambe and must take five objectives in
// order, 1 to 5, working south towards the defenders' supply base at Lancaster University. For each objective there are
// several candidate places (the ones Yusuf drew in blue on the map); when the game starts one of each is picked at
// random. A numerical advantage builds control. A tie freezes it and a defending majority recovers it.
// Taken objectives stay taken. The attackers win by
// taking objective 5; the defenders win if the clock runs out first (or, as before, either side wins by wiping out the
// other). Defenders may not enter the no-entry zone (the north of the map, Morecambe and the attackers' base): a
// defender who reaches its edge stops there.
// Candidate outlines, the no-entry line and the Morecambe base were traced from Yusuf's screenshots (Dec 15), as
// lat/lon so they stay put if the map area changes. Names are the real places there on OpenStreetMap.
import { fitZone, inZone } from './zones.js';
import { makeProjection } from './osm.js';

// Money (Yusuf, Dec 15: yes to Squad-style money as tickets, defender income, attacker bonus): income = £M a minute the
// defenders earn while at least one of them is inside the objective being fought for; bonus = £M the attackers get for each
// objective they take. Both are added to the side's purse (state.musters, see game.js). Numbers are my picks.
// Dec 16 (Yusuf): defender pay comes in at a much smaller rate (was £2M a minute), and the game opens with a 6-minute
// preparation time (prep, seconds): the defenders can do anything, the attackers can only buy and plan; their force can't
// move or fire until it ends. The 120-minute game clock starts when the preparation time ends.
export const INVASION = { minutes: 120, hold: 10, income: 0.5, bonus: 20, prep: 360 };   // game length, seconds at base capture speed

export const CANDIDATES = [
  [   // objective 1
    { name: "Beaumont Gate Farm", compound: "farmyard by the A6 and Bay Gateway", poly: [[54.07352,-2.80185],[54.0739,-2.80179],[54.07418,-2.80179],[54.07441,-2.8012],[54.07445,-2.80034],[54.07452,-2.79969],[54.07445,-2.79916],[54.07414,-2.79883],[54.07371,-2.79883],[54.07328,-2.79883],[54.07289,-2.7987],[54.07262,-2.7987],[54.07243,-2.79936],[54.07243,-2.80001],[54.07243,-2.8008],[54.07247,-2.80146],[54.0727,-2.80185],[54.07313,-2.80185]] },
    { name: "Hammerton Hall Farm", compound: "farm buildings off Hammerton Hall Lane", poly: [[54.06867,-2.80829],[54.06909,-2.80848],[54.06952,-2.80829],[54.06956,-2.80776],[54.06964,-2.80704],[54.06967,-2.80612],[54.06964,-2.80566],[54.06921,-2.8054],[54.06878,-2.8054],[54.06839,-2.8054],[54.06804,-2.8054],[54.06766,-2.80553],[54.06723,-2.80586],[54.06723,-2.80645],[54.06731,-2.80717],[54.06754,-2.80776],[54.06789,-2.80809],[54.06835,-2.80815]] },
    { name: "Lancaster Business Park", compound: "offices on Mannin Way, Caton Road", poly: [[54.06859,-2.78065],[54.0689,-2.78052],[54.06917,-2.77973],[54.06936,-2.77881],[54.06944,-2.77829],[54.06948,-2.77743],[54.06956,-2.77658],[54.06929,-2.77618],[54.06867,-2.77599],[54.06812,-2.77586],[54.06773,-2.77573],[54.06746,-2.77638],[54.06738,-2.77724],[54.06723,-2.77809],[54.06715,-2.77881],[54.06715,-2.7798],[54.06738,-2.78012],[54.06793,-2.78019]] },
    { name: "Sainsbury's, Morecambe", compound: "supermarket and car park, Christie Avenue", poly: [[54.06785,-2.84918],[54.06835,-2.84958],[54.06886,-2.8499],[54.06898,-2.84885],[54.06851,-2.84787],[54.06835,-2.84741],[54.0682,-2.84701],[54.06808,-2.84662],[54.06793,-2.8459],[54.0675,-2.84524],[54.06719,-2.84518],[54.06692,-2.8461],[54.06669,-2.84688],[54.06653,-2.84761],[54.06665,-2.848],[54.06696,-2.84839],[54.06727,-2.84872],[54.06754,-2.84892]] },
    { name: "Beaumont College", compound: "college campus, Hammerton Hall Lane", poly: [[54.06773,-2.80415],[54.068,-2.80415],[54.06843,-2.80402],[54.06878,-2.80362],[54.06894,-2.8029],[54.0689,-2.80211],[54.06878,-2.80172],[54.0682,-2.80172],[54.06785,-2.80172],[54.06754,-2.80159],[54.06723,-2.80159],[54.06676,-2.80159],[54.06653,-2.80192],[54.06645,-2.80257],[54.06645,-2.80356],[54.06653,-2.80402],[54.06696,-2.80428],[54.06738,-2.80422]] },
    { name: "Skerton Allotments", compound: "allotments and houses, Stratford Close", poly: [[54.06478,-2.80822],[54.06502,-2.80796],[54.06525,-2.80776],[54.06552,-2.80737],[54.06548,-2.80704],[54.06537,-2.80658],[54.06529,-2.80618],[54.06517,-2.80579],[54.06494,-2.80533],[54.06475,-2.80546],[54.06447,-2.80572],[54.06432,-2.80599],[54.06412,-2.80632],[54.06405,-2.80671],[54.06409,-2.8071],[54.0642,-2.80763],[54.0644,-2.80796],[54.06459,-2.80829]] },
    { name: "Watery Lane estate", compound: "new-build houses, Meadow View, Skerton", poly: [[54.06339,-2.81702],[54.06362,-2.81688],[54.06385,-2.81675],[54.0642,-2.81649],[54.06463,-2.81597],[54.06463,-2.81544],[54.06432,-2.81485],[54.06389,-2.81459],[54.06354,-2.81465],[54.06327,-2.81472],[54.063,-2.81492],[54.06273,-2.81505],[54.06238,-2.81531],[54.06195,-2.81583],[54.06199,-2.81629],[54.06226,-2.81695],[54.06261,-2.81728],[54.06304,-2.81715]] },
    { name: "Lancaster and Morecambe College", compound: "college campus, Torrisholme Road", poly: [[54.06296,-2.82916],[54.06319,-2.82883],[54.06354,-2.82824],[54.06405,-2.82745],[54.06451,-2.8266],[54.06416,-2.82607],[54.06381,-2.82542],[54.06335,-2.82476],[54.06296,-2.82417],[54.06269,-2.82391],[54.06222,-2.82456],[54.0618,-2.82529],[54.06149,-2.82581],[54.06102,-2.82653],[54.06098,-2.82713],[54.06137,-2.82798],[54.06218,-2.82791],[54.06249,-2.82837]] },
    { name: "Standfast and Barracks", compound: "textile works, Lansil Way off Caton Road", poly: [[54.06296,-2.79109],[54.06327,-2.79128],[54.06385,-2.79148],[54.06409,-2.79115],[54.06389,-2.7903],[54.06362,-2.78977],[54.06346,-2.78925],[54.06327,-2.78892],[54.06304,-2.78866],[54.06277,-2.78872],[54.06246,-2.78872],[54.06211,-2.78892],[54.06176,-2.78931],[54.06176,-2.78977],[54.0618,-2.79043],[54.06222,-2.79076],[54.06249,-2.79089],[54.06273,-2.79102]] },
  ],
  [   // objective 2
    { name: "St Luke's, Skerton", compound: "Mainway flats and St Luke's Church", poly: [[54.05726,-2.79877],[54.05761,-2.79877],[54.05819,-2.79883],[54.05834,-2.79837],[54.05834,-2.79759],[54.05834,-2.79653],[54.0583,-2.79608],[54.0578,-2.79581],[54.05741,-2.79581],[54.05698,-2.79581],[54.0566,-2.79568],[54.05609,-2.79568],[54.0559,-2.79608],[54.05582,-2.79686],[54.05582,-2.79772],[54.05605,-2.79831],[54.05644,-2.79864],[54.05683,-2.79877]] },
    { name: "Alexandra Barracks", compound: "Lake Enterprise Park, Ladies Walk", poly: [[54.05675,-2.79345],[54.05687,-2.79332],[54.05702,-2.79319],[54.05722,-2.79299],[54.05745,-2.79273],[54.05776,-2.79207],[54.05776,-2.79155],[54.05733,-2.79141],[54.05691,-2.79174],[54.05671,-2.79187],[54.05656,-2.79207],[54.05644,-2.7922],[54.05629,-2.79233],[54.05586,-2.79266],[54.05563,-2.79312],[54.05574,-2.79371],[54.05609,-2.79398],[54.05652,-2.79365]] },
    { name: "Asda superstore", compound: "supermarket and car park, Doris Henderson Way", poly: [[54.05617,-2.82909],[54.05652,-2.82857],[54.05675,-2.82817],[54.05702,-2.82765],[54.05695,-2.82719],[54.05675,-2.82666],[54.05667,-2.82634],[54.0566,-2.82562],[54.0564,-2.82456],[54.05601,-2.8243],[54.05582,-2.82555],[54.0557,-2.82614],[54.05555,-2.82653],[54.05547,-2.82693],[54.05539,-2.82739],[54.05528,-2.82811],[54.05551,-2.82864],[54.0559,-2.82903]] },
    { name: "HMP Lancaster Farms", compound: "prison compound, Moor Lane", poly: [[54.05477,-2.77316],[54.05543,-2.77303],[54.05621,-2.7729],[54.05679,-2.77257],[54.05664,-2.77126],[54.05648,-2.76969],[54.05632,-2.76844],[54.0559,-2.76824],[54.05516,-2.76837],[54.05446,-2.76851],[54.05396,-2.76851],[54.05318,-2.76857],[54.05272,-2.7689],[54.05264,-2.77015],[54.05256,-2.77166],[54.05303,-2.77238],[54.05361,-2.77297],[54.05419,-2.77316]] },
    { name: "Our Lady's Catholic College", compound: "school buildings, Skerton", poly: [[54.05493,-2.80349],[54.05516,-2.80336],[54.05532,-2.80264],[54.05535,-2.80205],[54.05539,-2.80166],[54.05539,-2.80113],[54.05539,-2.80067],[54.05528,-2.80008],[54.05497,-2.79975],[54.05458,-2.79949],[54.05438,-2.79982],[54.05419,-2.80041],[54.05411,-2.801],[54.05403,-2.80146],[54.05403,-2.80192],[54.05403,-2.80238],[54.05427,-2.80277],[54.0545,-2.80316]] },
    { name: "Lancaster High School", compound: "school site, Crag Road", poly: [[54.05438,-2.78485],[54.05493,-2.78498],[54.05512,-2.78465],[54.05508,-2.78367],[54.05512,-2.78314],[54.0552,-2.78229],[54.05524,-2.78163],[54.05497,-2.78124],[54.05446,-2.78111],[54.05403,-2.78098],[54.05353,-2.78085],[54.0533,-2.78111],[54.05326,-2.78196],[54.05326,-2.78262],[54.05334,-2.78341],[54.05338,-2.78393],[54.05357,-2.78465],[54.05388,-2.78478]] },
    { name: "Lancaster Retail Park", compound: "Wickes, Dunelm and Matalan, Mellishaw Lane", poly: [[54.05419,-2.84623],[54.05481,-2.84577],[54.05504,-2.84531],[54.05508,-2.84446],[54.05477,-2.84373],[54.05469,-2.84327],[54.05469,-2.84288],[54.05473,-2.84196],[54.0545,-2.84071],[54.05415,-2.84084],[54.05365,-2.84124],[54.05341,-2.84209],[54.05341,-2.84288],[54.05349,-2.8434],[54.05349,-2.84393],[54.05349,-2.84452],[54.05357,-2.84531],[54.05384,-2.84629]] },
    { name: "Far Moor hospital", compound: "hospital block, Far Moor Lane", poly: [[54.05345,-2.77645],[54.05376,-2.77645],[54.05427,-2.77651],[54.05442,-2.77618],[54.05442,-2.77546],[54.05438,-2.77454],[54.05423,-2.77422],[54.05392,-2.77395],[54.05357,-2.77395],[54.05322,-2.77395],[54.05291,-2.77389],[54.05244,-2.77389],[54.05217,-2.77422],[54.05225,-2.77487],[54.05233,-2.77553],[54.05248,-2.77612],[54.05272,-2.77645],[54.0531,-2.77645]] },
  ],
  [   // objective 3
    { name: "Sainsbury's, Cable Street", compound: "supermarket and riverside car park", poly: [[54.0518,-2.80052],[54.05196,-2.80019],[54.05203,-2.79954],[54.05203,-2.79926],[54.05209,-2.79899],[54.05209,-2.79871],[54.05213,-2.79838],[54.05219,-2.79756],[54.05203,-2.79729],[54.05164,-2.79751],[54.05144,-2.79784],[54.05135,-2.79827],[54.05135,-2.79866],[54.05135,-2.79888],[54.05131,-2.79915],[54.05122,-2.79959],[54.05122,-2.80025],[54.05141,-2.80041]] },
    { name: "Lancaster Castle", compound: "castle, Shire Hall and Priory", poly: [[54.05044,-2.80804],[54.05089,-2.80788],[54.05131,-2.80744],[54.05109,-2.80672],[54.05141,-2.80607],[54.05141,-2.80524],[54.05144,-2.80458],[54.05106,-2.80426],[54.0505,-2.80409],[54.05018,-2.80415],[54.04969,-2.80426],[54.0494,-2.80426],[54.04908,-2.80508],[54.04891,-2.80585],[54.04875,-2.8064],[54.04927,-2.80689],[54.04976,-2.80733],[54.05002,-2.80771]] },
    { name: "Lancaster Moor", compound: "The Residence (old Moor Hospital), Campbell Drive", poly: [[54.04914,-2.77501],[54.04963,-2.7744],[54.05024,-2.77386],[54.05076,-2.77325],[54.05122,-2.77265],[54.05089,-2.77155],[54.05054,-2.77024],[54.05015,-2.7693],[54.04985,-2.76859],[54.04911,-2.76936],[54.04856,-2.7699],[54.04797,-2.77051],[54.04745,-2.77111],[54.04707,-2.77166],[54.04736,-2.77276],[54.04775,-2.77408],[54.04807,-2.77512],[54.0484,-2.77583]] },
    { name: "Lune Business Park", compound: "units on New Quay Road", poly: [[54.04891,-2.82747],[54.0493,-2.82697],[54.04963,-2.82648],[54.04985,-2.82604],[54.05015,-2.82549],[54.05054,-2.82467],[54.05024,-2.82412],[54.04969,-2.82379],[54.04921,-2.82351],[54.04869,-2.8233],[54.0484,-2.82319],[54.04817,-2.82395],[54.04791,-2.82478],[54.04784,-2.82538],[54.04778,-2.82609],[54.04765,-2.82719],[54.04788,-2.82752],[54.0484,-2.82785]] },
    { name: "Williamson Park", compound: "Ashton Memorial and Butterfly House", poly: [[54.0457,-2.78214],[54.04587,-2.78143],[54.046,-2.78137],[54.04609,-2.78121],[54.04613,-2.78099],[54.04622,-2.78061],[54.04655,-2.78006],[54.04629,-2.77973],[54.0459,-2.77989],[54.04567,-2.78011],[54.04554,-2.78022],[54.04541,-2.78039],[54.04528,-2.78061],[54.04505,-2.78088],[54.04489,-2.78121],[54.04509,-2.78154],[54.04528,-2.78203],[54.04544,-2.78231]] },
  ],
  [   // objective 4
    { name: "Royal Lancaster Infirmary", compound: "hospital, Ashton Road", poly: [[54.04246,-2.80096],[54.04275,-2.80096],[54.04317,-2.80096],[54.04363,-2.80069],[54.04359,-2.80014],[54.04366,-2.7991],[54.04337,-2.79882],[54.04288,-2.79877],[54.04259,-2.79871],[54.04226,-2.79871],[54.04204,-2.79871],[54.04168,-2.79882],[54.04123,-2.7991],[54.04074,-2.79965],[54.04106,-2.80025],[54.04155,-2.80069],[54.04188,-2.80096],[54.04217,-2.80091]] },
    { name: "University of Cumbria", compound: "Lancaster campus, Bowerham Road", poly: [[54.04145,-2.79032],[54.04207,-2.78999],[54.04282,-2.78988],[54.04308,-2.78938],[54.04288,-2.78774],[54.04327,-2.78648],[54.04311,-2.78587],[54.04207,-2.78543],[54.04181,-2.78472],[54.04116,-2.78631],[54.04048,-2.78527],[54.03996,-2.78571],[54.03944,-2.78653],[54.03931,-2.78714],[54.03948,-2.78856],[54.0397,-2.78938],[54.04029,-2.78977],[54.04103,-2.78999]] },
    { name: "Aldcliffe", compound: "houses on Aldcliffe Hall Drive", poly: [[54.03607,-2.82187],[54.03659,-2.82159],[54.03675,-2.81918],[54.03695,-2.81803],[54.03698,-2.81721],[54.03698,-2.81594],[54.03695,-2.81485],[54.03681,-2.8132],[54.03633,-2.81309],[54.03516,-2.81276],[54.03471,-2.81304],[54.03438,-2.81446],[54.03338,-2.81545],[54.03331,-2.81616],[54.03344,-2.81748],[54.03487,-2.81764],[54.03506,-2.81819],[54.03513,-2.82077]] },
  ],
  [   // objective 5
    { name: "Jamea Al Kauthar", compound: "school in the old Royal Albert Hospital, Ashton Road", poly: [[54.03406,-2.80217],[54.03441,-2.80223],[54.03506,-2.80239],[54.03529,-2.80206],[54.03545,-2.80096],[54.03549,-2.79987],[54.03523,-2.79948],[54.03458,-2.79943],[54.03422,-2.79937],[54.0338,-2.79932],[54.03344,-2.79926],[54.03289,-2.79926],[54.03247,-2.79954],[54.03244,-2.80036],[54.03244,-2.80168],[54.0326,-2.80212],[54.03325,-2.80217],[54.03364,-2.80217]] },
    { name: "Moorside Primary School", compound: "Moorside and St Bernadette's, Bowerham Road", poly: [[54.03266,-2.78664],[54.03302,-2.7867],[54.03364,-2.78681],[54.03386,-2.78648],[54.03396,-2.78549],[54.03373,-2.78483],[54.03351,-2.78423],[54.03318,-2.7839],[54.03283,-2.7839],[54.0324,-2.78379],[54.03208,-2.78379],[54.0315,-2.78373],[54.03114,-2.78417],[54.03124,-2.78489],[54.0313,-2.78571],[54.03153,-2.78626],[54.03195,-2.78648],[54.03227,-2.78659]] },
    { name: "Summerhouse Farm", compound: "farm and the Ashton Meadows building site", poly: [[54.03188,-2.80782],[54.03221,-2.80788],[54.03266,-2.80788],[54.03276,-2.80749],[54.03286,-2.80683],[54.03286,-2.80607],[54.03276,-2.80557],[54.03234,-2.80535],[54.03201,-2.8053],[54.03166,-2.8053],[54.03133,-2.80519],[54.03088,-2.80519],[54.03072,-2.80552],[54.03072,-2.80623],[54.03068,-2.80716],[54.03078,-2.80755],[54.03124,-2.80771],[54.03153,-2.80777]] },
  ],
];
export const ATTACKER_BASE = { lat: 54.07454, lon: -2.84941, area: [[54.07696,-2.85235],[54.07696,-2.84879],[54.07568,-2.84646],[54.0727,-2.84646],[54.07193,-2.85111],[54.07193,-2.85235]] };
export const NO_ENTRY = [[[54.07165,-2.8753],[54.07165,-2.85204],[54.07229,-2.84933],[54.07316,-2.84491],[54.07394,-2.83911],[54.07499,-2.83423],[54.07614,-2.82981],[54.07738,-2.82632],[54.07705,-2.82168],[54.07989,-2.82168],[54.08008,-2.81471],[54.07999,-2.80231],[54.0798,-2.78992],[54.07989,-2.77907],[54.07999,-2.77365],[54.07953,-2.77055],[54.07857,-2.76784],[54.07857,-2.72231],[54.11607,-2.72231],[54.11607,-2.8753]]];

export function pointInPoly(x, y, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
const centre = P => [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length];
const r1 = v => Math.round(v * 10) / 10;
// The opening preparation time (Dec 16): true while it runs.
export const inPrep = state => !!(state.invasion && state.invasion.prep && state.time < state.invasion.prep && !state.winner);
export const prepLeft = state => inPrep(state) ? state.invasion.prep - state.time : 0;
// During preparation the attackers' units stay where they are (they can still be bought, given orders and planned).
export const frozen = (state, u) => inPrep(state) && u.team === roleTeam(state, 'attacker');
export const roleTeam = (state, role) => { for (const [t, s] of Object.entries(state.sides || {})) if (s.role === role) return t; return role === 'defender' ? 'blue' : 'red'; };

// Picks the five objectives (rand() in [0, 1)) and puts them, and the no-entry zone, in map coordinates on the state.
// state.invasion never changes after this (sent to the other player once); state.inv is what changes during the game.
export function setupInvasion(state, map, rand, terrain, prep = INVASION.prep) {
  const proj = makeProjection(map.bbox), xy = P => P.map(([la, lo]) => proj.toXY(la, lo).map(r1));
  const objectives = CANDIDATES.map((list, k) => { const pick = Math.min(list.length - 1, Math.floor(rand() * list.length)), c = list[pick], poly = xy(c.poly), [cx, cy] = centre(poly);
    return { n: k + 1, pick, of: list.length, name: c.name, compound: c.compound, poly, x: r1(cx), y: r1(cy) }; });
  state.invasion = { objectives, noEntry: NO_ENTRY.map(xy), prep, limit: prep + INVASION.minutes * 60, hold: INVASION.hold, income: INVASION.income, bonus: INVASION.bonus };
  if (terrain) for (const zone of objectives) fitZone(zone, terrain, state.invasion.noEntry);
  state.plans = objectives.map(() => ({ jobs: [], posts: [], areas: [] }));
  state.sandbags = []; state.traps=[]; state.shelters = [];
  state.inv = { cur: 0, rate: 0, hold: 0, def: 0, att: 0, taken: [] };
  return state.invasion;
}

// A fast lookup for the no-entry zone on a 10 m grid over the map (built once per game context).
export function noEntryTest(state, ctx) {
  const Z = state.invasion && state.invasion.noEntry; if (!Z || !Z.length) return null;
  if (ctx._noEntry && ctx._noEntry.src === Z) return ctx._noEntry.test;
  const B = ctx.map.bounds, cell = 10, w = Math.ceil((B.maxX - B.minX) / cell) + 1, h = Math.ceil((B.maxY - B.minY) / cell) + 1, g = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) { const y = B.minY + (j + 0.5) * cell;
    for (const P of Z) { const xs = [];
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const [xi, yi] = P[i], [xk, yk] = P[k]; if ((yi > y) !== (yk > y)) xs.push(xi + (xk - xi) * (y - yi) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) { const a = Math.max(0, Math.ceil((xs[q] - B.minX) / cell - 0.5)), b = Math.min(w - 1, Math.floor((xs[q + 1] - B.minX) / cell - 0.5)); for (let i = a; i <= b; i++) g[j * w + i] = 1; } } }
  // cells next to a cell on the other side of the line (2): checked exactly
  const e = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = g[j * w + i];
    for (let dj = -1; dj <= 1 && !e[j * w + i]; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < w && b < h && g[b * w + a] !== v) { e[j * w + i] = 1; break; } } }
  const exact = (x, y) => Z.some(P => pointInPoly(x, y, P));
  const test = (x, y) => { const i = Math.floor((x - B.minX) / cell), j = Math.floor((y - B.minY) / cell); if (i < 0 || j < 0 || i >= w || j >= h) return exact(x, y); const k = j * w + i; return e[k] ? exact(x, y) : g[k] === 1; };
  ctx._noEntry = { src: Z, test };
  return test;
}
export const inNoEntry = (state, ctx, x, y) => { const t = noEntryTest(state, ctx); return !!t && t(x, y); };

// Before the units move: where every defender stands. After: anyone who stepped into the no-entry zone goes back and stops.
export function noEntryBefore(state, ctx) {
  if (!state.invasion) return null;
  const def = roleTeam(state, 'defender'), out = new Map();
  for (const u of state.units) if (u.alive && u.team === def && !u.mounted) out.set(u.id, [u.x,u.y,u.layer,u.floor,u.building,u.path?.[0]]);
  return out;
}
export function noEntryAfter(state, ctx, before) {
  if (!before) return; const test = noEntryTest(state, ctx), I = state.inv;
  if (!test) return;
  for (const u of state.units) { const p = before.get(u.id); if (!p || !u.alive || u.mounted) continue;
    if ((u.x !== p[0] || u.y !== p[1]) && test(u.x, u.y) && !test(p[0], p[1])) {
      u.x = p[0]; u.y = p[1]; u.path = []; u.order = null; if (u.speed) u.speed = 0;
      if (!I.warned || state.time - I.warned > 8) { I.warned = state.time; state.log.push({ t: state.time, msg: `${u.name} stopped: defenders may not enter the no-entry zone` }); }
    } }
}

// A lone attacker takes ten seconds in an empty zone. More troops help up to a cap.
export function controlRate(a, d) {
  if (a === d) return 0;
  const smaller = Math.min(a,d), lead = Math.abs(a-d);
  return Math.sign(a-d) * Math.min(2, smaller ? lead / (2 * smaller) : Math.sqrt(lead));
}

// Every tick: is the current objective being taken? Has the clock run out?
export function invasionStep(state, dt) {
  const V = state.invasion, I = state.inv; if (!V || !I || state.winner) return;
  const def = roleTeam(state, 'defender'), att = roleTeam(state, 'attacker'), o = V.objectives[I.cur];
  if (V.prep && !I.prepDone && state.time >= V.prep) { I.prepDone = true; state.log.push({ t: state.time, msg: 'Preparation time is over: the attackers can move' }); }
  if (o) {
    if (!o.bb) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of o.poly) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } Object.defineProperty(o, 'bb', { value: [a, b, c, d], enumerable: false }); }
    const [a, b, c, d] = o.bb; let nd = 0, na = 0;
    for (const u of state.units) { if (!u.alive || u.mounted || (u.kind && u.kind !== 'crew') || u.x < a || u.x > c || u.y < b || u.y > d || !inZone(o, u.x, u.y)) continue; if (u.team === def) nd++; else if (u.team === att) na++; }
    I.def = nd; I.att = na;
    if (inPrep(state)) { I.rate = 0; return; }   // preparation time: nothing to fight over yet
    const dm = state.musters && state.musters[def]; if (dm && nd > 0) dm.money += V.income * dt / 60;   // income for holding it
    I.rate = controlRate(na, nd);
    I.hold = Math.max(0, I.hold + I.rate * dt);
    if (na > nd) {
      if (I.hold + 1e-8 >= V.hold) {
        I.taken.push(Math.round(state.time)); I.cur++; I.hold = 0; I.rate = 0; I.def = I.att = 0;
        state.log.push({ t: state.time, msg: `Objective ${o.n}, ${o.name}, has fallen to the attackers` });
        const am = state.musters && state.musters[att]; if (am) { am.money += V.bonus; state.log.push({ t: state.time, msg: `Attackers get £${V.bonus}M for taking it` }); }
        if (I.cur >= V.objectives.length) { state.winner = att; state.winReason = 'all five objectives taken'; return; }
        const nx = V.objectives[I.cur]; state.log.push({ t: state.time, msg: `Next: objective ${nx.n}, ${nx.name}` });
      }
    }
  }
  if (state.time >= V.limit) { state.winner = def; state.winReason = `the attackers ran out of time (${I.cur} of ${V.objectives.length} objectives taken)`; }
}
