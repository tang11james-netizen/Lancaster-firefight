// Solo attackers buy units from the normal budget. Orders and artillery
// aim points use the active objective and friendly positions.
import { findPath, T } from './terrain.js';
import { inZone } from './zones.js';
import { inPrep, roleTeam } from './invasion.js';
import { applyCommand, musterOf, rng, nearestVehicleSpot, CATALOGUE } from './game.js';

export const AI = {
  lead: 20,            // seconds before the preparation time ends that the first wave is bought (it can't move until then)
  think: 2,            // seconds between decisions
  first: ['rifle', 'rifle', 'rifle_cg', 'rifle', 'rifle_mk', 'tank'],   // the opening wave
  next: ['rifle', 'rifle', 'rifle_cg', 'rifle'],                         // each later wave (plus a tank if none is left and it can pay)
  again: 0.45,         // buy the next wave when fewer than this share of the last one is still fighting
  gap: 150,            // and at least this many seconds after the last one
  edgeIn: 200,         // a north-edge entry starts this far in along its road
  approach: 250,       // within this of the objective the squads slow down from hurrying
};
const cost = id => CATALOGUE.find(c => c.id === id)?.cost ?? Infinity;
const alive = (s, q) => q.unitIds.map(id => s.units.find(u => u.id === id)).filter(u => u && u.alive);

// Roads that cross the north edge, one entry per road, each with a point AI.edgeIn metres in along it.
export function aiEntries(s, ctx) {
  if (s.ai?.entries) return s.ai.entries;
  const { terrain } = ctx, B = ctx.map.bounds, o = s.invasion.objectives[0], out = [];
  let run = [];
  const flush = () => { if (!run.length) return; const x = run[run.length >> 1], y = B.minY + 6; run = [];
    if (out.some(e => Math.abs(e.ex - x) < 300)) return;
    const path = o && findPath(terrain, x, y, o.drop?.x ?? o.x, o.drop?.y ?? o.y, [], { vehicle: true }); if (!path) return;
    let d = 0, p = [x, y]; for (const q of path) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; if (d >= AI.edgeIn) break; }
    out.push({ id: 'north-' + out.length, ex: Math.round(x), ey: Math.round(y), x: Math.round(p[0] * 10) / 10, y: Math.round(p[1] * 10) / 10 }); };
  for (let x = B.minX + 30; x < B.maxX - 30; x += 4) {
    const i = terrain.at(x, B.minY + 6), road = i >= 0 && terrain.carRoad[i] && !(terrain.deckId && terrain.deckId[i] >= 0);
    if (road) run.push(x); else flush();
  }
  flush();
  if (s.ai) s.ai.entries = out;
  return out;
}

export function setupAI(s,artillery=true) {
  s.ai = { artillery, team: roleTeam(s, 'attacker'), wave: 0, bought: 0, last: -1e9, next: 0, t: 0, squads: [] };
}

// A point inside the objective that troops can stand on.
function spotIn(s, ctx, o, vehicle) {
  if (vehicle && o.drop) return [o.drop.x, o.drop.y];
  const xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]), t = ctx.terrain;
  const other=s.squads.filter(q=>q.team===s.ai.team && q.ai?.zone===s.inv.cur);
  let best=null, score=-Infinity;
  for (let k = 0; k < 40; k++) {
    const x = Math.min(...xs) + rng(s) * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + rng(s) * (Math.max(...ys) - Math.min(...ys));
    const i = t.at(x, y); if (!inZone(o, x, y) || i < 0 || t.type[i] === T.WATER || t.type[i] === T.VOID) continue;
    const gap=other.reduce((r,q)=>Math.min(r,Math.hypot(x-q.ai.x,y-q.ai.y)),70);
    const value=gap+(t.type[i]===T.BUILDING ? 11:0);
    if (value>score) { best=[Math.round(x*10)/10,Math.round(y*10)/10]; score=value; }
  }
  return best || [o.drop.x,o.drop.y];
}

function buyWave(s, ctx, items) {
  const A = s.ai, m = musterOf(s, A.team); if (!m) return;
  const entries = aiEntries(s, ctx), points = [{ at: 'base' }, ...entries.map(e => ({ at: 'entry', x: e.x, y: e.y }))];
  const before = new Set(s.squads.map(q => q.id));
  let k = A.wave;
  for (const item of items) {
    if (cost(item) > m.money + 1e-9) continue;
    const vehicle = item === 'tank';
    // tanks come in by road from the north edge where there is one; infantry from every entry in turn
    for (let tries = 0; tries < points.length; tries++) {
      const p = vehicle && entries.length ? points[1 + (k % entries.length)] : points[k % points.length]; k++;
      const n = s.squads.length; applyCommand(s, ctx, { team: A.team, type: 'buy', item, ...p });
      if (s.squads.length > n) break;
    }
  }
  const fresh = s.squads.filter(q => !before.has(q.id) && q.team === A.team);
  for (const q of fresh) A.squads.push(q.id);
  A.wave++; A.last = s.time; A.bought = fresh.reduce((a, q) => a + alive(s, q).length, 0);
  if (fresh.length) s.log.push({ t: s.time, msg: `Enemy reinforcements are arriving (wave ${A.wave})` });
}

