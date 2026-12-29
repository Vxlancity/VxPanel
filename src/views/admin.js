'use strict';

const { renderApp } = require('./layout');
const {
  esc,
  icon,
  panel,
  badge,
  statCard,
  auditList,
  soonBlock,
  csrfField,
  alertBox,
  emptyState,
  formatUptime,
  formatBytes,
  formatDate,
  timeAgo,
} = require('./ui');
const { ACTION_GROUPS, actionLabel, actionTone } = require('../auditFormat');
const { NIGHTLY_WARNING } = require('../updater');

function adminOverviewPage(ctx, { info, counts, recent }) {
  const { can } = ctx;
  const stats = `<div class="stat-grid">
    ${statCard({ label: 'Users', value: String(counts.users), note: `${counts.activeUsers} active · ${counts.suspendedUsers} suspended`, tag: 'Live', tagVariant: 'accent', iconName: 'users' })}
    ${statCard({ label: 'Roles', value: String(counts.roles), note: 'Built-in and custom', tag: 'Live', tagVariant: 'accent', iconName: 'shield' })}
    ${statCard({ label: 'Signed-in sessions', value: String(counts.sessions), note: 'Across all users', tag: 'Live', tagVariant: 'accent', iconName: 'key' })}
    ${statCard({ label: 'Audit events', value: String(counts.auditTotal), note: 'Stored panel actions', tag: 'Live', tagVariant: 'accent', iconName: 'activity' })}
  </div>`;

  const check = (ok, label, detail) =>
    `<li class="check-row"><span class="check-mark ${ok ? 'is-ok' : 'is-off'}">${icon(ok ? 'check' : 'x')}</span><div><strong>${esc(label)}</strong><span>${esc(detail)}</span></div>${badge(ok ? 'OK' : 'Not connected', ok ? 'accent' : 'muted')}</li>`;

  const systemStatus = panel({
    title: 'System status',
    tag: 'Live',
    tagVariant: 'accent',
    actions: can('admin.system') ? `<a class="link-arrow" href="/admin/system">System details ${icon('arrow')}</a>` : '',
    body: `<ul class="check-list">
        ${check(true, 'Panel runtime', `VxPanel v${info.version} on Node.js ${info.node} · up ${formatUptime(info.uptime)}`)}
        ${check(true, 'Data store', `Writable · ${formatBytes(info.dataBytes)} · ${info.dataFile}`)}
        ${check(true, 'Session and CSRF protection', 'Session cookies are httpOnly and SameSite. Forms use CSRF tokens.')}
        ${check(false, 'Vxwings node daemon', 'Not built yet. No servers or nodes are connected.')}
      </ul>`,
  });

  const quick = panel({
    title: 'Quick actions',
    body: `<div class="quick-grid">
        ${can('users.create') ? `<a class="quick-link" href="/users/new">${icon('plus')}<span><strong>New user</strong><span>Create a panel account</span></span></a>` : ''}
        ${can('roles.manage') ? `<a class="quick-link" href="/roles/new">${icon('shield')}<span><strong>New role</strong><span>Bundle permissions</span></span></a>` : ''}
        ${can('team.view') ? `<a class="quick-link" href="/team">${icon('team')}<span><strong>Team</strong><span>Change member roles</span></span></a>` : ''}
        ${can('audit.view') ? `<a class="quick-link" href="/admin/audit">${icon('activity')}<span><strong>Activity log</strong><span>All panel actions</span></span></a>` : ''}
        ${can('admin.system') ? `<a class="quick-link" href="/admin/update">${icon('rotate')}<span><strong>Panel update</strong><span>Check GitHub and update</span></span></a>` : ''}
      </div>`,
  });

  const body = `${stats}
    <div class="grid grid--2 grid--wide-left">${systemStatus}${quick}</div>
    ${panel({
      title: 'Recent activity',
      tag: 'Live',
      tagVariant: 'accent',
      actions: can('audit.view') ? `<a class="link-arrow" href="/admin/audit">Open activity log ${icon('arrow')}</a>` : '',
      body: auditList(recent),
    })}
    ${panel({
      title: 'Not built yet',
      tag: 'Vxwings',
      body: soonBlock({
        title: 'Server management and nodes are coming soon',
        text: 'Vxwings is the node daemon that will run game servers on your machines. It is not part of this release. Nothing on the server pages creates, starts, stops or connects a real server.',
        items: ['Node list and node health', 'Game server templates and installers', 'Server console, files, backups and live resources'],
      }),
    })}`;

  return renderApp(ctx, {
    title: 'Admin overview',
    kicker: 'Administration',
    heading: 'Admin overview',
    sub: 'Panel status, account totals and recent actions. All values here are real panel data.',
    active: 'admin',
    crumbs: [{ href: '/admin', label: 'Admin' }, 'Overview'],
    body,
  });
}

