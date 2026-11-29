/**
 * viewer/entry.mjs — the inkcity engine. three.js with a real depth buffer (no
 * painter-sort artefacts), a 3-band toon shader + ink outlines reproducing the
 * hand-drawn isometric look: warm paper, flat colour, fine ink. Isometric
 * orthographic camera; orbit/zoom; research-driven local colourways.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DATA = window.__DATA__;
const INK = 0x231e16;
const PAPER = DATA.palette.ground;
const STILL = new URLSearchParams(location.search).has('still'); // frozen time for deterministic exports
let statsDone = false;

/* elevation grid (scripts/terrain.mjs); flat when absent.
 * Plateau towns (Gion sits at ~53 m a.s.l.) must not float 53 m above the
 * slab: anchor the grid's lowest point to 0 when the terrain never reaches
 * sea level, and keep 0 = sea level where it does (Portofino). */
const ELEV = DATA.elev || null;
let ELEV0 = 0;
if (ELEV) {
  let mn = 1e9;
  for (const row of ELEV.grid) for (const v of row) if (v < mn) mn = v;
  if (mn > 0) ELEV0 = mn;
}
function elevAt(x, y) {
  if (!ELEV) return 0;
  const { half: gh, step, grid } = ELEV;
  const fx = Math.max(0, Math.min(grid[0].length - 1.001, (x + gh) / step));
  const fy = Math.max(0, Math.min(grid.length - 1.001, (y + gh) / step));
  const ix = Math.floor(fx), iy = Math.floor(fy), rx = fx - ix, ry = fy - iy;
  return grid[iy][ix] * (1 - rx) * (1 - ry) + grid[iy][ix + 1] * rx * (1 - ry)
    + grid[iy + 1][ix] * (1 - rx) * ry + grid[iy + 1][ix + 1] * rx * ry - ELEV0;
}

/* ---- renderer / scene / camera ------------------------------------------ */
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setClearColor(0x000000, 0); // transparent: the paper + dot grid is CSS behind
const scene = new THREE.Scene();

const half = DATA.meta.half;
const aspect = innerWidth / innerHeight;
const frustum = half * 1.5;
const camera = new THREE.OrthographicCamera(-frustum * aspect, frustum * aspect, frustum, -frustum, 0.1, 4000);
const D = half * 2.6;
camera.position.set(D, D * 0.95, D); // iso: from (+x,+y,+z) like the kit's front-left-top
camera.lookAt(0, 0, 0);

const controls = new OrbitControls(camera, canvas);
let camFromHash = false;
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.enablePan = false;
/* The facade detail is authored to keep paying off as you come in closer, so the
 * lens opens as far as a single city block fills the screen (the plot is ~230 m
 * across, so z=14 is roughly "stand in the street"). */
controls.minZoom = 0.5; controls.maxZoom = 14;
controls.maxPolarAngle = Math.PI * 0.49;
controls.zoomToCursor = true; // wheel/pinch zoom anchors under the mouse
{
  // restore camera from the URL hash (after controls exist so the target sticks)
  const m = location.hash.match(/p=([-0-9.,]+)&z=([0-9.]+)/);
  if (m) {
    camFromHash = true;
    const [x, y, z] = m[1].split(',').map(Number);
    if ([x, y, z].every(Number.isFinite)) camera.position.set(x, y, z);
    const z2 = parseFloat(m[2]);
    if (Number.isFinite(z2) && z2 > 0) { camera.zoom = z2; camera.updateProjectionMatrix(); }
    const mt = location.hash.match(/t=([-0-9.]+),([-0-9.]+)/);
    if (mt) { const tx = +mt[1], tz = +mt[2]; if (Number.isFinite(tx) && Number.isFinite(tz)) controls.target.set(tx, elevAt(tx, tz), tz); }
  }
}

/* ---- light + toon ramp -------------------------------------------------- */
const ambient = new THREE.AmbientLight(0xffffff, 0.55);
scene.add(ambient);
const sun = new THREE.DirectionalLight(0xfff4e0, 1.15);
sun.position.set(120, 200, 80);
scene.add(sun);

const ramp = new Uint8Array([110, 175, 255]); // 3 flat bands, like the kit's tone() l/m/d
const gradientMap = new THREE.DataTexture(ramp, 3, 1, THREE.RedFormat);
gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
gradientMap.needsUpdate = true;
const toon = (color) => wash(new THREE.MeshToonMaterial({ color, gradientMap }));

/* colour-wash finish: two-scale mottling + per-pixel grain on every fill, the
 * way a paper wash never dries perfectly flat */
