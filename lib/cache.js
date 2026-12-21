'use strict';

class TTLCache {
  constructor({ ttlMs = 10 * 60 * 1000, max = 400 } = {}) {
    this.ttl = ttlMs;
    this.max = max;
    this.map = new Map();
  }

  get(key) {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp <= Date.now()) { this.map.delete(key); return undefined; }
    // Refresh insertion order for LRU behavior
    this.map.delete(key);
    this.map.set(key, e);
    return e.v;
  }

  set(key, val, ttlMs) {
    const now = Date.now();
    if (this.map.has(key)) this.map.delete(key);
    if (this.map.size >= this.max) {
      for (const [k, e] of this.map) {
        if (e.exp <= now) this.map.delete(k);
      }
    }
    this.map.set(key, { v: val, exp: now + (ttlMs || this.ttl) });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return val;
  }

  delete(key) { this.map.delete(key); }

  clear() { this.map.clear(); }
}

const inflight = new Map();

// Single-flight: identical concurrent calls share one promise; rejections are never cached.
function once(key, fn) {
  const hit = inflight.get(key);
  if (hit) return hit;
  const p = Promise.resolve().then(fn).finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

module.exports = { TTLCache, once };
