'use strict';

const { randomToken, sha256, hmac, safeEqual } = require('./security');
const { parseCookies, serializeCookie, appendCookie, clientIp } = require('./http');

const SESSION_COOKIE = 'vxpanel_session';
const CSRF_COOKIE = 'vx_csrf';

function shouldSecure(req, config) {
  if (config.cookieSecure === true) return true;
  if (config.cookieSecure === false) return false;
  return Boolean(req.secure);
}

function setSessionCookie(req, res, config, token, maxAgeSeconds) {
  appendCookie(
    res,
    serializeCookie(SESSION_COOKIE, token, {
      maxAge: maxAgeSeconds,
      secure: shouldSecure(req, config),
      httpOnly: true,
      sameSite: 'Lax',
    })
  );
}

function clearSessionCookie(req, res, config) {
  appendCookie(
    res,
    serializeCookie(SESSION_COOKIE, '', {
      maxAge: 0,
      secure: shouldSecure(req, config),
      httpOnly: true,
      sameSite: 'Lax',
    })
  );
}

function setCsrfCookie(req, res, config, value) {
  appendCookie(
    res,
    serializeCookie(CSRF_COOKIE, value, {
      maxAge: 12 * 60 * 60,
      secure: shouldSecure(req, config),
      httpOnly: true,
      sameSite: 'Lax',
    })
  );
}

function createSession(store, config, req, res, userId) {
  store.pruneSessions();
  const token = randomToken(32);
  const id = sha256(token); // only the hash is stored
  const now = Date.now();
  const session = {
    id,
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + config.sessionTtlMs).toISOString(),
    ip: clientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
  };
  store.sessions().push(session);
  store.save();
  setSessionCookie(req, res, config, token, Math.floor(config.sessionTtlMs / 1000));
  return { session, token };
}

function destroySession(store, req, res, config, session) {
  if (session) {
    store.db.sessions = store.db.sessions.filter((s) => s.id !== session.id);
    store.save();
  }
  clearSessionCookie(req, res, config);
}

function sessionCsrfToken(config, sessionId) {
  return hmac(config.sessionSecret, `csrf:session:${sessionId}`);
}

function anonCsrfToken(config) {
  const nonce = randomToken(18);
  return `${nonce}.${hmac(config.sessionSecret, `csrf:anon:${nonce}`)}`;
}

function isValidAnonCsrf(config, value) {
  if (typeof value !== 'string') return false;
  const dot = value.indexOf('.');
  if (dot <= 0) return false;
  const nonce = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  return safeEqual(sig, hmac(config.sessionSecret, `csrf:anon:${nonce}`));
}

/**
 * Load the session (if any) and build the request context.
 * Exported separately so the panel and tests share one code path.
 */
function contextMiddleware({ store, config }) {
  return function context(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    let session = null;
    let user = null;
    let role = null;

    if (token) {
      const sessionId = sha256(token);
      const candidate = store.sessionById(sessionId);
      if (candidate && new Date(candidate.expiresAt).getTime() > Date.now()) {
        const candidateUser = store.userById(candidate.userId);
        if (candidateUser && candidateUser.status === 'active') {
          session = candidate;
          user = candidateUser;
          role = store.roleById(user.roleId) || null;
          if (!role) {
            session = null;
            user = null;
          }
        }
      }
      if (!session) {
        // Stale or revoked cookie: remove it.
        clearSessionCookie(req, res, config);
        if (candidate) {
          store.db.sessions = store.db.sessions.filter((s) => s.id !== candidate.id);
          store.save();
        }
      }
    }

    let csrf;
    if (session) {
      csrf = sessionCsrfToken(config, session.id);
    } else {
      let anon = cookies[CSRF_COOKIE];
      if (!isValidAnonCsrf(config, anon)) {
        anon = anonCsrfToken(config);
        setCsrfCookie(req, res, config, anon);
      }
      csrf = anon;
    }

    const ctx = {
      req,
      res,
      config,
      version: config.version,
      cookies,
      session,
      user,
      role,
      csrf,
      query: req.query || {},
      settings: store.getSettings(),
      cookieSecure: shouldSecure(req, config),
      can(permission) {
        const { hasPermission } = require('./rbac');
        return Boolean(user && hasPermission(user, role, permission));
      },
      isOwner() {
        return Boolean(role && role.slug === 'owner');
      },
      ip: clientIp(req),
    };
    req.ctx = ctx;
    next();
  };
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  shouldSecure,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  sessionCsrfToken,
  anonCsrfToken,
  isValidAnonCsrf,
  contextMiddleware,
};
