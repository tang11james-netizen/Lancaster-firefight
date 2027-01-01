// Prototype Range: the screen. The workshop (challenges, gadgets, free range), the lessons and the range itself.
import { WEAPONS, KEYS, WEATHER, CHALLENGES, LESSONS, MAX_STARS, RADIUS, starsFor, readSave, totalStars, isOpen, opened, foot, targetAt, swing, shotAt, reachAfter, seen, createRound, windAngle } from './prototype.js';
import { GLASS, ZOOM, drawTarget, drawRail, drawSight, drawGadget, drawShot, drawBolt, drawBurst, drawPuff, drawHaze, drawBlowing } from './prototype-art.js';
import { artReady, drawDesert } from './arcade-art.js';
import { paint } from './scene.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), SAVE = 'lancaster-prototype-v1', HORIZON = 0.4;
const PLACES = { grass: 'Grassland', desert: 'Desert' };
const stars = (n, of = 3) => `<span class="pStars" role="img" aria-label="${n} of ${of} stars">${'★'.repeat(n)}<i>${'★'.repeat(of - n)}</i></span>`;
const options = (all, name) => Object.entries(all).map(([k, v]) => `<option value="${k}">${name(v)}</option>`).join('');

export function openPrototypeRange(onExit) {
  const el = document.createElement('div'); el.id = 'training'; el.className = 'proto';
  el.innerHTML = `<div class="tView"><canvas aria-label="The range, seen past the sight. Drag or move the mouse to aim."></canvas>
      <div class="tTop"><button data-do="shop">Workshop</button><span class="tTools" role="group" aria-label="Gadget"></span><button data-do="lesson">Lesson</button></div>
      <p class="tHear" aria-live="polite"></p><p class="tWait" role="status" hidden>Preparing the ground…</p>
      <div class="tLow"><div class="tLeft"><div class="pWind"><svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-9 0H7M2-5L8 0L2 5"/></svg><span></span></div><strong class="aScore"></strong></div><button class="tFire">Fire<small></small></button></div></div>
    <div class="pShop"></div>
    <dialog class="tCard plain" aria-label="Your score"><div><h2></h2><p class="pBig"></p><p></p><p></p><span class="tTools"><button data-do="shop">Workshop</button><button data-do="again">Play again</button><button data-do="onward" class="go">Next challenge</button></span></div></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), shop = $('.pShop'), card = $('.tCard'), fireBtn = $('.tFire');
  let save = readSave(null); try { save = readSave(localStorage.getItem(SAVE)); } catch {}
  const keep = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };
  let W = 0, H = 0, dpr = 1, R = 0, ppr = 1, closed = false, frame = 0, last = 0, now = 0, flash = -9, tipUntil = 0;
  let aim = { az: 0, el: -0.06 }, key = 'pulsar', round = null, mode = 'shop', challenge = null, step = 0, done = 0, held = null, steady = 0, nextStep = 0;
  let trails = new Map(), bolts = [], bursts = [], puffs = [], words = [], back = null, backFor = '', backJob = 0, free = { place: 'grass', weather: 'clear' };

  // --- The view ---
  const reach = () => W / ppr / 2, X = az => W / 2 + az * ppr, Y = e => H * HORIZON - e * ppr, half = () => clamp(reach() - 0.045, 0.08, 0.26);
  const bound = () => { aim.az = clamp(aim.az, -reach(), reach()); aim.el = clamp(aim.el, -0.22, 0.12); };
  function resize() {
    const r = $('.tView').getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    R = clamp(Math.min(H * 0.33, W * 0.4), 50, 300); ppr = R / GLASS; bound(); if (round) { round.half = half(); for (const x of round.targets) { x.span = Math.min(x.span, half() * 0.6); x.az = clamp(x.az, -half() + x.span, half() - x.span); } }
    clearTimeout(backJob); if (round) { if (!back) backdrop(); else backJob = setTimeout(backdrop, 250); } draw();
  }
  async function backdrop() {   // the ground is painted once for each place and screen size
    const want = [round.place, W, H, dpr].join(); if (backFor === want) return; backFor = want; const wait = $('.tWait');
    if (round.place === 'desert') { const c = document.createElement('canvas'); await artReady; if (closed || backFor !== want) return; drawDesert(c, canvas.width, canvas.height, H * HORIZON * dpr, ppr * dpr); back = c; wait.hidden = true; return; }
    back = null; wait.hidden = false; const c = await paint({ az: -reach(), el: H * HORIZON / ppr, ppr: ppr * dpr, w: canvas.width, h: canvas.height }, t => { if (backFor === want) wait.textContent = `Preparing the ground… ${Math.round(t * 100)}%`; });
    if (closed || backFor !== want) return; back = c; wait.hidden = true;
  }
  const busy = () => !back || card.open || mode === 'shop';

  // --- Starting things ---
  const say = (text, secs = 0) => { $('.tHear').textContent = text; tipUntil = secs ? now + secs : 0; };
  function begin(what, options) {
    mode = what; round = createRound({ half: half(), ...options }); const place = round.place; if (!backFor.startsWith(place)) { back = null; backFor = ''; }
    trails.clear(); bolts = []; bursts = []; puffs = []; words = []; held = null; nextStep = 0; steady = 0; shop.hidden = true; card.close(); say(''); backdrop(); tools(); show(); fireBtn.focus({ preventScroll: true });
  }
  function play(c) { challenge = c; if (!isOpen(WEAPONS[key], save)) key = 'pulsar'; begin('challenge', c); say(c.about, 4); }
  function roam() { challenge = null; if (!isOpen(WEAPONS[key], save)) key = 'pulsar'; begin('free', { ...free, kinds: ['board', 'rail', 'balloon'] }); }
  function teach(k) { key = k; step = 0; begin('lesson', { place: k === 'pulsar' || k === 'floater' ? 'grass' : 'desert', lesson: true }); lay(); }
  function lay(tip) {   // set up this step of the lesson
    const s = LESSONS[key][step]; if (!tip) done = 0; nextStep = 0; steady = 0; round.targets = []; round.wind = s.wind || { way: 0, force: 0 };
    round.add(s.target.kind, { ...s.target, born: round.t, until: Infinity }); say(s.say); show();
  }
  function passed() {
    const s = LESSONS[key][step];
    if (s.need !== 'aim' && done < s.need) { round.add(s.target.kind, { ...s.target, born: round.t, until: Infinity }); say(`Good! ${s.need - done} more.`); return; }
    if (step < LESSONS[key].length - 1) { say(s.need === 'aim' ? 'That\'s it.' : 'Well done!'); nextStep = now + 1.1; return; }
    save.learnt[key] = true; keep(); nextStep = 0; finish(`${WEAPONS[key].name} lesson done`, 'You know this gadget.', isOpen(WEAPONS[key], save) ? 'It is ready to use in every challenge.' : `Collect ${WEAPONS[key].stars} stars to use it in challenges.`, '');
  }
  function finish(title, big, a, b) {
    const p = card.querySelectorAll('p'); card.querySelector('h2').textContent = title; p[0].innerHTML = big; p[1].textContent = a; p[2].textContent = b; p[2].hidden = !b;
    const next = onward(); $('[data-do=onward]').hidden = !next; $('[data-do=onward]').textContent = mode === 'lesson' ? 'To the range' : 'Next challenge'; card.querySelector('[data-do=again]').textContent = mode === 'lesson' ? 'Repeat lesson' : 'Play again'; held = null; card.showModal();
  }
  const onward = () => mode === 'lesson' ? CHALLENGES.filter(c => isOpen(c, save)).sort((a, b) => starsFor(a, save.best[a.id] || 0) - starsFor(b, save.best[b.id] || 0))[0] : CHALLENGES.slice(CHALLENGES.indexOf(challenge) + 1).find(c => isOpen(c, save));
  function ended() {
    const before = totalStars(save), was = save.best[challenge.id] || 0, n = starsFor(challenge, round.points); if (round.points > was) { save.best[challenge.id] = round.points; keep(); }
    const got = opened(before, totalStars(save)), more = challenge.goals[n];
    finish(challenge.name, `${stars(n)} ${round.points} points`, `${round.hits} hits from ${round.fired} shots, best run ${round.best} in a row. ${round.points > was ? 'That is your best score on this device.' : `Your best: ${was}.`}${more ? ` Next star at ${more}.` : ''}`, got.length ? `Unlocked: ${got.join(', ')}.` : '');
  }

  // --- The workshop ---
  function openShop() {
    mode = 'shop'; round = null; challenge = null; held = null; card.close(); say(''); const total = totalStars(save), need = x => `Opens at ${x.stars} star${x.stars === 1 ? '' : 's'}`;
    shop.innerHTML = `<div><header><div><h2>Prototype Range</h2><p>An inventor's gadgets need testing. Hit targets, earn stars and unlock the rest.</p></div><strong>★ ${total} of ${MAX_STARS}</strong></header>
      <h3>Challenges</h3><div class="pList">${CHALLENGES.map(c => { const open = isOpen(c, save), best = save.best[c.id] || 0; return `<button data-play="${c.id}" ${open ? '' : 'disabled'}><b>${c.name}</b>${open ? stars(starsFor(c, best)) : ''}<span>${c.about}</span><small>${open ? `${PLACES[c.place]}, ${WEATHER[c.weather].name.toLowerCase()} · ${c.time} seconds${best ? ` · best ${best}` : ''}` : need(c)}</small></button>`; }).join('')}</div>
      <h3>Gadgets</h3><div class="pList gadgets">${KEYS.map(k => { const w = WEAPONS[k]; return `<article><canvas data-gadget="${k}"></canvas><div><b>${w.name}</b> <span>${w.sight}</span><p>${w.about}</p><small>${isOpen(w, save) ? 'Unlocked' : need(w)}${save.learnt[k] ? ' · lesson done' : ''}</small></div><button data-teach="${k}" ${k === 'pulsar' && !save.learnt[k] ? 'class="go"' : ''}>Lesson</button></article>`; }).join('')}</div>
      <h3>Free range</h3><p>No clock and no stars. Try any gadget you have unlocked.</p><div class="pFree"><label>Place <select data-free="place">${options(PLACES, v => v)}</select></label><label>Weather <select data-free="weather">${options(WEATHER, v => v.name)}</select></label><button data-do="roam">Start</button></div>
      <p class="pKeys">On a tablet or phone, drag to aim and press Fire. With a mouse, move to aim and click to fire. On a keyboard, arrows aim, Space fires and 1 to 4 change gadget.</p><button data-do="exit">Back to Lancaster Firefight</button></div>`;
    for (const s of shop.querySelectorAll('[data-free]')) s.value = free[s.dataset.free];
    shop.hidden = false; shop.scrollTop = 0;
    for (const c of shop.querySelectorAll('canvas')) { const k = c.dataset.gadget, q = c.getContext('2d'); c.width = 240; c.height = 200; q.save(); q.beginPath(); q.rect(0, 0, 240, 200); q.clip(); drawGadget(q, k, 62, 22, 150, 0.12, 0.4, false); q.restore(); drawSight(q, k, 162, 100, 66, 66 / GLASS, () => { q.fillStyle = '#8fb3a0'; q.fillRect(0, 0, 240, 200); }, { wind: { way: 1, force: 2 }, side: 1, reach: 40, charging: true }); }
  }
  function tools() { $('.tTools').innerHTML = KEYS.map((k, i) => `<button data-pick="${k}" ${isOpen(WEAPONS[k], save) || mode === 'lesson' && k === key ? '' : 'disabled'}>${WEAPONS[k].name}</button>`).join(''); $('.tTools').hidden = mode === 'lesson'; }
  let shown = '';
  function show() {   // only touches the page when something has changed
    if (!round) return; const pack = round.packs[key], w = WEAPONS[key], left = Math.ceil(round.time - round.t), fill = round.t < pack.full, wind = round.wind, count = fill ? 'Refilling' : w.cells ? `${pack.left} left` : 'Hold';
    const score = mode === 'lesson' ? `Step ${step + 1} of ${LESSONS[key].length}` : `${round.points} points${mode === 'challenge' ? ` · ${Math.max(0, left)} s` : ''}${round.streak > 1 ? ` · ${round.streak} in a row` : ''}`, now2 = [score, count, key, wind.way, wind.force].join('|'); if (shown === now2) return; shown = now2;
    $('.aScore').textContent = score; fireBtn.querySelector('small').textContent = count; $('.pWind span').textContent = wind.force ? `Wind ${wind.force}` : 'No wind'; $('.pWind svg').style.cssText = wind.force ? `transform:rotate(${-windAngle(wind)}rad)` : 'display:none';
    for (const b of el.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', b.dataset.pick === key);
  }
  const pick = k => { if (mode !== 'lesson' && mode !== 'shop' && k && isOpen(WEAPONS[k], save) && k !== key) { key = k; held = null; say(`${WEAPONS[k].sight}. ${WEAPONS[k].about}`, 3); show(); } };

  // --- Firing: most gadgets fire on the press, the Thunderjar when you let go ---
  function press() { if (busy() || round.over || nextStep || held !== null) return; if (key === 'jar') { if (round.canFire('jar')) { held = round.t; sounds.charge(); } } else shoot(0); }
  function release(drop) { if (held === null) return; const far = reachAfter(round.t - held); held = null; sounds.hush(); if (!drop && !busy()) shoot(far); }
  function shoot(far) { const shot = round.fire(key, aim, far); if (!shot) return; flash = now; if (key !== 'jar') { trails.set(shot, []); sounds[key](); } listen(); show(); }
  function listen() {
    for (const e of round.events.splice(0)) {
      if (e.type === 'hit') { const s = ppr / e.target.d; bursts.push({ ...e, s, at: now }); words.push({ text: `+${e.points}`, az: e.az, el: e.el + 1.2 / e.target.d, at: now, big: e.centre }); sounds.pop(e.centre); if (mode === 'lesson') { done++; passed(); } }
      else if (e.type === 'miss') { puffs.push({ az: e.az, el: e.el, at: now }); if (mode === 'lesson' && !nextStep && LESSONS[key][step].tip) say(`Missed. ${LESSONS[key][step].tip}`); }
      else if (e.type === 'bolt') { bolts.push({ az: e.shot.az, el: e.shot.el, at: now }); sounds.jar(); }
      else if (e.type === 'wind') { if (round.t > 1) say('The wind has changed.', 2); }
      else if (e.type === 'over') { sounds.bell(); ended(); return; }
    }
  }
  function coach(dt) {
    if (nextStep) { if (now >= nextStep) { step++; lay(); } return; }
    const s = LESSONS[key][step], x = round.targets[0]; if (s.need !== 'aim' || !x) return;
    const p = targetAt(x, round.t, round.place), off = swing(key, round); steady = Math.hypot(aim.az + off.az - p.az, aim.el + off.el - p.el) * x.d < RADIUS * 0.6 ? steady + dt : 0; if (steady > 0.5) passed();
  }

  // --- Drawing ---
  const muzzle = () => { const size = clamp(H * 0.3, 90, 230), x = W * 0.5 + clamp(aim.az * ppr * 0.35, -W * 0.2, W * 0.2), y = H - size * 0.62 + (held !== null ? 6 : 0) + Math.max(0, 0.12 - (now - flash)) * 160; return { x, y, size, turn: clamp(Math.atan2(X(aim.az) - x, y + 200 - Y(aim.el)), -0.6, 0.6) }; };
  function scene() {
    if (back) g.drawImage(back, 0, 0, W, H); else { g.fillStyle = '#8a9a6a'; g.fillRect(0, 0, W, H); }
    if (!round) return; drawHaze(g, W, H, H * HORIZON, round.weather, round.place); const P = round.place;
    for (const x of [...round.targets].sort((a, b) => b.d - a.d)) {
      const p = targetAt(x, round.t, P), s = ppr / x.d, flying = x.kind === 'balloon' || x.kind === 'gold' && !x.low, grow = clamp((round.t - x.born) * 4, 0.05, 1) * clamp((x.until - round.t) * 4, 0.05, 1);
      g.globalAlpha = seen(round.weather, x.d);
      if (x.span && !flying) drawRail(g, X(x.az - x.span), Y(foot(P, x.az - x.span, x.d)), X(x.az + x.span), Y(foot(P, x.az + x.span, x.d)), s);
      drawTarget(g, x.kind, X(p.az), Y(p.el), s * grow, Y(foot(P, p.az, x.d)), flying, now); g.globalAlpha = 1;
    }
    for (const [shot, trail] of trails) if (trail.length) drawShot(g, shot.key, trail, now);
    for (const b of bolts) drawBolt(g, from.x, from.y, X(b.az), Y(b.el), now - b.at);
    for (const b of puffs) drawPuff(g, X(b.az), Y(b.el), 9, now - b.at, '#fff');
    for (const b of bursts) drawBurst(g, X(b.az), Y(b.el), b.s * 0.8, now - b.at, b.centre);
    drawBlowing(g, W, H, now, round.weather, round.wind, P);
  }
  let from = { x: 0, y: 0 };
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); if (!round || !W) return; from = muzzle(); scene();
    drawSight(g, key, X(aim.az), Y(aim.el), R, ppr, scene, { wind: round.wind, side: round.side, charging: held !== null, reach: held !== null ? reachAfter(round.t - held) : 0 });
    drawGadget(g, key, from.x, from.y, from.size, from.turn, now, now - flash < 0.09 || held !== null);
    g.textAlign = 'center'; for (const w of words) { const a = now - w.at; g.globalAlpha = clamp(2 - a * 2, 0, 1); g.font = `bold ${w.big ? 28 : 22}px system-ui`; g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = '#0b1c22'; g.fillStyle = w.big ? '#ffd84a' : '#fff'; const x = X(aim.az) + (X(w.az) - X(aim.az)) * inside(w), y = Y(aim.el) + (Y(w.el) - Y(aim.el)) * inside(w) - a * 30; g.strokeText(w.text, x, y); g.fillText(w.text, x, y); } g.globalAlpha = 1;
  }
  const inside = w => Math.hypot(w.az - aim.az, w.el - aim.el) * ppr * ZOOM < R ? ZOOM : 1;   // words over the glass sit on what the glass shows
  function loop(ms) {
    if (closed) return; frame = requestAnimationFrame(loop); const dt = Math.min(0.1, (ms - last) / 1000 || 0); last = ms; if (busy()) { if (mode !== 'shop' && !card.open) draw(); return; }
    now += dt; steer(dt); for (let n = Math.ceil(dt / 0.017), i = 0; i < n && round; i++) round.step(dt / n); listen(); if (card.open) { draw(); return; } if (mode === 'lesson') coach(dt); if (card.open) return;
    for (const [shot, trail] of trails) { if (!round.shots.includes(shot)) { trails.delete(shot); continue; } const p = shotAt(shot, shot.d), q = Math.exp(-shot.d / 7), s = clamp(ppr * 0.55 / (shot.d + 6), 2.5, 26); trail.unshift([X(p.az) + (from.x - X(p.az)) * q, Y(p.el) + (from.y - Y(p.el)) * q, s]); trail.length = Math.min(trail.length, 12); }
    const fresh = s => x => now - x.at < s; bolts = bolts.filter(fresh(0.28)); bursts = bursts.filter(fresh(1)); puffs = puffs.filter(fresh(0.5)); words = words.filter(fresh(1)); if (tipUntil && now > tipUntil) say(''); show(); draw();
  }

  // --- Sounds, made here ---
  let audio = null, hum = null; const wake = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} };
  const tone = (type, a, b, secs, loud, wait = 0) => { if (!audio || audio.state !== 'running') return null; const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + wait; o.type = type; o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + secs); v.gain.setValueAtTime(loud, t); v.gain.exponentialRampToValueAtTime(0.001, t + secs); o.connect(v).connect(audio.destination); o.start(t); o.stop(t + secs); return o; };
  const sounds = { pulsar: () => tone('square', 1100, 260, 0.13, 0.07), curler: () => { tone('triangle', 330, 720, 0.16, 0.14); tone('triangle', 720, 300, 0.25, 0.1, 0.16); }, floater: () => tone('sine', 190, 520, 0.28, 0.2), jar: () => { tone('sawtooth', 1700, 70, 0.3, 0.13); tone('square', 90, 40, 0.35, 0.1); }, charge: () => { hum = tone('sine', 150, 620, 2.4, 0.09); }, hush: () => { try { hum?.stop(); } catch {} hum = null; }, pop: big => { tone('sine', 420, 90, 0.16, 0.25); tone('triangle', big ? 880 : 620, big ? 1320 : 660, 0.2, 0.12, 0.05); }, bell: () => { tone('sine', 660, 655, 0.5, 0.2); tone('sine', 990, 980, 0.8, 0.14, 0.18); } };

  // --- Controls. A finger drags the sight by as much as it moves; a mouse carries it along and its button fires. ---
  let drag = null; const put = e => { const r = canvas.getBoundingClientRect(); aim = { az: (e.clientX - r.left - W / 2) / ppr, el: (H * HORIZON - e.clientY + r.top) / ppr }; bound(); };
  canvas.onpointerdown = e => { wake(); canvas.setPointerCapture(e.pointerId); if (e.pointerType === 'mouse') { if (e.button === 0) { put(e); press(); } return; } if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 }; };
  canvas.onpointermove = e => { if (e.pointerType === 'mouse') { put(e); return; } if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.far += Math.hypot(dx, dy); drag.x = e.clientX; drag.y = e.clientY; if (drag.far < 6) return; aim.az += dx / ppr; aim.el -= dy / ppr; bound(); };
  canvas.onpointerup = e => { if (e.pointerType === 'mouse') { release(); return; } if (!drag || e.pointerId !== drag.id) return; if (drag.far < 6) put(e); drag = null; };
  canvas.onpointercancel = e => { if (drag?.id === e.pointerId) drag = null; if (e.pointerType === 'mouse') release(true); };
  canvas.oncontextmenu = fireBtn.oncontextmenu = e => e.preventDefault();
  fireBtn.onpointerdown = e => { if (e.button) return; wake(); fireBtn.setPointerCapture(e.pointerId); press(); }; fireBtn.onpointerup = () => release(); fireBtn.onpointercancel = () => release(true);
  const byId = id => CHALLENGES.find(c => c.id === id);
  const acts = { exit: close, shop: openShop, roam, lesson: () => teach(key), again: () => mode === 'lesson' ? teach(key) : play(challenge), onward: () => play(onward()) };
  el.addEventListener('click', e => {
    wake(); const b = e.target.closest('button'); if (!b) return; if (b === fireBtn) { if (e.detail === 0) held === null ? press() : release(); return; }   // Enter or a screen reader: for the Thunderjar, once to charge and once to let go
    if (b.dataset.pick) pick(b.dataset.pick); else if (b.dataset.play) play(byId(b.dataset.play)); else if (b.dataset.teach) teach(b.dataset.teach); else acts[b.dataset.do]();
  });
  shop.addEventListener('change', e => { if (e.target.dataset.free) free[e.target.dataset.free] = e.target.value; });
  card.addEventListener('cancel', e => { e.preventDefault(); openShop(); });
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, down = new Set();
  const steer = dt => { for (const k of down) { const n = (down.has('Shift') ? 0.05 : 0.15) * dt, m = ARROWS[k]; if (m) { aim.az += m[0] * n; aim.el += m[1] * n; } } if (down.size) bound(); };
  function keydown(e) {
    if (mode === 'shop' || card.open || e.ctrlKey || e.metaKey || e.altKey) return; wake(); if (e.key === 'Shift') { down.add('Shift'); return; }
    if (ARROWS[e.key]) down.add(e.key); else if (e.key === ' ') { if (!e.repeat) press(); } else if ('1234'.includes(e.key)) pick(KEYS[e.key - 1]); else return; e.preventDefault();
  }
  function keyup(e) { down.delete(e.key); if (e.key === ' ' && mode !== 'shop' && !card.open) { release(); e.preventDefault(); } }
  const letGo = () => { down.clear(); drag = null; release(true); };
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keydown); addEventListener('keyup', keyup); addEventListener('blur', letGo);
  function close() { closed = true; clearTimeout(backJob); watch.disconnect(); removeEventListener('keydown', keydown); removeEventListener('keyup', keyup); removeEventListener('blur', letGo); cancelAnimationFrame(frame); if (audio) audio.close(); el.remove(); onExit(); }
  openShop(); resize(); frame = requestAnimationFrame(loop);
  // For the browser check.
  return { close, get state() { return { mode, key, step, aim, round, save, ready: !busy(), held: held === null ? null : reachAfter(round.t - held), says: $('.tHear').textContent, card: card.open && card.innerText }; }, look(az, e) { aim = { az, el: e }; bound(); } };
}
