'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function loadDotEnv() {
  let raw;
  try { raw = fs.readFileSync(path.join(ROOT, '.env'), 'utf8'); } catch { return; }
  for (const line of raw.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let val = m[2];
    if (val.length >= 2 && ((val[0] === '"' && val.endsWith('"')) || (val[0] === "'" && val.endsWith("'")))) val = val.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}
loadDotEnv();

// Stable HMAC secret for signed proxy URLs. Generated once and kept on disk when not provided.
function proxySecret() {
  if (process.env.PROXY_SECRET && process.env.PROXY_SECRET.trim()) return process.env.PROXY_SECRET.trim();
  const file = path.join(ROOT, '.proxy-secret');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s) return s;
  } catch { /* first boot */ }
  const s = crypto.randomBytes(32).toString('hex');
  let saved = false;
  try { fs.writeFileSync(file, s, { mode: 0o600 }); saved = true; } catch { /* read-only fs (Vercel/serverless) */ }
  if (saved) return s;
  // نظام ملفات للقراءة فقط (Vercel): سر ثابت مشتق من مفتاح TMDB حتى تتطابق التواقيع بين كل النسخ الباردة.
  // الأفضل ضبط PROXY_SECRET في متغيرات البيئة، لكن هذا يضمن عمل البروكسي دون إعداد إضافي.
  const material = [process.env.TMDB_TOKEN, process.env.TMDB_API_KEY].map((v) => (v || '').trim()).filter(Boolean).join('|');
  if (material) return crypto.createHmac('sha256', '35mm-proxy-secret-v1').update(material).digest('hex');
  return s;
}

function loadSources() {
  const builtin = require('../providers');
  const raw = (process.env.VOD_SOURCES || '').trim();
  if (!raw) return builtin;
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list) && list.length) {
      const ok = list.filter((s) => s && s.id && s.name && /^https?:\/\//.test(s.api || ''));
      if (ok.length) return ok.map((s, i) => ({ priority: i + 1, ...s }));
    }
  } catch (e) {
    console.warn('[config] VOD_SOURCES is not valid JSON, using providers.js:', e.message);
  }
  return builtin;
}

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

const config = {
  root: ROOT,
  host: process.env.HOST || '0.0.0.0',
  port: num(process.env.PORT, 8787),
  tmdbBase: (process.env.TMDB_BASE || 'https://api.themoviedb.org/3').replace(/\/+$/, ''),
  tmdbToken: (process.env.TMDB_TOKEN || '').trim(),
  tmdbKey: (process.env.TMDB_API_KEY || '').trim(),
  tmdbLang: process.env.TMDB_LANG || 'en-US',
  // عنوان الخادم العام (اختياري) عند تشغيله خلف بروكسي/Nginx أو عند استخدامه من واجهة على نطاق آخر
  publicBaseUrl: (() => {
    const v = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    return /^https?:\/\/[^/\s]+/i.test(v) ? v : '';
  })(),
  proxySecret: proxySecret(),
  proxyTtlSec: num(process.env.PROXY_TTL_SEC, 6 * 3600),
  upstreamTimeoutMs: num(process.env.UPSTREAM_TIMEOUT_MS, 10000),
  sources: loadSources(),
};

module.exports = config;
