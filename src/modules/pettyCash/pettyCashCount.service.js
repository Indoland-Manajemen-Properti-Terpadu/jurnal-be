/* eslint-disable no-param-reassign */
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PettyCashCount } = require('./pettyCashCount.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const {
  CASH_BOOK_TYPE,
  CASH_POCKET,
  COUNT_STATUS,
  DIRECTION,
  DOC_TYPE,
  ERROR_CODE,
  POCKET_TYPE,
} = require('./pettyCash.constant');

const { fail } = common;

const COUNT_POPULATE = [
  common.populateFund,
  common.populateUser('countedBy'),
  common.populateUser('witnessedBy'),
  common.populateUser('custodian'),
  common.populateUser('approvedBy'),
  common.populateUser('approvals.by'),
];

/**
 * A count is stale when cash moved (anything but a variance adjustment) after it was counted.
 */
const isStale = async (count, session) =>
  !!(await PettyCashCashBook.exists({
    fund: count.fund,
    type: { $ne: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT },
    createdAt: { $gt: count.countedAt },
  }).session(session || null));

const getCount = async (countId, site, actor) => {
  const count = await PettyCashCount.findOne({ _id: countId, site }).populate(COUNT_POPULATE);
  if (!count) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Opname tidak ditemukan');
  const stale = await isStale(count);
  return common.withApprovalView(count, actor, { isStale: stale, ...(stale && { canDecide: false }) });
};

/**
 * @param {Object} query - { fundId, status, from, to, page, limit, sortBy }
 */
const staleIdsOf = async (site, counts) => {
  const pending = counts.filter((count) => count.approvalStage !== null && count.approvalStage !== undefined);
  if (pending.length === 0) return new Set();
  const stale = await PettyCashCount.aggregate([
    { $match: { _id: { $in: pending.map((count) => count._id) }, site: new mongoose.Types.ObjectId(site) } },
    {
      $lookup: {
        from: PettyCashCashBook.collection.name,
        let: { fund: '$fund', countedAt: '$countedAt' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$fund', '$$fund'] },
                  { $ne: ['$type', CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT] },
                  { $gt: ['$createdAt', '$$countedAt'] },
                ],
              },
            },
          },
          { $limit: 1 },
        ],
        as: 'cashAfterCount',
      },
    },
    { $match: { 'cashAfterCount.0': { $exists: true } } },
    { $project: { _id: 1 } },
  ]);
  return new Set(stale.map((count) => String(count._id)));
};

const getCounts = async (site, query, actor) => {
  const filter = { site, deleted: false };
  if (query.fundId) filter.fund = query.fundId;
  if (query.status) filter.status = { $in: query.status.split(',') };
  const range = common.dateRange(query.from, query.to);
  if (range) filter.countedAt = range;
  const result = await PettyCashCount.paginate(filter, {
    ...common.pageOptions(query, 'countedAt:desc'),
    populate: [common.populateFund, common.populateUser('countedBy'), common.populateUser('witnessedBy')],
  });
  const staleIds = await staleIdsOf(site, result.results);
  result.results = result.results.map((count) => {
    const isStaleCount = staleIds.has(String(count._id));
    return common.withApprovalView(count, actor, {
      isStale: isStaleCount,
      ...(isStaleCount && { canDecide: false }),
    });
  });
  return result;
};

/**
 * Segregation of duties of a count: with `requireWitness` the counter and the witness are two people
 * other than the custodian.
 */
const assertCountPeople = async (fund, countedBy, witnessedBy, ctx) => {
  if (!fund.requireWitness) return;
  if (!witnessedBy) throw new ApiError(httpStatus.BAD_REQUEST, 'Saksi opname (witnessedBy) wajib diisi');
  await common.assertDifferentUsers(
    fund,
    countedBy,
    fund.custodian,
    'Penghitung opname harus orang lain selain custodian',
    ctx
  );
  await common.assertDifferentUsers(
    fund,
    witnessedBy,
    fund.custodian,
    'Saksi opname harus orang lain selain custodian',
    ctx
  );
  await common.assertDifferentUsers(fund, countedBy, witnessedBy, 'Penghitung dan saksi opname harus orang berbeda', ctx);
};

const assertReason = (count) => {
  if (count.varianceAmount !== 0 && !count.reason) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan wajib diisi karena ada selisih kas');
  }
};

/**
 * What is counted in each pocket: cash by denomination, every active non-cash pocket by the balance
 * the custodian reads from the bank, e-wallet or card (all of them are required).
 * @param {PettyCashFund} fund
 * @param {number} physicalCash
 * @param {Array<{ pocket: string, balance: number }>} nonCashBalances
 */
