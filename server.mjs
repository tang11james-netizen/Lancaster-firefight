// The host simulates the battlefield. The server owns room seats and routes
// each side's snapshots only to players sitting on that team.
import http from 'http';
import fs from 'fs';
import crypto from 'crypto';
import { extname, join, normalize } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import zlib from 'zlib';
import { WebSocketServer } from 'ws';
import { createScrabble } from './scrabble/server.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const port = Number(process.env.PORT ?? 8080);
const PASSWORD = process.env.GAME_PASSWORD || '';
const TOKEN = PASSWORD ? crypto.createHash('sha256').update('lancaster-firefight:' + PASSWORD).digest('hex').slice(0, 32) : '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' };

const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p.length === 2));
const allowed = req => !PASSWORD || cookies(req).lf_auth === TOKEN;
const loginPage = bad => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lancaster Firefight</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#2b2d24;color:#f4f2ea;font:17px system-ui,sans-serif}form{background:#3a3d31;padding:28px;border-radius:10px;display:grid;gap:12px;width:min(90vw,340px)}
input,button{font:inherit;padding:12px;border-radius:6px;border:1px solid #777}button{background:#c8a64a;border:0;font-weight:600}p{margin:0;color:#f0a080}</style></head>
<body><form method="post" action="/login"><b>Lancaster Firefight</b><label>Password<br><input type="password" name="pw" autofocus style="width:100%;box-sizing:border-box"></label>${bad ? '<p>Wrong password, try again.</p>' : ''}<button>Play</button></form></body></html>`;

const ZIP = new Set(['.json', '.js', '.html', '.css', '.svg']), gz = new Map();
const scrabble = createScrabble();
const pathOf = req => { try { return decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return null; } };   // null: a malformed address
const server = http.createServer(async (req, res) => {
  let urlPath = pathOf(req);
  if (urlPath === null) { res.writeHead(400).end('Bad address'); return; }
  if (urlPath === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (scrabble.http(req, res, urlPath)) return;   // before the password: friends only need the game code
  if (PASSWORD && urlPath === '/login' && req.method === 'POST') {
    let body = ''; req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      const pw = new URLSearchParams(body).get('pw') || '';
      if (pw === PASSWORD) res.writeHead(303, { Location: '/', 'Set-Cookie': `lf_auth=${TOKEN}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` }).end();
      else res.writeHead(401, { 'Content-Type': 'text/html' }).end(loginPage(true));
    });
    return;
  }
  if (!allowed(req)) { res.writeHead(urlPath === '/' || urlPath.endsWith('.html') ? 200 : 401, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(loginPage(false)); return; }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = normalize(join(root, urlPath)); // works with / or \\ separators (Windows)
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const head = { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' /* the iPad always checks for newer files, never mixes old and new code */ };
    // Text files (the big map JSON above all) are sent gzipped: several times smaller. Kept in memory until the file changes.
    if (ZIP.has(extname(file)) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const st = await fs.promises.stat(file), c = gz.get(file);
      let body = c && c.mtime === st.mtimeMs ? c.body : null;
      if (!body) { body = zlib.gzipSync(await fs.promises.readFile(file), { level: 6 }); gz.set(file, { mtime: st.mtimeMs, body }); }
      res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' }).end(body); return;
    }
    const body = await fs.promises.readFile(file); res.writeHead(200, head).end(body); }
  catch { res.writeHead(404).end('Not found'); }
});

// --- Online rooms ---
const rooms = new Map();   // code -> room
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // no I or O (they look like 1 and 0)
const newCode = () => { for (;;) { const c = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); if (!rooms.has(c)) return c; } };
const tell = (ws, m) => { if (ws && ws.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20, perMessageDeflate: { threshold: 512 } });
server.on('upgrade', (req, socket, head) => {
  const path = pathOf(req);
  if (scrabble.upgrade(req, socket, head, path)) return;
  if (path !== '/play' || !allowed(req)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});
const sides = ['blue', 'red'];
function seats(r, team) {
  return r.slots[team] - Number(r.hostTeam === team) - [...r.players.values()].filter(p => p.team === team).length;
}
function broadcast(r, message, team) {
  const data = JSON.stringify(message);
  for (const [ws, p] of r.players) if (!team || p.team === team && p.ready) tell(ws, data);
}
function roster(r) {
  const counts = side => [...r.players.values()].filter(p => p.ready && p.team === side).length;
  const m = { t:'roster', blue:counts('blue'), red:counts('red'), slots:r.slots, hostTeam:r.hostTeam };
  tell(r.host, m);
  broadcast(r, m);
}
wss.on('connection', ws => {
  let room = null;
  const fail = msg => { tell(ws, { t:'error', msg }); ws.close(); };
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', data => {
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || m.t === 'ping') return;
    if (!room) {
      if (m.t === 'host' && sides.includes(m.team)) {
        const slots = m.slots || { blue:1, red:1 };
        if (!sides.every(k => Number.isInteger(slots[k]) && slots[k]>=0 && slots[k]<=4) ||
            !slots[m.team] || slots.red+slots.blue<2) return fail('Choose 2–4 players together or up to four per side.');
        const code = newCode();
        room = { code, host:ws, token:crypto.randomBytes(24).toString('hex'), players:new Map(),
          hostTeam:m.team, slots, small:!!m.small };
        rooms.set(code, room);
        tell(ws, { t:'room', code, token:room.token });
      } else if (m.t === 'rejoin') {
        const r = rooms.get(m.code);
        if (!r || m.token !== r.token) return fail('Host session expired.');
        room = r;
        clearTimeout(r.hostGone);
        const old = r.host;
        r.host = ws;
        old?.close();
        tell(ws, { t:'room', code:r.code, back:true });
        broadcast(r, { t:'hostup' });
        roster(r);
      } else if (m.t === 'join') {
        const r = rooms.get(String(m.code || '').trim().toUpperCase());
        if (!r) return fail('No game with that code. Check the letters or ask for a new code.');
        const open = sides.filter(k => seats(r,k)>0);
        if (!open.length) return fail('That game is full.');
        if (!m.team && open.length>1) {
          tell(ws, { t:'choose', blue:seats(r,'blue'), red:seats(r,'red') });
          return;
        }
        const team = m.team || open[0];
        if (!open.includes(team)) return fail('That team is full. Join again to see available places.');
        room = r;
        r.players.set(ws, { team, ready:false });
        tell(ws, { t:'joined', code:r.code, team, small:r.small });
        roster(r);
      } else fail('Unknown request.');
      return;
    }
    if (room.host === ws) {
      if (m.t==='cancel') {
        broadcast(room,{t:'closed'});
        rooms.delete(room.code);
        room.host=null;
        return;
      }
      if ((m.t === 'full' || m.t === 'd') && sides.includes(m.team)) broadcast(room, m, m.team);
      return;
    }
    const p = room.players.get(ws);
    if (!p) return;
    if (m.t === 'ready' && !p.ready) {
      p.ready = true;
      roster(room);
    } else if (p.ready && (m.t === 'cmd' || m.t === 'spd')) {
      tell(room.host, { t:m.t, c:m.c, v:m.v, team:p.team });
    }
  });
  ws.on('close', () => {
    if (!room) return;
    if (room.players.delete(ws)) roster(room);
    if (room.host === ws) {
      room.host = null;
      broadcast(room, { t:'hostdown' });
      const r = room;
      r.hostGone = setTimeout(() => {
        if (r.host) return;
        broadcast(r, { t:'closed' });
        rooms.delete(r.code);
      }, 10 * 60 * 1000);
    }
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch {} } }, 30000);

server.listen(port, '0.0.0.0', () => {
  const port = server.address().port;
  console.log(`Lancaster Firefight running.${PASSWORD ? ' (password protected)' : ''}\n  On this computer:  http://localhost:${port}`);
  const lan = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  for (const a of lan) console.log(`  On iPad / phone (same wifi):  http://${a}:${port}`);
  if (!lan.length) console.log('  (no wifi/network address found, so other devices cannot connect)');
});
