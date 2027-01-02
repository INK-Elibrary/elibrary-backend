const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/database");

const APPEND_ONLY_ERROR =
  "Audit logs are append-only and cannot be modified or deleted";

function rejectMutation() {
  throw new Error(APPEND_ONLY_ERROR);
}

const Activity = sequelize.define(
  "Activity",
  {
    id: {
      type: DataTypes.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    userId: {
      type: DataTypes.BIGINT,
      allowNull: true,
      field: "user_id",
    },
    actorRole: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: "actor_role",
    },
    action: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    targetId: {
      type: DataTypes.BIGINT,
      allowNull: true,
      field: "target_id",
    },
    targetName: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: "target_name",
    },
    targetType: {
      type: DataTypes.STRING(50),
      allowNull: false,
      field: "target_type",
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "SUCCESS",
      validate: {
        isIn: [["SUCCESS", "FAILURE"]],
      },
    },
    errorReason: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: "error_reason",
    },
    metadata: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    ipAddress: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "ip_address",
    },
    userAgent: {
      type: DataTypes.STRING(512),
      allowNull: true,
      field: "user_agent",
    },
    requestId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "request_id",
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      field: "created_at",
    },
  },
  {
    tableName: "activities",
    timestamps: false,
    indexes: [
      { fields: ["target_type", "target_id"] },
      { fields: ["user_id"] },
      { fields: ["action"] },
      { fields: ["created_at"] },
      { fields: ["status"] },
      { fields: ["request_id"] },
    ],
    hooks: {
      beforeUpdate: rejectMutation,
      beforeBulkUpdate: rejectMutation,
      beforeDestroy: rejectMutation,
      beforeBulkDestroy: rejectMutation,
    },
  }
);

module.exports = Activity;
