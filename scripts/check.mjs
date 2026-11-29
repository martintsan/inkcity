#!/usr/bin/env node
/**
 * scripts/check.mjs — screenshot a published page with headless Chrome, so the
 * agent (or you) can compare the render against photos of the place.
 *
 *   node scripts/check.mjs [--page dist/index.html] [--out work/check.png] [--size 1280x800]
 *   node scripts/check.mjs --params "dusk=1&season=autumn"     # any page URL params
 *
 * Set CHROME_PATH to point at a Chrome/Chromium binary if it is not in the
 * usual places. Without a browser, open the page yourself — the check is optional.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const page = opt('page', 'dist/index.html');
const out = opt('out', 'work/check.png');
const [w, h] = opt('size', '1280x800').split('x').map(Number);
const params = opt('params', '');

const candidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const chrome = candidates.find(c => fs.existsSync(c));
if (!chrome) {
  console.error('No Chrome/Chromium found. Set CHROME_PATH, or open the page yourself.');
  process.exit(1);
}
if (!fs.existsSync(page)) { console.error(`No page at ${page} — run publish first.`); process.exit(1); }

fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
execFileSync(chrome, [
  '--headless=new', '--enable-unsafe-swiftshader', '--hide-scrollbars',
  `--screenshot=${path.resolve(out)}`, `--window-size=${w},${h}`,
  '--virtual-time-budget=9000',
  'file://' + path.resolve(page) + '?still=1' + (params ? '&' + params : ''),
], { stdio: ['ignore', 'ignore', 'ignore'] });
console.log(`Check: ${out} (${(fs.statSync(out).size / 1e3).toFixed(0)} KB, ${w}x${h}${params ? ', ' + params : ''})`);
