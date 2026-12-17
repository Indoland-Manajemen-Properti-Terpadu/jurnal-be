const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { Account } = require('../account/account.model');
const { Tax } = require('../tax/tax.model');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashReimbursement } = require('./pettyCashReimbursement.model');
const { PettyCashCount } = require('./pettyCashCount.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const { isStale } = require('./pettyCashCount.service');
const {
  CASH_BOOK_TYPE,
  COUNT_STATUS,
  DIRECTION,
  DOC_TYPE,
  ERROR_CODE,
  JOURNAL_SOURCE,
  MAPPING_KEY,
  REIMBURSEMENT_STATUS,
  VARIANCE_TYPE,
  VOUCHER_STATUS,
} = require('./pettyCash.constant');

const { fail } = common;

const ACTIVE_STATUSES = [REIMBURSEMENT_STATUS.SUBMITTED, REIMBURSEMENT_STATUS.APPROVED];

const REIMBURSEMENT_POPULATE = [
  common.populateFund,
  common.populateAccount('bankAccount'),
  common.populateUser('submittedBy'),
  common.populateUser('approvedBy'),
  common.populateUser('disbursedBy'),
  common.populateUser('approvals.by'),
  {
    path: 'items.voucher',
    select: 'voucherNumber transactionDate beneficiary totalAmount status expenseJournal',
    options: { autopopulate: false },
  },
  { path: 'count', select: 'countNumber countedAt varianceAmount varianceType status', options: { autopopulate: false } },
];

const accountLabel = (account) => (account ? `${account.accountNumber} - ${account.name}` : '-');

/**
 * Compute a reimbursement from the server data: never from amounts sent by the client.
 * @param {PettyCashFund} fund
 * @param {Object} params - { voucherIds, bankAccountId, countId, voucherStatus, reimbursementId, disbursementDate }
 * @param {ClientSession} [session]
 * @returns {Promise<Object>} amounts, breakdown, journal lines and warnings
 */
const compute = async (
  fund,
  { voucherIds, bankAccountId, countId, voucherStatus, reimbursementId, disbursementDate },
  session
) => {
  const uniqueIds = [...new Set((voucherIds || []).map(String))];
  const vouchers = await PettyCashVoucher.find({
    _id: { $in: uniqueIds.map(common.oid) },
    fund: fund._id,
    status: voucherStatus,
    ...(reimbursementId && { reimbursement: reimbursementId }),
  }).session(session || null);
  if (vouchers.length !== uniqueIds.length) {
    const found = new Set(vouchers.map((v) => String(v._id)));
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.VOUCHER_NOT_ELIGIBLE,
      'Sebagian voucher tidak bisa direimburse (status bukan menunggu reimbursement atau beda kas kecil)',
      uniqueIds.filter((id) => !found.has(id))
    );
  }
  const warnings = [];
  const bankAccount = await common.assertBankAccount(bankAccountId, fund.site, session);

  // count: required by the fund, or the latest approved one when there is a variance to settle
  const balances = await common.fundBalances(fund, session);
  let count = null;
  if (countId) {
    count = await PettyCashCount.findOne({ _id: countId, fund: fund._id }).session(session || null);
    if (!count || count.status !== COUNT_STATUS.APPROVED) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.COUNT_REQUIRED,
        'Opname harus opname kas kecil ini yang sudah disetujui'
      );
    }
  } else if (fund.requireCountBeforeReimbursement || balances.unsettledVariance !== 0) {
    count = await PettyCashCount.findOne({ fund: fund._id, status: COUNT_STATUS.APPROVED })
      .sort({ countedAt: -1 })
      .session(session || null);
    if (!count && fund.requireCountBeforeReimbursement) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.COUNT_REQUIRED,
        'Reimbursement wajib menyertakan opname yang sudah disetujui'
      );
    }
  }
  if (count && (await isStale(count, session))) {
    warnings.push({ code: ERROR_CODE.COUNT_STALE, message: `Ada transaksi kas setelah opname ${count.countNumber}` });
  }

  const voucherTotal = calc.sumMoney(vouchers.map((v) => v.totalAmount));
  const postedVoucherAmount = calc.sumMoney(vouchers.filter((v) => v.expenseJournal).map((v) => v.totalAmount));
  const varianceAmount = balances.unsettledVariance;
  const { pendingPocketAdjustment } = balances;
  const totalAmount = calc.reimbursementTotal(voucherTotal, varianceAmount, pendingPocketAdjustment);
  if (totalAmount <= 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Nominal penggantian harus lebih dari 0; pilih voucher atau catat biaya kantong yang perlu diganti'
    );
  }
  const varianceKey = varianceAmount < 0 ? MAPPING_KEY.VARIANCE_SHORT : MAPPING_KEY.VARIANCE_OVER;
  const varianceLabel = varianceAmount < 0 ? 'Beban Selisih Kas Kurang' : 'Pendapatan Selisih Kas Lebih';
  const varianceAccount =
    varianceAmount !== 0
      ? await common.mappedAccount(fund.site, varianceKey, varianceLabel, session, MAPPING_KEY.VARIANCE)
      : null;

  // expenses per account (tax excluded), input VAT per tax purchase account
  const expenseByAccount = new Map();
  const taxByTax = new Map();
  vouchers
    .filter((v) => !v.expenseJournal)
    .forEach((v) =>
      v.lines.forEach((line) => {
        const key = String(line.expenseAccount);
        expenseByAccount.set(key, calc.round2((expenseByAccount.get(key) || 0) + line.amount));
        if (line.tax && line.taxAmount > 0) {
          const taxKey = String(line.tax);
          taxByTax.set(taxKey, calc.round2((taxByTax.get(taxKey) || 0) + line.taxAmount));
        }
      })
    );
  const taxes = await Tax.find({ _id: { $in: [...taxByTax.keys()].map(common.oid) } })
    .setOptions({ autopopulate: false })
    .session(session || null);
  const taxAccountById = new Map(taxes.map((t) => [String(t._id), String(common.toId(t.purchaseAccount))]));
  if ([...taxByTax.keys()].some((id) => !taxAccountById.has(id) || ['null', 'undefined'].includes(taxAccountById.get(id)))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak voucher belum punya akun PPN masukan yang aktif');
  }
  const taxLines = taxes.map((t) => ({ account: String(t.purchaseAccount), amount: taxByTax.get(String(t._id)) }));
  const expenseLines = [...expenseByAccount.entries()].map(([account, amount]) => ({ account, amount }));

  const lines = calc.reimbursementJournalLines({
    expenses: expenseLines,
    taxes: taxLines,
    varianceAmount,
    varianceAccount: varianceAccount && String(varianceAccount),
    bankAccount: String(bankAccount._id),
    totalAmount,
    pendingPocketAdjustment,
    postedVoucherAmount,
    fundAccount: String(common.toId(fund.account)),
  });

  const journalEntries = calc.datedReimbursementJournals({
    vouchers: vouchers.map((voucher) => ({
      expenseJournal: voucher.expenseJournal,
      transactionDate: voucher.transactionDate,
      lines: voucher.lines.map((line) => ({
        expenseAccount: String(common.toId(line.expenseAccount)),
        amount: line.amount,
        taxAmount: line.taxAmount,
        taxAccount: line.tax ? taxAccountById.get(String(common.toId(line.tax))) : null,
      })),
    })),
    fundAccount: String(common.toId(fund.account)),
    bankAccount: String(bankAccount._id),
    varianceAmount,
    varianceAccount: varianceAccount && String(common.toId(varianceAccount)),
    totalAmount,
    disbursementDate: disbursementDate || common.today(),
  });
  if (journalEntries.some((entry) => !calc.isBalanced(entry.lines))) {
    throw fail(httpStatus.INTERNAL_SERVER_ERROR, ERROR_CODE.UNBALANCED_JOURNAL, 'Jurnal reimbursement tidak seimbang');
  }

  const accounts = await Account.find(
    { _id: { $in: [...new Set(journalEntries.flatMap((entry) => entry.lines.map((l) => l.account)))].map(common.oid) } },
    { accountNumber: 1, name: 1 }
  )
    .setOptions({ autopopulate: false })
    .session(session || null);
  const accountById = new Map(accounts.map((a) => [String(a._id), a]));

  let varianceType = VARIANCE_TYPE.BALANCED;
  if (Number(bankAccount.amount) < totalAmount) {
    warnings.push({
      code: 'INSUFFICIENT_BANK_BALANCE',
      message: 'Saldo rekening sumber tidak cukup. Isi saldo atau pilih rekening lain saat pencairan.',
    });
  }
  if (varianceAmount < 0) varianceType = VARIANCE_TYPE.SHORT;
  if (varianceAmount > 0) varianceType = VARIANCE_TYPE.OVER;

  return {
    vouchers,
    count,
    bankAccount,
    voucherTotal,
    varianceAmount,
    pendingPocketAdjustment,
    varianceType,
    totalAmount,
    voucherCount: vouchers.length,
    expenseBreakdown: expenseLines.map((e) => ({
      accountId: e.account,
      account: accountLabel(accountById.get(e.account)),
      amount: e.amount,
    })),
    taxBreakdown: taxLines.map((t) => ({
      accountId: t.account,
      account: accountLabel(accountById.get(t.account)),
      amount: t.amount,
    })),
    lines,
    journalEntries,
    journalPreview: lines.map((l) => ({
      account: accountLabel(accountById.get(String(l.account))),
      debit: l.debit,
      credit: l.credit,
    })),
    datedJournalPreview: journalEntries.map((entry) => ({
      date: entry.date,
      kind: entry.kind,
      lines: entry.lines.map((line) => ({
        account: accountLabel(accountById.get(String(line.account))),
        debit: line.debit,
        credit: line.credit,
      })),
    })),
    isBalanced: calc.isBalanced(lines) && journalEntries.every((entry) => calc.isBalanced(entry.lines)),
    cashAfterDisbursement: calc.round2(fund.cashBalance + totalAmount),
    warnings,
  };
};