function wash(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWp;
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float mot = 0.5*vn(vWp.xz*0.25) + 0.5*vn(vWp.xz*1.4);
diffuseColor.rgb *= 0.95 + 0.07*mot + 0.02*(h21(gl_FragCoord.xy)-0.5);`);
  };
  return mat;
}

/* ---- contact shadows: a soft radial stamp under every small object -------
 * An ellipse of shade at each foot is what keeps people, cars, tables and
 * bollards from floating. Static ones merge into one instanced
 * mesh; movers carry their own and follow in their tick. */
const shadowTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d');
  const g = cx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.4)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = g; cx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
})();
const shadowGeo = new THREE.PlaneGeometry(1, 1); shadowGeo.rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x4a3d28, transparent: true, opacity: 0.4, depthWrite: false });
const contacts = [];   // {x, y, sx, sz} collected by the street-furniture blocks

/* palette-role materials swap to the dusk palette on toggle */
const duskSwap = [], duskUniforms = [], reflectors = [];
const SEASONS = (DATA.seasons && DATA.seasons.length && DATA.seasons) || [DATA.season || 'summer'];
let season = new URLSearchParams(location.search).get('season') || DATA.season || SEASONS[0];
let wxMode = new URLSearchParams(location.search).get('wx') === 'rain' ? 'rain' : 'none';
let tween = null;
function palMat(role, color, winterK = 0) {
  const m = toon(color);
  const d = DATA.paletteDusk || {};
  const dc = role === 'walk' ? new THREE.Color(d.pavement || color).multiplyScalar(0.9) : new THREE.Color(d[role] || color);
  duskSwap.push({ m, day: new THREE.Color(color), dusk: dc, winterK });
  return m;
}

/* Procedural facade: 3-band toon walls + window grids, shutters and a ground-floor
 * shopfront. Walls are built one quad per footprint edge with uv.x = bay index
 * along that edge, so windows align per face and are never cut at corners.
 * All buildings merge into ONE geometry; per-building colours ride as vertex
 * attributes, so the whole village is a single draw call (+ one ink shell). */
const FACADE_VS = `
  attribute vec3 aWall, aShutter, aAwning, aTrim;
  attribute float aShop, aSeed, aType, aBay, aNb, aLv, aBal;
  varying vec3 vN, vWall, vShutter, vAwning, vTrim, vWp;
  varying vec2 vUv; varying float vShop, vSeed, vType, vBay, vNb, vLv, vBal;
  void main(){
    vN = normalize(mat3(modelMatrix) * normal); vUv = uv;
    vWall = aWall; vShutter = aShutter; vAwning = aAwning; vTrim = aTrim;
    vShop = aShop; vSeed = aSeed; vType = aType; vBay = aBay; vNb = aNb; vLv = aLv; vBal = aBal;
    vec4 w = modelMatrix * vec4(position, 1.0); vWp = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FACADE_FS = `
  precision highp float;
  varying vec3 vN, vWall, vShutter, vAwning, vTrim, vWp;
  varying vec2 vUv; varying float vShop, vSeed, vType, vBay, vNb, vLv, vBal;
  uniform vec3 glass, ink, lightDir;
  uniform float dusk, open;
  vec3 band(vec3 c, float d){ return d>0.25 ? c : (d>-0.15 ? c*0.82 : c*0.6); }
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  /* one glass pane, q in [0,1]^2 inside the glazing rect.
   * Every proportion here comes from how a window is actually built: a storey is
   * ~3 m with the sill ~1 m up and the head ~2.3 m (which is what the caller's
   * 0.30–0.80 band means); a glazing bar is a ~45 mm timber on a ~1.2 m
   * casement ≈ 0.037 of the pane, a transom ≈ 0.05; on a Ligurian casement the
   * upper light is the smaller one, so the transom sits under the middle
   * (0.42), or over it (0.62) where a bay is divided the other way; a roller
   * blind (tenda) descends from the head, typically a third or three-quarters
   * down; curtains drawn from the centre leave a valance plus two side panels.
   * Cloth and stone colours are the building's own awning / trim attributes, so
   * each style keeps its palette. The fine factor gates thin layers by
   * distance, so none of it has to survive being seen from far away. */
  vec3 pane(vec2 q, float d, float h, float lit, float fine){
    float tint = hash(h * 5.3 + 6.7);   // glass soot / sky tint
    float way  = hash(h * 3.7 + 1.1);   // which way the bay is divided
    float wear = hash(h * 9.1 + 2.3);   // blind / curtain state
    vec3 glz = glass * (0.86 + 0.28 * tint) + vec3(0.012, 0.02, 0.03) * (1.0 - tint);
    float split = way < 0.5 ? 0.42 : 0.62;
    vec3 c = glz;
    c = mix(c, mix(glz, vec3(0.80, 0.87, 0.86), 0.5), step(split, q.y) * 0.6);
    c *= 1.0 - 0.25 * smoothstep(0.84, 1.0, q.y);        // head of the reveal stays dark
    if(lit > 0.5){
      c = mix(vec3(1.0, 0.72, 0.35), vec3(1.0, 0.85, 0.55), tint);
      if(wear < 0.3) c *= 0.88;                          // a half-drawn blind dims it
    } else if(wear > 0.80){
      float drop = wear > 0.93 ? 1.0 : (wear > 0.86 ? 0.75 : 0.35);
      if(q.y > 1.0 - drop) c = mix(band(vAwning, d), glz, 0.3);
    } else if(wear < 0.28){
      float panel = 0.14 + 0.10 * hash(h * 7.7);
      if(q.y > 0.82 || q.x < panel || q.x > 1.0 - panel)
        c = mix(band(vTrim, d) * 1.06 + vec3(0.02), glz, 0.35);
    }
    if(dusk > 0.5 && lit < 0.5) c *= 0.5;                // unlit rooms go dark
    float bar = max(1.0 - smoothstep(0.018, 0.037, abs(q.x - 0.5)),
                    1.0 - smoothstep(0.016, 0.05, abs(q.y - split)));
    if(way > 0.66) bar = max(bar, 1.0 - smoothstep(0.014, 0.04, abs(q.y - 0.85)));
    return mix(c, vTrim, bar * fine * 0.9);
  }
  /* ground-floor shopfront: display glass (a warm shelf line low down), a
   * striped awning with a valance shadow; some shops stay dark at dusk */
  vec3 shopFront(vec2 f, float d, float fine, float hs){
    vec3 c = band(vWall, d);
    if(f.y > 0.15 && f.y < 0.7 && f.x > 0.08 && f.x < 0.92){
      vec2 q = vec2((f.x - 0.08) / 0.84, (f.y - 0.15) / 0.55);
      c = pane(q, d, hs * 3.1, dusk > 0.5 && hs < 0.55 ? 1.0 : 0.0, fine);
      if(dusk < 0.5 && q.y < 0.2) c = mix(c, band(vAwning, d), 0.3);
    }
    if(f.y > 0.72 && f.y < 0.9){
      c = band(vAwning, d);
      c = mix(c, band(vAwning, d) * 1.18 + vec3(0.04), step(0.5, fract(f.x * 6.0)) * 0.5);
      if(f.y < 0.745) c *= 0.85;
    }
    return c;
  }
  void main(){
    vec3 n = normalize(vN);
    float d = dot(n, normalize(lightDir));
    vec3 col = band(vWall, d);
    float fine = 1.0 - smoothstep(0.025, 0.07, fwidth(vUv.x) + fwidth(vUv.y));
    if(abs(n.y) < 0.5){
      if(vType > 1.5 && vType < 2.5){
        // brick: faint running-bond mortar shading over the whole wall. The
        // 0.35 m course is under a pixel from far off, so it fades rather than
        // moirés into a grey wash.
        float row = floor(vWp.y / 0.35);
        vec2 bp = vec2(mod(vWp.x + vWp.z + mod(row, 2.0) * 0.45, 0.9), mod(vWp.y, 0.35));
        float brickVis = 1.0 - smoothstep(0.06, 0.22, fwidth(vWp.y) + fwidth(vWp.x + vWp.z));
        if(bp.x < 0.07 || bp.y < 0.055) col *= 1.0 - 0.1 * brickVis;
      }
      float fu = fract(vUv.x);
      float fv = fract(vUv.y);
      float fl = floor(vUv.y);
      float h = hash(floor(vUv.x) + fl * 57.0 + vSeed * 78.233);
      if(vType > 4.5){
        // Kyoto machiya: 虫籠窓 on the upper storey (plastered 塗屋 on about half,
        // smoked timber 千本格子 on the rest), 格子 lattice and a 見世 shopfront
        // with a のれん band below, dark frame boards at every bay joint.
        bool top = vLv > 1.5 && fl >= vLv - 1.001;
        bool ground = fl < 0.5;
        float q = fract(fu);
        if(fu < 0.07 || fu > 0.93 || fv < 0.08 || fv > 0.94) col = band(vShutter, d) * 0.92;
        if(top){
          bool pale = vSeed > 0.68;         // 塗屋-style plastered upper storey on a minority
          col = band(pale ? vTrim : vWall, d);
          float mw = step(0.20, q) * step(q, 0.42) + step(0.58, q) * step(q, 0.80);
          if(mw > 0.5 && fv > 0.3 && fv < 0.78){
            col = band(vShutter, d) * 0.72;                       // the recess
            col = mix(col, band(vShutter, d), step(0.5, fract(q * 22.0)) * 0.9 * fine);  // 竪格子
          }
          if(!pale && fu > 0.07 && fu < 0.93)
            col = mix(col, band(vShutter, d), step(0.5, fract(q * 12.0)) * 0.6 * fine);
        } else if(ground && vShop > 0.5){
          float hs = hash(floor(vUv.x) * 3.7 + vSeed * 91.0);
          col = band(vWall, d);
          if(fu > 0.10 && fu < 0.90 && fv > 0.12 && fv < 0.76){
            col = pane(vec2((fu - 0.10) / 0.80, (fv - 0.12) / 0.64), d, hs * 3.1, dusk > 0.5 && hs < 0.5 ? 1.0 : 0.0, fine);
            col = mix(col, band(vShutter, d), step(0.5, fract(fu * 11.0)) * 0.5 * fine); // 格子 over the glass
          }
          if(fv > 0.78 && fv < 0.93){                                            // のれん, split into panels
            col = band(vAwning, d);
            if(fract(fu * 3.0) < 0.05) col *= 0.78;
          }
        } else {
          col = band(vWall, d);
          if(fu > 0.10 && fu < 0.90 && fv > 0.14 && fv < 0.88){
            bool lit = dusk > 0.5 && h < 0.3;
            col = lit ? mix(vec3(1.0,0.74,0.4), band(vWall, d), 0.4) : band(vWall, d) * 0.72;
            col = mix(col, band(vShutter, d), step(0.5, fract(fu * 11.0)) * 0.8 * fine);
          }
        }
      } else if(vType > 3.5){
        // office: ribbon glazing over spandrel bands, sky reflection high in
        // each pane, per-bay light at dusk instead of a uniformly lit slab
        if(fv > 0.15 && fv < 0.85){
          float ho = hash(floor(vUv.x) * 1.3 + fl * 7.0 + vSeed * 41.0);
          vec3 g = mix(band(glass, d), vec3(0.82, 0.88, 0.87), 0.35 * smoothstep(0.45, 0.85, fv));
          col = dusk > 0.5 ? (ho < 0.5 ? mix(vec3(1.0,0.82,0.5), vec3(0.95,0.88,0.66), ho*2.0) : g*0.5) : g;
          if(fract(vUv.x) < 0.05 || fract(vUv.x) > 0.95) col = mix(col, ink, 0.45);
          col = mix(col, ink, (1.0 - smoothstep(0.01, 0.03, abs(fract(vUv.x * 2.0) - 0.5))) * 0.25 * fine);
        } else {
          col = band(vWall, d) * 0.88;
        }
      } else if(vType > 2.5){
        // plain civic / chapel wall: bare, floor lines only (below)
      } else if(vType > 0.5 && vType < 1.5){
        // painted Ligurian: narrow windows, painted surrounds, quoins,
        // louvred shutters (a share open), cornice + string course
        bool quoin = vNb > 0.5 && (vUv.x < 0.16 || vUv.x > vNb - 0.16) && fract(vUv.y) < 0.5;
        if(quoin) col = band(vTrim, d) * 0.92;
        if(vUv.y > vLv - 0.14) col = band(vTrim, d);
        if(fv < 0.05) col = mix(col, band(vTrim, d), 0.6);
        if(fl < 0.5 && fv < 0.06) col = mix(col, vec3(0.45, 0.44, 0.42), 0.22);   // plinth
        bool win = fu > 0.38 && fu < 0.62 && fv > 0.32 && fv < 0.80;
        bool sur = fu > 0.30 && fu < 0.70 && fv > 0.24 && fv < 0.88 && !win;
        if(sur) col = band(vTrim, d);
        bool closed = h >= open;
        float slat = mix(0.0, step(0.5, fract(fv * 16.0)), fine * fine);   // louvres only near up
        if(closed && fu > 0.34 && fu < 0.66 && fv > 0.30 && fv < 0.82){
          col = band(vShutter, d) * mix(1.0, 0.82, slat);
        } else {
          // dark recess, then the sash, then the glass in front of both
          if(fu > 0.33 && fu < 0.67 && fv > 0.27 && fv < 0.85) col = mix(band(vWall, d), ink, 0.5);
          if(fu > 0.36 && fu < 0.64 && fv > 0.30 && fv < 0.82) col = band(h < 0.25 ? vShutter : vTrim, d);
          if(win) col = pane(vec2((fu - 0.38) / 0.24, (fv - 0.32) / 0.48), d, h, dusk > 0.5 && h < 0.42 ? 1.0 : 0.0, fine);
          bool op = !closed && (fu > 0.28 && fu < 0.36 || fu > 0.64 && fu < 0.72) && fv > 0.30 && fv < 0.82;
          if(op) col = band(vShutter, d) * mix(1.0, 0.82, slat);
        }
        // stone sill + its shadow, painted lintel above
        if(fu > 0.28 && fu < 0.72 && fv > 0.23 && fv < 0.255) col *= 0.72;
        if(fu > 0.30 && fu < 0.70 && fv > 0.255 && fv < 0.285) col = band(mix(vTrim, vec3(0.55,0.53,0.5), 0.3), d);
        if(fu > 0.30 && fu < 0.70 && fv > 0.84 && fv < 0.885) col = band(mix(vWall, vTrim, 0.5), d) * 0.95;
        // flower box on a few upper sills — the Ligurian signature (near detail)
        if(fine > 0.6 && fl >= 1.0 && hash(h * 17.3) < 0.16 && fu > 0.30 && fu < 0.70){
          if(fv > 0.19 && fv < 0.245) col = band(vec3(0.62, 0.36, 0.26), d);
          if(fv > 0.24 && fv < 0.285){
            col = band(vec3(0.3, 0.48, 0.26), d);
            float flw = h21(floor(vec2(fu, fv) * vec2(70.0, 110.0)));
            if(flw > 0.72) col = flw > 0.86 ? vec3(0.9, 0.45, 0.4) : vec3(0.95, 0.85, 0.6);
          }
        }
        if(fl < 0.5 && vShop > 0.5){
          float hs = hash(floor(vUv.x) * 3.7 + vSeed * 91.0);
          col = shopFront(vec2(fu, fv), d, fine, hs);
        }
      } else if(fl < 0.5 && vShop > 0.5){
        // ground-floor shopfront: display glass + striped awning
        float hs = hash(floor(vUv.x) * 3.7 + vSeed * 91.0);
        col = shopFront(vec2(fu, fv), d, fine, hs);
      } else {
        if(fl < 0.5 && fv < 0.06) col = mix(col, vec3(0.45, 0.44, 0.42), 0.22);   // plinth
        // the middle bay of the ground floor carries the front door: casing,
        // two raised panels, a fanlight, brass knob and a stone step
        bool doorBay = fl < 0.5 && vNb > 1.5 && floor(vUv.x) == floor(vNb * 0.5);
        if(doorBay){
          float hd = hash(vSeed * 13.7);
          vec3 doorC = mix(vShutter, hd < 0.33 ? vec3(0.16,0.26,0.2) : (hd < 0.66 ? vec3(0.35,0.16,0.12) : vec3(0.15,0.2,0.3)), 0.55);
          if(fu > 0.30 && fu < 0.70 && fv > 0.02 && fv < 0.86) col = band(vTrim, d);
          if(fu > 0.34 && fu < 0.66 && fv > 0.05 && fv < 0.82) col = band(doorC, d);
          bool p1 = fu > 0.39 && fu < 0.61 && fv > 0.12 && fv < 0.40;
          bool p2 = fu > 0.39 && fu < 0.61 && fv > 0.47 && fv < 0.72;
          if(p1 || p2){
            col = band(doorC, d) * 0.8;
            if(fu > 0.41 && fu < 0.59 && ((fv > 0.15 && fv < 0.37) || (fv > 0.50 && fv < 0.69))) col = band(doorC, d) * 0.92;
            if((fv > 0.385 && fv < 0.40) || (fv > 0.705 && fv < 0.72)) col = mix(col, vec3(1.0,0.95,0.85), 0.25);
          }
          if(fu > 0.36 && fu < 0.64 && fv > 0.76 && fv < 0.82) col = band(glass, d);
          if(fu > 0.585 && fu < 0.615 && fv > 0.42 && fv < 0.45) col = vec3(0.81, 0.67, 0.45);
          if(fu > 0.28 && fu < 0.72 && fv < 0.045) col = band(vec3(0.72, 0.69, 0.63), d);
          if(hd > 0.5 && fu > 0.26 && fu < 0.74 && fv > 0.86 && fv < 0.92) col = band(vTrim, d) * 0.9;
        } else {
          // residential window: dark reveal → sash → glass → sill + lintel,
          // louvred shutters flanking; a share get a flower box or iron guard
          bool win = fu > 0.33 && fu < 0.67 && fv > 0.35 && fv < 0.79;
          if(fu > 0.27 && fu < 0.73 && fv > 0.285 && fv < 0.85) col = mix(band(vWall, d), ink, 0.5);
          if(fu > 0.30 && fu < 0.70 && fv > 0.32 && fv < 0.82) col = band(h < 0.25 ? vShutter : vTrim, d);
          if(win) col = pane(vec2((fu - 0.33) / 0.34, (fv - 0.35) / 0.44), d, h, dusk > 0.5 && h < 0.42 ? 1.0 : 0.0, fine);
          if(win && fv < 0.52 && hash(h * 23.1) < 0.1 && fract(fu * 16.0) < 0.16) col = mix(col, ink, 0.55 * fine);
          bool shut = (fu > 0.14 && fu < 0.30 || fu > 0.70 && fu < 0.86) && fv > 0.32 && fv < 0.82;
          if(shut){
            col = band(vShutter, d) * mix(1.0, 0.82, mix(0.0, step(0.5, fract(fv * 16.0)), fine * fine));
            if(fv > 0.565 && fv < 0.585) col *= 0.8;                     // mid rail
          }
          if(fu > 0.28 && fu < 0.72 && fv > 0.265 && fv < 0.295) col *= 0.72;      // sill shade
          if(fu > 0.27 && fu < 0.73 && fv > 0.295 && fv < 0.32) col = band(mix(vTrim, vec3(0.55,0.53,0.5), 0.3), d);
          if(fu > 0.27 && fu < 0.73 && fv > 0.84 && fv < 0.895) col = band(mix(vWall, vTrim, 0.5), d) * 0.95;
          if(hash(h * 11.9) < 0.3 && fine > 0.6 && fu > 0.46 && fu < 0.54 && fv > 0.84 && fv < 0.915) col = band(mix(vTrim, vec3(0.55,0.53,0.5), 0.3), d); // keystone
          if(fine > 0.6 && fl >= 1.0 && hash(h * 17.3) < 0.10 && fu > 0.28 && fu < 0.72){
            if(fv > 0.22 && fv < 0.27) col = band(vec3(0.62, 0.36, 0.26), d);
            if(fv > 0.265 && fv < 0.30){
              col = band(vec3(0.3, 0.48, 0.26), d);
              float flw = h21(floor(vec2(fu, fv) * vec2(70.0, 110.0)));
              if(flw > 0.72) col = flw > 0.86 ? vec3(0.9, 0.45, 0.4) : vec3(0.95, 0.85, 0.6);
            }
          }
        }
      }
      if(fv < 0.03) col = mix(col, ink, 0.2);
      // balcony: slab + balusters under some (or all) upper-floor windows
      float hb = hash(floor(vUv.x) + fl * 31.0 + vSeed * 17.0);
      if(vBal > 0.5 && fl >= 1.0 && (vBal > 1.5 || hb < 0.4)){
        if(fv > 0.20 && fv < 0.23 && fu > 0.24 && fu < 0.76) col = band(vTrim, d);
        if(fv >= 0.23 && fv < 0.34 && fu > 0.26 && fu < 0.74){
          float bal = step(0.5, fract(fu * 22.0));
          col = mix(band(vWall, d) * 0.7, ink, bal * 0.8);
        }
      }
    }
    float mot = 0.5*vn(vWp.xz*0.25) + 0.5*vn(vWp.xz*1.4);
    col *= 0.95 + 0.07*mot + 0.02*(h21(gl_FragCoord.xy)-0.5);
    gl_FragColor = vec4(col, 1.0);
  }`;
const facadeMaterial = new THREE.ShaderMaterial({
  vertexShader: FACADE_VS, fragmentShader: FACADE_FS,
  uniforms: {
    glass: { value: new THREE.Color(0x3a4a5a) }, ink: { value: new THREE.Color(INK) },
    lightDir: { value: new THREE.Vector3(0.5, 0.8, 0.35) }, dusk: { value: 0 },
    open: { value: DATA.open ?? 0.55 },
  },
});

/* ink outline: back-face shell (crisp silhouette + edges), one line weight in
 * screen pixels for everything in the scene.
 *
 * The old shell pushed its back faces along object-space normals by a fixed
 * world thickness. That is what gives the drawing its hand-inked feel as you
 * zoom in — the line thickens with the paper — but past a point it becomes a
 * black band, and an object-space push is useless on an instanced part anyway
 * (a car body is one box scaled 3.4 × 0.64 × 1.6, so it would fatten one axis
 * and starve the other). So the push now happens in clip space, and a shell
 * takes both a world thickness and a pixel cap: below the cap it behaves
 * exactly as before, above it the line holds still instead of swelling.
 * uWorldHalf is the camera's world half-height, so it tracks zoom. */
const inkHalfH = { value: 400 };        // half the viewport in CSS px
const inkWorldHalf = { value: 200 };    // half the visible world in metres
const inkCache = new Map();
function inkMat(thickM, minPx, maxPx) {
  const key = thickM.toFixed(3) + '/' + minPx + '/' + maxPx;
  if (inkCache.has(key)) return inkCache.get(key);
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: thickM }, uMin: { value: minPx }, uMax: { value: maxPx }, uHalfH: inkHalfH, uWorldHalf: inkWorldHalf, uInk: { value: new THREE.Color(INK) } },
    vertexShader: `
      uniform float uT, uMin, uMax, uHalfH, uWorldHalf;
      float h31(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
      void main(){
        #ifdef USE_INSTANCING
          mat4 mv = modelViewMatrix * instanceMatrix;
        #else
          mat4 mv = modelViewMatrix;
        #endif
        vec4 clip = projectionMatrix * (mv * vec4(position, 1.0));
        // how edge-on the face is: a face square to the lens barely moves, so
        // only the silhouette shifts
        vec3 nv = normalize(mat3(mv) * normal);
        // One rule everywhere: the pen is a fraction of the thing it draws,
        // clamped so it stays on the paper at any zoom — a hairline from afar,
        // never a band from close.
        float w = clamp((uT / uWorldHalf) * uHalfH, uMin, uMax);
        // a per-vertex wobble keeps the line drawn rather than ruled, at a scale
        // tied to the line itself rather than to the paper
        vec2 jit = vec2(h31(position * 7.31), h31(position * 3.71 + 1.7)) - 0.5;
        clip.xy += (nv.xy * w + jit * w * 0.55) * (1.0 / uHalfH) * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: `uniform vec3 uInk; void main(){ gl_FragColor = vec4(uInk, 1.0); }`,
    side: THREE.BackSide,
  });
  inkCache.set(key, m);
  return m;
}
/* a building's pen is ~1.2 cm per metre of its own height; small objects pass
 * their own nominal size (a walker 0.05, a car 0.06, a launch 0.09) */
function shellFor(geo, thickness) {
  return new THREE.Mesh(geo, inkMat(thickness, 0, Math.max(2.6, thickness * 16)));
}
function outline(mesh, thickness = 0.18) {
  mesh.add(shellFor(mesh.geometry, thickness));
  return mesh;
}

/* ---- the same ink on instanced small objects ----------------------------
 * A crowd cannot use an object-space push at all (every instance carries its own
 * scale, so it would fatten one axis and starve another), but the screen-space
 * pen above is scale-blind: it only needs the object's nominal size to know how
 * heavy its line should be. The outline shares the source's instanceMatrix
 * attribute, so a moving figure carries its ink with no second matrix write.
 * There is deliberately no lower clamp: once an object is only a few pixels
 * wide, a line floor draws ink thicker than the thing it outlines and a lamp
 * post becomes a black bar, so below one pixel the ink simply fades out. */
function inkShell(src, sizeM, maxPx = 2.0) {
  if (!src || !src.count) return null;
  src.frustumCulled = false;   // colour and ink must be culled together, or you
  const o = new THREE.InstancedMesh(src.geometry, inkMat(sizeM, 0, maxPx), src.count);
  o.frustumCulled = false;     // get stray ink where the object vanished
  o.instanceMatrix = src.instanceMatrix;
  scene.add(o);
  return o;
}

/* scene(x,y) → three(x, up, y): shape uses (x,-y), extrude up, rotateX(-90°) */
function footprintShape(ring) {
  const s = new THREE.Shape();
  ring.forEach(([x, y], i) => i ? s.lineTo(x, -y) : s.moveTo(x, -y));
  s.closePath();
  return s;
}
function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length]; a += x0 * y1 - x1 * y0; }
  return a / 2;
}
function inPoly(p, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
/* deepest interior point of a ring (grid search) — apex for irregular roofs */
function interiorPoint(ring) {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const dSeg = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
  };
  let best = null;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = [x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * j / 10];
    if (!inPoly(p, ring)) continue;
    let d = 1e9;
    for (let k = 0; k < ring.length; k++) d = Math.min(d, dSeg(p, ring[k], ring[(k + 1) % ring.length]));
    if (!best || d > best.d) best = { p, d };
  }
  return best ? best.p : [(x0 + x1) / 2, (y0 + y1) / 2];
}
/* walls: one quad per footprint edge. uv.x counts bays along the edge (windows
 * fit the face exactly); uv.y counts storeys. Edges too short for a bay get
 * uv.x = -1 → fract = 0 → plain wall. */
function wallGeometry(b, base = 0) {
  let ring = b.ring;
  if (ringArea(ring) < 0) ring = ring.slice().reverse(); // always CCW: outward winding
  const n = ring.length;
  const levels = Math.max(1, b.levels), bayW = b.bayW || 3.8, H = b.height;
  const pos = [], nor = [], uv = [], aw = [], as = [], aa = [], ash = [], asd = [], at = [], atr = [], ab = [], an = [], al = [], abl = [];
  const cw = new THREE.Color(b.wall), cs = new THREE.Color(b.shutter), ca = new THREE.Color(b.awning);
  const ct = new THREE.Color(b.trim || '#f6efdd');
  const seed = (Math.abs(b.id) % 97) / 97;
  const ftype = ({ painted: 1, brick: 2, plain: 3, office: 4, machiya: 5 })[b.facade] || 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], c = ring[(i + 1) % n];
    const dx = c[0] - a[0], dy = c[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.25) continue;
    const nx = dy / len, ny = -dx / len;
    const nb = len < 2.2 ? 0 : Math.max(1, Math.round(len / bayW));
    const u0 = nb ? 0 : -1, u1 = nb ? nb : -1;
    const N = [nx, 0, ny];
    const push = (x, y, z, u, v) => { pos.push(x, y, z); nor.push(...N); uv.push(u, v); aw.push(cw.r, cw.g, cw.b); as.push(cs.r, cs.g, cs.b); aa.push(ca.r, ca.g, ca.b); ash.push(b.shop ? 1 : 0); asd.push(seed); at.push(ftype); atr.push(ct.r, ct.g, ct.b); ab.push(bayW); an.push(nb); al.push(levels); abl.push(b.bal || 0); };
    push(a[0], base - 2.5, a[1], u0, -1); push(a[0], base + H, a[1], u0, levels); push(c[0], base + H, c[1], u1, levels);
    push(a[0], base - 2.5, a[1], u0, -1); push(c[0], base + H, c[1], u1, levels); push(c[0], base - 2.5, c[1], u1, -1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aWall', new THREE.Float32BufferAttribute(aw, 3));
  g.setAttribute('aShutter', new THREE.Float32BufferAttribute(as, 3));
  g.setAttribute('aAwning', new THREE.Float32BufferAttribute(aa, 3));
  g.setAttribute('aShop', new THREE.Float32BufferAttribute(ash, 1));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(asd, 1));
  g.setAttribute('aType', new THREE.Float32BufferAttribute(at, 1));
  g.setAttribute('aTrim', new THREE.Float32BufferAttribute(atr, 3));
  g.setAttribute('aBay', new THREE.Float32BufferAttribute(ab, 1));
  g.setAttribute('aNb', new THREE.Float32BufferAttribute(an, 1));
  g.setAttribute('aLv', new THREE.Float32BufferAttribute(al, 1));
  g.setAttribute('aBal', new THREE.Float32BufferAttribute(abl, 1));
  return g;
}

/* ---- ground slab (the paper plot with an ink edge) ---------------------- */
{
  // soil section: thick where the terrain varies, thin on a flat plot
  let eMin = 0, eMax = 0;
  if (ELEV) for (const row of ELEV.grid) for (const v of row) { if (v < eMin) eMin = v; if (v > eMax) eMax = v; }
  const slabH = eMax - eMin > 3 ? 3 : 0.9;
  const g = new THREE.BoxGeometry(half * 2, slabH, half * 2);
  const m = new THREE.Mesh(g, palMat('slab', DATA.palette.slab));
  m.position.y = -slabH / 2;
  scene.add(outline(m, 0.25));
  // paper top, displaced by the elevation grid (flat when no terrain)
  const seg = 72;
  const tg = new THREE.PlaneGeometry(half * 2, half * 2, seg, seg);
  tg.rotateX(-Math.PI / 2);
  const pa = tg.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i);
    let y = elevAt(x, z);
    if (DATA.water.some(w => inPoly([x, z], w))) y = Math.min(y, -0.25);
    pa.setY(i, y + 0.02);
  }
  tg.computeVertexNormals();
  scene.add(new THREE.Mesh(tg, palMat('ground', PAPER, 0.75)));
  // skirt: the paper edge down to the slab, following the terrain
  const edge = [], N = 48;
  for (let i = 0; i <= N; i++) edge.push([-half + 2 * half * i / N, -half]);
  for (let i = 1; i <= N; i++) edge.push([half, -half + 2 * half * i / N]);
  for (let i = 1; i <= N; i++) edge.push([half - 2 * half * i / N, half]);
  for (let i = 1; i < N; i++) edge.push([-half, half - 2 * half * i / N]);
  const pos = [], nor = [];
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    const ya = elevAt(a[0], a[1]) + 0.02, yb = elevAt(b[0], b[1]) + 0.02;
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const q = [[a[0], ya, a[1]], [b[0], yb, b[1]], [b[0], -slabH, b[1]], [a[0], -slabH, a[1]]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...q[k]); nor.push(dz / l, 0, -dx / l); }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const skirt = new THREE.Mesh(sg, palMat('slab', DATA.palette.slab));
  skirt.material.side = THREE.DoubleSide;
  scene.add(skirt);
}

/* ---- water: shore wash + bright waterline + drifting banded reflection --- */
{
  const base = new THREE.Color(DATA.palette.water);
  const deepC = base.clone().multiplyScalar(0.84);
  const shalC = base.clone().lerp(new THREE.Color('#ffffff'), 0.55);
  const dw = new THREE.Color((DATA.paletteDusk || {}).water || DATA.palette.water);
  const tint = new THREE.Color(dw.r / (base.r || 1), dw.g / (base.g || 1), dw.b / (base.b || 1));
  for (const poly of DATA.water) {
    if (poly.length < 3) continue;
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const dEdge = p => {
      let mn = 1e9;
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i], b = poly[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
        mn = Math.min(mn, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
      }
      return mn;
    };
    const cell = 2, pos = [], col = [];
    const cbuf = new THREE.Color();
    for (let gy = y0; gy < y1; gy += cell) for (let gx = x0; gx < x1; gx += cell) {
      const cxm = gx + cell / 2, cym = gy + cell / 2;
      if (!inPoly([cxm, cym], poly)) continue;
      const d = dEdge([cxm, cym]);
      cbuf.copy(shalC).lerp(deepC, Math.min(1, d / 7));
      const q = [[gx, gy], [gx + cell, gy], [gx + cell, gy + cell], [gx, gy + cell]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], 0.12, q[k][1]); col.push(cbuf.r, cbuf.g, cbuf.b); }
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const wm = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    duskSwap.push({ m: wm, day: new THREE.Color(0xffffff), dusk: tint });
    scene.add(new THREE.Mesh(g, wm));
    // planar reflection broken into soft horizontal bands, like ripples do
    const s = new THREE.Shape();
    poly.forEach(([x, y], i) => i ? s.lineTo(x, -y) : s.moveTo(x, -y));
    s.closePath();
    const refl = new Reflector(new THREE.ShapeGeometry(s), { clipBias: 0.003, textureWidth: 1024, textureHeight: 1024, color: 0xb9d4d6 });
    refl.material.uniforms.water = { value: new THREE.Color(DATA.palette.water) };
    duskUniforms.push(refl.material.uniforms.water);
    refl.material.fragmentShader = refl.material.fragmentShader
      .replace('uniform vec3 color;', 'uniform vec3 color;\nuniform vec3 water;')
      .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );',
        'float bandv = 0.22 + 0.13 * sin( vUv.y * 150.0 );\n\tgl_FragColor = vec4( mix( water, blendOverlay( base.rgb, color ), bandv ), 1.0 );');
    refl.rotation.x = -Math.PI / 2; refl.position.y = 0.125;
    scene.add(refl);
    reflectors.push(refl);
  }
}
/* lawns + wood floors, draped over the terrain as clipped grid cells */
for (const l of DATA.lawns) {
  const poly = l.poly;
  if (!poly || poly.length < 3) continue;
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cell = 3;
  const pos = [], nor = [];
  for (let gy = y0; gy < y1; gy += cell) for (let gx = x0; gx < x1; gx += cell) {
    if (!inPoly([gx + cell / 2, gy + cell / 2], poly)) continue;
    const q = [[gx, gy], [gx + cell, gy], [gx + cell, gy + cell], [gx, gy + cell]];
    const y = q.map(p => elevAt(p[0], p[1]) + 0.06);
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], y[k], q[k][1]); nor.push(0, 1, 0); }
  }
  if (!pos.length) continue;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const m = new THREE.Mesh(g, palMat(l.kind === 'wood' ? 'wood' : 'grass', l.kind === 'wood' ? DATA.palette.wood : DATA.palette.grass, l.kind === 'wood' ? 0.55 : 0.68));
  m.material.side = THREE.DoubleSide;
  scene.add(m);
}

/* ---- roads: flat ribbons + fine ink edges; steps get tread marks --------- */
{
  const inkLine = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.45 });
  const walkCol = new THREE.Color(DATA.palette.pavement).multiplyScalar(0.9);
  const motorCol = new THREE.Color(DATA.palette.road);
  const roadPos = { motor: [], walk: [], plain: [] }, roadNor = { motor: [], walk: [], plain: [] }, linePos = [], treadPos = [];
  /* a footway's own mapped surface decides how it is drawn: a cobbled lane
   * (sett / paving_stones — 花見小路, 二寧坂) takes the style paving pattern,
   * an asphalt back street stays plain asphalt even when nobody drives on it. */
  const paveKind = r => r.kind === 'motor' ? 'motor' : r.pave === 'asphalt' ? 'plain' : 'walk';
  const jit = (p, k = 0) => (Math.sin(p[0] * 12.9898 + p[1] * 78.233 + k) * 43758.5453 % 1) * 0.08;
  const ribbon = (pts, w, yAt, kind) => {
    const yOf = p => typeof yAt === 'function' ? yAt(p) : yAt;
    const n = pts.length; if (n < 2) return;
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const dir = q => { const d = [q[1][0] - q[0][0], q[1][1] - q[0][1]]; const l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l]; };
      const d0 = i > 0 ? dir([pts[i - 1], p]) : null;
      const d1 = i < n - 1 ? dir([p, pts[i + 1]]) : null;
      let mx, my;
      if (d0 && d1) { mx = d0[0] + d1[0]; my = d0[1] + d1[1]; const l = Math.hypot(mx, my) || 1; mx /= l; my /= l; }
      else { const d = d0 || d1; mx = d[0]; my = d[1]; }
      const seg = d1 || d0;
      const nx = -my, ny = mx;
      const cos = Math.abs(nx * -seg[1] + ny * seg[0]);
      const s = Math.min(2.5, 1 / Math.max(0.4, cos)) * w / 2;
      L.push([p[0] + nx * s, p[1] + ny * s]);
      R.push([p[0] - nx * s, p[1] - ny * s]);
    }
    const pos = roadPos[kind], nor = roadNor[kind];
    for (let i = 0; i < n - 1; i++) {
      const q = [L[i], L[i + 1], R[i + 1], R[i]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], yOf(q[k]), q[k][1]); nor.push(0, 1, 0); }
    }
    for (const edge of [L, R]) for (let i = 0; i < edge.length - 1; i++) {
      linePos.push(edge[i][0] + jit(edge[i]), yOf(edge[i]) + 0.01, edge[i][1] + jit(edge[i], 7.7), edge[i + 1][0] + jit(edge[i + 1]), yOf(edge[i + 1]) + 0.01, edge[i + 1][1] + jit(edge[i + 1], 7.7));
    }
  };
  const densify = (pts, max = 4) => {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(d / max));
      for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  };
  for (const r of DATA.roads || []) {
    ribbon(densify(r.pts), r.w, p => elevAt(p[0], p[1]) + 0.035, paveKind(r));
    if (r.kind === 'steps') {
      // tread marks across the flight every ~1.1 m
      let acc = 0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        for (let t = 1.1 - acc; t < len; t += 1.1) {
          const cx = a[0] + ux * t, cy = a[1] + uy * t, hw = r.w / 2;
          const q = [[cx + nx * hw - ux * 0.09, cy + ny * hw - uy * 0.09], [cx + nx * hw + ux * 0.09, cy + ny * hw + uy * 0.09], [cx - nx * hw + ux * 0.09, cy - ny * hw + uy * 0.09], [cx - nx * hw - ux * 0.09, cy - ny * hw - uy * 0.09]];
          for (const k of [0, 1, 2, 0, 2, 3]) treadPos.push(q[k][0], elevAt(q[k][0], q[k][1]) + 0.05, q[k][1]);
        }
        acc = (acc + len) % 1.1;
      }
    }
  }
  const motorMat = palMat('road', motorCol, 0.14);
  const roadMats = { motor: motorMat, plain: motorMat, walk: palMat('walk', walkCol, 0.18) };
  // paving patterns on footways/squares: slabs running bond, ishidatami, tiles, grid
  {
    const pav = DATA.paving || { style: 'tiles', size: 0.6, colour: '#c6baa7' };
    const sz = pav.style === 'ishidatami' ? 0.45 : (pav.size || 0.6);
    const l = pav.style === 'ishidatami' ? 2.4 : pav.style === 'slabs' ? sz * 2.2 : sz;
    const stag = pav.style === 'grid' ? 0 : l / 2;
    const jc = new THREE.Color(pav.colour || '#c6baa7');
    const strength = pav.style === 'grid' ? 0.35 : 0.55;
    const glsl = `vec2 pp = vWp.xz;
float row = floor(pp.y / ${sz.toFixed(3)});
float xx = pp.x + mod(row, 2.0) * ${stag.toFixed(3)};
vec2 ff = vec2(fract(xx / ${l.toFixed(3)}), fract(pp.y / ${sz.toFixed(3)}));
float j = max(step(ff.x, 0.07), step(ff.y, 0.09));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${jc.r.toFixed(3)}, ${jc.g.toFixed(3)}, ${jc.b.toFixed(3)}), j * ${strength});`;
    const prev = roadMats.walk.onBeforeCompile;
    roadMats.walk.onBeforeCompile = (sh) => { prev(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + glsl); };
  }
  for (const kind of ['motor', 'plain', 'walk']) {
    if (!roadPos[kind].length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(roadPos[kind], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(roadNor[kind], 3));
    const m = new THREE.Mesh(g, roadMats[kind]); m.material.side = THREE.DoubleSide;
    scene.add(m);
  }
  if (linePos.length) {
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    scene.add(new THREE.LineSegments(lg, inkLine));
  }
  if (treadPos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(treadPos, 3));
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.3, side: THREE.DoubleSide })));
  }
}

/* ---- street lamps: instanced poles + heads along the streets ------------ */
{
  const lamp = DATA.lamp || {};
  const H = lamp.height || 4.6;
  const spots = [];
  for (const r of DATA.roads || []) {
    if (r.kind === 'steps') continue;
    let acc = 0, side = 1;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 1e-6) continue;
      const ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
      for (let t = 18 - acc; t < d; t += 18) {
        spots.push([a[0] + ux * t - uy * side * (r.w / 2 + 0.7), a[1] + uy * t + ux * side * (r.w / 2 + 0.7)]);
        side = -side;
      }
      acc = (acc + d) % 18;
    }
  }
  if (spots.length) {
    const dummy = new THREE.Object3D();
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 1, 6), toon(lamp.colour || '#5d6b66'), spots.length);
    const headMat = new THREE.MeshBasicMaterial({ color: lamp.head || '#f3e7c4' });
    duskSwap.push({ m: headMat, day: new THREE.Color(lamp.head || '#f3e7c4'), dusk: new THREE.Color('#ffd98a') });
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 8, 6), headMat, spots.length);
    spots.forEach(([x, y], i) => {
      const g = elevAt(x, y);
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(x, g + H / 2, y); dummy.scale.set(1, H, 1); dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, g + H + 0.15, y); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    });
    scene.add(poles); scene.add(heads);
    /* the pole takes ink; the lit head does not — a lamp glow should read as
     * light, not as an outlined object */
    inkShell(poles, 0.035, 1.4);
    for (const [x, y] of spots) contacts.push({ x, y, sx: 1.0, sz: 1.0 });
  }
}

/* ---- cafe tables + umbrellas in front of mapped cafes/bars -------------- */
{
  const cfg = DATA.cafesCfg || {};
  const umb = cfg.umbrellas || ['#f3efe4', '#2f5f8a'];
  const tables = [];
  for (const c of DATA.cafes || []) {
    const n = Math.min(3, Math.max(1, Math.floor(c.len / 4)));
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n - 0.5) * c.len * 0.7;
      tables.push([c.x - c.ny * t + c.nx * 2.0, c.y + c.nx * t + c.ny * 2.0, tables.length % umb.length, -c.ny, c.nx]);
    }
  }
  if (tables.length) {
    const dummy = new THREE.Object3D();
    const tops = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.55, 0.07, 10), toon(cfg.table || '#f1ece0'), tables.length);
    const legs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), toon('#8a6f55'), tables.length);
    const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(1.15, 0.55, 8), toon(0xffffff), tables.length);
    const upoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6), toon('#8a6f55'), tables.length);
    const chairs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.45, 0.4), toon(cfg.chair || '#8a6f55'), tables.length * 2);
    const col = new THREE.Color();
    tables.forEach(([x, y, ci, tx, ty], i) => {
      const g = elevAt(x, y);
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(x, g + 0.75, y); dummy.updateMatrix(); tops.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, g + 0.375, y); dummy.updateMatrix(); legs.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, g + 2.15, y); dummy.updateMatrix(); cones.setMatrixAt(i, dummy.matrix);
      cones.setColorAt(i, col.set(umb[ci]));
      dummy.position.set(x, g + 1.05, y); dummy.updateMatrix(); upoles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + tx * 0.85, g + 0.225, y + ty * 0.85); dummy.updateMatrix(); chairs.setMatrixAt(i * 2, dummy.matrix);
      dummy.position.set(x - tx * 0.85, g + 0.225, y - ty * 0.85); dummy.updateMatrix(); chairs.setMatrixAt(i * 2 + 1, dummy.matrix);
    });
    cones.instanceColor.needsUpdate = true;
    scene.add(tops); scene.add(legs); scene.add(cones); scene.add(upoles); scene.add(chairs);
    /* a parasol is the biggest soft shape on a pavement, so it wants the same
     * pen as a car; the small parts take a finer one so the set does not turn
     * into a black clot at street zoom */
    inkShell(cones, 0.12, 2.0);
    inkShell(tops, 0.06, 1.7);
    inkShell(chairs, 0.05, 1.5);
    inkShell(legs, 0.03, 1.1);
    inkShell(upoles, 0.03, 1.1);
    tables.forEach(([x, y]) => contacts.push({ x, y, sx: 2.7, sz: 2.7 }));
  }
}

/* ---- street life: pedestrians, cyclists and cars (instanced, moving) ---- */
let lifeTick = () => {};
let setLifeColours = () => {};
{
  const paths = [];
  for (const r of DATA.roads || []) {
    let acc = 0; const segs = [];
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 0.05) continue;
      segs.push({ a, b, d, acc }); acc += d;
    }
    if (acc > 15 && segs.length) paths.push({ id: paths.length, kind: r.kind, len: acc, segs, w: r.w });
  }
  const at = (p, s) => {
    s = ((s % p.len) + p.len) % p.len;
    let g = p.segs[p.segs.length - 1];
    for (const q of p.segs) if (s >= q.acc && s < q.acc + q.d) { g = q; break; }
    const t = (s - g.acc) / g.d;
    return { x: g.a[0] + (g.b[0] - g.a[0]) * t, y: g.a[1] + (g.b[1] - g.a[1]) * t, ux: (g.b[0] - g.a[0]) / g.d, uy: (g.b[1] - g.a[1]) / g.d };
  };
  let seed = 101; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mk = (pool, n, sp) => {
    const list = [], usable = pool.filter(p => p.len > 25);
    for (let i = 0; i < n && usable.length; i++) {
      const p = usable[Math.floor(rnd() * usable.length)];
      list.push({ p, s0: rnd() * p.len, v: (0.7 + rnd() * 0.6) * sp, dir: rnd() < 0.5 ? 1 : -1, ph: rnd() * 6.28, o: rnd() - 0.5 });
    }
    return list;
  };
  const motor = paths.filter(p => p.kind === 'motor'), walkable = paths.filter(p => p.kind !== 'motor');
  const mLen = motor.reduce((s, p) => s + p.len, 0), wLen = walkable.reduce((s, p) => s + p.len, 0);
  const cars = mk(motor, Math.min(24, Math.round(mLen / 70)), 5.5);
  const peds = mk(walkable, Math.min(90, Math.round(wLen / 26)), 1.15);
  const bikes = mk(walkable, Math.min(12, Math.round(wLen / 160)), 2.8);

  /* ---- traffic discipline ------------------------------------------------
   * Without this every car picked a random lateral offset that could be on
   * either side, and since the offset is measured to the right of *its own*
   * direction of travel, half the traffic drove in the oncoming lane and two
   * cars meeting simply passed through each other. Real rules instead:
   *
   *   - where the map says one-way, the map is obeyed (prep passes OSM's oneway
   *     through, signed by the way's own digitised direction);
   *   - otherwise a street wide enough for two cars gets one lane per direction,
   *     each driven on the right of its own heading;
   *   - a street too narrow for two cars is one-way, which is what a 3.5 m lane
   *     through a machiya block is in reality;
   *   - cars sharing a lane keep one pace and even spacing, so nobody rear-ends
   *     or gradually drives through the car in front.
   */
  const CAR_MAX_W = 1.8;                        // the widest body we draw
  const TWO_WAY_MIN = CAR_MAX_W * 2 + 0.6;      // two lanes plus a hand's width
  for (const a of cars) {
    const w = a.p.w || 5;
    const narrow = w < TWO_WAY_MIN;
    a.oneWay = !!a.p.oneway || narrow;
    if (a.p.oneway) a.dir = a.p.oneway;                       // what the map says
    else if (narrow) a.dir = a.p.id % 2 ? 1 : -1;             // stable per street
    /* metres to the right of one's own heading: a lane each way when the street
     * takes two, the middle when it only takes one */
    a.o = (a.oneWay ? 0 : Math.min((w - CAR_MAX_W) / 2, Math.max((CAR_MAX_W + 0.5) / 2, w / 4)))
      + (rnd() - 0.5) * 0.3;                                  // a little weave, still in lane
  }
  {
    const lanes = new Map();
    for (const a of cars) {
      const k = a.p.id + '/' + a.dir;
      if (!lanes.has(k)) lanes.set(k, []);
      lanes.get(k).push(a);
    }
    for (const group of lanes.values()) {
      const v = group.reduce((s, a) => s + a.v, 0) / group.length;   // one pace per lane
      group.forEach((a, k) => {
        a.v = v;
        a.s0 = (k + 0.5) * a.p.len / group.length;                   // spread, never overtaking
      });
    }
  }

  /* The four shapes a Mediterranean harbour street actually runs: a small city
   * car, a hatchback, an estate, a panel van. They differ in length, in body
   * height and in how much of the length the cabin takes — ax is the distance
   * from the middle to each axle (~0.3 of the length on a road car). */
  const SHAPES = [
    { L: 3.4, W: 1.60, bodyH: 0.64, cabL: 1.6, cabH: 0.34, cabX: -0.20, ax: 1.02 },
    { L: 3.9, W: 1.70, bodyH: 0.66, cabL: 2.0, cabH: 0.38, cabX: -0.25, ax: 1.24 },
    { L: 4.3, W: 1.75, bodyH: 0.68, cabL: 2.7, cabH: 0.34, cabX: -0.10, ax: 1.34 },
    { L: 4.2, W: 1.80, bodyH: 0.96, cabL: 2.3, cabH: 0.54, cabX: 0.35, ax: 1.36 },
  ];
  cars.forEach(c => { c.M = SHAPES[Math.floor(rnd() * SHAPES.length)]; c.taxi = rnd() < 0.1; });

  const unit = new THREE.BoxGeometry(1, 1, 1);
  const sph = new THREE.SphereGeometry(0.125, 8, 6);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const im = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); if (n) scene.add(m); return m; };
  dummy.rotation.order = 'YXZ';   // yaw the body first, then swing a limb off it

  /* one wheel, lying on its side so the axis runs across the car */
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10);
  wheelGeo.rotateX(Math.PI / 2);
  /* a limb hangs from its joint, so its geometry is built with the pivot at the
   * top face instead of at the middle */
  const legGeo = new THREE.BoxGeometry(0.15, 0.82, 0.17); legGeo.translate(0, -0.41, 0);
  const armGeo = new THREE.BoxGeometry(0.13, 0.56, 0.15); armGeo.translate(0, -0.28, 0);

  const carBody = im(unit.clone(), toon(0xffffff), cars.length);
  const carCab = im(unit.clone(), toon(0x2c3a48), cars.length);          // glazed greenhouse
  const carRoof = im(unit.clone(), toon(0xffffff), cars.length);        // painted roof over it
  const carWheels = im(wheelGeo, toon(0x211d18), cars.length * 4);
  const carPlate = im(unit.clone(), toon(0xe4d9ab), cars.length);
  const carHead = im(unit.clone(), new THREE.MeshBasicMaterial({ color: 0xf5ecc9 }), cars.length * 2);
  const carTail = im(unit.clone(), new THREE.MeshBasicMaterial({ color: 0x8e2c22 }), cars.length * 2);
  duskSwap.push({ m: carHead.material, day: new THREE.Color(0xf5ecc9), dusk: new THREE.Color(0xffe9a0) });

  /* Pedestrian palettes: a real range of skin, hair and trouser colours, plus a
   * winter coat set, so a crowd is a crowd rather than ninety mannequins. */
  const SKIN = ['#f2d6b8', '#e8bd95', '#d4a074', '#b3774c', '#8a5a3a', '#5f3f2b'];
  const SHIRT = ['#b8483b', '#2f5f8a', '#337446', '#9f6554', '#526e75', '#e8e2d0', '#7a4a6b', '#c9a227', '#4a6b8a'];
  const COAT = ['#3a3f4a', '#4a4038', '#5c3a3a', '#33463c', '#2f3a4a', '#6b5a44'];
  const PANTS = ['#3b4257', '#54545c', '#2c3446', '#6b5c48', '#3f5568', '#26241f'];
  const HAIR = ['#2b211c', '#3d2c1f', '#59402c', '#1f1b22', '#7a6248', '#b0a89c'];
  const carCols = ['#b8483b', '#2f5f8a', '#3a4a5a', '#f3efe4', '#7a5a3a', '#556b5a', '#c9a227', '#8a2f2a', '#d8d2c4'];
  const umbCols = ['#b8483b', '#2f5f8a', '#337446', '#e8e2d0'];

  const pedTorso = im(unit.clone(), toon(0xffffff), peds.length);
  const pedLegs = im(legGeo, toon(0xffffff), peds.length * 2);
  const pedArms = im(armGeo, toon(0xffffff), peds.length * 2);
  const pedHead = im(sph, toon(0xffffff), peds.length);
  const pedHair = im(sph, toon(0xffffff), peds.length);
  /* A walker owns a height of their own: adults run ~1.6–1.85 m, and the whole
   * figure scales together so the stride stays proportional to the leg. */
  peds.forEach(a => {
    a.skin = SKIN[Math.floor(rnd() * SKIN.length)];
    a.shirt = SHIRT[Math.floor(rnd() * SHIRT.length)];
    a.pants = PANTS[Math.floor(rnd() * PANTS.length)];
    a.hair = HAIR[Math.floor(rnd() * HAIR.length)];
    a.tall = 0.94 + rnd() * 0.14;
    a.cap = rnd() < 0.16 ? SHIRT[Math.floor(rnd() * SHIRT.length)] : null;
  });
  const bikeFrame = im(unit.clone(), toon(0x2a2620), bikes.length);
  const bikeWheels = im(wheelGeo, toon(0x211d18), bikes.length * 2);
  const bikeRider = im(unit.clone(), toon(0xffffff), bikes.length);
  const bikeHead = im(sph, toon(0xffffff), bikes.length);
  bikes.forEach(a => {
    a.shirt = SHIRT[Math.floor(rnd() * SHIRT.length)];
    a.skin = SKIN[Math.floor(rnd() * SKIN.length)];
  });
  const shIm = im(shadowGeo, shadowMat, cars.length + peds.length + bikes.length);
  shIm.renderOrder = 1;
  const umbrellas = im(new THREE.ConeGeometry(0.55, 0.3, 8), toon(0xffffff), peds.length);
  inkShell(umbrellas, 0.05, 1.6);

  setLifeColours = () => {
    const cold = season === 'winter';
    cars.forEach((c, i) => {
      carBody.setColorAt(i, col.set(c.taxi ? '#2f3138' : carCols[i % carCols.length]));
      carRoof.setColorAt(i, col.set(c.taxi ? '#2f3138' : carCols[i % carCols.length]));
    });
    peds.forEach((a, i) => {
      pedTorso.setColorAt(i, col.set(cold ? COAT[i % COAT.length] : a.shirt));
      pedHead.setColorAt(i, col.set(a.skin));
      pedHair.setColorAt(i, col.set(a.cap || a.hair));
      for (let k = 0; k < 2; k++) {
        pedLegs.setColorAt(i * 2 + k, col.set(a.pants));
        pedArms.setColorAt(i * 2 + k, col.set(cold ? COAT[i % COAT.length] : a.shirt));
      }
    });
    bikes.forEach((a, i) => {
      bikeRider.setColorAt(i, col.set(cold ? COAT[(i + 2) % COAT.length] : a.shirt));
      bikeHead.setColorAt(i, col.set(a.skin));
    });
    peds.forEach((a, i) => umbrellas.setColorAt(i, col.set(umbCols[i % umbCols.length])));
    for (const m of [carBody, carRoof, pedTorso, pedLegs, pedArms, pedHead, pedHair, bikeRider, bikeHead, umbrellas])
      if (m && m.count && m.instanceColor) m.instanceColor.needsUpdate = true;
  };
  setLifeColours();

  /* Ink on the small stuff. It is what separates one walker from the next at
   * arm's distance and keeps a dark car off a grey street. The head is outlined
   * rather than the hair, so the cap sits inside one silhouette. */
  for (const m of [carBody, carCab, carRoof]) inkShell(m, 0.06, 2.2);
  for (const m of [pedTorso, pedLegs, pedArms, pedHead]) inkShell(m, 0.05, 1.9);
  for (const m of [bikeFrame, bikeRider, bikeHead]) inkShell(m, 0.045, 1.8);

  const place = (a, t, oScale) => {
    const s = a.s0 + a.v * t * a.dir;
    const q = at(a.p, s);
    const rx = q.uy * a.dir, ry = -q.ux * a.dir; // right of travel
    const o = a.o * oScale;
    return { x: q.x + rx * o, y: q.y + ry * o, th: Math.atan2(-q.uy * a.dir, q.ux * a.dir), g: elevAt(q.x + rx * o, q.y + ry * o), s };
  };
  /* local forward f / left l of a body heading s.th, in world x/z */
  const fwd = (s, f, l) => [s.x + Math.cos(s.th) * f + Math.sin(s.th) * l, s.y - Math.sin(s.th) * f + Math.cos(s.th) * l];
  const put = (m, k, x, y, z, sx, sy, sz, yaw, pitch) => {
    dummy.position.set(x, y, z); dummy.scale.set(sx || 1, sy || 1, sz || 1);
    dummy.rotation.set(pitch || 0, yaw || 0, 0); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix);
  };
  const liveMeshes = () => [carBody, carCab, carRoof, carWheels, carPlate, carHead, carTail, pedTorso, pedLegs,
    pedArms, pedHead, pedHair, bikeFrame, bikeWheels, bikeRider, bikeHead, umbrellas, shIm];

  lifeTick = t => {
    cars.forEach((a, i) => {
      const M = a.M;
      const s = place(a, t, 1);   // a.o is already in metres (its lane offset)
      const sill = 0.26;                                   // wheel r 0.33 sets the ride height
      put(carBody, i, s.x, s.g + sill + M.bodyH / 2, s.y, M.L, M.bodyH, M.W, s.th);
      const cb = fwd(s, -M.cabX, 0);
      /* the greenhouse is narrower than the body: a car seen from an isometric
       * height is mostly painted metal, with glass as a band down the sides */
      put(carCab, i, cb[0], s.g + sill + M.bodyH + M.cabH / 2, cb[1], M.cabL, M.cabH, M.W * 0.84, s.th);
      put(carRoof, i, cb[0], s.g + sill + M.bodyH + M.cabH + 0.05, cb[1], M.cabL * 0.94, 0.14, M.W * 0.8, s.th);
      for (let k = 0; k < 4; k++) {                        // four wheels at the axle corners
        const f = k < 2 ? M.ax : -M.ax;
        const l = (k === 0 || k === 3 ? 1 : -1) * (M.W / 2 - 0.02);
        const w = fwd(s, f, l);
        put(carWheels, i * 4 + k, w[0], s.g + 0.33, w[1], 1, 1, 1, s.th);
      }
      for (let k = 0; k < 2; k++) {                        // lamps at the four corners
        const l = (k ? 1 : -1) * (M.W / 2 - 0.28);
        const hf = fwd(s, M.L / 2 - 0.03, l);
        put(carHead, i * 2 + k, hf[0], s.g + sill + M.bodyH * 0.62, hf[1], 0.12, 0.16, 0.28, s.th);
        const tf = fwd(s, -M.L / 2 + 0.02, l);
        put(carTail, i * 2 + k, tf[0], s.g + sill + M.bodyH * 0.66, tf[1], 0.1, 0.15, 0.24, s.th);
      }
      const pl = fwd(s, -M.L / 2 - 0.03, 0);
      put(carPlate, i, pl[0], s.g + sill + M.bodyH * 0.34, pl[1], 0.06, 0.16, 0.4, s.th);
      put(shIm, i, s.x, s.g + 0.075, s.y, M.L * 1.15, 1, M.W * 1.3, s.th);
    });
    peds.forEach((a, i) => {
      const H = a.tall;
      const s = place(a, t, Math.min(1.0, a.p.w * 0.5 - 0.25) || 0.6);
      /* two steps make a stride cycle, a step is ~0.7 m, so the swing turns over
       * about every 1.4 m of ground covered; the bob lands once per step */
      const ph = s.s * 4.4 + a.ph;
      const sw = Math.sin(ph) * 0.3;
      const bob = Math.abs(Math.cos(ph)) * 0.035 * H;
      put(pedTorso, i, s.x, s.g + 1.12 * H + bob, s.y, 0.42 * H, 0.56 * H, 0.28 * H, s.th);
      put(pedHead, i, s.x, s.g + 1.50 * H + bob, s.y, 1, 1, 1, s.th);
      put(pedHair, i, s.x, s.g + 1.56 * H + bob, s.y, 1.08, 0.7, 1.08, s.th);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1, ang = side * sw;          // legs alternate, arms answer
        const lp = fwd(s, 0, side * 0.11 * H);
        put(pedLegs, i * 2 + k, lp[0], s.g + 0.86 * H + bob, lp[1], 1, H, 1, s.th, ang);
        const ap = fwd(s, 0, side * 0.27 * H);
        put(pedArms, i * 2 + k, ap[0], s.g + 1.38 * H + bob, ap[1], 1, H, 1, s.th, -ang * 0.75);
      }
      if (wxMode === 'rain' && i % 2 === 0) put(umbrellas, i, s.x, s.g + 1.9 * H + bob, s.y, 1, 1, 1, s.th);
      else put(umbrellas, i, 0, -60, 0, 0.001, 0.001, 0.001);
      put(shIm, cars.length + i, s.x, s.g + 0.075, s.y, 0.95, 1, 0.72, s.th);
    });
    bikes.forEach((a, i) => {
      const s = place(a, t, Math.min(1.0, a.p.w * 0.5 - 0.3) || 0.6);
      put(bikeFrame, i, s.x, s.g + 0.5, s.y, 1.6, 0.1, 0.3, s.th);
      for (let k = 0; k < 2; k++) {
        const w = fwd(s, k ? 0.55 : -0.55, 0);
        put(bikeWheels, i * 2 + k, w[0], s.g + 0.31, w[1], 0.9, 0.9, 0.7, s.th);
      }
      const rp = fwd(s, -0.12, 0);
      put(bikeRider, i, rp[0], s.g + 1.06, rp[1], 0.4, 0.8, 0.34, s.th, 0.25);
      const hp = fwd(s, 0.06, 0);
      put(bikeHead, i, hp[0], s.g + 1.55, hp[1], 1, 1, 1, s.th);
      put(shIm, cars.length + peds.length + i, s.x, s.g + 0.075, s.y, 2, 1, 0.7, s.th);
    });
    for (const m of liveMeshes()) if (m.count) m.instanceMatrix.needsUpdate = true;
  };
  lifeTick(0);
}

/* ---- landmark massing: campanile, battlements, lighthouse ---------------- */
function campanile(b, base) {
  const { c, ax, L } = b.obb;
  const tx = c[0] - ax[0] * (L / 2 - 2.5), ty = c[1] - ax[1] * (L / 2 - 2.5);
  const th = b.height + 7;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(4.5, th, 4.5), toon(b.wall));
  tower.position.set(tx, base + th / 2 - 1, ty);
  scene.add(outline(tower, 0.14));
  const band = new THREE.Mesh(new THREE.BoxGeometry(4.7, 1.6, 4.7), toon(0x3a4a5a));
  band.position.set(tx, base + th - 2.2, ty);
  scene.add(band);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.4, 5.5, 4), toon(b.roof.color));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(tx, base + th + 1.75, ty);
  scene.add(outline(spire, 0.12));
}
function battlements(b, base) {
  const { c, ax, L, W } = b.obb;
  const ux = ax[0], uy = ax[1], vx = -uy, vy = ux;
  const hl = L / 2, hw = W / 2, y = base + b.height + 0.6;
  const merlon = new THREE.BoxGeometry(1.3, 1.3, 1.3);
  const mat = toon(b.wall);
  const put = (x, z) => { const m = new THREE.Mesh(merlon, mat); m.position.set(x, y, z); scene.add(m); };
  const nL = Math.max(2, Math.round(L / 3)), nW = Math.max(2, Math.round(W / 3));
  for (let i = 0; i <= nL; i++) { const t = -hl + 2 * hl * i / nL; put(c[0] + ux * t - vx * hw, c[1] + uy * t - vy * hw); put(c[0] + ux * t + vx * hw, c[1] + uy * t + vy * hw); }
  for (let i = 1; i < nW; i++) { const t = -hw + 2 * hw * i / nW; put(c[0] - ux * hl + vx * t, c[1] - uy * hl + vy * t); put(c[0] + ux * hl + vx * t, c[1] + uy * hl + vy * t); }
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.2, b.height + 4, 10), toon(b.wall));
  turret.position.set(c[0] + ux * hl + vx * hw, base + (b.height + 4) / 2 - 1, c[1] + uy * hl + vy * hw);
  scene.add(outline(turret, 0.14));
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.5, 3, 10), toon(b.roof.color));
  cap.position.set(turret.position.x, base + b.height + 4 + 0.5, turret.position.z);
  scene.add(outline(cap, 0.12));
}
function lighthouse(b, base) {
  const r = Math.max(1.6, Math.min(b.obb.L, b.obb.W) * 0.35);
  const h = b.height + 6, cx = b.obb.c[0], cz = b.obb.c[1];
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, h, 12), toon(0xf6f3ea));
  shaft.position.set(cx, base + h / 2 - 1, cz);
  scene.add(outline(shaft, 0.14));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.82, r * 0.86, 1.6, 12), toon(0xb8483b));
  band.position.set(cx, base + h - 2.4, cz);
  scene.add(band);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 1.6, 10), toon(0x3a4a5a));
  lamp.position.set(cx, base + h - 0.6, cz);
  scene.add(lamp);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.75, 1.8, 10), toon(0xb8483b));
  cap.position.set(cx, base + h + 0.8, cz);
  scene.add(outline(cap, 0.1));
}

/* ---- Japanese sacred massing: five-storey pagoda, temple hall, shrine ---- */
/* a square frustum aligned with the plot axes: half-widths a1 (top) → a2 (bottom) */
function sqFrustum(a1, a2, h) {
  const g = new THREE.CylinderGeometry(a1 * Math.SQRT2, a2 * Math.SQRT2, h, 4);
  g.rotateY(Math.PI / 4);
  return g;
}
/* a hipped roof over L×W, eaves out by ev, base plane at y=0 (double-sided) */
function hipGeo(L, W, rise, ev) {
  const hl = L / 2 + ev, hw = W / 2 + ev, ins = Math.max(0.05, Math.min(hw, hl * 0.9));
  const e = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
  const A = [-ins, rise, 0], B = [ins, rise, 0];
  const P = e.map(p => [p[0], 0, p[1]]);
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  quad(B, A, P[1], P[0]); quad(A, B, P[3], P[2]);
  tri(A, P[0], P[3]); tri(B, P[2], P[1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
function pagoda(b, base) {
  const { c } = b.obb;
  const rotY = -Math.atan2(b.obb.ax[1], b.obb.ax[0]);
  const w = Math.max(1.8, Math.min(b.obb.L, b.obb.W) * 0.5);      // half-width at the eaves
  const tiers = Math.max(3, Math.min(7, b.levels || 5));
  /* tier height: the mapped total over the mapped storeys, but never a storey
   * taller than it is wide — a pagoda's own proportion, not a wedding cake.
   * 八坂の塔: 46 m / 5 would give 9.2 m tiers; capped at 6.8 m it stands ~34 m
   * with the 相輪, inside the 36–46 m its sources report. */
  const th = Math.max(1.9, Math.min(b.height / tiers, w * 1.05));
  const wood = toon(b.shutter || '#4a3524');
  const plaster = toon('#e7ddc4');
  const stone = toon('#b3aa98');
  const bronze = toon('#9a8154');
  const rmat = roofMat(b.roof.color);
  const add = (g, mat, x, z, y, shell = 0.1) => {
    const m = new THREE.Mesh(g, mat); m.rotation.y = rotY;
    m.position.set(x, y, z); scene.add(shell ? outline(m, shell) : m); return m;
  };
  add(new THREE.BoxGeometry(w * 2.1, 0.7, w * 2.1), stone, c[0], c[1], base + 0.35, 0.1);
  let y = base + 0.7;
  for (let i = 0; i < tiers; i++) {
    const a = w * (1 - i * 0.11);          // storey half-width, tapering
    const bh = th * 0.6, eh = th * 0.4;
    add(new THREE.BoxGeometry(a * 1.5, bh, a * 1.5), i === 0 ? wood : plaster, c[0], c[1], y + bh / 2, 0.11);
    add(new THREE.BoxGeometry(a * 1.56, 0.26, a * 1.56), wood, c[0], c[1], y + bh - 0.13, 0.05);   // 虹梁 dark beam
    add(sqFrustum(a * 0.95, a * 1.06, eh * 0.4), rmat, c[0], c[1], y + bh + eh * 0.2);   // flared eave
    add(sqFrustum(a * 0.34, a * 0.95, eh * 0.62), rmat, c[0], c[1], y + bh + eh * 0.51);
    if (i === tiers - 1) add(sqFrustum(a * 0.99, a * 1.03, 0.3), wood, c[0], c[1], y + bh + 0.15, 0.06); // 高欄
    y += bh + eh;
  }
  /* 相輪: the bronze finial — a shaft with rings and a jewel on top */
  const sh = th * 0.85, rw = Math.max(0.4, w * 0.17);
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(rw * 0.22, rw * 0.34, sh, 8), bronze);
  spire.position.set(c[0], y + sh / 2, c[1]); scene.add(spire);
  for (let k = 0; k < 8; k++) {
    const r = rw * (1 - k * 0.075);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.14, 12), bronze);
    ring.position.set(c[0], y + 0.3 + k * sh * 0.085, c[1]); scene.add(ring);
  }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(rw * 0.5, sh * 0.3, 8), bronze);
  cap.position.set(c[0], y + sh + sh * 0.12, c[1]); scene.add(cap);
}
function jpHall(b, base, shrine) {
  const { c, L, W } = b.obb;
  const rotY = -Math.atan2(b.obb.ax[1], b.obb.ax[0]);
  const hl = Math.max(1.2, L / 2), hw = Math.max(1.2, W / 2);
  /* a small hall keeps one tall storey under a big roof, however the map counts
   * its floors — a 4 m 堂 is not two storeys */
  const wallH = Math.max(1.6, Math.min(b.height, Math.min(hl, hw) * 1.5));
  const put = (g, mat, x, z, y, shell = 0.1) => {
    const m = new THREE.Mesh(g, mat); m.rotation.y = rotY;
    m.position.set(x, y, z); scene.add(shell ? outline(m, shell) : m); return m;
  };
  // stone plinth, then walls: dark timber for a shrine, plaster with timber
  // corner posts for a Buddhist hall
  put(new THREE.BoxGeometry(hl * 2 + 0.7, 0.55, hw * 2 + 0.7), toon('#b3aa98'), c[0], c[1], base + 0.27);
  put(new THREE.BoxGeometry(hl * 2, wallH, hw * 2), toon(shrine ? '#4a3524' : '#e7ddc4'), c[0], c[1], base + wallH / 2 + 0.5, 0.12);
  if (!shrine) {
    const post = new THREE.BoxGeometry(0.45, wallH + 0.2, 0.45);
    const pm = toon('#4a3524');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(post, pm, c[0] + sx * (hl - 0.3), c[1] + sz * (hw - 0.3), base + wallH / 2 + 0.5, 0);
  }
  const rise = Math.max(1.1, Math.min(hw, hl) * 0.78);
  const roof = put(hipGeo(hl * 2, hw * 2, rise, Math.max(0.8, hw * 0.55)), roofMat(b.roof.color), c[0], c[1], base + wallH + 0.5);
  roof.material.side = THREE.DoubleSide;
  if (shrine) {
    // 千木 crossed finials + 鰹木 logs across the ridge — the shrine silhouette
    const z0 = base + wallH + 0.5 + rise;
    const bar = new THREE.BoxGeometry(0.16, 1.3, 0.16);
    const bm = toon('#8f6a44');
    for (const sx of [-1, 1]) {
      const rx = c[0] + sx * (hl - 0.2), rz = c[1];
      for (const s of [-1, 1]) {
        const m = new THREE.Mesh(bar, bm);
        m.position.set(rx, z0 + 0.4, rz);
        m.rotation.set(0, rotY + s * 0.79, s * 0.79 * (sx > 0 ? 1 : -1));
        scene.add(m);
      }
    }
    const log = new THREE.CylinderGeometry(0.14, 0.14, Math.min(hw * 1.5, 1.8), 6);
    log.rotateX(Math.PI / 2); log.rotateY(rotY);
    for (let k = 0; k < 3; k++) {
      const t = (k - 1) * (hl * 0.5);
      const m = new THREE.Mesh(log, bm);
      m.position.set(c[0] + Math.cos(rotY) * t, z0 + 0.18, c[1] - Math.sin(rotY) * t);
      scene.add(m);
    }
  } else {
    // 鬼瓦: ridge-end caps
    const cap = new THREE.BoxGeometry(0.5, 0.6, hw * 2 * 0.06 + 0.5);
    const cm = toon('#5c5750');
    for (const sx of [-1, 1]) put(cap, cm, c[0] + sx * (hl - 0.25), c[1], base + wallH + 0.5 + rise + 0.2, 0.06);
  }
}

/* ---- buildings ---------------------------------------------------------- */
const roofMat = (c) => {
  const m = toon(c);
  duskSwap.push({ m, day: new THREE.Color(c), dusk: new THREE.Color(c), winterK: 0.3 }); // frost on roofs
  const ci = parseInt(c.slice(1), 16);
  const warm = (ci >> 16 & 255) > (ci >> 8 & 255) + 12 && (ci >> 8 & 255) > (ci & 255);
  const tex = DATA.roofTex || (warm ? 'pantile' : 'slate');
  const pat = {
    slate: 'float pat = step(0.5, fract(vWp.y * 1.6)); diffuseColor.rgb *= mix(0.94, 1.0, pat);',
    pantile: 'float pat = 0.5 * step(0.5, fract((vWp.x + vWp.z) * 1.1)) + 0.5 * step(0.5, fract(vWp.y * 2.2)); diffuseColor.rgb *= 0.93 + 0.07 * pat;',
    kawara: 'float pat = 0.6 * step(0.5, fract(vWp.y * 2.0)) + 0.4 * step(0.5, fract((vWp.x - vWp.z) * 2.0)); diffuseColor.rgb *= 0.86 + 0.14 * pat;',
    tiles: 'float pat = max(step(0.92, fract(vWp.x * 1.4)), step(0.92, fract(vWp.z * 1.4))); diffuseColor.rgb *= 1.0 - 0.08 * pat;',
    copper: 'float pat = max(step(0.94, fract(vWp.x * 0.6)), step(0.94, fract(vWp.z * 0.6))); diffuseColor.rgb *= 1.0 - 0.1 * pat;',
  }[tex];
  if (pat) {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh) => { prev(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + pat); };
  }
  return m;
};
const wallGeos = [], roofGeos = [], roofByColor = new Map(), capByColor = new Map();
for (const b of DATA.buildings) {
  const base = b.ring.reduce((s, p) => s + elevAt(p[0], p[1]), 0) / b.ring.length;
  if (b.landmark === 'tower') { lighthouse(b, base); continue; }
  if (b.landmark === 'pagoda') { pagoda(b, base); continue; }
  if (b.landmark === 'shrine') { jpHall(b, base, true); continue; }
  if (b.landmark === 'hall') { jpHall(b, base, false); continue; }
  wallGeos.push(wallGeometry(b, base));
  // top cap (visible on flat roofs; hidden under pitched ones), merged by colour
  const capColor = b.roof.type === 'flat' ? b.roof.color : b.wall;
  const cap = new THREE.ShapeGeometry(footprintShape(b.ring));
  cap.rotateX(-Math.PI / 2); cap.translate(0, base + b.height, 0);
  if (!capByColor.has(capColor)) capByColor.set(capColor, []);
  capByColor.get(capColor).push(cap);
  if (b.landmark === 'castle') { battlements(b, base); continue; }
  const pushCap = (color, g) => { if (!capByColor.has(color)) capByColor.set(color, []); capByColor.get(color).push(g.index ? g.toNonIndexed() : g); };
  const pushRoof = (color, g) => { if (!roofByColor.has(color)) roofByColor.set(color, []); roofByColor.get(color).push(g.index ? g.toNonIndexed() : g); roofGeos.push(g.index ? g.toNonIndexed() : g); };
  if (b.roof.type === 'flat' && b.obb) {
    // parapet ring + rooftop units on flat roofs
    const { c, L, W } = b.obb;
    const ax = b.obb.ax, ux = ax[0], uy = ax[1], vx = -uy, vy = ux;
    const ang = -Math.atan2(uy, ux), hl = L / 2, hw = W / 2, z = base + b.height;
    const ob = (w, h, d, ox, oz, y) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(ang); g.translate(c[0] + ux * ox + vx * oz, y, c[1] + uy * ox + vy * oz); return g; };
    pushCap(b.wall, ob(L + 0.3, 0.5, 0.25, 0, -hw, z + 0.25));
    pushCap(b.wall, ob(L + 0.3, 0.5, 0.25, 0, hw, z + 0.25));
    pushCap(b.wall, ob(0.25, 0.5, W + 0.3, -hl, 0, z + 0.25));
    pushCap(b.wall, ob(0.25, 0.5, W + 0.3, hl, 0, z + 0.25));
    if (Math.abs(b.id) % 2) pushCap('#a8a29a', ob(1.8, 1.0, 1.3, L * 0.15, W * 0.1, z + 0.5));
    if (Math.abs(b.id) % 3) {
      const tank = new THREE.CylinderGeometry(0.7, 0.7, 1.4, 8);
      tank.translate(c[0] - ux * L * 0.2, z + 0.7, c[1] - uy * L * 0.2);
      pushCap('#8a6f55', tank);
    }
  }

  // roof: gabled/hipped prism when the footprint is near-rectangular; otherwise
  // a low hip fan whose eaves follow the actual ring (no OBB overhang).
  if (b.obb && b.roof.type !== 'flat') {
    const c = b.obb.c;
    const ax = b.roof.ax || b.obb.ax, L = b.roof.L || b.obb.L, W = b.roof.W || b.obb.W;
    const tan = Math.tan(b.roof.pitch * Math.PI / 180);
    const rect = Math.abs(ringArea(b.ring)) / (L * W);
    const pos = [];
    const V = (p, z) => new THREE.Vector3(p[0], z, p[1]);
    const quad = (a, bb, cc, dd) => { pos.push(a, bb, cc, a, cc, dd); };
    const z0 = base + b.height;
    if (rect > 0.85 && b.roof.type === 'pyramidal') {
      const rise = (Math.min(L, W) / 2) * tan;
      const ux = ax[0], uy = ax[1], vx = -uy, vy = ux;
      const hl = L / 2 + (b.roof.eaves ?? 0.35), hw = W / 2 + (b.roof.eaves ?? 0.35);
      const z1 = z0 + rise;
      const e = [
        [c[0] - ux * hl - vx * hw, c[1] - uy * hl - vy * hw],
        [c[0] + ux * hl - vx * hw, c[1] + uy * hl - vy * hw],
        [c[0] + ux * hl + vx * hw, c[1] + uy * hl + vy * hw],
        [c[0] - ux * hl + vx * hw, c[1] - uy * hl + vy * hw],
      ];
      const A = V(c, z1);
      for (let i = 0; i < 4; i++) pos.push(A, V(e[i], z0), V(e[(i + 1) % 4], z0));
    } else if (rect > 0.85) {
      const rise = (W / 2) * tan;
      const ux = ax[0], uy = ax[1];          // long axis (ridge)
      const vx = -uy, vy = ux;               // across
      const ev = b.roof.eaves ?? 0.35;
      const hl = L / 2 + ev, hw = W / 2 + ev;
      const z1 = z0 + rise;
      const inset = b.roof.type === 'hipped' ? Math.min(hw, hl * 0.9) : 0;
      const r0 = [c[0] - ux * (hl - inset), c[1] - uy * (hl - inset)];
      const r1 = [c[0] + ux * (hl - inset), c[1] + uy * (hl - inset)];
      const e = [
        [c[0] - ux * hl - vx * hw, c[1] - uy * hl - vy * hw],
        [c[0] + ux * hl - vx * hw, c[1] + uy * hl - vy * hw],
        [c[0] + ux * hl + vx * hw, c[1] + uy * hl + vy * hw],
        [c[0] - ux * hl + vx * hw, c[1] - uy * hl + vy * hw],
      ];
      // two sloped faces (ridge → eaves)
      quad(V(r0, z1), V(r1, z1), V(e[1], z0), V(e[0], z0));
      quad(V(r1, z1), V(r0, z1), V(e[3], z0), V(e[2], z0));
      // ends: gable triangles, or hip triangles when the ridge is inset
      pos.push(V(r0, z1), V(e[0], z0), V(e[3], z0));
      pos.push(V(r1, z1), V(e[2], z0), V(e[1], z0));
    } else {
      const apex = interiorPoint(b.ring);
      const rise = Math.min(3.2, (Math.min(L, W) / 2) * tan);
      const z1 = z0 + rise;
      const A = V(apex, z1);
      for (let i = 0; i < b.ring.length; i++) {
        pos.push(A, V(b.ring[i], z0), V(b.ring[(i + 1) % b.ring.length], z0));
      }
    }
    const rg = new THREE.BufferGeometry();
    const arr = new Float32Array(pos.length * 3);
    pos.forEach((v, i) => { arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; });
    rg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length * 2), 2));
    rg.computeVertexNormals();
    if (!roofByColor.has(b.roof.color)) roofByColor.set(b.roof.color, []);
    roofByColor.get(b.roof.color).push(rg);
    roofGeos.push(rg);
    // chimney on most pitched roofs (a style may turn them off: a machiya town
    // has 煙出し ridge vents, not brick stacks)
    if (DATA.chimneys !== false && Math.abs(b.id) % 3 !== 0 && rect > 0.85) {
      const sgn = (Math.abs(b.id) % 2) ? 1 : -1;
      const z1 = z0 + (W / 2) * tan;
      const ch = new THREE.BoxGeometry(0.9, 1.9, 0.9);
      ch.translate(c[0] + ax[0] * L * 0.22 * sgn, z1 + 0.5, c[1] + ax[1] * L * 0.22 * sgn);
      pushRoof('#9c6a50', ch);
    }
    // 棟瓦: a darker cap along the ridge, as on a kawara roof
    if (DATA.roofRidge && rect > 0.85) {
      const z1 = z0 + (W / 2) * tan;
      const inset = b.roof.type === 'hipped' ? Math.min(W / 2, L * 0.45) : 0;
      const cap = new THREE.BoxGeometry(Math.max(0.6, L + (b.roof.eaves ?? 0.35) * 2 - inset * 2), 0.32, 0.6);
      cap.rotateY(-Math.atan2(ax[1], ax[0]));
      cap.translate(c[0], z1 + 0.05, c[1]);
      pushRoof(DATA.roofRidge, cap);
    }
  }
  if (b.landmark === 'church') campanile(b, base);
}
/* merged static geometry: one facade draw call + one ink shell for all walls */
{
  const walls = mergeGeometries(wallGeos);
  scene.add(new THREE.Mesh(walls, facadeMaterial));
  scene.add(shellFor(walls, 0.16));
  for (const [c, geos] of roofByColor) {
    const m = new THREE.Mesh(mergeGeometries(geos), roofMat(c));
    m.material.side = THREE.DoubleSide;
    scene.add(m);
  }
  for (const [c, geos] of capByColor) {
    const cm = toon(c);
    duskSwap.push({ m: cm, day: new THREE.Color(c), dusk: new THREE.Color(c), winterK: 0.34 });
    scene.add(new THREE.Mesh(mergeGeometries(geos), cm));
  }
  if (roofGeos.length) scene.add(shellFor(mergeGeometries(roofGeos), 0.14));
}

/* ---- tree species: shape + seasonal colour, shared by crowns and shadows -- */
const LEAVES = {
  spring: [0x8fc96f, 0xa3d67f, 0x7fbb5f, 0xefc2d2, 0x93c46f],
  summer: [0x6fae5a, 0x82bd63, 0x5f9e4f, 0x93c46f, 0x7ab35f],
  autumn: [0xd98a3d, 0xc9762f, 0xb5a03c, 0x82bd63, 0x6fae5a],
  winter: [0x628272, 0x7f9488, 0x93a99b, 0xa7bcb0, 0x6f8a7b],
};
/* Species change the crown's shape and its seasonal colour: Kyoto's maples turn
 * red, its pines and camphor stay dark green, cherry blossoms turn pink. An
 * unmapped tree keeps the generic round crown, so other styles are unchanged. */
const PALETTES = {
  leaf: LEAVES,
  maple: { spring: [0x9fc77a, 0xbcd98d, 0x8fc96f], summer: [0x6fae5a, 0x7fb95f, 0x5f9e4f], autumn: [0xc0503a, 0xcf6f2c, 0xa8402c, 0xd98a3d], winter: [0x9b8467, 0x87715a, 0xa89276] },
  sakura: { spring: [0xefc2d2, 0xf6d9e2, 0xe8b0c6], summer: [0x7fae66, 0x8fbb72, 0x6fae5a], autumn: [0xd98a3d, 0xc9762f, 0xb5a03c], winter: [0x9b8467, 0x8a7358, 0xa89276] },
  ever: { spring: [0x4f7a52, 0x5d8758, 0x476e4c], summer: [0x47714b, 0x547c52, 0x3f6845], autumn: [0x4a7150, 0x547c56, 0x456a4a], winter: [0x4a6350, 0x54705a, 0x405a49] },
};
const SPECIES = {
  '': { shape: 'blob', pal: 'leaf', rs: 1 },
  Maple: { shape: 'flat', pal: 'maple', rs: 1.1 },
  Pine: { shape: 'flat', pal: 'ever', rs: 1.0 },
  Camphor: { shape: 'blob', pal: 'ever', rs: 1.15 },
  Sakura: { shape: 'blob', pal: 'sakura', rs: 1 },
  Cypress: { shape: 'cone', pal: 'ever', rs: 0.66 },
};
const spOf = t => (SPECIES[t.sp] ? t.sp : '');
const treeRad = (t, i) => (2.0 + ((i * 7) % 5) * 0.45) * SPECIES[spOf(t)].rs;

/* ---- cast shadows: flat projected silhouettes on the ground ------------- */
{
  const SX = 0.27, SZ = 0.18; // stylised sun projection per metre of height
  const gy = (x, z) => elevAt(x, z) + 0.045;
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const fan = (pts) => { for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1]); };
  for (const b of DATA.buildings) {
    const base = b.ring.reduce((s, p) => s + elevAt(p[0], p[1]), 0) / b.ring.length;
    const h = b.height + 2;
    const P = b.ring.map(p => [p[0], gy(p[0], p[1]), p[1]]);
    const Q = b.ring.map(p => [p[0] + SX * h, gy(p[0] + SX * h, p[1] + SZ * h), p[1] + SZ * h]);
    fan(P); fan(Q);
    for (let i = 0; i < P.length; i++) {
      const j = (i + 1) % P.length;
      tri(P[i], P[j], Q[j]); tri(P[i], Q[j], Q[i]);
    }
  }
  DATA.trees.forEach((t, i) => {
    const r = treeRad(t, i);
    const cx = t.x + SX * t.h * 0.6, cz = t.y + SZ * t.h * 0.6;
    const c = [cx, gy(cx, cz), cz];
    for (let k = 0; k < 8; k++) {
      const a0 = k / 8 * 6.283, a1 = (k + 1) / 8 * 6.283;
      tri(c, [cx + Math.cos(a0) * r, gy(cx + Math.cos(a0) * r, cz + Math.sin(a0) * r), cz + Math.sin(a0) * r],
        [cx + Math.cos(a1) * r, gy(cx + Math.cos(a1) * r, cz + Math.sin(a1) * r), cz + Math.sin(a1) * r]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    color: 0x5a4a33, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
  }));
  m.renderOrder = 1;
  scene.add(m);
}

/* ---- trees: illustrated crowns (flat blobs) + trunk --------------------- */
const crownGroups = [];
function setTreeColors() {
  const col = new THREE.Color();
  for (const g of crownGroups) {
    const pal = PALETTES[SPECIES[g.key].pal] || LEAVES;
    const cols = pal[season] || pal.summer || pal.spring;
    for (let i = 0; i < g.mesh.count; i++) g.mesh.setColorAt(i, col.setHex(cols[(i * 3) % cols.length]));
    if (g.mesh.instanceColor) g.mesh.instanceColor.needsUpdate = true;
  }
}
{
  const blobGeo = new THREE.IcosahedronGeometry(1, 1);
  const coneGeo = new THREE.ConeGeometry(1, 2.1, 7);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1, 6);
  const trunkMat = toon(0x7a5a3a);
  const dummy = new THREE.Object3D();
  const byKind = {};
  DATA.trees.forEach((t, i) => { const k = spOf(t); (byKind[k] = byKind[k] || []).push(i); });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, DATA.trees.length);
  for (const [key, idxs] of Object.entries(byKind)) {
    const sp = SPECIES[key];
    const crowns = new THREE.InstancedMesh(sp.shape === 'cone' ? coneGeo : blobGeo, toon(0xffffff), idxs.length);
    idxs.forEach((i, k) => {
      const t = DATA.trees[i], r = treeRad(t, i);
      const tall = sp.shape === 'cone' ? 2.1 : sp.shape === 'flat' ? 0.66 : (i % 4 === 0 ? 1.25 : 0.82);
      dummy.position.set(t.x, elevAt(t.x, t.y) + t.h * (sp.shape === 'flat' ? 0.56 : 0.62), t.y);
      dummy.scale.set(r, r * tall, r);
      dummy.rotation.y = (i * 1.7) % 6.28;
      dummy.updateMatrix();
      crowns.setMatrixAt(k, dummy.matrix);
      dummy.position.set(t.x, elevAt(t.x, t.y) + t.h * 0.22, t.y);
      dummy.scale.set(1, t.h * 0.45, 1); dummy.rotation.y = 0;
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
    });
    crownGroups.push({ key, mesh: crowns });
    scene.add(crowns);
  }
  setTreeColors();
  scene.add(trunks);
}

/* ---- boats: hulls with a real plan shape, moored along the quay ---------
 * A small harbour launch reads by its outline: a squarish transom, the widest
 * beam a little forward of the stern, and a sharp run to the stem. So the hull
 * is drawn in plan and extruded up, with a dark well inside the gunwale and a
 * fore-and-aft deck left at each end. Freeboard is a constant in metres, which
 * is why the unit boat is scaled in length and beam only. */
let boatTick = () => {};
{
  const hullCols = [0xf3efe4, 0x2f5f8a, 0xb8483b, 0x3f6e9a, 0xe8e2d0];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const PLAN = (pts) => {
    const s = new THREE.Shape();
    pts.forEach(([u, v], i) => i ? s.lineTo(u, v) : s.moveTo(u, v));
    s.closePath();
    return s;
  };
  const hullShape = PLAN([[-0.5, -0.4], [-0.5, 0.4], [-0.2, 0.5], [0.15, 0.47], [0.36, 0.36], [0.47, 0.17], [0.5, 0.02]]);
  const wellShape = PLAN([[-0.34, -0.3], [-0.34, 0.3], [-0.1, 0.36], [0.16, 0.33], [0.3, 0.2], [0.3, -0.2]]);
  const loft = (shape, from, to) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, from, 0);
    return g;
  };
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const mastGeo = new THREE.CylinderGeometry(0.05, 0.07, 1, 6);
  const n = DATA.boats.length;
  const hullIm = n ? new THREE.InstancedMesh(loft(hullShape, -0.3, 0.56), toon(0xffffff), n) : null;
  const wellIm = n ? new THREE.InstancedMesh(loft(wellShape, -0.1, 0.5), toon(0x3b3227), n) : null;
  const cabIm = n ? new THREE.InstancedMesh(unit, toon(0xf6f3ea), n) : null;
  const mastIm = n ? new THREE.InstancedMesh(mastGeo, toon(0x8a6f55), n) : null;
  const ims = [hullIm, wellIm, cabIm, mastIm].filter(Boolean);
  ims.forEach(m => scene.add(m));
  /* the hull and its cabin take ink; the well is the dark interior, already a
   * reading of tone rather than edge, and outlining it would double-draw inside
   * the gunwale */
  if (hullIm) { inkShell(hullIm, 0.09, 2.3); inkShell(cabIm, 0.07, 2.1); inkShell(mastIm, 0.05, 1.3); }
  if (hullIm) DATA.boats.forEach((b, i) => hullIm.setColorAt(i, col.set(hullCols[(b.k || 0) % hullCols.length])));
  if (hullIm && hullIm.instanceColor) hullIm.instanceColor.needsUpdate = true;

  /* each boat lies to the nearest bollard, so the line has somewhere to go */
  const quays = DATA.quays || [];
  const ropeArr = n && quays.length ? new Float32Array(n * 12) : null;   // two segments per boat
  let ropeMesh = null;
  if (ropeArr) {
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(ropeArr, 3));
    ropeMesh = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x4a3d28, transparent: true, opacity: 0.55 }));
    ropeMesh.renderOrder = 2;
    scene.add(ropeMesh);
  }
  const bSh = n ? new THREE.InstancedMesh(shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x1e3a40, transparent: true, opacity: 0.22, depthWrite: false }), n) : null;
  if (bSh) { bSh.renderOrder = 1; scene.add(bSh); }

  boatTick = t => {
    DATA.boats.forEach((b, i) => {
      const L = b.l || 7, W = L * 0.34, a = b.a || 0;
      const bob = Math.sin(t * 1.2 + i * 1.3) * 0.07;
      const roll = Math.sin(t * 0.9 + i) * 0.02;
      const y = bob;
      const fx = Math.cos(-a), fz = Math.sin(-a);     // the boat's own forward
      const place = (m, k, px, py, pz, sx, sy, sz) => {
        dummy.position.set(px, py, pz); dummy.scale.set(sx, sy, sz);
        dummy.rotation.set(0, -a, roll); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix);
      };
      if (hullIm) place(hullIm, i, b.x, y, b.y, L, 1, W);
      if (wellIm) place(wellIm, i, b.x, y, b.y, L, 1, W);
      if (cabIm) {
        const cs = (b.k || 0) % 3 === 0 ? 1 : 0.001;   // launches get a cabin, open boats don't
        place(cabIm, i, b.x - fx * L * 0.16, y + 0.93, b.y - fz * L * 0.16, L * 0.28 * cs, 0.7, W * 0.72 * cs);
      }
      if (mastIm) {
        const ms = (b.k || 0) % 2 === 1 ? 1 : 0.001;   // a mast on the sailing hulls
        place(mastIm, i, b.x - fx * L * 0.02, y + 0.56 + L * 0.3, b.y - fz * L * 0.02, ms, L * 0.6 * ms, ms);
      }
      if (bSh) {
        dummy.position.set(b.x, 0.18, b.y); dummy.scale.set(L * 1.15, 1, W * 1.5);
        dummy.rotation.set(0, -a, 0); dummy.updateMatrix(); bSh.setMatrixAt(i, dummy.matrix);
      }
      if (ropeArr && quays.length) {
        let best = quays[0], bd = 1e9;
        for (const q of quays) { const d = (q.x - b.x) ** 2 + (q.y - b.y) ** 2; if (d < bd) { bd = d; best = q; } }
        const ex = b.x + fx * L * 0.48, ez = b.y + fz * L * 0.48;   // the stem
        const gy = elevAt(best.x, best.y) + 0.72;
        const mx = (ex + best.x) / 2, mz = (ez + best.y) / 2;
        const my = Math.min(y + 0.5, gy) - 0.16;                   // the line hangs
        ropeArr.set([ex, y + 0.5, ez, mx, my, mz, mx, my, mz, best.x, gy, best.y], i * 12);
      }
    });
    for (const m of ims) m.instanceMatrix.needsUpdate = true;
    if (bSh) bSh.instanceMatrix.needsUpdate = true;
    if (ropeMesh) ropeMesh.geometry.attributes.position.needsUpdate = true;
  };
  if (n) boatTick(0);
}

/* ---- mooring bollards along the quay ------------------------------------ */
if ((DATA.quays || []).length) {
  const dummy = new THREE.Object3D();
  const bs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.19, 0.75, 8), toon(0x3a342c), DATA.quays.length);
  DATA.quays.forEach((q, i) => {
    dummy.position.set(q.x, elevAt(q.x, q.y) + 0.38, q.y);
    dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    bs.setMatrixAt(i, dummy.matrix);
  });
  scene.add(bs);
  inkShell(bs, 0.05, 1.8);
  DATA.quays.forEach(q => contacts.push({ x: q.x, y: q.y, sx: 0.6, sz: 0.6 }));
}

/* static contact shadows: lamps, cafe tables, bollards, tree trunks — one draw */
for (const [i, t] of DATA.trees.entries()) contacts.push({ x: t.x, y: t.y, sx: treeRad(t, i) * 0.7, sz: treeRad(t, i) * 0.7 });
if (contacts.length) {
  const im = new THREE.InstancedMesh(shadowGeo, shadowMat, contacts.length);
  const dummy = new THREE.Object3D();
  contacts.forEach((c, i) => {
    dummy.position.set(c.x, elevAt(c.x, c.y) + 0.075, c.y);
    dummy.scale.set(c.sx, 1, c.sz); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    im.setMatrixAt(i, dummy.matrix);
  });
  im.renderOrder = 1;
  scene.add(im);
}

/* ---- water ripples: a few light streaks (the layer drifts) -------------- */
let rippleMesh = null;
{
  const rip = toon(0x9fd6dd); rip.side = THREE.DoubleSide;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const geos = [];
  for (const poly of DATA.water) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let i = 0; i < 40; i++) {
      const w = 3 + rnd() * 7;
      const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
      if (!inPoly(p, poly)) continue; // ripples stay in the water
      const g = new THREE.PlaneGeometry(w, 0.35);
      g.rotateX(-Math.PI / 2); g.translate(p[0], 0.16, p[1]);
      geos.push(g);
    }
  }
  if (geos.length) { rippleMesh = new THREE.Mesh(mergeGeometries(geos), rip); scene.add(rippleMesh); }
}

/* ---- labels: street names + landmark markers (canvas sprites) ----------- */
const labelGroup = new THREE.Group();
scene.add(labelGroup);
/* Latin falls back to a mincho face for CJK place names, so 花見小路 and
 * 八坂の塔 get drawn in a serif that matches Georgia rather than a sans box. */
const SERIF = 'Georgia, "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Songti SC", serif';
const isCJK = s => /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(s);
function textSprite(text, { font = `italic 52px ${SERIF}`, color = '#2a2620', dot = null, mPerChar = 1.6 } = {}) {
  if (isCJK(text)) mPerChar *= 1.9;   // full-width glyphs: keep the label height steady
  const pad = 28, dotW = dot ? 40 : 0;
  const cv = document.createElement('canvas');
  let cx = cv.getContext('2d');
  cx.font = font;
  cv.width = Math.ceil(cx.measureText(text).width) + pad * 2 + dotW;
  cv.height = 96;
  cx = cv.getContext('2d');
  cx.font = font; cx.textBaseline = 'middle'; cx.lineJoin = 'round';
  if (dot) { cx.fillStyle = dot; cx.beginPath(); cx.arc(pad - 4, 48, 12, 0, 6.29); cx.fill(); }
  cx.lineWidth = 8; cx.strokeStyle = '#f4f1ec';
  cx.strokeText(text, pad + dotW, 50);
  cx.fillStyle = color; cx.fillText(text, pad + dotW, 50);
  const tex = new THREE.CanvasTexture(cv);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, opacity: 0.92 }));
  const w = text.length * mPerChar + (dot ? 4 : 0);
  sp.scale.set(w, w * cv.height / cv.width, 1);
  sp.renderOrder = 20;
  sp.layers.set(1); // overlay layer: kept out of the water reflection
  return sp;
}
{
  // one label per street name, at the midpoint of its longest run
  const byName = new Map();
  for (const r of DATA.roads || []) {
    if (!r.name) continue;
    let len = 0;
    for (let i = 0; i < r.pts.length - 1; i++) len += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
    if (len < 25) continue;
    const cur = byName.get(r.name);
    if (!cur || len > cur.len) byName.set(r.name, { r, len });
  }
  for (const { r, len } of byName.values()) {
    let acc = 0, p = r.pts[0];
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + d >= len / 2) { const t = (len / 2 - acc) / (d || 1); p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; break; }
      acc += d;
    }
    const sp = textSprite(r.name);
    sp.position.set(p[0], elevAt(p[0], p[1]) + 0.6, p[1]);
    labelGroup.add(sp);
  }
  /* landmark labels: keep the significant one when several sit on the same
   * compound (a temple shrine, its halls and its pagoda are one sight) */
  const rank = { pagoda: 6, castle: 6, lighthouse: 6, cathedral: 5, church: 5, temple: 5, shrine: 4, sight: 3, historic: 2 };
  const kept = [];
  for (const q of (DATA.pois || []).slice().sort((a, b) => (rank[b.kind] || 0) - (rank[a.kind] || 0))) {
    if (kept.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 10)) continue;
    kept.push(q);
  }
  for (const q of kept) {
    const sp = textSprite(q.name, { font: `600 40px ${SERIF}`, color: '#b8483b', dot: '#b8483b', mPerChar: 1.1 });
    sp.position.set(q.x, elevAt(q.x, q.y) + 1.2, q.y);
    labelGroup.add(sp);
  }
}

/* ---- rain: slanted streaks that follow the view -------------------------- */
let rainMesh = null, rainArr = null, rainDrops = [];
if ((DATA.wx || []).includes('rain')) {
  let s2 = 31;
  const r2 = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 420; i++) rainDrops.push({ x0: (r2() * 2 - 1) * 70, z0: (r2() * 2 - 1) * 70, ph: r2() * 42, sp: 26 + r2() * 10 });
  rainArr = new Float32Array(rainDrops.length * 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
  rainMesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fb4bd, transparent: true, opacity: 0.5 }));
  rainMesh.visible = wxMode === 'rain';
  scene.add(rainMesh);
}
function updateRain(t) {
  if (!rainMesh) return;
  const cx = controls.target.x, cz = controls.target.z;
  rainDrops.forEach((d, i) => {
    const y = 42 - ((t * d.sp + d.ph) % 42);
    const x = cx + d.x0 + (42 - y) * 0.22, z = cz + d.z0;
    rainArr[i * 6] = x; rainArr[i * 6 + 1] = y; rainArr[i * 6 + 2] = z;
    rainArr[i * 6 + 3] = x - 0.3; rainArr[i * 6 + 4] = y - 1.3; rainArr[i * 6 + 5] = z;
  });
  rainMesh.geometry.attributes.position.needsUpdate = true;
}

/* ---- gulls: three ink strokes circling the plot ------------------------- */
const gulls = [];
{
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 32;
  const cx = cv.getContext('2d');
  cx.strokeStyle = '#2a2620'; cx.lineWidth = 4; cx.lineCap = 'round';
  cx.beginPath(); cx.moveTo(6, 22); cx.quadraticCurveTo(18, 8, 32, 20); cx.quadraticCurveTo(46, 8, 58, 22); cx.stroke();
  const tex = new THREE.CanvasTexture(cv);
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.7, depthTest: false }));
    sp.scale.set(5, 2.5, 1); sp.renderOrder = 21;
    sp.layers.set(1);
    scene.add(sp); gulls.push(sp);
  }
}
/* the reflection camera clones the main camera's layers; drop the overlay
 * layer so labels and gulls never appear in the water */
camera.layers.enable(1);
for (const r of reflectors) r.getReflectionCamera(camera).layers.disable(1);

/* ---- fascia signs: named shops from the map, on their street face ------- */
for (const s of DATA.signs || []) {
  const bb = DATA.buildings.find(b => b.shopName === s.text);
  const base = bb ? bb.ring.reduce((sum, p) => sum + elevAt(p[0], p[1]), 0) / bb.ring.length : elevAt(s.x, s.y);
  const cv = document.createElement('canvas');
  let cx = cv.getContext('2d');
  const font = `600 40px ${SERIF}`;
  cx.font = font;
  cv.width = Math.ceil(cx.measureText(s.text).width) + 24; cv.height = 64;
  cx = cv.getContext('2d');
  cx.fillStyle = s.col || '#526e75'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.font = font; cx.textBaseline = 'middle'; cx.fillStyle = '#f3ead6';
  cx.fillText(s.text, 12, 34);
  const tex = new THREE.CanvasTexture(cv);
  const w = Math.min(s.text.length * 0.3 + 0.6, 6);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * cv.height / cv.width), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.set(s.x + s.nx * 0.3, base + s.fh * 0.92, s.y + s.ny * 0.3);
  m.rotation.y = Math.atan2(s.nx, s.ny);
  scene.add(m);
}

/* ---- toolbar: PNG export, auto-rotate, labels; camera in the URL hash ---- */
const $ = id => document.getElementById(id);
/* page chrome i18n (?lang=zh) */
const LANG = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en';
const T = {
  en: { region: 'Ink City · from OpenStreetMap', hint: 'drag to turn · scroll to zoom',
    foot1: 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL). Ink City engine: MIT.',
    foot2: 'self-contained · opens from disk', png: '⤓ PNG', spin: '↻ spin', labels: 'Aa labels', dusk: '☾ dusk',
    view: '◎ view', rain: '☂ rain', about: 'notes & sources',
    status: (b, t, s) => `${b} buildings · ${t} trees · ${s} m plot` },
  zh: { region: 'Ink City · 来自 OpenStreetMap', hint: '拖动旋转 · 滚轮缩放',
    foot1: '地图数据 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 贡献者（ODbL）。Ink City 引擎：MIT。',
    foot2: '单文件 · 可离线打开', png: '⤓ 导出', spin: '↻ 旋转', labels: 'Aa 标注', dusk: '☾ 黄昏',
    view: '◎ 视角', rain: '☂ 雨', about: '说明与来源',
    status: (b, t, s) => `${b} 栋建筑 · ${t} 棵树 · ${s} 米见方` },
}[LANG];
document.documentElement.lang = LANG;
$('region').textContent = T.region;
$('hint').textContent = T.hint;
$('foot1').innerHTML = T.foot1;
$('foot2').textContent = T.foot2;
$('b-png').textContent = T.png;
$('b-spin').textContent = T.spin;
$('b-labels').textContent = T.labels;
$('b-dusk').textContent = T.dusk;
$('b-png').addEventListener('click', () => {
  renderer.setClearColor(new THREE.Color(PAPER), 1);
  renderer.render(scene, camera);
  const a = document.createElement('a');
  a.download = (DATA.meta.place || 'inkcity').replace(/[^\w-]+/g, '-').toLowerCase() + '.png';
  a.href = renderer.domElement.toDataURL('image/png');
  a.click();
  renderer.setClearColor(0x000000, 0);
});
$('b-spin').addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  controls.autoRotateSpeed = 0.7;
  $('b-spin').classList.toggle('on', controls.autoRotate);
});
$('b-labels').classList.add('on');
$('b-labels').addEventListener('click', () => {
  labelGroup.visible = !labelGroup.visible;
  $('b-labels').classList.toggle('on', labelGroup.visible);
});
let dusk = false;
const SNOW = new THREE.Color('#f3f1ea');
function applyDusk(on) {
  dusk = on;
  document.body.classList.toggle('dusk', on);
  $('b-dusk').classList.toggle('on', on);
  for (const s of duskSwap) {
    const c = (on ? s.dusk : s.day).clone();
    if (season === 'winter' && s.winterK) c.lerp(SNOW, s.winterK);
    s.m.color.copy(c);
  }
  for (const f of [facadeMaterial]) f.uniforms.dusk.value = on ? 1 : 0;
  for (const u of duskUniforms) u.value.set(on ? (DATA.paletteDusk || {}).water || DATA.palette.water : DATA.palette.water);
  sun.color.set(on ? 0xffb070 : 0xfff4e0); sun.intensity = on ? 0.95 : 1.15;
  ambient.color.set(on ? 0x9aa8c8 : 0xffffff); ambient.intensity = on ? 0.4 : 0.55;
}
$('b-dusk').addEventListener('click', () => applyDusk(!dusk));
if (new URLSearchParams(location.search).has('dusk')) applyDusk(true);
const bSe = $('b-season');
if (SEASONS.length > 1) {
  const lab = { spring: '🌸', summer: '☀', autumn: '🍂', winter: '❄' };
  bSe.style.display = '';
  bSe.textContent = (lab[season] || '') + ' ' + season;
  bSe.addEventListener('click', () => {
    season = SEASONS[(SEASONS.indexOf(season) + 1) % SEASONS.length];
    bSe.textContent = (lab[season] || '') + ' ' + season;
    setTreeColors(); setLifeColours(); applyDusk(dusk);
  });
}
if (season !== 'summer') { setTreeColors(); setLifeColours(); applyDusk(dusk); }
function writeHash() {
  const p = camera.position, t = controls.target;
  const ts = (Math.abs(t.x) > 0.1 || Math.abs(t.z) > 0.1) ? `&t=${t.x.toFixed(1)},${t.z.toFixed(1)}` : '';
  history.replaceState(null, '', `#p=${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}&z=${camera.zoom.toFixed(2)}${ts}`);
}
controls.addEventListener('end', writeHash);

