const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./agingReport.service');
const exporter = require('./agingReport.export');

const handler = (kind, format) =>
  catchAsync(async (req, res) => {
    const report = await service.getReport(
      req.site.id,
      kind,
      format ? { asOf: req.query.asOf, groupBy: 'party' } : req.query
    );
    if (!format) return ApiResponse.success(res, httpStatus.OK, 'Laporan umur berhasil dimuat', report);
    const company = await getReportCompany(req.site);
    const ext = format === 'print' ? 'pdf' : format;
    const contentTypes = {
      pdf: 'application/pdf',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv; charset=utf-8',
    };
    const builders = { pdf: exporter.toPdf, xlsx: exporter.toXlsx, csv: exporter.toCsv };
    const body = await builders[ext](report, company);
    res.setHeader('Content-Type', contentTypes[ext]);
    res.setHeader(
      'Content-Disposition',
      `${format === 'print' ? 'inline' : 'attachment'}; filename="${exporter.fileName(report, ext)}"`
    );
    return res.send(body);
  });

module.exports = { handler };
