'use strict';

const crypto = require('node:crypto');
const cfg = require('./config');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MODES = new Set(['manifest', 'segment', 'key', 'init']);
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function isPrivateIp(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::' || h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb')) return true;
  const v4m = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  const ip = v4m ? v4m[1] : h;
  if (/^\d+$/.test(ip) || /^0x[0-9a-f]+$/i.test(ip)) return true;
  if (/^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+)){1,3}$/i.test(ip)) {
    const parts = ip.split('.');
    if (parts.length !== 4 || parts.some((p) => /^0x/i.test(p) || (p.length > 1 && p[0] === '0') || Number(p) > 255)) return true;
    const [a, b] = parts.map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

function isSafeTarget(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (isPrivateIp(u.hostname)) return false;
  return true;
}

function isManifestUrl(u) {
  try { return /\.m3u8$/i.test(new URL(u).pathname); } catch { return /\.m3u8(\?|#|$)/i.test(String(u || '')); }
}

function isFakeImageSegment(target, ct) {
  return /^image\//i.test(ct || '') || /\.(jpe?g|png|gif|bmp|webp)(\?|#|$)/i.test(target || '');
}

function findTsOffset(buf) {
  const limit = Math.min(buf.length - 377, 4096);
  for (let i = 0; i <= limit; i++) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47 && buf[i + 376] === 0x47) return i;
  }
  return -1;
}

async function readTextLimited(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('manifest too large');
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks).toString('utf8');
}

function waitDrainOrClose(res) {
  return new Promise((resolve) => {
    const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
    res.once('drain', done);
    res.once('close', done);
  });
}

function signature(mode, url, exp) {
  return crypto.createHmac('sha256', cfg.proxySecret).update(`${mode}\n${url}\n${exp}`).digest('base64url').slice(0, 24);
}

function signQuery(mode, url, ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + (ttlSec || cfg.proxyTtlSec);
  return `exp=${exp}&sig=${signature(mode, url, String(exp))}`;
}

function proxyUrl(mode, url, ttlSec) {
  return `/api/vod/proxy?mode=${mode}&url=${encodeURIComponent(url)}&${signQuery(mode, url, ttlSec)}`;
}

function verify(mode, url, exp, sig) {
  if (!MODES.has(mode) || !url || !exp || !sig) return false;
  if (!/^\d{1,12}$/.test(String(exp)) || Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const want = Buffer.from(signature(mode, url, String(exp)));
  const got = Buffer.from(String(sig));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// Turn every segment / variant / key / init URI inside a playlist into a signed same-origin proxy URL.
function rewriteManifest(text, baseUrl, ttlSec) {
  const abs = (u) => {
    if (/^data:/i.test(u)) return null;
    try {
      const resolved = new URL(u, baseUrl).toString();
      return isSafeTarget(resolved) ? resolved : null;
    } catch { return null; }
  };
  const wrap = (mode, u) => {
    const a = abs(u);
    return a ? proxyUrl(mode, a, ttlSec) : u;
  };
  const out = [];
  let nextIsVariant = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line[0] === '#') {
      if (/^#EXT-X-STREAM-INF:/i.test(line)) nextIsVariant = true;
      const isVariant = /^#EXT-X-(MEDIA|I-FRAME-STREAM-INF):/i.test(line);
      const isKey = /^#EXT-X-(KEY|SESSION-KEY):/i.test(line);
      const isMap = /^#EXT-X-MAP:/i.test(line);
      const mode = isVariant ? 'manifest' : isKey ? 'key' : isMap ? 'init' : 'segment';
      out.push(line.replace(/URI="([^"]+)"/g, (m, u) => `URI="${wrap(mode, u)}"`));
    } else {
      const lineMode = (nextIsVariant || isManifestUrl(line)) ? 'manifest' : 'segment';
      nextIsVariant = false;
      out.push(wrap(lineMode, line));
    }
  }
  return out.join('\n') + '\n';
}

function fail(res, status, type, message) {
  if (res.headersSent || res.destroyed || res.writableEnded) return;
  const body = Buffer.from(JSON.stringify({ error: { type, message } }));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
}

async function fetchSafe(target, headers, signal, method) {
  let current = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isSafeTarget(current)) throw Object.assign(new Error('Blocked target URL'), { blocked: true });
    let referer = '';
    try { referer = new URL(current).origin + '/'; } catch { /* ignore */ }
    const reqHeaders = referer ? { ...headers, Referer: referer } : { ...headers };
    const up = await fetch(current, { method, headers: reqHeaders, redirect: 'manual', signal });
    if (up.status >= 300 && up.status < 400) {
      const loc = up.headers.get('location');
      if (up.body) await up.body.cancel().catch(() => {});
      if (!loc) return { up, finalUrl: current };
      current = new URL(loc, current).toString();
      continue;
    }
    return { up, finalUrl: current };
  }
  throw new Error('Too many redirects');
}

