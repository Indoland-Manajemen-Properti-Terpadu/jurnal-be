/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment');
const crypto = require('crypto');
const { SalePayment } = require('./salePayment.model');
const { PaymentMethod } = require('../paymentMethod/paymentMethod.model');
const { PENDING_CHANGE_TYPE } = require('../pendingChange/pendingChange.constant');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS } = require('../sale/sale.constant');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const settingService = require('../setting/setting.service');
const { PDF_COLOR } = require('../../constant/pdf');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE: SOURCE } = require('../journal/journal.source');
const MediasModule = require('../medias');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { roundMoney } = require('../../utils/money');
const { ON_PAYMENT, newLateFee, fingerprint } = require('./salePayment.recognition');
const { Contact } = require('../contact/contact.model');
const { Tag } = require('../tag/tag.model');
const { jakartaMonthRange } = require('./salePayment.summary');
const { startOfJakartaDay } = require('../saleQuote/saleQuote.logic');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { API_ACTOR } = require('../../constant/actor');
const {
  getItemPriority,
  splitPayment,
  findSaleItemIndex,
  validateItemAllocation,
  appliedAmount,
} = require('./salePayment.overpayment');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Split a partial payment across a sale's item balances by priority:
 * electricity, water, service charge, sinking fund, any other item, then the remaining late fee.
 * Each item is paid up to its unpaid amount before moving on to the next one.
 * @param {Object} sale
 * @param {number} amount
 * @param {number} precision
 * @returns {{ lateFeeAmount: number, items: Array<{ saleItemIndex: number, amount: number }> }}
 */
const autoAllocatePartialPayment = (sale, amount, precision = 2) => {
  const unpaidItems = sale.items
    .map((item, saleItemIndex) => ({
      saleItemIndex,
      priority: getItemPriority(item),
      unpaid: Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0)),
    }))
    .filter((it) => it.unpaid > 0)
    .sort((a, b) => a.priority - b.priority || a.saleItemIndex - b.saleItemIndex);

  let remaining = round(amount, precision);
  const items = [];
  unpaidItems.forEach((it) => {
    const allocated = Math.min(it.unpaid, remaining);
    if (allocated > 0) {
      items.push({ saleItemIndex: it.saleItemIndex, amount: allocated });
      remaining = round(remaining - allocated, precision);
    }
  });

  const remainingLateFee = Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0));
  const lateFeeAmount = round(Math.min(remainingLateFee, remaining), precision);
  remaining = round(remaining - lateFeeAmount, precision);

  if (remaining > 0) {
    // Nothing tracked per item (e.g. global adjustments only): put it on the first item
    items.push({ saleItemIndex: 0, amount: remaining });
  }

  return { lateFeeAmount, items };
};

/**
 * Payment line stored for an allocated sale item: its _id (always there) and the product external code
 * (proapps only, may be empty).
 */
const toPaymentItem = (sale) => (it) => {
  const saleItem = sale.items[it.saleItemIndex];
  return {
    saleItem: saleItem ? saleItem._id : null,
    productExternalCode: (saleItem && saleItem.product && saleItem.product.external_code) || null,
    amount: it.amount,
  };
};

/**
 * Apply a sale payment (journal + sale update) inside an existing session.
 * The caller owns the transaction.
 * @param {Object} data
 * @param {string|null} performedBy
 * @param {ClientSession} session
 * @returns {Promise<SalePayment>}
 */
