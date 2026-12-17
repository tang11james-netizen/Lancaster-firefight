// Track marks: tanks and trucks that drive over grass, fields or gardens leave two ruts behind them (tank tracks,
// truck wheels), which stay for the rest of the game. Roads, paving and bridges take no marks.
// Kept by each player's own page from the vehicles it can see (never sent over the network), so your own vehicles
// always mark the ground and an enemy's only while you can see it.
import { T } from './terrain.js';
import { craterKind, TANK, TRUCK } from './game.js';

const MAX_SEGS = 12000;   // oldest marks go first past this
const STEP = 1.2;         // metres driven between two mark points

export function makeTracks(ctx) {
  const { terrain } = ctx, soft = new Uint8Array(terrain.w * terrain.h);   // 0 not looked at yet, 1 soft ground, 2 hard
  const softAt = (x, y) => {
    const i = terrain.at(x, y); if (i < 0) return false;
    if (!soft[i]) { const t = terrain.type[i];
      soft[i] = t === T.ROAD || t === T.RAIL || t === T.WATER || t === T.BUILDING || t === T.VOID || (terrain.carRoad && terrain.carRoad[i]) || craterKind(ctx, ...terrain.cellCentre(i % terrain.w, (i / terrain.w) | 0)) !== 'mud' ? 2 : 1; }
    return soft[i] === 1;
  };
  const last = new Map();   // vehicle id -> where its last mark point is
  const segs = [];          // { x0, y0, x1, y1, g: half the gap between the two ruts, w: rut width, k: kind }
  function update(units, canSee = () => true) {
    for (const u of units) {
      if ((u.kind !== 'tank' && u.kind !== 'truck') || u.heli) continue;
      if (!u.alive || u.layer || !canSee(u)) { last.delete(u.id); continue; }
      const p = last.get(u.id);
      if (!p) { last.set(u.id, { x: u.x, y: u.y }); continue; }
      const d = Math.hypot(u.x - p.x, u.y - p.y);
      if (d < STEP) continue;
      if (d < 20 && softAt(u.x, u.y) && softAt(p.x, p.y)) {   // a jump (re-sync, teleport): no mark across it
        const V = u.kind === 'tank' ? TANK : TRUCK;
        segs.push({ x0: p.x, y0: p.y, x1: u.x, y1: u.y, g: u.kind === 'tank' ? V.wid / 2 - 0.35 : V.wid / 2 - 0.3, w: u.kind === 'tank' ? 0.62 : 0.38, k: u.kind });
        if (segs.length > MAX_SEGS) segs.splice(0, segs.length - MAX_SEGS);
      }
      p.x = u.x; p.y = u.y;
    }
  }
  return { segs, update, softAt };
}
