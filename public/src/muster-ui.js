// Both sides use the same on-map shop with different deployment locations.
import { attacking, openingDeployment, openingPins, roadPin, captured, baseAt, supplySites } from './sim/attack.js';
import { inNoEntry } from './sim/invasion.js';
import { firstObjectiveSetup } from './sim/setup.js';
import { idleTruck } from './sim/operations.js';
import { supplyOptions, options } from './planner.js';
import { CATALOGUE, MAX_EACH, DEFAULT_ARMY, RALLY, musterOf, musterPoints as mPoints, musterLeft as mLeft, musterBought as mBought } from './sim/game.js';
import { bridgeAt } from './sim/bridges.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => '£' + v.toLocaleString('en-GB', { maximumFractionDigits: 4 }) + 'M';

export function setupMuster({ server, team, map, terrain, R, send, cancelFocus }) {
  const $ = id => document.getElementById(id);
  const st = () => server.state;
  const on = () => !!musterOf(st(), team);
  const attack = attacking(st(),team), ctx = {map,terrain};
  const initial = () => attack && openingDeployment(st());
  const suggestions = initial() ? openingPins(st(),ctx).map((p,i) =>
    ({...p,id:'road-'+i,road:true,name:'Deploy here'})) : [];
  let custom = null, site = -1, previousCount = 0, warning = '';
  function musterPoints(s) {
    const pts = mPoints(s,team);
    if (initial()) {
      if (custom) pts.push(custom);
      for (const q of suggestions) if (!custom || Math.hypot(q.x-custom.x,q.y-custom.y)*R.cam.zoom>125) pts.push(q);
    }
    return pts;
  }
  const musterLeft = s => mLeft(s, team), musterBought = (s, id) => mBought(s, id, team);   // this page's side
  let placing = false, at = null, bridge = null;
  const el = $('muster'), card = $('bridgeCard');

  // --- the deploy panel ---
  const sections = [...new Set(CATALOGUE.map(c => c.section))];
  el.innerHTML = `<header><b>Deploy</b> <span class="money">Money <b id="mLeft"></b></span><button id="mFold" title="Hide or show">▾</button></header>
    <div class="body"><div class="row"><button id="mPlace"></button><button id="mFirst" hidden>Deploy at Objective 1</button><button id="mQuick">Quick start at the base</button></div>
    <p id="mHint"></p>
    <div id="mForward" hidden>
      <label>Captured objective<select id="mSite"></select></label>
      <button id="mBase">Place army base</button>
      <details id="mSupply"><summary>Collect supplies</summary>
        <p>Send an idle truck to the objective. It will load one crate and wait there.</p>
        <label>Crate<select id="mStock"></select></label>
        <label>Truck<select id="mTruck"></select></label>
        <button id="mCollect">Send truck</button>
        <div id="mCollectStatus"></div>
      </details>
    </div>
    <div id="mShop" hidden><div class="at"><b id="mAt"></b><button id="mRemove">Remove post</button><button id="mClose">Close</button></div>
      <div class="list">${sections.map(sec => `<h3>${esc(sec)}</h3>` + CATALOGUE.filter(c => c.section === sec).map(c => `<div class="item" data-id="${c.id}">
        <span class="nm">${esc(c.name)}<span class="cost">${money(c.cost)}</span></span><button data-buy="${c.id}">Buy</button>
        <small>${c.men} ${c.men === 1 ? 'man' : 'men'}. ${esc(c.desc)} <em></em></small></div>`).join('')).join('')}</div></div></div>`;
  const touch = () => matchMedia('(pointer: coarse)').matches;
  const point = () => at && musterPoints(st()).find(q => q.id === at);
  const reveal = () => { el.classList.remove('folded'); $('mFold').textContent='▾'; showBridge(null); };
  const focus = (p,zoom) => {
    R.cam.zoom=zoom;
    R.cam.x=p.x-Math.min(innerWidth*0.19,el.offsetWidth/2)/zoom;
    R.cam.y=p.y-50/zoom;
  };
  function focusSite(o) {
    const xs=o.poly.map(p=>p[0]), ys=o.poly.map(p=>p[1]);
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    focus({x:(x0+x1)/2,y:(y0+y1)/2},Math.max(0.28,Math.min(2.2,
      (innerWidth-el.offsetWidth-32)/(x1-x0+230),innerHeight*0.58/(y1-y0+230))));
  }
  options($('mStock'),supplyOptions());
  function attackerPanel(s) {
    const start=initial(), cur=s.inv.cur;
    if (!start && placing==='road') placing=false;
    if (cur!==previousCount) {
      site=cur-1; previousCount=cur; placing=false; warning='';
    }
    const base=baseAt(s,site);
    if (placing==='base' && base) { placing=false; at=base.id; warning=''; }
    const pick=$('mPlace');
    pick.disabled=false; pick.classList.toggle('on', placing==='road');
    pick.textContent = start ? placing==='road' ? 'Cancel road pick' : 'Pick another road' : 'Morecambe HQ';
    $('mQuick').hidden = !start || s.units.some(u=>u.team===team);
    $('mQuick').textContent = 'Quick start here';
    $('mForward').hidden = !cur;
    $('mHint').textContent = warning || (placing==='base' ? 'Tap a road inside the shaded area, up to 100 m from the objective.'
      : placing==='road' ? 'Tap a road in the blue protected area to move the deployment pin.'
      : start ? 'Tap Deploy here on a protected road. You can split your force between roads until play starts.'
      : cur ? 'Choose a captured objective for reinforcements. Trucks collect supplies at the objective.'
      : 'Capture an objective to unlock a new army base and supply pickup.');
    if (!cur) return;
    const sites=supplySites(s,team);
    options($('mSite'),sites.map(q=>[q.zone,(q.zone+1)+' · '+q.name]),'No pickup');
    $('mSite').value=String(site);
    $('mBase').textContent=base ? 'Buy at army base '+base.n : placing==='base' ? 'Cancel placement' : 'Place army base';
    $('mBase').classList.toggle('on',placing==='base');
    const idle=s.units.filter(t=>idleTruck(s,t,team) && t.loads.length<3);
    options($('mTruck'),idle.map(t=>[t.id,t.name+' · '+(3-t.loads.length)+' free slots']),'No idle truck with space');
    $('mCollect').disabled=!idle.length;
    $('mCollectStatus').textContent=s.units.filter(t=>t.alive && t.team===team && t.run?.collect && t.run.pickup.zone===site)
      .map(t=>t.name+(t.run.phase==='loading'?' · Loading':' · On the way')).join(' / ');
  }
  const update = () => {
    if (!on()) { el.hidden = true; return; }
    el.hidden = false;
    const m = musterOf(st(), team), left = musterLeft(st());
    if (attack) attackerPanel(st());
    const p = point(); if (at && !p) at = null;
    $('mLeft').textContent = money(left);
    if (!attack) $('mQuick').hidden = st().units.some(u => u.team === team);
    if (!st().invasion) {
      $('mPlace').textContent = placing ? 'Done placing posts' : `Place rally posts (${m.posts.length} of ${RALLY.max})`;
      $('mPlace').classList.toggle('on', placing); $('mPlace').disabled = !placing && m.posts.length >= RALLY.max;
      $('mHint').textContent = placing ? `${touch() ? 'Tap' : 'Click'} a road to put a convoy rally post there (${RALLY.max - m.posts.length} left). ${touch() ? 'Tap' : 'Click'} a post again to select it.`
        : p ? `Buy for ${p.base ? 'the supply base' : p.name}: each one arrives in a column along the road, its head at the ${p.base ? 'base' : 'post'}.`
        : `${touch() ? 'Tap' : 'Click'} the supply base or a rally post (flags) to buy troops there. Then press ${touch() ? 'Pause / Go' : 'Space'} to start. ${touch() ? 'Tap' : 'Click'} a bridge to see what can cross it.`;
    }
    $('mFirst').hidden = !firstObjectiveSetup(st(),team,0);
    if (team === 'blue' && st().invasion) {
      $('mPlace').textContent = 'Buy at army base'; $('mPlace').disabled = false;
      $('mHint').textContent = $('mFirst').hidden
        ? 'New units arrive at the army base. Tap an objective to plan or request a delivery.'
        : 'Before play, deploy at Objective 1 and draw paid defences. Trucks collect ammunition at the warehouse.';
    }
    $('mShop').hidden = !p;
    if (p) { $('mAt').textContent = p.name; $('mRemove').hidden = attack || !!p.base;
      for (const it of el.querySelectorAll('.item')) { const c = CATALOGUE.find(x => x.id === it.dataset.id), n = musterBought(st(), c.id), b = it.querySelector('button');
        b.disabled = n >= MAX_EACH || c.cost > left + 1e-9; it.querySelector('em').textContent = n ? `(${n} on the map${n >= MAX_EACH ? ', the most allowed at once' : ''})` : ''; } }
  };
  function cancelPlacement() { placing=false; warning=''; update(); }
  function objective(index) {
    if (!attack) return false;
    cancelPlacement(); at=null;
    if (!captured(st(),index)) return false;
    reveal(); site=index; update(); focusSite(st().invasion.objectives[index]);
    return true;
  }
  $('mSite').onchange = () => objective(+$('mSite').value);
  $('mBase').onclick = () => {
    cancelFocus(); warning=''; at=null;
    const base=baseAt(st(),site);
    if (base) { at=base.id; placing=false; focus(base,1.5); }
    else {
      placing=placing==='base' ? false : 'base';
      if (placing) focusSite(st().invasion.objectives[site]);
    }
    $('mSupply').open=false; update();
  };
  $('mCollect').onclick = () => {
    const [cal,ammo]=$('mStock').value.split('/');
    send({type:'collectSupplies',zone:site,truck:+$('mTruck').value,cal,ammo});
  };
  $('mSupply').ontoggle = () => {
    if (!$('mSupply').open) return;
    at=null; cancelPlacement(); focusSite(st().invasion.objectives[site]);
  };
  $('mFirst').onclick = () => {
    at=null; update();
    document.querySelector('[data-obj="0"]')?.click();
  };
  $('mPlace').onclick = () => {
    if (attack) {
      cancelFocus(); warning=''; at=null;
      if (initial()) {
        placing=placing==='road' ? false : 'road';
        if (placing && !inNoEntry(st(),ctx,R.cam.x,R.cam.y)) focus(custom || suggestions[0] || st().sides[team].base,0.8);
      } else { placing=false; at='base'; focus(point(),1); $('mSupply').open=false; }
      update(); return;
    }
    if (team === 'blue' && st().invasion) {
      at = 'base'; const p = point(); R.cam.x = p.x; R.cam.y = p.y; R.cam.zoom = 1; update(); return;
    }
    placing = !placing; if (placing) at = null; update(); };
  function buy(p,item) {
    if (!p) return;
    const location = p.road ? {at:'road', x:p.x,y:p.y} : {at:p.id};
    send({type:'buy',item,...location});
  }
  $('mQuick').onclick = () => {
    const p = point() || (initial() && (custom || suggestions[0])) || musterPoints(st())[0];
    if (!p) return;
    for (const [id,n] of Object.entries(DEFAULT_ARMY)) for (let k=0;k<n;k++) buy(p,id);
    at=p.id; placing=false; setTimeout(update,50);
  };
  $('mClose').onclick = () => { at = null; update(); };
  $('mRemove').onclick = () => { if (at && at !== 'base') send({ type: 'removePost', id: at }); at = null; setTimeout(update, 50); };
  $('mFold').onclick = () => { el.classList.toggle('folded'); $('mFold').textContent = el.classList.contains('folded') ? '▸' : '▾'; };
  el.addEventListener('click', e => { const b = e.target.closest('button[data-buy]'); if (!b || !at) return; buy(point(),b.dataset.buy); setTimeout(update, 50); });

  // --- the bridge card ---
  const showBridge = b => { bridge = b; if (!b) { card.hidden = true; return; }
    card.innerHTML = `<button class="x" aria-label="close">×</button><b>${esc(b.name)}</b><div>${esc(b.what)}${b.crosses ? ` over ${esc(b.crosses)}` : ''}</div>
      <div>About ${b.length} m long</div><div class="takes ${b.infantryOnly ? 'inf' : 'any'}">${esc(b.takes)}</div>`;
    card.querySelector('.x').onclick = () => showBridge(null); card.hidden = false; };

  // A tap / click on the map that nothing else used. True if it was for the deploy panel or a bridge.
  const pointAt = (sx, sy) => { let best = null, bd = 24;
    for (const q of musterPoints(st())) { const [px, py] = R.worldToScreen(q.x, q.y);
      if (q.road || q.zone!=null) {
        if (Math.hypot(px-sx,py-sy)<10 || (Math.abs(px-sx)<55 && sy-py>9 && sy-py<50)) return q;
        continue;
      }
      const d = Math.min(Math.hypot(px - sx, py - sy), Math.hypot(px + 6 - sx, py - 18 - sy)); if (d < bd) { bd = d; best = q; } }
    return best; };
  const tap = (wx, wy, sx, sy) => {
    if (on()) {
      if (attack && placing) {
        const p=roadPin(st(),ctx,wx,wy,placing==='base' ? site : null);
        if (!p) {
          warning=placing==='base' ? 'Choose a road in the shaded area within 100 m of the objective.' : 'Choose a road inside the blue protected area.';
          update(); return true;
        }
        warning='';
        if (placing==='base') send({type:'armyBase',zone:site,x:wx,y:wy});
        else { custom={...p,id:'chosen',road:true,name:'Deploy here'}; at=custom.id; placing=false; }
        reveal(); update(); return true;
      }
      const q = pointAt(sx, sy);
      if (q) {
        at=q.id; placing=false; reveal(); warning='';
        if (q.zone!=null) site=q.zone;
        $('mSupply').open=false; update(); return true;
      }
      if (placing) { send({ type: 'rallyPost', x: wx, y: wy }); setTimeout(() => { if (musterOf(st(), team).posts.length >= RALLY.max) placing = false; update(); }, 50); return true; }
    }
    const b = bridgeAt(map, wx, wy, Math.max(3, 10 / R.cam.zoom));
    if (b) { showBridge(bridge && bridge.id === b.id ? null : b); return true; }
    if (bridge) { showBridge(null); return true; }
    if (on() && at) { at = null; update(); return true; }
    return false;
  };
  // A tap on a flag wins over the soldiers standing at it.
  const flagAt = (sx, sy) => on() && !!pointAt(sx, sy);
  // What the renderer draws: the rally posts and base (the open one highlighted) and the bridge on the card.
  const view = () => ({ rally: on() ? { points:musterPoints(st()), at, placing,
    area:placing==='base' ? st().invasion.objectives[site] : null,
    pickups:attack ? supplySites(st(),team) : [] } : null, bridge: bridge ? bridge.lines : null });
  update();
  if (initial() && suggestions.length) focus(suggestions[0],Math.max(0.75,Math.min(1.15,innerWidth/1320)));
  const fold = () => { el.classList.add('folded'); $('mFold').textContent='▸'; };
  return { tap, flagAt, view, update, fold, objective, cancelPlacement, placing: () => placing && on() };
}
