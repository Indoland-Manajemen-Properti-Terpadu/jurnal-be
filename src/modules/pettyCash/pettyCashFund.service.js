const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { User } = require('../../models/user.model');
const { PettyCashFund } = require('./pettyCashFund.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashAdvance } = require('./pettyCashAdvance.model');
const { PettyCashReimbursement } = require('./pettyCashReimbursement.model');
const { PettyCashCount } = require('./pettyCashCount.model');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const {
  ADVANCE_STATUS,
  CASH_BOOK_TYPE,
  CASH_POCKET,
  POCKET_TYPE,
  COUNT_STATUS,
  DIRECTION,
  ERROR_CODE,
  FUND_STATUS,
  JOURNAL_SOURCE,
  REIMBURSEMENT_STATUS,
  VOUCHER_STATUS,
} = require('./pettyCash.constant');

const { fail } = common;

const FUND_SETTING_FIELDS = [
  'name',
  'warningThresholdPct',
  'voucherApprovalThreshold',
  'voucherDailyRecipientLimit',
  'attachmentRequiredThreshold',
  'requireCountBeforeReimbursement',
  'requireWitness',
  'singleUserOverride',
  'advanceMaxAmount',
  'advanceApprovalThreshold',
  'advanceSettlementDays',
  'advanceExcludeSaturday',
  'advanceExcludeSunday',
];
const FUND_THRESHOLD_FIELDS = ['voucherApprovalThreshold', 'attachmentRequiredThreshold'];
const normalizeFundSetting = (field, value) => (FUND_THRESHOLD_FIELDS.includes(field) && value === null ? 0 : value);

const assertSiteUser = async (userId, site, label) => {
  const user = await User.findOne({ _id: userId, site }, { name: 1, isActive: 1 }).setOptions({ autopopulate: false });
  if (!user || user.isActive === false) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${label} tidak ditemukan atau tidak aktif`);
  }
  return user;
};

const POCKET_DETAIL_FIELDS = ['name', 'provider', 'accountNumber', 'accountHolder'];

/**
 * Pockets of a new fund: the cash pocket plus the non-cash pockets in the request.
 * @param {Array<Object>} [definitions] - { code, name, type, provider, accountNumber, accountHolder }
 */
const buildPockets = (definitions = []) => {
  const pockets = [{ code: CASH_POCKET, name: 'Tunai', type: POCKET_TYPE.CASH, isActive: true, balance: 0 }];
  definitions.forEach((d) => {
    const code = d.code.toUpperCase();
    if (pockets.some((p) => p.code === code)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Kode kantong ${code} dipakai lebih dari sekali`);
    }
    pockets.push({
      code,
      type: d.type,
      ...Object.fromEntries(POCKET_DETAIL_FIELDS.map((f) => [f, d[f] === undefined ? null : d[f]])),
      isActive: true,
      balance: 0,
    });
  });
  return pockets;
};

/**
 * How the pagu of a new fund is split over its pockets (default: all in cash).
 * @returns {Array<{ pocket: string, amount: number }>}
 */
const fundingSplit = (pockets, pagu, allocation) => {
  const split = (allocation && allocation.length > 0 ? allocation : [{ pocket: CASH_POCKET, amount: pagu }]).map((a) => ({
    pocket: String(a.pocket).toUpperCase(),
    amount: calc.round2(a.amount),
  }));
  const unknown = split.filter((a) => !pockets.some((p) => p.code === a.pocket)).map((a) => a.pocket);
  if (unknown.length > 0) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.POCKET_NOT_FOUND, `Kantong ${unknown.join(', ')} tidak ada`);
  }
  if (calc.sumMoney(split.map((a) => a.amount)) !== pagu) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pembagian pagu ke kantong harus berjumlah sama dengan pagu');
  }
  return split;
};

