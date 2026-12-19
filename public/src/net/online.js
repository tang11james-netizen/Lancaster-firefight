// One simulation per room. Teammates share orders and funds. Each side
// has a separate fog-of-war view and a common snapshot history.
import { droneFeed, preparationMap } from '../sim/drone.js';
import { LocalServer } from './local.js';
import { step, applyCommand, TICK, visibleEnemies } from '../sim/game.js';
import { Encoder, teamLog, applyDelta, prepareFull, smooth } from './sync.js';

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
      ws.onopen = () => ws.send(JSON.stringify(this.hello));
      ws.onmessage = ev => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (first && ['room','joined','error'].includes(m.t)) {
          first=false;
          if (m.t==='error') {
            this.closed=true;
            clearInterval(this.ping);
            reject(new Error(m.msg));
            return;
          }
          this.code=m.code;
          if (m.token) this.token=m.token;
          if (m.t==='joined') this.hello.team=m.team;
          resolve(m);
          // A reconnecting guest must reclaim its seat before pending orders.
          if (this.ready && m.t==='joined') this.send({t:'ready'});
          for (const q of this.queue.splice(0)) ws.send(q);
        }
        if (m.t==='roster') this.roster=m;
        this.emit(m.t,m);
      };
      ws.onerror = () => {};
      ws.onclose = () => {
        if (first) { clearInterval(this.ping); first = false; reject(new Error('Could not reach the game server. Check the internet connection.')); return; }
        if (this.closed) return;
        this.emit('down', {});
        const retry = () => setTimeout(() => { if (!this.closed) this.open(this.code && this.hello.t !== 'join' ? { t: 'rejoin', code: this.code, token:this.token } : this.hello).then(m => this.emit('up', m), e => { this.emit('down', { msg: e.message }); if (!this.closed) retry(); }); }, 3000);
        retry();
      };
      clearInterval(this.ping); this.ping = setInterval(() => this.send({ t: 'ping' }), 20000);
    });
  }
  send(obj) {
    if (obj.t==='ready') this.ready=true;
    const s = JSON.stringify(obj); if (this.ws && this.ws.readyState === 1) this.ws.send(s); else if (this.queue.length < 50 && !['d','full','ping'].includes(obj.t)) this.queue.push(s); }
  close() { this.closed = true; clearInterval(this.ping); try { this.ws.close(); } catch {} }
}

// Apply fog of war before sending both full snapshots and subsequent deltas.
// The simulation stays on the host. Never send a hidden soldier's orders or
// the opposing side's messages, including when the guest reconnects.
export function guestView(s,terrain,team) {
  const visible=visibleEnemies(s,terrain,team);
  return {...preparationMap(s,team),
    extractions:s.extractions?.filter(p=>p.team===team),
    assaults:s.assaults?.filter(p=>p.team===team),log:teamLog(s,team),drone:droneFeed(s,terrain,team),
    units:s.units.filter(u=>u.team===team || visible.has(u.id) && !u.casualty),
    squads:s.squads.filter(q=>q.team===team),
    missions:s.missions?.filter(m=>m.team===team),
    attackPlans:team==='red' ? s.attackPlans : undefined,
    plans:team==='red' && s.plans ? s.plans.map(()=>({jobs:[],posts:[],areas:[]})) : s.plans
  };
}

export const complete = r => r.blue + r.red + 1 === r.slots.blue + r.slots.red;

export class HostServer extends LocalServer {
  constructor(ctx, opts, link) {
    super(ctx, opts);
    this.link = link;
    this.sendT = 0;
    this.encoders = new Map();
    const roster = r => {
      for (const side of ['blue','red']) {
        if (!r[side]) this.encoders.delete(side);
        else if (r[side] !== this.counts?.[side]) this.encoders.set(side,new Encoder());
      }
      if (!complete(r) && !this.state.paused) this.send({ team:r.hostTeam, type:'pause', paused:true });
      this.counts = r;
    };
    roster(link.roster);
    link.on('roster',roster);
    link.on('cmd', m => {
      if (this.encoders.has(m.team) && m.c && typeof m.c === 'object') this.send({ ...m.c, team:m.team });
    });
    link.on('spd', m => { if ([1, 2, 4].includes(m.v)) this.speed = m.v; });
    link.on('up', () => { for (const side of this.encoders.keys()) this.encoders.set(side,new Encoder()); });
  }
  update(realDt) {
    for (const c of this.queue.splice(0)) applyCommand(this.state, this.ctx, c);
    this.acc += Math.min(realDt, 0.25) * this.speed;
    while (this.acc >= TICK) {
      step(this.state, this.ctx, TICK);
      for (const enc of this.encoders.values()) enc.collect(this.state);
      this.acc -= TICK;
    }
    if ((this.sendT -= realDt) <= 0) {
      this.sendT = 0.1;
      for (const [team,enc] of this.encoders) {
        const view = guestView(this.state,this.ctx.terrain,team);
        const frame = enc.last ? { t:'d', ...enc.delta(view) } : { t:'full', s:enc.full(view) };
        this.link.send({ ...frame, team, spd:this.speed });
      }
    }
    return this.state;
  }
}

// Every guest receives its side's updates and sends orders back.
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
