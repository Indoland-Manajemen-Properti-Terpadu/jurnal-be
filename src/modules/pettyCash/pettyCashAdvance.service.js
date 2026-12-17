/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { User } = require('../../models/user.model');
const { PettyCashAdvance } = require('./pettyCashAdvance.model');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashUserRestriction } = require('./pettyCashSupport.model');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const { cashSettlementLines, legacyAdvanceBalance } = require('./pettyCashAdvance.accounting');
const attachmentService = require('./pettyCashAttachment.service');
const evidence = require('./pettyCashEvidence.service');
const {
  ADVANCE_OUTSTANDING_STATUSES,
  ADVANCE_FINAL_STATUSES,
  ADVANCE_STATUS,
  ATTACHMENT_OWNER,
  CASH_BOOK_TYPE,
  DIRECTION,
  DOC_TYPE,
  ERROR_CODE,
  JOURNAL_SOURCE,
  MAPPING_KEY,
  VOUCHER_SOURCE,
  VOUCHER_STATUS,
} = require('./pettyCash.constant');

const { fail } = common;
const approvalPolicy = require('./pettyCash.approvalPolicy');

const ADVANCE_POPULATE = [
  common.populateFund,
  common.populateUser('requester'),
  common.populateUser('approvedBy'),
  common.populateUser('disbursedBy'),
  common.populateUser('custodianVerifiedBy'),
  common.populateUser('financeVerifiedBy'),
  common.populateAccount('settlement.lines.expenseAccount'),
  common.populateAccount('advanceAccount'),
  { path: 'disbursementJournal', select: 'transactionNumber', options: { autopopulate: false } },
  { path: 'settlementJournal', select: 'transactionNumber', options: { autopopulate: false } },
  { path: 'voucher', select: 'voucherNumber status', options: { autopopulate: false } },
];

/** Overdue: cash handed out, receipts not submitted, deadline passed. */
const isOverdue = (advance, now = new Date()) =>
  advance.status === ADVANCE_STATUS.DISBURSED && !!advance.dueAt && advance.dueAt < now;

/**
 * @param {Object} [actor] - the user, for `canDecide` (approval of the request) and `canVerify` (Finance verification)
 */
const toView = (advance, attachments, actor) => {
  const json = advance.toJSON();
  return {
    ...json,
    canDisburse:
      advance.status === ADVANCE_STATUS.APPROVED && approvalPolicy.canCheckAdvance(advance.fund, actor, advance.requester),
    canCustodianVerify:
      advance.status === ADVANCE_STATUS.SETTLEMENT_SUBMITTED &&
      approvalPolicy.canCheckAdvance(advance.fund, actor, advance.requester),
    canDecide:
      advance.status === ADVANCE_STATUS.PENDING_APPROVAL && common.canDecide(advance, actor, undefined, [advance.requester]),
    canVerify:
      advance.status === ADVANCE_STATUS.CUSTODIAN_VERIFIED &&
      common.canDecide(advance, actor, common.PHASE.VERIFY, [advance.requester, advance.custodianVerifiedBy]),
    outstandingAmount: ADVANCE_OUTSTANDING_STATUSES.includes(advance.status)
      ? calc.advanceOutstanding(advance.amount, advance.cashSettledNet)
      : 0,
    isOverdue: isOverdue(advance),
    ...(attachments && { attachments }),
  };
};

const getAdvance = async (advanceId, site, actor) => {
  const advance = await PettyCashAdvance.findOne({ _id: advanceId, site }).populate(ADVANCE_POPULATE);
  if (!advance) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kasbon tidak ditemukan');
  return toView(advance, await attachmentService.listAttachments(ATTACHMENT_OWNER.ADVANCE, advance._id, site), actor);
};

/**
 * List and history of cash advances.
 * @param {Object} query - { fundId, requesterId, status, overdue, from, to, search, page, limit, sortBy }
 * @param {Object} [scope] - { requester } to only show the advances of one user
 * @param {Object} [actor] - the user, for `canDecide` and `canVerify` of each advance
 */
const getAdvances = async (site, query, scope = {}, actor) => {
  const filter = { site, deleted: false };
  if (query.fundId) filter.fund = query.fundId;
  if (query.requesterId) filter.requester = query.requesterId;
  if (scope.requester) filter.requester = scope.requester;
  if (query.status) filter.status = { $in: query.status.split(',') };
  if (query.overdue === true || query.overdue === 'true') {
    filter.status = ADVANCE_STATUS.DISBURSED;
    filter.dueAt = { $lt: new Date() };
  }
  const range = common.dateRange(query.from, query.to);
  if (range) filter.createdAt = range;
  if (query.search) {
    const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ advanceNumber: pattern }, { purpose: pattern }, { requesterName: pattern }];
  }
  const options = common.pageOptions(query);
  const result = await PettyCashAdvance.paginate(filter, {
    ...options,
    // finished advances (settled, rejected, cancelled, receivable) always come after the open ones
    sortBy: `sortRank:asc,${options.sortBy}`,
    populate: [common.populateFund, common.populateUser('requester')],
  });
  result.results = result.results.map((a) => toView(a, undefined, actor));
  return result;
};

