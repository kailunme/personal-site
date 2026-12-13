import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, beforeEach, test } from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/visitorStats.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});

// Each import gets its own module instance, so the in-memory stats cache starts empty.
let instance = 0;
async function loadModule() {
  const code = `${outputText}\n// instance ${instance++}`;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const lib = await loadModule();
const SAMPLE = { total: 3, today: 1, countries: [{ country: 'JP', visits: 3, today: 1 }], visitor: 'JP' };

const originals = Object.fromEntries(
  ['fetch', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
);
let storage;
let requests;
let respond;

beforeEach(() => {
  storage = new Map();
  requests = [];
  respond = () => new Response(JSON.stringify(SAMPLE));
  Object.defineProperties(globalThis, {
    localStorage: {
      configurable: true,
      value: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
    },
    fetch: {
      configurable: true,
      value: async (url, init) => {
        requests.push({ url, method: init?.method ?? 'GET' });
        return respond();
      },
    },
  });
});

after(() => {
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

test('country codes outside ISO alpha-2 collapse to unknown', () => {
  assert.equal(lib.normalizeCountry('JP'), 'JP');
  assert.equal(lib.normalizeCountry('T1'), 'XX');
  assert.equal(lib.normalizeCountry('jp'), 'XX');
  assert.equal(lib.normalizeCountry(undefined), 'XX');
});

test('summaries total every country and rank them by visits', () => {
  const rows = [
    { country: 'US', visits: 2, today: 0 },
    { country: 'JP', visits: 5, today: 2 },
    { country: 'CN', visits: 5, today: 1 },
    { country: 'DE', visits: 1, today: 1 },
  ];
  const { total, today, countries } = lib.summarizeCountries(rows);
  assert.equal(total, 13);
  assert.equal(today, 4);
  assert.deepEqual(countries.map(r => r.country), ['CN', 'JP', 'US', 'DE']);
});

test('crawlers and requests without a user agent are not counted', () => {
  assert.equal(lib.isLikelyBot(null), true);
  assert.equal(lib.isLikelyBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(lib.isLikelyBot('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15'), false);
});

test('only same-origin posts may record a visit', () => {
  assert.equal(lib.isSameOrigin('https://kailun.me', 'https://kailun.me/api/visit'), true);
  assert.equal(lib.isSameOrigin('https://evil.example', 'https://kailun.me/api/visit'), false);
  assert.equal(lib.isSameOrigin(null, 'https://kailun.me/api/visit'), false);
  assert.equal(lib.isSameOrigin('null', 'https://kailun.me/api/visit'), false);
});

test('malformed API responses are rejected', () => {
  assert.equal(lib.parseVisitorStats(null), null);
  assert.equal(lib.parseVisitorStats({ total: -1, today: 0, countries: [] }), null);
  assert.equal(lib.parseVisitorStats({ total: 1, today: 0, countries: [{ country: 'JP', visits: '1', today: 0 }] }), null);
  assert.equal(lib.parseVisitorStats({ total: 1, today: 0, countries: [{ country: 'JP', visits: 1 }] }), null);
  assert.deepEqual(
    lib.parseVisitorStats({ total: 1, today: 1, countries: [{ country: 'T1', visits: 1, today: 1 }], visitor: 'JP' }),
    { total: 1, today: 1, countries: [{ country: 'XX', visits: 1, today: 1 }], visitor: 'JP' },
  );
});

test('country names follow the page locale', () => {
  assert.equal(lib.countryName('JP', 'en', 'Unknown'), 'Japan');
  assert.equal(lib.countryName('JP', 'zh-Hans', '未知'), '日本');
  assert.equal(lib.countryName('XX', 'ja', '不明'), '不明');
});

test('the first load of the day records a visit, later loads only read', async () => {
  const day = Date.UTC(2026, 11, 13, 12);
  const first = await loadModule();
  assert.equal(first.peekVisitorStats(), null);
  assert.deepEqual(await first.loadVisitorStats(day), SAMPLE);
  assert.deepEqual(first.peekVisitorStats(), SAMPLE);
  const second = await loadModule();
  await second.loadVisitorStats(day + 1000);
  const nextDay = await loadModule();
  await nextDay.loadVisitorStats(day + 24 * 3600 * 1000);
  assert.deepEqual(requests, [
    { url: '/api/visit', method: 'POST' },
    { url: '/api/stats', method: 'GET' },
    { url: '/api/visit', method: 'POST' },
  ]);
});

test('page swaps within a minute reuse the loaded stats', async () => {
  const mod = await loadModule();
  const now = Date.UTC(2026, 11, 13, 12);
  await mod.loadVisitorStats(now);
  await mod.loadVisitorStats(now + 30_000);
  assert.equal(requests.length, 1);
  await mod.loadVisitorStats(now + 61_000);
  assert.equal(requests.length, 2);
});

test('a failed request is not marked as counted and is retried', async () => {
  const mod = await loadModule();
  const now = Date.UTC(2026, 11, 13, 12);
  respond = () => new Response('oops', { status: 500 });
  assert.equal(await mod.loadVisitorStats(now), null);
  respond = () => new Response(JSON.stringify({ total: 1, today: 1, countries: [], visitor: 'XX' }));
  assert.notEqual(await mod.loadVisitorStats(now + 1000), null);
  assert.deepEqual(requests.map(r => r.method), ['POST', 'POST']);
});

test('unavailable storage still loads stats', async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('Storage disabled'); },
  });
  const mod = await loadModule();
  assert.notEqual(await mod.loadVisitorStats(Date.UTC(2026, 11, 13)), null);
});
