// Training mode: judging range and shooting, with the M4 and its Trijicon ACOG or the AK-47 and its PSO-1.
// Levels: drawn boards, real-looking soldiers out to 1200 m, or the same soldiers firing, to be found by their muzzle flash,
// a timed run over ten paper boards,
// and a lesson on the PSO-1's lower chevrons.
// Drag the sight over the target, read its marks, enter the range to see the true one, and fire five rounds.
import { FINDER, LEVELS, POSES, MUZZLE, shape, reading, nextTarget, place, judge, tell, tellPso, tellFlash, tellHolo, RUN, clockText, betterRun, rangePoints, share, HOLO, points, pointsAt, group, tellGroup, ground } from './range.js';
import { GUNS, NAMES, shoot, hold, incoming, chevronRange, chevronWords, dotWords } from './ballistics.js';
import { paint } from './scene.js';
import { drawTarget, drawBody, BODY, HOOD, drawReticle, drawExample, drawCard, holdOver } from './sight.js';

// The ACOG and PSO-1 are 4x: through the lens everything is four times as large as beside it, also when the view is enlarged.
const LENS = 0.0375, POWER = 4, WINDOW = 0.06, CLOSE = 2.2, HORIZON = 0.42, ROUNDS = 5;   // half the lens's view in radians, magnification, half the holographic window's width in radians and how much its picture is enlarged to fill the screen, skyline's place on the screen
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// The chevron lesson: a drum setting left alone, and the soldier at the range where one chevron is exactly right.
const LESSON = [400, 1000].flatMap(zero => [1, 2, 3].map(n => ({ zero, n, range: chevronRange(GUNS.ak, zero, n) })));
const chevronRow = zero => `<div class="tExamples four">${LESSON.filter(l => l.zero === zero).map(l => `<figure><canvas data-range="${l.range}" data-pose="stand" data-real="1" data-chevron="${l.n}"></canvas><figcaption>${NAMES[l.n][0].toUpperCase() + NAMES[l.n].slice(1)}<br>${l.range} m</figcaption></figure>`).join('')}</div>`;
const HELP = {
  acog: `<p>Drag the sight over the target and rest the bottom edge of the white paper on each bar in turn. The paper is as wide as a person's shoulders (19 inches), and each bar is exactly that wide at its own range. The bar that matches it from side to side gives you the range.</p>
    <div class="tExamples">${[100, 200, 300, 400, 500, 600, 700, 800].map(r => `<figure><canvas data-range="${r}"></canvas><figcaption>${r} m</figcaption></figure>`).join('')}</div>
    <h3>Crouching target</h3><p>A crouching soldier is a third shorter, but the shoulders are just as wide. So use the bars in exactly the same way: match the width of the shoulders, never the height. Leave out elbows, knees and the rifle.</p>
    <div class="tExamples four">${[200, 400, 600].map(r => `<figure><canvas data-range="${r}" data-pose="crouch"></canvas><figcaption>Crouching, ${r} m</figcaption></figure>`).join('')}</div>
    <p>The bars from top to bottom are 400, 500, 600, 700 and 800 m. For 300 m, use the foot of the red chevron. To shoot, put the mark for the range on the middle of the target. Up to 200 m, use the tip of the chevron. Beyond 800 m there is no mark: shoulders half as wide as the 6 bar are 1200 m away, and the target has to sit well below the 8 bar.</p>`,
  pso: `<p>Use the curve at the lower left. Put the bottom of the target on the flat line and move sideways until its top touches the curve. The number there is the range in hundreds of metres. It is made for a person 1.7 m tall, so for a standing soldier, with the feet on the line, it is right as it is.</p>
    <div class="tExamples four">${[200, 400, 600, 800].map(r => `<figure><canvas data-range="${r}" data-pose="stand" data-real="1"></canvas><figcaption>${r} m</figcaption></figure>`).join('')}</div>
    <h3>White paper target</h3><p>Put the bottom edge of the white paper on the flat line, not the foot of the wooden posts. The paper is 1.14 m tall, two thirds of 1.7 m, so the curve reads too far: take off a third. A reading of 6 is really 400 m, and 9 is really 600 m. Paper that is smaller than the 10 mark is further than about 670 m.</p>
    <div class="tExamples four">${[200, 400, 600].map(r => `<figure><canvas data-range="${r}"></canvas><figcaption>Reads ${r * 1.5 / 100}, really ${r} m</figcaption></figure>`).join('')}</div>
    <h3>Crouching target</h3><p>A crouching soldier is as tall as the white paper, about 1.14 m. Measure from the feet and take off a third in the same way. When the soldier is too small for the curve, compare the height with the small ticks at the top, which are one thousandth apart. One tick tall is about 1150 m when crouching. One and a half ticks tall is about 1150 m when standing.</p>
    <div class="tExamples four">${[200, 400, 600].map(r => `<figure><canvas data-range="${r}" data-pose="crouch"></canvas><figcaption>Reads ${r * 1.5 / 100}, really ${r} m</figcaption></figure>`).join('')}</div>
    <p>To shoot, set the range drum to the range and put the tip of the top chevron on the middle of the target. The scale beside the top chevron counts thousandths: one step is 10 cm at 100 m.</p>
    <h3>The lower chevrons</h3><p>A bullet keeps falling, so for a target further than the drum is set to, the barrel must point higher. Lifting the rifle until a lower chevron is on the chest does exactly that. The drum only goes up to 1000 m, so beyond it you set 1000 and use the chevrons:</p>${chevronRow(1000)}
    <p>In between, hold in between: at 1100 m the chest goes just above the third chevron. On the SVD rifle, which this sight was made for, they mean 1100, 1200 and 1300 m. The AK-47's slower bullet falls faster, so here they are closer.</p>
    <p>They also save time nearer in. Leave the drum at 400, and the same chevrons reach these ranges without touching it:</p>${chevronRow(400)}
    <p><button data-do="practise" class="go">Practise the chevrons</button></p>`,
  holo: `<p>This sight doesn't magnify, so the target looks the same size inside the window as beside it. The ring is 68 minutes of angle across and the dot is 1 minute, always, so you can measure with them.</p>
    <p>Put the dot on the soldier's feet and see how far up towards the ring the head comes. Standing, a soldier fills the gap from the dot to the ring at 170 m. Half the gap is twice as far, a third is three times as far.</p>
    <div class="tExamples four">${[[90, 'Fills the whole ring'],[170, 'Fills the gap'],[340, 'Half the gap'],[510, 'A third']].map(([r, t]) => `<figure><canvas data-range="${r}" data-pose="stand" data-real="1"></canvas><figcaption>${t}<br>${r} m</figcaption></figure>`).join('')}</div>
    <h3>Crouching target</h3><p>A crouching soldier is a third shorter, so the same picture means a third nearer. The gap is full at 120 m, half full at 230 m and a third full at 350 m.</p>
    <div class="tExamples four">${[[60, 'Fills the whole ring'],[120, 'Fills the gap'],[230, 'Half the gap'],[350, 'A third']].map(([r, t]) => `<figure><canvas data-range="${r}" data-pose="crouch" data-real="1"></canvas><figcaption>${t}<br>${r} m</figcaption></figure>`).join('')}</div>
    <h3>White paper target</h3><p>Put the dot on the bottom edge of the white paper, not on the foot of the wooden posts. The paper is as tall as a crouching soldier, so the numbers are the same: the gap is full at 120 m, half full at 230 m and a third full at 350 m.</p>
    <div class="tExamples four">${[[60, 'Fills the whole ring'],[120, 'Fills the gap'],[230, 'Half the gap'],[350, 'A third']].map(([r, t]) => `<figure><canvas data-range="${r}"></canvas><figcaption>${t}<br>${r} m</figcaption></figure>`).join('')}</div>
    <p>The short ticks outside the ring are a third of the gap long, so use one as your ruler for "a third".</p>
    <h3>Shooting</h3><p>The sight is set for 50 m, and the bullet then stays within a few centimetres of the dot out to 200 m: put the dot on the middle of the chest. At 300 m hold 30 cm higher, on the face. At 400 m hold 80 cm above the chest. Use Look closer for small targets: it enlarges everything, like leaning in to the screen. With this sight, targets are 50 to 400 m away on Basic, 50 to 600 m on Realistic targets, 200 to 600 m on Hard and 50 to 250 m in the Timed challenge.</p>`,
};