const pushHistory = (advance, status, actor, note) => {
  advance.status = status;
  advance.sortRank = ADVANCE_FINAL_STATUSES.includes(status) ? 1 : 0;
  advance.statusHistory.push({ status, at: new Date(), by: actor ? actor.id : null, note: note || null });
};

const withLockedAdvance = (advanceId, ctx, fn) =>
  common.runInTransaction(async (session) => {
    const find = async () => {
      const advance = await PettyCashAdvance.findOne({ _id: advanceId, site: ctx.site }).session(session);
      if (!advance) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kasbon tidak ditemukan');
      return advance;
    };
    const fund = await common.lockFund((await find()).fund, ctx.site, session);
    return fn(await find(), fund, { ...ctx, session });
  });

const auditAdvance = (advance, action, ctx, extra = {}) =>
  common.audit(
    {
      site: advance.site,
      entityType: 'ADVANCE',
      entityId: advance._id,
      action,
      after: { status: advance.status },
      ...extra,
    },
    ctx
  );

/**
 * Request a cash advance. Rejected when the requester is blocked (manual block or an overdue advance in
 * any fund), above the fund maximum, or above the cash available.
 * @param {Object} body - { fundId, amount, purpose }
 */
const createAdvance = async (body, ctx) => {
  const { site, actor } = ctx;
  const advanceId = await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(body.fundId, site, session);
    common.assertFundActive(fund);
    if (!approvalPolicy.canRequestAdvance(fund, actor)) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.SOD_VIOLATION,
        'Pemegang kas tidak dapat mengajukan kasbon dari dana sendiri saat pemisahan tugas aktif. Pilih dana lain.'
      );
    }
    await common.assertNotBlocked(site, actor.id, session);
    const amount = calc.round2(body.amount);
    if (fund.advanceMaxAmount !== null && amount > fund.advanceMaxAmount) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.ADVANCE_LIMIT_EXCEEDED,
        `Maksimal kasbon per pengajuan di ${fund.code} adalah Rp${fund.advanceMaxAmount.toLocaleString('id-ID')}`
      );
    }
    await common.assertAvailable(fund, amount, session);

    const needsApproval = fund.advanceApprovalThreshold !== null && amount >= fund.advanceApprovalThreshold;
    const advance = new PettyCashAdvance({
      site,
      fund: fund._id,
      advanceNumber: await common.nextNumber(site, DOC_TYPE.ADVANCE, new Date(), session),
      requester: actor.id,
      requesterName: actor.name || (await common.userName(actor.id, session)),
      purpose: body.purpose,
      requestedAmount: amount,
      amount,
      status: ADVANCE_STATUS.PENDING_APPROVAL,
    });
    advance.statusHistory.push({ status: ADVANCE_STATUS.PENDING_APPROVAL, at: new Date(), by: actor.id, note: 'Diajukan' });
    // the levels of the rule PETTY_CASH_ADVANCE (Settings > Alur Persetujuan) that apply to this amount
    if (needsApproval) await common.submitForApproval(advance, 'PETTY_CASH_ADVANCE', amount);
    if (!needsApproval) {
      pushHistory(advance, ADVANCE_STATUS.APPROVED, null, 'Disetujui otomatis (di bawah batas persetujuan)');
      advance.approvedAt = new Date();
    }
    await advance.save({ session });
    await auditAdvance(advance, 'CREATE', txCtx, { after: { status: advance.status, amount } });
    return advance._id;
  });
  logger.info('Petty cash advance requested', { advanceId: String(advanceId) });
  return getAdvance(advanceId, site, actor);
};

/**
 * Approve a request, optionally for a lower amount.
 * @param {Object} body - { amount }
 */
