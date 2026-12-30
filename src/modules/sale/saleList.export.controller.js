const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const { getReportCompany } = require('../../utils/reportCompany');
const exporter = require('./saleList.export');
const settingService = require('../setting/setting.service');

/** Fetch every page with the same filters and sort used by the on-screen list. */
const allPages = async (load, query) => {
  const options = { ...query, page: 1, limit: 100 };
  const first = await load(options);
  const docs = [...(first.data || first.results || [])];
  const total = first.pagination?.total ?? first.totalResults ?? docs.length;
  const appendPage = async (page) => {
    if (docs.length >= total) return;
    const next = await load({ ...options, page });
    const batch = next.data || next.results || [];
    if (!batch.length) return;
    docs.push(...batch);
    await appendPage(page + 1);
  };
  await appendPage(2);
  return docs;
};

const exportList = (kind, load, { paginated = true } = {}) =>
  catchAsync(async (req, res) => {
    const { format } = req.params;
    if (!['pdf', 'xlsx', 'csv'].includes(format)) throw new ApiError(httpStatus.BAD_REQUEST, 'Format ekspor tidak valid');
    const [docs, company, precision] = await Promise.all([
      paginated ? allPages((query) => load(req.site.id, query), req.query) : load(req.site.id, req.query),
      getReportCompany(req.site),
      settingService.getDecimalPrecision(req.site.id),
    ]);
    const report = exporter.build(kind, docs, company, req.query, new Date(), precision);
    let body;
    if (format === 'pdf') body = await exporter.toPdf(report, company);
    else if (format === 'xlsx') body = await exporter.toXlsx(report);
    else body = exporter.toCsv(report);
    const mime = {
      pdf: 'application/pdf',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv; charset=utf-8',
    };
    res.setHeader('Content-Type', mime[format]);
    const filenames = {
      invoices: 'Faktur-Penjualan',
      quotes: 'Penawaran',
      orders: 'Pesanan-Penjualan',
      payments: 'Pembayaran-Masuk',
    };
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filenames[kind]}-${new Date().toISOString().slice(0, 10)}.${format}"`
    );
    return res.send(body);
  });
module.exports = { exportList, allPages };
