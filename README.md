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

Choose **Phone** or **Standard** under **Layout** before starting or joining a game.
Small screens default to Phone. Your browser remembers a manual choice. The compact bar
keeps pause, time, funds, Deploy, Orders and Objectives in one row. Tap **☰** for speed,
sound, selection controls, the event log and other options for your side. Tap the map
outside that menu to dismiss it. Panels open below the map in portrait and to its
left in landscape.

Run `npm start` on the computer. It prints a line like `On iPad / phone (same wifi): http://192.168.1.23:8080`.
Type that address into Safari on the iPad. On Windows, click **Allow** on **Private networks** when the
firewall asks about Node.js. Drag with one finger to pan, or pinch with two fingers to zoom.
Tap a soldier to select, then drag the band that appears to where the group should go. Drag its arrow to turn it.
Tap empty ground to clear the selection.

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

The six-minute preparation countdown starts automatically when the match opens. Space toggles pause.

### Invasion (Dec 15)

The game mode is **Invasion** (`public/src/sim/invasion.js`). The attackers start at their supply base in **Morecambe**;
the defenders' base is at **Lancaster University**. There are five objectives, taken **in order** (1 to 5, north to
south). For each, Yusuf marked several candidate sites on the map; when the game starts one of each is picked at random:

| Objective | Candidate sites (from OpenStreetMap) |
|---|---|
| 1 | Beaumont Gate Farm, Hammerton Hall Farm, Lancaster Business Park, Beaumont College, Skerton Allotments, Watery Lane estate, Lancaster and Morecambe College, Standfast and Barracks |
| 2 | St Luke's Skerton, Alexandra Barracks, Asda superstore, HMP Lancaster Farms, Our Lady's Catholic College, Lancaster High School, Far Moor hospital |
| 3 | Sainsbury's Cable Street, Lancaster Castle, Lancaster Moor, Lune Business Park, Williamson Park |
| 4 | Royal Lancaster Infirmary, University of Cumbria, Aldcliffe |
| 5 | Jamea Al Kauthar, Moorside Primary School, Summerhouse Farm |

Only living soldiers on foot inside the active outline count. Each outline follows the terrain grid and includes
whole buildings where possible. Vehicles and passengers do not count. Attackers need a majority. At 2 to 1 it
takes 20 game seconds to capture, at 3 to 1 it takes 10, and at 5 to 1 or higher it takes 5. One unopposed
attacker takes 10 seconds. Ties pause progress and a defending majority rolls it back. The objective card shows
the counts, progress and time left at the current pace. Tap **Objectives** to fold the list away.

Captured sites stay taken. Attackers win by taking all five in order. Defenders win if the **120-minute** game
clock expires first. The dashed line near Morecambe marks the area defenders cannot enter.

**Preparation time (Dec 16).** Every Invasion opens with **6 minutes of preparation** (`INVASION.prep`). Defenders can
buy, build and move. Combat and capture start at the end of preparation. The attackers can buy their force, deploy on protected roads and give orders, but nothing of theirs moves or
fires until it ends. The clock shows "Prep" while it runs. The 120-minute game clock starts when it ends.

**Drone view** appears in the attackers’ top bar after three minutes. Choose any objective, use **+** or **−**
to zoom and drag to pan. Each teammate controls their own view. The feed shows outdoor troops, outdoor
crates and completed walls, shelters, wire, sandbags and traps. It leaves out blueprints, mines, building
interiors and passengers. During preparation the ordinary attacking map hides enemy crates and
fortifications. Viewing the feed does not mark targets for the squad. **Exit drone** returns
to the previous map position. At six minutes the feed closes automatically.

### Field orders

- **Assault** is available to attackers. Tap a rally flag and choose **Plan assault**, or use **Orders → Assault**.
  The rally selector keeps a draft for each flag during the match. RP1 to RP6 at the end of a unit's name
  identify its original rally. Locally deployed squads and vehicles appear first.
  1. Choose **Add squad** and assign an available APC, truck or Chinook with enough seats, or stay on foot.
  2. Tap **Convoy destination** to share a destination between the vehicles at this rally. Choose
     **Vehicle only** to override it for the selected vehicle. By default the passengers get out there.
     To unload earlier, use **Route & drop-off**. The last point is where passengers get out.
     The vehicle continues to its destination along the dashed line. Without a separate destination it stays there.
  3. Choose the formation and **Draw infantry path**. Drag to draw or tap waypoints. The game keeps
     up to nine points including the endpoint. Orange marks the vehicle route and blue the infantry path.
  4. Add more squads or change rallies. Launch the current rally or choose **Launch all ready rallies**.
     Movement starts after preparation. Each draft stays on this device until you launch it.
- **Preparation views** are available in the defender's objective panel. **Potential view** estimates
  the combined ground visible from sampled positions inside the perimeter, including upper windows
  and planned posts. **Troop view** uses the positions and facing of troops on foot inside the zone.
  Both use an 8 m preview grid. Neither reveals enemy units. Tap the active control to turn it off.
- **Extraction** is available to both sides. Under **Orders → Extraction**, place one or more collection points
  on open ground accessible by road or helicopter. A free medic team tries the nearest reachable casualty within 500 m.
  Each medic carries four smoke grenades. Two medics lift the casualty and the third covers them.
  Smoke is used when there is a clear throw. The team heads for the nearest reachable collection point.
  If none is available, the stretcher waits until you place one.
- A bullet hit on an exposed soldier has a 40% chance of killing them immediately. A soldier in a building,
  behind cover or crouched or prone is harder to hit. After a hit in that condition, the fatality chance is 60%.
  Survivors are incapacitated and have **five minutes** before they bleed out. The timer stops once two medics
  finish the lift. If they drop the stretcher, it resumes with the time remaining. Blast injuries still use
  the existing damage and first aid rules.
- Tap a green extraction pin and select an idle vehicle. **Collect and return to base** sends it to collect
  waiting casualties. Trucks, APCs and Chinooks use two free seats per stretcher. A tank can evacuate one.
  If the vehicle is immobilised, select the pickup pin where it stopped to dispatch a replacement.
  At the army base the same soldiers rejoin their squads with full health, morale and ammunition.
- **Engineers** lets you choose a squad and tap to place field defences. All sections and the builders must
  be within 150 m of an appropriate crate. Each engineer also starts with two mines and one C4 charge.
  For a breach, choose **Use C4** or **Fire RPG at wall** and tap a built HASCO section after preparation.
  One charge or two RPG hits on the same section remove it and its wire, opening the path and sight line.

**Map edges (Dec 16).** The map was trimmed by 1 km on the west, 0.5 km on the east and 0.5 km on the north (`CROP` in
osm.js). Sainsbury's Morecambe (objective 1) and Lancaster Retail Park (objective 2) fell outside and were dropped. The
attackers' base moved inland to Low Lane, Torrisholme, about 1 km from the Morecambe Bay shore, and the no-entry line dips
south round it. Later the same day another 250 m came off the north and 500 m off the south (`CROP.north` 8814.6,
`CROP.south` 500; grid references are unchanged), and the whole no-entry zone moved 500 m south.

