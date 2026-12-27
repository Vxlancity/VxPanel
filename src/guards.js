'use strict';

const { errorPage } = require('./views/errors');
const { safeEqual } = require('./security');
const { CSRF_COOKIE, isValidAnonCsrf } = require('./session');

/** Async route wrapper: forwards rejected promises to the error handler. */
function ah(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** Send an HTML error page with the right status code. */
function sendError(req, res, status, { code, title, text, backHref, backLabel }) {
  res.status(status).type('html').send(errorPage(req.ctx, { code: code || String(status), title, text, backHref, backLabel }));
}

function notFound(req, res) {
  if (req.ctx && req.ctx.user) {
    return sendError(req, res, 404, {
      title: 'Page not found',
      text: 'This page does not exist. Check the address or go back to the dashboard.',
      backHref: '/',
      backLabel: 'Back to dashboard',
    });
  }
  return sendError(req, res, 404, {
    title: 'Page not found',
    text: 'This page does not exist. Go to the sign-in page to continue.',
    backHref: '/login',
    backLabel: 'Go to sign in',
  });
}

function forbidden(req, res) {
  return sendError(req, res, 403, {
    title: 'Access denied',
    text: 'Your role does not include the permission for this page or action. Ask an owner or admin if you need access.',
    backHref: '/',
    backLabel: 'Back to dashboard',
  });
}

function requireAuth(req, res, next) {
  if (!req.ctx.user) return res.redirect('/login');
  return next();
}

/** Require a signed-in user with a specific permission. */
function requirePerm(permission) {
  return function guard(req, res, next) {
    if (!req.ctx.user) return res.redirect('/login');
    if (!req.ctx.can(permission)) return forbidden(req, res);
    return next();
  };
}

/** Reject cross-site form posts. Runs after the context middleware. */
function csrfMiddleware(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.path.startsWith('/api/')) return next();
  const ctx = req.ctx;
  const sent = req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '';
  let ok = false;
  if (ctx.session && ctx.user) {
    ok = safeEqual(sent, ctx.csrf);
  } else {
    const cookie = ctx.cookies[CSRF_COOKIE];
    ok = Boolean(cookie) && isValidAnonCsrf(ctx.config, cookie) && safeEqual(sent, cookie);
  }
  if (!ok) {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'csrf_failed' });
    }
    req.ctx.flashError = 'csrf';
    return sendError(req, res, 403, {
      code: '403',
      title: 'Form expired',
      text: 'This form is no longer valid. Reload the page and try again. No change was saved.',
      backHref: ctx.user ? '/' : '/login',
      backLabel: ctx.user ? 'Back to dashboard' : 'Go to sign in',
    });
  }
  return next();
}

module.exports = { ah, sendError, notFound, forbidden, requireAuth, requirePerm, csrfMiddleware };
