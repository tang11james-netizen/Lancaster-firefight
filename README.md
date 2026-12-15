# Lancaster Firefight (prototype)

A top-down, real-time-with-pause squad tactics prototype played on the real streets of
Lancaster city centre (UK). The map is built from **OpenStreetMap data, not imagery**:
roads, buildings (with storeys), hedges and trees are pulled from the Overpass API and
turned into a game map.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL.
The attribution is shown in-game and must stay there.

## Run it

Needs Node 18 or newer. One npm package (`ws`, for online games): run `npm install` once (start.bat does it).

```
npm start            # serves the game at http://localhost:8080
```

Open http://localhost:8080. On first run the browser downloads Lancaster from the
Overpass API (10–30 s) and caches the converted map in the browser.

Optional: save a snapshot of the map into the repo so the game loads instantly and offline:

```
npm run fetch-map    # writes public/data/lancaster.json
```

`npm test` runs a headless check of the simulation on a small synthetic map.

## Play on an iPad or phone (same wifi)

Run `npm start` on the computer. It prints a line like `On iPad / phone (same wifi): http://192.168.1.23:8080`.
Type that address into Safari on the iPad. On Windows, click **Allow** on **Private networks** when the
firewall asks about Node.js. Touch controls: tap a soldier to select, tap the map to move or enter a
building, one finger drags the map, two fingers pinch to zoom and pan, and the buttons handle floors,
stop and pause.

## Textures (Firefight artwork, local use only)

`public/assets/` holds graphics and sounds taken from the Firefight map editor and the RUW mod that
Yusuf supplied: tree canopies, a hedge strip, tarmac and paving textures, grass, and roof swatches
cropped from the building tiles, soldier uniform sheets, the M1A2 Abrams hull and turret pictures, shell craters (cut from the RUW mod's craters.png; the
grey road craters are the same pictures made grey), and the weapon, grenade and tank gun sounds (converted to mp3). The OSM data still decides the layout; the images only replace
the plain shapes. If `public/assets/manifest.json` or any image is missing, the game falls back to
plain colours and shapes.

**These images belong to the Firefight and mod authors. They are for local use only: do not
redistribute them, publish them, or commit them to a public repository.** Delete `public/assets/`
before sharing the code.

## How to play

The game starts **paused**. Give orders, then press Space.

### Invasion (Dec 15)

The game mode is **Invasion** (`public/src/sim/invasion.js`). The attackers start at their supply base in **Morecambe**;
the defenders' base is at **Lancaster University**. There are five objectives, taken **in order** (1 to 5, north to
south). For each, Yusuf marked several candidate sites on the map; when the game starts one of each is picked at random:

| Objective | Candidate sites (from OpenStreetMap) |
|---|---|
| 1 | Beaumont Gate Farm, Hammerton Hall Farm, Lancaster Business Park, Sainsbury's Morecambe, Beaumont College, Skerton Allotments, Watery Lane estate, Lancaster and Morecambe College, Standfast and Barracks |
| 2 | St Luke's Skerton, Alexandra Barracks, Asda superstore, HMP Lancaster Farms, Our Lady's Catholic College, Lancaster High School, Lancaster Retail Park, Far Moor hospital |
| 3 | Sainsbury's Cable Street, Lancaster Castle, Lancaster Moor, Lune Business Park, Williamson Park |
| 4 | Royal Lancaster Infirmary, University of Cumbria, Aldcliffe |
| 5 | Jamea Al Kauthar, Moorside Primary School, Summerhouse Farm |

