'use strict';

const { esc, icon, iconSprite, initials, csrfField, flashMessages } = require('./ui');
const { demoServers } = require('../demoServers');

/**
 * VxPanel navigation. The same list feeds the top bar (items marked `dock`),
 * the small-screen dock and the drawer menu. The login and register pages use
 * `renderAuth` below, which is intentionally kept exactly as it was.
 */
const NAV = [
  {
    group: 'Panel',
    tag: 'P',
    items: [
      { href: '/', label: 'Dashboard', num: '01', icon: 'dashboard', active: 'dashboard', perm: 'dashboard.view', dock: true },
      { href: '/servers', label: 'Servers', num: '02', icon: 'server', active: 'servers', perm: 'servers.view', dock: true },
    ],
  },
  {
    group: 'Workspace',
    tag: 'W',
    items: [
      { href: '/users', label: 'Users', num: '03', icon: 'users', active: 'users', perm: 'users.view', dock: true },
      { href: '/roles', label: 'Roles', num: '04', icon: 'shield', active: 'roles', perm: 'roles.view', dock: true },
      { href: '/team', label: 'Team', num: '05', icon: 'team', active: 'team', perm: 'team.view', dock: false },
      { href: '/settings', label: 'Settings', num: '06', icon: 'settings', active: 'settings', perm: null, dock: true },
    ],
  },
  {
    group: 'Administration',
    tag: 'A',
    items: [
      { href: '/admin', label: 'Admin overview', num: '07', icon: 'grid', active: 'admin', perm: 'admin.view', dock: false },
      { href: '/admin/users', label: 'User management', num: '08', icon: 'users', active: 'admin-users', perm: 'users.view', dock: false },
      { href: '/admin/roles', label: 'Role management', num: '09', icon: 'shield', active: 'admin-roles', perm: 'roles.view', dock: false },
      { href: '/admin/system', label: 'System status', num: '10', icon: 'cpu', active: 'admin-system', perm: 'admin.system', dock: false },
      { href: '/admin/update', label: 'Panel update', num: '', icon: 'rotate', active: 'admin-update', perm: 'admin.system', dock: false },
      { href: '/admin/audit', label: 'Activity log', num: '11', icon: 'activity', active: 'admin-audit', perm: 'audit.view', dock: false },
    ],
  },
];