const approveAdvance = async (advanceId, body, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.PENDING_APPROVAL], 'Kasbon');
    const amount = body.amount ? calc.round2(body.amount) : advance.amount;
    if (amount > advance.requestedAmount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Nominal disetujui tidak boleh melebihi nominal pengajuan');
    }
    const level = advance.approvalStage + 1;
    const isLast = await common.recordApproval(
      advance,
      fund,
      [[advance.requester, 'Pengaju kasbon tidak boleh menyetujui kasbon sendiri']],
      txCtx
    );
    const before = { status: advance.status, amount: advance.amount };
    advance.amount = amount;
    if (!isLast) {
      await advance.save({ session: txCtx.session });
      await auditAdvance(advance, `APPROVE_L${level}`, txCtx, {
        before,
        after: { status: advance.status, amount, approvalStage: advance.approvalStage },
      });
      return;
    }
    advance.approvedBy = ctx.actor.id;
    advance.approvedAt = new Date();
    pushHistory(advance, ADVANCE_STATUS.APPROVED, ctx.actor, body.note);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, `APPROVE_L${level}`, txCtx, { before, after: { status: advance.status, amount } });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

const rejectAdvance = async (advanceId, reason, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.PENDING_APPROVAL], 'Kasbon');
    common.assertApprovalLevel(advance, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      advance.requester,
      ctx.actor.id,
      'Pengaju kasbon tidak boleh menolak kasbon sendiri',
      txCtx
    );
    common.recordRejection(advance, reason, ctx);
    advance.rejectedReason = reason;
    pushHistory(advance, ADVANCE_STATUS.REJECTED, ctx.actor, reason);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'REJECT', txCtx, { reason });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/** The requester cancels a request before the cash is handed out. */
const cancelAdvance = async (advanceId, reason, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.PENDING_APPROVAL, ADVANCE_STATUS.APPROVED], 'Kasbon');
    if (!common.sameId(advance.requester, ctx.actor.id)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang bisa membatalkan kasbon');
    }
    advance.approvalStage = null;
    pushHistory(advance, ADVANCE_STATUS.CANCELLED, ctx.actor, reason);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'CANCEL', txCtx, { reason });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

const dueDateFrom = (fund, from) =>
  calc.advanceDueDate(from, {
    days: fund.advanceSettlementDays,
    excludeSaturday: fund.advanceExcludeSaturday,
    excludeSunday: fund.advanceExcludeSunday,
  });

/**
 * The custodian hands out the cash (or transfers it from a non-cash pocket). The receipt deadline starts now.
 * @param {Object} body - { pocket } (default: cash)
 */
const disburseAdvance = async (advanceId, body, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.APPROVED], 'Kasbon');
    common.assertFundActive(fund);
    common.assertCustodian(fund, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      advance.requester,
      ctx.actor.id,
      'Custodian tidak boleh mencairkan kasbon untuk diri sendiri',
      txCtx
    );
    await common.assertNotBlocked(fund.site, advance.requester, txCtx.session);
    // the advance itself is already counted as reserved
    await common.assertAvailable(fund, advance.amount, txCtx.session, advance.amount);
    const pocket = common.findPocket(fund, body.pocket);

    const now = new Date();
    const date = common.today();
    await common.assertDateAllowed(date, fund.site);
    const advanceAccount = await common.mappedAccount(
      fund.site,
      MAPPING_KEY.ADVANCE,
      'Uang Muka Karyawan (Kasbon Kas Kecil)',
      txCtx.session
    );
    await common.assertAdvanceAccount(advanceAccount, fund.site, txCtx.session);
    const journal = await common.postJournal(
      {
        site: fund.site,
        date,
        notes: `Penyerahan kasbon ${advance.advanceNumber} - ${advance.requesterName}`,
        sourceType: JOURNAL_SOURCE.ADVANCE_DISBURSEMENT,
        sourceId: advance._id,
        lines: [
          { account: advanceAccount, debit: advance.amount },
          { account: fund.account, credit: advance.amount },
        ],
      },
      txCtx
    );
    advance.advanceAccount = advanceAccount;
    advance.disbursementJournal = journal._id;
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.ADVANCE,
          direction: DIRECTION.OUT,
          amount: advance.amount,
          pocket: pocket.code,
          txnDate: common.toDate(date),
          refType: 'ADVANCE',
          refId: advance._id,
          journal: journal._id,
          memo: `${advance.advanceNumber} - ${advance.requesterName}`,
        },
      ],
      txCtx
    );
    advance.disbursedBy = ctx.actor.id;
    advance.disbursedAt = now;
    advance.disbursePocket = pocket.code;
    advance.dueAt = dueDateFrom(fund, now);
    pushHistory(advance, ADVANCE_STATUS.DISBURSED, ctx.actor);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'DISBURSE', txCtx, { after: { status: advance.status, dueAt: advance.dueAt } });
  });
  logger.info('Petty cash advance disbursed', { advanceId: String(advanceId) });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * The requester reports what was spent (pertanggungjawaban) and uploads the receipts.
 * Lines may be empty when nothing was spent (all cash is returned).
 * @param {Object} body - { date, beneficiary, description, receiptNumber, taxInvoiceNumber, vendorTaxId, lines }
 * @param {Array<Object>} files
 */
