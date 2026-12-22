// The Scrabble page: home, lobby and board. The server holds the real game; this draws it and sends moves.
import { SIZE, CENTRE, RACK, MAX_PLAYERS, evaluate, premium, points } from './rules.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const store = (box, key, value) => { try { if (value === undefined) return JSON.parse(box.getItem(key)); if (value === null) box.removeItem(key); else box.setItem(key, JSON.stringify(value)); } catch {} return null; };

let S = null;             // latest state from the server
let seat = null;          // { code, token }: my place in a game, kept so a refresh or a locked phone comes back to it
let order = [];           // my tiles, in the order I like them
let laid = new Map();     // square -> { id, l, blank }: tiles I have put down but not played
let picked = new Set();   // tile ids tapped on the rack (one to place, or several while swapping)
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
    $('offline').hidden = true; homeMessage('');
  } else if (m.t === 'state') update(m);
  else if (m.t === 'error') { note = m.msg; if (S?.phase === 'lobby') $('lobbyMsg').textContent = m.msg; else draw(); }
  else if (m.t === 'refused') { homeMessage(m.msg); }
  else if (m.t === 'gone') goHome(m.msg);
}
function goHome(msg = '') {
  seat = S = null; store(sessionStorage, 'scrabble-seat', null); store(localStorage, 'scrabble-seat', null);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  clearTimeout(retry); order = []; laid.clear(); picked.clear(); swapping = false;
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
  if (s.phase === 'lobby') { laid.clear(); order = []; picked.clear(); seenResults = ''; $('results').close(); document.title = `Lobby ${s.code}`; drawLobby(); show('lobby'); return; }
  const have = new Map(s.rack.map(t => [t.id, t]));
  order = order.filter(t => have.has(t.id)); for (const t of s.rack) if (!order.some(o => o.id === t.id)) order.push(t);
  for (const [i, t] of laid) if (s.board[i] || !have.has(t.id)) laid.delete(i);   // someone took that square, or it was just played
  for (const id of picked) if (!have.has(id)) picked.delete(id);
  if (was?.turnNo !== s.turnNo || was?.phase !== s.phase) { note = ''; if (!myTurn()) stopSwap(); if ($('ask').open) $('ask').close(); }
  if (myTurn() && (!wasMine || was.turnNo !== s.turnNo)) beep(660, 880);
  show('game'); draw();
  if (s.phase === 'over' && seenResults !== s.code + s.turnNo) { seenResults = s.code + s.turnNo; showResults(); }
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
  $('rack').replaceChildren(...onRack().map(t => {
    const f = tileFace(t, 'button'); f.type = 'button'; f.dataset.id = t.id;
    f.setAttribute('aria-label', t.l === '?' ? 'Blank tile' : t.l); f.setAttribute('aria-pressed', picked.has(t.id));
    if (picked.has(t.id)) f.classList.add('picked'); return f;
  }));
  $('players').replaceChildren(...S.players.map(p => {
    const li = el('li', p.id === S.turn ? 'turn' : p.left ? 'gone' : '');
    li.append(el('span', '', p.id === S.me ? `${p.name} (you)` : p.name), el('b', '', p.score), el('small', '', p.left ? 'left' : p.online ? `${p.tiles} tiles` : 'away'));
    return li;
  }));
  $('bag').textContent = `${S.bag} ${S.bag === 1 ? 'tile' : 'tiles'} left in the bag`;
  $('log').replaceChildren(...[...S.log].reverse().map(t => el('li', '', t)));
  const over = S.phase === 'over', turnName = S.players.find(p => p.id === S.turn)?.name;
  $('whose').textContent = over ? 'Game over' : myTurn() ? 'Your turn' : `${turnName}'s turn`;
  document.title = over ? 'Game over' : myTurn() ? 'Your turn!' : `${turnName}'s turn`;

  // The hint line and the buttons
  let hint = note, bad = !!note; const r = laid.size && !swapping ? move() : null;
  if (!hint) {
    if (over) hint = '';
    else if (swapping) hint = 'Tap the tiles you want to swap. Swapping uses your turn.';
    else if (r) hint = r.error || r.words.map(w => `${w.word} ${w.score}`).join(' + ') + (r.bonus ? ` + ${r.bonus} bonus` : '');
    else hint = myTurn() ? 'Drag tiles onto the board, or tap a tile and then a square.' : S.log[S.log.length - 1] || '';
  }
  $('hint').textContent = hint; $('hint').classList.toggle('bad', bad);
  $('shuffle').textContent = swapping ? 'Cancel' : laid.size ? 'Take back' : 'Shuffle';
  $('swap').disabled = $('pass').disabled = !myTurn() || swapping;
  $('play').textContent = over ? 'Results' : swapping ? `Swap ${picked.size || ''}` : r && !r.error ? `Play for ${r.score}` : 'Play';
  $('play').disabled = !over && (!myTurn() || (swapping ? !picked.size : !r || !!r.error));
  tick();
}
function tick() {
  if (S?.phase !== 'playing') { $('clock').textContent = ''; return; }
  const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)), low = s <= 30;
  $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('clock').classList.toggle('low', low);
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
  const b = $('board').getBoundingClientRect(); if (!inside(b, x, y, 6)) return -1;
  const at = v => Math.min(SIZE - 1, Math.max(0, Math.floor(v * SIZE)));
  return at((y - b.top) / b.height) * SIZE + at((x - b.left) / b.width);
}
document.addEventListener('pointerdown', e => {
  dragged = false;
  if (!S || S.phase !== 'playing' || swapping || drag || e.button) return;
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
  $('ghost').style.transform = `translate(${drag.tx - 26}px, ${drag.ty - 26}px)`;
  document.querySelector('.lifted')?.classList.remove('lifted');
  (document.querySelector(`#rack [data-id="${drag.id}"]`) || squares[[...laid].find(([, t]) => t.id === drag.id)?.[0]]?.firstChild)?.classList?.add('lifted');
  const i = squareAt(drag.tx, drag.ty); document.querySelector('.aim')?.classList.remove('aim');
  if (i >= 0 && !S.board[i]) squares[i].classList.add('aim');
});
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
