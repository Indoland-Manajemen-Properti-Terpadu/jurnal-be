/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-use-before-define */
const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const { PendingChange } = require('./pendingChange.model');
const { PendingChangeSetting } = require('./pendingChangeSetting.model');
const { PENDING_CHANGE_STATUS, PENDING_CHANGE_TYPE, EXECUTION_TYPE } = require('./pendingChange.constant');
const { Sale } = require('../sale/sale.model');
const { Tax } = require('../tax/tax.model');
const { SALE_STATUS, SALE_ADJUSTMENT_TYPE } = require('../sale/sale.constant');
const { hasPostedReturn, RETURN_BLOCKED_MESSAGE } = require('../saleReturn/saleReturn.logic');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE: SOURCE } = require('../journal/journal.source');
const settingService = require('../setting/setting.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { formatMoney } = require('../../utils/money');
const { bookedFineReduction } = require('../salePayment/salePayment.recognition');
const { API_ACTOR } = require('../../constant/actor');

const isMidtransWithdrawalChange = (change) =>
  change.type === PENDING_CHANGE_TYPE.JOURNAL &&
  typeof change.payload?.externalId === 'string' &&
  change.payload.externalId.startsWith('midtrans-withdrawal-');

/**
 * Get or create pending change setting for a site
 * @param {string} siteId
 * @returns {Promise<PendingChangeSetting>}
 */
const getPendingChangeSetting = async (siteId) => {
  let setting = await PendingChangeSetting.findOne({ site: siteId });
  if (!setting) {
    try {
      setting = await PendingChangeSetting.create({
        site: siteId,
        autoApproveTypes: [],
        executionType: EXECUTION_TYPE.IMMEDIATE,
        scheduledTime: null,
        hideAutoApproved: true,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      setting = await PendingChangeSetting.findOne({ site: siteId });
    }
  }
  return setting;
};

/**
 * Update pending change setting for a site
 * @param {string} siteId
 * @param {Object} payload
 * @returns {Promise<PendingChangeSetting>}
 */
const updatePendingChangeSetting = async (siteId, payload) => {
  let setting = await PendingChangeSetting.findOne({ site: siteId });

  const autoApproveTypes = payload.autoApproveTypes || [];
  let executionType = payload.executionType || EXECUTION_TYPE.IMMEDIATE;
  let scheduledTime = payload.scheduledTime || null;
  const hideAutoApproved = payload.hideAutoApproved !== undefined ? payload.hideAutoApproved : true;

  if (autoApproveTypes.length === 0) {
    executionType = EXECUTION_TYPE.IMMEDIATE;
    scheduledTime = null;
  } else if (executionType === EXECUTION_TYPE.SCHEDULED) {
    if (!scheduledTime) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'scheduledTime is required when executionType is SCHEDULED');
    }
  } else {
    scheduledTime = null;
  }

  const updateData = {
    autoApproveTypes,
    executionType,
    scheduledTime,
    hideAutoApproved,
  };

  if (!setting) {
    setting = await PendingChangeSetting.create({
      site: siteId,
      ...updateData,
    });
  } else {
    Object.assign(setting, updateData);
    await setting.save();
  }

  return setting;
};

/**
 * Get all pending changes
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getPendingChanges = async (
  siteId,
  { page = 1, limit = 10, sortBy = 'createdAt', sortOrder = 'desc', type, status, includeAutoApproved = false } = {}
) => {
  const filter = {
    site: siteId,
  };
  if (type) filter.type = type;
  if (status) filter.status = status;

  if (!includeAutoApproved) {
    const setting = await getPendingChangeSetting(siteId);
    if (setting && setting.hideAutoApproved) {
      const excludeConditions = [{ isAutoApproved: true }];
      if (setting.autoApproveTypes && setting.autoApproveTypes.length > 0) {
        excludeConditions.push({
          type: { $in: setting.autoApproveTypes },
          status: PENDING_CHANGE_STATUS.PENDING,
          autoApproveError: { $in: [null, undefined] },
        });
      }
      filter.$nor = excludeConditions;
    }
  }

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
const getPendingChangesCount = async (siteId, { type, includeAutoApproved = false } = {}) => {
  const filter = {
    site: siteId,
    status: PENDING_CHANGE_STATUS.PENDING,
  };
  if (type) filter.type = type;

  if (!includeAutoApproved) {
    const setting = await getPendingChangeSetting(siteId);
    if (setting && setting.hideAutoApproved) {
      const excludeConditions = [{ isAutoApproved: true }];
      if (setting.autoApproveTypes && setting.autoApproveTypes.length > 0) {
        excludeConditions.push({
          type: { $in: setting.autoApproveTypes },
          autoApproveError: { $in: [null, undefined] },
        });
      }
      filter.$nor = excludeConditions;
    }
  }

  const count = await PendingChange.countDocuments(filter);
  return { count };
};

/**
 * Create a new pending change and handle immediate auto-approval if configured
 * @param {Object} data
 * @returns {Promise<PendingChange>}
 */
const createPendingChange = async (data) => {
  let pendingData = data;
  if (isMidtransWithdrawalChange(data)) {
    const precision = await settingService.getDecimalPrecision(data.site);
    const amount = data.payload.transactionDetail.reduce((sum, line) => sum + (Number(line.credit) || 0), 0);
    const notes = `${data.notes || data.payload.notes || 'Midtrans withdrawal'} | Nominal withdrawal: Rp ${formatMoney(
      amount,
      precision
    )}`;
    pendingData = { ...data, notes, payload: { ...data.payload, notes } };
  }
  let pendingChange;
  if (pendingData.payload?.idempotencyKey) {
    const query = {
      site: pendingData.site,
      type: pendingData.type,
      'payload.idempotencyKey': pendingData.payload.idempotencyKey,
    };
    try {
      pendingChange = await PendingChange.findOneAndUpdate(
        query,
        { $setOnInsert: pendingData },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      pendingChange = await PendingChange.findOne(query);
      if (!pendingChange) throw error;
    }
    if (pendingChange.payload.requestFingerprint !== pendingData.payload.requestFingerprint) {
      throw new ApiError(httpStatus.CONFLICT, 'Idempotency key sudah dipakai untuk payload berbeda');
    }
    if (pendingChange.status === PENDING_CHANGE_STATUS.APPROVED) return pendingChange;
  } else {
    pendingChange = await PendingChange.create(pendingData);
  }

  try {
    const setting = await getPendingChangeSetting(data.site);
    const isTypeConfigured = setting && setting.autoApproveTypes && setting.autoApproveTypes.includes(data.type);

    if (isTypeConfigured && setting.executionType === EXECUTION_TYPE.IMMEDIATE) {
      logger.info(`Auto-approving pending change ${pendingChange._id} (${data.type}) immediately`);
      await approvePendingChange(pendingChange._id, data.site, { isAutoApproved: true });
      const updated = await PendingChange.findById(pendingChange._id);
      return updated || pendingChange;
    }
  } catch (error) {
    logger.error(`Immediate auto-approval failed for pending change ${pendingChange._id}: ${error.message}`);
    pendingChange.autoApproveError = error.message;
    await pendingChange.save();
  }

  return pendingChange;
};

/**
 * Approve a pending change by ID
 * @param {string} id
 * @param {string} siteId
 * @param {Object} [options]
 * @param {boolean} [options.isAutoApproved=false]
 * @returns {Promise<PendingChange>}
 */
const approvePendingChange = async (id, siteId, { isAutoApproved = false } = {}) => {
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
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_PAYMENT_ALLOCATION && pendingChange.referenceModel === 'Sale') {
    pendingChange.set('payload', await _approveSalePaymentAllocationChange(pendingChange, siteId));
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_ADJUSTMENT && pendingChange.referenceModel === 'Sale') {
    await _approveSaleAdjustmentChange(pendingChange, siteId);
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_ADD_ITEM && pendingChange.referenceModel === 'Sale') {
    await _approveSaleAddItemChange(pendingChange, siteId);
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.SALE_REMOVE_ITEM && pendingChange.referenceModel === 'Sale') {
    await _approveSaleRemoveItemChange(pendingChange, siteId);
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.JOURNAL) {
    await _approveJournalChange(pendingChange, siteId);
  } else {
    throw new ApiError(httpStatus.BAD_REQUEST, `Approval for type ${pendingChange.type} is not implemented`);
  }

  pendingChange.status = PENDING_CHANGE_STATUS.APPROVED;
  if (isAutoApproved) {
    pendingChange.isAutoApproved = true;
    pendingChange.autoApprovedAt = new Date();
    pendingChange.autoApproveError = null;
  }
  await pendingChange.save();

  logger.info(`Pending change approved: ${pendingChange._id}${isAutoApproved ? ' (Auto-approved)' : ''}`);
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

  if (sale.lateFeeRecognitionMode === 'ON_PAYMENT') {
    throw new ApiError(httpStatus.CONFLICT, 'Denda invoice ini hanya diakui bersama pembayaran');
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

    await journalService.createJournalTransaction(
      {
        site: siteId,
        transactionDate: new Date(), // Always use current date for approval
        description: `Penyesuaian Denda Invoice ${sale.transactionNumber}`,
        sourceType: SOURCE.SALE_ADJUSTMENT,
        sourceId: sale._id,
        transactionDetail: journalDetails,
      },
      null,
      API_ACTOR
    );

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
  // eslint-disable-next-line global-require
  const salePaymentService = require('../salePayment/salePayment.service');
  await salePaymentService.createSalePayment(
    {
      ...payload,
      site: siteId,
    },
    API_ACTOR
  );
};

/**
 * Internal function to handle SALE_PAYMENT_ALLOCATION approval.
 * Pays the given sales in order (oldest first) until the amount is used up, in one transaction.
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 * @returns {Promise<Object>} payload enriched with allocations and unallocatedAmount
 */
const _approveSalePaymentAllocationChange = async (pendingChange, siteId) => {
  const { payload } = pendingChange;
  // eslint-disable-next-line global-require
  const salePaymentService = require('../salePayment/salePayment.service');

  if (payload.allocations) {
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        result = [];
        for (const entry of payload.allocations) {
          const payment = await salePaymentService.applySalePayment(
            {
              site: siteId,
              ...entry,
              paymentDate: payload.paymentDate,
              paymentMethod: payload.paymentMethod,
              memo: payload.memo,
              idempotencyKey: `${payload.idempotencyKey}:${entry.sale}`,
              requestFingerprint: payload.requestFingerprint,
            },
            API_ACTOR,
            session
          );
          result.push({ externalId: entry.sale, amount: entry.amount, salePayment: payment._id });
        }
      });
    } finally {
      await session.endSession();
    }
    return { ...payload, allocations: payload.allocations, paymentAllocations: result, unallocatedAmount: 0 };
  }

  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;

  const session = await mongoose.startSession();
  session.startTransaction();

  const allocations = [];
  let remaining = round(payload.amount, precision);

  try {
    for (const saleExternalId of payload.sales) {
      if (remaining <= 0) break;

      const sale = await Sale.findOne({ externalId: String(saleExternalId), site: siteId }).session(session);
      const isPayable = sale && ![SALE_STATUS.PAID, SALE_STATUS.VOID].includes(sale.status) && sale.remainingAmount > 0;
      const amount = isPayable ? round(Math.min(remaining, sale.remainingAmount), precision) : 0;

      if (amount > 0) {
        const salePayment = await salePaymentService.applySalePayment(
          {
            site: siteId,
            sale: sale._id,
            paymentMethod: payload.paymentMethod,
            paymentDate: payload.paymentDate,
            memo: payload.memo,
            amount,
            autoAllocate: true,
          },
          API_ACTOR,
          session
        );

        allocations.push({ sale: sale._id, externalId: sale.externalId, amount, salePayment: salePayment._id });
        remaining = round(remaining - amount, precision);
      }
    }

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  if (remaining > 0) {
    logger.warn(
      `Sale payment allocation ${pendingChange._id} has ${remaining} unallocated (idempotencyKey: ${payload.idempotencyKey})`
    );
  }

  return { ...payload, allocations, unallocatedAmount: remaining };
};

