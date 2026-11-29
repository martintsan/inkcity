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
/* style rules: first match wins (if: type[regex|list], name[regex], minLevels,
 * nearStreet) → set: facade, wall, shutters, trim, levels, balcony, height,
 * roofColor, roofType, roofPitch, eaves. `height` is how a style pins one
 * documented landmark (a pagoda's recorded tier height) over the map's tag. */
const rules = style.rules || [];
const rulesFor = (b, lv) => {
  const set = {};
  for (const r of rules) {
    const c = r.if || {};
    if (c.type !== undefined) {
      const re = Array.isArray(c.type) ? c.type.join('|') : c.type;
      if (!new RegExp(re, 'i').test(b.type || '')) continue;
    }
    if (c.name !== undefined && !new RegExp(c.name, 'i').test(b.name || '')) continue;
    if (c.minLevels !== undefined && lv < c.minLevels) continue;
    if (c.nearStreet !== undefined) {
      let near = false;
      for (const rd of scene.roads || []) { near = rd.pts.some(p => Math.hypot(p[0] - b.obb.c[0], p[1] - b.obb.c[1]) < 15); if (near) break; }
      if (near !== !!c.nearStreet) continue;
    }
    Object.assign(set, r.set || {});
  }
  return set;
};

const signs = [];
const cafes = [];
const heightDisagree = [];
const streetEdge = (b) => {
  let best = null;
  for (const r of scene.roads || []) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], c2 = r.pts[i + 1];
    const d = Math.hypot((a[0] + c2[0]) / 2 - b.obb.c[0], (a[1] + c2[1]) / 2 - b.obb.c[1]);
    if (!best || d < best.d) best = { d, mx: (a[0] + c2[0]) / 2, my: (a[1] + c2[1]) / 2 };
  }
  if (!best) return null;
  let be = null;
  for (let i = 0; i < b.ring.length; i++) {
    const p = b.ring[i], q = b.ring[(i + 1) % b.ring.length];
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    const d = Math.hypot(mx - best.mx, my - best.my);
    if (!be || d < be.d) be = { d, mx, my, dx: q[0] - p[0], dy: q[1] - p[1] };
  }
  const len = Math.hypot(be.dx, be.dy) || 1;
  let sa = 0;
  for (let i = 0; i < b.ring.length; i++) { const p = b.ring[i], q = b.ring[(i + 1) % b.ring.length]; sa += p[0] * q[1] - q[0] * p[1]; }
  const sgn = sa >= 0 ? 1 : -1;
  return { mx: be.mx, my: be.my, nx: sgn * be.dy / len, ny: -sgn * be.dx / len, len };
};
const buildings = scene.buildings.filter(b => b.ring && b.ring.length >= 3).map(b => {
  const lv0 = b.lv || style.levels || 4;
  const rs0 = rulesFor(b, lv0);
  const lv = rs0.levels || lv0;
  const floor = style.floor || level;
  if (b.lv && b.h && b.h > lv0 * floor * 1.6 + 4) heightDisagree.push(`${b.name || b.id}: height ${b.h} m vs ${b.lv} levels`);
  let height = rs0.height || b.h || lv * floor;
  if (b.ruin) height = Math.min(height, 1.2);        // foundations only
  else if (b.open) height = Math.min(height, 2.6);   // an open shelter / gate roof
  const roof = style.roof || {};
  const rcolor = rs0.roofColor || pick(roof.colour || '#c8c4b8', b.id + 'r');
  const ci = parseInt(rcolor.slice(1), 16);
  const warm = (ci >> 16 & 255) > (ci >> 8 & 255) + 12 && (ci >> 8 & 255) > (ci & 255);
  const shapeMap = { gabled: 'gabled', hipped: 'hipped', pyramidal: 'pyramidal', flat: 'flat', mansard: 'hipped', 'half-hipped': 'hipped', skillion: 'gabled', round: 'flat' };
  const rtype = b.open ? 'hipped' : (shapeMap[b.roofShape] || rs0.roofType || roof.type || 'gabled');
  const rpitch = b.roofShape === 'mansard' ? 45 : (rs0.roofPitch || roof.pitch || 30);
  // ridge direction: long / short / street (parallel to the nearest street)
  let ax = b.obb.ax, L = b.obb.L, W = b.obb.W;
  const ridge = roof.ridge || 'long';
  if (ridge === 'short') { ax = [-ax[1], ax[0]]; const t = L; L = W; W = t; }
  else if (ridge === 'street' && (scene.roads || []).length) {
    let best = null;
    for (const r of scene.roads) for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], c2 = r.pts[i + 1];
      const d = Math.hypot((a[0] + c2[0]) / 2 - b.obb.c[0], (a[1] + c2[1]) / 2 - b.obb.c[1]);
      if (!best || d < best.d) best = { d, dir: [c2[0] - a[0], c2[1] - a[1]] };
    }
    if (best) {
      const dl = Math.hypot(best.dir[0], best.dir[1]) || 1;
      const along = Math.abs((best.dir[0] / dl) * ax[0] + (best.dir[1] / dl) * ax[1]);
      if (along < 0.707) { ax = [-ax[1], ax[0]]; const t = L; L = W; W = t; }
    }
  }
  const landmark = /pagoda/.test(b.type) ? 'pagoda'
    : b.religion === 'shinto' || (/shrine/.test(b.type) && !/buddhist/.test(b.religion || '')) ? 'shrine'
    : /temple/.test(b.type) || b.religion === 'buddhist' ? 'hall'
    : /church|cathedral|chapel/.test(b.type) || b.amenity === 'place_of_worship' ? 'church'
    : /castle/.test(b.type) || b.historic === 'castle' ? 'castle'
    : /lighthouse/.test(b.type) || b.man_made === 'lighthouse' ? 'tower'
    : /tower/.test(b.type) ? 'tower' : null;
  if (b.shopName && signs.length < 60) {
    const e = streetEdge(b);
    if (e && e.len >= 2) signs.push({ x: +e.mx.toFixed(2), y: +e.my.toFixed(2), nx: +e.nx.toFixed(3), ny: +e.ny.toFixed(3), text: b.shopName, fh: +(height / lv).toFixed(2), col: pick(style.fascias || ['#526e75', '#9f6554'], b.id + 'f') });
  }
  if (b.cafe && cafes.length < 40) {
    const e = streetEdge(b);
    if (e && e.len >= 2) cafes.push({ x: +e.mx.toFixed(2), y: +e.my.toFixed(2), nx: +e.nx.toFixed(3), ny: +e.ny.toFixed(3), len: +e.len.toFixed(2) });
  }
  return {
    id: b.id, ring: b.ring, obb: b.obb, landmark,
    height: +height.toFixed(2), levels: lv,
    wall: pick(rs0.wall || style.wall || '#eee2ca', b.id),
    shutter: pick(rs0.shutters || style.shutters || '#5d6b66', b.id + 's'),
    roof: { type: rtype, pitch: rpitch, color: rcolor, eaves: rs0.eaves ?? roof.eaves ?? 0.35, ax: ax.map(n => +n.toFixed(4)), L: +L.toFixed(2), W: +W.toFixed(2) },
    open: b.open ? 1 : 0,
    shop: (() => {
      const mode = style.shop === undefined ? true : style.shop;
      if (mode === 'none' || mode === false) return false;
      if (mode === 'poi') return !!b.shopName || ['commercial', 'retail', 'hotel'].includes(b.type);
      return !!(b.front || ['commercial', 'retail', 'hotel'].includes(b.type));
    })(),
    bal: (rs0.balcony ?? style.balcony) === 'some' ? 1 : ['all', true].includes(rs0.balcony ?? style.balcony) ? 2 : 0,
    shopName: b.shopName || '',
    facade: rs0.facade || style.facade || 'house',
    trim: rs0.trim || style.trim || '#f6efdd',
    bayW: +(3.5 + (hash(b.id + 'w') % 5) * 0.25).toFixed(2),
    awning: pick(style.awnings || '#af7762', b.id + 'a'),
  };
});

