'use strict';

const zlib = require('node:zlib');
const cfg = require('./config');
const { TTLCache, once } = require('./cache');
const proxy = require('./proxy');
const tmdbApi = require('./tmdb');
const { toSimplified } = require('./t2s');

const { ApiError } = tmdbApi;
const UA = proxy.UA;

const resolveCache = new TTLCache({ ttlMs: 15 * 60 * 1000, max: 300 });
const subCache = new TTLCache({ ttlMs: 6 * 3600 * 1000, max: 300 });
const searchCache = new TTLCache({ ttlMs: 10 * 60 * 1000, max: 2500 });
const activeSweeps = new Map();

const SEARCH_TIMEOUT_MS = 6000;
const PROBE_TIMEOUT_MS = 6500;
const SOURCE_DEADLINE_MS = 10000;
const SUBTITLE_WAIT_MS = 4000;
const FAST_GRACE_MS = 450;
const FAST_SUB_WAIT_MS = 250;
const NORMAL_GRACE_MS = 1800;
const NORMAL_SINGLE_GRACE_MS = 4500;
const SWEEP_MAX_AGE_MS = 25000;
const QUALITY_RANK = { '4K': 5, '1080P': 4, '720P': 3, '480P': 2, 'HD': 1, 'SD': 0 };

/* ───────────────────────── title helpers ───────────────────────── */

const JUNK = /解说|预告|花絮|速看|混剪|片段|幕后|特辑|抢先|枪版|reaction|trailer|recap|commentary|teaser|behind the scenes/i;
const JUNK_TYPE = /伦理|理论|福利|三级|情色|写真|解说|预告|花絮|短剧|综艺|体育|足球|篮球/;
const TV_TYPE = /(?:国产|欧美|香港|港澳|台湾|韩国|日本|泰国|日韩|海外|大陆|连续|电视|古装|短)剧/;
const MOVIE_TYPE = /(?:剧情|动作|喜剧|爱情|科幻|恐怖|战争|犯罪|灾难|悬疑|惊悚|奇幻|冒险|记录|动画)片$/;
const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function cnNumber(n) {
  n = Math.max(0, Math.floor(+n || 0));
  if (n <= 10) return n === 10 ? '十' : CN_DIGITS[n];
  if (n < 20) return '十' + CN_DIGITS[n - 10];
  if (n < 100) {
    const t = Math.floor(n / 10), o = n % 10;
    return CN_DIGITS[t] + '十' + (o ? CN_DIGITS[o] : '');
  }
  return String(n);
}

function cnToNumber(s) {
  s = String(s || '').trim();
  if (/^\d+$/.test(s)) return +s;
  if (!s || !/^[零一二三四五六七八九十]+$/.test(s)) return NaN;
  let total = 0, cur = 0;
  for (const ch of s) {
    if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
    else {
      const d = CN_DIGITS.indexOf(ch);
      if (d < 0) return NaN;
      cur = d;
    }
  }
  return total + cur;
}

function seasonOfName(name) {
  const s = String(name || '');
  let m = /第\s*([0-9零一二三四五六七八九十]+)\s*季/.exec(s);
  if (m) { const n = cnToNumber(m[1]); if (Number.isFinite(n)) return n; }
  m = /season\s*0*(\d{1,2})/i.exec(s);
  if (m) return +m[1];
  m = /(?:^|[^a-z0-9])s0*(\d{1,2})\s*e\d{1,3}/i.exec(s);
  if (m) return +m[1];
  return null;
}

function normTitle(s) {
  return toSimplified(String(s || '')).toLowerCase().normalize('NFKC')
    .replace(/[\s\u3000·•・:：\-–—_.,，。!！?？'"“”‘’()（）\[\]【】《》<>]/g, '');
}

function stripBrackets(s) {
  return String(s || '').replace(/[\(（\[【][^\)）\]】]*[\)）\]】]/g, '');
}

