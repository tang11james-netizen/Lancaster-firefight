const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// Desert arcade artwork. Preserve the procedural scene while assets load.
function picture(file) {
  const image = new Image();
  image.src = new URL('../../assets/training/' + file, import.meta.url);
  return image;
}
const basin = picture('basin.jpg'), rover = picture('rover.png');
export const artReady = Promise.allSettled([basin.decode(), rover.decode()]);

export const ZOOM = 2.7;

// Redraw from the original sprite so the magnified tank stays sharp.
export function drawGlass(g, x, y, radius, scene, type) {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, radius, 0, Math.PI * 2);
  g.clip();
  g.save();
  g.scale(ZOOM, ZOOM);
  g.translate(-x, -y);
  scene();
  g.restore();
  g.scale(radius / 250, radius / 250);
  const lens = g.createRadialGradient(0, 0, 82, 0, 0, 250);
  for (const [n, color] of [[0,'#73979527'], [.7,'#42595755'], [.9,'#152323ae'], [.98,'#070c0dfc'], [1,'#020405']])
    lens.addColorStop(n, color);
  g.fillStyle = lens;
  g.fillRect(-250, -250, 500, 500);
  // Decorative broken lattice with a clear window in the middle.
  g.beginPath();
  const line = (a,b,c,d) => { g.moveTo(a,b); g.lineTo(c,d); };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const u = side * (68 + i*22);
      line(u, -44, u, 44);
      line(side*58, i*18-36, side*166, i*18-36);
    }
    for (const v of [82, 119]) {
      line(side*18, v, side*132, v);
      for (let i = 1; i < 6; i++) line(side*i*22, v, side*i*22, v-6);
    }
  }
  g.strokeStyle = '#101d20c9';
  g.lineWidth = 1.6;
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#0e181ce6';
  g.beginPath(); g.roundRect(-51,-193,102,39,14); g.fill();
  g.fillStyle = '#f4f9ee'; g.font = 'bold 24px system-ui';
  g.fillText(ZOOM + '×', 0, -173);
  g.fillStyle = '#0e181ce6';
  g.beginPath(); g.roundRect(-108,146,216,45,16); g.fill();
  g.font = 'bold 22px system-ui';
  g.fillStyle = type.color;
  g.fillText(type.symbol + '  ' + type.name.toUpperCase(), 0, 168);
  g.strokeStyle = type.color; g.lineWidth = 5;
  g.shadowColor = '#000'; g.shadowBlur = 3;
  g.beginPath();
  for (const side of [-1, 1]) {
    const u = side * 174;
    g.moveTo(u-side*13,-48); g.lineTo(u,-48); g.lineTo(u,48); g.lineTo(u-side*13,48);
  }
  g.stroke();
  g.font = 'bold 27px system-ui';
  g.fillText(type.symbol, 0, 0);
  g.restore();
  g.save();
  g.beginPath(); g.arc(x,y,radius,0,Math.PI*2);
  g.lineWidth = 9; g.strokeStyle = '#0b1011'; g.stroke();
  g.lineWidth = 1; g.strokeStyle = '#485052'; g.stroke();
  g.restore();
}

