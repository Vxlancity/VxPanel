'use strict';

const { renderApp } = require('./layout');
const {
  esc,
  icon,
  panel,
  badge,
  initials,
  csrfField,
  field,
  textareaField,
  alertBox,
  soonBlock,
  noticeBar,
  permissionChips,
  formatDate,
} = require('./ui');
const { PERMISSION_GROUPS, ALL_PERMISSIONS, canManageUser, canAssignRole } = require('../rbac');

function rolesPage(ctx, { items, adminMode = false }) {
  const { can } = ctx;
  const active = adminMode ? 'admin-roles' : 'roles';
  const maxPerms = ALL_PERMISSIONS.length;

  const cards = items
    .map(({ role, userCount }) => {
      const isOwner = role.slug === 'owner';
      return `<article class="role-card${isOwner ? ' role-card--owner' : ''}">
        <div class="role-card-top">
          <span class="server-icon" aria-hidden="true">${icon(isOwner ? 'lock' : 'shield')}</span>
          <div class="role-card-title">
            <h3>${esc(role.name)}</h3>
            <p class="mono">${esc(role.slug)}</p>
          </div>
          ${role.builtin ? badge('Built-in', isOwner ? 'accent' : 'muted') : badge('Custom', 'warn')}
        </div>
        <p class="role-desc">${esc(role.description || 'No description.')}</p>
        <div class="role-stats">
          <span><strong>${userCount}</strong> ${userCount === 1 ? 'user' : 'users'}</span>
          <span><strong>${role.permissions.length}</strong> of ${maxPerms} permissions</span>
        </div>
        <div class="perm-block">${permissionChips(role.permissions)}</div>
        <div class="role-card-foot">
          <span class="mono dim">${isOwner ? 'Protected role' : role.builtin ? 'Name fixed' : 'Custom role'}</span>
          ${can('roles.manage') ? `<a class="btn btn-ghost btn-sm" href="/roles/${esc(role.id)}">${isOwner ? 'View role' : 'Edit role'} ${icon('arrow')}</a>` : ''}
        </div>
      </article>`;
    })
    .join('');

  const body = `
    <section class="section-block">
      <div class="section-line">
        <h2 class="section-title">01 / All roles</h2>
        <span class="mono dim">${items.length} roles · permissions are checked on every route</span>
      </div>
      <div class="role-grid">${cards}</div>
    </section>
    ${panel({
      title: '02 / How roles work',
      tag: 'Info',
      body: `<div class="mini-grid mini-grid--3">
        <div class="mini"><span class="mono dim">Rank order</span><p>Owner outranks Admin, Admin outranks Moderator, then Support and Member. Custom roles sit between Support and Member. You can only manage accounts below your rank.</p></div>
        <div class="mini"><span class="mono dim">Protected owner</span><p>The Owner role cannot be edited or deleted. Owner accounts can only be managed by another owner, and the last active owner always stays.</p></div>
        <div class="mini"><span class="mono dim">No escalation</span><p>You can only grant permissions and roles that you hold yourself. Nobody can raise their own role.</p></div>
      </div>`,
    })}`;

  return renderApp(ctx, {
    title: adminMode ? 'Role management' : 'Roles',
    kicker: adminMode ? '09 / Administration · Roles' : '04 / Workspace',
    heading: 'Roles',
    sub: 'Roles bundle permissions. Every route and action in the panel checks them.',
    active,
    crumbs: adminMode ? [{ href: '/admin', label: 'Admin' }, 'Roles'] : ['Roles'],
    actions: can('roles.manage') ? `<a class="btn btn-primary" href="/roles/new">${icon('plus')} New role</a>` : '',
    body,
  });
}