const submitSettlement = async (advanceId, body, files, ctx) => {
  await common.assertDateAllowed(body.date, ctx.site);
  if (body.pphDeclaration !== 'NOT_REQUIRED') {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Jasa yang wajib potong PPh tidak boleh dibayar lewat kas kecil. Gunakan modul Biaya.'
    );
  }
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.DISBURSED], 'Kasbon');
    if (!common.sameId(advance.requester, ctx.actor.id)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang bisa mengirim pertanggungjawaban kasbon');
    }
    const lines = body.lines || [];
    const built =
      lines.length > 0
        ? await common.buildExpenseLines(lines, {
            site: fund.site,
            session: txCtx.session,
            taxInvoiceNumber: body.taxInvoiceNumber,
            // staff may not know the chart of accounts: the custodian or Finance sets the account
            allowMissingAccount: true,
          })
        : { lines: [], total: 0 };

    await attachmentService.saveAttachments(
      files,
      { ownerType: ATTACHMENT_OWNER.ADVANCE, ownerId: advance._id },
      { ...txCtx, site: fund.site }
    );
    const attachments = await attachmentService.countAttachments(
      ATTACHMENT_OWNER.ADVANCE,
      advance._id,
      fund.site,
      txCtx.session
    );
    if (built.total > 0 && attachments === 0) {
      throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.ATTACHMENT_REQUIRED, 'Kwitansi atau bukti bayar wajib diupload');
    }

    advance.settlement = {
      beneficiary: body.beneficiary || '',
      description: body.description || '',
      receiptNumber: body.receiptNumber || null,
      taxInvoiceNumber: body.taxInvoiceNumber || null,
      vendorTaxId: body.vendorTaxId || null,
      pphDeclaration: body.pphDeclaration,
      transactionDate: common.toDate(body.date),
      lines: built.lines,
      actualTotal: built.total,
      submittedBy: ctx.actor.id,
      submittedAt: new Date(),
    };
    advance.settlementRejectedReason = null;
    const late = advance.dueAt && advance.dueAt < new Date();
    pushHistory(advance, ADVANCE_STATUS.SETTLEMENT_SUBMITTED, ctx.actor, late ? 'Dikirim melewati batas waktu' : null);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'SUBMIT_SETTLEMENT', txCtx, {
      after: { status: advance.status, actualTotal: built.total, late },
    });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/** Extra receipts while the advance is still with the requester or waiting for verification. */
const addAttachments = async (advanceId, files, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.DISBURSED, ADVANCE_STATUS.SETTLEMENT_SUBMITTED], 'Kasbon');
    if (!common.sameId(advance.requester, ctx.actor.id)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang bisa mengunggah bukti kasbon');
    }
    await attachmentService.saveAttachments(
      files,
      { ownerType: ATTACHMENT_OWNER.ADVANCE, ownerId: advance._id },
      { ...txCtx, site: fund.site }
    );
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * The custodian checks the receipts and settles the cash difference with the requester: leftover cash
 * comes back to the fund, or the custodian pays the extra spent.
 */
