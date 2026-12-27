'use strict';

/**
 * Console preview content. Every sample line says that it is a sample and that
 * no server is connected. The boot text belongs to the `vxpanel --help` and
 * `vxpanel --version` easter egg in the browser-side preview command line.
 */

function clock(totalSeconds) {
  const wrapped = ((totalSeconds % 86400) + 86400) % 86400;
  const hh = String(Math.floor(wrapped / 3600)).padStart(2, '0');
  const mm = String(Math.floor((wrapped % 3600) / 60)).padStart(2, '0');
  const ss = String(wrapped % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function sampleConsoleLines(server) {
  const id = String(server && server.id ? server.id : 'demo');
  let seed = 0;
  for (let i = 0; i < id.length; i += 1) seed += id.charCodeAt(i);
  const start = 14 * 3600 + 2 * 60 + (seed % 50);
  const at = (seconds) => clock(start + seconds);
  return [
    { ts: at(0), level: 'info', src: '[vxpanel]', text: 'Console preview. No server is connected.' },
    { ts: at(4), level: 'info', src: '[vxpanel]', text: 'The live console arrives with Vxwings.' },
    { ts: at(9), level: 'warn', src: '[sample]', text: 'Example warning: no node assigned to this server (sample line, not a real event).' },
    { ts: at(15), level: 'info', src: '[vxpanel]', text: 'Commands to the server stay disabled until a server is connected.' },
    { ts: at(22), level: 'error', src: '[sample]', text: 'Example error: connection refused by node (sample line, not a real event).' },
    { ts: at(30), level: 'info', src: '[vxpanel]', text: 'Type vxpanel --help in the preview command line below.' },
  ];
}

function bootLines(version) {
  const v = String(version || '0.0.0');
  return [
    { level: 'info', src: '[vxpanel]', text: `VxPanel v${v} · boot log` },
    { level: 'info', src: '[vxpanel]', text: 'panel interface      ready' },
    { level: 'info', src: '[vxpanel]', text: 'accounts + roles     ready' },
    { level: 'info', src: '[vxpanel]', text: 'team permissions     ready' },
    { level: 'warn', src: '[vxpanel]', text: 'Vxwings node daemon  not built' },
    { level: 'warn', src: '[vxpanel]', text: 'live server console  not connected' },
    { level: 'info', src: '[vxpanel]', text: 'Easter egg found. Hello from Vxlancity and xTobiiLive.' },
    { level: 'info', src: '[vxpanel]', text: 'Commands: vxpanel --help · vxpanel --version' },
  ];
}

function versionLines(version) {
  const v = String(version || '0.0.0');
  return [{ level: 'info', src: '[vxpanel]', text: `VxPanel v${v} · VxPanel License 1.0 · Made by Vxlancity and xTobiiLive` }];
}

function unknownCommandLine(command) {
  const cmd = String(command || '').trim();
  return {
    level: 'warn',
    src: '[vxpanel]',
    text: `No server is connected. "${cmd}" was not sent. Type vxpanel --help for the preview commands.`,
  };
}

module.exports = { sampleConsoleLines, bootLines, versionLines, unknownCommandLine };
