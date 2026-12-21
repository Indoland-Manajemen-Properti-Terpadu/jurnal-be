const catchAsync = require('../../utils/catchAsync');
const { exportPurchaseList } = require('./purchase.list.service');

const CONTENT_TYPE = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
};

/** Download a purchase list using the filter validation and read permission of its own module. */
const exportList = (kind) =>
  catchAsync(async (req, res) => {
    const format = req.query.format || 'xlsx';
    const { buffer, filename } = await exportPurchaseList(kind, req.site.id, req.query, req.user);
    res.set({
      'Content-Type': CONTENT_TYPE[format],
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    return res.send(buffer);
  });

module.exports = { exportList };