function cookieSecureLabel(mode, currentSecure) {
  if (mode === true) return 'Always on (COOKIE_SECURE=true)';
  if (mode === false) return 'Off (COOKIE_SECURE=false)';
  return currentSecure ? 'On (HTTPS detected, auto)' : 'Auto — turns on behind HTTPS';
}

function adminSystemPage(ctx, { info, settings, errors = {} }) {
  const { can } = ctx;
  const canSettings = can('settings.manage');

  const runtime = panel({
    title: 'Runtime',
    tag: 'Live',
    tagVariant: 'accent',
    body: `<dl class="kv">
        <div><dt>Panel version</dt><dd class="mono">v${esc(info.version)}</dd></div>
        <div><dt>Node.js</dt><dd class="mono">${esc(info.node)}</dd></div>
        <div><dt>Environment</dt><dd class="mono">${esc(info.env)}</dd></div>
        <div><dt>Listening on</dt><dd class="mono">${esc(info.host)}:${esc(info.port)}</dd></div>
        <div><dt>Uptime</dt><dd class="mono">${esc(formatUptime(info.uptime))}</dd></div>
        <div><dt>Process ID</dt><dd class="mono">${esc(info.pid)}</dd></div>
      </dl>`,
  });

  const host = panel({
    title: 'Host',
    body: `<dl class="kv">
        <div><dt>Operating system</dt><dd>${esc(info.osName)}</dd></div>
        <div><dt>Kernel</dt><dd class="mono">${esc(info.platform)} ${esc(info.arch)} · ${esc(info.release)}</dd></div>
        <div><dt>CPU cores</dt><dd class="mono">${esc(info.cpus)}</dd></div>
        <div><dt>Load average</dt><dd class="mono">${esc(info.loadavg)}</dd></div>
        <div><dt>Memory in use</dt><dd class="mono">${esc(formatBytes(info.totalmem - info.freemem))} of ${esc(formatBytes(info.totalmem))}</dd></div>
        <div><dt>Data file</dt><dd class="mono">${esc(info.dataFile)} <span class="dim">· ${esc(formatBytes(info.dataBytes))}</span></dd></div>
      </dl>
      <p class="panel-note">${icon('info')} Host values come from this panel process. Server and node values arrive with Vxwings.</p>`,
  });

  const security = panel({
    title: 'Security',
    body: `<ul class="check-list">
        <li class="check-row"><span class="check-mark is-ok">${icon('check')}</span><div><strong>Password hashing</strong><span>scrypt with a random salt per password</span></div>${badge('Active', 'accent')}</li>
        <li class="check-row"><span class="check-mark is-ok">${icon('check')}</span><div><strong>Session cookie</strong><span>httpOnly · SameSite=Lax · ${esc(cookieSecureLabel(info.cookieSecureMode, ctx.cookieSecure))}</span></div>${badge(ctx.cookieSecure ? 'Secure' : 'HTTP', ctx.cookieSecure ? 'accent' : 'warn')}</li>
        <li class="check-row"><span class="check-mark is-ok">${icon('check')}</span><div><strong>CSRF protection</strong><span>Every form sends a signed, session-bound token</span></div>${badge('Active', 'accent')}</li>
        <li class="check-row"><span class="check-mark is-ok">${icon('check')}</span><div><strong>Login rate limit</strong><span>${esc(info.loginLimit)} attempts per ${esc(info.loginWindowMin)} minutes per IP and account</span></div>${badge('Active', 'accent')}</li>
        <li class="check-row"><span class="check-mark ${info.secretGenerated ? 'is-off' : 'is-ok'}">${icon(info.secretGenerated ? 'warning' : 'check')}</span><div><strong>Session secret</strong><span>${info.secretGenerated ? 'Temporary secret in memory. Set SESSION_SECRET in .env.' : 'Loaded from SESSION_SECRET in the environment'}</span></div>${badge(info.secretGenerated ? 'Temporary' : 'Set', info.secretGenerated ? 'warn' : 'accent')}</li>
      </ul>
      <p class="panel-note">${icon('info')} Sessions expire after ${esc(info.sessionTtlHours)} hours. Put the panel behind a reverse proxy with HTTPS for the Secure cookie flag.</p>`,
  });

  let settingsBody;
  if (canSettings) {
    settingsBody = `<form class="form form--wide" method="post" action="/admin/system/settings" novalidate>
        ${csrfField(ctx.csrf)}
        ${errors.settings ? alertBox('error', errors.settings) : ''}
        <label class="toggle">
          <input type="checkbox" name="allowRegistration" value="1"${settings.allowRegistration ? ' checked' : ''}>
          <span class="toggle-box" aria-hidden="true">${icon('check')}</span>
          <span class="toggle-text"><strong>Allow open registration</strong><span>When on, anyone who can reach the panel can create an account at /register. New accounts get the Member role. Keep this off on a public server unless you need it.</span></span>
        </label>
        <div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div>
      </form>`;
  } else {
    settingsBody = `<dl class="kv"><div><dt>Open registration</dt><dd>${settings.allowRegistration ? 'Enabled' : 'Disabled'}</dd></div></dl>${alertBox('info', 'You can see panel settings but not change them. This needs the “Change panel settings” permission.')}`;
  }

  const body = `<div class="grid grid--2">${runtime}${host}</div>
    ${security}
    ${panel({ title: 'Panel settings', tag: settings.allowRegistration ? 'Registration open' : 'Registration closed', tagVariant: settings.allowRegistration ? 'warn' : 'muted', body: settingsBody })}
    ${panel({
      title: 'Vxwings and service',
      tag: 'Coming soon',
      body: `<div class="grid grid--2 grid--inside">
          ${soonBlock({
            title: 'Vxwings node daemon is not built yet',
            text: 'Node health, game server processes and server resources will appear here when Vxwings exists. This release only contains the panel.',
          })}
          <dl class="kv">
            <div><dt>systemd service</dt><dd class="mono">vxpanel.service</dd></div>
            <div><dt>Panel code</dt><dd class="mono">${esc(info.panelRoot)}</dd></div>
            <div><dt>Reverse proxy</dt><dd>Use nginx, Caddy or another proxy in front of port ${esc(info.port)} for HTTPS.</dd></div>
          </dl>
        </div>`,
    })}`;

  return renderApp(ctx, {
    title: 'System status',
    kicker: 'Administration',
    heading: 'System status',
    sub: 'Real values from this panel process and host. Nothing here is simulated.',
    active: 'admin-system',
    crumbs: [{ href: '/admin', label: 'Admin' }, 'System status'],
    body,
  });
}

