'use strict';

/**
 * Permission catalog and built-in roles.
 * Every permission gate in the panel checks one of these keys.
 */

const PERMISSION_GROUPS = [
  {
    id: 'panel',
    title: 'Panel',
    items: [
      { key: 'dashboard.view', label: 'View dashboard', desc: 'See the overview, panel stats and recent activity.' },
      { key: 'audit.view', label: 'View activity log', desc: 'Read the panel audit log of all accounts.' },
    ],
  },
  {
    id: 'servers',
    title: 'Servers',
    items: [
      { key: 'servers.view', label: 'View servers', desc: 'Open the server list and server pages. Server control needs Vxwings.' },
    ],
  },
  {
    id: 'users',
    title: 'Users',
    items: [
      { key: 'users.view', label: 'View users', desc: 'See the user list and user profiles.' },
      { key: 'users.create', label: 'Create users', desc: 'Add new panel accounts.' },
      { key: 'users.edit', label: 'Edit users', desc: 'Change name, e-mail address and account status.' },
      { key: 'users.delete', label: 'Delete users', desc: 'Permanently remove accounts.' },
      { key: 'users.assign_role', label: 'Assign roles', desc: 'Change the role of other users and manage the team.' },
    ],
  },
  {
    id: 'roles',
    title: 'Roles and team',
    items: [
      { key: 'roles.view', label: 'View roles', desc: 'See all roles and their permissions.' },
      { key: 'roles.manage', label: 'Manage roles', desc: 'Create, edit and delete roles.' },
      { key: 'team.view', label: 'View team', desc: 'See team members and what each member may do.' },
    ],
  },
  {
    id: 'admin',
    title: 'Administration',
    items: [
      { key: 'admin.view', label: 'Open admin area', desc: 'See the admin overview.' },
      { key: 'admin.system', label: 'System status and settings', desc: 'See system status and change panel settings.' },
      { key: 'settings.manage', label: 'Change panel settings', desc: 'Change panel-wide options such as open registration.' },
    ],
  },
];

const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.items.map((item) => item.key));

const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((group) => group.items.map((item) => [item.key, item.label]))
);

const ROLE_ORDER = ['owner', 'admin', 'moderator', 'support', 'member'];

const BUILTIN_ROLES = [
  {
    id: 'role_owner',
    slug: 'owner',
    name: 'Owner',
    rank: 100,
    builtin: true,
    description: 'Full control of the panel. Owner accounts and the Owner role are protected.',
    permissions: [...ALL_PERMISSIONS],
  },
  {
    id: 'role_admin',
    slug: 'admin',
    name: 'Admin',
    rank: 80,
    builtin: true,
    description: 'Runs the panel day to day: users, roles, team, system status and settings.',
    permissions: [...ALL_PERMISSIONS],
  },
  {
    id: 'role_moderator',
    slug: 'moderator',
    name: 'Moderator',
    rank: 50,
    builtin: true,
    description: 'Sees users, team and the activity log. Cannot change accounts or roles.',
    permissions: ['dashboard.view', 'servers.view', 'users.view', 'roles.view', 'team.view', 'audit.view'],
  },
  {
    id: 'role_support',
    slug: 'support',
    rank: 30,
    name: 'Support',
    builtin: true,
    description: 'Sees the dashboard, servers, users and team to help with questions.',
    permissions: ['dashboard.view', 'servers.view', 'users.view', 'roles.view', 'team.view'],
  },
  {
    id: 'role_member',
    slug: 'member',
    name: 'Member',
    rank: 10,
    builtin: true,
    description: 'Standard account. Sees the dashboard and the server area.',
    permissions: ['dashboard.view', 'servers.view'],
  },
];

const CUSTOM_ROLE_RANK = 20;

function roleRank(role) {
  if (!role) return 0;
  return Number.isFinite(role.rank) ? role.rank : CUSTOM_ROLE_RANK;
}

function isOwnerRole(role) {
  return Boolean(role && role.slug === 'owner');
}

function hasPermission(user, role, permission) {
  if (!user || !role || user.status !== 'active') return false;
  if (isOwnerRole(role)) return true;
  return Array.isArray(role.permissions) && role.permissions.includes(permission);
}

/**
 * Can `actor` (with actorRole) manage the account `target` (with targetRole)?
 * Rules: no self-management through admin actions, the actor must outrank the
 * target, and owner accounts can only be managed by owners.
 */
function canManageUser(actor, actorRole, target, targetRole) {
  if (!actor || !target || !actorRole || !targetRole) return false;
  if (actor.id === target.id) return false;
  if (isOwnerRole(targetRole)) return isOwnerRole(actorRole);
  if (isOwnerRole(actorRole)) return true;
  return roleRank(actorRole) > roleRank(targetRole);
}

/** Can `actorRole` grant `role` to someone? */
function canAssignRole(actorRole, role) {
  if (!actorRole || !role) return false;
  if (isOwnerRole(role)) return isOwnerRole(actorRole);
  if (isOwnerRole(actorRole)) return true;
  return roleRank(role) <= roleRank(actorRole);
}

/** Filter a requested permission list: only permissions the actor holds. */
function allowedPermissions(actorRole, requested) {
  const actorPerms = new Set(actorRole && actorRole.permissions ? actorRole.permissions : []);
  const list = Array.isArray(requested) ? requested : [requested];
  return [...new Set(list)].filter((perm) => ALL_PERMISSIONS.includes(perm) && actorPerms.has(perm));
}

module.exports = {
  PERMISSION_GROUPS,
  ALL_PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_ORDER,
  BUILTIN_ROLES,
  CUSTOM_ROLE_RANK,
  roleRank,
  isOwnerRole,
  hasPermission,
  canManageUser,
  canAssignRole,
  allowedPermissions,
};
