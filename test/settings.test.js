'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, OWNER_PASSWORD } = require('./helpers');

test('settings, password, API keys and activity', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Other User', email: 'other@example.com', password: 'other-password-123', roleSlug: 'member' });

  const c = srv.client();
  await c.login('owner@example.com', OWNER_PASSWORD);

  await t.test('settings tabs render', async () => {
    for (const tab of ['profile', 'password', 'api', 'activity']) {
      const res = await c.get(tab === 'profile' ? '/settings' : `/settings?tab=${tab}`);
      assert.equal(res.status, 200, tab);
      assert.match(res.text, /Settings/);
    }
    const api = await c.get('/settings?tab=api');
    assert.match(api.text, /No API keys yet/);
    assert.match(api.text, /Authorization: Bearer/);
  });

  await t.test('profile update validates and saves', async () => {
    await c.get('/settings');
    const bad = await c.post('/settings/profile', { name: 'A', email: 'owner@example.com' });
    assert.equal(bad.status, 422);
    const taken = await c.post('/settings/profile', { name: 'Ada Owner', email: 'other@example.com' });
    assert.equal(taken.status, 422);
    assert.match(taken.text, /already used/);
    const ok = await c.post('/settings/profile', { name: 'Ada Lovelace', email: 'ada@example.com' });
    assert.equal(ok.status, 302);
    assert.equal(ok.location, '/settings?ok=profile-updated');
    const saved = srv.store.userById(owner.id);
    assert.equal(saved.name, 'Ada Lovelace');
    assert.equal(saved.email, 'ada@example.com');
    assert.equal(srv.store.auditEntries({ action: 'profile.update' }).total, 1);
    const dash = await c.get('/');
    assert.match(dash.text, /Welcome back, Ada/);
  });

  await t.test('password change checks the current password and revokes other sessions', async () => {
    const other = srv.client();
    await other.login('ada@example.com', OWNER_PASSWORD);
    const other2 = srv.client();
    await other2.login('ada@example.com', OWNER_PASSWORD);

    await c.get('/settings?tab=password');
    const wrong = await c.post('/settings/password', { current: 'wrong-password-xx', password: 'new-owner-password-1', password2: 'new-owner-password-1' });
    assert.equal(wrong.status, 422);
    assert.match(wrong.text, /current password is not correct/);
    const mismatch = await c.post('/settings/password', { current: OWNER_PASSWORD, password: 'new-owner-password-1', password2: 'new-owner-password-2' });
    assert.equal(mismatch.status, 422);
    assert.match(mismatch.text, /do not match/);
    const weak = await c.post('/settings/password', { current: OWNER_PASSWORD, password: 'short', password2: 'short' });
    assert.equal(weak.status, 422);

    const ok = await c.post('/settings/password', { current: OWNER_PASSWORD, password: 'new-owner-password-1', password2: 'new-owner-password-1' });
    assert.equal(ok.status, 302);
    assert.equal(ok.location, '/settings?tab=password&ok=password-updated');
    assert.equal((await other.get('/')).status, 302, 'other session is signed out');
    assert.equal((await other2.get('/')).status, 302, 'second other session is signed out');
    assert.equal((await c.get('/')).status, 200, 'current session stays signed in');
    assert.equal(srv.store.auditEntries({ action: 'password.change' }).total, 1);
  });

  await t.test('sign in works with the new password only', async () => {
    assert.equal((await srv.client().login('ada@example.com', OWNER_PASSWORD)).status, 401);
    assert.equal((await srv.client().login('ada@example.com', 'new-owner-password-1')).status, 302);
  });

  let rawKey = '';
  await t.test('creating an API key shows the key exactly once', async () => {
    await c.get('/settings?tab=api');
    const emptyName = await c.post('/settings/api-keys', { name: '' });
    assert.equal(emptyName.status, 422);
    const res = await c.post('/settings/api-keys', { name: 'Monitoring' });
    assert.equal(res.status, 302);
    assert.match(res.location, /^\/settings\?tab=api&key=/);
    const page = await c.get(res.location);
    assert.equal(page.status, 200);
    const match = /<code class="code-block" id="new-api-key">(vxp_[A-Za-z0-9_-]+)<\/code>/.exec(page.text);
    assert.ok(match, 'the new key is shown on the page');
    rawKey = match[1];
    const again = await c.get(res.location);
    assert.doesNotMatch(again.text, /id="new-api-key"/, 'the key is not shown a second time');

    const user = srv.store.userById(owner.id);
    assert.equal(user.apiKeys.length, 1);
    assert.equal(user.apiKeys[0].prefix, rawKey.slice(0, 12));
    assert.notEqual(user.apiKeys[0].hash, rawKey, 'only a hash is stored');
    assert.equal(JSON.stringify(srv.store.db).includes(rawKey), false, 'the raw key is not in the data file');
    const list = await c.get('/settings?tab=api');
    assert.match(list.text, /Monitoring/);
    assert.match(list.text, new RegExp(`${rawKey.slice(0, 12)}`));
  });

  await t.test('the API key works as a bearer token for read-only endpoints', async () => {
    const anon = await fetch(`${srv.base}/api/v1/me`);
    assert.equal(anon.status, 401);
    const bad = await fetch(`${srv.base}/api/v1/me`, { headers: { authorization: 'Bearer vxp_not-a-real-key' } });
    assert.equal(bad.status, 401);
    const me = await fetch(`${srv.base}/api/v1/me`, { headers: { authorization: `Bearer ${rawKey}` } });
    assert.equal(me.status, 200);
    const json = await me.json();
    assert.equal(json.user.email, 'ada@example.com');
    assert.equal(json.user.role.slug, 'owner');
    assert.ok(json.user.permissions.includes('users.delete'));
    assert.equal(json.key.name, 'Monitoring');
    const activity = await fetch(`${srv.base}/api/v1/activity`, { headers: { authorization: `Bearer ${rawKey}` } });
    assert.equal(activity.status, 200);
    const data = await activity.json();
    assert.ok(Array.isArray(data.entries));
    const unknown = await fetch(`${srv.base}/api/v1/servers`, { headers: { authorization: `Bearer ${rawKey}` } });
    assert.equal(unknown.status, 404);
  });

  await t.test('activity tab shows the own audit trail', async () => {
    const res = await c.get('/settings?tab=activity');
    assert.equal(res.status, 200);
    assert.match(res.text, /Changed own password/);
    assert.match(res.text, /Created API key/);
    assert.match(res.text, /Updated own profile/);
  });

  await t.test('revoking an API key stops it from working', async () => {
    const key = srv.store.userById(owner.id).apiKeys[0];
    await c.get('/settings?tab=api');
    const res = await c.post(`/settings/api-keys/${key.id}/revoke`, {});
    assert.equal(res.status, 302);
    assert.equal(res.location, '/settings?tab=api&ok=apikey-revoked');
    const me = await fetch(`${srv.base}/api/v1/me`, { headers: { authorization: `Bearer ${rawKey}` } });
    assert.equal(me.status, 401);
    assert.equal(srv.store.userById(owner.id).apiKeys.length, 0);
    assert.equal(srv.store.auditEntries({ action: 'apikey.revoke' }).total, 1);
  });
});
