'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const cfg = require('./lib/config');
const tmdb = require('./lib/tmdb');
const vod = require('./lib/vod');
const proxy = require('./lib/proxy');

const PORT = cfg.port;
const HOST = cfg.host;
const ROOT = cfg.root;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
};

const PRIVATE_FILES = new Set([
  '.env', '.env.example', '.gitignore', '.vercelignore', '.proxy-secret',
  'server.js', 'package.json', 'package-lock.json', 'providers.js', 'vercel.json', 'readme.md',
]);
const PRIVATE_DIRS = new Set(['lib', 'api', 'node_modules', '.git']);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendJson(res, status, obj) {
  if (res.headersSent || res.destroyed || res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
}

function sendError(res, err) {
  const status = (err && err.status) || 500;
  const type = (err && err.type) || 'internal';
  const message = status === 500 ? 'Internal server error' : (err && err.message) || 'Request failed';
  if (status === 500) console.error('[server]', err && err.stack ? err.stack : err);
  sendJson(res, status, { error: { type, message } });
}

// العنوان العام للخادم كما يراه العميل (لدعم واجهة على نطاق ثابت منفصل عن الخادم)
function requestBase(req) {
  if (cfg.publicBaseUrl) return cfg.publicBaseUrl;
  const h = (req && req.headers) || {};
  const xfProto = String(h['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = xfProto === 'https' || xfProto === 'http' ? xfProto : ((req && req.socket && req.socket.encrypted) ? 'https' : 'http');
  const rawHost = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
  const host = /^[a-z0-9.\-:\[\]]+$/i.test(rawHost) ? rawHost : '';
  return host ? `${proto}://${host}` : '';
}

// تحويل روابط البروكسي والترجمة النسبية إلى روابط مطلقة على الخادم (بدون تعديل النسخة المخزّنة بالكاش)
function absPath(u, base) {
  return typeof u === 'string' && u.charAt(0) === '/' ? base + u : u;
}
function absEpisodes(eps, base) {
  if (!Array.isArray(eps)) return eps;
  return eps.map((e) => (e && (e.proxy || e.url) ? { ...e, proxy: absPath(e.proxy, base), url: e.url } : e));
}
function absolutizeVod(out, base) {
  if (!out || !base || !Array.isArray(out.sources)) return out;
  const b = base.replace(/\/+$/, '');
  const sources = out.sources.map((s) => {
    const n = { ...s, episodes: absEpisodes(s.episodes, b) };
    if (Array.isArray(s.seasons)) n.seasons = s.seasons.map((se) => ({ ...se, episodes: absEpisodes(se.episodes, b) }));
    return n;
  });
  const subtitles = Array.isArray(out.subtitles)
    ? out.subtitles.map((s) => (s && s.url ? { ...s, url: absPath(s.url, b) } : s))
    : out.subtitles;
  return { ...out, sources, subtitles };
}

/* ───────────────────────── static files ───────────────────────── */

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { error: { type: 'bad_request', message: 'Bad path' } }); }
  if (rel.includes('\0')) return sendJson(res, 400, { error: { type: 'bad_request', message: 'Bad path' } });
  // Normalize Windows backslashes before posix normalization to block /lib%5Cconfig.js bypasses
  rel = rel.replace(/\\/g, '/');
  if (rel === '/') rel = '/index.html';
  const norm = path.posix.normalize(rel).replace(/^\/+/, '').replace(/\/+$/, '');
  if (!norm) return sendJson(res, 404, { error: { type: 'not_found', message: 'Not found' } });
  const parts = norm.split('/');
  if (parts.some((p) => p === '..' || p === '' || /[. ]$/.test(p))) {
    return sendJson(res, 400, { error: { type: 'bad_request', message: 'Bad path' } });
  }
  const firstLower = parts[0].toLowerCase();
  if (PRIVATE_FILES.has(firstLower) || PRIVATE_DIRS.has(firstLower) || parts.some((p) => p.startsWith('.'))) {
    return sendJson(res, 404, { error: { type: 'not_found', message: 'Not found' } });
  }
  const file = path.join(ROOT, norm);
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) return sendJson(res, 404, { error: { type: 'not_found', message: 'Not found' } });

  fs.stat(file, (err, st) => {
    if (res.headersSent || res.destroyed || res.writableEnded) return;
    if (err || !st.isFile()) return sendJson(res, 404, { error: { type: 'not_found', message: 'Not found' } });
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      // ETag + no-cache, must-revalidate: المتصفح يتحقق دائماً فلا تبقى نسخ قديمة من app.js/style.css بعد التحديث
      'Cache-Control': 'no-cache, must-revalidate',
      ETag: etag,
    };
    const inm = String(req.headers['if-none-match'] || '');
    if (inm && inm.split(',').map((s) => s.trim()).includes(etag)) { res.writeHead(304, headers); return res.end(); }
    const acceptGz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && st.size > 1400 &&
      (ext === '.js' || ext === '.css' || ext === '.html' || ext === '.json' || ext === '.svg');
    if (acceptGz) {
      fs.readFile(file, (rerr, raw) => {
        if (res.headersSent || res.destroyed || res.writableEnded) return;
        if (rerr) return sendJson(res, 404, { error: { type: 'not_found', message: 'Not found' } });
        zlib.gzip(raw, { level: 6 }, (zerr, gz) => {
          if (res.headersSent || res.destroyed || res.writableEnded) return;
          if (zerr) {
            headers['Content-Length'] = raw.length;
            res.writeHead(200, headers);
            return res.end(req.method === 'HEAD' ? undefined : raw);
          }
          headers['Content-Encoding'] = 'gzip';
          headers['Content-Length'] = gz.length;
          headers.Vary = 'Accept-Encoding';
          res.writeHead(200, headers);
          res.end(req.method === 'HEAD' ? undefined : gz);
        });
      });
      return;
    }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

/* ───────────────────────── API ───────────────────────── */

async function handleApi(req, res, u) {
  const p = u.pathname.replace(/\/+$/, '') || '/';
  const q = u.searchParams;
  const method = req.method || 'GET';
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Range, If-Range',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return sendJson(res, 405, { error: { type: 'method_not_allowed', message: 'Only GET is supported' } });
  }

  // /api/vod/proxy streams upstream bytes, so it bypasses the JSON wrapper.
  if (p === '/api/vod/proxy') return proxy.handleProxy(req, res, u);

  try {
    if (p === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        tmdb: tmdb.hasCreds() ? 'configured' : 'missing',
        sources: cfg.sources.length,
        // Commit actually serving this instance (Vercel sets VERCEL_GIT_COMMIT_SHA).
        build: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'local',
        uptimeSec: Math.round(process.uptime()),
      });
    }

    // ── TMDB catalog ──
    let m;
    if ((m = /^\/api\/tmdb\/trending\/(movie|tv)$/.exec(p))) {
      return sendJson(res, 200, await tmdb.trending(m[1], { genre: q.get('genre') || 'all', page: q.get('page') || 1 }));
    }
    if ((m = /^\/api\/tmdb\/discover\/(movie|tv)$/.exec(p))) {
      return sendJson(res, 200, await tmdb.discover(m[1], {
        genre: q.get('genre') || 'all', year: q.get('year') || '', sort: q.get('sort') || 'trending', page: q.get('page') || 1,
      }));
    }
    if (p === '/api/tmdb/search') {
      return sendJson(res, 200, await tmdb.search(q.get('q') || '', { type: q.get('type') || '', page: q.get('page') || 1 }));
    }
    if ((m = /^\/api\/tmdb\/(movie|tv)\/(\d+)$/.exec(p))) {
      return sendJson(res, 200, await tmdb.detail(m[1], m[2]));
    }
    if ((m = /^\/api\/tmdb\/tv\/(\d+)\/season\/(\d+)$/.exec(p))) {
      return sendJson(res, 200, await tmdb.season(m[1], m[2]));
    }

    // ── VOD resolver (MacCMS aggregation) ──
    if (p === '/api/vod/resolve') {
      const out = await vod.resolveVod({
        type: q.get('type') || '',
        id: q.get('id') || '',
        season: q.get('season') || 1,
        episode: q.get('episode') || 1,
        wd: q.get('wd') || '',
        raw: q.get('raw') === '1' || q.get('raw') === 'true',
        disabled: q.get('disabled') || '',
        fresh: q.get('fresh') === '1',
        fast: q.get('fast') === '1',
      });
      return sendJson(res, 200, absolutizeVod(out, requestBase(req)));
    }
    if (p === '/api/vod/subtitle') {
      const type = q.get('type') === 'tv' ? 'tv' : 'movie';
      const id = String(q.get('id') || '').replace(/[^0-9]/g, '');
      const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
      const fresh = q.get('fresh') === '1';
      if (!id) return sendJson(res, 400, { error: { type: 'bad_request', message: 'Missing id' } });
      const detail = await tmdb.detail(type, id);
      const text = await vod.subtitleText(detail, type, +q.get('season') || 1, +q.get('episode') || 1, lang, fresh);
      if (!text) return sendJson(res, 404, { error: { type: 'not_found', message: 'No subtitle available' } });
      const body = Buffer.from(text, 'utf8');
      if (res.headersSent || res.destroyed || res.writableEnded) return;
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': fresh ? 'no-store' : 'public, max-age=1800',
        'Access-Control-Allow-Origin': '*',
      });
      return res.end(method === 'HEAD' ? undefined : body);
    }

    return sendJson(res, 404, { error: { type: 'not_found', message: 'Unknown API endpoint' } });
  } catch (err) {
    return sendError(res, err);
  }
}