async function handleProxy(req, res, u) {
  const mode = u.searchParams.get('mode') || 'segment';
  const target = u.searchParams.get('url') || '';
  const exp = u.searchParams.get('exp') || '';
  const sig = u.searchParams.get('sig') || '';
  if (!MODES.has(mode)) return fail(res, 400, 'bad_request', 'Unsupported proxy mode');
  if (!isSafeTarget(target)) return fail(res, 400, 'bad_request', 'Missing or invalid url');
  if (!verify(mode, target, exp, sig)) return fail(res, 403, 'forbidden', 'Invalid or expired proxy signature');

  const isHead = req.method === 'HEAD';
  const headers = { 'User-Agent': UA, Accept: '*/*' };
  if (req.headers.range) headers.Range = String(req.headers.range);
  if (req.headers['if-range']) headers['If-Range'] = String(req.headers['if-range']);

  const ctrl = new AbortController();
  let timer = setTimeout(() => ctrl.abort(), cfg.upstreamTimeoutMs * 2);
  // عند قطع العميل (إغلاق التبويب/تبديل القناة) نوقف تنزيل المصدر بدل إبقاء الدالة معلّقة حتى انتهاء المهلة
  const onClose = () => { if (!res.writableEnded && !res.writableFinished) ctrl.abort(); };
  res.on('close', onClose);
  let up = null;
  let finalUrl = target;
  let reader = null;
  try {
    try {
      const resFetch = await fetchSafe(target, headers, ctrl.signal, isHead ? 'HEAD' : 'GET');
      up = resFetch.up;
      finalUrl = resFetch.finalUrl;
    } catch (e) {
      if (e && e.blocked) return fail(res, 403, 'forbidden', 'Blocked upstream target');
      return fail(res, 502, 'upstream', `Upstream fetch failed (${e && e.name === 'AbortError' ? 'timeout' : 'network error'})`);
    }

    const ct = (up.headers.get('content-type') || '').toLowerCase();
    const isPlaylist = mode === 'manifest' || ct.includes('mpegurl') || isManifestUrl(finalUrl);
    const cors = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
      'Cache-Control': (isPlaylist || mode === 'key') ? 'no-store' : 'private, max-age=300',
    };

    if (!up.ok && up.status !== 206) {
      if (up.body) await up.body.cancel().catch(() => {});
      const status = up.status === 404 ? 404 : up.status === 416 ? 416 : 502;
      return fail(res, status, 'upstream', `Upstream responded with HTTP ${up.status}`);
    }

    if (isPlaylist) {
      if (isHead) {
        if (up.body) await up.body.cancel().catch(() => {});
        res.writeHead(200, { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' });
        res.end();
        return;
      }
      let text;
      try { text = await readTextLimited(up, MAX_MANIFEST_BYTES); }
      catch { return fail(res, 502, 'upstream', 'Failed to read upstream manifest'); }
      if (!/#EXTM3U|#EXTINF|#EXT-X-/i.test(text)) return fail(res, 502, 'upstream', 'Upstream did not return an HLS playlist');
      const body = Buffer.from(rewriteManifest(text, finalUrl, cfg.proxyTtlSec), 'utf8');
      if (res.headersSent || res.destroyed || res.writableEnded) return;
      res.writeHead(200, { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Length': body.length });
      res.end(body);
      return;
    }

    // Done with header/manifest timeout; avoid killing long valid segments prematurely unless aborted by client
    clearTimeout(timer);
    timer = null;

    if (isHead || !up.body) {
      if (up.body) await up.body.cancel().catch(() => {});
      const out = { ...cors, 'Content-Type': up.headers.get('content-type') || 'application/octet-stream' };
      const encoded = !!up.headers.get('content-encoding');
      if (!encoded) { const len = up.headers.get('content-length'); if (len) out['Content-Length'] = len; }
      const range = up.headers.get('content-range'); if (range) out['Content-Range'] = range;
      const ar = up.headers.get('accept-ranges'); if (ar) out['Accept-Ranges'] = ar;
      if (!res.headersSent && !res.destroyed) { res.writeHead(up.status, out); res.end(); }
      return;
    }

    const out = { ...cors, 'Content-Type': up.headers.get('content-type') || 'application/octet-stream' };
    const encoded = !!up.headers.get('content-encoding');
    const len = !encoded ? up.headers.get('content-length') : null;
    const range = up.headers.get('content-range'); if (range) out['Content-Range'] = range;
    const ar = up.headers.get('accept-ranges'); if (ar) out['Accept-Ranges'] = ar;

    reader = up.body.getReader();

    // Some MacCMS CDNs (e.g. Baidu) prepend a fake JPEG/PNG header before real MPEG-TS packets.
    const maybeFakeImg = mode === 'segment' && !req.headers.range && isFakeImageSegment(finalUrl, ct);
    if (maybeFakeImg) {
      const lead = [];
      let leadLen = 0;
      let eof = false;
      while (leadLen < 4480) {
        const { done, value } = await reader.read();
        if (done) { eof = true; break; }
        lead.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        leadLen += value.byteLength;
      }
      const headBuf = Buffer.concat(lead);
      const tsOff = findTsOffset(headBuf);
      if (tsOff > 0) {
        out['Content-Type'] = 'video/mp2t';
        delete out['Accept-Ranges'];
        delete out['Content-Range'];
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(up.status, out);
        if (!res.write(headBuf.subarray(tsOff))) await waitDrainOrClose(res);
      } else {
        if (len) out['Content-Length'] = len;
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(up.status, out);
        if (headBuf.length && !res.write(headBuf)) await waitDrainOrClose(res);
      }
      if (eof) { if (!res.writableEnded) res.end(); return; }
    } else {
      if (len) out['Content-Length'] = len;
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(up.status, out);
    }

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (res.destroyed || res.writableEnded) { await reader.cancel().catch(() => {}); break; }
      if (!res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
        await waitDrainOrClose(res);
        if (res.destroyed || res.writableEnded) { await reader.cancel().catch(() => {}); break; }
      }
    }
    if (!res.writableEnded && !res.destroyed) res.end();
  } catch {
    if (reader) await reader.cancel().catch(() => {});
    if (res.headersSent && !res.writableEnded && !res.destroyed) res.destroy();
  } finally {
    if (timer) clearTimeout(timer);
    res.off('close', onClose);
    if (reader) { try { reader.releaseLock(); } catch { /* ignore */ } }
  }
}

module.exports = { UA, signature, signQuery, proxyUrl, verify, rewriteManifest, handleProxy, isSafeTarget };
