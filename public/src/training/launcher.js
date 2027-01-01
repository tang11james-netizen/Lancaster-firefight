// Desert launcher arcade: judge how far a made-up tank is with a ring sight, set the distance, and pop it with a made-up rocket.
import { TANK, EYE, NEAR, FAR, TANKS, TRIES, RINGS, ROCKETS, ringSize, tankAt, nextTank, path, fly, rangePoints, hitPoints, advice } from './arcade.js';
import { ZOOM, drawGlass, artReady, drawDesert, drawTank, drawRings, drawFrame, drawLesson } from './arcade-art.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), GLASS = 0.14, HORIZON = 0.4, BEST = 'lancaster-arcade-best';
const fig = (range, text, ring = 0) => `<figure><canvas data-range="${range}" data-ring="${ring}"></canvas><figcaption>${text}</figcaption></figure>`;
const HELP = `<p>Pop ten toy tanks. This is a made-up game: the tank, the launcher, the rockets and the sight are all invented, and distance is counted in hops.</p>
  <h3>1. Measure</h3><p>Put the star on the middle of the tank. Every tank is the same length, and each ring fits exactly round it at the distance written on the ring. Find the ring that touches both ends of the tank.</p>
  <div class="tExamples four">${RINGS.map(r => fig(r.hops, `Fits ring ${r.hops}<br>${r.hops} hops`)).join('')}</div>
  <p>If the ends fall between two rings, the distance is between their numbers. The gaps get smaller further out, so look closely.</p>
  <div class="tExamples four">${fig(28, 'Between 20 and 40<br>28 hops')}${fig(48, 'Between 40 and 60<br>48 hops')}${fig(69, 'Between 60 and 80<br>69 hops')}</div>
  <h3>2. Set the distance</h3><p>Type the number of hops and press Set distance. The launcher tips itself up, so the rocket curves over and comes down on the star at that distance. Your first number for each tank is the one that earns points. After a miss you can set a new one.</p>
  <h3>3. Shoot</h3><p>Tank standing still: put the star on its middle and press Launch.</p>
  <p>Tank driving: aim ahead of it. Each rocket has a colour, and so does one ring. Put the middle of the tank on the ring in your rocket's colour, so that it is driving towards the star. This works at every distance.</p>
  <div class="tExamples four">${Object.values(ROCKETS).map(r => fig(45, `${r.name}: ring ${r.hops}`, r.hops)).join('')}</div>
  <h3>The rockets</h3><ul>${Object.values(ROCKETS).map(r => `<li><span aria-hidden="true" class="tSymbol" style="color:${r.color}">${r.symbol}</span><b>${r.name}</b>, ${r.points} points. ${r.words}</li>`).join('')}</ul>
  <h3>Points</h3><p>Distance: 10 points within 2 hops, and one less for every further 2. Hit: the rocket's points, or half if only the pop reaches the tank. You have three rockets for each tank, and then it gets away.</p>
  <p>Drag to move the sight, or tap where you want it. On a keyboard: arrows aim, digits and Enter set the distance, Q, W and E pick a rocket, F launches.</p>`;

