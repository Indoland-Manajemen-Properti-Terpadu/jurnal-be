const catchAsync = require('../utils/catchAsync');
const pick = require('../utils/pick');
const { rbacAuditLogService } = require('../services');

const getRbacAuditLogs = catchAsync(async (req, res) => {
  const filter = { ...pick(req.query, ['action', 'targetType', 'targetId']), site: req.site.id };
  const options = { sortBy: 'createdAt:desc', ...pick(req.query, ['sortBy', 'limit', 'page']) };
  const result = await rbacAuditLogService.queryLogs(filter, options);
  res.send(result);
});

module.exports = { getRbacAuditLogs };
