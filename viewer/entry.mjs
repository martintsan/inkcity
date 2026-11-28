/**
 * viewer/entry.mjs — the inkcity engine. three.js with a real depth buffer (no
 * painter-sort artefacts), a 3-band toon shader + ink outlines reproducing the
 * hand-drawn isometric look: warm paper, flat colour, fine ink. Isometric
 * orthographic camera; orbit/zoom; research-driven local colourways.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DATA = window.__DATA__;
const INK = 0x231e16;
const PAPER = DATA.palette.ground;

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
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.enablePan = false; controls.minZoom = 0.5; controls.maxZoom = 6;
controls.maxPolarAngle = Math.PI * 0.49;

/* ---- light + toon ramp -------------------------------------------------- */
scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.15);
sun.position.set(120, 200, 80);
scene.add(sun);

const ramp = new Uint8Array([110, 175, 255]); // 3 flat bands, like the kit's tone() l/m/d
const gradientMap = new THREE.DataTexture(ramp, 3, 1, THREE.RedFormat);
gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
gradientMap.needsUpdate = true;
const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap });

/* Procedural facade: 3-band toon walls + window grids, shutters and a ground-floor
 * shopfront. Walls are built one quad per footprint edge with uv.x = bay index
 * along that edge, so windows align per face and are never cut at corners. */
