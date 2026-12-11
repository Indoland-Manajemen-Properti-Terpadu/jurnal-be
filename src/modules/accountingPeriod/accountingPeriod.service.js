/* eslint-disable prettier/prettier */
const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const { AccountingPeriod } = require('./accountingPeriod.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const settingService = require('../setting/setting.service');
const rules = require('./accountingPeriod.rules');

const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');

const USER_FIELDS = 'name email accessRole';
const PERIOD_POPULATE = [
  ...['createdBy', 'closedBy', 'reopenedBy', 'deactivatedBy', 'deletedBy'].map((path) => ({
    path,
    select: USER_FIELDS,
    options: { autopopulate: false },
  })),
  { path: 'activities.performedBy', select: USER_FIELDS, options: { autopopulate: false } },
];

const toApiError = (error) => (error instanceof rules.PeriodRuleError ? new ApiError(httpStatus.BAD_REQUEST, error.message) : error);

/**
 * Check if a date falls within any active locked/closed period for a given site
 * @param {Date|string} date
 * @param {string} site
 * @returns {Promise<AccountingPeriod|null>}
 */
module.exports.findActivePeriodForDate = async (date, site) => {
  const targetDate = moment(date).toDate();
  return AccountingPeriod.findOne({
    site,
    isActive: true,
    deleted: false,
    startDate: { $lte: targetDate },
    endDate: { $gte: targetDate },
  });
};

/**
 * Create a new accounting period (LOCK or CLOSE)
 * @param {Object} data
 * @param {string} data.name
 * @param {string} data.type - 'LOCK' | 'CLOSE'
 * @param {Date} data.startDate
 * @param {Date} data.endDate
 * @param {string} data.site
 * @param {string} data.createdBy
 * @param {string} [data.notes]
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.createPeriod = async (input) => {
  // whole days, so the last day is locked too (see normalizePeriodDates)
  const data = { ...input, ...rules.normalizePeriodDates(input) };
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { startDate, endDate, site } = data;

    // Validate date range
    if (moment(endDate).isBefore(moment(startDate))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'End date tidak boleh sebelum start date');
    }

    if (data.type === 'CLOSE') {
      rules.assertCloseDatesAllowed({ startDate, endDate });
    }

    // Check for overlap with existing active periods
    const overlapping = await AccountingPeriod.findOne({
      site,
      isActive: true,
      deleted: false,
      type: data.type,
      startDate: { $lte: moment(endDate).toDate() },
      endDate: { $gte: moment(startDate).toDate() },
    }).session(session);

    if (overlapping) {
      throw new ApiError(
        httpStatus.CONFLICT,
        `Rentang tanggal bertabrakan dengan ${data.type === 'LOCK' ? 'Lock Period' : 'Tutup Buku'} aktif "${overlapping.name}" (${moment(
          overlapping.startDate
        ).format('DD/MM/YYYY')} - ${moment(overlapping.endDate).format('DD/MM/YYYY')}).${
          data.type === 'CLOSE' ? ' Buka kembali periode tersebut terlebih dahulu.' : ''
        }`
      );
    }

    // Closing the books must not strand petty cash vouchers/advances that can no longer be finished inside the period
    if (data.type === 'CLOSE') {
      // lazy: the petty cash module depends on this service
      // eslint-disable-next-line global-require
      const pettyCashReportService = require('../pettyCash/pettyCashReport.service');
      const check = await pettyCashReportService.getPeriodEndCheck(site, moment(endDate).format('YYYY-MM-DD'));
      rules.assertNoOpenPettyCashItems(check);
    }

    const [period] = await AccountingPeriod.create(
      [
        {
          ...data,
          closedBy: data.type === 'CLOSE' ? data.createdBy : null,
          activities: [{ action: rules.PERIOD_ACTION.CREATE, performedBy: data.createdBy, performedAt: new Date() }],
        },
      ],
      { session }
    );

    logger.info('Accounting period created', {
      type: data.type,
      name: data.name,
      startDate,
      endDate,
      site,
      createdBy: data.createdBy,
    });

    // If type is CLOSE, set new opening balance based on closing balances
    if (data.type === 'CLOSE') {
      await module.exports.processCloseBook(period, data, session);
    }

    await session.commitTransaction();
    return period;
  } catch (error) {
    await session.abortTransaction();
    throw toApiError(error);
  } finally {
    session.endSession();
  }
};

/**
 * Process book closing: resync account balances and post the closing journal for revenue/expense accounts.
 *
 * - Each account's `amount` is recomputed from its journal details (contra-aware, negatives kept) so it
 *   matches what incremental posting would give; it is not cut off at the period end date.
 * - The closing journal is posted through the journal service, so it updates account amounts, carries the
 *   running `balance` snapshot on each detail, gets a transaction number and writes the audit log.
 * @param {AccountingPeriod} period
 * @param {Object} data
 * @param {Object} session - mongoose session
 */
module.exports.processCloseBook = async (period, data, session) => {
  // lazy: journal.service pulls in modules that depend on this one
  // eslint-disable-next-line global-require
  const journalService = require('../journal/journal.service');
  const endDate = moment(period.endDate).endOf('day').toDate();
  const { site } = period;
  const round2 = (value) => Math.round(value * 100) / 100;

  // Constants for nominal accounts
  const REVENUE_CATEGORY_IDS = ['PDP', 'PLN'];
  const EXPENSE_CATEGORY_IDS = ['HPP', 'BOP', 'BLN'];
  const normalizeCategoryId = (value) => (value ? `${value}`.trim().toUpperCase() : null);

  // Find Retained Earnings Account
  const retainedEarningsMapping = await settingService.getAccountMappingByKey(site, 'retained_earnings');
  if (!retainedEarningsMapping || !retainedEarningsMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun Laba Ditahan (Retained Earnings) belum diatur pada Mapping Akun. Silakan atur terlebih dahulu pada Pengaturan.');
  }
  const retainedEarningsAccountId = retainedEarningsMapping.account._id || retainedEarningsMapping.account;

  // Get all active accounts for the site
  const accounts = await Account.find({ site, deleted: false }).populate('category').session(session).lean();

  const closingDetailsPayload = [];
  let totalRetainedEarningsDebit = 0;
  let totalRetainedEarningsCredit = 0;

  await Promise.all(
    accounts.map(async (account) => {
      const details = await JournalTransactionDetail.find({
        account: account._id,
        site,
        deleted: false,
      })
        .session(session)
        .lean();

      const sumNet = (list, isDebitAccount) => {
        const debit = list.reduce((sum, d) => sum + (d.debit || 0), 0);
        const credit = list.reduce((sum, d) => sum + (d.credit || 0), 0);
        return round2(isDebitAccount ? debit - credit : credit - debit);
      };

      const isDebit = account.category ? account.category.isDebit : true;

      // Resync the running amount (same sign convention as journalUpdateAmountAccount: contra flips it; may be negative)
      const allTimeNet = sumNet(details, isDebit);
      await Account.findByIdAndUpdate(account._id, { amount: account.isContra ? -allTimeNet : allTimeNet }, { session });

      // Balance up to the period end date, in the account's normal direction
      const closingBalance = sumNet(
        details.filter((d) => !d.transactionDate || moment(d.transactionDate).isSameOrBefore(endDate)),
        isDebit
      );

      // Closing Journal logic for nominal accounts
      const normalizedCategoryId = normalizeCategoryId(account.category?.categoryID);
      const isRevenue = REVENUE_CATEGORY_IDS.includes(normalizedCategoryId);
      const isExpense = EXPENSE_CATEGORY_IDS.includes(normalizedCategoryId);

      if ((isRevenue || isExpense) && closingBalance !== 0) {
        let closingDebit = 0;
        let closingCredit = 0;

        // Revenue (normal credit) is closed with a debit; expense (normal debit) with a credit
        if (isDebit) {
          if (closingBalance > 0) {
            closingCredit = closingBalance;
            totalRetainedEarningsDebit += closingBalance;
          } else {
            closingDebit = Math.abs(closingBalance);
            totalRetainedEarningsCredit += Math.abs(closingBalance);
          }
        } else if (closingBalance > 0) {
          closingDebit = closingBalance;
          totalRetainedEarningsCredit += closingBalance;
        } else {
          closingCredit = Math.abs(closingBalance);
          totalRetainedEarningsDebit += Math.abs(closingBalance);
        }

        closingDetailsPayload.push({
          account: account._id,
          transactionType: 'CLOSING',
          description: `Jurnal Penutup Periode ${period.name}`,
          debit: closingDebit,
          credit: closingCredit,
        });
      }
    })
  );

  // If there are nominal accounts to close, create the closing journal
  if (closingDetailsPayload.length > 0) {
    // Retained Earnings side: net profit credits it, net loss debits it
    const retainedEarningsDiff = round2(totalRetainedEarningsCredit - totalRetainedEarningsDebit);

    if (retainedEarningsDiff !== 0) {
      closingDetailsPayload.push({
        account: retainedEarningsAccountId,
        transactionType: 'CLOSING',
        description: `Jurnal Penutup Laba/Rugi Periode ${period.name}`,
        debit: retainedEarningsDiff < 0 ? Math.abs(retainedEarningsDiff) : 0,
        credit: retainedEarningsDiff > 0 ? retainedEarningsDiff : 0,
      });
    }

    const closingJournal = await journalService.createJournalTransaction(
      {
        transactionDate: endDate,
        transactionType: 'CLOSING',
        transactionDetail: closingDetailsPayload,
        notes: `Jurnal Penutup Periode ${period.name}`,
        sourceType: 'PERIOD_CLOSING',
        sourceId: period._id,
        site,
      },
      session,
      data.createdBy
    );

    // Link Journal to Period
    // eslint-disable-next-line no-param-reassign
    period.closingJournalId = closingJournal._id;
    await period.save({ session });
  }

  logger.info('Book closing processed: account balances resynced and closing journal created', { site, endDate: period.endDate, createdBy: data.createdBy });
};

/**
 * Get paginated accounting periods (the period history). Each row carries `status` and its `activities` log.
 * @param {Object} filter
 * @param {Object} options
 * @param {boolean} [includeDeleted] also return deleted LOCK periods (status DELETED, with deletedBy/deletedAt)
 * @returns {Promise<QueryResult>}
 */
module.exports.getPeriods = async (filter, options, includeDeleted = false) => {
  // countDocuments bypasses the model's find hooks, so the deleted filter must be explicit or totalResults is off
  const deleted = includeDeleted ? { $in: [true, false] } : false;
  return AccountingPeriod.paginate({ ...filter, deleted }, { ...options, populate: PERIOD_POPULATE });
};

/**
 * Get a single period by ID and site
 * @param {string} id
 * @param {string} site
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.getPeriod = async (id, site) => {
  // a deleted period can still be opened from the history (read only)
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: { $in: [true, false] } }).populate(PERIOD_POPULATE);
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }
  return period;
};

/**
 * Update a period by ID. A CLOSE period only takes name and notes; a LOCK period may also change its dates and
 * active flag, as long as it does not overlap another active LOCK period.
 * @param {string} id
 * @param {Object} updateBody
 * @param {string} site
 * @param {string} performedBy user id, recorded in the activity log
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.updatePeriod = async (id, rawBody, site, performedBy) => {
  const updateBody = { ...rawBody, ...rules.normalizePeriodDates(rawBody) };
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false });
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }

  try {
    rules.assertUpdateAllowed(period, updateBody);
  } catch (error) {
    throw toApiError(error);
  }

  if (rules.affectsCoverage(period, updateBody)) {
    const next = { ...period.toObject(), ...updateBody };
    if (next.isActive) {
      const overlapping = await AccountingPeriod.findOne({
        _id: { $ne: period._id },
        site,
        isActive: true,
        deleted: false,
        type: period.type,
        startDate: { $lte: moment(next.endDate).toDate() },
        endDate: { $gte: moment(next.startDate).toDate() },
      });
      if (overlapping) {
        throw new ApiError(httpStatus.CONFLICT, 'Rentang tanggal bertabrakan dengan Lock Period aktif lain');
      }
    }
  }

  const now = new Date();
  const activities = rules.buildUpdateActivities(period.toObject(), updateBody, performedBy, now);
  Object.assign(period, updateBody);
  if (activities.some((entry) => entry.action === rules.PERIOD_ACTION.DEACTIVATE)) {
    period.deactivatedBy = performedBy;
    period.deactivatedAt = now;
  }
  period.activities.push(...activities);
  await period.save();
  logger.info('Accounting period updated', { id, site, performedBy, actions: activities.map((entry) => entry.action) });
  return module.exports.getPeriod(id, site);
};

/**
 * Soft-delete a LOCK period by ID: it stops locking dates but stays in the history (status DELETED, deletedBy,
 * deletedAt). A CLOSE period has a closing journal, so it goes through reopenPeriod.
 * @param {string} id
 * @param {string} site
 * @param {string} performedBy user id
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.deletePeriod = async (id, site, performedBy) => {
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false });
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }
  try {
    rules.assertDeleteAllowed(period);
  } catch (error) {
    throw toApiError(error);
  }
  period.activities.push({ action: rules.PERIOD_ACTION.DELETE, performedBy, performedAt: new Date() });
  // mongoose-delete sets deleted/deletedAt and writes its argument to deletedBy (the schema has that path), then saves;
  // without the argument it would overwrite deletedBy with null
  await period.delete(performedBy);
  logger.info('Accounting period deleted', { id, site, performedBy });
  return period;
};

/**
 * Reopen the latest CLOSE period: release its lock and void its closing journal (a reversal is posted, so the revenue
 * and expense balances come back). The period stays as history: isActive false plus reopenedBy/reopenedAt. All in one transaction.
 * @param {string} id
 * @param {string} site
 * @param {string} performedBy user id
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.reopenPeriod = async (id, site, performedBy) => {
  // lazy: journal.service pulls in modules that depend on this one
  // eslint-disable-next-line global-require
  const journalService = require('../journal/journal.service');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false }).session(session);
    if (!period) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
    }
    const activeClosePeriods = await AccountingPeriod.find({ site, type: 'CLOSE', isActive: true, deleted: false })
      .session(session)
      .lean();
    try {
      rules.assertReopenAllowed(period, activeClosePeriods);
    } catch (error) {
      throw toApiError(error);
    }

    if (period.closingJournalId) {
      await journalService.voidJournalTransaction(period.closingJournalId, performedBy, { session });
    }

    period.isActive = false;
    period.reopenedBy = performedBy;
    period.reopenedAt = new Date();
    period.activities.push({ action: rules.PERIOD_ACTION.REOPEN, performedBy, performedAt: period.reopenedAt });
    await period.save({ session });

    await session.commitTransaction();
    logger.info('Accounting period reopened', { id, site, performedBy, closingJournalId: period.closingJournalId });
    return period;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Check if a date is locked for the site
 * @param {Date|string} date
 * @param {string} site
 * @returns {Promise<{isLocked: boolean, period: AccountingPeriod|null}>}
 */
module.exports.checkDateLock = async (date, site) => {
  const period = await module.exports.findActivePeriodForDate(date, site);
  return { isLocked: !!period, period };
};