/**
 * Internal function to handle SALE_ADJUSTMENT approval
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 */
const _approveFineRemovalChange = async (pendingChange, siteId) => {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const claim = await PendingChange.updateOne(
        { _id: pendingChange._id, status: PENDING_CHANGE_STATUS.PENDING },
        { $set: { status: PENDING_CHANGE_STATUS.APPROVED } },
        { session }
      );
      if (!claim.modifiedCount) return;
      const sale = await Sale.findOne({ _id: pendingChange.referenceId, site: siteId }).session(session);
      if (!sale || sale.status === SALE_STATUS.VOID) throw new ApiError(httpStatus.BAD_REQUEST, 'Invoice tidak tersedia');
      const reduction = bookedFineReduction(sale, pendingChange.payload.amount, pendingChange.payload.type);
      if (reduction > 0) {
        const revenue = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');
        const receivable = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
        if (!revenue?.account || !receivable?.account)
          throw new ApiError(httpStatus.BAD_REQUEST, 'Mapping denda belum lengkap');
        await journalService.createJournalTransaction(
          {
            site: siteId,
            transactionDate: new Date(),
            sourceType: SOURCE.SALE_ADJUSTMENT,
            sourceId: sale._id,
            transactionDetail: [
              { account: revenue.account, debit: reduction, credit: 0 },
              { account: receivable.account, debit: 0, credit: reduction },
            ],
          },
          session,
          API_ACTOR
        );
        sale.lateFeeAmount -= reduction;
        sale.finalAmount -= reduction;
        sale.remainingAmount = Math.max(0, sale.finalAmount - sale.paidAmount);
        if (sale.remainingAmount === 0) sale.status = SALE_STATUS.PAID;
        await sale.save({ session });
      }
      await PendingChange.updateOne(
        { _id: pendingChange._id },
        { $set: { 'payload.bookedReduction': reduction } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
};

const _approveSaleAdjustmentChange = async (pendingChange, siteId) => {
  if (pendingChange.payload.fineRemoval) return _approveFineRemovalChange(pendingChange, siteId);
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

  if (hasPostedReturn(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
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
      saleItem.adjustedAmount = round((saleItem.adjustedAmount || 0) - item.amount, precision);
    }

    // Update sale totals
    sale.subtotal = round(sale.subtotal - amount, precision);
    sale.total = round(sale.total - amount, precision);
    sale.finalAmount = round(sale.finalAmount - amount, precision);
    sale.remainingAmount = round(sale.finalAmount - sale.paidAmount, precision);
    sale.adjustedAmount = round((sale.adjustedAmount || 0) - amount, precision);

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
        saleItem.adjustedAmount = round((saleItem.adjustedAmount || 0) + item.amount, precision);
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
    sale.adjustedAmount = round((sale.adjustedAmount || 0) + amount, precision);

    if (sale.remainingAmount > 0 && sale.paidAmount > 0) {
      sale.status = SALE_STATUS.PARTIAL_PAID;
    } else if (sale.remainingAmount > 0 && sale.paidAmount === 0) {
      sale.status = SALE_STATUS.SENT;
    }
  }

  // Create adjustment journal
  await journalService.createJournalTransaction(
    {
      site: siteId,
      transactionDate: new Date(),
      description: `Penyesuaian Nilai Invoice ${sale.transactionNumber}`,
      sourceType: SOURCE.SALE_ADJUSTMENT,
      sourceId: sale._id,
      transactionDetail: journalDetails,
    },
    null,
    API_ACTOR
  );

  await sale.save();
  logger.info(`Sale adjusted successfully on approval: ${sale.transactionNumber}`);
};

/**
 * Internal function to handle SALE_ADD_ITEM approval
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 */
const _approveSaleAddItemChange = async (pendingChange, siteId) => {
  const sale = await Sale.findOne({
    _id: pendingChange.referenceId,
    site: siteId,
  });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Reference sale ${pendingChange.referenceId} not found`);
  }

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot add item to a voided sale');
  }

  if (sale.status === SALE_STATUS.PAID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot add item to a fully paid sale');
  }

  // the return was posted after this change was asked for: adding the line would work the invoice out again
  if (hasPostedReturn(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
  }

  const { payload } = pendingChange;
  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;

  let taxRate = 0;
  if (payload.tax) {
    const taxDoc = await Tax.findById(payload.tax);
    if (taxDoc) taxRate = taxDoc.rate / 100;
  }

  const qty = Number(payload.quantity);
  const price = Number(payload.unitPrice);
  let itemAmount;
  let itemTaxAmount;

  if (sale.isPriceIncludeTax && taxRate > 0) {
    const baseAmount = (qty * price) / (1 + taxRate);
    itemTaxAmount = qty * price - baseAmount;
    itemAmount = baseAmount;
  } else {
    itemAmount = qty * price;
    itemTaxAmount = itemAmount * taxRate;
  }

  itemAmount = round(itemAmount, precision);
  itemTaxAmount = round(itemTaxAmount, precision);
  const totalAmount = itemAmount + itemTaxAmount;

  const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');
  const globalTaxMapping = await settingService.getAccountMappingByKey(siteId, 'sales_tax_payable');

  const accountReceivableId = payload.accountReceivable || globalArMapping?.account?._id || globalArMapping?.account;
  const salesAccountId = payload.salesAccount || globalRevenueMapping?.account?._id || globalRevenueMapping?.account;

  if (!accountReceivableId || !salesAccountId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping Piutang Usaha or Pendapatan Penjualan not configured');
  }

  let journalId = null;
  if (totalAmount > 0) {
    const journalDetails = [
      {
        account: accountReceivableId,
        debit: totalAmount,
        credit: 0,
        description: `Auto Journal AR for Sale ${sale.transactionNumber} - ${payload.productName}`,
      },
      {
        account: salesAccountId,
        debit: 0,
        credit: itemAmount,
        description: `Auto Journal Sales for Sale ${sale.transactionNumber} - ${payload.productName}`,
      },
    ];

    if (itemTaxAmount > 0) {
      let taxAccountId = null;
      if (payload.tax) {
        const taxDoc = await Tax.findById(payload.tax);
        if (taxDoc) taxAccountId = taxDoc.salesAccount || taxDoc.salesAccount?._id;
      }
      if (!taxAccountId) {
        taxAccountId = globalTaxMapping?.account?._id || globalTaxMapping?.account;
      }
      if (taxAccountId) {
        journalDetails.push({
          account: taxAccountId,
          debit: 0,
          credit: itemTaxAmount,
          description: `Auto Journal Tax for Sale ${sale.transactionNumber} - ${payload.productName}`,
        });
      }
    }

    const journal = await journalService.createJournalTransaction(
      {
        site: siteId,
        transactionDate: sale.transactionDate || new Date(),
        description: `Auto journal for Sale ${sale.transactionNumber} - ${payload.productName}`,
        sourceType: SOURCE.SALE_ADJUSTMENT,
        sourceId: sale._id,
        transactionDetail: journalDetails,
      },
      null,
      API_ACTOR
    );
    journalId = journal._id;
  }

  const newItem = {
    product: payload.product,
    description: payload.description,
    quantity: qty,
    unitPrice: price,
    tax: payload.tax || null,
    taxAmount: itemTaxAmount,
    amount: itemAmount,
    salesAccount: salesAccountId,
    accountReceivable: accountReceivableId,
    journalTransaction: journalId,
    paidAmount: 0,
    adjustedAmount: 0,
  };

  sale.items.push(newItem);

  // Recalculate totals
  // eslint-disable-next-line global-require
  const saleService = require('../sale/sale.service');
  const calculated = await saleService.calculateSaleTotals(sale.toObject(), siteId);

  sale.subtotal = calculated.subtotal;
  sale.taxAmount = calculated.taxAmount;
  sale.total = calculated.total;
  sale.discountAmount = calculated.discountAmount;
  sale.withholdingAmount = calculated.withholdingAmount;
  sale.finalAmount = calculated.finalAmount;
  sale.remainingAmount = round(calculated.finalAmount - sale.paidAmount, precision);

  if (sale.paidAmount > 0 && sale.remainingAmount > 0) {
    sale.status = SALE_STATUS.PARTIAL_PAID;
  } else if (sale.paidAmount === 0 && sale.remainingAmount > 0) {
    const isOverdue = sale.dueDate && moment(sale.dueDate).isBefore(moment(), 'day');
    sale.status = isOverdue ? SALE_STATUS.OVERDUE : SALE_STATUS.SENT;
  }

  await sale.save();
  logger.info(`Item ${payload.productName} added to Sale ${sale.transactionNumber} on approval`);
};

/**
 * Internal function to handle SALE_REMOVE_ITEM approval
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 */
const _approveSaleRemoveItemChange = async (pendingChange, siteId) => {
  const sale = await Sale.findOne({
    _id: pendingChange.referenceId,
    site: siteId,
  }).populate({
    path: 'items.product',
    select: 'name external_code',
  });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Reference sale ${pendingChange.referenceId} not found`);
  }

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot remove item from a voided sale');
  }

  if (sale.status === SALE_STATUS.PAID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot remove item from a fully paid sale');
  }

  if (hasPostedReturn(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
  }

  if (sale.items.length <= 1) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak dapat menghapus satu-satunya item pada invoice');
  }

  const { payload } = pendingChange;
  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;

  const itemIndex = sale.items.findIndex((si) => {
    if (payload.saleItemId && si._id && si._id.toString() === payload.saleItemId.toString()) {
      return true;
    }
    if (payload.productId && si.product) {
      const pId = si.product._id ? si.product._id.toString() : si.product.toString();
      if (pId === payload.productId.toString()) return true;
    }
    if (payload.productExternalCode && si.product && si.product.external_code) {
      if (si.product.external_code === payload.productExternalCode) return true;
    }
    return false;
  });

  if (itemIndex === -1) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Item ${payload.productName || ''} sudah tidak ditemukan di invoice ${sale.transactionNumber}`
    );
  }

  const itemToRemove = sale.items[itemIndex];
  const itemTotal =
    (itemToRemove.amount || 0) -
    (itemToRemove.discountAmount || 0) +
    (itemToRemove.taxAmount || 0) -
    (itemToRemove.withholdingAmount || 0);

  if (round(sale.finalAmount - itemTotal, precision) < round(sale.paidAmount, precision) - 0.01) {
    const formattedPaid = sale.paidAmount.toLocaleString('id-ID');
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Nilai invoice setelah penghapusan item tidak boleh lebih kecil dari total yang sudah dibayar (Rp${formattedPaid})`
    );
  }

  // Reverse journal:
  if (itemToRemove.journalTransaction) {
    const journalId = itemToRemove.journalTransaction._id || itemToRemove.journalTransaction;
    try {
      await journalService.voidJournalTransaction(journalId, API_ACTOR, { bypassSourceBlock: true });
    } catch (err) {
      logger.error(`Failed to void journal ${journalId} for removed item:`, err);
    }
  } else {
    const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
    const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');
    const arAccount = itemToRemove.accountReceivable || globalArMapping?.account?._id || globalArMapping?.account;
    const revAccount = itemToRemove.salesAccount || globalRevenueMapping?.account?._id || globalRevenueMapping?.account;

    if (arAccount && revAccount && itemToRemove.amount > 0) {
      await journalService.createJournalTransaction(
        {
          site: siteId,
          transactionDate: new Date(),
          description: `Auto Journal Reversal for Removed Item ${payload.productName} - Sale ${sale.transactionNumber}`,
          sourceType: SOURCE.SALE_ADJUSTMENT,
          sourceId: sale._id,
          transactionDetail: [
            {
              account: revAccount._id || revAccount,
              debit: itemToRemove.amount,
              credit: 0,
              description: `Reversal Pendapatan ${payload.productName} - Sale ${sale.transactionNumber}`,
            },
            {
              account: arAccount._id || arAccount,
              debit: 0,
              credit: itemToRemove.amount,
              description: `Reversal Piutang ${payload.productName} - Sale ${sale.transactionNumber}`,
            },
          ],
        },
        null,
        API_ACTOR
      );
    }
  }

  // Remove the item
  sale.items.splice(itemIndex, 1);

  // Recalculate totals
  // eslint-disable-next-line global-require
  const saleService = require('../sale/sale.service');
  const calculated = await saleService.calculateSaleTotals(sale.toObject(), siteId);

  sale.subtotal = calculated.subtotal;
  sale.taxAmount = calculated.taxAmount;
  sale.total = calculated.total;
  sale.discountAmount = calculated.discountAmount;
  sale.withholdingAmount = calculated.withholdingAmount;
  sale.finalAmount = calculated.finalAmount;
  sale.remainingAmount = round(calculated.finalAmount - sale.paidAmount, precision);

  if (sale.remainingAmount <= 0) {
    sale.status = SALE_STATUS.PAID;
    sale.remainingAmount = 0;
  } else if (sale.paidAmount > 0) {
    sale.status = SALE_STATUS.PARTIAL_PAID;
  } else {
    const isOverdue = sale.dueDate && moment(sale.dueDate).isBefore(moment(), 'day');
    sale.status = isOverdue ? SALE_STATUS.OVERDUE : SALE_STATUS.SENT;
  }

  await sale.save();
  logger.info(`Item ${payload.productName} removed from Sale ${sale.transactionNumber} on approval`);
};

