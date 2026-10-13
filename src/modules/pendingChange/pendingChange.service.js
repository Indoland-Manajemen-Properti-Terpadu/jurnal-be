/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-use-before-define */
const httpStatus = require('http-status');
const { PendingChange } = require('./pendingChange.model');
const { PENDING_CHANGE_STATUS, PENDING_CHANGE_TYPE } = require('./pendingChange.constant');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS, SALE_ADJUSTMENT_TYPE } = require('../sale/sale.constant');
const journalService = require('../journal/journal.service');
const settingService = require('../setting/setting.service');
const salePaymentService = require('../salePayment/salePayment.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');

/**
 * Get all pending changes
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getPendingChanges = async (
  siteId,
  { page = 1, limit = 10, sortBy = 'createdAt', sortOrder = 'desc', type, status } = {}
) => {
  const filter = {
    site: siteId,
  };
  if (type) filter.type = type;
  if (status) filter.status = status;

  const sort = {
    [sortBy]: sortOrder === 'asc' ? 1 : -1,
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
      totalPages: Math.ceil(total / limit),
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
    status: PENDING_CHANGE_STATUS.PENDING,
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
    site: siteId,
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
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_ADJUSTMENT && pendingChange.referenceModel === 'Sale') {
    await _approveSaleAdjustmentChange(pendingChange, siteId);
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
    status: PENDING_CHANGE_STATUS.PENDING,
  }).sort({ createdAt: 1 });

  const results = {
    successCount: 0,
    failedCount: 0,
    errors: [],
  };

  for (const pc of pendingChanges) {
    try {
      await approvePendingChange(pc._id, siteId);
      results.successCount += 1;
    } catch (error) {
      results.failedCount += 1;
      results.errors.push({
        id: pc._id,
        error: error.message,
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
    site: siteId,
  });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Reference sale ${pendingChange.referenceId} not found`);
  }

  const { newLateFeeAmount } = pendingChange.payload;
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
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Late Fee Receivable (Piutang Denda) is not configured in mapping settings'
      );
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
  const { payload } = pendingChange;
  // Payload already contains all validated data from when it was created
  // The attachments array in payload contains ObjectIds which createSalePayment will handle
  await salePaymentService.createSalePayment({
    ...payload,
    site: siteId,
  });
};

/**
 * Internal function to handle SALE_ADJUSTMENT approval
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 */
const _approveSaleAdjustmentChange = async (pendingChange, siteId) => {
  const sale = await Sale.findOne({
    _id: pendingChange.referenceId,
    site: siteId,
  }).populate({
    path: 'items.product',
    select: 'name external_code sellingInfo',
  });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Reference sale ${pendingChange.referenceId} not found`);
  }

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot adjust a voided sale');
  }

  const { type, amount, items } = pendingChange.payload;
  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;

  // Account mappings
  const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');

  if (!globalArMapping || !globalArMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Usaha" (accounts_receivable) not configured');
  }
  if (!globalRevenueMapping || !globalRevenueMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Pendapatan Penjualan" (sales_revenue) not configured');
  }

  const journalDetails = [];

  if (type === SALE_ADJUSTMENT_TYPE.DECREASE) {
    // Re-validate against paid amount
    if (sale.finalAmount - amount < sale.paidAmount) {
      const formattedPaid = sale.paidAmount.toLocaleString('id-ID');
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Nilai invoice setelah pengurangan tidak boleh lebih kecil dari total yang sudah dibayar (Rp${formattedPaid})`
      );
    }

    for (const item of items) {
      const saleItemIndex = sale.items.findIndex((si) => {
        const extCode = si.product && si.product.external_code ? si.product.external_code : null;
        return extCode === item.productExternalCode;
      });

      if (saleItemIndex === -1) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Produk dengan kode ${item.productExternalCode} tidak ditemukan di invoice ${sale.transactionNumber}`
        );
      }

      const saleItem = sale.items[saleItemIndex];
      const revenueAccount =
        saleItem.salesAccount ||
        saleItem.product?.sellingInfo?.salesAccount?._id ||
        saleItem.product?.sellingInfo?.salesAccount ||
        globalRevenueMapping.account?._id ||
        globalRevenueMapping.account;

      const arAccount =
        saleItem.accountReceivable ||
        saleItem.product?.sellingInfo?.accountReceivable?._id ||
        saleItem.product?.sellingInfo?.accountReceivable ||
        globalArMapping.account?._id ||
        globalArMapping.account;

      const productName = saleItem.product?.name || item.productExternalCode;

      // Double-entry for decrease:
      // Debit: Revenue (mengurangi pendapatan)
      // Credit: AR (mengurangi piutang)
      journalDetails.push({
        account: revenueAccount._id || revenueAccount,
        debit: item.amount,
        credit: 0,
        description: `Penyesuaian Pengurangan Pendapatan ${productName} - Invoice ${sale.transactionNumber}`,
      });
      journalDetails.push({
        account: arAccount._id || arAccount,
        debit: 0,
        credit: item.amount,
        description: `Penyesuaian Pengurangan Piutang ${productName} - Invoice ${sale.transactionNumber}`,
      });

      // Update individual sale item amount
      saleItem.amount = round(saleItem.amount - item.amount, precision);
    }

    // Update sale totals
    sale.subtotal = round(sale.subtotal - amount, precision);
    sale.total = round(sale.total - amount, precision);
    sale.finalAmount = round(sale.finalAmount - amount, precision);
    sale.remainingAmount = round(sale.finalAmount - sale.paidAmount, precision);

    if (sale.remainingAmount <= 0) {
      sale.status = SALE_STATUS.PAID;
      sale.remainingAmount = 0;
    } else if (sale.paidAmount > 0) {
      sale.status = SALE_STATUS.PARTIAL_PAID;
    } else {
      sale.status = SALE_STATUS.SENT;
    }
  } else if (type === SALE_ADJUSTMENT_TYPE.INCREASE) {
    if (items && items.length > 0) {
      for (const item of items) {
        const saleItemIndex = sale.items.findIndex((si) => {
          const extCode = si.product && si.product.external_code ? si.product.external_code : null;
          return extCode === item.productExternalCode;
        });

        if (saleItemIndex === -1) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Produk dengan kode ${item.productExternalCode} tidak ditemukan di invoice ${sale.transactionNumber}`
          );
        }

        const saleItem = sale.items[saleItemIndex];
        const revenueAccount =
          saleItem.salesAccount ||
          saleItem.product?.sellingInfo?.salesAccount?._id ||
          saleItem.product?.sellingInfo?.salesAccount ||
          globalRevenueMapping.account?._id ||
          globalRevenueMapping.account;

        const arAccount =
          saleItem.accountReceivable ||
          saleItem.product?.sellingInfo?.accountReceivable?._id ||
          saleItem.product?.sellingInfo?.accountReceivable ||
          globalArMapping.account?._id ||
          globalArMapping.account;

        const productName = saleItem.product?.name || item.productExternalCode;

        // Double-entry for increase:
        // Debit: AR (menambah piutang)
        // Credit: Revenue (menambah pendapatan)
        journalDetails.push({
          account: arAccount._id || arAccount,
          debit: item.amount,
          credit: 0,
          description: `Penyesuaian Penambahan Piutang ${productName} - Invoice ${sale.transactionNumber}`,
        });
        journalDetails.push({
          account: revenueAccount._id || revenueAccount,
          debit: 0,
          credit: item.amount,
          description: `Penyesuaian Penambahan Pendapatan ${productName} - Invoice ${sale.transactionNumber}`,
        });

        saleItem.amount = round(saleItem.amount + item.amount, precision);
      }
    } else {
      // Global increase
      journalDetails.push({
        account: globalArMapping.account._id || globalArMapping.account,
        debit: amount,
        credit: 0,
        description: `Penyesuaian Penambahan Piutang Invoice ${sale.transactionNumber}`,
      });
      journalDetails.push({
        account: globalRevenueMapping.account._id || globalRevenueMapping.account,
        debit: 0,
        credit: amount,
        description: `Penyesuaian Penambahan Pendapatan Invoice ${sale.transactionNumber}`,
      });
    }

    // Update sale totals
    sale.subtotal = round(sale.subtotal + amount, precision);
    sale.total = round(sale.total + amount, precision);
    sale.finalAmount = round(sale.finalAmount + amount, precision);
    sale.remainingAmount = round(sale.finalAmount - sale.paidAmount, precision);

    if (sale.remainingAmount > 0 && sale.paidAmount > 0) {
      sale.status = SALE_STATUS.PARTIAL_PAID;
    } else if (sale.remainingAmount > 0 && sale.paidAmount === 0) {
      sale.status = SALE_STATUS.SENT;
    }
  }

  // Create adjustment journal
  await journalService.createJournalTransaction({
    site: siteId,
    transactionDate: new Date(),
    description: `Penyesuaian Nilai Invoice ${sale.transactionNumber}`,
    transactionDetail: journalDetails,
  });

  await sale.save();
  logger.info(`Sale adjusted successfully on approval: ${sale.transactionNumber}`);
};

module.exports = {
  getPendingChanges,
  getPendingChangesCount,
  approvePendingChange,
  approveAllPendingChanges,
};
