'use strict';

const { renderApp } = require('./layout');
const {
  esc,
  icon,
  panel,
  badge,
  statusBadge,
  initials,
  csrfField,
  field,
  selectField,
  alertBox,
  emptyState,
  formatDate,
  timeAgo,
} = require('./ui');

function usersPage(ctx, { items, q = '', page = 1, pages = 1, total = 0, adminMode = false }) {
  const { can } = ctx;
  const base = adminMode ? '/admin/users' : '/users';

  const rows = items
    .map(({ user, role }) => {
      const isSelf = user.id === ctx.user.id;
      const editLink = can('users.edit')
        ? `<a class="btn btn-ghost btn-sm" href="/users/${esc(user.id)}">${icon('edit')} ${can('users.edit') ? 'Edit' : 'View'}</a>`
        : '';
      return `<tr>
        <td>
          <div class="person">
            <span class="avatar avatar--sm" aria-hidden="true">${esc(initials(user.name))}</span>
            <span class="person-text">
              <strong>${isSelf ? `${esc(user.name)} <span class="tag-self">you</span>` : `<a class="person-link" href="/users/${esc(user.id)}">${esc(user.name)}</a>`}</strong>
              <span class="dim">${esc(user.email)}</span>
            </span>
          </div>
        </td>
        <td>${badge(role ? role.name : 'No role', role && role.slug === 'owner' ? 'accent' : 'muted')}</td>
        <td>${statusBadge(user)}</td>
        <td class="col-hide-md mono">${esc(user.lastLoginAt ? timeAgo(user.lastLoginAt) : 'Never')}</td>
        <td class="col-hide-sm mono">${esc(formatDate(user.createdAt, false))}</td>
        <td class="cell-actions">${editLink}</td>
      </tr>`;
    })
    .join('');

  const search = `<form class="toolbar-form" method="get" action="${base}" role="search">
      <label class="sr-only" for="user-search">Search users</label>
      <span class="input-wrap">${icon('search')}<input class="input" id="user-search" type="search" name="q" value="${esc(q)}" placeholder="Search name or e-mail" maxlength="80"></span>
      <button class="btn btn-ghost" type="submit">Search</button>
      ${q ? `<a class="btn btn-ghost" href="${base}">Clear</a>` : ''}
    </form>`;

  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="Pages">
          ${page > 1 ? `<a class="btn btn-ghost btn-sm" href="${base}?page=${page - 1}${q ? `&q=${encodeURIComponent(q)}` : ''}">Previous</a>` : ''}
          <span class="mono dim">Page ${page} of ${pages}</span>
          ${page < pages ? `<a class="btn btn-ghost btn-sm" href="${base}?page=${page + 1}${q ? `&q=${encodeURIComponent(q)}` : ''}">Next</a>` : ''}
        </nav>`
      : '';

  const tableBody = items.length
    ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>User</th><th>Role</th><th>Status</th><th class="col-hide-md">Last sign-in</th><th class="col-hide-sm">Created</th><th><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${pager}`
    : emptyState({
        iconName: 'users',
        title: q ? 'No users match your search' : 'No users yet',
        text: q ? `Nothing found for “${q}”. Try a different name or e-mail address.` : 'Create the first account for your team.',
        action: q ? `<a class="btn btn-ghost" href="${base}">Clear search</a>` : '',
      });

  const body = panel({
    title: '01 / Accounts',
    tag: `${total} ${total === 1 ? 'user' : 'users'}`,
    actions: search,
    body: tableBody,
    className: 'panel--table',
  });

  const dashes = `<div class="mini-grid">
      <div class="mini"><span class="mono dim">Owner accounts are protected</span><p>An owner cannot be suspended or deleted from the panel. The last active owner always stays.</p></div>
      <div class="mini"><span class="mono dim">Suspended accounts</span><p>A suspended user is signed out everywhere and cannot sign in again until an admin activates the account.</p></div>
    </div>`;

  return renderApp(ctx, {
    title: adminMode ? 'User management' : 'Users',
    kicker: adminMode ? '08 / Administration · Users' : '03 / Workspace',
    heading: 'Users',
    sub: 'Create accounts, assign roles and control who can sign in.',
    active: adminMode ? 'admin-users' : 'users',
    crumbs: adminMode ? [{ href: '/admin', label: 'Admin' }, 'Users'] : ['Users'],
    actions: can('users.create') ? `<a class="btn btn-primary" href="/users/new">${icon('plus')} New user</a>` : '',
    body: `${body}${dashes}`,
  });
}