/**
 * Internal function to handle JOURNAL approval
 * @param {PendingChange} pendingChange
 * @param {string} siteId
 */
const _approveJournalChange = async (pendingChange, siteId) => {
  const { payload } = pendingChange;
  const journalData = {
    ...payload,
    site: siteId,
  };

  const createdJournal = await journalService.createJournalTransaction(journalData, null, API_ACTOR);
  pendingChange.set('referenceId', createdJournal._id);
  logger.info(`Journal #${createdJournal.transactionNumber} created on pending change approval (${pendingChange._id})`);
  return createdJournal;
};

/**
 * Process scheduled auto approvals for a specific site or all sites
 * @param {string} [siteId]
 * @returns {Promise<Object>}
 */
const processScheduledAutoApprove = async (siteId = null) => {
  const filter = {
    executionType: EXECUTION_TYPE.SCHEDULED,
    autoApproveTypes: { $exists: true, $not: { $size: 0 } },
  };
  if (siteId) filter.site = siteId;

  const settings = await PendingChangeSetting.find(filter);
  const results = {
    processedSites: 0,
    successCount: 0,
    failedCount: 0,
    errors: [],
  };

  for (const setting of settings) {
    results.processedSites += 1;
    const pendingChanges = await PendingChange.find({
      site: setting.site,
      type: { $in: setting.autoApproveTypes },
      status: PENDING_CHANGE_STATUS.PENDING,
    }).sort({ createdAt: 1 });

    for (const pc of pendingChanges) {
      try {
        await approvePendingChange(pc._id, setting.site, { isAutoApproved: true });
        results.successCount += 1;
      } catch (error) {
        results.failedCount += 1;
        results.errors.push({
          id: pc._id,
          error: error.message,
        });
        pc.autoApproveError = error.message;
        await pc.save();
        logger.error(`Scheduled auto-approval failed for pending change ${pc._id}: ${error.message}`);
      }
    }
  }

  return results;
};

