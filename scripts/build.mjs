#!/usr/bin/env node
/**
 * scripts/build.mjs — scene (OSM geometry) + style (researched local character)
 * → the compact render description the inkcity engine draws.
 *
 *   node scripts/build.mjs --scene work/scene.json --style ligurian --out work/render.json
 *
 * --style is a preset name in styles/ or a path to a style JSON. The style holds
 * the palette, wall colourways, shutters, roof form/colour, awnings, typical
 * storeys. Heights come from mapped levels, else the style's typical count.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const here = path.dirname(fileURLToPath(import.meta.url));
const scene = JSON.parse(fs.readFileSync(opt('scene', 'work/scene.json'), 'utf8'));
let styleArg = opt('style', 'default');
let stylePath = fs.existsSync(styleArg) ? styleArg : path.join(here, '../styles', styleArg + '.json');
const style = JSON.parse(fs.readFileSync(stylePath, 'utf8'));
const out = opt('out', 'work/render.json');

const pal = style.palette || {};
const level = scene.meta?.level || style.floor || 3.2;
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const pick = (arr, id) => Array.isArray(arr) ? arr[hash(id) % arr.length] : arr;

const buildings = scene.buildings.filter(b => b.ring && b.ring.length >= 3).map(b => {
  const lv = b.lv || style.levels || 4;
  const floor = style.floor || level;
  const height = b.h || lv * floor;
  const roof = style.roof || {};
  const landmark = /church|cathedral|chapel/.test(b.type) || b.amenity === 'place_of_worship' ? 'church'
    : /castle/.test(b.type) || b.historic === 'castle' ? 'castle'
    : /lighthouse/.test(b.type) || b.man_made === 'lighthouse' ? 'tower'
    : /tower/.test(b.type) ? 'tower' : null;
  return {
    id: b.id, ring: b.ring, obb: b.obb, landmark,
    height: +height.toFixed(2), levels: lv,
    wall: pick(style.wall || '#eee2ca', b.id),
    shutter: pick(style.shutters || '#5d6b66', b.id + 's'),
    roof: { type: roof.type || 'gabled', pitch: roof.pitch || 30, color: pick(roof.colour || '#c8c4b8', b.id + 'r') },
    shop: style.shop !== false && !!(b.front || ['commercial', 'retail', 'hotel'].includes(b.type)),
    bayW: +(3.5 + (hash(b.id + 'w') % 5) * 0.25).toFixed(2),
    awning: pick(style.awnings || '#af7762', b.id + 'a'),
  };
});

const trees = (scene.trees || []).map(t => ({ x: t[0], y: t[1], h: t[2] || 6 + (hash(t[0] + ',' + t[1]) % 5), sp: t[3] || '' }));

const render = {
  meta: { size: scene.meta.size, half: scene.meta.half, place: scene.meta.place || style.name },
  palette: { ground: pal.ground || '#eadfc9', water: pal.water || '#86c6cc', grass: pal.grass || '#b4d784', wood: pal.wood || '#9cc069', road: pal.road || '#b8aeb2', pavement: pal.pavement || '#ebdfc8', slab: pal.slab || '#d8c5a3' },
  paletteDusk: style.paletteDusk || { ground: '#e0d6c2', water: '#5f93a0', grass: '#8fb56a', wood: '#7ba05a', road: '#a89e94', pavement: '#d6c9ae', slab: '#c4ad87' },
  season: style.season || 'summer',
  buildings,
  water: scene.water || [],
  roads: scene.roads || [],
  lawns: (scene.lawns || []).map(l => ({ kind: l.kind || 'grass', poly: (l.r || [])[0] })).filter(l => l.poly),
  trees,
  boats: scene.boats || [],
  pois: scene.pois || [],
  elev: scene.elev || null,
};
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(render));
console.log(`Render: ${buildings.length} buildings, ${render.roads.length} roads, ${trees.length} trees, ${render.water.length} water, ${render.boats.length} boats · style "${style.name}" → ${out}`);
