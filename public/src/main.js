import { layoutPicker, setupPhone, focusPhone } from './phone.js';
import { teamLog } from './net/sync.js';
import { defenceZone } from './sim/stores.js';
import { OBJECTIVE_LIMIT, defenderCount } from './sim/capacity.js';
import { firstObjectiveSetup } from './sim/setup.js';
import { planner, options } from './planner.js';
import { inUse, passengerTruck, pickupGroups, canDropSoldiers, goToPlaces } from './sim/operations.js';
import { inNoEntry, inPrep, prepLeft } from './sim/invasion.js';
import { sharedWalls, opening, structureLimits, CRAM, SHELL_PRICE } from './sim/field.js';
import { makeLoad, canLiftGun, seatsTaken, freeCrates, groupOwner, crewPrice, crewOf, crewWork, fundsLeft, freeDrop, supplyName } from './sim/game.js';
import { HELI, aloft, crateSlots } from './sim/air.js';
import { gridRef } from './grid.js';
import { LANCASTER_BBOX, fetchOverpass, osmToGameMap, summariseMap } from './sim/osm.js';
import { syncTraps, syncBarriers, buildTerrain, lineOfSight, findPath } from './sim/terrain.js';
import { buildingAt, visibleEnemies, planFormation, formationSlots, squadCentre, groupOf, FORMATIONS, SPACING, MIN_SPACING, MAX_SPACING, WEAPONS, MOVE_MODES, FRONT_ARC, VIEW_RANGE, eyeHeight, TANK, lookDir, viewRange, driveDestination, nearestVehicleSpot, SMOKE, GL, glReach, smokeDensity, smokeOn, smokeCloud, GUN, gunSpot, throwClear, spotterFor, missionArea, SUPPLY, TRUCK, isVehicle, ART, artOf, gunOfGroup, AT, rearSeats, ridersOf, ENG, isEngLoad, loadText, cleanLine, lineOk, lineLength, engCrate, isEngineerGroup } from './sim/game.js';
import { LocalServer } from './net/local.js';
import { setupOrders } from './orders-ui.js';
import { setupDrone } from './drone-ui.js';
import { Link, HostServer, RemoteServer, complete, ROLE } from './net/online.js';
import { makeRenderer, loadAssets } from './render.js';
import { makeTracks } from './sim/tracks.js';
import { setupMuster } from './muster-ui.js';
import { loadDemInBrowser } from './sim/dem.js';
import { cropSmall } from './sim/smallmap.js';
import { SCENARIOS, AMBUSH } from './sim/scenarios.js';
import { setupScenarioBar, replayAsked } from './scenario-ui.js';

let TEAM = 'blue';   // the side this page plays: blue defends, red attacks (two-player games)
const $ = id => document.getElementById(id);
const TOUCH = matchMedia('(pointer: coarse)').matches, KEYS = k => TOUCH ? '' : k;   // keyboard hints only where there is a keyboard
// Everything that stays on screen lives in one banner across the top; panels that drop down from it start below it.
new ResizeObserver(() => document.documentElement.style.setProperty('--bar', $('topbar').offsetHeight + 'px')).observe($('topbar'));
const CACHE_KEY = 'lancaster-map-v5';
const MAP_FORMAT = 7;   // bump when osmToGameMap's output changes

async function loadMap() {
  const status = m => ($('loading').textContent = m);
  // 1) snapshot made by `npm run fetch-map`, 2) browser cache, 3) live Overpass queries (several, ~1-3 minutes).
  // Dec 17: a failed or cut-off load of the saved map (the server restarting after an update, a wifi
  // blip) used to fall through to downloading the whole map from OpenStreetMap. Now it tries again, and
  // only downloads when the server really has no saved map (404).
  let missing = false;
  for (let tries = 0; tries < 6; tries++) {
    try {
      status(tries ? `The map didn't load (the server may be restarting after an update). Trying again (${tries + 1} of 6)…` : 'Loading Lancaster map…');
      const r = await fetch('data/lancaster.json', { cache: 'no-cache' });
      if (r.status === 404) { missing = true; break; }
      if (r.ok) { const m = await r.json(); if (m.format === MAP_FORMAT) return m; missing = true; break; }   // an older saved map: rebuilt below
    } catch {}
    await new Promise(res => setTimeout(res, 2000 + tries * 3000));
  }
  if (!missing) { status('The map could not be loaded from the server. Check the connection and reload the page.'); await new Promise(() => {}); }
  // An older saved map: rebuild it from the saved raw OpenStreetMap download (no new download needed).
  try { const r = await fetch('data/lancaster-raw.json'); if (r.ok) { status('Updating the saved map to the new version…'); const raw = await r.json(); await new Promise(res => setTimeout(res, 30)); return osmToGameMap(raw, LANCASTER_BBOX); } } catch {}
  try { const c = localStorage.getItem(CACHE_KEY); if (c) return JSON.parse(c); } catch {}
  const raw = await fetchOverpass(LANCASTER_BBOX, { onProgress: status });
  status('Building the map…');
  const map = osmToGameMap(raw, LANCASTER_BBOX);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(map)); } catch { /* too big for browser storage: use npm run fetch-map */ }
  return map;
}

