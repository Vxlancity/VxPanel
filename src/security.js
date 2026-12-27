'use strict';

const crypto = require('node:crypto');

// scrypt parameters. N=16384, r=8, p=1 is the Node.js default cost and is
// recommended for interactive logins. Hashes store their own parameters so
// they can be raised later without breaking old hashes.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function scryptAsync(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

/**
 * Hash a password with scrypt and a random 16-byte salt.
 * Format: scrypt$N$r$p$saltHex$hashHex
 */
async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password.normalize('NFKC'), salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('hex'), derived.toString('hex')].join('$');
}

/**
 * Check a password against a stored hash. Returns false for malformed hashes.
 */
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number.parseInt(parts[1], 10);
  const r = Number.parseInt(parts[2], 10);
  const p = Number.parseInt(parts[3], 10);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
  if (N < 1024 || N > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[4], 'hex');
    expected = Buffer.from(parts[5], 'hex');
  } catch {
    return false;
  }
  if (salt.length < 8 || expected.length !== KEY_LEN) return false;
  try {
    const derived = await scryptAsync(password.normalize('NFKC'), salt, KEY_LEN, {
      N,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// A real scrypt hash of a random value. Used to keep login timing similar
// when the e-mail address does not exist.
let dummyHashPromise = null;
function dummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(crypto.randomBytes(24).toString('hex'));
  }
  return dummyHashPromise;
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');
}

/**
 * Password policy for new passwords. Returns an error message or null.
 */
function validatePassword(password) {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < 10) return 'Password must have at least 10 characters.';
  if (password.length > 200) return 'Password must have at most 200 characters.';
  const common = new Set([
    'password12', 'password123', '1234567890', 'qwerty12345', 'administrator', 'letmein123',
    'vxpanel123', 'changeme123', 'welcome1234', 'iloveyou123',
  ]);
  if (common.has(password.toLowerCase())) return 'This password is too common. Pick a different one.';
  if (/^(.)\1+$/.test(password)) return 'Password must not be a single repeated character.';
  return null;
}

/** E-mail check: simple, conservative pattern. Max 254 characters. */
function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const value = email.trim();
  if (value.length < 5 || value.length > 254) return false;
  if (/\s/.test(value)) return false;
  return /^[^\s@]+@[^\s@.]+\.[^\s@]{2,}$/.test(value);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

module.exports = {
  hashPassword,
  verifyPassword,
  dummyHash,
  randomToken,
  sha256,
  safeEqual,
  hmac,
  validatePassword,
  isValidEmail,
  normalizeEmail,
};
