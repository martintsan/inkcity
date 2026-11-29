#!/usr/bin/env node
/**
 * scripts/publish.mjs — bundle the inkcity engine + scene into one self-contained HTML.
 *   node scripts/publish.mjs --data work/render.json --out dist/index.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const dataPath = opt('data', 'work/render.json');
const outPath = opt('out', 'dist/index.html');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

const entry = path.join(path.dirname(new URL(import.meta.url).pathname), '../viewer/entry.mjs');
const result = await build({ entryPoints: [entry], bundle: true, format: 'iife', write: false, minify: true, target: 'es2020', legalComments: 'none', logLevel: 'silent' });
const js = result.outputFiles[0].text;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>${esc(data.meta.place || 'Ink City')} — Ink City</title>
<style>
  :root{--ink:#2a2620;--paper:#f4f1ec;--accent:#b8483b;}
  *{box-sizing:border-box;margin:0;}
  html,body{height:100%;overflow:hidden;font:14px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:var(--ink);}
  body{background:var(--paper);background-image:radial-gradient(#d8d2c6 1px,transparent 1px);background-size:22px 22px;}
  body.dusk{background:#e5dcc9;background-image:radial-gradient(#c9c0ae 1px,transparent 1px);}
  #gl{position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab;}
  #gl:active{cursor:grabbing;}
  .panel{position:fixed;z-index:2;background:rgba(244,241,236,.88);backdrop-filter:blur(8px);border:1px solid #d8d2c6;border-radius:12px;}
  #head{top:16px;left:16px;padding:14px 18px;max-width:min(400px,calc(100vw - 32px));}
  #head .region{color:var(--accent);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;}
  #head h1{font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:600;letter-spacing:-.01em;margin-top:2px;}
  #status{font-size:11px;color:#8a8278;margin-top:6px;font-variant-numeric:tabular-nums;}
  #foot{bottom:14px;left:16px;right:16px;padding:9px 14px;font-size:11px;color:#6a6258;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;}
  #foot a{color:var(--accent);text-decoration:none;}
  #b-about{display:none;font:inherit;color:var(--accent);background:none;border:0;cursor:pointer;padding:0 8px 0 0;text-decoration:underline;margin-right:10px;border-right:1px solid #d8d2c6;}
  dialog{border:1px solid #d8d2c6;border-radius:14px;background:#f6f2ea;color:var(--ink);max-width:min(480px,90vw);padding:0;}
  dialog::backdrop{background:rgba(60,50,40,.28)}
  #dlg-head{display:flex;justify-content:space-between;align-items:center;padding:15px 18px 6px;font-weight:600;font-family:Georgia,serif;font-size:17px;}
  #dlg-x{border:0;background:none;font-size:15px;cursor:pointer;color:#8a8278}
  #dlg-body{padding:0 18px 18px;font-size:13px;line-height:1.55}
  #dlg-body h3{margin:14px 0 3px;font-size:13px}
  #dlg-body a{color:var(--accent)}
  #hint{position:fixed;bottom:60px;left:50%;transform:translateX(-50%);z-index:2;font-size:12px;color:#6a6258;background:rgba(244,241,236,.85);padding:5px 12px;border-radius:20px;border:1px solid #d8d2c6;transition:opacity 1s;}
  #tools{top:16px;right:16px;padding:8px;display:flex;gap:6px;}
  #tools button{font:12px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:var(--ink);background:transparent;border:1px solid #d8d2c6;border-radius:8px;padding:6px 10px;cursor:pointer;}
  #tools button:hover{border-color:#b8b2a6;}
  #tools button.on{background:var(--ink);color:var(--paper);border-color:var(--ink);}
</style></head><body>
<canvas id="gl"></canvas>
<div id="head" class="panel"><div class="region" id="region"></div><h1 id="title"></h1><div id="status"></div></div>
<div id="tools" class="panel"><button id="b-png" title="Export a PNG of the current view"></button><button id="b-spin" title="Auto-rotate"></button><button id="b-labels" title="Street and place labels"></button><button id="b-dusk" title="Dusk light"></button><button id="b-view" title="Named views" style="display:none"></button><button id="b-wx" title="Weather" style="display:none"></button><button id="b-season" title="Season" style="display:none"></button></div>
<div id="hint"></div>
<div id="foot" class="panel"><span id="foot1"></span><span><button id="b-about"></button><span id="foot2"></span></span></div>
<dialog id="dlg"><div id="dlg-head"><span id="dlg-title">Notes</span><button id="dlg-x" title="close">✕</button></div><div id="dlg-body"></div></dialog>
<script>window.addEventListener('error',e=>{var s=document.getElementById('status');if(s)s.textContent='ERR: '+(e.message||'')+' :'+e.lineno;document.title='ERR '+(e.message||'');});window.__DATA__=${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script>${js}</script>
<script>setTimeout(()=>{const h=document.getElementById('hint');if(h)h.style.opacity='0';},6000);</script>
</body></html>`;
fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, html);
console.log(`Published ${outPath} (${(html.length / 1e6).toFixed(2)} MB)`);
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
