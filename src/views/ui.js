'use strict';

const { PERMISSION_LABELS } = require('../rbac');

const FLASH_OK = {
  'logged-out': 'You are signed out.',
  'user-created': 'The user account was created.',
  'user-updated': 'The user account was updated.',
  'user-suspended': 'The user account is suspended. All sessions were signed out.',
  'user-activated': 'The user account is active again.',
  'user-deleted': 'The user account was deleted.',
  'user-password-reset': 'The password was reset. All sessions of this user were signed out.',
  'role-assigned': 'The role of this user was changed.',
  'role-created': 'The role was created.',
  'role-updated': 'The role was updated.',
  'role-deleted': 'The role was deleted.',
  'profile-updated': 'Your profile was updated.',
  'password-updated': 'Your password was changed. Your other sessions were signed out.',
  'apikey-revoked': 'The API key was revoked.',
  'apikey-created': 'The API key was created. It was saved.',
  'settings-updated': 'Panel settings were saved.',
  'registered': 'Your account was created. Welcome to VxPanel.',
};

const FLASH_ERR = {
  'invalid-input': 'Some input is missing or not valid. Check the form and try again.',
  'not-found': 'This entry does not exist. It may have been deleted.',
  'forbidden': 'You do not have permission to do that.',
  'csrf': 'The form expired or was not valid. Reload the page and try again.',
  'rate-limited': 'Too many attempts. Wait a few minutes and try again.',
  'invalid-credentials': 'E-mail address or password is not correct.',
  'registration-disabled': 'Open registration is disabled. Ask an owner or admin for an account.',
  'last-owner': 'The last active owner account cannot be removed or demoted.',
  'self-action': 'You cannot do that to your own account here.',
  'role-in-use': 'This role is still assigned to users. Move those users first.',
  'builtin-role': 'Built-in roles are protected. Create a custom role instead.',
  'role-not-allowed': 'You cannot grant a role or permission above your own level.',
  'email-taken': 'This e-mail address is already used by another account.',
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, extraClass = '') {
  return `<svg class="icon ${extraClass}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
}

function iconSprite() {
  const symbols = {
    dashboard: '<rect x="3" y="3" width="7.5" height="7.5"/><rect x="13.5" y="3" width="7.5" height="7.5"/><rect x="3" y="13.5" width="7.5" height="7.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h2a4.5 4.5 0 0 1 4.5 4.5V20M16 5.2a3.2 3.2 0 0 1 0 6.1M20.5 20v-1.5a4.5 4.5 0 0 0-3-4.2"/>',
    team: '<circle cx="12" cy="7.5" r="3.2"/><path d="M5.5 20v-1.2a6.5 6.5 0 0 1 13 0V20"/><path d="M19.5 4.5h2v2M21.5 4.5 19 7"/>',
    shield: '<path d="m12 3 8 3v6c0 4.8-3.4 7.9-8 9-4.6-1.1-8-4.2-8-9V6l8-3Z"/><path d="m8.8 12 2.2 2.2 4.2-4.2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08c.26.63.87 1.05 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.88Z"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    activity: '<path d="M3 12h4l2.5-7 4.5 14 2.5-7H21"/>',
    terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7.5 9.5 3.2 2.8-3.2 2.8M12.5 15h4"/>',
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z"/>',
    archive: '<rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V20h14V8.5M9.5 12.5h5"/>',
    key: '<circle cx="7.5" cy="15.5" r="3.5"/><path d="m10 13 8.5-8.5M15 8l3 3M17.5 5.5l3 3"/>',
    logout: '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10M9.5 12H21M16.5 8l4 4-4 4"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    carets: '<path d="m7 6.5 5 5.5-5 5.5M13 6.5l5 5.5-5 5.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
    'arrow-left': '<path d="M20 12H5M11 6l-6 6 6 6"/>',
    arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
    warning: '<path d="M12 4 2.8 19.5h18.4ZM12 10v4.5M12 17.2h.01"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    edit: '<path d="M4 20h4l10.5-10.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16Z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 13h9.4l.8-13M10 11v5.5M14 11v5.5"/>',
    play: '<path d="M7 5v14l11-7Z"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
    power: '<path d="M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/>',
  };
  const body = Object.entries(symbols)
    .map(([id, paths]) => `<symbol id="i-${id}" viewBox="0 0 24 24">${paths}</symbol>`)
    .join('');
  return `<svg class="svg-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;
}

