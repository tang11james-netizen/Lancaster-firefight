// Two-player games: the host's page runs the simulation (LocalServer) and sends the other player the game state
// about ten times a second. To keep that small it sends only what changed since the last time (per soldier, per key),
// with numbers rounded to centimetres. Shots and explosions (effects) live only a fraction of a second, so the host
// collects every new one after each tick and sends each exactly once; the other player's page ages them itself.

// Money is in millions. Keep the full balance so a guest sees every shell charge.
const round = (k, v) => k !== 'money' && typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v;
const enc = v => JSON.stringify(v, round);
const LISTS = ['units', 'squads'];   // arrays of objects with an id: sent per object, per key

// Messages default to private. Explicitly shared entries are match events.
export const teamLog=(state,team)=>state.log.filter(l=>l.team===team || l.team==='all');

export class Encoder {
  constructor() { this.last = null; this.fx = []; this.fxSeen = new Set(); }
  // Called by the host after every simulation tick: remember effects that appeared (some are gone before the next send).
  collect(state) {
    for (const e of state.effects) if (e.id && !this.fxSeen.has(e.id)) { this.fxSeen.add(e.id); this.fx.push(JSON.parse(enc(e))); }
    if (this.fxSeen.size > 4000) this.fxSeen = new Set([...this.fxSeen].slice(-2000));
  }
  // The whole state, for a player who has just joined (or come back).
  full(state) {
    this.last = { top: {}, lists: {} };
    for (const [k, v] of Object.entries(state)) {
      if (LISTS.includes(k)) this.last.lists[k] = new Map(v.map(o => [o.id, Object.fromEntries(Object.entries(o).map(([kk, vv]) => [kk, enc(vv)]))]));
      else if (k !== 'effects') this.last.top[k] = enc(v);
    }
    this.fx = []; for (const e of state.effects) if (e.id) this.fxSeen.add(e.id);
    return JSON.parse(enc({ ...state, effects: state.effects.filter(e => e.id) }));
  }
  // Only what changed since the last full() or delta().
  delta(state) {
    const d = {};
    for (const [k, v] of Object.entries(state)) {
      if (k === 'effects') continue;
      if (LISTS.includes(k)) {
        const prev = this.last.lists[k] || (this.last.lists[k] = new Map()), out = {}, seen = new Set();
        for (const o of v) {
          seen.add(o.id); const p = prev.get(o.id);
          if (!p) { prev.set(o.id, Object.fromEntries(Object.entries(o).map(([kk, vv]) => [kk, enc(vv)]))); out[o.id] = { n: JSON.parse(enc(o)) }; continue; }
          let ch = null, del = null;
          for (const [kk, vv] of Object.entries(o)) { const s = enc(vv); if (p[kk] !== s) { p[kk] = s; (ch || (ch = {}))[kk] = s === undefined ? null : JSON.parse(s); } }
          for (const kk of Object.keys(p)) if (!(kk in o)) { delete p[kk]; (del || (del = [])).push(kk); }
          if (ch || del) out[o.id] = del ? { c: ch || {}, x: del } : { c: ch };
        }
        const gone = [...prev.keys()].filter(id => !seen.has(id)); for (const id of gone) prev.delete(id);
        if (Object.keys(out).length || gone.length) d[k] = gone.length ? { ...out, _gone: gone } : out;
      } else { const s = enc(v); if (this.last.top[k] !== s) { this.last.top[k] = s; d[k] = s === undefined ? null : JSON.parse(s); } }
    }
    for (const k of Object.keys(this.last.top)) if (!(k in state)) { delete this.last.top[k]; (d._del || (d._del = [])).push(k); }
    const fx = this.fx; this.fx = [];
    return { d, fx };
  }
}

// The other player's side: keeps a copy of the state, applies deltas, moves soldiers smoothly between updates and ages
// shot / explosion effects locally.
export function applyDelta(state, { d, fx }) {
  for (const [k, v] of Object.entries(d)) {
    if (k === '_del') { for (const kk of v) delete state[kk]; continue; }
    if (!LISTS.includes(k)) { state[k] = v; continue; }
    const arr = state[k] || (state[k] = []), byId = new Map(arr.map(o => [o.id, o]));
    for (const [id, ch] of Object.entries(v)) {
      if (id === '_gone') continue;
      if (ch.n) { const o = ch.n; if (k === 'units') { o._tx = o.x; o._ty = o.y; } const at = arr.findIndex(q => q.id === o.id); if (at >= 0) arr[at] = o; else arr.push(o); byId.set(o.id, o); continue; }
      const o = byId.get(+id); if (!o) continue;
      for (const [kk, vv] of Object.entries(ch.c || {})) {
        if (k === 'units' && (kk === 'x' || kk === 'y')) o[kk === 'x' ? '_tx' : '_ty'] = vv;   // glide there (see smooth)
        else o[kk] = vv;
      }
      for (const kk of ch.x || []) delete o[kk];
    }
    if (v._gone) state[k] = arr.filter(o => !v._gone.includes(o.id));
  }
  if (fx && fx.length) state.effects.push(...fx);
}

export function prepareFull(state) {
  for (const u of state.units) { u._tx = u.x; u._ty = u.y; }
  state.effects = state.effects || [];
  return state;
}

// Every frame on the other player's page: glide soldiers / vehicles towards where the host last put them, age effects.
export function smooth(state, dt, speed) {
  const k = Math.min(1, dt / 0.11);
  for (const u of state.units) {
    if (u._tx == null) continue;
    const dx = u._tx - u.x, dy = u._ty - u.y;
    if (Math.abs(dx) > 40 || Math.abs(dy) > 40) { u.x = u._tx; u.y = u._ty; }
    else { u.x += dx * k; u.y += dy * k; }
  }
  if (!state.paused) { const a = dt * (speed || 1); for (const e of state.effects) e.ttl -= a; state.effects = state.effects.filter(e => e.ttl > 0); }
}
