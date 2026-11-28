#!/usr/bin/env node
/**
 * scripts/terrain.mjs — elevation grid for the plot, from AWS Terrain Tiles
 * (Terrarium PNG; elevation data public domain).
 *
 *   node scripts/terrain.mjs --osm work/osm.json --out work/elev.json [--step 6]
 *
 * Output {half, step, grid}: heights in metres above sea level, row j at
 * y = -half + j*step (south → north), column i at x = -half + i*step.
 * The viewer drapes ground, buildings, roads and trees over it; without this
 * file the scene stays flat. Network needed (elevation-tiles-prod on S3).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const data = JSON.parse(fs.readFileSync(opt('osm', 'work/osm.json'), 'utf8'));
const m = data.inkcity || data.mapropolis;
const size = parseFloat(opt('size', String(m.size || 230)));
const half = size / 2;
const out = opt('out', 'work/elev.json');
const step = parseFloat(opt('step', '6'));
const kx = 111320 * Math.cos(m.lat * Math.PI / 180), ky = 110574;

const Z = 14, n = 1 << Z;
const tx = lon => (lon + 180) / 360 * n;
const ty = lat => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n;

const gh = half * 1.3; // plot + margin
const lat0 = m.lat - gh / ky, lat1 = m.lat + gh / ky;
const lon0 = m.lon - gh / kx, lon1 = m.lon + gh / kx;
const x0 = Math.floor(tx(lon0)), x1 = Math.floor(tx(lon1));
const y0 = Math.floor(ty(lat1)), y1 = Math.floor(ty(lat0));
const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
const elev = new Float32Array(W * H);

for (let tyi = y0; tyi <= y1; tyi++) for (let txi = x0; txi <= x1; txi++) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${txi}/${tyi}.png`;
  let buf = null;
  for (let a = 0; a < 3 && !buf; a++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      buf = Buffer.from(await res.arrayBuffer());
    } catch (e) { console.log('  tile busy:', e.message); await new Promise(r => setTimeout(r, 3000)); }
  }
  if (!buf) { console.error('Could not fetch elevation tiles; the scene stays flat.'); process.exit(1); }
  const png = PNG.sync.read(buf);
  for (let py = 0; py < 256; py++) for (let px = 0; px < 256; px++) {
    const i = (py * 256 + px) * 4;
    elev[((tyi - y0) * 256 + py) * W + (txi - x0) * 256 + px] =
      png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
  }
  console.log(`tile ${Z}/${txi}/${tyi}`);
}

function sample(lon, lat) { // bilinear in tile-pixel space
  const px = (tx(lon) - x0) * 256 - 0.5, py = (ty(lat) - y0) * 256 - 0.5;
  const ix = Math.floor(px), iy = Math.floor(py), rx = px - ix, ry = py - iy;
  const at = (x, y) => elev[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  return at(ix, iy) * (1 - rx) * (1 - ry) + at(ix + 1, iy) * rx * (1 - ry)
    + at(ix, iy + 1) * (1 - rx) * ry + at(ix + 1, iy + 1) * rx * ry;
}

const N = Math.ceil(2 * gh / step);
const grid = [];
let mn = 1e9, mx = -1e9;
for (let j = 0; j <= N; j++) {
  const row = [];
  const lat = m.lat + (-gh + j * step) / ky;
  for (let i = 0; i <= N; i++) {
    const e = sample(m.lon + (-gh + i * step) / kx, lat);
    row.push(+e.toFixed(1));
    mn = Math.min(mn, e); mx = Math.max(mx, e);
  }
  grid.push(row);
}
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ half: gh, step, grid }));
console.log(`Elevation: ${N + 1}x${N + 1} grid, ${mn.toFixed(0)}..${mx.toFixed(0)} m → ${out}`);
