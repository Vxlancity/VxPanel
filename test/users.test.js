'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD } = require('./helpers');

test('user management', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  const admin = await srv.addUser({ name: 'Alan Admin', email: 'admin@example.com', password: ADMIN_PASSWORD, roleSlug: 'admin' });
  const member = await srv.addUser({ name: 'Mia Member', email: 'member@example.com', password: MEMBER_PASSWORD, roleSlug: 'member' });

  const ownerClient = srv.client();
  await ownerClient.login('owner@example.com', OWNER_PASSWORD);
  const adminClient = srv.client();
  await adminClient.login('admin@example.com', ADMIN_PASSWORD);
  const memberClient = srv.client();
  await memberClient.login('member@example.com', MEMBER_PASSWORD);
  const modRoleId = srv.store.roleBySlug('moderator').id;
  const ownerRoleId = srv.store.roleBySlug('owner').id;

  await t.test('members cannot open the user area or post to it', async () => {
    assert.equal((await memberClient.get('/users')).status, 403);
    assert.equal((await memberClient.get('/users/new')).status, 403);
    await memberClient.get('/');
    const res = await memberClient.post('/users', { name: 'Hacker', email: 'hacker@example.com', password: 'hacker-password-123', roleId: modRoleId });
    assert.equal(res.status, 403);
    assert.equal(srv.store.userByEmail('hacker@example.com'), null);
  });

  await t.test('owner creates a user; new account can sign in', async () => {
    const form = await ownerClient.get('/users/new');
    assert.equal(form.status, 200);
    assert.match(form.text, /New account/);
    const res = await ownerClient.post('/users', { name: 'Nora New', email: 'nora@example.com', password: 'nora-password-123', roleId: modRoleId });
    assert.equal(res.status, 302);
    assert.match(res.location, /^\/users\/.+\?ok=user-created$/);
    const created = srv.store.userByEmail('nora@example.com');
    assert.ok(created);
    assert.equal(created.roleId, modRoleId);
    assert.match(created.passwordHash, /^scrypt\$/);
    assert.equal(srv.store.auditEntries({ action: 'user.create' }).total, 1);

    const nora = srv.client();
    const login = await nora.login('nora@example.com', 'nora-password-123');
    assert.equal(login.status, 302);
    assert.equal((await nora.get('/users')).status, 200, 'moderator can view users');
    assert.equal((await nora.get('/users/new')).status, 403, 'moderator cannot create users');
  });

  await t.test('create form validates input and rejects duplicate e-mails', async () => {
    await ownerClient.get('/users/new');
    const bad = await ownerClient.post('/users', { name: 'X', email: 'not-an-email', password: 'short', roleId: modRoleId });
    assert.equal(bad.status, 422);
    assert.match(bad.text, /Enter a name with 2 to 80 characters/);
    assert.match(bad.text, /at least 10 characters/);
    const dup = await ownerClient.post('/users', { name: 'Dup User', email: 'member@example.com', password: 'duplicate-password-1', roleId: modRoleId });
    assert.equal(dup.status, 422);
    assert.match(dup.text, /already used/);
    assert.equal(srv.store.users().filter((u) => u.email === 'member@example.com').length, 1);
  });

  await t.test('create and edit posts without CSRF token fail', async () => {
    await ownerClient.get('/users/new');
    const create = await ownerClient.post('/users', { name: 'No Csrf', email: 'nocsrf@example.com', password: 'nocsrf-password-123', roleId: modRoleId }, { csrf: null });
    assert.equal(create.status, 403);
    assert.equal(srv.store.userByEmail('nocsrf@example.com'), null);
    await ownerClient.get(`/users/${member.id}`);
    const edit = await ownerClient.post(`/users/${member.id}`, { name: 'Changed By Csrf', email: 'member@example.com', roleId: member.roleId }, { csrf: 'forged-token' });
    assert.equal(edit.status, 403);
    assert.equal(srv.store.userById(member.id).name, 'Mia Member');
  });

  await t.test('user list shows accounts and supports search', async () => {
    const list = await ownerClient.get('/users');
    assert.equal(list.status, 200);
    assert.match(list.text, /Ada Owner/);
    assert.match(list.text, /Nora New/);
    const search = await ownerClient.get('/users?q=nora');
    assert.match(search.text, /Nora New/);
    assert.doesNotMatch(search.text, /Mia Member/);
    const none = await ownerClient.get('/users?q=zzzz-no-match');
    assert.match(none.text, /No users match your search/);
  });

  await t.test('admin can edit a member and promote to moderator', async () => {
    const editPage = await adminClient.get(`/users/${member.id}`);
    assert.equal(editPage.status, 200);
    assert.match(editPage.text, /Edit this account/);
    const res = await adminClient.post(`/users/${member.id}`, { name: 'Mia Moderator', email: 'member@example.com', roleId: modRoleId });
    assert.equal(res.status, 302);
    assert.equal(res.location, `/users/${member.id}?ok=user-updated`);
    const updated = srv.store.userById(member.id);
    assert.equal(updated.name, 'Mia Moderator');
    assert.equal(updated.roleId, modRoleId);
    assert.equal(srv.store.auditEntries({ action: 'user.update' }).total, 1);
    // Put the member back for later tests.
    srv.store.userById(member.id).roleId = srv.store.roleBySlug('member').id;
    srv.store.save();
  });

  await t.test('admin cannot promote anyone to owner or manage owner accounts', async () => {
    await adminClient.get(`/users/${member.id}`);
    const toOwner = await adminClient.post(`/users/${member.id}`, { name: 'Mia Member', email: 'member@example.com', roleId: ownerRoleId });
    assert.equal(toOwner.status, 422);
    assert.match(toOwner.text, /cannot assign this role/);
    assert.equal(srv.store.userById(member.id).roleId, srv.store.roleBySlug('member').id);

    await adminClient.get('/');
    const suspend = await adminClient.post(`/users/${owner.id}/suspend`, {});
    assert.equal(suspend.status, 403);
    const del = await adminClient.post(`/users/${owner.id}/delete`, {});
    assert.equal(del.status, 403);
    const edit = await adminClient.post(`/users/${owner.id}`, { name: 'Hacked', email: 'owner@example.com', roleId: ownerRoleId });
    assert.equal(edit.status, 403);
    assert.equal(srv.store.userById(owner.id).status, 'active');
    assert.equal(srv.store.userById(owner.id).name, 'Ada Owner');
  });

  await t.test('admin cannot change their own role through the admin form', async () => {
    await adminClient.get(`/users/${admin.id}`);
    // Self edit redirects to settings instead of showing the admin form.
    const selfPage = await adminClient.get(`/users/${admin.id}`);
    assert.equal(selfPage.status, 302);
    assert.equal(selfPage.location, '/settings');
  });

  await t.test('password reset signs the target user out everywhere', async () => {
    const nora = srv.client();
    await nora.login('nora@example.com', 'nora-password-123');
    assert.equal((await nora.get('/')).status, 200);
    const target = srv.store.userByEmail('nora@example.com');
    await ownerClient.get(`/users/${target.id}`);
    const weak = await ownerClient.post(`/users/${target.id}/password`, { password: 'short' });
    assert.equal(weak.status, 422);
    const ok = await ownerClient.post(`/users/${target.id}/password`, { password: 'nora-new-password-456' });
    assert.equal(ok.status, 302);
    assert.equal((await nora.get('/')).status, 302, 'old session is revoked');
    assert.equal((await srv.client().login('nora@example.com', 'nora-password-123')).status, 401);
    assert.equal((await srv.client().login('nora@example.com', 'nora-new-password-456')).status, 302);
    assert.equal(srv.store.auditEntries({ action: 'user.password_reset' }).total, 1);
  });

  await t.test('suspend, activate and delete a user', async () => {
    const target = srv.store.userByEmail('nora@example.com');
    const nora = srv.client();
    await nora.login('nora@example.com', 'nora-new-password-456');
    await ownerClient.get(`/users/${target.id}`);
    const susp = await ownerClient.post(`/users/${target.id}/suspend`, {});
    assert.equal(susp.status, 302);
    assert.equal(srv.store.userById(target.id).status, 'suspended');
    assert.equal((await nora.get('/')).status, 302);
    await ownerClient.get(`/users/${target.id}`);
    const act = await ownerClient.post(`/users/${target.id}/activate`, {});
    assert.equal(act.status, 302);
    assert.equal(srv.store.userById(target.id).status, 'active');
    await ownerClient.get(`/users/${target.id}`);
    const del = await ownerClient.post(`/users/${target.id}/delete`, {});
    assert.equal(del.status, 302);
    assert.equal(del.location, '/users?ok=user-deleted');
    assert.equal(srv.store.userById(target.id), null);
    assert.equal(srv.store.users().some((u) => u.id === target.id), false);
    assert.equal(srv.store.auditEntries({ action: 'user.delete' }).total, 1);
  });

  await t.test('the last owner account cannot be demoted or deleted', async () => {
    // The owner creates a second owner, then that second owner tries to remove
    // the first owner: allowed (two owners). Afterwards the last owner is
    // protected by the route (self actions and owner rank rules).
    await ownerClient.get('/users/new');
    const create = await ownerClient.post('/users', { name: 'Second Owner', email: 'owner2@example.com', password: 'owner2-password-123', roleId: ownerRoleId });
    assert.equal(create.status, 302);
    const owner2 = srv.store.userByEmail('owner2@example.com');
    const c2 = srv.client();
    await c2.login('owner2@example.com', 'owner2-password-123');
    await c2.get(`/users/${owner.id}`);
    const demote = await c2.post(`/users/${owner.id}`, { name: 'Ada Owner', email: 'owner@example.com', roleId: srv.store.roleBySlug('admin').id });
    assert.equal(demote.status, 302, 'demoting an owner is allowed while another owner exists');
    assert.equal(srv.store.userById(owner.id).roleId, srv.store.roleBySlug('admin').id);

    // Now owner2 is the only owner. It cannot demote itself through /team, and
    // the old owner (now admin) cannot touch it.
    await c2.get('/team');
    const self = await c2.post(`/team/${owner2.id}/role`, { roleId: srv.store.roleBySlug('member').id });
    assert.equal(self.status, 302);
    assert.equal(self.location, '/team?err=self-action');
    assert.equal(srv.store.userById(owner2.id).roleId, ownerRoleId);

    const oldOwner = srv.client();
    await oldOwner.login('owner@example.com', OWNER_PASSWORD);
    await oldOwner.get('/');
    assert.equal((await oldOwner.post(`/users/${owner2.id}/delete`, {})).status, 403);
    assert.equal(srv.store.userById(owner2.id) !== null, true);
    assert.equal(srv.store.activeOwnerCount() >= 1, true);
  });
});