function head(title, description = 'VxPanel – self-hosted game server panel') {
  return `<meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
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
  return `<span class="watermark ${extraClass}"><a href="https://github.com/Vxlancity" target="_blank" rel="noopener noreferrer">Made by Vxlancity ${icon('arrow-up-right')}</a><span>and xTobiiLive</span></span>`;
}

function buildCrumbs(title, crumbs) {
  const crumbParts = ['<span class="path-root">vxpanel</span>', ...crumbs.map((c) => (typeof c === 'string' ? `<span>${esc(c)}</span>` : `<a href="${esc(c.href)}">${esc(c.label)}</a>`))];
  const crumbKeys = ['vxpanel', ...crumbs.map((c) => (typeof c === 'string' ? c : c.label))];
  const titleKey = String(title).toLowerCase();
  const dupAt = crumbKeys.findIndex((key, i) => i > 0 && key.toLowerCase() === titleKey);
  if (dupAt > 0) {
    crumbParts.length = dupAt;
    crumbKeys.length = dupAt;
  }
  crumbParts.push(`<span class="crumb-current">${esc(title)}</span>`);
  return crumbParts.join('<span class="crumb-sep" aria-hidden="true">/</span>');
}

function buildPalette(ctx) {
  const { can } = ctx;
  const paletteItems = [];
  for (const group of NAV) {
    for (const item of group.items) {
      if (item.perm && !can(item.perm)) continue;
      paletteItems.push({ label: item.label, hint: `Page · ${group.group}`, href: item.href });
    }
  }
  if (can('servers.view')) {
    for (const server of demoServers()) {
      paletteItems.push({ label: server.name, hint: `Server preview · ${server.game}`, href: `/servers/${server.id}` });
    }
  }
  return JSON.stringify(paletteItems).replace(/</g, '\\u003c').replace(/-->/g, '--\\u003e');
}

function plateKickerText(kicker) {
  const km = /^(\d+)\s*\/\s*(.+)$/.exec(String(kicker).trim());
  return km ? km[2] : kicker;
}

function skeletonHtml() {
  return `<div class="route-skeleton" data-route-skeleton aria-hidden="true">
        <div class="sk-plate"><span class="sk sk-index"></span><span class="sk sk-title"></span><span class="sk sk-sub"></span></div>
        <div class="sk-row"><span class="sk sk-card"></span><span class="sk sk-card"></span><span class="sk sk-card"></span><span class="sk sk-card"></span></div>
        <div class="sk-row sk-row--2"><span class="sk sk-panel"></span><span class="sk sk-panel"></span></div>
      </div>`;
}

function plateHtml(kicker, heading, sub, crumbHtml, actions) {
  return `<header class="plate">
    <div class="plate-text">
      <nav class="path" aria-label="Breadcrumb">${crumbHtml}</nav>
      <p class="kicker">${esc(plateKickerText(kicker))}</p>
      <h1>${esc(heading)}</h1>
      ${sub ? `<p class="page-sub">${esc(sub)}</p>` : ''}
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </header>`;
}

function footerHtml(config) {
  return `<footer class="content-foot">
        <span>© 2026 Vxlancity · VxPanel v${esc(config.version)} · <a href="https://github.com/Vxlancity/VxPanel-Website/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">VxPanel License 1.0</a></span>
        ${watermark()}
      </footer>`;
}

function paletteHtml(paletteJson) {
  return `<div class="route-bar" aria-hidden="true"><span></span></div>
  <div class="palette" data-palette hidden>
    <div class="palette-scrim" data-palette-close></div>
    <div class="palette-box" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="palette-bar">
        ${icon('search')}
        <input class="palette-input" type="text" data-palette-input placeholder="Jump to a page or server…" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-label="Search pages and servers" aria-controls="palette-list" aria-expanded="true" aria-autocomplete="list">
        <button class="palette-esc mono" type="button" data-palette-close aria-label="Close search">Esc</button>
      </div>
      <ul class="palette-list" id="palette-list" data-palette-list role="listbox" aria-label="Results"></ul>
      <p class="palette-empty" data-palette-empty hidden>No page or server matches that search.</p>
      <p class="palette-foot mono"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></p>
    </div>
  </div>
  <script type="application/json" id="vx-palette-data">${paletteJson}</script>
  <script src="/assets/js/app.js" defer></script>`;
}

function renderApp(ctx, { title, kicker, heading, sub = '', active = '', actions = '', body, crumbs = [] }) {
  const { user, role, can, csrf, config, query } = ctx;
  const activeList = Array.isArray(active) ? active : [active];
  const adminActive = activeList.some((key) => String(key).startsWith('admin'));

  // Admin pages open the separate admin area with its own sidebar.
  if (adminActive) return renderAdmin(ctx, { title, kicker, heading, sub, active: activeList, actions, body, crumbs });

  // Drawer menu (small screens): full text menu with icons, no numbers.
  const drawerGroups = NAV.map((group) => {
    if (group.group === 'Administration') {
      // One entry opens the separate admin area; its pages live in the admin sidebar.
      if (!can('admin.view')) return '';
      return `<div class="rail-group">
      <p class="rail-cap mono">Administration</p>
      <a class="rail-item rail-item--admin" href="/admin">
        <span class="rail-ico">${icon('grid')}</span>
        <span class="rail-label">Admin</span>
      </a>
    </div>`;
    }
    const items = group.items.filter((item) => !item.perm || can(item.perm));
    if (items.length === 0) return '';
    return `<div class="rail-group">
      <p class="rail-cap mono">${esc(group.group)}</p>
      ${items
        .map((item) => {
          const isActive = activeList.includes(item.active);
          return `<a class="rail-item${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>
            <span class="rail-ico">${icon(item.icon)}</span>
            <span class="rail-label">${esc(item.label)}</span>
          </a>`;
        })
        .join('')}
    </div>`;
  }).join('');

  // Top bar: the main stops plus an Admin entry when the user may open it.
  const topItems = NAV.flatMap((group) => group.items).filter((item) => item.dock && (!item.perm || can(item.perm)));
  const topnav =
    topItems
      .map((item) => {
        const isActive = activeList.includes(item.active);
        return `<a class="topnav-item${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span></a>`;
      })
      .join('') +
    (can('admin.view') ? `<a class="topnav-item" href="/admin">${icon('grid')}<span>Admin</span></a>` : '');

  // The dock (small screens): the five main stops plus a button that opens the drawer.
  const dockItems = NAV.flatMap((group) => group.items).filter((item) => item.dock && (!item.perm || can(item.perm)));
  const dock = dockItems
    .map((item) => {
      const isActive = activeList.includes(item.active);
      return `<a class="dock-item${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>
        ${icon(item.icon)}<span>${esc(item.label)}</span>
      </a>`;
    })
    .join('');

  const crumbHtml = buildCrumbs(title, crumbs);
  const paletteJson = buildPalette(ctx);
  const plate = plateHtml(kicker, heading, sub, crumbHtml, actions);

  return `<!DOCTYPE html>
<html lang="en" class="app-html">
<head>
  ${head(title)}
</head>
<body class="app-body">
  <a class="skip-link" href="#main">Skip to content</a>
  ${iconSprite()}
  <header class="topbar">
    <div class="topbar-inner">
      <button class="topbar-burger" type="button" data-rail-toggle aria-controls="rail" aria-expanded="false" aria-label="Open or close the navigation">${icon('menu')}</button>
      <a class="topbar-brand" href="/" aria-label="VxPanel – dashboard">
        <img src="/assets/img/vx-mark.svg" width="30" height="30" alt="">
        <span class="topbar-brand-text"><strong>VxPanel</strong><span class="mono">v${esc(config.version)}</span></span>
      </a>
      <nav class="topnav" aria-label="Main navigation">${topnav}</nav>
      <div class="topbar-right">
        <button class="icon-btn palette-open" type="button" data-palette-open aria-label="Search pages and servers" title="Search (Ctrl+K)">${icon('search')}<kbd class="palette-kbd mono">Ctrl K</kbd></button>
        <span class="pill pill--live"><span class="status-dot" aria-hidden="true"></span><span>Panel online</span></span>
        <a class="user-chip" href="/settings" title="Your profile" aria-label="Your profile">
          <span class="avatar avatar--sm" aria-hidden="true">${esc(initials(user.name))}</span>
          <span class="user-chip-text"><strong>${esc(user.name)}</strong><span class="mono">${esc(role.name)}</span></span>
        </a>
      </div>
    </div>
  </header>
  <aside class="rail" id="rail" aria-label="Panel navigation">
    <div class="rail-top">
      <a class="rail-brand" href="/" aria-label="VxPanel – dashboard">
        <img src="/assets/img/vx-mark.svg" width="32" height="32" alt="">
        <span class="rail-brand-text"><strong>VxPanel</strong><span class="mono">panel v${esc(config.version)}</span></span>
      </a>
      <button class="rail-close" type="button" data-rail-toggle aria-controls="rail" aria-expanded="false" aria-label="Close the navigation">${icon('x')}</button>
    </div>
    <nav class="rail-nav" aria-label="Sections">
      ${drawerGroups}
    </nav>
    <div class="rail-foot">
      <a class="rail-user" href="/settings" title="Your profile">
        <span class="avatar" aria-hidden="true">${esc(initials(user.name))}</span>
        <span class="rail-user-text">
          <strong>${esc(user.name)}</strong>
          <span class="mono">${esc(role.name)}</span>
        </span>
      </a>
      <form method="post" action="/logout" class="rail-logout-form">
        ${csrfField(csrf)}
        <button class="rail-item rail-logout" type="submit" title="Sign out">${icon('logout')}<span class="rail-label">Sign out</span></button>
      </form>
      ${watermark('watermark--rail')}
    </div>
  </aside>
  <div class="rail-scrim" data-rail-close></div>
  <div class="main">
    <main id="main" class="content" tabindex="-1">
      ${skeletonHtml()}
      ${plate}
      ${flashMessages(query)}
      ${body}
      ${footerHtml(config)}
    </main>
  </div>
  <nav class="dock" aria-label="Quick navigation">
    ${dock}
    <button class="dock-item dock-menu" type="button" data-rail-toggle aria-controls="rail" aria-expanded="false" aria-label="Open the full menu">${icon('menu')}<span>Menu</span></button>
  </nav>
  ${paletteHtml(paletteJson)}
</body>
</html>`;
}