An objective falls when attackers are inside it and **no defenders are left in it** for 10 seconds in a row; it stays
taken. The attackers win by taking objective 5; the defenders win if the **35-minute** clock (game time, paused time
doesn't count) runs out first. Wiping out the other side still wins too. **Defenders may not enter the no-entry zone**
(the north of the map past the dashed blue line, Morecambe and the attackers' base): a defender who reaches its edge
stops, and rally posts can't go there. The card at the top shows the clock, the current objective and a chip per
objective (tap to look at it). Outlines were traced from Yusuf's screenshots as lat/lon, so they survive map changes.
Numbers (`INVASION` in invasion.js) are my picks.

**Money as tickets** (Dec 15): each side has its own purse, $100M to start. The defender buys on the map as before; in
a two-player game the attacker's opening shop comes out of his purse and he can buy more during the game at his
Morecambe base or his own rally posts (same Deploy panel). The defenders earn **$2M a minute** while at least one of
them is inside the objective being fought for; the attackers get **$20M for each objective** they take. A side with
nobody left on the map and not enough money for the cheapest item has lost. At most 8 of each item on the map at once
(bought ones with anyone still alive), so losses can be replaced.

### Buying your force (defender)

You are the defender and start with **nothing** but your supply base, with a budget of **$100 million**. The map opens
on the base (at Lancaster University, at the south edge of the map; before Dec 15 it was on the A6 at Slyne). In the **Deploy** panel press **Place rally posts** and
click (tap) roads to put up to **6 convoy rally posts** (each snaps to the nearest road within 40 m; they must be 40 m
apart). Click a post's flag, or the base, to open its shop and press **Buy**: each purchase arrives at once as a
column along the road, its head at the post and the rest stretching back along the road towards the base (at the base,
away from the attackers' base). More purchases at the same place queue up behind whoever is still standing there. **Quick start at the
base** buys the old fixed force (1 rifle squad, 1 tank, 2 howitzers, 2 trucks). You can buy during the game too. At
most 8 of each. Commands `rallyPost`, `removePost`, `buy` (game.js `applyMuster`), so it works the same in two-player
games. The attacker still buys in the shop before the game. Costs are game numbers (my picks), in `CATALOGUE` in game.js:

| Section | Item | Cost | Men |
|---|---|---|---|
| Rifle | Rifle squad (Alpha + Bravo, as below) | $3M | 9 |
| Rifle | Rifle squad, Bravo = **Carl Gustaf anti-tank team** (team leader, M3E1 84 mm gunner with 6 rounds out to 700 m, assistant gunner, M249) | $4.5M | 9 |
| Rifle | Rifle squad, Bravo = **Javelin anti-tank team** (gunner with 3 missiles out to 2.5 km, one kills a tank) | $6M | 9 |
| Rifle | Rifle squad, Bravo = **marksman team** (team leader, two snipers with M2010 rifles: very accurate, 900 m, see 450 m ahead; spotter with an M110A1) | $4.5M | 9 |
| Combat engineer | Engineer squad (A/B teams; fights as infantry for now) | $5M | 9 |
| Artillery | M119A3 105 mm howitzer, towed by a Humvee (driver + 8 crew) | $12M | 9 |
| Artillery | M120 120 mm heavy mortar, on a trailer behind a Humvee (driver + 8 crew) | $8M | 9 |
| Artillery | M252 81 mm medium mortar, carried by its section | $5M | 9 |
| Artillery | M224 60 mm light mortar, carried by its section | $3M | 9 |
| Logistics | M1083 supply truck (driver) | $2M | 1 |
| Medical | Medic team (3 medics) | $1.5M | 3 |
| Armour | M1A2 Abrams tank | $20M | 4 |

Rifle squads, engineers, medics and mortar sections start near Lancaster Castle (spread out behind it), vehicles on the
roads behind them.

- **Anti-tank gunners** fire by themselves: at enemy vehicles they see first, otherwise at enemies holding a building
  (the round bursts inside: the men on that floor are hurt and pinned). Never with friends within 12 m of the target.
  Javelin: one hit destroys a tank (a Carl Gustaf needs two from the front, fewer from the side); trucks and Humvees go
  with one hit. The red side has no vehicles yet, so for now they are mostly building-busters.
- **Mortar sections** (60 / 81 mm) move like a squad (9 men, marked "M": section sergeant, squad leader, gunner,
  assistant gunner, 3 ammunition bearers, forward observer, radio operator). When they stop, the mortar is set up next to
  the gunner (8 s for the 60 mm, 12 s for the 81 mm; never inside a building) and takes fire missions exactly like a
  gun (R). Moving the section cancels the mission. 60 mm: 70 m - 3.5 km, a round every 3 s, small blast; 81 mm: 80 m -
  5.9 km, every 4 s. The **120 mm heavy mortar** is towed like the howitzer: 200 m - 7.2 km, every 8 s, a blast a bit
  bigger than the 105 mm. Smaller rounds leave smaller craters.
- **Ammunition per weapon:** each weapon only uses its own calibre. A supply run fetches rounds for the weapon nearest
  where you drop the crate (105 mm: 24 a pallet, 120 mm: 30, 81 mm: 72, 60 mm: 96); the crew keep 10 (105 / 120 mm),
  24 (81 mm) or 30 (60 mm) of each kind ready, and mortar crews carry 4 bombs a trip.
- **Medics** (marked "+") go to the nearest wounded man of yours within 40 m (when you haven't just ordered them to
  move and they are not pinned down), and patch him up at 4 hp a second, to 80 hp. Two medics never treat the same man.
- **Combat engineers:** building bridges, barbed wire and tank traps, demolishing the enemy's, and anti-personnel /
  anti-vehicle mines come in the next step.
- The attacker (red) has no shop yet: it is still the old enemy pairs in the buildings round Dalton Square.

You command a 9-man US Army rifle squad, Firefight-style, in two fire teams:

| Alpha (5) | Bravo (4) |
|---|---|
| Squad Leader, M4A1 carbine | Team Leader, M4A1 carbine |
| Team Leader, M4A1 carbine | Automatic Rifleman, M249 light machine gun |
| Automatic Rifleman, M249 light machine gun | Grenadier, M4A1 + M320 grenade launcher |
| Grenadier, M4A1 + M320 grenade launcher | Rifleman, M4A1 carbine |
| Rifleman (marksman), M110A1 rifle | |

The roles matter: the M249s put down the most suppression; grenadiers lob 40 mm grenades (12 each) at enemies
35-300 m away, which kill close in and suppress over about 12 m, but never near their own men; the marksman hits
hard at long range. Each soldier is a counter (team colour, facing tick, fire-team letter; a square with a floor
number inside a building).

- Left-click a soldier (or drag a box) to select the squad. Click him again to select just his fire team, again for
  the whole squad. **Tab** (or the panel buttons Whole squad / Alpha team / Bravo team) switches too. Shift adds.
  Ctrl+A selects all.
- Formation: **1** line, **2** column, **3** double column, **4** arrowhead (or the panel buttons).
  Changing it re-forms the group, where it stands or on the way to where it was going.
- **Right-press where you want the group, drag the line to turn it, then let go.** While you drag you see the
  formation's band, each man's place, an arrow for the way they will face, and any buildings they will go into
  highlighted. A plain right-click (no drag) moves them facing the way they are travelling.
- **The placed band stays on the map** (like Firefight's goto marker) while the group is selected: drag its middle
  to move it, its arrow to turn it, either end to stretch or shorten it (that sets the spacing, 1.5 to 12 m) and swing
  it round. The men follow each change. ([ and ] also change the spacing, and so does the mouse wheel while placing.)
- On a longer move the group's **travel formation depends on the ground the leader is on** (the leader slows down
  if the others fall behind), then at the end each man walks to his own place and turns to face the arrow:
  - **Down a road or street:** two files, one hugging each side of the road (the pavement / the building fronts),
    about 3 m apart. If the road is too narrow for two files they go in **one long line**, down the middle.
  - **Tight ground** (an alley, a gap between fences, a path): one file.
  - **On a bridge:** one file (and they step onto the bridge at its end, all the way across).
  - **Open ground** (fields, parks, woods) with room on both sides for the whole formation: the formation you
    picked (arrowhead, line, column...). The squad switches back and forth as the ground changes.
- **Buildings:** if the formation lies over buildings, the men go inside: all into one building, or spread in order
  along the buildings the formation covers (for example a line across three houses puts two men in each).
  A line laid along the inside of a wall of windows puts the men at those windows (the windows in the wall the
  formation faces come first).
- **Zoomed out**, each fire team shows a map pin: "Infantry, Squad 1 · Alpha Team" (or Bravo). The pin's point sits
  right on the team, with its labels above it. Where teams stand close together the higher pin is lifted straight up on a
  longer stem, so every pin still points straight down at its own team. Click or tap a pin to select that team.
- **View zones:** once a team has stopped moving, each man's 120 degree field of view is shaded, cut short where
  buildings, hedges, woods or hills block it. Only the selected group's view zones are drawn (the tank's too), and
  zoomed out only the selected group's watch / suppress areas.
- **Move:** **Z** sneak (half speed, quiet: hard to hear beyond about 12 m), **N** normal (heard at about 35 m),
  **H** hurry (1.45x speed, heard at about 90 m and alerts the enemy, poor aim on the move). Panel buttons too.
- **Focus:** **T** then click (drag to size it) sets a **Watch** area: the team faces it and lies in ambush, holding
  fire until an enemy enters it (or comes within 40 m, or they come under fire). Inside the area they shoot 1.5x as
  accurately and 1.3x as deadly. **F** sets a **Suppress** area: they fire steadily into it (keeping a quarter of their
  ammo), and enemies inside shoot about half as accurately. Backspace / Delete or the Clear button removes it.
  Moving the team clears its focus.
- **Smoke grenades:** every leader (squad leader, both team leaders) carries 2, everyone else 1 (12 in the squad; the
  panel shows how many are left). **K** (or **Throw smoke**), then click / tap where it should go. Drag out to cover a
  wider area: up to 7 m = 1 grenade, up to 14 m = 2, more = 3, spread across the area, each thrown by the nearest man
  who still has one. Thrown by hand up to **35 m**: while placing, a dashed ring shows each thrower's range, and the
  marker turns red ("CAN'T THROW THERE") if nobody can reach it. **A grenade can't be thrown over a building that is
  taller than the throw:** it goes up in an arc (its top about a quarter of the distance up, at least 4 m), so it clears
  walls, sheds and a house in the middle of a long throw, but not a two-storey house right in front of the thrower.
  A man upstairs throws out of his own window, so his own building never gets in the way. Timing is modelled on the US M18 (burns 50-90 s): it starts
  to pour out 1.5 s after landing, is thick enough to hide behind after about 5 s, grows to a cloud about 18 m across,
  burns for about 60 s, then thins out and drifts a little downwind; sight through it is blocked for about 90 s in
  all. Nobody can see (or aim at) anyone through thick smoke, either way; the view zones stop at it. Suppressive fire
  into smoke still works.
- **Tank 1 (M1A2 Abrams)** starts on the road behind the squad. Click it (or its "Tank" pin when zoomed out) and
  right-press / drag where it should go and which way it should face, like a squad. It drives fast on roads
  (about 43 km/h), slowly across grass (about 14 km/h) and slower still through fences and hedges, which it flattens.
  It never goes into buildings, water or woods and only crosses road bridges (not footbridges or railway bridges);
  an order into a wood or a building stops at the nearest spot it can reach. Its marker is on the map from the start
  (drag it, or anywhere on its outline). Its route is drawn as a line of dots: drag any dot to bend the route through
  that point (it becomes a big dot; drag it again to move it, click / tap it to remove it). If the route or the marker
  is somewhere it can't go (woods, water, buildings, off the map) the dots and the marker turn red and the tank keeps
  its old route until you fix it. Sneak / Normal / Hurry work for it too
  (a tank is loud: heard about 150 / 300 / 500 m away, and idling at 60 m). Watch area and Suppress area work as for
  the infantry: the turret points at the area; suppressing, it fires its machine gun into it and now and then a
  120 mm round.
- **Artillery: Gun 1, Gun 2, ... each an M119A3 105 mm light howitzer towed by an M1152 Humvee** (10 rounds of high
  explosive ready each) start on roads behind the troops. Select one (click it or one of its men, or its "Artillery" pin zoomed out;
  Shift adds the other, so both fire on the same mission) and move it exactly like the tank (marker, dotted route you can
  bend; roads fast, never woods, water or buildings). Once it stops, the crew get out and take about **20 s to set the
  gun up** (the Humvee parks beside it); told to move again they take **10 s to hitch it up** and climb back in. Moving
  the gun cancels its fire mission.
  - **The men:** a driver, who stays at the wheel, and an **8-man gun crew** (section chief, gunner, assistant gunner,
    ammunition team chief, 4 cannoneers, marked "G") with M4A1 carbines. They ride in the Humvee while it tows (then nobody can shoot
    them) and stand round the gun once it is set up. There they can be shot, and they shoot back at enemies they see, but
    they take no attack, watch or suppress orders. The gun works at the speed of the men at it who are not pinned down:
    four men work it at full speed (the others carry ammunition and stand in for casualties), three men three quarters as fast, and with nobody left it can't fire (the driver alone can hitch it up,
    slowly). Small arms can't hurt the gun, the Humvee or the men inside it.
  - **Spotters:** if any of your soldiers (or the tank) can see the target area (clear line of sight, up to 600 m), he
    watches the rounds fall and corrects them: they land inside the circle you marked. With nobody watching, the rounds
    spread over a much bigger circle (the marked radius + 30 m + 3% of the range: about 65 m at 400 m), shown as a faint
    outer ring. The marker says "OBSERVED: name" or "NO SPOTTER"; it updates as men move.
  - **Fire mission:** **R** (or **Fire mission** in the panel), pick **3, 6 or 12 rounds**, then click / tap the target
    area and drag out to widen it (a 10-100 m radius). It must be at least **200 m** from the gun (a dashed ring
    shows that; closer turns the marker red, "TOO CLOSE"). The whole map is within range (11.5 km). If your own men are
    within about 30 m of the area the marker warns "DANGER CLOSE" (the shells hurt anyone, yours too). The crew swings
    the trail round onto the target, takes 6 s to lay the first round, then fires one round every 10 s; each lands at a
    random spot in the area (plus a few metres of scatter) about 3 s later. **Cease fire** stops it.
  - **What a shell does:** in the open it kills within about 6 m, wounds out to about 18 m and suppresses out to about
    45 m (lying flat, hedges and trees help a little). **A shell through a roof pins everyone in that house** (suppression
    to the maximum) and hurts the men on the top floor most (the floors below are sheltered). Men in other buildings
    nearby are shaken but well sheltered. A suppressed gun crew works slowly. Small arms can hit the gun crew (the Humvee
    and gun shield take most of it).
  - **Craters stay on the map:** a brown mud crater on grass, fields and gardens; a grey broken-concrete crater with
    cracks and rubble on roads, pavements and paved yards; in woods (or on a single tree) the trees lie flattened round the
    crater; on a building, a hole torn in the roof with broken rafters and tiles thrown round it. In the river, just a splash.
- **Sides and supply bases.** One side defends, the other attacks (for now you are the **defenders**; the red side is
  the attackers but has no attack plan yet). Since Dec 15 (Invasion) the defenders' supply base is at **Lancaster University** and the
  attackers' in **Morecambe** (the nearest proper road to each). A base (dashed ring with a flag) has unlimited
  ammunition (construction supplies come later).
- **Supply trucks: Truck 1 and Truck 2** (M1083 FMTV cargo trucks, a driver each, parked behind the guns), each starting
  with a pallet of 24 HE shells on board. Select one and press **Resupply (L)**: a drop-down opens with two drop-downs
  in it, **Artillery** (HE shell crates, Smoke shell crates) and **Combat engineering** (Barbed wire crates, 300 m;
  Anti-tank mines, 20). Pick one, then click / tap where the crates should go. Artillery crates must be **within 40 m
  of one of your guns** (dashed rings; otherwise the
  marker turns red, "TOO FAR FROM A GUN"). A truck already carrying that kind drives straight there; otherwise it first
  drives to the supply base, loads a pallet (15 s; any other load is swapped), drives back and sets the crate down
  (10 s). Moving the truck yourself cancels the run. **A truck that is shot up (rifles can damage it, it is not
  armoured) or shelled is destroyed with its driver and its load is lost.**
- **Combat engineers: barbed wire and anti-tank mines** (Dec 14). Engineer crates can go anywhere a truck can drive.
  Select a combat engineer squad (or one of its teams) **within 30 m of a wire or mine crate** and **Place barbed wire**
  / **Place mines** appear in the panel. Press (touch) where the line starts and draw it on the map (up to 500 m; red
  if it crosses a building or water), then let go. The men walk to the crate, each takes a 15 m coil of wire (or 2
  mines), walks to the next open piece of the line and lays it (wire about 0.4 m a second per man; a mine takes 20 s to
  dig in and arm, one every 6 m), then goes back for more until the line is done or the crate is empty. The plan shows
  as a dashed line; a man pinned down stops work until it is safe. Any new order (move, stop, formation, get in a
  truck) stops the work. **Wire** slows soldiers crossing it to about an eighth of their speed; any vehicle driving
  over it flattens a gap its width. **Mines** are only shown to the side that laid them: an enemy truck or towed gun
  that drives over one is destroyed, an enemy tank loses 60 hp and its tracks (it can't move again but its turret still
  fires). Your own vehicles don't set off your own mines (they know where they are). Amounts and times are my picks.
- **Ammunition at the guns.** Each gun keeps at most **10 shells of each kind (HE, smoke) ready** beside it (it starts
  with 10 HE). Whenever it is short and there is a crate within 60 m, one of the crew (the ammunition team chief if he
  can) walks to the crate, takes 2 shells and carries them back, again and again (a man shot while carrying drops them;
  while he is away the gun works a little slower). A fire mission with no shells of its kind ready waits ("waiting for
  HE shells") until the crew bring some; Cease fire cancels it. Fire missions can use **HE or Smoke** (panel buttons):
  a smoke shell makes a cloud about 1.7 times the size of a smoke grenade's, which blocks sight the same way.
- E / Q (or PageUp / PageDown, or the panel buttons) to go up / down a storey. Stairs take
  3 s per storey, and soldiers walk down before leaving a building.
- X stops the selected group. Escape clears the selection.
- Space pauses, 1×/2×/4× changes speed. WASD / arrows / middle-drag (or right-drag with nothing
  selected) to pan, wheel to zoom.
- The box at the bottom shows the grid reference (km east and north, matching the map grid) and
  the ground height under the mouse.
- iPad: tap a soldier (or a team pin) to select his section, tap him again for his fire team (or use the panel
  buttons), tap the map to send them. Touch and hold, then drag, to place the formation and turn it. For a focus area
  tap Watch area or Suppress area in the panel, then tap the map (drag to size it).
- Hover a building to see its type and storey count, and whether that came from OSM.

Red defenders hold the upper floors of buildings around Dalton Square. Your squad starts
by Lancaster Castle. Clear them out.

## The map area

The River Lune bounds the map on the north and west, the M6 on the east, and the south edge is just
past Lancaster University (Bailrigg). The downloader fetches a generous rectangle
(`LANCASTER_BBOX` in `public/src/sim/osm.js`), then finds the Lune (a waterway named "River Lune")
and the eastern carriageway of the M6 in the data and trims the map to the side that holds Lancaster
Castle. Beyond the M6 is blank dark "off map" ground that soldiers cannot enter, but the M6 itself is drawn whole,
from the top of the map to the bottom (lanes, hard shoulder, lane and edge lines, central barrier). Across the river
(Skerton and the far bank, up to `FAR_BAND` = 1.5 km from the Lune) only the main roads and railways are kept, on a
flat light fill: no buildings, land use, trees or gardens. Which side is "across" is checked twice: by the river line
and by a flood fill from the castle on a 10 m grid with every Lune way and the river's water areas as walls (the river
line alone once cut straight across Skerton where a Lune way stopped). Wetlands / salt marsh are left out.
The river and all bridges stay. If either line is missing from the data the map
is just the rectangle (the console says so). To move an edge, change `LANCASTER_BBOX` or run
`npm run fetch-map -- --bbox south,west,north,east`.

`npm run diagnose` prints where the M6, the Lune, the buildings and the named bridges are in the downloaded data and what the game kept (useful if an edge looks wrong).

Run `npm run fetch-map` once: the area is large, so it makes about 30 smaller queries one after another and takes
3 to 6 minutes. If the server times out or returns only part of an area, that area is split in four and fetched again, so there are no silent gaps. The result is saved to `public/data/lancaster.json` (about 10 to 20 MB) and the raw
download to `public/data/lancaster-raw.json`.
After updating the game, `npm run rebuild-map` re-converts that saved download without fetching it again
(the game also does this by itself when the saved map is from an older version, which takes a little longer to load).

What is drawn: roads by OSM width, **railways** (ballast, rails, sleepers, platforms, station names),
**bridges** (dark casing, always at least a few pixels wide), the river and water.
No map labels. Roads, paths, railways and bridges are drawn on their exact OSM lines. Railways have two running rails,
sleepers, ballast, overhead-line masts where OSM says `electrified`, and a lineside fence about 4 m either side
(gaps at level crossings and platforms, none between parallel tracks, none on bridges).
**Gardens:** every house gets a garden or yard, fenced off from its neighbours with a wooden fence. The back garden
runs back to meet the gardens of the row behind (half way to those houses, up to 32 m; sheds do not stop it), or stops
short of a road, alley or railway (at least 1 m); with nothing behind it is a normal depth (terraces ~4.5 m, semis ~8 m,
detached ~9 m). Bigger back gardens get a tree or two. Woods are densely packed with trees (one every ~4.5 m).
a front garden only where there is room before the pavement, and side gardens for semis and detached houses.
The front is the wall that faces the nearest street. Terrace rows mapped as one building are split into houses
about 5.2 m wide. **Doors and windows** (zoom in): a standard terraced house has a front and a back door and
two windows at the front and two at the back (three on a wide house); other buildings have windows about every 5 m;
shops, offices and flats about every 4.5 m with doors on the street side; industrial buildings few windows and roller
doors. **Windows are not drawn on the map**: tap (click) a house to see its windows (tap it again, or anywhere else,
to hide them), and they also show on any building your own troops are in. No openings
on party walls (shared with the next building). Universities (Lancaster and Cumbria) are a plain grey campus with plain
grey flat-roofed buildings (only through roads kept). Buildings with **real-life roof colours** (OSM `roof:colour` / `roof:material` when mapped, otherwise a plausible
UK roof for the building type: slate, clay tile, flat grey, metal sheeting for industrial and farm buildings),
and **land use**: industrial (dark paved), residential, commercial and institutional (paved concrete),
**farmland** in several field colours and textures with a **hedgerow** along every field edge that has none mapped,
meadows, parks, woods and so on. There is no grass in towns unless OSM maps grass: land that is not inside any
mapped area stays plain, and buildings in towns get a paved surround. The map key (top right) lists the colours.

## Elevation, contours and sight

On first run the browser also downloads elevation tiles (Terrarium format from the free AWS
Terrain Tiles, built from SRTM and other public data, roughly 3 m per pixel) and builds a height grid
over the map, cached in the browser. Red contour lines and a light grey hill shading are on by default; press **C** to hide them (the map colours never change). A map grid is on by default (**G** or the Grid button hides it): 1 km squares numbered in km east and north of the map's south-west corner along the screen edges, with finer lines (down to 25 m) as you zoom in. `npm run fetch-map` also builds the elevation grid (`public/data/lancaster-dem.json`, or `npm run fetch-dem` on its own). Note: the free Terrarium data is based on SRTM / EU-DEM, so it is accurate to roughly 25-30 m across and a few metres in height: hills and the river valley are right, small banks and embankments are not. (The Environment Agency's 1 m LiDAR would be much sharper; that is a possible later step.) If the download fails the game works on flat ground and the button is greyed out.

