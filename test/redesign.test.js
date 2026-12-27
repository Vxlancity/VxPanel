'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer, OWNER_PASSWORD } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

test('sign-in and registration pages keep the original gate markup', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  srv.store.updateSettings({ allowRegistration: true });
  const c = srv.client();

  for (const pathname of ['/login', '/register']) {
    const res = await c.get(pathname);
    assert.equal(res.status, 200, pathname);
    for (const marker of ['auth-body', 'gate-card', 'gate-bar', 'auth-points', 'auth-num', 'logo-mark.svg']) {
      assert.ok(res.text.includes(marker), `${pathname} keeps ${marker}`);
    }
    for (const newMarker of ['app-body', 'app-html', 'class="topbar"', 'topnav', 'vx-mark.svg', 'data-rail-toggle']) {
      assert.equal(res.text.includes(newMarker), false, `${pathname} must not carry ${newMarker}`);
    }
    assert.match(res.text, /<html lang="en">/, `${pathname} keeps the plain html root`);
  }
});

test('panel pages use the new top bar, logo and navigation without number plates', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  const c = srv.client();
  await c.login('owner@example.com', OWNER_PASSWORD);

  const pages = ['/', '/servers', '/servers/demo-survival', '/servers/demo-survival?tab=console', '/users', '/roles', '/team', '/settings', '/settings?tab=api', '/admin'];
  for (const pathname of pages) {
    const res = await c.get(pathname);
    assert.equal(res.status, 200, pathname);
    for (const marker of ['class="app-html"', 'class="app-body"', 'class="topbar"', 'topnav-item', '/assets/img/vx-mark.svg', 'class="dock"', 'data-rail-close', 'class="rail-scrim"']) {
      assert.ok(res.text.includes(marker), `${pathname} has ${marker}`);
    }
    for (const oldMarker of ['rail-num', 'plate-index']) {
      assert.equal(res.text.includes(oldMarker), false, `${pathname} drops ${oldMarker}`);
    }
    const text = res.text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.doesNotMatch(text, /\b\d{2} \/ [A-Z]/, `${pathname} has no numbered section titles`);
    assert.match(res.text, /Made by Vxlancity/);
  }

  const admin = await c.get('/admin');
  assert.ok(admin.text.includes('class="subnav"'), 'admin area shows the administration subnav');
  assert.ok(admin.text.includes('VxPanel License 1.0'), 'license stays in the admin footer');
});

test('redesign CSS is scoped to panel pages and drops cut corners', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
  const start = css.indexOf('REDESIGN');
  assert.ok(start > 0, 'redesign section exists');
  const section = css.slice(css.lastIndexOf('/* ====', start));
  assert.ok(section.length > 20000, 'redesign section is substantial');

  const stripped = section.replace(/\/\*[\s\S]*?\*\//g, '');
  const unscoped = [];
  let depth = 0;
  let buffer = '';
  for (const ch of stripped) {
    if (ch === '{') {
      if (depth === 0) {
        const selector = buffer.trim();
        const ok = /^(\.app-body|html\.app-html)/.test(selector)
          || /^@(media|keyframes|view-transition|supports)/.test(selector)
          || selector === '@view-transition';
        if (!ok) unscoped.push(selector.replace(/\s+/g, ' '));
      }
      depth += 1;
      buffer = '';
    } else if (ch === '}') {
      depth -= 1;
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  assert.equal(depth, 0, 'braces are balanced');
  assert.deepEqual(unscoped, [], 'every redesign rule starts with .app-body or html.app-html');

  const clipPaths = stripped.match(/clip-path:[^;]+;/g) || [];
  assert.ok(clipPaths.every((value) => value.trim() === 'clip-path: none;'), 'no cut corners in the redesign');

  for (const gate of ['.auth-body', '.gate-card', '.gate-bar', '.auth-points']) {
    assert.equal(stripped.includes(gate), false, `redesign does not touch ${gate}`);
  }

  const mark = fs.readFileSync(path.join(ROOT, 'public/img/vx-mark.svg'), 'utf8');
  assert.match(mark, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox=/);
  assert.doesNotMatch(mark.replace('xmlns="http://www.w3.org/2000/svg"', ''), /https?:\/\//, 'logo has no external references');

  for (const name of ['servers', 'files', 'backups', 'activity', 'users', 'key', 'generic']) {
    const art = fs.readFileSync(path.join(ROOT, `public/img/empty/${name}.svg`), 'utf8');
    assert.match(art, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 160 96"/, `${name}.svg keeps the shared viewBox`);
    assert.doesNotMatch(art.replace('xmlns="http://www.w3.org/2000/svg"', ''), /https?:\/\//, `${name}.svg has no external references`);
    assert.ok(art.includes('rx='), `${name}.svg uses rounded shapes`);
  }
});
