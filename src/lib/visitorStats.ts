// Shared by the Cloudflare Worker (worker/index.ts) and the VisitorBoard island.
// Keep this file free of Astro/Vite-only imports so tests can load it directly.

export const UNKNOWN_COUNTRY = 'XX';

export interface CountryVisits {
  country: string;
  /** All-time visits from this country. */
  visits: number;
  /** Visits from this country on the current UTC day. */
  today: number;
}

export interface VisitorStats {
  total: number;
  today: number;
  /** Every country seen so far, most visits first. */
  countries: CountryVisits[];
  visitor: string;
}

// Cloudflare reports ISO 3166-1 alpha-2 codes, plus XX (unknown) and T1 (Tor).
export function normalizeCountry(code: unknown): string {
  return typeof code === 'string' && /^[A-Z]{2}$/.test(code) ? code : UNKNOWN_COUNTRY;
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function summarizeCountries(
  rows: CountryVisits[],
): { total: number; today: number; countries: CountryVisits[] } {
  const total = rows.reduce((sum, row) => sum + row.visits, 0);
  const today = rows.reduce((sum, row) => sum + row.today, 0);
  const countries = [...rows].sort((a, b) => b.visits - a.visits || a.country.localeCompare(b.country));
  return { total, today, countries };
}

const BOT_PATTERN = /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|curl|wget|python-requests|httpclient/i;

export function isLikelyBot(userAgent: string | null): boolean {
  return !userAgent || BOT_PATTERN.test(userAgent);
}

export function isSameOrigin(origin: string | null, requestUrl: string): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function parseVisitorStats(data: unknown): VisitorStats | null {
  if (typeof data !== 'object' || data === null) return null;
  const { total, today, countries, visitor } = data as Record<string, unknown>;
  if (!isCount(total) || !isCount(today) || !Array.isArray(countries)) return null;

  const rows: CountryVisits[] = [];
  for (const row of countries) {
    if (typeof row !== 'object' || row === null) return null;
    const { country, visits, today: countryToday } = row as Record<string, unknown>;
    if (!isCount(visits) || !isCount(countryToday)) return null;
    rows.push({ country: normalizeCountry(country), visits, today: countryToday });
  }
  return { total, today, countries: rows, visitor: normalizeCountry(visitor) };
}

export function countryName(code: string, locale: string, unknownLabel: string): string {
  if (code === UNKNOWN_COUNTRY) return unknownLabel;
  try {
    return new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' }).of(code) ?? code;
  } catch {
    return code;
  }
}

// ---- Browser side: count each browser at most once per UTC day ----

const COUNTED_DAY_KEY = 'visitor-counted-day';
const CACHE_MS = 60_000;

let cached: { at: number; promise: Promise<VisitorStats | null> } | null = null;
let latest: VisitorStats | null = null;

export function shouldCountVisit(lastCountedDay: string | null, today: string): boolean {
  return lastCountedDay !== today;
}

function readCountedDay(): string | null {
  try {
    return localStorage.getItem(COUNTED_DAY_KEY);
  } catch {
    return null;
  }
}

function writeCountedDay(day: string): void {
  try {
    localStorage.setItem(COUNTED_DAY_KEY, day);
  } catch {
    // Without storage the visit may be counted again on a later page load.
  }
}

async function requestStats(today: string): Promise<VisitorStats | null> {
  const count = shouldCountVisit(readCountedDay(), today);
  try {
    const response = await fetch(count ? '/api/visit' : '/api/stats', {
      method: count ? 'POST' : 'GET',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const stats = parseVisitorStats(await response.json());
    if (stats && count) writeCountedDay(today);
    if (stats) latest = stats;
    return stats;
  } catch {
    return null;
  }
}

// The last stats loaded in this page session, so a remounted island can draw
// them before its first paint instead of flashing an empty state.
export function peekVisitorStats(): VisitorStats | null {
  return latest;
}

// Records today's visit on first call, then reuses the result across page swaps.
export function loadVisitorStats(now: number = Date.now()): Promise<VisitorStats | null> {
  if (cached && now - cached.at < CACHE_MS) return cached.promise;
  const promise = requestStats(utcDay(new Date(now)));
  const entry = { at: now, promise };
  cached = entry;
  void promise.then(stats => {
    if (!stats && cached === entry) cached = null;
  });
  return promise;
}