/* ---- notes & credits dialog ---------------------------------------------- */
{
  const bAb = $('b-about');
  if ((DATA.notes || []).length || (DATA.credits || []).length) {
    bAb.style.display = '';
    bAb.textContent = T.about;
    $('dlg-title').textContent = T.about;
    const esc2 = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    $('dlg-body').innerHTML = (DATA.notes || []).map(n =>
      `<h3>${esc2(n.title)}</h3><p>${esc2(n.text)}${(n.links || []).map(l => ` <a href="${esc2(l.url)}" target="_blank" rel="noopener">${esc2(l.label)} ↗</a>`).join('')}</p>`
    ).join('') + ((DATA.credits || []).length ? `<h3>Credits</h3><p>${DATA.credits.map(c => `<a href="${esc2(c.url)}" target="_blank" rel="noopener">${esc2(c.label)}</a>`).join(' · ')}</p>` : '');
    bAb.addEventListener('click', () => $('dlg').showModal());
    $('dlg-x').addEventListener('click', () => $('dlg').close());
    if (new URLSearchParams(location.search).has('about')) $('dlg').showModal();
  }
}

/* ---- named views + rain toggle ------------------------------------------ */
const bVi = $('b-view'), bWx = $('b-wx');
function applyView(v, instant) {
  const K = half * 2.2, dl = Math.hypot(v.dir[0], v.dir[1]) || 1;
  const tp = new THREE.Vector3(v.t[0] + v.dir[0] / dl * K, K * 0.95, v.t[1] + v.dir[1] / dl * K);
  const tt = new THREE.Vector3(v.t[0], elevAt(v.t[0], v.t[1]), v.t[1]);
  const tz = v.zoom || 2.5;
  if (instant || STILL) { camera.position.copy(tp); controls.target.copy(tt); camera.zoom = tz; camera.updateProjectionMatrix(); controls.update(); }
  else tween = { t0: performance.now(), dur: 900, fp: camera.position.clone(), tp, ft: controls.target.clone(), tt, fz: camera.zoom, tz };
}
{
  const views = DATA.views || [];
  if (views.length) {
    let ix = -1;
    bVi.style.display = '';
    bVi.textContent = T.view;
    bVi.addEventListener('click', () => {
      ix = (ix + 1) % views.length;
      bVi.textContent = '◎ ' + views[ix].label;
      bVi.classList.toggle('on', ix >= 0);
      applyView(views[ix]);
    });
    const prm = new URLSearchParams(location.search);
    // a style can name the view the page opens on (a pagoda plot should open on
    // the pagoda) — unless the URL already carries a shared camera
    const vpar = prm.get('view') || (camFromHash ? '' : DATA.view0 || '');
    const v0 = vpar && views.find(x => x.id === vpar);
    if (v0) { ix = views.indexOf(v0); bVi.textContent = '◎ ' + v0.label; bVi.classList.add('on'); applyView(v0, true); }
  }
  if (rainMesh) {
    bWx.style.display = '';
    bWx.textContent = T.rain;
    bWx.classList.toggle('on', wxMode === 'rain');
    bWx.addEventListener('click', () => {
      wxMode = wxMode === 'rain' ? 'none' : 'rain';
      rainMesh.visible = wxMode === 'rain';
      bWx.classList.toggle('on', wxMode === 'rain');
      if (STILL) { updateRain(0); lifeTick(0); }
    });
  }
}

