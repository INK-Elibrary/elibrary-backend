// src/controllers/roleController.js
const { Role, Permission } = require("../models");
const ResponseFormatter = require("../utils/responseFormatter");
const { NotFoundError, ConflictError } = require("../utils/errors");
const { logAudit, AUDIT_ACTIONS } = require("../utils/auditLogger");
const { buildSafeDiff } = require("../utils/auditSanitizer");
const { clearUserCache } = require("../middleware/auth");

const isProtectedRole = (role) =>
  role.name.trim().toLowerCase() === "admin";

class RoleController {

  // ── GET /api/roles 
  static async getAll(req, res, next) {
    try {
      const roles = await Role.findAll({
        include: [{ association: "Permissions", through: { attributes: [] } }],
        order: [["name", "ASC"]],
      });
      return ResponseFormatter.success(res, roles);
    } catch (err) {
      next(err);
    }
  }

  // ── GET /api/roles/:id 
  static async getById(req, res, next) {
    try {
      const role = await Role.findByPk(req.params.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });
      if (!role) throw new NotFoundError("Role not found");
      return ResponseFormatter.success(res, role);
    } catch (err) {
      next(err);
    }
  }

  // ── POST /api/roles 
  static async create(req, res, next) {
    try {
      const { name, description, permissionIds = [] } = req.body;

      const existing = await Role.findOne({ where: { name } });
      if (existing) throw new ConflictError(`Role '${name}' already exists`);

      const role = await Role.create({ name, description });

      // Assign permissions if provided
      let assignedPermissions = [];
      if (permissionIds.length > 0) {
        const permissions = await Permission.findAll({ where: { id: permissionIds } });
        await role.setPermissions(permissions);
        assignedPermissions = permissions.map((p) => p.name);
      }

      await logAudit({
        req,
        action: AUDIT_ACTIONS.ROLE_CREATED,
        resourceType: "role",
        resourceId: role.id,
        resourceName: role.name,
        status: "SUCCESS",
        metadata: { permissionIds, assignedPermissions },
      });

      // Return role with its permissions
      const created = await Role.findByPk(role.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });

      return ResponseFormatter.success(res, created, "Role created successfully", 201);
    } catch (err) {
      next(err);
    }
  }

  // ── PUT /api/roles/:id 
  static async update(req, res, next) {
    try {
      const role = await Role.findByPk(req.params.id);
      if (!role) throw new NotFoundError("Role not found");

      const { name, description } = req.body;

      if (
        isProtectedRole(role) &&
        name &&
        name.trim().toLowerCase() !== "admin"
      ) {
        throw new ConflictError("The Admin role name cannot be changed");
      }

      if (name && name !== role.name) {
        const existing = await Role.findOne({ where: { name } });
        if (existing) throw new ConflictError(`Role name '${name}' is already taken`);
      }

      const beforeSnapshot = { name: role.name, description: role.description };
      await role.update({ name, description });
      clearUserCache();
      const diff = buildSafeDiff(beforeSnapshot, { name: role.name, description: role.description }, ["name", "description"]);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.ROLE_UPDATED,
        resourceType: "role",
        resourceId: role.id,
        resourceName: role.name,
        status: "SUCCESS",
        metadata: diff,
      });

      return ResponseFormatter.success(res, role, "Role updated successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── DELETE /api/roles/:id 
  static async delete(req, res, next) {
    try {
      const role = await Role.findByPk(req.params.id);
      if (!role) throw new NotFoundError("Role not found");
      if (isProtectedRole(role)) {
        throw new ConflictError("The Admin role cannot be deleted");
      }

      await role.destroy();
      clearUserCache();

      await logAudit({
        req,
        action: AUDIT_ACTIONS.ROLE_DELETED,
        resourceType: "role",
        resourceId: role.id,
        resourceName: role.name,
        status: "SUCCESS",
      });

      return ResponseFormatter.success(res, null, "Role deleted successfully");
    } catch (err) {
      next(err);
    }
  }

  // ── PUT /api/roles/:id/permissions 
  // Full sync — replaces all permissions on this role with the given list
  static async assignRolePermissions(req, res, next) {
    try {
      const role = await Role.findByPk(req.params.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });
      if (!role) throw new NotFoundError("Role not found");

      const previousPermissions = (role.Permissions || []).map((p) => p.name);
      const { permissionIds = [] } = req.body;

      const permissions = permissionIds.length
        ? await Permission.findAll({ where: { id: permissionIds } })
        : [];

      await role.setPermissions(permissions);
      clearUserCache();
      const newPermissions = permissions.map((p) => p.name);

      await logAudit({
        req,
        action: AUDIT_ACTIONS.ROLE_PERMISSIONS_UPDATED,
        resourceType: "role",
        resourceId: role.id,
        resourceName: role.name,
        status: "SUCCESS",
        metadata: { previousPermissions, newPermissions },
      });

      // Return role with updated permissions
      const updated = await Role.findByPk(role.id, {
        include: [{ association: "Permissions", through: { attributes: [] } }],
      });
      return ResponseFormatter.success(res, updated, "Permissions assigned to role successfully");
    } catch (err) {
      next(err);
    }
  }
}

module.exports = RoleController;