const custodianVerify = async (advanceId, body, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.SETTLEMENT_SUBMITTED], 'Kasbon');
    common.assertCustodian(fund, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      advance.requester,
      ctx.actor.id,
      'Custodian tidak boleh memverifikasi kasbon sendiri',
      txCtx
    );

    const delta = calc.settlementCashDelta(advance.amount, advance.settlement.actualTotal, advance.cashSettledNet);
    if (delta < 0) await common.assertAvailable(fund, -delta, txCtx.session);
    // leftover comes back to (or the extra is paid from) the pocket of the disbursement unless stated
    const pocket = common.findPocket(fund, body.pocket || advance.disbursePocket);
    const date = common.today();
    let journal = null;
    if (advance.disbursementJournal && delta !== 0) {
      await common.assertDateAllowed(date, fund.site);
      await common.assertAdvanceAccount(advance.advanceAccount, fund.site, txCtx.session);
      journal = await common.postJournal(
        {
          site: fund.site,
          date,
          notes: `Penyelesaian selisih kasbon ${advance.advanceNumber}`,
          sourceType: JOURNAL_SOURCE.ADVANCE_CASH_SETTLEMENT,
          sourceId: advance._id,
          lines: cashSettlementLines({ advanceAccount: advance.advanceAccount, fundAccount: fund.account, delta }),
        },
        txCtx
      );
      advance.cashSettlementJournals.push(journal._id);
    }
    await common.appendCashBook(
      fund,
      [
        {
          type: delta > 0 ? CASH_BOOK_TYPE.ADVANCE_RETURN : CASH_BOOK_TYPE.ADVANCE_EXTRA,
          direction: delta > 0 ? DIRECTION.IN : DIRECTION.OUT,
          amount: Math.abs(delta),
          pocket: pocket.code,
          txnDate: common.toDate(date),
          refType: 'ADVANCE',
          refId: advance._id,
          journal: journal ? journal._id : null,
          memo:
            delta > 0
              ? `Sisa kasbon ${advance.advanceNumber} dikembalikan`
              : `Kekurangan kasbon ${advance.advanceNumber} dibayar`,
        },
      ],
      txCtx
    );
    advance.cashSettledNet = calc.round2(advance.cashSettledNet + delta);
    advance.custodianVerifiedBy = ctx.actor.id;
    advance.custodianVerifiedAt = new Date();
    // Finance verifies next: the levels of the rule PETTY_CASH_ADVANCE_VERIFY that apply to the spent amount
    await common.submitForApproval(
      advance,
      'PETTY_CASH_ADVANCE_VERIFY',
      advance.settlement.actualTotal,
      common.PHASE.VERIFY
    );
    pushHistory(advance, ADVANCE_STATUS.CUSTODIAN_VERIFIED, ctx.actor, body.note);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'CUSTODIAN_VERIFY', txCtx, {
      after: { status: advance.status, cashMovement: delta, cashSettledNet: advance.cashSettledNet },
    });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * Send the settlement back to the requester. The requester gets a fresh deadline from now
 * (never shorter than the original one).
 */
const rejectSettlement = async (advance, fund, reason, txCtx, action) => {
  advance.settlementRejectedReason = reason;
  advance.verifyStage = null;
  advance.verifications = [];
  const freshDue = dueDateFrom(fund, new Date());
  advance.dueAt = advance.dueAt && advance.dueAt > freshDue ? advance.dueAt : freshDue;
  pushHistory(advance, ADVANCE_STATUS.DISBURSED, txCtx.actor, `Dikembalikan: ${reason}`);
  await advance.save({ session: txCtx.session });
  await auditAdvance(advance, action, txCtx, { reason, after: { status: advance.status, dueAt: advance.dueAt } });
};

const custodianReject = async (advanceId, reason, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.SETTLEMENT_SUBMITTED], 'Kasbon');
    common.assertCustodian(fund, ctx.actor);
    await rejectSettlement(advance, fund, reason, txCtx, 'CUSTODIAN_REJECT');
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * Final Finance verification posts the expense and creates a voucher waiting for funding only.
 * The cash already moved, so the voucher makes no cash book entry.
 */