const trees = (scene.trees || []).map(t => {
  // species: mapped where OSM maps it, else the style's local mix (a Kyoto plot
  // is maple / pine / camphor / cherry, a Ligurian one umbrella pine + cypress);
  // illustrative woodland scatter counts as unmapped.
  const raw = String(t[3] || '');
  const known = /acer|kaede|momiji|maple/i.test(raw) ? 'Maple'
    : /pinus|matsu|pine/i.test(raw) ? 'Pine'
    : /prunus|sakura|cerasus/i.test(raw) ? 'Sakura'
    : /camphora|kusu|camphor|laurel/i.test(raw) ? 'Camphor'
    : /cupressus|cryptomeria|sugi|hinoki|cypress|cedar/i.test(raw) ? 'Cypress' : '';
  const mix = style.trees || [];
  const sp = known || (mix.length ? mix[Math.abs(hash(t[0] + ',' + t[1])) % mix.length] : raw);
  return { x: t[0], y: t[1], h: t[2] || 6 + (hash(t[0] + ',' + t[1]) % 5), sp };
});

const render = {
  meta: { size: scene.meta.size, half: scene.meta.half, place: scene.meta.place || style.name },
  palette: { ground: pal.ground || '#eadfc9', water: pal.water || '#86c6cc', grass: pal.grass || '#b4d784', wood: pal.wood || '#9cc069', road: pal.road || '#b8aeb2', pavement: pal.pavement || '#ebdfc8', slab: pal.slab || '#d8c5a3' },
  paletteDusk: style.paletteDusk || { ground: '#e0d6c2', water: '#5f93a0', grass: '#8fb56a', wood: '#7ba05a', road: '#a89e94', pavement: '#d6c9ae', slab: '#c4ad87' },
  lamp: style.lamp || {},
  cafesCfg: style.cafes || {},
  season: style.season || 'summer',
  seasons: style.seasons || [style.season || 'summer'],
  open: style.shutterOpen ?? 0.55,
  roofTex: (style.roof || {}).tex || null,
  chimneys: (style.roof || {}).chimneys !== false,
  roofRidge: (style.roof || {}).ridgeCap || null,
  buildings,
  water: scene.water || [],
  roads: scene.roads || [],
  lawns: (scene.lawns || []).map(l => ({ kind: l.kind || 'grass', poly: (l.r || [])[0] })).filter(l => l.poly),
  trees,
  boats: scene.boats || [],
  quays: scene.quays || [],
  notes: style.notes || [],
  credits: style.credits || [],
  pois: scene.pois || [],
  signs,
  cafes,
  paving: style.paving || { style: 'tiles', size: 0.6, colour: '#c6baa7' },
  wx: style.wx || ['none', 'rain'],
  views: style.views || [],
  view0: style.view0 || '',
  elev: scene.elev || null,
};
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(render));
if (heightDisagree.length) console.warn(`? mapped height disagrees with mapped levels on ${heightDisagree.length} building(s) — trusting height: ${heightDisagree.slice(0, 3).join('; ')}${heightDisagree.length > 3 ? '…' : ''}`);
const lm = buildings.filter(b => b.landmark);
console.log(`Render: ${buildings.length} buildings${lm.length ? `, ${lm.length} landmark(s): ${[...new Set(lm.map(b => b.landmark))].join('/')}` : ''}, ${render.roads.length} roads, ${trees.length} trees, ${render.water.length} water, ${render.boats.length} boats · style "${style.name}" → ${out}`);
