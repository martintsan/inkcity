/**
 * test/geo.test.mjs — unit tests for the geometry pipeline (node --test).
 * Plus an end-to-end prep regression on the synthetic fixture.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { centroid, obb, areaOf, clipPoly, clipSeg, clipLine, inPoly, chainWays, deriveSea } from '../scripts/geo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('centroid of a square is its centre', () => {
  const c = centroid([[-5, -5], [5, -5], [5, 5], [-5, 5]]);
  near(c[0], 0); near(c[1], 0);
});

test('oriented box recovers a rotated rectangle', () => {
  const a = 30 * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const ring = [[-10, -5], [10, -5], [10, 5], [-10, 5]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
  const box = obb(ring);
  near(box.L, 20, 1e-6); near(box.W, 10, 1e-6);
  near(Math.atan2(box.ax[1], box.ax[0]), a, 1e-6);
});

test('clipPoly keeps the inside part of a straddling square', () => {
  const clipped = clipPoly([[-20, -20], [20, -20], [20, 20], [-20, 20]], 10);
  near(areaOf(clipped), 400, 1e-6);
});

test('clipSeg / clipLine against the plot square', () => {
  const seg = clipSeg([-30, 0], [30, 0], 10);
  near(seg[0][0], -10); near(seg[1][0], 10);
  assert.equal(clipSeg([-30, 20], [30, 20], 10), null);
  const runs = clipLine([[-30, 0], [0, 0], [30, 0]], 10);
  assert.equal(runs.length, 1);
  near(runs[0][0][0], -10); near(runs[0][runs[0].length - 1][0], 10);
  assert.equal(clipLine([[-30, 20], [30, 20]], 10).length, 0);
});

test('point-in-polygon', () => {
  const sq = [[-5, -5], [5, -5], [5, 5], [-5, 5]];
  assert.ok(inPoly([0, 0], sq));
  assert.ok(!inPoly([6, 0], sq));
});

test('coastline chains join in either orientation', () => {
  const chains = chainWays([[[0, 0], [10, 0]], [[20, 0], [10, 0]], [[20, 0], [30, 0]]]);
  assert.equal(chains.length, 1);
  assert.equal(chains[0].length, 4);
});

test('sea closes on the side without buildings', () => {
  const ways = [[[-60, 0], [-20, -1], [20, 1], [60, 0]]];
  const buildings = [{ ring: [[-6, 6], [6, 6], [6, 16], [-6, 16]] }];
  const sea = deriveSea(ways, 50, buildings);
  assert.ok(sea, 'sea derived');
  assert.ok(inPoly([0, -25], sea), 'sea covers the south');
  assert.ok(!inPoly([0, 10], sea), 'sea excludes the buildings');
  assert.ok(areaOf(sea) > 50 * 50, 'sea is about half the plot');
});

test('prep end-to-end on the synthetic fixture', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inkcity-'));
  const osm = path.join(tmp, 'osm.json'), scene = path.join(tmp, 'scene.json');
  execFileSync(process.execPath, [path.join(here, 'make-fixture.mjs'), '--out', osm]);
  execFileSync(process.execPath, [path.join(here, '../scripts/prep.mjs'), '--osm', osm, '--out', scene, '--size', '120', '--elev', 'none']);
  const s = JSON.parse(fs.readFileSync(scene, 'utf8'));
  assert.equal(s.buildings.length, 7);
  assert.equal(s.roads.length, 2);
  assert.equal(s.water.length, 1, 'sea from coastline');
  assert.ok(s.boats.length > 0, 'boats moored on the water side');
  assert.ok(s.boats.every(b => b.y < 0), 'boats stay in the southern sea');
  assert.equal(s.pois.length, 1);
  assert.equal(s.pois[0].kind, 'church');
  assert.ok(s.trees.length >= 3, 'mapped + scattered wood trees');
  assert.ok(s.lawns.some(l => l.kind === 'wood'));
  fs.rmSync(tmp, { recursive: true, force: true });
});
