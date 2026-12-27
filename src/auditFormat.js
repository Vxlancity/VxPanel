'use strict';

const ACTION_LABELS = {
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.logout': 'Signed out',
  'auth.registered': 'Registered a new account',
  'user.create': 'Created user',
  'user.update': 'Updated user',
  'user.suspend': 'Suspended user',
  'user.activate': 'Activated user',
  'user.delete': 'Deleted user',
  'user.role': 'Changed role',
  'user.password_reset': 'Reset password',
  'role.create': 'Created role',
  'role.update': 'Updated role',
  'role.delete': 'Deleted role',
  'profile.update': 'Updated own profile',
  'password.change': 'Changed own password',
  'apikey.create': 'Created API key',
  'apikey.revoke': 'Revoked API key',
  'settings.update': 'Changed panel settings',
  'update.check': 'Checked for panel updates',
  'update.apply': 'Installed panel update',
  'update.channel': 'Changed update channel',
};

const ACTION_GROUPS = [
  { value: '', label: 'All actions' },
  { value: 'auth.', label: 'Sign-in and account access', prefix: true },
  { value: 'user.', label: 'User management', prefix: true },
  { value: 'role.', label: 'Role management', prefix: true },
  { value: 'profile.', label: 'Profile and password', prefix: true },
  { value: 'apikey.', label: 'API keys', prefix: true },
  { value: 'settings.', label: 'Panel settings', prefix: true },
  { value: 'update.', label: 'Panel updates', prefix: true },
];

function actionLabel(action) {
  return ACTION_LABELS[action] || action;
}

function actionTone(action) {
  if (typeof action !== 'string') return 'muted';
  if (action === 'auth.login_failed') return 'danger';
  if (action.startsWith('user.suspend') || action.startsWith('user.delete') || action.startsWith('role.delete') || action.startsWith('apikey.revoke')) return 'warn';
  if (action === 'update.apply') return 'accent';
  if (action.startsWith('auth.')) return 'muted';
  return 'accent';
}

function matchesGroup(action, group) {
  if (!group) return true;
  if (group.endsWith('.')) return action.startsWith(group);
  return action === group;
}

module.exports = { ACTION_LABELS, ACTION_GROUPS, actionLabel, actionTone, matchesGroup };
