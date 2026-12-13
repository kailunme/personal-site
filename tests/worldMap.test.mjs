import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

const map = await load('../src/lib/worldMap.ts');
const { LAND_ROWS } = await load('../src/lib/worldDots.ts');
const { COUNTRY_CENTROIDS } = await load('../src/lib/countryCentroids.ts');

test('the land mask matches the grid', () => {
  assert.equal(LAND_ROWS.length, map.GRID.rows);
  for (const row of LAND_ROWS) assert.match(row, new RegExp(`^[#.]{${map.GRID.cols}}$`));
  assert.equal(map.GRID.cols * map.GRID.cell, 360);
});

test('major countries project onto land dots', () => {
  const land = new Set(map.landDots(LAND_ROWS).map(d => `${Math.floor(d.x)},${Math.floor(d.y)}`));
  for (const code of ['CN', 'US', 'BR', 'AU', 'IN', 'RU', 'DE', 'ZA']) {
    const [lat, lon] = COUNTRY_CENTROIDS[code];
    const { x, y } = map.project(lat, lon);
    assert.ok(land.has(`${Math.floor(x)},${Math.floor(y)}`), `${code} centre should be on land`);
  }
});

test('projection stays inside the map', () => {
  assert.deepEqual(map.project(90, -180), { x: 0.5, y: 0.5 });
  assert.deepEqual(map.project(-90, 180), { x: map.GRID.cols - 0.5, y: map.GRID.rows - 0.5 });
});

test('markers skip unplaceable regions and scale with visits', () => {
  const markers = map.buildMarkers([
    { country: 'CN', visits: 100, today: 3 },
    { country: 'HK', visits: 25, today: 1 },
    { country: 'XX', visits: 50, today: 0 },
    { country: 'US', visits: 0, today: 0 },
  ], COUNTRY_CENTROIDS);
  assert.deepEqual(markers.map(m => m.country), ['CN', 'HK']);
  assert.equal(markers[0].r, map.MARKER_MAX_R);
  assert.ok(markers[1].r > map.MARKER_MIN_R && markers[1].r < map.MARKER_MAX_R);
});

test('hovering picks the nearest marker edge, so small regions stay reachable', () => {
  const markers = map.buildMarkers([
    { country: 'CN', visits: 100, today: 3 },
    { country: 'HK', visits: 1, today: 1 },
  ], COUNTRY_CENTROIDS);
  const hk = markers.find(m => m.country === 'HK');
  const cn = markers.find(m => m.country === 'CN');
  assert.equal(map.nearestMarker(markers, { x: hk.x, y: hk.y }, 2).country, 'HK');
  assert.equal(map.nearestMarker(markers, { x: cn.x, y: cn.y }, 2).country, 'CN');
  assert.equal(map.nearestMarker(markers, { x: 1, y: 23 }, 2), null);
});
