# unicodeangel — Personal Site

## What This Is
A personal website for @kailun.me with a retro cyberpunk/pixel-art aesthetic.
Built with Astro (Islands architecture) and deployed on Cloudflare Workers.

## Tech Stack
- **Framework:** Astro 7 + React 19 (React Islands for interactive components only)
- **Styling:** Tailwind CSS v4 with oklch design tokens
- **i18n:** Three locales — English (`/`), Chinese (`/zh/`), Japanese (`/ja/`)
- **Deployment:** Cloudflare Workers via Wrangler (static assets + a small `/api/*` Worker with D1)

## Commands
- `npm run dev` — Start dev server
- `npm run build` — Production build
- `npm run check` — astro check + tsc
- `npm test` — `node --test tests/*.test.mjs`; single file: `node --test tests/backgroundVideo.test.mjs`
- Deploy: pushing to `master` deploys automatically. The GitHub repo is connected to Cloudflare Workers Builds
  (the "Workers Builds: personal-site" check on each commit), which builds and runs `wrangler deploy` in about a
  minute. No manual deploy is needed. The one manual step is `npm run db:migrate` whenever `migrations/` changes,
  because Workers Builds does not apply D1 migrations. `npm run build && npx wrangler deploy` still works for a
  manual deploy, but is redundant after a push.
  Wrangler serves `./dist` as static assets; only `/api/*` runs `worker/index.ts` (`run_worker_first`). No SSR.
  The D1 database `personal-site-visitors` has no `database_id` in `wrangler.jsonc`: Wrangler provisions it on deploy.
- `npm run dev:worker` — build, migrate the local D1, then `wrangler dev` (needed to exercise `/api/*`;
  under plain `npm run dev` the visitor panel shows its offline state)
- Node version is pinned in `.nvmrc`

Tests have no TS loader: each test reads a `src/lib/*.ts` file, transpiles it with
`typescript.transpileModule`, imports it via a `data:` URL, and stubs browser globals
(`document`, `sessionStorage`, `HTMLVideoElement`). Keep testable logic in `src/lib/` free of
Astro/Vite-only imports so this keeps working.

## Code Style
- TypeScript strict mode, no `any`
- Named exports, PascalCase components, camelCase utils
- Tailwind utility classes plus scoped `<style>` blocks in `.astro` components; no `style=` attributes
- 2-space indentation
- Desktop-first layout (site is intentionally desktop-only)

## Project Structure
```
src/
  components/       # .astro (static) + .tsx (React islands)
  i18n/             # content.ts — all locale strings and content types (Locale, NavContent, ...)
  layouts/          # Layout.astro — base HTML shell
  lib/              # utils.ts (cn()), backgroundVideo.ts, pageTransitions.ts, mixedTypography.ts, visitorStats.ts,
                    #   worldMap.ts + worldDots.ts + countryCentroids.ts (visitor radar map)
  pages/            # index.astro, zh/index.astro, ja/index.astro, links.astro
  styles/           # globals.css + Tailwind tokens
tests/              # node:test suites for src/lib
worker/             # index.ts — Cloudflare Worker for /api/visit and /api/stats
migrations/         # D1 schema (daily_country_visits, country_totals)
scripts/            # generate-world-dots.mjs — regenerates src/lib/worldDots.ts
                    # normalize-audio.mjs — loudness-normalizes iPod tracks (macOS, afconvert)
audio-src/          # original audio for the iPod (not deployed); encode from these
public/
  audio/            # loudness-normalized .m4a files for the iPod player (generated)
  fonts/            # Custom fonts (zpix, spaceage, BRAILLE1, etc.)
  images/           # Site images and GIFs
  videos/           # background.mp4 (looping background)
  seo/              # Favicons and touch icons
```

## Key Patterns
- **Static vs. interactive:** Most components are `.astro` files. Only components needing
  client-side interactivity are `.tsx` React Islands: `iPodPlayer`, `SynthPanel`, `VisitorRadar`.
  `MixedText.tsx` is rendered server-side (no `client:` directive) and is not an island.
- **i18n:** All user-facing strings live in `src/i18n/content.ts`. Each locale page imports
  and passes the relevant content to components via props — no runtime locale detection.
- **Locale pages:** The three `index.astro` files share the same component tree;
  only the content object (locale key) differs. Components default to English content when
  no `content` prop is passed, which is why `src/pages/index.astro` passes nothing.
- **Links page:** `/links` exists only in English; `linksData.zh` / `linksData.ja` are placeholders.
- **CJK typography:** `body[data-lang="zh"|"ja"]` switches `--font-body` to include Zpix. Latin
  letters/digits inside CJK text are wrapped in `.mixed-latin` spans — use `MixedText` for plain
  strings and `formatMixedTypographyHtml()` for trusted HTML rendered with `set:html`.

