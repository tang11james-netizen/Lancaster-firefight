// Local "server": runs the authoritative simulation in the page. A WebSocket version can
// expose the same interface (send(cmd), onSnapshot) and run game.js in Node instead.
import { createGame, applyCommand, step, TICK } from '../sim/game.js';

export class LocalServer {
  constructor(ctx, opts) {
    this.ctx = ctx; this.state = createGame(ctx.map, ctx.terrain, opts);
    this.queue = []; this.acc = 0; this.speed = 1;
  }
  send(cmd) { this.queue.push(cmd); }          // client -> server
  update(realDt) {                               // advance in fixed ticks
    for (const c of this.queue.splice(0)) applyCommand(this.state, this.ctx, c);
    this.acc += Math.min(realDt, 0.25) * this.speed;
    while (this.acc >= TICK) { step(this.state, this.ctx, TICK); this.acc -= TICK; }
    return this.state;                           // server -> client snapshot
  }
}