const previewView = (result) => ({
  voucherTotal: result.voucherTotal,
  pendingPocketAdjustment: result.pendingPocketAdjustment,
  varianceAmount: result.varianceAmount,
  varianceType: result.varianceType,
  totalAmount: result.totalAmount,
  voucherCount: result.voucherCount,
  countId: result.count ? result.count.id : null,
  expenseBreakdown: result.expenseBreakdown,
  taxBreakdown: result.taxBreakdown,
  journalPreview: result.journalPreview,
  datedJournalPreview: result.datedJournalPreview,
  isBalanced: result.isBalanced,
  cashAfterDisbursement: result.cashAfterDisbursement,
  warnings: result.warnings,
});

/** Warn before disbursement if a voucher would be posted to a locked period. */
const warnLockedJournalDates = async (result, site) => {
  // eslint-disable-next-line no-restricted-syntax
  for (const date of [...new Set(result.journalEntries.map((entry) => entry.date))]) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await common.assertDateAllowed(date, site);
    } catch (error) {
      result.warnings.push({
        code: error.data ? error.data.errorCode : ERROR_CODE.PERIOD_LOCKED,
        message: error.message,
      });
    }
  }
};

/**
 * Simulate a reimbursement. Nothing is saved.
 * @param {Object} body - { fundId, voucherIds, bankAccountId, countId, disbursementDate }
 */
