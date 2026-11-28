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
 * shopfront, computed in the fragment shader from world position so every face of
 * every footprint gets dressed automatically. Richer than a painted-on elevation. */
const FACADE_VS = `
  varying vec3 vN; varying vec3 vW;
  void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FACADE_FS = `
  precision highp float;
  varying vec3 vN; varying vec3 vW;
  uniform vec3 wall, shutter, awning, glass, ink, lightDir;
  uniform float floorH, bayW, levels, shop;
  vec3 band(vec3 c, float d){ return d>0.25 ? c : (d>-0.15 ? c*0.82 : c*0.6); }
  void main(){
    vec3 n = normalize(vN);
    float d = dot(n, normalize(lightDir));
    vec3 col = band(wall, d);
    if(abs(n.y) < 0.5){
      vec3 t = normalize(vec3(-n.z, 0.0, n.x));
      float u = dot(vW, t);
      float v = vW.y;
      float fu = fract(u / bayW);
      float fv = fract(v / floorH);
      float fl = floor(v / floorH);
      // window glass
      bool win = fu>0.28 && fu<0.72 && fv>0.32 && fv<0.82 && fl>=0.0;
      // shutters either side
      bool shut = (fu>0.12 && fu<0.28 || fu>0.72 && fu<0.88) && fv>0.32 && fv<0.82;
      if(fl < 0.9 && shop>0.5){
        // ground-floor shopfront: big glass + awning band
        if(fv>0.15 && fv<0.7 && fu>0.1 && fu<0.9) col = band(glass, d);
        if(fv>0.72 && fv<0.9) col = band(awning, d);
      } else {
        if(win) col = band(glass, d);
        if(shut) col = band(shutter, d);
        // ink window frame
        bool frame = (fu>0.26 && fu<0.30 || fu>0.70 && fu<0.74) && fv>0.30 && fv<0.84;
        bool sill = fu>0.26 && fu<0.74 && fv>0.30 && fv<0.34;
        if(frame || sill) col = ink;
      }
      // floor line
      if(fv < 0.04) col = mix(col, ink, 0.25);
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
      floorH: { value: b.height / Math.max(1, b.levels) }, bayW: { value: 3.0 },
      levels: { value: b.levels }, shop: { value: b.shop ? 1 : 0 },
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
/* lawns */
for (const poly of DATA.lawns) {
  if (poly.length < 3) continue;
  const s = new THREE.Shape();
  poly.forEach(([x, y], i) => i ? s.lineTo(x, -y) : s.moveTo(x, -y));
  s.closePath();
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), toon(DATA.palette.grass));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.06;
  scene.add(m);
}

/* ---- buildings ---------------------------------------------------------- */
const roofMat = (c) => toon(c);
for (const b of DATA.buildings) {
  const shape = footprintShape(b.ring);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height, bevelEnabled: false });
  const wall = new THREE.Mesh(geo, facadeMat(b));
  wall.rotation.x = -Math.PI / 2;
  scene.add(outline(wall, 0.16));

  // roof: a gabled/hipped prism over the oriented box
  if (b.obb && b.roof.type !== 'flat') {
    const { c, ax, L, W } = b.obb;
    const rise = (W / 2) * Math.tan(b.roof.pitch * Math.PI / 180);
    const ux = ax[0], uy = ax[1];          // long axis (ridge)
    const vx = -uy, vy = ux;               // across
    const hl = L / 2 + 0.35, hw = W / 2 + 0.35;
    const z0 = b.height, z1 = b.height + rise;
    // ridge endpoints (along long axis), eaves corners
    const r0 = [c[0] - ux * hl, c[1] - uy * hl], r1 = [c[0] + ux * hl, c[1] + uy * hl];
    const e = [
      [c[0] - ux * hl - vx * hw, c[1] - uy * hl - vy * hw],
      [c[0] + ux * hl - vx * hw, c[1] + uy * hl - vy * hw],
      [c[0] + ux * hl + vx * hw, c[1] + uy * hl + vy * hw],
      [c[0] - ux * hl + vx * hw, c[1] - uy * hl + vy * hw],
    ];
    const V = (p, z) => new THREE.Vector3(p[0], z, p[1]);
    const pos = [];
    const quad = (a, bb, cc, dd) => { pos.push(a, bb, cc, a, cc, dd); };
    // two sloped faces (ridge → eaves)
    quad(V(r0, z1), V(r1, z1), V(e[1], z0), V(e[0], z0));
    quad(V(r1, z1), V(r0, z1), V(e[3], z0), V(e[2], z0));
    // two gable triangles
    pos.push(V(r0, z1), V(e[0], z0), V(e[3], z0));
    pos.push(V(r1, z1), V(e[2], z0), V(e[1], z0));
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
  const greens = [0x6fae5a, 0x82bd63, 0x5f9e4f, 0x93c46f, 0x7ab35f, 0xd98a3d, 0xc9762f]; // last two: autumn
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
    for (let i = 0; i < 26; i++) {
      const w = 3 + rnd() * 7;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.35), rip);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x0 + rnd() * (x1 - x0), 0.16, y0 + rnd() * (y1 - y0));
      scene.add(m);
    }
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
