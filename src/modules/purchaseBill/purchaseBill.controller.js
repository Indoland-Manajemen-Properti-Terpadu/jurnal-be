const httpStatus = require('http-status');
const { periodFilter } = require('../purchase/purchase.period');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const { exportList } = require('../purchase/purchase.list.controller');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseBill.service');
const report = require('./purchaseBill.report');
const release = require('./purchaseBill.release');
const credit = require('./purchaseBill.credit');
const expenseService = require('./purchaseBill.expense.service');
const { printPurchaseBill } = require('../purchase/purchase.print');

module.exports.createPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseBill(req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Faktur vendor berhasil dicatat',
    await service.toView(doc, req.site.id)
  );
});

module.exports.previewPurchaseBill = catchAsync(async (req, res) => {
  const result = await service.previewPurchaseBill(req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau faktur vendor', result);
});

module.exports.getBillableSources = catchAsync(async (req, res) => {
  const result = await service.getBillableSources(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Dokumen yang siap difaktur', result);
});

module.exports.getPurchaseBills = catchAsync(async (req, res) => {
  const result = await service.getPurchaseBills(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar faktur vendor berhasil diambil', result);
});

module.exports.getPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseBillById(req.params.billId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail faktur vendor berhasil diambil',
    await service.toView(doc, req.site.id)
  );
});

module.exports.updatePurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseBill(req.params.billId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Faktur vendor berhasil diubah', await service.toView(doc, req.site.id));
});

module.exports.updatePurchaseBillTags = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseBillTags(req.params.billId, req.body.tags, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Tag faktur vendor berhasil diubah',
    await service.toView(doc, req.site.id)
  );
});

module.exports.verifyPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.verifyPurchaseBill(req.params.billId, req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Faktur vendor berhasil diverifikasi dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.reclassifyInventoryPriceVariance = catchAsync(async (req, res) => {
  const doc = await service.reclassifyInventoryPriceVariance(req.params.billId, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Selisih harga faktur direklasifikasi; pembayaran tidak berubah',
    await service.toView(doc, req.site.id)
  );
});

module.exports.voidPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseBill(req.params.billId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Faktur vendor berhasil dibatalkan',
    await service.toView(doc, req.site.id)
  );
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseBillAttachments(req.params.billId, req.files, req.body.kind, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await service.toView(doc, req.site.id));
});

