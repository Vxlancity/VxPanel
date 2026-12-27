'use strict';

const { requirePerm, forbidden } = require('../guards');
const { rolesPage, roleFormPage, teamPage } = require('../views/roles');
const {
  canManageUser,
  canAssignRole,
  allowedPermissions,
  CUSTOM_ROLE_RANK,
  ALL_PERMISSIONS,
} = require('../rbac');
const { recordAudit } = require('../audit');

function slugify(name) {
  return (
    String(name)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'role'
  );
}

function uniqueSlug(store, base) {
  let slug = base;
  let counter = 2;
  while (store.roleBySlug(slug)) {
    slug = `${base}-${counter}`;
    counter += 1;
  }
  return slug;
}

function asArray(value) {
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string');
  if (typeof value === 'string' && value) return [value];
  return [];
}

function registerRoles(app, deps) {
  const { store } = deps;

  function roleCards() {
    return store
      .roles()
      .slice()
      .sort((a, b) => (b.rank || 0) - (a.rank || 0))
      .map((role) => ({ role, userCount: store.countUsersWithRole(role.id) }));
  }

  app.get('/roles', requirePerm('roles.view'), (req, res) => {
    res.type('html').send(rolesPage(req.ctx, { items: roleCards(), adminMode: false }));
  });

  app.get('/admin/roles', requirePerm('roles.view'), (req, res) => {
    res.type('html').send(rolesPage(req.ctx, { items: roleCards(), adminMode: true }));
  });

  app.get('/roles/new', requirePerm('roles.manage'), (req, res) => {
    const ctx = req.ctx;
    const can = new Set(ctx.role.permissions);
    const defaults = ['dashboard.view', 'servers.view'].filter((p) => can.has(p));
    res.type('html').send(roleFormPage(ctx, { mode: 'create', values: { name: '', description: '', permissions: defaults } }));
  });

  app.post('/roles', requirePerm('roles.manage'), (req, res) => {
    const ctx = req.ctx;
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    const requested = asArray(req.body.permissions);
    const permissions = allowedPermissions(ctx.role, requested);
    const values = { name, description, permissions };
    const errors = {};

    if (name.length < 2 || name.length > 40) errors.name = 'Enter a role name with 2 to 40 characters.';
    else if (store.roles().some((r) => r.name.toLowerCase() === name.toLowerCase())) errors.name = 'A role with this name already exists.';
    if (description.length > 200) errors.description = 'The description has at most 200 characters.';
    if (requested.some((p) => !ALL_PERMISSIONS.includes(p))) errors.permissions = 'The form contained an unknown permission. Reload the page and try again.';

    if (Object.keys(errors).length > 0) {
      return res.status(422).type('html').send(roleFormPage(ctx, { mode: 'create', values, errors }));
    }

    const now = new Date().toISOString();
    const role = {
      id: require('node:crypto').randomUUID(),
      slug: uniqueSlug(store, slugify(name)),
      name,
      rank: CUSTOM_ROLE_RANK,
      builtin: false,
      description,
      permissions,
      createdAt: now,
      updatedAt: now,
    };
    store.roles().push(role);
    store.save();
    recordAudit(store, req, {
      action: 'role.create',
      targetType: 'role',
      targetId: role.id,
      targetLabel: role.name,
      detail: `${permissions.length} permissions`,
    });
    return res.redirect('/roles?ok=role-created');
  });

  function renderRole(req, res, status, role, extra = {}) {
    const ctx = req.ctx;
    const userCount = store.countUsersWithRole(role.id);
    res.status(status).type('html').send(
      roleFormPage(ctx, {
        mode: 'edit',
        role,
        userCount,
        values: extra.values || { name: role.name, description: role.description, permissions: role.permissions },
        errors: extra.errors || {},
        adminMode: Boolean(extra.adminMode),
      })
    );
  }

  app.get('/roles/:id', requirePerm('roles.view'), (req, res) => {
    const role = store.roleById(req.params.id);
    if (!role) return res.redirect('/roles?err=not-found');
    return renderRole(req, res, 200, role, { adminMode: req.query.from === 'admin' });
  });

  app.post('/roles/:id', requirePerm('roles.manage'), (req, res) => {
    const ctx = req.ctx;
    const role = store.roleById(req.params.id);
    if (!role) return res.redirect('/roles?err=not-found');
    if (role.slug === 'owner') return res.redirect(`/roles/${role.id}?err=builtin-role`);

    // No escalation: an actor cannot edit a role that holds permissions the actor lacks.
    const actorPerms = new Set(ctx.role.permissions);
    if (!ctx.isOwner() && role.permissions.some((p) => !actorPerms.has(p))) {
      return res.redirect('/roles?err=role-not-allowed');
    }

    const requested = asArray(req.body.permissions);
    const permissions = allowedPermissions(ctx.role, requested);
    const name = role.builtin ? role.name : String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    const values = { name, description, permissions };
    const errors = {};

    if (!role.builtin) {
      if (name.length < 2 || name.length > 40) errors.name = 'Enter a role name with 2 to 40 characters.';
      else if (store.roles().some((r) => r.id !== role.id && r.name.toLowerCase() === name.toLowerCase())) errors.name = 'A role with this name already exists.';
    }
    if (description.length > 200) errors.description = 'The description has at most 200 characters.';
    if (requested.some((p) => !ALL_PERMISSIONS.includes(p))) errors.permissions = 'The form contained an unknown permission. Reload the page and try again.';

    if (Object.keys(errors).length > 0) {
      return renderRole(req, res, 422, role, { values, errors });
    }

    const before = role.permissions.length;
    role.name = name;
    role.description = description;
    role.permissions = permissions;
    role.updatedAt = new Date().toISOString();
    store.save();
    recordAudit(store, req, {
      action: 'role.update',
      targetType: 'role',
      targetId: role.id,
      targetLabel: role.name,
      detail: `Permissions: ${before} → ${permissions.length}`,
    });
    return res.redirect(`/roles/${role.id}?ok=role-updated`);
  });

  app.post('/roles/:id/delete', requirePerm('roles.manage'), (req, res) => {
    const ctx = req.ctx;
    const role = store.roleById(req.params.id);
    if (!role) return res.redirect('/roles?err=not-found');
    if (role.builtin) return res.redirect(`/roles/${role.id}?err=builtin-role`);
    if (store.countUsersWithRole(role.id) > 0) return res.redirect(`/roles/${role.id}?err=role-in-use`);
    store.db.roles = store.db.roles.filter((r) => r.id !== role.id);
    store.save();
    recordAudit(store, req, {
      action: 'role.delete',
      targetType: 'role',
      targetId: role.id,
      targetLabel: role.name,
    });
    return res.redirect('/roles?ok=role-deleted');
  });

  // ---------- Team ----------

  app.get('/team', requirePerm('team.view'), (req, res) => {
    const ctx = req.ctx;
    const items = store
      .users()
      .slice()
      .map((user) => ({ user, role: store.roleById(user.roleId) }))
      .sort((a, b) => {
        const rankDiff = (b.role ? b.role.rank || 0 : 0) - (a.role ? a.role.rank || 0 : 0);
        if (rankDiff !== 0) return rankDiff;
        return a.user.name.localeCompare(b.user.name);
      });
    const roles = store
      .roles()
      .slice()
      .sort((a, b) => (b.rank || 0) - (a.rank || 0));
    res.type('html').send(teamPage(ctx, { items, roles }));
  });

  app.post('/team/:id/role', requirePerm('users.assign_role'), (req, res) => {
    const ctx = req.ctx;
    const target = store.userById(req.params.id);
    if (!target) return res.redirect('/team?err=not-found');
    if (target.id === ctx.user.id) return res.redirect('/team?err=self-action');
    const targetRole = store.roleById(target.roleId);
    if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);

    const newRole = store.roleById(String(req.body.roleId || ''));
    if (!newRole) return res.redirect('/team?err=invalid-input');
    if (!canAssignRole(ctx.role, newRole)) return res.redirect('/team?err=role-not-allowed');

    if (newRole.id !== target.roleId) {
      if (targetRole && targetRole.slug === 'owner') {
        const owners = store.users().filter((u) => u.roleId === targetRole.id).length;
        if (owners <= 1) return res.redirect(`/users/${target.id}?err=last-owner`);
      }
      target.roleId = newRole.id;
      target.updatedAt = new Date().toISOString();
      store.save();
      recordAudit(store, req, {
        action: 'user.role',
        targetType: 'user',
        targetId: target.id,
        targetLabel: `${target.name} (${target.email})`,
        detail: `Role: ${targetRole ? targetRole.name : 'none'} → ${newRole.name}`,
      });
    }
    return res.redirect('/team?ok=role-assigned');
  });
}

module.exports = { registerRoles };
