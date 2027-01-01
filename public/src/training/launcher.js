import { EYE, TANKS, TRIES, ROCKETS, ringSize, tankAt, nextTank, overlaps } from './arcade.js';
import { ZOOM, drawGlass, artReady, drawDesert, drawTank, drawFlight, drawBlast } from './arcade-art.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), GLASS = 0.14, HORIZON = 0.4, BEST = 'lancaster-arcade-best-v2';
export function openLauncher(onExit) {
  const el = document.createElement('div'); el.id = 'training'; el.className = 'arcade';
  el.innerHTML = `<div class="tView"><canvas aria-label="A desert seen past a circular arcade lens. Drag to aim."></canvas>
      <div class="tTop"><button data-do="exit">Menu</button><span class="tTools" role="group" aria-label="Rocket">${Object.entries(ROCKETS).map(([k, r]) => `<button data-rocket="${k}"><span aria-hidden="true" class="tSymbol" style="color:${r.color}">${r.symbol}</span>${r.name}<small>${r.points} points</small></button>`).join('')}</span><button data-do="guide">How to</button></div>
      <p class="tHear" aria-live="polite"></p><div class="tLow"><strong class="aScore"></strong><button data-do="fire" class="tFire">Launch<small></small></button></div></div>
    <dialog class="tGuide" aria-label="Desert launcher help"><h2>Desert launcher</h2><p>Ten rounds in the desert. Drag or tap to move the ${ZOOM}× glass. The symbol and colour match your arcade pick.</p><p>Tap a toy tank or drag the symbol over it, then press Launch. You get three tries per tank. Comet is forgiving, Firefly is intermediate and Bumblebee needs the closest match.</p><p>Keyboard controls · Arrows move · Q/W/E select · F launches</p><label><input type="checkbox" class="ringMode"> Simple rings (1×)</label><button data-do="closeGuide" class="go">Play</button></dialog>
    <dialog class="tCard plain" aria-label="Your score"><div><h2></h2><p></p><p></p><span class="tTools"><button data-do="exit">Menu</button><button data-do="again" class="go" autofocus>Play again</button></span></div></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), guide = $('.tGuide'), card = $('.tCard'), desert = document.createElement('canvas');
  let W = 0, H = 0, dpr = 1, R = 0, ppr = 1, aim = { az: 0, el: -0.05 }, closed = false, frame = 0, last = 0, now = 0;
  let rings = false, kind = 'comet', tank = null, count = 0, points = 0, downs = 0, left = TRIES, shot = null, ended = 0, out = false, blast = null, over = false, tipUntil = 0;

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
  function fresh() { tank = { ...nextTank(reach(), count, tank), born: now }; left = TRIES; shot = null; ended = 0; out = false; blast = null; show(); }
  function show() {
    for (const b of el.querySelectorAll('[data-rocket]')) { b.setAttribute('aria-pressed', b.dataset.rocket === kind); b.disabled = !!shot; }
    $('.tFire').disabled = !!shot || !!ended || over; $('.tFire small').textContent = `${left} left`; $('.aScore').textContent = `Tank ${Math.min(TANKS, count + 1)} of ${TANKS} · ${points} points`;
  }
  function fire() {
    if (shot || ended || over || !left) return;
    const pos = tankAt(tank, now - tank.born), rocket = ROCKETS[kind];
    const hit = overlaps(aim, tank, pos, rocket);
    shot = { rocket, hit, at: now, ...aim };
    if (hit) Object.assign(tank, pos, { moving: false });
    left--;
    $('.tHear').textContent = '';
    whoosh(); show();
  }
  function land() {
    const { hit, rocket, az, el } = shot;
    blast = { hit, az, el, at: now };
    pop(hit);
    if (hit) {
      points += rocket.points; downs++; out = true;
      say('Hit! +' + rocket.points + ' points', 2);
      ended = now + 2.4;
    } else if (left) say('Missed!', 1);
    else { say('It got away!', 2); ended = now + 2.6; }
    shot = null; show();
  }
  function finish() {
    over = true; let best = 0; try { best = +localStorage.getItem(BEST) || 0; if (points > best) localStorage.setItem(BEST, points); } catch {}
    card.querySelector('h2').textContent = `${points} points`; const [a, b] = card.querySelectorAll('p'); a.textContent = `${downs} of ${TANKS} tanks popped.`; b.textContent = points > best ? 'That is your best score on this device.' : `Your best: ${best} points.`; guide.close(); show(); card.showModal();
  }

  // --- Pictures ---
  function scene() {
    g.drawImage(desert, 0, 0, W, H);
    if (!tank) return;
    const D = tank.range, t = tankAt(tank, now - tank.born), s = ppr / D; let gone = 0; if (ended && !out) gone = (now - (ended - 2.6)) * t.dir * 2.5;
    drawTank(g, X((t.x + gone) / D), Y(-EYE / D), s, t.dir, tank.moving || gone ? (now * 3.5) % 6.28 : 0, out);
    if (shot) drawFlight(g, {x:W*.68,y:H+40}, {x:X(shot.az),y:Y(shot.el)},
      (now-shot.at)/shot.rocket.duration, shot.rocket.color);
    if (blast) drawBlast(g, X(blast.az), Y(blast.el), now-blast.at,
      clamp(s*1.6, 16, 62)*(blast.hit ? 1 : .54), blast.hit);
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene();
    if (!tank) return;
    const x = X(aim.az), y = Y(aim.el);
    if (rings) {
      g.strokeStyle = ROCKETS[kind].color;
      g.lineWidth = 2;
      for (const r of [5, 18]) { g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.stroke(); }
    } else drawGlass(g, x, y, R, scene, ROCKETS[kind]);
  }
  function loop(ms) {
    if (closed) return; frame = requestAnimationFrame(loop); const dt = Math.min(0.1, (ms - last) / 1000 || 0); last = ms; if (guide.open || card.open) return; now += dt;
    if (shot && now - shot.at >= shot.rocket.duration) land(); if (ended && now >= ended) { if (++count >= TANKS) { ended = 0; finish(); } else fresh(); } if (tipUntil && now >= tipUntil) { $('.tHear').textContent = ''; tipUntil = 0; } draw();
  }

  // --- Sounds, made here: a rising whoosh and a soft pop ---
  let audio = null; const sound = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} };
  function tone(type, from, to, secs, loud) { if (!audio || audio.state !== 'running') return; const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime; o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + secs); v.gain.setValueAtTime(loud, t); v.gain.exponentialRampToValueAtTime(0.001, t + secs); o.connect(v).connect(audio.destination); o.start(t); o.stop(t + secs); }
  const whoosh = () => tone('triangle', 280, 65, .46, .22);
  function pop(hit) {
    tone('sine', 125, 28, .65, hit ? .65 : .34);
    if (!audio || audio.state !== 'running') return;
    const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const samples = buffer.getChannelData(0);
    let rumble = 0;
    for (let i=0;i<samples.length;i++) {
      const t=i/samples.length, noise=Math.random()*2-1;
      rumble = .92*rumble + .08*noise;
      samples[i]=(noise*.32*Math.exp(-45*t)+rumble*1.6*Math.exp(-5*t))*(hit?1:.48);
    }
    const src=audio.createBufferSource(); src.buffer=buffer; src.connect(audio.destination); src.start();
  }

  // --- Controls: drag moves the sight by as much as the finger, a tap brings it there ---
  let held = null;
  canvas.onpointerdown = e => { if (held) return; canvas.setPointerCapture(e.pointerId); held = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 }; };
  canvas.onpointermove = e => { if (!held || e.pointerId !== held.id) return; const dx = e.clientX - held.x, dy = e.clientY - held.y; held.far += Math.hypot(dx, dy); held.x = e.clientX; held.y = e.clientY; if (held.far < 6) return; aim.az += dx / ppr; aim.el -= dy / ppr; keep(); };
  canvas.onpointercancel = () => { held = null; };
  canvas.onpointerup = e => { if (!held || e.pointerId !== held.id) return; if (held.far < 6) { const r = canvas.getBoundingClientRect(); aim = { az: (e.clientX - r.left - W / 2) / ppr, el: (H * HORIZON - e.clientY + r.top) / ppr }; keep(); } held = null; };
  const pick = k => { if (!shot) { kind = k; show(); } };
  const acts = { exit: close, fire, again, closeGuide: () => guide.close(), guide: () => { guide.showModal(); guide.scrollTop = 0; } };
  el.addEventListener('click', e => { sound(); const b = e.target.closest('button'); if (!b) return; if (b.dataset.rocket) pick(b.dataset.rocket); else acts[b.dataset.do](); });
  card.addEventListener('cancel', e => { e.preventDefault(); again(); });
  function keys(e) {
    if (guide.open || card.open || e.ctrlKey || e.metaKey || e.altKey) return; sound();
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], k = e.key.toLowerCase(), n = e.shiftKey ? 0.008 : 0.0015;
    if (move) { aim.az += move[0] * n; aim.el += move[1] * n; keep(); } else if (k === 'f') fire(); else if ('qwe'.includes(k)) pick(Object.keys(ROCKETS)['qwe'.indexOf(k)]);
    else return; e.preventDefault();
  }
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keys);
  function close() { closed = true; watch.disconnect(); removeEventListener('keydown', keys); cancelAnimationFrame(frame); if (audio) audio.close(); desert.width = desert.height = 0; el.remove(); onExit(); }
  $('.ringMode').onchange = e => {
    rings = e.target.checked;
  };
  artReady.then(() => { if (!closed) { resize(); draw(); } });
  resize(); draw(); acts.guide(); frame = requestAnimationFrame(loop);
  return { close, get state() { return { tank, at: tank && tankAt(tank, now - tank.born), aim, points, count, left, shot, ended, over, kind, reach: reach(), says: $('.tHear').textContent }; }, look(az, e) { aim = { az, el: e }; keep(); }, place(t) { tank = { ...tank, ...t, born: now }; } };
}
