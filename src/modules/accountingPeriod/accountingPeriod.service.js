/* eslint-disable prettier/prettier */
const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const { AccountingPeriod } = require('./accountingPeriod.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');

const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');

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
module.exports.createPeriod = async (data) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { startDate, endDate, site } = data;

    // Validate date range
    if (moment(endDate).isBefore(moment(startDate))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'End date tidak boleh sebelum start date');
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
        `There is already an active ${data.type === 'LOCK' ? 'locked' : 'closed'} period that overlaps with the given date range`
      );
    }

    const [period] = await AccountingPeriod.create([data], { session });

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
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Process book closing: recalculate and set new opening balances for all accounts
 * @param {AccountingPeriod} period
 * @param {Object} data
 * @param {Object} session - mongoose session
 */
module.exports.processCloseBook = async (period, data, session) => {
  const endDate = moment(period.endDate).endOf('day').toDate();
  const { site } = period;

  // Get all active accounts for the site
  const accounts = await Account.find({ site, deleted: false }).session(session).lean();

  // For each account, compute net balance up to endDate and set as new opening balance
  await Promise.all(
    accounts.map(async (account) => {
      const details = await JournalTransactionDetail.find({
        account: account._id,
        site,
        transactionDate: { $lte: endDate },
        deleted: false,
      })
        .session(session)
        .lean();

      const totalDebit = details.reduce((sum, d) => sum + (d.debit || 0), 0);
      const totalCredit = details.reduce((sum, d) => sum + (d.credit || 0), 0);

      // Net balance based on account type
      let newOpeningBalance = 0;
      if (account.category && account.category.isDebit !== undefined) {
        const accountFull = await Account.findById(account._id).session(session);
        const isDebit = accountFull.category ? accountFull.category.isDebit : true;
        newOpeningBalance = isDebit ? totalDebit - totalCredit : totalCredit - totalDebit;
      }

      await Account.findByIdAndUpdate(
        account._id,
        { amount: newOpeningBalance >= 0 ? newOpeningBalance : 0 },
        { session }
      );
    })
  );

  logger.info('Book closing processed: new opening balances set', { site, endDate: period.endDate, createdBy: data.createdBy });
};

/**
 * Get paginated accounting periods
 * @param {Object} filter
 * @param {Object} options
 * @returns {Promise<QueryResult>}
 */
module.exports.getPeriods = async (filter, options) => {
  return AccountingPeriod.paginate(filter, {
    ...options,
    populate: [{ path: 'createdBy', select: 'name email accessRole', options: { autopopulate: false } }],
  });
};

/**
 * Get a single period by ID and site
 * @param {string} id
 * @param {string} site
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.getPeriod = async (id, site) => {
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false }).populate({
    path: 'createdBy',
    select: 'name email',
    options: { autopopulate: false },
  });
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }
  return period;
};

/**
 * Update a period by ID
 * @param {string} id
 * @param {Object} updateBody
 * @param {string} site
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.updatePeriod = async (id, updateBody, site) => {
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false });
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }

  // Cannot change type from CLOSE
  if (period.type === 'CLOSE' && updateBody.type && updateBody.type !== 'CLOSE') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tipe periode tutup buku tidak dapat diubah');
  }

  Object.assign(period, updateBody);
  await period.save();
  logger.info('Accounting period updated', { id, site });
  return period;
};

/**
 * Soft-delete a period by ID
 * @param {string} id
 * @param {string} site
 * @returns {Promise<AccountingPeriod>}
 */
module.exports.deletePeriod = async (id, site) => {
  const period = await AccountingPeriod.findOne({ _id: id, site, deleted: false });
  if (!period) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Period tidak ditemukan');
  }
  await period.delete();
  logger.info('Accounting period deleted', { id, site });
  return period;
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
