#!/usr/bin/env node
/**
 * scripts/prep.mjs — a clean OpenStreetMap → scene pipeline (independent of any
 * other skill). Produces the scene format the inkcity engine draws:
 *   meta, buildings[{id,ring,obb,lv,type}], water[rings], lawns[{r}], trees, boats.
 *
 *   node scripts/prep.mjs --osm work/osm.json --out work/scene.json [--size 230]
 *
 * Geometry only — measurements from the map. Local coords: x east, y north, metres
 * from the plot centre. Methods are standard computational geometry (centroid,
 * minimum-area oriented box, point-in-polygon), written fresh.
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const data = JSON.parse(fs.readFileSync(opt('osm', 'work/osm.json'), 'utf8'));
const out = opt('out', 'work/scene.json');
const m = data.inkcity || data.mapropolis;
const size = parseFloat(opt('size', String(m.size || 230)));
const half = size / 2;
const kx = 111320 * Math.cos(m.lat * Math.PI / 180), ky = 110574;
const local = (lat, lon) => [(lon - m.lon) * kx, (lat - m.lat) * ky];
const inPlot = p => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half;

function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; const cr = x0 * y1 - x1 * y0; a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr; }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return [cx / (6 * a), cy / (6 * a)];
}
function obb(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const ang = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(-ang), s = Math.sin(-ang);
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
    for (const [x, y] of pts) { const rx = x * c - y * s, ry = x * s + y * c; mnx = Math.min(mnx, rx); mxx = Math.max(mxx, rx); mny = Math.min(mny, ry); mxy = Math.max(mxy, ry); }
    const area = (mxx - mnx) * (mxy - mny);
    if (!best || area < best.area) { const lx = (mnx + mxx) / 2, ly = (mny + mxy) / 2, cc = Math.cos(ang), ss = Math.sin(ang); best = { area, c: [lx * cc - ly * ss, lx * ss + ly * cc], ax: [cc, ss], L: mxx - mnx, W: mxy - mny }; }
  }
  return best;
}
function ringsOf(el) {
  if (el.type === 'way' && el.geometry) return [el.geometry.map(p => local(p.lat, p.lon))];
  if (el.type === 'relation' && el.members) return el.members.filter(x => x.role === 'outer' && x.geometry).map(x => x.geometry.map(p => local(p.lat, p.lon)));
  return [];
}
const areaOf = r => { let a = 0; for (let i = 0; i < r.length; i++) { const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a / 2); };
function intersect(p1, p2, a, b) {
  const d1 = (b[0] - a[0]) * (p1[1] - a[1]) - (b[1] - a[1]) * (p1[0] - a[0]);
  const d2 = (b[0] - a[0]) * (p2[1] - a[1]) - (b[1] - a[1]) * (p2[0] - a[0]);
  const t = d1 / (d1 - d2 || 1e-9);
  return [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
}
function clipPoly(poly, h) {
  let out = poly;
  const edges = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  for (const [a, b] of edges) {
    const inp = out; out = [];
    const side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      const sc = side(cur), sp = side(prev);
      if (sc >= 0) { if (sp < 0) out.push(intersect(prev, cur, a, b)); out.push(cur); }
      else if (sp >= 0) out.push(intersect(prev, cur, a, b));
    }
  }
  return out;
}

const buildings = [], water = [], lawns = [], trees = [];
const woodPolys = [];
for (const el of data.elements) {
  const t = el.tags || {};
  const rings = ringsOf(el);
  if (t.building && !t['building:part']) {
    for (const ring of rings) {
      const c = centroid(ring);
      if (!inPlot(c) || ring.length < 3) continue;
      const box = obb(ring);
      if (!box || box.L < 3 || box.W < 3) continue;
      buildings.push({ id: el.id, ring: ring.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]), obb: { c: box.c.map(n => +n.toFixed(2)), ax: box.ax.map(n => +n.toFixed(4)), L: +box.L.toFixed(2), W: +box.W.toFixed(2) }, lv: +t['building:levels'] || 0, h: parseFloat(t.height) || 0, type: t.building, name: t.name || '' });
    }
  }
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.water) {
    for (const ring of rings) if (ring.length >= 3 && inPlot(centroid(ring))) water.push(ring.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]));
  }
  if (t.leisure === 'park' || t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'wood' || t.landuse === 'forest') {
    for (const ring of rings) {
      if (ring.length < 3 || !inPlot(centroid(ring))) continue;
      const rr = clipPoly(ring, half).map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]);
      if (rr.length < 3) continue;
      if (t.natural === 'wood' || t.landuse === 'forest') { woodPolys.push(rr); lawns.push({ kind: 'wood', r: [rr] }); }
      else lawns.push({ kind: 'grass', r: [rr] });
    }
  }
  if (el.type === 'node' && t.natural === 'tree') {
    const p = local(el.lat, el.lon);
    if (inPlot(p)) trees.push([+p[0].toFixed(2), +p[1].toFixed(2), parseFloat(t.height) || 0, t.species || t.genus || '']);
  }
}
// scatter illustrative trees in mapped woods that have no mapped trees
function inPoly(p, poly) { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const poly of woodPolys) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const n = Math.min(400, Math.round(areaOf(poly) / 45));
  let placed = 0, tries = 0;
  while (placed < n && tries < n * 8) { tries++; const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)]; if (!inPlot(p) || !inPoly(p, poly)) continue; if (trees.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 3)) continue; trees.push([+p[0].toFixed(2), +p[1].toFixed(2), 0, 'Woodland']); placed++; }
}
// illustrative boats along the water edge
const boats = [];
if (water.length) {
  const poly = water[0];
  for (let i = 0; i < poly.length - 1 && boats.length < 40; i += 2) {
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (!inPlot([mx, my])) continue;
    const a = Math.atan2(by - ay, bx - ax);
    boats.push({ x: +(mx - Math.sin(a) * 4).toFixed(2), y: +(my + Math.cos(a) * 4).toFixed(2), a: +a.toFixed(2), l: 6 + (i % 4), k: i % 5 });
  }
}

// sea from coastline: chain the coastline ways, close along the plot boundary on
// the side that holds no buildings (the sea side).
function perim(p, h) {
  const edges = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  let best = null, acc = 0;
  for (const [a, b] of edges) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len); t = Math.max(0, Math.min(1, t));
    const q = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.d) best = { d, pt: q, t: acc + t * len };
    acc += len;
  }
  return best;
}
function boundaryWalk(t0, t1, h, dir) {
  const per = 8 * h, corners = [[-h, -h], [h, -h], [h, h], [-h, h]], ct = [0, 2 * h, 4 * h, 6 * h];
  const pts = []; let t = t0;
  for (let guard = 0; guard < 8; guard++) {
    // next corner ahead in dir
    let best = null;
    for (let i = 0; i < 4; i++) {
      let d = (ct[i] - t) * dir; d = ((d % per) + per) % per;
      const endD = ((t1 - t) * dir % per + per) % per;
      if (d > 1e-6 && d <= endD + 1e-6 && (!best || d < best.d)) best = { d, pt: corners[i] };
    }
    if (!best) break;
    pts.push(best.pt); t = (t + best.d * dir + per) % per;
    if (Math.abs(((t - t1) % per + per) % per) < 1e-3) break;
  }
  return pts;
}
{
  const ways = data.elements.filter(e => e.tags?.natural === 'coastline' && e.geometry).map(e => e.geometry.map(p => local(p.lat, p.lon)));
  if (ways.length) {
    // chain ways by matching endpoints
    const chains = [];
    const used = new Array(ways.length).fill(false);
    for (let i = 0; i < ways.length; i++) {
      if (used[i]) continue; used[i] = true;
      let chain = ways[i].slice();
      let grew = true;
      while (grew) {
        grew = false;
        for (let j = 0; j < ways.length; j++) {
          if (used[j]) continue;
          const w = ways[j], head = chain[0], tail = chain[chain.length - 1];
          const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (d(w[w.length - 1], head) < 8) { chain = w.slice(0, -1).concat(chain); used[j] = true; grew = true; }
          else if (d(w[0], tail) < 8) { chain = chain.concat(w.slice(1)); used[j] = true; grew = true; }
          else if (d(w[w.length - 1], tail) < 8) { chain = chain.concat(w.slice().reverse().slice(1)); used[j] = true; grew = true; }
          else if (d(w[0], head) < 8) { chain = w.slice().reverse().slice(0, -1).concat(chain); used[j] = true; grew = true; }
        }
      }
      chains.push(chain);
    }
    chains.sort((a, b) => b.length - a.length);
    const chain = chains[0].filter(p => Math.abs(p[0]) <= half * 1.3 && Math.abs(p[1]) <= half * 1.3);
    if (chain.length >= 2) {
      const A = perim(chain[0], half), B = perim(chain[chain.length - 1], half);
      const clipped = chain.map(p => [Math.max(-half, Math.min(half, p[0])), Math.max(-half, Math.min(half, p[1]))]);
      const cand = [
        [A.pt, ...clipped, B.pt, ...boundaryWalk(B.t, A.t, half, 1)],
        [A.pt, ...clipped, B.pt, ...boundaryWalk(B.t, A.t, half, -1)],
      ];
      const count = poly => buildings.filter(b => inPoly(centroid(b.ring), poly)).length;
      const sea = count(cand[0]) <= count(cand[1]) ? cand[0] : cand[1];
      water.push(sea.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]));
    }
  }
}

const scene = {
  meta: { lat: m.lat, lon: m.lon, size, half, rotation: 0, place: m.place || '', level: 3.2 },
  buildings, water, lawns, trees, boats,
  roads: [], paths: [], species: ['Woodland'],
};
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(scene));
console.log(`Scene: ${buildings.length} buildings, ${water.length} water, ${lawns.length} lawns, ${trees.length} trees, ${boats.length} boats → ${out}`);