function cleanText(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

function baseTitles(detail) {
  const out = [];
  const add = (s) => { s = cleanText(s); if (s && !out.includes(s)) out.push(s); };
  // العناوين الصينية المبسطة أولاً: معظم فهارس VOD الصينية تفهرس بالمبسط بينما TMDB يعطي التقليدي أحياناً
  for (const z of Array.isArray(detail.zh_titles) ? detail.zh_titles : []) {
    add(toSimplified(z));
    add(z);
  }
  add(toSimplified(detail.zh_title));
  add(detail.zh_title);
  for (const a of Array.isArray(detail.alt_titles) ? detail.alt_titles : []) add(toSimplified(a));
  add(detail.en_title || detail.title);
  add(detail.original_title);
  return out;
}

function zhStems(detail) {
  const stems = [];
  const add = (s) => { s = cleanText(s); if (s && !stems.includes(s)) stems.push(s); };
  for (const z of [detail.zh_title, ...(Array.isArray(detail.zh_titles) ? detail.zh_titles : [])]) {
    add(toSimplified(z));
    add(z);
  }
  return stems;
}

function titleQueries(detail, type, season) {
  const titles = baseTitles(detail);
  if (type !== 'tv') return titles.slice(0, 12);
  const s = season || 1;
  const stems = zhStems(detail);
  const out = [];
  const add = (q) => { q = cleanText(q); if (q && !out.includes(q)) out.push(q); };
  for (const stem of stems.slice(0, 2)) {
    add(`${stem}第${cnNumber(s)}季`);
    add(`${stem} 第${cnNumber(s)}季`);
    add(`${stem}第${s}季`);
  }
  const en = cleanText(detail.en_title || detail.title || '');
  if (en) {
    add(`${en} Season ${s}`);
    add(`${en} S${String(s).padStart(2, '0')}`);
  }
  for (const t of titles) add(t);
  return out.slice(0, 12);
}

function scoringTitles(detail, type, season) {
  const titles = baseTitles(detail);
  if (type !== 'tv') return titles;
  const s = season || 1;
  const out = titles.slice();
  const add = (x) => { x = cleanText(x); if (x && !out.includes(x)) out.push(x); };
  for (const stem of zhStems(detail).slice(0, 2)) {
    add(`${stem}第${cnNumber(s)}季`);
    add(`${stem} 第${cnNumber(s)}季`);
    add(`${stem}第${s}季`);
  }
  const en = cleanText(detail.en_title || detail.title || '');
  if (en) add(`${en} Season ${s}`);
  return out;
}

/* ───────────────────────── upstream calls ───────────────────────── */

async function fetchWithTimeout(url, { timeoutMs = SEARCH_TIMEOUT_MS, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers });
  } finally {
    clearTimeout(timer);
  }
}

async function searchSource(source, wd, timeoutMs = SEARCH_TIMEOUT_MS) {
  const url = `${source.api}${source.api.includes('?') ? '&' : '?'}ac=detail&wd=${encodeURIComponent(wd)}`;
  const r = await fetchWithTimeout(url, { timeoutMs, headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' } });
  if (!r.ok) throw new Error(`search HTTP ${r.status}`);
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('search returned non-JSON'); }
  return Array.isArray(j && j.list) ? j.list : [];
}

// كاش نتائج البحث لكل مزوّد+عبارة: نفس العبارات تتكرر بين المواسم والحلقات، والإخفاقات القصيرة لا تُخزَّن طويلاً
function searchSourceCached(source, wd, timeoutMs = SEARCH_TIMEOUT_MS, fresh = false) {
  const key = `${source.id}\u0000${wd}`;
  if (!fresh) {
    const hit = searchCache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
  }
  return once(`search:${key}${fresh ? ':fresh' : ''}`, async () => {
    try {
      const list = await searchSource(source, wd, timeoutMs);
      searchCache.set(key, list);
      return list;
    } catch (e) {
      if (!fresh) searchCache.set(key, [], 30 * 1000);
      else searchCache.delete(key);
      throw e;
    }
  });
}

function parseGroups(vod) {
  const froms = String(vod.vod_play_from || '').split('$$$');
  const groups = String(vod.vod_play_url || '').split('$$$');
  const out = [];
  groups.forEach((g, i) => {
    const from = cleanText(froms[i] || '');
    const eps = String(g || '').split('#').map((seg) => {
      const trimmed = seg.trim();
      if (!trimmed) return null;
      const k = trimmed.indexOf('$');
      if (k < 0) return /^https?:\/\//i.test(trimmed) ? { name: 'HD', url: trimmed } : null;
      const name = cleanText(trimmed.slice(0, k));
      const url = trimmed.slice(k + 1).trim();
      return /^https?:\/\//i.test(url) ? { name, url } : null;
    }).filter(Boolean);
    if (eps.length) out.push({ from, eps });
  });
  return out;
}

function groupRank(g) {
  const f = g.from.toLowerCase();
  let s = 0;
  if (f.includes('m3u8')) s += 10;
  if (/yun|share|html|mp4/.test(f)) s -= 6;
  const direct = g.eps.filter((e) => /\.m3u8(\?|$)/i.test(e.url)).length;
  s += (direct / g.eps.length) * 5;
  return s;
}

function rankGroups(vod) {
  return parseGroups(vod).sort((a, b) => groupRank(b) - groupRank(a));
}

function pickGroup(vod) {
  return rankGroups(vod)[0] || null;
}

function scoreCandidate(vod, ctx) {
  const name = String(vod.vod_name || '');
  const typeName = String(vod.type_name || '');
  if (!name || JUNK.test(name) || (typeName && JUNK_TYPE.test(typeName))) return -1;
  const { titles, year, season, tvSeasons, seasonYear } = ctx;
  // resolveVod passes season = 0 for movies; treat null, undefined, and 0 all as movies.
  const isMovie = !(Number(season) > 0);
  if (typeName && isMovie && TV_TYPE.test(typeName)) return -1;
  if (typeName && !isMovie && MOVIE_TYPE.test(typeName)) return -1;
  const sn = !isMovie ? seasonOfName(name) : null;
  if (!isMovie && sn != null && sn !== Number(season)) return -1;

  const full = normTitle(name);
  const base = normTitle(stripBrackets(name));
  let best = 0;
  for (const t of titles) {
    const nt = normTitle(t);
    if (!nt) continue;
    let s = 0;
    if (base === nt || full === nt) s = 100;
    else if (base.startsWith(nt) || nt.startsWith(base)) s = 82;
    else if (base.includes(nt) || nt.includes(base)) s = 66;
    else if (nt.length >= 4 && full.includes(nt)) s = 60;
    if (s > best) best = s;
  }
  if (best < 60) return -1;

  let score = best;
  let vy = parseInt(String(vod.vod_year || '').slice(0, 4), 10) || 0;
  if (!vy) {
    // Some providers omit vod_year and append it to the title (e.g. "出租车司机2017")
    const ym = /(?:^|[^\d])((?:19|20)\d{2})(?:\s*$|\s*[\)）\]】])/.exec(name);
    if (ym && !titles.some((t) => String(t).includes(ym[1]))) vy = parseInt(ym[1], 10) || 0;
  }
  const y = parseInt(String(year || '').slice(0, 4), 10) || 0;
  const sy = parseInt(String(seasonYear || '').slice(0, 4), 10) || 0;

  if (!isMovie) {
    if (sn === Number(season)) {
      score += 25;
    } else if (sn == null && (tvSeasons || 0) > 1) {
      // اسم بلا رقم موسم لمسلسل متعدد المواسم: نقبله فقط إذا طابقت سنة العرض سنة الموسم المطلوب
      if (Number(season) > 1 && !(sy && vy && Math.abs(sy - vy) <= 1)) return -1;
      if (sy && vy && Math.abs(sy - vy) > 2) return -1;
    }
  }

  if (y && vy) {
    const d = Math.abs(y - vy);
    if (d === 0) score += 30;
    else if (d <= 1) score += 10;
    else if (d <= 2) score += 0;
    else if (best >= 100 && d <= 5) score -= 10;
    else if (!isMovie && sn === Number(season) && d <= 10) score -= 15;
    else return -1;
  }
  return score;
}