/** Fund as returned by the API: settings, custodian, account and real-time balances. */
const toView = async (funds) => {
  const list = Array.isArray(funds) ? funds : [funds];
  const amounts = await common.fundAmounts(list.map((f) => f._id));
  const lastCounts = await PettyCashCount.aggregate([
    {
      $match: {
        fund: { $in: list.map((f) => f._id) },
        deleted: false,
        status: { $in: [COUNT_STATUS.APPROVED, COUNT_STATUS.SETTLED] },
      },
    },
    { $group: { _id: '$fund', lastCountAt: { $max: '$countedAt' } } },
  ]);
  const lastCountByFund = new Map(lastCounts.map((c) => [String(c._id), c.lastCountAt]));
  const views = list.map((fund) => ({
    ...fund.toJSON(),
    // Legacy funds with empty limits now use the safe default: every voucher needs review and proof.
    voucherApprovalThreshold: fund.voucherApprovalThreshold ?? 0,
    voucherDailyRecipientLimit: fund.voucherDailyRecipientLimit ?? fund.pagu,
    attachmentRequiredThreshold: fund.attachmentRequiredThreshold ?? 0,
    pockets: common.pocketsOf(fund),
    ...calc.fundBalances({
      pagu: fund.pagu,
      cashBalance: fund.cashBalance,
      warningThresholdPct: fund.warningThresholdPct,
      ...amounts.get(String(fund._id)),
    }),
    lastCountAt: lastCountByFund.get(String(fund._id)) || null,
  }));
  return Array.isArray(funds) ? views : views[0];
};

const populateFundRefs = (query) =>
  query.populate(common.populateUser('custodian')).populate(common.populateAccount('account'));

/**
 * Create a fund. With a funding bank account the pagu is transferred from the bank (journal
 * Dr kas kecil / Cr bank); without it the fund account must already hold exactly the pagu
 * (taking over an existing Kas Kecil account), and no journal is made.
 * @param {Object} body
 * @param {Object} ctx - { site, actor, ip }
 */