function roleFormPage(ctx, { mode, role, values = {}, errors = {}, userCount = 0, adminMode = false }) {
  const { can, role: actorRole } = ctx;
  const active = adminMode ? 'admin-roles' : 'roles';
  const isOwner = role && role.slug === 'owner';
  const isBuiltin = Boolean(role && role.builtin);
  const canEditPerms = can('roles.manage') && !isOwner;
  const canRename = canEditPerms && !isBuiltin;
  const selected = new Set(values.permissions || []);
  const actorPerms = new Set(actorRole.permissions || []);
  const v = {
    name: values.name ?? (role ? role.name : ''),
    description: values.description ?? (role ? role.description : ''),
  };
  const action = mode === 'create' ? '/roles' : `/roles/${role.id}`;

  const permGroups = PERMISSION_GROUPS.map((group) => {
    const rows = group.items
      .map((perm) => {
        const grantable = actorPerms.has(perm.key) || isOwnerRoleFor(actorRole);
        const checked = selected.has(perm.key) && (grantable || !canEditPerms);
        const disabled = !canEditPerms || !grantable;
        return `<label class="perm-row${disabled ? ' is-disabled' : ''}">
          <input type="checkbox" name="permissions" value="${esc(perm.key)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}>
          <span class="perm-check" aria-hidden="true">${icon('check')}</span>
          <span class="perm-text">
            <strong>${esc(perm.label)}</strong>
            <span>${esc(perm.desc)}</span>
          </span>
          <span class="perm-key mono">${esc(perm.key)}</span>
        </label>`;
      })
      .join('');
    return `<fieldset class="perm-group">
      <legend class="perm-legend">${esc(group.title)}</legend>
      ${rows}
    </fieldset>`;
  }).join('');

  const permBlock = canEditPerms
    ? `<form class="form form--wide" method="post" action="${action}" novalidate>
        ${csrfField(ctx.csrf)}
        ${panel({
          title: '01 / Role details',
          tag: isBuiltin ? 'Built-in' : 'Custom',
          body: `<div class="form-grid">
              ${field({ label: 'Role name', name: 'name', value: v.name, required: canRename, maxlength: 40, readonly: !canRename, error: errors.name || '', hint: canRename ? 'Shown in the user list and team page.' : isBuiltin ? 'Built-in roles keep their name.' : '' })}
              ${textareaField({ label: 'Description', name: 'description', value: v.description, rows: 2, maxlength: 200, error: errors.description || '', hint: 'Short note about what this role is for.' })}
            </div>
            ${!canRename && isBuiltin ? `<input type="hidden" name="name" value="${esc(v.name)}">` : ''}`,
        })}
        ${errors.permissions ? alertBox('error', errors.permissions) : ''}
        ${panel({
          title: '02 / Permissions',
          tag: `${selected.size} selected`,
          body: `${isOwner ? alertBox('info', 'The Owner role always has every permission and cannot be changed.') : ''}
            <div class="perm-groups">${permGroups}</div>
            <p class="panel-note">${icon('info')} Permissions above your own level are locked. You cannot grant more than you hold.</p>`,
        })}
        <div class="form-actions form-actions--sticky">
          <button class="btn btn-primary" type="submit"${isOwner ? ' disabled' : ''}>${mode === 'create' ? `${icon('plus')} Create role` : 'Save role'}</button>
          <a class="btn btn-ghost" href="${adminMode ? '/admin/roles' : '/roles'}">Cancel</a>
        </div>
      </form>`
    : `${panel({
        title: '01 / Role details',
        tag: isOwner ? 'Protected role' : isBuiltin ? 'Built-in' : 'Custom',
        body: `<dl class="kv">
            <div><dt>Name</dt><dd>${esc(v.name)}</dd></div>
            <div><dt>Slug</dt><dd class="mono">${esc(role ? role.slug : '')}</dd></div>
            <div><dt>Description</dt><dd>${esc(v.description || 'No description.')}</dd></div>
            <div><dt>Permissions</dt><dd>${selected.size} of ${ALL_PERMISSIONS.length}</dd></div>
          </dl>
          <div class="perm-block">${permissionChips([...selected])}</div>
          ${isOwner ? alertBox('info', 'The Owner role always has every permission and cannot be changed.') : !can('roles.manage') ? alertBox('info', 'You can view roles but not change them.') : ''}`,
      })}`;

  let deletePanel = '';
  if (mode === 'edit' && canEditPerms && !isBuiltin) {
    deletePanel =
      userCount > 0
        ? panel({
            title: '03 / Delete role',
            tag: 'In use',
            body: `<p class="panel-note">${icon('info')} This role is assigned to ${userCount} ${userCount === 1 ? 'user' : 'users'}. Move them to another role before you delete it.</p>`,
          })
        : panel({
            title: '03 / Delete role',
            tag: 'Custom role',
            tagVariant: 'warn',
            body: `<form method="post" action="/roles/${esc(role.id)}/delete" data-confirm="Delete the role ${esc(role.name)}? This cannot be undone.">
              ${csrfField(ctx.csrf)}
              <button class="btn btn-ghost btn-danger" type="submit">${icon('trash')} Delete role</button>
            </form>`,
          });
  }

  return renderApp(ctx, {
    title: mode === 'create' ? 'New role' : role.name,
    kicker: adminMode ? '09 / Administration · Roles' : '04 / Workspace',
    heading: mode === 'create' ? 'New role' : isOwner ? 'Owner role' : `Edit ${role.name}`,
    sub:
      mode === 'create'
        ? 'Create a custom role from a set of permissions.'
        : `Created ${formatDate(role.createdAt, false)} · ${userCount} ${userCount === 1 ? 'user' : 'users'} assigned.`,
    active,
    crumbs: [{ href: adminMode ? '/admin/roles' : '/roles', label: 'Roles' }, mode === 'create' ? 'New role' : role.name],
    body: `${permBlock}${deletePanel}`,
  });
}