const pocketCounts = async (fund, physicalCash, nonCashBalances, session) => {
  const pockets = common.pocketsOf(fund);
  const reported = new Map(nonCashBalances.map((b) => [String(b.pocket).toUpperCase(), b.balance]));
  const unknown = [...reported.keys()].filter(
    (code) => !pockets.some((p) => p.code === code && p.type !== POCKET_TYPE.CASH)
  );
  if (unknown.length > 0) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.POCKET_NOT_FOUND, `Kantong non-tunai ${unknown.join(', ')} tidak ada`);
  }
  const missing = pockets.filter((p) => p.type !== POCKET_TYPE.CASH && p.isActive && !reported.has(p.code));
  if (missing.length > 0) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.POCKET_BALANCES_REQUIRED,
      `Isi saldo kantong ${missing.map((p) => p.name).join(', ')} sesuai rekening/aplikasi`,
      missing.map((p) => p.code)
    );
  }
  const unsettled = await common.unsettledVarianceByPocket(fund._id, session);
  return pockets
    .filter((p) => p.code === CASH_POCKET || p.isActive || reported.has(p.code))
    .map((p) => ({
      pocket: p.code,
      name: p.name,
      type: p.type,
      bookBalance: p.balance,
      unsettledVariance: unsettled.get(p.code) || 0,
      counted: p.code === CASH_POCKET ? physicalCash : Number(reported.get(p.code)) || 0,
    }));
};

/** Send a count for approval: it keeps the levels of the rule PETTY_CASH_COUNT (Settings > Alur Persetujuan). */
const submit = async (count) => {
  await common.submitForApproval(count, 'PETTY_CASH_COUNT');
  count.status = COUNT_STATUS.SUBMITTED;
};

/**
 * Record a cash count. The expected cash and the variance are computed by the server.
 * @param {Object} body - { fundId, countedAt, witnessedBy, denominations, nonCashBalances, reason, submit }
 */
const createCount = async (body, ctx) => {
  const { site } = ctx;
  const countedAt = body.countedAt ? new Date(body.countedAt) : new Date();
  if (countedAt > new Date()) throw new ApiError(httpStatus.BAD_REQUEST, 'Waktu opname tidak boleh di masa depan');

  const countId = await common.runInTransaction(async (session) => {
    const txCtx = { ...ctx, session };
    const fund = await common.lockFund(body.fundId, site, session);
    common.assertFundActive(fund);
    await assertCountPeople(fund, ctx.actor.id, body.witnessedBy, txCtx);

    const balances = await common.fundBalances(fund, session);
    const totalPhysicalCash = calc.totalDenominations(body.denominations);
    const result = calc.pocketCountResult(await pocketCounts(fund, totalPhysicalCash, body.nonCashBalances || [], session));
    const [count] = await PettyCashCount.create(
      [
        {
          site,
          fund: fund._id,
          countNumber: await common.nextNumber(site, DOC_TYPE.COUNT, countedAt, session),
          countedAt,
          countedBy: ctx.actor.id,
          witnessedBy: body.witnessedBy || null,
          custodian: fund.custodian,
          custodianName: await common.userName(fund.custodian, session),
          denominations: body.denominations,
          totalPhysicalCash,
          totalCounted: result.totalCounted,
          pocketResults: result.pockets,
          pendingVoucherTotal: balances.pendingVoucherAmount,
          outstandingAdvanceTotal: balances.outstandingAdvanceAmount,
          expectedCash: result.expectedCash,
          varianceAmount: result.varianceAmount,
          varianceType: result.varianceType,
          reason: body.reason || null,
          status: COUNT_STATUS.DRAFT,
        },
      ],
      { session }
    );
    await common.audit(
      { site, entityType: 'COUNT', entityId: count._id, action: 'CREATE', after: { variance: result.varianceAmount } },
      txCtx
    );
    if (body.submit) {
      assertReason(count);
      await submit(count);
      await count.save({ session });
    }
    return count._id;
  });
  return getCount(countId, site, ctx.actor);
};

const withLockedCount = (countId, ctx, fn) =>
  common.runInTransaction(async (session) => {
    const find = async () => {
      const count = await PettyCashCount.findOne({ _id: countId, site: ctx.site }).session(session);
      if (!count) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Opname tidak ditemukan');
      return count;
    };
    const fund = await common.lockFund((await find()).fund, ctx.site, session);
    return fn(await find(), fund, { ...ctx, session });
  });