const createFund = async (body, ctx) => {
  const { site } = ctx;
  const pagu = calc.round2(body.pagu);
  if (common.sameId(body.accountId, body.fundingBankAccountId)) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INVALID_BANK_ACCOUNT,
      'Akun bank sumber harus berbeda dari akun kas kecil'
    );
  }
  const fundingDate = body.fundingDate || common.today();
  await assertSiteUser(body.custodianId, site, 'Custodian');
  await common.assertDateAllowed(fundingDate, site);
  if (await PettyCashFund.exists({ site, code: body.code, deleted: false })) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Kode kas kecil ${body.code} sudah dipakai`);
  }

  const [account] = await common.findAccounts([body.accountId], site);
  if (!common.isPostable(account) || !account.isBankAndCash) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INVALID_FUND_ACCOUNT,
      'Akun kas kecil harus akun Kas & Bank yang aktif dan bukan akun header'
    );
  }
  if ((await common.openFundAccountIds(site)).includes(String(account._id))) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.INVALID_FUND_ACCOUNT, 'Akun ini sudah dipakai kas kecil lain');
  }
  const pockets = buildPockets(body.pockets);
  const split = fundingSplit(pockets, pagu, body.fundingAllocation);
  const accountBalance = calc.round2(account.amount);
  if (body.fundingBankAccountId) {
    await common.assertBankAccount(body.fundingBankAccountId, site);
    if (accountBalance !== 0) {
      throw fail(
        httpStatus.BAD_REQUEST,
        ERROR_CODE.INVALID_FUND_ACCOUNT,
        `Saldo akun kas kecil harus 0 sebelum diisi dari bank (saldo saat ini Rp${accountBalance.toLocaleString(
          'id-ID'
        )}). Kosongkan akun bank pendanaan jika saldo akun ini sudah menjadi pagu.`
      );
    }
  } else if (accountBalance !== pagu) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INVALID_FUND_ACCOUNT,
      `Tanpa akun bank pendanaan, saldo akun kas kecil (Rp${accountBalance.toLocaleString('id-ID')}) harus sama dengan pagu`
    );
  }

  const fundId = await common.runInTransaction(async (session) => {
    const [created] = await PettyCashFund.create(
      [
        {
          site,
          code: body.code,
          name: body.name,
          account: account._id,
          accountLockKey: String(account._id),
          pagu,
          custodian: body.custodianId,
          custodianHistory: [{ custodian: body.custodianId, from: new Date(), changedBy: ctx.actor.id }],
          pockets,
          ...Object.fromEntries(
            FUND_SETTING_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, normalizeFundSetting(f, body[f])])
          ),
          createdBy: ctx.actor.id,
        },
      ],
      { session }
    );
    const fund = await common.lockFund(created._id, site, session);
    const txCtx = { ...ctx, session };

    let journal = null;
    if (body.fundingBankAccountId) {
      journal = await common.postJournal(
        {
          site,
          date: fundingDate,
          notes: `Pembentukan kas kecil ${fund.code} - ${fund.name}`,
          sourceType: JOURNAL_SOURCE.FUNDING,
          sourceId: fund._id,
          lines: [
            { account: account._id, description: `Pembentukan kas kecil ${fund.code}`, debit: pagu },
            { account: body.fundingBankAccountId, description: `Pembentukan kas kecil ${fund.code}`, credit: pagu },
          ],
        },
        txCtx
      );
    }
    await common.appendCashBook(
      fund,
      split.map((a) => ({
        type: CASH_BOOK_TYPE.FUNDING,
        direction: DIRECTION.IN,
        amount: a.amount,
        pocket: a.pocket,
        txnDate: common.toDate(fundingDate),
        refType: 'FUND',
        refId: fund._id,
        journal: journal ? journal._id : null,
        memo: journal ? 'Pembentukan dari bank' : 'Pembentukan dari saldo akun yang sudah ada',
      })),
      txCtx
    );
    await common.audit(
      { site, entityType: 'FUND', entityId: fund._id, action: 'CREATE', after: { code: fund.code, pagu, pockets: split } },
      txCtx
    );
    return fund._id;
  });

  logger.info(`Petty cash fund created: ${body.code}`, { fundId: String(fundId) });
  return toView(await populateFundRefs(PettyCashFund.findById(fundId)));
};

/**
 * @param {Object} query - { status, search, page, limit, sortBy }
 */
const getFunds = async (site, query) => {
  const filter = { site, deleted: false };
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: pattern }, { name: pattern }];
  }
  const result = await PettyCashFund.paginate(filter, {
    ...common.pageOptions(query, 'code:asc'),
    populate: [common.populateUser('custodian'), common.populateAccount('account')],
  });
  result.results = await toView(result.results);
  return result;
};

const findFund = async (fundId, site) => {
  const fund = await populateFundRefs(PettyCashFund.findOne({ _id: fundId, site }));
  if (!fund) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kas kecil tidak ditemukan');
  return fund;
};

const getFund = async (fundId, site) => toView(await findFund(fundId, site));

/**
 * Update settings, custodian and active status (not the pagu: see `adjustPagu`).
 */
const updateFund = async (fundId, body, ctx) => {
  const { site } = ctx;
  if (body.custodianId) await assertSiteUser(body.custodianId, site, 'Custodian');

  await common.runInTransaction(async (session) => {
    const fund = await common.lockFund(fundId, site, session);
    if (fund.status === FUND_STATUS.CLOSED) {
      throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Kas kecil sudah ditutup');
    }
    const before = {};
    const after = {};
    const set = {};
    FUND_SETTING_FIELDS.concat('status').forEach((field) => {
      const value = normalizeFundSetting(field, body[field]);
      if (body[field] !== undefined && value !== fund[field]) {
        before[field] = fund[field];
        after[field] = value;
        set[field] = value;
      }
    });
    const update = { $set: { ...set, updatedBy: ctx.actor.id } };
    if (body.custodianId && !common.sameId(body.custodianId, fund.custodian)) {
      before.custodian = fund.custodian;
      after.custodian = body.custodianId;
      update.$set.custodian = body.custodianId;
      update.$push = { custodianHistory: { custodian: body.custodianId, from: new Date(), changedBy: ctx.actor.id } };
    }
    if (Object.keys(after).length === 0) return;
    await PettyCashFund.updateOne({ _id: fund._id }, update, { session });
    await common.audit(
      { site, entityType: 'FUND', entityId: fund._id, action: 'UPDATE', before, after, reason: body.reason },
      { ...ctx, session }
    );
  });
  return getFund(fundId, site);
};

const assertNoActiveReimbursement = async (fund, session) => {
  const active = await PettyCashReimbursement.exists({
    fund: fund._id,
    deleted: false,
    status: { $in: [REIMBURSEMENT_STATUS.SUBMITTED, REIMBURSEMENT_STATUS.APPROVED] },
  }).session(session);
  if (active) {
    throw fail(
      httpStatus.CONFLICT,
      ERROR_CODE.PENDING_REIMBURSEMENT,
      'Masih ada reimbursement yang berjalan. Selesaikan atau batalkan dulu.'
    );
  }
};

/**
 * Raise or lower the pagu with a bank transfer (K8/K9).
 * @param {Object} body - { newPagu, bankAccountId, date, reason }
 */
const adjustPagu = async (fundId, body, ctx) => {
  const { site } = ctx;
  const date = body.date || common.today();
  await common.assertDateAllowed(date, site);
  await common.assertBankAccount(body.bankAccountId, site);

  await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(fundId, site, session);
    if (fund.status === FUND_STATUS.CLOSED) {
      throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Kas kecil sudah ditutup');
    }
    await assertNoActiveReimbursement(fund, session);

    const newPagu = calc.round2(body.newPagu);
    const diff = calc.round2(newPagu - fund.pagu);
    if (diff === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Pagu baru sama dengan pagu sekarang');
    const increase = diff > 0;
    const amount = Math.abs(diff);
    if (!increase) await common.assertAvailable(fund, amount, session);
    const pocket = common.findPocket(fund, body.pocket, { requireActive: increase });

    const description = `${increase ? 'Kenaikan' : 'Penurunan'} pagu kas kecil ${fund.code}`;
    const journal = await common.postJournal(
      {
        site,
        date,
        notes: `${description}. ${body.reason}`,
        sourceType: JOURNAL_SOURCE.PAGU_ADJUSTMENT,
        sourceId: fund._id,
        lines: increase
          ? [
              { account: fund.account, description, debit: amount },
              { account: body.bankAccountId, description, credit: amount },
            ]
          : [
              { account: body.bankAccountId, description, debit: amount },
              { account: fund.account, description, credit: amount },
            ],
      },
      txCtx
    );
    await common.appendCashBook(
      fund,
      [
        {
          type: increase ? CASH_BOOK_TYPE.PAGU_INCREASE : CASH_BOOK_TYPE.PAGU_DECREASE,
          direction: increase ? DIRECTION.IN : DIRECTION.OUT,
          amount,
          pocket: pocket.code,
          txnDate: common.toDate(date),
          refType: 'FUND',
          refId: fund._id,
          journal: journal._id,
          memo: body.reason,
        },
      ],
      txCtx
    );
    await PettyCashFund.updateOne({ _id: fund._id }, { $set: { pagu: newPagu, updatedBy: ctx.actor.id } }, { session });
    await common.audit(
      {
        site,
        entityType: 'FUND',
        entityId: fund._id,
        action: 'PAGU_ADJUSTMENT',
        before: { pagu: fund.pagu },
        after: { pagu: newPagu },
        reason: body.reason,
      },
      txCtx
    );
  });
  logger.info(`Petty cash pagu adjusted`, { fundId: String(fundId), newPagu: body.newPagu });
  return getFund(fundId, site);
};

/**
 * Open items that block closing a fund.
 */
const openItems = async (fund, session) => {
  const [vouchers, advances, reimbursements, counts, balances] = await Promise.all([
    PettyCashVoucher.countDocuments({
      fund: fund._id,
      deleted: false,
      status: {
        $in: [
          VOUCHER_STATUS.PENDING_APPROVAL,
          VOUCHER_STATUS.PENDING_FINANCE_VERIFICATION,
          VOUCHER_STATUS.FINANCE_RETURNED,
          VOUCHER_STATUS.PENDING_REIMBURSE,
          VOUCHER_STATUS.IN_REIMBURSEMENT,
        ],
      },
    }).session(session),
    PettyCashAdvance.countDocuments({
      fund: fund._id,
      deleted: false,
      status: {
        $nin: [
          ADVANCE_STATUS.SETTLED,
          ADVANCE_STATUS.REJECTED,
          ADVANCE_STATUS.CANCELLED,
          ADVANCE_STATUS.CONVERTED_TO_RECEIVABLE,
        ],
      },
    }).session(session),
    PettyCashReimbursement.countDocuments({
      fund: fund._id,
      deleted: false,
      status: { $in: [REIMBURSEMENT_STATUS.SUBMITTED, REIMBURSEMENT_STATUS.APPROVED] },
    }).session(session),
    PettyCashCount.countDocuments({
      fund: fund._id,
      deleted: false,
      status: { $in: [COUNT_STATUS.SUBMITTED, COUNT_STATUS.APPROVED] },
    }).session(session),
    common.fundBalances(fund, session),
  ]);
  return {
    vouchers,
    advances,
    reimbursements,
    counts,
    unsettledVariance: balances.unsettledVariance,
    pendingPocketAdjustment: balances.pendingPocketAdjustment,
  };
};

/**
 * Close a fund (K10): the pagu goes back to the bank. Draft vouchers are voided.
 * @param {Object} body - { bankAccountId, date, reason }
 */
const closeFund = async (fundId, body, ctx) => {
  const { site } = ctx;
  const date = body.date || common.today();
  await common.assertDateAllowed(date, site);
  await common.assertBankAccount(body.bankAccountId, site);

  await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(fundId, site, session);
    if (fund.status === FUND_STATUS.CLOSED) {
      throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Kas kecil sudah ditutup');
    }
    const items = await openItems(fund, session);
    if (
      items.vouchers + items.advances + items.reimbursements + items.counts > 0 ||
      items.unsettledVariance !== 0 ||
      items.pendingPocketAdjustment !== 0
    ) {
      throw fail(
        httpStatus.CONFLICT,
        ERROR_CODE.FUND_HAS_OPEN_ITEMS,
        'Kas kecil masih punya voucher, kasbon, reimbursement, opname, atau selisih yang belum selesai',
        items
      );
    }
    if (calc.round2(fund.cashBalance) !== calc.round2(fund.pagu)) {
      throw fail(
        httpStatus.CONFLICT,
        ERROR_CODE.FUND_HAS_OPEN_ITEMS,
        'Kas fisik menurut buku kas tidak sama dengan pagu. Periksa buku kas kecil.'
      );
    }

    await PettyCashVoucher.updateMany(
      { fund: fund._id, deleted: false, status: VOUCHER_STATUS.DRAFT },
      {
        $set: { status: VOUCHER_STATUS.VOID, voidReason: 'Kas kecil ditutup', voidedBy: ctx.actor.id, voidedAt: new Date() },
      },
      { session }
    );

    const description = `Penutupan kas kecil ${fund.code}`;
    const journal = await common.postJournal(
      {
        site,
        date,
        notes: `${description}. ${body.reason}`,
        sourceType: JOURNAL_SOURCE.CLOSE,
        sourceId: fund._id,
        lines: [
          { account: body.bankAccountId, description, debit: fund.pagu },
          { account: fund.account, description, credit: fund.pagu },
        ],
      },
      txCtx
    );
    // every pocket is emptied back to the bank
    await common.appendCashBook(
      fund,
      common.pocketsOf(fund).map((p) => ({
        type: CASH_BOOK_TYPE.CLOSE,
        direction: DIRECTION.OUT,
        amount: p.balance,
        pocket: p.code,
        txnDate: common.toDate(date),
        refType: 'FUND',
        refId: fund._id,
        journal: journal._id,
        memo: body.reason,
      })),
      txCtx
    );
    await PettyCashFund.updateOne(
      { _id: fund._id },
      { $set: { status: FUND_STATUS.CLOSED, closedAt: new Date(), accountLockKey: null, updatedBy: ctx.actor.id } },
      { session }
    );
    await common.audit(
      {
        site,
        entityType: 'FUND',
        entityId: fund._id,
        action: 'CLOSE',
        before: { status: fund.status },
        reason: body.reason,
      },
      txCtx
    );
  });
  logger.info(`Petty cash fund closed`, { fundId: String(fundId) });
  return getFund(fundId, site);
};

/**
 * Cash book of a fund (or of one pocket) for a date range.
 * @param {Object} query - { pocket, from, to, page, limit }
 */
const getCashBook = async (fundId, site, query) => {
  const fund = await findFund(fundId, site);
  const pocket = query.pocket ? common.findPocket(fund, query.pocket, { requireActive: false }) : null;
  const filter = { fund: fund._id, ...(pocket && common.pocketFilter(pocket.code)) };
  const txnDate = common.dateRange(query.from, query.to);
  if (txnDate) filter.txnDate = txnDate;

  // balances by accounting date (entries may be back-dated, so the running balance of the last
  // sequence is not the balance at a date)
  const signedSum = async (txnDateFilter) => {
    const [row] = await PettyCashCashBook.aggregate([
      { $match: { ...filter, txnDate: txnDateFilter || { $exists: true } } },
      {
        $group: {
          _id: null,
          total: { $sum: { $cond: [{ $eq: ['$direction', DIRECTION.IN] }, '$amount', { $multiply: ['$amount', -1] }] } },
        },
      },
    ]);
    return row ? calc.round2(row.total) : 0;
  };

  const [openingBalance, closingBalance, result] = await Promise.all([
    query.from ? signedSum({ $lt: common.toDate(query.from) }) : 0,
    signedSum(query.to ? { $lte: common.toDate(query.to) } : undefined),
    PettyCashCashBook.paginate(filter, { ...common.pageOptions(query, 'txnDate:asc,seq:asc') }),
  ]);
  return {
    fund: { id: fund.id, code: fund.code, name: fund.name },
    pocket: pocket ? { code: pocket.code, name: pocket.name, type: pocket.type } : null,
    openingBalance,
    closingBalance,
    ...result,
  };
};

const assertOpen = (fund) => {
  if (fund.status === FUND_STATUS.CLOSED) {
    throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Kas kecil sudah ditutup');
  }
};

/**
 * Add a non-cash pocket (petty cash bank account, e-wallet or prepaid card). It starts empty:
 * money comes in through a pocket transfer, a pagu increase or a reimbursement.
 * @param {Object} body - { code, name, type, provider, accountNumber, accountHolder }
 */
const addPocket = async (fundId, body, ctx) => {
  await common.runInTransaction(async (session) => {
    const fund = await common.lockFund(fundId, ctx.site, session);
    assertOpen(fund);
    const pockets = common.pocketsOf(fund);
    const code = body.code.toUpperCase();
    if (pockets.some((p) => p.code === code)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Kode kantong ${code} sudah ada di ${fund.code}`);
    }
    const pocket = {
      code,
      type: body.type,
      ...Object.fromEntries(POCKET_DETAIL_FIELDS.map((f) => [f, body[f] === undefined ? null : body[f]])),
      isActive: true,
      balance: 0,
    };
    await PettyCashFund.updateOne(
      { _id: fund._id },
      { $set: { pockets: [...pockets, pocket], updatedBy: ctx.actor.id } },
      { session }
    );
    await common.audit(
      { site: ctx.site, entityType: 'FUND', entityId: fund._id, action: 'ADD_POCKET', after: pocket },
      { ...ctx, session }
    );
  });
  return getFund(fundId, ctx.site);
};

