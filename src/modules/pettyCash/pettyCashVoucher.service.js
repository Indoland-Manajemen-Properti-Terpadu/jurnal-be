/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const common = require('./pettyCash.common');
const attachmentService = require('./pettyCashAttachment.service');
const {
  ATTACHMENT_OWNER,
  CASH_BOOK_TYPE,
  DIRECTION,
  DOC_TYPE,
  ERROR_CODE,
  VOUCHER_SOURCE,
  VOUCHER_STATUS,
} = require('./pettyCash.constant');

const { fail } = common;

const VOUCHER_POPULATE = [
  common.populateFund,
  common.populateUser('requestedBy'),
  common.populateUser('approvedBy'),
  common.populateAccount('lines.expenseAccount'),
  { path: 'lines.tax', select: 'name rate', options: { autopopulate: false } },
];

/** Same receipt number already used by another voucher of the fund (a warning, not an error). */
const duplicateReceiptWarnings = async (voucher, session) => {
  if (!voucher.receiptNumber) return [];
  const duplicate = await PettyCashVoucher.findOne({
    _id: { $ne: voucher._id },
    fund: voucher.fund,
    receiptNumber: voucher.receiptNumber,
    status: { $ne: VOUCHER_STATUS.VOID },
  }).session(session || null);
  return duplicate
    ? [{ code: 'DUPLICATE_RECEIPT_NUMBER', message: `Nomor struk sama dengan voucher ${duplicate.voucherNumber}` }]
    : [];
};

const findVoucherInSession = async (voucherId, site, session) => {
  const voucher = await PettyCashVoucher.findOne({ _id: voucherId, site }).session(session);
  if (!voucher) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Voucher tidak ditemukan');
  return voucher;
};

/**
 * Detail of a voucher with its attachments (for a voucher made from a cash advance: the advance receipts).
 */
const getVoucher = async (voucherId, site, actor) => {
  const voucher = await PettyCashVoucher.findOne({ _id: voucherId, site }).populate(VOUCHER_POPULATE);
  if (!voucher) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Voucher tidak ditemukan');
  const attachments =
    voucher.source === VOUCHER_SOURCE.ADVANCE
      ? await attachmentService.listAttachments(ATTACHMENT_OWNER.ADVANCE, voucher.advance, site)
      : await attachmentService.listAttachments(ATTACHMENT_OWNER.VOUCHER, voucher._id, site);
  return common.withApprovalView(voucher, actor, { attachments, warnings: await duplicateReceiptWarnings(voucher) });
};

/**
 * @param {Object} query - { fundId, status, from, to, search, page, limit, sortBy }
 */
const getVouchers = async (site, query, actor) => {
  const filter = { site, deleted: false };
  if (query.fundId) filter.fund = query.fundId;
  if (query.status) filter.status = { $in: query.status.split(',') };
  const transactionDate = common.dateRange(query.from, query.to);
  if (transactionDate) filter.transactionDate = transactionDate;
  if (query.search) {
    const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { voucherNumber: pattern },
      { beneficiary: pattern },
      { description: pattern },
      { receiptNumber: pattern },
    ];
  }
  const result = await PettyCashVoucher.paginate(filter, {
    ...common.pageOptions(query, 'transactionDate:desc,createdAt:desc'),
    populate: [common.populateFund, common.populateUser('requestedBy')],
  });
  result.results = result.results.map((voucher) => common.withApprovalView(voucher, actor));
  return result;
};

/**
 * Send a draft voucher on: above the approval threshold it waits for approval (cash reserved),
 * otherwise the cash is handed out now (cash book OUT).
 */
const submitInSession = async (voucher, fund, ctx) => {
  common.assertFundActive(fund);
  await common.assertDateAllowed(voucher.transactionDate, fund.site);

  if (fund.attachmentRequiredThreshold !== null && voucher.totalAmount >= fund.attachmentRequiredThreshold) {
    const attachments = await attachmentService.countAttachments(
      ATTACHMENT_OWNER.VOUCHER,
      voucher._id,
      fund.site,
      ctx.session
    );
    if (attachments === 0) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.ATTACHMENT_REQUIRED,
        `Voucher mulai Rp${fund.attachmentRequiredThreshold.toLocaleString('id-ID')} wajib melampirkan bukti`
      );
    }
  }
  await common.assertAvailable(fund, voucher.totalAmount, ctx.session);

  const needsApproval = fund.voucherApprovalThreshold !== null && voucher.totalAmount >= fund.voucherApprovalThreshold;
  const before = voucher.status;
  if (needsApproval) {
    // the levels of the rule PETTY_CASH_VOUCHER (Settings > Alur Persetujuan) that apply to this amount
    await common.submitForApproval(voucher, 'PETTY_CASH_VOUCHER', voucher.totalAmount);
  } else {
    voucher.approvalPlan = [];
    voucher.approvalStage = null;
    voucher.approvals = [];
  }
  voucher.status = needsApproval ? VOUCHER_STATUS.PENDING_APPROVAL : VOUCHER_STATUS.PENDING_REIMBURSE;
  voucher.submittedAt = new Date();
  voucher.rejectedReason = null;
  await voucher.save({ session: ctx.session });

  if (!needsApproval) {
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.VOUCHER,
          direction: DIRECTION.OUT,
          amount: voucher.totalAmount,
          txnDate: voucher.transactionDate,
          pocket: voucher.pocket,
          refType: 'VOUCHER',
          refId: voucher._id,
          memo: voucher.voucherNumber,
        },
      ],
      ctx
    );
  }
  await common.audit(
    {
      site: fund.site,
      entityType: 'VOUCHER',
      entityId: voucher._id,
      action: 'SUBMIT',
      before: { status: before },
      after: { status: voucher.status },
    },
    ctx
  );
};

const voucherFields = async (body, fund, ctx) => {
  const { lines, total } = await common.buildExpenseLines(body.lines, {
    site: fund.site,
    session: ctx.session,
    taxInvoiceNumber: body.taxInvoiceNumber,
  });
  if (total <= 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Total voucher harus lebih dari 0');
  return {
    transactionDate: common.toDate(body.date),
    pocket: common.findPocket(fund, body.pocket).code,
    beneficiary: body.beneficiary,
    description: body.description || '',
    receiptNumber: body.receiptNumber || null,
    taxInvoiceNumber: body.taxInvoiceNumber || null,
    vendorTaxId: body.vendorTaxId || null,
    lines,
    totalAmount: total,
  };
};

/**
 * Create a voucher (BPKK) for cash the custodian paid out. With `submit` it is sent on right away.
 * @param {Object} body - { fundId, date, beneficiary, description, receiptNumber, taxInvoiceNumber, vendorTaxId, lines, submit }
 * @param {Array<Object>} files - uploaded receipts
 * @param {Object} ctx - { site, actor, ip }
 */
const createVoucher = async (body, files, ctx) => {
  const { site } = ctx;
  await common.assertDateAllowed(body.date, site);
  const voucherId = await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(body.fundId, site, session);
    common.assertFundActive(fund);
    common.assertCustodian(fund, ctx.actor);
    const fields = await voucherFields(body, fund, txCtx);
    const voucherNumber = await common.nextNumber(site, DOC_TYPE.VOUCHER, fields.transactionDate, session);
    const [voucher] = await PettyCashVoucher.create(
      [{ ...fields, site, fund: fund._id, voucherNumber, requestedBy: ctx.actor.id, status: VOUCHER_STATUS.DRAFT }],
      { session }
    );
    await attachmentService.saveAttachments(
      files,
      { ownerType: ATTACHMENT_OWNER.VOUCHER, ownerId: voucher._id },
      { ...txCtx, site }
    );
    await common.audit(
      {
        site,
        entityType: 'VOUCHER',
        entityId: voucher._id,
        action: 'CREATE',
        after: { voucherNumber, total: fields.totalAmount },
      },
      txCtx
    );
    if (body.submit) await submitInSession(voucher, fund, txCtx);
    return voucher._id;
  });
  logger.info('Petty cash voucher created', { voucherId: String(voucherId) });
  return getVoucher(voucherId, site, ctx.actor);
};

/**
 * Edit a DRAFT or REJECTED voucher (a rejected voucher goes back to DRAFT).
 */
const updateVoucher = async (voucherId, body, ctx) => {
  const { site } = ctx;
  await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const current = await findVoucherInSession(voucherId, site, session);
    const fund = await common.lockFund(current.fund, site, session);
    const voucher = await findVoucherInSession(voucherId, site, session);
    common.assertStatus(voucher, [VOUCHER_STATUS.DRAFT, VOUCHER_STATUS.REJECTED], 'Voucher');
    if (voucher.source !== VOUCHER_SOURCE.DIRECT) {
      throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Voucher dari kasbon tidak bisa diubah');
    }
    common.assertCustodian(fund, ctx.actor);
    await common.assertDateAllowed(body.date, site);
    const before = { status: voucher.status, totalAmount: voucher.totalAmount };
    Object.assign(voucher, await voucherFields(body, fund, txCtx), {
      status: VOUCHER_STATUS.DRAFT,
      updatedBy: ctx.actor.id,
    });
    await voucher.save({ session });
    await common.audit(
      {
        site,
        entityType: 'VOUCHER',
        entityId: voucher._id,
        action: 'UPDATE',
        before,
        after: { status: voucher.status, totalAmount: voucher.totalAmount },
      },
      txCtx
    );
    if (body.submit) await submitInSession(voucher, fund, txCtx);
  });
  return getVoucher(voucherId, site, ctx.actor);
};

/**
 * Run `fn(voucher, fund, txCtx)` with the fund locked and the voucher re-read inside the lock.
 */
const withLockedVoucher = (voucherId, ctx, fn) =>
  common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const current = await findVoucherInSession(voucherId, ctx.site, session);
    const fund = await common.lockFund(current.fund, ctx.site, session);
    const voucher = await findVoucherInSession(voucherId, ctx.site, session);
    return fn(voucher, fund, txCtx);
  });

const submitVoucher = async (voucherId, ctx) => {
  await withLockedVoucher(voucherId, ctx, async (voucher, fund, txCtx) => {
    common.assertStatus(voucher, [VOUCHER_STATUS.DRAFT, VOUCHER_STATUS.REJECTED], 'Voucher');
    common.assertCustodian(fund, ctx.actor);
    await submitInSession(voucher, fund, txCtx);
  });
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

/**
 * Approve a voucher above the threshold, one level at a time (the levels of the rule PETTY_CASH_VOUCHER): only after
 * the last level may the cash be handed out.
 */
const approveVoucher = async (voucherId, ctx) => {
  await withLockedVoucher(voucherId, ctx, async (voucher, fund, txCtx) => {
    common.assertStatus(voucher, [VOUCHER_STATUS.PENDING_APPROVAL], 'Voucher');
    const level = voucher.approvalStage + 1;
    const isLast = await common.recordApproval(
      voucher,
      fund,
      [[voucher.requestedBy, 'Pembuat voucher tidak boleh menyetujui voucher sendiri']],
      txCtx
    );
    if (!isLast) {
      await voucher.save({ session: txCtx.session });
      await common.audit(
        {
          site: fund.site,
          entityType: 'VOUCHER',
          entityId: voucher._id,
          action: `APPROVE_L${level}`,
          after: { status: voucher.status, approvalStage: voucher.approvalStage },
        },
        txCtx
      );
      return;
    }
    await common.assertDateAllowed(voucher.transactionDate, fund.site);
    // the voucher itself is already counted as reserved
    await common.assertAvailable(fund, voucher.totalAmount, txCtx.session, voucher.totalAmount);
    Object.assign(voucher, {
      status: VOUCHER_STATUS.PENDING_REIMBURSE,
      approvedBy: ctx.actor.id,
      approvedAt: new Date(),
    });
    await voucher.save({ session: txCtx.session });
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.VOUCHER,
          direction: DIRECTION.OUT,
          amount: voucher.totalAmount,
          txnDate: voucher.transactionDate,
          pocket: voucher.pocket,
          refType: 'VOUCHER',
          refId: voucher._id,
          memo: voucher.voucherNumber,
        },
      ],
      txCtx
    );
    await common.audit(
      {
        site: fund.site,
        entityType: 'VOUCHER',
        entityId: voucher._id,
        action: `APPROVE_L${level}`,
        after: { status: voucher.status },
      },
      txCtx
    );
  });
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