/**
 * Admin area: a separate sub-panel with its own sidebar. It lists only the
 * admin pages plus a way back to the normal panel. On small screens the
 * sidebar slides in from the left.
 */
function renderAdmin(ctx, { title, kicker, heading, sub = '', active = [], actions = '', body, crumbs = [] }) {
  const { user, role, can, csrf, config, query } = ctx;
  const activeList = Array.isArray(active) ? active : [active];
  const adminGroup = NAV.find((group) => group.group === 'Administration');
  const adminItems = adminGroup ? adminGroup.items.filter((item) => !item.perm || can(item.perm)) : [];
  const sideNav = adminItems
    .map((item) => {
      const isActive = activeList.includes(item.active);
      return `<a class="admin-nav-item${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span></a>`;
    })
    .join('');
  const crumbHtml = buildCrumbs(title, crumbs);
  const paletteJson = buildPalette(ctx);

  return `<!DOCTYPE html>
<html lang="en" class="app-html admin-html">
<head>
  ${head(title)}
</head>
<body class="app-body admin-body">
  <a class="skip-link" href="#main">Skip to content</a>
  ${iconSprite()}
  <div class="admin-scrim" data-admin-close></div>
  <aside class="admin-side" id="admin-nav" aria-label="Administration">
    <div class="admin-side-head">
      <a class="admin-brand" href="/admin" aria-label="VxPanel admin area">
        <img src="/assets/img/vx-mark.svg" width="32" height="32" alt="">
        <span class="admin-brand-text"><strong>VxPanel</strong><span class="mono">panel v${esc(config.version)}</span></span>
      </a>
      <button class="admin-close" type="button" data-admin-toggle aria-controls="admin-nav" aria-expanded="false" aria-label="Close the admin navigation">${icon('x')}</button>
    </div>
    <p class="admin-area-tag mono"><span class="status-dot" aria-hidden="true"></span><span>Admin area</span></p>
    <nav class="admin-nav" aria-label="Admin pages">${sideNav}</nav>
    <div class="admin-side-rest">
      <a class="admin-back" href="/">${icon('arrow-left')}<span>Back to panel</span></a>
      <div class="admin-side-foot">
        <a class="rail-user" href="/settings" title="Your profile">
          <span class="avatar" aria-hidden="true">${esc(initials(user.name))}</span>
          <span class="rail-user-text">
            <strong>${esc(user.name)}</strong>
            <span class="mono">${esc(role.name)}</span>
          </span>
        </a>
        <form method="post" action="/logout" class="rail-logout-form">
          ${csrfField(csrf)}
          <button class="rail-item rail-logout" type="submit" title="Sign out">${icon('logout')}<span class="rail-label">Sign out</span></button>
        </form>
        ${watermark('watermark--rail')}
      </div>
    </div>
  </aside>
  <div class="admin-main">
    <header class="admin-top">
      <button class="admin-burger" type="button" data-admin-toggle aria-controls="admin-nav" aria-expanded="false" aria-label="Open or close the admin navigation">${icon('menu')}</button>
      <span class="admin-top-area mono">Admin area</span>
      <button class="icon-btn admin-top-search" type="button" data-palette-open aria-label="Search pages and servers" title="Search (Ctrl+K)">${icon('search')}</button>
      <a class="admin-top-back" href="/">${icon('arrow-left')}<span>Back to panel</span></a>
    </header>
    <main id="main" class="content admin-content" tabindex="-1">
      ${skeletonHtml()}
      ${plateHtml(kicker, heading, sub, crumbHtml, actions)}
      ${flashMessages(query)}
      ${body}
      ${footerHtml(config)}
    </main>
  </div>
  ${paletteHtml(paletteJson)}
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
  <div class="gate">
    <div class="gate-grid" aria-hidden="true"></div>
    <div class="gate-word" aria-hidden="true">VxPanel</div>
    <header class="gate-top">
      ${brand(config.version)}
      <span class="pill pill--live"><span class="status-dot" aria-hidden="true"></span><span>Panel interface</span></span>
    </header>
    <main class="gate-main">
      <section class="gate-intro" aria-label="About VxPanel">
        <p class="kicker">Self-hosted game panel</p>
        <h1 class="gate-headline">${asideTitle}</h1>
        <p class="lead">${esc(lead)}</p>
        <ol class="auth-points">
          ${points
            .map(([num, name, text]) => `<li><span class="auth-num" aria-hidden="true">${num}</span><div><strong>${esc(name)}</strong><span>${esc(text)}</span></div></li>`)
            .join('')}
        </ol>
      </section>
      <div class="gate-side">
        <section class="gate-card" id="auth-form" aria-label="${esc(title)}">
          <p class="gate-bar mono"><span class="gate-bar-mark" aria-hidden="true"></span>${esc(kicker)}</p>
          <div class="gate-card-body">
            <h2 class="gate-title">${esc(heading)}<span class="accent-dot">.</span></h2>
            ${sub ? `<p class="gate-sub">${esc(sub)}</p>` : ''}
            ${flashMessages(query)}
            ${body}
          </div>
        </section>
        <p class="auth-footnote"><span class="status-dot" aria-hidden="true"></span> Panel interface · Server management is coming soon</p>
      </div>
    </main>
    <footer class="gate-foot">
      <span>© 2026 Vxlancity · VxPanel v${esc(config.version)} · <a href="https://github.com/Vxlancity/VxPanel-Website/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">VxPanel License 1.0</a></span>
      ${watermark()}
    </footer>
  </div>
  <script src="/assets/js/app.js" defer></script>
</body>
</html>`;
}

module.exports = { renderApp, renderAuth, NAV, head };