export function openLauncher(onExit) {
  const el = document.createElement('div'); el.id = 'training'; el.className = 'arcade';
  el.innerHTML = `<div class="tView"><canvas aria-label="A desert seen past a circular arcade lens. Drag to aim."></canvas>
      <div class="tTop"><button data-do="exit">Menu</button><span class="tTools" role="group" aria-label="Rocket">${Object.entries(ROCKETS).map(([k, r]) => `<button data-rocket="${k}"><span aria-hidden="true" class="tSymbol" style="color:${r.color}">${r.symbol}</span>${r.name}<small>${r.points} points</small></button>`).join('')}</span><button data-do="guide">How to</button></div>
      <p class="tHear" aria-live="polite"></p><div class="tLow"><strong class="aScore"></strong><button data-do="fire" class="tFire">Launch<small></small></button></div></div>
    <div class="tDock"><div class="tAsk"><div class="tField"><span id="aLabel">How many hops away?</span><output aria-labelledby="aLabel" aria-live="polite"></output></div>
      <div class="tKeys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<button data-key="${n}">${n}</button>`).join('')}<button data-key="del" aria-label="Delete last digit">⌫</button><button data-do="set" class="go">Set distance</button></div></div></div>
    <dialog class="tGuide" aria-label="Desert launcher help"><h2>Desert launcher</h2><p>Ten rounds in the desert. Drag or tap to move the ${ZOOM}× glass. The symbol and colour match your arcade pick. Distances are in fictional hops.</p><label><input type="checkbox" class="ringMode"> Show classic arcade rings (1×)</label><div class="ringHelp" hidden>${HELP}</div><button data-do="closeGuide" class="go">Play</button></dialog>
    <dialog class="tCard plain" aria-label="Your score"><div><h2></h2><p></p><p></p><span class="tTools"><button data-do="exit">Menu</button><button data-do="again" class="go" autofocus>Play again</button></span></div></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), guide = $('.tGuide'), card = $('.tCard'), desert = document.createElement('canvas');
  let W = 0, H = 0, dpr = 1, R = 0, ppr = 1, aim = { az: 0, el: -0.05 }, closed = false, frame = 0, last = 0, now = 0;
  let rings = false, kind = 'comet', tank = null, count = 0, points = 0, downs = 0, left = TRIES, typed = '', dist = 0, judged = null, shot = null, ended = 0, out = false, bits = [], trail = [], over = false, tipUntil = 0;

  const reach = () => W / ppr / 2, X = az => W / 2 + az * ppr, Y = e => H * HORIZON - e * ppr;
  const keep = () => { aim.az = clamp(aim.az, -reach(), reach()); aim.el = clamp(aim.el, -0.22, 0.05); };
  function resize() {
    const r = $('.tView').getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    R = clamp(Math.min(H * 0.36, W * 0.42), 50, 330); ppr = R / GLASS; drawDesert(desert, canvas.width, canvas.height, H * HORIZON * dpr, ppr * dpr); keep();
    if (!tank) again(); else if (tank.moving) { const t = tankAt(tank, now - tank.born), span = Math.max(0.5, Math.min(reach() - ringSize(tank.range), 0.24) * tank.range); if (!shot) Object.assign(tank, { span, x: clamp(t.x, -span, span), dir: t.dir, born: now }); }
    else tank.x = clamp(tank.x, -(reach() - ringSize(tank.range)) * tank.range, (reach() - ringSize(tank.range)) * tank.range);
    draw();
  }
  const say = (t, secs = 4) => { $('.tHear').textContent = t; tipUntil = now + secs; };
  function again() { card.close(); $('.tHear').textContent = ''; tipUntil = 0; count = points = downs = 0; over = false; tank = null; fresh(); }
  function fresh() { tank = { ...nextTank(reach(), count, tank), born: now }; left = TRIES; typed = ''; dist = 0; judged = null; shot = null; ended = 0; out = false; trail = []; show(); }
  function show() {
    $('output').textContent = typed ? `${typed} hops` : '– hops'; $('[data-do=set]').disabled = !(+typed > 0) || +typed === dist || !!shot || !!ended; $('[data-do=set]').textContent = +typed && +typed === dist ? 'Distance set' : 'Set distance';
    for (const b of el.querySelectorAll('[data-rocket]')) { b.setAttribute('aria-pressed', b.dataset.rocket === kind); b.disabled = !!shot; }
    for (const b of el.querySelectorAll('[data-key]')) b.disabled = !!shot || !!ended;
    $('.tFire').disabled = !dist || !!shot || !!ended || over; $('.tFire small').textContent = dist ? `${left} left` : 'set distance'; $('.aScore').textContent = `Tank ${Math.min(TANKS, count + 1)} of ${TANKS} · ${points} points`;
  }
  const press = k => { if (shot || ended || over) return; if (k === 'del') typed = typed.slice(0, -1); else if (typed.length < 2 && (typed || k !== '0')) typed += k; show(); };
  function set() { if (!(+typed > 0) || shot || ended || over) return; dist = +typed; if (judged === null) judged = dist; if (dist < NEAR || dist > FAR) say(`Distance set. Tanks are always ${NEAR} to ${FAR} hops away.`); else if (!rings) say('Distance set.'); else say(tank.moving ? `Distance set. Put the tank on ring ${ROCKETS[kind].hops}, driving towards the star.` : 'Distance set. Put the star on the tank.'); show(); }
  function fire() {
    if (!dist || shot || ended || over) return; left--; trail = []; shot = { rocket: ROCKETS[kind], guess: dist, az: aim.az, el: aim.el, at: now }; shot.end = fly(shot, tank, now - tank.born); tipUntil = now; whoosh(); show();
  }
  function land() {
    const { end, rocket } = shot, p = path(shot, end.d), good = end.kind === 'hit' || end.kind === 'near'; burst(X(p.az), Y(Math.max(p.el, -EYE / end.d)), good, rocket, ppr / end.d); pop(good);
    if (good) { const a = rangePoints(judged, tank.range), b = hitPoints(end.kind, rocket); points += a + b; downs++; out = true; const t = tankAt(tank, now - tank.born); Object.assign(tank, { x: t.x, dir: t.dir, moving: false }); say(`${end.kind === 'hit' ? 'Popped!' : 'The pop got it!'} It was ${tank.range} hops. Distance ${a} + hit ${b}`); ended = now + 2.4; }
    else if (left) say(!rings ? 'Missed!' : advice(end, shot, tank), 6);
    else { const a = rangePoints(judged, tank.range); points += a; say(`It got away. It was ${tank.range} hops. Distance ${a} points`); ended = now + 2.6; }
    shot = null; show();
  }
  function finish() {
    over = true; let best = 0; try { best = +localStorage.getItem(BEST) || 0; if (points > best) localStorage.setItem(BEST, points); } catch {}
    card.querySelector('h2').textContent = `${points} points`; const [a, b] = card.querySelectorAll('p'); a.textContent = `${downs} of ${TANKS} tanks popped.`; b.textContent = points > best ? 'That is your best score on this device.' : `Your best: ${best} points.`; guide.close(); show(); card.showModal();
  }

  // --- Pictures ---
  function burst(x, y, good, rocket, s) { const n = good ? 46 : 20, colors = good ? [rocket.color, '#ffe14d', '#ff8a3d', '#ffffff'] : ['#e9c48a', '#c48d52', '#f3d9ab'], k = clamp(s, 14, 60) * (good ? 1 + rocket.splash : 1); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = (0.4 + Math.random()) * k * 2.2; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - k * 1.4, r: k * (0.05 + Math.random() * 0.12), c: colors[i % colors.length], t: now, life: 0.7 + Math.random() * 0.9, fall: k * 3.4 }); } bits.push({ x, y, ring: k * 2, c: good ? '#fff6c9' : '#f3d9ab', t: now, life: 0.35 }); }
  function scene(recordTrail) {
    g.drawImage(desert, 0, 0, W, H);
    if (!tank) return;
    const D = tank.range, t = tankAt(tank, now - tank.born), s = ppr / D; let gone = 0; if (ended && !out) gone = (now - (ended - 2.6)) * t.dir * 2.5;
    drawTank(g, X((t.x + gone) / D), Y(-EYE / D), s, t.dir, tank.moving || gone ? (now * 3.5) % 6.28 : 0, out);
    for (const p of trail) { const a = 1 - (now - p.t) / 0.9; if (a <= 0) continue; g.globalAlpha = a * 0.6; g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, p.r * (1.6 - a * 0.7), 0, 7); g.fill(); } g.globalAlpha = 1;
    if (shot) { const d = Math.max(1.6, (now - shot.at) * shot.rocket.speed), p = path(shot, d), x = X(p.az), y = Y(p.el), r = clamp(ppr / d * 0.22, 3, 42); if (recordTrail) trail.push({ x, y, r: r * 0.8, t: now }); g.fillStyle = '#2a1850'; g.beginPath(); g.arc(x, y, r * 1.2, 0, 7); g.fill(); g.fillStyle = shot.rocket.color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = '#ffe14d'; g.beginPath(); g.arc(x, y, r * 0.45, 0, 7); g.fill(); }
    for (const b of bits) { const q = now - b.t, a = 1 - q / b.life; g.globalAlpha = a; if (b.ring) { g.strokeStyle = b.c; g.lineWidth = 6 * a + 1; g.beginPath(); g.arc(b.x, b.y, b.ring * (1 - a * a), 0, 7); g.stroke(); } else { g.fillStyle = b.c; g.beginPath(); g.arc(b.x + b.vx * q, b.y + b.vy * q + b.fall * q * q, b.r, 0, 7); g.fill(); } } g.globalAlpha = 1;
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    bits = bits.filter(b => now - b.t < b.life);
    scene(true);
    if (!tank) return;
    const x = X(aim.az), y = Y(aim.el);
    if (rings) {
      drawFrame(g, x, y, R, left, TRIES, ROCKETS[kind].color, H);
      drawRings(g, x, y, ppr, tank.moving && dist ? ROCKETS[kind].hops : 0);
    } else drawGlass(g, x, y, R, scene, ROCKETS[kind]);
  }
  function loop(ms) {
    if (closed) return; frame = requestAnimationFrame(loop); const dt = Math.min(0.1, (ms - last) / 1000 || 0); last = ms; if (guide.open || card.open) return; now += dt;
    if (shot && now - shot.at >= shot.end.time) land(); if (ended && now >= ended) { if (++count >= TANKS) { ended = 0; finish(); } else fresh(); } if (tipUntil && now >= tipUntil) { $('.tHear').textContent = ''; tipUntil = 0; } draw();
  }

  // --- Sounds, made here: a rising whoosh and a soft pop ---
  let audio = null; const sound = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} };
  function tone(type, from, to, secs, loud) { if (!audio || audio.state !== 'running') return; const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime; o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + secs); v.gain.setValueAtTime(loud, t); v.gain.exponentialRampToValueAtTime(0.001, t + secs); o.connect(v).connect(audio.destination); o.start(t); o.stop(t + secs); }
  const whoosh = () => tone('triangle', 180, 900, 0.5, 0.25), pop = good => { tone('sine', good ? 320 : 140, 45, 0.45, 0.5); if (good) [523, 659, 784].forEach((f, i) => setTimeout(() => !closed && tone('triangle', f, f, 0.25, 0.14), 120 + i * 90)); };

  // --- Controls: drag moves the sight by as much as the finger, a tap brings it there ---
  let held = null;
  canvas.onpointerdown = e => { if (held) return; canvas.setPointerCapture(e.pointerId); held = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 }; };
  canvas.onpointermove = e => { if (!held || e.pointerId !== held.id) return; const dx = e.clientX - held.x, dy = e.clientY - held.y; held.far += Math.hypot(dx, dy); held.x = e.clientX; held.y = e.clientY; if (held.far < 6) return; aim.az += dx / ppr; aim.el -= dy / ppr; keep(); };
  canvas.onpointercancel = () => { held = null; };
  canvas.onpointerup = e => { if (!held || e.pointerId !== held.id) return; if (held.far < 6) { const r = canvas.getBoundingClientRect(); aim = { az: (e.clientX - r.left - W / 2) / ppr, el: (H * HORIZON - e.clientY + r.top) / ppr }; keep(); } held = null; };
  const pick = k => { if (!shot) { kind = k; show(); } };
  const acts = { exit: close, set, fire, again, closeGuide: () => guide.close(), guide: () => { guide.showModal(); guide.scrollTop = 0; if (rings) for (const c of guide.querySelectorAll('canvas')) drawLesson(c, dpr, +c.dataset.range, +c.dataset.ring); } };
  el.addEventListener('click', e => { sound(); const b = e.target.closest('button'); if (!b) return; if (b.dataset.key) press(b.dataset.key); else if (b.dataset.rocket) pick(b.dataset.rocket); else acts[b.dataset.do](); });
  card.addEventListener('cancel', e => { e.preventDefault(); again(); });
  function keys(e) {
    if (guide.open || card.open || e.ctrlKey || e.metaKey || e.altKey) return; sound();
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], k = e.key.toLowerCase(), n = e.shiftKey ? 0.008 : 0.0015;
    if (move) { aim.az += move[0] * n; aim.el += move[1] * n; keep(); } else if (/^\d$/.test(k)) press(k); else if (k === 'backspace') press('del'); else if (k === 'f') fire(); else if ('qwe'.includes(k)) pick(Object.keys(ROCKETS)['qwe'.indexOf(k)]);
    else if (k === 'enter' && !(e.target.closest && e.target.closest('button'))) set(); else return; e.preventDefault();
  }
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keys);
  function close() { closed = true; watch.disconnect(); removeEventListener('keydown', keys); cancelAnimationFrame(frame); if (audio) audio.close(); desert.width = desert.height = 0; el.remove(); onExit(); }
  $('.ringMode').onchange = e => {
    rings = e.target.checked;
    $('.ringHelp').hidden = !rings;
    if (rings) for (const c of guide.querySelectorAll('canvas')) drawLesson(c, dpr, +c.dataset.range, +c.dataset.ring);
  };
  artReady.then(() => { if (!closed) { resize(); draw(); } });
  resize(); draw(); acts.guide(); frame = requestAnimationFrame(loop);
  return { close, get state() { return { tank, at: tank && tankAt(tank, now - tank.born), aim, points, count, left, dist, judged, shot, ended, over, kind, reach: reach(), says: $('.tHear').textContent }; }, look(az, e) { aim = { az, el: e }; keep(); }, place(t) { tank = { ...tank, ...t, born: now }; } };
}