function formatDate(iso, withTime = true) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d = `${String(date.getUTCDate()).padStart(2, '0')} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  if (!withTime) return d;
  const t = `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`;
  return `${d} · ${t} UTC`;
}

function timeAgo(iso) {
  if (!iso) return 'Never';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 'Never';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 45) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} d ago`;
  return formatDate(iso, false);
}

function formatUptime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function badge(text, variant = 'accent') {
  return `<span class="badge badge--${esc(variant)}">${esc(text)}</span>`;
}

function statusBadge(user) {
  return user.status === 'active' ? badge('Active', 'accent') : badge('Suspended', 'danger');
}

function csrfField(csrf) {
  return `<input type="hidden" name="_csrf" value="${esc(csrf)}">`;
}

function flashMessages(query) {
  const blocks = [];
  if (query && typeof query.ok === 'string' && FLASH_OK[query.ok]) {
    blocks.push(alertBox('success', FLASH_OK[query.ok]));
  }
  if (query && typeof query.err === 'string' && FLASH_ERR[query.err]) {
    blocks.push(alertBox('error', FLASH_ERR[query.err]));
  }
  return blocks.join('');
}

function alertBox(type, message) {
  const iconName = type === 'error' ? 'warning' : type === 'info' ? 'info' : 'check';
  const cls = type === 'error' ? 'alert--error' : type === 'info' ? 'alert--info' : 'alert--success';
  return `<div class="alert ${cls}" role="${type === 'error' ? 'alert' : 'status'}">${icon(iconName)}<span>${esc(message)}</span></div>`;
}

/**
 * A clearly labelled block for everything that belongs to Vxwings / server
 * management and is not built yet.
 */
function soonBlock({ title, text, tag = 'Coming soon', items = [] }) {
  const list = items.length
    ? `<ul class="soon-list">${items
        .map((item) => `<li>${icon('check')}<span>${esc(item)}</span></li>`)
        .join('')}</ul>`
    : '';
  return `<div class="soon">
    <div class="soon-head">
      <span class="soon-prompt" aria-hidden="true">&gt;_</span>
      <div>
        <p class="soon-title">${esc(title)}</p>
        <p class="soon-text">${esc(text)}</p>
      </div>
      <span class="badge badge--muted">${esc(tag)}</span>
    </div>
    ${list}
  </div>`;
}

// Small cut-corner SVG artworks that ship with the repo (public/img/empty).
const EMPTY_ART = {
  server: 'servers',
  folder: 'files',
  archive: 'backups',
  activity: 'activity',
  users: 'users',
  key: 'key',
};

function emptyState({ iconName = 'info', title, text, action = '', art = '' }) {
  const artName = art || EMPTY_ART[iconName] || 'generic';
  return `<div class="empty">
    <img class="empty-art" src="/assets/img/empty/${esc(artName)}.svg" width="160" height="96" alt="" loading="lazy">
    <h3 class="empty-title">${esc(title)}</h3>
    <p class="empty-text">${esc(text)}</p>
    ${action}
  </div>`;
}

function permissionChips(keys) {
  if (!keys || keys.length === 0) return '<span class="dim">No permissions</span>';
  return `<span class="perm-chips">${keys
    .map((key) => `<span class="chip">${esc(PERMISSION_LABELS[key] || key)}</span>`)
    .join('')}</span>`;
}

function noticeBar(text, tag = 'Interface preview') {
  return `<div class="notice">${icon('info')}<span>${esc(text)}</span><span class="badge badge--warn">${esc(tag)}</span></div>`;
}