// The desert behind everything. ppr: pixels per radian; the skyline is at y0.
export function drawDesert(c, W, H, y0, ppr) {
  c.width = W; c.height = H; const g = c.getContext('2d'), rnd = rng(77), fill = (y1, y2, ...st) => { const q = g.createLinearGradient(0, y1, 0, y2); st.forEach((s, i) => q.addColorStop(i / (st.length - 1), s)); return q; };
  if (basin.naturalWidth) {
    const w = Math.max(W, H * basin.naturalWidth / basin.naturalHeight), h = w * basin.naturalHeight / basin.naturalWidth;
    g.drawImage(basin, (W-w)/2, Math.max(H-h, Math.min(0, y0-h*.43)), w,h);
    return;
  }
  g.fillStyle = fill(0, y0, '#3f8fc9', '#9fd0e0', '#fbe3b4'); g.fillRect(0, 0, W, y0 + 1);
  g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(W * 0.8, y0 - ppr * 0.1, ppr * 0.018, 0, 7); g.fill();
  const ridge = (base, tall, color, flat) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, y0 + 2); let x = -ppr * 0.05; while (x < W + ppr * 0.1) { const w = ppr * (0.04 + rnd() * 0.09), h = ppr * tall * (0.35 + rnd() * 0.65), y = y0 - ppr * base; g.lineTo(x, y); if (flat) { g.lineTo(x + w * 0.18, y - h); g.lineTo(x + w * 0.8, y - h * 0.96); g.lineTo(x + w, y); } else g.quadraticCurveTo(x + w / 2, y - h, x + w, y); x += w * (flat ? 1.5 : 0.95); } g.lineTo(W, y0 + 2); g.fill(); };
  ridge(0.001, 0.036, '#c98d76', true); ridge(0, 0.022, '#b9694a', true); ridge(0, 0.008, '#dca863');
  g.fillStyle = fill(y0, H, '#e2b36b', '#e9bd76', '#d69a50'); g.fillRect(0, y0, W, H - y0);
  // dune crests: nearer ones are larger and further apart
  for (let d = 120; d > 7; d *= 0.84) {
    const y = y0 + 2.4 / d * ppr; if (y > H + 40) break; const s = ppr / d, off = rnd() * 9;
    g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, y + Math.sin(x / s / 5 + off) * s * 0.11 + Math.sin(x / s / 2.1 + off * 3) * s * 0.04);
    g.lineTo(W, y + s * 0.5); g.lineTo(0, y + s * 0.5); g.closePath(); g.fillStyle = fill(y - s * 0.1, y + s * 0.5, 'rgba(150,84,38,.34)', 'rgba(150,84,38,0)'); g.fill();
  }
  // rocks and cacti, far ones first
  const things = Array.from({ length: Math.round(26 * Math.max(1, W / ppr / 0.5)) }, () => ({ d: 14 + rnd() ** 1.5 * 110, x: rnd() * W, cactus: rnd() < 0.4, k: 0.6 + rnd() * 0.7 })).sort((a, b) => b.d - a.d);
  for (const { d, x, cactus, k } of things) {
    const s = ppr / d * k, y = y0 + 2.4 / d * ppr; g.fillStyle = 'rgba(110,58,28,.3)'; g.beginPath(); g.ellipse(x + s * 0.35, y, s * 0.6, s * 0.09, 0, 0, 7); g.fill();
    if (cactus) { g.strokeStyle = '#4c7a43'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = s * 0.17; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s); g.moveTo(x, y - s * 0.4); g.lineTo(x - s * 0.3, y - s * 0.4); g.lineTo(x - s * 0.3, y - s * 0.7); g.moveTo(x, y - s * 0.3); g.lineTo(x + s * 0.28, y - s * 0.3); g.lineTo(x + s * 0.28, y - s * 0.55); g.stroke(); }
    else { g.fillStyle = '#a7714b'; g.beginPath(); g.moveTo(x - s * 0.4, y); g.lineTo(x - s * 0.28, y - s * 0.24); g.lineTo(x + s * 0.05, y - s * 0.36); g.lineTo(x + s * 0.36, y - s * 0.16); g.lineTo(x + s * 0.44, y); g.fill(); g.fillStyle = '#cf9a6b'; g.beginPath(); g.moveTo(x - s * 0.28, y - s * 0.24); g.lineTo(x + s * 0.05, y - s * 0.36); g.lineTo(x, y - s * 0.14); g.fill(); }
  }
}

// The tank: three big round wheels, a bubble dome and a stubby trumpet of a gun. Exactly 4 hops long and 1.5 tall.
// x, y: the middle of its foot; s: pixels per hop; out: popped, with its flag up.
export function drawTank(g, x, y, s, dir = 1, roll = 0, out = false) {
  g.save(); g.translate(x, y); g.fillStyle = 'rgba(95,48,22,.35)'; g.beginPath(); g.ellipse(0, 0, s * 2.1, s * 0.13, 0, 0, 7); g.fill(); g.scale(s * dir, s);
  if (rover.naturalWidth) {
    if (out) g.filter = 'brightness(.4) grayscale(1)';
    g.drawImage(rover, -2.04, -1.77 + .012*Math.sin(roll*3), 4.08, 1.8);
    g.restore();
    return;
  }
  const body = out ? '#6b6f78' : '#178f8a', dark = out ? '#4b4e56' : '#0d5f63', lit = out ? '#8b9099' : '#35bdb2';
  g.fillStyle = dark; g.beginPath(); g.roundRect(-2, -0.78, 4, 0.34, 0.16); g.fill();   // the whole length, for measuring
  g.fillStyle = body; g.beginPath(); g.moveTo(-1.75, -0.5); g.quadraticCurveTo(-1.8, -0.98, -1.3, -0.98); g.lineTo(1.1, -0.98); g.quadraticCurveTo(1.75, -0.95, 1.85, -0.5); g.fill();
  g.fillStyle = '#ffb02e'; g.fillRect(-1.55, -0.86, 2.9, 0.1);
  for (const w of [-1.3, 0, 1.3]) { g.fillStyle = '#2b2d36'; g.beginPath(); g.arc(w, -0.43, 0.43, 0, 7); g.fill(); g.fillStyle = '#ffb02e'; g.beginPath(); g.arc(w, -0.43, 0.2, 0, 7); g.fill(); g.strokeStyle = '#2b2d36'; g.lineWidth = 0.06; g.beginPath(); for (const a of [0, 1.57]) { g.moveTo(w + Math.cos(roll + a) * 0.2, -0.43 + Math.sin(roll + a) * 0.2); g.lineTo(w - Math.cos(roll + a) * 0.2, -0.43 - Math.sin(roll + a) * 0.2); } g.stroke(); }
  g.save(); if (out) { g.translate(-0.1, -0.1); g.rotate(-0.16); }
  g.fillStyle = dark; g.beginPath(); g.moveTo(0.4, -1.2); g.lineTo(1.35, -1.24); g.lineTo(1.6, -1.36); g.lineTo(1.6, -0.98); g.lineTo(1.35, -1.08); g.lineTo(0.4, -1.04); g.fill();
  g.fillStyle = lit; g.beginPath(); g.arc(-0.1, -0.94, 0.56, Math.PI, 0); g.fill(); g.fillStyle = '#d8fbff'; g.beginPath(); g.ellipse(0.1, -1.18, 0.2, 0.12, 0.3, 0, 7); g.fill(); g.restore();
  if (out) { g.strokeStyle = '#5b4632'; g.lineWidth = 0.06; g.beginPath(); g.moveTo(-1, -0.95); g.lineTo(-1, -2.2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-1, -2.2); g.quadraticCurveTo(-0.6, -2.35, -0.2, -2.15); g.lineTo(-0.2, -1.7); g.quadraticCurveTo(-0.6, -1.9, -1, -1.75); g.fill(); }
  g.restore();
}