- Hills block line of sight: a ridge hides what is behind it, and standing on a summit lets you see down.
- Uphill walking is slower (a 20% slope roughly halves speed), downhill is slightly quicker, and slopes steeper than
  about 45° are impassable.
- Pathfinding avoids climbs where it can.

## Combat model (Firefight-inspired)

- Weapons: SMG (leader), LMG (gunner), rifles, each with its own rate of fire, range, damage, suppression and ammo.
- **Suppression:** every shot at a soldier, hit or miss, adds suppression, and so do near misses on their neighbours.
  Pinned soldiers (orange bar over 65) go prone, crawl slowly, fire less and shoot badly. It fades with time, faster in buildings.
- **Morale:** drops when under heavy fire, when hit, and when a friend dies nearby. Below 20 a soldier breaks and flees
  and ignores orders until morale recovers above 45.
- **Facing:** a soldier sees and fights best to his front (a 120 degree arc, up to 250 m). An enemy who comes from the
  flank or behind is only noticed if heard, very close, or firing, and the soldier needs about 2 s (longer when
  suppressed) to turn before he can fire back; men on the move can't turn to fire at all. Shots into a flank or back
  hit more often (1.35x), do 1.5x the damage and suppress more. Facing the shooter while still makes you a bit harder to hit.
- **The tank:** its crew sees through the turret's sights (a 120 degree arc out to 500 m). An enemy outside that arc
  is only noticed by the sound of his firing (or if very close); the crew then needs 1.5 s to hand him to the gunner,
  and the turret swings round at 24 degrees a second (half a turn takes 7.5 s, from the RUW mod's Abrams file), so
  an enemy behind the tank gets about 9 s before it fires back. The gun is stabilised, so it can turn and fire on the
  move. It uses the 120 mm main gun (high explosive, one round every 7 s, 40 rounds) on enemies in buildings, in
  groups or beyond 300 m, and the coaxial M240 machine gun on the rest. Rifles, machine guns and 40 mm grenades
  can't hurt it, so the enemy doesn't waste rounds on it; there are no enemy anti-tank weapons yet.
- **Cover:** hedges and trees reduce hits and suppression, buildings more so. Prone soldiers are harder to see over hedges.
- Soldier sprites and weapon sounds come from the Firefight RUW mod (see Textures). Press **M** to mute.

## What the map data does

| OSM feature | In game |
|---|---|
| `highway=*` | roads and paths, drawn to width by class, fastest movement |
| `building=*` | impassable from outside, enterable; height = storeys × 3 m blocks line of sight |
| `building:levels` | storeys. If missing: `height` ÷ 3 m, else a guess from the building type (house 2, apartments 4, shed 1 …) |
| `barrier=hedge` | 1.8 m high: blocks ground-level line of sight, slows movement, gives cover |
| garden fences (generated) | 1.4 m: climbable but slow, hide soldiers lying down, a little cover |
| railway track and lineside fences | track is open ground; the palisade fence is see-through but slow to climb |
| `bridge=yes` | a deck above the ground: you can only get on or off at the ends, so nobody drops from a road bridge onto the railway (or climbs up from it). Soldiers on a bridge see from 6 m up. You can still walk along the track under it |
| doors (generated) | soldiers go in and out of a building only through its doors |
| `natural=tree`, `tree_row`, `wood`, `scrub`, `landuse=forest` | partial cover, thick foliage blocks sight |
| water, river, parks, grass | water impassable; the rest is ground colour |

Higher floors see over hedges and low buildings and get a little more range.

## Code layout

```
server.mjs                 file server + online rooms (pairs two players by code), optional password
scripts/fetch-map.mjs      download + convert OSM data to public/data/lancaster.json
public/src/sim/osm.js      Overpass query, lat/lon -> metres projection, OSM -> game map
public/src/sim/detail.js   gardens and fences, terrace splitting, doors and windows, railway fences
public/src/sim/dem.js      elevation tiles -> height grid, sampling, contour lines
public/src/sim/terrain.js  4 m grid: movement cost, A* on two layers (ground + bridge decks), doors, line of sight over hills, cover
public/src/sim/game.js     authoritative simulation: state, commands, fixed-tick step
public/src/net/local.js    in-page "server" running the sim
public/src/net/online.js   two players: Link (room connection), HostServer, RemoteServer
public/src/net/sync.js     state deltas: Encoder (host), applyDelta / smooth (other player)
public/src/render.js       canvas renderer (reads state only)
public/src/main.js         input, HUD, fog of war, game loop
```


### Bridges

Click (tap) any bridge to see a card with its name, what it carries and goes over, its length, and what can cross it.
Over the River Lune (`sim/bridges.js`, Yusuf's rule, Dec 14): the **cycle bridges** (the Millennium Bridge and the
two at Halton) and the **Lune Aqueduct** towpath take **infantry only**; every other Lune bridge (Carlisle Bridge,
Greyhound, Skerton, the M6 and Bay Gateway, Station Road and Low Road at Halton) takes **anything**, and vehicles can
drive over them. Other bridges: road bridges take vehicles, foot and cycle bridges and railways only infantry.

### Two players online (Dec 13)

The first screen offers **Play alone** (you defend against the old red pairs at Dalton Square) or
**two players on two devices**: one player taps *Start a game for two*, picks Defend or Attack and gets a
4-letter code; the other types the code under *Join a game* and gets the other side. Each buys a force in
the shop ($100M each; the attacker starts about 300 m out from their supply base in Morecambe, facing
the defenders). Both can pause, resume and change speed.

How it works: the starting player's page runs the simulation (`HostServer` in `net/online.js`, a
`LocalServer` that also sends the state). `server.mjs` only pairs the two pages by code (`/play`
WebSocket) and passes messages between them. The host sends the state ten times a second as a delta
(`net/sync.js`: only changed keys per soldier, numbers rounded to cm, every new shot/explosion once;
about 10 KB/s with compression for ~200 soldiers). The other page (`RemoteServer`) applies it, glides
soldiers between updates and sends its orders back; the host always stamps them with the other team,
and `applyCommand()` ignores orders for units that are not that team's. If the other player drops, the
game pauses and they can join again with the same code; if the host's line drops it reconnects by itself
(the room waits 10 minutes). The host's screen must stay open (an iPad stops the page in the background).

Online hosting: `server.mjs` uses `PORT` and, if `GAME_PASSWORD` is set, asks every visitor for that
password once (cookie for a year; also guards the WebSocket). `render.yaml` describes the free Render
web service. `/healthz` answers ok.

## Faster load (Dec 12)
- Only part of the map is generated: nothing north of 7.5 km on the grid (the northernmost Lune bridge) and nothing in the leftmost 0.5 km (`CROP` in `public/src/sim/osm.js`; set it to `null` for the whole rectangle). Grid numbers still count from the full map's south-west corner, so places keep their grid references.
- No garden (wooden) fences; hedgerows and railway lineside fences stay. Gardens are plain green plots.
- Trees are plain round canopies (no tree sprites); woods are filled with a tree about every 7 m (was 4.5 m).
- Every house roof is one brown; other buildings use a few flat colours (metal grey, flat-roof grey, church slate, glass, campus grey).
- The server sends the map JSON (and other text files) gzipped.
- The terrain grid (movement / line of sight) is built row by row: about 100x faster for big polygons (the Lune, woods), same result cell for cell.
- After updating: `npm run rebuild-map` (map format 7). `npm run bench -- --old <unzipped older copy>` times the old and new map builds on the same saved data.
