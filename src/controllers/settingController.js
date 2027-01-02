// src/controllers/settingController.js
const { Op } = require("sequelize");
const { Setting } = require("../models");
const ResponseFormatter = require("../utils/responseFormatter");
const { logAudit, AUDIT_ACTIONS } = require("../utils/auditLogger");
const { buildSafeDiff } = require("../utils/auditSanitizer");

class SettingController {
    // ── GET /api/settings
    static async getAll(req, res, next) {
        try {
            const settingsRows = await Setting.findAll();
            const settings = {};

            settingsRows.forEach(row => {
                let value = row.value;
                if (row.type === "json" && value) {
                    try { value = JSON.parse(value); } catch (e) { console.error("Parse error for key", row.key); }
                } else if (row.type === "boolean") {
                    value = value === "true";
                } else if (row.type === "number") {
                    value = Number(value);
                }
                settings[row.key] = value;
            });

            logAudit({
                req,
                action: AUDIT_ACTIONS.SETTING_VIEWED,
                resourceType: "setting",
                status: "SUCCESS",
                metadata: { count: settingsRows.length },
            });

            return ResponseFormatter.success(res, settings);
        } catch (err) {
            next(err);
        }
    }

    // ── POST /api/settings
    static async updateBatch(req, res, next) {
        try {
            const settingsData = req.body || {}; // Expecting { key: value, ... }
            const keys = Object.keys(settingsData);
            const group = req.query.group || "general";

            // Capture previous values so diff logs only changedFields (and never raw secrets)
            const existingRows = keys.length
                ? await Setting.findAll({ where: { key: { [Op.in]: keys } } })
                : [];
            const beforeMap = {};
            for (const row of existingRows) {
                let parsed = row.value;
                if (row.type === "json" && parsed) {
                    try { parsed = JSON.parse(parsed); } catch { /* leave as string */ }
                } else if (row.type === "boolean") {
                    parsed = parsed === "true";
                } else if (row.type === "number") {
                    parsed = Number(parsed);
                }
                beforeMap[row.key] = parsed;
            }

            const records = keys.map(key => {
                let value = settingsData[key];
                let type = "string";

                if (typeof value === "object" && value !== null) {
                    value = JSON.stringify(value);
                    type = "json";
                } else if (typeof value === "boolean") {
                    value = value ? "true" : "false";
                    type = "boolean";
                } else if (typeof value === "number") {
                    value = String(value);
                    type = "number";
                }

                return { key, value, type, group };
            });

            if (records.length) {
                await Setting.bulkCreate(records, {
                    updateOnDuplicate: ['value', 'type', 'group', 'updated_at'],
                });
            }

            const diff = buildSafeDiff(beforeMap, settingsData, keys);
            await logAudit({
                req,
                action: AUDIT_ACTIONS.SETTING_UPDATED,
                resourceType: "setting",
                resourceName: group,
                status: "SUCCESS",
                metadata: { group, ...diff },
            });

            return ResponseFormatter.success(res, null, "Settings updated successfully");
        } catch (err) {
            next(err);
        }
    }
}

module.exports = SettingController;
