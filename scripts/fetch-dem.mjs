// Build the elevation grid for the saved map (public/data/lancaster.json) from Terrarium tiles.
// Usage: npm run fetch-dem   (fetch-map runs it too). Writes public/data/lancaster-dem.json.
import { readFile, writeFile } from 'node:fs/promises';
import zlib from 'node:zlib';
import { tilesForBbox, decodeTerrarium, buildDem, TERRARIUM_URL, DEM_ZOOM } from '../public/src/sim/dem.js';

// Minimal PNG decoder (8-bit RGB / RGBA, not interlaced: what Terrarium tiles use). Returns RGBA bytes.
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, w = 0, h = 0, ct = 0, depth = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ct = data[9]; if (data[12]) throw new Error('interlaced PNG'); }
    else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || (ct !== 2 && ct !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${ct})`);
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), out = px.subarray(y * stride, (y + 1) * stride), prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0, b = prev ? prev[x] : 0, c = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[x] = v & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = px[i * bpp]; rgba[i * 4 + 1] = px[i * bpp + 1]; rgba[i * 4 + 2] = px[i * bpp + 2]; rgba[i * 4 + 3] = bpp === 4 ? px[i * bpp + 3] : 255; }
  return { w, h, rgba };
}

export async function buildDemFile(mapPath = new URL('../public/data/lancaster.json', import.meta.url), outPath = new URL('../public/data/lancaster-dem.json', import.meta.url)) {
  const map = JSON.parse(await readFile(mapPath, 'utf8'));
  const list = tilesForBbox(map.bbox, DEM_ZOOM), tiles = new Map();
  for (const [i, [tx, ty]] of list.entries()) {
    process.stdout.write(`\rElevation tiles ${i + 1}/${list.length}`);
    let ok = false;
    for (let a = 0; a < 4 && !ok; a++) {
      try { const r = await fetch(TERRARIUM_URL(DEM_ZOOM, tx, ty)); if (!r.ok) throw new Error('HTTP ' + r.status); const { rgba } = decodePng(Buffer.from(await r.arrayBuffer())); tiles.set(tx + ',' + ty, decodeTerrarium(rgba)); ok = true; }
      catch (e) { if (a === 3) throw e; await new Promise(res => setTimeout(res, 2000)); }
    }
  }
  const dem = buildDem(map, tiles);
  await writeFile(outPath, JSON.stringify(dem));
  console.log(`\nSaved public/data/lancaster-dem.json: ${dem.w}x${dem.h} points every ${dem.spacing} m, heights ${dem.min.toFixed(0)} to ${dem.max.toFixed(0)} m`);
  return dem;
}
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('fetch-dem.mjs')) await buildDemFile();
