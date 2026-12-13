// The game's web server: sends the game files, and pairs two players for online games.
// Runs on Yusuf's PC (npm start) or on a host such as Render (it uses the PORT it is given).
// Online games: the first player's page asks for a room and gets a 4-letter code; the second player's page joins
// with that code; from then on the server just passes messages between the two pages (the first player's page runs
// the game). Optional password: set GAME_PASSWORD and every visitor has to type it once (remembered for a year).
import http from 'http';
import fs from 'fs';
import crypto from 'crypto';
import { extname, join, normalize } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import zlib from 'zlib';
import { WebSocketServer } from 'ws';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const port = +process.env.PORT || 8080;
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
const server = http.createServer(async (req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (urlPath === '/healthz') { res.writeHead(200).end('ok'); return; }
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
const rooms = new Map();   // code -> { host, guest, hostTeam, hostGone }
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // no I or O (they look like 1 and 0)
const newCode = () => { for (;;) { const c = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); if (!rooms.has(c)) return c; } };
const tell = (ws, m) => { if (ws && ws.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20, perMessageDeflate: { threshold: 512 } });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/play' || !allowed(req)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});
wss.on('connection', ws => {
  let room = null, role = null;
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data, isBinary) => {
    const s = data.toString();
    if (!room) {   // the first message says who this is
      let m; try { m = JSON.parse(s); } catch { return; }
      if (m.t === 'host' && (m.team === 'blue' || m.team === 'red')) {
        const code = newCode(); room = { code, host: ws, guest: null, hostTeam: m.team, hostGone: null }; rooms.set(code, room); role = 'host';
        tell(ws, { t: 'room', code });
      } else if (m.t === 'rejoin' && rooms.has(String(m.code))) {   // the host's line dropped and came back
        room = rooms.get(String(m.code)); clearTimeout(room.hostGone); room.host = ws; role = 'host';
        tell(ws, { t: 'room', code: room.code, back: true }); tell(room.guest, { t: 'hostup' });
      } else if (m.t === 'join') {
        const r = rooms.get(String(m.code || '').trim().toUpperCase());
        if (!r) { tell(ws, { t: 'error', msg: 'No game with that code. Check the letters, or ask the other player to start a new game.' }); ws.close(); return; }
        if (r.guest && r.guest.readyState === 1) { tell(ws, { t: 'error', msg: 'That game already has two players.' }); ws.close(); return; }
        room = r; role = 'guest'; r.guest = ws;
        tell(ws, { t: 'joined', code: r.code, team: r.hostTeam === 'blue' ? 'red' : 'blue' }); tell(r.host, { t: 'peer' });
      } else { tell(ws, { t: 'error', msg: 'Unknown request.' }); ws.close(); }
      return;
    }
    if (s === '{"t":"ping"}') return;
    tell(role === 'host' ? room.guest : room.host, s);   // pass it on to the other player
  });
  ws.on('close', () => {
    if (!room) return;
    if (role === 'guest' && room.guest === ws) { room.guest = null; tell(room.host, { t: 'left' }); }
    if (role === 'host' && room.host === ws) {   // keep the room 10 minutes in case the host comes back
      room.host = null; tell(room.guest, { t: 'hostdown' });
      const r = room; r.hostGone = setTimeout(() => { if (!r.host) { tell(r.guest, { t: 'closed' }); rooms.delete(r.code); } }, 10 * 60 * 1000);
    }
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch {} } }, 30000);

server.listen(port, '0.0.0.0', () => {
  console.log(`Lancaster Firefight running.${PASSWORD ? ' (password protected)' : ''}\n  On this computer:  http://localhost:${port}`);
  const lan = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  for (const a of lan) console.log(`  On iPad / phone (same wifi):  http://${a}:${port}`);
  if (!lan.length) console.log('  (no wifi/network address found, so other devices cannot connect)');
});