function userCreatePage(ctx, { roles, values = {}, errors = {} }) {
  const roleOptions = roles.map((role) => ({
    value: role.id,
    label: `${role.name} — ${role.permissions.length} permissions`,
  }));
  const body = panel({
    title: '01 / New account',
    tag: 'Owner, Admin or permitted role',
    body: `<form class="form form--wide" method="post" action="/users" novalidate>
        ${csrfField(ctx.csrf)}
        <div class="form-grid">
          ${field({ label: 'Display name', name: 'name', value: values.name || '', required: true, autocomplete: 'off', maxlength: 80, error: errors.name || '' })}
          ${field({ label: 'E-mail address', name: 'email', type: 'email', value: values.email || '', required: true, autocomplete: 'off', error: errors.email || '' })}
        </div>
        <div class="form-grid">
          ${field({ label: 'Initial password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters. Share it with the user in a safe way.', error: errors.password || '' })}
          ${selectField({ label: 'Role', name: 'roleId', options: roleOptions, value: values.roleId || (roles.find((r) => r.slug === 'member') || roles[0] || {}).id || '', hint: 'You can only assign roles at or below your own level.', error: errors.roleId || '' })}
        </div>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">${icon('plus')} Create user</button>
          <a class="btn btn-ghost" href="/users">Cancel</a>
        </div>
      </form>`,
  });

  return renderApp(ctx, {
    title: 'New user',
    kicker: '03 / Users',
    heading: 'New user',
    sub: 'Create a panel account and set its role. Passwords are stored as scrypt hashes.',
    active: 'users',
    crumbs: [{ href: '/users', label: 'Users' }, 'New user'],
    body,
  });
}

