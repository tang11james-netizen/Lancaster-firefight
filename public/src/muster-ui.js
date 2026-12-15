// Invasion defenders purchase units at the army base. Attackers can also use rally posts.
import { CATALOGUE, MAX_EACH, DEFAULT_ARMY, RALLY, musterOf, musterPoints as mPoints, musterLeft as mLeft, musterBought as mBought } from './sim/game.js';
import { bridgeAt } from './sim/bridges.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => '£' + v.toLocaleString('en-GB', { maximumFractionDigits: 4 }) + 'M';

export function setupMuster({ server, team, map, R, send }) {
  const $ = id => document.getElementById(id);
  const st = () => server.state;
  const on = () => !!musterOf(st(), team);
  const musterPoints = s => mPoints(s, team), musterLeft = s => mLeft(s, team), musterBought = (s, id) => mBought(s, id, team);   // this page's side
  let placing = false, at = null, bridge = null;   // placing rally posts; the point whose shop is open; the bridge card shown
  const el = $('muster'), card = $('bridgeCard');

  // --- the deploy panel ---
  const sections = [...new Set(CATALOGUE.map(c => c.section))];
  el.innerHTML = `<header><b>Deploy</b> <span class="money">Money <b id="mLeft"></b></span><button id="mFold" title="Hide or show">▾</button></header>
    <div class="body"><div class="row"><button id="mPlace"></button><button id="mQuick">Quick start at the base</button></div>
    <p id="mHint"></p>
    <div id="mShop" hidden><div class="at"><b id="mAt"></b><button id="mRemove">Remove post</button><button id="mClose">Close</button></div>
      <div class="list">${sections.map(sec => `<h3>${esc(sec)}</h3>` + CATALOGUE.filter(c => c.section === sec).map(c => `<div class="item" data-id="${c.id}">
        <span class="nm">${esc(c.name)}<span class="cost">${money(c.cost)}</span></span><button data-buy="${c.id}">Buy</button>
        <small>${c.men} ${c.men === 1 ? 'man' : 'men'}. ${esc(c.desc)} <em></em></small></div>`).join('')).join('')}</div></div></div>`;
  const touch = () => matchMedia('(pointer: coarse)').matches;
  const point = () => at && musterPoints(st()).find(q => q.id === at);
  const update = () => {
    if (!on()) { el.hidden = true; return; }
    el.hidden = false;
    const m = musterOf(st(), team), left = musterLeft(st()), p = point(); if (at && !p) at = null;
    $('mLeft').textContent = money(left);
    $('mPlace').textContent = placing ? 'Done placing posts' : `Place rally posts (${m.posts.length} of ${RALLY.max})`;
    $('mPlace').classList.toggle('on', placing); $('mPlace').disabled = !placing && m.posts.length >= RALLY.max;
    $('mQuick').hidden = m.spent > 0 || st().units.some(u => u.team === team);
    $('mHint').textContent = placing ? `${touch() ? 'Tap' : 'Click'} a road to put a convoy rally post there (${RALLY.max - m.posts.length} left). ${touch() ? 'Tap' : 'Click'} a post again to select it.`
      : p ? `Buy for ${p.base ? 'the supply base' : p.name}: each one arrives in a column along the road, its head at the ${p.base ? 'base' : 'post'}.`
      : `${touch() ? 'Tap' : 'Click'} the supply base or a rally post (flags) to buy troops there. Then press ${touch() ? 'Pause / Go' : 'Space'} to start. ${touch() ? 'Tap' : 'Click'} a bridge to see what can cross it.`;
    if (team === 'blue' && st().invasion) {
      $('mPlace').textContent = 'Buy at army base'; $('mPlace').disabled = false;
      $('mHint').textContent = 'All units arrive at the army base. Trucks collect supplies at the warehouse. Tap an objective to plan or request a delivery.';
    }
    $('mShop').hidden = !p;
    if (p) { $('mAt').textContent = p.name; $('mRemove').hidden = !!p.base;
      for (const it of el.querySelectorAll('.item')) { const c = CATALOGUE.find(x => x.id === it.dataset.id), n = musterBought(st(), c.id), b = it.querySelector('button');
        b.disabled = n >= MAX_EACH || c.cost > left + 1e-9; it.querySelector('em').textContent = n ? `(${n} on the map${n >= MAX_EACH ? ', the most allowed at once' : ''})` : ''; } }
  };
  $('mPlace').onclick = () => {
    if (team === 'blue' && st().invasion) {
      at = 'base'; const p = point(); R.cam.x = p.x; R.cam.y = p.y; R.cam.zoom = 1; update(); return;
    }
    placing = !placing; if (placing) at = null; update(); };
  $('mQuick').onclick = () => { for (const [id, n] of Object.entries(DEFAULT_ARMY)) for (let k = 0; k < n; k++) send({ type: 'buy', at: 'base', item: id }); at = 'base'; setTimeout(update, 50); };
  $('mClose').onclick = () => { at = null; update(); };
  $('mRemove').onclick = () => { if (at && at !== 'base') send({ type: 'removePost', id: at }); at = null; setTimeout(update, 50); };
  $('mFold').onclick = () => { el.classList.toggle('folded'); $('mFold').textContent = el.classList.contains('folded') ? '▸' : '▾'; };
  el.addEventListener('click', e => { const b = e.target.closest('button[data-buy]'); if (!b || !at) return; send({ type: 'buy', at, item: b.dataset.buy }); setTimeout(update, 50); });

  // --- the bridge card ---
  const showBridge = b => { bridge = b; if (!b) { card.hidden = true; return; }
    card.innerHTML = `<button class="x" aria-label="close">×</button><b>${esc(b.name)}</b><div>${esc(b.what)}${b.crosses ? ` over ${esc(b.crosses)}` : ''}</div>
      <div>About ${b.length} m long</div><div class="takes ${b.infantryOnly ? 'inf' : 'any'}">${esc(b.takes)}</div>`;
    card.querySelector('.x').onclick = () => showBridge(null); card.hidden = false; };

  // A tap / click on the map that nothing else used. True if it was for the deploy panel or a bridge.
  const pointAt = (sx, sy) => { let best = null, bd = 24;
    for (const q of musterPoints(st())) { const [px, py] = R.worldToScreen(q.x, q.y), d = Math.min(Math.hypot(px - sx, py - sy), Math.hypot(px + 6 - sx, py - 18 - sy)); if (d < bd) { bd = d; best = q; } }
    return best; };
  const tap = (wx, wy, sx, sy) => {
    if (on()) {
      const q = pointAt(sx, sy);
      if (q) { at = q.id; placing = false; showBridge(null); el.classList.remove('folded'); update(); return true; }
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
  const view = () => ({ rally: on() ? { points: musterPoints(st()), at, placing } : null, bridge: bridge ? bridge.lines : null });
  update();
  return { tap, flagAt, view, update, placing: () => placing && on() };
}
