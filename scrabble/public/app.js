// The Scrabble page: home, lobby and board. The server holds the real game; this draws it and sends moves.
import { SIZE, CENTRE, RACK, MAX_PLAYERS, evaluate, premium, points, speedPercent } from './rules.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const store = (box, key, value) => { try { if (value === undefined) return JSON.parse(box.getItem(key)); if (value === null) box.removeItem(key); else box.setItem(key, JSON.stringify(value)); } catch {} return null; };

let S = null;             // latest state from the server
let seat = null;          // { code, token }: my place in a game, kept so a refresh or a locked phone comes back to it
let order = [];           // my tiles, in the order I like them
let laid = new Map();     // square -> { id, l, blank }: tiles I have put down but not played
let picked = new Set();   // tile ids tapped on the rack (one to place, or several while swapping)
let checked = { key: '', good: null };   // the server's answer on whether the words I have laid are real
let swapping = false, note = '', deadline = 0, seenResults = '', warned = 0;

// --- Connection ---
let ws = null, opening = null, heard = 0, retry = 0;
function connect(first) {
  opening = first || null; clearTimeout(retry);
  if (ws) { ws.onclose = ws.onmessage = null; ws.close(); }
  const url = new URL('ws', location.href); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'; url.search = url.hash = '';
  ws = new WebSocket(url); heard = Date.now();
  ws.onopen = () => { heard = Date.now(); send(opening || { t: 'rejoin', ...seat }); opening = null; };
  ws.onmessage = e => { heard = Date.now(); receive(JSON.parse(e.data)); };
  ws.onclose = e => {
    if (e.code === 4001) { $('offline').textContent = 'This game is open in another window.'; $('offline').hidden = false; return; }
    if (seat) { $('offline').hidden = false; retry = setTimeout(connect, 1500); } else homeMessage('Could not reach the game server. Try again in a minute.');
  };
}
const send = m => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
setInterval(() => {   // keeps the free server awake during a game, and notices a dead line
  if (!seat || !ws || ws.readyState > 1) return;
  if (Date.now() - heard > 40000) connect(); else send({ t: 'ping' });
}, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && seat && (ws?.readyState !== 1 || Date.now() - heard > 20000)) connect(); });

function receive(m) {
  if (m.t === 'seat') {
    seat = { code: m.code, token: m.token }; store(sessionStorage, 'scrabble-seat', seat); store(localStorage, 'scrabble-seat', seat);
    $('offline').hidden = true; homeMessage(''); checked = { key: '', good: null };
  } else if (m.t === 'state') update(m);
  else if (m.t === 'error') { note = m.msg; if (S?.phase === 'lobby') $('lobbyMsg').textContent = m.msg; else draw(); }
  else if (m.t === 'checked') { if (m.key === checked.key) { checked.good = m.good; draw(); } }
  else if (m.t === 'refused') { homeMessage(m.msg); }
  else if (m.t === 'gone') goHome(m.msg);
}
function goHome(msg = '') {
  seat = S = null; store(sessionStorage, 'scrabble-seat', null); store(localStorage, 'scrabble-seat', null);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  clearTimeout(retry); order = []; laid.clear(); picked.clear(); swapping = false;
  setZoom(1, 0, 0);
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  $('offline').hidden = true; $('resume').hidden = true; document.title = 'Scrabble with friends';
  show('home'); homeMessage(msg);
}
const show = id => { for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id; };

// --- Home ---
const homeMessage = msg => { $('homeMsg').textContent = msg; $('join').disabled = $('create').disabled = false; };
for (const l of 'SCRABBLE') $('home').querySelector('.logo').append(tileFace({ l }));
$('name').value = store(localStorage, 'scrabble-name') || '';
$('code').value = (new URLSearchParams(location.search).get('code') || '').slice(0, 4).toUpperCase();
function enter(first) {
  const name = $('name').value.trim();
  if (!name) { homeMessage('Type your name first.'); $('name').focus(); return; }
  store(localStorage, 'scrabble-name', name); homeMessage('Connecting…'); $('join').disabled = $('create').disabled = true;
  connect({ ...first, name });
}
$('entry').onsubmit = e => {
  e.preventDefault(); const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { homeMessage('Type the 4-letter code, or make a new game.'); $('code').focus(); return; }
  enter({ t: 'join', code });
};
$('create').onclick = () => enter({ t: 'create' });
const resume = s => { seat = s; connect(); };
const here = store(sessionStorage, 'scrabble-seat'), before = store(localStorage, 'scrabble-seat');
if (here) resume(here);
else if (before && (!$('code').value || $('code').value === before.code)) {
  $('resume').hidden = false; $('resume').textContent = `Carry on game ${before.code}`; $('resume').onclick = () => resume(before);
}