const financeVerify = async (advanceId, body, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.CUSTODIAN_VERIFIED], 'Kasbon');
    const level = advance.verifyStage + 1;
    const isLast = await common.recordApproval(
      advance,
      fund,
      [
        [advance.requester, 'Pengaju kasbon tidak boleh memverifikasi kasbon sendiri'],
        [advance.custodianVerifiedBy, 'Verifikasi Finance harus orang lain dari verifikator custodian'],
      ],
      txCtx,
      common.PHASE.VERIFY
    );
    if (!isLast) {
      await advance.save({ session: txCtx.session });
      await auditAdvance(advance, `FINANCE_VERIFY_L${level}`, txCtx, {
        after: { status: advance.status, verifyStage: advance.verifyStage },
      });
      return;
    }
    const { settlement } = advance;
    if (settlement.actualTotal > 0 && settlement.pphDeclaration !== 'NOT_REQUIRED') {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Pertanggungjawaban kasbon belum menyatakan bebas kewajiban potong PPh; proses jasa wajib PPh lewat Biaya'
      );
    }
    const missing = settlement.lines.filter((l) => !l.expenseAccount).map((l) => l.lineNo);
    if (missing.length > 0) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.EXPENSE_ACCOUNT_REQUIRED,
        `Akun beban belum diisi di baris ${missing.join(', ')}. Isi akunnya dulu sebelum verifikasi.`,
        missing
      );
    }
    if (settlement.actualTotal > 0) {
      await common.assertDateAllowed(settlement.transactionDate, fund.site);
      const lines = await common.expensePostingLines(settlement.lines, fund.site, txCtx.session);
      // Legacy disbursements never debited an advance account: expense their cash directly, once.
      if (advance.disbursementJournal) {
        await common.assertAdvanceAccount(advance.advanceAccount, fund.site, txCtx.session);
      }
      const journal = await common.postJournal(
        {
          site: fund.site,
          date: settlement.transactionDate,
          notes: `Pertanggungjawaban kasbon ${advance.advanceNumber} - ${advance.requesterName}`,
          sourceType: JOURNAL_SOURCE.ADVANCE_SETTLEMENT,
          sourceId: advance._id,
          lines: [
            ...lines,
            { account: advance.disbursementJournal ? advance.advanceAccount : fund.account, credit: settlement.actualTotal },
          ],
        },
        txCtx
      );
      advance.settlementJournal = journal._id;
      const [voucher] = await PettyCashVoucher.create(
        [
          {
            site: fund.site,
            fund: fund._id,
            voucherNumber: await common.nextNumber(fund.site, DOC_TYPE.VOUCHER, settlement.transactionDate, txCtx.session),
            source: VOUCHER_SOURCE.ADVANCE,
            pocket: advance.disbursePocket,
            advance: advance._id,
            expenseJournal: journal._id,
            transactionDate: settlement.transactionDate,
            beneficiary: settlement.beneficiary || advance.requesterName,
            description: settlement.description || advance.purpose,
            receiptNumber: settlement.receiptNumber,
            taxInvoiceNumber: settlement.taxInvoiceNumber,
            vendorTaxId: settlement.vendorTaxId,
            pphDeclaration: settlement.pphDeclaration,
            lines: settlement.lines,
            totalAmount: settlement.actualTotal,
            status: VOUCHER_STATUS.PENDING_REIMBURSE,
            requestedBy: advance.requester,
            submittedAt: settlement.submittedAt,
            approvedBy: ctx.actor.id,
            approvedAt: new Date(),
          },
        ],
        { session: txCtx.session }
      );
      await evidence.claimEvidence(
        {
          site: fund.site,
          ownerType: 'PETTY_CASH_VOUCHER',
          ownerId: voucher._id,
          receiptNumber: voucher.receiptNumber,
          taxInvoiceNumber: voucher.taxInvoiceNumber,
        },
        txCtx.session
      );
      advance.voucher = voucher._id;
    }
    advance.financeVerifiedBy = ctx.actor.id;
    advance.financeVerifiedAt = new Date();
    pushHistory(advance, ADVANCE_STATUS.SETTLED, ctx.actor, body.note);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, `FINANCE_VERIFY_L${level}`, txCtx, {
      after: { status: advance.status, voucher: advance.voucher },
    });
  });
  logger.info('Petty cash advance settled', { advanceId: String(advanceId) });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * The custodian or Finance sets or corrects the expense account of settlement lines (staff may leave it
 * empty). Only before Finance verification; amounts and receipts stay as the requester sent them.
 * @param {Object} body - { lines: [{ lineNo, expenseAccountId }] }
 */
