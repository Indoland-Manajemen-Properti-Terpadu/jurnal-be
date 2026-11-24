const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./expense.service');

const view = (doc, req) => service.toView(doc, req.site.id, req.user);

module.exports.createExpense = catchAsync(async (req, res) => {
  const doc = await service.createExpense(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Biaya diajukan, menunggu persetujuan', await view(doc, req));
});

module.exports.getExpenses = catchAsync(async (req, res) => {
  const result = await service.getExpenses(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar biaya berhasil diambil', result);
});

module.exports.getExpense = catchAsync(async (req, res) => {
  const doc = await service.getExpenseById(req.params.expenseId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail biaya berhasil diambil', await view(doc, req));
});

module.exports.updateExpense = catchAsync(async (req, res) => {
  const doc = await service.updateExpense(req.params.expenseId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya berhasil diubah', await view(doc, req));
});

module.exports.voidExpense = catchAsync(async (req, res) => {
  const doc = await service.voidExpense(req.params.expenseId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya berhasil dibatalkan', await view(doc, req));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addExpenseAttachments(req.params.expenseId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await view(doc, req));
});

module.exports.payExpense = catchAsync(async (req, res) => {
  const doc = await service.payExpense(req.params.expenseId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pembayaran biaya berhasil dicatat dan dijurnal', await view(doc, req));
});

module.exports.getExpensePayments = catchAsync(async (req, res) => {
  const result = await service.getExpensePayments(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar pembayaran biaya berhasil diambil', result);
});

module.exports.voidExpensePayment = catchAsync(async (req, res) => {
  const payment = await service.voidExpensePayment(req.params.paymentId, req.body.reason, req.site.id, req.user.id);
  const expense = await service.getExpenseById(payment.expense, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pembayaran biaya berhasil dibatalkan', await view(expense, req));
});

module.exports.approveExpense = catchAsync(async (req, res) => {
  const doc = await service.approveExpense(req.params.expenseId, req.body.note, req.site.id, req.user);
  const message = doc.journalTransaction ? 'Biaya disetujui dan dijurnal' : 'Persetujuan dicatat';
  return ApiResponse.success(res, httpStatus.OK, message, await view(doc, req));
});

module.exports.rejectExpense = catchAsync(async (req, res) => {
  const doc = await service.rejectExpense(req.params.expenseId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Biaya ditolak', await view(doc, req));
});

module.exports.getExpenseReport = catchAsync(async (req, res) => {
  const report = await service.getExpenseReport(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Laporan biaya berhasil diambil', report);
});
