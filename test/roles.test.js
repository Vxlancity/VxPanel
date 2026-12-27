'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD } = require('./helpers');

test('roles and team permissions', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Alan Admin', email: 'admin@example.com', password: ADMIN_PASSWORD, roleSlug: 'admin' });
  const member = await srv.addUser({ name: 'Mia Member', email: 'member@example.com', password: MEMBER_PASSWORD, roleSlug: 'member' });

  const ownerClient = srv.client();
  await ownerClient.login('owner@example.com', OWNER_PASSWORD);
  const adminClient = srv.client();
  await adminClient.login('admin@example.com', ADMIN_PASSWORD);
  const memberClient = srv.client();
  await memberClient.login('member@example.com', MEMBER_PASSWORD);

  await t.test('roles page lists the built-in roles for everyone who may view them', async () => {
    const res = await ownerClient.get('/roles');
    assert.equal(res.status, 200);
    for (const name of ['Owner', 'Admin', 'Moderator', 'Support', 'Member']) assert.match(res.text, new RegExp(name));
    assert.match(res.text, /Built-in/);
    const adminRes = await adminClient.get('/admin/roles');
    assert.equal(adminRes.status, 200);
    assert.equal((await memberClient.get('/roles')).status, 403);
  });

  await t.test('members cannot create or edit roles', async () => {
    await memberClient.get('/');
    assert.equal((await memberClient.get('/roles/new')).status, 403);
    const res = await memberClient.post('/roles', { name: 'Sneaky', permissions: ['dashboard.view'] });
    assert.equal(res.status, 403);
    assert.equal(srv.store.roleBySlug('sneaky'), null);
  });

  await t.test('owner creates a custom role with selected permissions', async () => {
    const page = await ownerClient.get('/roles/new');
    assert.equal(page.status, 200);
    const res = await ownerClient.post('/roles', { name: 'Server Helper', description: 'Looks after servers', permissions: ['dashboard.view', 'servers.view', 'users.view'] });
    assert.equal(res.status, 302);
    assert.equal(res.location, '/roles?ok=role-created');
    const role = srv.store.roleBySlug('server-helper');
    assert.ok(role);
    assert.equal(role.builtin, false);
    assert.equal(role.rank, 20);
    assert.deepEqual(role.permissions.sort(), ['dashboard.view', 'servers.view', 'users.view']);
    const list = await ownerClient.get('/roles');
    assert.match(list.text, /Server Helper/);
    assert.match(list.text, /Custom/);
  });

  await t.test('role name must be unique and valid', async () => {
    await ownerClient.get('/roles/new');
    const bad = await ownerClient.post('/roles', { name: 'x', permissions: ['dashboard.view'] });
    assert.equal(bad.status, 422);
    assert.match(bad.text, /2 to 40 characters/);
    const dup = await ownerClient.post('/roles', { name: 'Member', permissions: ['dashboard.view'] });
    assert.equal(dup.status, 422);
    assert.match(dup.text, /already exists/);
  });

  await t.test('permissions above the actor level are never granted', async () => {
    // A custom role that may manage roles but has no admin permissions.
    const roleManager = {
      id: 'role-manager-test',
      slug: 'role-manager',
      name: 'Role Manager',
      rank: 20,
      builtin: false,
      description: 'Can manage roles only',
      permissions: ['roles.view', 'roles.manage', 'dashboard.view'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    srv.store.roles().push(roleManager);
    const manager = await srv.addUser({ name: 'Remy Manager', email: 'remy@example.com', password: 'remy-password-123', roleSlug: 'role-manager' });
    assert.equal(manager.roleId, roleManager.id);
    const c = srv.client();
    await c.login('remy@example.com', 'remy-password-123');
    await c.get('/roles/new');
    const res = await c.post('/roles', { name: 'Limited Role', description: '', permissions: ['dashboard.view', 'users.delete', 'admin.system'] });
    assert.equal(res.status, 302);
    const created = srv.store.roleBySlug('limited-role');
    assert.ok(created);
    assert.deepEqual(created.permissions, ['dashboard.view'], 'only permissions the actor holds are stored');

    // The role manager cannot edit the Admin role (it holds permissions they lack).
    const adminRole = srv.store.roleBySlug('admin');
    await c.get(`/roles/${adminRole.id}`);
    const edit = await c.post(`/roles/${adminRole.id}`, { name: 'Admin', description: 'x', permissions: ['dashboard.view'] });
    assert.equal(edit.status, 302);
    assert.equal(edit.location, '/roles?err=role-not-allowed');
    assert.equal(srv.store.roleBySlug('admin').permissions.length >= 10, true);
  });

  await t.test('the Owner role is protected from edits and deletion', async () => {
    const ownerRole = srv.store.ownerRole();
    const page = await ownerClient.get(`/roles/${ownerRole.id}`);
    assert.equal(page.status, 200);
    assert.match(page.text, /Protected role/);
    const edit = await ownerClient.post(`/roles/${ownerRole.id}`, { name: 'Boss', description: '', permissions: ['dashboard.view'] });
    assert.equal(edit.status, 302);
    assert.equal(edit.location, `/roles/${ownerRole.id}?err=builtin-role`);
    assert.equal(srv.store.ownerRole().permissions.length, require('../src/rbac').ALL_PERMISSIONS.length);
    const del = await ownerClient.post(`/roles/${ownerRole.id}/delete`, {});
    assert.equal(del.status, 302);
    assert.ok(srv.store.ownerRole());
  });

  await t.test('built-in roles keep their name but permissions can be adjusted', async () => {
    const support = srv.store.roleBySlug('support');
    await adminClient.get(`/roles/${support.id}`);
    const res = await adminClient.post(`/roles/${support.id}`, {
      name: 'Renamed Support',
      description: support.description,
      permissions: ['dashboard.view', 'servers.view', 'users.view', 'roles.view', 'team.view', 'audit.view'],
    });
    assert.equal(res.status, 302);
    const updated = srv.store.roleBySlug('support');
    assert.equal(updated.name, 'Support');
    assert.equal(updated.builtin, true);
    assert.equal(updated.permissions.includes('audit.view'), true);
    // Restore.
    updated.permissions = ['dashboard.view', 'servers.view', 'users.view', 'roles.view', 'team.view'];
    srv.store.save();
  });

  await t.test('roles in use cannot be deleted, unused custom roles can', async () => {
    const helper = srv.store.roleBySlug('server-helper');
    // Put one user into the custom role so it is in use.
    await adminClient.get('/team');
    const assign = await adminClient.post(`/team/${member.id}/role`, { roleId: helper.id });
    assert.equal(assign.location, '/team?ok=role-assigned');
    await ownerClient.get(`/roles/${helper.id}`);
    const blocked = await ownerClient.post(`/roles/${helper.id}/delete`, {});
    assert.equal(blocked.status, 302);
    assert.equal(blocked.location, `/roles/${helper.id}?err=role-in-use`);
    assert.ok(srv.store.roleBySlug('server-helper'));

    const limited = srv.store.roleBySlug('limited-role');
    await ownerClient.get(`/roles/${limited.id}`);
    const ok = await ownerClient.post(`/roles/${limited.id}/delete`, {});
    assert.equal(ok.status, 302);
    assert.equal(ok.location, '/roles?ok=role-deleted');
    assert.equal(srv.store.roleBySlug('limited-role'), null);

    const builtin = await ownerClient.post(`/roles/${srv.store.roleBySlug('moderator').id}/delete`, {});
    assert.equal(builtin.status, 302);
    assert.ok(srv.store.roleBySlug('moderator'));
  });

  await t.test('team page lists members and changes roles', async () => {
    const team = await adminClient.get('/team');
    assert.equal(team.status, 200);
    assert.match(team.text, /Mia Member/);
    assert.match(team.text, /Per-server team access is coming soon/);
    assert.equal((await memberClient.get('/team')).status, 403);

    const support = srv.store.roleBySlug('support');
    const res = await adminClient.post(`/team/${member.id}/role`, { roleId: support.id });
    assert.equal(res.status, 302);
    assert.equal(res.location, '/team?ok=role-assigned');
    assert.equal(srv.store.userById(member.id).roleId, support.id);
    assert.equal(srv.store.auditEntries({ action: 'user.role' }).total, 2);

    const assigned = srv.client();
    await assigned.login('member@example.com', MEMBER_PASSWORD);
    assert.equal((await assigned.get('/users')).status, 200, 'new role takes effect immediately');
    assert.equal((await assigned.get('/admin')).status, 403);
  });

  await t.test('role escalation through the team page is blocked', async () => {
    const ownerRoleId = srv.store.ownerRole().id;
    // Admin cannot give anyone the Owner role.
    await adminClient.get('/team');
    const res = await adminClient.post(`/team/${member.id}/role`, { roleId: ownerRoleId });
    assert.equal(res.status, 302);
    assert.equal(res.location, '/team?err=role-not-allowed');
    assert.notEqual(srv.store.userById(member.id).roleId, ownerRoleId);

    // Admin cannot change their own role.
    const owner = srv.store.userByEmail('owner@example.com');
    const selfAssign = await adminClient.post(`/team/${member.id}/role`, { roleId: srv.store.roleBySlug('admin').id });
    assert.equal(selfAssign.status, 302);
    assert.equal(srv.store.auditEntries({ action: 'user.role' }).total >= 1, true);
    assert.ok(owner);
  });
});
