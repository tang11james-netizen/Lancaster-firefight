// Online Scrabble, served under /scrabble by the site's web server (../server.mjs). Unlike the Lancaster game, the
// server runs the whole game, so nobody's page can see other racks or stop the clock. Rooms live in memory:
// restarting the server ends any games being played.
import fs from 'fs';
import crypto from 'crypto';
import zlib from 'zlib';
import { extname } from 'path';
import { WebSocketServer } from 'ws';
import { Game } from './game.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // no I or O (they look like 1 and 0)
const MAX_ROOMS = 300, EMPTY_MS = 30 * 60 * 1000, MAX_TRIES = 20;

let words = null;
export function isWord(w) {
  words ??= new Set(zlib.gunzipSync(fs.readFileSync(new URL('./words.txt.gz', import.meta.url))).toString().split('\n').filter(Boolean));
  return words.has(w.toLowerCase());
}

export function createScrabble({ turnMs, maxRooms = MAX_ROOMS } = {}) {
  const rooms = new Map();   // code -> { game, sockets: Map(player -> ws), emptySince }
  const files = new Map(fs.readdirSync(new URL('./public/', import.meta.url)).map(f => [f, new URL(`./public/${f}`, import.meta.url)]));
  const send = (ws, m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

  // Answers requests for /scrabble pages. Returns false when the path is not ours.
  function http(req, res, path) {
    if (path === '/scrabble') { res.writeHead(302, { Location: '/scrabble/' + (new URL(req.url, 'http://x').search) }).end(); return true; }
    if (!path.startsWith('/scrabble/')) return false;
    const file = files.get(path.slice('/scrabble/'.length) || 'index.html');
    if (!file) { res.writeHead(404).end('Not found'); return true; }
    fs.promises.readFile(file).then(
      body => res.writeHead(200, { 'Content-Type': TYPES[extname(file.pathname)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body),
      () => res.writeHead(404).end('Not found'));
    return true;
  }

  function openRoom() {
    let code; do code = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
    const room = { sockets: new Map(), emptySince: 0 };
    room.game = new Game({ code, isWord, turnMs, onChange: () => { for (const [p, ws] of room.sockets) send(ws, room.game.view(p)); } });
    rooms.set(code, room); return room;
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  function upgrade(req, socket, head, path) {
    if (path !== '/scrabble/ws') return false;
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws)); return true;
  }
  wss.on('connection', ws => {
    let room = null, player = null, tries = 0;
    ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; }); ws.on('error', () => {});
    const sit = (r, p) => {
      const old = r.sockets.get(p);
      room = r; player = p; p.online = true; r.emptySince = 0; r.sockets.set(p, ws);
      if (old && old !== ws) old.close(4001, 'opened elsewhere');
      send(ws, { t: 'seat', code: r.game.code, token: p.token }); r.game.onChange();
    };
    ws.on('message', data => {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'ping') { send(ws, { t: 'pong' }); return; }
      if (!player) {
        if (++tries > MAX_TRIES) { ws.close(); return; }
        if (m.t === 'create') {
          if (rooms.size >= maxRooms) { send(ws, { t: 'refused', msg: 'Too many games are running right now. Try again later.' }); return; }
          const r = openRoom(); sit(r, r.game.join(m.name).player);
          setTimeout(isWord, 50, 'a'); return;   // load the dictionary now, so the first word played is judged without a wait
        }
        const r = rooms.get(String(m.code || '').trim().toUpperCase());
        if (m.t === 'rejoin') {
          const p = r?.game.players.find(q => q.token === m.token && !q.left);
          if (p) sit(r, p); else send(ws, { t: 'gone', msg: 'That game has finished or was closed.' });
        } else if (m.t === 'join') {
          if (!r) { send(ws, { t: 'refused', msg: 'No game with that code. Check the letters with whoever sent it.' }); return; }
          const j = r.game.join(m.name); if (j.error) send(ws, { t: 'refused', msg: j.error }); else sit(r, j.player);
        }
        return;
      }
      if (room.sockets.get(player) !== ws) return;   // this seat has been opened somewhere else
      const g = room.game; let r = null;
      if (m.t === 'start') r = g.start(player);
      else if (m.t === 'play') r = g.play(player, m.turnNo, m.tiles);
      else if (m.t === 'check') { send(ws, { t: 'checked', key: m.key, good: g.check(m.tiles) }); return; }
      else if (m.t === 'swap') r = g.swap(player, m.turnNo, m.ids);
      else if (m.t === 'pass') r = g.pass(player, m.turnNo);
      else if (m.t === 'again') r = g.again(player);
      else if (m.t === 'remove') { const p = g.remove(player, m.id); if (p) { send(room.sockets.get(p), { t: 'gone', msg: 'You were taken out of the game.' }); room.sockets.delete(p); } }
      else if (m.t === 'leave') { room.sockets.delete(player); g.leave(player); if (!g.active.length) { g.close(); rooms.delete(g.code); } room = player = null; }
      if (r?.error) send(ws, { t: 'error', msg: r.error });
    });
    ws.on('close', () => {
      if (!player || room.sockets.get(player) !== ws) return;
      room.sockets.delete(player); player.online = false;
      if (!room.sockets.size) room.emptySince = Date.now();
      room.game.onChange();
    });
  });
  const sweep = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
    for (const [code, r] of rooms) if (!r.sockets.size && Date.now() - r.emptySince > EMPTY_MS) { r.game.close(); rooms.delete(code); }
  }, 30000);
  sweep.unref();
  return { http, upgrade, rooms };
}
