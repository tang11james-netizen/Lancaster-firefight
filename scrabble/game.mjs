// One Scrabble room: lobby, turns, the three-minute clock and the scores. Knows nothing about sockets:
// it calls onChange() whenever players need to be sent a fresh view.
import crypto from 'crypto';
import { SIZE, RACK, MAX_PLAYERS, TILES, evaluate, speedPercent } from './public/rules.js';

export const TURN_MS = 3 * 60 * 1000;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const newBag = () => { let id = 0; return shuffle(Object.entries(TILES).flatMap(([l, [n]]) => Array.from({ length: n }, () => ({ id: id++, l })))); };
const tileSum = rack => rack.reduce((a, t) => a + TILES[t.l][1], 0);

export class Game {
  constructor({ code, isWord, onChange = () => {}, turnMs = TURN_MS }) {
    Object.assign(this, { code, isWord, onChange, turnMs, phase: 'lobby', players: [], hostId: null, nextId: 1, timer: null });
    this.clear();
  }
  clear() { Object.assign(this, { board: Array(SIZE * SIZE).fill(null), bag: [], turn: 0, turnNo: 0, deadline: 0, scoreless: 0, log: [], last: [], scored: null, winners: [] }); }

  join(rawName) {
    if (this.phase !== 'lobby') return { error: 'That game has already started. Ask them for the code to their next one.' };
    if (this.players.length >= MAX_PLAYERS) return { error: `That game is full (${MAX_PLAYERS} players).` };
    const base = String(rawName || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 14) || 'Player';
    let name = base; for (let n = 2; this.players.some(p => p.name.toLowerCase() === name.toLowerCase()); n++) name = `${base} ${n}`;
    const player = { id: this.nextId++, token: crypto.randomBytes(16).toString('hex'), name, score: 0, rack: [], online: true, left: false };
    this.players.push(player); this.hostId ??= player.id;
    this.onChange(); return { player };
  }
  get active() { return this.players.filter(p => !p.left); }
  get current() { return this.phase === 'playing' ? this.players[this.turn] : null; }
  say(text) { this.log.push(text); if (this.log.length > 100) this.log.shift(); }

  start(player) {
    if (player.id !== this.hostId || this.phase !== 'lobby') return { error: 'Only the person who made the game can start it.' };
    if (this.players.length < 2) return { error: 'You need at least two players.' };
    this.clear(); this.bag = newBag(); shuffle(this.players);
    for (const p of this.players) { p.score = 0; p.rack = []; this.draw(p); }
    this.phase = 'playing'; this.turn = 0;
    this.say(`${this.current.name} goes first.`);
    this.beginTurn(); return {};
  }
  draw(p) { while (p.rack.length < RACK && this.bag.length) p.rack.push(this.bag.pop()); }
  beginTurn() {
    clearTimeout(this.timer); this.turnNo++;
    this.deadline = Date.now() + this.turnMs;
    this.timer = setTimeout(() => this.timeUp(), this.turnMs);
    this.onChange();
  }
  timeUp() {
    this.say(`${this.current.name} ran out of time.`);
    this.last = []; this.scoreless++; this.advance();
  }
  advance() {
    // Two rounds in a row without anyone scoring ends the game.
    if (this.active.length < 2 || this.scoreless >= this.active.length * 2) { this.finish(null); return; }
    do this.turn = (this.turn + 1) % this.players.length; while (this.current.left);
    this.beginTurn();
  }
  // Is it this player's turn, and still the turn they were looking at when they pressed the button?
  notNow(player, turnNo) { return this.current !== player || turnNo !== this.turnNo ? { error: 'It is not your turn.' } : null; }
  takeTiles(player, ids) {   // the player's own tiles with these ids, or null if any is not theirs
    if (!Array.isArray(ids) || !ids.length || ids.length > RACK || new Set(ids).size !== ids.length) return null;
    const tiles = ids.map(id => player.rack.find(t => t.id === id));
    return tiles.every(Boolean) ? tiles : null;
  }