## SEO
- Page `<title>` and meta description come from `siteMeta` (per locale) and `linksMeta` in content.ts; one English
  title is shared by all three locales. `Layout.astro` takes `lang` as a `Locale` and sets `<html lang>`
  (`en` / `zh-CN` / `ja`), a canonical URL, and hreflang alternates on the three index pages only.
- `site: 'https://kailun.me'` in `astro.config.mjs` feeds canonical URLs and `@astrojs/sitemap`
  (`/sitemap-index.xml`, with i18n alternates). `public/robots.txt` only adds the `Sitemap:` line; Cloudflare's
  managed robots.txt supplies the crawler rules.
- Site icon: the glossy blue ball from the RADAR map, deliberately smooth rather than pixel art. It fills 80% of the
  canvas and uses the `radar-marker-fill` gradient with a whiter highlight (`#ffffff` 0%, `#fbfdff` 13%, `#8ec4f6` 50%,
  `#4a8fd4` 100%; centre 35% 30%, radius 75%). `favicon.ico` holds 16, 32, 48 and 64px, each rendered at its own size;
  `apple-touch-icon.png` (180px) is the same ball on a pale tile with
  transparent rounded corners (radius 36px) baked in: Safari's suggestion cards show the file unmasked, and the radius
  stays inside the iOS home-screen mask so no dark corners show there.

## iPod Audio
- The playlist is `PLAYLIST` in `src/components/iPodPlayer.tsx`. Every track is baked to about -15 LUFS so all
  songs play at the same level; volume is not adjusted at runtime, because iOS Safari ignores
  `HTMLMediaElement.volume`.
- To add a song: put the original in `audio-src/`, run `node scripts/normalize-audio.mjs "audio-src/<file>"`
  (writes `public/audio/<name>.m4a` and prints loudness before/after), then add it to `PLAYLIST`.
  Always encode from the original, never from a previous `.m4a`.

## Page Navigation & Persistence
- `Layout.astro` mounts Astro's `<ClientRouter />`, so every page change is a view transition, not a
  full reload. Client code that must re-run per page listens to `astro:page-load` / `astro:after-swap`,
  not `DOMContentLoaded`.
- Each page renders its own `<video id="bg-video">` inside `transition:persist="bg-video"`; the iPod
  island uses `transition:persist="ipod-player"`. New pages must copy the same bg-video block so
  playback survives navigation.
- Background-video play/pause state is stored in `sessionStorage` via `src/lib/backgroundVideo.ts`
  (written by `SynthPanel`, restored by the Layout script on every `astro:page-load`).
- Language switching in `SynthPanel` calls `navigate(href, { info: { preserveScroll: true } })`; the
  Layout script reads that flag to keep scroll position across the swap, and `applyLang()` resets
  `body[data-lang]` from the URL.
- The page fade is defined once in `src/lib/pageTransitions.ts` (keyframes `page-soft-in/out` live in
  `globals.css`) and applied via `transition:animate={pageTransition}` on `.site-grid`.

## Visitor Stats
- `src/lib/visitorStats.ts` is shared by the Worker and the `VisitorRadar` island. `RadarPanel.astro` is the first
  panel of the right column on the three index pages (not on `/links`); copy lives in `visitors` in content.ts.
  The panel keeps `overflow: visible` so the hover tooltip can rise past its edge.
- Right column order is RADAR → NOW PLAYING → UPDATES → CREDITS: pages pass `UpdatesWindow` as the child of
  `RightSidebar`, whose `<slot />` sits between the iPod and the credits panel.
- The radar is a 64×24 equirectangular dot matrix. `worldDots.ts` is generated from Natural Earth 110m land
  (`node scripts/generate-world-dots.mjs <land-110m.json>`; keep its grid in sync with `GRID` in `worldMap.ts`).
  Markers sit at `countryCentroids.ts` centres; hover picks the nearest marker edge so HK/TW beside CN stay reachable.
- `/api/stats` and `/api/visit` return `{ total, today, countries: [{ country, visits, today }], visitor }`.
- The Layout script calls `loadVisitorStats()` once per full load, so a visit is counted on any entry page.
  Each browser POSTs `/api/visit` at most once per UTC day (localStorage `visitor-counted-day`); other loads
  GET `/api/stats`. Results are cached in memory for 60s, so ClientRouter page swaps don't refetch.
- The Worker stores only the country from `request.cf.country`, never IPs. Each visit writes 2 rows
  (daily + all-time totals). Bots are skipped by user-agent, and cross-origin POSTs are rejected.
