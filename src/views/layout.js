'use strict';

const { esc, icon, iconSprite, initials, csrfField, flashMessages } = require('./ui');

const NAV = [
  {
    group: 'Panel',
    items: [
      { href: '/', label: 'Dashboard', num: '01', icon: 'dashboard', active: 'dashboard', perm: 'dashboard.view' },
      { href: '/servers', label: 'Servers', num: '02', icon: 'server', active: 'servers', perm: 'servers.view' },
    ],
  },
  {
    group: 'Workspace',
    items: [
      { href: '/users', label: 'Users', num: '03', icon: 'users', active: 'users', perm: 'users.view' },
      { href: '/roles', label: 'Roles', num: '04', icon: 'shield', active: 'roles', perm: 'roles.view' },
      { href: '/team', label: 'Team', num: '05', icon: 'team', active: 'team', perm: 'team.view' },
      { href: '/settings', label: 'Settings', num: '06', icon: 'settings', active: 'settings', perm: null },
    ],
  },
  {
    group: 'Administration',
    items: [
      { href: '/admin', label: 'Admin overview', num: '07', icon: 'grid', active: 'admin', perm: 'admin.view' },
      { href: '/admin/users', label: 'User management', num: '08', icon: 'users', active: 'admin-users', perm: 'users.view' },
      { href: '/admin/roles', label: 'Role management', num: '09', icon: 'shield', active: 'admin-roles', perm: 'roles.view' },
      { href: '/admin/system', label: 'System status', num: '10', icon: 'cpu', active: 'admin-system', perm: 'admin.system' },
      { href: '/admin/audit', label: 'Activity log', num: '11', icon: 'activity', active: 'admin-audit', perm: 'audit.view' },
    ],
  },
];

function head(title, description = 'VxPanel – self-hosted game server panel') {
  return `<meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · VxPanel</title>
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="#0e1112">
  <meta name="robots" content="noindex, nofollow">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/assets/img/favicon-32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png" sizes="180x180">
  <link rel="stylesheet" href="/assets/css/app.css">`;
}

function brand(version) {
  return `<a class="brand" href="/" aria-label="VxPanel – dashboard">
    <img src="/assets/img/logo-mark.svg" width="28" height="28" alt="">
    <span>VxPanel</span>
    <span class="brand-ver">v${esc(version)}</span>
  </a>`;
}

function watermark(extraClass = '') {
  return `<a class="watermark ${extraClass}" href="https://github.com/Vxlancity" target="_blank" rel="noopener noreferrer">Made By Vxlancity ${icon('arrow-up-right')}</a>`;
}

