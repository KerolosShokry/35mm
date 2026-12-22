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

function blockDirOf(segLine, baseUrl) {
  try {
    const p = new URL(segLine, baseUrl).pathname;
    const slash = p.lastIndexOf('/');
    return slash >= 0 ? p.slice(0, slash) : '';
  } catch { return ''; }
}

function parseSeqTail(segLine) {
  const name = String(segLine || '').split('?')[0].split('/').pop() || '';
  const m = /^([a-zA-Z0-9_-]*?)(\d{4,})\.[a-z0-9]+$/i.exec(name);
  return m ? { prefix: m[1].toLowerCase(), num: parseInt(m[2], 10) } : null;
}

// Strip mid-roll / post-roll ad pods spliced behind #EXT-X-DISCONTINUITY tags in MacCMS playlists.
// Removing them prevents ad interruptions AND eliminates cumulative subtitle drift across long movies.
function stripSplicedAds(text, baseUrl) {
  const src = String(text || '');
  if (!/#EXT-X-DISCONTINUITY\b/i.test(src) || !/#EXTINF:/i.test(src)) return src;
  const rawLines = src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const header = [];
  const footer = [];
  const blocks = [];
  let inBody = false;
  let cur = null;
  let activeKey = '';
  let activeMap = '';
  let pendingKey = '';
  let pendingMap = '';
  let pendingMeta = [];
  let totalDur = 0;

  const flush = () => {
    if (cur && cur.segs.length) blocks.push(cur);
    cur = null;
  };
  const ensureBlock = (hadDisc) => {
    if (!cur) cur = { hadDisc, dur: 0, segs: [], lines: [], startKey: activeKey, startMap: activeMap, endKey: activeKey, endMap: activeMap };
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (/^#EXT-X-ENDLIST$/i.test(line)) { footer.push(line); continue; }
    if (/^#EXT-X-DISCONTINUITY$/i.test(line)) {
      inBody = true;
      flush();
      ensureBlock(true);
      pendingMeta = [];
      continue;
    }
    if (!inBody && !/^#EXTINF:/i.test(line)) {
      if (/^#EXT-X-KEY:/i.test(line)) activeKey = line;
      if (/^#EXT-X-MAP:/i.test(line)) activeMap = line;
      header.push(line);
      continue;
    }
    inBody = true;
    ensureBlock(false);
    if (/^#EXT-X-KEY:/i.test(line)) { activeKey = line; pendingKey = line; pendingMeta.push(line); cur.endKey = line; continue; }
    if (/^#EXT-X-MAP:/i.test(line)) { activeMap = line; pendingMap = line; pendingMeta.push(line); cur.endMap = line; continue; }
    if (/^#EXTINF:/i.test(line)) {
      const d = parseFloat(line.slice(8)) || 0;
      const segLines = [...pendingMeta, line];
      pendingMeta = [];
      let segUri = '';
      while (i + 1 < rawLines.length && /^#EXT-X-(BYTERANGE|PROGRAM-DATE-TIME|BITRATE):/i.test(rawLines[i + 1])) {
        segLines.push(rawLines[++i]);
      }
      if (i + 1 < rawLines.length && rawLines[i + 1][0] !== '#') {
        segUri = rawLines[++i];
        segLines.push(segUri);
      }
      if (!cur.segs.length) {
        if (pendingKey) cur.startKey = pendingKey;
        if (pendingMap) cur.startMap = pendingMap;
      }
      pendingKey = '';
      pendingMap = '';
      cur.dur += d;
      totalDur += d;
      if (segUri) cur.segs.push(segUri);
      cur.lines.push(...segLines);
      cur.endKey = activeKey;
      cur.endMap = activeMap;
      continue;
    }
    if (pendingMeta.length) { cur.lines.push(...pendingMeta); pendingMeta = []; }
    cur.lines.push(line);
  }
  flush();

  if (blocks.length < 2 || totalDur < 300) return src;

  const dirDur = new Map();
  blocks.forEach((b) => {
    const dir = blockDirOf(b.segs[0], baseUrl);
    b.dir = dir;
    dirDur.set(dir, (dirDur.get(dir) || 0) + b.dur);
  });
  let dominantDir = '';
  let dominantDur = 0;
  for (const [d, dur] of dirDur) {
    if (dur > dominantDur) { dominantDir = d; dominantDur = dur; }
  }

  const drop = new Array(blocks.length).fill(false);

  // Rule A: Foreign directory short blocks (Modu, Liangzi, etc.)
  if (dominantDir && dominantDur >= totalDur * 0.85) {
    let sumA = 0;
    const candA = [];
    blocks.forEach((b, i) => {
      if (b.dir !== dominantDir && b.dur <= 60) { candA.push(i); sumA += b.dur; }
    });
    if (candA.length && sumA < totalDur * 0.12) candA.forEach((i) => { drop[i] = true; });
  }

  // Rule B: Same-dir sequence jump short blocks (e.g. Liangzi Taxi Driver: 000069 -> 1261707 -> 000074)
  for (let i = 1; i < blocks.length - 1; i++) {
    if (drop[i] || blocks[i].dur > 60) continue;
    const prevSeg = parseSeqTail(blocks[i - 1].segs[blocks[i - 1].segs.length - 1]);
    const nextSeg = parseSeqTail(blocks[i + 1].segs[0]);
    const curSeg = parseSeqTail(blocks[i].segs[0]);
    if (prevSeg && nextSeg && curSeg && prevSeg.prefix === nextSeg.prefix && curSeg.prefix === prevSeg.prefix) {
      const gap = nextSeg.num - prevSeg.num;
      if (gap >= 0 && gap <= 30 && Math.abs(curSeg.num - prevSeg.num) > 1000) drop[i] = true;
    }
  }

  // Rule C: Isolated short ad pods sandwiched between long continuous movie blocks (e.g. Feifan: 19.6s / 17.4s)
  const nonShort = blocks.filter((b, i) => !drop[i] && b.dur >= 60).map((b) => b.dur).sort((a, b) => a - b);
  if (nonShort.length >= 2) {
    const medianLong = nonShort[Math.floor(nonShort.length / 2)];
    if (medianLong >= 240) {
      const candC = [];
      let sumC = 0;
      for (let i = 0; i < blocks.length; i++) {
        if (drop[i]) continue;
        const b = blocks[i];
        if (b.dur < 10 || b.dur > 35) continue;
        const leftOk = i === 0 || (!drop[i - 1] && blocks[i - 1].dur >= 180);
        const rightOk = i === blocks.length - 1 || (!drop[i + 1] && blocks[i + 1].dur >= 180);
        if (leftOk && rightOk) { candC.push(i); sumC += b.dur; }
      }
      if (candC.length >= 2 && candC.length <= 8 && sumC < totalDur * 0.08) {
        candC.forEach((i) => { drop[i] = true; });
      }
    }
  }

  const droppedCount = drop.filter(Boolean).length;
  if (!droppedCount) return src;
  const droppedDur = blocks.reduce((s, b, i) => s + (drop[i] ? b.dur : 0), 0);
  if (droppedDur > totalDur * 0.15) return src;

  const out = header.slice();
  let lastKey = '';
  let lastMap = '';
  for (const h of header) {
    if (/^#EXT-X-KEY:/i.test(h)) lastKey = h;
    if (/^#EXT-X-MAP:/i.test(h)) lastMap = h;
  }
  let keptAny = false;
  let skippedSinceLastKept = false;
  for (let i = 0; i < blocks.length; i++) {
    if (drop[i]) { skippedSinceLastKept = true; continue; }
    const b = blocks[i];
    if (keptAny && (b.hadDisc || skippedSinceLastKept)) out.push('#EXT-X-DISCONTINUITY');
    const firstLineHasKey = /^#EXT-X-KEY:/i.test(b.lines[0] || '');
    if (b.startKey && b.startKey !== lastKey && !firstLineHasKey) out.push(b.startKey);
    const hasMapLine = b.lines.some((l) => /^#EXT-X-MAP:/i.test(l));
    if (b.startMap && b.startMap !== lastMap && !hasMapLine) out.push(b.startMap);
    out.push(...b.lines);
    lastKey = b.endKey || lastKey;
    lastMap = b.endMap || lastMap;
    keptAny = true;
    skippedSinceLastKept = false;
  }
  out.push(...footer);
  return out.join('\n') + '\n';
}

// Turn every segment / variant / key / init URI inside a playlist into a signed same-origin proxy URL.
function rewriteManifest(text, baseUrl, ttlSec) {
  const cleaned = stripSplicedAds(text, baseUrl);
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
  for (const rawLine of String(cleaned).split(/\r?\n/)) {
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

module.exports = { UA, signature, signQuery, proxyUrl, verify, rewriteManifest, stripSplicedAds, handleProxy, isSafeTarget };
