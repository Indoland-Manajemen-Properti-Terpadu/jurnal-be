const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const { getReportCompany } = require('../../utils/reportCompany');
const settingService = require('../setting/setting.service');
const exporter = require('./saleDocument.export');

const exportDocument = (kind, load, param) =>
  catchAsync(async (req, res) => {
    const { format } = req.params;
    if (!['xlsx', 'csv'].includes(format)) throw new ApiError(httpStatus.BAD_REQUEST, 'Format ekspor tidak valid');
    const doc = await load(req.params[param], req);
    const [company, precision] = await Promise.all([
      getReportCompany(req.site),
      doc.precision ?? settingService.getDecimalPrecision(req.site.id),
    ]);
    const body =
      format === 'xlsx'
        ? await exporter.toXlsx(kind, doc, company, precision)
        : exporter.toCsv(kind, doc, company, precision);
    res.setHeader(
      'Content-Type',
      format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${exporter.filename(doc.transactionNumber, format)}"`);
    return res.send(body);
  });

module.exports = { exportDocument };