const previewReimbursement = async (body, ctx) => {
  const fund = await common.readFund(body.fundId, ctx.site);
  const result = await compute(fund, { ...body, voucherStatus: VOUCHER_STATUS.PENDING_REIMBURSE });
  await warnLockedJournalDates(result, ctx.site);
  return previewView(result);
};

/**
 * What "Terima dana" would post for a submitted or approved reimbursement right now: the amount is
 * recomputed because a count approved after the submission may have changed the variance. Nothing is saved.
 * @param {Object} query - { bankAccountId, pocket, disbursementDate }
 */
const previewDisbursement = async (reimbursementId, query, ctx) => {
  const reimbursement = await PettyCashReimbursement.findOne({ _id: reimbursementId, site: ctx.site });
  if (!reimbursement) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Reimbursement tidak ditemukan');
  common.assertStatus(reimbursement, ACTIVE_STATUSES, 'Reimbursement');
  const fund = await common.readFund(reimbursement.fund, ctx.site);
  const pocket = common.findPocket(fund, query.pocket || reimbursement.pocket);
  const result = await compute(fund, {
    voucherIds: reimbursement.items.map((i) => i.voucher),
    bankAccountId: query.bankAccountId || reimbursement.bankAccount,
    countId: null,
    voucherStatus: VOUCHER_STATUS.IN_REIMBURSEMENT,
    reimbursementId: reimbursement._id,
    disbursementDate: query.disbursementDate,
  });
  const changedSinceSubmission = result.totalAmount !== calc.round2(reimbursement.totalAmount);
  if (changedSinceSubmission) {
    result.warnings.push({
      code: ERROR_CODE.REIMBURSEMENT_AMOUNT_CHANGED,
      message: `Nominal berubah dari Rp${reimbursement.totalAmount.toLocaleString(
        'id-ID'
      )} menjadi Rp${result.totalAmount.toLocaleString('id-ID')} karena selisih opname yang disetujui setelah pengajuan`,
    });
  }
  await warnLockedJournalDates(result, ctx.site);
  return {
    ...previewView(result),
    reimbursementId: reimbursement.id,
    status: reimbursement.status,
    pocket: { code: pocket.code, name: pocket.name, type: pocket.type },
    bankAccountId: String(result.bankAccount._id),
    submittedTotalAmount: reimbursement.totalAmount,
    changedSinceSubmission,
  };
};

