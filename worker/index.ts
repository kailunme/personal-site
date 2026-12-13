// Cloudflare Worker for /api/* only. wrangler.jsonc sets run_worker_first to
// ["/api/*"], so every other path is served straight from ./dist as static assets;
// the Worker only sees those paths when no asset matches, and answers a plain 404.
import {
  isLikelyBot,
  isSameOrigin,
  normalizeCountry,
  summarizeCountries,
  utcDay,
  type CountryVisits,
  type VisitorStats,
} from '../src/lib/visitorStats';

// Minimal D1 surface used here, to avoid pulling Workers types into the DOM-typed project.
interface D1Result<T> {
  results: T[];
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result<unknown>[]>;
}

interface Env {
  DB?: D1Database;
}

type CfRequest = Request & { cf?: { country?: unknown } };

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function recordStatements(db: D1Database, day: string, country: string): D1PreparedStatement[] {
  return [
    db.prepare(
      `INSERT INTO daily_country_visits (day, country, visits) VALUES (?1, ?2, 1)
       ON CONFLICT (day, country) DO UPDATE SET visits = visits + 1`,
    ).bind(day, country),
    db.prepare(
      `INSERT INTO country_totals (country, visits) VALUES (?1, 1)
       ON CONFLICT (country) DO UPDATE SET visits = visits + 1`,
    ).bind(country),
  ];
}

// One row per country: all-time visits plus today's, looked up by primary key.
function readStatement(db: D1Database, day: string): D1PreparedStatement {
  return db.prepare(
    `SELECT t.country AS country, t.visits AS visits, COALESCE(d.visits, 0) AS today
     FROM country_totals AS t
     LEFT JOIN daily_country_visits AS d ON d.day = ?1 AND d.country = t.country`,
  ).bind(day);
}

// D1 runs a batch as one transaction, so recording and reading take one round trip.
async function visitorStats(db: D1Database, day: string, visitor: string, record: boolean): Promise<VisitorStats> {
  const statements = [...(record ? recordStatements(db, day, visitor) : []), readStatement(db, day)];
  const results = await db.batch(statements);
  const rows = (results.at(-1)?.results ?? []) as CountryVisits[];
  return { ...summarizeCountries(rows), visitor };
}

async function handleApi(request: CfRequest, env: Env, url: URL): Promise<Response> {
  const isVisit = url.pathname === '/api/visit';
  if (!isVisit && url.pathname !== '/api/stats') return json({ error: 'not found' }, 404);

  const method = isVisit ? 'POST' : 'GET';
  if (request.method !== method) return json({ error: 'method not allowed' }, 405, { allow: method });
  if (isVisit && !isSameOrigin(request.headers.get('origin'), request.url)) {
    return json({ error: 'forbidden' }, 403);
  }
  if (!env.DB) return json({ error: 'visitor database is not configured' }, 503);

  const record = isVisit && !isLikelyBot(request.headers.get('user-agent'));
  const country = normalizeCountry(request.cf?.country);
  return json(await visitorStats(env.DB, utcDay(new Date()), country, record));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    try {
      return await handleApi(request as CfRequest, env, url);
    } catch (error) {
      console.error('visitor api failed', error);
      return json({ error: 'internal error' }, 500);
    }
  },
};