// --- Lobby ---
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}?code=${S.code}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Scrabble', text: `Join my Scrabble game. The code is ${S.code}.`, url });
    else { await navigator.clipboard.writeText(url); $('lobbyMsg').textContent = 'Link copied. Paste it to your friends.'; }
  } catch (e) { if (e.name !== 'AbortError') $('lobbyMsg').textContent = `Send them this link: ${url}`; }
};
$('start').onclick = () => send({ t: 'start' });
$('lobbyLeave').onclick = () => { send({ t: 'leave' }); goHome(); };
function drawLobby() {
  const host = S.me === S.hostId;
  $('lobbyCode').textContent = S.code;
  $('lobbyPlayers').replaceChildren(...S.players.map(p => {
    const li = el('li'), who = el('span', '', p.name + (p.id === S.me ? ' (you)' : '')); li.append(who);
    if (!p.online) who.append(' ', el('small', '', 'away'));
    if (host && p.id !== S.me) { const b = el('button', 'quiet', 'Remove'); b.setAttribute('aria-label', `Remove ${p.name}`); b.onclick = () => send({ t: 'remove', id: p.id }); li.append(b); }
    return li;
  }));
  $('start').hidden = !host; $('start').disabled = S.players.length < 2;
  const hostName = S.players.find(p => p.id === S.hostId)?.name;
  $('lobbyMsg').textContent = S.players.length < 2 ? 'Waiting for someone to join…' : host ? (S.players.length < MAX_PLAYERS ? 'Start when everyone is in.' : 'The game is full.') : `Waiting for ${hostName} to start.`;
}

// --- Game state ---
const myTurn = () => S?.phase === 'playing' && S.turn === S.me;
function update(s) {
  const was = S, wasMine = myTurn(); S = s; deadline = Date.now() + s.msLeft;
  if (s.phase === 'lobby') { laid.clear(); order = []; picked.clear(); seenResults = ''; flying = null; $('results').close(); document.title = `Lobby ${s.code}`; drawLobby(); show('lobby'); return; }
  const have = new Map(s.rack.map(t => [t.id, t]));
  order = order.filter(t => have.has(t.id)); for (const t of s.rack) if (!order.some(o => o.id === t.id)) order.push(t);
  for (const [i, t] of laid) if (s.board[i] || !have.has(t.id)) laid.delete(i);   // someone took that square, or it was just played
  for (const id of picked) if (!have.has(id)) picked.delete(id);
  if (was?.turnNo !== s.turnNo || was?.phase !== s.phase) { note = ''; if (!myTurn()) stopSwap(); if ($('ask').open) $('ask').close(); }
  if (myTurn() && (!wasMine || was.turnNo !== s.turnNo)) beep(660, 880);
  const fresh = was?.phase === 'playing' && s.scored && s.scored.turnNo !== was.scored?.turnNo;
  if (fresh) flying = { id: s.scored.id, from: was.players.find(p => p.id === s.scored.id)?.score ?? 0 };
  show('game'); draw();
  const landed = fresh ? flyStars(s.scored) : Promise.resolve();
  if (s.phase === 'over' && seenResults !== s.code + s.turnNo) { seenResults = s.code + s.turnNo; landed.then(() => { if (S?.phase === 'over') showResults(); }); }
}

