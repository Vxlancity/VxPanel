'use strict';

/**
 * Sample servers for the interface preview. They are static, clearly marked
 * as samples and have nothing to do with real machines. Vxwings (the node
 * daemon that would run real servers) is not built yet.
 */
const DEMO_SERVERS = [
  {
    id: 'demo-survival',
    name: 'Survival SMP',
    game: 'Minecraft: Java Edition',
    software: 'Paper 1.21',
    location: 'Frankfurt, DE',
    memory: '6 GB',
    disk: '20 GB',
    slots: '40 slots',
  },
  {
    id: 'demo-cs2',
    name: 'CS2 Community',
    game: 'Counter-Strike 2',
    software: 'SteamCMD',
    location: 'Frankfurt, DE',
    memory: '4 GB',
    disk: '60 GB',
    slots: '24 slots',
  },
  {
    id: 'demo-valheim',
    name: 'Valheim World',
    game: 'Valheim',
    software: 'Dedicated server',
    location: 'Nuremberg, DE',
    memory: '8 GB',
    disk: '30 GB',
    slots: '10 slots',
  },
];

const SERVER_TABS = [
  { id: 'overview', label: 'Overview', icon: 'dashboard' },
  { id: 'console', label: 'Console', icon: 'terminal' },
  { id: 'files', label: 'Files', icon: 'folder' },
  { id: 'backups', label: 'Backups', icon: 'archive' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

function demoServers() {
  return DEMO_SERVERS;
}

function demoServer(id) {
  return DEMO_SERVERS.find((server) => server.id === id) || null;
}

module.exports = { demoServers, demoServer, SERVER_TABS };
