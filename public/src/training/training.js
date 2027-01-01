// Training mode: judging range and shooting, with the M4 and its Trijicon ACOG or the AK-47 and its PSO-1.
// Drag the sight over the target, read its marks, enter the range to see the true one, and fire five rounds.
import { TARGET, FINDER, nextTarget, place, judge, tell, tellPso, points, group, tellGroup, ground } from './range.js';
import { GUNS, shoot } from './ballistics.js';
import { paint } from './scene.js';
import { drawTarget, drawBody, BODY, drawReticle, drawExample, drawCard, holdOver } from './sight.js';

// Both sights are 4x: through the lens everything is four times as large as beside it, also when the view is enlarged.
const LENS = 0.0375, POWER = 4, HORIZON = 0.42, ROUNDS = 5;   // half the lens's view in radians, magnification, skyline's place on the screen
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const HELP = {
  acog: `<p>Drag the sight over the target and rest the board's lower edge on each bar in turn. The board is as wide as a person's shoulders (19 inches), and each bar is exactly that wide at its own range. The bar that matches it from side to side gives you the range.</p>
    <div class="tExamples">${[100, 200, 300, 400, 500, 600, 700, 800].map(r => `<figure><canvas data-range="${r}"></canvas><figcaption>${r} m</figcaption></figure>`).join('')}</div>
    <p>The bars from top to bottom are 400, 500, 600, 700 and 800 m. For 300 m, use the foot of the red chevron. To shoot, put the mark for the range on the middle of the target. Up to 200 m, use the tip of the chevron.</p>`,
  pso: `<p>Use the curve at the lower left. Stand the foot of the target's posts on the flat line and move sideways until the top of the helmet touches the curve. The number there is the range in hundreds of metres. It is made for a person 1.7 m tall, and the target stands exactly that high.</p>
    <div class="tExamples four">${[200, 400, 600, 800].map(r => `<figure><canvas data-range="${r}"></canvas><figcaption>${r} m</figcaption></figure>`).join('')}</div>
    <p>To shoot, set the range drum to the range and put the tip of the top chevron on the middle of the target. The three lower chevrons are for 1100 to 1300 m. The scale beside the top chevron counts thousandths: one step is 10 cm at 100 m.</p>`,
};

