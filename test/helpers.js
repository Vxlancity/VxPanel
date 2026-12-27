'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { Store } = require('../src/store');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/security');

const OWNER_PASSWORD = 'owner-password-123';
const ADMIN_PASSWORD = 'admin-password-123';
const MEMBER_PASSWORD = 'member-password-123';

class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
    this.lastCsrf = null;
    this.lastRes = null;
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  storeCookies(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const [pair, ...attrs] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      const lowered = attrs.map((a) => a.trim().toLowerCase());
      if (lowered.includes('max-age=0')) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(pathname, { method = 'GET', form = null, headers = {} } = {}) {
    const opts = { method, redirect: 'manual', headers: { ...headers } };
    const cookie = this.cookieHeader();
    if (cookie) opts.headers.cookie = cookie;
    if (form) {
      const body = new URLSearchParams();
      for (const [key, value] of form) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
          for (const item of value) body.append(key, String(item));
        } else {
          body.append(key, String(value));
        }
      }
      opts.headers['content-type'] = 'application/x-www-form-urlencoded';
      opts.body = body.toString();
    }
    const res = await fetch(this.base + pathname, opts);
    this.storeCookies(res);
    const text = await res.text();
    const match = /name="_csrf" value="([^"]+)"/.exec(text);
    if (match) this.lastCsrf = match[1];
    this.lastRes = { status: res.status, headers: res.headers, text, location: res.headers.get('location') };
    return this.lastRes;
  }

  get(pathname, headers) {
    return this.request(pathname, { headers });
  }

  /**
   * POST a form. The CSRF token comes from the last page this client loaded
   * (like a browser), unless `_csrf` is passed explicitly (also `null`).
   */
  async post(pathname, form = {}, { csrf = undefined } = {}) {
    const entries = Array.isArray(form) ? form.slice() : Object.entries(form);
    const hasCsrf = entries.some(([k]) => k === '_csrf');
    if (csrf !== undefined) {
      const filtered = entries.filter(([k]) => k !== '_csrf');
      if (csrf !== null) filtered.push(['_csrf', csrf]);
      return this.request(pathname, { method: 'POST', form: filtered });
    }
    if (!hasCsrf) {
      if (!this.lastCsrf) await this.get('/login');
      entries.push(['_csrf', this.lastCsrf]);
    }
    return this.request(pathname, { method: 'POST', form: entries });
  }

  async login(email, password) {
    const page = await this.get('/login');
    if (page.status !== 200) throw new Error(`GET /login returned ${page.status}`);
    return this.post('/login', { email, password });
  }
}

async function startTestServer(envOverrides = {}, options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vxpanel-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef0123456789abcdef',
    DATA_DIR: dataDir,
    PORT: '0',
    ...envOverrides,
  });
  const store = new Store(dataDir).load();
  const built = createApp({ config, store, updater: options.updater });
  const server = http.createServer(built.app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  function client() {
    return new Client(base);
  }

  async function addUser({ name, email, password, roleSlug = 'member', status = 'active' }) {
    const role = store.roleBySlug(roleSlug);
    if (!role) throw new Error(`Unknown role ${roleSlug}`);
    const passwordHash = await hashPassword(password);
    return store.createUser({ name, email, passwordHash, roleId: role.id, status });
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  return { base, store, config, client, addUser, close, limiters: built.limiters, flash: built.flash, dataDir };
}

module.exports = { startTestServer, Client, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD };
