const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const idempotency = require('../../middlewares/idempotency');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./pettyCash.controller');
const validation = require('./pettyCash.validations');
const { uploadReceipts, cleanupOnError } = require('./pettyCashAttachment.service');

const router = express.Router();

const { READ, CREATE, UPDATE, DELETE } = ACCESS_METHOD;
const {
  PETTY_CASH: FUND,
  PETTY_CASH_VOUCHER: VOUCHER,
  PETTY_CASH_COUNT: COUNT,
  PETTY_CASH_REIMBURSEMENT: REIMBURSEMENT,
  PETTY_CASH_ADVANCE: ADVANCE,
  PETTY_CASH_CUSTODIAN: CUSTODIAN,
  PETTY_CASH_DISBURSE: DISBURSE,
  PETTY_CASH_ADVANCE_CONTROL: CONTROL,
  // who holds these comes from Settings > Alur Persetujuan; the service checks the level a document waits for
  PETTY_CASH_APPROVAL_COUNT: APPROVAL_COUNT,
  PETTY_CASH_APPROVAL_RMB: APPROVAL_RMB,
  PETTY_CASH_APPROVAL_VCH: APPROVAL_VCH,
  PETTY_CASH_APPROVAL_ADV: APPROVAL_ADV,
  PETTY_CASH_APPROVAL_ADV_VERIFY: APPROVAL_ADV_VERIFY,
  PETTY_CASH_VOUCHER_VERIFY: VOUCHER_VERIFY,
  PETTY_CASH_VOUCHER_CORRECT: VOUCHER_CORRECT,
} = MENU;
const ALL_PETTY_CASH = [
  FUND,
  VOUCHER,
  COUNT,
  REIMBURSEMENT,
  ADVANCE,
  CUSTODIAN,
  DISBURSE,
  CONTROL,
  APPROVAL_COUNT,
  APPROVAL_RMB,
  APPROVAL_VCH,
  APPROVAL_ADV,
  APPROVAL_ADV_VERIFY,
  VOUCHER_VERIFY,
  VOUCHER_CORRECT,
];

const guard = (menuId, method) => [auth(), menuAccess(menuId, method)];
const guardAny = (menuIds, method) => [auth(), menuAccess.any(menuIds, method)];

/** Multipart forms send arrays/booleans as strings. */
const parseMultipart = (req, _, next) => {
  if (typeof req.body.lines === 'string') {
    try {
      req.body.lines = JSON.parse(req.body.lines);
    } catch (e) {
      // let Joi validation report the format error
    }
  }
  next();
};

const withReceipts = (...middlewares) => [uploadReceipts, parseMultipart, ...middlewares, cleanupOnError];

const APPROVERS = [APPROVAL_COUNT, APPROVAL_RMB, APPROVAL_VCH, APPROVAL_ADV, APPROVAL_ADV_VERIFY, VOUCHER_VERIFY];

// ----------------------------------------------------------------- funds

router
  .route('/funds')
  .get(...guardAny(ALL_PETTY_CASH, READ), validate(validation.getFunds), controller.getFunds)
  .post(...guard(FUND, CREATE), validate(validation.createFund), idempotency(), controller.createFund);

router
  .route('/funds/:fundId')
  .get(...guardAny(ALL_PETTY_CASH, READ), validate(validation.fundParam), controller.getFund)
  .patch(...guard(FUND, UPDATE), validate(validation.updateFund), controller.updateFund);

router
  .route('/funds/:fundId/pagu-adjustments')
  .post(...guard(FUND, UPDATE), validate(validation.adjustPagu), idempotency(), controller.adjustPagu);

router
  .route('/funds/:fundId/close')
  .post(...guard(FUND, DELETE), validate(validation.closeFund), idempotency(), controller.closeFund);

router.route('/funds/:fundId/pockets').post(...guard(FUND, UPDATE), validate(validation.addPocket), controller.addPocket);

router
  .route('/funds/:fundId/pockets/:pocketCode')
  .patch(...guard(FUND, UPDATE), validate(validation.updatePocket), controller.updatePocket);

