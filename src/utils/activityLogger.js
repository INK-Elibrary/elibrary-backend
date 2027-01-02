"use strict";

const {
  AUDIT_ACTIONS,
  resolveActorRole,
  logAudit,
} = require("./auditLogger");

/**
 * Backward-compatible wrapper around `logAudit`.
 * All legacy callers automatically receive strict secret redaction,
 * request context enrichment, and graceful write-failure handling.
 */
async function logActivity(options = {}) {
  return logAudit(options);
}

module.exports = {
  logActivity,
  logAudit,
  AUDIT_ACTIONS,
  resolveActorRole,
};
