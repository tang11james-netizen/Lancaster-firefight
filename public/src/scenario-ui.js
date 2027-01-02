// The scenario's own strip under the top banner: what to do, the preparation clock with a Start button, and the result.
import { inPrep, prepLeft } from './sim/invasion.js';

const KEY = 'lancaster-scenario-again';
// Play again reloads the page (a clean start) and goes straight back into the scenario. Asked once, then forgotten.
export function replayAsked() {
  try { const id = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return id; } catch { return null; }
}
export function setupScenarioBar(scenario, id, send) {
  const el = document.createElement('section'); el.id = 'scenarioBar'; el.setAttribute('aria-live', 'polite');
  const title = document.createElement('b'), text = document.createElement('span'), start = document.createElement('button'), again = document.createElement('button'), menu = document.createElement('button');
  start.textContent = 'Start now'; again.textContent = 'Play again'; menu.textContent = 'Menu'; start.className = again.className = 'go';
  start.onclick = () => send({ type: 'beginScenario' });
  again.onclick = () => { try { sessionStorage.setItem(KEY, id); } catch {} location.reload(); };
  menu.onclick = () => location.reload();
  el.append(title, text, start, again, menu); document.body.append(el);
  const put = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  return st => {
    const prep = inPrep(st), left = Math.ceil(prepLeft(st)), won = st.winner === 'blue';
    start.hidden = !prep; again.hidden = menu.hidden = !st.winner; el.classList.toggle('over', !!st.winner); el.classList.toggle('lost', !!st.winner && !won);
    put(title, st.winner ? (won ? 'Victory' : 'Defeat') : prep ? `${scenario.name} · Prep ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : scenario.name);
    put(text, st.winner ? st.winReason[0].toUpperCase() + st.winReason.slice(1) + '.' : prep ? scenario.brief : st.scenario.phase === 'fight' ? 'The convoy has stopped. Finish it off.' : 'The convoy is coming down the road from the north.');
  };
}