const setSettlementAccounts = async (advanceId, body, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.SETTLEMENT_SUBMITTED, ADVANCE_STATUS.CUSTODIAN_VERIFIED], 'Kasbon');
    const isCustodian = common.sameId(fund.custodian, ctx.actor.id);
    if (!isCustodian && !common.hasRight(ctx.actor, MENU.PETTY_CASH_APPROVAL_ADV_VERIFY, ACCESS_METHOD.UPDATE)) {
      throw fail(
        httpStatus.FORBIDDEN,
        ERROR_CODE.NOT_CUSTODIAN,
        'Akun beban kasbon hanya bisa diisi custodian kas kecil ini atau Finance (Verifikasi Pertanggungjawaban Kasbon)'
      );
    }
    await common.assertDifferentUsers(
      fund,
      advance.requester,
      ctx.actor.id,
      'Pengaju kasbon tidak boleh mengisi akun beban kasbonnya sendiri',
      txCtx
    );
    const byLineNo = new Map(advance.settlement.lines.map((l) => [l.lineNo, l]));
    const unknown = body.lines.filter((l) => !byLineNo.has(l.lineNo)).map((l) => l.lineNo);
    if (unknown.length > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Baris ${unknown.join(', ')} tidak ada di pertanggungjawaban`);
    }
    await common.assertExpenseAccounts(
      body.lines.map((l) => l.expenseAccountId),
      fund.site,
      txCtx.session
    );
    const before = advance.settlement.lines.map((l) => ({ lineNo: l.lineNo, expenseAccount: l.expenseAccount }));
    body.lines.forEach((l) => {
      byLineNo.get(l.lineNo).expenseAccount = common.oid(l.expenseAccountId);
    });
    advance.markModified('settlement.lines');
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'SET_SETTLEMENT_ACCOUNTS', txCtx, {
      before: { lines: before },
      after: {
        status: advance.status,
        lines: advance.settlement.lines.map((l) => ({ lineNo: l.lineNo, expenseAccount: l.expenseAccount })),
      },
    });
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

const financeReject = async (advanceId, reason, ctx) => {
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.CUSTODIAN_VERIFIED], 'Kasbon');
    common.assertApprovalLevel(advance, ctx.actor, common.PHASE.VERIFY);
    await common.assertDifferentUsers(
      fund,
      advance.requester,
      ctx.actor.id,
      'Pengaju kasbon tidak boleh menolak kasbon sendiri',
      txCtx
    );
    common.recordRejection(advance, reason, ctx, common.PHASE.VERIFY);
    await rejectSettlement(advance, fund, reason, txCtx, 'FINANCE_REJECT');
  });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

/**
 * An advance that will never be accounted for (e.g. the employee resigned) becomes an employee
 * receivable: Dr Piutang Karyawan / Cr Bank, and the bank refills the fund (cash book IN).
 * @param {Object} body - { bankAccountId, date, reason, pocket } (pocket refilled, default: that of the disbursement)
 */
const convertToReceivable = async (advanceId, body, ctx) => {
  const date = body.date || common.today();
  await common.assertDateAllowed(date, ctx.site);
  await common.assertBankAccount(body.bankAccountId, ctx.site);
  await withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    common.assertStatus(advance, [ADVANCE_STATUS.DISBURSED], 'Kasbon');
    const outstanding = calc.advanceOutstanding(advance.amount, advance.cashSettledNet);
    if (outstanding <= 0)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada sisa kasbon yang belum dipertanggungjawabkan');
    const receivableAccount = await common.mappedAccount(
      fund.site,
      MAPPING_KEY.EMPLOYEE_RECEIVABLE,
      'Piutang Karyawan',
      txCtx.session
    );
    const description = `Kasbon ${advance.advanceNumber} (${advance.requesterName}) dijadikan piutang karyawan`;
    if (advance.disbursementJournal) {
      await common.assertAdvanceAccount(advance.advanceAccount, fund.site, txCtx.session);
    }
    const journal = await common.postJournal(
      {
        site: fund.site,
        date,
        notes: `${description}. ${body.reason}`,
        sourceType: JOURNAL_SOURCE.ADVANCE_RECEIVABLE,
        sourceId: advance._id,
        lines: [
          { account: receivableAccount, description, debit: outstanding },
          ...(advance.disbursementJournal
            ? [
                { account: advance.advanceAccount, description, credit: outstanding },
                { account: fund.account, description, debit: outstanding },
              ]
            : []),
          { account: body.bankAccountId, description, credit: outstanding },
        ],
      },
      txCtx
    );
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.ADVANCE_RECEIVABLE,
          direction: DIRECTION.IN,
          amount: outstanding,
          pocket: common.findPocket(fund, body.pocket || advance.disbursePocket).code,
          txnDate: common.toDate(date),
          refType: 'ADVANCE',
          refId: advance._id,
          journal: journal._id,
          memo: description,
        },
      ],
      txCtx
    );
    advance.receivableJournal = journal._id;
    advance.receivableAmount = outstanding;
    advance.convertedBy = ctx.actor.id;
    advance.convertedAt = new Date();
    pushHistory(advance, ADVANCE_STATUS.CONVERTED_TO_RECEIVABLE, ctx.actor, body.reason);
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'CONVERT_TO_RECEIVABLE', txCtx, {
      reason: body.reason,
      after: { status: advance.status, receivableAmount: outstanding, journal: journal._id },
    });
  });
  logger.info('Petty cash advance converted to employee receivable', { advanceId: String(advanceId) });
  return getAdvance(advanceId, ctx.site, ctx.actor);
};

// ---------------------------------------------------------------------------
// User restrictions (blocking across all funds)
// ---------------------------------------------------------------------------

const assertSiteUser = async (userId, site) => {
  const user = await User.findOne({ _id: userId, site }, { name: 1, email: 1 }).setOptions({ autopopulate: false });
  if (!user) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'User tidak ditemukan');
  return user;
};

/**
 * Whether a user can request a cash advance, with the advances still open.
 */
const getUserAdvanceStatus = async (userId, site) => {
  const user = await assertSiteUser(userId, site);
  const [restriction, open] = await Promise.all([
    common.advanceRestriction(site, user._id),
    PettyCashAdvance.find({
      site,
      requester: user._id,
      status: { $in: [ADVANCE_STATUS.PENDING_APPROVAL, ADVANCE_STATUS.APPROVED, ...ADVANCE_OUTSTANDING_STATUSES] },
    })
      .populate(common.populateFund)
      .sort({ createdAt: -1 }),
  ]);
  const openAdvances = open.map((a) => toView(a));
  return {
    user: { id: user.id, name: user.name, email: user.email },
    isBlocked: restriction.isBlocked,
    reasons: restriction.reasons,
    restriction: restriction.restriction,
    openAdvances,
    outstandingAmount: calc.sumMoney(openAdvances.map((a) => a.outstandingAmount)),
  };
};

const updateRestriction = async (userId, set, action, reason, ctx) => {
  const user = await assertSiteUser(userId, ctx.site);
  await common.runInTransaction(async (session) => {
    const before = await PettyCashUserRestriction.findOne({ site: ctx.site, user: user._id }).session(session);
    const restriction = await PettyCashUserRestriction.findOneAndUpdate(
      { site: ctx.site, user: user._id },
      { $set: set },
      { new: true, upsert: true, session }
    );
    await common.audit(
      {
        site: ctx.site,
        entityType: 'USER_RESTRICTION',
        entityId: user._id,
        action,
        before: before ? before.toJSON() : null,
        after: restriction.toJSON(),
        reason,
      },
      { ...ctx, session }
    );
  });
  logger.info(`Petty cash user restriction: ${action}`, { userId: String(userId) });
  return getUserAdvanceStatus(userId, ctx.site);
};

/** Block a user from cash advances in every fund. */
const blockUser = (userId, reason, ctx) =>
  updateRestriction(
    userId,
    { isBlocked: true, blockReason: reason, blockedBy: ctx.actor.id, blockedAt: new Date() },
    'BLOCK',
    reason,
    ctx
  );

/** Lift a manual block (an overdue advance still blocks unless overridden). */
const unblockUser = (userId, reason, ctx) =>
  updateRestriction(
    userId,
    { isBlocked: false, blockReason: null, blockedBy: null, blockedAt: null },
    'UNBLOCK',
    reason,
    ctx
  );

/**
 * Let a user with an overdue advance request again until `until` (or remove the override with `until = null`).
 */
const overrideOverdue = (userId, { until, reason }, ctx) =>
  updateRestriction(
    userId,
    {
      overdueOverrideUntil: until ? new Date(until) : null,
      overrideReason: reason,
      overrideBy: ctx.actor.id,
      overrideAt: new Date(),
    },
    until ? 'OVERRIDE_OVERDUE' : 'REMOVE_OVERRIDE',
    reason,
    ctx
  );

/**
 * Post the outstanding balance of an open legacy advance, once, without moving physical cash again.
 * Used only by the explicit dry-run/apply repair script, never during startup or normal reads.
 */
const backfillLegacyAdvance = async (advanceId, body, ctx) =>
  withLockedAdvance(advanceId, ctx, async (advance, fund, txCtx) => {
    const amount = legacyAdvanceBalance(advance);
    if (amount === null) return { id: String(advance._id), posted: false };
    await common.assertDateAllowed(body.date, fund.site);
    const advanceAccount = await common.mappedAccount(fund.site, 'petty_cash_advance', txCtx.session);
    await common.assertAdvanceAccount(advanceAccount, fund.site, txCtx.session);
    const journal = await common.postJournal(
      {
        site: fund.site,
        date: body.date,
        notes: `Jurnal susulan saldo kasbon ${advance.advanceNumber}: ${body.reason}`,
        sourceType: JOURNAL_SOURCE.ADVANCE_DISBURSEMENT,
        sourceId: advance._id,
        lines: [
          { account: advanceAccount, debit: amount },
          { account: fund.account, credit: amount },
        ],
      },
      txCtx
    );
    advance.advanceAccount = advanceAccount;
    advance.disbursementJournal = journal._id;
    await advance.save({ session: txCtx.session });
    await auditAdvance(advance, 'LEGACY_GL_BACKFILL', txCtx, {
      reason: body.reason,
      after: { amount, journal: journal._id, date: body.date },
    });
    return { id: String(advance._id), posted: true, amount, journal: String(journal._id) };
  });

module.exports = {
  backfillLegacyAdvance,
  isOverdue,
  getAdvance,
  getAdvances,
  createAdvance,
  approveAdvance,
  rejectAdvance,
  cancelAdvance,
  disburseAdvance,
  submitSettlement,
  addAttachments,
  custodianVerify,
  custodianReject,
  financeVerify,
  setSettlementAccounts,
  financeReject,
  convertToReceivable,
  getUserAdvanceStatus,
  blockUser,
  unblockUser,
  overrideOverdue,
};