/**
 * Change the details of a pocket, or (de)activate it. A pocket can only be deactivated when empty,
 * and the cash pocket always stays active.
 * @param {Object} body - { name, provider, accountNumber, accountHolder, isActive, reason }
 */
const updatePocket = async (fundId, code, body, ctx) => {
  await common.runInTransaction(async (session) => {
    const fund = await common.lockFund(fundId, ctx.site, session);
    assertOpen(fund);
    const pockets = common.pocketsOf(fund);
    const pocket = common.findPocket(fund, code, { requireActive: false });
    const target = pockets.find((p) => p.code === pocket.code);
    if (body.isActive === false) {
      if (target.code === CASH_POCKET) throw new ApiError(httpStatus.BAD_REQUEST, 'Kantong tunai tidak bisa dinonaktifkan');
      if (calc.round2(target.balance) !== 0) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Kosongkan saldo kantong ${target.name} dulu (pindahkan ke kantong lain)`
        );
      }
    }
    const before = { ...target };
    [...POCKET_DETAIL_FIELDS, 'isActive'].forEach((f) => {
      if (body[f] !== undefined) target[f] = body[f];
    });
    await PettyCashFund.updateOne({ _id: fund._id }, { $set: { pockets, updatedBy: ctx.actor.id } }, { session });
    await common.audit(
      {
        site: ctx.site,
        entityType: 'FUND',
        entityId: fund._id,
        action: 'UPDATE_POCKET',
        before,
        after: target,
        reason: body.reason,
      },
      { ...ctx, session }
    );
  });
  return getFund(fundId, ctx.site);
};

/**
 * Move money between two pockets of the same fund, e.g. a cash withdrawal from the petty cash bank
 * account. No journal: all pockets are in the fund's one COA account.
 * @param {Object} body - { fromPocket, toPocket, amount, date, memo }
 */
const transferPocket = async (fundId, body, ctx) => {
  const date = body.date || common.today();
  await common.assertDateAllowed(date, ctx.site);
  await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(fundId, ctx.site, session);
    common.assertFundActive(fund);
    common.assertCustodian(fund, ctx.actor);
    const from = common.findPocket(fund, body.fromPocket);
    const to = common.findPocket(fund, body.toPocket);
    if (from.code === to.code) throw new ApiError(httpStatus.BAD_REQUEST, 'Kantong asal dan tujuan harus berbeda');
    const amount = calc.round2(body.amount);
    const memo = body.memo || `Pindah dana ${from.name} ke ${to.name}`;
    await common.appendCashBook(
      fund,
      [
        { type: CASH_BOOK_TYPE.POCKET_TRANSFER, direction: DIRECTION.OUT, amount, pocket: from.code, memo },
        { type: CASH_BOOK_TYPE.POCKET_TRANSFER, direction: DIRECTION.IN, amount, pocket: to.code, memo },
      ].map((e) => ({ ...e, txnDate: common.toDate(date), refType: 'FUND', refId: fund._id })),
      txCtx
    );
    await common.audit(
      {
        site: ctx.site,
        entityType: 'FUND',
        entityId: fund._id,
        action: 'POCKET_TRANSFER',
        after: { from: from.code, to: to.code, amount },
        reason: body.memo,
      },
      txCtx
    );
  });
  logger.info('Petty cash pocket transfer', { fundId: String(fundId), from: body.fromPocket, to: body.toPocket });
  return getFund(fundId, ctx.site);
};

/** Book an actual fee or interest seen on a bank/e-wallet statement. The pocket stays under the fund's single COA. */
const recordPocketEvent = async (fundId, body, ctx) => {
  await common.assertDateAllowed(body.date, ctx.site);
  await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(fundId, ctx.site, session);
    common.assertFundActive(fund);
    common.assertCustodian(fund, ctx.actor);
    const pocket = common.findPocket(fund, body.pocket);
    if (pocket.type === POCKET_TYPE.CASH)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya admin dan bunga hanya untuk kantong rekening atau e-wallet');
    const fee = body.type === 'ADMIN_FEE';
    const sweep = body.type === 'INTEREST_SWEEP';
    const outflow = fee || sweep;
    const eventCashBookType = {
      ADMIN_FEE: CASH_BOOK_TYPE.POCKET_ADMIN_FEE,
      INTEREST: CASH_BOOK_TYPE.POCKET_INTEREST,
      INTEREST_SWEEP: CASH_BOOK_TYPE.POCKET_INTEREST_SWEEP,
    }[body.type];
    const reference = body.reference.trim().toUpperCase();
    const duplicate = await PettyCashCashBook.exists({
      fund: fund._id,
      pocket: pocket.code,
      type: { $in: [CASH_BOOK_TYPE.POCKET_ADMIN_FEE, CASH_BOOK_TYPE.POCKET_INTEREST, CASH_BOOK_TYPE.POCKET_INTEREST_SWEEP] },
      txnDate: common.toDate(body.date),
      externalReference: reference,
    }).session(session);
    if (duplicate)
      throw new ApiError(httpStatus.CONFLICT, 'Referensi mutasi ini sudah dicatat pada kantong dan tanggal yang sama');
    if (fee) await common.assertExpenseAccounts([body.accountId], ctx.site, session);
    else if (sweep) {
      await common.assertBankAccount(body.accountId, ctx.site, session);
      if (String(body.accountId) === String(fund.account))
        throw new ApiError(httpStatus.BAD_REQUEST, 'Bank tujuan pemindahan bunga harus berbeda dari akun dana kas kecil');
    } else await common.assertIncomeAccount(body.accountId, ctx.site, session);
    const amount = calc.round2(body.amount);
    if (sweep) {
      const [pending] = await PettyCashCashBook.aggregate([
        {
          $match: {
            fund: fund._id,
            pocket: pocket.code,
            settledByReimbursement: null,
            type: {
              $in: [CASH_BOOK_TYPE.POCKET_ADMIN_FEE, CASH_BOOK_TYPE.POCKET_INTEREST, CASH_BOOK_TYPE.POCKET_INTEREST_SWEEP],
            },
          },
        },
        {
          $group: {
            _id: null,
            net: { $sum: { $cond: [{ $eq: ['$direction', DIRECTION.OUT] }, '$amount', { $multiply: ['$amount', -1] }] } },
          },
        },
      ]).session(session);
      if (amount > -(pending?.net || 0)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Nominal pemindahan bunga melebihi bunga bersih yang belum diselesaikan');
      }
    }
    const label = { ADMIN_FEE: 'Biaya admin', INTEREST: 'Bunga', INTEREST_SWEEP: 'Pemindahan bunga ke bank' }[body.type];
    const description = `${label} ${pocket.name} (${reference})`;
    const journal = await common.postJournal(
      {
        site: fund.site,
        date: body.date,
        notes: body.memo ? `${description}: ${body.memo}` : description,
        sourceType: JOURNAL_SOURCE.POCKET_EVENT,
        sourceId: fund._id,
        lines: outflow
          ? [
              { account: body.accountId, description, debit: amount },
              { account: fund.account, description, credit: amount },
            ]
          : [
              { account: fund.account, description, debit: amount },
              { account: body.accountId, description, credit: amount },
            ],
      },
      txCtx
    );
    await common.appendCashBook(
      fund,
      [
        {
          type: eventCashBookType,
          direction: outflow ? DIRECTION.OUT : DIRECTION.IN,
          amount,
          pocket: pocket.code,
          txnDate: common.toDate(body.date),
          refType: 'FUND',
          refId: fund._id,
          journal: journal._id,
          externalReference: reference,
          memo: body.memo || description,
        },
      ],
      txCtx
    );
    await common.audit(
      {
        site: fund.site,
        entityType: 'FUND',
        entityId: fund._id,
        action: eventCashBookType,
        after: { pocket: pocket.code, amount, account: body.accountId, journal: journal._id, reference },
      },
      txCtx
    );
  });
  return getFund(fundId, ctx.site);
};

module.exports = {
  addPocket,
  updatePocket,
  transferPocket,
  recordPocketEvent,
  createFund,
  getFunds,
  getFund,
  findFund,
  updateFund,
  adjustPagu,
  closeFund,
  getCashBook,
  toView,
};
