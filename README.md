# 35mm

<p align="center">
  <strong>Zero-dependency movie &amp; TV streaming SPA powered by TMDB, MacCMS VOD aggregation, and an HMAC-signed HLS proxy.</strong>
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white">
  <img alt="Dependencies" src="https://img.shields.io/badge/Dependencies-0-0b0b10">
  <img alt="hls.js" src="https://img.shields.io/badge/hls.js-1.6.13-e02424">
  <img alt="i18n" src="https://img.shields.io/badge/i18n-EN%20(LTR)%20%7C%20AR%20(RTL)-2563eb">
  <img alt="Deploy" src="https://img.shields.io/badge/Deploy-Vercel%20Ready-000000?logo=vercel&logoColor=white">
</p>

---

**35mm** is a fast, bilingual (**English LTR** by default, switchable to **Arabic RTL**) web interface for browsing movies and TV series and playing streams directly in the browser.

- **Catalog & metadata:** fetched and normalized via [TMDB](https://www.themoviedb.org/) (posters, backdrops, episode stills, overviews, ratings, runtimes, studios, and taglines).
- **Stream resolution:** aggregates MacCMS-compatible VOD endpoints into HLS (`.m3u8`) playlists, checks playback duration against TMDB runtime to filter out wrong cuts, and signs every playlist/segment/key URL through an internal HMAC-SHA256 proxy.
- **Subtitles:** fetches native **English** and **Arabic** subtitles via OpenSubtitles REST + Stremio's UTF-8 mirror, with automatic client-side Google Translate fallback (cached in IndexedDB for 7 days) when no native Arabic track is found.
- **Zero npm dependencies:** built purely with Node.js built-in modules (`http`, `fs`, `path`, `zlib`, `crypto`, global `fetch`) and a vanilla HTML/CSS/JS frontend with bundled `hls.js`.

---

## Features

- **Home & Discovery:** rotating hero carousel (top 5 trending titles), automatic **Continue Watching** row, curated movie & TV shelves, genre & sort filters (`Trending`, `Top Rated`, `Recent`), and paginated infinite loading.
- **Rankings (`#/rankings`):** numbered Movie & TV charts filtered by genre and release year (`1970`–present).
- **Smart Search:** unified movie & TV search with noise filtering (excludes documentaries, podcasts, behind-the-scenes, shorts, and low-vote clutter when major titles match) and regional/Asian catalog filtering.
- **Rich Title Pages (`#/title/{id}?type=movie|series`):** TMDB backdrops, taglines, studios, cast/director/creator credits, lazy per-season episode guides with TMDB still thumbnails, overviews, ratings, runtimes, `CC` badges, and manual retry bypassing caches.
- **Fast Watch Unlock (`fast=1`):** returns the first playable source(s) early while remaining providers and subtitles finish silently in the background, plus automatic fallback switching if the active source fails.
- **Custom HLS Player:** custom seek bar, ±10s skip, previous/next episode, playback speed (`0.5×`–`2×`), Picture-in-Picture, fullscreen, volume/mute memory, auto-play next episode, keyboard shortcuts (`Space`/`K`, `←`/`→`, `↑`/`↓`, `M`, `F`, `C`, `Home`/`End`, `Esc`), and bilingual subtitles.
- **My List & Progress:** client-side watchlist and resume timestamps keyed safely by `movie:{id}` / `tv:{id}` with automatic metadata refresh.
- **Built-in Legal Pages:** bilingual **Privacy Policy** (`#/privacy`) and **Terms of Use** (`#/terms`) linked from the footer.

---

## Quick Start (Local)

**Requirements:** Node.js **18+** (no `npm install` needed) and a [TMDB API key or Read Access Token](https://www.themoviedb.org/settings/api).

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add either `TMDB_TOKEN` (v4 Read Access Token, recommended) or `TMDB_API_KEY` (v3 key) to `.env`.
3. Start the server:
   ```bash
   node server.js
   ```
4. Open **http://localhost:8787**

> **Note:** Opening `index.html` directly from disk will not work because the frontend talks to `/api/*`. Always run it through `server.js` or deploy it with `api/index.js`.

---

## Deployment

### Vercel (Recommended)

The project is preconfigured for Vercel Serverless Functions:

- `vercel.json` builds a clean `public/` output directory containing **only the 5 frontend assets** (`index.html`, `style.css`, `app.js`, `config.js`, `vendor/hls.min.js`) so backend files (`server.js`, `providers.js`, `lib/*`) are never exposed publicly by the CDN.
- `api/index.js` reuses the `handler` exported by `server.js` (configured in `sin1` with `maxDuration: 60`).
- Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and `Cache-Control: no-cache, must-revalidate` for app shell files are applied automatically.

**Steps:**
1. Push the repository to GitHub (never commit `.env` or `.proxy-secret`).
2. Import the repository into Vercel.
3. Under **Project → Settings → Environment Variables**, configure:
   - `TMDB_API_KEY` or `TMDB_TOKEN` *(required)*
   - `PROXY_SECRET` *(recommended: a long random hex string; otherwise derived deterministically from your TMDB credentials on read-only filesystems)*
4. Confirm **Project → Settings → General → Build & Output Settings** has no override conflicting with `Output Directory: public`.
5. Deploy (or **Redeploy** after adding env vars) and verify:
   - `GET /api/health` → `200` with `{"ok":true,"tmdb":"configured","sources":10,"build":"..."}`
   - `GET /server.js` and `GET /lib/config.js` → `404`

> **Bandwidth tip:** Video segments stream through `/api/vod/proxy`. On Vercel's Hobby plan, heavy video streaming from many concurrent viewers can consume Fast Origin Transfer / bandwidth quotas quickly. For high traffic, consider a dedicated Node host or VPS.

### Self-Hosting (Render / Railway / VPS)

```bash
npm start
# or: node server.js
```

Set `TMDB_TOKEN` (or `TMDB_API_KEY`), `PROXY_SECRET`, and `PUBLIC_BASE_URL=https://your-domain` in your host's environment variables. `PORT` is read automatically.

### Split Hosting (Static Frontend + Separate Node API)

1. Deploy the Node backend (`server.js`, `lib/`, `providers.js`) and set `PUBLIC_BASE_URL` to its HTTPS origin.
2. Upload **only** the 5 frontend files (`index.html`, `style.css`, `app.js`, `config.js`, `vendor/hls.min.js`) to your static host.
3. Set `apiBase` in `config.js`:
   ```js
   window.CINEMANA_CONFIG = {
     apiBase: 'https://your-api-domain.com',
   };
   ```
   *(For security, the `?api=` URL override is intentionally restricted to `localhost` / `127.0.0.1` and ignored on public domains.)*

---

## Environment Variables

| Variable | Required | Default | Description |
|---|:---:|---|---|
| `TMDB_TOKEN` | One of these | — | TMDB v4 Read Access Token (`Authorization: Bearer`) |
| `TMDB_API_KEY` | One of these | — | TMDB v3 API key (`?api_key=`) |
| `PROXY_SECRET` | Recommended | Auto-generated / derived | HMAC secret for signing `/api/vod/proxy` URLs |
| `PORT` | No | `8787` | HTTP server port |
| `HOST` | No | `0.0.0.0` | HTTP bind host |
| `PROXY_TTL_SEC` | No | `21600` | Signed proxy URL lifetime in seconds (6 hours) |
| `UPSTREAM_TIMEOUT_MS` | No | `10000` | Timeout for upstream TMDB & proxy requests |
| `PUBLIC_BASE_URL` | No | Inferred from headers | Public origin used to absolutize proxy & subtitle URLs |
| `TMDB_LANG` | No | `en-US` | TMDB API language parameter |
| `TMDB_BASE` | No | `https://api.themoviedb.org/3` | TMDB API base URL |
| `VOD_SOURCES` | No | Built-in `providers.js` | JSON array overriding VOD providers (`[{id,name,priority,api}]`) |

See [`.env.example`](.env.example) for a template.

---

## Architecture

```text
├── api/
│   └── index.js         # Vercel Serverless entrypoint (delegates to server.js handler)
├── lib/
│   ├── cache.js         # LRU TTLCache + single-flight request deduplication
│   ├── config.js        # Env loading, HMAC secret management, VOD source loader
│   ├── proxy.js         # Signed HLS proxy, manifest rewriting, SSRF checks, TS header stripping
│   ├── t2s.js           # Traditional → Simplified Chinese conversion table (OpenCC, Apache-2.0)
│   ├── tmdb.js          # TMDB client, normalization, search noise & regional filtering
│   └── vod.js           # MacCMS resolver, duration checks, fast sweep, OpenSubtitles/Stremio subs
├── vendor/
│   └── hls.min.js       # Bundled hls.js 1.6.13
├── app.js               # Vanilla SPA (router, catalog, title page, player, subtitles, legal pages)
├── config.js            # Frontend API base configuration
├── index.html           # App shell, Open Graph meta tags, i18n hooks
├── providers.js         # Default MacCMS VOD provider list (10 endpoints)
├── server.js            # Zero-dependency HTTP server + shared request handler
├── style.css            # Responsive dark UI stylesheet (LTR & RTL)
├── vercel.json          # Vercel build output, security headers, cache rules & rewrites
└── .env.example         # Environment variable template
```

### API Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/health` | Service status: `{ ok, tmdb, sources, build, uptimeSec }` |
| `GET /api/tmdb/trending/{movie\|tv}` | Weekly trending titles (`genre`, `page`) |
| `GET /api/tmdb/discover/{movie\|tv}` | Filtered catalog (`genre`, `sort=trending\|rating\|recent`, `year`, `page`) |
| `GET /api/tmdb/search` | Filtered search (`q`, optional `type=movie\|tv`, `page`) |
| `GET /api/tmdb/{movie\|tv}/{id}` | Normalized title details with credits, external IDs & alternate titles |
| `GET /api/tmdb/tv/{id}/season/{n}` | Season metadata & episode list (stills, overviews, runtimes, ratings) |
| `GET /api/vod/resolve` | Resolves playable streams & subtitles (`type`, `id`, `season`, `episode`, `fast`, `fresh`) |
| `GET /api/vod/subtitle` | Returns raw subtitle text (`type`, `id`, `season`, `episode`, `lang=en\|ar`, `fresh`) |
| `GET /api/vod/proxy` | HMAC-signed HLS proxy (`mode=manifest\|segment\|key\|init`, `url`, `exp`, `sig`) |

Errors use a consistent JSON format:
```json
{ "error": { "type": "bad_request", "message": "..." } }
```

---

## Security Highlights

- **Private backend isolation:** Vercel deploys only `public/` (5 static files); `server.js` also blocks dotfiles, traversal, Windows backslash bypasses, and private files/directories case-insensitively.
- **Signed proxy + SSRF protection:** `/api/vod/proxy` requires a valid, unexpired HMAC-SHA256 signature, validates redirect hops manually (max 5), and blocks loopback, private, link-local, CGNAT, multicast, decimal, hex, and octal IP targets.
- **Browser hardening:** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` headers on responses; `?api=` override restricted to localhost so public links cannot hijack API routing; `rel="noopener"` on external links.
- **Never commit secrets:** `.env`, `.env.*`, and `.proxy-secret` are excluded via both `.gitignore` and `.vercelignore`.

---

## Client-Side Storage

All user state is stored locally in the browser — **no accounts, no login, no tracking cookies**:

| Key | Purpose |
|---|---|
| `cinemana.lang.v1` | Interface language (`en` / `ar`) |
| `cinemana.watchlist.v2` | Saved titles in **My List** (`movie:{id}` / `tv:{id}`) |
| `cinemana.progress.v2` | Resume positions (season, episode, timestamp) |
| `cinemana.subpref.v1` | Subtitle preference (`off` / `en` / `ar`) |
| `cinemana.player.v1` | Player preferences (volume, mute, playback speed) |
| `cinemana-subs` *(IndexedDB)* | Cached subtitles & auto-translations (7-day TTL) |

> The internal `cinemana.` prefix is preserved so existing users keep their saved lists and watch progress intact.

---

## Disclaimer & Attribution

- **TMDB:** This product uses the [TMDB API](https://www.themoviedb.org/) but is not endorsed or certified by TMDB.
- **OpenCC:** Traditional-to-Simplified Chinese mapping (`lib/t2s.js`) uses OpenCC data (Apache-2.0).
- **Content Hosting:** **35mm** does not host, upload, or store any video files on its servers. Streams are aggregated from external third-party sources and proxied solely for browser playback compatibility. Users are responsible for complying with the laws of their jurisdiction.
