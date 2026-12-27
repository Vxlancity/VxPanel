'use strict';

const path = require('node:path');
const express = require('express');
const { RateLimiter } = require('./rateLimit');
const { FlashStore } = require('./flash');
const { contextMiddleware } = require('./session');
const { csrfMiddleware, notFound, sendError } = require('./guards');
const { registerLogin, LOGIN_WINDOW_MS, LOGIN_ACCOUNT_MAX, LOGIN_IP_MAX, REGISTER_WINDOW_MS, REGISTER_IP_MAX } = require('./routes/auth');
const { registerDashboard } = require('./routes/dashboard');
const { registerServers } = require('./routes/servers');
const { registerUsers } = require('./routes/users');
const { registerRoles } = require('./routes/roles');
const { registerSettings } = require('./routes/settings');
const { registerAdmin } = require('./routes/admin');
const { registerApi } = require('./routes/api');

function securityHeaders(req, res, next) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
}

function createApp({ config, store, updater }) {
  if (!store.db) store.load();
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  const limiters = {
    loginAccount: new RateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_ACCOUNT_MAX, name: 'login-account' }),
    loginIp: new RateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_IP_MAX, name: 'login-ip' }),
    registerIp: new RateLimiter({ windowMs: REGISTER_WINDOW_MS, max: REGISTER_IP_MAX, name: 'register-ip' }),
  };
  const flash = new FlashStore();

  app.use(securityHeaders);
  app.use(
    '/assets',
    express.static(path.join(config.root, 'public'), {
      index: false,
      dotfiles: 'deny',
      fallthrough: true,
      maxAge: config.production ? '7d' : 0,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(contextMiddleware({ store, config }));
  app.use((req, res, next) => {
    req.ctx.flash = flash;
    next();
  });
  app.use(csrfMiddleware);

  const deps = { app, store, config, limiters, flash };
  if (updater) deps.updater = updater;
  registerApi(app, deps);
  registerLogin(app, deps);
  registerDashboard(app, deps);
  registerServers(app, deps);
  registerUsers(app, deps);
  registerRoles(app, deps);
  registerSettings(app, deps);
  registerAdmin(app, deps);

  app.use(notFound);

  // Error handler: log the error, show a clean page, never leak a stack trace.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err && Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error('VxPanel error:', err);
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) {
      res.status(status).json({ error: status === 400 ? 'bad_request' : 'server_error' });
      return;
    }
    const safe = req.ctx && req.ctx.user ? req.ctx : null;
    if (safe) req.ctx = safe;
    sendError(req, res, status === 400 ? 400 : 500, {
      title: status === 400 ? 'Bad request' : 'Something went wrong',
      text: status === 400 ? 'The request could not be processed. Check the input and try again.' : 'The panel hit an unexpected error. Nothing was changed. Try again in a moment.',
      backHref: req.ctx && req.ctx.user ? '/' : '/login',
      backLabel: req.ctx && req.ctx.user ? 'Back to dashboard' : 'Go to sign in',
    });
  });

  return { app, limiters, flash };
}

module.exports = { createApp };