// Soft-edged clouds and light, in local animation coordinates.
function glow(g,x,y,r,color,alpha) {
  const grad = g.createRadialGradient(x,y,0,x,y,r);
  grad.addColorStop(0,color); grad.addColorStop(.48,color+'ba'); grad.addColorStop(1,color+'00');
  g.globalAlpha = Math.min(1,alpha); g.fillStyle = grad;
  g.fillRect(x-r,y-r,r*2,r*2);
}

export function drawFlight(g, start, end, t, color) {
  const dx = end.x-start.x, dy = end.y-start.y;
  g.save();
  for(let i=1;i<=24;i++) {
    const q = t-i*.014;
    if(q<0) break;
    glow(g,start.x+dx*q+Math.sin(q*60)*3,start.y+dy*q,6+i*.8,'#e5dac6',.4*(1-i/25));
  }
  g.translate(start.x+dx*t,start.y+dy*t);
  g.rotate(Math.atan2(dy,dx));
  const size = 1.25-t*.99;
  g.scale(size,size);
  glow(g,-38,0,25,'#ff7620',.86);
  glow(g,-34,0,11,'#fffddb',1);
  const metal = g.createLinearGradient(0,-9,0,9);
  ['#252821','#bab998','#686e56','#414438','#141818'].forEach((c,i)=>metal.addColorStop(i/4,c));
  g.fillStyle=metal;
  g.beginPath(); g.moveTo(-32,-5); g.lineTo(-8,-6); g.lineTo(1,-10);
  g.quadraticCurveTo(24,-9,37,0); g.quadraticCurveTo(24,9,1,10);
  g.lineTo(-8,6); g.lineTo(-32,5); g.closePath(); g.fill();
  g.strokeStyle='#23241f'; g.stroke();
  g.fillStyle=color; g.fillRect(4,-9,5,18);
  g.fillStyle='#ffffff66'; g.fillRect(-29,-4,43,1.5);
  g.restore();
}

export function drawBlast(g,x,y,age,size,hit) {
  if(age>=2.3) return;
  g.save(); g.translate(x,y); g.scale(size,size);
  const fade = 1-age/2.3, spread = 1-Math.exp(-4*age);
  g.save(); g.scale(1,.34);
  for(let i=0;i<22;i++) glow(g,Math.sin(i*17)*spread*2.4,Math.cos(i*5)*.45, .45+spread*.9,'#d6aa78',fade*.46);
  g.restore();
  for(let i=0;i<28;i++) {
    const u=Math.sin(i*23.7), v=Math.cos(i*11);
    glow(g,u*.9*spread+age*.32,-age*(1.1+v*.48)-spread*(i%5)*.18,
      .22+spread*(.68+.25*v)+age*.24,hit?['#282526','#49423b','#706659'][i%3]:'#ad8965',fade*.68);
  }
  if(age<1.12) {
    g.globalCompositeOperation='lighter';
    for(let i=0;i<16;i++) {
      const a=i*2.4;
      glow(g,Math.cos(a)*spread*.86,Math.sin(a)*spread*.7-age, .32+spread*.5,
        i%3?'#ff6108':'#ffb32e',Math.pow(1-age/1.12,1.4)*.92);
    }
    glow(g,0,0,2.3,'#fff6c7',Math.exp(-age*16));
    for(let i=0;i<33;i++) {
      const angle=i*2.4, d=(2+i%6)*age;
      glow(g,Math.cos(angle)*d,Math.sin(angle)*d-age*2+age*age*5,.055,'#ffbd58',1-age/1.12);
    }
  }
  g.restore();
}
