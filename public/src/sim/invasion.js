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
// Dec 16: Sainsbury's Morecambe (1) and Lancaster Retail Park (2) dropped: the smaller map no longer reaches them.
// Dec 17 (Yusuf): every site across the Lune dropped (Hammerton Hall Farm, Beaumont College, Skerton Allotments;
// St Luke's Skerton, Asda, Our Lady's Catholic College): the north bank is now in the defenders' no-entry zone.
import { fitZone, inZone } from './zones.js';
import { makeProjection } from './osm.js';
import { SMALL, smallObjectives } from './smallmap.js';

// Money (Yusuf, Dec 15: yes to Squad-style money as tickets, defender income, attacker bonus): income = £M a minute the
// defenders earn while at least one of them is inside the objective being fought for; bonus = £M the attackers get for each
// objective they take. Both are added to the side's purse (state.musters, see game.js). Numbers are my picks.
// Dec 16 (Yusuf): defender pay comes in at a much smaller rate (was £2M a minute), and the game opens with a 6-minute
// preparation time (prep, seconds): the defenders can do anything, the attackers can only buy and plan; their force can't
// move or fire until it ends. The 120-minute game clock starts when the preparation time ends.
export const INVASION = { minutes: 120, hold: 10, income: 0.05, bonus: 20, prep: 360 };   // game length, seconds at base capture speed

