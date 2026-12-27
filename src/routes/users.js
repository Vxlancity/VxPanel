'use strict';

const { ah, requirePerm, forbidden } = require('../guards');
const { usersPage, userCreatePage, userEditPage } = require('../views/users');
const {
  hashPassword,
  normalizeEmail,
  isValidEmail,
  validatePassword,
} = require('../security');
const { canManageUser, canAssignRole, roleRank } = require('../rbac');
const { recordAudit } = require('../audit');

const PAGE_SIZE = 25;

function registerUsers(app, deps) {
  const { store } = deps;

  function listHandler(adminMode) {
    return (req, res) => {
      const ctx = req.ctx;
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      let users = store
        .users()
        .slice()
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      if (q) {
        const needle = q.toLowerCase();
        users = users.filter(
          (u) => u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle)
        );
      }
      const total = users.length;
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const current = Math.min(page, pages);
      const items = users
        .slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
        .map((user) => ({ user, role: store.roleById(user.roleId) }));
      res.type('html').send(usersPage(ctx, { items, q, page: current, pages, total, adminMode }));
    };
  }

  app.get('/users', requirePerm('users.view'), listHandler(false));
  app.get('/admin/users', requirePerm('users.view'), listHandler(true));

  function assignableRoles(ctx) {
    return store
      .roles()
      .filter((role) => canAssignRole(ctx.role, role))
      .sort((a, b) => roleRank(b) - roleRank(a));
  }

  function roleOptionsFor(ctx, target) {
    const roles = store.roles().filter((role) => canAssignRole(ctx.role, role) || (target && role.id === target.roleId));
    return roles.sort((a, b) => roleRank(b) - roleRank(a));
  }

  function renderEdit(req, res, status, target, targetRole, extra = {}) {
    const ctx = req.ctx;
    const isOwnerTarget = Boolean(targetRole && targetRole.slug === 'owner');
    const isLastOwner = isOwnerTarget && (target.status !== 'active' || store.activeOwnerCount() <= 1);
    const canEdit = ctx.can('users.edit') && canManageUser(ctx.user, ctx.role, target, targetRole);
    const canAssign = canEdit && ctx.can('users.assign_role') && canAssignRole(ctx.role, targetRole);
    const owners = store.users().filter((u) => u.roleId === store.ownerRole().id).length;
    const lastOwnerAccount = isOwnerTarget && owners <= 1;
    const canManage = canEdit && !lastOwnerAccount;
    const roleOptions = roleOptionsFor(ctx, target).map((role) => ({
      value: role.id,
      label: `${role.name} — ${role.permissions.length} permissions`,
    }));
    res.status(status).type('html').send(
      userEditPage(ctx, {
        target,
        targetRole,
        roles: store.roles(),
        roleOptions,
        errors: extra.errors || {},
        values: extra.values || {},
        canEdit,
        canManage,
        isSelf: target.id === ctx.user.id,
        isLastOwner: Boolean(isLastOwner || lastOwnerAccount),
        canAssign,
        active: extra.adminMode ? 'admin-users' : 'users',
      })
    );
  }

  function loadTarget(req, res) {
    const target = store.userById(req.params.id);
    if (!target) {
      res.redirect('/users?err=not-found');
      return null;
    }
    return { target, targetRole: store.roleById(target.roleId) };
  }

  app.get('/users/new', requirePerm('users.create'), (req, res) => {
    const ctx = req.ctx;
    res.type('html').send(userCreatePage(ctx, { roles: assignableRoles(ctx) }));
  });

  app.post(
    '/users',
    requirePerm('users.create'),
    ah(async (req, res) => {
      const ctx = req.ctx;
      const roles = assignableRoles(ctx);
      const name = String(req.body.name || '').trim();
      const email = normalizeEmail(req.body.email);
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const roleId = String(req.body.roleId || '');
      const values = { name, email, roleId };
      const errors = {};

      if (name.length < 2 || name.length > 80) errors.name = 'Enter a name with 2 to 80 characters.';
      if (!isValidEmail(email)) errors.email = 'Enter a valid e-mail address.';
      else if (store.userByEmail(email)) errors.email = 'This e-mail address is already used by another account.';
      const pwError = validatePassword(password);
      if (pwError) errors.password = pwError;

      const role = store.roleById(roleId);
      if (!role) errors.roleId = 'Choose a role.';
      else if (!canAssignRole(ctx.role, role)) errors.roleId = 'You cannot assign this role. Pick a role at or below your own level.';

      if (Object.keys(errors).length > 0) {
        return res.status(422).type('html').send(userCreatePage(ctx, { roles, values, errors }));
      }

      const passwordHash = await hashPassword(password);
      const user = store.createUser({ name, email, passwordHash, roleId: role.id, status: 'active' });
      recordAudit(store, req, {
        action: 'user.create',
        targetType: 'user',
        targetId: user.id,
        targetLabel: `${user.name} (${user.email})`,
        detail: `Role: ${role.name}`,
      });
      return res.redirect(`/users/${user.id}?ok=user-created`);
    })
  );

  app.get('/users/:id', requirePerm('users.view'), (req, res) => {
    const ctx = req.ctx;
    const found = loadTarget(req, res);
    if (!found) return undefined;
    if (found.target.id === ctx.user.id) return res.redirect('/settings');
    return renderEdit(req, res, 200, found.target, found.targetRole, { adminMode: req.query.from === 'admin' });
  });

  app.post(
    '/users/:id',
    requirePerm('users.edit'),
    ah(async (req, res) => {
      const ctx = req.ctx;
      const found = loadTarget(req, res);
      if (!found) return undefined;
      const { target, targetRole } = found;
      if (target.id === ctx.user.id) return res.redirect('/settings?err=self-action');
      if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);

      const name = String(req.body.name || '').trim();
      const email = normalizeEmail(req.body.email);
      const roleId = String(req.body.roleId || target.roleId);
      const errors = {};

      if (name.length < 2 || name.length > 80) errors.name = 'Enter a name with 2 to 80 characters.';
      if (!isValidEmail(email)) errors.email = 'Enter a valid e-mail address.';
      else {
        const existing = store.userByEmail(email);
        if (existing && existing.id !== target.id) errors.email = 'This e-mail address is already used by another account.';
      }

      const newRole = store.roleById(roleId);
      let roleChanged = false;
      if (!newRole) {
        errors.roleId = 'Choose a valid role.';
      } else if (newRole.id !== target.roleId) {
        if (!ctx.can('users.assign_role')) {
          errors.roleId = 'You cannot change roles. This needs the “Assign roles” permission.';
        } else if (!canAssignRole(ctx.role, newRole)) {
          errors.roleId = 'You cannot assign this role. Pick a role at or below your own level.';
        } else if (targetRole && targetRole.slug === 'owner') {
          const owners = store.users().filter((u) => u.roleId === store.ownerRole().id).length;
          if (owners <= 1) errors.roleId = 'The last owner account cannot be moved to another role.';
          else if (!ctx.isOwner()) errors.roleId = 'Only an owner can change an owner account.';
          else roleChanged = true;
        } else {
          roleChanged = true;
        }
      }

      if (Object.keys(errors).length > 0) {
        return renderEdit(req, res, 422, target, targetRole, {
          errors,
          values: { name, email, roleId },
          adminMode: req.query.from === 'admin',
        });
      }

      const changes = [];
      if (name !== target.name) {
        target.name = name;
        changes.push('Name changed');
      }
      if (email !== target.email) {
        target.email = email;
        changes.push('E-mail changed');
      }
      if (roleChanged) {
        target.roleId = newRole.id;
        changes.push(`Role: ${targetRole ? targetRole.name : 'none'} → ${newRole.name}`);
      }
      target.updatedAt = new Date().toISOString();
      store.save();

      if (changes.length > 0) {
        recordAudit(store, req, {
          action: 'user.update',
          targetType: 'user',
          targetId: target.id,
          targetLabel: `${target.name} (${target.email})`,
          detail: changes.join('; '),
        });
      }
      return res.redirect(`/users/${target.id}?ok=user-updated`);
    })
  );

  app.post(
    '/users/:id/password',
    requirePerm('users.edit'),
    ah(async (req, res) => {
      const ctx = req.ctx;
      const found = loadTarget(req, res);
      if (!found) return undefined;
      const { target, targetRole } = found;
      if (target.id === ctx.user.id) return res.redirect('/settings?err=self-action');
      if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);

      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const error = validatePassword(password);
      if (error) {
        return renderEdit(req, res, 422, target, targetRole, { errors: { password: error } });
      }
      target.passwordHash = await hashPassword(password);
      target.updatedAt = new Date().toISOString();
      store.revokeUserSessions(target.id);
      store.save();
      recordAudit(store, req, {
        action: 'user.password_reset',
        targetType: 'user',
        targetId: target.id,
        targetLabel: `${target.name} (${target.email})`,
      });
      return res.redirect(`/users/${target.id}?ok=user-password-reset`);
    })
  );

  app.post('/users/:id/suspend', requirePerm('users.edit'), (req, res) => {
    const ctx = req.ctx;
    const found = loadTarget(req, res);
    if (!found) return undefined;
    const { target, targetRole } = found;
    if (target.id === ctx.user.id) return res.redirect('/users?err=self-action');
    if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);
    if (targetRole && targetRole.slug === 'owner' && target.status === 'active' && store.activeOwnerCount() <= 1) {
      return res.redirect(`/users/${target.id}?err=last-owner`);
    }
    if (target.status !== 'suspended') {
      target.status = 'suspended';
      target.updatedAt = new Date().toISOString();
      store.revokeUserSessions(target.id);
      store.save();
      recordAudit(store, req, {
        action: 'user.suspend',
        targetType: 'user',
        targetId: target.id,
        targetLabel: `${target.name} (${target.email})`,
      });
    }
    return res.redirect(`/users/${target.id}?ok=user-suspended`);
  });

  app.post('/users/:id/activate', requirePerm('users.edit'), (req, res) => {
    const ctx = req.ctx;
    const found = loadTarget(req, res);
    if (!found) return undefined;
    const { target, targetRole } = found;
    if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);
    if (target.status !== 'active') {
      target.status = 'active';
      target.updatedAt = new Date().toISOString();
      store.save();
      recordAudit(store, req, {
        action: 'user.activate',
        targetType: 'user',
        targetId: target.id,
        targetLabel: `${target.name} (${target.email})`,
      });
    }
    return res.redirect(`/users/${target.id}?ok=user-activated`);
  });

  app.post('/users/:id/delete', requirePerm('users.delete'), (req, res) => {
    const ctx = req.ctx;
    const found = loadTarget(req, res);
    if (!found) return undefined;
    const { target, targetRole } = found;
    if (target.id === ctx.user.id) return res.redirect('/users?err=self-action');
    if (!canManageUser(ctx.user, ctx.role, target, targetRole)) return forbidden(req, res);
    if (targetRole && targetRole.slug === 'owner') {
      const owners = store.users().filter((u) => u.roleId === targetRole.id).length;
      if (owners <= 1) return res.redirect(`/users/${target.id}?err=last-owner`);
    }
    store.db.users = store.db.users.filter((u) => u.id !== target.id);
    store.revokeUserSessions(target.id);
    store.save();
    recordAudit(store, req, {
      action: 'user.delete',
      targetType: 'user',
      targetId: target.id,
      targetLabel: `${target.name} (${target.email})`,
    });
    return res.redirect('/users?ok=user-deleted');
  });
}

module.exports = { registerUsers };