/** @param {Object} [actor] - with the user, the JSON of the reimbursement with `canDecide`; without, the document */
const getReimbursement = async (reimbursementId, site, actor) => {
  const reimbursement = await PettyCashReimbursement.findOne({ _id: reimbursementId, site }).populate(
    REIMBURSEMENT_POPULATE
  );
  if (!reimbursement) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Reimbursement tidak ditemukan');
  return actor ? common.withApprovalView(reimbursement, actor, {}, [reimbursement.submittedBy]) : reimbursement;
};

/**
 * @param {Object} query - { fundId, status, from, to, page, limit, sortBy }
 */
const getReimbursements = async (site, query) => {
  const filter = { site, deleted: false };
  if (query.fundId) filter.fund = query.fundId;
  if (query.status) filter.status = { $in: query.status.split(',') };
  const range = common.dateRange(query.from, query.to);
  if (range) filter.requestDate = range;
  return PettyCashReimbursement.paginate(filter, {
    ...common.pageOptions(query, 'requestDate:desc,createdAt:desc'),
    populate: [common.populateFund, common.populateAccount('bankAccount'), common.populateUser('submittedBy')],
  });
};

/**
 * Submit a reimbursement: the selected vouchers are locked (IN_REIMBURSEMENT) until it is disbursed,
 * rejected or cancelled. One active reimbursement per fund, so a cash variance is settled only once.
 */
const createReimbursement = async (body, ctx) => {
  const { site } = ctx;
  const reimbursementId = await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(body.fundId, site, session);
    const active = await PettyCashReimbursement.exists({ fund: fund._id, status: { $in: ACTIVE_STATUSES } }).session(
      session
    );
    if (active) {
      throw fail(
        httpStatus.CONFLICT,
        ERROR_CODE.PENDING_REIMBURSEMENT,
        'Masih ada reimbursement kas kecil ini yang berjalan. Selesaikan atau batalkan dulu.'
      );
    }
    const result = await compute(fund, { ...body, voucherStatus: VOUCHER_STATUS.PENDING_REIMBURSE }, session);
    if (fund.requireCountBeforeReimbursement && result.warnings.some((w) => w.code === ERROR_CODE.COUNT_STALE)) {
      throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.COUNT_STALE, 'Ada transaksi kas setelah opname. Lakukan opname ulang.');
    }
    if (!result.isBalanced) {
      throw fail(httpStatus.INTERNAL_SERVER_ERROR, ERROR_CODE.UNBALANCED_JOURNAL, 'Jurnal reimbursement tidak seimbang');
    }

    const requestDate = common.toDate(common.today());
    const [reimbursement] = await PettyCashReimbursement.create(
      [
        {
          site,
          fund: fund._id,
          reimbursementNumber: await common.nextNumber(site, DOC_TYPE.REIMBURSEMENT, requestDate, session),
          requestDate,
          bankAccount: result.bankAccount._id,
          // where the money will land: cash, or the petty cash bank account for a transfer
          pocket: common.findPocket(fund, body.pocket).code,
          count: result.count ? result.count._id : null,
          items: result.vouchers.map((v) => ({ voucher: v._id, amount: v.totalAmount })),
          voucherTotal: result.voucherTotal,
          varianceAmount: result.varianceAmount,
          totalAmount: result.totalAmount,
          notes: body.notes || '',
          submittedBy: ctx.actor.id,
          submittedAt: new Date(),
        },
      ],
      { session }
    );
    // the levels of the rule PETTY_CASH_REIMBURSEMENT (Settings > Alur Persetujuan)
    await common.submitForApproval(reimbursement, 'PETTY_CASH_REIMBURSEMENT');
    await reimbursement.save({ session });
    const locked = await PettyCashVoucher.updateMany(
      { _id: { $in: result.vouchers.map((v) => v._id) }, status: VOUCHER_STATUS.PENDING_REIMBURSE },
      { $set: { status: VOUCHER_STATUS.IN_REIMBURSEMENT, reimbursement: reimbursement._id } },
      { session }
    );
    if (locked.modifiedCount !== result.vouchers.length) {
      throw fail(
        httpStatus.CONFLICT,
        ERROR_CODE.VOUCHER_ALREADY_REIMBURSED,
        'Sebagian voucher sudah masuk reimbursement lain'
      );
    }
    await common.audit(
      {
        site,
        entityType: 'REIMBURSEMENT',
        entityId: reimbursement._id,
        action: 'SUBMIT',
        after: { totalAmount: result.totalAmount, vouchers: result.vouchers.length },
      },
      txCtx
    );
    return reimbursement._id;
  });
  logger.info('Petty cash reimbursement submitted', { reimbursementId: String(reimbursementId) });
  return getReimbursement(reimbursementId, site, ctx.actor);
};

