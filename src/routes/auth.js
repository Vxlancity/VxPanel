'use strict';

const { ah, requireAuth } = require('../guards');
const { loginPage, registerPage } = require('../views/auth');
const {
  verifyPassword,
  dummyHash,
  hashPassword,
  normalizeEmail,
  isValidEmail,
  validatePassword,
} = require('../security');
const { createSession, destroySession } = require('../session');
const { recordAudit } = require('../audit');

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ACCOUNT_MAX = 10;
const LOGIN_IP_MAX = 30;
const REGISTER_WINDOW_MS = 60 * 60 * 1000;
const REGISTER_IP_MAX = 10;

function renderLogin(ctx, res, status, values, error) {
  res.status(status).type('html').send(loginPage(ctx, { values, error }));
}

function renderRegister(ctx, res, status, values, errors = {}) {
  res.status(status).type('html').send(registerPage(ctx, { values, errors }));
}

function registerLogin(app, deps) {
  const { store, config, limiters, flash } = deps;

  app.get('/login', (req, res) => {
    const ctx = req.ctx;
    ctx.flash = flash;
    if (ctx.user) return res.redirect('/');
    return res.type('html').send(loginPage(ctx, {}));
  });

  app.post(
    '/login',
    ah(async (req, res) => {
      const ctx = req.ctx;
      ctx.flash = flash;
      const email = normalizeEmail(req.body.email);
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const values = { email };
      const ipKey = `ip:${ctx.ip}`;
      const accountKey = `acct:${ctx.ip}|${email}`;

      const ipState = limiters.loginIp.status(ipKey);
      const acctState = limiters.loginAccount.status(accountKey);
      if (ipState.blocked || acctState.blocked) {
        const retryMin = Math.ceil(Math.max(ipState.retryAfterSec, acctState.retryAfterSec) / 60);
        recordAudit(store, req, {
          action: 'auth.login_failed',
          actorName: 'Guest',
          actorEmail: email,
          targetType: 'account',
          targetLabel: email || '(no e-mail)',
          detail: 'Blocked by rate limit',
        });
        return renderLogin(ctx, res, 429, values, `Too many sign-in attempts. Wait about ${retryMin} minute${retryMin === 1 ? '' : 's'} and try again.`);
      }

      if (!email || !password) {
        return renderLogin(ctx, res, 422, values, 'Enter your e-mail address and password.');
      }

      limiters.loginIp.hit(ipKey);
      limiters.loginAccount.hit(accountKey);

      const user = store.userByEmail(email);
      if (!user) {
        // Same work as a real check, so timing does not reveal which e-mails exist.
        await verifyPassword(password, await dummyHash());
        recordAudit(store, req, {
          action: 'auth.login_failed',
          actorName: 'Guest',
          actorEmail: email,
          targetType: 'account',
          targetLabel: email,
          detail: 'Unknown e-mail address',
        });
        return renderLogin(ctx, res, 401, values, 'E-mail address or password is not correct.');
      }

      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) {
        recordAudit(store, req, {
          action: 'auth.login_failed',
          actorName: 'Guest',
          actorEmail: email,
          targetType: 'account',
          targetId: user.id,
          targetLabel: user.name,
          detail: 'Wrong password',
        });
        return renderLogin(ctx, res, 401, values, 'E-mail address or password is not correct.');
      }

      if (user.status !== 'active') {
        recordAudit(store, req, {
          action: 'auth.login_failed',
          actorName: user.name,
          actorEmail: user.email,
          actorId: user.id,
          targetType: 'account',
          targetId: user.id,
          targetLabel: user.name,
          detail: 'Account is suspended',
        });
        return renderLogin(ctx, res, 403, values, 'This account is suspended. Ask an owner or admin to activate it.');
      }

      // Success: new session, old session of this browser dropped (no fixation).
      limiters.loginAccount.reset(accountKey);
      if (ctx.session) {
        store.db.sessions = store.db.sessions.filter((s) => s.id !== ctx.session.id);
      }
      createSession(store, config, req, res, user.id);
      user.lastLoginAt = new Date().toISOString();
      store.save();
      recordAudit(store, req, {
        action: 'auth.login',
        actorId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        targetType: 'account',
        targetId: user.id,
        targetLabel: user.name,
      });
      return res.redirect('/');
    })
  );

  app.post('/logout', requireAuth, (req, res) => {
    const ctx = req.ctx;
    recordAudit(store, req, { action: 'auth.logout', targetType: 'account', targetId: ctx.user.id, targetLabel: ctx.user.name });
    destroySession(store, req, res, config, ctx.session);
    res.redirect('/login?ok=logged-out');
  });

  app.get('/register', (req, res) => {
    const ctx = req.ctx;
    ctx.flash = flash;
    if (!store.getSettings().allowRegistration) return res.redirect('/login?err=registration-disabled');
    if (ctx.user) return res.redirect('/');
    return res.type('html').send(registerPage(ctx, {}));
  });

  app.post(
    '/register',
    ah(async (req, res) => {
      const ctx = req.ctx;
      ctx.flash = flash;
      if (!store.getSettings().allowRegistration) return res.redirect('/login?err=registration-disabled');
      if (ctx.user) return res.redirect('/');

      const ipKey = `reg:${ctx.ip}`;
      const state = limiters.registerIp.hit(ipKey);
      if (state.count > REGISTER_IP_MAX) {
        return renderRegister(ctx, res, 429, {}, { name: '', email: '', password: 'Too many registrations from this address. Try again later.', password2: '' });
      }

      const name = String(req.body.name || '').trim();
      const email = normalizeEmail(req.body.email);
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const password2 = typeof req.body.password2 === 'string' ? req.body.password2 : '';
      const values = { name, email };
      const errors = {};

      if (name.length < 2 || name.length > 80) errors.name = 'Enter a name with 2 to 80 characters.';
      if (!isValidEmail(email)) errors.email = 'Enter a valid e-mail address.';
      else if (store.userByEmail(email)) errors.email = 'This e-mail address is already used by another account.';
      const pwError = validatePassword(password);
      if (pwError) errors.password = pwError;
      if (password !== password2) errors.password2 = 'The passwords do not match.';

      if (Object.keys(errors).length > 0) return renderRegister(ctx, res, 422, values, errors);

      const memberRole = store.memberRole();
      if (!memberRole) return renderRegister(ctx, res, 500, values, { name: '', email: '', password: 'The Member role is missing. Run setup or contact an owner.', password2: '' });

      const passwordHash = await hashPassword(password);
      const user = store.createUser({ name, email, passwordHash, roleId: memberRole.id, status: 'active' });
      user.lastLoginAt = new Date().toISOString();
      store.save();

      createSession(store, config, req, res, user.id);
      recordAudit(store, req, {
        action: 'auth.registered',
        actorId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        targetType: 'account',
        targetId: user.id,
        targetLabel: user.name,
        detail: 'Role: Member',
      });
      return res.redirect('/?ok=registered');
    })
  );
}

module.exports = {
  registerLogin,
  LOGIN_WINDOW_MS,
  LOGIN_ACCOUNT_MAX,
  LOGIN_IP_MAX,
  REGISTER_WINDOW_MS,
  REGISTER_IP_MAX,
};