function adminAuditPage(ctx, { entries, total, group = '', q = '', page = 1, pages = 1 }) {
  const options = ACTION_GROUPS.map(
    (g) => `<option value="${esc(g.value)}"${g.value === group ? ' selected' : ''}>${esc(g.label)}</option>`
  ).join('');

  const filterForm = `<form class="toolbar-form" method="get" action="/admin/audit" role="search">
      <label class="sr-only" for="audit-group">Action group</label>
      <select class="input input--select input--sm" id="audit-group" name="group">${options}</select>
      <label class="sr-only" for="audit-search">Search activity</label>
      <span class="input-wrap">${icon('search')}<input class="input" id="audit-search" type="search" name="q" value="${esc(q)}" placeholder="Search user, action, target, IP" maxlength="80"></span>
      <button class="btn btn-ghost" type="submit">Filter</button>
      ${group || q ? `<a class="btn btn-ghost" href="/admin/audit">Clear</a>` : ''}
    </form>`;

  const pageHref = (p) => {
    const params = new URLSearchParams();
    if (group) params.set('group', group);
    if (q) params.set('q', q);
    if (p > 1) params.set('page', String(p));
    const s = params.toString();
    return `/admin/audit${s ? `?${s}` : ''}`;
  };

  const table = entries.length
    ? `<div class="table-wrap"><table class="table table--audit">
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target and detail</th><th class="col-hide-sm">IP</th></tr></thead>
        <tbody>${entries
          .map((entry) => {
            const tone = actionTone(entry.action);
            return `<tr>
              <td class="mono nowrap"><span title="${esc(formatDate(entry.at))}">${esc(timeAgo(entry.at))}</span></td>
              <td><strong>${esc(entry.actorName)}</strong>${entry.actorEmail ? `<span class="cell-sub mono">${esc(entry.actorEmail)}</span>` : ''}</td>
              <td><span class="feed-dot feed-dot--${tone}" aria-hidden="true"></span> ${esc(actionLabel(entry.action))}<span class="cell-sub mono">${esc(entry.action)}</span></td>
              <td>${entry.targetLabel ? `<strong>${esc(entry.targetLabel)}</strong>` : '<span class="dim">—</span>'}${entry.detail ? `<span class="cell-sub">${esc(entry.detail)}</span>` : ''}</td>
              <td class="col-hide-sm mono">${esc(entry.ip || '—')}</td>
            </tr>`;
          })
          .join('')}</tbody>
      </table></div>
      <nav class="pager" aria-label="Pages">
        ${page > 1 ? `<a class="btn btn-ghost btn-sm" href="${esc(pageHref(page - 1))}">Previous</a>` : ''}
        <span class="mono dim">Page ${page} of ${pages} · ${total} ${total === 1 ? 'entry' : 'entries'}</span>
        ${page < pages ? `<a class="btn btn-ghost btn-sm" href="${esc(pageHref(page + 1))}">Next</a>` : ''}
      </nav>`
    : emptyState({
        iconName: 'activity',
        title: 'No activity found',
        text: group || q ? 'No audit entries match this filter. Try another group or search.' : 'Panel actions appear here as soon as they happen.',
        action: group || q ? `<a class="btn btn-ghost" href="/admin/audit">Clear filter</a>` : '',
      });

  const body = panel({
    title: 'Audit log',
    tag: `${total} ${total === 1 ? 'entry' : 'entries'}`,
    actions: filterForm,
    body: table,
    className: 'panel--table',
  });

  return renderApp(ctx, {
    title: 'Activity log',
    kicker: 'Administration',
    heading: 'Activity log',
    sub: 'Every important panel action is recorded: sign-ins, account changes, roles and settings.',
    active: 'admin-audit',
    crumbs: [{ href: '/admin', label: 'Admin' }, 'Activity log'],
    body,
  });
}

