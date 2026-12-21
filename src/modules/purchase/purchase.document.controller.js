const catchAsync = require('../../utils/catchAsync');
const { exportPurchaseDocument } = require('./purchase.document.service');

const CONTENT_TYPE = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
};

/** Download a detail document with its module's READ permission and validated document ID. */
const exportDocument = (kind, idParam) =>
  catchAsync(async (req, res) => {
    const format = req.query.format || 'xlsx';
    const { buffer, filename } = await exportPurchaseDocument(kind, req.params[idParam], req.site.id, req.user, format);
    res.set({
      'Content-Type': CONTENT_TYPE[format],
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    return res.send(buffer);
  });

module.exports = { exportDocument };