const withLockedReimbursement = (reimbursementId, ctx, fn) =>
  common.runInTransaction(async (session) => {
    const find = async () => {
      const reimbursement = await PettyCashReimbursement.findOne({ _id: reimbursementId, site: ctx.site }).session(session);
      if (!reimbursement) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Reimbursement tidak ditemukan');
      return reimbursement;
    };
    const fund = await common.lockFund((await find()).fund, ctx.site, session);
    return fn(await find(), fund, { ...ctx, session });
  });

/**
 * Approve a reimbursement (top-up), one level at a time (the levels of the rule PETTY_CASH_REIMBURSEMENT).
 */
const approveReimbursement = async (reimbursementId, ctx) => {
  await withLockedReimbursement(reimbursementId, ctx, async (reimbursement, fund, txCtx) => {
    common.assertStatus(reimbursement, [REIMBURSEMENT_STATUS.SUBMITTED], 'Reimbursement');
    const level = reimbursement.approvalStage + 1;
    const isLast = await common.recordApproval(
      reimbursement,
      fund,
      [[reimbursement.submittedBy, 'Pengaju reimbursement tidak boleh menyetujui reimbursement sendiri']],
      txCtx
    );
    if (isLast) {
      Object.assign(reimbursement, {
        status: REIMBURSEMENT_STATUS.APPROVED,
        approvedBy: ctx.actor.id,
        approvedAt: new Date(),
      });
    }
    await reimbursement.save({ session: txCtx.session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'REIMBURSEMENT',
        entityId: reimbursement._id,
        action: `APPROVE_L${level}`,
        after: { status: reimbursement.status, approvalStage: reimbursement.approvalStage },
      },
      txCtx
    );
  });
  return getReimbursement(reimbursementId, ctx.site, ctx.actor);
};

const releaseVouchers = (reimbursement, session) =>
  PettyCashVoucher.updateMany(
    { reimbursement: reimbursement._id, status: VOUCHER_STATUS.IN_REIMBURSEMENT },
    { $set: { status: VOUCHER_STATUS.PENDING_REIMBURSE, reimbursement: null } },
    { session }
  );

/** Reject a submitted reimbursement: its vouchers wait for a new reimbursement again. */
const rejectReimbursement = async (reimbursementId, reason, ctx) => {
  await withLockedReimbursement(reimbursementId, ctx, async (reimbursement, fund, txCtx) => {
    common.assertStatus(reimbursement, [REIMBURSEMENT_STATUS.SUBMITTED], 'Reimbursement');
    common.assertApprovalLevel(reimbursement, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      reimbursement.submittedBy,
      ctx.actor.id,
      'Pengaju reimbursement tidak boleh menolak reimbursement sendiri',
      txCtx
    );
    common.recordRejection(reimbursement, reason, ctx);
    Object.assign(reimbursement, {
      status: REIMBURSEMENT_STATUS.REJECTED,
      rejectedBy: ctx.actor.id,
      rejectedAt: new Date(),
      rejectedReason: reason,
    });
    await reimbursement.save({ session: txCtx.session });
    await releaseVouchers(reimbursement, txCtx.session);
    await common.audit(
      { site: fund.site, entityType: 'REIMBURSEMENT', entityId: reimbursement._id, action: 'REJECT', reason },
      txCtx
    );
  });
  return getReimbursement(reimbursementId, ctx.site, ctx.actor);
};

