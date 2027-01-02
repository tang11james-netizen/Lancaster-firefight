// How shooting looks (Yusuf, Jan 2, from a Firefight screenshot): each round is a short bright streak that flies from
// the muzzle to where it lands, with its shadow on the ground beside it, a flash at the muzzle and a puff of dirt where
// it hits. Drawing only: the simulation has already decided what the shot did. Numbers are my picks.
const LOOK = {
  shot: { speed: 240, len: 8, width: 0.45, px: 2.4, flash: 1.5, puff: 1.3, gap: 0.075 },
  cannon: { speed: 380, len: 16, width: 0.8, px: 3.6, flash: 5, puff: 0, gap: 0 },   // (its burst is drawn on its own)
  launch: { speed: 0, len: 3, width: 0.6, px: 3, flash: 1.6, puff: 0, gap: 0 },      // a grenade or rocket: takes as long as it really flies
};
const EDGE = { blue: '#ef7f22', red: '#e8402a' }, MAX = 500;

export function createTracers(ctx) {
  let list = [], last = 0; const seen = new Map();
  // from: where the streak first shows (a hidden shooter's round is only seen near the end of its flight); hidden: no muzzle flash
  function add(e, from, hidden) {
    const L = LOOK[e.kind], n = Math.max(1, Math.min(4, e.n || 1));
    for (let i = 0; i < n && list.length < MAX; i++) {
      const s = (k, a) => { const v = Math.sin(e.id * 12.9 + i * 78.2 + k * 37.7) * 43758.5; return (v - Math.floor(v) - 0.5) * a; }, spread = i ? 2.4 : 0;
      const bx = e.bx + s(1, spread), by = e.by + s(2, spread), d = Math.hypot(bx - from[0], by - from[1]);
      if (d < 0.5) continue;
      list.push({ L, ax: from[0], ay: from[1], ux: (bx - from[0]) / d, uy: (by - from[1]) / d, d, hidden, hit: e.hit, edge: EDGE[e.team] || EDGE.blue, v: L.speed || d / Math.max(0.15, e.ttl), t: -i * L.gap, spin: s(3, 1) });
    }
  }
  function update(effects, paused, startOf) {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (const e of effects) if (LOOK[e.kind] && !seen.has(e.id)) { seen.set(e.id, now); const [from, hidden] = startOf(e); add(e, from, hidden); }
    if (seen.size > 2000) for (const [id, t] of seen) if (now - t > 5000) seen.delete(id);
    if (!paused) { for (const q of list) q.t += dt; list = list.filter(q => q.t < q.d / q.v + 0.35); }
  }
  function draw(zoom, night) {
    if (!list.length) return;
    const k = 1 / zoom; ctx.save(); ctx.lineCap = 'butt';
    const line = (q, a, b, ox, oy) => { ctx.beginPath(); ctx.moveTo(q.ax + q.ux * a + ox, q.ay + q.uy * a + oy); ctx.lineTo(q.ax + q.ux * b + ox, q.ay + q.uy * b + oy); ctx.stroke(); };
    for (const q of list) {
      if (q.t < 0) continue;
      const { L } = q, head = q.v * q.t, b = Math.min(q.d, head), a = Math.max(0, Math.min(q.d, head - Math.max(L.len, 14 * k))), w = Math.max(L.width, L.px * k);
      if (b > a + 0.05) {
        const h = Math.max(1.6, 5 * k) * (1 - 0.7 * b / q.d);   // nearer the ground as it arrives
        ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = w; line(q, a, b, h * 0.8, h);
        if (night) { ctx.strokeStyle = 'rgba(255,150,60,.2)'; ctx.lineWidth = w * 4; line(q, a, b, 0, 0); }
        ctx.strokeStyle = q.edge; ctx.lineWidth = w * 1.5; line(q, a, b, 0, 0);
        ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = w * 0.8; line(q, a, b, 0, 0);
      }
      if (q.t < 0.07 && !q.hidden) {   // muzzle flash: a flame out of the barrel
        const f = Math.max(L.flash, 7 * k) * (1 - q.t * 6), x = q.ax + q.ux * f * 0.5, y = q.ay + q.uy * f * 0.5;
        ctx.fillStyle = night ? 'rgba(255,190,90,.28)' : 'rgba(255,200,90,.2)'; ctx.beginPath(); ctx.arc(x, y, f * 1.7, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffcf5e'; ctx.beginPath(); ctx.moveTo(q.ax, q.ay); ctx.lineTo(x - q.uy * f * 0.45, y + q.ux * f * 0.45); ctx.lineTo(q.ax + q.ux * f * 1.9, q.ay + q.uy * f * 1.9); ctx.lineTo(x + q.uy * f * 0.45, y - q.ux * f * 0.45); ctx.fill();
        ctx.fillStyle = '#fffbe6'; ctx.beginPath(); ctx.arc(x, y, f * 0.35, 0, 7); ctx.fill();
      }
      const s = (q.t - q.d / q.v) / 0.3;
      if (s > 0 && s < 1 && L.puff) {   // where it lands: a spark, then a puff of dirt thrown on along its path
        const r = Math.max(L.puff, 4 * k), x = q.ax + q.ux * q.d, y = q.ay + q.uy * q.d;
        ctx.fillStyle = `rgba(${night ? '150,140,118' : '128,110,82'},${0.6 * (1 - s)})`;
        for (let j = -1; j < 2; j++) { const o = r * s * 1.5, c = j * 0.7 + q.spin, px = q.ux * Math.cos(c) - q.uy * Math.sin(c), py = q.uy * Math.cos(c) + q.ux * Math.sin(c); ctx.beginPath(); ctx.arc(x + px * o, y + py * o, r * (0.35 + 0.45 * s), 0, 7); ctx.fill(); }
        if (s < 0.35) { ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(x, y, r * (q.hit ? 0.6 : 0.35), 0, 7); ctx.fill(); }
      }
    }
    ctx.restore();
  }
  return { update, draw };
}
