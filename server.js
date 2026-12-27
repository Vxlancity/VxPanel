#!/usr/bin/env node
'use strict';

const { loadEnvFile, loadConfig } = require('./src/config');
const { Store } = require('./src/store');
const { createApp } = require('./src/app');

loadEnvFile();

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  console.error(`VxPanel: ${err.message}`);
  process.exit(1);
}

let store;
try {
  store = new Store(config.dataDir).load();
} catch (err) {
  console.error(`VxPanel: ${err.message}`);
  process.exit(1);
}

let app;
try {
  ({ app } = createApp({ config, store }));
} catch (err) {
  console.error(`VxPanel: could not build the app: ${err.message}`);
  process.exit(1);
}

const server = app.listen(config.port, config.host, () => {
  const shownHost = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  console.log(`VxPanel v${config.version} is running on http://${shownHost}:${config.port}`);
  if (config.secretGenerated) {
    console.warn('VxPanel: SESSION_SECRET is temporary (development only). Set a long random value in .env.');
  }
});

server.on('error', (err) => {
  console.error(`VxPanel: could not start the web server: ${err.message}`);
  process.exit(1);
});

function shutdown(signal) {
  console.log(`VxPanel: ${signal} received, shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