const submitCount = async (countId, body, ctx) => {
  await withLockedCount(countId, ctx, async (count, fund, txCtx) => {
    common.assertStatus(count, [COUNT_STATUS.DRAFT], 'Opname');
    if (body.reason) count.reason = body.reason;
    assertReason(count);
    if (await isStale(count, txCtx.session)) {
      throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.COUNT_STALE, 'Ada transaksi kas setelah opname. Lakukan opname ulang.');
    }
    await submit(count);
    await count.save({ session: txCtx.session });
    await common.audit(
      { site: fund.site, entityType: 'COUNT', entityId: count._id, action: 'SUBMIT', after: { status: count.status } },
      txCtx
    );
  });
  return getCount(countId, ctx.site, ctx.actor);
};

/**
 * Approve a count, one level at a time (the levels of the rule PETTY_CASH_COUNT). At the last level earlier
 * approved counts of the fund that are not settled yet are superseded, and the cash book of each pocket is
 * adjusted to what was counted. No journal: the variance goes to the general ledger with the next reimbursement.
 */
const approveCount = async (countId, ctx) => {
  await withLockedCount(countId, ctx, async (count, fund, txCtx) => {
    common.assertStatus(count, [COUNT_STATUS.SUBMITTED], 'Opname');
    if (await isStale(count, txCtx.session)) {
      throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.COUNT_STALE, 'Ada transaksi kas setelah opname. Lakukan opname ulang.');
    }
    const level = count.approvalStage + 1;
    const isLast = await common.recordApproval(
      count,
      fund,
      [
        [count.custodian, 'Custodian tidak boleh menyetujui opname kas sendiri'],
        [count.countedBy, 'Penghitung opname tidak boleh menyetujui opnamenya'],
      ],
      txCtx
    );

    if (isLast) {
      await PettyCashCount.updateMany(
        { fund: fund._id, _id: { $ne: count._id }, status: COUNT_STATUS.APPROVED },
        { $set: { status: COUNT_STATUS.SUPERSEDED } },
        { session: txCtx.session }
      );
      const unsettled = await common.unsettledVarianceByPocket(fund._id, txCtx.session);
      // counts made before pockets existed only have the cash total
      const results =
        count.pocketResults && count.pocketResults.length > 0
          ? count.pocketResults
          : [{ pocket: CASH_POCKET, variance: count.varianceAmount }];
      await common.appendCashBook(
        fund,
        results.map((r) => {
          const delta = calc.round2(r.variance - (unsettled.get(r.pocket) || 0));
          return {
            type: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT,
            direction: delta > 0 ? DIRECTION.IN : DIRECTION.OUT,
            amount: Math.abs(delta),
            pocket: r.pocket,
            txnDate: common.toDate(common.dateStr(count.countedAt)),
            refType: 'COUNT',
            refId: count._id,
            memo: `Selisih opname ${count.countNumber}`,
          };
        }),
        txCtx
      );
      Object.assign(count, { status: COUNT_STATUS.APPROVED, approvedBy: ctx.actor.id, approvedAt: new Date() });
    }
    await count.save({ session: txCtx.session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'COUNT',
        entityId: count._id,
        action: `APPROVE_L${level}`,
        after: { status: count.status, approvalStage: count.approvalStage, variance: count.varianceAmount },
      },
      txCtx
    );
  });
  logger.info('Petty cash count approval', { countId: String(countId) });
  return getCount(countId, ctx.site, ctx.actor);
};

const rejectCount = async (countId, reason, ctx) => {
  await withLockedCount(countId, ctx, async (count, fund, txCtx) => {
    common.assertStatus(count, [COUNT_STATUS.SUBMITTED], 'Opname');
    common.assertApprovalLevel(count, ctx.actor);
    await common.assertDifferentUsers(
      fund,
      count.custodian,
      ctx.actor.id,
      'Custodian tidak boleh menolak opname kas sendiri',
      txCtx
    );
    await common.assertDifferentUsers(
      fund,
      count.countedBy,
      ctx.actor.id,
      'Penghitung opname tidak boleh menolak opnamenya',
      txCtx
    );
    common.recordRejection(count, reason, ctx);
    Object.assign(count, {
      status: COUNT_STATUS.REJECTED,
      rejectedBy: ctx.actor.id,
      rejectedAt: new Date(),
      rejectedReason: reason,
    });
    await count.save({ session: txCtx.session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'COUNT',
        entityId: count._id,
        action: 'REJECT',
        after: { status: count.status },
        reason,
      },
      txCtx
    );
  });
  return getCount(countId, ctx.site, ctx.actor);
};

module.exports = {
  isStale,
  getCount,
  getCounts,
  createCount,
  submitCount,
  approveCount,
  rejectCount,
};