function support(s,ctx,o,nearest) {
  const a=s.ai;
  if (!a.artillery) return;
  const gun=s.units.find(u=>u.alive && u.team===a.team && u.wpn==='l118');
  if (!gun) return;
  const zone=s.inv.cur;
  const risk=nearest<110 || s.units.some(u=>u.alive && u.team===a.team && !u.kind && inZone(o,u.x,u.y));
  const send=type=>applyCommand(s,ctx,{team:a.team,type,groups:[String(gun.squad)],
    x:o.drop.x,y:o.drop.y,ammo:'he',rounds:Math.min(gun.shells,4),r:34});
  if (gun.mission && (risk || a.fireZone!==zone)) send('ceaseFire');
  if (!risk && a.fireZone!==zone && !gun.mission && gun.deploy==='ready' && gun.shells &&
      (nearest<650 || s.time-s.invasion.prep>120)) {
    send('fireMission');
    if (gun.mission) a.fireZone=zone;
  }
}

export function aiStep(s, ctx, dt) {
  const A = s.ai; if (!A || s.winner || !s.invasion) return;
  if ((A.t -= dt) > 0) return; A.t = AI.think;
  const prep = s.invasion.prep || 0, m = musterOf(s, A.team);
  if (!A.wave) {
    if (s.time>=prep-AI.lead) {
      buyWave(s,ctx,AI.first);
      if (A.artillery) applyCommand(s,ctx,{team:A.team,type:'buy',at:'base',item:'l118'});
    }
    return;
  }
  if (inPrep(s)) return;
  const squads = A.squads.map(id => s.squads.find(q => q.id === id)).filter(q => q && alive(s, q).length);
  A.squads = squads.map(q => q.id);
  const men = squads.reduce((a, q) => a + alive(s, q).length, 0);
  if (m && men < A.bought * AI.again && s.time - A.last >= AI.gap) {
    const tank = squads.some(q => q.kind === 'tank');
    buyWave(s, ctx, [...(!tank && m.money >= cost('tank') + 3 * cost('rifle') ? ['tank'] : []), ...AI.next]);
  }
  const zone = s.inv.cur, o = s.invasion.objectives[zone]; if (!o) return;
  // Slow the vehicle when it gets ahead of the infantry. It can catch
  // up again after a long road detour, and never has to wait indefinitely.
  const goal=o.drop||o;
  const distance=u=>Math.hypot(goal.x-u.x,goal.y-u.y);
  const units=s.units.filter(u=>u.alive && u.team===A.team && !u.mounted);
  const nearest=units.reduce((d,u)=>u.kind ? d : Math.min(d,distance(u)),Infinity);
  support(s,ctx,o,nearest);
  for (const v of units) if (v.kind==='tank') {
    const lead=nearest-distance(v);
    v.convoyLimit=!Number.isFinite(nearest) || lead < -55 ? null : lead>45 ? 0.7 : 1.8;
  }
  for (const q of A.squads.map(id => s.squads.find(g => g.id === id))) {
    const mem = alive(s, q), vehicle = q.kind === 'tank';
    if (!mem.length || mem.some(u => u.ride || u.shelter || u.reaction || u.hide || u.rescue)) continue;
    const c = [mem.reduce((a, u) => a + u.x, 0) / mem.length, mem.reduce((a, u) => a + u.y, 0) / mem.length];
    const moving = mem.some(u => (u.path && u.path.length) || (u.order && u.order.kind === 'move'));
    const goal = q.ai;
    const near = Math.hypot(c[0] - o.x, c[1] - o.y) < AI.approach;
    // a new objective, no goal yet, or stopped short of the one it had: (re)order it into the objective
    const deploying=!vehicle && near && !goal?.spread;
    if (!goal || goal.zone !== zone || deploying || (!moving && !mem.some(u=>inZone(o,u.x,u.y)) && s.time - goal.t > 6)) {
      const [x,y]=deploying && goal?.zone===zone ? [goal.x,goal.y] : spotIn(s,ctx,o,vehicle);
      const spot = vehicle ? nearestVehicleSpot(ctx.terrain, x, y, 80) || [x, y] : [x, y];
      q.ai = { zone, spread:near, x: spot[0], y: spot[1], t: s.time, tries: (goal && goal.zone === zone ? goal.tries || 0 : 0) + 1 };
      applyCommand(s, ctx, { team: A.team, type: 'squadMove', groups: [String(q.id)], x: spot[0], y: spot[1],
        formation:near?['line','arrow','double'][q.id%3]:['double','arrow'][q.id%2],
        spacing:near?7:5, mode:near?'normal':'hurry' });
      continue;
    }
    if (near && q.mode === 'hurry') applyCommand(s, ctx, { team: A.team, type: 'pace', groups: [String(q.id)], mode: 'normal' });
  }
}
