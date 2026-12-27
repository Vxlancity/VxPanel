'use strict';

const { renderApp } = require('./layout');
const {
  icon,
  panel,
  statCard,
  auditList,
  soonBlock,
  emptyState,
  permissionChips,
  formatUptime,
  badge,
  esc,
} = require('./ui');

function dashboardPage(ctx, data) {
  const { user, role, can } = ctx;
  const { memberCount, activeCount, roleCount, sessionCount, recent, uptimeSeconds } = data;
  const firstName = String(user.name).split(/\s+/)[0] || user.name;

  const stats = `<div class="stat-grid">
    ${statCard({ label: 'Servers', value: '0', note: 'No nodes connected · Vxwings not built', tag: 'Preview', tagVariant: 'muted', iconName: 'server' })}
    ${statCard({ label: 'Team members', value: String(memberCount), note: `${activeCount} active ${activeCount === 1 ? 'account' : 'accounts'}`, tag: 'Live', tagVariant: 'accent', iconName: 'users' })}
    ${statCard({ label: 'Roles', value: String(roleCount), note: 'Built-in and custom roles', tag: 'Live', tagVariant: 'accent', iconName: 'shield' })}
    ${statCard({ label: 'Panel uptime', value: formatUptime(uptimeSeconds), note: `${sessionCount} signed-in ${sessionCount === 1 ? 'session' : 'sessions'}`, tag: 'Live', tagVariant: 'accent', iconName: 'activity' })}
  </div>`;

  const serverStatus = panel({
    title: '01 / Server status',
    tag: 'Not connected',
    body: `${emptyState({
      art: 'servers',
      title: 'No server is connected yet',
      text: 'As soon as Vxwings runs a node, your game servers show up here with a real status and live values.',
    })}
    <div class="hairline"></div>
    ${soonBlock({
      title: 'Server management is coming soon',
      text: 'Vxwings, the node daemon that runs game servers, is not built yet. No servers are connected to this panel and no power controls are active.',
      tag: 'Coming soon',
      items: [
        'Vxwings node daemon and node registration',
        'Create, start, stop and restart game servers',
        'Live server list with real status and uptime',
      ],
    })}
    <div class="btn-row btn-row--disabled" aria-disabled="true">
      <button class="btn btn-ghost" type="button" disabled>${icon('play')} Start</button>
      <button class="btn btn-ghost" type="button" disabled>${icon('rotate')} Restart</button>
      <button class="btn btn-ghost" type="button" disabled>${icon('stop')} Stop</button>
    </div>`,
  });

  const resourceRow = (label, value) => `<li class="res-row">
      <span class="res-label">${esc(label)}</span>
      <span class="res-bar" aria-hidden="true"><span class="res-bar-empty"></span></span>
      <span class="res-value mono">${esc(value)}</span>
      <span class="res-state">Not connected</span>
    </li>`;

  const resources = panel({
    title: '02 / Resources',
    tag: 'No node',
    body: `<ul class="res-list">
        ${resourceRow('CPU load', '—')}
        ${resourceRow('Memory', '—')}
        ${resourceRow('Disk', '—')}
        ${resourceRow('Network', '—')}
      </ul>
      <p class="panel-note">${icon('info')} Resource values come from a Vxwings node. Until a node is connected, these fields stay empty on purpose.</p>`,
  });

  const recentPanel = panel({
    title: '03 / Recent activity',
    tag: 'Live',
    tagVariant: 'accent',
    actions: can('audit.view') ? `<a class="link-arrow" href="/admin/audit">Open activity log ${icon('arrow')}</a>` : '',
    body: auditList(recent),
  });

  const accessPanel = panel({
    title: '04 / Your access',
    tag: role.name,
    tagVariant: role.slug === 'owner' ? 'accent' : 'muted',
    body: `<dl class="kv">
        <div><dt>Account</dt><dd>${esc(user.name)} <span class="dim">· ${esc(user.email)}</span></dd></div>
        <div><dt>Role</dt><dd>${badge(role.name, role.slug === 'owner' ? 'accent' : 'muted')}</dd></div>
        <div><dt>Permissions</dt><dd>${role.permissions.length} of ${require('../rbac').ALL_PERMISSIONS.length}</dd></div>
      </dl>
      <div class="perm-block">${permissionChips(role.permissions)}</div>
      <a class="link-arrow" href="/settings">Open your settings ${icon('arrow')}</a>`,
  });

  const body = `
    ${stats}
    <div class="grid grid--2">
      ${serverStatus}
      ${resources}
    </div>
    <div class="grid grid--2 grid--activity">
      ${recentPanel}
      ${accessPanel}
    </div>`;

  return renderApp(ctx, {
    title: 'Dashboard',
    kicker: '01 / Overview',
    heading: `Welcome back, ${firstName}`,
    sub: 'The account side of VxPanel is live. Server management is an interface preview until Vxwings is built.',
    active: 'dashboard',
    crumbs: ['Dashboard'],
    body,
  });
}

module.exports = { dashboardPage };