/** Cancel a reimbursement before it is disbursed: its vouchers wait for a new reimbursement again. */
const cancelReimbursement = async (reimbursementId, reason, ctx) => {
  await withLockedReimbursement(reimbursementId, ctx, async (reimbursement, fund, txCtx) => {
    common.assertStatus(reimbursement, ACTIVE_STATUSES, 'Reimbursement');
    Object.assign(reimbursement, {
      status: REIMBURSEMENT_STATUS.CANCELLED,
      cancelledBy: ctx.actor.id,
      cancelledAt: new Date(),
      rejectedReason: reason,
    });
    await reimbursement.save({ session: txCtx.session });
    await releaseVouchers(reimbursement, txCtx.session);
    await common.audit(
      { site: fund.site, entityType: 'REIMBURSEMENT', entityId: reimbursement._id, action: 'CANCEL', reason },
      txCtx
    );
  });
  return getReimbursement(reimbursementId, ctx.site, ctx.actor);
};

/**
 * "Terima dana": atomically post only unposted expense/VAT journals and the bank replenishment on the
 * disbursement date, mark vouchers and variance settled, then update the cash book.
 * @param {Object} body - { disbursementDate, bankAccountId, pocket, expectedTotalAmount }
 *   `expectedTotalAmount` (from `previewDisbursement`): rejected with REIMBURSEMENT_AMOUNT_CHANGED when it no longer matches
 */
