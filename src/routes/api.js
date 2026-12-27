'use strict';

const { sha256, safeEqual } = require('../security');
const { ALL_PERMISSIONS } = require('../rbac');

/**
 * Read-only JSON API authenticated with personal API keys:
 *   Authorization: Bearer vxp_...
 * Server management endpoints arrive with Vxwings.
 */
function registerApi(app, deps) {
  const { store, config } = deps;

  function apiAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
      return res.status(401).json({
        error: 'unauthorized',
        message: 'Send an API key as: Authorization: Bearer <key>',
      });
    }
    const hash = sha256(match[1]);
    let user = null;
    let key = null;
    for (const candidate of store.users()) {
      for (const k of candidate.apiKeys || []) {
        if (safeEqual(k.hash, hash)) {
          user = candidate;
          key = k;
        }
      }
    }
    if (!user || !key) return res.status(401).json({ error: 'unauthorized', message: 'API key is not valid.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'account_suspended', message: 'This account is suspended.' });

    // Store "last used" at most once per minute to keep writes low.
    const last = key.lastUsedAt ? new Date(key.lastUsedAt).getTime() : 0;
    if (Date.now() - last > 60 * 1000) {
      key.lastUsedAt = new Date().toISOString();
      store.save();
    }
    req.apiUser = user;
    req.apiKey = key;
    return next();
  }

  app.get('/api/v1/me', apiAuth, (req, res) => {
    const user = req.apiUser;
    const role = store.roleById(user.roleId);
    const perms = role ? role.permissions : [];
    res.json({
      panel: { name: 'VxPanel', version: config.version },
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        status: user.status,
        role: role ? { id: role.id, name: role.name, slug: role.slug } : null,
        permissions: perms,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
      },
      key: { name: req.apiKey.name, prefix: req.apiKey.prefix },
      note: 'Server management endpoints are not available yet. They arrive with Vxwings.',
    });
  });

  app.get('/api/v1/activity', apiAuth, (req, res) => {
    const { entries } = store.auditEntries({ actorId: req.apiUser.id, limit: 50 });
    res.json({
      entries: entries.map((entry) => ({
        id: entry.id,
        at: entry.at,
        action: entry.action,
        target: entry.targetLabel,
        detail: entry.detail,
        ip: entry.ip,
      })),
    });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not_found', message: 'This API endpoint does not exist.' });
  });
}

module.exports = { registerApi, ALL_PERMISSIONS };
