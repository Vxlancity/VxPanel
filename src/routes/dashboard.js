'use strict';

const { requirePerm } = require('../guards');
const { dashboardPage } = require('../views/dashboard');

function registerDashboard(app, deps) {
  const { store, config } = deps;

  app.get('/', requirePerm('dashboard.view'), (req, res) => {
    const ctx = req.ctx;
    const canSeeAll = ctx.can('audit.view');
    const recent = store.auditEntries(canSeeAll ? { limit: 6 } : { limit: 6, actorId: ctx.user.id }).entries;
    const users = store.users();
    const now = Date.now();
    const sessions = store.sessions().filter((s) => new Date(s.expiresAt).getTime() > now).length;

    res.type('html').send(
      dashboardPage(ctx, {
        memberCount: users.length,
        activeCount: users.filter((u) => u.status === 'active').length,
        roleCount: store.roles().length,
        sessionCount: sessions,
        recent,
        uptimeSeconds: process.uptime(),
      })
    );
  });
}

module.exports = { registerDashboard };
