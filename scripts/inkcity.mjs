#!/usr/bin/env node
/**
 * scripts/inkcity.mjs — the whole pipeline in one command:
 *   fetch → prep → build → publish → check
 *
 *   node scripts/inkcity.mjs --place "Portofino, Liguria" --size 230 --style ligurian
 *   node scripts/inkcity.mjs --lat 44.3031 --lon 9.2095 --size 230 --style ligurian --place "Portofino"
 *   node scripts/inkcity.mjs --skip-fetch --style kyoto        # reuse work/osm.json
 *
 * Outputs: work/osm.json, work/scene.json, work/render.json, dist/index.html,
 * work/check.png. --no-check skips the screenshot; --skip-fetch reuses the
 * existing OSM extract (offline rebuilds); --work DIR keeps several places side
 * by side (work/gion, work/paris, …); --params passes page URL params to the
 * screenshot (e.g. "dusk=1&season=autumn").
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const has = k => argv.includes('--' + k);
const here = path.dirname(fileURLToPath(import.meta.url));
const run = (script, args, soft = false) => {
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { stdio: 'inherit' });
  if (r.status !== 0) {
    if (soft) { console.log(`${script} unavailable — continuing without it.`); return false; }
    console.error(`\n${script} failed (exit ${r.status}).`); process.exit(r.status || 1);
  }
  return true;
};

const size = opt('size', '230');
const style = opt('style', 'default');
const place = opt('place', '');
const wd = opt('work', 'work').replace(/\/+$/, '');   // one folder per place
const osm = opt('osm', `${wd}/osm.json`);
const scene = opt('scene', `${wd}/scene.json`);
const render = opt('render', `${wd}/render.json`);
const elev = opt('elev', `${wd}/elev.json`);
const page = opt('out', 'dist/index.html');

if (!has('skip-fetch')) {
  const fa = ['--size', size, '--out', osm];
  if (place) fa.push('--place', place);
  const lat = opt('lat', ''), lon = opt('lon', '');
  if (lat && lon) fa.push('--lat', lat, '--lon', lon);
  else if (!place) { console.error('Give --place, or --lat and --lon (or --skip-fetch).'); process.exit(1); }
  run('fetch.mjs', fa);
  if (!has('no-terrain')) run('terrain.mjs', ['--osm', osm, '--out', elev], true);
}
const pa = ['--osm', osm, '--out', scene, '--size', size, '--elev', elev];
if (place) pa.push('--place', place);
run('prep.mjs', pa);
run('build.mjs', ['--scene', scene, '--style', style, '--out', render]);
run('publish.mjs', ['--data', render, '--out', page]);
if (!has('no-check')) run('check.mjs', ['--page', page, '--out', opt('check-out', `${wd}/check.png`), '--params', opt('params', '')]);
console.log(`\nDone: ${page}${has('no-check') ? '' : ' + ' + opt('check-out', `${wd}/check.png`)}`);