router
  .route('/funds/:fundId/pocket-transfers')
  .post(...guard(CUSTODIAN, UPDATE), validate(validation.transferPocket), idempotency(), controller.transferPocket);

router
  .route('/funds/:fundId/pocket-events')
  .post(...guard(CUSTODIAN, UPDATE), validate(validation.recordPocketEvent), idempotency(), controller.recordPocketEvent);

router
  .route('/funds/:fundId/cash-book')
  .get(
    ...guardAny([FUND, VOUCHER, COUNT, CUSTODIAN, DISBURSE, ...APPROVERS], READ),
    validate(validation.getCashBook),
    controller.getCashBook
  );

// ----------------------------------------------------------------- vouchers

const VOUCHER_READERS = [FUND, VOUCHER, APPROVAL_VCH, VOUCHER_VERIFY, VOUCHER_CORRECT, REIMBURSEMENT, DISBURSE];

router
  .route('/vouchers')
  .get(...guardAny(VOUCHER_READERS, READ), validate(validation.getVouchers), controller.getVouchers)
  .post(
    ...guard(VOUCHER, CREATE),
    ...withReceipts(validate(validation.createVoucher), idempotency(), controller.createVoucher)
  );

router
  .route('/vouchers/:voucherId')
  .get(...guardAny(VOUCHER_READERS, READ), validate(validation.voucherParam), controller.getVoucher)
  .patch(...guard(VOUCHER, UPDATE), validate(validation.updateVoucher), controller.updateVoucher);

router
  .route('/vouchers/:voucherId/submit')
  .post(...guard(VOUCHER, CREATE), validate(validation.voucherParam), idempotency(), controller.submitVoucher);

router
  .route('/vouchers/:voucherId/approve')
  .post(...guard(APPROVAL_VCH, UPDATE), validate(validation.voucherPphReview), idempotency(), controller.approveVoucher);

router
  .route('/vouchers/:voucherId/reject')
  .post(...guard(APPROVAL_VCH, UPDATE), validate(validation.voucherReason), idempotency(), controller.rejectVoucher);

router
  .route('/vouchers/:voucherId/finance-verify')
  .post(
    ...guard(VOUCHER_VERIFY, UPDATE),
    validate(validation.voucherPphReview),
    idempotency(),
    controller.financeVerifyVoucher
  );

router
  .route('/vouchers/:voucherId/finance-return')
  .post(
    ...guard(VOUCHER_VERIFY, UPDATE),
    validate(validation.voucherReason),
    idempotency(),
    controller.financeReturnVoucher
  );

router
  .route('/vouchers/:voucherId/void')
  .post(...guard(VOUCHER, DELETE), validate(validation.voucherReason), idempotency(), controller.voidVoucher);

router
  .route('/vouchers/:voucherId/correct')
  .post(...guard(VOUCHER_CORRECT, CREATE), validate(validation.correctVoucher), idempotency(), controller.correctVoucher);

router
  .route('/vouchers/:voucherId/attachments')
  .post(...guard(VOUCHER, CREATE), ...withReceipts(validate(validation.voucherParam), controller.addVoucherAttachments));

router
  .route('/vouchers/:voucherId/attachments/:attachmentId')
  .delete(...guard(VOUCHER, DELETE), validate(validation.voucherAttachment), controller.removeVoucherAttachment);

// ----------------------------------------------------------------- attachments

router
  .route('/attachments/:attachmentId/url')
  .get(...guardAny(ALL_PETTY_CASH, READ), validate(validation.attachmentParam), controller.getAttachmentUrl);

// public on purpose: opened from a short-lived HMAC-signed URL (see `getAttachmentUrl`)
router.route('/attachments/:attachmentId/file').get(validate(validation.attachmentFile), controller.getAttachmentFile);

// ----------------------------------------------------------------- counts

const COUNT_READERS = [FUND, COUNT, APPROVAL_COUNT];

router
  .route('/counts')
  .get(...guardAny(COUNT_READERS, READ), validate(validation.getCounts), controller.getCounts)
  .post(...guard(COUNT, CREATE), validate(validation.createCount), idempotency(), controller.createCount);

