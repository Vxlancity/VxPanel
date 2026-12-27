'use strict';

const { randomToken } = require('./security');

/**
 * Tiny in-memory store for one-time values across a redirect, for example a
 * new API key that must be shown exactly once.
 */
class FlashStore {
  constructor({ ttlMs = 5 * 60 * 1000, max = 500 } = {}) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.items = new Map();
  }

  set(value) {
    const now = Date.now();
    if (this.items.size >= this.max) {
      for (const [key, entry] of this.items) {
        if (entry.expiresAt <= now) this.items.delete(key);
      }
      if (this.items.size >= this.max) {
        const oldest = this.items.keys().next().value;
        this.items.delete(oldest);
      }
    }
    const id = randomToken(12);
    this.items.set(id, { value, expiresAt: now + this.ttlMs });
    return id;
  }

  take(id) {
    if (typeof id !== 'string' || !id) return null;
    const entry = this.items.get(id);
    if (!entry) return null;
    this.items.delete(id);
    if (entry.expiresAt <= Date.now()) return null;
    return entry.value;
  }
}

module.exports = { FlashStore };
