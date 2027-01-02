// src/controllers/userController.js
const { Op } = require("sequelize");
const { sequelize, User, Role, Permission } = require("../models");
const { invalidateUserCache } = require('../middleware/auth');
const ResponseFormatter = require("../utils/responseFormatter");
const Logger = require("../utils/logger");
const { PAGINATION } = require("../config/constants");
const { ValidationError, NotFoundError, ConflictError } = require("../utils/errors");
const { logAudit, AUDIT_ACTIONS } = require("../utils/auditLogger");
const { buildSafeDiff } = require("../utils/auditSanitizer");
const r2 = require('../config/r2');
const { GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { extractKeyFromUrl, uploadToR2 } = require('../utils/cloudR2Upload');

const equalsIgnoreCase = (left, right) =>
  typeof left === "string" &&
  typeof right === "string" &&
  left.toLowerCase() === right.toLowerCase();

const getUserConflictMessage = (user, { username, email, studentId }) => {
  if (equalsIgnoreCase(user.username, username)) {
    return "Username is already in use";
  }
  if (equalsIgnoreCase(user.email, email)) {
    return "Email is already in use";
  }
  if (studentId && user.studentId === studentId) {
    return "Student ID is already in use";
  }
  return "User credentials are already in use";
};

class UserController {

  // ── GET /api/users 
  static async getAll(req, res, next) {
    try {
      const page = Math.max(parseInt(req.query.page) || PAGINATION.DEFAULT_PAGE, 1);
      const limit = Math.min(parseInt(req.query.limit) || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
      const offset = (page - 1) * limit;
      const search = req.query.search;

      const where = { isDeleted: false };
      if (search) {
        where[Op.or] = [
          { username: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
          { firstName: { [Op.iLike]: `%${search}%` } },
          { lastName: { [Op.iLike]: `%${search}%` } },
          { studentId: { [Op.iLike]: `%${search}%` } },
        ];
      }
      if (req.query.isActive !== undefined) {
        where.isActive = req.query.isActive === 'true';
      }

      // Count without JOIN to avoid row-inflation from multiple roles per user
      const count = await User.count({ where });

      // Fetch paginated users with roles
      const users = await User.findAll({
        where,
        include: [{ association: "Roles", through: { attributes: [] } }],
        limit,
        offset,
        order: [["created_at", "DESC"]],
      });

      logAudit({
        req,
        action: AUDIT_ACTIONS.USER_LIST_VIEWED,
        resourceType: "user",
        status: "SUCCESS",
        metadata: {
          page,
          limit,
          total: count,
          hasSearch: Boolean(search),
          isActive: req.query.isActive,
        },
      });

      return ResponseFormatter.success(res, {
        users,
        pagination: { total: count, page, limit, totalPages: Math.ceil(count / limit) },
      });
    } catch (err) {
      next(err);
    }
  }

  // ── GET /api/users/:id 
  static async getById(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id, {
        include: [
          { association: "Roles", through: { attributes: [] } },
          { association: "Permissions", through: { attributes: [] } },
        ],
      });
      if (!user) throw new NotFoundError("User not found");

      const { roles, permissions } = await user.getRolesAndPermissions();

      logAudit({
        req,
        action: AUDIT_ACTIONS.USER_PROFILE_VIEWED,
        resourceType: "user",
        resourceId: user.id,
        resourceName: user.username,
        status: "SUCCESS",
      });

      return ResponseFormatter.success(res, { ...user.toJSON(), roles, permissions });
    } catch (err) {
      next(err);
    }
  }

  // ── POST /api/users  (admin creates a user directly) 
  static async create(req, res, next) {
    try {
      const { username, email, password, firstName, lastName, studentId, roleIds = [] } = req.body;
      const normalizedUsername = username.trim().toLowerCase();
      const normalizedEmail = email.trim().toLowerCase();
      const normalizedStudentId = studentId?.trim() || null;
      const normalizedFirstName = firstName?.trim() || null;
      const normalizedLastName = lastName?.trim() || null;
      const credentials = {
        username: normalizedUsername,
        email: normalizedEmail,
        studentId: normalizedStudentId,
      };

      const { user, restored } = await sequelize.transaction(async (transaction) => {
        const matchingUsers = await User.unscoped().findAll({
          where: {
            [Op.or]: [
              { username: { [Op.iLike]: normalizedUsername } },
              { email: { [Op.iLike]: normalizedEmail } },
              ...(normalizedStudentId
                ? [{ studentId: normalizedStudentId }]
                : []),
            ],
          },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const activeConflict = matchingUsers.find(
          (matchingUser) => !matchingUser.isDeleted
        );
        if (activeConflict) {
          throw new ConflictError(
            getUserConflictMessage(activeConflict, credentials)
          );
        }

        if (matchingUsers.length > 1) {
          throw new ConflictError(
            "The supplied credentials belong to different deleted users and cannot be restored together"
          );
        }

        const restoredUser = matchingUsers[0] || null;
        const userValues = {
          username: normalizedUsername,
          email: normalizedEmail,
          password,
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          studentId: normalizedStudentId,
          isDeleted: false,
          isActive: true,
        };

        const savedUser = restoredUser
          ? await restoredUser.update(
              {
                ...userValues,
                twoFactorEnabled: false,
                twoFactorSecret: null,
                recoveryCodes: null,
              },
              { transaction }
            )
          : await User.create(userValues, { transaction });

        const roles = roleIds.length
          ? await Role.findAll({
              where: { id: roleIds },
              transaction,
            })
          : await Role.findAll({
              where: { name: "user" },
              transaction,
            });

        await savedUser.setRoles(roles, { transaction });

        if (restoredUser) {
          await savedUser.setPermissions([], { transaction });
        }

        return { user: savedUser, restored: Boolean(restoredUser) };
      });

      Logger.info(
        `Admin ${restored ? "restored" : "created"} user: ${normalizedUsername}`
      );

      const created = await User.findByPk(user.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      const assignedRoles = (created?.Roles || []).map((r) => r.name);

      await logAudit({
        req,
        action: restored ? AUDIT_ACTIONS.USER_RESTORED : AUDIT_ACTIONS.USER_CREATED,
        resourceType: "user",
        resourceId: user.id,
        resourceName:
          `${normalizedFirstName || ""} ${normalizedLastName || ""}`.trim() ||
          normalizedUsername,
        status: "SUCCESS",
        metadata: {
          restored,
          assignedRoles,
          changedFields: ["username", "email", "password", "firstName", "lastName", "studentId", "roles"],
        },
      });

      return ResponseFormatter.success(
        res,
        created,
        restored ? "User restored successfully" : "User created successfully",
        restored ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  }

  // ── PATCH /api/users/:id 
  static async update(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      if (!user) throw new NotFoundError("User not found");

      const beforeSnapshot = {
        username: user.username,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        studentId: user.studentId,
        avatar: user.avatar,
        isActive: user.isActive,
      };
      const previousRoles = (user.Roles || []).map((r) => r.name);
      const hadAdmin = previousRoles.some((r) => r.toLowerCase() === "admin");

      const { avatar, username, firstName, lastName, studentId, email, isActive, roleIds } = req.body;
      const normalizedUsername = username ?? user.username;
      const normalizedEmail = email ?? user.email;
      const normalizedStudentId =
        studentId === undefined ? user.studentId : studentId?.trim() || null;

      const conflictingUser = await User.scope(null).findOne({
        where: {
          id: { [Op.ne]: user.id },
          [Op.or]: [
            { username: { [Op.iLike]: normalizedUsername } },
            { email: { [Op.iLike]: normalizedEmail } },
            ...(normalizedStudentId ? [{ studentId: normalizedStudentId }] : []),
          ],
        },
        attributes: ["username", "email", "studentId"],
      });

      if (conflictingUser) {
        if (conflictingUser.username.toLowerCase() === normalizedUsername.toLowerCase()) {
          throw new ConflictError("Username is already in use");
        }
        if (conflictingUser.email.toLowerCase() === normalizedEmail.toLowerCase()) {
          throw new ConflictError("Email is already in use");
        }
        throw new ConflictError("Student ID is already in use");
      }

      await user.update({
        avatar,
        username: normalizedUsername,
        firstName,
        lastName,
        studentId: normalizedStudentId,
        email: normalizedEmail,
        isActive,
      });

      let newRoles = previousRoles;
      if (roleIds !== undefined) {
        const roles = roleIds.length ? await Role.findAll({ where: { id: roleIds } }) : [];
        await user.setRoles(roles);
        newRoles = roles.map((r) => r.name);
      }

      const afterSnapshot = {
        username: user.username,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        studentId: user.studentId,
        avatar: user.avatar,
        isActive: user.isActive,
      };
      const diff = buildSafeDiff(beforeSnapshot, afterSnapshot, [
        "username",
        "email",
        "firstName",
        "lastName",
        "studentId",
        "avatar",
        "isActive",
      ]);
      const targetName = `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.username;

      await logAudit({
        req,
        action: AUDIT_ACTIONS.USER_UPDATED,
        resourceType: "user",
        resourceId: user.id,
        resourceName: targetName,
        status: "SUCCESS",
        metadata: diff,
      });

      if (isActive !== undefined && Boolean(beforeSnapshot.isActive) !== Boolean(user.isActive)) {
        await logAudit({
          req,
          action: AUDIT_ACTIONS.USER_STATUS_CHANGED,
          resourceType: "user",
          resourceId: user.id,
          resourceName: targetName,
          status: "SUCCESS",
          metadata: {
            previousIsActive: Boolean(beforeSnapshot.isActive),
            newIsActive: Boolean(user.isActive),
          },
        });
      }

      if (roleIds !== undefined) {
        const hasAdmin = newRoles.some((r) => r.toLowerCase() === "admin");
        const roleAction = !hadAdmin && hasAdmin
          ? AUDIT_ACTIONS.USER_ADMIN_PRIVILEGE_GRANTED
          : hadAdmin && !hasAdmin
            ? AUDIT_ACTIONS.USER_ADMIN_PRIVILEGE_REVOKED
            : AUDIT_ACTIONS.USER_ROLE_UPDATED;
        await logAudit({
          req,
          action: roleAction,
          resourceType: "user",
          resourceId: user.id,
          resourceName: targetName,
          status: "SUCCESS",
          metadata: { previousRoles, newRoles },
        });
      }

      const updated = await User.findByPk(user.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });

      invalidateUserCache(user.id); // clear 30s auth cache so role/status change takes effect
      return ResponseFormatter.success(res, updated, "User updated successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── DELETE /api/users/:id  (soft delete) 
  static async delete(req, res, next) {
    try {
      if (Number(req.params.id) === Number(req.user.id)) {
        throw new ValidationError("You cannot delete your own account");
      }

      const user = await User.findByPk(req.params.id);
      if (!user) throw new NotFoundError("User not found");

      await user.update({ isDeleted: true, isActive: false });
      invalidateUserCache(user.id);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.USER_DELETED,
        resourceType: "user",
        resourceId: user.id,
        resourceName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.username,
        status: "SUCCESS",
        metadata: { softDelete: true },
      });

      Logger.info(`Soft-deleted user ${user.username} by admin ${req.user.id}`);
      return ResponseFormatter.noContent(res, null, "User deleted successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── PATCH /api/users/:id/roles ──
  static async assignRoles(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      if (!user) throw new NotFoundError("User not found");

      const previousRoles = (user.Roles || []).map((r) => r.name);
      const hadAdmin = previousRoles.some((r) => r.toLowerCase() === "admin");

      const { roleIds = [] } = req.body;

      const roles = roleIds.length ? await Role.findAll({ where: { id: roleIds } }) : [];
      await user.addRoles(roles);

      const updated = await User.findByPk(user.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      const newRoles = (updated?.Roles || []).map((r) => r.name);
      const hasAdmin = newRoles.some((r) => r.toLowerCase() === "admin");
      invalidateUserCache(user.id);

      await logAudit({
        req,
        action: !hadAdmin && hasAdmin
          ? AUDIT_ACTIONS.USER_ADMIN_PRIVILEGE_GRANTED
          : AUDIT_ACTIONS.USER_ROLE_UPDATED,
        resourceType: "user",
        resourceId: user.id,
        resourceName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.username,
        status: "SUCCESS",
        metadata: { previousRoles, newRoles, addedRoleIds: roleIds },
      });

      return ResponseFormatter.success(res, updated, "Roles assigned to user successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── PUT /api/users/:id/permissions 
  static async assignPermissions(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });
      if (!user) throw new NotFoundError("User not found");

      const previousPermissions = (user.Permissions || []).map((p) => p.name);

      const { permissionIds = [] } = req.body;

      const perms = permissionIds.length ? await Permission.findAll({ where: { id: permissionIds } }) : [];
      await user.setPermissions(perms);

      const updated = await User.findByPk(user.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });
      const newPermissions = (updated?.Permissions || []).map((p) => p.name);
      invalidateUserCache(user.id);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.USER_PERMISSIONS_UPDATED,
        resourceType: "user",
        resourceId: user.id,
        resourceName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.username,
        status: "SUCCESS",
        metadata: { previousPermissions, newPermissions },
      });

      return ResponseFormatter.success(res, updated, "Permissions assigned to user successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── GET /api/users/:id/avatar (public) 
  // Returns a signed R2 redirect for any user's avatar (no auth required).
  static async getAvatarById(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id, { attributes: ['id', 'avatar'] });
      if (!user || !user.avatar) {
        return res.status(404).json({ success: false, message: 'Avatar not found' });
      }

      const key = extractKeyFromUrl(user.avatar);

      // Legacy external URL — redirect directly
      if (!key) {
        res.set('Cache-Control', 'public, max-age=600');
        return res.redirect(302, user.avatar);
      }

      const signedUrl = await getSignedUrl(
        r2,
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET,
          Key: key,
        }),
        { expiresIn: 3600 }
      );

      res.set('Cache-Control', 'public, max-age=600');
      return res.redirect(302, signedUrl);
    } catch (err) { next(err); }
  }

  // ── POST /api/users/:id/avatar  (admin: upload/replace any user's avatar) ──
  static async uploadAvatarById(req, res, next) {
    try {
      const user = await User.findByPk(req.params.id);
      if (!user) throw new NotFoundError('User not found');

      if (!req.file) {
        return ResponseFormatter.error(res, 'No file provided', 400, 'BAD_REQUEST');
      }

      const result = await uploadToR2(req.file, 'avatar');
      await user.update({ avatar: result.secure_url });

      await logAudit({
        req,
        action: AUDIT_ACTIONS.USER_UPDATED,
        resourceType: 'user',
        resourceId: user.id,
        resourceName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username,
        status: 'SUCCESS',
        metadata: { changedFields: ['avatar'] },
      });

      return ResponseFormatter.success(res, { avatar: result.secure_url }, 'Avatar updated successfully');
    } catch (err) {
      next(err);
    }
  }
}

module.exports = UserController;