/**
 * Process scheduled auto approvals matching a specific time (HH:mm)
 * @param {string} timeStr - "HH:mm"
 * @returns {Promise<Object>}
 */
const processScheduledAutoApproveForTime = async (timeStr) => {
  const settings = await PendingChangeSetting.find({
    executionType: EXECUTION_TYPE.SCHEDULED,
    scheduledTime: timeStr,
    autoApproveTypes: { $exists: true, $not: { $size: 0 } },
  });

  const results = {
    time: timeStr,
    processedSites: 0,
    successCount: 0,
    failedCount: 0,
    errors: [],
  };

  for (const setting of settings) {
    results.processedSites += 1;
    const pendingChanges = await PendingChange.find({
      site: setting.site,
      type: { $in: setting.autoApproveTypes },
      status: PENDING_CHANGE_STATUS.PENDING,
    }).sort({ createdAt: 1 });

    for (const pc of pendingChanges) {
      try {
        await approvePendingChange(pc._id, setting.site, { isAutoApproved: true });
        results.successCount += 1;
      } catch (error) {
        results.failedCount += 1;
        results.errors.push({
          id: pc._id,
          error: error.message,
        });
        pc.autoApproveError = error.message;
        await pc.save();
        logger.error(`Scheduled auto-approval at ${timeStr} failed for ${pc._id}: ${error.message}`);
      }
    }
  }

  return results;
};

module.exports = {
  getPendingChanges,
  getPendingChangesCount,
  approvePendingChange,
  approveAllPendingChanges,
  getPendingChangeSetting,
  updatePendingChangeSetting,
  createPendingChange,
  processScheduledAutoApprove,
  processScheduledAutoApproveForTime,
};
