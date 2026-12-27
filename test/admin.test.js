'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, OWNER_PASSWORD, MEMBER_PASSWORD } = require('./helpers');

test('admin area, system status, audit log, settings and security headers', async (t) => {
  const srv = await startTestServer({ NODE_ENV: 'production', COOKIE_SECURE: 'auto' });
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Mia Member', email: 'member@example.com', password: MEMBER_PASSWORD, roleSlug: 'member' });

  const owner = srv.client();
  await owner.login('owner@example.com', OWNER_PASSWORD);
  const member = srv.client();
  await member.login('member@example.com', MEMBER_PASSWORD);

  await t.test('security headers and no framework banner', async () => {
    const res = await owner.get('/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'same-origin');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    // Pages must not load anything from other hosts (no CDNs, no trackers).
    const html = (await owner.get('/')).text;
    assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
    assert.doesNotMatch(html, /<link[^>]+href="https?:[^"]*\.css/i);
    assert.doesNotMatch(html, /fonts\.googleapis|cdn\.|google-analytics|gtag\(/i);
  });

  await t.test('members are kept out of the admin area', async () => {
    for (const pathname of ['/admin', '/admin/users', '/admin/roles', '/admin/system', '/admin/audit']) {
      assert.equal((await member.get(pathname)).status, 403, pathname);
    }
    await member.get('/');
    assert.equal((await member.post('/admin/system/settings', { allowRegistration: '1' })).status, 403);
    assert.equal(srv.store.getSettings().allowRegistration, false);
  });

  await t.test('admin overview shows real counts', async () => {
    const res = await owner.get('/admin');
    assert.equal(res.status, 200);
    assert.match(res.text, /Admin overview/);
    assert.match(res.text, /Vxwings node daemon/);
    assert.match(res.text, /Not built yet/);
    assert.match(res.text, /Signed-in sessions/);
    assert.match(res.text, /Data store/);
  });

  await t.test('system status shows runtime data and security flags', async () => {
    const res = await owner.get('/admin/system');
    assert.equal(res.status, 200);
    assert.match(res.text, new RegExp(process.version.replace(/\./g, '\\.')));
    assert.match(res.text, /scrypt/);
    assert.match(res.text, /Session cookie/);
    assert.match(res.text, /CSRF protection/);
    assert.match(res.text, /Login rate limit/);
    assert.match(res.text, /vxpanel\.service/);
    assert.match(res.text, /Allow open registration/);
  });

  await t.test('open registration can be switched on and off', async () => {
    await owner.get('/admin/system');
    const on = await owner.post('/admin/system/settings', { allowRegistration: '1' });
    assert.equal(on.status, 302);
    assert.equal(on.location, '/admin/system?ok=settings-updated');
    assert.equal(srv.store.getSettings().allowRegistration, true);

    const guest = srv.client();
    const page = await guest.get('/register');
    assert.equal(page.status, 200);
    assert.match(page.text, /Create your account/);
    const mismatch = await guest.post('/register', { name: 'Eve Example', email: 'eve@example.com', password: 'eve-password-123', password2: 'other-password-1' });
    assert.equal(mismatch.status, 422);
    const ok = await guest.post('/register', { name: 'Eve Example', email: 'eve@example.com', password: 'eve-password-123', password2: 'eve-password-123' });
    assert.equal(ok.status, 302);
    assert.equal(ok.location, '/?ok=registered');
    const eve = srv.store.userByEmail('eve@example.com');
    assert.ok(eve);
    assert.equal(srv.store.roleById(eve.roleId).slug, 'member');
    assert.equal((await guest.get('/')).status, 200);
    assert.equal((await member.get('/admin/audit')).status, 403);

    await owner.get('/admin/system');
    const off = await owner.post('/admin/system/settings', {});
    assert.equal(off.status, 302);
    assert.equal(srv.store.getSettings().allowRegistration, false);
    assert.equal((await srv.client().get('/register')).status, 302);
    assert.equal(srv.store.auditEntries({ action: 'settings.update' }).total, 2);
  });

  await t.test('audit log lists actions and supports filters', async () => {
    const res = await owner.get('/admin/audit');
    assert.equal(res.status, 200);
    assert.match(res.text, /Signed in/);
    assert.match(res.text, /Changed panel settings/);
    assert.match(res.text, /Registered a new account/);

    const filtered = await owner.get('/admin/audit?group=settings.');
    assert.match(filtered.text, /Changed panel settings/);
    assert.doesNotMatch(filtered.text, /Registered a new account/);

    const search = await owner.get('/admin/audit?q=eve');
    assert.match(search.text, /Registered a new account/);

    const empty = await owner.get('/admin/audit?q=zzzz-nothing-matches');
    assert.match(empty.text, /No activity found/);
  });

  await t.test('unknown pages return a clean 404', async () => {
    const res = await owner.get('/this-page-does-not-exist');
    assert.equal(res.status, 404);
    assert.match(res.text, /Page not found/);
    const guest = await srv.client().get('/does-not-exist');
    assert.equal(guest.status, 404);
    assert.match(guest.text, /Page not found/);
  });

  await t.test('server pages are a clearly marked preview', async () => {
    const list = await owner.get('/servers');
    assert.equal(list.status, 200);
    assert.match(list.text, /Server management is coming soon/);
    assert.match(list.text, /Interface preview/);
    assert.match(list.text, /Survival SMP/);
    for (const tab of ['overview', 'console', 'files', 'backups', 'settings']) {
      const res = await owner.get(`/servers/demo-survival?tab=${tab}`);
      assert.equal(res.status, 200, tab);
      assert.match(res.text, /Sample server/);
      assert.match(res.text, /Vxwings is not built yet/);
    }
    const consoleTab = await owner.get('/servers/demo-survival?tab=console');
    assert.match(consoleTab.text, /Console preview/);
    assert.match(consoleTab.text, /disabled/);
    const unknown = await owner.get('/servers/not-a-server');
    assert.equal(unknown.status, 302);
    assert.equal(unknown.location, '/servers?err=not-found');
  });
});
