/**
 * test/make-fixture.mjs — a synthetic coastal village in OSM Overpass shape,
 * for unit tests and CI (no network needed).
 *   node test/make-fixture.mjs [--out work/osm.json]
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const out = opt('out', 'work/osm.json');
const lat0 = 44.3, lon0 = 9.2;
const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
const ll = (x, y) => ({ lat: +(lat0 + y / ky).toFixed(7), lon: +(lon0 + x / kx).toFixed(7) });
const way = (id, pts, tags) => ({ type: 'way', id, tags, geometry: pts.map(p => ll(p[0], p[1])) });
const rect = (cx, cy, w, h) => [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];

const elements = [];
let id = 100;
// six houses north of the quay, one church
for (const [x, y] of [[-40, 12], [-20, 14], [0, 12], [20, 14], [40, 12], [-10, 30]]) {
  elements.push(way(id++, rect(x, y, 12, 9), { building: 'yes', 'building:levels': '3' }));
}
elements.push(way(id++, rect(15, 30, 14, 10), { building: 'church', name: 'San Test', amenity: 'place_of_worship' }));
// coastline across the plot at y = 0 (sea to the south)
elements.push(way(id++, [[-70, 0], [-20, -2], [20, 1], [70, -1]], { natural: 'coastline' }));
// a pedestrian street and a flight of steps
elements.push(way(id++, [[-55, 8], [0, 7], [55, 8]], { highway: 'pedestrian', name: 'Via Test' }));
elements.push(way(id++, [[-10, 10], [-10, 40]], { highway: 'steps' }));
// a wood on the north edge
elements.push(way(id++, [[-55, 40], [55, 40], [55, 58], [-55, 58]], { natural: 'wood' }));
// mapped trees
for (const [x, y] of [[-30, 45], [0, 48], [30, 45]]) elements.push({ type: 'node', id: id++, ...ll(x, y), tags: { natural: 'tree' } });

const data = { elements, inkcity: { lat: lat0, lon: lon0, size: 120, place: 'Test Harbour', bbox: '', fetched: '2026-01-01' } };
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(data));
console.log(`Fixture: ${elements.length} elements → ${out}`);