const rejectVoucher = async (voucherId, reason, ctx) => {
  await withLockedVoucher(voucherId, ctx, async (voucher, fund, txCtx) => {
    common.assertStatus(voucher, [VOUCHER_STATUS.PENDING_APPROVAL], 'Voucher');
    common.assertApprovalLevel(voucher, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      voucher.requestedBy,
      ctx.actor.id,
      'Pembuat voucher tidak boleh menolak voucher sendiri',
      txCtx
    );
    common.recordRejection(voucher, reason, ctx);
    Object.assign(voucher, {
      status: VOUCHER_STATUS.REJECTED,
      rejectedBy: ctx.actor.id,
      rejectedAt: new Date(),
      rejectedReason: reason,
    });
    await voucher.save({ session: txCtx.session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'VOUCHER',
        entityId: voucher._id,
        action: 'REJECT',
        after: { status: voucher.status },
        reason,
      },
      txCtx
    );
  });
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

/**
 * Void a voucher that is not yet in a reimbursement. Cash already handed out comes back to the cash book.
 * A reimbursed voucher cannot be voided: Finance corrects it with a manual correction journal.
 */
const voidVoucher = async (voucherId, reason, ctx) => {
  await withLockedVoucher(voucherId, ctx, async (voucher, fund, txCtx) => {
    if (![VOUCHER_STATUS.PENDING_APPROVAL, VOUCHER_STATUS.PENDING_REIMBURSE].includes(voucher.status)) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.VOUCHER_NOT_VOIDABLE,
        `Voucher berstatus ${voucher.status} tidak bisa di-void`
      );
    }
    if (voucher.source !== VOUCHER_SOURCE.DIRECT) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.VOUCHER_NOT_VOIDABLE,
        'Voucher dari kasbon tidak bisa di-void. Kasbon sudah dipertanggungjawabkan dan diverifikasi.'
      );
    }
    const before = voucher.status;
    voucher.approvalStage = null;
    Object.assign(voucher, {
      status: VOUCHER_STATUS.VOID,
      voidedBy: ctx.actor.id,
      voidedAt: new Date(),
      voidReason: reason,
    });
    await voucher.save({ session: txCtx.session });
    if (before === VOUCHER_STATUS.PENDING_REIMBURSE) {
      await common.appendCashBook(
        fund,
        [
          {
            type: CASH_BOOK_TYPE.VOUCHER_VOID,
            direction: DIRECTION.IN,
            amount: voucher.totalAmount,
            txnDate: common.toDate(common.today()),
            pocket: voucher.pocket,
            refType: 'VOUCHER',
            refId: voucher._id,
            memo: `Void ${voucher.voucherNumber}: ${reason}`,
          },
        ],
        txCtx
      );
    }
    await common.audit(
      {
        site: fund.site,
        entityType: 'VOUCHER',
        entityId: voucher._id,
        action: 'VOID',
        before: { status: before },
        after: { status: voucher.status },
        reason,
      },
      txCtx
    );
  });
  logger.info('Petty cash voucher voided', { voucherId: String(voucherId) });
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

const addAttachments = async (voucherId, files, ctx) => {
  await withLockedVoucher(voucherId, ctx, async (voucher, fund, txCtx) => {
    common.assertStatus(
      voucher,
      [VOUCHER_STATUS.DRAFT, VOUCHER_STATUS.REJECTED, VOUCHER_STATUS.PENDING_APPROVAL, VOUCHER_STATUS.PENDING_REIMBURSE],
      'Voucher'
    );
    if (voucher.source !== VOUCHER_SOURCE.DIRECT) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran voucher dari kasbon diunggah di kasbonnya');
    }
    await attachmentService.saveAttachments(
      files,
      { ownerType: ATTACHMENT_OWNER.VOUCHER, ownerId: voucher._id },
      { ...txCtx, site: fund.site }
    );
  });
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

const removeAttachment = async (voucherId, attachmentId, ctx) => {
  const voucher = await PettyCashVoucher.findOne({ _id: voucherId, site: ctx.site });
  if (!voucher) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Voucher tidak ditemukan');
  common.assertStatus(voucher, [VOUCHER_STATUS.DRAFT, VOUCHER_STATUS.REJECTED], 'Voucher');
  await attachmentService.removeAttachment(
    attachmentId,
    { ownerType: ATTACHMENT_OWNER.VOUCHER, ownerId: voucher._id },
    ctx.site
  );
  await common.audit(
    { site: ctx.site, entityType: 'VOUCHER', entityId: voucher._id, action: 'REMOVE_ATTACHMENT', after: { attachmentId } },
    ctx
  );
  return getVoucher(voucherId, ctx.site, ctx.actor);
};

module.exports = {
  getVoucher,
  getVouchers,
  createVoucher,
  updateVoucher,
  submitVoucher,
  approveVoucher,
  rejectVoucher,
  voidVoucher,
  addAttachments,
  removeAttachment,
};