**Bigger no-entry zone (Dec 16 night, Yusuf's drawing IMG_0345).** The defenders' no-entry zone now takes in everything
west of the West Coast Main Line and north of Morecambe Road (A589), and east of the railway everything north of the
Bay Gateway (A683) until it meets the old line near Slyne. The edge runs 40 m north of both roads, so the roads stay
open to defenders. Three objective 1 sites fell inside it and were dropped: Beaumont Gate Farm, Watery Lane estate
and Lancaster and Morecambe College.

**No-player zone and the river line (Dec 17, Yusuf's drawing IMG_0346).** A strip in the north-west, around the old
Morecambe HQ and off the north and west edges, is now a **no-player zone** (dark red wash, solid red edge): no soldier or
vehicle of either side may go in, and paths route round it. The attackers' Morecambe HQ moved out of it to the nearest
road about 940 m south-east (54.0645, -2.8244), and the computer attackers also come in from roads on the zone's edge.
The defenders' no-entry zone now covers everything north of the River Lune, so no objective is on the far side of the
river. Six sites there were dropped: Hammerton Hall Farm and Beaumont College (objective 1), Skerton Allotments,
St Luke's Skerton, Asda superstore and Our Lady's Catholic College (objective 2).

**Shorter in the south, bases moved up, defenders-only area (Dec 17, Yusuf's drawing IMG_0347).** The map now ends at
grid northing 1.4 km (`CROP.south` 1400), so the roundabout at Lancaster University is off the map. The army base and
the supply warehouse moved up to the spots he marked, just east of the M6 near grid 043 020 and 044 020. South of a
line at northing 2.25 km, right across the map, is **defenders only** (red dashed line): attackers who walk or drive up
to it are stopped there, and attacker helicopters don't land south of it.

**Attacker HQ and rally posts (Dec 17).** The attacking player places their own HQ: **Move HQ**, then tap a road in
the blue zone (the defenders' no-entry zone, outside the no-player zone). It can be moved until play starts and is then
fixed. The suggested "Deploy here" road pins are gone: **Place rally posts** puts up to 6 rally posts on any road in the
blue zone, at any time, and troops bought at a post arrive in a column along the road there. Tap a post's flag to buy
there or remove it. The computer attacker keeps the default HQ.

**Solo play** offers three choices.

- **Defend against the computer** puts the attacking computer in charge of its £100M budget.
  It buys infantry, support teams and a tank before preparation ends. Squads move to the active objective
  from the army base and northern roads. The tank slows down if it gets ahead of the infantry.
  The computer can buy another wave after losses and moves on after a capture.
  Leave **Allow attacking computer HE missions** checked for L118 and mortar HE support.
  Switch it off to keep mortar smoke support without computer HE missions.
  Squads choose separate entrances and reconsider them after repeated reports of fire or friendly losses.
  They can aim at the same building from different directions. Support teams favour positions where more
  of the team has a clear view. The computer uses reports available to its side.
  On either side a moving formation under fire stops together to suppress the reported area or breaks
  for nearby cover. Each fire team reacts separately if given its own order. Troops resume their route
  when the response ends.
  A nearby attacker in another squad can pause to help. They fire into the reported area
  without receiving an enemy icon. A blocked shot can prompt a search for another angle.
  Clusters of HE and smoke impacts add lingering haze.
- **Attack the computer** starts with computer defenders assigned to the first objective and a
  reserve squad heading to the second. Survivors regroup at the next objective after a capture.
  When defenders run low, the computer can order a supply mission. It reuses a free logistics
  truck or buys one from its own budget if needed. Reinforcements also cost money.
- **Practise attacking** leaves the objectives undefended.

**Invasion funds** start at £70M for the defender and £100M for the attacker. Defenders earn £50,000 per minute
while at least one soldier is inside the active objective. Attackers earn £20M per capture. A side with nobody
left on the map and too little money for the cheapest item loses. Each side can have eight of each item in play.

### Deploying as the attacker

While the clock is at zero, tap **Deploy here** on a protected road. Buy troops and vehicles there, then choose
another pin to split your force. **Pick another road** lets you set a custom pin inside the protected zone.
**Quick start here** deploys a preset force. Starting the clock closes road deployment for the match.
Morecambe HQ remains available for reinforcements.

Tap a captured objective in the list to manage it. **Place army base** allows one permanent base on a vehicle
road inside the zone or within 100 m of its edge. The highlight shows the permitted area. Tap the base to
buy any unit. Standard personal loads come with the unit. Extra supplies come from the objective itself.

**Collect supplies** works as soon as the objective falls. Choose a crate and an idle logistics truck, then tap
**Send truck**. It loads one crate at the supply marker and waits there. Ordinary resupply runs use the nearest
captured objective and return to the starting point. Before the first capture they use Morecambe HQ.

### Buying your force (defender)

Before the first **Go**, tap **Deploy at Objective 1** or open the first objective and choose **Deploy**.
Choose any unit and use **Choose spot** to move the marker within the zone. Tap **Deploy** to spend its
usual price from the £70M budget. Units arrive with their standard loads. Trucks arrive empty. Objective 1 starts with two 500-unit Supplies crates. Order extra ammunition from the **Supply warehouse** using **Logistics**.

Each defended objective has **48 places** for living soldiers on foot, including guards, reserves,
medics, engineers and dismounted crew, and all the objectives still held have **75 places** between them
(Dec 18). Vehicles and passengers aboard them do not use places.
The objective panel shows both counts. You can mark up to 48 positions on the **Posts** tab. Tap any building in the objective to put posts in it.
A squad needs enough free places to deploy or unload together. Extra soldiers on foot wait at
the boundary and resume moving when space opens up.

At every objective, including Objective 1, you can plan defences before play starts. Each blueprint
waits for available builders and matching supplies inside the objective. Use **Logistics** to
request the crate from the warehouse or transfer one from another objective.

The **Army base** at Lancaster University sells units throughout the game. Tap the base to buy units.
**Quick start at the base** buys a rifle squad, a tank, two L118s with their own trucks and two general logistics
trucks. The **Supply warehouse** is a separate collection point nearby.

Tap any unclaimed objective in the list to plan ahead, even while paused.

**Retreat** previews a rally point outside the objective towards the next objective or the army base.
Choose **Move rally point** and tap another clear spot to change it. The dashed line shows the
direction. Each soldier finds a walkable route, including stairs and doors.

**Start slow retreat** releases available foot soldiers from their posts and squad areas.
Two groups take turns every six seconds. One walks at Sneak pace while the other stops,
faces the objective and can return fire. During combat, troops use their own smoke grenades
when they have a clear throw. They avoid duplicating smoke nearby. Both groups pause briefly as they swap. Once only
one group remains on the move, it walks the rest of the way. Troops spread across the rally area in staggered rows
and face back towards the objective. Vehicles, gun crews, medics doing rescues and troops already committed to transport
stay out of the order. The panel shows progress and counts anyone who couldn't find a route.
**Halt retreat** cancels pending departures and stops the march. A direct movement order takes
priority for the selected troops. Leaving the objective can cost you control of it.

- In **Logistics**, choose **Set truck entrance** and tap a drivable part of the perimeter.
  The game checks the route to and from the warehouse. Trucks entering and leaving the objective
  use that crossing. **Set Chinook landing area** marks a separate clearing for supply missions
  and **Go to** orders. The marker snaps to clear ground within 30 m of the tap. If occupied,
  the pilot looks for another clear spot within 45 m of the marker inside the objective.
  Set markers before sending vehicles. **Reset** restores automatic routing for new orders.
- In **Defences**, tap **Tank traps** and tap once for each trap. One crate supplies ten traps.
  A dashed ring marks each blueprint. Once built, the trap blocks vehicles on both sides.
  Drivers reroute or stop. Soldiers on foot can cross. Drag to draw wire or sandbags.
  Tap to mark a single mine or drag to mark several.
  Choose **Eraser** to tap one waiting marker or drag across several. Red marks show
  what will be removed when you release. Sections already under construction and completed defences stay.
  Tap **Eraser** again to pan. Use **×** in the list to discard an entire waiting blueprint.
  If supplies run out, unfinished sections wait for the next delivery. Sandbags give nearby soldiers cover across the wall while allowing them to fire.
- Each new **Supplies** crate costs **£500** and contains 500 units. The warehouse charges the team at loading.
  Reusing cargo and moving it between sites costs nothing extra. Objective 1 starts with two crates already on site.
  Builders can draw on several partial crates in the same objective. To share those supplies,
  unload them inside the zone. Mines, tank traps and ammunition have their own crates.
- **Barbed wire** and **Sandbags** cost 10 supplies per metre. Infantry on both sides
  go around completed wire and cross sandbags at 30% speed. Waist-high sandbags
  reduce the chance of a hit and improve stationary soldiers' accuracy when firing across the wall
  from directly behind it. Shots from the exposed side bypass the cover.
- **Indirect fire shelter** costs 300 supplies, takes 60 seconds to build and holds ten soldiers.
  It has entrances at both ends. Troops taking cover from nearby shelling use the nearest reachable
  entrance to a friendly shelter with space.
- Each **HASCO wall** costs 150 supplies. Its 7 m long, 2 m high face blocks ground-level fire.
  The lighter row is the firing step. Select nearby infantry and tap **Climb HASCO wall** to send
  up to three soldiers onto the step. They can fire over the wall with improved accuracy and
  protection. They are still visible and can be hit.
- Drag a straight line to place a connected run of 7 m HASCO sections. The preview shows the
  supply total and a red arrow marking the wired side. Wire faces away from the centre of the
  objective by default. Press **Flip** before drawing to reverse it. Drag in a different direction
  to rotate the line. The full run must fit on clear ground inside the zone.
- Tap to place a shelter, drag from its centre for an angle, or use the 15° rotation buttons.
  Blue shapes show unbuilt plans.
- Attackers tap an objective to centre the map or access an existing captured base.
  Only defenders can create objective blueprints. Direct field orders still work under **Orders → Engineers**.
  Capture progress only counts in the current objective.
  Attacking squads consider visible fortifications when choosing routes. Squads defending the
  whole objective can occupy finished walls without moving soldiers assigned to a specific floor.
- **Posts** opens the building planner.
  - **Squad areas** (Dec 16): pick a rifle squad and tap **Whole objective**, or tap a building and choose **Whole
    building** or **Defend this floor**. Whole-objective squads spread across open approaches, buildings
    and finished cover. They avoid posts already held by other squads. Up to a quarter of a squad takes
    prepared wall positions automatically. Building and floor assignments stay inside. Each man's spot shows as a small green ring with a tick. Men return to their spot
    after taking cover. Any direct order to the squad ends its area. A squad holds one area at a time.
  - **HMG** and **Sniper** are fixed positions like **Guard**: whoever holds one gets an M2 .50 cal heavy machine gun
    (1,000 m, heavy suppression) or a sniper rifle. Guards, HMG and sniper positions do not move, even under shellfire. Tap a building, choose a floor and tap once per position.
  Every tap saves immediately. Drag to set facing. Change floors to see just that floor's positions,
  or tap **Choose building** to return to the objective overview. Use **Outdoors** for open ground.
  - **Guard** marks a position. **Reserve** marks where a spare soldier should wait. When a guard dies
    or falls below 65 health, a reserve in the same building on that floor has first priority.
  - **Medic** marks a treatment point. Place it near the middle of the floor and send a medic team.
    An assigned medic collects wounded soldiers on that floor, drags them back and treats them up to
    80 health. Treatment can be interrupted and cannot revive dead soldiers.
  - Choose **Edit soldier**, tap an individual soldier and choose **Rifle**, **Anti-tank** or **Sniper**.
    Tap a guard or reserve marker to set the equipment for that post, including future replacements.
    Changing roles costs no budget and preserves the remaining ammunition fraction.
- Open an objective's **Logistics** tab and choose **Supply mission**. Select idle trucks or Chinooks,
  then any squads waiting at the army base. Each squad rides together. Passengers reduce a truck's
  cargo space. A Chinook has separate space for 33 soldiers and up to eight crates.
  Under **Crates to deliver**, adjust a slider for each crate type. The counter shows the total
  across all vehicles and the remaining space limits each slider. **Match needs** suggests a full load.
  Use **Clear crates** to send troops alone. The preview lists the supplies, squad names and troop count.
  Press **Start supply mission** to dispatch.
- Vehicles collect troops first. They count crates already aboard towards the request and keep any
  extras aboard. Vehicles collect the remaining requested crates from the warehouse. They unload the requested crates in separate spaces
  near the destination, aiming for a gap of at least 7 m wherever there is room.
- The objective shows incoming supplies and troops under **On the way**. The top **Logistics** button
  lists missions, their contents and progress. **Show** frames a route, **Go to** redirects the delivery
  and **Cancel** stops it. Drag white points on the shared truck route to change it. Chinooks fly directly.
- Arriving trucks never stop on top of each other: each one parks at least 11 m from the others inside the objective.
- **The objective card** at the top of the panel lists the supplies requested (what the blueprints need and what is
  on site), the ammunition (rounds carried and crates there) and the troops requested for posts and squad areas.
- **Construction** uses supplies delivered inside the objective. During preparation all available troops
  on foot in the zone can help, including guards, posted specialists and squads assigned to buildings.
  At six minutes regular troops return to their assignments. Only combat engineers build after that.
  They can resume partially finished work without paying for the same materials twice. Idle engineers
  take cover in nearby buildings.
- **Logistics** sends an idle general truck to collect a squad at the army base, a crate at the warehouse,
  or a remaining crate at another friendly objective. Pick the destination objective first, choose a pickup and
  truck, then press **Send truck**. The driver unloads and waits at the destination.

For a pickup anywhere on the map, select one idle logistics truck or Chinook (either side, Dec 17). Under **Soldier transport**,
press **Pick up troops**, choose a squad, team or mortar section and press **Collect**. Idle troops at the army base appear first.
A mortar section rides with its mortar, which takes one crate space (six rear seats in a truck, one of the eight crate
spaces in a Chinook); it is set up again where they get out.
**Go to** (a dropdown on every truck and Chinook) sends them to wait at the army base, the supply warehouse or an
objective (the attackers: their base and captured objectives). It replaces Deliver to map. The group waits while the truck drives to it.
Press **Drop off soldiers** and tap a destination, either on the way to the pickup or once everyone
has boarded. Without a destination, the truck waits with its passengers aboard. It unloads everyone
at the chosen stop and keeps its crates. Each crate leaves six fewer seats out of 18.

Both players can buy during the game. Prices are set in `CATALOGUE` in game.js.

| Section | Item | Cost | Men |
|---|---|---|---|
| Rifle | Rifle squad (Alpha + Bravo, as below; the Alpha grenadier has an M320 grenade launcher: 1 HE, 4 smoke, 200 m) | £1M | 9 |
| Rifle | **RPG-7 team** with two fire teams, each with a gunner carrying five rockets | £2M | 9 |
| Rifle | **Weapons squad**: squad leader, two Javelin gunners (reusable launch unit, 2 missiles each, 2.5 km, one hit kills a tank) and a rifleman; Bravo = team leader, two M240 machine gunners (600 m) and two riflemen | £3M | 9 |
| Combat engineer | Engineer squad (A/B teams; fights as infantry for now) | £1.5M | 9 |
| Artillery | British L118 105 mm Light Gun | £1.5M | 6 |
| Artillery | M252 81 mm medium mortar, carried by its section | £5M | 9 |
| Air defence | C-RAM | £8M | 2 |
| Logistics | M1083 supply truck (driver, two cab seats) | £1M | 1 |
| Support | HMG team (M2 .50 cal gunner + assistant; holds under shellfire) | £500k | 2 |
| Support | Sniper team (M2010 sniper + spotter who sees as far; holds under shellfire) | £500k | 2 |
| Medical | Medic team (3 medics) | £500k | 3 |
| Armour | M1A2 Abrams tank | £20M | 4 |
| Logistics | CH-47 Chinook (2 pilots and 2 door gunners) | £50M | 4 |

**Chinook** is in **Deploy → Logistics section**. It carries 33 passengers and eight crates,
six inside and two slung underneath. Each external sling holds one crate or one L118.
Two door gunners sit behind the cockpit, one on each side. Each heavy machine gun covers its
own side with inaccurate bursts that suppress nearby enemies and briefly continue after losing sight.

- Select a crewed, stationary gun with no active mission and tap **Pick up L118** in the Chinook panel.
  The pilot lands within 40 m and the crew takes eight seconds to attach the gun. Repeat for a second gun.
  Two complete crews take 12 seats, leaving room for 21 passengers and six internal crates.
- Fly to clear ground and tap **Drop artillery here** after landing. Both crews set up their guns and unpack
  the gun pallets. Their assigned trucks stay behind. A gun in transit cannot join a fire mission.

- **Resupply** collects your choice of up to eight crates and returns to the starting point.
- **Pick up crate** retrieves a friendly crate from the map. Choose it by grid reference.
  There must be a clear landing within 40 m. A partially used crate keeps its remaining supplies.
  Stop or move the helicopter to cancel a pickup.
- Drag the marker to fly to a destination. Wait for the helicopter to land and tap **Drop crate**
  once per crate. Boarding and unloading passengers also require a landing.

**Infantry and tanks** (sim/armour.js, Dec 17): only men within 4.5 m of the wall facing the enemy can see out of a
building or be seen in it. Men without an anti-tank weapon never fire at a tank; when an enemy tank can see them they
move to a spot in the same building it can't see, and come back to the windows 10 s after it stops seeing them.
Anti-tank gunners notice vehicles further away (Javelin 8x, others 2.4x their normal view), move to a window facing a
tank their side has seen, and step back from it while reloading. A 120 mm round bursts on one floor: the floors above
and below are mostly shielded. Defenders in a building stay in it under shellfire, and broken men fall back inside
their building rather than running out into the street.

Rifle squads, engineers, medics and mortar sections start near Lancaster Castle (spread out behind it), vehicles on the
roads behind them.

- **Anti-tank gunners** fire by themselves: at enemy vehicles they see first, otherwise at enemies holding a building
  (the round bursts inside: the men on that floor are hurt and pinned). Never with friends within 12 m of the target.
  Trucks go with one hit. Tanks: see **Tank armour** under Combat model.
- The **M252 medium mortar** moves with its nine soldiers. When they stop outdoors, they take 12 seconds
  to set up. Use **Fire mission** (R) for targets from 80 m to 5.9 km. It fires every four seconds.
  Moving the section cancels the mission. The mortar takes one crate space in a truck or Chinook.
- Smoke crates hold 24 rounds for the L118 and 72 for the M252. Both teams start with one smoke
  crate's worth of rounds, split between ready stock and reserve. HE crates still hold 48 and 144.
  The assigned L118 truck returns to the gun and unloads its crates automatically on resupply.
- **Medics** use stretchers for incapacitated soldiers. They can also treat lesser injuries from blasts.
  For those injuries, a free medic within 40 m can restore 4 hp per second up to 80 hp.
- **Combat engineers** complete defence blueprints once the matching supplies arrive.

You command a 9-man US Army rifle squad, Firefight-style, in two fire teams:

| Alpha (5) | Bravo (4) |
|---|---|
| Squad Leader, M4A1 carbine | Team Leader, M4A1 carbine |
| Team Leader, M4A1 carbine | Automatic Rifleman, M249 light machine gun |
| Automatic Rifleman, M249 light machine gun | Rifleman, M4A1 carbine |
| Rifleman, M4A1 carbine | Rifleman, M4A1 carbine |
| Rifleman (marksman), M110A1 rifle | |

Riflemen carry hand-thrown frag and smoke grenades. Grenade launchers have been removed.
Each soldier is a counter (team colour, facing tick, fire-team letter; a square with a floor
number inside a building).

- Left-click a soldier (or drag a box) to select the squad. Click him again to select just his fire team, again for
  the whole squad. **Tab** (or the panel buttons Whole squad / Alpha team / Bravo team) switches too. Shift adds.
  Ctrl+A selects all.
- Formation: **1** line, **2** column, **3** double column, **4** arrowhead (or the panel buttons).
  Changing it re-forms the group, where it stands or on the way to where it was going.
- **Moving is only ever done by dragging**, in every mode; tapping, clicking or holding on the map never moves anyone. While you
  drag you see the formation's band, each man's place, an arrow for the way they will face, and any buildings they will
  go into highlighted. With several groups selected, dragging one band moves them all and keeps them as they stand to each
  other. Hold the band near the edge of the view and the map scrolls along.
- **The band is on the map** (like Firefight's goto marker) while the group is selected: drag its middle
  to move it, its arrow to turn it, either end to stretch or shorten it (that sets the spacing, 1.5 to 12 m) and swing
  it round. The men follow each change. ([ and ] also change the spacing.)
- **Marching in formation** works for both sides, including fire teams. Line, column, double column
  and arrowhead turn with the route and use the selected spacing on roads and open ground.
  The leader slows for stragglers. Squads narrow their spacing when necessary, file through gaps
  and over bridges, then form up again. Survivors can take over the lead after a casualty.
  Each soldier turns to the final facing at the destination.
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
  drag its marker where it should go and its arrow to face it, like a squad. It drives fast on roads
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
- **Artillery** includes the British L118 Light Gun with a six-person crew. Select the gun or one
  of its crew to give orders. Shift-select additional sections to include them in the same mission.
  - **Transport** is included with each L118 and C-RAM. Its assigned truck moves the unit,
    crew and supplies. It waits between orders and can collect supplies for its own team. General trucks can
    still resupply these units. Select the unit to replace a lost truck for £1M or a lost crew for 25% of
    the unit price. Replacement crews leave the army base by assigned truck if available, otherwise on foot.
    An uncrewed unit changes sides after five seconds with uncontested enemy infantry nearby.
  - **L118 missions** show a dashed outline around the target circle. The game widens this area with each
    kilometre and stretches it into an ellipse at longer distances. After the first impact, subsequent
    shots use a smaller area while a friendly soldier can see the target. A new mission resets the bonus.
  - **Crew activity** is visible at close zoom. Three counters move through pass, load and fire animations.
    The L118 varies between six and eight rounds per game minute during continuous fire. Crew or ammunition shortages can interrupt a mission. With sound enabled, zoom in to hear the grid
    when ordering a mission. Stay near the crew to hear the loading sound and “Fire!” before each shot.
    The game uses local, synthesized voice clips generated with Flite and a synthesized metallic sound.
  - **All guns** (**Shift+R**) selects your crewed guns and opens area selection. **Guns + mortars**
    includes mortar sections. Choose the number of rounds per unit and tap or drag an area. Use **Cancel**
    to leave area selection. Ground explosions throw up a small cloud of smoke and dust that briefly reduces
    visibility and fades away in eight seconds of game time.
  - **Fire mission:** **R** (or **Fire mission** in the panel), pick **3, 6 or 12 rounds**, then click / tap the target
    area and drag out to widen it (a 10-100 m radius). It must be at least **200 m** from the gun (a dashed ring
    shows that; closer turns the marker red, "TOO CLOSE"). The whole map is within range (11.5 km). If your own men are
    within about 30 m of the area the marker warns "DANGER CLOSE" (the shells hurt anyone, yours too). **Cease fire** stops it.
  - The game charges the firing side **£1,000 for HE** or **£1,500 for smoke** when an artillery or mortar round leaves. Cancelling a mission saves the cost of the remaining rounds.
  - A residential roof opens on the second HE hit. Industrial, retail and commercial roofs open on the fifth. Later hits must land in the dark opening to hurt soldiers on the exposed floor. It takes one more hit per floor in a home and two in a larger building of one of the listed types. Smoke leaves roofs intact.
  - A shell or mortar impact within 50 m of any soldier sends the dismounted squad to cover. They resume their destination after 60 seconds without another nearby impact. **Stop** cancels the saved destination.
  - Every soldier carries a sledgehammer. Select infantry inside a building and choose **Break wall** if a neighbour shares a wall at that level. **Cross opening** reuses it from either side.
  - Choose **Infantry supplies** in a truck's resupply menu. A delivery inside a defended objective takes
    12 seconds to unpack. If the troops haven't arrived, the crate waits. The game divides the remaining
    refill packs according to the number of soldiers assigned to each floor or stationed there. Each occupied
    floor gets a smaller crate near its centre. Defenders outdoors get a share at the delivery point.
    Check **Logistics** for stock or zoom in to see ground (G) and upper floor counts.
  - Stationary defenders on that floor collect supplies automatically at half ammunition or when short of
    grenades. They take turns and pause firing for six seconds. Moving interrupts collection. The teal
    **AMMO** ring shows collection progress, and the yellow **RELOAD** ring shows a magazine or belt change.
    Zoom in or select a soldier to see the seconds remaining. The squad panel shows total and loaded rounds.
    Capturing the objective gives the attackers access to the remaining stores.
  - Outside defended objectives, walk within 3 m of a dropped infantry crate to refill each soldier once.
    For distant supplies, select the squad and choose **Send runner**. Both sides can collect dropped ammunition.
  - **C-RAM** appears under **Air defence**. Its assigned truck moves it and collects its dedicated crates. Its shield and circle show the game unit and its area. It can miss, and each attempt uses a charge. The default maps have no aircraft spawns. Custom scenarios can include flyovers.
- **Supply trucks** have one fixed driver and two free seats in the cab for passengers. Each crate takes six of the
  18 rear seats. A truck can carry three crates, two crates with six passengers, one crate with
  twelve passengers, or eighteen passengers alone. Assigned trucks keep space for their crews.
  - **Drop crate** stops the truck and puts the first crate behind it.
  - **Resupply**: choose each of the three crates in the three boxes beside it (any mix, or "— empty —"), then press
    Resupply. The truck drives to base, loads them into its free crate spaces (in that order) and returns to the
    starting point with them on board. Existing cargo stays on board.
  - **Go to** sends the truck to wait at a base or an objective (Deliver to map was removed on Dec 17).
- **Combat engineers: barbed wire and anti-tank mines** (Dec 14). Engineer crates can go anywhere a truck can drive.
  Select a combat engineer squad (or one of its teams) **within 150 m of a Supplies or mine crate** and **Place barbed wire**
  / **Place mines** appear in the panel. Press (touch) where the line starts and draw it on the map (up to 500 m; red
  if it crosses a building or water), then let go. The men walk to the crate, each takes a 15 m coil of wire (or 2
  mines), walks to the next open piece of the line and lays it (wire about 0.4 m a second per man; a mine takes 20 s to
  dig in and arm, one every 6 m), then goes back for more until the line is done or the crate is empty. The plan shows
  as a dashed line; a man pinned down stops work until it is safe. Any new order (move, stop, formation, get in a
  truck) stops the work. **Wire** blocks infantry from both teams. Vehicles can flatten a gap in freestanding wire. **Mines** are only shown to the side that laid them: an enemy truck or towed gun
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
- Space pauses, 1×/2×/4× changes speed. WASD / arrows / middle-drag or right-drag
  to pan, wheel to zoom.
- The box at the bottom shows the local grid reference (two groups of three digits, in 100 m cells east and north from the map origin) and
  the ground height under the mouse.
- iPad: tap a soldier (or a team pin) to select his section, tap him again for his fire team (or use the panel
  buttons), and drag the band to send them. For a focus area
  tap Watch area or Suppress area in the panel, then tap the map (drag to size it).
- Hover a building to see its type and storey count, and whether that came from OSM.

Red defenders hold the upper floors of buildings around Dalton Square. Your squad starts
by Lancaster Castle. Clear them out.

## Training mode: judging range and shooting

**Training: M4 and AK-47** on the first screen opens an open-grassland practice ground. Pick the M4 with the
Trijicon ACOG or the AK-47 with the PSO-1, drag the sight over the Figure 11 style target, read its range from the marks, enter it and
press **Check range** to see the true one. **Shoot** fires one of five rounds per tap; after the fifth you see the holes,
points, and where the group landed. Each bullet leaves a tracer (red for the M4, green for the AK-47) along its own path. Tap the view (or Space) to lower the rifle; tap a spot to bring the sight up there.
**Look closer**, the wheel or a pinch enlarges the whole picture. Arrow keys move the sight finely, digits and Enter answer, F shoots.
Targets stand or crouch, at every 10 m, in the middle half of the screen and never close to the last few ranges.

The Target menu picks standing, crouching or both. Levels: **Basic** (100-800 m, drawn boards, a soldier when crouching), **Realistic targets**
(photo-like soldiers, 100-1200 m), **Hard** (400-1200 m, no Find target: the soldier fires, and the flash at the muzzle is followed by
the bullet passing and then the bang, each after its real delay) and a **Timed challenge** (ten paper boards at
100-400 m, 30 bullets; the range must be entered before shooting; any hit knocks one down and brings up the next; 7-10 points for where it lands plus up to 10 for the range; best run kept per sight) and a **Chevron lesson** on the lower chevrons (drum left at 400 or
1000 m, the soldier exactly at each chevron's range for the AK-47). The M4 also comes with a **holographic sight** (1x, 68 minute ring, 1 minute dot,
set for 50 m; figures from the maker's manual and FAQ). Ranging with it: feet on the dot, and a standing soldier reaches the ring at
170 m, a crouching one at 120 m; half the gap is twice as far. Its targets are nearer (50-400, 50-600 and 200-600 m). The soldiers in `public/assets/training/` are
invented people made with an image generator. Crouching is taken as 1.14 m tall with the same shoulder width, so the ACOG's bars work
unchanged and a PSO-1 reading is cut by a third. The white paper boards are measured from the bottom edge of the paper, not the foot of
their posts: also 1.14 m, so the same rule (and the holographic sight's crouching figures) applies to them.

Code: `public/src/training/` (`range.js` ground, marks and scoring; `ballistics.js` the rifles and bullet flight; `scene.js` paints
the landscape; `sight.js` draws the target, sights and results card; `training.js` the screen). All of it is drawn in code.

- Both sights are 4x: the picture in the lens is four times the size of the ground beside it.
- ACOG: bar positions are Trijicon's figures for the 4x32 .223 chevron reticle, zeroed at 100 m. Each bar is as wide as the
  target (19 inches) at its range. PSO-1: 1-thousandth side scale, chevrons for 1100-1300 m, rangefinder for 1.7 m (a
  standing soldier) and a range drum in 50 m steps, taken as made for 7.62x39.
- Bullets: G7 drag, gravity, still air at 15 °C. M855 905 m/s, G7 0.151. 57-N-231 718 m/s, G7 0.152. Spread is rifle,
  service ammunition and firer together: AK from the Soviet semi-automatic R50 table, M4 about 4 minutes of angle for five shots.
- `npm run test:training` compares the flight with the published AK speeds and with Trijicon's marks.

## Arcade: desert launcher

Play ten rounds with three tries per toy tank. Tap or drag the symbol and press Launch.
The cursor position at launch determines a hit. Comet earns 10 points, Firefly 12 and Bumblebee 15.
The 2.7× glass and simple 1× rings share the same scoring rules.

- Code: `public/src/training/arcade.js` (rules), `arcade-art.js` (pictures), `launcher.js` (screen). Checks: `node scripts/arcade-test.mjs`.

## Scenarios: small battles

**Scenarios** on the first screen lists small one-player battles on their own small maps, using the same
soldiers, weapons and AI as Invasion. Pick Easy, Normal or Hard there too.

**Fire pins, manoeuvre kills.** In every scenario a bullet, grenade or rocket fired from beyond hand grenade range (35 m)
only suppresses soldiers who stay where they are, on both sides, and suppression alone never makes them run. Within 35 m they
can be hit, and so can anyone moving without cover or concealment, at any range. Vehicles
can be knocked out at any range (`canKill` in `game.js`). Men who go down are out of the fight: there are no medics in the
scenarios, so no countdown either.

**How to assault** is a lesson in seven steps: return fire, win the firefight, go round the side, smoke, shift fire, assault, hold the ground.
The bar at the top says what to do, shows how far the enemy is pinned and points out mistakes; the circles on the map show
where. Either team can be the one that fires. The assault team only keeps moving freely while the enemy is pinned. It is in
`public/src/sim/lesson.js` (numbers in `LESSON`, words in `LESSON_STEPS`).

Pick Alpha or Bravo, then press **Pin** (that team fires on the enemy to keep his heads down) or **Assault** (that team is
about to attack). Either team can be given either job, one team each; the lesson waits for both orders.
**Shift fire** works as soon as a team is pinning: it keeps shooting but leaves the enemy alone and fires away from the
assault team, staying ahead of it. Drag the circle to choose where the fire goes; it moves on by itself if the assault team
comes within 20 m. Press **Pin** to bring the fire back. A diagram of the plan (`PLAN` in `scenario-ui.js`) shows before Start. The two riflemen hold their position until they are killed.

The steps follow published squad drills (FM 7-8 Battle Drill 1A, the US Marine rifle squad and the British section attack):
a base of fire wins the firefight; the assault team goes by a covered way to an *assault position* on the flank and forms a
line; the pinning team's grenadier puts **Smoke** between it and the enemy; the base of fire shifts; the assault team *rushes
in pairs*, half running past the other half while they stay down and fire (told to **Hurry**, all run at once), and throws grenades inside 35 m; then the base of fire comes up, the
squad faces outward and reports its men and ammunition. Distances and times are ours, set for this small map.
The formation and the Sneak / Normal / Hurry buttons work as in the big battles, except that men hurry 1.5 times
and walk 1.3 times faster (`LESSON.run`, `LESSON.walk`). Ambush has no move buttons.

**How men walk** (both scenarios, `followStep` in `game.js`): each man turns a corner where the leader turned it, the formation
swings round gradually (`WHEEL`), and men in their places keep the leader's pace instead of stopping and starting.

**How shooting looks** (every mode, `public/src/tracers.js`): each round is a short bright streak that flies from a muzzle
flash to a puff of dirt, with its shadow on the ground. Both scenario maps share the night look (`look: 'night'`).

The lesson map is a straight road at night with the squad staggered along it and two riflemen at the far tree line.

**Bending a route** (every mode): while a selected squad or team is moving, its route shows as a line of dots, as it does
for vehicles. Drag a dot to pull the route through that point, drag a white point to move it, or tap it to take it out. A
route nobody can walk turns red and the old orders stand.

**Ambush**: a road through a forest (250 x 400 m). A mission card comes first, with the game paused: two technicals and an
infantry truck are heading down the road; **kill at least 80% of them and lose fewer than 10% of your own** (19 of 23, and
at most 2 of 22). You have two rifle squads (9 and 8), one anti-tank soldier with an RPG-7, and two machine gun teams (a
leader with a rifle and a gunner with an M240L on a tripod). Every group is moved on its own. There are three minutes to
place them (they are in their new places at once, as the ambush is taken as prepared; **Start now** skips the rest).

Select a group, press **Ambush** and drag out its **kill zone**, a rectangle, on the road. Drag its middle to move it and a
corner to size it, or press Ambush and tap a kill zone to have another group share it. Nobody shoots until you **tap the kill
zone, choose who attacks first and press Initiate attack** (Enter); the others join in after the first shot.

Trees hide men who keep still until the convoy is 10 m away. If it sees anyone before you attack, it turns round and the game
ends. Shot at, it races down the road. Bullets and hand grenades wear the truck down until it stops and its soldiers get out
(`armour`, `stall`); a rocket destroys it. Soldiers whose nerve breaks are gone after a minute (`flee`). As in every scenario, men who
keep still in cover can only be killed from within 35 m, so the best ambush lies 10 to 35 m from the road, with something
further down it to catch the vehicles that run.

To add another, put its map, set-up and step functions in `SCENARIOS` in `public/src/sim/scenarios.js`; the
numbers for Ambush are in `AMBUSH` at the top of that file. `public/src/scenario-ui.js` is the bar at the top
of the screen, and `npm run test:scenarios` is the check.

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

Lancaster uses a 10 m elevation grid from AWS Terrarium terrain tiles. The underlying data is coarser
than the grid and can miss narrow embankments. The game loads `public/data/lancaster-dem.json`, then
tries cached data or downloads the tiles if needed. If those fail, the game offers to reload.
Run `npm run fetch-dem` to rebuild the grid.

- **C** toggles the contour lines and hill shading. **G** toggles the numbered kilometre grid.
  Zooming in adds finer grid lines down to 25 m.
- Sight follows a straight line between eye heights. The game tests the intervening terrain,
  building footprints, sloping roofs and trees. A ridge can conceal a squad from the valley
  while a soldier higher up can see over it. Each storey raises the observer by 2 m.
- Uphill walking is slower (a 20% slope roughly halves speed), downhill is slightly quicker, and slopes steeper than
  about 45° are impassable.
- Pathfinding avoids climbs where it can.

## Combat model (Firefight-inspired)

- Weapons: SMG (leader), LMG (gunner), rifles, each with its own rate of fire, range, damage, suppression and ammo.
- **Return fire** works on both sides. Nearby squadmates share an approximate last contact for six seconds.
  Troops can interrupt a move, turn, fire back and resume their route. If the enemy disappears they may
  suppress the last reported area. This automatic response cannot wound an unseen soldier and stops
  when only a quarter of their ammunition remains.
- **Fire superiority** depends on recent shooting in the area. When incoming fire outweighs friendly
  replies, suppression fades more slowly and soldiers shoot less accurately. Support from squadmates
  reduces the pressure. Small-arms hit chances are capped at 72% per shot or burst.
- **Cover** can interrupt movement under heavy fire or when someone spots a tank. Soldiers at fixed
  posts hold their position. In the open, others seek nearby cover if they can reach it.
- **Suppression:** every shot at a soldier, hit or miss, adds suppression, and so do near misses on their neighbours.
  Pinned soldiers (orange bar over 65) go prone, crawl slowly, fire less and shoot badly. It fades with time, faster in buildings.
- **Morale:** drops when under heavy fire, when hit, and when a friend dies nearby. Below 20 a soldier breaks and flees
  and ignores orders until morale recovers above 45. He reacts to visible threats and recent
  contacts. Without a contact he stays indoors or heads back towards his base.
- **Facing:** a soldier sees and fights best to his front (a 120 degree arc, up to 250 m). An enemy who comes from the
  flank or behind is only noticed if heard, very close, or firing, and the soldier needs about 2 s (longer when
  suppressed) to turn before he can fire back. Shots into a flank or back
  hit more often (1.35x), do 1.5x the damage and suppress more. Facing the shooter while still makes you a bit harder to hit.
- **The tank:** its crew sees through the turret's sights (a 120 degree arc out to 500 m). An enemy outside that arc
  is only noticed by the sound of his firing (or if very close); the crew then needs 1.5 s to hand him to the gunner,
  and the turret swings round at 24 degrees a second (half a turn takes 7.5 s, from the RUW mod's Abrams file), so
  an enemy behind the tank gets about 9 s before it fires back. The gun is stabilised, so it can turn and fire on the
  move. It uses the 120 mm main gun (high explosive, one round every 7 s, 40 rounds) on enemies in buildings, in
  groups or beyond 300 m, and the coaxial M240 machine gun on the rest. Soldiers avoid wasting rifle rounds
  on armour. Stationary troops indoors are harder for a tank to spot until they move or fire.
- **Cover:** hedges and trees reduce hits and suppression, buildings more so. Prone soldiers are harder to see over hedges.
- **Hidden shooters and reported areas (Dec 17, sim/intel.js).** Each soldier has a concealment value (0 in the open,
  0.7 in a building, up to 0.6 in a hedge or wood, more when prone). A still, hidden man can only be picked out from closer:
  the normal view range times (1 - 0.7 x concealment); moving cancels most of that. His shots give him away at once in the open,
  but a hidden man only after several shots (a muzzle-flash count that fades) and only to nearby watchers (a building:
  about 110 m at most). Being shot at no longer tells a soldier who is firing: he gets an estimate (wrong by up to
  45 m, worse with range and concealment, improving as the shots keep coming) and reports it to his side. The map shows
  your side's reports as red dashed rings with a "?"; an unseen enemy's tracer shows only its last 18 m.
- **Area fire:** a soldier with nobody in sight who is not moving fires a burst into a reported area he can see into
  (2.5 s after it is first reported) every few seconds (2.4x slower than aimed fire), keeping 40% of his rounds.
  It suppresses but never hits; reports last 25 s. Snipers, AT gunners and men on Watch hold back.
- **Smoke shells and fog (Dec 17, Yusuf):** a smoke shell bursts into a small cloud (about 6 m x the weapon's smoke size)
  too thick to see through, then slowly spreads to about 4.5 times as wide over a couple of minutes while thinning, so
  one old cloud only dims the view; several shells together stay a fog. It lasts about 3 minutes, then fades. Thin
  smoke shortens how far men pick out enemies and spoils aim through it. In smoke, a man who fires shows as a muzzle
  flash for 1.5 s to watchers in clear air (so they can return direct fire), but men inside the smoke see nothing out
  and can only fire into reported areas. Reports now also come from what men see: once an enemy ducks out of sight his
  side keeps firing where he was. Area fire is faster (every 1.4x the aimed interval, 30% of rounds kept, reports
  kept 40 s).
- **Fire superiority (the computer's attack, Dec 17):** a squad only moves (bounds or goes in) when at most one of its
  men has been shot at in the last 5 s and someone is suppressing the enemy (another squad, the base of fire, the
  mortar in the last 40 s, or a smoke screen in the way). Until then it suppresses the nearest reported area itself.
  After 75 s it moves anyway if fewer than a third are under fire. Across open ground it throws smoke grenades
  towards the enemy first, then runs (hurry); bounds never end within 35 m of another squad; men 7 m apart. The
  mortar's smoke now lands on the objective itself.
- **Near misses (Dec 17):** a shell landing out to twice its suppression radius still suppresses (up to 30) and makes
  men's aim 0.55x for 10 s (6 s further out). Smoke shells: see the next item.
- **The computer's attack (sim/redai.js, Dec 17):** layered: a wave commander (buys, picks the objective) -> a squad
  controller per squad -> group orders (the same squadMove / focus / smoke commands a player gives) -> each soldier's
  state machine (sim/npc.js). Each squad gets its own line of approach and a staging point 230 m out, moves 7 m apart
  and through houses, and has its own HMG team (not on Easy). Once in contact the squad splits into a support group and
  a movement group (its two fire teams). The HMG (120-280 m out, a spot with a view of the target, on the squad's side)
  and the support group (a firing position 90-185 m from the target) suppress the target: the reported enemy position
  nearest the squad that it can see, else the building or ground it is going for. The movement group only moves while
  that fire is going in (or smoke hides it): a bound of 35-65 m to the best free cover (houses, hedges, trees), off the
  danger marks; then the groups swap (leapfrog). Shot at on the way, the movers stop, take cover and fire. Teams more
  than 90 m apart close up; a team under 2 men joins the other and the whole squad moves under the HMG's or another
  squad's fire. From 50 m the movers rush the target (a smoke screen first across open ground) and the support group
  follows once they are in. Fallbacks: no bound possible -> the goal itself -> a new goal; a support group or HMG with
  no view for 15 s finds another spot (closer each time); waiting 150 s with nobody shooting at them for 20 s, they move.
  Where one of their men is shot dead the ground is marked for 4 minutes and later routes keep clear. A mortar section
  fires HE on the objective and smoke in front of the squads. All numbers are my picks (AI in redai.js).
- **Soldiers' state machines (sim/npc.js):** every soldier is in one state: broken, pinned, reload, cover, relocate,
  bound, move, assault, suppress, engage, hold or idle, with a role (support, movement, assault, hmg, defend) and a
  destination.
- **Both sides (Dec 17):** a man who has stood still 1.5 s aims 30% better; every weapon has a magazine or belt and he
  reloads when it runs dry (2.5-8 s, slower when suppressed); nobody fires when a friend is within 1.3 m of the line of
  fire, and suppressive fire lifts when their own men reach the area; no two men are ever sent to the same spot.
  Difficulty (first screen: Easy / Normal / Hard) changes the computer's aim (0.75 / 1 / 1.2), reaction time (1.5 / 1 /
  0.7 x) and how often it thinks (3 / 2 / 1.5 s).
- **Defenders (sim/nodes.js, Dec 17):** squads can hold a room (the part of a floor within 6 m of where you tap), a
  floor, a building or the whole objective (Posts tab). Each floor has tagged nodes: window, door (ground floor) and
  cover (inside, away from the windows). Men hold window and door nodes; under heavy fire (suppression 60+) one steps
  back to a free cover node, and returns to a free window (the one facing the enemy first) after 5 s calm; with
  nothing to shoot at for 8 s while his side knows where the enemy is, he moves to a free window facing that way (at
  most every 12 s). A dead man's node is free for the others. They never leave their area unless ordered.
  The computer's defence gives each squad a building (the weapons squad the top floor of the biggest).
- **Tank armour (Dec 17, Yusuf):** which side a round strikes is judged by the hull (front: within 50 degrees of the
  nose; rear: within 45 degrees of the tail; the rest is side). An anti-tank round, missile or tank shell on the front
  glances off 70% of the time and bursts 15-45 m away off to one side (hurting men there); otherwise it does 0.6x its
  usual damage. The RPG-7 requires two direct side or rear hits to destroy a full-strength tank.
  For other weapons a side hit destroys the tank 75% of the time, a rear hit 90% (otherwise 1.3x / 1.6x damage, and the
  tracks may go). Hit chance falls with range (to a quarter at the weapon's maximum) and falls again on a moving
  vehicle (0.55x; the Javelin's seeker 0.75x). Tanks now fire their main gun at enemy vehicles with the same rules.
  The RPG-7 has a 500 m maximum range in this game and retains a quarter of its normal accuracy against
  moving ground vehicles. It can engage a flying helicopter and destroy it with one direct hit.
  Rockets and missiles leave a smoke trail that drifts and fades over about 4 s.
- **Shells by floor (Dec 17, Yusuf):** shells and mortar bombs suppress the top floor of a building 1.6x, a middle
  floor 0.8x and the ground floor (with floors above it) 0.5x; men in the open 1.5x. Being shaken lasts longer too.
- **Fixed HMG and sniper posts (Dec 17, Yusuf):** an HMG or sniper post marked in a building is moved to the nearest
  window on that floor. The men at it can be seen and shot as usual, except while reloading (down behind the wall) or
  when the fire on them is overwhelming (suppression 85+: they stop shooting and stay down until it falls to 45). Down
  behind the wall nobody can see or shoot them. Shells landing round them cut their aim to 0.25x (others 0.55x).
  Heavy machine guns on both sides suppress: area fire at the aimed rate keeping 15% of the belt, and each burst at a
  man keeps everyone within 11 m of him down.
- **Grenade launcher (Dec 17, Yusuf):** each rifle squad's Alpha grenadier has an M320 with 1 HE and 4 smoke
  grenades, accurate (under 0.6 m + 1 cm per metre off) from 20 m (smoke 8 m) to 200 m. The Smoke order uses it for
  spots beyond hand-throwing range (the ring shows 200 m for him). He fires the HE grenade by himself at enemies he
  can see in a building (through the window) or bunched up. The computer's squads, with their hand smoke gone, fire
  launcher smoke onto the defenders they are fighting. Resupply refills it.
- Soldier sprites and weapon sounds come from the Firefight RUW mod (see Textures). Press **M** to mute.

## What the map data does

| OSM feature | In game |
|---|---|
| `highway=*` | roads and paths, drawn to width by class, fastest movement |
| `building=*` | 2 m per storey. Residential roofs slope up another 2 m to the ridge |
| `building:levels` | storeys from the map, or estimated from the height excluding the roof, then from the building type |
| `barrier=hedge` | 1.8 m high: blocks ground-level line of sight, slows movement, gives cover |
| garden fences (generated) | 1.4 m: climbable but slow, hide soldiers lying down, a little cover |
| railway track and lineside fences | track is open ground; the palisade fence is see-through but slow to climb |
| `bridge=yes` | a deck above the ground: you can only get on or off at the ends, so nobody drops from a road bridge onto the railway (or climbs up from it). Soldiers on a bridge see from 6 m up. You can still walk along the track under it |
| doors (generated) | soldiers go in and out of a building only through its doors |
| `natural=tree`, `tree_row`, `wood`, `scrub`, `landuse=forest` | 2 m high. Canopies block sight at ground level |
| water, river, parks, grass | water impassable; the rest is ground colour |

Higher floors see over hedges and low buildings and get a little more range.

## Code layout

```
server.mjs                 file server + online rooms (up to four players per team)
scripts/fetch-map.mjs      download + convert OSM data to public/data/lancaster.json
public/src/sim/osm.js      Overpass query, lat/lon -> metres projection, OSM -> game map
public/src/sim/detail.js   gardens and fences, terrace splitting, doors and windows, railway fences
public/src/sim/dem.js      elevation tiles -> height grid, sampling, contour lines
public/src/sim/terrain.js  4 m grid: movement cost, A* on two layers (ground + bridge decks), doors, line of sight over hills, cover
public/src/sim/game.js     authoritative simulation: state, commands, fixed-tick step
public/src/sim/intel.js    concealment, muzzle flash, rough contact estimates, each side's reported enemy areas
public/src/sim/redai.js    the computer's attack: waves, squad controller (support + movement groups, HMG), bounds, mortar
public/src/sim/npc.js      difficulty, behaviour numbers, soldier state machines, reloading, steady aim, reservation
public/src/sim/nodes.js    defender nodes (window, door, cover) and the cover / reoccupy / relocate rules
public/src/net/local.js    in-page "server" running the sim
public/src/net/online.js   team rooms, Link, HostServer, RemoteServer
public/src/net/sync.js     state deltas: Encoder (host), applyDelta / smooth (guests)
public/src/render.js       canvas renderer (reads state only)
public/src/main.js         input, HUD, fog of war, game loop
```


### Vehicle traffic and trucks near tanks (Dec 18)

`sim/traffic.js`. Vehicles never end up on top of each other: a moving vehicle brakes for one in its lane, steers
round one that has stopped (off the road if it has to), finds another way if it can't, and a friendly vehicle parked
in the road drives out of the way. A move to a spot another vehicle is using goes to the nearest free spot instead.
A logistics truck that sees an enemy tank (700 m) does not drive towards it, on a supply mission or not: it takes a
route that keeps clear of the tank, or pulls back 250 m and waits 30 s before trying again. A sighting is
remembered for 90 s. Numbers are my picks.

### Defending the whole objective (Dec 18)

`sim/objdefence.js`. A squad given **Whole objective** fills the buildings first, spread over every building and
floor. Every few seconds it looks at the objective: a man in a quiet building moves to one with more enemy round it
and few defenders; once attackers are inside the objective, up to two men go out to a wall, fence or sandbags that
flanks them (only if such a spot has a view of them and is off the line of the buildings); a man at a wall lobs a
grenade over at an enemy report 8 to 30 m away; and when a floor's men are under half their ammunition with no
packs left, a man carries up to four packs from a floor that has spare. Squads given a floor or a building stay put.

### Bridges

Click (tap) any bridge to see a card with its name, what it carries and goes over, its length, and what can cross it.
Over the River Lune (`sim/bridges.js`, Yusuf's rule, Dec 14): the **cycle bridges** (the Millennium Bridge and the
two at Halton), the **Lune Aqueduct** towpath and (since Dec 16, so trucks never plan a route over it and drop off
the end onto the line) the **Carlisle Bridge** railway take **infantry only**; every other Lune bridge (Greyhound, Skerton, the M6 and Bay Gateway, Station Road and Low Road at Halton) takes **anything**, and vehicles can
drive over them. Other bridges: road bridges take vehicles, foot and cycle bridges and railways only infantry.

### Attacker armoured personnel carrier

Under **Armour**, attackers can buy an **Armoured personnel carrier** for £5M. It has a driver,
a gunner, nine passenger seats and an M2 heavy machine gun. Use **Pick up troops** and
**Drop off soldiers**, or select infantry and choose **Board vehicle**. The passenger compartment
has no cargo bays. Rifle fire cannot damage the hull. Anti-tank weapons and mines can destroy it.

Select **Suppress area** (F) and tap a point or drag to adjust the radius. The gunner fires bursts
throughout the designated area even without a visible target. Friendly soldiers entering the area
cause the gunner to hold fire. **Clear** ends the order. Computer attackers can use an APC
to cover the objective or a reported contact.

### Online teams

Choose the map, tap **Host a team game** and select the number of players on each side,
including yourself. Select **Computer** for one side to play co-op. For three people try two
defenders and one attacker, or three attackers against the computer. For four try 2v2 or 3v1.
Each side supports up to four players.

Choose your side and share the four-letter room code. Everyone else enters the code under
**Join a game** and chooses a side if both have space. Preparation starts once everyone has
loaded the map. Teammates share their budget and units. A later order to a unit replaces the
previous order. All players can pause, resume and change speed.

The host browser runs the simulation and must stay open. The server assigns each command its
sender's side and routes updates by team. The host encodes a separate view for each team with
its own unit visibility, plans and log. Guests receive changes ten times per second. When a
guest drops, the game pauses and they can return using the same code. Resume when ready.
If the host loses the connection, the room waits ten minutes for automatic reconnection.

Run `npm run test:rooms` to exercise room capacity, team routing and reconnections on a local port.

Online hosting: `server.mjs` uses `PORT`; there is no password. `render.yaml` describes the free Render
web service. `/healthz` answers ok.

## Faster load (Dec 12)
- Only part of the map is generated: nothing north of 7.5 km on the grid (the northernmost Lune bridge) and nothing in the leftmost 0.5 km (`CROP` in `public/src/sim/osm.js`; set it to `null` for the whole rectangle). Grid numbers still count from the full map's south-west corner, so places keep their grid references.
- No garden (wooden) fences; hedgerows and railway lineside fences stay. Gardens are plain green plots.
- Trees are plain round canopies (no tree sprites); woods are filled with a tree about every 7 m (was 4.5 m).
- Every house roof is one brown; other buildings use a few flat colours (metal grey, flat-roof grey, church slate, glass, campus grey).
- The server sends the map JSON (and other text files) gzipped.
- The terrain grid (movement / line of sight) is built row by row: about 100x faster for big polygons (the Lune, woods), same result cell for cell.
- After updating: `npm run rebuild-map` (map format 7). `npm run bench -- --old <unzipped older copy>` times the old and new map builds on the same saved data.
