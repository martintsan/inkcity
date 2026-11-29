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
import { centroid, obb, areaOf, clipPoly, clipLine, inPoly, deriveSea } from './geo.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const data = JSON.parse(fs.readFileSync(opt('osm', 'work/osm.json'), 'utf8'));
const out = opt('out', 'work/scene.json');
let elev = null;
const ep = opt('elev', 'work/elev.json');
if (ep !== 'none' && fs.existsSync(ep)) elev = JSON.parse(fs.readFileSync(ep, 'utf8'));
const m = data.inkcity || data.mapropolis;
const size = parseFloat(opt('size', String(m.size || 230)));
const half = size / 2;
const kx = 111320 * Math.cos(m.lat * Math.PI / 180), ky = 110574;
const local = (lat, lon) => [(lon - m.lon) * kx, (lat - m.lat) * ky];
const inPlot = p => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half;

function ringsOf(el) {
  if (el.type === 'way' && el.geometry) return [el.geometry.map(p => local(p.lat, p.lon))];
  if (el.type === 'relation' && el.members) return el.members.filter(x => x.role === 'outer' && x.geometry).map(x => x.geometry.map(p => local(p.lat, p.lon)));
  return [];
}
/* roads: highway lines clipped to the plot, width by class. Pedestrian/footway
 * use the pavement tone — a walking village's streets are paved squares.
 * `pave` carries the mapped surface, so a cobbled lane (sett / paving_stones)
 * can be drawn as stone while a modern asphalt back street stays asphalt. */
const ROAD_W = { secondary: [7, 'motor'], tertiary: [6, 'motor'], residential: [5.5, 'motor'], unclassified: [5, 'motor'], living_street: [5, 'motor'], service: [3.5, 'motor'], pedestrian: [6, 'walk'], footway: [2.6, 'walk'], path: [2, 'walk'], steps: [2.2, 'steps'], cycleway: [2.5, 'walk'] };
const PAVE = { sett: 'sett', cobblestone: 'sett', cobblestone_bad: 'sett', paving_stones: 'sett', stone: 'sett', block: 'sett', pebblestone: 'sett', asphalt: 'asphalt', concrete: 'asphalt', chipseal: 'asphalt', asphalt_paint: 'asphalt', paved: 'paving', interlocking_bricks: 'paving' };
const roads = [];
for (const el of data.elements) {
  const t = el.tags || {};
  const spec = ROAD_W[t.highway];
  if (!spec || !el.geometry) continue;
  const w = parseFloat(t.width) || spec[0];
  /* OSM knows which streets are one-way and in which sense relative to the way's
   * own digitised direction; without it the engine can only guess from width. */
  const oneway = t.oneway === 'yes' || t.oneway === 'true' || t.oneway === '1' ? 1
    : (t.oneway === '-1' ? -1 : 0);
  for (const pts of clipLine(el.geometry.map(p => local(p.lat, p.lon)), half)) {
    roads.push({ pts: pts.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]), w, kind: spec[1], name: t.name || '', pave: PAVE[t.surface] || '', oneway });
  }
}

const buildings = [], water = [], lawns = [], trees = [];
const woodPolys = [];
for (const el of data.elements) {
  const t = el.tags || {};
  const rings = ringsOf(el);
  if (t.building && !t['building:part']) {
    const famous = !!(t.name || t.amenity === 'place_of_worship' || t.historic || /church|cathedral|castle|tower|pagoda|temple|shrine/.test(t.building));
    const cutHalf = half - 0.35; // clip 35 cm inside the paper edge so no wall (nor its
    // ink shell) lands coplanar with the section skirt (that overlap was z-fighting)
    for (const ring0 of rings) {
      if (ring0.length < 3) continue;
      const c0 = centroid(ring0);
      const cut = clipPoly(ring0, cutHalf); // every building is cut at the wall
      if (cut.length < 3 || areaOf(cut) < 6) continue;
      if (!inPlot(c0) && areaOf(cut) < (famous ? 0.15 : 0.4) * areaOf(ring0)) continue;
      const ring = cut;
      const box = obb(ring);
      if (!box || box.L < 3 || box.W < 3) continue;
      buildings.push({ id: el.id, ring: ring.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]), obb: { c: box.c.map(n => +n.toFixed(2)), ax: box.ax.map(n => +n.toFixed(4)), L: +box.L.toFixed(2), W: +box.W.toFixed(2) }, lv: +t['building:levels'] || 0, h: parseFloat(t.height) || 0, type: t.building, name: t.name || '', amenity: t.amenity || '', historic: t.historic || '', man_made: t.man_made || '', religion: t.religion || '', roofShape: t['roof:shape'] || '', open: t.building === 'roof' ? 1 : 0, ruin: t.building === 'ruins' ? 1 : 0 });
    }
  }
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.water) {
    for (const ring of rings) {
      if (ring.length < 3) continue;
      const rr = clipPoly(ring, half).map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]);
      if (rr.length >= 3 && areaOf(rr) > 4) water.push(rr);
    }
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
// named shops drive shopfronts + fascia signs (POI-driven, from the map)
for (const el of data.elements) {
  const t = el.tags || {};
  if (!t.name || !(t.shop || ['cafe', 'bar', 'restaurant', 'ice_cream'].includes(t.amenity))) continue;
  let p;
  if (el.type === 'node') p = local(el.lat, el.lon);
  else { const rings = ringsOf(el); if (!rings.length) continue; p = centroid(rings[0]); }
  let best = null;
  for (const b of buildings) { const c = centroid(b.ring); const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < 12 && (!best || d < best.d)) best = { b, d }; }
  if (best) { best.b.shopName = t.name; best.b.cafe = ['cafe', 'bar', 'restaurant', 'ice_cream'].includes(t.amenity) ? t.amenity : ''; }
}
// ground-floor shopfronts only where a building actually faces a street
for (const b of buildings) {
  const c = centroid(b.ring);
  b.front = roads.some(r => r.pts.some(p => Math.hypot(p[0] - c[0], p[1] - c[1]) < 18)) ? 1 : 0;
}
// scatter illustrative trees in mapped woods that have no mapped trees
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const poly of woodPolys) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const n = Math.min(400, Math.round(areaOf(poly) / 45));
  let placed = 0, tries = 0;
  while (placed < n && tries < n * 8) { tries++; const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)]; if (!inPlot(p) || !inPoly(p, poly)) continue; if (trees.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 3)) continue; trees.push([+p[0].toFixed(2), +p[1].toFixed(2), 0, 'Woodland']); placed++; }
}
// sea from coastline (geo.mjs): chain the ways, close along the plot boundary
// on the side that holds no buildings (the sea side).
{
  const ways = data.elements.filter(e => e.tags?.natural === 'coastline' && e.geometry).map(e => e.geometry.map(p => local(p.lat, p.lon)));
  const sea = deriveSea(ways, half, buildings);
  if (sea) water.push(sea.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]));
}