export function openTraining(onExit) {
  const el = document.createElement('div'); el.id = 'training';
  el.innerHTML = `<div class="tView"><canvas aria-label="Open grassland seen past a rifle sight. Drag to move the sight, tap to lower or raise the rifle."></canvas>
      <div class="tTop"><button data-do="exit">Menu</button><span class="tTools" role="group" aria-label="Rifle">${Object.entries(GUNS).map(([k, n]) => `<button data-gun="${k}">${n.name}<small>${n.sight}</small></button>`).join('')}</span><button data-do="guide">How to</button></div>
      <div class="tLow"><div class="tLeft"><div class="tDrum" hidden><span>Range drum</span><button data-drum="-50" aria-label="Drum down 50 metres">−</button><output aria-label="Range drum"></output><button data-drum="50" aria-label="Drum up 50 metres">+</button></div>
        <span class="tTools"><button data-do="find">Find target</button><button data-do="closer" aria-pressed="false">Look closer</button></span></div>
        <button data-do="fire" class="tFire">Shoot<small></small></button></div>
      <p class="tHear" aria-live="polite"></p>
      <p class="tWait" role="status">Preparing the ground…</p></div>
    <div class="tDock"><div class="tAsk">
        <div class="tField"><span id="tLabel">How far away is the target?</span><output id="tGuess" aria-labelledby="tLabel" aria-live="polite"></output></div>
        <div class="tKeys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<button data-key="${n}">${n}</button>`).join('')}<button data-key="del" aria-label="Delete last digit">⌫</button><button data-do="check" class="go">Check range</button></div>
      </div>
      <div class="tResult" hidden><div role="status"></div><button data-do="next" class="go">Next target</button></div>
      <div class="tRun" hidden><div><strong></strong><span></span></div><button data-do="start" class="go">Start</button></div>
      <div class="tFoot"><label>Target <select class="tPose"><option value="">Standing or crouching</option><option value="stand">Standing</option><option value="crouch">Crouching</option></select></label><label>Level <select class="tLevel">${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('')}</select></label><p class="tScore"></p></div></div>
    <dialog class="tGuide" aria-label="How to use the sight"><h2></h2><div></div>
      <div class="tFlash"><h3>Spotting the muzzle flash</h3><p>On Hard there is no Find target button. The soldier is out there and firing: look for the flash at the end of the rifle, then bring the sight up there. You see the flash, hear the bullet go past, and then hear the bang of the shot. Light arrives at once, but sound travels 340 m every second. Count the seconds from the flash to the bang and multiply by 340: two seconds is 680 m, three seconds is 1020 m. A bullet that is still faster than sound cracks as it passes, a slower one only whistles.</p></div>
      <h3>Timed challenge</h3><p>Ten paper boards, one at a time, 100 to 400 m away, and 30 bullets for all of them. Enter the range first: only then can you shoot. A hit anywhere on the board knocks it down and the next one comes up. Each board gives 7 to 10 points for the hit, 10 in the centre box and 7 outside all the boxes, and up to 10 for the range: 10 if you were within 10 m, and one less for every further 10 m. So 200 is a perfect run. The clock runs until the last board is down or the bullets are gone. Find target switches on after 10 seconds on the same board.</p>
      <p>Choose standing or crouching targets in the Target menu at the bottom. Tap the view to lower the rifle and look over the ground. Tap where you want to look and the sight comes up there. Targets are 100 to 800 m away on Basic, 100 to 1200 m on Realistic targets and 400 to 1200 m on Hard, at any 10 m in between. Each tap on Shoot fires one of your five rounds, and then you see the holes.</p>
      <button data-do="closeGuide" class="go">Start</button></dialog>
    <dialog class="tCard" aria-label="Your five shots"><canvas></canvas><div><h2></h2><p></p><p></p>
      <span class="tTools"><button data-do="again">Shoot again</button><button data-do="next" class="go">Next target</button></span></div></dialog>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), guide = $('.tGuide'), card = $('.tCard');
  const clean = drawTarget(), bodies = { acog: drawBody('acog'), pso: drawBody('pso'), holo: drawBody('holo') };
  const board = document.createElement('canvas'); board.width = clean.width; board.height = clean.height;   // the target with its holes
  // Pictures by name, each with smaller copies so a far soldier is not drawn from a huge one.
  const pics = { board: [board] }, load = name => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const all = []; let w = i.width, h = i.height, from = i; while (h > 6) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.round(h); const q = c.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(from, 0, 0, c.width, c.height); all.push(c); from = c; w /= 2; h /= 2; } pics[name] = all; ok(); }; i.onerror = no; i.src = `assets/training/${name}.png`; });
  const soldiers = () => Promise.all([load('stand'), load('crouch')]);
  const sized = (name, tall) => { const all = pics[name]; let k = 0; while (k < all.length - 1 && all[k + 1].height >= tall) k++; return all[k]; };
  let level = 'basic', pose = '', step = -1, lesson = null, recent = [], run = null, ticking = 0, flashAt = -1e9, clock = 0, noises = [];
  let W = 0, H = 0, dpr = 1, R = 0, scope = 0, near = 0;   // view size, lens radius, pixels per radian through the lens and past it
  let far = null, sharp = null, ready = false, closed = false, painted = 0;
  let aim = { az: 0, el: -0.03 }, zoom = 1, goal = null, mark = null, guess = '', answer = null, frame = 0, before = 1;
  let lowered = false, down = 0, last = 0;   // the rifle out of the way: down runs from 0 (at the eye) to 1 (out of view)
  let gun = GUNS.m4, drum = 300, left = ROUNDS, shots = [], flying = [], puffs = [], trails = [], kick = 0, kickSide = 1, kicked = 0, firedAt = -1e9, turn = 0;
  const tally = { shots: 0, near: 0, sum: 0 };
  try { gun = GUNS[localStorage.getItem('lancaster-training-gun')] || gun; } catch {}
  const pso = () => gun.scope === 'pso', holo = () => gun.scope === 'holo';
  if (holo()) zoom = CLOSE;
  const limits = () => { const l = LEVELS[level]; return holo() && l.holo ? { ...l, min: l.holo[0], max: l.holo[1] } : l; };   // no magnification: nearer targets
  const size = () => holo() ? zoom + (1 - zoom) * down : zoom;   // with that rifle lowered, the whole ground comes back into view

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
  // The timed challenge. run: { down, points, guess (range entered), time, hitAt (board knocked down), rise (board coming up), since (time on this board) }.
  const timed = () => !!LEVELS[level].timed, best = () => { try { return JSON.parse(localStorage.getItem('lancaster-training-points') || '{}'); } catch { return {}; } };
  const gunKey = () => Object.keys(GUNS).find(k => GUNS[k] === gun);
  function tick() { const now = performance.now(); if (run && !run.over) { if (run.last && !guide.open && !document.hidden && ready) { run.time += (now - run.last) / 1000; run.since += (now - run.last) / 1000; } run.last = now; if (run.since > 10 && $('[data-do=find]').disabled) show(); clockFace(); } }
  function clockFace() {
    const b0 = $('.tRun button'), [a, b] = $('.tRun div').children, top = best()[gunKey()];
    a.textContent = run ? `Board ${Math.min(RUN.boards, run.down + 1)} of ${RUN.boards} · ${clockText(run.time)}` : 'Timed challenge'; $('.tRun').classList.toggle('on', !!run); $('.tDock').classList.toggle('running', !!run);
    b.textContent = run ? `${run.points} points · ${left} bullet${left === 1 ? '' : 's'} left · ${run.guess ? 'shoot' : 'enter range'}` : `${RUN.boards} boards, ${RUN.rounds} bullets. Enter the range, then hit the board anywhere. Nearer the centre and a closer range give more points.${top ? ` Your best: ${top.points} points in ${clockText(top.time)}.` : ''}`;
    b0.textContent = run ? 'Stop' : 'Start'; b0.dataset.do = run ? 'stop' : 'start'; b0.classList.toggle('go', !run);
  }
  function setUp() { fresh(); left = RUN.rounds; mark = null; recent = []; run = null; clearInterval(ticking); }
  function start() {
    if (!ready || !timed()) return; card.close(); setUp(); lower(false); run = { down: 0, points: 0, guess: 0, time: 0, since: 0, last: 0, hitAt: 0, rise: 0, over: false }; ticking = setInterval(tick, 100); nextBoard();
  }
  function nextBoard() { if (mark) recent = [mark, ...recent].slice(0, 3); mark = nextTarget(Math.min(reach() * 0.5, 0.25), recent, limits(), Math.random, 'stand'); run.hitAt = 0; run.since = 0; run.guess = 0; guess = ''; run.rise = performance.now(); $('.tAsk').hidden = false; show(); draw(); }
  function knocked(hit) {
    const near = rangePoints(run.guess, mark.range); tick(); run.down++; run.points += hit + near; run.hitAt = performance.now(); tellNow(`It was ${mark.range} m. Range ${near} + hit ${hit} points`); if (run.down === RUN.boards) run.over = true;
    const mine = run; setTimeout(() => { if (closed || run !== mine) return; if (mine.over) finish(); else { flying = []; nextBoard(); } }, 600); show(); draw();
  }
  function tellNow(t) { clearTimeout(words[0]); $('.tHear').textContent = t; words = [setTimeout(() => { $('.tHear').textContent = ''; }, 1500)]; }
  function finish() {
    run.over = true; clearInterval(ticking); const all = best(), k = gunKey(), now = { points: run.points, time: run.time }, record = run.down > 0 && betterRun(now, all[k]), old = all[k];
    if (record) { all[k] = now; try { localStorage.setItem('lancaster-training-points', JSON.stringify(all)); } catch {} }
    const [a, b] = card.querySelectorAll('p'); guide.close(); card.classList.add('plain');
    card.querySelector('h2').textContent = `${run.points} points in ${clockText(run.time)}`;
    a.textContent = run.down === RUN.boards ? `All ${RUN.boards} boards down with ${RUN.rounds - left} of ${RUN.rounds} bullets.` : `${run.down} of ${RUN.boards} boards down, then you ran out of bullets.`;
    b.textContent = `${gun.name}, ${gun.sight}. ${record ? 'That is your best run with this sight.' : old ? `Your best: ${old.points} points in ${clockText(old.time)}.` : ''}`;
    card.querySelector('[data-do=again]').textContent = 'Try again'; card.querySelector('[data-do=next]').textContent = 'Close'; card.showModal();
  }
  function next() {
    if (!ready) return;
    card.close(); $('.tRun').hidden = !timed();
    if (timed()) { if (answer) zoomTo(before); answer = null; lesson = null; guess = ''; goal = null; puffs = []; quiet(); setUp(); $('.tAsk').hidden = $('.tResult').hidden = true; show(); draw(); return; }
    clearInterval(ticking); run = null; if (answer) zoomTo(before);   // back to the player's own view
    answer = null; guess = ''; goal = null; puffs = []; fresh();
    lesson = LEVELS[level].lesson ? LESSON[step = (step + 1) % LESSON.length] : null;
    const want = lesson ? { ...LEVELS[level], min: lesson.range, max: lesson.range } : limits();
    if (mark) recent = [mark, ...recent].slice(0, 3);
    mark = nextTarget(Math.min(reach() * 0.5, 0.25), lesson ? recent.slice(0, 1).map(m => ({ ...m, range: -1e9 })) : recent, want, Math.random, pics.crouch ? pose || null : 'stand'); quiet(); if (firing()) enemy(1800);
    if (lesson) teach();
    $('.tAsk').hidden = !!lesson; $('.tResult').hidden = !lesson; show(); draw();
  }
  function show() {
    $('#tGuess').textContent = guess ? guess + ' m' : '– m'; $('[data-do=check]').disabled = !(+guess > 0) || !!run?.guess; $('[data-do=check]').textContent = timed() ? 'Set range' : 'Check range'; for (const b of el.querySelectorAll('[data-key]')) b.disabled = !!run?.guess;
    $('.tScore').textContent = tally.shots ? `${tally.near} of ${tally.shots} within 50 m · average miss ${Math.round(tally.sum / tally.shots)} m` : `${gun.name}, ${gun.sight} ${gun.power}×, ${gun.ammo}. Tap the view to lower or raise the rifle.`;
    for (const b of el.querySelectorAll('[data-gun]')) b.setAttribute('aria-pressed', GUNS[b.dataset.gun] === gun);
    $('.tDrum').hidden = !pso(); $('.tDrum output').textContent = drum + ' m';
    $('[data-do=find]').disabled = firing() || timed() && !(run && !run.over && run.since > 10); $('.tFire').disabled = !ready || !left || timed() && (!run || run.over || !run.guess); $('.tPose').disabled = timed(); if (timed()) clockFace(); $('.tFire small').textContent = left ? `${left} left` : 'empty';
  }
  const press = k => { if (answer || !ready || run?.guess) return; if (k === 'del') guess = guess.slice(0, -1); else if (guess.length < 4 && (guess || k !== '0')) guess += k; show(); };
  const foot = () => mark.base + shape(mark).clear / mark.range;   // where measuring starts: the feet, or the bottom edge of the paper
  const middle = () => mark.base + shape(mark).aim / mark.range, firing = () => !!LEVELS[level].flash && !answer && !!mark;
  function check() {
    if (answer || !ready || !(+guess > 0)) return;
    if (timed()) { if (run && !run.over && !run.guess) { run.guess = +guess; show(); } return; }   // the true range comes when the board is down
    answer = judge(+guess, mark.range); tally.shots++; tally.sum += answer.miss; if (answer.miss <= 50) tally.near++;
    before = zoom; explain(); $('.tAsk').hidden = true; $('.tResult').hidden = false;
  }
  function teach() {
    drum = lesson.zero; const box = $('.tResult [role=status]'), name = NAMES[lesson.n]; box.textContent = '';
    const add = (tag, text) => { const n = document.createElement(tag); n.textContent = text; box.append(n); };
    add('strong', `Lesson ${step + 1} of ${LESSON.length}: the ${name} chevron`);
    add('span', `The soldier is ${lesson.range} m away and the drum stays at ${lesson.zero} m. Put the tip of the red chevron on the chest, then shoot.${lesson.zero === 1000 ? ' The AK-47 spreads too much to hit often this far out, so check that the middle of your group is near the chest.' : ''}`);
  }
  // The true range, in the words of the sight in hand, with the sight laid on the target to show it.
  function explain() {
    const box = $('.tResult [role=status]'); box.textContent = '';
    const add = (tag, text) => { const n = document.createElement(tag); n.textContent = text; box.append(n); };
    add('strong', `True range: ${mark.range} m`); add('span', `${answer.grade}. You said ${+guess} m${answer.miss ? `, ${answer.where}` : ''}.`);
    if (LEVELS[level].flash) add('span', tellFlash(mark.range));
    if (holo()) {   // the feet or the paper's bottom edge on the dot, or on the foot of the ring when it is too near for that
      add('span', `${tellHolo(mark)} To shoot, put the dot ${dotWords(gun, mark.range)}.`); quiet(); lower(false);
      goal = limit({ az: mark.az, el: foot() + (share(mark) > 1.15 ? HOLO.ring / 1000 : 0) }); zoomTo(Math.max(zoom, mark.range > 250 ? 3.5 : CLOSE)); show(); draw(); return;
    }
    const h = hold(gun, mark.range), r = reading(mark), finder = pso() && r >= 200 && r <= 1000 && !LEVELS[level].flash, down = (h.below * 1000).toFixed(0);
    add('span', `${finder || !LEVELS[level].flash ? (pso() ? tellPso(mark) : tell(mark.range)) + ' ' : ''}${pso() ? `The drum is now set to ${h.zero} m.${h.below ? ` To shoot, put the chest ${chevronWords(h.below * 1000)}${finder ? '' : ', as shown'}.` : ''}` : mark.range > 800 ? `To shoot, hold the target ${down} thousandths below the tip, as shown.` : ''}`);
    quiet(); lower(false); if (pso()) drum = h.zero;
    goal = finder ? { az: mark.az - FINDER.x(r) / 1000, el: foot() + FINDER.base / 1000 }
      : { az: mark.az, el: middle() + (pso() || mark.range > 800 ? h.below : holdOver(mark.range)) };   // the rangefinder or the right mark on the target
    zoomTo(pso() ? Math.max(1.7, Math.min(zoom, 2)) : Math.max(zoom, mark.range < 200 ? 1 : mark.range > 1000 ? 1.8 : 2.4)); show(); draw();
  }
  function take(k) {
    if (GUNS[k] === gun || !ready) return; if (lesson) setLevel('real'); const was = holo(); gun = GUNS[k]; if (was !== holo()) { zoomTo(holo() ? CLOSE : 1); before = zoom; } try { localStorage.setItem('lancaster-training-gun', k); } catch {}
    if (timed()) return next(); const l = limits(); if (mark.range < l.min || mark.range > l.max) return next();   // out of this sight's reach
    fresh(); if (answer) explain(); show(); draw();
  }
  async function setLevel(k) {
    const pick = $('.tLevel');
    if (LEVELS[k].real && !pics.crouch) { $('.tWait').hidden = false; $('.tWait').textContent = 'Loading the soldiers…'; try { await soldiers(); } catch { k = level; $('.tHear').textContent = 'The soldiers could not be loaded. Check the connection and try again.'; } $('.tWait').hidden = ready; if (closed) return; }
    level = k; pick.value = k; step = -1; if (LEVELS[k].lesson) { if (holo()) before = 1, zoomTo(1); gun = GUNS.ak; try { localStorage.setItem('lancaster-training-gun', 'ak'); } catch {} } try { localStorage.setItem('lancaster-training-level', k); } catch {}
    if (ready) { mark = null; next(); }
  }
  const zoomTo = z => { zoom = clamp(z, 1, 3.5); const b = $('[data-do=closer]'), big = zoom > (holo() ? CLOSE + 0.1 : 1.2); b.setAttribute('aria-pressed', big); b.textContent = big ? 'Normal view' : 'Look closer'; draw(); };

  // --- Shooting ---
  let audio = null, bang = null, whistle = null, hiss = null;
  async function sound() {   // the game's own rifle shot, loaded at the first touch
    if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); const get = async f => audio.decodeAudioData(await (await fetch(`assets/sounds/${f}.mp3`)).arrayBuffer());
      hiss = audio.createBuffer(1, audio.sampleRate * 0.25, audio.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / audio.sampleRate / (i < audio.sampleRate * 0.006 ? 1 : 0.028));
      [bang, whistle] = await Promise.all([get('shoot_rifle'), get('bullet_fly_by')]); } catch { bang = null; }
  }
  // Plays a sound `wait` seconds from now through a filter; kept so it can be stopped.
  function play(buffer, wait, loud, type, hz, rate = 1) {
    if (!buffer || !audio || audio.state !== 'running') return;
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), v = audio.createGain(); s.buffer = buffer; s.playbackRate.value = rate; f.type = type; f.frequency.value = hz; v.gain.value = loud;
    s.connect(f).connect(v).connect(audio.destination); s.start(audio.currentTime + wait); noises.push(s); s.onended = () => { noises = noises.filter(n => n !== s); };
  }
  // The far shooter: a flash at his muzzle, then his bullet going past, then the bang, each when it would really arrive. Then again.
  const quiet = () => { clearTimeout(clock); for (const t of words) clearTimeout(t); words = []; for (const s of noises) s.stop(); noises = []; $('.tHear').textContent = ''; flashAt = -1e9; };
  let words = [];
  function enemy(wait) {
    clearTimeout(clock); clock = setTimeout(() => {
      if (closed || !firing()) return; if (guide.open || card.open || !ready || document.hidden) return enemy(1200);
      const { pass, crack, bang: late } = incoming(mark.range), say = (t, s) => words.push(setTimeout(() => { $('.tHear').textContent = s; }, t * 1000));
      flashAt = performance.now(); draw();
      if (crack) play(hiss, pass, 0.9, 'highpass', 1400); play(whistle, pass, crack ? 0.35 : 0.8, 'highpass', 300);
      play(bang, late, 0.5 * Math.min(1, 700 / mark.range), 'lowpass', 900, 0.75);
      words = []; say(pass, crack ? 'Crack! The bullet goes past' : 'The bullet whistles past'); say(late, 'Bang: the shot arrives'); say(late + 1, '');
      enemy((late + 3.5) * 1000);
    }, wait);
  }
  function fire() {
    if (!ready || !left || !mark || timed() && (!run || run.over || run.hitAt || !run.guess)) return; if (lowered) { lower(false); return; }
    const now = performance.now(); if (now - firedAt < 350 || down) return;
    firedAt = now; left--; goal = null;
    if (bang && audio.state === 'running') { const s = audio.createBufferSource(), v = audio.createGain(); s.buffer = bang; s.playbackRate.value = gun === GUNS.ak ? 0.82 : 1.04; v.gain.value = 0.5; s.connect(v).connect(audio.destination); s.start(); }
    // Follow this bullet: onto the board, or into the ground before or behind it.
    const a = { az: aim.az, el: aim.el }, path = shoot(gun, gun.zero || drum), spot = d => { const p = path(d); return { x: a.az * d + p.side, h: a.el * d + p.up, t: p.t }; };
    const hits = d => { const p = spot(d); return p.h <= ground(p.x, d) ? p : null; };
    let end = null, short = false; for (let d = 30; d < 1690 && !end; d += 2) { const p = hits(d); if (p) { end = { ...p, d }; short = d < mark.range; } }
    const p = spot(mark.range), shot = { x: p.x - mark.az * mark.range, y: p.h - middle() * mark.range, score: 0 };
    const s = shape(mark), full = mark.real ? pics[s.pic][0] : clean, px = (shot.x / s.w + 0.5) * full.width, py = (1 - (shot.y + s.aim - s.clear) / s.h) * full.height, pen = full.getContext('2d');
    if (!short && (mark.real ? px >= 0 && py >= 0 && px < full.width && py < full.height && pen.getImageData(px | 0, py | 0, 1, 1).data[3] > 127 : pen.isPointInPath(clean.outline, px, py))) { shot.score = mark.real ? pointsAt(Math.hypot(shot.x, shot.y)) : points(px, py); end = { ...p, d: mark.range }; }
    flying.push({ mark, at: now + (end ? end.t : 2) * 1000, shot, end, px, py });
    // The tracer: this bullet's own path as seen from the eye, with the time it passes each point.
    const line = [], stop = end ? end.d : 1680; for (let d = 6; ; d = Math.min(stop, d + Math.max(1.5, d * 0.03))) { const q = spot(d); line.push({ az: q.x / d, el: q.h / d, t: now + q.t * 1000 }); if (d >= stop) break; }
    trails.push({ line, end: line.at(-1).t, rgb: gun === GUNS.ak ? '90,255,120' : '255,84,40' });
    kick = 1; kicked = now; kickSide = Math.random() < 0.5 ? -1 : 1; show(); draw();
  }
  function land(now) {
    for (const f of flying.filter(f => f.at <= now)) {
      if (timed() && f.mark === mark && run && !run.hitAt && !run.over) { if (f.shot.score) { knocked(f.shot.score); continue; } tellNow('Miss'); }
      shots.push(f.shot);
      if (f.shot.score) { if (mark.real) continue; const q = board.getContext('2d'); q.fillStyle = '#f2ede0'; q.beginPath(); q.arc(f.px, f.py, 4.6, 0, 7); q.fill(); q.fillStyle = '#050505'; q.beginPath(); q.arc(f.px, f.py, 2.8, 0, 7); q.fill(); }
      else if (f.end) puffs.push({ az: f.end.x / f.end.d, el: f.end.h / f.end.d, d: f.end.d, t: now });
    }
    flying = flying.filter(f => f.at > now); puffs = puffs.filter(p => now - p.t < 1100); trails = trails.filter(t => now - t.end < 650);
    if (timed()) { if (run && !run.over && !left && !flying.length && !run.hitAt) { tick(); run.over = true; const mine = run; setTimeout(() => { if (!closed && run === mine) finish(); }, 700); show(); } return; }
    if (shots.length === ROUNDS && !flying.length && !card.open) { const t = turn; shots.done || setTimeout(() => { if (t === turn && !closed) results(); }, 900); shots.done = true; }
  }
  function results() {
    const r = group(shots), [a, b] = card.querySelectorAll('p'); guide.close(); card.classList.remove('plain'); card.querySelector('[data-do=again]').textContent = 'Shoot again'; card.querySelector('[data-do=next]').textContent = 'Next target';
    card.querySelector('h2').textContent = `${r.hits} of ${ROUNDS} hit · ${r.score} points`; a.textContent = tellGroup(r);
    b.textContent = `${gun.name}, ${gun.ammo}, ${gun.sight}${pso() ? `, drum at ${drum} m` : ''}. ${answer || lesson ? `${POSES[mark.pose].name[0].toUpperCase() + POSES[mark.pose].name.slice(1)} target at ${mark.range} m.` : 'You haven\'t checked the range of this target yet.'}`;
    card.showModal(); drawCard(card.querySelector('canvas'), mark.real ? pics[mark.pose][0] : clean, mark, shots, dpr);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lower = on => { if (lowered === on) return; lowered = on; last = 0; if (still.matches) down = on ? 1 : 0; draw(); };
  const draw = () => { if (!frame && !closed) frame = requestAnimationFrame(render); };
  // Draws a painted view and the target with (az, el) at (x, y), at the given pixels per radian.
  function world(views, ppr, x, y, az, e, now) {
    for (const v of views) g.drawImage(v.pic, x + (v.az - az) * ppr, y + (e - v.el) * ppr, v.w / v.ppr * ppr, v.h / v.ppr * ppr);
    if (!mark) return;
    const s = shape(mark), k = ppr / mark.range, w = s.w * k, h = s.h * k, tx = x + (mark.az - az) * ppr, ty = y + (e - mark.base) * ppr;
    const t0 = performance.now(), up = !run ? 1 : run.hitAt ? Math.max(0, 1 - (t0 - run.hitAt) / 250) : Math.min(1, (t0 - run.rise) / 200);   // boards in the timed run fall and rise
    if (up > 0) {
      if (up < 1) { g.save(); g.translate(0, ty * (1 - up)); g.scale(1, up); }
      g.fillStyle = '#57492f'; if (s.clear) for (const i of [-1, 1]) g.fillRect(tx + i * w * 0.27 - w * 0.05, ty - s.clear * k - 1 / dpr, w * 0.1, s.clear * k + 1 / dpr);
      if (mark.real) g.globalAlpha = Math.exp(-mark.range / 5200);   // the same haze as the ground there
      g.drawImage(sized(s.pic, h * dpr), tx - w / 2, ty - s.clear * k - h, w, h); g.globalAlpha = 1;
      if (mark.real) { g.lineWidth = Math.max(0.5, 0.02 * k); for (let i = 0; i < 26; i++) { const u = (i * 0.618) % 1 - 0.5, tall = 0.1 + 0.16 * ((i * 0.37) % 1); g.strokeStyle = i % 3 ? 'rgba(88,108,52,.75)' : 'rgba(120,132,70,.7)'; g.beginPath(); g.moveTo(tx + u * w * 1.3, ty + 0.03 * k); g.lineTo(tx + (u + 0.04) * w * 1.3, ty - tall * k); g.stroke(); } }   // standing in the grass
      if (up < 1) g.restore();
    }
    const lit = performance.now() - flashAt;
    if (lit >= 0 && lit < 130) {   // muzzle flash, a little longer and larger than life so a slow screen still shows it
      const r = Math.max(ppr === near * size() ? 3 : 7, 0.45 * k) * (1 - lit / 260), fx = tx + MUZZLE[mark.pose].x * k, fy = ty - MUZZLE[mark.pose].y * k, q = g.createRadialGradient(fx, fy, 0, fx, fy, r * 2); q.addColorStop(0, 'rgba(255,255,235,1)'); q.addColorStop(0.35, 'rgba(255,214,110,.95)'); q.addColorStop(1, 'rgba(255,140,40,0)');
      g.fillStyle = q; g.beginPath(); g.arc(fx, fy, r * 2, 0, 7); g.fill(); g.fillStyle = 'rgba(255,240,190,.95)'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, t = i % 2 ? r * 0.4 : r * (i % 4 ? 1.3 : 1.9); g.lineTo(fx + Math.cos(a) * t, fy + Math.sin(a) * t); } g.fill();
    }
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
    land(performance.now()); if (run && performance.now() - Math.max(run.rise, run.hitAt) < 300 || flying.length || puffs.length || trails.length || performance.now() - flashAt < 400) draw();
    // Recoil: up and a little sideways, then back onto the same spot.
    kick = still.matches ? 0 : Math.exp(-Math.max(0, now - kicked) / 90); if (kick < 0.01) kick = 0; else draw();
    const jolt = { az: aim.az + kick * 0.003 * kickSide, el: aim.el + kick * 0.009 };
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const x0 = X(aim.az), y0 = Y(aim.el), wide = near * size();
    world(holo() ? [far, ...sharp] : [far], wide, x0, y0, aim.az, aim.el, now); tracers(wide, x0, y0, aim.az, aim.el, holo() ? 0.8 : 0.5);
    if (down === 1) return;
    // Lowering it swings the lens down over the nearer ground.
    if (holo()) {
      const w = WINDOW * near * zoom, k = w / HOOD.half * (1 + kick * 0.03), t = HOOD.tall * k, x = x0 + (jolt.az - aim.az) * wide, y = y0 - (jolt.el - aim.el) * wide + down * down * (3 - 2 * down) * (H - y0 + t * 1.6);
      g.save(); g.beginPath(); g.roundRect(x - w, y - t, w * 2, t * 2, 44 * k); g.clip(); g.fillStyle = 'rgba(120,150,170,.10)'; g.fillRect(x - w, y - t, w * 2, t * 2); g.translate(x, y); drawReticle(g, wide / 1000, 0, 'holo'); g.restore();
      g.drawImage(bodies.holo, x - HOOD.x * k, y - HOOD.y * k, HOOD.w * k, HOOD.h * k); return;
    }
    const ease = down * down * (3 - 2 * down), r = R * zoom, drop = ease * (H - y0 + r * 2.4), x = x0 + (jolt.az - aim.az) * wide + ease * r * 0.35, y = y0 - (jolt.el - aim.el) * wide + drop, k = r / BODY.r * (1 + kick * 0.03), ppr = scope * zoom;   // looking closer enlarges the whole picture, so the sight stays 4x
    const az = jolt.az + ease * r * 0.35 / wide, e = jolt.el - drop / wide;
    g.drawImage(bodies[gun.scope], x - BODY.cx * k, y - BODY.cy * k, BODY.w * k, BODY.h * k);
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    g.fillStyle = '#5d6d34'; g.fillRect(x - r, y - r, r * 2, r * 2); world([far, ...sharp], ppr, x, y, az, e, now); tracers(ppr, x, y, az, e, 1);
    g.save(); g.translate(x, y); drawReticle(g, ppr / 1000, answer ? (pso() ? (LEVELS[level].flash ? 0 : reading(mark)) : mark.range) : 0, gun.scope, lesson ? lesson.n : -1); g.restore();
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
    if (lowered) goal = limit({ az: aim.az + (tx - X(aim.az)) / near / size(), el: aim.el - (ty - Y(aim.el)) / near / size() });
    lower(!lowered);
  };
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  const examples = () => { for (const c of guide.querySelectorAll('canvas')) { const m = place(0, +c.dataset.range, c.dataset.pose, !!c.dataset.real); if (!m.real || pics[m.pose]) drawExample(c, m.real ? pics[m.pose][0] : clean, m, dpr, gun.scope, +(c.dataset.chevron || -1)); } };
  const acts = {
    exit: close, check, next, fire, closer: () => zoomTo(holo() ? (zoom > CLOSE + 0.1 ? CLOSE : 3.5) : zoom > 1.2 ? 1 : pso() ? 1.7 : 2.4),
    start, stop: () => next(), again: () => { if (timed()) return start(); card.close(); fresh(); show(); draw(); },
    find: () => { if (ready && mark && !firing()) { lower(false); goal = { az: mark.az + 0.006, el: mark.base + 0.009 }; draw(); } },
    guide: () => { guide.querySelector('h2').textContent = `${gun.name} with the ${gun.sight} sight`; guide.querySelector('div').innerHTML = HELP[gun.scope]; guide.showModal(); guide.scrollTop = 0; examples(); },
    practise: () => { guide.close(); setLevel('chevrons'); },
    closeGuide: () => guide.close(),
  };
  $('.tLevel').onchange = e => { const k = e.target.value; e.target.blur(); setLevel(k); };
  $('.tPose').onchange = async e => {
    pose = e.target.value; e.target.blur(); try { localStorage.setItem('lancaster-training-pose', pose); } catch {}
    if (!pics.crouch) try { await soldiers(); } catch { $('.tHear').textContent = 'The crouching soldier could not be loaded. Check the connection and try again.'; }
    if (ready && !closed && !timed()) { step = -1; mark = null; next(); }
  };
  card.addEventListener('cancel', e => { e.preventDefault(); acts.again(); });
  el.addEventListener('pointerdown', sound); el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; sound();
    if (b.dataset.key) press(b.dataset.key); else if (b.dataset.gun) take(b.dataset.gun);
    else if (b.dataset.drum) { drum = clamp(drum + +b.dataset.drum, 100, 1000); show(); } else acts[b.dataset.do]();
  });
  function keys(e) {
    if (guide.open || card.open || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 0.0004 / zoom * (e.shiftKey ? 8 : 1), move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], onButton = e.target.closest && e.target.closest('button');
    if (move) { if (lowered) return; goal = null; aim.az += move[0] * step; aim.el += move[1] * step; limit(aim); draw(); }
    else if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del');
    else if (e.key === 'f' || e.key === 'F') { sound(); fire(); }
    else if (e.key === ' ' && !onButton) { goal = null; lower(!lowered); }
    else if (e.key === 'Enter' && !onButton) { if (answer) next(); else check(); } else return;
    e.preventDefault();
  }
  const watch = new ResizeObserver(resize); watch.observe($('.tView')); addEventListener('keydown', keys);
  function close() { clearInterval(ticking); quiet(); closed = true; watch.disconnect(); removeEventListener('keydown', keys); cancelAnimationFrame(frame); if (audio) audio.close(); for (const v of [far, ...(sharp || [])]) if (v && v.pic) v.pic.width = v.pic.height = 0; el.remove(); onExit(); }

  try { const p = localStorage.getItem('lancaster-training-pose'); if (POSES[p]) $('.tPose').value = pose = p; } catch {}
  soldiers().then(() => { if (!closed && guide.open) examples(); }, () => {});
  fresh(); show(); resize(); acts.guide(); build();
  try { const k = localStorage.getItem('lancaster-training-level'); if (LEVELS[k] && k !== 'basic') setLevel(k); } catch {}
  return { close, get state() { return { ready, mark, aim, zoom, lowered, down, answer, tally, gun: gun.name, drum, left, shots, tracers: trails.length, level, flashed: flashAt > 0, firing: firing(), lesson, run, hear: $('.tHear').textContent, moving: !!goal, reach: reach() }; }, set(az, range, pose) { mark = place(az, range, pose, LEVELS[level].real); quiet(); if (firing()) enemy(50); draw(); }, look(az, e, z = zoom) { goal = null; aim = { az, el: e }; zoomTo(z); }, middle };
}
