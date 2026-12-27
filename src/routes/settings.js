'use strict';

const { ah, requireAuth } = require('../guards');
const { settingsPage } = require('../views/settings');
const {
  hashPassword,
  verifyPassword,
  normalizeEmail,
  isValidEmail,
  validatePassword,
  randomToken,
  sha256,
} = require('../security');
const { recordAudit } = require('../audit');

const MAX_API_KEYS = 10;
const TABS = ['profile', 'password', 'api', 'activity'];

function registerSettings(app, deps) {
  const { store, flash } = deps;

  function render(req, res, status, tab, data = {}) {
    res.status(status).type('html').send(settingsPage(req.ctx, { tab, data }));
  }

  app.get('/settings', requireAuth, (req, res) => {
    const ctx = req.ctx;
    const tab = TABS.includes(req.query.tab) ? req.query.tab : 'profile';
    const data = {};
    if (tab === 'api') {
      data.keys = (ctx.user.apiKeys || [])
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      data.newKey = flash.take(typeof req.query.key === 'string' ? req.query.key : '');
    } else if (tab === 'activity') {
      data.entries = store.auditEntries({ actorId: ctx.user.id, limit: 50 }).entries;
    }
    return render(req, res, 200, tab, data);
  });

  app.post('/settings/profile', requireAuth, (req, res) => {
    const ctx = req.ctx;
    const user = ctx.user;
    const name = String(req.body.name || '').trim();
    const email = normalizeEmail(req.body.email);
    const errors = {};
    if (name.length < 2 || name.length > 80) errors.name = 'Enter a name with 2 to 80 characters.';
    if (!isValidEmail(email)) errors.email = 'Enter a valid e-mail address.';
    else {
      const existing = store.userByEmail(email);
      if (existing && existing.id !== user.id) errors.email = 'This e-mail address is already used by another account.';
    }
    if (Object.keys(errors).length > 0) {
      return render(req, res, 422, 'profile', { values: { name, email }, errors });
    }
    const changes = [];
    if (name !== user.name) {
      user.name = name;
      changes.push('Name changed');
    }
    if (email !== user.email) {
      user.email = email;
      changes.push('E-mail changed');
    }
    if (changes.length > 0) {
      user.updatedAt = new Date().toISOString();
      store.save();
      recordAudit(store, req, {
        action: 'profile.update',
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.name,
        detail: changes.join('; '),
      });
    }
    return res.redirect('/settings?ok=profile-updated');
  });

  app.post(
    '/settings/password',
    requireAuth,
    ah(async (req, res) => {
      const ctx = req.ctx;
      const user = ctx.user;
      const current = typeof req.body.current === 'string' ? req.body.current : '';
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const password2 = typeof req.body.password2 === 'string' ? req.body.password2 : '';
      const errors = {};
      if (!current) errors.current = 'Enter your current password.';
      const pwError = validatePassword(password);
      if (pwError) errors.password = pwError;
      if (password !== password2) errors.password2 = 'The new passwords do not match.';

      if (!errors.current) {
        const ok = await verifyPassword(current, user.passwordHash);
        if (!ok) errors.current = 'Your current password is not correct.';
      }
      if (!errors.password && !errors.current && current === password) {
        errors.password = 'Pick a new password that is different from your current one.';
      }
      if (Object.keys(errors).length > 0) {
        return render(req, res, 422, 'password', { errors });
      }

      user.passwordHash = await hashPassword(password);
      user.updatedAt = new Date().toISOString();
      store.revokeUserSessions(user.id, ctx.session.id);
      store.save();
      recordAudit(store, req, {
        action: 'password.change',
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.name,
        detail: 'Other sessions signed out',
      });
      return res.redirect('/settings?tab=password&ok=password-updated');
    })
  );

  app.post('/settings/api-keys', requireAuth, (req, res) => {
    const ctx = req.ctx;
    const user = ctx.user;
    const name = String(req.body.name || '').trim();
    const errors = {};
    if (name.length < 1 || name.length > 60) errors.name = 'Enter a name with 1 to 60 characters.';
    if ((user.apiKeys || []).length >= MAX_API_KEYS) errors.name = `You can have at most ${MAX_API_KEYS} active keys. Revoke one first.`;
    if (Object.keys(errors).length > 0) {
      return render(req, res, 422, 'api', {
        keys: (user.apiKeys || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
        newKey: null,
        errors,
      });
    }
    const raw = `vxp_${randomToken(32)}`;
    const record = {
      id: require('node:crypto').randomUUID(),
      name,
      prefix: raw.slice(0, 12),
      hash: sha256(raw),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    if (!Array.isArray(user.apiKeys)) user.apiKeys = [];
    user.apiKeys.push(record);
    store.save();
    recordAudit(store, req, {
      action: 'apikey.create',
      targetType: 'apikey',
      targetId: record.id,
      targetLabel: record.name,
      detail: `Prefix ${record.prefix}`,
    });
    const flashId = flash.set({ name: record.name, key: raw });
    return res.redirect(`/settings?tab=api&key=${encodeURIComponent(flashId)}`);
  });

  app.post('/settings/api-keys/:id/revoke', requireAuth, (req, res) => {
    const ctx = req.ctx;
    const user = ctx.user;
    const key = (user.apiKeys || []).find((k) => k.id === req.params.id);
    if (!key) return res.redirect('/settings?tab=api&err=not-found');
    user.apiKeys = user.apiKeys.filter((k) => k.id !== key.id);
    store.save();
    recordAudit(store, req, {
      action: 'apikey.revoke',
      targetType: 'apikey',
      targetId: key.id,
      targetLabel: key.name,
      detail: `Prefix ${key.prefix}`,
    });
    return res.redirect('/settings?tab=api&ok=apikey-revoked');
  });
}

module.exports = { registerSettings, MAX_API_KEYS };