function isOwnerRoleFor(role) {
  return Boolean(role && role.slug === 'owner');
}

function teamPage(ctx, { items, roles }) {
  const { can, role: actorRole } = ctx;
  const canAssignAny = can('users.assign_role');

  const rows = items
    .map(({ user, role }) => {
      const manageable = canAssignAny && canManageUser(ctx.user, actorRole, user, role);
      const options = roles
        .filter((r) => canAssignRole(actorRole, r) || r.id === user.roleId)
        .map((r) => `<option value="${esc(r.id)}"${r.id === user.roleId ? ' selected' : ''}>${esc(r.name)}</option>`)
        .join('');
      const roleCell = manageable
        ? `<form class="inline-form" method="post" action="/team/${esc(user.id)}/role">
            ${csrfField(ctx.csrf)}
            <label class="sr-only" for="role-${esc(user.id)}">Role for ${esc(user.name)}</label>
            <select class="input input--select input--sm" id="role-${esc(user.id)}" name="roleId">${options}</select>
            <button class="btn btn-ghost btn-sm" type="submit">Save</button>
          </form>`
        : badge(role ? role.name : 'No role', role && role.slug === 'owner' ? 'accent' : 'muted');
      return `<tr>
        <td>
          <div class="person">
            <span class="avatar avatar--sm" aria-hidden="true">${esc(initials(user.name))}</span>
            <span class="person-text"><strong>${esc(user.name)}${user.id === ctx.user.id ? ' <span class="tag-self">you</span>' : ''}</strong><span class="dim">${esc(user.email)}</span></span>
          </div>
        </td>
        <td>${roleCell}</td>
        <td class="col-hide-sm"><span class="mono dim">${role ? role.permissions.length : 0} permissions</span></td>
        <td class="col-hide-md">${user.status === 'active' ? badge('Active', 'accent') : badge('Suspended', 'danger')}</td>
      </tr>`;
    })
    .join('');

  const table = `<div class="table-wrap"><table class="table">
      <thead><tr><th>Member</th><th>Role</th><th class="col-hide-sm">Access</th><th class="col-hide-md">Status</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="panel-note">${icon('info')} ${canAssignAny ? 'Pick a role and press Save to change it. You cannot change your own role or roles above your level.' : 'You can view the team, but changing roles needs the “Assign roles” permission.'}</p>`;

  const body = `${noticeBar('Per-server team access is not built yet. It arrives with Vxwings, together with real servers.', 'Coming soon')}
    ${panel({ title: '01 / Team members', tag: `${items.length} ${items.length === 1 ? 'member' : 'members'}`, body: table, className: 'panel--table' })}
    ${panel({
      title: '02 / Per-server team permissions',
      tag: 'Coming soon',
      body: soonBlock({
        title: 'Per-server team access is coming soon',
        text: 'Today a role applies to the whole panel. With Vxwings you will be able to give a team member access to one server only, for example to start, stop or edit files on that server.',
        items: ['Invite team members to a single server', 'Per-server permissions such as start, stop, console and files', 'Server-level roles separate from panel roles'],
      }),
    })}
    ${panel({
      title: '03 / Panel roles',
      tag: `${roles.length} roles`,
      body: `<div class="mini-grid mini-grid--3">
        ${roles
          .map(
            (r) => `<div class="mini"><span class="mono dim">${esc(r.slug)}</span><p><strong>${esc(r.name)}</strong> — ${esc(r.description || '')}</p></div>`
          )
          .join('')}
      </div>
      ${can('roles.view') ? `<a class="link-arrow" href="/roles">Open roles ${icon('arrow')}</a>` : ''}`,
    })}`;

  return renderApp(ctx, {
    title: 'Team',
    kicker: '05 / Workspace',
    heading: 'Team',
    sub: 'Who is on your team and which role they hold.',
    active: 'team',
    crumbs: ['Team'],
    body,
  });
}

module.exports = { rolesPage, roleFormPage, teamPage };
