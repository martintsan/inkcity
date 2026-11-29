#!/usr/bin/env node
/**
 * scripts/fetch.mjs — fetch OpenStreetMap data around a place, as one JSON file.
 *
 *   node scripts/fetch.mjs --lat 52.5163 --lon 13.3777 --size 200 --out work/osm.json
 *   node scripts/fetch.mjs --place "Pariser Platz, Berlin" --size 200
 *
 * The download covers more than the plot (a margin) so the mapper can still fit
 * buildings that straddle the edge. Node only — no Python. Data (c) OpenStreetMap
 * contributors, ODbL. Overpass mirrors are tried in turn; a busy server (429/504)
 * moves on to the next.
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

const UA = 'inkcity/0.0.1 (OpenStreetMap extract for a parametric city scene)';
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function get(url, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: body ? 'data=' + encodeURIComponent(body) : undefined,
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
}

async function geocode(place) {
  const q = new URLSearchParams({ q: place, format: 'json', limit: '1' });
  const res = JSON.parse(await get('https://nominatim.openstreetmap.org/search?' + q));
  if (!res.length) throw new Error(`Could not find "${place}". Try --lat --lon.`);
  return { lat: +res[0].lat, lon: +res[0].lon, name: res[0].display_name };
}

let lat = parseFloat(opt('lat', '')), lon = parseFloat(opt('lon', ''));
let name = opt('place', '');
const size = parseFloat(opt('size', '200'));
const out = opt('out', 'work/osm.json');
if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
  if (!name) { console.error('Give --place, or --lat and --lon.'); process.exit(1); }
  const g = await geocode(name); lat = g.lat; lon = g.lon; name = g.name;
  console.log(`Found: ${name} (${lat.toFixed(5)}, ${lon.toFixed(5)})`);
}
if (!(size > 0)) { console.error('size must be > 0'); process.exit(1); }

// half-diagonal (the plot may turn) plus room to slide, like the plot step
const reach = size * 0.71 + size * 0.4;
const dlat = reach / 110574, dlon = reach / (111320 * Math.cos(lat * Math.PI / 180));
const bb = `${(lat - dlat).toFixed(6)},${(lon - dlon).toFixed(6)},${(lat + dlat).toFixed(6)},${(lon + dlon).toFixed(6)}`;

const q = `[out:json][timeout:170];
(
  way["building"](${bb});
  relation["building"](${bb});
  way["building:part"](${bb});
  way["highway"](${bb});
  node["natural"="tree"](${bb});
  node["highway"="bus_stop"](${bb});
  node["highway"="street_lamp"](${bb});
  node["amenity"](${bb});
  node["shop"](${bb});
  node["tourism"](${bb});
  node["historic"](${bb});
  way["amenity"](${bb});
  way["shop"](${bb});
  way["tourism"](${bb});
  way["historic"](${bb});
  way["leisure"="park"](${bb});
  way["natural"="water"](${bb});
  way["natural"="coastline"](${bb});
  way["natural"="wood"](${bb});
  way["natural"="beach"](${bb});
  way["landuse"~"forest|grass|meadow|recreation_ground"](${bb});
  way["waterway"](${bb});
);
out geom;`;

let raw = null, err = null;
for (const url of OVERPASS) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { console.log('Overpass:', url); raw = await get(url, q); break; }
    catch (e) { err = e; console.log('  busy:', e.message); await new Promise(r => setTimeout(r, 8000)); }
  }
  if (raw) break;
}
if (!raw) { console.error(`Overpass did not answer (${err}). Wait a minute and run again.`); process.exit(1); }

const data = JSON.parse(raw);
data.inkcity = { lat, lon, size, place: name, bbox: bb, fetched: new Date().toISOString().slice(0, 10) };
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(data));
const els = data.elements;
const count = f => els.filter(e => f(e.tags || {})).length;
console.log(`Saved ${out}: ${els.length} elements; ${count(t => t.building)} buildings, `
  + `${count(t => t.highway)} streets, ${count(t => t.natural === 'tree')} trees, `
  + `${count(t => t.shop || t.amenity)} POIs.`);