// --- Stars: the points fly from the word to the player's name, and their score goes up as they land ---
let flying = null;   // { id, from }: whose score is still showing the old number
const chip = id => $('players').querySelector(`[data-id="${id}"]`);
async function flyStars({ id, cells, points: gained }) {
  const mine = flying, calm = document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches, to = chip(id);
  if (!calm && to) {
    $('players').scrollLeft = to.offsetLeft - $('players').offsetLeft - 6;
    const v = $('view').getBoundingClientRect(), t = to.getBoundingClientRect(), many = Math.min(24, Math.max(5, gained)), clamp = (p, lo, hi) => Math.min(hi, Math.max(lo, p));
    const x1 = t.left + Math.min(t.width / 2, 60) - 12, y1 = t.top + t.height / 2 - 12;
    await Promise.all(Array.from({ length: many }, (_, k) => {
      const q = squares[cells[k % cells.length]].getBoundingClientRect(), star = el('div', 'star-fly', '★');
      const x0 = clamp(q.left + q.width / 2, v.left, v.right) - 12, y0 = clamp(q.top + q.height / 2, v.top, v.bottom) - 12;
      const xm = (x0 + x1) / 2 + (Math.random() - .5) * 160, ym = (y0 + y1) / 2 - 30 + (Math.random() - .5) * 80;
      const at = (x, y, s, r) => `translate(${x}px, ${y}px) scale(${s}) rotate(${r}deg)`;
      star.setAttribute('aria-hidden', 'true'); document.body.append(star);
      return star.animate([
        { transform: at(x0, y0, 0, 0), easing: 'ease-out' }, { transform: at(x0, y0 - 14, 1.3, 40), offset: .2, easing: 'ease-in' },
        { transform: at(xm, ym, 1.1, 180), offset: .6 }, { transform: at(x1, y1, .5, 360) },
      ], { duration: 950, delay: k * 25, fill: 'both' }).finished.catch(() => {}).then(() => star.remove());
    }));
  }
  if (flying === mine) flying = null;
  draw();
  const now = S && chip(id); if (calm || !now) return;
  const r = now.getBoundingClientRect(), g = el('div', 'gain', `+${gained}`); g.style.left = `${r.left + r.width / 2}px`; g.style.top = `${r.top + 4}px`; document.body.append(g);
  now.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }], 300);
  g.animate([{ opacity: 1, translate: '0 0' }, { opacity: 1, offset: .6 }, { opacity: 0, translate: '0 -26px' }], { duration: 1100, fill: 'forwards' }).finished.catch(() => {}).then(() => g.remove());
}
const stopSwap = () => { if (swapping) { swapping = false; picked.clear(); } };

// --- Drawing ---
function tileFace(t, tag = 'div') {
  const e = el(tag, 'tile' + (t.blank ? ' blank' : ''), t.l === '?' ? '' : t.l);
  if (t.l !== '?' && !t.blank) e.append(el('sub', '', points(t)));
  return e;
}
const NAMES = { T: ['3W', 'triple word'], D: ['2W', 'double word'], t: ['3L', 'triple letter'], d: ['2L', 'double letter'] };
const squares = Array.from({ length: SIZE * SIZE }, (_, i) => {
  const b = el('button', 'sq ' + (premium(i) === '.' ? '' : premium(i))); b.type = 'button'; b.dataset.i = i;
  if (i === CENTRE) b.classList.add('star');
  $('board').append(b); return b;
});
const onRack = () => { const down = new Set([...laid.values()].map(t => t.id)); return order.filter(t => !down.has(t.id)); };
const move = () => evaluate(S.board, [...laid].map(([i, t]) => ({ i, l: t.l, blank: t.blank })));

