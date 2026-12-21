'use strict';

const cfg = require('./config');
const { TTLCache, once } = require('./cache');

const cache = new TTLCache({ ttlMs: 10 * 60 * 1000, max: 800 });

class ApiError extends Error {
  constructor(status, type, message) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

function hasCreds() { return !!(cfg.tmdbToken || cfg.tmdbKey); }

async function tmdb(pathname, params = {}) {
  if (!hasCreds()) {
    throw new ApiError(503, 'config', 'TMDB credentials are missing. Add TMDB_API_KEY (v3) or TMDB_TOKEN (v4) to the server environment variables (Vercel: Project → Settings → Environment Variables), then redeploy/restart.');
  }
  const qs = new URLSearchParams();
  qs.set('language', cfg.tmdbLang);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  if (!cfg.tmdbToken) qs.set('api_key', cfg.tmdbKey);
  const url = `${cfg.tmdbBase}${pathname}?${qs.toString()}`;
  const headers = { accept: 'application/json' };
  if (cfg.tmdbToken) headers.authorization = `Bearer ${cfg.tmdbToken}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.upstreamTimeoutMs);
  let res, text;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers });
    text = await res.text();
  } catch (e) {
    throw new ApiError(504, 'upstream', `TMDB request failed (${e.name === 'AbortError' ? 'timeout' : e.message})`);
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* handled below */ }
  if (!res.ok) {
    const msg = (data && (data.status_message || data.error)) || `TMDB HTTP ${res.status}`;
    if (res.status === 404) throw new ApiError(404, 'not_found', 'Title not found on TMDB');
    if (res.status === 401) throw new ApiError(502, 'config', `TMDB rejected the credentials: ${msg}`);
    if (res.status === 429) throw new ApiError(429, 'rate_limit', `TMDB rate limit reached: ${msg}`);
    throw new ApiError(502, 'upstream', msg);
  }
  if (data === null) throw new ApiError(502, 'upstream', 'TMDB returned an invalid response');
  return data;
}

async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  return once(key, async () => {
    const val = await fn();
    cache.set(key, val, ttlMs);
    return val;
  });
}

/* ───────────────────────── normalization ───────────────────────── */

const ASIAN_LANGS = new Set([
  'zh', 'cn', 'ko', 'ja', 'th', 'vi', 'id', 'ms', 'tl', 'fil',
  'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'pa', 'mr', 'gu', 'si',
  'my', 'km', 'lo', 'mn', 'ur', 'ne',
]);
const ASIAN_COUNTRIES = new Set([
  'CN', 'HK', 'TW', 'MO', 'KR', 'KP', 'JP', 'TH', 'VN', 'ID',
  'MY', 'PH', 'SG', 'IN', 'PK', 'BD', 'LK', 'NP', 'MM', 'KH',
  'LA', 'BN', 'MN',
]);

function isAsianItem(r) {
  if (!r) return false;
  const lang = String(r.original_language || '').toLowerCase();
  if (lang && ASIAN_LANGS.has(lang)) return true;
  const oc = Array.isArray(r.origin_country) ? r.origin_country.map((c) => String(c).toUpperCase()) : [];
  if (oc.length && oc.every((c) => ASIAN_COUNTRIES.has(c))) return true;
  return false;
}

function listItem(r, fallbackType) {
  const type = (r.media_type === 'movie' || r.media_type === 'tv') ? r.media_type : fallbackType;
  const title = r.title || r.name || '';
  const date = r.release_date || r.first_air_date || '';
  return {
    id: r.id,
    media_type: type,
    adult: !!r.adult,
    softcore: false,
    title,
    name: title,
    en_title: title,
    original_title: r.original_title || r.original_name || '',
    overview: r.overview || '',
    poster_path: r.poster_path || null,
    backdrop_path: r.backdrop_path || null,
    release_date: date,
    first_air_date: date,
    vote_average: +r.vote_average || 0,
    vote_count: +r.vote_count || 0,
    popularity: +r.popularity || 0,
    genre_ids: Array.isArray(r.genre_ids) ? r.genre_ids : [],
    original_language: r.original_language || '',
    origin_country: Array.isArray(r.origin_country) ? r.origin_country : [],
    is_chinese_origin: (r.original_language || '') === 'zh' || (r.original_language || '') === 'cn',
  };
}

function zhTranslations(translations) {
  const list = translations && Array.isArray(translations.translations) ? translations.translations : [];
  const order = ['zh', 'cn'];
  const out = [];
  for (const code of order) {
    for (const tr of list) {
      if (!tr || !tr.data) continue;
      const iso = String(tr.iso_639_1 || '').toLowerCase();
      if (iso !== code) continue;
      const country = String(tr.iso_3166_1 || '').toUpperCase();
      const rank = country === 'CN' ? 0 : country === 'SG' ? 1 : country === 'TW' ? 2 : country === 'HK' ? 3 : 4;
      const title = String(tr.data.title || tr.data.name || '').trim();
      const overview = String(tr.data.overview || '').trim();
      if (title) out.push({ rank, country, title, overview });
    }
  }
  out.sort((a, b) => a.rank - b.rank);
  const titles = [];
  let overview = '';
  for (const x of out) {
    if (!titles.includes(x.title)) titles.push(x.title);
    if (!overview && x.overview) overview = x.overview;
  }
  return { titles, overview };
}

function names(list, max = 12) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const n = typeof x === 'string' ? x : (x && x.name);
    if (n && !out.includes(n)) out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

function detailNormalize(raw, type) {
  const zh = zhTranslations(raw.translations);
  const credits = raw.credits || {};
  const date = raw.release_date || raw.first_air_date || '';
  const seasons = (Array.isArray(raw.seasons) ? raw.seasons : [])
    .filter((s) => s && Number(s.season_number) >= 1)
    .map((s) => ({
      season_number: +s.season_number,
      name: s.name || `Season ${s.season_number}`,
      episode_count: +s.episode_count || 0,
      air_date: s.air_date || '',
      poster_path: s.poster_path || null,
      overview: s.overview || '',
    }))
    .sort((a, b) => a.season_number - b.season_number);
  const directors = [];
  for (const c of Array.isArray(credits.crew) ? credits.crew : []) {
    if (c && c.job === 'Director' && c.name && !directors.includes(c.name)) directors.push(c.name);
  }
  const altRaw = raw.alternative_titles || {};
  const altList = Array.isArray(altRaw.titles) ? altRaw.titles
    : Array.isArray(altRaw.results) ? altRaw.results
    : Array.isArray(altRaw) ? altRaw : [];
  // العناوين البديلة الصينية/الآسيوية أولاً (كثير من الأفلام الأجنبية لا يملك عنواناً صينياً إلا فيها)
  const altTitles = [];
  const hasCjk = /[\u3400-\u9fff]/;
  const altRanked = [];
  altList.forEach((a, idx) => {
    const t = String((a && a.title) || '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    const cc = String((a && a.iso_3166_1) || '').toUpperCase();
    const pri = hasCjk.test(t) || /^(CN|TW|HK|SG|MO)$/.test(cc) ? 0 : 1;
    altRanked.push({ t, pri, idx });
  });
  altRanked.sort((a, b) => (a.pri - b.pri) || (a.idx - b.idx));
  for (const x of altRanked) {
    if (!altTitles.includes(x.t)) altTitles.push(x.t);
    if (altTitles.length >= 20) break;
  }
  const title = raw.title || raw.name || '';
  return {
    id: raw.id,
    media_type: type,
    title,
    name: title,
    en_title: title,
    original_title: raw.original_title || raw.original_name || title,
    zh_title: zh.titles[0] || '',
    zh_titles: zh.titles,
    alt_titles: altTitles,
    zh_overview: zh.overview,
    overview: raw.overview || '',
    tagline: raw.tagline || '',
    poster_path: raw.poster_path || null,
    backdrop_path: raw.backdrop_path || null,
    release_date: date,
    first_air_date: type === 'tv' ? date : '',
    year: date ? date.slice(0, 4) : '',
    runtime: +raw.runtime || 0,
    episode_run_time: Array.isArray(raw.episode_run_time) ? raw.episode_run_time.filter(Boolean) : [],
    number_of_seasons: +raw.number_of_seasons || seasons.length,
    number_of_episodes: +raw.number_of_episodes || 0,
    seasons,
    genres: (Array.isArray(raw.genres) ? raw.genres : []).map((g) => ({ id: +g.id, name: g.name })),
    vote_average: +raw.vote_average || 0,
    vote_count: +raw.vote_count || 0,
    popularity: +raw.popularity || 0,
    original_language: raw.original_language || '',
    origin_country: Array.isArray(raw.origin_country) ? raw.origin_country : [],
    production_countries: Array.isArray(raw.production_countries) ? raw.production_countries.map((c) => c.name).filter(Boolean) : [],
    production_companies: names(raw.production_companies, 4),
    status: raw.status || '',
    imdb_id: (raw.external_ids && raw.external_ids.imdb_id) || raw.imdb_id || '',
    cast: names(credits.cast, 10),
    director: directors.slice(0, 4),
    creators: names(raw.created_by, 6),
    is_chinese_origin: raw.original_language === 'zh' || raw.original_language === 'cn',
  };
}

function seasonNormalize(raw) {
  const episodes = (Array.isArray(raw.episodes) ? raw.episodes : []).map((e) => ({
    episode_number: +e.episode_number || 0,
    season_number: +e.season_number || +raw.season_number || 0,
    name: e.name || `Episode ${e.episode_number}`,
    overview: e.overview || '',
    still_path: e.still_path || null,
    air_date: e.air_date || '',
    runtime: +e.runtime || 0,
    vote_average: +e.vote_average || 0,
  })).sort((a, b) => a.episode_number - b.episode_number);
  return {
    id: raw.id,
    season_number: +raw.season_number || 0,
    name: raw.name || `Season ${raw.season_number}`,
    overview: raw.overview || '',
    poster_path: raw.poster_path || null,
    air_date: raw.air_date || '',
    episodes,
  };
}

/* ───────────────────────── genre map (same slugs as the UI) ───────────────────────── */

const GENRE_IDS = {
  movie: { action: '28', adventure: '12', scifi: '878', comedy: '35', drama: '18', animation: '16', thriller: '53', crime: '80', mystery: '9648', horror: '27', romance: '10749' },
  tv: { action: '10759', adventure: '10759', scifi: '10765', comedy: '35', drama: '18', animation: '16', thriller: '80,9648', crime: '80', mystery: '9648', horror: '9648', romance: '18' },
};

const SORTS = {
  trending: { sort: 'popularity.desc' },
  rating: { sort: 'vote_average.desc' },
  recent: { sort: 'recent' },
};

/* ───────────────────────── public API ───────────────────────── */

function typeOf(t) { return t === 'tv' || t === 'series' ? 'tv' : 'movie'; }
function clampPage(p) { const n = parseInt(p, 10); return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 1; }

async function trending(typeRaw, { genre = 'all', page = 1 } = {}) {
  const type = typeOf(typeRaw);
  const p = clampPage(page);
  if (genre && genre !== 'all') return discover(type, { genre, page: p });
  return cached(`trending:v2:${type}:${p}`, 10 * 60 * 1000, async () => {
    const j = await tmdb(`/trending/${type}/week`, { page: p });
    const results = (Array.isArray(j.results) ? j.results : [])
      .filter((r) => (!r.media_type || r.media_type === type) && !isAsianItem(r))
      .map((r) => listItem(r, type));
    return { page: j.page || p, total_pages: Math.min(j.total_pages || 1, 500), total_results: j.total_results || results.length, results };
  });
}

async function discover(typeRaw, { genre = 'all', year = '', sort = 'trending', page = 1 } = {}) {
  const type = typeOf(typeRaw);
  const p = clampPage(page);
  const g = String(genre || 'all').toLowerCase();
  const sortKey = SORTS[sort] ? sort : 'trending';
  const y = /^\d{4}$/.test(String(year || '')) ? String(year) : '';
  return cached(`discover:v2:${type}:${g}:${sortKey}:${y}:${p}`, 10 * 60 * 1000, async () => {
    const params = { page: p, include_adult: 'false' };
    if (g !== 'all' && GENRE_IDS[type][g]) {
      params.with_genres = GENRE_IDS[type][g];
    }
    if (y) params[type === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = y;
    const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date';
    if (sortKey === 'recent') {
      params.sort_by = `${dateField}.desc`;
      params[`${dateField}.lte`] = new Date().toISOString().slice(0, 10);
      params['vote_count.gte'] = 20;
    } else if (sortKey === 'rating') {
      params.sort_by = SORTS.rating.sort;
      // عتبة تصويت أعلى حتى لا تتصدّر العناوين المجهولة قليلة الأصوات قوائم «الأعلى تقييماً»
      params['vote_count.gte'] = type === 'movie' ? 3000 : 1500;
    } else {
      params.sort_by = SORTS.trending.sort;
      // تنقية قوائم المسلسلات الرائجة من المسلسلات اليومية/الحوارية قليلة التصويت
      if (type === 'tv') params['vote_count.gte'] = 25;
    }
    const j = await tmdb(`/discover/${type}`, params);
    const results = (Array.isArray(j.results) ? j.results : [])
      .filter((r) => !isAsianItem(r))
      .map((r) => listItem(r, type));
    return { page: j.page || p, total_pages: Math.min(j.total_pages || 1, 500), total_results: j.total_results || results.length, results };
  });
}

const SEARCH_NOISE_GENRES = new Set([99, 10767, 10763]); // Documentary, Talk (podcasts/reunions), News
const SEARCH_NOISE_TITLE = /\b(behind the scenes|making of|podcast|minisodes?|after\s*show|aftershow|reunion|parody|featurette|employee training|a look back|greatest moments|live concert|story so far|world premiere|deleted scenes|bloopers|gag reel|imax experience|bridging the rift|around the room)\b/i;

function isSearchNoise(item) {
  const vc = +item.vote_count || 0;
  if (vc >= 500) return false;
  const title = `${item.title || ''} ${item.original_title || ''}`;
  if (SEARCH_NOISE_TITLE.test(title)) return true;
  const genres = Array.isArray(item.genre_ids) ? item.genre_ids : [];
  if (genres.some((g) => SEARCH_NOISE_GENRES.has(+g))) return true;
  if (genres.length === 0 && vc < 50) return true;
  return false;
}

function filterSearchResults(list) {
  const clean = list.filter((item) => !isAsianItem(item) && !isSearchNoise(item));
  // Tier 1: only well-known titles (or hugely hyped upcoming releases with high popularity)
  let top = clean.filter((x) => {
    const vc = +x.vote_count || 0;
    const pop = +x.popularity || 0;
    return vc >= 250 || (vc >= 30 && pop >= 25) || pop >= 80;
  });
  // If a mega-hit exists (e.g. Inception 41K, El Camino 6K), drop obscure low-popularity side entries (< 500 votes & pop < 5)
  const maxVc = top.reduce((m, x) => Math.max(m, +x.vote_count || 0), 0);
  if (maxVc >= 5000) {
    const strict = top.filter((x) => (+x.vote_count || 0) >= 500 || (+x.popularity || 0) >= 5);
    if (strict.length) top = strict;
  }
  if (top.length) return top;
  // Tier 2 fallback (e.g. Arabic/indie movies with fewer TMDB votes): keep non-noise real titles with artwork
  return clean.filter((x) => (+x.vote_count || 0) >= 15 && (+x.popularity || 0) >= 1.2 && (x.poster_path || x.backdrop_path));
}

async function search(q, { type = '', page = 1 } = {}) {
  const query = String(q || '').replace(/\s+/g, ' ').trim();
  const p = clampPage(page);
  const t = (type === 'movie' || type === 'tv' || type === 'series') ? typeOf(type) : '';
  if (!query) return { page: p, total_pages: 0, total_results: 0, results: [] };
  return cached(`search:v3:${t || 'multi'}:${p}:${query.toLowerCase()}`, 10 * 60 * 1000, async () => {
    let j, raw;
    if (t) {
      j = await tmdb(`/search/${t}`, { query, page: p, include_adult: 'false' });
      raw = (Array.isArray(j.results) ? j.results : []).map((r) => listItem(r, t));
    } else {
      j = await tmdb('/search/multi', { query, page: p, include_adult: 'false' });
      raw = (Array.isArray(j.results) ? j.results : [])
        .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
        .map((r) => listItem(r));
    }
    const results = filterSearchResults(raw);
    const totalPagesRaw = Math.min(j.total_pages || 1, 500);
    const capped = results.length === 0 || (results.length < 8 && totalPagesRaw > p);
    const totalPages = capped ? p : totalPagesRaw;
    const totalResults = (capped || results.length < raw.length) ? results.length : (j.total_results || results.length);
    return { page: j.page || p, total_pages: totalPages, total_results: totalResults, results };
  });
}

async function detail(typeRaw, id) {
  const type = typeOf(typeRaw);
  const tid = String(id || '').replace(/[^0-9]/g, '');
  if (!tid) throw new ApiError(400, 'bad_request', 'Invalid TMDB id');
  return cached(`detail:${type}:${tid}`, 15 * 60 * 1000, async () => {
    const j = await tmdb(`/${type}/${tid}`, { append_to_response: 'credits,external_ids,translations,alternative_titles' });
    return detailNormalize(j, type);
  });
}

async function season(id, n) {
  const tid = String(id || '').replace(/[^0-9]/g, '');
  const sn = parseInt(n, 10);
  if (!tid || !Number.isFinite(sn) || sn < 0 || sn > 100) throw new ApiError(400, 'bad_request', 'Invalid season');
  return cached(`season:${tid}:${sn}`, 15 * 60 * 1000, async () => {
    const j = await tmdb(`/tv/${tid}/season/${sn}`);
    return seasonNormalize(j);
  });
}

function clearCache() { cache.clear(); }

module.exports = { ApiError, hasCreds, trending, discover, search, detail, season, clearCache, __test: { isSearchNoise, filterSearchResults, isAsianItem } };
