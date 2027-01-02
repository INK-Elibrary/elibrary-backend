"use strict";

const crypto = require("crypto");

const REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

function extractClientIp(req) {
  if (!req) return null;
  const forwarded = req.headers?.["x-forwarded-for"];
  let ip = null;
  if (typeof forwarded === "string" && forwarded.trim()) {
    ip = forwarded.split(",")[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    ip = String(forwarded[0]).trim();
  } else {
    ip = req.ip || req.socket?.remoteAddress || null;
  }
  if (!ip) return null;
  return String(ip).slice(0, 64);
}

function requestContextMiddleware(req, res, next) {
  const incoming = typeof req.get === "function" ? req.get("X-Request-Id") : req.headers?.["x-request-id"];
  const requestId =
    typeof incoming === "string" && REQUEST_ID_REGEX.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  if (typeof res.setHeader === "function") {
    res.setHeader("X-Request-Id", requestId);
  }
  next();
}

/**
 * Optional route-level audit middleware.
 * Logs outcome once the response finishes without blocking or throwing.
 */
function auditRoute({
  action,
  resourceType,
  getResourceId,
  getResourceName,
  getMetadata,
}) {
  return (req, res, next) => {
    res.on("finish", () => {
      try {
        const { logAudit } = require("../utils/auditLogger");
        const failed = res.statusCode >= 400;
        logAudit({
          req,
          action,
          resourceType,
          resourceId: typeof getResourceId === "function" ? getResourceId(req, res) : null,
          resourceName: typeof getResourceName === "function" ? getResourceName(req, res) : null,
          status: failed ? "FAILURE" : "SUCCESS",
          errorReason: failed ? `HTTP ${res.statusCode}` : null,
          metadata: typeof getMetadata === "function" ? getMetadata(req, res) : undefined,
        });
      } catch {
        // Never allow audit middleware errors to affect responses or crash the process
      }
    });
    next();
  };
}

module.exports = {
  extractClientIp,
  requestContextMiddleware,
  auditRoute,
};
