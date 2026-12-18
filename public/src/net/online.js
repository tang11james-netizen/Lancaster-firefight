// Two players over the internet. The web server (server.mjs) only pairs the two pages by a 4-letter code and passes
// messages between them. The host's page runs the game (HostServer = LocalServer + sending the state); the other
// player's page (RemoteServer) shows the state it receives and sends its orders to the host.
import { LocalServer } from './local.js';
import { step, applyCommand, TICK, visibleEnemies } from '../sim/game.js';
import { Encoder, teamLog, applyDelta, prepareFull, smooth } from './sync.js';

export const OTHER = { blue: 'red', red: 'blue' };
export const ROLE = { blue: 'defender', red: 'attacker' };

// A connection to the server's room. on(type, fn) for messages; send(obj). Reconnects by itself if the line drops
// (the other player's page does it with join, the host's with rejoin).
export class Link {
  constructor() { this.handlers = {}; this.queue = []; this.ws = null; this.closed = false; this.hello = null; }
  on(t, fn) { (this.handlers[t] || (this.handlers[t] = [])).push(fn); return this; }
  emit(t, m) { for (const fn of this.handlers[t] || []) fn(m); }
  open(hello) {
    this.hello = hello;
    return new Promise((resolve, reject) => {
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play';
      let ws; try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
      this.ws = ws; let first = true;
      ws.onopen = () => { ws.send(JSON.stringify(this.hello)); for (const q of this.queue.splice(0)) ws.send(q); };
      ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (first && (m.t === 'room' || m.t === 'joined' || m.t === 'error')) { first = false; if (m.t === 'error') { this.closed = true; reject(new Error(m.msg)); } else { if (m.code) this.code = m.code; resolve(m); } }
        this.emit(m.t, m); };
      ws.onerror = () => {};
      ws.onclose = () => {
        if (first) { first = false; reject(new Error('Could not reach the game server. Check the internet connection.')); return; }
        if (this.closed) return;
        this.emit('down', {});
        const retry = () => setTimeout(() => { if (!this.closed) this.open(this.code && this.hello.t !== 'join' ? { t: 'rejoin', code: this.code } : this.hello).then(m => this.emit('up', m), e => { this.emit('down', { msg: e.message }); if (!this.closed) retry(); }); }, 3000);
        retry();
      };
      clearInterval(this.ping); this.ping = setInterval(() => this.send({ t: 'ping' }), 20000);
    });
  }
  send(obj) { const s = JSON.stringify(obj); if (this.ws && this.ws.readyState === 1) this.ws.send(s); else if (this.queue.length < 50 && obj.t !== 'd' && obj.t !== 'ping') this.queue.push(s); }
  close() { this.closed = true; clearInterval(this.ping); try { this.ws.close(); } catch {} }
}

// Apply fog of war before sending both full snapshots and subsequent deltas.
// The simulation stays on the host. Never send a hidden soldier's orders or
// the opposing side's messages, including when the guest reconnects.
export function guestView(s,terrain,team) {
  const visible=visibleEnemies(s,terrain,team);
  return {...s,log:teamLog(s,team),
    units:s.units.filter(u=>u.team===team || visible.has(u.id)),
    squads:s.squads.filter(q=>q.team===team),
    missions:s.missions?.filter(m=>m.team===team),
    attackPlans:team==='red' ? s.attackPlans : undefined,
    plans:team==='red' && s.plans ? s.plans.map(()=>({jobs:[],posts:[],areas:[]})) : s.plans
  };
}

// The host: runs the game, takes the other player's orders (always for the other side only) and sends the state.
export class HostServer extends LocalServer {
  constructor(ctx, opts, link, guestTeam) {
    super(ctx, opts);
    this.link = link; this.guestTeam = guestTeam; this.enc = new Encoder(); this.sendT = 0; this.guestHere = true; this.needFull = true;
    link.on('cmd', m => { if (m.c && typeof m.c === 'object') this.send({ ...m.c, team: this.guestTeam }); });
    link.on('spd', m => { if ([1, 2, 4].includes(m.v)) this.speed = m.v; });
    link.on('left', () => { this.guestHere = false; if (!this.state.paused) this.send({ team: this.guestTeam, type: 'pause', paused: true }); });
    link.on('up', () => { this.needFull = true; });
    link.on('peer', () => { this.guestHere = true; this.needFull = true; link.send({ t: 'hello', team: this.guestTeam, started: true, small: !!opts.small }); });
  }
  update(realDt) {
    for (const c of this.queue.splice(0)) applyCommand(this.state, this.ctx, c);
    this.acc += Math.min(realDt, 0.25) * this.speed;
    while (this.acc >= TICK) { step(this.state, this.ctx, TICK); this.enc.collect(this.state); this.acc -= TICK; }
    if (this.guestHere && (this.sendT -= realDt) <= 0) {
      this.sendT = 0.1;
      const view=guestView(this.state,this.ctx.terrain,this.guestTeam);
      if (this.needFull) { this.needFull = false; this.link.send({ t: 'full', s: this.enc.full(view), spd: this.speed }); }
      else { const { d, fx } = this.enc.delta(view); this.link.send({ t: 'd', d, fx, spd: this.speed }); }
    }
    return this.state;
  }
}

// The other player: shows what the host sends, sends orders back.
export class RemoteServer {
  constructor(link, full) {
    this.link = link; this.state = prepareFull(full.s); this._speed = full.spd || 1; this.queue = [];
    link.on('full', m => { this.state = prepareFull(m.s); this._speed = m.spd || 1; });
    link.on('d', m => { applyDelta(this.state, m); if (m.spd) this._speed = m.spd; });
  }
  send(cmd) { const { team, ...c } = cmd; this.link.send({ t: 'cmd', c }); }
  get speed() { return this._speed; }
  set speed(v) { this.link.send({ t: 'spd', v }); }
  update(realDt) { smooth(this.state, Math.min(realDt, 0.25), this._speed); return this.state; }
}