module.exports.getPayablesBySupplier = catchAsync(async (req, res) => {
  const result = await report.getPayablesBySupplier(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Laporan hutang per vendor berhasil diambil', result);
});

module.exports.exportPayablesBySupplier = catchAsync(async (req, res) => {
  const buffer = await report.exportPayablesBySupplier(req.site.id, req.query);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename=hutang-per-vendor.xlsx',
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.getVendorCredits = catchAsync(async (req, res) => {
  const result = await credit.getVendorCredits(req.site.id, req.query.vendor);
  return ApiResponse.success(res, httpStatus.OK, 'Kredit vendor berhasil diambil', result);
});

module.exports.applyCredit = catchAsync(async (req, res) => {
  const doc = await credit.applyCredit(req.params.billId, req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Kredit vendor berhasil dialokasikan ke faktur',
    await service.toView(doc, req.site.id)
  );
});

module.exports.unapplyCredit = catchAsync(async (req, res) => {
  const doc = await credit.unapplyCredit(req.params.billId, req.params.applicationId, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Alokasi kredit vendor berhasil dibatalkan',
    await service.toView(doc, req.site.id)
  );
});

module.exports.printPurchaseBill = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchaseBill(req.params.billId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.previewRetentionRelease = catchAsync(async (req, res) => {
  const { order, state, ...preview } = await release.previewRetentionRelease(req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau pelepasan retensi', {
    purchaseOrder: { id: order.id, transactionNumber: order.transactionNumber },
    state,
    ...preview,
  });
});

module.exports.createRetentionRelease = catchAsync(async (req, res) => {
  const doc = await release.createRetentionRelease(req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Retensi berhasil dilepas', await service.toView(doc, req.site.id));
});

module.exports.getRetentionPayables = catchAsync(async (req, res) => {
  const result = await release.getRetentionPayables(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Hutang retensi berhasil diambil', result);
});

module.exports.getRetentionTasks = catchAsync(async (req, res) => {
  const result = await release.getRetentionTasks(req.site.id, { dateFilter: periodFilter(req.query) });
  return ApiResponse.success(res, httpStatus.OK, 'Tugas retensi berhasil diambil', result);
});

const expenseView = async (doc, req) => expenseService.getExpense(doc._id, req.site.id, req.user);

module.exports.getExpenses = catchAsync(async (req, res) => {
  const result = await expenseService.getExpenses(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar biaya berhasil diambil', result);
});

module.exports.getExpenseTags = catchAsync(async (req, res) => {
  const tags = await expenseService.getExpenseTags(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Tag biaya berhasil diambil', tags);
});

module.exports.createExpenseTag = catchAsync(async (req, res) => {
  const tag = await expenseService.createExpenseTag(req.body.name, req.site.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Tag biaya berhasil dibuat', tag);
});

module.exports.createExpenseDraft = catchAsync(async (req, res) => {
  const doc = await expenseService.createExpenseDraft(req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Draf biaya berhasil disimpan', await expenseView(doc, req));
});

module.exports.getExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.getExpense(req.params.expenseId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Detail biaya berhasil diambil', doc);
});

module.exports.updateExpenseDraft = catchAsync(async (req, res) => {
  const doc = await expenseService.updateExpenseDraft(req.params.expenseId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Draf biaya berhasil diubah', await expenseView(doc, req));
});

module.exports.submitExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.submitExpense(req.params.expenseId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya berhasil diajukan untuk verifikasi', await expenseView(doc, req));
});

module.exports.previewExpenseDraft = catchAsync(async (req, res) => {
  const result = await expenseService.previewExpenseDraft(req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau perhitungan biaya', result);
});

module.exports.previewExpenseVerification = catchAsync(async (req, res) => {
  const result = await expenseService.previewExpenseVerification(req.params.expenseId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau perhitungan biaya', result);
});

module.exports.verifyExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.verifyExpense(req.params.expenseId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya berhasil diverifikasi', await expenseView(doc, req));
});

module.exports.returnExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.returnExpense(req.params.expenseId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya dikembalikan ke pengaju', await expenseView(doc, req));
});

module.exports.approveExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.approveExpense(req.params.expenseId, req.body.note, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Persetujuan biaya berhasil dicatat', await expenseView(doc, req));
});

module.exports.rejectExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.rejectExpense(req.params.expenseId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya ditolak', await expenseView(doc, req));
});

module.exports.cancelExpense = catchAsync(async (req, res) => {
  const doc = await expenseService.voidExpense(req.params.expenseId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya berhasil dibatalkan', await expenseView(doc, req));
});

module.exports.uploadExpenseAttachments = catchAsync(async (req, res) => {
  const doc = await expenseService.addExpenseAttachments(req.params.expenseId, req.files, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Bukti biaya berhasil diunggah', await expenseView(doc, req));
});

module.exports.exportList = exportList('bills');

module.exports.exportDocument = exportDocument('bills', 'billId');

const expenseExports = require('./purchaseBill.expense.export');

const exportExpense = (detail) =>
  catchAsync(async (req, res) => {
    const format = req.query.format || 'xlsx';
    const result = detail
      ? await expenseExports.exportExpenseDocument(req.params.expenseId, req.site.id, req.user, format)
      : await expenseExports.exportExpenseList(req.site.id, req.query, req.user);
    const types = {
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv; charset=utf-8',
      pdf: 'application/pdf',
    };
    res.set({
      'Content-Type': types[format],
      'Content-Disposition': `attachment; filename="${result.filename}"`,
      'Content-Length': result.buffer.length,
    });
    return res.send(result.buffer);
  });
module.exports.exportExpenseList = exportExpense(false);
module.exports.exportExpenseDocument = exportExpense(true);
