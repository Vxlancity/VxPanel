'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, OWNER_PASSWORD } = require('./helpers');

test('authentication flow', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });

  await t.test('anonymous visitors are sent to the sign-in page', async () => {
    const c = srv.client();
    for (const pathname of ['/', '/servers', '/users', '/roles', '/settings', '/admin', '/admin/system', '/admin/audit', '/team']) {
      const res = await c.get(pathname);
      assert.equal(res.status, 302, pathname);
      assert.equal(res.location, '/login', pathname);
    }
    const login = await c.get('/login');
    assert.equal(login.status, 200);
    assert.match(login.text, /Welcome back/);
    assert.match(login.text.replace(/<[^>]*>/g, ''), /Made by Vxlancity and xTobiiLive/);
    assert.match(login.text, /href="https:\/\/github\.com\/Vxlancity"[^>]*>Made by Vxlancity/);
    assert.match(login.text, /name="_csrf" value="/);
  });

  await t.test('login form without a CSRF token is rejected', async () => {
    const c = srv.client();
    await c.get('/login');
    const res = await c.post('/login', { email: 'owner@example.com', password: OWNER_PASSWORD }, { csrf: null });
    assert.equal(res.status, 403);
    assert.equal(c.cookies.has('vxpanel_session'), false);
  });

  await t.test('wrong password and unknown e-mail get the same generic error', async () => {
    const c = srv.client();
    const wrong = await c.login('owner@example.com', 'not-the-password');
    assert.equal(wrong.status, 401);
    assert.match(wrong.text, /E-mail address or password is not correct/);
    assert.equal(c.cookies.has('vxpanel_session'), false);
    const unknown = await c.login('nobody@example.com', 'not-the-password');
    assert.equal(unknown.status, 401);
    assert.match(unknown.text, /E-mail address or password is not correct/);
  });

  await t.test('valid login sets a safe session cookie and opens the dashboard', async () => {
    const c = srv.client();
    const res = await c.login('Owner@Example.com', OWNER_PASSWORD);
    assert.equal(res.status, 302);
    assert.equal(res.location, '/');
    const setCookie = res.headers.getSetCookie().find((v) => v.startsWith('vxpanel_session='));
    assert.ok(setCookie, 'session cookie is set');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Path=\//);
    assert.doesNotMatch(setCookie, /Secure/, 'no Secure flag on plain HTTP');

    const stored = srv.store.sessionById(require('../src/security').sha256(c.cookies.get('vxpanel_session')));
    assert.ok(stored, 'only the hash of the cookie token is stored');
    assert.ok(setCookie.length < 200, 'the raw token is not stored in the session file');

    const dash = await c.get('/');
    assert.equal(dash.status, 200);
    assert.match(dash.text, /Welcome back, Ada/);
    assert.match(dash.text, /Server management is coming soon/);
    assert.match(dash.text, /Not connected/);
    assert.match(dash.text, /Recent activity/);
    assert.equal(srv.store.userById(owner.id).lastLoginAt !== null, true);
    assert.equal(srv.store.auditEntries({ action: 'auth.login' }).total >= 1, true);
  });

  await t.test('secure cookie flag is set behind HTTPS with trust proxy', async () => {
    const srv2 = await startTestServer({ TRUST_PROXY: '1', COOKIE_SECURE: 'auto' });
    try {
      await srv2.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
      const c = srv2.client();
      const page = await c.get('/login');
      assert.equal(page.status, 200);
      // The anonymous CSRF cookie was set on plain HTTP (no Secure flag there).
      const anonCookie = page.headers.getSetCookie().find((v) => v.startsWith('vx_csrf='));
      assert.ok(anonCookie);
      const csrf = /name="_csrf" value="([^"]+)"/.exec(page.text)[1];
      const res = await fetch(`${srv2.base}/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-proto': 'https',
          cookie: c.cookieHeader(),
        },
        body: new URLSearchParams({ email: 'owner@example.com', password: OWNER_PASSWORD, _csrf: csrf }).toString(),
      });
      assert.equal(res.status, 302);
      const sessionCookie = res.headers.getSetCookie().find((v) => v.startsWith('vxpanel_session='));
      assert.match(sessionCookie, /Secure/);
    } finally {
      await srv2.close();
    }
  });

  await t.test('logout clears the session and the cookie', async () => {
    const c = srv.client();
    await c.login('owner@example.com', OWNER_PASSWORD);
    const dash = await c.get('/');
    assert.equal(dash.status, 200);
    const out = await c.post('/logout', {});
    assert.equal(out.status, 302);
    assert.equal(out.location, '/login?ok=logged-out');
    assert.equal(c.cookies.has('vxpanel_session'), false);
    assert.equal((await c.get('/')).status, 302);
    assert.equal(srv.store.auditEntries({ action: 'auth.logout' }).total >= 1, true);
  });

  await t.test('suspended accounts cannot sign in and lose their session', async () => {
    const user = await srv.addUser({ name: 'Sam Suspended', email: 'sam@example.com', password: 'sam-password-123', roleSlug: 'member' });
    const c = srv.client();
    const ok = await c.login('sam@example.com', 'sam-password-123');
    assert.equal(ok.status, 302);
    user.status = 'suspended';
    srv.store.save();
    assert.equal((await c.get('/')).status, 302, 'existing session stops working');
    const again = await srv.client().login('sam@example.com', 'sam-password-123');
    assert.equal(again.status, 403);
    assert.match(again.text, /suspended/);
  });

  await t.test('login is rate limited per account after 10 attempts', async () => {
    const c = srv.client();
    await srv.addUser({ name: 'Rate Tester', email: 'rate@example.com', password: 'rate-password-123', roleSlug: 'member' });
    for (let i = 0; i < 10; i += 1) {
      const res = await c.login('rate@example.com', 'wrong-password-xx');
      assert.equal(res.status, 401, `attempt ${i + 1}`);
    }
    const blocked = await c.login('rate@example.com', 'rate-password-123');
    assert.equal(blocked.status, 429);
    assert.match(blocked.text, /Too many sign-in attempts/);
    srv.limiters.loginAccount.resetAll();
    srv.limiters.loginIp.resetAll();
    const after = await srv.client().login('rate@example.com', 'rate-password-123');
    assert.equal(after.status, 302);
  });

  await t.test('registration is closed by default', async () => {
    const c = srv.client();
    const page = await c.get('/register');
    assert.equal(page.status, 302);
    assert.equal(page.location, '/login?err=registration-disabled');
    const post = await c.post('/register', { name: 'Eve', email: 'eve@example.com', password: 'eve-password-123', password2: 'eve-password-123' });
    assert.equal(post.status, 302);
    assert.equal(srv.store.userByEmail('eve@example.com'), null);
  });
});
