'use strict';

const { renderApp } = require('./layout');
const {
  esc,
  icon,
  panel,
  badge,
  statCard,
  emptyState,
  noticeBar,
  soonBlock,
  pageTabs,
} = require('./ui');
const { demoServers, demoServer, SERVER_TABS } = require('../demoServers');
const { serverSparkRow } = require('./charts');
const { sampleConsoleLines, bootLines, versionLines } = require('../consolePreview');

function logLine(line, ts = '') {
  const time = ts || line.ts || '';
  return `<p class="log-line log-line--${esc(line.level)}" data-level="${esc(line.level)}"><span class="log-ts">${esc(time)}</span><span class="log-level">${esc(line.level)}</span><span class="log-src">${esc(line.src)}</span><span class="log-msg">${esc(line.text)}</span></p>`;
}

function lineTemplate(id, lines) {
  const spans = lines
    .map((line) => `<span data-level="${esc(line.level)}" data-src="${esc(line.src)}" data-msg="${esc(line.text)}"></span>`)
    .join('');
  return `<template id="${esc(id)}">${spans}</template>`;
}

function serverMonogram(name) {
  return String(name)
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function serversPage(ctx) {
  const servers = demoServers();
  const cards = servers
    .map(
      (server) => `<article class="server-card">
        <div class="server-card-top">
          <span class="server-icon" aria-hidden="true">${esc(serverMonogram(server.name))}</span>
          <div class="server-card-title">
            <h3>${esc(server.name)}</h3>
            <p class="mono">${esc(server.game)} · ${esc(server.software)}</p>
          </div>
          ${badge('Sample', 'muted')}
        </div>
        <dl class="server-meta">
          <div><dt>Location</dt><dd>${esc(server.location)}</dd></div>
          <div><dt>Memory</dt><dd>${esc(server.memory)}</dd></div>
          <div><dt>Disk</dt><dd>${esc(server.disk)}</dd></div>
        </dl>
        <div class="server-card-sparks">
          <p class="spark-caption mono"><span class="status-dot status-dot--demo" aria-hidden="true"></span>Demo values · not measured</p>
          ${serverSparkRow(server, { compact: true })}
        </div>
        <div class="server-card-foot">
          <span class="status-inline"><span class="status-dot status-dot--off" aria-hidden="true"></span> Not connected</span>
          <a class="btn btn-ghost btn-sm" href="/servers/${esc(server.id)}">Open preview ${icon('arrow')}</a>
        </div>
      </article>`
    )
    .join('');

  const body = `
    ${noticeBar('Server management is coming soon. These cards are samples that show how the server list will look. No real server is connected to this panel.', 'Interface preview')}

    <section class="section-block">
      <div class="section-line">
        <h2 class="section-title">01 / Server list</h2>
        <span class="mono dim">${servers.length} samples · 0 live servers</span>
      </div>
      ${servers.length ? `<div class="server-grid">${cards}</div>` : emptyState({ art: 'servers', title: 'No servers yet', text: 'Server management arrives with Vxwings. As soon as a node is connected, your servers show up here.', action: `<button class="btn btn-ghost" type="button" disabled>${icon('plus')} New server</button>` })}
    </section>

    ${panel({
      title: '02 / What is missing',
      tag: 'Vxwings',
      body: soonBlock({
        title: 'Real servers need Vxwings',
        text: 'Vxwings is the node daemon that will run game servers on your machines. It is not built yet, so this panel cannot create, start or stop servers. Everything on the server pages is a preview.',
        items: [
          'Connect servers and nodes to the panel',
          'Live status, CPU, memory, disk and network values',
          'Power controls that really reach a server',
        ],
      }),
    })}`;

  return renderApp(ctx, {
    title: 'Servers',
    kicker: '02 / Servers',
    heading: 'Servers',
    sub: 'The server area is an interface preview. Real server management comes with Vxwings.',
    active: 'servers',
    crumbs: ['Servers'],
    actions: `<button class="btn btn-primary" type="button" disabled title="Server creation needs Vxwings">${icon('plus')} New server</button>`,
    body,
  });
}

function overviewTab(server) {
  const power = panel({
    title: 'Power controls',
    tag: 'Preview',
    body: `<div class="btn-row btn-row--disabled" aria-disabled="true">
        <button class="btn btn-primary" type="button" disabled>${icon('play')} Start</button>
        <button class="btn btn-ghost" type="button" disabled>${icon('rotate')} Restart</button>
        <button class="btn btn-ghost" type="button" disabled>${icon('stop')} Stop</button>
        <button class="btn btn-ghost btn-danger" type="button" disabled>${icon('power')} Kill</button>
      </div>
      <p class="panel-note">${icon('info')} Power buttons are disabled. Vxwings is not built yet, so there is no server to control.</p>`,
  });

  const connection = panel({
    title: 'Connection details',
    tag: 'Not connected',
    body: `<dl class="kv">
        <div><dt>Address</dt><dd class="mono">—</dd></div>
        <div><dt>Port</dt><dd class="mono">—</dd></div>
        <div><dt>State</dt><dd><span class="status-inline"><span class="status-dot status-dot--off" aria-hidden="true"></span> Not connected</span></dd></div>
      </dl>
      <p class="panel-note">${icon('info')} Address and port appear here when Vxwings runs this server. This is a sample entry.</p>`,
  });

  const missing = panel({
    title: 'What is missing',
    tag: 'Coming soon',
    body: soonBlock({
      title: 'Server overview is a preview',
      text: 'Live status, resources and connection details come from Vxwings. Nothing on this page is measured from a real machine.',
      items: ['Real status, uptime and resource use', 'Working power controls', 'Join address and port'],
    }),
  });

  return `<div class="stat-grid stat-grid--3">
      ${statCard({ label: 'Status', value: '—', note: 'Not connected', tag: 'Preview', tagVariant: 'muted', iconName: 'server' })}
      ${statCard({ label: 'CPU load', value: '—', note: 'No node data', tag: 'Preview', tagVariant: 'muted', iconName: 'cpu' })}
      ${statCard({ label: 'Memory', value: '—', note: `Allocated ${server.memory} when live`, tag: 'Preview', tagVariant: 'muted', iconName: 'activity' })}
    </div>
    ${panel({
      title: 'Demo resource curves',
      tag: 'Demo · not measured',
      tagVariant: 'muted',
      body: `${serverSparkRow(server)}
        <p class="panel-note">${icon('info')} Real CPU, memory and disk readings need a connected Vxwings node. Until then these calm curves are generated from the sample server data. They are not readings from a machine.</p>`,
    })}
    <div class="grid grid--2">${power}${connection}</div>
    ${missing}`;
}

function consoleTab(server, version) {
  const lines = sampleConsoleLines(server);
  return `<div class="console" data-console>
      <div class="console-bar">
        <span class="win-dots" aria-hidden="true"><span></span><span></span><span></span></span>
        <span class="console-title mono">vxpanel://console</span>
        ${badge('Preview', 'muted')}
      </div>
      <div class="console-tools">
        <label class="console-search" for="console-filter">${icon('search')}<span class="sr-only">Filter log lines</span>
          <input id="console-filter" type="search" placeholder="Search the log" autocomplete="off" data-console-search>
        </label>
        <div class="console-levels" role="group" aria-label="Log level filter">
          <button class="console-chip mono is-active" type="button" data-console-level="all" aria-pressed="true">All</button>
          <button class="console-chip console-chip--info mono" type="button" data-console-level="info" aria-pressed="false">Info</button>
          <button class="console-chip console-chip--warn mono" type="button" data-console-level="warn" aria-pressed="false">Warn</button>
          <button class="console-chip console-chip--error mono" type="button" data-console-level="error" aria-pressed="false">Error</button>
        </div>
      </div>
      <div class="console-body mono" data-console-body aria-label="Console preview" tabindex="0">
        ${lines.map((line) => logLine(line)).join('')}
        <p class="log-empty" data-console-empty hidden>No log lines match this filter.</p>
      </div>
      <form class="console-form" data-console-form action="#" method="get" autocomplete="off">
        <label class="sr-only" for="console-cmd">Preview command line</label>
        <span class="console-prompt mono" aria-hidden="true">&gt;</span>
        <input class="input input--mono" id="console-cmd" type="text" placeholder="Preview command line · type vxpanel --help" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="console-hint">
        <button class="btn btn-primary" type="submit" disabled title="No server is connected">Send</button>
      </form>
      <p class="console-hint" id="console-hint">${icon('info')} Preview command line: nothing is sent to a server. Use ↑ and ↓ for your command history. Type <code>vxpanel --help</code>.</p>
      ${lineTemplate('console-boot', bootLines(version))}
      ${lineTemplate('console-version', versionLines(version))}
    </div>
    ${panel({
      title: '01 / What is missing',
      tag: 'Coming soon',
      body: soonBlock({
        title: 'Live console is coming soon',
        text: 'Vxwings will stream server output here and will pass commands to the server. This view only shows how it will look. The lines above are samples, not server output.',
        items: ['Live output from the server', 'Send commands to the server', 'Command history'],
      }),
    })}`;
}

function filesTab() {
  return panel({
    title: '01 / Files',
    tag: 'Coming soon',
    body: `${emptyState({
      iconName: 'folder',
      title: 'File manager is coming soon',
      text: 'Browsing, editing and uploading server files needs a connected server and Vxwings. No files are shown because no server is connected.',
      action: `<button class="btn btn-ghost" type="button" disabled>${icon('plus')} New file</button>`,
    })}
    <div class="hairline"></div>
    ${soonBlock({
      title: 'Planned for the file manager',
      text: 'These tools arrive together with Vxwings.',
      items: ['Browse folders and edit config files', 'Upload and download files', 'Create, rename and delete entries'],
    })}`,
  });
}

function backupsTab() {
  return panel({
    title: '01 / Backups',
    tag: 'Coming soon',
    body: `${emptyState({
      iconName: 'archive',
      title: 'Backups are coming soon',
      text: 'Create, download and restore server backups needs a connected server and Vxwings. No backups exist because no server is connected.',
      action: `<button class="btn btn-ghost" type="button" disabled>${icon('plus')} Create backup</button>`,
    })}
    <div class="hairline"></div>
    ${soonBlock({
      title: 'Planned for backups',
      text: 'These tools arrive together with Vxwings.',
      items: ['Manual and scheduled backups', 'Download and restore', 'Keep a set number of backups per server'],
    })}`,
  });
}

function settingsTab(server) {
  const lock = `<p class="panel-note">${icon('info')} Server settings are read-only in the preview. Changing them needs a connected server and Vxwings.</p>`;
  const row = (label, value) => `<div class="field">
      <label class="field-label">${esc(label)}</label>
      <input class="input" type="text" value="${esc(value)}" disabled>
    </div>`;

  const body = `<div class="grid grid--2">
      ${panel({
        title: '01 / Server profile',
        tag: 'Preview',
        body: `${row('Server name', server.name)}
          ${row('Game', server.game)}
          ${row('Software', server.software)}
          ${row('Location', server.location)}`,
      })}
      ${panel({
        title: '02 / Limits',
        tag: 'Preview',
        body: `${row('Memory', server.memory)}
          ${row('Disk', server.disk)}
          ${row('Slots', server.slots)}
          ${lock}`,
      })}
    </div>
    ${panel({
      title: '03 / Dangerous actions',
      tag: 'Disabled',
      body: `<div class="btn-row btn-row--disabled" aria-disabled="true">
          <button class="btn btn-ghost" type="button" disabled>${icon('rotate')} Reinstall server</button>
          <button class="btn btn-ghost btn-danger" type="button" disabled>${icon('trash')} Delete server</button>
        </div>
        <p class="panel-note">${icon('info')} These actions stay disabled until Vxwings can carry them out safely. This sample server cannot be changed or deleted.</p>`,
    })}`;
  return body;
}

function serverDetailPage(ctx, server, tab) {
  const version = ctx.config.version;
  const activeTab = SERVER_TABS.some((t) => t.id === tab) ? tab : 'overview';
  const tabs = SERVER_TABS.map((t) => ({
    id: t.id,
    label: t.label,
    icon: t.icon,
    href: `/servers/${server.id}${t.id === 'overview' ? '' : `?tab=${t.id}`}`,
    tag: t.id === 'overview' ? '' : 'Preview',
  }));

  let content;
  if (activeTab === 'console') content = consoleTab(server, version);
  else if (activeTab === 'files') content = filesTab();
  else if (activeTab === 'backups') content = backupsTab();
  else if (activeTab === 'settings') content = settingsTab(server);
  else content = overviewTab(server);

  const head = `<section class="server-head panel">
    <div class="server-head-main">
      <span class="server-icon server-icon--lg" aria-hidden="true">${esc(serverMonogram(server.name))}</span>
      <div>
        <p class="kicker">Sample server · Interface preview</p>
        <h2 class="server-head-title">${esc(server.name)}</h2>
        <p class="server-head-sub mono">${esc(server.game)} · ${esc(server.software)} · ${esc(server.location)}</p>
      </div>
    </div>
    <div class="server-head-side">
      <span class="status-inline"><span class="status-dot status-dot--off" aria-hidden="true"></span> Not connected</span>
      ${badge('Preview', 'warn')}
    </div>
  </section>
  ${noticeBar('This is a sample server for the interface preview. Vxwings is not built yet, so nothing here talks to a real server.', 'Interface preview')}
  ${pageTabs(tabs, activeTab)}
  <div class="tab-panel">${content}</div>`;

  return renderApp(ctx, {
    title: server.name,
    kicker: '02 / Servers',
    heading: server.name,
    sub: 'Server detail with tabs. The server itself is a sample and not connected.',
    active: 'servers',
    crumbs: [{ href: '/servers', label: 'Servers' }, server.name],
    actions: `<a class="btn btn-ghost" href="/servers">${icon('arrow', 'icon-flip')} All servers</a>`,
    body: head,
  });
}

module.exports = { serversPage, serverDetailPage };