/* ───────────────────────── stream probing ───────────────────────── */

function detectQuality(text) {
  const dims = [...String(text).matchAll(/RESOLUTION=(\d+)x(\d+)/gi)].map((m) => [+m[1], +m[2]]);
  if (!dims.length) return 'HD';
  let best = 0;
  for (const [w, h] of dims) best = Math.max(best, h, Math.round((w * 9) / 16));
  return best >= 1900 ? '4K' : best >= 950 ? '1080P' : best >= 620 ? '720P' : best >= 400 ? '480P' : 'SD';
}

function originOf(url) { try { const u = new URL(url); return `${u.protocol}//${u.host}/`; } catch { return ''; } }

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;

async function readBodyLimited(r, maxBytes) {
  if (!r.body) return '';
  const reader = r.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('response too large');
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchPlaylist(url) {
  const r = await fetchWithTimeout(url, {
    timeoutMs: PROBE_TIMEOUT_MS,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: originOf(url) },
  });
  const text = await readBodyLimited(r, MAX_PLAYLIST_BYTES);
  return { ok: r.ok, status: r.status, url: r.url || url, text };
}

function playlistDurationMin(text) {
  let sum = 0;
  let found = false;
  for (const m of String(text).matchAll(/^#EXTINF:([\d.]+)/gm)) {
    const n = parseFloat(m[1]);
    if (Number.isFinite(n) && n > 0) { sum += n; found = true; }
  }
  return found ? +(sum / 60).toFixed(1) : 0;
}

function firstVariantUrl(text, baseUrl) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let expectNext = false;
  for (const line of lines) {
    if (line[0] === '#') {
      if (/^#EXT-X-STREAM-INF:/i.test(line)) expectNext = true;
      continue;
    }
    if (expectNext || /\.m3u8(\?|#|$)/i.test(line)) {
      try { return new URL(line, baseUrl).toString(); } catch { return ''; }
    }
  }
  return '';
}

async function probeStream(url, { checkDuration = false } = {}) {
  let r;
  try { r = await fetchPlaylist(url); } catch { return null; }
  if (!/#EXTM3U/i.test(r.text)) {
    if (r.status >= 400 && !r.text) return null;
    const m = /https?:\\?\/\\?\/[^"'\s\\<>]+?\.m3u8[^"'\s\\<>]*/i.exec(r.text);
    if (!m) return null;
    const next = m[0].replace(/\\\//g, '/').replace(/&amp;/g, '&');
    try { r = await fetchPlaylist(next); } catch { return null; }
  }
  if (!/#EXTM3U/i.test(r.text)) return null;
  let durationMin = playlistDurationMin(r.text);
  if (checkDuration && !durationMin) {
    const subUrl = firstVariantUrl(r.text, r.url);
    if (subUrl) {
      try {
        const sub = await fetchPlaylist(subUrl);
        if (/#EXTM3U/i.test(sub.text)) durationMin = playlistDurationMin(sub.text);
      } catch { /* optional duration check */ }
    }
  }
  return { url: r.url, quality: detectQuality(r.text), durationMin };
}

/* ───────────────────────── subtitles (OpenSubtitles REST + Stremio UTF-8 mirror) ───────────────────────── */

const OS_BASE = 'https://rest.opensubtitles.org';
const OS_STREMIO_BASE = 'https://opensubtitles-v3.strem.io';
const SUBS_MIRROR = 'https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file';
const OS_HEADERS = { 'X-User-Agent': 'TemporaryUserAgent', 'User-Agent': UA, Accept: 'application/json' };
const SUB_BAD_NAME = /(?:^|[^a-z])(cam|hdcam|ts|hdts|tc|hdtc|telesync|telecine|scr|dvdscr|r5|forced|foreign)(?:[^a-z]|$)/i;
const SUB_SPLIT_NAME = /(?:\bcd\s*[12]\b|\bpart\s*[12]\s*(?:of\s*2)?\b|\bdisc\s*[12]\b)/i;
const SUB_GOOD_RELEASE = /bluray|blu-ray|bdrip|brrip|web-?dl|webrip|remux|1080p|2160p|720p|4k/i;

function subtitleLastEndSec(text) {
  let maxEnd = 0;
  for (const m of String(text || '').matchAll(/-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/g)) {
    const end = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) + (+m[4] || 0) / 1000;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

function isSubtitleLengthOk(text, detail, type) {
  if (type !== 'movie') return true;
  const runtimeMin = +((detail && detail.runtime) || 0);
  if (runtimeMin < 45) return true;
  const expectedSec = runtimeMin * 60;
  const lastEnd = subtitleLastEndSec(text);
  return lastEnd >= expectedSec * 0.7 && lastEnd <= expectedSec * 1.28;
}

async function osJson(url) {
  const r = await fetchWithTimeout(url, { timeoutMs: 6000, headers: OS_HEADERS });
  if (!r.ok) return null;
  try { return await r.json(); } catch { return null; }
}

async function downloadSubtitle(url, lang = 'en') {
  const r = await fetchWithTimeout(url, { timeoutMs: 8000, headers: { 'X-User-Agent': 'TemporaryUserAgent', 'User-Agent': UA } });
  if (!r.ok) return '';
  let buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 3 * 1024 * 1024) buf = buf.subarray(0, 3 * 1024 * 1024);
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    try { buf = zlib.gunzipSync(buf); } catch { return ''; }
  }
  if (buf[0] === 0x50 && buf[1] === 0x4b) return ''; // zip archive, not a plain subtitle
  let text = buf.toString('utf8');
  if ((text.match(/\uFFFD/g) || []).length > 4) {
    try { text = new TextDecoder(lang === 'ar' ? 'windows-1256' : 'windows-1252').decode(buf); } catch { /* keep utf8 */ }
  }
  text = text.replace(/^\uFEFF/, '');
  if (!/-->/.test(text) || /^\s*<!doctype|^\s*<html/i.test(text)) return '';
  return text.length > 3 * 1024 * 1024 ? text.slice(0, 3 * 1024 * 1024) : text;
}

function stremioSubScore(s) {
  const name = String(s.subtitleFileName || '');
  let score = 0;
  if (String(s.SubEncoding || '').toUpperCase() === 'UTF-8') score += 20;
  if (SUB_GOOD_RELEASE.test(name)) score += 15;
  if (SUB_BAD_NAME.test(name)) score -= 40;
  if (SUB_SPLIT_NAME.test(name)) score -= 80;
  return score;
}

async function tryStremioSubtitles(detail, type, season, episode, lang) {
  const imdb = String(detail.imdb_id || '').trim();
  if (!/^tt\d+$/i.test(imdb)) return '';
  const osLang = lang === 'ar' ? 'ara' : 'eng';
  const endpoint = type === 'movie'
    ? `${OS_STREMIO_BASE}/subtitles/movie/${encodeURIComponent(imdb)}.json`
    : `${OS_STREMIO_BASE}/subtitles/series/${encodeURIComponent(imdb)}:${season}:${episode}.json`;
  const j = await osJson(endpoint);
  const subs = j && Array.isArray(j.subtitles) ? j.subtitles : [];
  const cands = subs
    .filter((s) => s && s.lang === osLang && /^https?:\/\//i.test(s.url || ''))
    .sort((a, b) => stremioSubScore(b) - stremioSubScore(a));
  let fallback = '';
  for (const c of cands.slice(0, 6)) {
    try {
      const text = await downloadSubtitle(c.url, lang);
      if (!text) continue;
      if (isSubtitleLengthOk(text, detail, type)) return text;
      if (!fallback) fallback = text;
    } catch { /* try next */ }
  }
  return fallback;
}

async function lookupSubtitle(detail, type, season, episode, lang = 'en') {
  const osLang = lang === 'ar' ? 'ara' : 'eng';
  let list = null;
  if (type === 'movie') {
    const num = String(detail.imdb_id || '').replace(/^tt/i, '');
    if (num) list = await osJson(`${OS_BASE}/search/imdbid-${num}/sublanguageid-${osLang}`);
  } else {
    const num = String(detail.imdb_id || '').replace(/^tt/i, '');
    if (num && episode) {
      list = await osJson(`${OS_BASE}/search/episode-${episode}/imdbid-${num}/season-${season}/sublanguageid-${osLang}`);
    }
    if (!Array.isArray(list) || !list.length) {
      const title = cleanText(detail.en_title || detail.title || '');
      if (title && episode) {
        list = await osJson(`${OS_BASE}/search/episode-${episode}/query-${encodeURIComponent(title)}/season-${season}/sublanguageid-${osLang}`);
      }
    }
  }
  if (Array.isArray(list) && list.length) {
    let cands = list.filter((x) => x && (x.IDSubtitleFile || x.SubDownloadLink) && /^(srt|vtt)$/i.test(String(x.SubFormat || 'srt')) && String(x.SubBad || '0') !== '1');
    if (type === 'tv') {
      const imdbNum = String(detail.imdb_id || '').replace(/^tt0*/i, '');
      const strict = cands.filter((x) => {
        const epOk = x.SeriesSeason != null && x.SeriesEpisode != null && +x.SeriesSeason === +season && +x.SeriesEpisode === +episode;
        const idOk = !imdbNum || !x.IDMovieImdb || String(x.IDMovieImdb).replace(/^0+/, '') === imdbNum;
        return epOk && idOk;
      });
      if (strict.length) cands = strict;
    }
    const metric = (x) => {
      const name = String(x.SubFileName || x.MovieReleaseName || '');
      const cds = parseInt(x.SubSumCD, 10) || 1;
      const fps = parseFloat(x.MovieFPS) || 0;
      let score = (+x.Score || 0) * 1000 + Math.log10((+x.SubDownloadsCnt || 0) + 10) * 200;
      if (SUB_BAD_NAME.test(name)) score -= 25000;
      // Avoid multi-CD split files (e.g. Godfather Part 1 of 2 cutting off halfway through)
      if (cds > 1 || SUB_SPLIT_NAME.test(name)) score -= 40000;
      // Avoid PAL 25fps / 29.97fps drift vs standard 23.976 / 24fps cinema streams
      if (fps >= 23.5 && fps <= 24.5) score += 6000;
      else if (fps > 24.5) score -= 8000;
      // Prefer BluRay / WEB-DL / HD releases over old DVD/XviD rips or plain .txt files
      if (SUB_GOOD_RELEASE.test(name)) score += 7000;
      if (/\.txt$/i.test(name)) score -= 5000;
      return score;
    };
    cands.sort((a, b) => metric(b) - metric(a));
    let shortFallback = '';
    for (const c of cands.slice(0, 6)) {
      // Legacy dl.opensubtitles.org returns 404 after the .org shutdown; Stremio's UTF-8 mirror serves the same IDs.
      const urls = [];
      if (c.IDSubtitleFile && /^\d+$/.test(String(c.IDSubtitleFile))) {
        urls.push(`${SUBS_MIRROR}/${encodeURIComponent(String(c.IDSubtitleFile))}`);
      }
      if (c.SubDownloadLink) urls.push(c.SubDownloadLink);
      for (const dlUrl of urls) {
        try {
          const text = await downloadSubtitle(dlUrl, lang);
          if (!text) continue;
          if (isSubtitleLengthOk(text, detail, type)) return text;
          if (!shortFallback) shortFallback = text;
        } catch { /* try next URL/candidate */ }
      }
    }
    if (shortFallback) return shortFallback;
  }
  // Fallback: Stremio OpenSubtitles v3 addon (works directly by IMDb ID for movies & TV)
  return tryStremioSubtitles(detail, type, season, episode, lang);
}

async function subtitleText(detail, type, season, episode, lang = 'en', fresh = false) {
  const l = lang === 'ar' ? 'ar' : 'en';
  const key = type === 'movie' ? `sub:m:${detail.id}:${l}` : `sub:t:${detail.id}:${season}:${episode}:${l}`;
  if (!fresh) {
    const hit = subCache.get(key);
    if (hit !== undefined) return hit || null;
  }
  try {
    const text = await once(`${key}${fresh ? ':fresh' : ''}`, async () => {
      const t = await lookupSubtitle(detail, type, season, episode, l);
      if (t) subCache.set(key, t, 12 * 3600 * 1000);
      else if (!fresh) subCache.set(key, '', 2 * 60 * 1000);
      else subCache.delete(key);
      return t;
    });
    return text || null;
  } catch {
    return null;
  }
}

/* ───────────────────────── resolver ───────────────────────── */

const QUERY_BATCH = 4;
const CANDIDATE_LIMIT = 4;
const PROBE_GRACE_MS = 3500;

function makeResult(source, vod, episodes, quality, score, ctx, t0, meta = {}) {
  const signed = episodes.map((e) => ({ name: e.name, url: e.url, proxy: proxy.proxyUrl('manifest', e.url) }));
  const out = {
    sourceId: source.id,
    sourceName: source.name,
    fromConfig: '',
    vodId: vod.vod_id,
    vodName: String(vod.vod_name || ''),
    vodYear: String(vod.vod_year || ''),
    vodRemarks: String(vod.vod_remarks || ''),
    vodPic: String(vod.vod_pic || ''),
    doubanId: '',
    latencyMs: Date.now() - t0,
    quality,
    playGroups: [],
    episodes: signed,
    _score: score,
    _priority: +source.priority || 99,
    _durationMismatch: !!meta.durationMismatch,
  };
  if (meta.durationMin) out.durationMin = meta.durationMin;
  if (ctx.type === 'tv') {
    out.seasons = [{ seasonNumber: ctx.season || 1, name: `Season ${ctx.season || 1}`, vodId: vod.vod_id, vodName: String(vod.vod_name || ''), episodes: signed }];
  }
  return out;
}

async function tryVod(source, vod, score, ctx, hardDeadline, t0) {
  const groups = rankGroups(vod);
  const epIdx = Math.max(0, (ctx.episode || 1) - 1);
  const expectedMin = (ctx.type === 'movie' && ctx.runtime >= 40) ? ctx.runtime : 0;
  for (const group of groups.slice(0, 3)) {
    if (Date.now() > hardDeadline) return null;
    const epsRaw = group.eps;
    if (ctx.type === 'movie') {
      // Try each version (e.g. subbed / dubbed) until one gives a readable playlist.
      let hit = null;
      for (let i = 0; i < Math.min(epsRaw.length, 3) && !hit; i++) {
        if (Date.now() > hardDeadline) break;
        const p = await probeStream(epsRaw[i].url, { checkDuration: expectedMin > 0 });
        if (!p) continue;
        // Drop clips/recaps/wrong cuts that wildly disagree with TMDB runtime
        if (expectedMin && p.durationMin >= 5 && (p.durationMin < expectedMin * 0.55 || p.durationMin > expectedMin * 1.45)) continue;
        hit = { i, p };
      }
      if (!hit) continue;
      let finalScore = score;
      let durationMismatch = false;
      if (expectedMin && hit.p.durationMin >= 5) {
        const diff = Math.abs(hit.p.durationMin - expectedMin);
        if (diff > 12 && (diff / expectedMin) > 0.14) {
          durationMismatch = true;
          finalScore -= 100;
        }
      }
      const episodes = epsRaw.map((e, i) => (i === hit.i ? { name: e.name, url: hit.p.url } : e));
      if (hit.i > 0) { const [v] = episodes.splice(hit.i, 1); episodes.unshift(v); }
      return makeResult(source, vod, episodes, hit.p.quality, finalScore, ctx, t0, { durationMin: hit.p.durationMin, durationMismatch });
    }
    if (epIdx >= epsRaw.length) continue;
    const p = await probeStream(epsRaw[epIdx].url);
    if (!p) continue;
    const episodes = epsRaw.map((e, i) => (i === epIdx ? { name: e.name, url: p.url } : e));
    return makeResult(source, vod, episodes, p.quality, score, ctx, t0);
  }
  return null;
}

async function resolveOneSource(source, detail, ctx) {
  const t0 = Date.now();
  const deadline = t0 + SOURCE_DEADLINE_MS;
  const hardDeadline = deadline + PROBE_GRACE_MS;
  try {
    if (ctx.raw) {
      for (const q of ctx.queries.slice(0, 8)) {
        if (Date.now() > hardDeadline) break;
        const list = await searchSourceCached(source, q, SEARCH_TIMEOUT_MS, ctx.fresh).catch(() => []);
        for (const vod of list.slice(0, 6)) {
          if (!parseGroups(vod).length) continue;
          const hit = await tryVod(source, vod, 1, ctx, hardDeadline, t0);
          if (hit) return hit;
        }
      }
      return null;
    }

    const scCtx = {
      titles: ctx.titles, year: ctx.year, season: ctx.season,
      tvSeasons: detail.number_of_seasons || 0, seasonYear: ctx.seasonYear,
    };
    const byId = new Map();
    const consider = (list) => {
      for (const vod of list) {
        const sc = scoreCandidate(vod, scCtx);
        if (sc < 0) continue;
        const groups = rankGroups(vod);
        if (!groups.some((g) => ctx.type !== 'tv' || g.eps.length >= (ctx.episode || 1))) continue;
        const prev = byId.get(vod.vod_id);
        if (!prev || sc > prev.score || (sc === prev.score && String(vod.vod_time || '') > String(prev.vod.vod_time || ''))) {
          byId.set(vod.vod_id, { vod, score: sc });
        }
      }
    };

    // نبحث بعدة عبارات بالتوازي (المبسط/التقليدي/الإنجليزي/الموسم) بدل الانتظار التسلسلي حتى انتهاء المهلة
    const qs = ctx.queries.slice(0, 12);
    for (let i = 0; i < qs.length && Date.now() < deadline; i += QUERY_BATCH) {
      const batch = qs.slice(i, i + QUERY_BATCH);
      const settled = await Promise.all(batch.map((q) => {
        const left = Math.max(1200, Math.min(SEARCH_TIMEOUT_MS, deadline - Date.now()));
        return searchSourceCached(source, q, left, ctx.fresh).catch(() => []);
      }));
      for (const list of settled) consider(list);
      if (byId.size) break;
    }
    if (!byId.size) return null;

    const cands = [...byId.values()].sort((a, b) =>
      (b.score - a.score) || String(b.vod.vod_time || '').localeCompare(String(a.vod.vod_time || '')));
    // إذا فشل أول مرشح في الفحص نجرّب البدائل الأقل ترتيباً بدلاً من إعلان عدم التوفر
    for (const c of cands.slice(0, CANDIDATE_LIMIT)) {
      if (Date.now() > hardDeadline) break;
      const hit = await tryVod(source, c.vod, c.score, ctx, hardDeadline, t0);
      if (hit) return hit;
    }
    return null;
  } catch {
    return null;
  }
}

function subtitleUrl(type, id, season, episode, lang = 'en') {
  const l = lang === 'ar' ? '&lang=ar' : '';
  return type === 'movie'
    ? `/api/vod/subtitle?type=movie&id=${encodeURIComponent(id)}${l}&v=3`
    : `/api/vod/subtitle?type=tv&id=${encodeURIComponent(id)}&season=${encodeURIComponent(season || 1)}&episode=${encodeURIComponent(episode || 1)}${l}&v=3`;
}

function sortAndStrip(list) {
  const matched = list.filter((x) => !x._durationMismatch);
  const pool = matched.length ? matched : list;
  return pool.slice()
    .sort((a, b) => (b._score - a._score) || ((QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)) || (a._priority - b._priority))
    .map(({ _score, _priority, _durationMismatch, ...rest }) => rest);
}

function buildVodOut({ detail, type, tid, sNum, eNum, queries, titles, found, subEnText, subArText, partial = false, subtitlesPending = false }) {
  const sources = sortAndStrip(found);
  const subtitles = [];
  if (subEnText) subtitles.push({ lang: 'en', label: 'English', url: subtitleUrl(type, tid, sNum, eNum, 'en') });
  if (subArText) subtitles.push({ lang: 'ar', label: 'Arabic', url: subtitleUrl(type, tid, sNum, eNum, 'ar') });
  const remarksJoined = sources.map((s) => s.vodRemarks).join(' ');
  const isOngoing = type === 'movie' ? false : (sources.length > 0 && !/完结|全集|已完结|全\d+集/.test(remarksJoined));
  const out = {
    tmdbId: String(detail.id || tid),
    mediaType: type,
    searchQuery: queries[0] || '',
    candidateTitles: titles,
    releaseYear: detail.year || '',
    sources,
    subtitles,
    isOngoing,
  };
  if (partial) out.partial = true;
  if (subtitlesPending) out.subtitlesPending = true;
  if (type === 'tv') { out.season = sNum; out.episode = eNum; }
  return out;
}

function createSweep({ key, type, tid, sNum, eNum, wdClean, raw, skip, fresh }) {
  const sweep = {
    key, fresh: !!fresh, t0: Date.now(),
    detail: null, titles: [], queries: [],
    found: [], settled: 0, total: 0,
    sourcesDone: false, subsDone: false,
    subEnText: null, subArText: null,
    subEnPromise: null, subArPromise: null,
    allSourcesPromise: null,
    subsPromise: null,
    readyPromise: null,
    listeners: new Set(),
    notify() { for (const fn of this.listeners) { try { fn(); } catch { /* ignore */ } } },
  };

  sweep.readyPromise = (async () => {
    const detail = await tmdbApi.detail(type, tid);
    const titles = wdClean ? [wdClean] : scoringTitles(detail, type, sNum);
    const queries = wdClean ? [wdClean] : titleQueries(detail, type, sNum);
    const pool = cfg.sources.filter((s) => !skip.has(s.id));
    // سنة الموسم المطلوب أهم من سنة بداية المسلسل: فهارس VOD تسجّل سنة إصدار الموسم
    const seasonInfo = type === 'tv' && Array.isArray(detail.seasons)
      ? detail.seasons.find((s) => +s.season_number === sNum) : null;
    const seasonYear = seasonInfo && seasonInfo.air_date ? String(seasonInfo.air_date).slice(0, 4) : '';
    const showYear = detail.year || '';
    const matchYear = type === 'tv' ? (seasonYear || showYear) : showYear;

    sweep.detail = detail;
    sweep.titles = titles;
    sweep.queries = queries;
    sweep.total = pool.length;

    sweep.subEnPromise = subtitleText(detail, type, sNum, eNum, 'en', fresh).catch(() => null)
      .then((t) => { sweep.subEnText = t; return t; });
    sweep.subArPromise = subtitleText(detail, type, sNum, eNum, 'ar', fresh).catch(() => null)
      .then((t) => { sweep.subArText = t; return t; });
    sweep.subsPromise = Promise.all([sweep.subEnPromise, sweep.subArPromise]).then(() => {
      sweep.subsDone = true;
      sweep.notify();
    });

    sweep.allSourcesPromise = Promise.all(pool.map((src) => resolveOneSource(src, detail, {
      type, season: type === 'tv' ? sNum : null, episode: eNum, raw: !!raw, fresh: !!fresh, titles, queries, year: matchYear, seasonYear, showYear,
      runtime: type === 'movie' ? (+detail.runtime || 0) : 0,
    }).catch(() => null).then((hit) => {
      sweep.settled++;
      if (hit) sweep.found.push(hit);
      sweep.notify();
      return hit;
    }))).then(() => {
      sweep.sourcesDone = true;
      sweep.notify();
    });

    // When all providers AND both subtitles finish in background, persist the complete result into resolveCache
    Promise.all([sweep.allSourcesPromise, sweep.subsPromise]).then(() => {
      const fullOut = buildVodOut({
        detail, type, tid, sNum, eNum, queries, titles,
        found: sweep.found, subEnText: sweep.subEnText, subArText: sweep.subArText,
      });
      if (fullOut.sources.length) resolveCache.set(key, fullOut, 15 * 60 * 1000);
      else if (fresh) resolveCache.delete(key);
      else resolveCache.set(key, fullOut, 90 * 1000);
    }).catch(() => { /* keep serverless containers free of unhandled rejections */ }).finally(() => {
      if (activeSweeps.get(key) === sweep) activeSweeps.delete(key);
    });
  })().catch((err) => {
    if (activeSweeps.get(key) === sweep) activeSweeps.delete(key);
    throw err;
  });

  activeSweeps.set(key, sweep);
  return sweep;
}

function waitForSources(sweep, fast) {
  if (sweep.sourcesDone) return Promise.resolve();
  return new Promise((resolve) => {
    let graceTimer = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (graceTimer) clearTimeout(graceTimer);
      sweep.listeners.delete(check);
      resolve();
    };
    const armGrace = (ms) => {
      if (!graceTimer) graceTimer = setTimeout(finish, ms);
    };
    const check = () => {
      if (sweep.sourcesDone) { finish(); return; }
      const good = sweep.found.filter((x) => !x._durationMismatch);
      const n = good.length;
      if (!n) return;
      if (fast) {
        const hasHi = good.some((x) => x.quality === '1080P' || x.quality === '4K');
        if ((hasHi && n >= 2) || n >= 3) { finish(); return; }
        armGrace(FAST_GRACE_MS);
      } else {
        if (n >= 3) armGrace(NORMAL_GRACE_MS);
        else armGrace(NORMAL_SINGLE_GRACE_MS);
      }
    };
    sweep.listeners.add(check);
    check();
  });
}

async function resolveVod({ type: typeRaw, id, season, episode, wd = '', raw = false, disabled = '', fresh = false, fast = false }) {
  const type = typeRaw === 'tv' || typeRaw === 'series' ? 'tv' : typeRaw === 'movie' ? 'movie' : '';
  if (!type) throw new ApiError(400, 'bad_request', 'type must be movie or tv');
  const tid = String(id || '').replace(/[^0-9]/g, '');
  if (!tid) throw new ApiError(400, 'bad_request', 'id must be a TMDB id');
  const sNum = type === 'tv' ? Math.max(1, parseInt(season, 10) || 1) : 0;
  const eNum = type === 'tv' ? Math.max(1, parseInt(episode, 10) || 1) : 0;
  const skip = new Set(String(disabled || '').split(',').map((x) => x.trim()).filter(Boolean));
  const wdClean = cleanText(wd);
  const key = JSON.stringify([type, tid, sNum, eNum, wdClean, !!raw, [...skip].sort()]);

  if (!fresh) {
    const cached = resolveCache.get(key);
    if (cached !== undefined) return cached;
  } else {
    resolveCache.delete(key);
  }

  let sweep = !fresh ? activeSweeps.get(key) : null;
  if (sweep && Date.now() - sweep.t0 > SWEEP_MAX_AGE_MS) {
    activeSweeps.delete(key);
    sweep = null;
  }
  if (!sweep) {
    sweep = createSweep({ key, type, tid, sNum, eNum, wdClean, raw, skip, fresh });
  }
  await sweep.readyPromise;
  await waitForSources(sweep, !!fast);

  if (!sweep.subsDone) {
    const waitMs = fast ? FAST_SUB_WAIT_MS : SUBTITLE_WAIT_MS;
    let timer;
    await Promise.race([
      sweep.subsPromise,
      new Promise((r) => { timer = setTimeout(r, waitMs); }),
    ]);
    clearTimeout(timer);
  }

  return buildVodOut({
    detail: sweep.detail,
    type, tid, sNum, eNum,
    queries: sweep.queries,
    titles: sweep.titles,
    found: sweep.found,
    subEnText: sweep.subEnText,
    subArText: sweep.subArText,
    partial: !sweep.sourcesDone,
    subtitlesPending: !sweep.subsDone,
  });
}

function clearCaches() {
  resolveCache.clear();
  subCache.clear();
  searchCache.clear();
  activeSweeps.clear();
}

module.exports = {
  resolveVod, subtitleUrl, subtitleText, detectQuality, seasonOfName, cnNumber, cnToNumber,
  normTitle, stripBrackets, probeStream, clearCaches, __test: { scoreCandidate, pickGroup, rankGroups, parseGroups, titleQueries },
};
