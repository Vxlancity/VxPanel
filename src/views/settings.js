'use strict';

const { renderApp } = require('./layout');
const {
  esc,
  icon,
  panel,
  badge,
  csrfField,
  field,
  alertBox,
  emptyState,
  auditList,
  pageTabs,
  formatDate,
  timeAgo,
} = require('./ui');

function settingsTabs(tab) {
  const tabs = [
    { id: 'profile', label: 'Profile', icon: 'user', href: '/settings' },
    { id: 'password', label: 'Password', icon: 'lock', href: '/settings?tab=password' },
    { id: 'api', label: 'API keys', icon: 'key', href: '/settings?tab=api' },
    { id: 'activity', label: 'Activity', icon: 'activity', href: '/settings?tab=activity' },
  ];
  return pageTabs(tabs, tab);
}

function profileTab(ctx, { values = {}, errors = {} }) {
  const { user, role } = ctx;
  const v = { name: values.name ?? user.name, email: values.email ?? user.email };
  const form = panel({
    title: '01 / Your profile',
    tag: role.name,
    body: `<form class="form form--wide" method="post" action="/settings/profile" novalidate>
        ${csrfField(ctx.csrf)}
        ${field({ label: 'Display name', name: 'name', value: v.name, required: true, maxlength: 80, autocomplete: 'name', error: errors.name || '' })}
        ${field({ label: 'E-mail address', name: 'email', type: 'email', value: v.email, required: true, maxlength: 254, autocomplete: 'email', error: errors.email || '', hint: 'You sign in with this address.' })}
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">Save profile</button>
        </div>
      </form>`,
  });
  const info = panel({
    title: '02 / Account',
    body: `<dl class="kv">
        <div><dt>Role</dt><dd>${badge(role.name, role.slug === 'owner' ? 'accent' : 'muted')}</dd></div>
        <div><dt>Member since</dt><dd>${esc(formatDate(user.createdAt, false))}</dd></div>
        <div><dt>Last sign-in</dt><dd>${esc(user.lastLoginAt ? timeAgo(user.lastLoginAt) : 'This session')}</dd></div>
        <div><dt>Account ID</dt><dd class="mono">${esc(user.id)}</dd></div>
      </dl>
      <p class="panel-note">${icon('info')} Role and status are managed by an owner or admin in Users.</p>`,
  });
  return `<div class="grid grid--2 grid--wide-left">${form}${info}</div>`;
}

function passwordTab(ctx, { errors = {} } = {}) {
  return `<div class="grid grid--2 grid--wide-left">
    ${panel({
      title: '01 / Change password',
      tag: 'Signed out elsewhere',
      body: `<form class="form form--wide" method="post" action="/settings/password" novalidate autocomplete="off">
          ${csrfField(ctx.csrf)}
          ${field({ label: 'Current password', name: 'current', type: 'password', required: true, autocomplete: 'current-password', error: errors.current || '' })}
          ${field({ label: 'New password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters. Use a password you do not use anywhere else.', error: errors.password || '' })}
          ${field({ label: 'Repeat new password', name: 'password2', type: 'password', required: true, autocomplete: 'new-password', error: errors.password2 || '' })}
          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('key')} Change password</button>
          </div>
        </form>`,
    })}
    ${panel({
      title: '02 / Good to know',
      body: `<ul class="tick-list">
          <li>${icon('check')}<span>Passwords are stored as salted scrypt hashes, never as plain text.</span></li>
          <li>${icon('check')}<span>After a change, all your other sessions are signed out.</span></li>
          <li>${icon('check')}<span>The panel never shows or e-mails your current password.</span></li>
        </ul>
        <p class="panel-note">${icon('info')} There is no self-service password reset by e-mail yet. If you lose your password, an owner or admin can set a new one in Users.</p>`,
    })}
  </div>`;
}

