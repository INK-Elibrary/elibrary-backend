"use strict";

const { Activity } = require("../models");
const { getIO, EVENTS } = require("./socket");
const Logger = require("./logger");
const { extractClientIp } = require("../middleware/requestContext");
const {
  sanitizeString,
  sanitizeMetadata,
  sanitizeErrorReason,
} = require("./auditSanitizer");

const AUDIT_ACTIONS = Object.freeze({
  // Authentication & security
  AUTH_REGISTER: "AUTH_REGISTER",
  AUTH_REGISTER_FAILED: "AUTH_REGISTER_FAILED",
  AUTH_LOGIN_SUCCESS: "AUTH_LOGIN_SUCCESS",
  AUTH_LOGIN_FAILED: "AUTH_LOGIN_FAILED",
  AUTH_LOGIN_2FA_PENDING: "AUTH_LOGIN_2FA_PENDING",
  AUTH_LOGIN_2FA_SUCCESS: "AUTH_LOGIN_2FA_SUCCESS",
  AUTH_LOGIN_2FA_FAILED: "AUTH_LOGIN_2FA_FAILED",
  AUTH_OAUTH_LOGIN_SUCCESS: "AUTH_OAUTH_LOGIN_SUCCESS",
  AUTH_OAUTH_LOGIN_FAILED: "AUTH_OAUTH_LOGIN_FAILED",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  AUTH_ACCOUNT_LOCKED: "AUTH_ACCOUNT_LOCKED",
  AUTH_TOKEN_REFRESH_FAILED: "AUTH_TOKEN_REFRESH_FAILED",
  AUTH_PASSWORD_CHANGED: "AUTH_PASSWORD_CHANGED",
  AUTH_PASSWORD_CHANGE_FAILED: "AUTH_PASSWORD_CHANGE_FAILED",
  AUTH_PASSWORD_RESET_OTP_REQUESTED: "AUTH_PASSWORD_RESET_OTP_REQUESTED",
  AUTH_PASSWORD_RESET_OTP_VERIFIED: "AUTH_PASSWORD_RESET_OTP_VERIFIED",
  AUTH_PASSWORD_RESET_OTP_FAILED: "AUTH_PASSWORD_RESET_OTP_FAILED",
  AUTH_PASSWORD_RESET_COMPLETED: "AUTH_PASSWORD_RESET_COMPLETED",
  AUTH_PASSWORD_RESET_FAILED: "AUTH_PASSWORD_RESET_FAILED",
  AUTH_2FA_SETUP_INITIATED: "AUTH_2FA_SETUP_INITIATED",
  AUTH_2FA_ENABLED: "AUTH_2FA_ENABLED",
  AUTH_2FA_ENABLE_FAILED: "AUTH_2FA_ENABLE_FAILED",
  AUTH_2FA_DISABLED: "AUTH_2FA_DISABLED",
  AUTH_2FA_DISABLE_FAILED: "AUTH_2FA_DISABLE_FAILED",
  AUTH_2FA_RECOVERY_REGENERATED: "AUTH_2FA_RECOVERY_REGENERATED",
  AUTH_2FA_FACE_ENROLLED: "AUTH_2FA_FACE_ENROLLED",
  AUTH_2FA_FACE_VERIFIED: "AUTH_2FA_FACE_VERIFIED",
  AUTH_2FA_FACE_VERIFY_FAILED: "AUTH_2FA_FACE_VERIFY_FAILED",
  AUTH_ACCESS_DENIED: "AUTH_ACCESS_DENIED",

  // Authorization & users
  USER_CREATED: "USER_CREATED",
  USER_RESTORED: "USER_RESTORED",
  USER_UPDATED: "USER_UPDATED",
  USER_DELETED: "USER_DELETED",
  USER_STATUS_CHANGED: "USER_STATUS_CHANGED",
  USER_LIST_VIEWED: "USER_LIST_VIEWED",
  USER_PROFILE_VIEWED: "USER_PROFILE_VIEWED",
  USER_ROLE_UPDATED: "USER_ROLE_UPDATED",
  USER_ADMIN_PRIVILEGE_GRANTED: "USER_ADMIN_PRIVILEGE_GRANTED",
  USER_ADMIN_PRIVILEGE_REVOKED: "USER_ADMIN_PRIVILEGE_REVOKED",
  USER_PERMISSIONS_UPDATED: "USER_PERMISSIONS_UPDATED",
  ROLE_CREATED: "ROLE_CREATED",
  ROLE_UPDATED: "ROLE_UPDATED",
  ROLE_DELETED: "ROLE_DELETED",
  ROLE_PERMISSIONS_UPDATED: "ROLE_PERMISSIONS_UPDATED",
  PERMISSION_CREATED: "PERMISSION_CREATED",
  PERMISSION_UPDATED: "PERMISSION_UPDATED",
  PERMISSION_DELETED: "PERMISSION_DELETED",
  PERMISSION_ROLES_UPDATED: "PERMISSION_ROLES_UPDATED",

  // Sensitive data & operations
  SETTING_VIEWED: "SETTING_VIEWED",
  SETTING_UPDATED: "SETTING_UPDATED",
  BOOK_CREATED: "BOOK_CREATED",
  BOOK_UPDATED: "BOOK_UPDATED",
  BOOK_DELETED: "BOOK_DELETED",
  BOOK_DOWNLOADS_VIEWED: "BOOK_DOWNLOADS_VIEWED",
  FILE_UPLOADED: "FILE_UPLOADED",
  FILE_BULK_UPLOADED: "FILE_BULK_UPLOADED",
  FILE_DELETED: "FILE_DELETED",
  REPORT_VIEWED: "REPORT_VIEWED",
  DATA_EXPORTED: "DATA_EXPORTED",
  DOWNLOAD_HISTORY_VIEWED: "DOWNLOAD_HISTORY_VIEWED",
});

