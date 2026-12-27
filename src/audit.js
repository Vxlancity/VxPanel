'use strict';

/**
 * Write one audit record for the current request and save the data file.
 * actorName / actorEmail can be given for actions without a signed-in user,
 * for example a failed sign-in.
 */
function recordAudit(store, req, entry) {
  const ctx = req.ctx;
  const actor = ctx && ctx.user ? ctx.user : null;
  store.audit({
    actorId: entry.actorId !== undefined ? entry.actorId : actor ? actor.id : null,
    actorName: entry.actorName !== undefined ? entry.actorName : actor ? actor.name : 'System',
    actorEmail: entry.actorEmail !== undefined ? entry.actorEmail : actor ? actor.email : '',
    action: entry.action,
    targetType: entry.targetType || '',
    targetId: entry.targetId || '',
    targetLabel: entry.targetLabel || '',
    detail: entry.detail || '',
    ip: ctx ? ctx.ip : '',
  });
  store.save();
}

module.exports = { recordAudit };