export const CANDIDATES = [
  [   // objective 1
    { name: "Lancaster Business Park", compound: "offices on Mannin Way, Caton Road", poly: [[54.06859,-2.78065],[54.0689,-2.78052],[54.06917,-2.77973],[54.06936,-2.77881],[54.06944,-2.77829],[54.06948,-2.77743],[54.06956,-2.77658],[54.06929,-2.77618],[54.06867,-2.77599],[54.06812,-2.77586],[54.06773,-2.77573],[54.06746,-2.77638],[54.06738,-2.77724],[54.06723,-2.77809],[54.06715,-2.77881],[54.06715,-2.7798],[54.06738,-2.78012],[54.06793,-2.78019]] },
    { name: "Standfast and Barracks", compound: "textile works, Lansil Way off Caton Road", poly: [[54.06296,-2.79109],[54.06327,-2.79128],[54.06385,-2.79148],[54.06409,-2.79115],[54.06389,-2.7903],[54.06362,-2.78977],[54.06346,-2.78925],[54.06327,-2.78892],[54.06304,-2.78866],[54.06277,-2.78872],[54.06246,-2.78872],[54.06211,-2.78892],[54.06176,-2.78931],[54.06176,-2.78977],[54.0618,-2.79043],[54.06222,-2.79076],[54.06249,-2.79089],[54.06273,-2.79102]] },
  ],
  [   // objective 2
    { name: "Alexandra Barracks", compound: "Lake Enterprise Park, Ladies Walk", poly: [[54.05675,-2.79345],[54.05687,-2.79332],[54.05702,-2.79319],[54.05722,-2.79299],[54.05745,-2.79273],[54.05776,-2.79207],[54.05776,-2.79155],[54.05733,-2.79141],[54.05691,-2.79174],[54.05671,-2.79187],[54.05656,-2.79207],[54.05644,-2.7922],[54.05629,-2.79233],[54.05586,-2.79266],[54.05563,-2.79312],[54.05574,-2.79371],[54.05609,-2.79398],[54.05652,-2.79365]] },
    { name: "HMP Lancaster Farms", compound: "prison compound, Moor Lane", poly: [[54.05477,-2.77316],[54.05543,-2.77303],[54.05621,-2.7729],[54.05679,-2.77257],[54.05664,-2.77126],[54.05648,-2.76969],[54.05632,-2.76844],[54.0559,-2.76824],[54.05516,-2.76837],[54.05446,-2.76851],[54.05396,-2.76851],[54.05318,-2.76857],[54.05272,-2.7689],[54.05264,-2.77015],[54.05256,-2.77166],[54.05303,-2.77238],[54.05361,-2.77297],[54.05419,-2.77316]] },
    { name: "Lancaster High School", compound: "school site, Crag Road", poly: [[54.05438,-2.78485],[54.05493,-2.78498],[54.05512,-2.78465],[54.05508,-2.78367],[54.05512,-2.78314],[54.0552,-2.78229],[54.05524,-2.78163],[54.05497,-2.78124],[54.05446,-2.78111],[54.05403,-2.78098],[54.05353,-2.78085],[54.0533,-2.78111],[54.05326,-2.78196],[54.05326,-2.78262],[54.05334,-2.78341],[54.05338,-2.78393],[54.05357,-2.78465],[54.05388,-2.78478]] },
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
// Dec 16 (Yusuf): the map lost its west 1 km, so the base moved inland to Torrisholme (Low Lane), about 1 km from the
// Morecambe Bay shore; the no-entry line dips south round it. Before: Morecambe, 54.07454,-2.84941.
// Dec 17 (Yusuf, IMG_0346): that spot is now inside the no-player zone, so the base moved to the nearest road at least
// 120 m outside it, about 940 m south-east (my pick). Before: 54.07192,-2.83147.
export const ATTACKER_BASE = { lat: 54.06452, lon: -2.82435, area: [[54.0663,-2.8274],[54.0663,-2.8214],[54.0627,-2.8214],[54.0627,-2.8274]] };
// Dec 16 night (Yusuf, IMG_0345): made bigger. Everything west of the West Coast Main Line and north of Morecambe Road
// (A589), and east of the railway everything north of the Bay Gateway (A683) until it meets the old line near Slyne;
// the earlier line (moved 500 m south the same evening) carries on east from there. Traced from the OSM lines, 40 m north
// of both roads so the roads themselves stay open to the defenders.
// Dec 17 (Yusuf, IMG_0346): bigger again: the whole north bank of the Lune, so no objectives are across the river any
// more. Made from the Dec 16 zone, the two pieces he hatched in blue (west of the old line down to the river, and east
// of the railway between the Bay Gateway and the river as far as the M6) and the map's north-bank mask (the Lune and
// its tidal flats as the edge), merged into one outline on a 10 m grid. (The Dec 16 outline is in git history.)
export const NO_ENTRY = [[[54.04906,-2.83686],[54.04919,-2.83724],[54.05444,-2.83724],[54.05457,-2.83747],[54.05457,-2.84955],[54.05448,-2.84971],[54.05448,-2.86225],[54.05439,-2.8624],[54.05439,-2.8748],[54.0543,-2.87495],[54.0543,-2.88749],[54.05421,-2.88765],[54.05417,-2.90042],[54.05819,-2.90034],[54.05819,-2.83747],[54.05833,-2.83724],[54.06448,-2.83724],[54.06461,-2.83747],[54.06466,-2.83999],[54.06828,-2.83999],[54.06841,-2.84022],[54.06841,-2.8416],[54.0685,-2.84175],[54.0685,-2.84313],[54.06859,-2.84328],[54.06859,-2.84512],[54.06841,-2.84573],[54.06841,-2.84619],[54.06805,-2.84772],[54.06787,-2.84909],[54.06705,-2.852],[54.0671,-2.87533],[54.11155,-2.87525],[54.1115,-2.72219],[54.07411,-2.72227],[54.07411,-2.7313],[54.07339,-2.73252],[54.0732,-2.73298],[54.0732,-2.73359],[54.07352,-2.73413],[54.07397,-2.73428],[54.07411,-2.73451],[54.07411,-2.76786],[54.07452,-2.76916],[54.07456,-2.76817],[54.07474,-2.76755],[54.07474,-2.76679],[54.07456,-2.76618],[54.07456,-2.76495],[54.07465,-2.7648],[54.07465,-2.76404],[54.0751,-2.76235],[54.07501,-2.7622],[54.07519,-2.76174],[54.07519,-2.76082],[54.07533,-2.76059],[54.07587,-2.76059],[54.07601,-2.76082],[54.07601,-2.76128],[54.07583,-2.7622],[54.07538,-2.76358],[54.07519,-2.76465],[54.07519,-2.76526],[54.0751,-2.76541],[54.07519,-2.76847],[54.0751,-2.76862],[54.0751,-2.77],[54.07501,-2.77015],[54.07492,-2.77199],[54.07411,-2.77429],[54.07212,-2.77842],[54.07185,-2.77933],[54.07176,-2.7801],[54.0714,-2.78117],[54.07112,-2.78285],[54.07094,-2.78331],[54.07058,-2.78515],[54.07004,-2.78714],[54.06959,-2.78836],[54.06855,-2.79012],[54.06809,-2.79043],[54.06746,-2.79119],[54.06705,-2.79188],[54.06674,-2.79272],[54.06647,-2.79287],[54.06601,-2.79348],[54.06439,-2.79471],[54.06348,-2.79486],[54.06294,-2.79517],[54.06231,-2.79517],[54.06185,-2.79547],[54.06158,-2.79532],[54.06131,-2.79578],[54.06095,-2.79517],[54.06041,-2.79486],[54.05941,-2.79394],[54.05887,-2.79394],[54.05878,-2.7941],[54.05797,-2.79425],[54.05688,-2.79501],[54.05634,-2.79609],[54.05589,-2.79624],[54.05489,-2.79716],[54.05426,-2.79807],[54.05399,-2.79823],[54.05304,-2.79999],[54.05268,-2.80121],[54.05268,-2.80228],[54.05277,-2.80259],[54.05426,-2.80435],[54.05485,-2.80534],[54.05557,-2.80794],[54.05557,-2.81054],[54.05539,-2.81146],[54.05539,-2.81223],[54.05412,-2.81666],[54.05412,-2.81697],[54.05385,-2.81758],[54.05376,-2.81834],[54.05331,-2.81972],[54.05322,-2.82064],[54.05204,-2.82615],[54.04996,-2.83288],[54.04978,-2.8341],[54.04906,-2.83686]]];
// Dec 17 (Yusuf, IMG_0346): a no-player zone (his red hatching): nobody from either side may enter the north-west of
// the map beyond this line (along the Bay Gateway, from the west edge to the M6). Units already in it may only leave.
export const NO_PLAYER = [[[54.05748,-2.83685],[54.05793,-2.83599],[54.05875,-2.83492],[54.05979,-2.83384],[54.06093,-2.83277],[54.06163,-2.83169],[54.06256,-2.83062],[54.0634,-2.82955],[54.0643,-2.82847],[54.06489,-2.8274],[54.06551,-2.82632],[54.06606,-2.82525],[54.06653,-2.82418],[54.06694,-2.8231],[54.06698,-2.82203],[54.0673,-2.82096],[54.06773,-2.81988],[54.06789,-2.81881],[54.06787,-2.81773],[54.06802,-2.81666],[54.06823,-2.81559],[54.0685,-2.81451],[54.0687,-2.81344],[54.06919,-2.81237],[54.06935,-2.81129],[54.06976,-2.81022],[54.07023,-2.80914],[54.07108,-2.80807],[54.07138,-2.807],[54.07201,-2.80592],[54.07231,-2.80485],[54.0729,-2.80377],[54.0725,-2.8027],[54.07255,-2.80163],[54.0731,-2.80055],[54.07295,-2.79948],[54.07297,-2.79841],[54.07329,-2.79733],[54.07357,-2.79626],[54.07392,-2.79518],[54.074,-2.79411],[54.07458,-2.79304],[54.07504,-2.79196],[54.07524,-2.79089],[54.07556,-2.78982],[54.07584,-2.78874],[54.0762,-2.78767],[54.07651,-2.78659],[54.0767,-2.78552],[54.07662,-2.78445],[54.07671,-2.78337],[54.07667,-2.7823],[54.07694,-2.78122],[54.07696,-2.78015],[54.07712,-2.77908],[54.07726,-2.778],[54.07701,-2.77693],[54.07725,-2.77586],[54.07754,-2.77478],[54.07766,-2.77382],[54.07768,-2.77371],[54.10491,-2.77349],[54.10491,-2.90042],[54.05748,-2.90042]]];

export function pointInPoly(x, y, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
const centre = P => [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length];
const r1 = v => Math.round(v * 10) / 10;
// The opening preparation time (Dec 16): true while it runs.
const prepEnd = state => state.invasion?.prep || state.scenario?.prep || 0;   // (a scenario has its own preparation time)
export const inPrep = state => state.time < prepEnd(state) && !state.winner;
export const prepLeft = state => inPrep(state) ? prepEnd(state) - state.time : 0;
// During preparation the attackers' units stay where they are (they can still be bought, given orders and planned).
export const frozen = (state, u) => inPrep(state) && u.team === roleTeam(state, 'attacker');
export const roleTeam = (state, role) => { for (const [t, s] of Object.entries(state.sides || {})) if (s.role === role) return t; return role === 'defender' ? 'blue' : 'red'; };

// Picks the five objectives (rand() in [0, 1)) and puts them, and the no-entry zone, in map coordinates on the state.
// state.invasion never changes after this (sent to the other player once); state.inv is what changes during the game.
// Dec 17 (Yusuf, IMG_0347): "DEFENDERS ONLY" south of a line at grid northing 2.25 km, right across the map: the
// attackers may not go there (the army base and supply warehouse are in it).
export const DEFENDERS_ONLY_N = 2250;
// small (Dec 18): the small map (smallmap.js): four objectives, objective 2 depending on objective 1, the defenders'
// no-entry zone only the piece Yusuf drew, the attackers' rally zone still the full map's blue zone (state.invasion.rally).
export function setupInvasion(state, map, rand, terrain, prep = INVASION.prep, small = false) {
  const proj = makeProjection(map.bbox), xy = P => P.map(([la, lo]) => proj.toXY(la, lo).map(r1));
  const lists = small ? smallObjectives(rand) : CANDIDATES.map(list => [list, Math.min(list.length - 1, Math.floor(rand() * list.length))]);
  const objectives = lists.map(([list, pick], k) => { const c = list[pick], poly = xy(c.poly), [cx, cy] = centre(poly);
    return { n: k + 1, pick, of: list.length, name: c.name, compound: c.compound, poly, x: r1(cx), y: r1(cy) }; });
  const B = map.bounds, yd = map.grid ? map.grid.y0 - DEFENDERS_ONLY_N : null;
  const noAttack = B && yd != null && yd < B.maxY ? [[[B.minX - 50, yd], [B.maxX + 50, yd], [B.maxX + 50, B.maxY + 50], [B.minX - 50, B.maxY + 50]]] : [];
  state.invasion = small
    ? { small: true, objectives, noEntry: [xy(SMALL.noEntry)], rally: NO_ENTRY.map(xy), noPlayer: [...NO_PLAYER.map(xy), xy(SMALL.noPlayer)], noAttack: [], prep, limit: prep + INVASION.minutes * 60, hold: INVASION.hold, income: INVASION.income, bonus: INVASION.bonus }
    : { objectives, noEntry: NO_ENTRY.map(xy), noPlayer: NO_PLAYER.map(xy), noAttack, prep, limit: prep + INVASION.minutes * 60, hold: INVASION.hold, income: INVASION.income, bonus: INVASION.bonus };
  if (terrain) for (const zone of objectives) fitZone(zone, terrain, state.invasion.noEntry);
  if (terrain) closeCells(terrain, state.invasion.noPlayer);
  state.plans = objectives.map(() => ({ jobs: [], posts: [], areas: [] }));
  state.attackPlans=objectives.map(()=>({jobs:[],posts:[],areas:[]}));
  state.hasco=[]; state.sandbags = []; state.traps=[]; state.shelters = [];
  state.inv = { cur: 0, rate: 0, hold: 0, def: 0, att: 0, taken: [] };
  return state.invasion;
}

// The no-player zone on the terrain grid (terrain.closed): paths never go into it (findPath), unless they start in it.
export function closeCells(terrain, Z) {
  const { w, h } = terrain, c = new Uint8Array(w * h); let any = false;
  for (let j = 0; j < h; j++) { const y = terrain.cellCentre(0, j)[1];
    for (const P of Z) { const xs = [];
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const [xi, yi] = P[i], [xk, yk] = P[k]; if ((yi > y) !== (yk > y)) xs.push(xi + (xk - xi) * (y - yi) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) { const a = Math.max(0, terrain.toCell(xs[q], y)[0]), b = Math.min(w - 1, terrain.toCell(xs[q + 1], y)[0]); for (let i = a; i <= b; i++) { c[j * w + i] = 1; any = true; } } } }
  terrain.closed = any ? c : null; terrain._closedFor = Z;
}
// A fast lookup for the no-entry zone on a 10 m grid over the map (built once per game context).
export function noEntryTest(state, ctx, key = 'noEntry') {
  const Z = state.invasion && state.invasion[key]; if (!Z || !Z.length) return null;
  const memo = '_' + key;
  if (ctx[memo] && ctx[memo].src === Z) return ctx[memo].test;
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
  ctx[memo] = { src: Z, test };
  return test;
}
export const inNoEntry = (state, ctx, x, y) => { const t = noEntryTest(state, ctx); return !!t && t(x, y); };
// Where the attackers may put their HQ and rally posts: the defenders' no-entry zone, except on the small map (Dec 18),
// where it stays the full map's blue zone while the defenders' no-entry zone is much smaller.
export const inRally = (state, ctx, x, y) => { const t = noEntryTest(state, ctx, state.invasion && state.invasion.rally ? 'rally' : 'noEntry'); return !!t && t(x, y); };
// Dec 17 (Yusuf): nobody, attacker or defender, may go into the no-player zone (the defenders' zone covers it too).
export const inNoAttack = (state, ctx, x, y) => { const t = noEntryTest(state, ctx, 'noAttack'); return !!t && t(x, y); };
export const inNoPlayer = (state, ctx, x, y) => { const t = noEntryTest(state, ctx, 'noPlayer'); return !!t && t(x, y); };

// Before the units move: where every defender stands. After: anyone who stepped into the no-entry zone goes back and stops.
export function noEntryBefore(state, ctx) {
  if (!state.invasion) return null;
  const out = new Map();   // defenders: the no-entry zone; everyone (Dec 17): the no-player zone
  for (const u of state.units) if (u.alive && !u.mounted && !(u.alt > 0)) out.set(u.id, [u.x,u.y,u.layer,u.floor,u.building,u.path?.[0]]);
  return out;
}
export function noEntryAfter(state, ctx, before) {
  if (!before) return; const def = roleTeam(state, 'defender'), test = noEntryTest(state, ctx), np = noEntryTest(state, ctx, 'noPlayer'), na = noEntryTest(state, ctx, 'noAttack'), I = state.inv;
  if (!test && !np && !na) return;
  const att = na ? (x, y) => na(x, y) || (!!np && np(x, y)) : np;   // attackers: the no-player zone and the defenders-only area
  for (const u of state.units) { const p = before.get(u.id); if (!p || !u.alive || u.mounted || (u.x === p[0] && u.y === p[1])) continue;
    const t = u.team === def ? test : att; if (!t) continue;
    if (t(u.x, u.y) && !t(p[0], p[1])) { const south = u.team !== def && !!na && na(u.x, u.y);
      u.x = p[0]; u.y = p[1]; u.path = []; u.order = null; if (u.speed) u.speed = 0;
      if (!I.warned || state.time - I.warned > 8) { I.warned = state.time; state.log.push({ team: u.team, t: state.time, msg: u.team === def ? `${u.name} stopped: defenders may not enter the no-entry zone` : (south ? `${u.name} stopped: only defenders may go south of the line` : `${u.name} stopped: nobody may enter the no-player zone`) }); }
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
  if (V.prep && !I.prepDone && state.time >= V.prep) { I.prepDone = true; state.log.push({ team: 'all', t: state.time, msg: 'Preparation time is over: the attackers can move' }); }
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
        state.log.push({ team: 'all', t: state.time, msg: `Objective ${o.n}, ${o.name}, has fallen to the attackers` });
        const am = state.musters && state.musters[att]; if (am) { am.money += V.bonus; state.log.push({ team: att, t: state.time, msg: `Attackers get £${V.bonus}M for taking it` }); }
        if (I.cur >= V.objectives.length) { state.winner = att; state.winReason = `all ${V.objectives.length} objectives taken`; return; }
        const nx = V.objectives[I.cur]; state.log.push({ team: 'all', t: state.time, msg: `Next: objective ${nx.n}, ${nx.name}` });
      }
    }
  }
  if (state.time >= V.limit) { state.winner = def; state.winReason = `the attackers ran out of time (${I.cur} of ${V.objectives.length} objectives taken)`; }
}
