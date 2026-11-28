/**
 * scripts/geo.mjs — pure computational geometry for the prep pipeline, kept
 * separate so it can be unit-tested (node --test). Local coords: x east, y north,
 * metres from the plot centre. Methods are standard (shoelace centroid,
 * minimum-area oriented box, Sutherland–Hodgman clip, Liang–Barsky segment clip,
 * ray-cast point-in-polygon); written fresh for this project.
 */

export function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; const cr = x0 * y1 - x1 * y0; a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr; }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return [cx / (6 * a), cy / (6 * a)];
}

export function obb(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const ang = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(-ang), s = Math.sin(-ang);
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
    for (const [x, y] of pts) { const rx = x * c - y * s, ry = x * s + y * c; mnx = Math.min(mnx, rx); mxx = Math.max(mxx, rx); mny = Math.min(mny, ry); mxy = Math.max(mxy, ry); }
    const area = (mxx - mnx) * (mxy - mny);
    if (!best || area < best.area) { const lx = (mnx + mxx) / 2, ly = (mny + mxy) / 2, cc = Math.cos(ang), ss = Math.sin(ang); best = { area, c: [lx * cc - ly * ss, lx * ss + ly * cc], ax: [cc, ss], L: mxx - mnx, W: mxy - mny }; }
  }
  return best;
}

export const areaOf = r => { let a = 0; for (let i = 0; i < r.length; i++) { const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a / 2); };

export function intersect(p1, p2, a, b) {
  const d1 = (b[0] - a[0]) * (p1[1] - a[1]) - (b[1] - a[1]) * (p1[0] - a[0]);
  const d2 = (b[0] - a[0]) * (p2[1] - a[1]) - (b[1] - a[1]) * (p2[0] - a[0]);
  const t = d1 / (d1 - d2 || 1e-9);
  return [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
}

export function clipPoly(poly, h) {
  let out = poly;
  const edges = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  for (const [a, b] of edges) {
    const inp = out; out = [];
    const side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      const sc = side(cur), sp = side(prev);
      if (sc >= 0) { if (sp < 0) out.push(intersect(prev, cur, a, b)); out.push(cur); }
      else if (sp >= 0) out.push(intersect(prev, cur, a, b));
    }
  }
  return out;
}

export function clipSeg(a, b, h) { // Liang–Barsky against the plot square
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  const p = [-dx, dx, -dy, dy], q = [a[0] + h, h - a[0], a[1] + h, h - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}

export function clipLine(pts, h) {
  const runs = []; let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSeg(pts[i], pts[i + 1], h);
    if (!seg) { cur = null; continue; }
    if (cur && Math.hypot(cur[cur.length - 1][0] - seg[0][0], cur[cur.length - 1][1] - seg[0][1]) < 0.01) cur.push(seg[1]);
    else { cur = seg; runs.push(cur); }
  }
  return runs.filter(r => r.length >= 2);
}

export function inPoly(p, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

/* nearest point on the plot perimeter, with arc-length position */
export function perim(p, h) {
  const edges = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  let best = null, acc = 0;
  for (const [a, b] of edges) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len); t = Math.max(0, Math.min(1, t));
    const q = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.d) best = { d, pt: q, t: acc + t * len };
    acc += len;
  }
  return best;
}

export function boundaryWalk(t0, t1, h, dir) {
  const per = 8 * h, corners = [[-h, -h], [h, -h], [h, h], [-h, h]], ct = [0, 2 * h, 4 * h, 6 * h];
  const pts = []; let t = t0;
  for (let guard = 0; guard < 8; guard++) {
    let best = null;
    for (let i = 0; i < 4; i++) {
      let d = (ct[i] - t) * dir; d = ((d % per) + per) % per;
      const endD = ((t1 - t) * dir % per + per) % per;
      if (d > 1e-6 && d <= endD + 1e-6 && (!best || d < best.d)) best = { d, pt: corners[i] };
    }
    if (!best) break;
    pts.push(best.pt); t = (t + best.d * dir + per) % per;
    if (Math.abs(((t - t1) % per + per) % per) < 1e-3) break;
  }
  return pts;
}

/* chain coastline ways by matching endpoints (either orientation) */
export function chainWays(ways) {
  const chains = [];
  const used = new Array(ways.length).fill(false);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let i = 0; i < ways.length; i++) {
    if (used[i]) continue; used[i] = true;
    let chain = ways[i].slice();
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < ways.length; j++) {
        if (used[j]) continue;
        const w = ways[j], head = chain[0], tail = chain[chain.length - 1];
        if (d(w[w.length - 1], head) < 8) { chain = w.slice(0, -1).concat(chain); used[j] = true; grew = true; }
        else if (d(w[0], tail) < 8) { chain = chain.concat(w.slice(1)); used[j] = true; grew = true; }
        else if (d(w[w.length - 1], tail) < 8) { chain = chain.concat(w.slice().reverse().slice(1)); used[j] = true; grew = true; }
        else if (d(w[0], head) < 8) { chain = w.slice().reverse().slice(0, -1).concat(chain); used[j] = true; grew = true; }
      }
    }
    chains.push(chain);
  }
  return chains;
}

/* sea = coastline chain closed along the plot edge on the side with no buildings */
export function deriveSea(ways, half, buildings) {
  if (!ways.length) return null;
  const chains = chainWays(ways);
  chains.sort((a, b) => b.length - a.length);
  const chain = chains[0].filter(p => Math.abs(p[0]) <= half * 1.3 && Math.abs(p[1]) <= half * 1.3);
  if (chain.length < 2) return null;
  const A = perim(chain[0], half), B = perim(chain[chain.length - 1], half);
  const clipped = chain.map(p => [Math.max(-half, Math.min(half, p[0])), Math.max(-half, Math.min(half, p[1]))]);
  const cand = [
    [A.pt, ...clipped, B.pt, ...boundaryWalk(B.t, A.t, half, 1)],
    [A.pt, ...clipped, B.pt, ...boundaryWalk(B.t, A.t, half, -1)],
  ];
  const count = poly => buildings.filter(b => inPoly(centroid(b.ring), poly)).length;
  return count(cand[0]) <= count(cand[1]) ? cand[0] : cand[1];
}
