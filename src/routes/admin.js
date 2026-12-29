'use strict';

const fs = require('node:fs');
const os = require('node:os');
const { requirePerm } = require('../guards');
const { adminOverviewPage, adminSystemPage, adminAuditPage, adminUpdatePage } = require('../views/admin');
const { ACTION_GROUPS, matchesGroup } = require('../auditFormat');
const { recordAudit } = require('../audit');
const { createUpdater, describeState, normalizeChannel, CHANNEL_LABELS, BUSY_STATUSES } = require('../updater');
const { LOGIN_ACCOUNT_MAX, LOGIN_WINDOW_MS } = require('./auth');

const AUDIT_PAGE_SIZE = 25;

function osName() {
  try {
    const raw = fs.readFileSync('/etc/os-release', 'utf8');
    const match = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(raw);
    if (match) return match[1];
  } catch {
    // Not Linux or no os-release: fall back to the Node values.
  }
  return `${os.type()} ${os.release()}`;
}

function runtimeInfo(store, config) {
  let dataBytes = 0;
  try {
    dataBytes = fs.statSync(store.file).size;
  } catch {
    dataBytes = 0;
  }
  return {
    version: config.version,
    node: process.version,
    env: config.env,
    host: config.host,
    port: config.port,
    uptime: process.uptime(),
    pid: process.pid,
    osName: osName(),
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    cpus: os.cpus().length,
    loadavg: os
      .loadavg()
      .map((n) => n.toFixed(2))
      .join(' / '),
    totalmem: os.totalmem(),
    freemem: os.freemem(),
    dataFile: store.file,
    dataDir: store.dataDir,
    panelRoot: config.root,
    dataBytes,
    sessionTtlHours: Math.round(config.sessionTtlMs / 3600000),
    cookieSecureMode: config.cookieSecure,
    secretGenerated: config.secretGenerated,
    loginLimit: LOGIN_ACCOUNT_MAX,
    loginWindowMin: Math.round(LOGIN_WINDOW_MS / 60000),
  };
}