function userEditPage(ctx, { target, targetRole, roles, roleOptions, errors = {}, values = {}, canEdit = false, canManage = false, isSelf, isLastOwner, canAssign, active = 'users' }) {
  const { can } = ctx;
  const adminMode = active === 'admin-users';
  const v = { name: values.name ?? target.name, email: values.email ?? target.email, roleId: values.roleId ?? target.roleId };

  const detailsForm = !canEdit
    ? `<dl class="kv">
        <div><dt>Display name</dt><dd>${esc(target.name)}</dd></div>
        <div><dt>E-mail address</dt><dd>${esc(target.email)}</dd></div>
        <div><dt>Role</dt><dd>${badge(targetRole ? targetRole.name : 'No role', 'muted')}</dd></div>
      </dl>
      ${alertBox('info', 'You can view this account, but you cannot change it. This needs the “Edit users” permission and a rank above the account.')}`
    : `<form class="form form--wide" method="post" action="/users/${esc(target.id)}" novalidate>
      ${csrfField(ctx.csrf)}
      <div class="form-grid">
        ${field({ label: 'Display name', name: 'name', value: v.name, required: true, maxlength: 80, autocomplete: 'off', error: errors.name || '' })}
        ${field({ label: 'E-mail address', name: 'email', type: 'email', value: v.email, required: true, autocomplete: 'off', error: errors.email || '' })}
      </div>
      <div class="form-grid">
        ${selectField({ label: 'Role', name: 'roleId', options: roleOptions, value: v.roleId, hint: canAssign ? 'Changing the role takes effect immediately.' : 'You cannot change the role of this account.', error: errors.roleId || '' })}
        <div class="field">
          <span class="field-label">Status</span>
          <div class="field-static">${statusBadge(target)}</div>
        </div>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary" type="submit">Save changes</button>
        <a class="btn btn-ghost" href="${adminMode ? '/admin/users' : '/users'}">Back to users</a>
      </div>
    </form>`;

  let passwordPanel = '';
  if (canEdit) {
    passwordPanel = panel({
      title: '02 / Reset password',
      tag: 'Signed out after reset',
      body: `<form class="form form--wide" method="post" action="/users/${esc(target.id)}/password" novalidate autocomplete="off">
          ${csrfField(ctx.csrf)}
          <div class="form-grid">
            ${field({ label: 'New password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters. All sessions of this user are signed out.', error: errors.password || '' })}
          </div>
          <div class="form-actions">
            <button class="btn btn-ghost" type="submit">${icon('key')} Set new password</button>
          </div>
        </form>`,
    });
  }

  let dangerPanel = '';
  const notes = [];
  if (isSelf) notes.push('This is your own account. Change your own password and profile in Settings.');
  if (isLastOwner) notes.push('This is the last active owner. It cannot be suspended, deleted or moved to another role.');
  if (targetRole && targetRole.slug === 'owner' && !isSelf) notes.push('Owner accounts can only be managed by another owner.');

  if (canManage && !isSelf) {
    const suspendForm =
      target.status === 'active'
        ? `<form method="post" action="/users/${esc(target.id)}/suspend">${csrfField(ctx.csrf)}<button class="btn btn-ghost" type="submit">${icon('lock')} Suspend account</button></form>`
        : `<form method="post" action="/users/${esc(target.id)}/activate">${csrfField(ctx.csrf)}<button class="btn btn-primary" type="submit">${icon('check')} Activate account</button></form>`;
    const deleteForm = can('users.delete')
      ? `<form method="post" action="/users/${esc(target.id)}/delete" data-confirm="Delete ${esc(target.name)} permanently? This cannot be undone.">${csrfField(ctx.csrf)}<button class="btn btn-ghost btn-danger" type="submit">${icon('trash')} Delete user</button></form>`
      : '';
    dangerPanel = panel({
      title: '03 / Account access',
      tag: 'Careful',
      tagVariant: 'warn',
      body: `<div class="btn-row">${suspendForm}${deleteForm}</div>
        <p class="panel-note">${icon('info')} Suspending or deleting an account signs the user out everywhere.</p>`,
    });
  }

  const noteList = notes.length
    ? `<div class="note-stack">${notes.map((n) => alertBox('info', n)).join('')}</div>`
    : '';

  const head = `<section class="profile-strip panel">
      <span class="avatar avatar--lg" aria-hidden="true">${esc(initials(target.name))}</span>
      <div class="profile-strip-main">
        <h2>${esc(target.name)}</h2>
        <p class="mono dim">${esc(target.email)}</p>
        <p class="dim">Created ${esc(formatDate(target.createdAt, false))} · Last sign-in ${esc(target.lastLoginAt ? timeAgo(target.lastLoginAt) : 'never')}</p>
      </div>
      <div class="profile-strip-side">${badge(targetRole ? targetRole.name : 'No role', targetRole && targetRole.slug === 'owner' ? 'accent' : 'muted')}${statusBadge(target)}</div>
    </section>`;

  const body = `${head}
    ${noteList}
    ${panel({ title: '01 / Account details', tag: targetRole ? targetRole.name : '', body: detailsForm })}
    ${passwordPanel}
    ${dangerPanel}`;

  return renderApp(ctx, {
    title: `Edit ${target.name}`,
    kicker: adminMode ? '08 / Administration · Users' : '03 / Workspace',
    heading: target.name,
    sub: 'Edit this account, reset its password or change its access.',
    active,
    crumbs: [{ href: adminMode ? '/admin/users' : '/users', label: 'Users' }, target.name],
    body,
  });
}

module.exports = { usersPage, userCreatePage, userEditPage };
