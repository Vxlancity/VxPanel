'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/**
 * Load a .env file into process.env without overriding values that are
 * already set. Keeps the panel free of extra dependencies.
 */
function loadEnvFile(file = path.join(ROOT, '.env')) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return false;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
  return true;
}

function toInt(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  let sessionSecret = env.SESSION_SECRET || '';
  let secretGenerated = false;

  if (sessionSecret.length < 32) {
    if (production) {
      throw new Error(
        'SESSION_SECRET must be set to a random string of at least 32 characters in production. Run setup.sh or copy .env.example to .env.'
      );
    }
    // Development and tests: generate a temporary secret so the panel starts.
    sessionSecret = require('node:crypto').randomBytes(48).toString('hex');
    secretGenerated = true;
  }

  const cookieSecureRaw = String(env.COOKIE_SECURE || 'auto').toLowerCase();
  const cookieSecure = cookieSecureRaw === 'true' ? true : cookieSecureRaw === 'false' ? false : 'auto';

  return {
    root: ROOT,
    env: nodeEnv,
    production,
    host: env.HOST || '0.0.0.0',
    port: toInt(env.PORT, 3001, 1, 65535),
    sessionSecret,
    secretGenerated,
    sessionTtlMs: toInt(env.SESSION_TTL_HOURS, 168, 1, 24 * 365) * 60 * 60 * 1000,
    cookieSecure,
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    dataDir: path.resolve(ROOT, env.DATA_DIR || './data'),
    version: require('../package.json').version,
  };
}

module.exports = { ROOT, loadEnvFile, loadConfig };