function registerAdmin(app, deps) {
  const { store, config } = deps;
  const storedChannel = () => normalizeChannel(store.getSettings().updateChannel);
  const updater = deps.updater || createUpdater({ root: config.root, version: config.version, channel: storedChannel() });
  const isBusy = () => BUSY_STATUSES.includes(updater.snapshot().status);
  const wantsJson = (req) => req.query.format === 'json' || String(req.get('accept') || '').includes('application/json');
  const updatePayload = () => {
    const state = updater.snapshot();
    return { ...state, summary: describeState(state) };
  };
  // Every update request works on the channel that is saved in the data file.
  const useStoredChannel = () => {
    if (!isBusy()) updater.setChannel(storedChannel());
    return storedChannel();
  };

  app.get('/admin', requirePerm('admin.view'), (req, res) => {
    const ctx = req.ctx;
    const users = store.users();
    const now = Date.now();
    const counts = {
      users: users.length,
      activeUsers: users.filter((u) => u.status === 'active').length,
      suspendedUsers: users.filter((u) => u.status === 'suspended').length,
      roles: store.roles().length,
      sessions: store.sessions().filter((s) => new Date(s.expiresAt).getTime() > now).length,
      auditTotal: store.db.audit.length,
    };
    const recent = store.auditEntries({ limit: 8 }).entries;
    res.type('html').send(adminOverviewPage(ctx, { info: runtimeInfo(store, config), counts, recent }));
  });

  app.get('/admin/system', requirePerm('admin.system'), (req, res) => {
    const ctx = req.ctx;
    res.type('html').send(
      adminSystemPage(ctx, { info: runtimeInfo(store, config), settings: store.getSettings(), errors: {} })
    );
  });

  app.post('/admin/system/settings', requirePerm('settings.manage'), (req, res) => {
    const ctx = req.ctx;
    const allowRegistration = req.body.allowRegistration === '1';
    const before = Boolean(store.getSettings().allowRegistration);
    if (allowRegistration !== before) {
      store.updateSettings({ allowRegistration });
      recordAudit(store, req, {
        action: 'settings.update',
        targetType: 'settings',
        targetLabel: 'Panel settings',
        detail: `Open registration: ${before ? 'on' : 'off'} → ${allowRegistration ? 'on' : 'off'}`,
      });
    }
    return res.redirect('/admin/system?ok=settings-updated');
  });

  app.get('/admin/update', requirePerm('admin.system'), (req, res) => {
    useStoredChannel();
    const state = updater.snapshot();
    res.type('html').send(adminUpdatePage(req.ctx, { state, summary: describeState(state) }));
  });

  app.get('/admin/update/status', requirePerm('admin.system'), (req, res) => {
    useStoredChannel();
    res.setHeader('Cache-Control', 'no-store');
    res.json(updatePayload());
  });

  app.post('/admin/update/channel', requirePerm('admin.system'), (req, res) => {
    const raw = typeof req.body.channel === 'string' ? req.body.channel.trim().toLowerCase() : '';
    if (!['stable', 'nightly'].includes(raw)) {
      if (wantsJson(req)) return res.status(400).json({ ok: false, error: 'Unknown update channel. Use stable or nightly.' });
      return res.redirect('/admin/update?err=channel');
    }
    if (isBusy()) {
      if (wantsJson(req)) return res.status(409).json({ ok: false, busy: true });
      return res.redirect('/admin/update?err=busy');
    }
    if (raw === 'nightly' && req.body.confirm !== '1') {
      const error = 'Confirm the Nightly warning before you switch the channel.';
      if (wantsJson(req)) return res.status(400).json({ ok: false, error });
      return res.redirect('/admin/update?err=confirm-channel');
    }
    const before = storedChannel();
    if (raw !== before) {
      store.updateSettings({ updateChannel: raw });
      recordAudit(store, req, {
        action: 'update.channel',
        targetType: 'panel',
        targetLabel: 'Panel update',
        detail: `Update channel: ${CHANNEL_LABELS[before]} → ${CHANNEL_LABELS[raw]}`,
      });
    }
    updater.setChannel(raw);
    if (wantsJson(req)) return res.json({ ok: true, state: updatePayload() });
    return res.redirect('/admin/update');
  });

  app.post('/admin/update/check', requirePerm('admin.system'), (req, res) => {
    if (isBusy()) {
      if (wantsJson(req)) return res.status(409).json({ ok: false, busy: true });
      return res.redirect('/admin/update?err=busy');
    }
    const channel = useStoredChannel();
    updater
      .check(channel)
      .then((result) => {
        const state = result.state;
        const detail = state.error
          ? `Check failed: ${state.error}`
          : state.updateAvailable
            ? `Update available on ${CHANNEL_LABELS[channel]}: v${state.latestVersion} (installed v${state.currentVersion})`
            : `Up to date on v${state.currentVersion} (${CHANNEL_LABELS[channel]})`;
        recordAudit(store, req, { action: 'update.check', targetType: 'panel', targetLabel: 'Panel update', detail });
      })
      .catch(() => {});
    if (wantsJson(req)) return res.status(202).json({ ok: true, state: updatePayload() });
    return res.redirect('/admin/update');
  });

  app.post('/admin/update/apply', requirePerm('admin.system'), (req, res) => {
    if (req.body.confirm !== '1') {
      if (wantsJson(req)) return res.status(400).json({ ok: false, error: 'Confirm the update before it starts.' });
      return res.redirect('/admin/update?err=confirm');
    }
    if (isBusy()) {
      if (wantsJson(req)) return res.status(409).json({ ok: false, busy: true });
      return res.redirect('/admin/update?err=busy');
    }
    const channel = useStoredChannel();
    if (updater.snapshot().updateAvailable !== true || updater.snapshot().checkedChannel !== channel) {
      const error = 'No newer version is known for this channel. Press “Check for updates” first.';
      if (wantsJson(req)) return res.status(409).json({ ok: false, error });
      return res.redirect('/admin/update?err=no-update');
    }
    updater
      .apply(channel)
      .then((result) => {
        const state = result.state;
        const detail =
          state.status === 'done'
            ? `Installed v${state.currentVersion} from ${CHANNEL_LABELS[channel]} (restart required)`
            : `Update failed: ${state.error}`;
        recordAudit(store, req, { action: 'update.apply', targetType: 'panel', targetLabel: 'Panel update', detail });
      })
      .catch(() => {});
    if (wantsJson(req)) return res.status(202).json({ ok: true, state: updatePayload() });
    return res.redirect('/admin/update');
  });

  app.get('/admin/audit', requirePerm('audit.view'), (req, res) => {
    const ctx = req.ctx;
    const groupValues = ACTION_GROUPS.map((g) => g.value);
    const group = groupValues.includes(req.query.group) ? req.query.group : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const all = store
      .auditEntries({ search: q, limit: Number.MAX_SAFE_INTEGER })
      .entries.filter((entry) => matchesGroup(entry.action, group));
    const total = all.length;
    const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
    const current = Math.min(page, pages);
    const entries = all.slice((current - 1) * AUDIT_PAGE_SIZE, current * AUDIT_PAGE_SIZE);
    res.type('html').send(adminAuditPage(ctx, { entries, total, group, q, page: current, pages }));
  });
}

module.exports = { registerAdmin, runtimeInfo };