function renderApp(ctx, { title, kicker, heading, sub = '', active = '', actions = '', body, crumbs = [] }) {
  const { user, role, can, csrf, config, query } = ctx;
  const activeList = Array.isArray(active) ? active : [active];

  const nav = NAV.map((group) => {
    const items = group.items.filter((item) => !item.perm || can(item.perm));
    if (items.length === 0) return '';
    return `<div class="nav-group">
      <p class="nav-label">${esc(group.group)}</p>
      ${items
        .map((item) => {
          const isActive = activeList.includes(item.active);
          return `<a class="nav-item${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>
            ${icon(item.icon)}<span class="nav-text">${esc(item.label)}</span><span class="nav-num">${esc(item.num)}</span>
          </a>`;
        })
        .join('')}
    </div>`;
  }).join('');

  const crumbHtml = ['<span>VxPanel</span>', ...crumbs.map((c) => (typeof c === 'string' ? `<span>${esc(c)}</span>` : `<a href="${esc(c.href)}">${esc(c.label)}</a>`)), `<span class="crumb-current">${esc(title)}</span>`].join('<span class="crumb-sep" aria-hidden="true">/</span>');

  const actionsHtml = actions ? `<div class="page-actions">${actions}</div>` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${head(title)}
</head>
<body class="app-body">
  <a class="skip-link" href="#main">Skip to content</a>
  ${iconSprite()}
  <div class="shell">
    <aside class="sidebar" id="sidebar" aria-label="Panel navigation">
      <div class="sidebar-head">${brand(config.version)}</div>
      <nav class="side-nav">
        ${nav}
      </nav>
      <div class="sidebar-foot">
        <a class="user-card" href="/settings">
          <span class="avatar" aria-hidden="true">${esc(initials(user.name))}</span>
          <span class="user-card-text">
            <strong>${esc(user.name)}</strong>
            <span>${esc(role.name)}</span>
          </span>
        </a>
        <form method="post" action="/logout" class="logout-form">
          ${csrfField(csrf)}
          <button class="nav-item nav-logout" type="submit">${icon('logout')}<span class="nav-text">Sign out</span></button>
        </form>
        ${watermark('watermark--side')}
      </div>
    </aside>
    <div class="sidebar-scrim" data-sidebar-close></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" type="button" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false" data-sidebar-toggle>${icon('menu')}</button>
        <nav class="crumbs" aria-label="Breadcrumb">${crumbHtml}</nav>
        <div class="topbar-right">
          <span class="pill pill--live"><span class="status-dot" aria-hidden="true"></span><span>Panel online</span></span>
          <a class="top-user" href="/settings" aria-label="Your profile">${esc(initials(user.name))}</a>
        </div>
      </header>
      <main id="main" class="content" tabindex="-1">
        <header class="page-head">
          <div class="page-head-text">
            <p class="kicker">${esc(kicker)}</p>
            <h1>${esc(heading)}</h1>
            ${sub ? `<p class="page-sub">${esc(sub)}</p>` : ''}
          </div>
          ${actionsHtml}
        </header>
        ${flashMessages(query)}
        ${body}
        <footer class="content-foot">
          <span>© 2026 Vxlancity · VxPanel v${esc(config.version)} · <a href="https://github.com/Vxlancity/VxPanel-Website/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">VxPanel License 1.0</a></span>
          ${watermark()}
        </footer>
      </main>
    </div>
  </div>
  <script src="/assets/js/app.js" defer></script>
</body>
</html>`;
}

function renderAuth(ctx, { title, kicker, heading, sub = '', body, asideTitle = 'One panel.<br><span class="dim">Every game server</span><span class="accent-dot">.</span>', asideText = '' }) {
  const { config, query } = ctx;
  const lead =
    asideText ||
    'VxPanel is a free, self-hosted control panel for game servers. Accounts, roles and team permissions work today. Server management comes with Vxwings, step by step.';

  const points = [
    ['01', 'Accounts and sign-in', 'Real logins with hashed passwords and secure session cookies.'],
    ['02', 'Roles and team rights', 'Owner, Admin, Moderator, Support, Member and custom roles.'],
    ['03', 'Server management', 'The server pages are a preview. Vxwings is not built yet.'],
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${head(title, 'Sign in to your VxPanel.')}
</head>
<body class="auth-body">
  <a class="skip-link" href="#auth-form">Skip to form</a>
  ${iconSprite()}
  <main class="auth-shell">
    <section class="auth-brand" aria-label="About VxPanel">
      <div class="auth-grid" aria-hidden="true"></div>
      <div class="auth-brand-top">${brand(config.version)}</div>
      <div class="auth-brand-main">
        <p class="kicker">Self-hosted game panel</p>
        <h1 class="auth-title">${asideTitle}</h1>
        <p class="lead">${esc(lead)}</p>
        <ol class="auth-points">
          ${points
            .map(
              ([num, name, text]) => `<li><span class="auth-num" aria-hidden="true">${num}</span><div><strong>${esc(name)}</strong><span>${esc(text)}</span></div></li>`
            )
            .join('')}
        </ol>
      </div>
      <div class="auth-brand-foot">
        <span>© 2026 Vxlancity · VxPanel License 1.0</span>
        ${watermark()}
      </div>
    </section>

    <section class="auth-form-side">
      <div class="auth-card" id="auth-form">
        <p class="kicker">${esc(kicker)}</p>
        <h2 class="auth-card-title">${esc(heading)}<span class="accent-dot">.</span></h2>
        ${sub ? `<p class="auth-sub">${esc(sub)}</p>` : ''}
        ${flashMessages(query)}
        ${body}
      </div>
      <p class="auth-footnote"><span class="status-dot" aria-hidden="true"></span> Panel interface · Server management is coming soon</p>
    </section>
  </main>
  <script src="/assets/js/app.js" defer></script>
</body>
</html>`;
}

module.exports = { renderApp, renderAuth, NAV, head };
