'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BUILTIN_ROLES, ALL_PERMISSIONS } = require('./rbac');

const AUDIT_LIMIT = 5000;

function emptyDb() {
  return {
    version: 1,
    settings: { allowRegistration: false },
    roles: [],
    users: [],
    sessions: [],
    audit: [],
  };
}

function seedBuiltinRoles(db) {
  const now = new Date().toISOString();
  for (const template of BUILTIN_ROLES) {
    if (!db.roles.some((role) => role.slug === template.slug)) {
      db.roles.push({
        id: template.id,
        slug: template.slug,
        name: template.name,
        rank: template.rank,
        builtin: true,
        description: template.description,
        permissions: [...template.permissions],
        createdAt: now,
        updatedAt: now,
      });
    }
  }
}

/**
 * Small JSON data store. The file is written atomically (temp file + rename)
 * so a crash never leaves a half-written database behind.
 *
 * The data lives in DATA_DIR/db.json and is never committed to git.
 */
class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'db.json');
    this.db = null;
  }

  load() {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    let db;
    let existed = false;
    try {
      db = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      existed = true;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        throw new Error(`Could not read the data file ${this.file}: ${err.message}`);
      }
      db = emptyDb();
    }
    db = { ...emptyDb(), ...db };
    db.settings = { allowRegistration: false, ...(db.settings || {}) };
    for (const key of ['roles', 'users', 'sessions', 'audit']) {
      if (!Array.isArray(db[key])) db[key] = [];
    }
    this.db = db;
    seedBuiltinRoles(db);
    if (!existed) {
      this.save();
    }
    return this;
  }

  save() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  // ---------- Settings ----------

  getSettings() {
    return this.db.settings;
  }

  updateSettings(patch) {
    Object.assign(this.db.settings, patch);
    this.save();
  }

  // ---------- Roles ----------

  roles() {
    return this.db.roles;
  }

  roleById(id) {
    return this.db.roles.find((role) => role.id === id) || null;
  }

  roleBySlug(slug) {
    return this.db.roles.find((role) => role.slug === slug) || null;
  }

  ownerRole() {
    return this.roleBySlug('owner');
  }

  memberRole() {
    return this.roleBySlug('member');
  }

  countUsersWithRole(roleId) {
    return this.db.users.filter((user) => user.roleId === roleId).length;
  }

  // ---------- Users ----------

  users() {
    return this.db.users;
  }

  userById(id) {
    return this.db.users.find((user) => user.id === id) || null;
  }

  userByEmail(email) {
    const value = String(email || '').trim().toLowerCase();
    return this.db.users.find((user) => user.email === value) || null;
  }

  activeOwnerCount() {
    const owner = this.ownerRole();
    if (!owner) return 0;
    return this.db.users.filter((user) => user.roleId === owner.id && user.status === 'active').length;
  }

  // ---------- Sessions ----------

  sessions() {
    return this.db.sessions;
  }

  sessionById(id) {
    return this.db.sessions.find((session) => session.id === id) || null;
  }

  pruneSessions() {
    const now = Date.now();
    const before = this.db.sessions.length;
    this.db.sessions = this.db.sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
    return before - this.db.sessions.length;
  }

  revokeUserSessions(userId, exceptSessionId = null) {
    const before = this.db.sessions.length;
    this.db.sessions = this.db.sessions.filter(
      (session) => session.userId !== userId || session.id === exceptSessionId
    );
    return before - this.db.sessions.length;
  }

  // ---------- Audit log ----------

  audit(entry) {
    const record = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      actorId: entry.actorId || null,
      actorName: entry.actorName || 'System',
      actorEmail: entry.actorEmail || '',
      action: entry.action,
      targetType: entry.targetType || '',
      targetId: entry.targetId || '',
      targetLabel: entry.targetLabel || '',
      detail: entry.detail || '',
      ip: entry.ip || '',
    };
    this.db.audit.push(record);
    if (this.db.audit.length > AUDIT_LIMIT) {
      this.db.audit.splice(0, this.db.audit.length - AUDIT_LIMIT);
    }
    return record;
  }

  /** Newest first. */
  auditEntries(filter = {}) {
    let list = this.db.audit.slice().reverse();
    if (filter.actorId) list = list.filter((entry) => entry.actorId === filter.actorId);
    if (filter.action) list = list.filter((entry) => entry.action === filter.action);
    if (filter.search) {
      const needle = filter.search.toLowerCase();
      list = list.filter((entry) =>
        [entry.actorName, entry.actorEmail, entry.action, entry.targetLabel, entry.detail, entry.ip]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      );
    }
    const limit = filter.limit || 50;
    return { total: list.length, entries: list.slice(0, limit) };
  }

  // ---------- Users: compatible helper for scripts ----------

  createUser({ name, email, passwordHash, roleId, status = 'active' }) {
    const now = new Date().toISOString();
    const user = {
      id: crypto.randomUUID(),
      name,
      email: String(email).trim().toLowerCase(),
      passwordHash,
      roleId,
      status,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      apiKeys: [],
    };
    this.db.users.push(user);
    this.save();
    return user;
  }
}

module.exports = { Store, emptyDb, AUDIT_LIMIT, ALL_PERMISSIONS };