function draw() {
  if (!S || S.phase === 'lobby') return;
  squares.forEach((b, i) => {
    const mine = laid.get(i), t = S.board[i] || mine;
    const key = t ? `${t.l}${+!!t.blank}${mine ? 'm' : S.last.includes(i) ? 'n' : ''}` : '-';
    if (b.dataset.key === key) return;
    b.dataset.key = key; b.replaceChildren();
    const place = `Row ${Math.floor(i / SIZE) + 1}, column ${i % SIZE + 1}`;
    if (t) { const f = tileFace(t); if (mine) f.classList.add('mine'); else if (S.last.includes(i)) f.classList.add('last'); b.append(f); b.setAttribute('aria-label', `${place}: ${t.l}`); }
    else { b.textContent = i === CENTRE ? '★' : NAMES[premium(i)]?.[0] || ''; b.setAttribute('aria-label', `${place}${NAMES[premium(i)] ? ', ' + NAMES[premium(i)][1] : ''}`); }
  });
  const rackKey = onRack().map(t => `${t.id}${t.l}${picked.has(t.id) ? '*' : ''}`).join();   // rebuilt only when it changes, so a tap under way is not lost
  if ($('rack').dataset.key !== rackKey) $('rack').dataset.key = rackKey, $('rack').replaceChildren(...onRack().map(t => {
    const f = tileFace(t, 'button'); f.type = 'button'; f.dataset.id = t.id;
    f.setAttribute('aria-label', t.l === '?' ? 'Blank tile' : t.l); f.setAttribute('aria-pressed', picked.has(t.id));
    if (picked.has(t.id)) f.classList.add('picked'); return f;
  }));
  $('players').replaceChildren(...S.players.map(p => {
    const li = el('li', p.id === S.turn ? 'turn' : p.left ? 'gone' : '');
    li.dataset.id = p.id;
    li.append(el('span', '', p.id === S.me ? `${p.name} (you)` : p.name), el('b', '', flying?.id === p.id ? flying.from : p.score), el('small', '', p.left ? 'left' : p.online ? `${p.tiles} tiles` : 'away'));
    return li;
  }));
  $('bag').textContent = `${S.bag} ${S.bag === 1 ? 'tile' : 'tiles'} left in the bag`;
  $('log').replaceChildren(...[...S.log].reverse().map(t => el('li', '', t)));
  const over = S.phase === 'over', turnName = S.players.find(p => p.id === S.turn)?.name;
  $('whose').textContent = over ? 'Game over' : myTurn() ? 'Your turn' : `${turnName}'s turn`;
  document.title = over ? 'Game over' : myTurn() ? 'Your turn!' : `${turnName}'s turn`;

  // The hint line and the buttons
  let hint = note, bad = !!note; const r = laid.size && !swapping ? move() : null;
  const wrong = markWords(r);
  if (!hint) {
    if (over) hint = '';
    else if (swapping) hint = 'Tap the tiles you want to swap. Swapping uses your turn.';
    else if (wrong.length) { hint = `${wrong.join(' and ')} ${wrong.length > 1 ? 'are' : 'is'} not in the dictionary.`; bad = true; }
    else if (r) hint = r.error || r.words.map(w => `${w.word} ${w.score}`).join(' + ') + (r.bonus ? ` + ${r.bonus} bonus` : '');
    else hint = myTurn() ? 'Drag tiles onto the board, or tap a tile and then a square.' : S.log[S.log.length - 1] || '';
  }
  $('hint').textContent = hint; $('hint').classList.toggle('bad', bad);
  $('shuffle').textContent = swapping ? 'Cancel' : laid.size ? 'Take back' : 'Shuffle';
  $('swap').disabled = $('pass').disabled = !myTurn() || swapping;
  $('play').textContent = over ? 'Results' : swapping ? `Swap ${picked.size || ''}` : r && !r.error ? `Play for ${r.score}` : 'Play';
  $('play').disabled = !over && (!myTurn() || (swapping ? !picked.size : !r || !!r.error || wrong.length > 0));
  tick();
}
// Asks the server about the words just laid, outlines the real ones in green with their points, and returns the others.
function markWords(r) {
  for (const e of $('board').querySelectorAll('.word, .points')) e.remove();
  if (!r?.words) { checked = { key: '', good: null }; return []; }
  const tiles = [...laid].map(([i, t]) => ({ i, l: t.l, blank: t.blank })), key = `${S.turnNo}:${JSON.stringify(tiles)}`;
  if (checked.key !== key) { checked = { key, good: null }; send({ t: 'check', key, tiles }); }
  if (!checked.good) return [];
  const box = (cls, r0, c0, rows, cols) => { const e = el('div', cls), u = 100 / SIZE; Object.assign(e.style, { top: `${r0 * u}%`, left: `${c0 * u}%`, height: `${rows * u}%`, width: `${cols * u}%` }); $('board').append(e); return e; };
  r.words.forEach((w, k) => {
    if (!checked.good[k]) return;
    const n = w.cells.length, across = w.cells[1] === w.cells[0] + 1, row = Math.floor(w.cells[0] / SIZE), col = w.cells[0] % SIZE;
    box('word', row, col, across ? 1 : n, across ? n : 1);
    const start = across ? col : row, at = start + n < SIZE ? start + n : Math.max(0, start - 1);   // after the word, or before it at the edge
    box('points', across ? row : at, across ? at : col, 1, 1).append(el('b', '', w.score + (k ? 0 : r.bonus)));
  });
  return r.words.filter((w, k) => !checked.good[k]).map(w => w.word);
}
function tick() {
  if (S?.phase !== 'playing') { $('clock').textContent = $('speed').textContent = ''; return; }
  const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)), low = s <= 30;
  $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('clock').classList.toggle('low', low);
  const fast = speedPercent(deadline - Date.now(), S.turnMs); $('speed').textContent = fast ? `Speed bonus +${fast}%` : '';
  if (low && s > 0 && myTurn() && warned !== S.turnNo) { warned = S.turnNo; beep(440, 440); }
}
setInterval(tick, 250);

