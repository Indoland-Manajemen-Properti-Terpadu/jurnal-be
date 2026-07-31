const httpStatus = require('http-status');
const {
  PendingChange
} = require('./pendingChange.model');
const {
  PENDING_CHANGE_STATUS,
  PENDING_CHANGE_TYPE
} = require('./pendingChange.constant');
const {
  Sale
} = require('../sale/sale.model');
const journalService = require('../journal/journal.service');
const settingService = require('../setting/setting.service');
const salePaymentService = require('../salePayment/salePayment.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');

/**
 * Get all pending changes
 * @param {string} siteId 
 * @param {Object} options 
 * @returns {Promise<Object>}
 */
const getPendingChanges = async (siteId, {
  page = 1,
  limit = 10,
  sortBy = 'createdAt',
  sortOrder = 'desc',
  type,
  status
} = {}) => {
  const filter = {
    site: siteId
  };
  if (type) filter.type = type;
  if (status) filter.status = status;

  const sort = {
    [sortBy]: sortOrder === 'asc' ? 1 : -1
  };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    PendingChange.find(filter).sort(sort).skip(skip).limit(limit),
    PendingChange.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    },
  };
};

/**
 * Get pending changes count
 * @param {string} siteId 
 * @param {Object} options 
 * @returns {Promise<Object>}
 */
const getPendingChangesCount = async (siteId, { type } = {}) => {
  const filter = {
    site: siteId,
    status: PENDING_CHANGE_STATUS.PENDING
  };
  if (type) filter.type = type;

  const count = await PendingChange.countDocuments(filter);
  return { count };
};

/**
 * Approve a pending change by ID
 * @param {string} id 
 * @param {string} siteId 
 * @returns {Promise<PendingChange>}
 */
const approvePendingChange = async (id, siteId) => {
  const pendingChange = await PendingChange.findOne({
    _id: id,
    site: siteId
  });
  if (!pendingChange) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Pending change not found');
  }

  if (pendingChange.status === PENDING_CHANGE_STATUS.APPROVED) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Change already approved');
  }

  // Handle specific types of approvals
  if (pendingChange.type === PENDING_CHANGE_TYPE.FINE && pendingChange.referenceModel === 'Sale') {
    await _approveFineChange(pendingChange, siteId);
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_PAYMENT && pendingChange.referenceModel === 'Sale') {
    await _approveSalePaymentChange(pendingChange, siteId);
  } else {
    throw new ApiError(httpStatus.BAD_REQUEST, `Approval for type ${pendingChange.type} is not implemented`);
  }

  pendingChange.status = PENDING_CHANGE_STATUS.APPROVED;
  await pendingChange.save();

  logger.info(`Pending change approved: ${pendingChange._id}`);
  return pendingChange;
};

/**
 * Approve all pending changes by type
 * @param {string} type 
 * @param {string} siteId 
 * @returns {Promise<Object>}
 */
const approveAllPendingChanges = async (type, siteId) => {
  const pendingChanges = await PendingChange.find({
    site: siteId,
    type,
    status: PENDING_CHANGE_STATUS.PENDING
  }).sort({ createdAt: 1 });

  const results = {
    successCount: 0,
    failedCount: 0,
    errors: []
  };

  for (const pc of pendingChanges) {
    try {
      await approvePendingChange(pc._id, siteId);
      results.successCount += 1;
    } catch (error) {
      results.failedCount += 1;
      results.errors.push({
        id: pc._id,
        error: error.message
      });
      logger.error(`Failed to approve pending change ${pc._id}: ${error.message}`);
    }
  }

  return results;
};

/**
 * Internal function to handle FINE (denda) approval
 * @param {PendingChange} pendingChange 
 * @param {string} siteId 
 */
const _approveFineChange = async (pendingChange, siteId) => {
  const sale = await Sale.findOne({
    _id: pendingChange.referenceId,
    site: siteId
  });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Reference sale ${pendingChange.referenceId} not found`);
  }

  const {
    newLateFeeAmount
  } = pendingChange.payload;
  if (newLateFeeAmount === undefined || newLateFeeAmount === null) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payload must contain newLateFeeAmount');
  }

  const difference = newLateFeeAmount - (sale.lateFeeAmount || 0);

  // If there's a change
  if (difference !== 0) {
    // 1. Get Accounts
    const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
    const lateFeeMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');

    if (!lateFeeReceivableMapping || !lateFeeReceivableMapping.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Receivable (Piutang Denda) is not configured in mapping settings');
    }
    if (!lateFeeMapping || !lateFeeMapping.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Revenue account is not configured in mapping settings');
    }

    // 2. Create Journal
    const journalDetails = [];
    if (difference > 0) {
      // Increase Late Fee
      journalDetails.push({
        account: lateFeeReceivableMapping.account,
        debit: difference,
        credit: 0,
        description: `Penambahan Denda Keterlambatan Invoice ${sale.transactionNumber}`,
      });
      journalDetails.push({
        account: lateFeeMapping.account,
        debit: 0,
        credit: difference,
        description: `Pendapatan Denda Invoice ${sale.transactionNumber}`,
      });
    } else {
      // Decrease Late Fee (difference < 0)
      const absDiff = Math.abs(difference);
      journalDetails.push({
        account: lateFeeMapping.account,
        debit: absDiff,
        credit: 0,
        description: `Koreksi Pengurangan Pendapatan Denda Invoice ${sale.transactionNumber}`,
      });
      journalDetails.push({
        account: lateFeeReceivableMapping.account,
        debit: 0,
        credit: absDiff,
        description: `Koreksi Pengurangan AR Denda Invoice ${sale.transactionNumber}`,
      });
    }

    await journalService.createJournalTransaction({
      site: siteId,
      transactionDate: new Date(), // Always use current date for approval
      description: `Penyesuaian Denda Invoice ${sale.transactionNumber}`,
      transactionDetail: journalDetails,
    });

    // 3. Update Sale
    sale.lateFeeAmount = newLateFeeAmount;
    sale.finalAmount += difference;
    sale.remainingAmount += difference;
    await sale.save();
  }
};

/**
 * Internal function to handle SALE_PAYMENT approval
 * @param {PendingChange} pendingChange 
 * @param {string} siteId 
 */
const _approveSalePaymentChange = async (pendingChange, siteId) => {
  const payload = pendingChange.payload;
  // Payload already contains all validated data from when it was created
  // The attachments array in payload contains ObjectIds which createSalePayment will handle
  await salePaymentService.createSalePayment({
    ...payload,
    site: siteId,
  });
};

module.exports = {
  getPendingChanges,
  getPendingChangesCount,
  approvePendingChange,
  approveAllPendingChanges,
};