  // Which of the words made by these tiles are real, in evaluate()'s order. For the page's green outlines; changes nothing.
  check(tiles) {
    const ok = Array.isArray(tiles) && tiles.length <= RACK && tiles.every(t => Number.isInteger(t?.i) && t.i >= 0 && t.i < SIZE * SIZE && /^[A-Z]$/.test(t.l));
    const r = ok ? evaluate(this.board, tiles.map(t => ({ i: t.i, l: t.l, blank: !!t.blank }))) : {};
    return (r.words || []).map(w => this.isWord(w.word));
  }
  play(player, turnNo, moves) {
    const no = this.notNow(player, turnNo); if (no) return no;
    const tiles = this.takeTiles(player, Array.isArray(moves) ? moves.map(m => m?.id) : null);
    if (!tiles) return { error: 'Those tiles are not on your rack.' };
    const placed = [];
    for (const [k, m] of moves.entries()) {
      const blank = tiles[k].l === '?';
      if (!Number.isInteger(m.i) || m.i < 0 || m.i >= SIZE * SIZE || (blank && !/^[A-Z]$/.test(m.l))) return { error: 'That move does not make sense.' };
      placed.push({ i: m.i, l: blank ? m.l : tiles[k].l, blank });
    }
    const r = evaluate(this.board, placed); if (r.error) return r;
    const bad = [...new Set(r.words.map(w => w.word))].filter(w => !this.isWord(w));
    if (bad.length) return { error: `${bad.join(' and ')} ${bad.length > 1 ? 'are' : 'is'} not in the dictionary. Try another word.` };
    for (const p of placed) this.board[p.i] = { l: p.l, blank: p.blank };
    player.rack = player.rack.filter(t => !tiles.includes(t));
    const percent = speedPercent(this.deadline - Date.now(), this.turnMs), speed = Math.round(r.score * percent / 100);
    player.score += r.score + speed; this.draw(player);
    this.scored = { turnNo, id: player.id, cells: r.words[0].cells, points: r.score + speed };   // for the stars on everyone's page
    this.last = placed.map(p => p.i); this.scoreless = 0;
    this.say(`${player.name} played ${r.words.map(w => w.word).join(', ')} for ${r.score + speed}.${speed ? ` That includes ${speed} for speed.` : ''}${r.bonus ? ' All seven tiles, 50 bonus!' : ''}`);
    if (!player.rack.length) this.finish(player); else this.advance();
    return {};
  }
  swap(player, turnNo, ids) {
    const no = this.notNow(player, turnNo); if (no) return no;
    if (this.bag.length < RACK) return { error: `You can only swap while there are at least ${RACK} tiles in the bag.` };
    const tiles = this.takeTiles(player, ids); if (!tiles) return { error: 'Pick the tiles you want to swap.' };
    player.rack = player.rack.filter(t => !tiles.includes(t));
    this.draw(player); this.bag.push(...tiles); shuffle(this.bag);
    this.say(`${player.name} swapped ${tiles.length} ${tiles.length > 1 ? 'tiles' : 'tile'}.`);
    this.last = []; this.scoreless++; this.advance(); return {};
  }
  pass(player, turnNo) {
    const no = this.notNow(player, turnNo); if (no) return no;
    this.say(`${player.name} passed.`);
    this.last = []; this.scoreless++; this.advance(); return {};
  }
  leave(player) {
    if (player.left || !this.players.includes(player)) return;
    const wasTurn = this.current === player;
    if (this.phase === 'lobby') this.players = this.players.filter(p => p !== player);
    else player.left = true;
    if (this.hostId === player.id) this.hostId = (this.active.find(p => p.online) || this.active[0])?.id ?? null;
    if (this.phase === 'playing') {
      this.bag.push(...player.rack); shuffle(this.bag); player.rack = [];
      this.say(`${player.name} left the game.`);
      if (this.active.length < 2) { this.finish(null); return; }
      if (wasTurn) { this.advance(); return; }
    }
    this.onChange();
  }
  remove(player, id) {   // the host takes someone out of the lobby
    const other = this.players.find(p => p.id === id);
    if (this.phase !== 'lobby' || player.id !== this.hostId || !other || other === player) return null;
    this.leave(other); return other;
  }
  finish(out) {   // out: the player who used their last tile, if anyone did
    clearTimeout(this.timer); this.phase = 'over';
    for (const p of this.active) {
      const lost = tileSum(p.rack); if (!lost) continue;
      p.score -= lost; if (out) out.score += lost;
      this.say(`${p.name} loses ${lost} for tiles left over${out ? `, and ${out.name} gets them` : ''}.`);
    }
    const best = Math.max(...this.active.map(p => p.score));
    this.winners = this.active.filter(p => p.score === best).map(p => p.id);
    this.onChange();
  }
  again(player) {   // back to the lobby with the same people and code
    if (this.phase !== 'over' || player.id !== this.hostId) return { error: 'Only the person who made the game can start another.' };
    this.players = this.active; this.clear(); for (const p of this.players) { p.score = 0; p.rack = []; }
    this.phase = 'lobby'; this.onChange(); return {};
  }
  close() { clearTimeout(this.timer); }

  // What one player is allowed to see: never the bag's contents or anyone else's tiles.
  view(player) {
    const { code, phase, board, last, scored, log, hostId, winners, turnNo } = this;
    return {
      t: 'state', code, phase, board, last, scored, winners, turnNo, hostId, log: log.slice(-30), me: player.id, bag: this.bag.length, turn: this.current?.id ?? null,
      msLeft: phase === 'playing' ? Math.max(0, this.deadline - Date.now()) : 0, turnMs: this.turnMs, rack: player.rack,
      players: this.players.map(p => ({ id: p.id, name: p.name, score: p.score, tiles: p.rack.length, online: p.online, left: p.left })),
    };
  }
}