// illustrative boats moored along the quay — after the sea is derived, on the
// side of the edge that stays in the water, only where buildings stand nearby.
const boats = [];
const quays = [];
for (const poly of water) {
  for (let i = 0; i < poly.length - 1 && boats.length < 40; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 9) continue;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (!inPlot([mx, my])) continue;
    if (!buildings.some(b => { const c = centroid(b.ring); return Math.hypot(c[0] - mx, c[1] - my) < 45; })) continue;
    const a = Math.atan2(by - ay, bx - ax);
    const nx = -Math.sin(a), ny = Math.cos(a);
    const s = inPoly([mx + nx * 5, my + ny * 5], poly) ? 1 : (inPoly([mx - nx * 5, my - ny * 5], poly) ? -1 : 0);
    if (!s) continue;
    const n = Math.min(3, Math.floor(len / 12));
    for (let k = 0; k < n && boats.length < 40; k++) {
      const t = (k + 0.5) / n;
      const px = ax + (bx - ax) * t + nx * s * 4.5, py = ay + (by - ay) * t + ny * s * 4.5;
      if (!inPlot([px, py]) || !inPoly([px, py], poly)) continue;
      boats.push({ x: +px.toFixed(2), y: +py.toFixed(2), a: +a.toFixed(2), l: 6 + ((i + k) % 4), k: (i + k) % 5 });
    }
    // mooring bollards along the quay edge that just earned boats
    for (let bt = 2; bt < len - 1 && quays.length < 70; bt += 4.5) {
      const qx = ax + Math.cos(a) * bt - nx * s * 0.7, qy = ay + Math.sin(a) * bt - ny * s * 0.7;
      if (inPlot([qx, qy])) quays.push({ x: +qx.toFixed(2), y: +qy.toFixed(2) });
    }
  }
}

// named landmarks for the label layer (churches, castles, lighthouses, sights,
// and the Japanese sacred vocabulary: pagoda / temple / shrine halls)
const pois = [];
for (const el of data.elements) {
  const t = el.tags || {};
  if (!t.name) continue;
  const kind = /pagoda/.test(t.building || '') ? 'pagoda'
    : /shrine/.test(t.building || '') || t.religion === 'shinto' ? 'shrine'
    : /temple/.test(t.building || '') || (t.amenity === 'place_of_worship' && t.religion === 'buddhist') ? 'temple'
    : t.amenity === 'place_of_worship' ? 'church'
    : (t.historic === 'castle' || t.building === 'castle') ? 'castle'
    : t.man_made === 'lighthouse' ? 'lighthouse'
    : t.historic ? 'historic'
    : (t.tourism === 'attraction' && !t.highway) ? 'sight' : null;
  if (!kind) continue;
  let p;
  if (el.type === 'node') p = local(el.lat, el.lon);
  else { const rings = ringsOf(el); if (!rings.length) continue; p = centroid(rings[0]); }
  if (!inPlot(p) || pois.some(q => q.name === t.name)) continue;
  pois.push({ x: +p[0].toFixed(2), y: +p[1].toFixed(2), name: t.name, kind });
}

const scene = {
  meta: { lat: m.lat, lon: m.lon, size, half, place: opt('place', m.place || ''), level: 3.2 },
  buildings, water, lawns, trees, boats, pois, quays, elev,
  roads, paths: [], species: ['Woodland'],
};
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(scene));
console.log(`Scene: ${buildings.length} buildings, ${roads.length} roads, ${water.length} water, ${lawns.length} lawns, ${trees.length} trees, ${boats.length} boats, ${pois.length} landmarks → ${out}`);
/* The geocoder drops a district's point on its polygon centroid, which is often a
 * park, a station yard or mid-river — and then the diorama is a green slab. The
 * tell is trees over buildings on a plot big enough to have had streets. */
if (size >= 150 && buildings.length < 80 && trees.length > buildings.length * 2) {
  const named = [...new Set(roads.map(r => r.name).filter(Boolean))].slice(0, 4).join(', ');
  console.warn(`!! ${buildings.length} buildings against ${trees.length} trees in a ${size} m plot — the centre looks like a park, wood or yard, not a street.`
    + `\n!! Fix: geocode a street or a landmark instead of a district name, or pass --lat --lon.`
    + `\n!!   Named streets here: ${named || 'none'}.`);
}