function resolveActorRole(user) {
  if (!user || !Array.isArray(user.Roles) || user.Roles.length === 0) {
    return null;
  }
  const names = [
    ...new Set(
      user.Roles.map((role) =>
        typeof role === "string" ? role.trim().toLowerCase() : role?.name?.trim().toLowerCase()
      ).filter(Boolean)
    ),
  ].sort();
  return names.length ? names.join(", ").slice(0, 100) : null;
}

function toNumericIdOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const str = String(value).trim();
  return /^\d+$/.test(str) ? Number(str) : null;
}

/**
 * Append-only, strictly redacted audit logger.
 * Never throws — DB/Socket errors are caught and reported safely so core
 * request flows and error handlers are never disrupted.
 */
async function logAudit(input = {}) {
  const req = input.req || null;
  const action = String(input.action || "UNKNOWN_ACTION").slice(0, 100);
  const resourceType = String(input.resourceType || input.targetType || "unknown").slice(0, 50);

  const rawActorId = input.actorId !== undefined
    ? input.actorId
    : input.userId !== undefined
      ? input.userId
      : req?.user?.id ?? null;
  const userId = toNumericIdOrNull(rawActorId);

  const actorRole = input.actorRole !== undefined
    ? (input.actorRole ? sanitizeString(input.actorRole, 100) : null)
    : resolveActorRole(req?.user);

  const rawResourceId = input.resourceId !== undefined ? input.resourceId : input.targetId;
  const targetId = toNumericIdOrNull(rawResourceId);
  const nonNumericResourceId =
    rawResourceId !== null && rawResourceId !== undefined && rawResourceId !== "" && targetId === null
      ? sanitizeString(rawResourceId, 200)
      : null;

  const rawTargetName = input.resourceName !== undefined ? input.resourceName : input.targetName;
  const targetName =
    rawTargetName !== null && rawTargetName !== undefined && rawTargetName !== ""
      ? sanitizeString(rawTargetName, 255)
      : null;

  const status = String(input.status || "SUCCESS").toUpperCase() === "FAILURE" ? "FAILURE" : "SUCCESS";
  const errorReason = input.errorReason ? sanitizeErrorReason(input.errorReason) : null;

  // Merge legacy `details` into metadata and preserve non-numeric resourceId
  let mergedMetadata = null;
  const hasMetadata = input.metadata && typeof input.metadata === "object";
  const hasDetails = input.details && typeof input.details === "object";
  if (hasMetadata || hasDetails || nonNumericResourceId) {
    mergedMetadata = {
      ...(hasDetails ? input.details : {}),
      ...(hasMetadata ? input.metadata : {}),
      ...(nonNumericResourceId ? { resourceId: nonNumericResourceId } : {}),
    };
  }
  const metadata = sanitizeMetadata(mergedMetadata);

  const rawIp = input.ipAddress !== undefined ? input.ipAddress : extractClientIp(req);
  const ipAddress = rawIp ? String(rawIp).slice(0, 64) : null;

  const rawUserAgent =
    input.userAgent !== undefined
      ? input.userAgent
      : typeof req?.get === "function"
        ? req.get("user-agent")
        : req?.headers?.["user-agent"] || null;
  const userAgent = rawUserAgent ? sanitizeString(rawUserAgent, 512) : null;

  const rawRequestId = input.requestId !== undefined ? input.requestId : req?.requestId || null;
  const requestId = rawRequestId ? String(rawRequestId).slice(0, 64) : null;

  const createdAt = new Date();

  try {
    const activity = await Activity.create({
      userId,
      actorRole,
      action,
      targetType: resourceType,
      targetId,
      targetName,
      status,
      errorReason,
      metadata,
      ipAddress,
      userAgent,
      requestId,
      createdAt,
    });

    // Real-time push of sanitized audit event to admin room
    // Skip public book 'view' analytics events to avoid notification noise
    if (action !== "view") {
      try {
        const io = getIO();
        io.to("admin").emit(EVENTS.ACTIVITY_NEW, {
          activity: {
            id: activity.id,
            userId,
            actorId: userId,
            actorRole,
            action,
            targetType: resourceType,
            resourceType,
            targetId,
            resourceId: nonNumericResourceId ?? (targetId !== null ? String(targetId) : null),
            targetName,
            status,
            errorReason,
            metadata,
            ipAddress,
            requestId,
            createdAt: activity.createdAt,
          },
        });
      } catch {
        // Socket may not be ready during startup or unit tests — silently ignore
      }
    }

    return activity;
  } catch (err) {
    // Never leak stack traces or break caller flow when audit write fails
    Logger.error("Audit log write failed", {
      action,
      resourceType,
      requestId,
      error: sanitizeErrorReason(err),
    });
    return null;
  }
}

module.exports = {
  AUDIT_ACTIONS,
  resolveActorRole,
  logAudit,
};