const applySalePayment = async (input, performedBy, session) => {
  const data = { ...input, items: input.items?.map((item) => ({ ...item })) };
  const requestFingerprint = data.requestFingerprint || fingerprint(data);
  if (data.idempotencyKey) {
    const existing = await SalePayment.collection.findOne(
      { site: toObjectId(data.site, 'site'), idempotencyKey: data.idempotencyKey },
      { session }
    );
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) {
        throw new ApiError(httpStatus.CONFLICT, 'Idempotency key sudah dipakai untuk payload berbeda');
      }
      return SalePayment.hydrate(existing);
    }
  }
  if (
    data.previousPaymentKey &&
    !(await SalePayment.collection.findOne(
      { site: toObjectId(data.site, 'site'), idempotencyKey: data.previousPaymentKey },
      { session }
    ))
  ) {
    throw new ApiError(httpStatus.CONFLICT, 'Setujui pembayaran sebelumnya pada invoice ini terlebih dahulu');
  }
  // Get the sale
  let saleQuery;
  if (mongoose.Types.ObjectId.isValid(data.sale)) {
    saleQuery = { $or: [{ _id: data.sale }, { externalId: data.sale }], site: data.site };
  } else {
    saleQuery = { externalId: data.sale, site: data.site };
  }

  const sale = await Sale.findOne(saleQuery).session(session);

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }

  const onPayment = sale.lateFeeRecognitionMode === ON_PAYMENT;
  if (onPayment && (!data.idempotencyKey || !Array.isArray(data.items))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pembayaran monthly wajib menyertakan idempotencyKey dan rincian alokasi');
  }
  if (onPayment && performedBy !== API_ACTOR) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Pembayaran invoice ini dikelola melalui Proapps');
  }
  const precision = onPayment ? await settingService.getDecimalPrecision(data.site) : 2;
  const recognizedLateFeeAmount = newLateFee(sale, Number(data.lateFeeAmount || 0), precision);
  if (onPayment) {
    const sum = (data.items || []).reduce((total, item) => total + Number(item.amount), 0);
    if (roundMoney(sum + Number(data.lateFeeAmount || 0) - data.amount, precision) !== 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Total alokasi pokok dan denda harus sama dengan pembayaran');
    }
  }
  sale.lateFeeAmount = (sale.lateFeeAmount || 0) + recognizedLateFeeAmount;
  sale.finalAmount += recognizedLateFeeAmount;
  sale.remainingAmount += recognizedLateFeeAmount;
  if (sale.status === SALE_STATUS.PAID && recognizedLateFeeAmount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Sale is already fully paid');
  }
  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot make payment on a voided sale');
  }
  if (sale.status === SALE_STATUS.DRAFT) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot make payment on a draft sale. Send the sale first');
  }

  if (startOfJakartaDay(data.paymentDate) < startOfJakartaDay(sale.transactionDate)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal pembayaran tidak boleh sebelum tanggal faktur');
  }

  // Check period lock before allowing payment creation
  const lockedPeriod = await AccountingPeriod.findOne({
    site: toObjectId(data.site, 'site'),
    isActive: true,
    deleted: false,
    startDate: { $lte: moment(data.paymentDate).toDate() },
    endDate: { $gte: moment(data.paymentDate).toDate() },
  }).session(session);

  if (lockedPeriod) {
    const typeLabel = lockedPeriod.type === 'CLOSE' ? 'Tutup Buku' : 'Lock Period';
    throw new ApiError(
      httpStatus.FORBIDDEN,
      `Tanggal pembayaran ${moment(data.paymentDate).format('DD/MM/YYYY')} berada dalam periode "${
        lockedPeriod.name
      }" (${typeLabel}). Pembuatan pembayaran tidak diizinkan.`
    );
  }

  // Validate amount
  if (data.amount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount must be greater than 0');
  }
  // Amount above the remaining balance is allowed: it is journaled to the `sales_overpayment` mapping
  const { applied: appliedAmountValue, overpayment: overpaymentAmount } = splitPayment(data.amount, sale.remainingAmount);

  let overpaymentAccount = null;
  if (overpaymentAmount > 0) {
    const overpaymentMapping = await settingService.getAccountMappingByKey(data.site, 'sales_overpayment');
    if (!overpaymentMapping || !overpaymentMapping.account) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Pemetaan akun "Kelebihan Pembayaran Pelanggan" belum diatur (Pengaturan > Pemetaan Akun)'
      );
    }
    overpaymentAccount = overpaymentMapping.account._id || overpaymentMapping.account;
  }

  // Generate transaction number
  if (!data.transactionNumber) {
    try {
      data.transactionNumber = await settingService.generateNextNumber(data.site, 'invoice');
    } catch (err) {
      data.transactionNumber = `PAY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
  }

  // Upload attachments
  let attachments = [];
  if (data.attachments && data.attachments.length > 0) {
    if (typeof data.attachments[0] === 'string' || mongoose.Types.ObjectId.isValid(data.attachments[0])) {
      attachments = data.attachments;
    } else {
      const uploaded = await MediasModule.service.uploadFiles(data.attachments, data.site);
      attachments = uploaded.map((a) => a._id);
    }
  }

  // Fetch global AR mapping as fallback
  const globalArMapping = await settingService.getAccountMappingByKey(data.site, 'accounts_receivable');
  if (!globalArMapping || !globalArMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Usaha" not configured');
  }

  // Handle Payment Method overrides
  let debitAccount = data.depositAccount;
  let adminFee = 0;
  let feeAccount = null;

  if (data.paymentMethod) {
    let pmQuery;
    if (mongoose.Types.ObjectId.isValid(data.paymentMethod)) {
      pmQuery = {
        $or: [{ _id: data.paymentMethod }, { external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    } else {
      pmQuery = {
        $or: [{ external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    }
    const pm = await PaymentMethod.findOne(pmQuery).session(session);

    if (pm) {
      data.paymentMethod = pm._id; // Ensure it is stored as ObjectId
      if (pm.defaultAccount) {
        debitAccount = pm.defaultAccount._id || pm.defaultAccount;
      }
      if (pm.adminFee > 0) {
        adminFee = pm.adminFee;
        feeAccount = pm.feeAccount ? pm.feeAccount._id || pm.feeAccount : null;
      }
    } else {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment method not found');
    }
  }

  // Fallback if depositAccount is not provided in body and payment method has no default account
  if (!debitAccount) {
    const globalDepositMapping = await settingService.getAccountMappingByKey(data.site, 'default_deposit_account');
    if (globalDepositMapping && globalDepositMapping.account) {
      debitAccount = globalDepositMapping.account._id || globalDepositMapping.account;
    } else {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun penerimaan belum dipilih dan akun kas utama belum di-setting');
    }
  }

  // If feeAccount is still null but we have adminFee, fallback to global admin fee expense
  if (adminFee > 0 && !feeAccount) {
    const globalFeeMapping = await settingService.getAccountMappingByKey(data.site, 'admin_fee_expense');
    if (globalFeeMapping && globalFeeMapping.account) {
      feeAccount = globalFeeMapping.account._id || globalFeeMapping.account;
    } else {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping for Admin Fee Expense not configured');
    }
  }

  // Calculate actual amount received in bank
  const amountReceived = data.amount - adminFee;
  if (amountReceived < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount cannot be less than admin fee');
  }

  // Build journal transaction details
  const transactionDetail = [];

  // Debit: deposit account (bank/cash)
  if (amountReceived > 0) {
    transactionDetail.push({
      account: debitAccount,
      description: `Penerimaan pembayaran ${sale.transactionNumber}`,
      debit: amountReceived,
      credit: 0,
    });
  }

  // Debit: admin fee expense
  if (adminFee > 0) {
    transactionDetail.push({
      account: feeAccount,
      description: `Biaya admin pembayaran ${sale.transactionNumber}`,
      debit: adminFee,
      credit: 0,
    });
  }

  // 1. Determine allocation logic (Full vs Partial Payment)
  let allocatedLateFee = 0;
  const itemsToPay = []; // { saleItemIndex, amount, accountReceivable }
  let isPartialPayment = data.amount < sale.remainingAmount;

  // Safety check: if amount > remaining, treat as full (should be blocked by validation above though)
  if (data.amount >= sale.remainingAmount) {
    isPartialPayment = false;
  }

  if (isPartialPayment && data.autoAllocate && (!data.items || data.items.length === 0)) {
    const generalSetting = await settingService.getGeneralSetting(data.site);
    const allocation = autoAllocatePartialPayment(sale, data.amount, generalSetting.decimalPrecision ?? 2);

    allocatedLateFee = allocation.lateFeeAmount;
    allocation.items.forEach((it) => {
      const saleItem = sale.items[it.saleItemIndex];
      itemsToPay.push({
        saleItemIndex: it.saleItemIndex,
        amount: it.amount,
        accountReceivable:
          (saleItem && saleItem.accountReceivable) || globalArMapping.account._id || globalArMapping.account,
      });
    });

    data.items = itemsToPay.map(toPaymentItem(sale));
    data.lateFeeAmount = allocatedLateFee;
  } else if (isPartialPayment || onPayment) {
    if ((!data.items || data.items.length === 0) && !(data.lateFeeAmount > 0)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Produk yang dibayar harus dipilih untuk pembayaran parsial');
    }

    allocatedLateFee = data.lateFeeAmount || 0;
    data.items = data.items || [];
    const sumItems = data.items.reduce((acc, item) => acc + item.amount, 0);

    // Validate total amount
    if (Math.abs(data.amount - (sumItems + allocatedLateFee)) > 0.01) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Total pembayaran harus sama dengan jumlah produk dan denda yang dipilih');
    }

    // Map frontend items to sale.items
    for (const reqItem of data.items) {
      // Find the sale item by its own id, or by product external code (proapps)
      const saleItemIndex = findSaleItemIndex(sale, reqItem);

      if (saleItemIndex === -1) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Produk ${reqItem.saleItem || reqItem.productExternalCode} tidak ditemukan di invoice ini`
        );
      }

      const saleItem = sale.items[saleItemIndex];

      itemsToPay.push({
        saleItemIndex,
        amount: reqItem.amount,
        accountReceivable: saleItem.accountReceivable || globalArMapping.account._id || globalArMapping.account,
      });
    }

    const remainingLateFee = (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0);
    if (allocatedLateFee > remainingLateFee) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pembayaran denda melebihi sisa tagihan denda');
    }

    const allocationError = validateItemAllocation(sale, data.items);
    if (allocationError) {
      throw new ApiError(httpStatus.BAD_REQUEST, allocationError);
    }
  } else {
    // Full payment logic (Pay all remaining balances proportionally).
    // Only the part up to the remaining balance is allocated; any excess goes to the overpayment account.
    allocatedLateFee = (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0);
    const amountForBase = appliedAmountValue - allocatedLateFee;

    let totalSaleAR = 0;
    sale.items.forEach((item) => {
      totalSaleAR += (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
    });

    if (amountForBase > 0) {
      if (totalSaleAR === 0) {
        // Fallback if totalSaleAR is 0 (e.g. custom items with 0 price but global adjustments)
        itemsToPay.push({
          saleItemIndex: 0,
          amount: amountForBase,
          accountReceivable: globalArMapping.account._id || globalArMapping.account,
        });
      } else {
        let remainingCreditToAllocate = amountForBase;
        for (let i = 0; i < sale.items.length; i++) {
          const item = sale.items[i];
          const itemBaseAmount = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);

          let allocatedCredit = 0;
          if (i === sale.items.length - 1) {
            allocatedCredit = remainingCreditToAllocate;
          } else {
            allocatedCredit = Math.round((itemBaseAmount / totalSaleAR) * amountForBase);
            remainingCreditToAllocate -= allocatedCredit;
          }

          if (allocatedCredit > 0) {
            itemsToPay.push({
              saleItemIndex: i,
              amount: allocatedCredit,
              accountReceivable: item.accountReceivable || globalArMapping.account._id || globalArMapping.account,
            });
          }
        }
      }
    }

    // Update data.items for Full Payment so it's saved correctly
    data.items = itemsToPay.map(toPaymentItem(sale));
    data.lateFeeAmount = allocatedLateFee;
  }

  // 2. Late Fee AR Allocation
  if (allocatedLateFee > 0) {
    const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(data.site, 'late_fee_receivable');
    if (!lateFeeReceivableMapping || !lateFeeReceivableMapping.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Denda" (late_fee_receivable) not configured');
    }
    transactionDetail.push({
      account: lateFeeReceivableMapping.account._id || lateFeeReceivableMapping.account,
      description: `Pembayaran piutang denda ${sale.transactionNumber}`,
      debit: 0,
      credit: allocatedLateFee,
    });
  }

  // 3. Product AR Allocation
  if (itemsToPay.length > 0) {
    const creditAllocations = {};

    for (const item of itemsToPay) {
      const accountIdStr = item.accountReceivable.toString();
      if (!creditAllocations[accountIdStr]) {
        creditAllocations[accountIdStr] = 0;
      }
      creditAllocations[accountIdStr] += item.amount;
    }

    for (const [accountIdStr, allocatedCredit] of Object.entries(creditAllocations)) {
      transactionDetail.push({
        account: accountIdStr,
        description: `Pembayaran piutang produk ${sale.transactionNumber}`,
        debit: 0,
        credit: allocatedCredit,
      });
    }
  }

  // 4. Overpayment: excess over the invoice is a liability to the customer
  if (overpaymentAmount > 0) {
    transactionDetail.push({
      account: overpaymentAccount,
      description: `Kelebihan pembayaran ${sale.transactionNumber}`,
      debit: 0,
      credit: overpaymentAmount,
    });
  }

  let lateFeeRecognitionJournal = null;
  if (recognizedLateFeeAmount > 0) {
    const receivable = await settingService.getAccountMappingByKey(data.site, 'late_fee_receivable');
    const revenue = await settingService.getAccountMappingByKey(data.site, 'late_fee_revenue');
    if (!receivable?.account || !revenue?.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mapping piutang dan pendapatan denda belum lengkap');
    }
    const recognition = await journalService.createJournalTransaction(
      {
        site: data.site,
        transactionDate: data.paymentDate,
        sourceType: SOURCE.SALE_PAYMENT,
        sourceId: sale._id,
        notes: `Pengakuan denda saat pembayaran ${sale.transactionNumber}`,
        transactionDetail: [
          { account: receivable.account, debit: recognizedLateFeeAmount, credit: 0 },
          { account: revenue.account, debit: 0, credit: recognizedLateFeeAmount },
        ],
      },
      session,
      performedBy
    );
    lateFeeRecognitionJournal = recognition._id;
  }

  // Generate journal transaction number
  const journalTrxNumber = await journalService.generateTransactionNumber(data.site);

  const effectivePerformedBy = performedBy || (data.isApiToken ? API_ACTOR : null);

  // Create journal transaction
  const journalTrx = await journalService.createJournalTransaction(
    {
      transactionNumber: journalTrxNumber,
      transactionDate: data.paymentDate,
      transactionType: 'DEFAULT',
      transactionDetail,
      notes: `Penerimaan pembayaran penjualan ${sale.transactionNumber}`,
      sourceType: SOURCE.SALE_PAYMENT,
      sourceId: sale._id,
      site: data.site,
    },
    session,
    effectivePerformedBy
  );

  const paymentData = {
    ...data,
    sale: sale._id,
    depositAccount: debitAccount,
    paymentMethod: data.paymentMethod || null,
    attachments,
    overpaymentAmount,
    journalTransaction: journalTrx._id,
    recognizedLateFeeAmount,
    lateFeeRecognitionJournal,
    requestFingerprint,
  };

  const [salePayment] = await SalePayment.create([paymentData], { session });

  // Update sale payment tracking (only the applied part; the excess is not part of the invoice)
  sale.paidAmount += appliedAmountValue;
  sale.remainingAmount = sale.finalAmount - sale.paidAmount;
  sale.lateFeePaidAmount = (sale.lateFeePaidAmount || 0) + allocatedLateFee;

  for (const item of itemsToPay) {
    if (sale.items[item.saleItemIndex]) {
      sale.items[item.saleItemIndex].paidAmount = (sale.items[item.saleItemIndex].paidAmount || 0) + item.amount;
    }
  }

  if (sale.remainingAmount <= 0) {
    sale.status = SALE_STATUS.PAID;
    sale.remainingAmount = 0;
  } else {
    sale.status = SALE_STATUS.PARTIAL_PAID;
  }

  await sale.save({ session });

  return salePayment;
};