const disburseReimbursement = async (reimbursementId, body, ctx) => {
  await common.assertDateAllowed(body.disbursementDate, ctx.site);
  await withLockedReimbursement(reimbursementId, ctx, async (reimbursement, fund, txCtx) => {
    const { session } = txCtx;
    common.assertStatus(reimbursement, [REIMBURSEMENT_STATUS.APPROVED], 'Reimbursement');
    await common.assertDifferentUsers(
      fund,
      reimbursement.submittedBy,
      ctx.actor.id,
      'Pengaju reimbursement tidak boleh mencairkannya',
      txCtx
    );
    // eslint-disable-next-line no-restricted-syntax
    for (const by of [reimbursement.approvedBy, ...(reimbursement.approvals || []).map((a) => a.by)]) {
      // eslint-disable-next-line no-await-in-loop
      await common.assertDifferentUsers(
        fund,
        by,
        ctx.actor.id,
        'Penyetuju reimbursement tidak boleh menerima dananya',
        txCtx
      );
    }

    const bankAccountId = body.bankAccountId || reimbursement.bankAccount;
    const pocket = common.findPocket(fund, body.pocket || reimbursement.pocket);
    // recomputed: a newer approved count may have changed the variance since the submission
    const result = await compute(
      fund,
      {
        voucherIds: reimbursement.items.map((i) => i.voucher),
        bankAccountId,
        countId: null,
        voucherStatus: VOUCHER_STATUS.IN_REIMBURSEMENT,
        reimbursementId: reimbursement._id,
        disbursementDate: body.disbursementDate,
      },
      session
    );
    if (fund.requireCountBeforeReimbursement && result.warnings.some((warning) => warning.code === ERROR_CODE.COUNT_STALE)) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.COUNT_STALE,
        'Ada mutasi setelah opname. Batalkan penggantian ini, lakukan opname ulang, lalu ajukan lagi.'
      );
    }
    if (!result.isBalanced) {
      throw fail(httpStatus.INTERNAL_SERVER_ERROR, ERROR_CODE.UNBALANCED_JOURNAL, 'Jurnal reimbursement tidak seimbang');
    }
    // the amount the person confirming saw (from the disbursement preview) must still be the amount posted
    if (body.expectedTotalAmount !== undefined && calc.round2(body.expectedTotalAmount) !== result.totalAmount) {
      throw fail(
        httpStatus.CONFLICT,
        ERROR_CODE.REIMBURSEMENT_AMOUNT_CHANGED,
        `Nominal reimbursement sekarang Rp${result.totalAmount.toLocaleString('id-ID')}, bukan Rp${calc
          .round2(body.expectedTotalAmount)
          .toLocaleString('id-ID')}. Periksa ulang sebelum menerima dana.`,
        { totalAmount: result.totalAmount, varianceAmount: result.varianceAmount }
      );
    }

    const journalIds = [];
    let journal;
    // eslint-disable-next-line no-restricted-syntax
    for (const entry of result.journalEntries) {
      // eslint-disable-next-line no-await-in-loop
      await common.assertDateAllowed(entry.date, fund.site);
      // eslint-disable-next-line no-await-in-loop
      const posted = await common.postJournal(
        {
          site: fund.site,
          date: entry.date,
          notes: `${entry.kind} kas kecil ${fund.code} ${reimbursement.reimbursementNumber}`,
          sourceType: JOURNAL_SOURCE.REIMBURSEMENT,
          sourceId: reimbursement._id,
          lines: entry.lines.map((line) => ({ ...line, description: `Reimbursement ${reimbursement.reimbursementNumber}` })),
        },
        txCtx
      );
      journalIds.push(posted._id);
      if (entry.kind === 'FUNDING') journal = posted;
    }
    await PettyCashVoucher.updateMany(
      { reimbursement: reimbursement._id, status: VOUCHER_STATUS.IN_REIMBURSEMENT },
      { $set: { status: VOUCHER_STATUS.REIMBURSED } },
      { session }
    );
    await PettyCashCount.updateMany(
      { fund: fund._id, status: COUNT_STATUS.APPROVED },
      { $set: { status: COUNT_STATUS.SETTLED, settledByReimbursement: reimbursement._id } },
      { session }
    );
    await PettyCashCashBook.updateMany(
      { fund: fund._id, type: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT, settledByReimbursement: null },
      { $set: { settledByReimbursement: reimbursement._id } },
      { session }
    );
    await PettyCashCashBook.updateMany(
      {
        fund: fund._id,
        type: {
          $in: [CASH_BOOK_TYPE.POCKET_ADMIN_FEE, CASH_BOOK_TYPE.POCKET_INTEREST, CASH_BOOK_TYPE.POCKET_INTEREST_SWEEP],
        },
        settledByReimbursement: null,
      },
      { $set: { settledByReimbursement: reimbursement._id } },
      { session }
    );
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.REPLENISHMENT,
          direction: DIRECTION.IN,
          amount: result.totalAmount,
          pocket: pocket.code,
          txnDate: common.toDate(body.disbursementDate),
          refType: 'REIMBURSEMENT',
          refId: reimbursement._id,
          journal: journal._id,
          memo: reimbursement.reimbursementNumber,
        },
      ],
      txCtx
    );
    const before = {
      status: reimbursement.status,
      totalAmount: reimbursement.totalAmount,
      bankAccount: reimbursement.bankAccount,
    };
    Object.assign(reimbursement, {
      status: REIMBURSEMENT_STATUS.DISBURSED,
      bankAccount: result.bankAccount._id,
      pocket: pocket.code,
      count: result.count ? result.count._id : reimbursement.count,
      voucherTotal: result.voucherTotal,
      varianceAmount: result.varianceAmount,
      totalAmount: result.totalAmount,
      disbursedBy: ctx.actor.id,
      disbursedAt: new Date(),
      disbursementDate: common.toDate(body.disbursementDate),
      journal: journal._id,
      journals: journalIds,
    });
    await reimbursement.save({ session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'REIMBURSEMENT',
        entityId: reimbursement._id,
        action: 'DISBURSE',
        before,
        after: { status: reimbursement.status, totalAmount: result.totalAmount, journal: journal._id, journals: journalIds },
        ...(body.bankAccountId &&
          !common.sameId(body.bankAccountId, before.bankAccount) && { reason: 'Akun bank pembayar diganti saat pencairan' }),
      },
      txCtx
    );
  });
  logger.info('Petty cash reimbursement disbursed', { reimbursementId: String(reimbursementId) });
  const reimbursement = await getReimbursement(reimbursementId, ctx.site);
  const fund = await common.readFund(common.toId(reimbursement.fund), ctx.site);
  return { ...reimbursement.toJSON(), cashBalanceAfter: fund.cashBalance };
};

module.exports = {
  previewReimbursement,
  previewDisbursement,
  getReimbursement,
  getReimbursements,
  createReimbursement,
  approveReimbursement,
  rejectReimbursement,
  cancelReimbursement,
  disburseReimbursement,
};