export function openTraining(onExit) {
  const el = document.createElement('div'); el.id = 'training';
  el.innerHTML = `<div class="tView"><canvas aria-label="Open grassland seen past a rifle sight. Drag to move the sight, tap to lower or raise the rifle."></canvas>
      <div class="tTop"><button data-do="exit">Menu</button><span class="tTools" role="group" aria-label="Rifle">${Object.entries(GUNS).map(([k, n]) => `<button data-gun="${k}">${n.name}<small>${n.sight}</small></button>`).join('')}</span><button data-do="guide">How to</button></div>
      <div class="tLow"><div class="tLeft"><div class="tDrum" hidden><span>Range drum</span><button data-drum="-50" aria-label="Drum down 50 metres">−</button><output aria-label="Range drum"></output><button data-drum="50" aria-label="Drum up 50 metres">+</button></div>
        <span class="tTools"><button data-do="find">Find target</button><button data-do="closer" aria-pressed="false">Look closer</button></span></div>
        <button data-do="fire" class="tFire">Shoot<small></small></button></div>
      <p class="tWait" role="status">Preparing the ground…</p></div>
    <div class="tDock"><div class="tAsk">
        <div class="tField"><span id="tLabel">How far away is the target?</span><output id="tGuess" aria-labelledby="tLabel" aria-live="polite"></output></div>
        <div class="tKeys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<button data-key="${n}">${n}</button>`).join('')}<button data-key="del" aria-label="Delete last digit">⌫</button><button data-do="check" class="go">Check range</button></div>
      </div>
      <div class="tResult" hidden><div role="status"></div><button data-do="next" class="go">Next target</button></div>
      <p class="tScore"></p></div>
    <dialog class="tGuide" aria-label="How to use the sight"><h2></h2><div></div>
      <p>Tap the view to lower the rifle and look over the ground. Tap where you want to look and the sight comes up there. Targets stand from 100 to 800 m away, at every 50 m. Each tap on Shoot fires one of your five rounds, and then you see the holes.</p>
      <button data-do="closeGuide" class="go">Start</button></dialog>
    <dialog class="tCard" aria-label="Your five shots"><canvas></canvas><div><h2></h2><p></p><p></p>
      <span class="tTools"><button data-do="again">Shoot again</button><button data-do="next" class="go">Next target</button></span></div></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), guide = $('.tGuide'), card = $('.tCard');
  const clean = drawTarget(), bodies = { acog: drawBody('acog'), pso: drawBody('pso') };
  const board = document.createElement('canvas'); board.width = clean.width; board.height = clean.height;   // the target with its holes
  let W = 0, H = 0, dpr = 1, R = 0, scope = 0, near = 0;   // view size, lens radius, pixels per radian through the lens and past it
  let far = null, sharp = null, ready = false, closed = false, painted = 0;
  let aim = { az: 0, el: -0.03 }, zoom = 1, goal = null, mark = null, guess = '', answer = null, frame = 0, before = 1;
  let lowered = false, down = 0, last = 0;   // the rifle out of the way: down runs from 0 (at the eye) to 1 (out of view)
  let gun = GUNS.m4, drum = 300, left = ROUNDS, shots = [], flying = [], puffs = [], trails = [], kick = 0, kickSide = 1, kicked = 0, firedAt = -1e9, turn = 0;
  const tally = { shots: 0, near: 0, sum: 0 };
  try { if (localStorage.getItem('lancaster-training-gun') === 'ak') gun = GUNS.ak; } catch {}
  const pso = () => gun.scope === 'pso';

  function resize() {
    const r = $('.tView').getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const tall = H < innerHeight - 20 ? innerHeight * 0.83 : H;   // from the window, so the answer panel's height doesn't change the picture
    R = clamp(Math.min(tall * 0.36, W * 0.42), 60, 340); scope = R / LENS; near = scope / POWER;
    if (ready && reach() > painted + 0.001 && painted < 0.55) build(); else draw();
  }
  const reach = () => W / near / 2;   // half the visible width, radians
  const X = az => W / 2 + az * near, Y = e => H * HORIZON - e * near;
  const limit = p => { const a = reach(); p.az = clamp(p.az, -a, a); p.el = clamp(p.el, -Math.min(0.3, H * (1 - HORIZON) / near), 0.06); return p; };

  async function build() {   // the ground, painted to cover this screen (again only if it is turned to a wider one)
    ready = false; $('.tWait').hidden = false; $('.tFire').disabled = true;
    const half = clamp(Math.max(W, innerHeight) / near / 2, 0.2, 0.55), say = t => { if (!closed) $('.tWait').textContent = `Preparing the ground… ${Math.round(t * 100)}%`; };
    const edge = Math.min(half, 0.42) + LENS, pw = Math.min(2400, near * dpr), ps = Math.min(10000, scope * dpr), view = (a, e, b, d, ppr) => ({ az: a, el: e, ppr, w: Math.ceil((b - a) * ppr), h: Math.ceil((e - d) * ppr) });
    const wideView = view(-half - 0.13, 0.42, half + 0.13, -0.46, pw); wideView.pic = await paint(wideView, t => say(t * 0.3)); if (closed) return;
    const strips = []; for (let k = 0; k < 2; k++) { const v = view(k ? 0 : -edge, 0.045, k ? edge : 0, -0.1, ps); v.pic = await paint(v, t => say(0.3 + (k + t) * 0.35)); if (closed) return; strips.push(v); }
    sharp = strips; far = wideView; painted = half; ready = true; $('.tWait').hidden = true;
    if (!mark) next(); else { show(); draw(); }
    if (reach() > painted + 0.001 && painted < 0.55) build();
  }

  const fresh = () => { turn++; left = ROUNDS; shots = []; flying = []; trails = []; const q = board.getContext('2d'); q.clearRect(0, 0, board.width, board.height); q.drawImage(clean, 0, 0); };
  function next() {
    if (!ready) return;
    card.close(); if (answer) zoomTo(before);   // back to the player's own view
    answer = null; guess = ''; goal = null; puffs = []; fresh();
    mark = nextTarget(Math.min(reach() * 0.85, 0.4), mark);
    $('.tAsk').hidden = false; $('.tResult').hidden = true; show(); draw();
  }
  function show() {
    $('#tGuess').textContent = guess ? guess + ' m' : '– m'; $('[data-do=check]').disabled = !(+guess > 0);
    $('.tScore').textContent = tally.shots ? `${tally.near} of ${tally.shots} within 50 m · average miss ${Math.round(tally.sum / tally.shots)} m` : `${gun.name}, ${gun.sight} 4×, ${gun.ammo}. Tap the view to lower or raise the rifle.`;
    for (const b of el.querySelectorAll('[data-gun]')) b.setAttribute('aria-pressed', GUNS[b.dataset.gun] === gun);
    $('.tDrum').hidden = !pso(); $('.tDrum output').textContent = drum + ' m';
    $('.tFire').disabled = !ready || !left; $('.tFire small').textContent = left ? `${left} left` : 'empty';
  }
  const press = k => { if (answer || !ready) return; if (k === 'del') guess = guess.slice(0, -1); else if (guess.length < 4 && (guess || k !== '0')) guess += k; show(); };
  const middle = () => mark.foot + TARGET.h / mark.range / 2;
  function check() {
    if (answer || !ready || !(+guess > 0)) return;
    answer = judge(+guess, mark.range); tally.shots++; tally.sum += answer.miss; if (answer.miss <= 50) tally.near++;
    before = zoom; explain(); $('.tAsk').hidden = true; $('.tResult').hidden = false;
  }
  // The true range, in the words of the sight in hand, with the sight laid on the target to show it.
  function explain() {
    const box = $('.tResult [role=status]'); box.textContent = '';
    const add = (tag, text) => { const n = document.createElement(tag); n.textContent = text; box.append(n); };
    add('strong', `True range: ${mark.range} m`); add('span', `${answer.grade}. You said ${+guess} m${answer.miss ? `, ${answer.where}` : ''}.`);
    add('span', pso() ? `${tellPso(mark.range)} The drum is now set to ${mark.range} m.` : tell(mark.range));
    lower(false); if (pso()) drum = mark.range;
    goal = pso() && mark.range >= 200 ? { az: mark.az - FINDER.x(mark.range) / 1000, el: mark.foot - TARGET.clear / mark.range + FINDER.base / 1000 }
      : { az: mark.az, el: middle() + (pso() ? 0 : holdOver(mark.range)) };   // the rangefinder or the right mark on the target
    zoomTo(pso() ? Math.max(1.7, Math.min(zoom, 2)) : Math.max(zoom, mark.range < 200 ? 1 : 2.4)); show(); draw();
  }
  function take(k) {
    if (GUNS[k] === gun || !ready) return; gun = GUNS[k]; try { localStorage.setItem('lancaster-training-gun', k); } catch {}
    fresh(); if (answer) explain(); show(); draw();
  }
  const zoomTo = z => { zoom = clamp(z, 1, 3.5); const b = $('[data-do=closer]'); b.setAttribute('aria-pressed', zoom > 1.2); b.textContent = zoom > 1.2 ? 'Normal view' : 'Look closer'; draw(); };

  // --- Shooting ---
  let audio = null, bang = null;
  async function sound() {   // the game's own rifle shot, loaded at the first touch
    if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); bang = await audio.decodeAudioData(await (await fetch('assets/sounds/shoot_rifle.mp3')).arrayBuffer()); } catch { bang = null; }
  }
  function fire() {
    if (!ready || !left || !mark) return; if (lowered) { lower(false); return; }
    const now = performance.now(); if (now - firedAt < 350 || down) return;
    firedAt = now; left--; goal = null;
    if (bang && audio.state === 'running') { const s = audio.createBufferSource(), v = audio.createGain(); s.buffer = bang; s.playbackRate.value = gun === GUNS.ak ? 0.82 : 1.04; v.gain.value = 0.5; s.connect(v).connect(audio.destination); s.start(); }
    // Follow this bullet: onto the board, or into the ground before or behind it.
    const a = { az: aim.az, el: aim.el }, path = shoot(gun, gun.zero || drum), spot = d => { const p = path(d); return { x: a.az * d + p.side, h: a.el * d + p.up, t: p.t }; };
    const hits = d => { const p = spot(d); return p.h <= ground(p.x, d) ? p : null; };
    let end = null, short = false; for (let d = 30; d < 1290 && !end; d += 2) { const p = hits(d); if (p) { end = { ...p, d }; short = d < mark.range; } }
    const p = spot(mark.range), shot = { x: p.x - mark.az * mark.range, y: p.h - middle() * mark.range, score: 0 };
    const px = (shot.x / TARGET.w + 0.5) * clean.width, py = (0.5 - shot.y / TARGET.h) * clean.height;
    if (!short && clean.getContext('2d').isPointInPath(clean.outline, px, py)) { shot.score = points(px, py); end = { ...p, d: mark.range }; }
    flying.push({ at: now + (end ? end.t : 2) * 1000, shot, end, px, py });
    // The tracer: this bullet's own path as seen from the eye, with the time it passes each point.
    const line = [], stop = end ? end.d : 1280; for (let d = 6; ; d = Math.min(stop, d + Math.max(1.5, d * 0.03))) { const q = spot(d); line.push({ az: q.x / d, el: q.h / d, t: now + q.t * 1000 }); if (d >= stop) break; }
    trails.push({ line, end: line.at(-1).t, rgb: gun === GUNS.ak ? '90,255,120' : '255,84,40' });
    kick = 1; kicked = now; kickSide = Math.random() < 0.5 ? -1 : 1; show(); draw();
  }
  function land(now) {
    for (const f of flying.filter(f => f.at <= now)) {
      shots.push(f.shot);
      if (f.shot.score) { const q = board.getContext('2d'); q.fillStyle = '#f2ede0'; q.beginPath(); q.arc(f.px, f.py, 4.6, 0, 7); q.fill(); q.fillStyle = '#050505'; q.beginPath(); q.arc(f.px, f.py, 2.8, 0, 7); q.fill(); }
      else if (f.end) puffs.push({ az: f.end.x / f.end.d, el: f.end.h / f.end.d, d: f.end.d, t: now });
    }
    flying = flying.filter(f => f.at > now); puffs = puffs.filter(p => now - p.t < 1100); trails = trails.filter(t => now - t.end < 650);
    if (shots.length === ROUNDS && !flying.length && !card.open) { const t = turn; shots.done || setTimeout(() => { if (t === turn && !closed) results(); }, 900); shots.done = true; }
  }
  function results() {
    const r = group(shots), [a, b] = card.querySelectorAll('p'); guide.close();
    card.querySelector('h2').textContent = `${r.hits} of ${ROUNDS} hit · ${r.score} points`; a.textContent = tellGroup(r);
    b.textContent = `${gun.name}, ${gun.ammo}, ${gun.sight}${pso() ? `, drum at ${drum} m` : ''}. ${answer ? `Target at ${mark.range} m.` : 'You haven\'t checked the range of this target yet.'}`;
    card.showModal(); drawCard(card.querySelector('canvas'), clean, shots, dpr);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lower = on => { if (lowered === on) return; lowered = on; last = 0; if (still.matches) down = on ? 1 : 0; draw(); };
  const draw = () => { if (!frame && !closed) frame = requestAnimationFrame(render); };
  // Draws a painted view and the target with (az, el) at (x, y), at the given pixels per radian.
  function world(views, ppr, x, y, az, e, now) {
    for (const v of views) g.drawImage(v.pic, x + (v.az - az) * ppr, y + (e - v.el) * ppr, v.w / v.ppr * ppr, v.h / v.ppr * ppr);
    if (!mark) return;
    const k = ppr / mark.range, w = TARGET.w * k, h = TARGET.h * k, tx = x + (mark.az - az) * ppr, ty = y + (e - mark.foot) * ppr, post = TARGET.clear * k;
    g.fillStyle = '#57492f'; for (const s of [-1, 1]) g.fillRect(tx + s * w * 0.27 - w * 0.05, ty - 1 / dpr, w * 0.1, post + 1 / dpr);
    g.drawImage(board, tx - w / 2, ty - h, w, h);
    for (const p of puffs) { const a = Math.max(0, now - p.t) / 1100, r = (0.25 + a * 0.9) * ppr / p.d; g.fillStyle = `rgba(150,124,84,${(0.75 * (1 - a)).toFixed(2)})`; g.beginPath(); g.ellipse(x + (p.az - az) * ppr, y + (e - p.el) * ppr - r * 0.8, r * 0.8, r, 0, 0, 7); g.fill(); }
  }
  // Tracers: a bright head with a short tail, and a faint line along the whole path that fades once it has landed.
  function tracers(ppr, x, y, az, e, size) {
    const now = performance.now(); g.save(); g.lineCap = g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    for (const { line, end, rgb } of trails) {
      let n = 0; while (n < line.length && line[n].t <= now) n++; if (!n) continue;
      const pts = line.slice(0, n), b = line[n], a = pts[n - 1];
      if (b) { const k = (now - a.t) / (b.t - a.t); pts.push({ az: a.az + (b.az - a.az) * k, el: a.el + (b.el - a.el) * k, t: now }); }
      const P = p => [x + (p.az - az) * ppr, y + (e - p.el) * ppr], stroke = (list, w, alpha) => { g.lineWidth = w; g.strokeStyle = `rgba(${rgb},${alpha.toFixed(2)})`; g.beginPath(); list.forEach(p => g.lineTo(...P(p))); g.stroke(); };
      const fade = now < end ? 1 : Math.max(0, 1 - (now - end) / 600); stroke(pts, 2 * size, 0.4 * fade);
      const head = P(pts.at(-1)), glow = now < end ? 1 : Math.max(0, 1 - (now - end) / 180); if (!glow) continue;
      stroke(pts.filter(p => p.t > now - 45), 3.5 * size, 0.9 * glow);
      const r = 8 * size, q = g.createRadialGradient(...head, 0, ...head, r); q.addColorStop(0, `rgba(255,255,235,${glow})`); q.addColorStop(0.25, `rgba(${rgb},${(0.9 * glow).toFixed(2)})`); q.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = q; g.beginPath(); g.arc(...head, r, 0, 7); g.fill();
    }
    g.restore();
  }
  function render(now = performance.now()) {
    frame = 0; if (!ready) return;
    const to = lowered ? 1 : 0;
    if (down !== to) { const step = last ? Math.min(0.05, (now - last) / 1000) / 0.32 : 0; last = now; down = lowered ? Math.min(1, down + step) : Math.max(0, down - step); if (down !== to) draw(); }
    if (goal) {
      const a = goal.az - aim.az, b = goal.el - aim.el;
      if (Math.hypot(a, b) * scope * zoom < 0.15) { aim = { ...goal }; goal = null; } else { aim.az += a * 0.16; aim.el += b * 0.16; draw(); }
    }
    land(performance.now()); if (flying.length || puffs.length || trails.length) draw();
    // Recoil: up and a little sideways, then back onto the same spot.
    kick = still.matches ? 0 : Math.exp(-Math.max(0, now - kicked) / 90); if (kick < 0.01) kick = 0; else draw();
    const jolt = { az: aim.az + kick * 0.003 * kickSide, el: aim.el + kick * 0.009 };
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const x0 = X(aim.az), y0 = Y(aim.el), wide = near * zoom;
    world([far], wide, x0, y0, aim.az, aim.el, now); tracers(wide, x0, y0, aim.az, aim.el, 0.5);
    if (down === 1) return;
    // Lowering it swings the lens down over the nearer ground.
    const ease = down * down * (3 - 2 * down), r = R * zoom, drop = ease * (H - y0 + r * 2.4), x = x0 + (jolt.az - aim.az) * wide + ease * r * 0.35, y = y0 - (jolt.el - aim.el) * wide + drop, k = r / BODY.r * (1 + kick * 0.03), ppr = scope * zoom;   // looking closer enlarges the whole picture, so the sight stays 4x
    const az = jolt.az + ease * r * 0.35 / wide, e = jolt.el - drop / wide;
    g.drawImage(bodies[gun.scope], x - BODY.cx * k, y - BODY.cy * k, BODY.w * k, BODY.h * k);
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    g.fillStyle = '#5d6d34'; g.fillRect(x - r, y - r, r * 2, r * 2); world([far, ...sharp], ppr, x, y, az, e, now); tracers(ppr, x, y, az, e, 1);
    g.save(); g.translate(x, y); drawReticle(g, ppr / 1000, answer ? mark.range : 0, gun.scope); g.restore();
    const q = g.createRadialGradient(x, y, r * 0.8, x, y, r * 1.01); q.addColorStop(0, 'rgba(4,5,3,0)'); q.addColorStop(0.6, 'rgba(4,5,3,.28)'); q.addColorStop(1, 'rgba(4,5,3,1)');
    g.fillStyle = q; g.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2); g.restore();
  }

  // One finger (or the mouse) drags the sight: quick drags keep up with the finger, slow ones move it finely.
  // A tap lowers the rifle; the next tap brings the sight up where it lands.
  const held = new Map(); let gap = 0, tap = null;
  const spread = () => { const [a, b] = [...held.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); held.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }); goal = null; tap = held.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; if (held.size === 2) gap = spread(); };
  canvas.onpointermove = e => {
    const p = held.get(e.pointerId); if (!p) return;
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    const dx = e.clientX - p.x, dy = e.clientY - p.y, speed = Math.hypot(dx, dy) / Math.max(4, e.timeStamp - p.t); Object.assign(p, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (held.size === 2) { const s = spread(); if (gap > 0) zoomTo(zoom * s / gap); gap = s; return; }
    if (held.size > 2 || lowered) return;
    const gain = clamp(speed * 2.2, 0.3 / zoom, 1); aim.az += dx * gain / near; aim.el -= dy * gain / near; limit(aim); draw();
  };
  canvas.onpointercancel = e => { held.delete(e.pointerId); tap = null; };
  canvas.onpointerup = e => {
    held.delete(e.pointerId); if (!tap || !ready) return;
    const quick = e.timeStamp - tap.t < 400, r = canvas.getBoundingClientRect(), tx = tap.x - r.left, ty = tap.y - r.top; tap = null; if (!quick) return;
    if (lowered) goal = limit({ az: aim.az + (tx - X(aim.az)) / near / zoom, el: aim.el - (ty - Y(aim.el)) / near / zoom });
    lower(!lowered);
  };
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  const acts = {
    exit: close, check, next, fire, closer: () => zoomTo(zoom > 1.2 ? 1 : pso() ? 1.7 : 2.4),
    again: () => { card.close(); fresh(); show(); draw(); },
    find: () => { if (ready) { lower(false); goal = { az: mark.az + 0.006, el: mark.foot + 0.008 }; draw(); } },
    guide: () => { guide.querySelector('h2').textContent = `${gun.name} with the ${gun.sight} sight`; guide.querySelector('div').innerHTML = HELP[gun.scope]; guide.showModal(); guide.scrollTop = 0; for (const c of guide.querySelectorAll('canvas')) drawExample(c, clean, +c.dataset.range, dpr, gun.scope); },
    closeGuide: () => guide.close(),
  };
  card.addEventListener('cancel', e => { e.preventDefault(); acts.again(); });
  el.addEventListener('pointerdown', sound); el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; sound();
    if (b.dataset.key) press(b.dataset.key); else if (b.dataset.gun) take(b.dataset.gun);
    else if (b.dataset.drum) { drum = clamp(drum + +b.dataset.drum, 100, 1000); show(); } else acts[b.dataset.do]();
  });
  function keys(e) {
    if (guide.open || card.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 0.0004 / zoom * (e.shiftKey ? 8 : 1), move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], onButton = e.target.closest && e.target.closest('button');
    if (move) { if (lowered) return; goal = null; aim.az += move[0] * step; aim.el += move[1] * step; limit(aim); draw(); }
    else if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del');
    else if (e.key === 'f' || e.key === 'F') { sound(); fire(); }
    else if (e.key === ' ' && !onButton) { goal = null; lower(!lowered); }
    else if (e.key === 'Enter' && !onButton) { if (answer) next(); else check(); } else return;
    e.preventDefault();
  }
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keys);
  function close() { closed = true; watch.disconnect(); removeEventListener('keydown', keys); cancelAnimationFrame(frame); if (audio) audio.close(); for (const v of [far, ...(sharp || [])]) if (v && v.pic) v.pic.width = v.pic.height = 0; el.remove(); onExit(); }

  fresh(); show(); resize(); acts.guide(); build();
  return { close, get state() { return { ready, mark, aim, zoom, lowered, down, answer, tally, gun: gun.name, drum, left, shots, tracers: trails.length, moving: !!goal, reach: reach() }; }, set(az, range) { mark = place(az, range); draw(); }, look(az, e, z = zoom) { goal = null; aim = { az, el: e }; zoomTo(z); }, middle };
}
