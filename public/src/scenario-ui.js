// The scenario's own strip under the top banner: what to do, the preparation clock with a Start button, and the result.
import { inPrep, prepLeft } from './sim/invasion.js';
import { ambushScore } from './sim/scenarios.js';

const KEY = 'lancaster-scenario-again';
// Play again reloads the page (a clean start) and goes straight back into the scenario. Asked once, then forgotten.
export function replayAsked() {
  try { const id = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return id; } catch { return null; }
}
// Shown before the drill starts (Yusuf, Jan 2, after a diagram they sent, drawn again here): one element supports with fire
// on both sides of the enemy while the other moves round and comes in from the side.
const PLAN = `<svg viewBox="0 0 420 292" role="img" aria-label="The supporting element fires at the enemy while the moving element goes round and attacks from the side">
<rect width="420" height="292" rx="8" fill="#1b3327"/><g fill="none" stroke="#a87b46" stroke-opacity=".55" stroke-width="1.3"><path d="M0 32C60 46 150 84 168 130S188 232 196 240S212 196 236 150S300 74 420 70"/><path d="M0 104C70 92 150 120 172 190S176 262 166 292"/><path d="M66 0C120 14 160 26 186 44S250 52 300 34S360 12 386 0"/><path d="M420 36C330 44 290 70 262 108S214 220 210 292"/><path d="M34 176C26 140 50 128 84 134S160 196 154 244S90 244 62 212"/><path d="M46 172C42 152 60 144 84 150S150 214 142 238S96 226 74 206"/></g>
<path d="M296 226C316 200 308 160 284 130L271 144L264 95L314 99L301 112C336 152 372 220 326 272Z" fill="#f4f0e4" stroke="#0b1410" stroke-width="2.5" stroke-linejoin="round"/>
<g stroke="#ffd98a" stroke-width="3" fill="none"><path d="M72 162H90L126 198V216"/><path d="M90 162L151 70"/><path d="M126 198L222 142"/></g><g fill="#ffd98a"><path d="M162 54L159 76L145 67Z"/><path d="M238 133L225 150L217 136Z"/></g>
<path d="M229 20L273 64L229 108L185 64Z" fill="#fff" stroke="#d8281e" stroke-width="9"/>
<g fill="#fff" stroke="#2f7fd0" stroke-width="7"><rect x="19" y="174" width="96" height="50"/><rect x="247" y="229" width="78" height="50"/></g>
<g fill="#10181a" font-family="system-ui,sans-serif" font-weight="800" text-anchor="middle"><text x="229" y="69" font-size="14">ENEMY</text><g font-size="11"><text x="67" y="196">SUPPORTING</text><text x="67" y="210">ELEMENT</text><text x="286" y="251">MOVING</text><text x="286" y="265">ELEMENT</text></g></g></svg>`;
// The strip for a lesson: which step this is, what to do now, how far the enemy's heads are down, and a button for each team.
function lessonBar(scenario, id, send, pick, picked) {
  const el = document.createElement('section'); el.id = 'scenarioBar'; el.className = 'coach'; el.setAttribute('aria-live', 'polite');
  const make = (tag, text, cls) => { const b = document.createElement(tag); if (text) b.textContent = text; if (cls) b.className = cls; return b; };
  const title = make('b'), text = make('span'), tip = make('em'), start = make('button', 'Start', 'go'), again = make('button', 'Play again', 'go'), menu = make('button', 'Menu');
  const meter = make('div', 'Enemy pinned ', 'meter'), track = make('i'), fill = make('u'); track.append(fill); meter.append(track);
  const teams = make('div', '', 'teams'), picks = scenario.teams.map(([key, label]) => { const b = make('button', label); b.onclick = () => pick(key); teams.append(b); return [b, key]; });
  // what the chosen team is told to do
  const mine = () => scenario.teams.find(([key]) => picked(key))?.[0], jobs = [['pin', 'Pin'], ['assault', 'Assault'], ['smoke', 'Smoke'], ['shift', 'Shift fire']].map(([role, label]) => { const b = make('button', label, role); b.onclick = () => { const key = mine(); if (key) send({ type: 'role', groups: [key], role }); }; return [b, role]; });
  const roles = make('div', '', 'roles'); roles.append(...jobs.map(j => j[0]));
  start.onclick = () => send({ type: 'beginScenario' }); menu.onclick = () => location.reload();
  again.onclick = () => { try { sessionStorage.setItem(KEY, id); } catch {} location.reload(); };
  const plan = make('div', '', 'plan-pic'); plan.innerHTML = PLAN;
  el.append(title, plan, teams, roles, meter, start, again, menu, text, tip); document.body.append(el);
  const put = (node, value) => { if (node.textContent !== value) node.textContent = value; }, last = scenario.steps.length - 1, how = matchMedia('(pointer: coarse)').matches ? ['Tap', 'drag its marker to'] : ['Click', 'drag its marker to'];
  return st => {
    const S = st.scenario, won = st.winner === 'blue', [head, words] = scenario.steps[S.step];
    el.classList.toggle('over', !!st.winner); el.classList.toggle('lost', !!st.winner && !won);
    start.hidden = S.step > 0 || !inPrep(st); plan.hidden = start.hidden; el.classList.toggle('intro', !start.hidden); again.hidden = menu.hidden = !st.winner; teams.hidden = !!st.winner || S.step === 0;
    meter.hidden = !!st.winner || S.step < 1 || S.step > 6; fill.style.width = Math.round(S.heads * 100) + '%'; meter.classList.toggle('ok', S.heads >= scenario.rules.pinned);
    for (const [b, key] of picks) { const on = picked(key); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    roles.hidden = teams.hidden || S.step > 6; const key = mine(), want = S.step === 1 ? 'pin' : S.step === 3 && !S.ready && key?.slice(1) === S.assault ? 'assault' : key?.slice(1) !== S.base ? '' : S.step === 4 && S.smoked == null ? 'smoke' : (S.step === 5 || S.step === 6) && !S.shift ? 'shift' : '';
    for (const [b, role] of jobs) { const job = key && S.roles[key.slice(1)], on = role === 'smoke' ? false : role === 'shift' ? job === 'pin' && !!S.shift : !!key && job === role && !(role === 'pin' && S.shift); b.disabled = !key || ((role === 'shift' || role === 'smoke') && (job !== 'pin' || S.step < (role === 'smoke' ? 3 : 2))); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.classList.toggle('next', !!key && want === role); }
    put(title, st.winner ? (won ? 'Lesson complete' : 'Try again') : S.step ? `${S.step} of ${last} · ${head}` : `${scenario.name} · ${head}`);
    put(text, st.winner ? st.winReason[0].toUpperCase() + st.winReason.slice(1) + '.' : words(...(S.names || ['', '']), ...how, S));
    put(tip, st.winner ? '' : S.tip); tip.hidden = !tip.textContent;
  };
}
// The strip for Ambush. First the mission, with the game paused; then the preparation clock; then, once a kill zone is tapped,
// who opens the attack and Initiate attack; then how the objective stands. zone(): the kill zone tapped, and whether there is any.
export function setupScenarioBar(scenario, id, send, pick, picked, zone) {
  if (scenario.steps) return lessonBar(scenario, id, send, pick, picked);
  const make = (tag, text, cls) => { const b = document.createElement(tag); if (text) b.textContent = text; if (cls) b.className = cls; return b; };
  const el = make('section'); el.id = 'scenarioBar'; el.setAttribute('aria-live', 'polite');
  const title = make('b'), text = make('span'), start = make('button', 'Start now', 'go'), again = make('button', 'Play again', 'go'), menu = make('button', 'Menu'), score = make('div', '', 'score');
  let told = false;
  const brief = make('dl', '', 'mission'), ready = make('button', 'Set up the ambush', 'go'); for (const [head, words] of scenario.mission) brief.append(make('dt', head), make('dd', words));
  ready.onclick = () => { told = true; send({ type: 'pause', paused: false }); draw(last); };
  start.onclick = () => send({ type: 'beginScenario' });
  again.onclick = () => { try { sessionStorage.setItem(KEY, id); } catch {} location.reload(); };
  menu.onclick = () => location.reload();
  const fire = make('button', 'Initiate attack'), first = make('div'), picks = []; fire.id = 'fireNow'; fire.onclick = () => send({ type: 'openFire' });
  first.id = 'fireFirst'; first.append(make('i', 'Attack first with'));
  for (const [squad, label] of scenario.squads) { const b = make('button', label); b.onclick = () => send({ type: 'fireFirst', squad }); picks.push([b, squad]); first.append(b); }
  el.append(title, brief, ready, text, score, first, start, fire, again, menu); document.body.append(el); send({ type: 'pause', paused: true });
  const put = (node, value) => { if (node.textContent !== value) node.textContent = value; }, tap = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
  let last = null;
  const draw = st => { last = st; if (!st) return;
    const S = st.scenario, prep = inPrep(st), left = Math.ceil(prepLeft(st)), won = st.winner === 'blue', intro = prep && !told, hold = !st.winner && !S.fire && S.phase !== 'turn', Z = zone(), choose = hold && !intro && (Z.zone != null || (!prep && !Z.any)), T = ambushScore(st);
    el.classList.toggle('intro', intro); brief.hidden = ready.hidden = !intro; text.hidden = intro; start.hidden = !prep || intro; again.hidden = menu.hidden = !st.winner;
    el.classList.toggle('over', !!st.winner); el.classList.toggle('lost', !!st.winner && !won); el.classList.toggle('plan', hold && !intro);
    first.hidden = !choose; fire.hidden = !choose || prep; score.hidden = prep || !!st.winner;
    for (const [b, squad] of picks) { b.classList.toggle('on', S.first === squad); b.setAttribute('aria-pressed', S.first === squad); }
    put(title, st.winner ? (won ? 'Mission complete' : 'Mission failed') : intro ? `${scenario.name} · Your mission` : prep ? `${scenario.name} · Prep ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : scenario.name);
    put(score, `Enemy killed ${T.killed} of ${T.need} needed · Own losses ${T.lost}, ${T.fail} fails`);
    put(text, st.winner ? st.winReason[0].toUpperCase() + st.winReason.slice(1) + '.' : prep ? (!Z.any ? scenario.brief : choose ? 'Choose who attacks first. Everyone else joins in after them.' : `${tap} the kill zone to choose who attacks first. Press Start now when you are ready.`)
      : S.phase === 'turn' ? 'They have seen your men. The convoy is turning round.' : hold ? (choose ? 'Choose who attacks first, then press Initiate attack when the convoy is where you want it.' : `The convoy is coming. ${tap} the kill zone to attack.`)
      : S.stopped ? 'The truck is stopped. Finish off its soldiers before they get away.' : S.phase === 'rush' ? 'They are speeding up to get away. Stop the truck.' : 'Attacking.');
  };
  return draw;
}
