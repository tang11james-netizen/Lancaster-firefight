// Checks Scrabble's rules, turn clock, scoring and online rooms. Run: npm run test:scrabble
import assert from 'assert/strict';
import http from 'http';
import { WebSocket } from 'ws';
import { evaluate, speedPercent, TILES, CENTRE, premium } from '../scrabble/public/rules.js';
import { Game } from '../scrabble/game.mjs';
import { createScrabble, isWord } from '../scrabble/server.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const tiles = (word, at, step = 1) => [...word].map((l, k) => ({ i: at + k * step, l, blank: false }));
const lay = (board, placed) => { for (const p of placed) board[p.i] = { l: p.l, blank: p.blank }; };

// The bag and the board
assert.equal(Object.values(TILES).reduce((a, [n]) => a + n, 0), 60);
for (let i = 0; i < 225; i++) { const r = Math.floor(i / 15), c = i % 15; assert.equal(premium(i), premium(c * 15 + r)); assert.equal(premium(i), premium(224 - i)); }

assert.deepEqual([180, 90, 60, 5, 0, -5].map(s => speedPercent(s * 1000, 180000)), [15, 8, 5, 0, 0, 0]);

// Placing and scoring
const empty = () => Array(225).fill(null);
assert.match(evaluate(empty(), tiles('CAT', 0)).error, /star/);
assert.match(evaluate(empty(), tiles('A', CENTRE)).error, /two letters/);
assert.equal(evaluate(empty(), tiles('CAT', CENTRE)).score, 10);
assert.equal(evaluate(empty(), tiles('QUIZZED', CENTRE - 3)).bonus, 50);
const b = empty(); lay(b, tiles('CAT', CENTRE));
assert.match(evaluate(b, tiles('DOG', 0)).error, /join/);
assert.match(evaluate(b, [...tiles('S', CENTRE + 3), ...tiles('S', CENTRE + 5)]).error, /gap/);
assert.match(evaluate(b, [...tiles('S', CENTRE + 3), ...tiles('S', CENTRE + 16)]).error, /straight/);
assert.match(evaluate(b, tiles('S', CENTRE)).error, /taken/);
assert.deepEqual(evaluate(b, tiles('S', CENTRE + 3)).words.map(w => [w.word, w.score]), [['CATS', 6]]);   // the star is not counted twice
assert.deepEqual(evaluate(b, tiles('SO', CENTRE + 3, 15)).words.map(w => w.word), ['SO', 'CATS']);
assert.deepEqual(evaluate(b, [{ i: CENTRE + 3, l: 'S', blank: true }]).score, 5);
const edge = empty(); lay(edge, tiles('AT', 13)); lay(edge, tiles('ON', CENTRE));
assert.deepEqual(evaluate(edge, tiles('E', 15)).error && true, true);   // words do not wrap round the edge
for (const w of ['QI', 'COLOUR', 'COLOR', 'OK']) assert(isWord(w), w);
assert(!isWord('XQZ'));

