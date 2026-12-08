const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiError = require('../../utils/ApiError');
const ApiResponse = require('../../utils/ApiResponse');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { PettyCashAdvance } = require('./pettyCashAdvance.model');
const { PettyCashAttachment } = require('./pettyCashSupport.model');
const fundService = require('./pettyCashFund.service');
const voucherService = require('./pettyCashVoucher.service');
const countService = require('./pettyCashCount.service');
const reimbursementService = require('./pettyCashReimbursement.service');
const advanceService = require('./pettyCashAdvance.service');
const reportService = require('./pettyCashReport.service');
const lookupService = require('./pettyCashLookup.service');
const attachmentService = require('./pettyCashAttachment.service');
const { hasRight, sameId } = require('./pettyCash.common');
const { ATTACHMENT_OWNER } = require('./pettyCash.constant');

const ctxOf = (req) => ({ site: req.site.id, actor: req.user, ip: req.ip });

/**
 * Users who only have the "Kasbon" menu (staff requesting advances) see their own advances only.
 */
const seesAllAdvances = (user) =>
  [
    MENU.PETTY_CASH,
    MENU.PETTY_CASH_CUSTODIAN,
    MENU.PETTY_CASH_APPROVAL_ADV,
    MENU.PETTY_CASH_APPROVAL_ADV_VERIFY,
    MENU.PETTY_CASH_ADVANCE_CONTROL,
  ].some((menuId) => hasRight(user, menuId, ACCESS_METHOD.READ));

const assertCanSeeAdvance = async (req, advanceId) => {
  if (seesAllAdvances(req.user)) return;
  const advance = await PettyCashAdvance.findOne({ _id: advanceId, site: req.site.id }, { requester: 1 });
  if (advance && !sameId(advance.requester, req.user.id)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Anda hanya bisa melihat kasbon sendiri');
  }
};

// ----------------------------------------------------------------- funds

