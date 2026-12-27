'use strict';

/**
 * Small in-memory rate limiter with fixed windows. Good for a single panel
 * process. Each key has its own counter and reset time.
 */
class RateLimiter {
  constructor({ windowMs, max, name = 'limiter' }) {
    this.windowMs = windowMs;
    this.max = max;
    this.name = name;
    this.hits = new Map();
  }

  _entry(key, now = Date.now()) {
    let entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.hits.set(key, entry);
    }
    return entry;
  }

  /** Current state without counting a new attempt. */
  status(key) {
    const now = Date.now();
    const entry = this._entry(key, now);
    return {
      count: entry.count,
      blocked: entry.count >= this.max,
      remaining: Math.max(0, this.max - entry.count),
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }

  /** Count one attempt for the key. */
  hit(key) {
    const now = Date.now();
    if (this.hits.size > 5000) this._prune(now);
    const entry = this._entry(key, now);
    entry.count += 1;
    return this.status(key);
  }

  reset(key) {
    this.hits.delete(key);
  }

  resetAll() {
    this.hits.clear();
  }

  _prune(now) {
    for (const [key, entry] of this.hits) {
      if (entry.resetAt <= now) this.hits.delete(key);
    }
  }
}

module.exports = { RateLimiter };
