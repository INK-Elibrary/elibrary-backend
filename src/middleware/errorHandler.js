// ============================================
// FILE: src/middleware/errorHandler.js
// ============================================

const ResponseFormatter = require("../utils/responseFormatter");
const Logger = require("../utils/logger");
const { sanitizeErrorReason } = require("../utils/auditSanitizer");

const errorHandler = (err, req, res, next) => {
  // eslint-disable-line no-unused-vars
  const requestId = req?.requestId || null;
  const safeMessage = sanitizeErrorReason(err) || "Internal server error";
  const status = err?.status || 500;

  // Log sanitized metadata only — never dump req.body or secrets into logs
  Logger.error("Unhandled request error", {
    requestId,
    method: req?.method,
    path: req?.originalUrl,
    status,
    name: err?.name || "Error",
    code: err?.code || null,
    error: safeMessage,
  });

  if (res.headersSent) {
    return next(err);
  }

  // Sequelize validation error
  if (err.name === "SequelizeValidationError") {
    const errors = (err.errors || []).map((e) => ({
      field: e.path,
      message: sanitizeErrorReason(e.message),
    }));
    return ResponseFormatter.validationError(res, errors);
  }

  // Sequelize unique constraint error
  if (err.name === "SequelizeUniqueConstraintError") {
    return ResponseFormatter.error(
      res,
      "A record with this value already exists",
      409,
      "DUPLICATE_ENTRY"
    );
  }

  // Sequelize foreign key constraint error
  if (err.name === "SequelizeForeignKeyConstraintError") {
    return ResponseFormatter.error(
      res,
      "Cannot delete record - it is referenced by other records",
      400,
      "FOREIGN_KEY_CONSTRAINT"
    );
  }

  // JWT errors
  if (err.name === "JsonWebTokenError") {
    return ResponseFormatter.unauthorized(res, "Invalid token");
  }

  if (err.name === "TokenExpiredError") {
    return ResponseFormatter.unauthorized(res, "Token expired");
  }

  // Multer file upload errors
  if (err.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      return ResponseFormatter.error(
        res,
        "File too large",
        400,
        "FILE_TOO_LARGE"
      );
    }
    if (err.code === "LIMIT_FILE_COUNT") {
      return ResponseFormatter.error(
        res,
        "Too many files",
        400,
        "TOO_MANY_FILES"
      );
    }
    if (err.code === "LIMIT_UNEXPECTED_FILE") {
      return ResponseFormatter.error(
        res,
        "Unexpected file field",
        400,
        "UNEXPECTED_FILE"
      );
    }
    return ResponseFormatter.error(res, safeMessage, 400, "FILE_UPLOAD_ERROR");
  }

  // Custom app errors with explicit HTTP status (never expose stack traces)
  if (err.status) {
    return ResponseFormatter.error(
      res,
      err.message || "An error occurred",
      err.status,
      err.code || "APPLICATION_ERROR",
      err.details || null
    );
  }

  // Unexpected 500 errors: hide internal/ORM messages in production
  const clientMessage =
    process.env.NODE_ENV === "production" ? "Internal server error" : safeMessage;

  return ResponseFormatter.error(
    res,
    clientMessage,
    500,
    err.code || "INTERNAL_ERROR"
  );
};

module.exports = errorHandler;