router.route('/counts/:countId').get(...guardAny(COUNT_READERS, READ), validate(validation.countParam), controller.getCount);

router
  .route('/counts/:countId/submit')
  .post(...guard(COUNT, CREATE), validate(validation.submitCount), idempotency(), controller.submitCount);

router
  .route('/counts/:countId/approve')
  .post(...guard(APPROVAL_COUNT, UPDATE), validate(validation.countParam), idempotency(), controller.approveCount);

router
  .route('/counts/:countId/reject')
  .post(...guard(APPROVAL_COUNT, UPDATE), validate(validation.countReason), idempotency(), controller.rejectCount);

router
  .route('/counts/:countId/cancel')
  .post(...guard(COUNT, DELETE), validate(validation.countReason), idempotency(), controller.cancelCount);

// ----------------------------------------------------------------- reimbursements

const REIMBURSEMENT_READERS = [FUND, REIMBURSEMENT, DISBURSE, APPROVAL_RMB];

router
  .route('/reimbursements/preview')
  .post(...guard(REIMBURSEMENT, CREATE), validate(validation.previewReimbursement), controller.previewReimbursement);

router
  .route('/reimbursements')
  .get(...guardAny(REIMBURSEMENT_READERS, READ), validate(validation.getReimbursements), controller.getReimbursements)
  .post(
    ...guard(REIMBURSEMENT, CREATE),
    validate(validation.createReimbursement),
    idempotency(),
    controller.createReimbursement
  );

router
  .route('/reimbursements/:reimbursementId')
  .get(...guardAny(REIMBURSEMENT_READERS, READ), validate(validation.reimbursementParam), controller.getReimbursement);

// final amount and journal "Terima dana" would post now (shown in its confirmation dialog)
router
  .route('/reimbursements/:reimbursementId/disbursement-preview')
  .get(...guardAny(REIMBURSEMENT_READERS, READ), validate(validation.previewDisbursement), controller.previewDisbursement);

router
  .route('/reimbursements/:reimbursementId/approve')
  .post(
    ...guard(APPROVAL_RMB, UPDATE),
    validate(validation.reimbursementParam),
    idempotency(),
    controller.approveReimbursement
  );

router
  .route('/reimbursements/:reimbursementId/reject')
  .post(
    ...guard(APPROVAL_RMB, UPDATE),
    validate(validation.reimbursementReason),
    idempotency(),
    controller.rejectReimbursement
  );

router
  .route('/reimbursements/:reimbursementId/cancel')
  .post(
    ...guard(REIMBURSEMENT, DELETE),
    validate(validation.reimbursementReason),
    idempotency(),
    controller.cancelReimbursement
  );

router
  .route('/reimbursements/:reimbursementId/disburse')
  .post(
    ...guard(DISBURSE, UPDATE),
    validate(validation.disburseReimbursement),
    idempotency(),
    controller.disburseReimbursement
  );

// ----------------------------------------------------------------- cash advances

const ADVANCE_READERS = [ADVANCE, CUSTODIAN, APPROVAL_ADV, APPROVAL_ADV_VERIFY, CONTROL, FUND];

router
  .route('/advances')
  .get(...guardAny(ADVANCE_READERS, READ), validate(validation.getAdvances), controller.getAdvances)
  .post(...guard(ADVANCE, CREATE), validate(validation.createAdvance), idempotency(), controller.createAdvance);

router
  .route('/advances/:advanceId')
  .get(...guardAny(ADVANCE_READERS, READ), validate(validation.advanceParam), controller.getAdvance);

router
  .route('/advances/:advanceId/approve')
  .post(...guard(APPROVAL_ADV, UPDATE), validate(validation.approveAdvance), idempotency(), controller.approveAdvance);

router
  .route('/advances/:advanceId/reject')
  .post(...guard(APPROVAL_ADV, UPDATE), validate(validation.advanceReason), idempotency(), controller.rejectAdvance);

router
  .route('/advances/:advanceId/cancel')
  .post(...guard(ADVANCE, DELETE), validate(validation.advanceReason), idempotency(), controller.cancelAdvance);