// --- Moving tiles ---
const changed = () => { note = ''; draw(); };
function chooseLetter() {
  return new Promise(done => {
    const d = $('letters'); d.onclose = () => done('');   // closed without choosing
    d.onclick = e => { if (e.target.tagName === 'BUTTON') { done(e.target.value); d.close(); } };
    d.showModal();
  });
}
$('letterGrid').append(...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => { const b = el('button', '', l); b.value = l; return b; }));
async function place(id, i) {
  const t = order.find(o => o.id === id); if (!t || S.board[i]) return;
  const from = [...laid].find(([, v]) => v.id === id), other = laid.get(i);
  if (from?.[0] === i) return;
  let put = from ? from[1] : { id, l: t.l, blank: false };
  if (put.l === '?') {
    const l = await chooseLetter();
    if (!l || !S || S.board[i] || !order.some(o => o.id === id)) { draw(); return; }
    put = { id, l, blank: true };
  }
  if (from) laid.delete(from[0]);
  if (from && other) laid.set(from[0], other);   // dropping one laid tile on another swaps them; otherwise the other goes back
  laid.set(i, put); picked.clear(); changed();
}
function takeBack(id) { for (const [i, t] of laid) if (t.id === id) laid.delete(i); }
function toRack(id, x) {   // back to the rack, at the spot it was dropped
  const t = order.find(o => o.id === id); if (!t) return;
  takeBack(id);
  const after = [...$('rack').children].filter(f => +f.dataset.id !== id).find(f => { const r = f.getBoundingClientRect(); return x < r.left + r.width / 2; });
  order = order.filter(o => o !== t);
  order.splice(after ? order.findIndex(o => o.id === +after.dataset.id) : order.length, 0, t);
  picked.clear(); changed();
}

let drag = null, dragged = false;
const inside = (box, x, y, pad = 0) => x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad;
function squareAt(x, y) {
  if (!inside($('view').getBoundingClientRect(), x, y, 6)) return -1;
  const b = $('board').getBoundingClientRect();
  const at = v => Math.min(SIZE - 1, Math.max(0, Math.floor(v * SIZE)));
  return at((y - b.top) / b.height) * SIZE + at((x - b.left) / b.width);
}
document.addEventListener('pointerdown', e => {
  dragged = false;
  if (!S || S.phase !== 'playing' || swapping || drag || e.button || fingers.size > 1) return;
  const f = e.target.closest('#rack .tile, .tile.mine'); if (!f) return;
  const id = f.dataset.id ? +f.dataset.id : laid.get(+f.parentElement.dataset.i)?.id; if (id == null) return;
  drag = { id, x: e.clientX, y: e.clientY, pointer: e.pointerId, on: false, lift: e.pointerType === 'mouse' ? 0 : 34 };
  try { e.target.releasePointerCapture(e.pointerId); } catch {}   // the tile may be redrawn mid-drag when someone else plays
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
    drag.on = dragged = true; const g = tileFace([...laid.values()].find(t => t.id === drag.id) || order.find(t => t.id === drag.id));
    $('ghost').className = g.className; $('ghost').replaceChildren(...g.childNodes); $('ghost').hidden = false;
  }
  drag.tx = e.clientX; drag.ty = e.clientY - drag.lift;   // on touch the tile floats above the finger so you can see the square
  const half = $('board').getBoundingClientRect().height / SIZE / 2;   // the tile sits just above the yellow square, so neither hides the other
  $('ghost').style.transform = `translate(${drag.tx - 26}px, ${drag.ty - 56 - half}px)`;
  document.querySelector('.lifted')?.classList.remove('lifted');
  (document.querySelector(`#rack [data-id="${drag.id}"]`) || squares[[...laid].find(([, t]) => t.id === drag.id)?.[0]]?.firstChild)?.classList?.add('lifted');
  aim();
});
function aim() {
  const i = squareAt(drag.tx, drag.ty); document.querySelector('.aim')?.classList.remove('aim');
  if (i >= 0 && !S.board[i]) squares[i].classList.add('aim');
}
function endDrag(e, drop) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const d = drag; drag = null; if (!d.on) return;
  $('ghost').hidden = true; document.querySelector('.aim')?.classList.remove('aim'); document.querySelector('.lifted')?.classList.remove('lifted');
  if (!drop || S?.phase !== 'playing') { draw(); return; }
  const i = squareAt(d.tx, d.ty);
  if (i >= 0) { if (S.board[i]) draw(); else place(d.id, i); } else toRack(d.id, d.tx);
}
document.addEventListener('pointerup', e => endDrag(e, true));
document.addEventListener('pointercancel', e => endDrag(e, false));