/* ───────────────────────── server ───────────────────────── */

// معالج الطلبات المشترك بين التشغيل المباشر (Node) وVercel Serverless (api/index.js)
function handler(req, res) {
  if (!res.req) { try { res.req = req; } catch { /* ignore */ } }
  let u;
  try { u = new URL(req.url || '/', 'http://localhost'); } catch { return sendJson(res, 400, { error: { type: 'bad_request', message: 'Bad URL' } }); }
  if (u.pathname === '/api' || u.pathname.startsWith('/api/')) {
    return handleApi(req, res, u).catch((e) => sendError(res, e));
  }
  serveStatic(req, res, u.pathname);
}

function clearCaches() {
  tmdb.clearCache();
  vod.clearCaches();
}

function startServer() {
  const server = http.createServer(handler);
  server.requestTimeout = 0;
  server.headersTimeout = 30000;
  server.keepAliveTimeout = 65000;

  server.on('error', (err) => {
    console.error(`[server] Failed to bind ${HOST}:${PORT}: ${err && err.message ? err.message : err}`);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log(`35mm server listening on http://localhost:${PORT}`);
    console.log(`  TMDB credentials : ${tmdb.hasCreds() ? 'OK' : 'MISSING — set TMDB_TOKEN or TMDB_API_KEY in .env'}`);
    console.log(`  VOD sources      : ${cfg.sources.length}`);
  });

  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return server;
}

if (require.main === module) startServer();

module.exports = { handler, startServer, clearCaches };
