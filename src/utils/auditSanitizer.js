"use strict";

const REDACTED = "[REDACTED]";

// Normalized substrings (lowercased, non-alphanumeric stripped) that indicate
// a sensitive key whose raw value must NEVER be stored in audit logs.
const SENSITIVE_KEY_TOKENS = [
  "password",
  "passwordhash",
  "passwd",
  "pwd",
  "token",
  "accesstoken",
  "refreshtoken",
  "sessiontoken",
  "resettoken",
  "temptoken",
  "idtoken",
  "authtoken",
  "csrftoken",
  "otp",
  "totp",
  "passcode",
  "recoverycode",
  "recoverycodes",
  "backupcode",
  "secret",
  "twofactorsecret",
  "clientsecret",
  "jwtsecret",
  "privatekey",
  "apikey",
  "xapikey",
  "authorization",
  "bearer",
  "cookie",
  "setcookie",
  "creditcard",
  "cardnumber",
  "cvv",
  "cvc",
  "nationalid",
  "ssn",
  "passportnumber",
  "idcard",
  "facedescriptor",
];

const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_REGEX = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const BCRYPT_REGEX = /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g;
const URL_CREDENTIAL_REGEX =
  /(https?|postgres(?:ql)?|mysql|redis):\/\/[^:\s/@]+:[^@\s/]+@/gi;

function normalizeKey(key) {
  return String(key || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function isSensitiveKey(key) {
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  return SENSITIVE_KEY_TOKENS.some((token) => normalized.includes(token));
}

function sanitizeString(value, maxLen = 500) {
  if (value === null || value === undefined) return value;
  let str = String(value);
  str = str.replace(JWT_REGEX, "[REDACTED_JWT]");
  str = str.replace(BEARER_REGEX, "Bearer [REDACTED]");
  str = str.replace(BCRYPT_REGEX, "[REDACTED_HASH]");
  str = str.replace(URL_CREDENTIAL_REGEX, "$1://[REDACTED]@");
  if (str.length > maxLen) {
    return `${str.slice(0, maxLen)}...`;
  }
  return str;
}

function isPlainObject(value) {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeAuditValue(
  value,
  options = {},
  seen = new WeakSet(),
  depth = 0
) {
  const { maxDepth = 6, maxKeys = 50, maxArray = 50, maxStringLen = 500 } =
    options;

  if (value === null || value === undefined) return value;

  const type = typeof value;
  if (type === "boolean" || type === "number") {
    return Number.isFinite(value) || type === "boolean" ? value : String(value);
  }
  if (type === "bigint") return value.toString();
  if (type === "string") return sanitizeString(value, maxStringLen);
  if (type === "function" || type === "symbol") return `[${type.toUpperCase()}]`;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Buffer.isBuffer(value)) {
    return "[BINARY]";
  }
  if (value instanceof Error) {
    return {
      name: value.name || "Error",
      message: sanitizeErrorReason(value),
    };
  }

  if (seen.has(value)) return "[CIRCULAR]";
  if (depth >= maxDepth) return "[MAX_DEPTH]";

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const sliced = value.slice(0, maxArray).map((item) =>
        sanitizeAuditValue(item, options, seen, depth + 1)
      );
      if (value.length > maxArray) {
        sliced.push(`[+${value.length - maxArray} more]`);
      }
      return sliced;
    }

    const source = isPlainObject(value)
      ? value
      : typeof value.toJSON === "function"
        ? value.toJSON()
        : value;

    if (!isPlainObject(source)) {
      return sanitizeString(String(source), maxStringLen);
    }

    const keys = Object.keys(source);
    const result = {};
    const limitedKeys = keys.slice(0, maxKeys);

    for (const key of limitedKeys) {
      if (isSensitiveKey(key)) {
        result[key] = REDACTED;
      } else {
        result[key] = sanitizeAuditValue(
          source[key],
          options,
          seen,
          depth + 1
        );
      }
    }

    if (keys.length > maxKeys) {
      result._truncatedKeys = keys.length - maxKeys;
    }

    return result;
  } finally {
    seen.delete(value);
  }
}

function sanitizeMetadata(metadata) {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata === "object" && !Array.isArray(metadata)) {
    if (Object.keys(metadata).length === 0) return null;
  }
  const sanitized = sanitizeAuditValue(metadata);
  if (
    sanitized &&
    typeof sanitized === "object" &&
    !Array.isArray(sanitized) &&
    Object.keys(sanitized).length === 0
  ) {
    return null;
  }
  return sanitized;
}

function safeComparable(value) {
  if (value === undefined) return "__UNDEFINED__";
  if (value === null) return "null";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "invalid_date" : value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return JSON.stringify(value);
  try {
    return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  } catch {
    return String(value);
  }
}

function buildSafeDiff(before = {}, after = {}, fields = null) {
  const beforeObj = before && typeof before === "object" ? before : {};
  const afterObj = after && typeof after === "object" ? after : {};
  const candidateFields = Array.isArray(fields)
    ? fields
    : [...new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)])];

  const changedFields = [];
  const changes = {};

  for (const field of candidateFields) {
    if (!(field in afterObj) || afterObj[field] === undefined) {
      continue;
    }
    const prevVal = beforeObj[field];
    const nextVal = afterObj[field];
    if (safeComparable(prevVal) === safeComparable(nextVal)) {
      continue;
    }
    changedFields.push(field);
    // Strict rule: for sensitive fields, record ONLY the field name — never raw before/after values
    if (!isSensitiveKey(field)) {
      changes[field] = {
        before: sanitizeAuditValue(prevVal),
        after: sanitizeAuditValue(nextVal),
      };
    }
  }

  return Object.keys(changes).length
    ? { changedFields, changes }
    : { changedFields };
}

function sanitizeErrorReason(errOrMsg) {
  if (!errOrMsg) return null;
  const raw =
    typeof errOrMsg === "string"
      ? errOrMsg
      : errOrMsg.message || errOrMsg.code || String(errOrMsg);
  const firstLine = String(raw).split(/\r?\n/)[0].trim();
  if (!firstLine) return null;
  return sanitizeString(firstLine, 250);
}

module.exports = {
  REDACTED,
  SENSITIVE_KEY_TOKENS,
  isSensitiveKey,
  sanitizeString,
  sanitizeAuditValue,
  sanitizeMetadata,
  buildSafeDiff,
  sanitizeErrorReason,
};