$('rack').addEventListener('click', e => {
  const f = e.target.closest('.tile'); if (!f || dragged || S.phase !== 'playing') return;
  const id = +f.dataset.id, had = picked.has(id);
  if (!swapping) picked.clear();
  if (had) picked.delete(id); else picked.add(id);
  changed(); document.querySelector(`#rack [data-id="${id}"]`)?.focus({ preventScroll: true });
});
$('board').addEventListener('click', e => {
  const b = e.target.closest('.sq'); if (!b || dragged || swapping || S.phase !== 'playing') return;
  const i = +b.dataset.i, [id] = picked;
  if (id != null && !S.board[i]) place(id, i);
  else if (laid.has(i)) { laid.delete(i); changed(); }
});

// --- Zoom: pinch, mouse wheel or the + and - buttons. One finger (or the mouse) moves a zoomed board. ---
const MAX_ZOOM = 3, zoom = { by: 1, x: 0, y: 0 }, fingers = new Map();
let pan = null;
function setZoom(by, x, y) {
  const w = $('view').clientWidth, keep = v => Math.min(0, Math.max(w * (1 - zoom.by), v));
  zoom.by = Math.min(MAX_ZOOM, Math.max(1, by)); zoom.x = keep(x); zoom.y = keep(y);
  $('board').style.transform = zoom.by > 1 ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.by})` : '';
  $('view').classList.toggle('zoomed', zoom.by > 1); $('zoomOut').disabled = zoom.by <= 1; $('zoomIn').disabled = zoom.by >= MAX_ZOOM;
}
function zoomAt(by, px, py) {   // px, py: the spot in the view that stays still
  by = Math.min(MAX_ZOOM, Math.max(1, by)); const k = by / zoom.by; setZoom(by, px - (px - zoom.x) * k, py - (py - zoom.y) * k);
}
function zoomButton(k) {   // towards the tiles I have laid, or the middle of what is showing
  const w = $('view').clientWidth, cell = w / SIZE * zoom.by, on = [...laid.keys()]; let x = w / 2, y = w / 2;
  if (on.length && k > 1) { x = zoom.x + cell * (on.reduce((a, i) => a + i % SIZE, 0) / on.length + .5); y = zoom.y + cell * (on.reduce((a, i) => a + Math.floor(i / SIZE), 0) / on.length + .5); }
  zoomAt(zoom.by * k, x, y);
}
$('zoomIn').onclick = () => zoomButton(1.5); $('zoomOut').onclick = () => zoomButton(1 / 1.5);
$('view').addEventListener('wheel', e => { e.preventDefault(); const v = $('view').getBoundingClientRect(); zoomAt(zoom.by * Math.exp(-e.deltaY * .002), e.clientX - v.left, e.clientY - v.top); }, { passive: false });
const grip = () => { const v = $('view').getBoundingClientRect(), p = [...fingers.values()], [a, b = a] = p; return { x: (a.x + b.x) / 2 - v.left, y: (a.y + b.y) / 2 - v.top, gap: Math.hypot(a.x - b.x, a.y - b.y) }; };
$('view').addEventListener('pointerdown', e => {
  if (e.button || fingers.size > 1) return;
  try { e.target.releasePointerCapture(e.pointerId); } catch {}
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2 && drag) endDrag({ pointerId: drag.pointer }, false);   // a second finger means zoom, not move the tile
  pan = { ...grip(), from: { ...zoom }, moving: fingers.size === 2 };
});
document.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (drag || !pan) return;
  const g = grip();
  if (!pan.moving) { if (zoom.by <= 1 || Math.hypot(g.x - pan.x, g.y - pan.y) < 7) return; pan.moving = true; }
  dragged = true;
  const by = Math.min(MAX_ZOOM, Math.max(1, pan.from.by * (fingers.size === 2 && pan.gap ? g.gap / pan.gap : 1))), k = by / pan.from.by;
  setZoom(by, g.x - (pan.x - pan.from.x) * k, g.y - (pan.y - pan.from.y) * k);
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, e => {
  if (fingers.delete(e.pointerId)) pan = fingers.size ? { ...grip(), from: { ...zoom }, moving: true } : null;
});
setInterval(() => {   // holding a tile near the edge of a zoomed board moves the board along
  if (!drag?.on || zoom.by <= 1) return;
  const v = $('view').getBoundingClientRect(), near = 26; if (!inside(v, drag.tx, drag.ty)) return;
  const push = (p, lo, hi) => (p < lo + near ? 7 : p > hi - near ? -7 : 0), dx = push(drag.tx, v.left, v.right), dy = push(drag.ty, v.top, v.bottom);
  if (dx || dy) { setZoom(zoom.by, zoom.x + dx, zoom.y + dy); aim(); }
}, 30);
new ResizeObserver(() => setZoom(zoom.by, zoom.x, zoom.y)).observe($('view'));

// --- Buttons ---
function ask(text, yes, then) { $('askText').textContent = text; $('askYes').textContent = yes; $('askYes').onclick = () => { $('ask').close(); then(); }; $('ask').showModal(); }
$('askNo').onclick = () => $('ask').close();
$('shuffle').onclick = () => {
  if (swapping) stopSwap();
  else if (laid.size) laid.clear();
  else for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  changed();
};
$('swap').onclick = () => {
  if (S.bag < RACK) { note = `You can only swap while there are at least ${RACK} tiles in the bag.`; draw(); return; }
  laid.clear(); picked.clear(); swapping = true; changed();
};
$('pass').onclick = () => { const turnNo = S.turnNo; ask('Pass your turn without playing?', 'Pass', () => send({ t: 'pass', turnNo })); };
$('play').onclick = () => {
  if (S.phase === 'over') { showResults(); return; }
  $('play').disabled = true;   // until the server answers
  if (swapping) { send({ t: 'swap', turnNo: S.turnNo, ids: [...picked] }); return; }
  note = ''; send({ t: 'play', turnNo: S.turnNo, tiles: [...laid].map(([i, t]) => ({ i, id: t.id, l: t.l })) });
};
$('leave').onclick = () => {
  if (S.phase === 'over') { send({ t: 'leave' }); goHome(); return; }
  ask('Leave the game? You cannot come back to it.', 'Leave', () => { send({ t: 'leave' }); goHome(); });
};
function showResults() {
  const won = S.players.filter(p => S.winners.includes(p.id));
  $('resultTitle').textContent = won.length > 1 ? `It's a tie: ${won.map(p => p.name).join(' and ')}` : won[0]?.id === S.me ? 'You won!' : `${won[0]?.name} won`;
  $('resultList').replaceChildren(...[...S.players].sort((a, b) => a.left - b.left || b.score - a.score).map(p => { const li = el('li'); li.append(el('span', '', p.name + (p.left ? ' (left)' : '')), el('b', '', p.score)); return li; }));
  const host = S.me === S.hostId; $('again').hidden = !host;
  $('resultWait').textContent = host ? '' : `${S.players.find(p => p.id === S.hostId)?.name} can start another game with the same code.`;
  if (!$('results').open) $('results').showModal();
}
$('seeBoard').onclick = () => $('results').close();
$('again').onclick = () => send({ t: 'again' });

// --- Sound: two short notes on your turn and at 30 seconds left. Browsers allow it only after a tap. ---
let audio = null;
document.addEventListener('pointerdown', () => { try { audio ??= new AudioContext(); if (audio.state !== 'running') audio.resume(); } catch {} });
function beep(...notes) {
  if (audio?.state !== 'running') return;
  notes.forEach((f, k) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + k * .16;
    o.frequency.value = f; g.gain.setValueAtTime(.12, at); g.gain.exponentialRampToValueAtTime(.001, at + .15);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + .16);
  });
}