module.exports.getFunds = catchAsync(async (req, res) => {
  const data = await fundService.getFunds(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash funds success', data);
});

module.exports.createFund = catchAsync(async (req, res) => {
  const data = await fundService.createFund(req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Kas kecil berhasil dibentuk', data);
});

module.exports.getFund = catchAsync(async (req, res) => {
  const data = await fundService.getFund(req.params.fundId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash fund success', data);
});

module.exports.updateFund = catchAsync(async (req, res) => {
  const data = await fundService.updateFund(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kas kecil berhasil diubah', data);
});

module.exports.adjustPagu = catchAsync(async (req, res) => {
  const data = await fundService.adjustPagu(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pagu kas kecil berhasil diubah', data);
});

module.exports.closeFund = catchAsync(async (req, res) => {
  const data = await fundService.closeFund(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kas kecil berhasil ditutup', data);
});

module.exports.addPocket = catchAsync(async (req, res) => {
  const data = await fundService.addPocket(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Kantong saldo berhasil ditambahkan', data);
});

module.exports.updatePocket = catchAsync(async (req, res) => {
  const data = await fundService.updatePocket(req.params.fundId, req.params.pocketCode, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kantong saldo berhasil diubah', data);
});

module.exports.transferPocket = catchAsync(async (req, res) => {
  const data = await fundService.transferPocket(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Dana berhasil dipindahkan antar kantong', data);
});

module.exports.recordPocketEvent = catchAsync(async (req, res) => {
  const data = await fundService.recordPocketEvent(req.params.fundId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Biaya atau bunga kantong berhasil dicatat', data);
});

module.exports.getCashBook = catchAsync(async (req, res) => {
  const data = await fundService.getCashBook(req.params.fundId, req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash book success', data);
});

// ----------------------------------------------------------------- vouchers

module.exports.getVouchers = catchAsync(async (req, res) => {
  const data = await voucherService.getVouchers(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash vouchers success', data);
});

module.exports.createVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.createVoucher(req.body, req.files, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Voucher berhasil dibuat', data);
});

module.exports.getVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.getVoucher(req.params.voucherId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash voucher success', data);
});

module.exports.updateVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.updateVoucher(req.params.voucherId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher berhasil diubah', data);
});

module.exports.submitVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.submitVoucher(req.params.voucherId, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher berhasil diajukan', data);
});

module.exports.approveVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.approveVoucher(req.params.voucherId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher disetujui', data);
});

module.exports.financeVerifyVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.financeVerifyVoucher(req.params.voucherId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher diverifikasi Finance', data);
});

module.exports.financeReturnVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.financeReturnVoucher(req.params.voucherId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher dikembalikan untuk koreksi', data);
});

module.exports.rejectVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.rejectVoucher(req.params.voucherId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher ditolak', data);
});

module.exports.voidVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.voidVoucher(req.params.voucherId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher dibatalkan (void)', data);
});

module.exports.correctVoucher = catchAsync(async (req, res) => {
  const data = await voucherService.correctVoucher(req.params.voucherId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Voucher berhasil dikoreksi dengan jurnal penyesuaian', data);
});

module.exports.addVoucherAttachments = catchAsync(async (req, res) => {
  const data = await voucherService.addAttachments(req.params.voucherId, req.files, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Lampiran berhasil diunggah', data);
});

module.exports.removeVoucherAttachment = catchAsync(async (req, res) => {
  const data = await voucherService.removeAttachment(req.params.voucherId, req.params.attachmentId, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil dihapus', data);
});

// ----------------------------------------------------------------- attachments

module.exports.getAttachmentUrl = catchAsync(async (req, res) => {
  const attachment = await PettyCashAttachment.findOne({ _id: req.params.attachmentId, site: req.site.id });
  if (attachment && attachment.ownerType === ATTACHMENT_OWNER.ADVANCE) {
    await assertCanSeeAdvance(req, attachment.ownerId);
  }
  const voucherReaders = [
    MENU.PETTY_CASH,
    MENU.PETTY_CASH_VOUCHER,
    MENU.PETTY_CASH_APPROVAL_VCH,
    MENU.PETTY_CASH_APPROVAL_RMB,
    MENU.PETTY_CASH_REIMBURSEMENT,
    MENU.PETTY_CASH_DISBURSE,
  ];
  if (
    attachment &&
    attachment.ownerType === ATTACHMENT_OWNER.VOUCHER &&
    !voucherReaders.some((menuId) => hasRight(req.user, menuId, ACCESS_METHOD.READ))
  ) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Forbidden Access Role');
  }
  const data = await attachmentService.signedUrl(req.params.attachmentId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get attachment url success', data);
});

module.exports.getAttachmentFile = catchAsync(async (req, res) => {
  const file = await attachmentService.resolveSignedFile(req.params.attachmentId, req.query.expires, req.query.signature);
  res.set('Content-Type', file.mimeType);
  res.set('Content-Disposition', `inline; filename="${encodeURIComponent(file.fileName)}"`);
  res.set('Cache-Control', 'private, no-store');
  return res.sendFile(file.filePath);
});

// ----------------------------------------------------------------- counts

module.exports.getCounts = catchAsync(async (req, res) => {
  const data = await countService.getCounts(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash counts success', data);
});

module.exports.createCount = catchAsync(async (req, res) => {
  const data = await countService.createCount(req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Opname berhasil dicatat', data);
});

module.exports.getCount = catchAsync(async (req, res) => {
  const data = await countService.getCount(req.params.countId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash count success', data);
});

module.exports.submitCount = catchAsync(async (req, res) => {
  const data = await countService.submitCount(req.params.countId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Opname berhasil diajukan', data);
});

module.exports.approveCount = catchAsync(async (req, res) => {
  const data = await countService.approveCount(req.params.countId, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Persetujuan opname tersimpan', data);
});

module.exports.rejectCount = catchAsync(async (req, res) => {
  const data = await countService.rejectCount(req.params.countId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Opname ditolak', data);
});

module.exports.cancelCount = catchAsync(async (req, res) => {
  const data = await countService.cancelCount(req.params.countId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Opname dibatalkan', data);
});

// ----------------------------------------------------------------- reimbursements

module.exports.previewReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.previewReimbursement(req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Preview reimbursement success', data);
});

module.exports.previewDisbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.previewDisbursement(req.params.reimbursementId, req.query, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Preview terima dana success', data);
});

module.exports.createReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.createReimbursement(req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Reimbursement berhasil diajukan', data);
});

module.exports.getReimbursements = catchAsync(async (req, res) => {
  const data = await reimbursementService.getReimbursements(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get reimbursements success', data);
});

module.exports.getReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.getReimbursement(req.params.reimbursementId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Get reimbursement success', data);
});

module.exports.approveReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.approveReimbursement(req.params.reimbursementId, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Persetujuan reimbursement tersimpan', data);
});

module.exports.rejectReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.rejectReimbursement(req.params.reimbursementId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Reimbursement ditolak', data);
});

module.exports.cancelReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.cancelReimbursement(req.params.reimbursementId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Reimbursement dibatalkan', data);
});

module.exports.disburseReimbursement = catchAsync(async (req, res) => {
  const data = await reimbursementService.disburseReimbursement(req.params.reimbursementId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Dana reimbursement diterima', data);
});

// ----------------------------------------------------------------- cash advances

module.exports.getAdvances = catchAsync(async (req, res) => {
  const scope = seesAllAdvances(req.user) ? {} : { requester: req.user.id };
  const data = await advanceService.getAdvances(req.site.id, req.query, scope, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Get cash advances success', data);
});

module.exports.createAdvance = catchAsync(async (req, res) => {
  const data = await advanceService.createAdvance(req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Kasbon berhasil diajukan', data);
});

module.exports.getAdvance = catchAsync(async (req, res) => {
  await assertCanSeeAdvance(req, req.params.advanceId);
  const data = await advanceService.getAdvance(req.params.advanceId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Get cash advance success', data);
});

module.exports.approveAdvance = catchAsync(async (req, res) => {
  const data = await advanceService.approveAdvance(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kasbon disetujui', data);
});

module.exports.rejectAdvance = catchAsync(async (req, res) => {
  const data = await advanceService.rejectAdvance(req.params.advanceId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kasbon ditolak', data);
});

module.exports.cancelAdvance = catchAsync(async (req, res) => {
  const data = await advanceService.cancelAdvance(req.params.advanceId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kasbon dibatalkan', data);
});

module.exports.disburseAdvance = catchAsync(async (req, res) => {
  const data = await advanceService.disburseAdvance(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Uang kasbon diserahkan', data);
});

module.exports.submitSettlement = catchAsync(async (req, res) => {
  const data = await advanceService.submitSettlement(req.params.advanceId, req.body, req.files, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pertanggungjawaban kasbon berhasil dikirim', data);
});

module.exports.addAdvanceAttachments = catchAsync(async (req, res) => {
  const data = await advanceService.addAttachments(req.params.advanceId, req.files, ctxOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Bukti kasbon berhasil diunggah', data);
});

module.exports.custodianVerify = catchAsync(async (req, res) => {
  const data = await advanceService.custodianVerify(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pertanggungjawaban kasbon diverifikasi custodian', data);
});

module.exports.custodianReject = catchAsync(async (req, res) => {
  const data = await advanceService.custodianReject(req.params.advanceId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pertanggungjawaban kasbon dikembalikan ke pengaju', data);
});

module.exports.financeVerify = catchAsync(async (req, res) => {
  const data = await advanceService.financeVerify(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kasbon selesai diverifikasi Finance', data);
});

module.exports.setSettlementAccounts = catchAsync(async (req, res) => {
  const data = await advanceService.setSettlementAccounts(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Akun beban kasbon berhasil disimpan', data);
});

module.exports.financeReject = catchAsync(async (req, res) => {
  const data = await advanceService.financeReject(req.params.advanceId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pertanggungjawaban kasbon dikembalikan ke pengaju', data);
});

module.exports.convertToReceivable = catchAsync(async (req, res) => {
  const data = await advanceService.convertToReceivable(req.params.advanceId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Kasbon dijadikan piutang karyawan', data);
});

module.exports.getMyAdvanceStatus = catchAsync(async (req, res) => {
  const data = await advanceService.getUserAdvanceStatus(req.user.id, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get advance status success', data);
});

module.exports.getUserAdvanceStatus = catchAsync(async (req, res) => {
  const data = await advanceService.getUserAdvanceStatus(req.params.userId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get advance status success', data);
});

module.exports.blockUser = catchAsync(async (req, res) => {
  const data = await advanceService.blockUser(req.params.userId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'User diblokir dari kasbon', data);
});

module.exports.unblockUser = catchAsync(async (req, res) => {
  const data = await advanceService.unblockUser(req.params.userId, req.body.reason, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Blokir kasbon user dibuka', data);
});

module.exports.overrideOverdue = catchAsync(async (req, res) => {
  const data = await advanceService.overrideOverdue(req.params.userId, req.body, ctxOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Pengecualian keterlambatan kasbon disimpan', data);
});

// ----------------------------------------------------------------- reports

module.exports.getPendingVouchers = catchAsync(async (req, res) => {
  const data = await reportService.getPendingVouchers(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get pending vouchers success', data);
});

module.exports.getExpenseSummary = catchAsync(async (req, res) => {
  const data = await reportService.getExpenseSummary(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get expense summary success', data);
});

module.exports.getAdvanceSummary = catchAsync(async (req, res) => {
  const data = await reportService.getAdvanceSummaryByUser(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get advance summary success', data);
});

module.exports.getPeriodEndCheck = catchAsync(async (req, res) => {
  const data = await reportService.getPeriodEndCheck(req.site.id, req.query.date);
  return ApiResponse.success(res, httpStatus.OK, 'Get period end check success', data);
});

module.exports.getReconciliation = catchAsync(async (req, res) => {
  const data = await reportService.getReconciliation(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash reconciliation success', data);
});

module.exports.getLookups = catchAsync(async (req, res) => {
  const data = await lookupService.getLookups(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash lookups success', data);
});

module.exports.getAuditLogs = catchAsync(async (req, res) => {
  const data = await reportService.getAuditLogs(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get petty cash audit logs success', data);
});