// A game, with chosen racks
const newGame = (n, turnMs = 60000) => {
  const g = new Game({ code: 'TEST', isWord, turnMs }); for (let k = 0; k < n; k++) g.join('Sam');
  assert.deepEqual(g.start(g.players[0]), {}); return g;
};
{
  const g = newGame(3); const [p, q, r] = g.players;
  assert.equal(new Set(g.players.map(x => x.name)).size, 3);
  assert.equal(g.bag.length, 60 - 21);
  p.rack = [...'CATS???'].map((l, k) => ({ id: 100 + k, l }));
  const mv = [100, 101, 102].map((id, k) => ({ id, i: CENTRE + k, l: 'Q' }));   // the letter sent for a normal tile is ignored
  assert.match(g.play(q, g.turnNo, mv).error, /not your turn/);
  assert.match(g.play(p, g.turnNo, [{ id: 999, i: CENTRE }]).error, /not on your rack/);
  assert.match(g.play(p, g.turnNo, [mv[0], mv[0]]).error, /not on your rack/);
  assert.match(g.play(p, g.turnNo, [{ id: 101, i: CENTRE }, { id: 100, i: CENTRE + 1 }]).error, /AC is not in/);
  assert.equal(g.current, p); assert.equal(p.rack.length, 7);
  assert.deepEqual(g.check(tiles('CAT', CENTRE)), [true]); assert.deepEqual(g.check(tiles('XQ', CENTRE)), [false]);
  for (const junk of [null, 'x', [null], [{ i: -1, l: 'A' }], tiles('CAT', 0)]) assert.deepEqual(g.check(junk), []);
  assert(g.board.every(x => !x));
  assert.deepEqual(g.play(p, g.turnNo, mv), {});
  assert.equal(p.score, 12); assert.equal(g.scored.points, 12); assert.match(g.log.at(-1), /for 12\. That includes 2 for speed/); assert.equal(p.rack.length, 7); assert.equal(g.current, q);
  assert.match(g.pass(q, g.turnNo - 1).error, /not your turn/);
  const ids = q.rack.slice(0, 3).map(t => t.id), bag = g.bag.length;
  assert.deepEqual(g.swap(q, g.turnNo, ids), {}); assert.equal(g.bag.length, bag); assert(!q.rack.some(t => ids.includes(t.id)));
  const v = JSON.stringify(g.view(p)); assert(!v.includes(r.token)); assert.equal(g.view(p).bag, g.bag.length);
  g.leave(r); assert.equal(g.current, p); assert.equal(g.bag.length + p.rack.length + q.rack.length, 60 - 3 + 0 + 0);
  g.deadline = Date.now() + 1000;   // nearly out of time: no speed bonus
  g.bag = []; p.rack = [{ id: 1, l: 'S' }]; q.rack = [{ id: 2, l: 'Q' }]; const before = p.score;
  assert.deepEqual(g.play(p, g.turnNo, [{ id: 1, i: CENTRE + 3 }]), {});
  assert.equal(g.phase, 'over'); assert.equal(p.score, before + 6 + 10); assert.equal(q.score, -10); assert.deepEqual(g.winners, [p.id]);
  const host = g.players.find(x => x.id === g.hostId); g.again(host); assert.equal(g.phase, 'lobby'); assert.equal(g.players.length, 2); g.close();
}
{ const g = newGame(2); for (let k = 0; k < 4; k++) g.pass(g.current, g.turnNo); assert.equal(g.phase, 'over'); }
{   // running out of time passes the turn, and four in a row ends a two-player game
  const g = newGame(2, 60), first = g.current; await wait(85); assert.notEqual(g.current, first); assert.match(g.log.at(-1), /ran out of time/);
  await wait(300); assert.equal(g.phase, 'over');
}

// Online rooms over real sockets
const s = createScrabble(); const server = http.createServer((q, r) => { if (!s.http(q, r, new URL(q.url, 'http://x').pathname)) r.writeHead(404).end(); });
server.on('upgrade', (q, k, h) => s.upgrade(q, k, h, q.url)); await new Promise(r => server.listen(0, r));
const base = `localhost:${server.address().port}/scrabble`;
const client = async first => {
  const c = { got: [], ws: new WebSocket(`ws://${base}/ws`) };
  c.ws.on('message', d => c.got.push(JSON.parse(d))); await new Promise(r => c.ws.on('open', r));
  c.send = async m => { c.ws.send(JSON.stringify(m)); await wait(40); }; c.last = t => c.got.filter(m => m.t === t).at(-1);
  await c.send(first); return c;
};
assert.equal((await fetch(`http://${base}`)).status, 200);
assert.equal((await fetch(`http://${base}/..%2fgame.mjs`)).status, 404);
const a = await client({ t: 'create', name: 'Ann' }), { code, token } = a.last('seat');
assert.match((await client({ t: 'join', code: '0000', name: 'X' })).last('refused').msg, /No game/);
const c = await client({ t: 'join', code: code.toLowerCase(), name: 'Bob' });
await c.send({ t: 'start' }); assert.match(c.last('error').msg, /Only the person/);
await a.send({ t: 'start' });
assert.equal(a.last('state').msLeft > 179000 && a.last('state').msLeft <= 180000, true);
assert.equal(c.last('state').rack.length, 7); assert.equal(c.last('state').bag, 46);
assert.match((await client({ t: 'join', code, name: 'Late' })).last('refused').msg, /already started/);
a.ws.close(); await wait(40); assert.equal(c.last('state').players.find(p => p.name === 'Ann').online, false);
const back = await client({ t: 'rejoin', code, token });
assert.deepEqual(back.last('state').rack, a.last('state').rack); assert.equal(c.last('state').players.every(p => p.online), true);
assert((await client({ t: 'rejoin', code, token: 'wrong' })).last('gone'));
for (const junk of ['{', 'null', '[]', '{"t":"play"}', '{"t":"play","turnNo":1,"tiles":[null]}', '{"t":"swap","turnNo":1,"ids":"x"}', 'x'.repeat(5000)]) c.ws.send(junk);
await wait(60); assert.equal(back.last('state').phase, 'playing');
await back.send({ t: 'leave' }); assert.equal(s.rooms.get(code).game.phase, 'over');
console.log('Scrabble checks passed.'); process.exit(0);