/* ---- resize / loop ------------------------------------------------------ */
function resize() {
  const a = innerWidth / innerHeight;
  camera.left = -frustum * a; camera.right = frustum * a; camera.top = frustum; camera.bottom = -frustum;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  inkHalfH.value = Math.max(1, innerHeight / 2);   // ink is measured in CSS px
}
addEventListener('resize', resize); resize();
function animate(t) {
  inkWorldHalf.value = frustum / camera.zoom;   // the ink cap tracks how zoomed in we are
  boatTick(t);
  lifeTick(t);
  if (rippleMesh) rippleMesh.position.x = Math.sin(t * 0.25) * 0.6;
  gulls.forEach((g, i) => {
    const a = t * 0.12 + i * 2.1;
    g.position.set(Math.cos(a) * (60 + i * 18), 46 + i * 7 + Math.sin(t * 0.7 + i) * 2, Math.sin(a) * (60 + i * 18));
  });
}
renderer.setAnimationLoop(() => {
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.t0) / tween.dur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.position.lerpVectors(tween.fp, tween.tp, e);
    controls.target.lerpVectors(tween.ft, tween.tt, e);
    camera.zoom = tween.fz + (tween.tz - tween.fz) * e;
    camera.updateProjectionMatrix();
    if (k >= 1) tween = null;
  }
  controls.update();
  animate(STILL ? 0 : performance.now() / 1000);
  if (wxMode === 'rain') updateRain(STILL ? 0 : performance.now() / 1000);
  renderer.render(scene, camera);
  if (!statsDone && new URLSearchParams(location.search).has('stats')) {
    document.getElementById('status').textContent += ` · ${renderer.info.render.calls} draw calls`;
    statsDone = true;
  }
});

document.getElementById('title').textContent = DATA.meta.place || 'Ink City';
document.getElementById('status').textContent = T.status(DATA.buildings.length, DATA.trees.length, DATA.meta.size);
