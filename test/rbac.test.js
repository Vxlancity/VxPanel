'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BUILTIN_ROLES,
  ALL_PERMISSIONS,
  hasPermission,
  canManageUser,
  canAssignRole,
  allowedPermissions,
  roleRank,
} = require('../src/rbac');

const role = (slug) => BUILTIN_ROLES.find((r) => r.slug === slug);

test('the five built-in roles exist with the expected permissions', () => {
  assert.deepEqual(BUILTIN_ROLES.map((r) => r.slug), ['owner', 'admin', 'moderator', 'support', 'member']);
  assert.deepEqual(role('owner').permissions, ALL_PERMISSIONS);
  assert.deepEqual(role('admin').permissions, ALL_PERMISSIONS);
  assert.equal(role('moderator').permissions.includes('users.view'), true);
  assert.equal(role('moderator').permissions.includes('users.edit'), false);
  assert.equal(role('support').permissions.includes('audit.view'), false);
  assert.deepEqual(role('member').permissions, ['dashboard.view', 'servers.view']);
  assert.ok(roleRank(role('owner')) > roleRank(role('admin')));
  assert.ok(roleRank(role('admin')) > roleRank(role('moderator')));
  assert.ok(roleRank(role('support')) > roleRank(role('member')));
});

test('hasPermission requires an active user and the permission', () => {
  const user = { id: 'u1', status: 'active' };
  assert.equal(hasPermission(user, role('member'), 'dashboard.view'), true);
  assert.equal(hasPermission(user, role('member'), 'users.delete'), false);
  assert.equal(hasPermission({ id: 'u1', status: 'suspended' }, role('owner'), 'dashboard.view'), false);
  assert.equal(hasPermission(null, role('owner'), 'dashboard.view'), false);
});

test('canManageUser protects owners and higher ranks', () => {
  const owner = { id: 'o1' };
  const admin = { id: 'a1' };
  const mod = { id: 'm1' };
  const member = { id: 'u1' };
  assert.equal(canManageUser(admin, role('admin'), owner, role('owner')), false);
  assert.equal(canManageUser(owner, role('owner'), admin, role('admin')), true);
  assert.equal(canManageUser(owner, role('owner'), { id: 'o2' }, role('owner')), true);
  assert.equal(canManageUser(admin, role('admin'), mod, role('moderator')), true);
  assert.equal(canManageUser(admin, role('admin'), { id: 'a2' }, role('admin')), false);
  assert.equal(canManageUser(mod, role('moderator'), member, role('member')), true, 'moderator outranks member');
  assert.equal(canManageUser({ id: 'c1' }, { slug: 'custom', rank: 20, permissions: [] }, mod, role('moderator')), false, 'custom roles are below moderator');
  assert.equal(canManageUser(admin, role('admin'), admin, role('admin')), false, 'no self-management');
});

test('canAssignRole only allows roles at or below the actor level', () => {
  assert.equal(canAssignRole(role('owner'), role('owner')), true);
  assert.equal(canAssignRole(role('admin'), role('owner')), false);
  assert.equal(canAssignRole(role('admin'), role('admin')), true);
  assert.equal(canAssignRole(role('admin'), role('member')), true);
  assert.equal(canAssignRole(role('moderator'), role('member')), true);
  assert.equal(canAssignRole(role('member'), role('member')), true);
  assert.equal(canAssignRole(role('member'), role('admin')), false);
});

test('allowedPermissions drops unknown and ungrantable permissions', () => {
  const mod = { permissions: ['users.view', 'dashboard.view'] };
  assert.deepEqual(allowedPermissions(mod, ['users.view', 'users.delete', 'nope']), ['users.view']);
  assert.deepEqual(allowedPermissions(mod, 'dashboard.view'), ['dashboard.view']);
  assert.deepEqual(allowedPermissions(role('owner'), ['roles.view', 'roles.view']), ['roles.view']);
});
