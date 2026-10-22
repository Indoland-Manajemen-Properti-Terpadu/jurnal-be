const httpStatus = require('http-status');
const moment = require('moment');
const ApiError = require('../utils/ApiError');
const { AccountingPeriod } = require('../modules/accountingPeriod/accountingPeriod.model');

/**
 * Middleware to check if the transactionDate in request body or target journal
 * falls within an active locked/closed accounting period.
 *
 * Usage: add to journal routes for create, import, delete operations.
 *
 * For create/import: reads transactionDate from req.body
 * For delete: reads transactionDate from the journal document (passed via req.journalDate, set by route if needed)
 */
const checkPeriodLock = async (req, _, next) => {
  try {
    const site = req.site && req.site.id;
    if (!site) return next();

    // Support both body transactionDate/paymentDate (create/import) and req.journalDate (delete pre-fetch)
    const dateToCheck =
      req.body && (req.body.transactionDate || req.body.paymentDate)
        ? req.body.transactionDate || req.body.paymentDate
        : req.journalDate;

    if (!dateToCheck) return next();

    const targetDate = moment(dateToCheck).toDate();

    const lockedPeriod = await AccountingPeriod.findOne({
      site,
      isActive: true,
      deleted: false,
      startDate: { $lte: targetDate },
      endDate: { $gte: targetDate },
    });

    if (lockedPeriod) {
      const typeLabel = lockedPeriod.type === 'CLOSE' ? 'Tutup Buku' : 'Lock Period';
      return next(
        new ApiError(
          httpStatus.FORBIDDEN,
          `Tanggal ${moment(targetDate).format('DD/MM/YYYY')} berada dalam periode "${
            lockedPeriod.name
          }" (${typeLabel}). Modifikasi transaksi tidak diizinkan.`
        )
      );
    }

    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = checkPeriodLock;
