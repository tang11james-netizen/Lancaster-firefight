// Training mode, first lesson: judging range with the ACOG. Drag the sight over the target, compare it with the marks,
// enter the range, then see the true one. Nothing is fired.
import { TARGET, nextTarget, place, judge, tell } from './range.js';
import { paint } from './scene.js';
import { drawTarget, drawBody, BODY, drawReticle, drawExample, holdOver } from './sight.js';

const LENS = 0.03, POWER = 4, HORIZON = 0.42;   // half the lens's view in radians, magnification, skyline's place on the screen
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function openTraining(onExit) {
  const el = document.createElement('div'); el.id = 'training';
  el.innerHTML = `<div class="tView"><canvas aria-label="Open grassland seen past a Trijicon ACOG sight. Drag to move the sight, tap to lower or raise the rifle."></canvas>
      <div class="tTop"><button data-do="exit">Menu</button><span class="tTools"><button data-do="find">Find target</button><button data-do="closer" aria-pressed="false">Look closer</button><button data-do="guide">How to</button></span></div>
      <p class="tWait" role="status">Preparing the ground…</p></div>
    <div class="tDock"><div class="tAsk">
        <div class="tField"><span id="tLabel">How far away is the target?</span><output aria-labelledby="tLabel" aria-live="polite"></output></div>
        <div class="tKeys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<button data-key="${n}">${n}</button>`).join('')}<button data-key="del" aria-label="Delete last digit">⌫</button><button data-do="check" class="go">Check range</button></div>
      </div>
      <div class="tResult" hidden><div role="status"></div><button data-do="next" class="go">Next target</button></div>
      <p class="tScore"></p></div>
    <dialog class="tGuide" aria-label="How to judge range"><h2>Trijicon ACOG sight: judging range</h2>
      <p>Drag the sight over the target and rest its feet on each bar in turn. The target is half a metre wide, like a person's shoulders, and each bar is exactly that wide at its own range. The bar that matches the target from side to side gives you the range.</p>
      <div class="tExamples">${[100, 200, 300, 400, 500, 600, 700, 800].map(r => `<figure><canvas data-range="${r}"></canvas><figcaption>${r} m</figcaption></figure>`).join('')}</div>
      <p>The bars from top to bottom are 400, 500, 600, 700 and 800 m. For 300 m, use the foot of the red chevron. Targets stand from 100 to 800 m away, at every 50 m.</p>
      <p>Tap the view to lower the rifle and look over the ground. Tap where you want to look and the sight comes up there.</p>
      <button data-do="closeGuide" class="go">Start</button></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), guide = $('dialog');
  const target = drawTarget(), body = drawBody();
  let W = 0, H = 0, dpr = 1, R = 0, scope = 0, near = 0;   // view size, lens radius, pixels per radian through the lens and past it
  let far = null, sharp = null, ready = false, closed = false, painted = 0;
  let aim = { az: 0, el: -0.03 }, zoom = 1, goal = null, mark = null, guess = '', answer = null, frame = 0, before = 1;
  let lowered = false, down = 0, last = 0;   // the rifle out of the way: down runs from 0 (at the eye) to 1 (out of view)
  const tally = { shots: 0, near: 0, sum: 0 };

  function resize() {
    const r = $('.tView').getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const tall = H < innerHeight - 20 ? innerHeight * 0.83 : H;   // from the window, so the answer panel's height doesn't change the picture
    R = clamp(Math.min(tall * 0.33, W * 0.4), 60, 330); scope = R / LENS; near = scope / POWER;
    if (ready && W / near / 2 > painted + 0.001) build(); else draw();
  }
  const reach = () => W / near / 2;   // half the visible width, radians
  const X = az => W / 2 + az * near, Y = e => H * HORIZON - e * near;
  const limit = () => { const a = reach(); aim.az = clamp(aim.az, -a, a); aim.el = clamp(aim.el, -Math.min(0.3, H * (1 - HORIZON) / near), 0.06); };

  async function build() {   // the ground, painted to cover this screen (again only if it is turned to a wider one)
    ready = false; $('.tWait').hidden = false;
    const half = clamp(Math.max(W, innerHeight) / near / 2, 0.2, 0.46), say = t => { if (!closed) $('.tWait').textContent = `Preparing the ground… ${Math.round(t * 100)}%`; };
    const pw = Math.min(2400, near * dpr), ps = Math.min(11000, scope * dpr), edge = half + 0.035, view = (a, e, b, d, ppr) => ({ az: a, el: e, ppr, w: Math.ceil((b - a) * ppr), h: Math.ceil((e - d) * ppr) });
    const wideView = view(-half - 0.13, 0.42, half + 0.13, -0.46, pw); wideView.pic = await paint(wideView, t => say(t * 0.3)); if (closed) return;
    sharp = []; for (let k = 0; k < 2; k++) { const v = view(k ? 0 : -edge, 0.045, k ? edge : 0, -0.1, ps); v.pic = await paint(v, t => say(0.3 + (k + t) * 0.35)); if (closed) return; sharp.push(v); }
    far = wideView; painted = half; ready = true; $('.tWait').hidden = true;
    if (!mark) next(); else draw();
    if (W / near / 2 > painted + 0.001 && painted < 0.46) build();
  }

  function next() {
    if (answer) zoomTo(before);   // back to the player's own view
    answer = null; guess = ''; goal = null;
    mark = nextTarget(Math.min(reach() * 0.85, 0.4), mark);
    $('.tAsk').hidden = false; $('.tResult').hidden = true; show(); draw();
  }
  const show = () => {
    $('output').textContent = guess ? guess + ' m' : '– m'; $('[data-do=check]').disabled = !(+guess > 0);
    $('.tScore').textContent = tally.shots ? `${tally.near} of ${tally.shots} within 50 m · average miss ${Math.round(tally.sum / tally.shots)} m` : 'Tap the view to lower or raise the rifle.';
  };
  const press = k => { if (answer || !ready) return; if (k === 'del') guess = guess.slice(0, -1); else if (guess.length < 4 && (guess || k !== '0')) guess += k; show(); };
  function check() {
    if (answer || !ready || !(+guess > 0)) return;
    answer = judge(+guess, mark.range); tally.shots++; tally.sum += answer.miss; if (answer.miss <= 50) tally.near++;
    const box = $('.tResult [role=status]'); box.textContent = '';
    const add = (tag, text) => { const n = document.createElement(tag); n.textContent = text; box.append(n); };
    add('strong', `True range: ${mark.range} m`); add('span', `${answer.grade}. You said ${+guess} m${answer.miss ? `, ${answer.where}` : ''}.`); add('span', tell(mark.range));
    $('.tAsk').hidden = true; $('.tResult').hidden = false; show();
    goal = { az: mark.az, el: mark.foot + TARGET.h / mark.range / 2 + holdOver(mark.range) };   // lay the right mark on the target
    lower(false); before = zoom; zoomTo(Math.max(zoom, mark.range < 200 ? 1 : 2.4)); draw();
  }
  const zoomTo = z => { zoom = clamp(z, 1, 3.5); const b = $('[data-do=closer]'); b.setAttribute('aria-pressed', zoom > 1.2); b.textContent = zoom > 1.2 ? 'Normal view' : 'Look closer'; draw(); };

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lower = on => { if (lowered === on) return; lowered = on; last = 0; if (still.matches) down = on ? 1 : 0; draw(); };
  const draw = () => { if (!frame && !closed) frame = requestAnimationFrame(render); };
  // Draws a painted view and the target with (az, el) at (x, y), at the given pixels per radian.
  function world(views, ppr, x, y, az, e) {
    for (const v of views) g.drawImage(v.pic, x + (v.az - az) * ppr, y + (e - v.el) * ppr, v.w / v.ppr * ppr, v.h / v.ppr * ppr);
    if (!mark) return;
    const w = TARGET.w / mark.range * ppr, h = TARGET.h / mark.range * ppr, tx = x + (mark.az - az) * ppr, ty = y + (e - mark.foot) * ppr, post = TARGET.clear / mark.range * ppr;
    g.fillStyle = '#57492f'; g.fillRect(tx - w * 0.3, ty - 1 / dpr, w * 0.09, post + 1); g.fillRect(tx + w * 0.21, ty - 1 / dpr, w * 0.09, post + 1);
    g.drawImage(target, tx - w / 2, ty - h, w, h);
  }
  function render(now = 0) {
    frame = 0; if (!ready) return;
    const to = lowered ? 1 : 0;
    if (down !== to) { const step = last ? Math.min(0.05, (now - last) / 1000) / 0.32 : 0; last = now; down = lowered ? Math.min(1, down + step) : Math.max(0, down - step); if (down !== to) draw(); }
    if (goal) {
      const a = goal.az - aim.az, b = goal.el - aim.el;
      if (Math.hypot(a, b) * scope * zoom < 0.15) { aim = { ...goal }; goal = null; } else { aim.az += a * 0.16; aim.el += b * 0.16; draw(); }
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    world([far], near, W / 2, H * HORIZON, 0, 0);
    if (down === 1) return;
    // Lowering it swings the lens down over the nearer ground.
    const ease = down * down * (3 - 2 * down), drop = ease * (H - Y(aim.el) + R * 2.4), x = X(aim.az) + ease * R * 0.35, y = Y(aim.el) + drop, k = R / BODY.r, ppr = scope * zoom, az = (x - W / 2) / near, e = aim.el - drop / near;
    g.drawImage(body, x - BODY.cx * k, y - BODY.cy * k, BODY.w * k, BODY.h * k);
    g.save(); g.beginPath(); g.arc(x, y, R, 0, 7); g.clip();
    g.fillStyle = '#5d6d34'; g.fillRect(x - R, y - R, R * 2, R * 2); world([far, ...sharp], ppr, x, y, az, e);
    g.save(); g.translate(x, y); drawReticle(g, ppr / 1000, { lit: answer ? mark.range : 0 }); g.restore();
    const q = g.createRadialGradient(x, y, R * 0.8, x, y, R * 1.01); q.addColorStop(0, 'rgba(4,5,3,0)'); q.addColorStop(0.6, 'rgba(4,5,3,.28)'); q.addColorStop(1, 'rgba(4,5,3,1)');
    g.fillStyle = q; g.fillRect(x - R - 1, y - R - 1, R * 2 + 2, R * 2 + 2); g.restore();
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
    const gain = clamp(speed * 2.2, 0.3 / zoom, 1); aim.az += dx * gain / near; aim.el -= dy * gain / near; limit(); draw();
  };
  canvas.onpointercancel = e => { held.delete(e.pointerId); tap = null; };
  canvas.onpointerup = e => {
    held.delete(e.pointerId); if (!tap || !ready) return;
    const quick = e.timeStamp - tap.t < 400, r = canvas.getBoundingClientRect(), tx = tap.x - r.left, ty = tap.y - r.top; tap = null; if (!quick) return;
    if (lowered) { aim = { az: (tx - W / 2) / near, el: (H * HORIZON - ty) / near }; limit(); }
    lower(!lowered);
  };
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  const acts = {
    exit: close, check, next, closer: () => zoomTo(zoom > 1.2 ? 1 : 2.4),
    find: () => { if (ready) { lower(false); goal = { az: mark.az + 0.006, el: mark.foot + 0.008 }; draw(); } },
    guide: () => { guide.showModal(); guide.scrollTop = 0; for (const c of guide.querySelectorAll('canvas')) drawExample(c, target, +c.dataset.range, dpr); },
    closeGuide: () => guide.close(),
  };
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.key) press(b.dataset.key); else acts[b.dataset.do](); });
  function keys(e) {
    if (guide.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 0.0004 / zoom * (e.shiftKey ? 8 : 1), move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (move) { if (lowered) return; goal = null; aim.az += move[0] * step; aim.el += move[1] * step; limit(); draw(); }
    else if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del');
    else if (e.key === ' ' && !(e.target.closest && e.target.closest('button'))) { goal = null; lower(!lowered); }
    else if (e.key === 'Enter' && !(e.target.closest && e.target.closest('button'))) { if (answer) next(); else check(); } else return;
    e.preventDefault();
  }
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keys);
  function close() { closed = true; watch.disconnect(); removeEventListener('keydown', keys); cancelAnimationFrame(frame); for (const v of [far, ...(sharp || [])]) if (v && v.pic) v.pic.width = v.pic.height = 0; el.remove(); onExit(); }

  show(); resize(); acts.guide(); build();
  return { close, get state() { return { ready, mark, aim, zoom, lowered, down, answer, tally, reach: reach() }; }, set(az, range) { mark = place(az, range); draw(); }, look(az, e, z = zoom) { aim = { az, el: e }; zoomTo(z); } };
}