function apiTab(ctx, { keys, newKey = null, errors = {} }) {
  const flash = newKey
    ? `<div class="key-reveal" role="status">
        <div class="key-reveal-head">${icon('key')}<strong>Your new API key: ${esc(newKey.name)}</strong>${badge('Shown once', 'warn')}</div>
        <p class="key-reveal-text">Copy this key now. It is shown only this once and cannot be recovered. The panel stores only a hash of it.</p>
        <div class="key-reveal-row">
          <code class="code-block" id="new-api-key">${esc(newKey.key)}</code>
          <button class="btn btn-ghost btn-sm" type="button" data-copy="#new-api-key">${icon('copy')} Copy</button>
        </div>
      </div>`
    : '';

  let listBody;
  if (keys.length === 0) {
    listBody = emptyState({
      iconName: 'key',
      title: 'No API keys yet',
      text: 'Create a key to read your own account data over the API. Keys are tied to your account and can be revoked at any time.',
    });
  } else {
    listBody = `<div class="table-wrap"><table class="table">
        <thead><tr><th>Name</th><th>Key prefix</th><th class="col-hide-sm">Created</th><th class="col-hide-md">Last used</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${keys
          .map(
            (k) => `<tr>
              <td><strong>${esc(k.name)}</strong></td>
              <td class="mono">${esc(k.prefix)}…</td>
              <td class="col-hide-sm mono">${esc(formatDate(k.createdAt, false))}</td>
              <td class="col-hide-md mono">${esc(k.lastUsedAt ? timeAgo(k.lastUsedAt) : 'Never')}</td>
              <td class="cell-actions"><form method="post" action="/settings/api-keys/${esc(k.id)}/revoke" data-confirm="Revoke the API key ${esc(k.name)}? Requests with this key stop working right away.">${csrfField(ctx.csrf)}<button class="btn btn-ghost btn-sm btn-danger" type="submit">${icon('trash')} Revoke</button></form></td>
            </tr>`
          )
          .join('')}</tbody>
      </table></div>`;
  }

  return `${flash}
    ${panel({ title: '01 / Your API keys', tag: `${keys.length} active`, body: listBody, className: 'panel--table' })}
    <div class="grid grid--2">
      ${panel({
        title: '02 / Create API key',
        body: `<form class="form" method="post" action="/settings/api-keys" novalidate>
            ${csrfField(ctx.csrf)}
            ${field({ label: 'Key name', name: 'name', required: true, maxlength: 60, placeholder: 'Monitoring script', error: errors.name || '', autocomplete: 'off' })}
            <div class="form-actions"><button class="btn btn-primary" type="submit">${icon('plus')} Create key</button></div>
          </form>
          <p class="panel-note">${icon('info')} Treat a key like a password. Do not put it in public code.</p>`,
      })}
      ${panel({
        title: '03 / API endpoints',
        tag: 'Read-only',
        body: `<p class="api-hint">Send the key as a bearer token:</p>
          <code class="inline-code api-code">Authorization: Bearer &lt;key&gt;</code>
          <ul class="endpoint-list">
            <li><span class="method">GET</span><code>/api/v1/me</code><span>Your profile, role and permissions</span></li>
            <li><span class="method">GET</span><code>/api/v1/activity</code><span>Your own recent activity</span></li>
          </ul>
          <p class="panel-note">${icon('info')} Server management endpoints come with Vxwings. The API is read-only for now.</p>`,
      })}
    </div>`;
}

function activityTab(ctx, { entries }) {
  return panel({
    title: '01 / Your activity',
    tag: 'Last 50 actions',
    body: auditList(entries, { showActor: false }),
  });
}

function settingsPage(ctx, { tab = 'profile', data = {} }) {
  const current = ['profile', 'password', 'api', 'activity'].includes(tab) ? tab : 'profile';
  let content;
  if (current === 'password') content = passwordTab(ctx, data);
  else if (current === 'api') content = apiTab(ctx, data);
  else if (current === 'activity') content = activityTab(ctx, data);
  else content = profileTab(ctx, data);

  const subtitles = {
    profile: 'Your name, e-mail address and account details.',
    password: 'Change the password you sign in with.',
    api: 'Keys for the read-only VxPanel API. Each key belongs to your account.',
    activity: 'Your own actions in the panel.',
  };

  return renderApp(ctx, {
    title: 'Settings',
    kicker: '06 / Workspace',
    heading: 'Settings',
    sub: subtitles[current],
    active: 'settings',
    crumbs: ['Settings', current === 'api' ? 'API keys' : current[0].toUpperCase() + current.slice(1)],
    body: `${settingsTabs(current)}<div class="tab-panel">${content}</div>`,
  });
}

module.exports = { settingsPage };
