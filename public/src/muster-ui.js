import { focusPhone } from './phone.js';
// Both sides use the same on-map shop with different deployment locations.
import { attacking, openingDeployment, roadPin, captured, baseAt, supplySites } from './sim/attack.js';
import { inRally, inNoPlayer } from './sim/invasion.js';
import { firstObjectiveSetup } from './sim/setup.js';
import { idleTruck } from './sim/operations.js';
import { supplyOptions, options } from './planner.js';
import { CATALOGUE, MAX_EACH, DEFAULT_ARMY, RALLY, musterOf, musterPoints as mPoints, musterLeft as mLeft, musterBought as mBought } from './sim/game.js';
import { bridgeAt } from './sim/bridges.js';
import { OBJECTIVE_LIMIT } from './sim/capacity.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => '£' + v.toLocaleString('en-GB', { maximumFractionDigits: 4 }) + 'M';

export function setupMuster({ server, team, map, terrain, R, send, cancelFocus }) {
  const $ = id => document.getElementById(id);
  const st = () => server.state;
  const on = () => !!musterOf(st(), team);
  const attack = attacking(st(),team), ctx = {map,terrain};
  const initial = () => attack && openingDeployment(st());
  // Dec 17 (Yusuf): the attackers place their own HQ (until play starts) and rally posts anywhere in the blue zone;
  // no more suggested deployment pins on the map.
  let site = -1, previousCount = 0, warning = '';
  const musterPoints = s => mPoints(s,team);
  const blueZone = (x,y) => inRally(st(),ctx,x,y) && !inNoPlayer(st(),ctx,x,y);
  const musterLeft = s => mLeft(s, team), musterBought = (s, id) => mBought(s, id, team);   // this page's side
  let placing = false, at = null, bridge = null;
  const el = $('muster'), card = $('bridgeCard');

  // --- the deploy panel ---
  const sections = [...new Set(CATALOGUE.map(c => c.section))];
  el.innerHTML = `<header><b>Deploy</b> <span class="money">Money <b id="mLeft"></b></span><button id="mFold" title="Hide or show">▾</button></header>
    <div class="body"><div class="row"><button id="mHQ" hidden></button><button id="mPlace"></button><button id="mFirst" hidden>Deploy at Objective 1</button><button id="mQuick">Quick start at the base</button></div>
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
    <div id="mShop" hidden><div class="at"><b id="mAt"></b><button id="mAssault" hidden>Plan assault</button><button id="mRemove">Remove post</button><button id="mClose">Close</button></div>
      <div class="list">${sections.map(sec => `<h3>${esc(sec)}</h3>` + CATALOGUE.filter(c => c.section === sec && (!c.attackerOnly || attack)).map(c => `<div class="item" data-id="${c.id}">
        <span class="nm">${esc(c.name)}<span class="cost">${money(c.cost)}</span></span><button data-buy="${c.id}">Buy</button>
        <small>${c.men} ${c.men === 1 ? 'man' : 'men'}. ${esc(c.desc)} <em></em></small></div>`).join('')).join('')}</div></div></div>`;
  const phone = document.body.classList.contains('phone');
  function setFolded(folded) {
    el.classList.toggle('folded', folded);
    $('mFold').setAttribute('aria-expanded', String(!folded));
    $('mFold').textContent = phone ? 'Deploy' : folded ? '▸' : '▾';
  }
  setFolded(!attack || phone);
  const touch = () => matchMedia('(pointer: coarse)').matches;
  const point = () => at && musterPoints(st()).find(q => q.id === at);
  const reveal = () => { setFolded(false); showBridge(null); };
  const focus = (p,zoom) => {
    if (focusPhone(R.cam, el.querySelector('.body'), p.x, p.y, 1, 1, zoom)) return;
    R.cam.zoom=zoom;
    R.cam.x=p.x-Math.min(innerWidth*0.19,el.offsetWidth/2)/zoom;
    R.cam.y=p.y-50/zoom;
  };
  function focusSite(o) {
    const xs=o.poly.map(p=>p[0]), ys=o.poly.map(p=>p[1]);
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    if (focusPhone(R.cam, el.querySelector('.body'), (x0+x1)/2, (y0+y1)/2, x1-x0+230, y1-y0+230, 2.2)) return;
    focus({x:(x0+x1)/2,y:(y0+y1)/2},Math.max(0.28,Math.min(2.2,
      (innerWidth-el.offsetWidth-32)/(x1-x0+230),innerHeight*0.58/(y1-y0+230))));
  }
  options($('mStock'),supplyOptions());
  function attackerPanel(s) {
    const start=initial(), cur=s.inv.cur;
    if (!start && placing==='hq') placing=false;
    if (cur!==previousCount) {
      site=cur-1; previousCount=cur; placing=false; warning='';
    }
    const base=baseAt(s,site);
    if (placing==='base' && base) { placing=false; at=base.id; warning=''; }
    const posts=musterOf(s,team).posts.filter(q=>q.zone==null).length, pick=$('mPlace'), hq=$('mHQ');
    pick.textContent = placing===true ? 'Done placing posts' : `Place rally posts (${posts} of ${RALLY.max})`;
    pick.classList.toggle('on', placing===true); pick.disabled = placing!==true && posts>=RALLY.max;
    hq.hidden = !start; hq.textContent = placing==='hq' ? 'Cancel HQ move' : 'Move HQ'; hq.classList.toggle('on', placing==='hq');
    $('mQuick').hidden = !start || s.units.some(u=>u.team===team);
    $('mQuick').textContent = 'Quick start here';
    $('mForward').hidden = !cur;
    const T = touch() ? 'Tap' : 'Click';
    $('mHint').textContent = warning || (placing==='base' ? T+' a road inside the shaded area, up to 100 m from the objective.'
      : placing==='hq' ? T+' a road in the blue zone to put your HQ there.'
      : placing ? `${T} a road in the blue zone to put a rally post there (${RALLY.max - posts} left).`
      : start ? `Put your HQ (Move HQ) and rally posts anywhere on the roads of the blue zone, then ${T.toLowerCase()} a flag to buy troops there. The HQ is fixed once play starts.`
      : cur ? 'Choose a captured objective for reinforcements. Trucks collect supplies at the objective.'
      : `${T} the HQ or a rally post to buy troops there. Rally posts can go anywhere in the blue zone. Capture an objective to unlock a forward army base.`);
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
        : 'Deploy up to '+OBJECTIVE_LIMIT+' soldiers at Objective 1. Defences need engineers and supplies from the warehouse.';
    }
    $('mShop').hidden = !p;
    $('mAssault').hidden=!attack;
    if (p) { $('mAt').textContent = p.name; $('mRemove').hidden = !!p.base || p.zone != null;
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
      placing = placing===true ? false : true;
      if (placing && !blueZone(R.cam.x,R.cam.y)) focus(st().sides[team].base,0.8);
      $('mSupply').open=false; update(); return;
    }
    if (team === 'blue' && st().invasion) {
      at = 'base'; const p = point(); update();
      if (!focusPhone(R.cam, el.querySelector('.body'), p.x, p.y, 1, 1, 1)) Object.assign(R.cam, {x:p.x, y:p.y, zoom:1});
      return;
    }
    placing = !placing; if (placing) at = null; update(); };
  $('mHQ').onclick = () => {
    cancelFocus(); warning=''; at=null;
    placing = placing==='hq' ? false : 'hq';
    if (placing) focus(st().sides[team].base,0.8);
    update();
  };
  function buy(p,item) {
    if (!p) return;
    const location = p.road ? {at:'road', x:p.x,y:p.y} : {at:p.id};
    send({type:'buy',item,...location});
  }
  $('mQuick').onclick = () => {
    const p = point() || musterPoints(st())[0];
    if (!p) return;
    for (const [id,n] of Object.entries(DEFAULT_ARMY)) for (let k=0;k<n;k++) buy(p,id);
    at=p.id; placing=false; setTimeout(update,50);
  };
  $('mClose').onclick = () => { at = null; update(); };
  $('mRemove').onclick = () => { if (at && at !== 'base') send({ type: 'removePost', id: at }); at = null; setTimeout(update, 50); };
  $('mFold').onclick = () => setFolded(!el.classList.contains('folded'));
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
      if (attack && placing==='base') {
        if (!roadPin(st(),ctx,wx,wy,site)) { warning='Choose a road in the shaded area within 100 m of the objective.'; update(); return true; }
        warning=''; send({type:'armyBase',zone:site,x:wx,y:wy}); reveal(); update(); return true;
      }
      if (attack && placing==='hq') {
        if (!blueZone(wx,wy)) { warning='Choose a road inside the blue zone.'; update(); return true; }
        warning=''; send({type:'placeHQ',x:wx,y:wy}); placing=false; at='base'; reveal(); setTimeout(update,50); return true;
      }
      if (attack && placing===true && !blueZone(wx,wy)) { warning='Rally posts go on a road inside the blue zone.'; update(); return true; }
      const q = pointAt(sx, sy);
      if (q) {
        at=q.id; placing=false; reveal(); warning='';
        if (q.zone!=null) site=q.zone;
        $('mSupply').open=false; update(); return true;
      }
      if (placing) { warning=''; send({ type: 'rallyPost', x: wx, y: wy }); setTimeout(() => { if (musterOf(st(), team).posts.filter(q => q.zone == null).length >= RALLY.max) placing = false; update(); }, 50); return true; }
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
  if (initial() && st().sides[team]?.base) focus(st().sides[team].base,Math.max(0.75,Math.min(1.15,innerWidth/1320)));
  const fold = () => setFolded(true);
  return { tap, point, flagAt, view, update, fold, objective, cancelPlacement, placing: () => placing && on() };
}
