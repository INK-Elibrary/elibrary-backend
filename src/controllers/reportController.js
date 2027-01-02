const ResponseFormatter = require('../utils/responseFormatter');
const { getReport } = require('../services/reportService');
const { exportReport, MAX_EXPORT_ROWS } = require('../services/reportExportService');
const { logAudit, AUDIT_ACTIONS } = require('../utils/auditLogger');

function actorName(user) {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || user.email;
}

class ReportController {
  static async get(req, res, next) {
    try {
      const data = await getReport(req.params.type, req.reportFilters || req.query);
      logAudit({
        req,
        action: AUDIT_ACTIONS.REPORT_VIEWED,
        resourceType: 'report',
        resourceName: req.params.type,
        status: 'SUCCESS',
        metadata: { filters: data.filters },
      });
      return ResponseFormatter.success(res, data, `${req.params.type} report retrieved successfully`);
    } catch (error) {
      next(error);
    }
  }

  static async export(req, res, next) {
    try {
      const filters = { ...(req.reportFilters || {}), page: 1, limit: MAX_EXPORT_ROWS, exportAll: true };
      const data = await getReport(req.params.type, filters);
      const file = await exportReport({
        type: req.params.type,
        format: req.params.format,
        data,
        generatedBy: actorName(req.user),
      });
      await logAudit({
        req,
        action: AUDIT_ACTIONS.DATA_EXPORTED,
        resourceType: 'report',
        resourceName: req.params.type,
        status: 'SUCCESS',
        metadata: { format: req.params.format, filters: data.filters, totalRecords: data.pagination.totalItems },
      });
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.setHeader('Content-Length', file.buffer.length);
      return res.send(file.buffer);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = ReportController;
