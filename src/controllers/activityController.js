const { Activity, User, Role } = require("../models");
const {
  Op,
  col,
  fn,
  where: sequelizeWhere,
} = require("sequelize");
const ResponseFormatter = require("../utils/responseFormatter");

class ActivityController {
  /**
   * Get paginated and filtered audit/activity logs (read-only, append-only)
   */
  static async getActivities(req, res, next) {
    try {
      const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
      const offset = (pageNum - 1) * limitNum;
      const type = req.query.type || "all";
      const action = req.query.action || "all";
      const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "ALL";
      const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
      const userId = req.query.userId || null;
      const resourceId = req.query.resourceId || null;
      const requestId = typeof req.query.requestId === "string" ? req.query.requestId.trim() : "";
      const days = req.query.days || null;

      // Build where clause
      const where = {};

      if (type !== "all") {
        where.targetType = type;
      }

      if (action !== "all") {
        // Public book views are analytics events, not security audit logs
        where.action = action === "view" ? { [Op.eq]: "__excluded__" } : action;
      } else {
        where.action = { [Op.ne]: "view" };
      }

      if (status === "SUCCESS" || status === "FAILURE") {
        where.status = status;
      }

      if (userId) {
        where.userId = userId;
      }

      if (resourceId && /^\d+$/.test(String(resourceId).trim())) {
        where.targetId = Number(resourceId);
      }

      if (requestId) {
        where.requestId = requestId;
      }

      if (days && days !== "all") {
        const daysInt = parseInt(days, 10);
        if (!Number.isNaN(daysInt)) {
          const dateLimit = new Date();
          if (daysInt === 1) {
            dateLimit.setUTCHours(0, 0, 0, 0);
          } else {
            dateLimit.setUTCDate(dateLimit.getUTCDate() - daysInt);
          }
          where.createdAt = {
            [Op.gte]: dateLimit,
          };
        }
      }

      if (search) {
        where[Op.or] = [
          { action: { [Op.iLike]: `%${search}%` } },
          { targetName: { [Op.iLike]: `%${search}%` } },
          { errorReason: { [Op.iLike]: `%${search}%` } },
          { requestId: { [Op.iLike]: `%${search}%` } },
          { "$User.first_name$": { [Op.iLike]: `%${search}%` } },
          { "$User.last_name$": { [Op.iLike]: `%${search}%` } },
          { "$User.username$": { [Op.iLike]: `%${search}%` } },
          { "$User.email$": { [Op.iLike]: `%${search}%` } },
          sequelizeWhere(
            fn(
              "concat_ws",
              " ",
              col("User.first_name"),
              col("User.last_name")
            ),
            { [Op.iLike]: `%${search}%` }
          ),
        ];
      }

      const userInclude = {
        model: User.unscoped(),
        as: "User",
        attributes: ["id", "username", "email", "firstName", "lastName"],
        required: false,
      };

      // The paginated activity query only joins the one-to-one actor.
      // Roles are loaded in one batched query below to avoid both N+1
      // requests and pagination inflation for users with multiple roles.
      const [count, rows] = await Promise.all([
        Activity.count({ where, include: [userInclude] }),
        Activity.findAll({
          where,
          include: [userInclude],
          order: [["createdAt", "DESC"]],
          limit: limitNum,
          offset,
          subQuery: false,
        }),
      ]);

      const userIds = [
        ...new Set(rows.map((activity) => activity.userId).filter(Boolean)),
      ];
      const usersWithRoles = userIds.length
        ? await User.unscoped().findAll({
            where: { id: { [Op.in]: userIds } },
            attributes: ["id"],
            include: [
              {
                model: Role,
                as: "Roles",
                attributes: ["name"],
                through: { attributes: [] },
              },
            ],
          })
        : [];
      const roleByUserId = new Map(
        usersWithRoles.map((user) => [
          String(user.id),
          user.Roles?.[0]?.name || "user",
        ])
      );

      const activities = rows.map((act) => {
        const fullName = act.User
          ? (`${act.User.firstName || ""} ${act.User.lastName || ""}`).trim() || act.User.username
          : "System";
        const resolvedRole =
          act.actorRole ||
          (act.User ? roleByUserId.get(String(act.User.id)) || "user" : null);
        const utcTimestamp =
          act.createdAt instanceof Date
            ? act.createdAt.toISOString()
            : act.createdAt;
        const resolvedResourceId =
          act.targetId !== null && act.targetId !== undefined
            ? String(act.targetId)
            : act.metadata?.resourceId || null;

        return {
          // Existing fields (backward compatibility with elibrary-admin)
          id: String(act.id),
          user: {
            name: fullName,
            email: act.User?.email || null,
            initials:
              act.User?.firstName && act.User?.lastName
                ? (act.User.firstName[0] + act.User.lastName[0]).toUpperCase()
                : act.User?.username?.substring(0, 2).toUpperCase() || "SY",
            role: resolvedRole || "system",
          },
          action: act.action,
          target: act.targetName,
          type: act.targetType,
          metadata: act.metadata,
          timestamp: utcTimestamp,

          // Structured audit schema fields
          actorId: act.userId !== null && act.userId !== undefined ? String(act.userId) : null,
          actorRole: resolvedRole,
          resourceType: act.targetType,
          resourceId: resolvedResourceId,
          status: act.status || "SUCCESS",
          errorReason: act.errorReason || null,
          ipAddress: act.ipAddress || null,
          userAgent: act.userAgent || null,
          requestId: act.requestId || null,
          createdAt: utcTimestamp,
        };
      });

      return ResponseFormatter.success(res, {
        activities,
        pagination: {
          total: count,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(count / limitNum),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = ActivityController;