// Online teams share a force. Start once every guest has loaded the map.
// The computer's difficulty (npc.js LEVELS), chosen on the first screen and remembered.
const aiLevel = () => { try { const l = localStorage.getItem('lancaster-ai-level'); if (['easy', 'normal', 'hard'].includes(l)) return l; } catch {} return 'normal'; };
// Map size (Dec 18): the full map or the small map (smallmap.js), chosen on the first screen and remembered.
const mapSize = () => { try { return localStorage.getItem('lancaster-map-size') === 'small' ? 'small' : 'full'; } catch {} return 'full'; };
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function lobby() {
  return new Promise(resolve => {
    const el = document.createElement('div'); el.id = 'lobby'; document.body.appendChild(el);
    const show = html => { el.innerHTML = `<div class="box">${html}</div>`; };
    const done = mode => { el.remove(); resolve(mode); };
    const home = err => {
      show(`<header><h2>Lancaster Firefight</h2></header><div class="body">${err ? `<p class="err">${esc(err)}</p>` : ''}
        <div class="row lvl" role="group" aria-label="Screen layout">Layout
          <button data-layout="standard">Standard</button><button data-layout="phone">Phone</button>
        </div>
        <div class="row lvl">Map: ${[['full', 'Full map'], ['small', 'Small map']].map(([v, l]) => `<button data-size="${v}" class="${mapSize() === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <p class="mapNote" id="mapNote"></p>
        <label class="cpuOption"><input type="checkbox" id="computerHE" checked> Allow attacking computer HE missions</label>
        <button class="go" id="lbSolo">Defend against the computer</button>
        <button class="go" id="lbAttack">Attack the computer</button>
        <button id="lbScenarios">Scenarios: small battles</button>
        <button id="lbPractice">Practise attacking (no opponent)</button>
        <button id="lbTraining">Training: M4 and AK-47</button>
        <button id="lbArcade">Arcade: desert launcher</button>
        <div class="row lvl">Computer: ${['easy', 'normal', 'hard'].map(l => `<button data-level="${l}" class="${aiLevel() === l ? 'on' : ''}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
        <h3>Online teams · up to 4 per side</h3>
        <button id="lbHost">Host a team game</button>
        <div class="row"><input id="lbCode" maxlength="4" placeholder="Code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button id="lbJoin">Join a game</button></div></div>`);
      layoutPicker(el);
      const small = () => mapSize() === 'small';
      $('lbSolo').onclick = () => done({ kind: 'solo', team: 'blue', aiArtillery:$('computerHE').checked, small: small() });
      $('lbAttack').onclick = () => done({kind:'solo',team:'red',defendAI:true, small: small()});
      $('lbPractice').onclick = () => done({ kind:'solo', team:'red', small: small() });
      $('lbScenarios').onclick = scenarios;
      $('lbArcade').onclick = async () => {
        const b = $('lbArcade'); b.disabled = true;
        try { const { openLauncher } = await import('./training/launcher.js'); el.hidden = true; window.arcade = openLauncher(() => { el.hidden = false; b.disabled = false; b.focus(); }); }
        catch (e) { console.error(e); el.hidden = false; home('The arcade game could not be loaded. Check the connection and try again.'); }
      };
      $('lbTraining').onclick = async () => {
        const b = $('lbTraining'); b.disabled = true;
        try { const { openTraining } = await import('./training/training.js'); el.hidden = true; const t = openTraining(() => { el.hidden = false; b.disabled = false; b.focus(); }); window.training = t; }
        catch (e) { console.error(e); el.hidden = false; home('Training could not be loaded. Check the connection and try again.'); }
      };
      const note = () => { $('mapNote').textContent = mapSize() === 'small' ? 'Small map: attackers start in Skerton, defenders at Jamea Al Kauthar. 4 objectives: the Castle or the High School, then a mosque, then the Infirmary, then the defenders\' base.' : 'Full map: 5 objectives from Standfast to the south of Lancaster.'; };
      note();
      el.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { try { localStorage.setItem('lancaster-map-size', b.dataset.size); } catch {} el.querySelectorAll('[data-size]').forEach(x => x.classList.toggle('on', x === b)); note(); });
      levelButtons();
      $('lbHost').onclick = pickSide;
      $('lbJoin').onclick = join; $('lbCode').onkeydown = e => { if (e.key === 'Enter') join(); };
    };
    const scenarios = () => {
      show(`<header><h2>Scenarios</h2></header><div class="body">
        <p>Small battles on small maps, one player against the computer.</p>
        ${Object.entries(SCENARIOS).map(([id, c]) => `<button class="go" data-scenario="${id}">${esc(c.name)}</button><p class="mapNote">${esc(c.about)}</p>`).join('')}
        <div class="row lvl">Computer: ${['easy', 'normal', 'hard'].map(l => `<button data-level="${l}" class="${aiLevel() === l ? 'on' : ''}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
        <button id="lbBack">Back</button></div>`);
      el.querySelectorAll('[data-scenario]').forEach(b => b.onclick = () => done({ kind: 'solo', team: 'blue', scenario: b.dataset.scenario }));
      levelButtons(); $('lbBack').onclick = () => home();
    };
    const levelButtons = () => el.querySelectorAll('[data-level]').forEach(b => b.onclick = () => { try { localStorage.setItem('lancaster-ai-level', b.dataset.level); } catch {} el.querySelectorAll('[data-level]').forEach(x => x.classList.toggle('on', x === b)); });
    const pickSide = () => {
      const aiArtillery=$('computerHE').checked;
      const seats=(id,label)=>`<label>${label}<select id="${id}">
        <option value="0">Computer</option>${[1,2,3,4].map(n=>`<option value="${n}" ${n===1?'selected':''}>${n} player${n===1?'':'s'}</option>`).join('')}</select></label>`;
      show(`<header><h2>Host a team game</h2></header><div class="body">
        <p>Include yourself in the player count. Teammates share units, orders and funds.</p>
        <div class="seats">${seats('lbBlue','Defenders')}${seats('lbRed','Attackers')}</div>
        <p id="lbTotal"></p><button class="go" data-team="blue">Host as defender</button>
        <button class="go red" data-team="red">Host as attacker</button><button id="lbBack">Back</button></div>`);
      const slots=()=>({ blue:+$('lbBlue').value, red:+$('lbRed').value });
      function refresh() {
        const s=slots(), total=s.blue+s.red;
        $('lbTotal').textContent=total<2 ? 'Select at least two human players.' :
          total+' players · '+(!s.blue || !s.red ? 'Co-op against the computer' : s.blue+' defending vs '+s.red+' attacking');
        for (const b of el.querySelectorAll('[data-team]')) b.disabled=total<2 || !s[b.dataset.team];
      }
      $('lbBlue').onchange=$('lbRed').onchange=refresh;
      refresh();
      el.querySelectorAll('[data-team]').forEach(b => b.onclick = () => host(b.dataset.team,slots(),aiArtillery));
      $('lbBack').onclick = () => home();
    };
    const host = async (team,slots,aiArtillery) => {
      show('<div class="body"><p>Connecting…</p></div>');
      const link = new Link(), small=mapSize()==='small';
      try { await link.open({ t:'host', team, slots, small }); } catch (e) { home(e.message); return; }
      show(`<header><h2>You ${team === 'blue' ? 'defend' : 'attack'}</h2></header><div class="body">
        <p>Share this code. Everyone joins from their own device.</p><div class="code">${esc(link.code)}</div>
        <p id="lbReady"></p><p>Preparation begins when everyone has loaded the map.</p><button id="lbCancel">Cancel</button></div>`);
      $('lbCancel').onclick = () => { link.send({t:'cancel'}); link.close(); home(); };
      link.on('roster', r => {
        if (!el.isConnected) return;
        const count=k=>slots[k] ? (r[k]+Number(k===team))+'/'+slots[k] : 'Computer';
        $('lbReady').textContent='Defenders '+count('blue')+' · Attackers '+count('red');
        if (complete(r)) done({kind:'host',team,link,small,ai:!slots.red,defendAI:!slots.blue,aiArtillery});
      });
      link.emit('roster',link.roster || {blue:0,red:0,slots});
    };
    const join = async () => {
      const code = $('lbCode').value.trim().toUpperCase(); if (code.length !== 4) { $('lbCode').focus(); return; }
      show(`<div class="body"><p>Joining game ${esc(code)}…</p></div>`);
      const link = new Link();
      let cancelled=false;
      link.on('choose', r => {
        show(`<header><h2>Join ${esc(code)}</h2></header><div class="body">
          <p>Choose a team. You share its units and funds.</p>
          <button class="go" data-team="blue">Defend · ${r.blue} open</button>
          <button class="go red" data-team="red">Attack · ${r.red} open</button>
          <button id="lbBack">Back</button></div>`);
        el.querySelectorAll('[data-team]').forEach(b=>b.onclick=()=>{
          link.send({t:'join',code,team:b.dataset.team});
          show('<div class="body">Joining team…</div>');
        });
        $('lbBack').onclick=()=>{ cancelled=true; link.close(); home(); };
      });
      try {
        const m = await link.open({ t:'join', code });
        link.on('closed',()=>{ link.close(); location.reload(); });
        done({kind:'guest',team:m.team,small:m.small,link});
      } catch (e) { if (!cancelled) home(e.message); }
    };
    home();
    const again = replayAsked(); if (SCENARIOS[again]) done({ kind: 'solo', team: 'blue', scenario: again });   // Play again
  });
}

async function start() {
  const mapP = loadMap(); mapP.catch(() => {});   // the map loads while the players choose
  $('loading').hidden = true;
  const mode = await lobby(); TEAM = mode.team;
  $('loading').hidden = false;
  let map;
  if (mode.scenario) { map = SCENARIOS[mode.scenario].map(); document.body.classList.add('scenario'); $('attribution').hidden = true; }
  else try { map = await mapP; } catch (e) { $('loading').textContent = 'Could not load map: ' + e.message; return; }
  if (mode.small) cropSmall(map);   // Dec 18: the small map (both players cut the same map the same way)
  console.log('Map loaded', summariseMap(map), map.warnings || '');
  if (map.warnings && map.warnings.length) $('attribution').insertAdjacentHTML('beforeend', ' · <b>Note:</b> ' + map.warnings.join('; '));
  if ((!map.boundary || !map.boundary.length) && !(map.chains && map.chains.a683)) $('attribution').insertAdjacentHTML('beforeend', ' · <b>Note:</b> the River Lune / M6 were not found, so the map is the plain rectangle');
  $('loading').textContent = 'Loading elevation data…';
  map.dem = mode.scenario ? null : await loadDemInBrowser(map);   // (scenario maps are flat)
  if (!map.dem && !mode.scenario) {
    const retry=document.createElement('button');
    retry.textContent='Reload';
    retry.onclick=()=>location.reload();
    $('loading').textContent='Could not load the elevation map. Check your connection and try again. ';
    $('loading').append(retry);
    return;
  }
  if (map.dem) console.log(`Elevation ${map.dem.min.toFixed(0)}-${map.dem.max.toFixed(0)} m`);
  const terrain = buildTerrain(map);
  const ctx = { map, terrain };
  const tracks = makeTracks(ctx);   // vehicle track marks on grass (drawn only, not part of the shared game state)
  $('loading').hidden = true;
  const wait = m => { $('loading').hidden = false; $('loading').textContent = m; };
  let server;
  if (mode.kind === 'guest') {
    const L = mode.link;
    const waiting = r => wait(`Game ${L.code} · You ${TEAM==='blue'?'defend':'attack'} · ${r.blue+r.red+1}/${r.slots.blue+r.slots.red} ready · Waiting for the team…`);
    L.on('roster',r=>{ if (!server) waiting(r); });
    L.on('hostdown',()=>{ if (!server) wait('Waiting for the host to reconnect…'); });

    const full = new Promise(resolve => L.on('full', resolve));
    L.send({t:'ready'});
    wait('Waiting for the rest of the players…');
    server = new RemoteServer(L, await full);
  } else {
    wait('Deploying…'); await new Promise(r => setTimeout(r, 20));
    const ai=mode.kind==='solo' ? TEAM==='blue' : mode.ai;
    const opts = mode.scenario ? { seed: Date.now() | 0, scenarioId: mode.scenario, aiLevel: aiLevel() } : { seed:Date.now() | 0, muster:true, aiLevel:aiLevel(), aiArtillery:mode.aiArtillery, defendAI:mode.defendAI, small:!!mode.small, redArmy:ai ? null : {}, ai };
    server = mode.kind === 'host' ? new HostServer(ctx, opts, mode.link) : new LocalServer(ctx, opts);
  }
  if (mode.link) {
    const net = $('net'), base = `Online · you ${TEAM === 'blue' ? 'defend' : 'attack'} · game ${esc(mode.link.code || '')}`, say = (m, bad) => { net.innerHTML = base + (m ? ` · <b class="${bad ? 'bad' : ''}">${esc(m)}</b>` : ''); };
    net.hidden = false; say('');
    const L = mode.link;
    L.on('down', m => say(m && m.msg ? m.msg : 'connection lost, reconnecting…', true)); L.on('up', () => say(''));
    const presence=r=>say((r.blue+r.red+1)+'/'+(r.slots.blue+r.slots.red)+' players'+(complete(r)?'':' · waiting for reconnection'),!complete(r));
    L.on('roster',presence);
    if (L.roster) presence(L.roster);
    L.on('hostdown', () => say('host connection lost, waiting…', true));

  }
  if (!mode.link) window.game = { server, map, terrain, tracks }; // handy for debugging in the console
  $('loading').hidden = true;

  const canvas = $('map');
  const assets = await loadAssets();
  const R = makeRenderer(canvas, map, assets);
  const drone=setupDrone(server,terrain,TEAM,R,mode.kind==='guest');
  R.resize(); addEventListener('resize', R.resize); if (!mode.link) window.game.renderer = R;
  const blue = server.state.units.filter(u => u.team === TEAM), myBase = server.state.sides && server.state.sides[TEAM] && server.state.sides[TEAM].base;
  if (mode.scenario) { const v = SCENARIOS[mode.scenario].view; if (!focusPhone(R.cam, null, v.x, v.y - 35, v.w, v.h + 70)) Object.assign(R.cam, { x: v.x, y: v.y, zoom: Math.max(1.5, Math.min(innerWidth / v.w, (innerHeight - 60) / v.h)) }); }
  else if (blue.length) { R.cam.x = blue.reduce((s, u) => s + u.x, 0) / blue.length + 60; R.cam.y = blue.reduce((s, u) => s + u.y, 0) / blue.length + 20; R.cam.zoom = 2.2; }
  else if (myBase && !focusPhone(R.cam, null, myBase.x, myBase.y, 520, 520, .55)) { const foe = Object.entries(server.state.sides || {}).find(([t]) => t !== TEAM), fb = foe && foe[1].base, d = fb ? Math.hypot(fb.x - myBase.x, fb.y - myBase.y) || 1 : 1;
    R.cam.x = myBase.x + (fb ? (fb.x - myBase.x) / d * 400 : 0); R.cam.y = myBase.y + (fb ? (fb.y - myBase.y) / d * 400 : -400); R.cam.zoom = 0.45; }   // the defender starts at the army base: show it and the roads towards the enemy

  const selected = new Set(); const seenDead = new Set();
  let contours = !!map.dem;   // contour lines + light hill shading on by default
  const setContours = on => { if (map.dem) contours = on; };   // C key (the buttons went when the top bar became one banner)
  let grid = true;   // map grid: 1 km squares numbered along the screen edges, finer lines when zoomed in
  const setGrid = on => { grid = on; };   // G key
  // --- Sound: Firefight weapon sounds, decoded once, played with distance falloff ---
  let audio = null, muted = false; const buffers = {}; const played = new Set(); let playing = 0;
  const voices = new Set();
  const stopVoices = () => { for (const src of voices) src.stop(); voices.clear(); };
  const crewSounds = ['grid', 'fire', 'load', ...'0123456789'];
  function playCrew(e) {
    if (e.team !== TEAM || R.cam.zoom < 2) return;
    const d = Math.hypot(e.ax - R.cam.x, e.ay - R.cam.y);
    // The order is heard while looking at the target too.
    if (e.cue !== 'grid' && d > 180) return;
    const words = e.cue === 'grid' ? ['grid', ...gridRef(map, e.bx, e.by)] : [e.cue];
    if (words.some(w => w !== ' ' && !buffers[w])) return;
    if (e.cue === 'grid') stopVoices();
    let at = audio.currentTime;
    for (const w of words) {
      if (w === ' ') { at += 0.14; continue; }
      const src = audio.createBufferSource(), gain = audio.createGain();
      src.buffer = buffers[w];
      gain.gain.value = e.cue === 'grid' ? 0.82 : 0.95 / (1 + d / 100);
      src.connect(gain).connect(audio.destination);
      voices.add(src); src.onended = () => voices.delete(src);
      src.start(at); at += src.buffer.duration;
    }
  }
  const startAudio = async () => {
    if (audio || !assets.soundFiles) return;
    try { audio = new (window.AudioContext || window.webkitAudioContext)();
      const sounds = { ...assets.soundFiles };
      for (const w of crewSounds) sounds[w] = `assets/sounds/crew/${w}.${w === 'load' ? 'wav' : 'mp3'}`;
      await Promise.all(Object.entries(sounds).map(async ([k, url]) => {
        try { buffers[k] = await audio.decodeAudioData(await (await fetch(url)).arrayBuffer()); }
        catch { console.warn('Could not decode', url); }
      }));
    } catch { audio = null; }
  };
  const unlock = () => { startAudio(); if (audio && audio.state === 'suspended') audio.resume(); };
  addEventListener('pointerdown', unlock); addEventListener('touchend', unlock); addEventListener('keydown', unlock);
  function playEffects(st) {
    if (st.paused || muted || R.cam.zoom < 2) stopVoices();
    for (const e of st.effects) {
      if (e.kind === 'crew' && st.paused) continue;
      if (!e.id || played.has(e.id) || (e.show && e.ttl > e.show)) continue; played.add(e.id); if (played.size > 500) played.delete(played.values().next().value);
      if (e.kind === 'crew') {
        if (audio && !muted && !st.paused && audio.state === 'running') playCrew(e);
        continue;
      }
      if (!audio || muted || audio.state !== 'running' || st.paused || playing > 6) continue;
      const b = buffers[e.snd]; if (!b) continue;
      const d = Math.hypot(e.ax - R.cam.x, e.ay - R.cam.y), vol = 1 / (1 + d / 70) * (d < 600 ? 1 : 0);
      if (vol < 0.04) continue;
      const src = audio.createBufferSource(), g = audio.createGain(); src.buffer = b; src.playbackRate.value = 0.94 + Math.random() * 0.12; g.gain.value = vol * 0.6;
      src.connect(g).connect(audio.destination); playing++; src.onended = () => playing--; src.start();
      if (!e.hit && buffers.flyby && Math.random() < 0.25) { const f = audio.createBufferSource(), fg = audio.createGain(); f.buffer = buffers.flyby; fg.gain.value = vol * 0.3; f.connect(fg).connect(audio.destination); f.start(audio.currentTime + 0.05); }
    }
  }
  const soundLabel = () => { $('soundBtn').textContent = (muted ? 'Sound: off' : 'Sound: on') + KEYS(' (M)'); };
  const toggleMute = () => { muted = !muted; soundLabel(); }; soundLabel();
  let visible = new Set(), visT = 0, hoverBuilding = null, house = null, drag = null, box = null;
  const tapHouse = (wx, wy) => { const b = buildingAt(terrain, wx, wy); house = b != null && b !== house ? b : null; };   // tap a house: show its windows (tap again / elsewhere: hide)
  const keys = new Set();
  const send = cmd => server.send({ team: TEAM, ...cmd });
  const plans = planner({server,team:TEAM,map,terrain,R,send,canvas});
  document.body.classList.toggle('attacking',TEAM==='red');
  const M = setupMuster({ server, team: TEAM, map, terrain, R, send, cancelFocus:()=>endFocus() });
  const mine = () => server.state.units.filter(u => u.team === TEAM && u.alive);
  // Groups: a section ("1") or one of its fire teams, Alpha ("1A") and Bravo ("1B"). Clicking a soldier selects his
  // section; clicking him again selects just his fire team; again goes back to the section.
  const selGroups = new Set();
  const st_ = () => server.state;
  const squadOf = u => st_().squads.find(q => q.id === u.squad);
  const alive = id => st_().units.find(u => u.id === id)?.alive;
  const selKeys = () => [...selGroups].filter(k => groupOf(st_(), k));
  const orders=setupOrders({server,team:TEAM,map,canvas,R,send,M,plans,selKeys,endFocus:()=>endFocus()});
  $('mFold').addEventListener('click',orders.close);
  const syncSel = () => {
    for (const k of selGroups) if (groupOwner(st_(),k) !== TEAM) selGroups.delete(k);
    for (const k of [...failed.keys()]) if (!selGroups.has(k)) failed.delete(k); selected.clear(); for (const k of selKeys()) for (const id of groupOf(st_(), k).unitIds) selected.add(id); };
  const mySquads = () => st_().squads.filter(q => q.team === TEAM && q.unitIds.some(alive));
  const selectKey = (key, add) => {   // a section and its own teams are never selected together
    if (!add) selGroups.clear();
    const sid = parseInt(key, 10); for (const k of [...selGroups]) if (parseInt(k, 10) === sid) selGroups.delete(k);
    selGroups.add(key);
    if (st_().units.some(u=>u.squad===sid && u.heli)) M.fold();
  };
  const clickSoldier = (u, add) => {
    const sid = String(u.squad), team = u.fireteam && (squadOf(u).teams || []).length ? sid + u.fireteam : null;
    if (add && (selGroups.has(sid) || selGroups.has(team))) { selGroups.delete(sid); selGroups.delete(team); return; }
    if (selGroups.has(sid) && team && selGroups.size === 1) selectKey(team);
    else if (team && selGroups.has(team) && selGroups.size === 1) selectKey(sid);
    else selectKey(sid, add);
  };
  const cycleTeam = () => {   // Tab: section -> Alpha -> Bravo -> section
    const k = selKeys()[0]; if (!k) return; const sid = String(parseInt(k, 10)); const sq = st_().squads.find(q => q.id === +sid);
    if (!sq.teams || !sq.teams.length) return;
    selectKey(k === sid ? sid + 'A' : k.endsWith('A') ? sid + 'B' : sid);
  };
  // Placement markers (Firefight's goto marker): each selected group's last position stays on the map as a band.
  // Drag its middle to move it, its arrow to turn it, either end to stretch or shorten it (and swing it round).
  let preview = null, placeSpacing = null, place = null;   // place = {x, y, facing} while right-dragging / touch-and-hold
  const LATERAL = f => f === 'line' || f === 'arrow';
  const markerOf = (key, over = {}) => {
    const g = groupOf(st_(), key); if (!g) return null; const n = g.unitIds.filter(alive).length; if (!n) return null;
    const fb = failed.get(key) || {}; let x = over.x ?? fb.x ?? g.x, y = over.y ?? fb.y ?? g.y, face0 = g.facing;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {   // no order yet (just bought, just out of a truck): the marker sits where they stand
      const mem = g.unitIds.map(id => st_().units.find(u => u.id === id)).filter(u => u && u.alive); if (!mem.length || mem.some(u => u.ride || u.mounted)) return null;
      x = mem.reduce((a, u) => a + u.x, 0) / mem.length; y = mem.reduce((a, u) => a + u.y, 0) / mem.length; face0 = face0 ?? mem[0].facing; }
    const facing = over.facing ?? fb.facing ?? face0 ?? 0, S = over.spacing ?? g.spacing ?? SPACING, f = g.formation;
    if (isVehicle(g)) { const hv = g.kind === 'truck' && st_().units.find(u => u.id === g.unitIds[0])?.heli, t = (hv ? null : driveDestination(terrain, x, y)) || [x, y], vlen = g.kind === 'gun' ? GUN.len : hv ? HELI.len : g.kind === 'truck' ? TRUCK.len : TANK.len, L = vlen / 2 + Math.max(4, 34 / R.cam.zoom);   // a vehicle: where it will stop, and an arrow
      return { key, x, y, facing, spacing: S, formation: f, n, k: 1, tank: true, vlen, vwid: g.kind === 'gun' ? GUN.wid : hv ? HELI.rotor * 2 : g.kind === 'truck' ? TRUCK.wid : TANK.wid, bad: !over.x && failed.has(key), slots: [[x, y]], targets: [t], buildings: [], band: [], ends: [], arrow: [x + Math.cos(facing) * L, y + Math.sin(facing) * L] }; }
    const pl = planFormation(terrain, f, n, x, y, facing, S);
    const fx = Math.cos(facing), fy = Math.sin(facing), ax = LATERAL(f) ? [-fy, fx] : [fx, fy];
    const unit = formationSlots(f, n, 0, 0, 0, 1).map(([a, b]) => LATERAL(f) ? b : a);        // offsets along the axis at spacing 1
    const k = Math.max(...unit.map(Math.abs)) + 0.5, half = k * S + 1;
    const fwd = Math.max(0, ...pl.slots.map(([sx, sy]) => (sx - x) * fx + (sy - y) * fy));
    const along = p => (p[0] - x) * ax[0] + (p[1] - y) * ax[1];
    return { key, x, y, facing, spacing: S, formation: f, n, k, slots: pl.slots, targets: pl.targets, buildings: pl.buildings,
      band: pl.slots.slice().sort((p, q) => along(p) - along(q)), ends: [[x + ax[0] * half, y + ax[1] * half], [x - ax[0] * half, y - ax[1] * half]],
      arrow: [x + fx * (fwd + Math.max(4, 34 / R.cam.zoom)), y + fy * (fwd + Math.max(4, 34 / R.cam.zoom))] };
  };
  let edit = null;   // {key, kind: 'move' | 'turn' | 'end' | 'via', end, idx, dx, dy, over: {x, y, facing, spacing, via}, route, moved}
  // A moving group's route is drawn as a line of dots: vehicles, and since Jan 2 (Yusuf) soldiers too. Drag any dot to bend the route through that point (it becomes a
  // bigger route point: drag it again to move it, tap it to remove it). An impossible route or position turns the
  // dots and the marker red, and the tank keeps its old orders until it is fixed.
  const failed = new Map();   // tank group key -> red marker left by an impossible route: {x, y, facing, spacing, via, route}
  const leaderOf = g => { const mem = g.unitIds.map(id => st_().units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken); return mem.find(u => u.order && u.order.lead) || mem[0]; };
  const routeLegs = (g, x, y, via) => {
    const L = leaderOf(g); if (!L) return null; const foot = !isVehicle(g), pts = [...via, [x, y]], legs = [];
    let ax = L.x, ay = L.y, layer = L.layer || 0, ok = true;
    for (const [bx, by] of pts) {
      const leg = ok ? findPath(terrain, ax, ay, bx, by, foot ? [buildingAt(terrain, ax, ay), buildingAt(terrain, bx, by)] : [], { startLayer: layer, vehicle: !foot }) : null;
      if (!leg) { ok = false; legs.push({ pts: [[ax, ay], [bx, by]], ok: false }); }
      else { legs.push({ pts: [[ax, ay], ...leg.map(p => [p[0], p[1]])], ok: true }); layer = leg.length ? leg[leg.length - 1][2] || 0 : layer; }
      ax = bx; ay = by; }
    return { legs, ok }; };
  let routeT = 0;
  const updateRoute = force => { if (!edit || !edit.routed) return; const now = performance.now(); if (!force && now - routeT < 90) return; routeT = now;
    const g = groupOf(st_(), edit.key); if (g) edit.route = routeLegs(g, ...goalOf(edit), edit.over.via); };
  // where the leader himself is going: soldiers' places may be shifted off a wall or into a house
  const goalOf = e => e.tank ? [e.over.x, e.over.y] : markerOf(e.key, e.over)?.targets[0] || [e.over.x, e.over.y];
  const tankRoutes = () => { const out = [];
    for (const k of selKeys()) { const g = groupOf(st_(), k); if (!g) continue;
      if (edit && edit.key === k && edit.route) { out.push({ key: k, legs: edit.route.legs, via: edit.over.via, bad: !edit.route.ok }); continue; }
      const f = failed.get(k); if (f) { out.push({ key: k, legs: f.route ? f.route.legs : [], via: f.via, bad: true }); continue; }
      const L = leaderOf(g); if (!L || !L.path.length || !L.order || L.order.group !== k) continue;
      const ahead = (g.via || []).filter(w => L.path.some(p => p[0] === w[0] && p[1] === w[1]));
      const legs = []; let cur = [[L.x, L.y]], wi = 0;
      for (const p of L.path) { cur.push([p[0], p[1]]); if (wi < ahead.length && p[0] === ahead[wi][0] && p[1] === ahead[wi][1]) { legs.push({ pts: cur, ok: true }); cur = [[p[0], p[1]]]; wi++; } }
      legs.push({ pts: cur, ok: true }); out.push({ key: k, legs, via: ahead, bad: false }); }
    return out; };
  // dots every ~22 screen pixels along each leg (each dot knows its leg)
  const DOT_PX = 22;
  const routeDots = rt => { const step = DOT_PX / R.cam.zoom, dots = [];
    rt.legs.forEach((leg, li) => { let carry = step * 0.5;
      for (let i = 1; i < leg.pts.length; i++) { const [ax, ay] = leg.pts[i - 1], [bx, by] = leg.pts[i], d = Math.hypot(bx - ax, by - ay);
        let t = carry; while (t < d) { dots.push([ax + (bx - ax) * t / d, ay + (by - ay) * t / d, li]); t += step; } carry = t - d; } });
    return dots; };
  const selectedMarkers = () => selKeys().map(k => markerOf(k)).filter(Boolean);
  const handleAt = (sx, sy, rad) => {
    const routes = tankRoutes(); let best = null, bd = Infinity;   // the nearest handle within reach wins
    const consider = (p, h, r = rad) => { const [px, py] = R.worldToScreen(p[0], p[1]), d = Math.hypot(px - sx, py - sy); if (d < r && d < bd) { bd = d; best = h; } };
    for (const rt of routes) rt.via.forEach((w, i) => consider(w, { m: markerOf(rt.key), kind: 'via', idx: i, via: rt.via }, rad * 1.2));
    for (const m of selectedMarkers()) {
      if (m.ends.length) { consider(m.ends[0], { m, kind: 'end', end: 0 }); consider(m.ends[1], { m, kind: 'end', end: 1 }); }
      consider(m.arrow, { m, kind: 'turn' }); consider([m.x, m.y], { m, kind: 'move' });
      if (!best && m.tank) {   // anywhere on the tank's outline at the marker picks it up
        const [tx, ty] = m.targets[0], [wx, wy] = R.screenToWorld(sx, sy), c = Math.cos(m.facing), s2 = Math.sin(m.facing), dx = wx - tx, dy = wy - ty, pad = rad / R.cam.zoom;
        if (Math.abs(dx * c + dy * s2) < m.vlen / 2 + pad && Math.abs(-dx * s2 + dy * c) < m.vwid / 2 + pad) best = { m, kind: 'move' };
      }
      if (!best && m.band.some(p => { const [px, py] = R.worldToScreen(p[0], p[1]); return Math.hypot(px - sx, py - sy) < rad; })) best = { m, kind: 'move' };
    }
    if (best) return best;
    for (const rt of routes) for (const [x, y, li] of routeDots(rt)) { const [px, py] = R.worldToScreen(x, y); if (Math.hypot(px - sx, py - sy) < rad) return { m: markerOf(rt.key), kind: 'line', leg: li, via: rt.via }; }
    return null;
  };
  const startEdit = (h, wx, wy) => { const m = h.m; if (!m) return; const f = failed.get(m.key);
    const via = (h.via || (f ? f.via : (tankRoutes().find(r => r.key === m.key) || {}).via) || []).map(p => p.slice());
    edit = { key: m.key, tank: !!m.tank, routed: !!m.tank || !!h.via || !!f || tankRoutes().some(r => r.key === m.key), kind: h.kind, end: h.end, idx: h.idx, dx: m.x - wx, dy: m.y - wy, over: { x: m.x, y: m.y, facing: m.facing, spacing: m.spacing, via }, moved: false, existing: h.kind === 'via' };
    if (h.kind === 'line') { edit.kind = 'via'; edit.idx = h.leg; via.splice(h.leg, 0, [wx, wy]); edit.moved = true; }
    updateRoute(true); };
  const moveEdit = (wx, wy) => {
    if (!edit) return; const m = markerOf(edit.key, edit.over); if (!m) return; const o = edit.over; edit.moved = true;
    if (edit.kind === 'via') o.via[edit.idx] = [wx, wy];
    else if (edit.kind === 'move') { o.x = wx + edit.dx; o.y = wy + edit.dy; }
    else if (edit.kind === 'turn') { if (Math.hypot(wx - o.x, wy - o.y) > 0.5) o.facing = Math.atan2(wy - o.y, wx - o.x); }
    else {   // an end: the distance sets the length (spacing), the direction swings the band round its middle
      const vx = wx - o.x, vy = wy - o.y, d = Math.hypot(vx, vy); if (d < 0.5) return;
      const sgn = edit.end === 0 ? 1 : -1, axx = vx / d * sgn, axy = vy / d * sgn;
      o.facing = LATERAL(m.formation) ? Math.atan2(-axx, axy) : Math.atan2(axy, axx);
      o.spacing = Math.max(MIN_SPACING, Math.min(MAX_SPACING, Math.round((d - 1) / m.k * 4) / 4));
    }
    updateRoute(false);
  };
  const finishEdit = () => { if (!edit) return; const e = edit, o = e.over; edit = null;
    if (!e.routed) { send({ type: 'squadMove', groups: [e.key], x: o.x, y: o.y, facing: o.facing, spacing: o.spacing }); return; }   // soldiers who are standing still: no route to bend yet
    if (e.kind === 'via' && e.existing && !e.moved) o.via.splice(e.idx, 1);   // a tap on a route point removes it
    else if (!e.moved && !failed.has(e.key)) return;                           // just a tap on the marker
    const g = groupOf(st_(), e.key); if (!g) return; const route = routeLegs(g, ...goalOf(e), o.via);
    if (!route || !route.ok) { failed.set(e.key, { ...o, route }); return; }   // impossible: red, the tank keeps its old orders
    failed.delete(e.key);
    send({ type: 'squadMove', groups: [e.key], x: o.x, y: o.y, facing: o.facing, spacing: o.spacing, via: o.via });
  };
  // Several groups placed at once stand side by side along the line.
  const layout = (x, y, facing) => {
    const ks = selKeys(); const rx = -Math.sin(facing), ry = Math.cos(facing);
    const parts = ks.map(k => { const g = groupOf(st_(), k); const n = g.unitIds.filter(alive).length; const S = placeSpacing ?? g.spacing ?? SPACING;
      const w = isVehicle(g) ? 10 : g.formation === 'line' || g.formation === 'arrow' ? (n - 1) * S : g.formation === 'double' ? S : 0; return { k, g, n, S, w }; }).filter(p => p.n);   // guns and vehicles side by side, 15 m apart
    const total = parts.reduce((a, p) => a + p.w, 0) + 5 * Math.max(0, parts.length - 1); let off = -total / 2;
    return parts.map(p => { const c = off + p.w / 2; off += p.w + 5; return { ...p, x: x + rx * c, y: y + ry * c }; });
  };
  const makePreview = (x, y, facing) => { place = { x, y, facing }; const ms = layout(x, y, facing).map(p => markerOf(p.k, { x: p.x, y: p.y, facing, spacing: p.S })).filter(Boolean); return ms.length ? ms : null; };
  const sendMove = (x, y, facing) => {
    for (const k of selKeys()) failed.delete(k);
    const f = facing ?? defaultFacing(x, y);
    for (const p of layout(x, y, f)) send({ type: 'squadMove', groups: [p.k], x: p.x, y: p.y, facing: facing == null && selKeys().length === 1 ? null : f, spacing: placeSpacing ?? undefined });
    placeSpacing = null; place = null;
  };
  const defaultFacing = (x, y) => { const cs = selKeys().map(k => squadCentre(st_(), groupOf(st_(), k))).filter(Boolean); if (!cs.length) return 0; const cx = cs.reduce((a, c) => a + c[0], 0) / cs.length, cy = cs.reduce((a, c) => a + c[1], 0) / cs.length; return Math.atan2(y - cy, x - cx); };
  const setFormation = f => { if (!selGroups.size) return; send({ type: 'formation', groups: selKeys(), formation: f }); updatePanel(); };
  // Keyboard spacing ([ and ]) and the wheel while placing; mostly you drag the marker's ends instead.
  const changeSpacing = dir => {
    const g = selKeys().map(k => groupOf(st_(), k))[0]; if (!g) return;
    const cur = (preview && place ? placeSpacing ?? g.spacing : g.spacing) ?? SPACING;
    const nxt = Math.max(MIN_SPACING, Math.min(MAX_SPACING, Math.round((cur * (dir > 0 ? 1.25 : 0.8)) * 2) / 2));
    if (preview && place) { placeSpacing = nxt; preview = makePreview(place.x, place.y, place.facing); }
    else send({ type: 'spacing', groups: selKeys(), spacing: nxt });
    updatePanel();
  };
  // --- Pins (zoomed out), view zones, focus areas, move modes ---
  // Groups the player sees on the map: each fire team (or the squad, if it has no teams).
  const myGroups = () => { const out = []; for (const sq of mySquads()) { if (sq.teams && sq.teams.length) for (const t of sq.teams) out.push([String(sq.id) + t.key, t, sq]); else out.push([String(sq.id), sq, sq]); } return out; };
  const PIN_ZOOM = 1.4;
  const pins = () => { if (R.cam.zoom >= PIN_ZOOM) return [];
    const out = myGroups().map(([key, g, sq]) => { const veh = (g.kind === 'gun' || g.kind === 'truck') && st_().units.find(u => u.id === g.unitIds[0] && u.alive), c = veh?.lift ? null : veh ? [veh.x, veh.y] : squadCentre(st_(), g); if (!c) return null; const [sx, sy] = R.worldToScreen(c[0], c[1]);
      const kind = veh?.apc ? 'apc' : veh?.heli ? 'heli' : g.kind || (sq.type === 'medic' ? 'medic' : 'infantry'), gu = gunOfGroup(st_(), g);
      const title = veh?.apc ? 'Armoured carrier' : g.kind === 'tank' ? 'Tank' : g.kind === 'gun' ? (gu?.wpn === 'cram' ? 'Air defence' : 'Artillery') : g.kind === 'mortar' ? 'Mortar' : veh?.heli ? 'Helicopter' : g.kind === 'truck' ? 'Supply' : sq.type === 'medic' ? 'Medics' : sq.type === 'engineer' ? 'Engineers' : sq.type === 'hmg_team' ? 'Heavy machine gun' : sq.type === 'sniper_team' ? 'Sniper team' : 'Infantry';
      const label = g===sq ? sq.name : sq.name+' · '+g.name+' Team';
      return { key, x: c[0], y: c[1], sx, sy, ax: sx, ay: sy, kind, title, label, sel: selGroups.has(key) || selGroups.has(String(sq.id)) }; }).filter(Boolean);
    // Each pin's point sits right on its own troops, even when groups are crowded together (Yusuf, Dec 13): pins may
    // overlap. The selected group's pin is drawn last, so it is on top; lower pins are drawn over higher ones.
    out.sort((a, b) => (a.sel - b.sel) || (a.sy - b.sy));
    return out; };
  const PIN_W = 120, PIN_H = 74;   // a pin with its two labels, in screen pixels (the point is at the bottom)
  if (!mode.link) window.game.pins = () => pins();   // for debugging / tests
  if (!mode.link) window.game.house = () => house;
  const pinAt = (x, y) => { for (const p of pins().reverse()) if (Math.hypot(x - p.sx, y - (p.sy - 30)) < 20 || (Math.abs(x - p.sx) < 55 && y > p.sy - PIN_H && y < p.sy)) return p; return null; };
  // A soldier's view zone: his 120 degree arc, each ray cut short where buildings, hedges, woods or hills block it.
  const coneCache = new Map();
  const coneOf = u => {
    const sm = (st_().smoke || []).filter(c => smokeDensity(c, st_().time) > 0);
    const look = lookDir(u), key = `${u.x.toFixed(1)},${u.y.toFixed(1)},${look.toFixed(2)},${u.floor},${u.building},${u.layer},${eyeHeight(u)},${terrain.wallCount}` + (sm.length ? ',' + Math.floor(st_().time) : '');
    const c = coneCache.get(u.id); if (c && c.key === key) return c.poly;
    const R0 = Math.min(viewRange(u), WEAPONS[u.weapon].range), eye = eyeHeight(u), ign = u.building != null ? [u.building] : [], poly = [[u.x, u.y]];
    for (let k = 0; k <= 24; k++) { const a = look - FRONT_ARC + 2 * FRONT_ARC * k / 24, ex = u.x + Math.cos(a) * R0, ey = u.y + Math.sin(a) * R0;
      const los = lineOfSight(terrain, u.x, u.y, eye, ex, ey, 1.5, ign); let d = los.clear ? R0 : Math.max(2, (los.t || 0) * R0);
      if (sm.length && smokeOn(sm, st_().time, u.x, u.y, u.x + Math.cos(a) * d, u.y + Math.sin(a) * d) >= SMOKE.block) {   // cut where the smoke gets too thick to see through
        let lo = 0, hi = d; for (let it = 0; it < 7; it++) { const m = (lo + hi) / 2; if (smokeOn(sm, st_().time, u.x, u.y, u.x + Math.cos(a) * m, u.y + Math.sin(a) * m) >= SMOKE.block) hi = m; else lo = m; } d = Math.max(2, lo); }
      poly.push([u.x + Math.cos(a) * d, u.y + Math.sin(a) * d]); }
    coneCache.set(u.id, { key, poly }); return poly;
  };
  const cones = () => { const out = [];   // view zones: only for the selected group (and only once it has stopped moving)
    for (const [key, g, sq] of myGroups()) { const mem = g.unitIds.map(id => st_().units.find(u => u.id === id)).filter(u => u && u.alive);
      if (!mem.length || g.kind === 'gun' || g.kind === 'truck' || mem.some(u => u.path.length || u.stairsLeft > 0)) continue;
      const sel = selGroups.has(key) || selGroups.has(String(sq.id)); if (!sel) continue; for (const u of mem) out.push({ poly: coneOf(u), sel }); }
    return out; };
  // Scenarios (Yusuf, Jan 2): one plain sector for each squad instead of every man's view: to its kill zone or the area
  // it is suppressing, else the way it faces.
  const sectors = () => mySquads().map(sq => { const men = sq.unitIds.map(id => st_().units.find(u => u.id === id)).filter(u => u && u.alive && !u.kind); if (!men.length || men.some(u => u.path.length)) return null;
    const c = squadCentre(st_(), sq), f = men.find(u => u.focus)?.focus, sel = [...selGroups].some(k => parseInt(k, 10) === sq.id), d = f ? Math.hypot(f.x - c[0], f.y - c[1]) : 0;
    if (f?.hw && (Math.abs(f.x - c[0]) > f.hw || Math.abs(f.y - c[1]) > f.hh)) {   // to the two outermost corners of its kill zone
      const a = Math.atan2(f.y - c[1], f.x - c[0]), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = f.x + i * f.hw, y = f.y + j * f.hh, b = Math.atan2(y - c[1], x - c[0]) - a; return [x, y, Math.atan2(Math.sin(b), Math.cos(b))]; }).sort((m, n) => m[2] - n[2]);
      return { pts: [c, q[0], q[3]], sel }; }
    if (f && !f.hw && d > f.r + 2) return { x: c[0], y: c[1], r: Math.sqrt(d * d - f.r * f.r), a: Math.atan2(f.y - c[1], f.x - c[0]), half: Math.asin(f.r / d), red: f.mode === 'suppress', sel };
    return { x: c[0], y: c[1], r: 45, a: Math.atan2(men.reduce((n, u) => n + Math.sin(u.facing), 0), men.reduce((n, u) => n + Math.cos(u.facing), 0)), half: Math.PI / 6, sel }; }).filter(Boolean);
  // Kill zones: drag the middle to move one, a corner to size it. Not once the shooting has started.
  const zones = () => (mode.scenario && st_().scenario.zones || []).filter(z => st_().units.some(u => u.team === TEAM && u.alive && u.focus?.zone === z.id));
  const zoneOpen = () => !!st_().scenario?.zones && !st_().scenario.fire && !st_().winner;
  // The rectangle between a fixed corner and the pointer, kept within the allowed sizes.
  const zoneBox = (ax, ay, wx, wy) => { const Z = AMBUSH.zone, half = (a, b) => Math.max(Z.min, Math.min(Z.max, Math.abs(b - a) / 2)), hw = half(ax, wx), hh = half(ay, wy); return { x: ax + (wx < ax ? -hw : hw), y: ay + (wy < ay ? -hh : hh), hw, hh }; };
  const shiftRing = () => { const S = st_().scenario, q = S?.guide && !st_().winner && S.step < 7 && selGroups.size === 1 && selGroups.has('1' + S.base) && S.shift; return q ? { q, key: '1' + S.base } : null; };   // the lesson's shifted fire: drag its circle while the pinning team is selected
  const zoneAt = (sx, sy, rad) => { const ring = shiftRing(); if (ring) { const { q, key } = ring, [x, y] = R.worldToScreen(q.x, q.y), [wx, wy] = R.screenToWorld(sx, sy); return Math.hypot(sx - x, sy - y) < Math.max(rad, q.r * R.cam.zoom) ? { shift: key, dx: q.x - wx, dy: q.y - wy } : null; }
    if (!zoneOpen()) return null; const [wx, wy] = R.screenToWorld(sx, sy); let best = null, bd = rad;
    for (const z of zones()) for (const [i, j] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = z.x + i * z.hw, py = z.y + j * z.hh, [x, y] = R.worldToScreen(px, py), d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = { id: z.id, size: !!i, dx: px - wx, dy: py - wy, ax: z.x - i * z.hw, ay: z.y - j * z.hh }; } }
    return best; };
  const moveZone = (h, wx, wy) => send(h.shift ? { type: 'role', groups: [h.shift], role: 'shift', x: wx + h.dx, y: wy + h.dy } : { type: 'killZone', zone: h.id, ...(h.size ? zoneBox(h.ax, h.ay, wx + h.dx, wy + h.dy) : { x: wx + h.dx, y: wy + h.dy }) });
  // drawing a new one, from corner to corner (a press without a drag: the usual size, or joins the one pressed)
  const drawingZone = () => inScenario && focusPlace === 'watch';
  const zoneDrawn = f => f.wx != null && Math.hypot(f.wx - f.x, f.wy - f.y) * R.cam.zoom > 10 ? zoneBox(f.x, f.y, f.wx, f.wy) : null;
  const missions = () => myGroups().filter(([, g]) => g.kind === 'gun' || g.kind === 'mortar').map(([key, g]) => { const u = gunOfGroup(st_(), g); if (!u || !u.alive || !u.mission) return null;
    const m = u.mission, c = gunSpot(u), area = missionArea(u, m);
    return { x: m.x, y: m.y, r: m.r, ...area, spotter: m.spotter, mode: 'fire', n: m.left, key, c, sel: selGroups.has(key), danger: dangerClose(m.x, m.y, area.spread) }; }).filter(Boolean);
  const dangerClose = (x, y, r) => mine().some(u => u.kind !== 'gun' && !u.mounted && Math.hypot(u.x - x, u.y - y) < r + 30);   // own troops inside the shell's reach   // own troops inside the shell's reach
  // while placing a fire mission: who would watch the rounds land there (checked a few times a second)
  let spotCache = { t: 0, x: NaN, y: NaN, name: null };
  const spotterAt = (x, y) => { const now = performance.now(); if (now - spotCache.t > 150 || Math.hypot(x - spotCache.x, y - spotCache.y) > 3) { const sp = spotterFor(st_(), terrain, TEAM, x, y); spotCache = { t: now, x, y, name: sp ? sp.name : null }; } return spotCache.name; };
  const focusMarks = () => st_().scenario?.guide ? [] : focusAll().filter(f => !f.zone).map(f => mode.scenario ? { ...f, c: null } : f).concat(missions()).filter(f => f.sel || R.cam.zoom >= PIN_ZOOM);   // zoomed out: only the selected group's
  const focusAll = () => myGroups().filter(([, g]) => g.focus).map(([key, g, sq]) => ({ ...g.focus, key, c: squadCentre(st_(), g), sel: selGroups.has(key) || selGroups.has(String(sq.id)) }))
    .concat(mySquads().filter(sq => sq.focus && sq.teams && sq.teams.length && !sq.teams.some(t => t.focus)).map(sq => ({ ...sq.focus, key: String(sq.id), c: squadCentre(st_(), sq), sel: selGroups.has(String(sq.id)) })));
  let focusPlace = null, focusDrag = null;   // 'watch' | 'suppress' while choosing where; {x, y, r} while dragging the radius
  const inScenario = !!mode.scenario;
  const startFocus = mode => { if (!selGroups.size || inScenario && (mode === 'smoke' || mode === 'watch' && !zoneOpen())) return; if (mode === 'fire' && !selGun()) return; if (mode === 'supply' && !selTrucks().length) return; if (mode === 'board' && !riders().length) return; if (isEngLoad(mode) && !selEngineers().length) return; focusPlace = mode; drawLine = null; $('focusHint').hidden = false; if (inScenario) document.body.classList.add('placing'); const touch = matchMedia('(pointer: coarse)').matches;
    $('cancelMission').hidden = mode !== 'fire';
    $('focusHint').classList.toggle('mission',mode==='fire' || mode==='passengers');
    $('focusHint').textContent = mode === 'passengers' ? 'Choose a drop-off on the map. The truck will stop and unload everyone aboard.'
      : mode === 'board' ? `Board: ${touch ? 'tap' : 'click'} a truck, APC or Chinook. The group boards when the vehicle stops.${touch ? '' : ' Esc cancels.'}`
      : mode === 'supply' ? (freeDrop(supplyAmmo) ? `Deliver to map (${supplyName(supplyAmmo)}): ${touch ? 'tap' : 'click'} where the crates go, anywhere the truck can drive. An empty truck collects supplies first.`
        : `Deliver to map (${supplyAmmo === 'he' ? 'HE' : 'smoke'} shells): ${touch ? 'tap' : 'click'} where the crates go, within ${SUPPLY.dropRange} m of a gun (dashed rings). An empty truck visits a supply pickup first.`) + (touch ? '' : ' Esc cancels.')
      : mode === 'wire' ? `Barbed wire: ${touch ? 'touch' : 'press'} where it starts and draw the line (up to ${ENG.maxLine} m). Not through buildings or water. The engineers carry ${ENG.wire.coil} m coils from the crate.${touch ? '' : ' Esc cancels.'}`
      : mode === 'mines' ? `Anti-tank mines: ${touch ? 'touch' : 'press'} where the line starts and draw it, one mine every ${ENG.mines.gap} m. Lay them across a road the enemy will use.${touch ? '' : ' Esc cancels.'}`
      : mode === 'fire' ? `${selGuns().length} selected · ${artyRounds} ${artyAmmo==='he'?'HE':'smoke'} each · ${touch?'Tap':'Click'} an area or drag to widen it.`
      : mode === 'smoke' ? `Smoke: ${touch ? 'tap' : 'click'} where to throw it, drag out to cover a wider area (2 or 3 grenades). Thrown up to ${SMOKE.range} m; a squad's grenadier fires smoke up to ${GL.range} m.${touch ? '' : ' Esc cancels.'}`
      : mode === 'watch' && inScenario ? (touch ? 'Ambush: touch the road and drag out the kill zone. Or tap a kill zone to share it.' : 'Ambush: press on the road and drag out the kill zone. Or click a kill zone to share it. Esc cancels.')
      : (mode === 'watch' ? 'Watch: ' : 'Suppress: ') + (touch ? 'tap the area (drag to size it)' : 'click the area (drag to size it). Esc cancels.'); };
  const fR0 = () => focusPlace === 'supply' ? 5 : focusPlace === 'fire' ? 25 : focusPlace === 'smoke' ? 4 : 12, fRmax = () => focusPlace === 'supply' ? 5 : focusPlace === 'fire' ? (selGun() ? artSel().maxR : GUN.maxR) : focusPlace === 'smoke' ? SMOKE.maxArea : 40, fRmin = () => focusPlace === 'supply' ? 5 : focusPlace === 'fire' ? (selGun() ? artSel().minR : GUN.minR) : focusPlace === 'smoke' ? 4 : 5;
  // artillery: the selected gun, how many rounds the next fire mission has, and whether a spot is far enough from it
  let artyRounds = 6, artyAmmo = 'he', supplyAmmo = 'he', drawLine = null;   // drawLine: the wire / mine line being drawn
  // combat engineer groups selected, and the line being drawn: where it is fine to lay
  const selEngineers = () => selKeys().filter(k => isEngineerGroup(st_(), k)).map(k => [k, groupOf(st_(), k)]).filter(([, g]) => g);
  const isDraw = () => focusPlace === 'wire' || focusPlace === 'mines';
  const drawAdd = (x, y) => { if (!drawLine) return; const q = drawLine[drawLine.length - 1]; if (Math.hypot(x - q[0], y - q[1]) >= 2 && lineLength(drawLine) < ENG.maxLine) drawLine.push([x, y]); };
  const drawSend = () => { const line = drawLine && cleanLine(drawLine), what = focusPlace;
    if (line) { const g = selEngineers().find(([, gg]) => engCrate(st_(), gg, what)); send({ type: 'lay', groups: g ? [g[0]] : selEngineers().map(([k]) => k), what, line }); }
    endFocus(); updatePanel(); };
  // groups that can ride in a truck: foot soldiers (not vehicles or mortar sections) who are not already in one
  const riders = () => selKeys().filter(k => { const g = groupOf(st_(), k); return g && !isVehicle(g) && !g.unitIds.some(id => st_().units.find(u => u.id === id && u.ride)); });
  const selTrucks = () => selKeys().map(k => groupOf(st_(), k)).filter(g => g && g.kind === 'truck').map(g => st_().units.find(v => v.id === g.unitIds[0])).filter(u => u && u.alive);
  const runText = v => { const r = v.run; return r.phase === 'lift' ? (v.order ? 'flying to L118' : `attaching gun (${Math.ceil(r.t)} s)`) : r.phase === 'retrieve' ? 'collecting ground crate' : r.phase === 'toBase' ? 'collecting from ' + (r.pickup?.name || 'base') : r.phase === 'loading' ? `loading (${Math.ceil(r.t)} s)` : r.phase === 'toDrop' && r.refill ? 'returning from base' : r.phase === 'toDrop' ? (freeDrop(r.ammo) ? 'driving to the drop point' : 'driving to the guns') : `unloading (${Math.ceil(r.t)} s)`; };
  const myGunSpots = () => mine().filter(u => u.kind === 'gun' && !u.lift && u.wpn !== 'cram').map(u => gunSpot(u));
  const dropOk = (x, y) => freeDrop(supplyAmmo) ? !!nearestVehicleSpot(terrain, x, y, 30) : myGunSpots().some(([gx, gy]) => Math.hypot(x - gx, y - gy) <= SUPPLY.dropRange);
  const selGuns = () => [...new Set(selKeys().map(k => gunOfGroup(st_(), groupOf(st_(), k))))].filter(u => u && u.alive && !u.lift && u.wpn !== 'cram');
  const selGun = () => selGuns()[0] || null;
  const gunsInRange = (x, y) => selGuns().filter(u => { const [gx, gy] = gunSpot(u), d = Math.hypot(x - gx, y - gy); return d >= artOf(u).minRange && d <= artOf(u).maxRange; });
  const artSel = () => artOf(selGun());
  // smoke: the men of the selected groups who still have a smoke grenade, and whether one of them can reach a spot
  const smokers = () => selKeys().flatMap(k => groupOf(st_(), k).unitIds).map(id => st_().units.find(u => u.id === id)).filter(u => u && u.alive && !u.broken && u.kind !== 'tank' && (u.smoke > 0 || u.glSmoke > 0));
  const smokeReach = (x, y) => smokers().some(u => (u.smoke > 0 && Math.hypot(u.x - x, u.y - y) <= SMOKE.range && throwClear(terrain, u, x, y)) || (u.glSmoke > 0 && glReach(terrain, u, x, y)));
  const endFocus = () => { focusPlace = null; focusDrag = null; drawLine = null; $('focusHint').hidden = true; $('cancelMission').hidden = true; };
  const sendFocus = (x, y, r) => {
    if (drawingZone()) {
      const box = focusDrag && zoneDrawn(focusDrag), z = !box && zones().find(q => Math.abs(q.x - x) < q.hw && Math.abs(q.y - y) < q.hh);
      send({ type: 'killZone', groups: selKeys(), ...(z ? { zone: z.id } : box || { x, y }) }); endFocus(); updatePanel(); return;
    }
    if (focusPlace === 'passengers') {
      const v = selTrucks()[0];
      if (!v || v.id!==passengerSelection) return endFocus();
      if (!driveDestination(terrain,x,y) || inNoEntry(st_(),ctx,x,y)) {
        focusDrag=null; $('focusHint').textContent='Choose a reachable drop-off outside the restricted zone.'; return;
      }
      send({type:'dropSoldiers',truck:v.id,x,y}); endFocus(); updatePanel(); return;
    }
    if (focusPlace === 'board') { const t = mine().filter(u => u.kind === 'truck').sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      if (t && Math.hypot(t.x - x, t.y - y) < Math.max(12, 30 / R.cam.zoom)) send({ type: 'board', groups: riders(), truck: t.id }); endFocus(); updatePanel(); return; }
    if (focusPlace === 'supply') { send({ type: 'supply', groups: selKeys(), ammo: supplyAmmo, x, y }); endFocus(); updatePanel(); return; }
    if (focusPlace === 'fire') { send({ type: 'fireMission', groups: selKeys(), x, y, r, rounds: artyRounds, ammo: artyAmmo }); endFocus(); updatePanel(); return; } if (focusPlace === 'smoke') send({ type: 'smoke', groups: selKeys(), x, y, r: r <= 5 ? 0 : r }); else send({ type: 'focus', groups: selKeys(), mode: focusPlace, x, y, r }); endFocus(); updatePanel(); };
  const clearFocus = () => { if (selGroups.size) send({ type: 'focus', groups: selKeys(), mode: null }); endFocus(); updatePanel(); };
  const setMode = mode => { if (!selGroups.size || inScenario && !st_().scenario.guide) return; send({ type: 'pace', groups: selKeys(), mode }); updatePanel(); };
  // Grid reference (km east / north of the map's south-west corner, as on the grid) and ground height under a point.
  const showCursor = (wx, wy) => { const B = map.bounds; if (wx < B.minX || wx > B.maxX || wy < B.minY || wy > B.maxY) { $('cursorInfo').textContent = 'Off the map'; return; }
    const G = map.grid || { x0: B.minX, y0: B.maxY }, e = (wx - G.x0) / 1000, n = (G.y0 - wy) / 1000, h = terrain.hasDem ? terrain.groundAt(wx, wy) : null;
    const bi = buildingAt(terrain, wx, wy), damage = st_().damage[bi];
    const roof = bi == null ? '' : ' · Roof ' + (damage?.hits || 0) + '/' + structureLimits(map.buildings[bi]).roof +
      (damage?.holes.length ? ' · Open to ' + damage.holes.map(h => h.floor ? 'F' + h.floor : 'ground').join(', ') : '');
    $('cursorInfo').textContent = `Grid ${gridRef(map, wx, wy)} · E ${e.toFixed(3)} N ${n.toFixed(3)} km  ·  ${h == null ? 'no elevation data' : 'Elevation ' + Math.round(h) + ' m'}${roof}`; };
  const unitAt = (x, y, fat = 8) => { const rad = Math.max(3, fat / R.cam.zoom); let best = null, bd = rad; for (const u of mine()) { if (u.mounted) continue; const d = Math.hypot(u.x - x, u.y - y) - (u.kind === 'tank' ? TANK.len / 2 : u.kind === 'gun' ? (u.carried ? 0 : GUN.len / 2) : u.heli ? 8 : u.kind === 'truck' ? TRUCK.len / 2 : 0); if (d < bd) { bd = d; best = u; } } return best; };

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => { const [wx, wy] = R.screenToWorld(e.offsetX, e.offsetY);
    if (e.button === 0 && plans.drawing()) return;
    if (e.button === 0 && !focusPlace && (M.placing() || M.flagAt(e.offsetX,e.offsetY))) {
      drag = { b:0, sx:e.offsetX, sy:e.offsetY, wx, wy, moved:false, cx:R.cam.x, cy:R.cam.y }; return;
    }
    if (e.button === 0 && isDraw()) { drawLine = [[wx, wy]]; drag = { b: 'draw' }; return; }
    if (e.button === 0 && focusPlace) { focusDrag = { x: wx, y: wy, r: fR0() }; drag = { b: 'focus' }; return; }
    if (e.button === 0) { const z = zoneAt(e.offsetX, e.offsetY, 14); if (z) { drag = { b: 'zone', z }; return; } }
    if (e.button === 0) { const h = handleAt(e.offsetX, e.offsetY, 13); if (h) { startEdit(h, wx, wy); drag = { b: 'edit' }; return; } }
    if (e.button === 0) { const p = pinAt(e.offsetX, e.offsetY); if (p) { selectKey(p.key, e.shiftKey); syncSel(); updatePanel(); drag = { b: 'pin' }; return; } }
    drag = { b: e.button, sx: e.offsetX, sy: e.offsetY, wx, wy, moved: false, cx: R.cam.x, cy: R.cam.y }; });
  addEventListener('mouseup', e => {
    if (!drag) return;
    const [wx, wy] = R.screenToWorld(e.offsetX, e.offsetY);
    if (drag.b === 'edit') { finishEdit(); drag = null; updatePanel(); return; }
    if (drag.b === 'pin' || drag.b === 'zone') { drag = null; updatePanel(); return; }
    if (drag.b === 'focus') { const f = focusDrag; drag = null; if (f) sendFocus(f.x, f.y, f.r); return; }
    if (drag.b === 'draw') { drag = null; drawSend(); return; }
    if (drag.b === 0) {
      if (box) {
        if (!e.shiftKey) selGroups.clear();
        const [ax, ay] = R.screenToWorld(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1)), [bx, by] = R.screenToWorld(Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
        for (const u of mine()) if (!u.mounted && u.x >= ax && u.x <= bx && u.y >= ay && u.y <= by && squadOf(u)) selectKey(String(u.squad), true);
      } else { const u = unitAt(wx, wy); if (M.placing() || u?.kind!=='truck' && !u?.heli && M.flagAt(e.offsetX, e.offsetY)) M.tap(wx, wy, e.offsetX, e.offsetY); else if (u && squadOf(u)) clickSoldier(u, e.shiftKey); else if (!e.shiftKey) { selGroups.clear(); if (!M.tap(wx, wy, e.offsetX, e.offsetY)) tapHouse(wx, wy); } }
    } else if (drag.b === 2 && selGroups.size) {
      // press = where the formation goes, drag = which way it faces
      sendMove(drag.wx, drag.wy, drag.moved ? Math.atan2(wy - drag.wy, wx - drag.wx) : null);
    }
    drag = null; box = null; preview = null; place = null; syncSel(); updatePanel();
  });
  canvas.addEventListener('mousemove', e => {
    const [wx, wy] = R.screenToWorld(e.offsetX, e.offsetY);
    hoverBuilding = buildingAt(terrain, wx, wy);
    const tip = $('tooltip');
    if (hoverBuilding != null) {
      const b = map.buildings[hoverBuilding];
      const src = { osm: 'from OSM building:levels', height: 'estimated from height', type: 'estimated from building type' }[b.levelsSource];
      tip.innerHTML = `<b>${b.name || b.type.replace(/_/g, ' ')}</b><br>${b.levels} storey${b.levels > 1 ? 's' : ''} (${src})<br><i>right-click to enter</i>`;
      tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 14 + 'px'; tip.hidden = false;
    } else tip.hidden = true;
    showCursor(wx, wy);
    if (!drag) { canvas.style.cursor = focusPlace || M.placing() ? 'crosshair' : zoneAt(e.offsetX, e.offsetY, 14) ? 'move' : handleAt(e.offsetX, e.offsetY, 13) ? 'grab' : pinAt(e.offsetX, e.offsetY) ? 'pointer' : ''; return; }
    if (drag.b === 'zone') { moveZone(drag.z, wx, wy); return; }
    if (drag.b === 'edit') { moveEdit(wx, wy); canvas.style.cursor = 'grabbing'; return; }
    if (drag.b === 'draw') { drawAdd(wx, wy); return; }
    if (drag.b === 'focus' && drawingZone()) { if (focusDrag) Object.assign(focusDrag, { wx, wy }); return; }
    if (drag.b === 'focus') { if (focusDrag) focusDrag.r = Math.max(fRmin(), Math.min(fRmax(), Math.hypot(wx - focusDrag.x, wy - focusDrag.y) || fR0())); return; }
    if (drag.b === 'pin') return;
    if (Math.hypot(e.offsetX - drag.sx, e.offsetY - drag.sy) > 5) drag.moved = true;
    if (drag.b === 0 && drag.moved) box = { x0: drag.sx, y0: drag.sy, x1: e.offsetX, y1: e.offsetY };
    if (drag.b === 2 && selGroups.size) { preview = makePreview(drag.wx, drag.wy, drag.moved ? Math.atan2(wy - drag.wy, wx - drag.wx) : defaultFacing(drag.wx, drag.wy)); return; }
    if ((drag.b === 2 || drag.b === 1) && drag.moved) { R.cam.x = drag.cx - (e.offsetX - drag.sx) / R.cam.zoom; R.cam.y = drag.cy - (e.offsetY - drag.sy) / R.cam.zoom; }
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (preview && place && drag && drag.b === 2) { changeSpacing(e.deltaY < 0 ? 1 : -1); return; }   // stretch / squeeze while placing
    const [wx, wy] = R.screenToWorld(e.offsetX, e.offsetY);
    R.cam.zoom = Math.max(0.1, Math.min(12, R.cam.zoom * Math.exp(-e.deltaY * 0.0015)));
    const [nx, ny] = R.screenToWorld(e.offsetX, e.offsetY); R.cam.x += wx - nx; R.cam.y += wy - ny;
  }, { passive: false });

  // --- Touch: tap = select / move, 1 finger drag = pan, 2 fingers = pinch zoom + pan ---
  const tpos = t => { const r = canvas.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; };
  let tg = null; // gesture state
  canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    const ts = [...e.touches].map(tpos);
    if (ts.length === 1 && plans.drawing()) { tg = null; return; }
    if (ts.length >= 2) {
      const [a, b] = ts; tg = { mode: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, moved: true };
    } else {
      if (isDraw()) { drawLine = [R.screenToWorld(ts[0][0], ts[0][1])]; tg = { mode: 'draw', moved: true }; return; }
      if (focusPlace) { const [wx, wy] = R.screenToWorld(ts[0][0], ts[0][1]); focusDrag = { x: wx, y: wy, r: fR0() }; tg = { mode: 'focus', moved: true }; return; }
      const z = zoneAt(ts[0][0], ts[0][1], 24); if (z) { tg = { mode: 'zone', z, moved: true }; return; }
      const h = !M.placing() && !M.flagAt(...ts[0]) && handleAt(ts[0][0], ts[0][1], 26);
      if (h) { const [wx, wy] = R.screenToWorld(ts[0][0], ts[0][1]); startEdit(h, wx, wy); tg = { mode: 'edit', moved: true }; return; }
      tg = { mode: multi ? 'box' : 'one', sx: ts[0][0], sy: ts[0][1], lx: ts[0][0], ly: ts[0][1], moved: false };
      // touch and hold (squad selected): place the formation, then drag to turn it
      const g = tg; g.hold = setTimeout(() => { if (tg === g && !g.moved && selGroups.size) { const [wx, wy] = R.screenToWorld(g.sx, g.sy); g.mode = 'place'; g.wx = wx; g.wy = wy; preview = makePreview(wx, wy, defaultFacing(wx, wy)); } }, 450);
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', e => {
    e.preventDefault(); if (!tg) return;
    const ts = [...e.touches].map(tpos);
    if (ts.length >= 2) {
      const [a, b] = ts, d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (tg.mode !== 'pinch') { tg = { mode: 'pinch', d, mx, my, moved: true }; return; }
      const [wx, wy] = R.screenToWorld(mx, my);
      R.cam.zoom = Math.max(0.1, Math.min(12, R.cam.zoom * d / tg.d));
      const [nx, ny] = R.screenToWorld(mx, my); R.cam.x += wx - nx; R.cam.y += wy - ny;   // keep point under fingers
      R.cam.x -= (mx - tg.mx) / R.cam.zoom; R.cam.y -= (my - tg.my) / R.cam.zoom;           // two-finger pan
      tg.d = d; tg.mx = mx; tg.my = my;
    } else if (tg.mode === 'draw') { drawAdd(...R.screenToWorld(...ts[0]));
    } else if (tg.mode === 'focus' && drawingZone()) { const [wx, wy] = R.screenToWorld(...ts[0]); Object.assign(focusDrag, { wx, wy });
    } else if (tg.mode === 'focus') { const [wx, wy] = R.screenToWorld(...ts[0]); const d = Math.hypot(wx - focusDrag.x, wy - focusDrag.y); if (d > 3) focusDrag.r = Math.max(fRmin(), Math.min(fRmax(), d));
    } else if (tg.mode === 'zone') { moveZone(tg.z, ...R.screenToWorld(...ts[0]));
    } else if (tg.mode === 'edit') { moveEdit(...R.screenToWorld(...ts[0]));
    } else if (tg.mode === 'place') {
      const [wx, wy] = R.screenToWorld(...ts[0]); if (Math.hypot(wx - tg.wx, wy - tg.wy) > 1) { tg.facing = Math.atan2(wy - tg.wy, wx - tg.wx); preview = makePreview(tg.wx, tg.wy, tg.facing); }
    } else if (tg.mode === 'box') {   // Select mode: one finger draws a box round the units to add
      const [x, y] = ts[0];
      if (Math.hypot(x - tg.sx, y - tg.sy) > 10) tg.moved = true;
      if (tg.moved) box = { x0: tg.sx, y0: tg.sy, x1: x, y1: y };
    } else if (tg.mode === 'one') {
      const [x, y] = ts[0];
      if (Math.hypot(x - tg.sx, y - tg.sy) > 10) tg.moved = true;
      if (tg.moved) { R.cam.x -= (x - tg.lx) / R.cam.zoom; R.cam.y -= (y - tg.ly) / R.cam.zoom; }
      tg.lx = x; tg.ly = y;
    }
  }, { passive: false });
  canvas.addEventListener('touchend', e => {
    e.preventDefault();
    if (tg && tg.hold) clearTimeout(tg.hold);
    if (tg && tg.mode === 'focus' && e.touches.length === 0) { const f = focusDrag; if (f) sendFocus(f.x, f.y, f.r); }
    else if (tg && tg.mode === 'draw' && e.touches.length === 0) drawSend();
    else if (tg && tg.mode === 'edit' && e.touches.length === 0) { finishEdit(); updatePanel(); }
    else if (tg && tg.mode === 'place' && e.touches.length === 0) { sendMove(tg.wx, tg.wy, tg.facing ?? null); preview = null; }
    else if (tg && tg.mode === 'box' && tg.moved && e.touches.length === 0) {
      if (box) { const [ax, ay] = R.screenToWorld(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1)), [bx, by] = R.screenToWorld(Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
        for (const u of mine()) if (!u.mounted && u.x >= ax && u.x <= bx && u.y >= ay && u.y <= by && squadOf(u)) selectKey(String(u.squad), true); }
      box = null; syncSel(); updatePanel();
    }
    else if (tg && (tg.mode === 'one' || tg.mode === 'box') && !tg.moved && e.touches.length === 0) {
      const [wx, wy] = R.screenToWorld(tg.sx, tg.sy);
      showCursor(wx, wy);
      const u = unitAt(wx, wy, 24), pin = pinAt(tg.sx, tg.sy);
      if (M.placing() || u?.kind!=='truck' && pin?.kind!=='truck' && !u?.heli && pin?.kind!=='heli' && M.flagAt(tg.sx, tg.sy)) M.tap(wx, wy, tg.sx, tg.sy);   // placing rally posts, or a rally post / base flag
      else if (pin) { if (multi && selGroups.has(pin.key)) selGroups.delete(pin.key); else selectKey(pin.key, multi); }   // zoomed out, the pin wins over a soldier near it
      else if (u && squadOf(u)) clickSoldier(u, multi);   // Select mode: each tap adds (or takes away) one
      else if (multi) {}   // Select mode: tapping the map keeps the selection
      else if (selGroups.size) { selGroups.clear(); preview = null; place = null; edit = null; }   // a tap never moves troops (Yusuf, Dec 13): it lets go of the selection; move by dragging (touch and hold, or drag the marker)
      else if (!M.tap(wx, wy, tg.sx, tg.sy)) tapHouse(wx, wy);   // a bridge shows its card
      syncSel(); updatePanel();
    }
    if (e.touches.length === 0) tg = null;
  }, { passive: false });
  canvas.addEventListener('touchcancel', () => { if (tg && tg.hold) clearTimeout(tg.hold); tg = null; box = null; preview = null; placeSpacing = null; place = null; edit = null; });

  const floor = delta => selGroups.size && send({ type: 'floor', groups: selKeys(), delta });
  const stop = () => selGroups.size && send({ type: 'stop', groups: selKeys() });
  function artilleryGroups(withMortars) {
    const st=st_();
    return st.squads.filter(q=>{
      if (q.team!==TEAM) return false;
      const unit=gunOfGroup(st,q);
      return unit?.alive && !unit.lift && unit.wpn!=='cram' && (withMortars || unit.wpn==='l118') &&
        crewOf(st,unit).some(c=>c.alive && c.team===TEAM);
    });
  }
  function selectArtillery(withMortars) {
    const groups=artilleryGroups(withMortars);
    if (!groups.length) return;
    plans.close(); M.cancelPlacement(); endFocus(); M.fold();
    selGroups.clear(); preview=null; place=null; edit=null; drag=null;
    for (const g of groups) selGroups.add(String(g.id));
    syncSel(); updatePanel(); $('panel').scrollTop=0;
    if (!$('fireBtn').disabled) startFocus('fire');
  }
  $('allGuns').onclick=()=>selectArtillery(false);
  $('allArtillery').onclick=()=>selectArtillery(true);
  $('cancelMission').onclick=()=>endFocus();
  const selectAll = () => { selGroups.clear(); mySquads().forEach(q => selGroups.add(String(q.id))); syncSel(); updatePanel(); };
  const togglePause = () => send({ type: 'pause', paused: !server.state.paused });
  addEventListener('keydown', e => {
    if (drone.active()) return;
    if (plans.active() && e.key === 'Escape') { plans.close(); return; }
    if (e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (e.shiftKey && k==='r') { e.preventDefault(); selectArtillery(!artilleryGroups(false).length); }
    else if (k === ' ') { e.preventDefault(); togglePause(); }
    else if (k === 'e' || k === 'pageup') { e.preventDefault(); floor(+1); }
    else if (k === 'q' || k === 'pagedown') { e.preventDefault(); floor(-1); }
    else if (k === 'c') setContours(!contours);
    else if (k === 'g') setGrid(!grid);
    else if (k === 'm') toggleMute();
    else if (k === 'x') stop();
    else if (k === '1') setFormation('line'); else if (k === '2') setFormation('column'); else if (k === '3') setFormation('double'); else if (k === '4') setFormation('arrow');
    else if (k === '[' || k === '-') changeSpacing(-1); else if (k === ']' || k === '=' || k === '+') changeSpacing(+1);
    else if (k === 't') startFocus('watch'); else if (k === 'f') startFocus('suppress'); else if (k === 'k') startFocus('smoke'); else if (k === 'r') startFocus('fire'); else if (k === 'backspace' || k === 'delete') clearFocus();
    else if (k === 'b') startFocus('board'); else if (k === 'u') { if (selTrucks().length) send({ type: 'unload', groups: selKeys() }); }
    else if (k === 'z') setMode('sneak'); else if (k === 'n') setMode('normal'); else if (k === 'h') setMode('hurry');
    else if (k === 'tab') { e.preventDefault(); cycleTeam(); syncSel(); updatePanel(); }
    else if (k === 'enter' && inScenario && e.target.tagName !== 'BUTTON') send({ type: 'openFire' });
    else if (k === 'escape' && focusPlace) endFocus();
    else if (k === 'escape') { orders.close(); M.cancelPlacement(); selGroups.clear(); preview = null; placeSpacing = null; place = null; edit = null; drag = null; syncSel(); updatePanel(); }
    else if (e.ctrlKey && k === 'a') { e.preventDefault(); selectAll(); }
    else keys.add(k);
  });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  $('pauseBtn').onclick = togglePause;
  $('soundBtn').onclick = toggleMute;
  // Select (Dec 17, Yusuf): a mode for picking several units (guns, squads, trucks), then moving them together with
  // touch and hold. Tap units to add or remove them, or drag a box round them. Tap Select again to leave the mode.
  let multi = false;
  const setMulti = on => { multi = on; $('tSelect').classList.toggle('on', on); $('tSelect').textContent = on ? 'Select: on' : 'Select'; };
  $('tSelect').onclick = () => setMulti(!multi);
  $('tNone').onclick = () => { endFocus(); selGroups.clear(); syncSel(); updatePanel(); };
  const FORMS = Object.keys(FORMATIONS);
  $('tForm').onclick = () => { const g = selKeys().map(k => groupOf(st_(), k))[0]; if (g) setFormation(FORMS[(FORMS.indexOf(g.formation) + 1) % FORMS.length]); };
  document.querySelectorAll('#moveCtl button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $('watchBtn').onclick = () => startFocus('watch'); $('smokeBtn').onclick = () => startFocus('smoke'); $('supBtn').onclick = () => startFocus('suppress'); $('clearFocusBtn').onclick = clearFocus;
  $('fireBtn').onclick = () => startFocus('fire');
  $('boardBtn').onclick = () => startFocus('board'); $('unloadBtn').onclick = () => { if (selTrucks().length) send({ type: 'unload', groups: selKeys() }); updatePanel(); };
  document.querySelectorAll('#artyCtl button[data-ammo]').forEach(b => b.onclick = () => { artyAmmo = b.dataset.ammo; updatePanel(); if (focusPlace === 'fire') startFocus('fire'); });
  // One selected truck at a time. A pickup can have its destination set while it is on the way.
  let passengerSelection = null, choosingTroops = false;
  $('pickUpSoldiers').onclick = () => { choosingTroops=!choosingTroops; updatePanel(); };
  $('collectTroops').onclick = () => {
    const group = $('passengerGroup').value;
    if (group && passengerSelection!=null) {
      M.fold(); endFocus();
      send({type:'pickupSoldiers',truck:passengerSelection,group});
      updatePanel();
    }
  };
  $('dropSoldiers').onclick = () => {
    if (focusPlace==='passengers') endFocus();
    else { M.cancelPlacement(); M.fold(); startFocus('passengers'); }
    updatePanel();
  };
  function passengerControls(st,trucks) {
    const v=trucks.length===1 ? trucks[0] : null;
    const show=passengerTruck(st,v,TEAM) && (!v.trip || v.trip.type==='passengers');
    const drop=show && canDropSoldiers(st,v,TEAM);
    if (focusPlace==='passengers' && (!drop || v.id!==passengerSelection)) endFocus();
    if (!show || v.id!==passengerSelection || v.trip || v.order) choosingTroops=false;
    passengerSelection=show ? v.id : null;
    $('passengerCtl').hidden=!show;
    if (!show) return;
    const picking=!v.trip && !v.order && !(v.alt>0) && focusPlace!=='passengers';
    $('pickUpSoldiers').hidden=!picking;
    $('pickUpSoldiers').setAttribute('aria-expanded', String(picking && choosingTroops));
    $('passengerGroup').hidden=$('collectTroops').hidden=!picking || !choosingTroops;
    if (picking) {
      const groups=pickupGroups(st,v,TEAM);
      options($('passengerGroup'),groups.map(g=>{
        const location = g.base ? 'idle at the army base' : 'Grid '+gridRef(map,g.x,g.y);
        return [g.key,g.name+' · '+g.men.length+(g.tube?' + mortar (1 crate space)':'')+' · '+location];
      }),'No available group fits');
      $('collectTroops').disabled=!groups.length;
    }
    $('dropSoldiers').disabled=!drop;
    $('dropSoldiers').textContent=focusPlace==='passengers' ? 'Cancel drop-off' : v.trip?.drop && drop ? 'Change drop-off' : 'Drop off soldiers';
    $('passengerHint').textContent = v.trip?.drop ? 'Destination · '+gridRef(map,v.trip.drop.x,v.trip.drop.y)
      : drop ? v.trip ? 'Choose a drop-off now or wait until everyone boards.' : 'Ready to drop off everyone aboard.'
      : v.order ? 'Stop the truck before requesting a pickup.' : '';
  }
  // Go to (Dec 17, Yusuf): the selected trucks / Chinooks go and wait at a base or an objective. Replaces Deliver to map.
  $('goToSel').onchange = () => { const dest = $('goToSel').value; if (dest) send({ type: 'goTo', trucks: selTrucks().map(v => v.id), dest }); $('goToSel').value = ''; updatePanel(); };
  // Resupply (Dec 16, Yusuf): choose each of the truck's three crates; "—" leaves that space empty.
  const refillOpts = [['', '— empty —']];
  for (const [cal, spec] of Object.entries(ART)) { if (cal === 'cram') continue;
    for (const ammo of ['he', 'smoke']) refillOpts.push([cal + '/' + ammo, `${spec.cal} ${ammo === 'he' ? 'HE' : 'smoke'} · ${makeLoad(ammo,cal).n}`]); }
  refillOpts.push(['/infantry', 'Infantry supplies'], ['/cram', 'C-RAM ammunition'], ['/traps', 'Tank traps'], ['/supplies', 'Supplies · 500 · £500'], ['/mines', 'Mines']);
  const refills = [...document.querySelectorAll('#refillSlots .refillType')];
  refills.forEach((sel, i) => { for (const [v, t] of refillOpts) sel.add(new Option(i ? t : t.replace('— empty —', '—'), v)); sel.value = i ? '' : 'l118/he'; });
  $('climbBtn').onclick=()=>send({type:'climb',groups:selKeys()});
  $('runnerBtn').onclick = () => send({ type: 'runner', groups: selKeys() });
  $('liftGun').onclick = () => send({type:'liftGun',groups:selKeys(),gun:+$('airGun').value});
  $('dropGuns').onclick = () => send({type:'dropGuns',groups:selKeys()});
  $('airPickup').onclick = () => send({type:'airPickup',groups:selKeys(),crate:+$('airCrate').value});
  $('dropCrate').onclick = () => send({ type: 'dropCrate', groups: selKeys() });
  $('resupplyBtn').onclick = () => {
    const loads = refills.filter(sel => !sel.hidden).map(sel => sel.value).filter(Boolean).map(v => { const [cal, ammo] = v.split('/'); return { cal, ammo }; });
    if (loads.length) send({ type: 'resupply', groups: selKeys(), loads });
  };
  const cargoText = v => {
    if (v.trip) return v.trip.phase + ' · ' + v.trip.label + ' → ' + v.trip.name;
    const idle = v.idleAt && !v.run ? (v.order ? ' · going to ' : ' · waiting at ') + v.idleAt.name : '';
    const cargo = v.loads.map(loadText).join(', ') || 'empty';
    return v.heli ? `${v.loads.length}/${crateSlots(v)} crates${v.loads.length ? ' ('+cargo+')' : ''} · ${v.slings?.length||0}/${HELI.sling} guns · ${seatsTaken(st_(),v)}/${HELI.seats} seats used${aloft(v) ? ` · flying, ${Math.round(v.speed * 3.6)} km/h` : ''}`
      + idle : `${v.loads.length}/3 crates (${cargo})${v.tubes?.length ? ' + ' + v.tubes.length + ' mortar' : ''} · ${ridersOf(st_(), v).length}/${rearSeats(v)} rear seats used` + idle;
  };
  $('wireBtn').onclick = () => startFocus('wire'); $('minesBtn').onclick = () => startFocus('mines'); $('ceaseBtn').onclick = () => { if (selGun()) send({ type: 'ceaseFire', groups: selKeys() }); updatePanel(); };
  document.querySelectorAll('#artyCtl button[data-rounds]').forEach(b => b.onclick = () => { artyRounds = +b.dataset.rounds; updatePanel(); if (focusPlace === 'fire') startFocus('fire'); });
  document.querySelectorAll('#teamCtl button').forEach(b => b.onclick = () => { const k = selKeys()[0]; if (!k) return; const sid = String(parseInt(k, 10)); selectKey(sid + b.dataset.team); syncSel(); updatePanel(); });
  document.querySelectorAll('#formCtl button').forEach(b => b.onclick = () => setFormation(b.dataset.form));
  $('tStop').onclick = stop;
  $('stopBtn').onclick = stop;
  document.querySelectorAll('#speed button').forEach(b => b.onclick = () => {
    server.speed = +b.dataset.speed; document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', x === b));
  });

  // Invasion card: time left, the objective being fought for, and a chip per objective (tap one to look at it).
  const toggle = $('toggleObjectives'), details = $('objectiveDetails');
  function showObjectives(open) {
    details.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('span').textContent = open ? '−' : '+';
  }
  toggle.onclick = e => {
    e.stopPropagation();
    showObjectives(details.hidden);
  };
  let invKey = '';
  function updateInvasion(st) {
    const V = st.invasion, I = st.inv, el = $('invasion'); if (!V || !I) { el.hidden = true; return; }
    const prep = inPrep(st), left = Math.max(0, Math.ceil(prep ? prepLeft(st) : V.limit - st.time)), mm = Math.floor(left / 60), ss = Math.floor(left % 60), o = V.objectives[I.cur], att = TEAM !== 'blue';
    const progress = Math.floor(I.hold / V.hold * 100);
    const pace = I.rate > 0 ? 'Capturing · ' + Math.ceil((V.hold-I.hold)/I.rate) + ' s'
      : I.rate < 0 && I.hold > 0 ? 'Recovering' : I.att === I.def && I.att ? 'Tied' : I.def ? 'Held' : 'Open';
    const defending=o && !att ? defenderCount(st,o)+'/'+OBJECTIVE_LIMIT : I.def;
    const line = prep ? '<b>Preparation time</b> · ' + (!att ? 'Deploy and build. All troops can help until preparation ends.' : left>180 ? 'Buy troops and plan your attack. Drone view unlocks with 3:00 left.' : 'Drone view available. Your units move when preparation ends.') : o ? '<b>' + esc(o.name) + '</b> · ' + I.att + ' attackers / ' + defending + ' defenders · ' + pace + ' · ' + progress + '%' +
      (I.def && !att ? ' · +£' + (V.income*1e6).toLocaleString('en-GB') + '/min' : '') : 'All objectives taken';
    const key = `${prep}|${I.cur}|${mm}:${ss}|${line}`; if (key === invKey && !el.hidden) return; invKey = key; el.hidden = false;
    $('invasionClock').textContent = (prep ? 'Prep ' : '') + `${mm}:${String(ss).padStart(2, '0')}`;
    $('invasionClock').classList.toggle('low', !prep && left < 300);
    details.innerHTML = `<div>${line}</div>
      <div class="objs">${V.objectives.map((q, k) => `<button data-obj="${k}" class="${k < I.cur ? 'taken' : k === I.cur ? 'now' : ''}" title="${esc(q.compound)}">${q.n} ${esc(q.name)}</button>`).join('')}</div>`;   // tap one to open its plans (posts, defend areas, logistics)
    el.querySelectorAll('[data-obj]').forEach(b => b.onclick = e => { e.stopPropagation(); const q = V.objectives[+b.dataset.obj];
      endFocus();
      if (!att) {orders.close(); plans.open(+b.dataset.obj);}
      else if (M.objective(+b.dataset.obj)) {orders.close(); return;}
      let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity; for (const [x, y] of q.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (focusPhone(R.cam, plans.active() ? $('planner') : null, (x0+x1)/2, (y0+y1)/2, x1-x0+70, y1-y0+85, 2.5)) return;
      R.cam.zoom = Math.max(0.3, Math.min(2.5, (innerHeight * 0.45) / Math.max(40, y1 - y0), (innerWidth * 0.6) / Math.max(40, x1 - x0))); R.cam.x = (x0 + x1) / 2 - (plans.active() ? $('planner').offsetWidth/2 : 0) / R.cam.zoom;
      R.cam.y = (y0 + y1) / 2 - 68 / R.cam.zoom; });   // fit it, a little below the middle so its name shows
  }
  if (inScenario) { document.body.append($('focusHint')); $('watchBtn').textContent = TOUCH ? 'Ambush' : 'Ambush (T)'; $('focusCtl').firstChild.textContent = 'Orders: '; }
  const scenarioBar = mode.scenario ? setupScenarioBar(SCENARIOS[mode.scenario], mode.scenario, send, k => { selectKey(k); syncSel(); updatePanel(); }, k => selGroups.has(k)) : null;
  if (mode.scenario && SCENARIOS[mode.scenario].steps) { document.body.classList.add('lesson'); }
  if (mode.scenario) grid = false;
  function fieldControls(st, sel) {
    const foot = sel.filter(u => u.alive && u.hammer && !u.mounted && u.kind !== 'crew');
    $('fieldCtl').hidden = !foot.length;
    if (!foot.length) return;
    $('climbBtn').hidden=!st.hasco?.some(h=>h.team===TEAM && foot.some(u=>Math.hypot(h.x-u.x,h.y-u.y)<30));
    const local=foot.some(u=>defenceZone(st,u)>=0);
    const crate = st.crates.some(k => k.ammo === 'infantry' && k.n > 0 && k.cache==null && defenceZone(st,k)<0);
    const runner = st.units.find(u => u.alive && u.runner && foot.some(p => p.squad === u.squad));
    $('runnerBtn').disabled = local || !crate || !!runner;
    $('supplyHint').textContent = runner ? (runner.runner.carry ? 'Returning to squad' : 'Collecting supplies')
      : local ? 'Objective stores · 6 s to refill when stationary'
      : crate ? 'Move within 3 m or send a runner' : 'No infantry crate on map';
    const actions = new Map();
    for (const u of foot) {
      if (u.building == null || u.breach || u.runner || u.shelter || u.broken) continue;
      for (const wall of sharedWalls({ terrain, map }, u.building)) {
        const { from, to, ax, ay, bx, by } = wall, floor = u.floor;
        if (floor >= map.buildings[to].levels) continue;
        const label = opening(st, from, to, floor) ? 'Cross opening' : 'Break wall';
        const direction = bx > ax ? 'east' : bx < ax ? 'west' : by > ay ? 'south' : 'north';
        actions.set([from,to,floor].join('/'), { from, to, floor, label: label + ' ' + direction + ' · ' + (floor ? 'F' + floor : 'ground') });
      }
    }
    const box = $('wallActions'), signature = JSON.stringify([...actions]);
    if (box.dataset.keys === signature) return;
    box.dataset.keys = signature; box.replaceChildren();
    for (const { from, to, floor, label } of actions.values()) {
      const button = document.createElement('button');
      button.textContent = label; button.title = 'Use a sledgehammer or an existing opening';
      button.onclick = () => send({ type: 'breach', groups: selKeys(), from, to, floor });
      box.append(button);
    }
  }
  function updatePanel() {
    const st = server.state; syncSel(); const sel = st.units.filter(u => selected.has(u.id));
    const groups=artilleryGroups(true), all=groups.length;
    const guns=groups.filter(q=>gunOfGroup(st,q).wpn==='l118').length;
    $('missionBar').hidden=!all;
    $('allGuns').hidden=!guns;
    $('allGuns').textContent='All guns ('+guns+')';
    $('allArtillery').hidden=all===guns;
    $('allArtillery').textContent=(guns ? 'Guns + mortars' : 'All mortars')+' ('+all+')';
    if (focusPlace==='fire' && !selGun()) endFocus();
    fieldControls(st, sel);
    const pieces = sel.filter(u => u.alive && u.kind === 'gun' && !u.carried && !u.lift);
    $('transportCtl').hidden = pieces.length !== 1;
    if (pieces.length === 1) {
      const g = pieces[0], crew = crewOf(st,g).filter(c=>c.alive);
      const v = st.units.find(t=>t.alive && t.id === g.transport);
      const status = v ? (v.towGun ? 'Towing' : v.trip ? v.trip.phase : v.run ? 'Resupplying' : 'Idle') : 'Lost';
      $('assigned').textContent = 'Dedicated truck · ' + status + (crew.some(c=>c.joining) ? ' · Crew on the way' : '') +
        (g.claim ? ' · Being captured' : '');
      const load = g.wpn === 'cram' ? 'cram' : artyAmmo;
      $('teamSupply').hidden = !v || !!v.towGun || !!v.run || !!v.trip;
      $('teamSupply').textContent = 'Request ' + (load === 'cram' ? 'C-RAM supplies' : load === 'he' ? 'HE' : 'smoke');
      $('teamSupply').onclick = () => send({type:'supply',groups:[String(v.squad)],ammo:load,x:g.x,y:g.y});
      $('newCrew').hidden = !!crew.length;
      $('newCrew').textContent = 'Buy crew · £' + (crewPrice(g)*1e6).toLocaleString('en-GB');
      $('newCrew').onclick = () => send({type:'replaceCrew',gun:g.id});
      $('newTruck').hidden = !!v;
      $('newTruck').onclick = () => send({type:'replaceTruck',gun:g.id});
    }
    $('funds').textContent = '£' + fundsLeft(st, TEAM).toLocaleString('en-GB');
    const ks = selKeys(), gs = ks.map(k => groupOf(st, k));
    $('formCtl').hidden = !gs.length || gs.every(g => isVehicle(g));
    document.querySelectorAll('#formCtl button[data-form]').forEach(b => b.classList.toggle('on', gs.length > 0 && gs.every(g => g.formation === b.dataset.form)));
    const sq = ks.length === 1 && st.squads.find(q => q.id === parseInt(ks[0], 10));
    $('teamCtl').hidden = !(sq && sq.teams && sq.teams.length);
    document.querySelectorAll('#teamCtl button').forEach(b => b.classList.toggle('on', ks.length === 1 && ks[0] === String(parseInt(ks[0], 10)) + b.dataset.team));
    if (gs.length) $('tForm').textContent = 'Formation: ' + FORMATIONS[gs[0].formation];
    $('moveCtl').hidden = !gs.length; $('focusCtl').hidden = !gs.length || gs.every(g => g.kind === 'gun' || g.kind === 'truck' && !g.apc);
    { const tr = selTrucks(), carry = tr.filter(v => ridersOf(st, v).length); $('unloadCtl').hidden = !carry.length; $('rideState').textContent = carry.map(v => `${v.name}: ${ridersOf(st, v).length} of ${rearSeats(v)} seats taken`).join(' · ');
      const canRide = riders().length > 0 && mine().some(u => u.kind === 'truck'), inTruck = gs.filter(g => !isVehicle(g)).map(g => g.unitIds.map(id => st.units.find(u => u.id === id)).find(u => u && u.alive && u.ride)).filter(Boolean);
      $('boardCtl').hidden = !canRide && !inTruck.length; $('boardBtn').hidden = !canRide; $('boardState').textContent = inTruck.map(u => `in ${(st.units.find(v => v.id === u.ride) || {}).name || 'a truck'}`).join(' · '); }
    { const vehicles=selTrucks(), tr=vehicles.filter(t=>!t.apc); passengerControls(st,vehicles); $('supplyCtl').hidden = !tr.length;
      { const places = goToPlaces(st, TEAM), key = places.map(p => p.id).join('|');
        if ($('goToSel').dataset.key !== key) { $('goToSel').dataset.key = key; options($('goToSel'), [['', 'Go to…'], ...places.map(p => [p.id, p.name])], 'Nowhere to go'); }
        $('goToSel').disabled = !places.length || tr.every(t => t.trip || t.towGun || t.run || t.convoy); }
      const heli=tr.length===1 && tr[0].heli ? tr[0] : null;
      $('airPickupCtl').hidden=!heli;
      if (heli) {
        const crates=st.crates.filter(k=>k.team===TEAM && k.n>0 && !inUse(st,k));
        options($('airCrate'),crates.map(k=>[k.id,gridRef(map,k.x,k.y)+' · '+loadText(k)]),'No free crates');
        const busy=!!(heli.run || heli.trip || heli.order || heli.convoy || heli.alt>0);
        $('airPickup').disabled=busy || !crates.length || freeCrates(st,heli)<1;
        const guns=st.units.filter(g=>g.wpn==='l118' && canLiftGun(st,heli,g));
        options($('airGun'),guns.map(g=>[g.id,g.name+' · '+gridRef(map,g.x,g.y)]),
          freeCrates(st,heli)<1 || heli.slings?.length>=HELI.sling ? 'Slings full' : 'No available L118');
        $('liftGun').disabled=busy || !guns.length;
        $('dropGuns').hidden=!heli.slings?.length;
        $('dropGuns').disabled=busy;
      }
      $('dropCrate').disabled = !tr.some(v => !v.trip && !v.convoy && !v.towGun && !v.run && v.loads.length && (!v.heli || (!v.order && !v.alt)));
      $('resupplyBtn').disabled = !tr.some(v => !v.trip && !v.convoy && !v.towGun && !v.run && (v.heli ? freeCrates(st,v)>0 : rearSeats(v) - ridersOf(st, v).length >= TRUCK.crateSeats));
      document.querySelectorAll('#refillSlots .refillType').forEach((sel,i)=>{
        sel.hidden=!tr.some(v=>i<crateSlots(v));
      });
      if (tr.length) $('supplyState').textContent = tr.map(v => `${v.name}: ${cargoText(v)}${v.run ? ' · ' + runText(v) : ''}`).join(' · '); }
    { const eg = selEngineers(); $('engCtl').hidden = !eg.length;
      if (eg.length) { const wc = eg.map(([, g]) => engCrate(st, g, 'wire')).find(Boolean), mc = eg.map(([, g]) => engCrate(st, g, 'mines')).find(Boolean), job = eg.map(([, g]) => g.job).find(Boolean);
        const troops=mine().filter(u=>u.eng && eg.some(([,g])=>g.unitIds.includes(u.id)));
        const stock=k=>troops.reduce((n,u)=>n+(u[k]||0),0);
        $('wireBtn').hidden = !wc; $('minesBtn').hidden = !mc && !stock('mines');
        const jt = job ? (job.what==='hasco' ? 'Building a HASCO wall' : job.what==='shelter' ? 'Building an indirect fire shelter' : job.what === 'traps' ? 'Building tank traps' : job.what === 'sandbags' ? 'Building sandbag walls' : job.what === 'wire' ? `laying barbed wire: ${job.tasks.filter(t => t.s === 2).length} of ${job.tasks.length} lengths done` : `laying mines: ${job.tasks.filter(t => t.s === 2).length} of ${job.tasks.length} in`) : '';
        $('engState').textContent = [jt,stock('mines')+' carried mines · '+stock('c4')+' C4', wc || mc ? [wc && `${wc.n} supplies`, mc && `mine crate ${mc.n}`].filter(Boolean).join(', ') : `no supplies or mine crate within ${ENG.range} m (a truck can bring some: Resupply, Combat engineering)`].filter(Boolean).join(' · '); } }
    document.querySelectorAll('#artyCtl button[data-ammo]').forEach(b => b.classList.toggle('on', b.dataset.ammo === artyAmmo));
    { const gu = selGun(); $('artyCtl').hidden = !gu;
      if (gu) { document.querySelectorAll('#artyCtl button[data-rounds]').forEach(b => b.classList.toggle('on', +b.dataset.rounds === artyRounds)); $('ceaseBtn').hidden = !gu.mission; $('fireBtn').disabled = fundsLeft(st, TEAM) < SHELL_PRICE[artyAmmo];
        $('ceaseBtn').hidden = !selGuns().some(v => v.mission);
        $('artyState').textContent = selGuns().filter(v => v.mission).map(v => `${v.name}: ${v.mission.left} of ${v.mission.rounds} to go, ${!v.mission.spotter ? 'unobserved' : missionArea(v, v.mission).corrected ? 'observed' : 'awaiting first impact'}`).join(' · '); } }
    document.querySelectorAll('#moveCtl button').forEach(b => b.classList.toggle('on', gs.length > 0 && gs.every(g => (g.mode || 'normal') === b.dataset.mode)));
    const fo = gs.map(g => g.focus).find(Boolean); $('clearFocusBtn').hidden = !gs.some(g => g.focus || (g.teams || []).some(t => t.focus));
    { const men = gs.flatMap(g => g.unitIds).map(id => st.units.find(u => u.id === id)).filter(u => u && u.alive && !u.kind), n = men.reduce((a, u) => a + (u.smoke || 0) + (u.glSmoke || 0), 0);
      $('smokeBtn').hidden = !men.length; $('smokeLeft').textContent = men.length ? `${n} smoke grenade${n === 1 ? '' : 's'}` : ''; $('smokeBtn').disabled = !n; }
    $('focusState').textContent = fo ? (fo.zone ? (st.scenario.fire ? 'firing into the kill zone' : 'waiting for your order to fire') : fo.mode === 'watch' ? 'watching an area' : 'suppressing an area') : '';
    const label = k => { const sqq = st.squads.find(q => q.id === parseInt(k, 10)); const g = groupOf(st, k); return g === sqq ? sqq.name : `${sqq.name}: ${g.name} team`; };
    const head = ks.map(k => { const g = groupOf(st, k), gu = gunOfGroup(st, g); return g.apc ? `<b>${g.name}</b> · Armoured personnel carrier · driver + gunner` : g.kind === 'tank' ? `<b>${g.name}</b> · ${TANK.name} · crew of 4` : g.kind === 'truck' && st.units.find(u => u.id === g.unitIds[0])?.heli ? `<b>${g.name}</b> · ${HELI.name} · 2 pilots + 2 door gunners` : g.kind === 'truck' ? `<b>${g.name}</b> · ${TRUCK.name} · driver + cab soldier` : g.kind === 'gun' ? `<b>${g.name}</b> · ${artOf(gu).name} · ${g.unitIds.filter(id => { const u = st.units.find(v => v.id === id); return u && u.alive && u.kind === 'crew' && !u.driver; }).length} of ${g.unitIds.length - 1} crew`
      : `<b>${label(k)}</b>${g.kind === 'mortar' && gu ? ' · ' + artOf(gu).name : ''} · ${FORMATIONS[g.formation]} · ${g.unitIds.filter(id => st.units.find(u => u.id === id)?.alive).length} men`; }).join('<br>');
    const grouped = ks.length>1 && ks.length===selGuns().length;
    $('selection').innerHTML = grouped ? '<b>'+ks.length+' artillery sections selected</b>' :
      sel.length ? head + sel.map(u => {
      if (u.kind === 'tank') {
        const doing = !u.alive ? 'knocked out' : u.path.length ? `moving ${Math.round((u.speed || 0) * 3.6)} km/h` : u.targetId ? (u.reactLeft > 0 || Math.abs(Math.atan2(Math.sin((u.turretGoal ?? 0) - u.turret), Math.cos((u.turretGoal ?? 0) - u.turret))) > 0.05 ? 'turret turning onto target' : 'firing') : u.supActive ? 'suppressing' : 'holding';
        return `<div class="u" title="${TANK.name}"><span>${u.name} <small style="color:#666">${TANK.name}</small></span><span class="hp"><i style="width:${u.hp}%"></i></span></div>`
          + `<div class="ud">120 mm ${u.shells} · M240 ${u.ammo} · ${doing}</div>`;
      }
      if (u.kind === 'truck') {
        if (u.apc) {
          const status=!u.alive?'destroyed':u.supActive?'suppressing':u.targetId?'engaging':u.path.length?'moving':'holding';
          return `<div class="u"><span>${u.name} · M2 HMG</span><span class="hp"><i style="width:${u.hp}%"></i></span></div>
            <div class="ud">${ridersOf(st,u).length}/${rearSeats(u)} seated · ${u.ammo} rounds · ${status}</div>`;
        }
        if (u.heli) { const doing = !u.alive ? 'destroyed' : u.run ? runText(u) : aloft(u) ? (u.path.length ? 'flying' : 'landing') : u.order ? 'taking off' : 'landed';
          return `<div class="u" title="${HELI.name}"><span>${u.name} <small style="color:#666">CH-47 Chinook</small></span><span class="hp"><i style="width:${u.hp}%"></i></span></div>`
            + `<div class="ud">${cargoText(u)} · ${doing}</div>`; }
        const doing = !u.alive ? 'destroyed' : u.towGun ? `assigned to ${st.units.find(g => g.id === u.towGun).name}` : u.run ? runText(u) : u.path.length ? `driving, ${Math.round((u.speed || 0) * 3.6)} km/h` : 'parked';
        return `<div class="u" title="${TRUCK.name}"><span>${u.name} <small style="color:#666">M1083 MTV</small></span><span class="hp"><i style="width:${u.hp}%"></i></span></div>`
          + `<div class="ud">${cargoText(u)} · ${doing}</div>`;
      }
      if (u.kind === 'gun') {
        if (u.wpn === 'cram') {
          const status = !u.alive ? 'Destroyed' : u.towTruck ? 'Moving by truck' : u.deploy !== 'ready' ? 'Setting up'
            : !u.shells ? 'Needs C-RAM crate' : crewWork(st, u) ? 'Active' : 'Waiting for crew';
          return '<div class="ud">' + status + ' · ' + u.shells + '/' + CRAM.capacity + ' charges · ' + (u.stopped || 0) +
            ' stopped<br>Game radius ' + CRAM.radius + ' m · Includes dedicated transport</div>';
        }
        const A = artOf(u), what = u.carried ? 'mortar' : 'gun';
        const doing = !u.alive ? 'knocked out' : u.lift ? 'aboard Chinook' : u.deploy === 'carried' ? 'carried by the section' : u.deploy === 'limbering' ? (u.deployT > 0 ? `hitching up the ${what} (${Math.ceil(u.deployT)} s)` : 'crew climbing in') : u.towTruck && u.deploy !== 'towing' ? 'waiting for truck' : u.path.length ? `towing, ${Math.round((u.speed || 0) * 3.6)} km/h` : u.deploy === 'emplacing' ? `setting up the ${what} (${Math.ceil(A.emplace - u.deployT)} s)`
          : u.mission ? (u.mission.laid ? `firing (${u.mission.left} to go)` : `laying the ${what}`) + (u.mission.spotter ? `, watched by ${u.mission.spotter}` : ', unobserved (wide spread)') : u.deploy === 'ready' ? 'ready to fire' : 'unpacking';
        return `<div class="u" title="${A.name}"><span>${u.name} <small style="color:#666">${A.short}${u.towTruck ? ' + ' + st.units.find(t => t.id === u.towTruck).name : ''}</small></span><span class="hp"><i style="width:${u.hp}%"></i></span></div>`
          + `<div class="ud">ready at the ${what}: HE ${u.shells}, smoke ${u.smokeShells || 0}${u.smokeReserve?' (+'+u.smokeReserve+' reserve)':''} · ${doing}${(() => { const [gx, gy] = gunSpot(u), cs = (st.crates || []).filter(c => ['he', 'smoke'].includes(c.ammo) && (c.cal || 'l118') === (u.wpn || 'l118') && Math.hypot(c.x - gx, c.y - gy) <= SUPPLY.crateRange); return cs.length ? ' · crates: ' + cs.map(c => `${c.n} ${c.ammo === 'he' ? 'HE' : 'smoke'}`).join(', ') : ' · no crate nearby'; })()}</div>`;
      }
      const bd = u.building != null && map.buildings[u.building];
      const where = bd ? `in ${bd.name || bd.type.replace(/_/g, ' ')}, ${u.floor ? 'floor ' + u.floor : 'ground floor'}` : '';
      const doing = !u.alive ? 'dead' : u.door ? `${u.door > 0 ? 'right' : 'left'} door gun` : u.driver && st.units.find(v => v.id === u.vehicle)?.heli ? 'at the controls' : u.driver ? 'at the wheel' : u.cab ? 'in the cab' : u.ride ? `riding in ${(st.units.find(v => v.id === u.ride) || {}).name || 'a truck'}` : u.board ? 'going to the truck' : u.mounted ? 'riding in the truck' : u.broken ? 'BROKEN, fleeing' : u.stairsLeft > 0 ? 'on the stairs' : u.hiding ? 'down behind the wall' : u.ducked ? 'reloading in cover' : u.sup >= 65 ? 'pinned down' : u.path.length ? 'moving' : u.targetId ? 'firing' : u.atGun ? (u.tag === 'M' ? 'at the mortar' : 'working the gun') : 'holding';
      const pat = u.treat != null && st.units.find(v => v.id === u.treat);
      const doing2 = u.casualty ? (u.casualty.phase==='down' ? inScenario ? 'Down, out of the fight' : 'Incapacitated · '+Math.max(0,Math.ceil(u.casualty.until-st.time))+' s' :
        ({carry:'On stretcher',waiting:'Awaiting pickup',aboard:'Returning to base'})[u.casualty.phase])
        : u.evac ? (u.carrying?'Carrying stretcher':u.focus?.medical?'Covering medics':'Collecting casualty')
        : u.demolition ? 'Breaching HASCO wall'
        : u.alive && u.collect ? 'Collecting ammo · '+Math.ceil(u.collect.until-st.time)+' s'
        : u.alive && u.reloadUntil>st.time ? 'RELOADING · '+Math.ceil(u.reloadUntil-st.time)+' s'
        : u.alive && u.order?.watching ? 'Watching objective'
        : u.alive && u.order?.withdrawal ? 'Withdrawing'
        : u.alive && u.shelter ? 'Taking cover · ' + Math.ceil(u.shelter.until - st.time) + ' s'
        : u.alive && u.hide ? 'Taking cover · Tank'
        : u.alive && u.reaction ? (u.reaction.armour?'Taking cover · Tank':'Taking cover · Under fire')
        : u.alive && u.onStep ? 'HASCO firing step'
        : u.alive && u.climbing ? 'Climbing wall'
        : u.alive && u.response ? (u.response.mode==='cover'?'Team taking cover':'Team returning fire')
        : u.alive && u.areaUntil>st.time ? 'Suppressing last contact'
        : u.alive && u.pressure>=.5 ? 'Under heavy fire'
        : u.alive && u.contact?.until>st.time && st.time-u.lastShot<2 ? 'Returning fire'
        : u.alive && u.breach ? 'Opening wall · ' + Math.ceil(u.breach.left) + ' s'
        : u.alive && u.runner ? (u.runner.carry ? 'Returning with supplies' : 'Fetching supplies') : u.fetch ? (u.fetch.n ? `carrying ${u.fetch.n} rounds back` : 'fetching rounds from the crate') : pat && u.alive ? (u.path.length ? `going to treat ${pat.name}` : `treating ${pat.name} (${Math.round(pat.hp)} hp)`) : doing;
      const W = WEAPONS[u.weapon], short = ({ carbine: 'M4A1', m249: 'M249', m240: 'M240', door: 'HMG', dmr: 'M110A1', sniper: 'M2010', rifle: 'Rifle', lmg: 'LMG', smg: 'SMG' }[u.weapon] || W.name) + (u.at ? ` · ${AT[u.at.kind].short} ${u.at.n}` : '') + (u.glHe != null ? ` · ${GL.name} ${u.glHe} HE, ${u.glSmoke} smoke` : '');
      const stress = u.sup > 10 || u.morale < 60 ? ` · morale ${Math.round(u.morale)} · supp ${Math.round(u.sup)}` : '';
      return `<div class="u" title="${W.name}"><span>${u.fireteam ? `<i class="ft">${u.fireteam}</i> ` : ''}${u.name} <small style="color:#666">${u.role || ''}</small></span><span class="hp"><i style="width:${u.hp}%"></i></span></div>`
        + `<div class="ud">${short} ${u.ammo}${u.mag!=null ? " · "+u.mag+" loaded" : ""} · ${u.frags} frag · ${u.smoke} smoke · ${doing2}${where ? ' · ' + where : ''}${stress}</div>`;
    }).join('') : 'No squad selected. Click a soldier to select his section; click him again for just his fire team.';
    $('stopBtn').hidden = !sel.length;
    $('panel').classList.toggle('empty', !sel.length && !all && !focusPlace);
    if (inScenario) { document.body.classList.toggle('picked', sel.length > 0); document.body.classList.toggle('placing', !!focusPlace); }
    $('selection').classList.toggle('empty', !sel.length);
  }

  let last = performance.now(), panelT = 0, lastLog = 0;
  function frame(now) {
    const dt = (now - last) / 1000; last = now;
    const st = server.update(dt);
    syncTraps(terrain,st.traps); syncBarriers(terrain,st);
    if (drone.update(st)) {
      keys.clear(); panelT=0; visT=0;
      requestAnimationFrame(frame);
      return;
    }
    const pan = 300 / R.cam.zoom * dt;
    if (keys.has('w') || keys.has('arrowup')) R.cam.y -= pan; if (keys.has('s') || keys.has('arrowdown')) R.cam.y += pan;
    if (keys.has('a') || keys.has('arrowleft')) R.cam.x -= pan; if (keys.has('d') || keys.has('arrowright')) R.cam.x += pan;
    if ((visT -= dt) <= 0) { visible = visibleEnemies(st, terrain, TEAM); for (const u of st.units) if (!u.alive && visible.has(u.id)) seenDead.add(u.id); visT = 0.25; }
    const liveVisible = new Set([...visible].filter(id => st.units.find(u => u.id === id)?.alive));
    tracks.update(st.units, u => u.team === TEAM || liveVisible.has(u.id));
    const marks = edit ? [{ ...markerOf(edit.key, edit.over), active: true, bad: !!(edit.route && !edit.route.ok) }, ...selectedMarkers().filter(m => m.key !== edit.key)] : preview ? preview.map(m => ({ ...m, active: true })) : selectedMarkers();
    const fm = focusMarks();
    if (focusDrag && !drawingZone()) {
      const eligible = focusPlace === 'fire' ? gunsInRange(focusDrag.x,focusDrag.y) : [];
      const fire = focusPlace === 'fire' && (eligible[0] || selGun());
      const spotter = fire ? spotterAt(focusDrag.x, focusDrag.y) : null, gc = fire ? gunSpot(fire) : null;
      const area = fire ? missionArea(fire, { ...focusDrag, spotter }) : {};
      fm.push({ ...focusDrag, r:focusPlace==='passengers'?6:focusDrag.r, mode: focusPlace, sel: true, c: gc, spotter, ...area, n: focusPlace === 'fire' ? artyRounds * eligible.length : focusPlace === 'smoke' ? (focusDrag.r <= 5 ? 1 : focusDrag.r < 14 ? 2 : 3) : 0,
        bad: focusPlace === 'smoke' ? !smokeReach(focusDrag.x, focusDrag.y) : focusPlace === 'fire' ? !eligible.length : false, danger: !!fire && dangerClose(focusDrag.x, focusDrag.y, area.spread) }); }
    for (const v of selTrucks()) if (v.trip?.drop) fm.push({...v.trip.drop,mode:'passengers',sel:true,r:6});
    if (focusDrag && focusPlace === 'supply') { const f = fm[fm.length - 1]; f.n = 0; f.ammo = supplyAmmo; f.bad = !dropOk(focusDrag.x, focusDrag.y); }
    const throwRings = focusPlace === 'smoke' ? smokers().map(u => [u.x, u.y, u.glSmoke > 0 ? GL.range : SMOKE.range]) : focusPlace === 'fire' ? selGuns().map(u => [...gunSpot(u), artOf(u).minRange]) : focusPlace === 'supply' && !freeDrop(supplyAmmo) ? myGunSpots().map(p => [...p, SUPPLY.dropRange]) : [];
    R.draw(st, { planning:plans.view(), logistics:plans.routesShown(), tracks: tracks.segs, selected, visible: liveVisible, hoverBuilding, house, box, team: TEAM, seenDead, contours, grid, marks: marks.filter(m => m && m.slots), pins: pins(), cones: inScenario ? [] : cones(), sectors: inScenario && !st.scenario.guide ? sectors() : [], zones: [...zones().map(z => ({ ...z, edit: zoneOpen() })), ...(focusDrag && drawingZone() ? [zoneDrawn(focusDrag)].filter(Boolean) : [])], focus: fm, throwRings, smokeR: SMOKE.range, smoke: (st.smoke || []).map(c => smokeCloud(c, st.time)).filter(k => k.d > 0), routes: tankRoutes().map(rt => ({ ...rt, dots: routeDots(rt) })), ...M.view(),
      drawLine: drawLine && drawLine.length ? { pts: drawLine, what: focusPlace, bad: drawLine.length > 1 && !lineOk(terrain, drawLine), len: lineLength(drawLine) } : null,
      jobs: mySquads().flatMap(sq => [sq, ...(sq.teams || [])]).filter(g => g.job).map(g => g.job) });
    orders.draw(st);
    playEffects(st);
    if ((panelT -= dt) <= 0) { updatePanel(); M.update(); plans.update(); updateInvasion(st); scenarioBar?.(st); panelT = 0.2; }
    const m = Math.floor(st.time / 60), s = Math.floor(st.time % 60);
    $('clock').textContent = `${m}:${String(s).padStart(2, '0')}`;
    $('pauseBtn').classList.toggle('paused', !!st.paused);
    if (st.winner && !mode.scenario && $('phoneTray').contains($('status'))) {
      $('status').classList.add('result');
      $('topbar').append($('status'));
    }
    $('pauseBtn').textContent = (st.paused ? 'Resume' : 'Pause') + KEYS(' (Space)');
    document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', +x.dataset.speed === server.speed));
    $('status').textContent = st.winner ? (st.winner === TEAM ? 'Victory' : 'Defeat') + (st.winReason ? `: ${st.winReason}` : st.winner === TEAM ? ': area cleared' : '') : st.paused ? (M.view().rally && !mine().length ? TEAM === 'red' ? 'PAUSED · Place your HQ and rally posts, then buy' : firstObjectiveSetup(st,TEAM,0) ? 'PAUSED · Deploy at Objective 1 or the army base' : 'PAUSED · Buy at the army base, then resume' : (TOUCH ? 'PAUSED · Tap the top left button to resume' : 'PAUSED: give orders, then press Space')) : `Enemies spotted: ${liveVisible.size}`;
    if (st.log.length !== lastLog) { lastLog = st.log.length; $('log').innerHTML = teamLog(st,TEAM).slice(-5).map(l => `${Math.floor(l.t / 60)}:${String(Math.floor(l.t % 60)).padStart(2, '0')} ${esc(l.msg)}`).join('<br>'); }
    requestAnimationFrame(frame);
  }
  setupPhone(M, plans, orders, showObjectives);
  if (!server.state.invasion?.prep && !mode.scenario) send({ type: 'pause', paused: true });
  requestAnimationFrame(frame);
}
// The instructions (desktop: top right; touch: under the attribution) fold down to one small button, remembered.
function foldable(id, title) {
  const el = $(id); if (!el) return; $('helpSlot').append(el);
  const body = document.createElement('div'); body.className = 'fold-body'; while (el.firstChild) body.appendChild(el.firstChild);
  const btn = document.createElement('button'); btn.className = 'fold-btn'; el.append(btn, body);
  const key = 'lf-fold-' + id, set = f => { el.classList.toggle('folded', f); btn.textContent = f ? title + ' ▸' : 'Hide ' + title.toLowerCase() + ' ▾'; try { localStorage.setItem(key, f ? '1' : '0'); } catch {} };
  let f = id === 'touchHelp'; try { const saved = localStorage.getItem(key); if (saved != null) f = saved === '1'; } catch {}
  set(f); btn.onclick = e => { e.stopPropagation(); set(!el.classList.contains('folded')); };
}
// Dec 18 (Yusuf): no Instructions button; the help text stays in the page source and README only.
for (const id of ['help', 'touchHelp']) $(id)?.remove();
start();
