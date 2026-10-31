/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PettyCashCount } = require('./pettyCashCount.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const { CASH_BOOK_TYPE, COUNT_STATUS, DIRECTION, DOC_TYPE, ERROR_CODE } = require('./pettyCash.constant');

const { fail } = common;

const COUNT_POPULATE = [
  common.populateFund,
  common.populateUser('countedBy'),
  common.populateUser('witnessedBy'),
  common.populateUser('custodian'),
  common.populateUser('approvedBy'),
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

const getCount = async (countId, site) => {
  const count = await PettyCashCount.findOne({ _id: countId, site }).populate(COUNT_POPULATE);
  if (!count) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Opname tidak ditemukan');
  return { ...count.toJSON(), isStale: await isStale(count) };
};

/**
 * @param {Object} query - { fundId, status, from, to, page, limit, sortBy }
 */
const getCounts = async (site, query) => {
  const filter = { site, deleted: false };
  if (query.fundId) filter.fund = query.fundId;
  if (query.status) filter.status = { $in: query.status.split(',') };
  const range = common.dateRange(query.from, query.to);
  if (range) filter.countedAt = range;
  return PettyCashCount.paginate(filter, {
    ...common.pageOptions(query, 'countedAt:desc'),
    populate: [common.populateFund, common.populateUser('countedBy'), common.populateUser('witnessedBy')],
  });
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
 * Record a cash count. The expected cash and the variance are computed by the server.
 * @param {Object} body - { fundId, countedAt, witnessedBy, denominations, reason, submit }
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
    const result = calc.countResult({
      pagu: fund.pagu,
      pendingVoucherTotal: balances.pendingVoucherAmount,
      outstandingAdvanceTotal: balances.outstandingAdvanceAmount,
      physicalCash: totalPhysicalCash,
    });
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
          pendingVoucherTotal: balances.pendingVoucherAmount,
          outstandingAdvanceTotal: balances.outstandingAdvanceAmount,
          ...result,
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
      count.status = COUNT_STATUS.SUBMITTED;
      count.submittedAt = new Date();
      await count.save({ session });
    }
    return count._id;
  });
  return getCount(countId, site);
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
    count.status = COUNT_STATUS.SUBMITTED;
    count.submittedAt = new Date();
    await count.save({ session: txCtx.session });
    await common.audit(
      { site: fund.site, entityType: 'COUNT', entityId: count._id, action: 'SUBMIT', after: { status: count.status } },
      txCtx
    );
  });
  return getCount(countId, ctx.site);
};

/**
 * Approve a count. Earlier approved counts of the fund that are not settled yet are superseded, and the
 * cash book is adjusted so its balance equals the physical cash. No journal: the variance goes to the
 * general ledger with the next reimbursement.
 */
const approveCount = async (countId, ctx) => {
  await withLockedCount(countId, ctx, async (count, fund, txCtx) => {
    common.assertStatus(count, [COUNT_STATUS.SUBMITTED], 'Opname');
    await common.assertDifferentUsers(
      fund,
      count.custodian,
      ctx.actor.id,
      'Custodian tidak boleh menyetujui opname kas sendiri',
      txCtx
    );
    await common.assertDifferentUsers(
      fund,
      count.countedBy,
      ctx.actor.id,
      'Penghitung opname tidak boleh menyetujui opnamenya',
      txCtx
    );
    if (await isStale(count, txCtx.session)) {
      throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.COUNT_STALE, 'Ada transaksi kas setelah opname. Lakukan opname ulang.');
    }

    await PettyCashCount.updateMany(
      { fund: fund._id, _id: { $ne: count._id }, status: COUNT_STATUS.APPROVED },
      { $set: { status: COUNT_STATUS.SUPERSEDED } },
      { session: txCtx.session }
    );
    const balances = await common.fundBalances(fund, txCtx.session);
    const delta = calc.round2(count.varianceAmount - balances.unsettledVariance);
    await common.appendCashBook(
      fund,
      [
        {
          type: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT,
          direction: delta > 0 ? DIRECTION.IN : DIRECTION.OUT,
          amount: Math.abs(delta),
          txnDate: common.toDate(common.dateStr(count.countedAt)),
          refType: 'COUNT',
          refId: count._id,
          memo: `Selisih opname ${count.countNumber}`,
        },
      ],
      txCtx
    );
    Object.assign(count, { status: COUNT_STATUS.APPROVED, approvedBy: ctx.actor.id, approvedAt: new Date() });
    await count.save({ session: txCtx.session });
    await common.audit(
      {
        site: fund.site,
        entityType: 'COUNT',
        entityId: count._id,
        action: 'APPROVE',
        after: { status: count.status, variance: count.varianceAmount },
      },
      txCtx
    );
  });
  logger.info('Petty cash count approved', { countId: String(countId) });
  return getCount(countId, ctx.site);
};

const rejectCount = async (countId, reason, ctx) => {
  await withLockedCount(countId, ctx, async (count, fund, txCtx) => {
    common.assertStatus(count, [COUNT_STATUS.SUBMITTED], 'Opname');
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
  return getCount(countId, ctx.site);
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