const FACADE_VS = `
  varying vec3 vN; varying vec2 vUv;
  void main(){ vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const FACADE_FS = `
  precision highp float;
  varying vec3 vN; varying vec2 vUv;
  uniform vec3 wall, shutter, awning, glass, ink, lightDir;
  uniform float shop;
  vec3 band(vec3 c, float d){ return d>0.25 ? c : (d>-0.15 ? c*0.82 : c*0.6); }
  void main(){
    vec3 n = normalize(vN);
    float d = dot(n, normalize(lightDir));
    vec3 col = band(wall, d);
    if(abs(n.y) < 0.5){
      float fu = fract(vUv.x);
      float fv = fract(vUv.y);
      float fl = floor(vUv.y);
      if(fl < 0.5 && shop > 0.5){
        // ground-floor shopfront: big glass + awning band
        if(fv>0.15 && fv<0.7 && fu>0.08 && fu<0.92) col = band(glass, d);
        if(fv>0.72 && fv<0.9) col = band(awning, d);
      } else {
        bool win = fu>0.30 && fu<0.70 && fv>0.34 && fv<0.80;
        bool shut = (fu>0.14 && fu<0.30 || fu>0.70 && fu<0.86) && fv>0.34 && fv<0.80;
        if(win) col = band(glass, d);
        if(shut) col = band(shutter, d);
        // fine ink frame + sill
        bool frame = (fu>0.285 && fu<0.30 || fu>0.70 && fu<0.715) && fv>0.32 && fv<0.82;
        bool sill = fu>0.28 && fu<0.72 && fv>0.32 && fv<0.345;
        if(frame || sill) col = ink;
      }
      if(fv < 0.03) col = mix(col, ink, 0.2);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;
function facadeMat(b) {
  return new THREE.ShaderMaterial({
    vertexShader: FACADE_VS, fragmentShader: FACADE_FS,
    uniforms: {
      wall: { value: new THREE.Color(b.wall) }, shutter: { value: new THREE.Color(b.shutter) },
      awning: { value: new THREE.Color(b.awning) }, glass: { value: new THREE.Color(0x3a4a5a) },
      ink: { value: new THREE.Color(INK) }, lightDir: { value: new THREE.Vector3(0.5, 0.8, 0.35) },
      shop: { value: b.shop ? 1 : 0 },
    },
  });
}

/* ink outline: back-face shell pushed along normals (crisp silhouette + edges) */
function outline(mesh, thickness = 0.18) {
  const mat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>\ntransformed += normal * ${thickness.toFixed(3)};`);
  };
  const shell = new THREE.Mesh(mesh.geometry, mat);
  shell.position.copy(mesh.position); shell.rotation.copy(mesh.rotation); shell.scale.copy(mesh.scale);
  mesh.add(shell); shell.position.set(0, 0, 0); shell.rotation.set(0, 0, 0); shell.scale.set(1, 1, 1);
  return mesh;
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
function wallGeometry(b) {
  let ring = b.ring;
  if (ringArea(ring) < 0) ring = ring.slice().reverse(); // always CCW: outward winding
  const n = ring.length;
  const levels = Math.max(1, b.levels), bayW = b.bayW || 3.8, H = b.height;
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i], c = ring[(i + 1) % n];
    const dx = c[0] - a[0], dy = c[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.25) continue;
    const nx = dy / len, ny = -dx / len;
    const nb = len < 2.2 ? 0 : Math.max(1, Math.round(len / bayW));
    const u0 = nb ? 0 : -1, u1 = nb ? nb : -1;
    const N = [nx, 0, ny];
    const push = (x, y, z, u, v) => { pos.push(x, y, z); nor.push(...N); uv.push(u, v); };
    push(a[0], 0, a[1], u0, 0); push(a[0], H, a[1], u0, levels); push(c[0], H, c[1], u1, levels);
    push(a[0], 0, a[1], u0, 0); push(c[0], H, c[1], u1, levels); push(c[0], 0, c[1], u1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/* ---- ground slab (the paper plot with an ink edge) ---------------------- */
{
  const g = new THREE.BoxGeometry(half * 2, 3, half * 2);
  const m = new THREE.Mesh(g, toon(DATA.palette.slab));
  m.position.y = -1.5;
  scene.add(outline(m, 0.25));
  const top = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), toon(PAPER));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.02;
  scene.add(top);
}

/* ---- water -------------------------------------------------------------- */
for (const poly of DATA.water) {
  if (poly.length < 3) continue;
  const s = new THREE.Shape();
  poly.forEach(([x, y], i) => i ? s.lineTo(x, -y) : s.moveTo(x, -y));
  s.closePath();
  const wm = toon(DATA.palette.water); wm.side = THREE.DoubleSide;
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), wm);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.12;
  scene.add(m);
}
/* lawns + wood floors */
for (const l of DATA.lawns) {
  const poly = l.poly;
  if (!poly || poly.length < 3) continue;
  const s = new THREE.Shape();
  poly.forEach(([x, y], i) => i ? s.lineTo(x, -y) : s.moveTo(x, -y));
  s.closePath();
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), toon(l.kind === 'wood' ? DATA.palette.wood : DATA.palette.grass));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.06;
  scene.add(m);
}

/* ---- roads: flat ribbons + fine ink edges; steps get tread marks --------- */
{
  const inkLine = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.45 });
  const walkCol = new THREE.Color(DATA.palette.pavement).multiplyScalar(0.9);
  const motorCol = new THREE.Color(DATA.palette.road);
  const ribbon = (pts, w, y, mat) => {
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
    const pos = [], nor = [];
    for (let i = 0; i < n - 1; i++) {
      const q = [L[i], L[i + 1], R[i + 1], R[i]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], y, q[k][1]); nor.push(0, 1, 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide;
    scene.add(m);
    for (const edge of [L, R]) {
      const lg = new THREE.BufferGeometry().setFromPoints(edge.map(p => new THREE.Vector3(p[0], y + 0.01, p[1])));
      scene.add(new THREE.Line(lg, inkLine));
    }
  };
  for (const r of DATA.roads || []) {
    const col = r.kind === 'motor' ? motorCol : walkCol;
    ribbon(r.pts, r.w, 0.035, toon(col));
    if (r.kind === 'steps') {
      // tread marks across the flight every ~1.1 m
      const tread = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
      let acc = 0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        for (let t = 1.1 - acc; t < len; t += 1.1) {
          const cx = a[0] + ux * t, cy = a[1] + uy * t, hw = r.w / 2;
          const g = new THREE.BufferGeometry();
          const q = [[cx + nx * hw - ux * 0.09, cy + ny * hw - uy * 0.09], [cx + nx * hw + ux * 0.09, cy + ny * hw + uy * 0.09], [cx - nx * hw + ux * 0.09, cy - ny * hw + uy * 0.09], [cx - nx * hw - ux * 0.09, cy - ny * hw - uy * 0.09]];
          const pos = []; for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k][0], 0.05, q[k][1]);
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          scene.add(new THREE.Mesh(g, tread));
        }
        acc = (acc + len) % 1.1;
      }
    }
  }
}

/* ---- buildings ---------------------------------------------------------- */
const roofMat = (c) => toon(c);
for (const b of DATA.buildings) {
  const wall = new THREE.Mesh(wallGeometry(b), facadeMat(b));
  scene.add(outline(wall, 0.16));
  // top cap (visible on flat roofs; hidden under pitched ones)
  const cap = new THREE.Mesh(new THREE.ShapeGeometry(footprintShape(b.ring)), toon(b.roof.type === 'flat' ? b.roof.color : b.wall));
  cap.rotation.x = -Math.PI / 2; cap.position.y = b.height;
  scene.add(cap);

  // roof: gabled/hipped prism when the footprint is near-rectangular; otherwise
  // a low hip fan whose eaves follow the actual ring (no OBB overhang).
  if (b.obb && b.roof.type !== 'flat') {
    const { c, ax, L, W } = b.obb;
    const tan = Math.tan(b.roof.pitch * Math.PI / 180);
    const rect = Math.abs(ringArea(b.ring)) / (L * W);
    const pos = [];
    const V = (p, z) => new THREE.Vector3(p[0], z, p[1]);
    const quad = (a, bb, cc, dd) => { pos.push(a, bb, cc, a, cc, dd); };
    const z0 = b.height;
    if (rect > 0.85) {
      const rise = (W / 2) * tan;
      const ux = ax[0], uy = ax[1];          // long axis (ridge)
      const vx = -uy, vy = ux;               // across
      const hl = L / 2 + 0.35, hw = W / 2 + 0.35;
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
    rg.computeVertexNormals();
    const roof = new THREE.Mesh(rg, roofMat(b.roof.color));
    roof.material.side = THREE.DoubleSide;
    scene.add(outline(roof, 0.14));
  }
}

/* ---- trees: illustrated crowns (flat blobs) + trunk --------------------- */
{
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1, 6);
  const greens = DATA.season === 'autumn'
    ? [0xd98a3d, 0xc9762f, 0xb5a03c, 0x82bd63, 0x6fae5a]
    : [0x6fae5a, 0x82bd63, 0x5f9e4f, 0x93c46f, 0x7ab35f];
  const trunkMat = toon(0x7a5a3a);
  const dummy = new THREE.Object3D();
  const crowns = new THREE.InstancedMesh(crownGeo, toon(0xffffff), DATA.trees.length);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, DATA.trees.length);
  const col = new THREE.Color();
  DATA.trees.forEach((t, i) => {
    const r = 2.0 + ((i * 7) % 5) * 0.45;
    const tall = (i % 4 === 0) ? 1.25 : 0.82; // some columnar, some round
    dummy.position.set(t.x, t.h * 0.62, t.y);
    dummy.scale.set(r, r * tall, r);
    dummy.rotation.y = (i * 1.7) % 6.28;
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
    crowns.setColorAt(i, col.setHex(greens[(i * 3) % greens.length]));
    dummy.position.set(t.x, t.h * 0.22, t.y);
    dummy.scale.set(1, t.h * 0.45, 1); dummy.rotation.y = 0;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
  });
  crowns.instanceColor.needsUpdate = true;
  scene.add(crowns); scene.add(trunks);
}

/* ---- boats: hull + cabin, moored along the quay ------------------------- */
{
  const hulls = [0xf3efe4, 0x2f5f8a, 0xb8483b, 0x3f6e9a, 0xe8e2d0];
  for (const b of DATA.boats) {
    const L = b.l || 7, W = L * 0.3;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(L, 0.7, W), toon(hulls[(b.k || 0) % hulls.length]));
    hull.position.set(b.x, 0.45, b.y); hull.rotation.y = -(b.a || 0);
    scene.add(outline(hull, 0.1));
    const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.3, 0.7, W * 0.7), toon(0xf6f3ea));
    cab.position.set(b.x - Math.cos(b.a || 0) * L * 0.15, 1.0, b.y + Math.sin(b.a || 0) * L * 0.15);
    cab.rotation.y = -(b.a || 0);
    scene.add(cab);
  }
}

/* ---- water ripples: a few light streaks --------------------------------- */
{
  const rip = toon(0x9fd6dd); rip.side = THREE.DoubleSide;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const poly of DATA.water) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let i = 0; i < 40; i++) {
      const w = 3 + rnd() * 7;
      const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
      if (!inPoly(p, poly)) continue; // ripples stay in the water
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.35), rip);
      m.rotation.x = -Math.PI / 2;
      m.position.set(p[0], 0.16, p[1]);
      scene.add(m);
    }
  }
}

/* ---- labels: street names + landmark markers (canvas sprites) ----------- */
const labelGroup = new THREE.Group();
scene.add(labelGroup);
function textSprite(text, { font = 'italic 52px Georgia, serif', color = '#2a2620', dot = null, mPerChar = 1.6 } = {}) {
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
    sp.position.set(p[0], 0.6, p[1]);
    labelGroup.add(sp);
  }
  for (const q of DATA.pois || []) {
    const sp = textSprite(q.name, { font: '600 54px Georgia, serif', color: '#b8483b', dot: '#b8483b', mPerChar: 1.8 });
    sp.position.set(q.x, 1.2, q.y);
    labelGroup.add(sp);
  }
}

/* ---- toolbar: PNG export, auto-rotate, labels; camera in the URL hash ---- */
const $ = id => document.getElementById(id);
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
function writeHash() {
  const p = camera.position;
  history.replaceState(null, '', `#p=${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}&z=${camera.zoom.toFixed(2)}`);
}
controls.addEventListener('end', writeHash);
{
  const m = location.hash.match(/p=([-0-9.,]+)&z=([0-9.]+)/);
  if (m) {
    const [x, y, z] = m[1].split(',').map(Number);
    if ([x, y, z].every(Number.isFinite)) camera.position.set(x, y, z);
    const z2 = parseFloat(m[2]);
    if (Number.isFinite(z2) && z2 > 0) { camera.zoom = z2; camera.updateProjectionMatrix(); }
  }
}

/* ---- resize / loop ------------------------------------------------------ */
function resize() {
  const a = innerWidth / innerHeight;
  camera.left = -frustum * a; camera.right = frustum * a; camera.top = frustum; camera.bottom = -frustum;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

document.getElementById('title').textContent = DATA.meta.place || 'Ink City';
document.getElementById('status').textContent = `${DATA.buildings.length} buildings · ${DATA.trees.length} trees · ${DATA.meta.size} m plot`;
