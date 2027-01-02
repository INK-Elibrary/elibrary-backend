// src/controllers/permissionController.js
const { Permission, Role } = require("../models");
const { Op } = require("sequelize");
const ResponseFormatter = require("../utils/responseFormatter");
const { NotFoundError, ConflictError } = require("../utils/errors");
const { logAudit, AUDIT_ACTIONS } = require("../utils/auditLogger");
const { buildSafeDiff } = require("../utils/auditSanitizer");
const { clearUserCache } = require("../middleware/auth");

class PermissionController {

  // ── GET /api/permissions 
  static async getAll(req, res, next) {
    try {
      const { search } = req.query;

      const where = search
        ? {
          [Op.or]: [
            { name: { [Op.iLike]: `%${search}%` } },
            { description: { [Op.iLike]: `%${search}%` } },
          ],
        }
        : {};

      const permissions = await Permission.findAll({
        where,
        include: [{ association: "Roles", through: { attributes: [] } }],
        order: [["name", "ASC"]],
      });

      return ResponseFormatter.success(res, permissions);
    } catch (err) {
      next(err);
    }
  }

  // ── GET /api/permissions/:id 
  static async getById(req, res, next) {
    try {
      const permission = await Permission.findByPk(req.params.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      if (!permission) throw new NotFoundError("Permission not found");
      return ResponseFormatter.success(res, permission);
    } catch (err) {
      next(err);
    }
  }

  // ── POST /api/permissions 
  static async create(req, res, next) {
    try {
      const { name, description } = req.body;

      const existing = await Permission.findOne({ where: { name } });
      if (existing) throw new ConflictError(`Permission '${name}' already exists`);

      const permission = await Permission.create({ name, description });

      await logAudit({
        req,
        action: AUDIT_ACTIONS.PERMISSION_CREATED,
        resourceType: "permission",
        resourceId: permission.id,
        resourceName: permission.name,
        status: "SUCCESS",
      });

      return ResponseFormatter.success(res, permission, "Permission created successfully", 201);
    } catch (err) {
      next(err);
    }
  }

  // ── PUT /api/permissions/:id 
  static async update(req, res, next) {
    try {
      const permission = await Permission.findByPk(req.params.id);
      if (!permission) throw new NotFoundError("Permission not found");

      const { name, description } = req.body;

      if (name && name !== permission.name) {
        const existing = await Permission.findOne({ where: { name } });
        if (existing) throw new ConflictError(`Permission name '${name}' is already taken`);
      }

      const beforeSnapshot = { name: permission.name, description: permission.description };
      await permission.update({ name, description });
      clearUserCache();
      const diff = buildSafeDiff(beforeSnapshot, { name: permission.name, description: permission.description }, ["name", "description"]);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.PERMISSION_UPDATED,
        resourceType: "permission",
        resourceId: permission.id,
        resourceName: permission.name,
        status: "SUCCESS",
        metadata: diff,
      });

      return ResponseFormatter.success(res, permission, "Permission updated successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── DELETE /api/permissions/:id 
  static async delete(req, res, next) {
    try {
      const permission = await Permission.findByPk(req.params.id);
      if (!permission) throw new NotFoundError("Permission not found");

      await permission.destroy();
      clearUserCache();

      await logAudit({
        req,
        action: AUDIT_ACTIONS.PERMISSION_DELETED,
        resourceType: "permission",
        resourceId: permission.id,
        resourceName: permission.name,
        status: "SUCCESS",
      });

      return ResponseFormatter.noContent(res, null, "Permission deleted successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── PUT /api/permissions/:id/roles 
  // Full sync — replaces all roles on this permission with the given list
  static async assignRoles(req, res, next) {
    try {
      const permission = await Permission.findByPk(req.params.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      if (!permission) throw new NotFoundError("Permission not found");

      const previousRoles = (permission.Roles || []).map((r) => r.name);
      const { roleIds = [] } = req.body;

      const roles = roleIds.length
        ? await Role.findAll({ where: { id: roleIds } })
        : [];

      await permission.setRoles(roles);
      clearUserCache();
      const newRoles = roles.map((r) => r.name);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.PERMISSION_ROLES_UPDATED,
        resourceType: "permission",
        resourceId: permission.id,
        resourceName: permission.name,
        status: "SUCCESS",
        metadata: { previousRoles, newRoles },
      });

      // Return permission with updated roles
      const updated = await Permission.findByPk(permission.id, {
        include: [{ association: "Roles", through: { attributes: [] } }],
      });
      return ResponseFormatter.success(res, updated, "Roles assigned to permission successfully");
    } catch (err) {
      next(err);
    }
  }
}

module.exports = PermissionController;