/**
 * Create a sale payment and auto-create journal entry
 * @param {Object} data
 * @param {string|null} performedBy
 * @returns {Promise<SalePayment>}
 */
const createSalePayment = async (data, performedBy = null) => {
  const session = await mongoose.startSession();
  try {
    let payment;
    await session.withTransaction(async () => {
      payment = await applySalePayment(data, performedBy, session);
    });
    return payment;
  } finally {
    await session.endSession();
  }
};

/**
 * Create a sale payment via pending changes workflow
 * @param {Object} data
 * @returns {Promise<PendingChange>}
 */
const createExternalSalePayment = async (input) => {
  const data = { ...input, requestFingerprint: fingerprint(input) };
  if (data.idempotencyKey) {
    // eslint-disable-next-line global-require
    const { PendingChange } = require('../pendingChange/pendingChange.model');
    const existing = await PendingChange.findOne({
      site: data.site,
      type: PENDING_CHANGE_TYPE.SALE_PAYMENT,
      'payload.idempotencyKey': data.idempotencyKey,
    });
    if (existing) {
      if (existing.payload.requestFingerprint !== data.requestFingerprint) {
        throw new ApiError(httpStatus.CONFLICT, 'Idempotency key sudah dipakai untuk payload berbeda');
      }
      return existing;
    }
  }
  // Get the sale
  let saleQuery;
  if (mongoose.Types.ObjectId.isValid(data.sale)) {
    saleQuery = { $or: [{ _id: data.sale }, { externalId: data.sale }], site: data.site };
  } else {
    saleQuery = { externalId: data.sale, site: data.site };
  }

  const sale = await Sale.findOne(saleQuery);

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }

  if (sale.lateFeeRecognitionMode === ON_PAYMENT && !data.idempotencyKey) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'idempotencyKey wajib untuk pembayaran monthly');
  }
  if (sale.status === SALE_STATUS.PAID && !(sale.lateFeeRecognitionMode === ON_PAYMENT && data.lateFeeAmount > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Sale is already fully paid');
  }
  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot make payment on a voided sale');
  }
  if (sale.status === SALE_STATUS.DRAFT) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot make payment on a draft sale. Send the sale first');
  }

  // Validate payment method
  if (data.paymentMethod) {
    let pmQuery;
    if (mongoose.Types.ObjectId.isValid(data.paymentMethod)) {
      pmQuery = {
        $or: [{ _id: data.paymentMethod }, { external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    } else {
      pmQuery = {
        $or: [{ external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    }
    const pm = await PaymentMethod.findOne(pmQuery);

    if (pm) {
      data.paymentMethod = pm._id; // Ensure it is stored as ObjectId
    } else {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment method not found');
    }
  }

  // Validate amount
  const generalSetting = await settingService.getGeneralSetting(data.site);
  const precision = generalSetting.decimalPrecision ?? 2;
  data.amount = round(data.amount, precision);

  if (data.amount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount must be greater than 0');
  }

  // Generate transaction number
  if (!data.transactionNumber) {
    try {
      data.transactionNumber = await settingService.generateNextNumber(data.site, 'invoice');
    } catch (err) {
      data.transactionNumber = `PAY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
  }

  // Upload attachments now so they don't have to be uploaded during approval
  let attachmentIds = [];
  if (data.attachments && data.attachments.length > 0) {
    const uploadedAttachments = await MediasModule.service.uploadFiles(data.attachments, data.site);
    attachmentIds = uploadedAttachments.map((a) => a._id);
  }

  // Create pending change
  const payload = {
    ...data,
    sale: sale._id,
    attachments: attachmentIds,
  };

  // eslint-disable-next-line global-require
  const pendingChangeService = require('../pendingChange/pendingChange.service');
  const pendingChange = await pendingChangeService.createPendingChange({
    site: data.site,
    type: PENDING_CHANGE_TYPE.SALE_PAYMENT,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes: payload.memo || 'Pembayaran Penjualan',
    payload,
  });

  logger.info(`External sale payment requested: ${data.transactionNumber} for Sale ${sale.transactionNumber}`);

  return pendingChange;
};

/**
 * Request a payment that is allocated across several sales (oldest first) via pending changes workflow
 * @param {Object} data
 * @returns {Promise<PendingChange>}
 */
const createExternalSaleAllocationPayment = async (input) => {
  const data = { ...input, requestFingerprint: fingerprint(input) };
  // eslint-disable-next-line global-require
  const { PendingChange } = require('../pendingChange/pendingChange.model');

  const existing = await PendingChange.findOne({
    site: data.site,
    type: PENDING_CHANGE_TYPE.SALE_PAYMENT_ALLOCATION,
    'payload.idempotencyKey': data.idempotencyKey,
  });
  if (existing) {
    if (existing.payload.requestFingerprint && existing.payload.requestFingerprint !== data.requestFingerprint) {
      throw new ApiError(httpStatus.CONFLICT, 'Idempotency key sudah dipakai untuk payload berbeda');
    }
    logger.info(`Sale payment allocation already requested for idempotencyKey ${data.idempotencyKey}`);
    return existing;
  }

  const saleExternalIds = (data.allocations ? data.allocations.map((entry) => entry.sale) : data.sales).map(String);
  if (
    data.allocations &&
    roundMoney(data.allocations.reduce((sum, entry) => sum + entry.amount, 0) - data.amount, 4) !== 0
  ) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Total alokasi invoice harus sama dengan nominal pembayaran');
  }
  const sales = await Sale.find({ externalId: { $in: saleExternalIds }, site: data.site }).select('externalId status');
  const foundIds = new Set(sales.map((s) => s.externalId));
  const missing = saleExternalIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale not found: ${missing.join(', ')}`);
  }

  // Validate payment method
  if (data.paymentMethod) {
    let pmQuery;
    if (mongoose.Types.ObjectId.isValid(data.paymentMethod)) {
      pmQuery = {
        $or: [{ _id: data.paymentMethod }, { external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    } else {
      pmQuery = {
        $or: [{ external_id: data.paymentMethod }, { externalId: data.paymentMethod }],
        site: data.site,
      };
    }
    const pm = await PaymentMethod.findOne(pmQuery);

    if (pm) {
      data.paymentMethod = pm._id; // Ensure it is stored as ObjectId
    } else {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment method not found');
    }
  }

  const generalSetting = await settingService.getGeneralSetting(data.site);
  const precision = generalSetting.decimalPrecision ?? 2;
  data.amount = round(data.amount, precision);

  if (data.amount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount must be greater than 0');
  }

  const payload = {
    sales: saleExternalIds,
    allocations: data.allocations,
    requestFingerprint: data.requestFingerprint,
    amount: data.amount,
    paymentMethod: data.paymentMethod || null,
    paymentDate: data.paymentDate,
    memo: data.memo || null,
    idempotencyKey: data.idempotencyKey,
  };

  // eslint-disable-next-line global-require
  const pendingChangeService = require('../pendingChange/pendingChange.service');
  const pendingChange = await pendingChangeService.createPendingChange({
    site: data.site,
    type: PENDING_CHANGE_TYPE.SALE_PAYMENT_ALLOCATION,
    referenceModel: 'Sale',
    referenceId: null,
    notes: payload.memo || 'Alokasi Pembayaran Penjualan',
    payload,
  });

  logger.info(`External sale payment allocation requested: ${data.idempotencyKey} across ${saleExternalIds.length} sale(s)`);

  return pendingChange;
};

/**
 * Get all payments for a sale
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Array<SalePayment>>}
 */
const getPaymentsBySale = async (saleId, siteId) => {
  let query;
  if (mongoose.Types.ObjectId.isValid(saleId)) {
    query = {
      $or: [{ _id: saleId }, { externalId: saleId }],
      site: toObjectId(siteId, 'siteId'),
    };
  } else {
    query = {
      externalId: saleId,
      site: toObjectId(siteId, 'siteId'),
    };
  }

  const sale = await Sale.findOne(query).select('_id');
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }

  const payments = await SalePayment.find({
    sale: sale._id,
    site: toObjectId(siteId, 'siteId'),
  }).sort({ paymentDate: -1 });
  return payments;
};

/**
 * Get sale payment by id
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<SalePayment>}
 */
const getSalePaymentById = async (paymentId, siteId) => {
  const payment = await SalePayment.findOne({
    _id: toObjectId(paymentId, 'paymentId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!payment) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale payment not found');
  }
  return payment;
};

/**
 * Delete sale payment (reverses journal + updates sale)
 * @param {string} paymentId
 * @param {string} siteId
 * @param {string|null} performedBy
 * @returns {Promise<SalePayment>}
 */
const deleteSalePayment = async (paymentId, siteId, performedBy = null, reason = null) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const payment = await SalePayment.findOne({
      _id: toObjectId(paymentId, 'paymentId'),
      site: toObjectId(siteId, 'siteId'),
    }).session(session);

    if (!payment) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Sale payment not found');
    }

    // Check period lock before allowing delete
    const lockedPeriod = await AccountingPeriod.findOne({
      site: toObjectId(siteId, 'siteId'),
      isActive: true,
      deleted: false,
      startDate: { $lte: moment(payment.paymentDate).toDate() },
      endDate: { $gte: moment(payment.paymentDate).toDate() },
    }).session(session);

    if (lockedPeriod) {
      const typeLabel = lockedPeriod.type === 'CLOSE' ? 'Tutup Buku' : 'Lock Period';
      throw new ApiError(
        httpStatus.FORBIDDEN,
        `Tanggal pembayaran ${moment(payment.paymentDate).format('DD/MM/YYYY')} berada dalam periode "${
          lockedPeriod.name
        }" (${typeLabel}). Pembatalan pembayaran tidak diizinkan.`
      );
    }

    // Reverse journal entry within database session
    if (payment.journalTransaction) {
      const journalId = payment.journalTransaction._id || payment.journalTransaction;
      await journalService.voidJournalTransaction(journalId, performedBy, {
        session,
        bypassSourceBlock: true,
        reason,
      });
    }

    if (payment.lateFeeRecognitionJournal) {
      await journalService.voidJournalTransaction(
        payment.lateFeeRecognitionJournal._id || payment.lateFeeRecognitionJournal,
        performedBy,
        { session, bypassSourceBlock: true, reason }
      );
    }

    // Update sale
    const sale = await Sale.findById(payment.sale._id || payment.sale).session(session);
    if (sale) {
      sale.lateFeeAmount -= payment.recognizedLateFeeAmount || 0;
      sale.finalAmount -= payment.recognizedLateFeeAmount || 0;
      sale.paidAmount -= appliedAmount(payment);
      sale.remainingAmount = sale.finalAmount - sale.paidAmount;
      sale.lateFeePaidAmount = (sale.lateFeePaidAmount || 0) - (payment.lateFeeAmount || 0);

      if (payment.items && payment.items.length > 0) {
        // Need to populate product for items to match external_code
        await sale.populate('items.product');
        for (const paymentItem of payment.items) {
          const saleItem = sale.items[findSaleItemIndex(sale, paymentItem)];
          if (saleItem) {
            saleItem.paidAmount = (saleItem.paidAmount || 0) - paymentItem.amount;
          }
        }
      }

      if (sale.paidAmount <= 0) {
        sale.paidAmount = 0;
        sale.remainingAmount = sale.finalAmount;
        const isOverdue = sale.dueDate && moment(sale.dueDate).isBefore(moment(), 'day');
        sale.status = isOverdue ? SALE_STATUS.OVERDUE : SALE_STATUS.SENT;
      } else {
        sale.status = sale.remainingAmount <= 0 ? SALE_STATUS.PAID : SALE_STATUS.PARTIAL_PAID;
      }
      await sale.save({ session });
    }

    payment.deletionReason = reason || payment.deletionReason || null;
    await payment.save({ session });
    await payment.delete({ session });

    await session.commitTransaction();
    logger.info(`Sale payment deleted: ${payment.transactionNumber}`, {
      id: payment._id,
      saleId: sale ? sale._id : null,
      amount: payment.amount,
      reason: payment.deletionReason,
      performedBy,
    });
    return payment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Delete latest sale payment for a sale identified by externalId or saleId
 * @param {string} externalId
 * @param {string} siteId
 * @param {string|null} performedBy
 * @returns {Promise<SalePayment>}
 */
const deleteLatestPaymentByExternalSaleId = async (externalId, siteId, performedBy = null) => {
  let query;
  if (mongoose.Types.ObjectId.isValid(externalId)) {
    query = {
      $or: [{ externalId }, { _id: externalId }],
      site: toObjectId(siteId, 'siteId'),
    };
  } else {
    query = {
      externalId,
      site: toObjectId(siteId, 'siteId'),
    };
  }

  const sale = await Sale.findOne(query).select('_id transactionNumber');
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
  }

  const latestPayment = await SalePayment.findOne({
    sale: sale._id,
    site: toObjectId(siteId, 'siteId'),
  }).sort({ paymentDate: -1, createdAt: -1 });

  if (!latestPayment) {
    throw new ApiError(httpStatus.NOT_FOUND, `No payment found for sale with externalId ${externalId}`);
  }

  return deleteSalePayment(latestPayment._id, siteId, performedBy);
};

/**
 * Generate receipt HTML
 * @param {Object} payment
 * @returns {string}
 */
const generateReceiptHtml = (payment) => {
  const sale = payment.sale || {};
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Kwitansi ${payment.transactionNumber}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; color: #333; margin: 30px; }
    h1 { color: ${PDF_COLOR}; font-size: 22px; }
    .info { margin: 10px 0; }
    .info strong { display: inline-block; width: 180px; }
    .amount-box { border: 2px solid ${PDF_COLOR}; padding: 15px; margin: 20px 0; text-align: center; }
    .amount-box .label { font-size: 14px; color: #666; }
    .amount-box .value { font-size: 24px; font-weight: bold; color: ${PDF_COLOR}; }
    .footer { margin-top: 50px; }
    .signature { margin-top: 60px; display: flex; justify-content: space-between; }
    .signature div { text-align: center; width: 200px; }
    .signature .line { border-top: 1px solid #333; margin-top: 60px; padding-top: 5px; }
  </style>
</head>
<body>
  <h1>KWITANSI</h1>
  <div class="info"><strong>No Kwitansi:</strong> ${payment.transactionNumber}</div>
  <div class="info"><strong>Tanggal Pembayaran:</strong> ${moment(payment.paymentDate).format('DD/MM/YYYY')}</div>
  <div class="info"><strong>No Penjualan:</strong> ${sale.transactionNumber || '-'}</div>
  <div class="info"><strong>Pelanggan:</strong> ${sale.customer ? sale.customer.displayName : '-'}</div>
  <div class="info"><strong>Cara Pembayaran:</strong> ${payment.paymentMethod ? payment.paymentMethod.name : '-'}</div>
  <div class="info"><strong>Setor Ke:</strong> ${payment.depositAccount ? payment.depositAccount.name : '-'}</div>

  <div class="amount-box">
    <div class="label">Jumlah Pembayaran</div>
    <div class="value">Rp ${payment.amount.toLocaleString('id-ID')}</div>
  </div>

  ${payment.memo ? `<div class="info"><strong>Memo:</strong> ${payment.memo}</div>` : ''}

  <div class="signature">
    <div><div class="line">Penerima</div></div>
    <div><div class="line">Pembayar</div></div>
  </div>
</body>
</html>`;
};

/**
 * Print receipt to PDF
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<Buffer>}
 */
const printReceiptToPdf = async (paymentId, siteId) => {
  const payment = await getSalePaymentById(paymentId, siteId);
  const html = generateReceiptHtml(payment);

  try {
    return await htmlToPdf(html);
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to generate receipt PDF');
  }
};

/**
 * Get all sale payments with filter, search, pagination
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getSalePayments = async (
  siteId,
  {
    page = 1,
    limit = 10,
    search,
    sale,
    customer,
    paymentMethod,
    depositAccount,
    hasOverpayment,
    startDate,
    endDate,
    sortBy = 'paymentDate',
    sortOrder = 'desc',
  } = {}
) => {
  const filter = {
    site: toObjectId(siteId, 'siteId'),
    deleted: false,
  };

  if (sale) {
    if (mongoose.Types.ObjectId.isValid(sale)) {
      filter.sale = toObjectId(sale, 'sale');
    } else {
      const foundSale = await Sale.findOne({
        $or: [{ externalId: sale }, { transactionNumber: sale }],
        site: filter.site,
      }).select('_id');
      if (foundSale) {
        filter.sale = foundSale._id;
      } else {
        return {
          data: [],
          pagination: {
            total: 0,
            page: Number(page),
            limit: Number(limit),
            totalPages: 0,
          },
        };
      }
    }
  }

  if (customer) {
    const customerSales = await Sale.find({
      customer: toObjectId(customer, 'customer'),
      site: filter.site,
    }).select('_id');
    const saleIds = customerSales.map((s) => s._id);

    if (filter.sale) {
      const saleIdStr = filter.sale.toString();
      if (!saleIds.some((id) => id.toString() === saleIdStr)) {
        return {
          data: [],
          pagination: {
            total: 0,
            page: Number(page),
            limit: Number(limit),
            totalPages: 0,
          },
        };
      }
    } else {
      filter.sale = { $in: saleIds };
    }
  }

  if (paymentMethod) {
    if (mongoose.Types.ObjectId.isValid(paymentMethod)) {
      filter.paymentMethod = toObjectId(paymentMethod, 'paymentMethod');
    } else {
      const pm = await PaymentMethod.findOne({
        $or: [{ external_id: paymentMethod }, { externalId: paymentMethod }, { name: paymentMethod }],
        site: filter.site,
      }).select('_id');
      if (pm) {
        filter.paymentMethod = pm._id;
      } else {
        filter.paymentMethod = null;
      }
    }
  }

  if (depositAccount) {
    filter.depositAccount = toObjectId(depositAccount, 'depositAccount');
  }

  if (hasOverpayment === true || hasOverpayment === 'true') {
    filter.overpaymentAmount = { $gt: 0 };
  } else if (hasOverpayment === false || hasOverpayment === 'false') {
    filter.overpaymentAmount = { $not: { $gt: 0 } };
  }

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    // an invoice number, the customer's name, a payment number, a memo or a tag name
    const [customers, tags] = await Promise.all([
      Contact.find({
        site: filter.site,
        $or: [
          { displayName: { $regex: escapedSearch, $options: 'i' } },
          { companyName: { $regex: escapedSearch, $options: 'i' } },
        ],
      }).select('_id'),
      Tag.find({ site: filter.site, name: { $regex: escapedSearch, $options: 'i' } }).select('_id'),
    ]);
    const matchedSales = await Sale.find({
      site: filter.site,
      $or: [
        { transactionNumber: { $regex: escapedSearch, $options: 'i' } },
        { externalId: { $regex: escapedSearch, $options: 'i' } },
        ...(customers.length > 0 ? [{ customer: { $in: customers.map((c) => c._id) } }] : []),
      ],
    }).select('_id');
    const matchedSaleIds = matchedSales.map((s) => s._id);

    const searchConditions = [
      { transactionNumber: { $regex: escapedSearch, $options: 'i' } },
      { memo: { $regex: escapedSearch, $options: 'i' } },
    ];

    if (matchedSaleIds.length > 0) {
      searchConditions.push({ sale: { $in: matchedSaleIds } });
    }
    if (tags.length > 0) {
      searchConditions.push({ tags: { $in: tags.map((t) => t._id) } });
    }

    filter.$or = searchConditions;
  }

  if (!search && (startDate || endDate)) {
    filter.paymentDate = {};
    if (startDate) filter.paymentDate.$gte = moment(startDate).startOf('day').toDate();
    if (endDate) filter.paymentDate.$lte = moment(endDate).endOf('day').toDate();
  }

  const ALLOWED_SORT = ['createdAt', 'paymentDate', 'transactionNumber', 'amount', 'dueDate', 'overpaymentAmount'];
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : 'paymentDate';
  const sort = {
    [safeSortBy]: sortOrder === 'asc' ? 1 : -1,
  };
  const skip = (Number(page) - 1) * Number(limit);

  const [data, total] = await Promise.all([
    SalePayment.find(filter).sort(sort).skip(skip).limit(Number(limit)),
    SalePayment.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
    },
  };
};

/**
 * Figures of the incoming payments page: received this month (Jakarta calendar month), received in total, and the PPh
 * customers withheld, which needs a withholding slip (bukti potong). The PPh is counted once per invoice that has a
 * payment, from the invoice's `withholdingAmount` (a payment does not carry its own).
 * @param {string} siteId
 * @returns {Promise<{thisMonth: {amount: number, count: number, monthStart: Date}, total: {amount: number, count: number},
 *   withholding: number, precision: number}>}
 */
const getSalePaymentSummary = async (siteId, { startDate, endDate, period } = {}) => {
  const site = toObjectId(siteId, 'siteId');
  const base = { site, deleted: false };
  const monthRange = jakartaMonthRange();
  const start = startDate ? moment(startDate).startOf('day').toDate() : monthRange.start;
  const end = endDate ? moment(endDate).endOf('day').toDate() : monthRange.end;
  const selected = period === 'all' ? base : { ...base, paymentDate: { $gte: start, $lte: end } };
  const totals = async (match) => {
    const [row] = await SalePayment.aggregate([
      { $match: match },
      { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);
    return { amount: row ? row.amount : 0, count: row ? row.count : 0 };
  };
  const [all, month, paidSaleIds, precision] = await Promise.all([
    totals(selected),
    totals(selected),
    SalePayment.distinct('sale', selected),
    settingService.getDecimalPrecision(siteId),
  ]);
  let withholding = 0;
  if (paidSaleIds.length > 0) {
    const [row] = await Sale.aggregate([
      { $match: { _id: { $in: paidSaleIds }, status: { $ne: SALE_STATUS.VOID }, deleted: { $ne: true } } },
      { $group: { _id: null, amount: { $sum: '$withholdingAmount' } } },
    ]);
    withholding = row ? row.amount : 0;
  }
  return {
    thisMonth: { amount: roundMoney(month.amount, precision), count: month.count, monthStart: start },
    total: { amount: roundMoney(all.amount, precision), count: all.count },
    withholding: roundMoney(withholding, precision),
    precision,
  };
};

/**
 * Get journal transaction for a sale payment
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<Object>}
 */
const getSalePaymentJournal = async (paymentId, siteId) => {
  const payment = await getSalePaymentById(paymentId, siteId);
  if (!payment.journalTransaction) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Journal transaction not found for this sale payment');
  }
  return payment.journalTransaction;
};

module.exports = {
  applySalePayment,
  createSalePayment,
  createExternalSalePayment,
  createExternalSaleAllocationPayment,
  getSalePayments,
  getPaymentsBySale,
  getSalePaymentSummary,
  getSalePaymentById,
  getSalePaymentJournal,
  deleteSalePayment,
  deleteLatestPaymentByExternalSaleId,
  printReceiptToPdf,
  generateReceiptHtml,
};
