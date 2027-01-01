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

  const pages = ['/', '/servers', '/servers/demo-survival', '/servers/demo-survival?tab=console', '/users', '/roles', '/team', '/settings', '/settings?tab=api'];
  for (const pathname of pages) {
    const res = await c.get(pathname);
    assert.equal(res.status, 200, pathname);
    for (const marker of ['class="app-html"', 'class="app-body"', 'class="topbar"', 'topnav-item', '/assets/img/vx-mark.svg', 'class="dock"', 'data-rail-close', 'class="rail-scrim"']) {
      assert.ok(res.text.includes(marker), `${pathname} has ${marker}`);
    }
    for (const oldMarker of ['rail-num', 'plate-index']) {
      assert.equal(res.text.includes(oldMarker), false, `${pathname} drops ${oldMarker}`);
    }
    assert.equal(res.text.includes('class="subnav"'), false, `${pathname} has no admin subnav under the top bar`);
    const text = res.text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.doesNotMatch(text, /\b\d{2} \/ [A-Z]/, `${pathname} has no numbered section titles`);
    assert.match(res.text, /Made by Vxlancity/);
  }

  const admin = await c.get('/admin');
  assert.ok(admin.text.includes('VxPanel License 1.0'), 'license stays in the admin footer');
  assert.ok(admin.text.includes('VxPanel v0.0.3'), 'admin shows the current panel version');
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

test('admin pages show the admin stops in the top bar and a Back to panel button', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Mia Member', email: 'member@example.com', password: 'member-password-123', roleSlug: 'member' });
  const owner = srv.client();
  await owner.login('owner@example.com', OWNER_PASSWORD);
  const member = srv.client();
  await member.login('member@example.com', 'member-password-123');

  const adminPages = ['/admin', '/admin/users', '/admin/roles', '/admin/system', '/admin/update', '/admin/audit'];
  for (const pathname of adminPages) {
    const res = await owner.get(pathname);
    assert.equal(res.status, 200, pathname);
    for (const marker of ['class="app-html"', 'class="app-body admin-view"', 'class="topbar"', 'topnav-item', 'topnav-back', 'Back to panel', 'class="dock"', '/assets/img/vx-mark.svg', 'Made by Vxlancity', 'VxPanel License 1.0', 'VxPanel v0.0.3', 'id="vx-palette-data"']) {
      assert.ok(res.text.includes(marker), `${pathname} has ${marker}`);
    }
    assert.match(res.text, /<a class="topnav-item topnav-back" href="\/"[^>]*>/, `${pathname} has the Back to panel button`);
    const rail = /<nav class="rail-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(res.text);
    assert.ok(rail && rail[1].includes('href="/admin/audit"'), `${pathname} lists every admin stop in the small-screen drawer`);
    for (const oldMarker of ['class="admin-side"', 'class="admin-main"', 'data-admin-toggle', 'admin-html admin-body', 'class="subnav"']) {
      assert.equal(res.text.includes(oldMarker), false, `${pathname} has no admin sidebar or subnav (${oldMarker})`);
    }
    const top = /<nav class="topnav[^"]*"[^>]*>([\s\S]*?)<\/nav>/.exec(res.text);
    assert.ok(top, `${pathname} has the top navigation`);
    const labels = [...top[1].matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(labels, ['Admin overview', 'User management', 'Role management', 'System status', 'Panel update', 'Activity log'], `${pathname} top bar lists only admin pages`);
    assert.equal(labels.includes('Dashboard'), false, `${pathname} hides the main stops in the top bar`);
    assert.match(res.text, /<a class="topnav-item is-active" href="\/admin[^"]*" aria-current="page">/, `${pathname} marks its entry in the top bar`);
  }
  const overview = await owner.get('/admin');
  assert.ok(overview.text.includes('href="/admin/update"'), 'overview quick-links to the updater');
  const userDetail = await owner.get('/admin/users?q=ada');
  assert.ok(userDetail.text.includes('Back to panel'), 'admin user management stays in the admin area');

  // Owner: the normal panel drawer has one Admin entry that opens the admin area.
  const home = await owner.get('/');
  assert.ok(home.text.includes('href="/admin"'), 'panel has the Admin entry');
  assert.match(home.text, /class="rail-item rail-item--admin" href="\/admin">[\s\S]*?<span class="rail-label">Admin<\/span>/);
  assert.match(home.text, /class="topnav-item" href="\/admin">[\s\S]*?<span>Admin<\/span>/);
  assert.equal(home.text.includes('href="/admin/users"'), false, 'admin pages are not listed in the normal panel drawer');
  assert.equal(home.text.includes('rail-num'), false);

  // Members see no Admin entry and get 403 on every admin URL.
  const memberHome = await member.get('/');
  assert.equal(memberHome.status, 200);
  assert.equal(memberHome.text.includes('rail-item--admin'), false);
  assert.equal(/class="topnav-item" href="\/admin"/.test(memberHome.text), false);
  for (const pathname of [...adminPages, '/admin/update/status']) {
    assert.equal((await member.get(pathname)).status, 403, pathname);
  }
  const denied = await member.get('/admin/update');
  assert.equal(denied.status, 403);
  assert.match(denied.text, /Made by Vxlancity/, '403 page keeps the credit');
});