function adminUpdatePage(ctx, { state, summary }) {
  const { query } = ctx;
  const err = query && query.err;
  const errText =
    err === 'busy'
      ? 'An update task is already running. Wait until it finishes.'
      : err === 'no-update'
        ? 'No newer version is known. Press “Check for updates” first.'
        : err === 'confirm'
          ? 'Confirm the update before it starts.'
          : err === 'channel'
            ? 'Unknown update channel. Use Stable or Nightly.'
            : err === 'confirm-channel'
              ? 'Confirm the Nightly warning before you switch the channel.'
              : '';
  const channel = summary.channel === 'nightly' ? 'nightly' : 'stable';

  const versionPanel = panel({
    title: 'Installed version',
    tag: 'Live',
    tagVariant: 'accent',
    body: `<dl class="kv">
        <div><dt>Installed version</dt><dd class="mono" data-update-installed>${esc(summary.installedLine)}</dd></div>
        <div><dt>Update channel</dt><dd class="mono" data-update-channel-value>${esc(summary.channelLabel)}</dd></div>
        <div><dt>Newest version on GitHub</dt><dd class="mono" data-update-latest>${esc(summary.latestLine)}</dd></div>
        <div><dt>Newest release</dt><dd class="mono" data-update-release>${esc(summary.releaseLine)}</dd></div>
        <div><dt>Update source</dt><dd class="mono">${esc(state.source)}</dd></div>
        <div><dt>Last check</dt><dd class="mono" data-update-checked>${esc(summary.checkedLine)}</dd></div>
      </dl>
      <p class="panel-note">${icon('info')} Stable reads the newest release tag in the public GitHub repository. Nightly reads the newest commit on main. The check never invents a version: if GitHub cannot be reached, the page says so.</p>`,
  });

  const channelForm = `<form class="update-channel-form" method="post" action="/admin/update/channel" data-update-channel-form data-nightly-warning="${esc(NIGHTLY_WARNING)}">
      ${csrfField(ctx.csrf)}
      <div class="update-channel-row">
        <span class="update-channel-caption mono">Update channel</span>
        <div class="segmented update-channel" role="group" aria-label="Update channel">
          <button class="seg-btn${channel === 'stable' ? ' is-active' : ''}" type="submit" name="channel" value="stable" data-update-channel="stable" aria-pressed="${channel === 'stable' ? 'true' : 'false'}">${icon('shield')} Stable</button>
          <button class="seg-btn${channel === 'nightly' ? ' is-active' : ''}" type="submit" name="channel" value="nightly" data-update-channel="nightly" aria-pressed="${channel === 'nightly' ? 'true' : 'false'}">${icon('activity')} Nightly</button>
        </div>
        <p class="update-channel-line">Channel: <strong data-update-channel-label>${esc(summary.channelLabel)}</strong></p>
      </div>
    </form>
    <div class="update-channel-warning" data-update-channel-hint${channel === 'nightly' ? '' : ' hidden'} role="alert">
      <span class="update-channel-warning-icon">${icon('warning')}</span>
      <div class="update-channel-warning-body">
        <strong>Nightly warning</strong>
        <p data-update-channel-hint-text>${esc(summary.channelNote)}</p>
      </div>
    </div>`;

  const checkForm = `<form method="post" action="/admin/update/check" data-update-check>${csrfField(ctx.csrf)}<button class="btn btn-ghost" type="submit" data-update-check-btn${summary.canCheck ? '' : ' disabled'}>${icon('rotate')} Check for updates</button></form>`;
  const applyForm = `<form method="post" action="/admin/update/apply" data-update-apply data-confirm="Install the newest VxPanel version for the selected channel now? The updater pulls the code from GitHub into the panel folder and runs npm install --omit=dev. Restart the panel afterwards.">${csrfField(ctx.csrf)}<input type="hidden" name="confirm" value="1"><button class="btn btn-primary" type="submit" data-update-apply-btn${summary.canApply ? '' : ' disabled'}>${icon('arrow')} Update now</button></form>`;

  const statusPanel = panel({
    title: 'Update status',
    tag: 'Live',
    tagVariant: 'accent',
    body: `<div class="update-status" data-updater data-status-url="/admin/update/status">
        ${channelForm}
        <div class="update-status-head">
          <span class="badge badge--${esc(summary.tone)} update-pill" data-update-pill>${esc(summary.statusLabel)}</span>
          <p class="update-message" data-update-message role="status" aria-live="polite">${esc(summary.message)}</p>
        </div>
        <div class="update-actions">${checkForm}${applyForm}</div>
        <p class="update-restart" data-update-restart${state.restartRequired ? '' : ' hidden'}>${icon('warning')}<span><strong>Restart required.</strong> <span data-update-restart-text>${esc(state.restartText || '')}</span> <code>${esc(state.restartCommand || 'sudo systemctl restart vxpanel')}</code>${state.previousCommit ? ` <span class="update-rollback">Previous commit: <code>${esc(state.previousCommit)}</code>. To roll back: <code>git checkout -B main ${esc(state.previousCommit)}</code></span>` : ''}</span></p>
      </div>`,
  });

  const logPanel = panel({
    title: 'Updater log',
    tag: 'Last run',
    body: `<pre class="update-log mono" data-update-log tabindex="0">${esc(summary.logText)}</pre>`,
  });

  const aboutPanel = panel({
    title: 'What the updater does',
    body: `<ol class="update-steps">
        <li><strong>Checks GitHub.</strong> Stable reads the newest release tag (for example v0.0.1); Nightly reads the newest commit and version on main.</li>
        <li><strong>Stops on local changes.</strong> The folder must be a clean git checkout on main. Otherwise the run fails and says why.</li>
        <li><strong>Installs the chosen channel.</strong> Stable checks out the release tag on main; Nightly fast-forwards main with git pull --ff-only. Then npm install --omit=dev.</li>
        <li><strong>Keeps your data.</strong> .env and data/db.json are ignored by git and are verified unchanged after the run.</li>
        <li><strong>Never restarts itself.</strong> When the update is in place, the panel says “Restart required” and shows the restart command.</li>
      </ol>`,
  });

  const body = `${errText ? alertBox('error', errText) : ''}
    <div class="grid grid--2 update-grid">${versionPanel}${statusPanel}</div>
    ${logPanel}
    ${aboutPanel}`;

  return renderApp(ctx, {
    title: 'Panel update',
    kicker: 'Administration',
    heading: 'Panel update',
    sub: 'Check GitHub for a newer VxPanel version and install it from here. Updates run in the background and show their status and log.',
    active: 'admin-update',
    crumbs: [{ href: '/admin', label: 'Admin' }, 'Panel update'],
    body,
  });
}

module.exports = { adminOverviewPage, adminSystemPage, adminAuditPage, adminUpdatePage };