function field({ label, name, type = 'text', value = '', required = false, autocomplete = '', placeholder = '', hint = '', error = '', minlength = '', maxlength = '', mono = false, readonly = false }) {
  const id = `f-${name}`;
  const req = required ? ' required' : '';
  const ro = readonly ? ' readonly' : '';
  const ac = autocomplete ? ` autocomplete="${esc(autocomplete)}"` : '';
  const ph = placeholder ? ` placeholder="${esc(placeholder)}"` : '';
  const min = minlength !== '' ? ` minlength="${esc(minlength)}"` : '';
  const max = maxlength !== '' ? ` maxlength="${esc(maxlength)}"` : '';
  return `<div class="field${error ? ' has-error' : ''}">
    <label class="field-label" for="${esc(id)}">${esc(label)}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>
    <input class="input${mono ? ' input--mono' : ''}" id="${esc(id)}" name="${esc(name)}" type="${esc(type)}" value="${esc(value)}"${req}${ac}${ph}${min}${max}${ro}>
    ${error ? `<p class="field-error">${esc(error)}</p>` : ''}
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

function textareaField({ label, name, value = '', rows = 3, maxlength = 240, hint = '', error = '' }) {
  const id = `f-${name}`;
  return `<div class="field${error ? ' has-error' : ''}">
    <label class="field-label" for="${esc(id)}">${esc(label)}</label>
    <textarea class="input input--area" id="${esc(id)}" name="${esc(name)}" rows="${Number(rows) || 3}" maxlength="${Number(maxlength) || 240}">${esc(value)}</textarea>
    ${error ? `<p class="field-error">${esc(error)}</p>` : ''}
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

function selectField({ label, name, options, value = '', hint = '', error = '' }) {
  const id = `f-${name}`;
  const opts = options
    .map((opt) => `<option value="${esc(opt.value)}"${String(opt.value) === String(value) ? ' selected' : ''}>${esc(opt.label)}</option>`)
    .join('');
  return `<div class="field${error ? ' has-error' : ''}">
    <label class="field-label" for="${esc(id)}">${esc(label)}</label>
    <select class="input input--select" id="${esc(id)}" name="${esc(name)}">${opts}</select>
    ${error ? `<p class="field-error">${esc(error)}</p>` : ''}
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

function panel({ title = '', tag = '', tagVariant = 'muted', actions = '', body = '', className = '' }) {
  const head = title
    ? `<div class="panel-head">
        <div class="panel-title-wrap"><h2 class="panel-title">${title}</h2>${tag ? badge(tag, tagVariant) : ''}</div>
        ${actions ? `<div class="panel-actions">${actions}</div>` : ''}
      </div>`
    : '';
  return `<section class="panel ${className}">${head}<div class="panel-body">${body}</div></section>`;
}

function statCard({ label, value, note = '', tag = '', tagVariant = 'muted', iconName = '' }) {
  return `<div class="stat">
    <div class="stat-top"><span class="stat-label">${esc(label)}</span>${tag ? badge(tag, tagVariant) : ''}</div>
    <div class="stat-value-row">${iconName ? `<span class="stat-icon">${icon(iconName)}</span>` : ''}<span class="stat-value">${esc(value)}</span></div>
    ${note ? `<p class="stat-note">${esc(note)}</p>` : ''}
  </div>`;
}

function auditList(entries, { showActor = true } = {}) {
  const { actionLabel, actionTone } = require('../auditFormat');
  if (!entries || entries.length === 0) {
    return emptyState({ iconName: 'activity', title: 'No activity yet', text: 'Panel actions such as sign-ins, user changes and role changes appear here.' });
  }
  return `<ul class="feed">${entries
    .map((entry) => {
      const tone = actionTone(entry.action);
      const actor = showActor ? `<strong>${esc(entry.actorName)}</strong> ` : '';
      const target = entry.targetLabel ? ` <span class="feed-target">${esc(entry.targetLabel)}</span>` : '';
      const meta = [timeAgo(entry.at), entry.detail, entry.ip].filter(Boolean).map(esc).join(' · ');
      return `<li class="feed-item">
        <span class="feed-dot feed-dot--${tone}" aria-hidden="true"></span>
        <div class="feed-main">
          <p class="feed-title">${actor}${esc(actionLabel(entry.action))}${target}</p>
          <p class="feed-meta mono">${meta}</p>
        </div>
      </li>`;
    })
    .join('')}</ul>`;
}

function pageTabs(tabs, current) {
  return `<nav class="tabs" aria-label="Sections">${tabs
    .map(
      (tab) =>
        `<a class="tab${tab.id === current ? ' is-active' : ''}" href="${esc(tab.href)}"${tab.id === current ? ' aria-current="page"' : ''}>${tab.icon ? icon(tab.icon) : ''}<span>${esc(tab.label)}</span>${tab.tag ? `<span class="tab-tag">${esc(tab.tag)}</span>` : ''}</a>`
    )
    .join('')}</nav>`;
}

module.exports = {
  FLASH_OK,
  FLASH_ERR,
  esc,
  icon,
  iconSprite,
  formatDate,
  timeAgo,
  formatUptime,
  formatBytes,
  initials,
  badge,
  statusBadge,
  csrfField,
  flashMessages,
  alertBox,
  soonBlock,
  emptyState,
  permissionChips,
  noticeBar,
  field,
  textareaField,
  selectField,
  panel,
  statCard,
  auditList,
  pageTabs,
};