router
  .route('/advances/:advanceId/disburse')
  .post(...guard(CUSTODIAN, UPDATE), validate(validation.disburseAdvance), idempotency(), controller.disburseAdvance);

router
  .route('/advances/:advanceId/settlement')
  .post(
    ...guard(ADVANCE, CREATE),
    ...withReceipts(validate(validation.submitSettlement), idempotency(), controller.submitSettlement)
  );

router
  .route('/advances/:advanceId/attachments')
  .post(...guard(ADVANCE, CREATE), ...withReceipts(validate(validation.advanceParam), controller.addAdvanceAttachments));

router
  .route('/advances/:advanceId/custodian-verify')
  .post(...guard(CUSTODIAN, UPDATE), validate(validation.custodianVerify), idempotency(), controller.custodianVerify);

router
  .route('/advances/:advanceId/custodian-reject')
  .post(...guard(CUSTODIAN, UPDATE), validate(validation.advanceReason), idempotency(), controller.custodianReject);

// the custodian (of this fund) or Finance sets the expense accounts the requester left empty
router
  .route('/advances/:advanceId/settlement-accounts')
  .patch(
    ...guardAny([CUSTODIAN, APPROVAL_ADV_VERIFY], UPDATE),
    validate(validation.setSettlementAccounts),
    controller.setSettlementAccounts
  );

router
  .route('/advances/:advanceId/finance-verify')
  .post(...guard(APPROVAL_ADV_VERIFY, UPDATE), validate(validation.advanceNote), idempotency(), controller.financeVerify);

router
  .route('/advances/:advanceId/finance-reject')
  .post(...guard(APPROVAL_ADV_VERIFY, UPDATE), validate(validation.advanceReason), idempotency(), controller.financeReject);

router
  .route('/advances/:advanceId/convert-to-receivable')
  .post(...guard(CONTROL, UPDATE), validate(validation.convertToReceivable), idempotency(), controller.convertToReceivable);

// ----------------------------------------------------------------- advance restrictions per user

router.route('/advance-status/me').get(...guard(ADVANCE, READ), controller.getMyAdvanceStatus);

router
  .route('/advance-status/:userId')
  .get(
    ...guardAny([CONTROL, CUSTODIAN, APPROVAL_ADV, APPROVAL_ADV_VERIFY], READ),
    validate(validation.userParam),
    controller.getUserAdvanceStatus
  );

router
  .route('/advance-status/:userId/block')
  .post(...guard(CONTROL, UPDATE), validate(validation.userReason), controller.blockUser);

router
  .route('/advance-status/:userId/unblock')
  .post(...guard(CONTROL, UPDATE), validate(validation.userReason), controller.unblockUser);

router
  .route('/advance-status/:userId/override')
  .post(...guard(CONTROL, UPDATE), validate(validation.overrideOverdue), controller.overrideOverdue);

// ----------------------------------------------------------------- reports

router
  .route('/reports/pending-vouchers')
  .get(...guard(FUND, READ), validate(validation.getPendingVouchers), controller.getPendingVouchers);

router
  .route('/reports/expense-summary')
  .get(...guard(FUND, READ), validate(validation.getExpenseSummary), controller.getExpenseSummary);

router
  .route('/reports/advances-by-user')
  .get(...guardAny([FUND, CONTROL], READ), validate(validation.getAdvanceSummary), controller.getAdvanceSummary);

router.route('/reports/reconciliation').get(...guard(FUND, READ), controller.getReconciliation);

// also read from the Lock Date screen (General Ledger) before the lock date is moved forward
router
  .route('/period-end-check')
  .get(...guardAny([FUND, MENU.GENLEDGER], READ), validate(validation.getPeriodEndCheck), controller.getPeriodEndCheck);

router.route('/audit-logs').get(...guard(FUND, READ), validate(validation.getAuditLogs), controller.getAuditLogs);

// options for the petty cash forms, so petty cash roles do not need the master data menus
router.route('/lookups').get(...guardAny(ALL_PETTY_CASH, READ), controller.getLookups);

module.exports = router;
