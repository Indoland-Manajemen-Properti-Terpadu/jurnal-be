/* eslint-disable prettier/prettier */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');

const moment = require('moment');
const crypto = require('crypto');
const { receivableSummaryView } = require('../agingReport/agingReport.workbench');
const { dateBounds, daysPastDue } = require('./sale.receivables.calc');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const {
  Sale
} = require('./sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const {
  Tax
} = require('../tax/tax.model');
const {
  Product
} = require('../product/product.model');
const {
  Contact
} = require('../contact/contact.model');
const { Account } = require('../account/account.model');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { assertActivePaymentTerm } = require('../paymentTerm/paymentTerm.guard');
const { PendingChange } = require('../pendingChange/pendingChange.model');
const { PENDING_CHANGE_TYPE, PENDING_CHANGE_STATUS } = require('../pendingChange/pendingChange.constant');
const pendingChangeService = require('../pendingChange/pendingChange.service');
const settingService = require('../setting/setting.service');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE: SOURCE } = require('../journal/journal.source');
const MediasModule = require('../medias');
const ApiError = require('../../utils/ApiError');
const { API_ACTOR } = require('../../constant/actor');
const logger = require('../../config/logger');
const config = require('../../config/config');
const { round } = require('../../utils/math');
const {
  SALE_STATUS,
  SALE_ADJUSTMENT_TYPE,
} = require('./sale.constant');
const { generateInvoiceHtml } = require('./sale.invoice');
const { salesPdfOptions } = require('./sale.documentPdf');
const companyProfileService = require('../companyProfile/companyProfile.service');
const { hasPostedReturn, changesAmounts, RETURN_BLOCKED_MESSAGE } = require('../saleReturn/saleReturn.logic');
const { describeEmailError } = require('./sale.email');
const { computeSaleTotals, buildSaleItemJournalLines } = require('./sale.calc');
const { itemsMissingAccounts, missingAccountsMessage } = require('./sale.accounts');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { forbiddenTaxAccountMessage } = require('../tax/tax.rules');
const { rateSaleItems } = require('./sale.taxes');
const {
  SALE_DISPLAY_STATUS,
  SALE_FILTER_ONLY_STATUS,
  buildDisplayStatusFilter,
  buildPaymentStatusFilter,
  buildTransactionDateFilter,
} = require('./sale.status');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Backend calculation — recalculates all totals from items to ensure consistency
 * @param {Object} data - Sale input data
 * @param {string} siteId - Site ID for setting fetching
 * @returns {Object} - Calculated totals
 */
const calculateSaleTotals = async (data, siteId) => {
  const {
    items,
    isPriceIncludeTax,
    discountType,
    discountValue,
    withholdingType,
    withholdingValue
  } = data;

  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;

  const configured = await rateSaleItems(items, siteId);
  if (configured && configured.some((item) => item.taxes?.some((tax) => tax.effect === 'deduct')) && withholdingValue > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak pemotong sudah dipilih per baris; hapus potongan PPh di level faktur');
  }
  const rated = [];
  for (const item of configured || items) {
    let taxRate = 0;
    if (item.tax && !Array.isArray(item.taxes)) {
      const tax = await Tax.findById(item.tax);
      if (tax) taxRate = tax.rate / 100;
    }
    rated.push({ quantity: Number(item.quantity), unitPrice: Number(item.unitPrice), taxRate, ...(Array.isArray(item.taxes) && { taxes: item.taxes }) });
  }

  // Discount, PPN and withholding follow the order documented in sale.calc.js (PPN on the DPP after discount)
  const result = computeSaleTotals({
    items: rated,
    isPriceIncludeTax,
    discountType,
    discountValue,
    withholdingType,
    withholdingValue,
    precision,
  });

  const calculatedItems = items.map((item, index) => ({
    ...item,
    quantity: rated[index].quantity,
    unitPrice: rated[index].unitPrice,
    ...result.items[index],
    adjustedAmount: item.adjustedAmount || 0,
  }));

  return {
    items: calculatedItems,
    subtotal: result.subtotal,
    taxAmount: result.taxAmount,
    discountAmount: result.discountAmount,
    total: result.total,
    withholdingAmount: result.withholdingAmount,
    taxBreakdown: result.taxBreakdown,
    finalAmount: result.finalAmount,
    remainingAmount: result.finalAmount,
    adjustedAmount: typeof data.adjustedAmount === 'number' ? data.adjustedAmount : 0,
  };
};

/**
 * A sale (draft or sent) must never have a total below zero.
 * @param {{total: number, finalAmount: number}} calculated
 * @throws {ApiError}
 */
const assertTotalNotNegative = (calculated) => {
  if (calculated.total < 0 || calculated.finalAmount < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Total penjualan tidak boleh kurang dari 0');
  }
  if (!(calculated.total > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Total faktur harus lebih dari 0');
  }
};

/**
 * Invoice numbers are unique per site (drafts and void invoices included, a void invoice keeps its number).
 * @param {*} siteId
 * @param {string} transactionNumber
 * @param {*} [excludeId] the sale being edited
 * @throws {ApiError}
 */
const assertUniqueTransactionNumber = async (siteId, transactionNumber, excludeId = null) => {
  const filter = { site: siteId, transactionNumber, deleted: false };
  if (excludeId) filter._id = { $ne: excludeId };
  const existing = await Sale.findOne(filter).setOptions({ autopopulate: false }).select('_id status').lean();
  if (existing) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Nomor faktur ${transactionNumber} sudah dipakai faktur lain. Gunakan nomor lain atau kosongkan untuk nomor otomatis.`
    );
  }
};

/**
 * Next number of the invoice number format, skipping numbers already typed in by hand on another invoice.
 * Falls back to a random number when no format is set up.
 * @param {*} siteId
 * @returns {Promise<string>}
 */
const generateTransactionNumber = async (siteId) => {
  for (let attempt = 0; attempt < 20; attempt++) {
    let number;
    try {
      number = await settingService.generateNextNumber(siteId, 'invoice');
    } catch (err) {
      return `INV-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    const taken = await Sale.findOne({ site: siteId, transactionNumber: number, deleted: false })
      .setOptions({ autopopulate: false })
      .select('_id')
      .lean();
    if (!taken) return number;
  }
  throw new ApiError(httpStatus.CONFLICT, 'Gagal membuat nomor faktur otomatis yang belum dipakai. Periksa format nomor faktur.');
};

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Accounts for the discount and the withholding of a sale. The discount uses the `sales_discount` mapping;
 * the withholding uses the account chosen on the sale, else the `sales_withholding_receivable` mapping.
 * Only looked up (and required) when the sale has a discount or a withholding.
 * @param {{discountAmount?: number, withholdingAmount?: number, withholdingAccount?: *}} sale
 * @param {string} siteId
 * @returns {Promise<{discount: *, withholding: *}>}
 * @throws {ApiError} when an account that is needed is not set
 */
const resolveDiscountWithholdingAccounts = async (sale, siteId) => {
  let discount = null;
  let withholding = null;
  if (sale.discountAmount > 0) {
    const mapping = await settingService.getAccountMappingByKey(siteId, 'sales_discount');
    discount = idOf(mapping?.account);
    if (!discount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun "Diskon Penjualan" (sales_discount) belum diatur di pengaturan akun default');
    }
  }
  if (sale.withholdingAmount > 0) {
    withholding = idOf(sale.withholdingAccount);
    if (!withholding) {
      const mapping = await settingService.getAccountMappingByKey(siteId, 'sales_withholding_receivable');
      withholding = idOf(mapping?.account);
    }
    if (!withholding) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun pemotongan (PPh) belum ditentukan. Pilih akun pemotongan pada penjualan atau atur "sales_withholding_receivable" di pengaturan akun default'
      );
    }
  }
  return { discount, withholding };
};

/**
 * The withholding (PPh) account chosen on a sale: postable and not in a category a tax must not post to
 * (it is normally "Pajak Dibayar Di Muka", never cash & bank).
 * @param {*} accountId
 * @returns {Promise<void>}
 * @throws {ApiError}
 */
const assertWithholdingAccount = async (accountId) => {
  const id = idOf(accountId);
  if (!id) return;
  await assertPostableAccounts([id]);
  const account = await Account.findById(id)
    .setOptions({ autopopulate: false })
    .select('name accountNumber category')
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
    .lean();
  if (account && forbiddenTaxAccountMessage([account])) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun ${account.accountNumber} - ${account.name} tidak boleh dipakai sebagai akun pemotongan PPh. Gunakan akun pajak dibayar di muka (mis. PPh 23).`
    );
  }
};

/**
 * Sales tax account (PPN Keluaran) of every taxed item of a sale: the tax's `salesAccount`, else the
 * `sales_tax_payable` mapping. Rejects a tax whose account is in a category a tax must not post to (cash & bank,
 * equity, revenue, ...), so a wrongly set up tax fails with a clear message instead of crediting the bank.
 * @param {Array<{tax?: *, taxAmount?: number}>} items
 * @param {string} siteId
 * @returns {Promise<Map<string, *>>} tax id ('' for the mapping fallback) -> account id
 * @throws {ApiError}
 */
const resolveSaleTaxAccounts = async (items, siteId) => {
  const taxed = (items || []).filter((item) => item.taxAmount > 0);
  const result = new Map();
  if (taxed.length === 0) return result;

  const taxIds = [...new Set(taxed.map((item) => idOf(item.tax)).filter(Boolean).map(String))];
  const taxes = taxIds.length
    ? await Tax.find({ _id: { $in: taxIds } })
      .setOptions({ autopopulate: false })
      .select('name salesAccount')
      .populate({
        path: 'salesAccount',
        select: 'name accountNumber category',
        options: { autopopulate: false },
        populate: { path: 'category', select: 'categoryID', options: { autopopulate: false } },
      })
      .lean()
    : [];
  const taxById = new Map(taxes.map((tax) => [String(tax._id), tax]));

  let fallback;
  const getFallback = async () => {
    if (fallback === undefined) {
      const mapping = await settingService.getAccountMappingByKey(siteId, 'sales_tax_payable');
      fallback = idOf(mapping?.account);
    }
    return fallback;
  };

  for (const item of taxed) {
    const taxId = idOf(item.tax) ? String(idOf(item.tax)) : '';
    if (!result.has(taxId)) {
      const tax = taxById.get(taxId);
      const account = tax && tax.salesAccount;
      if (account && account._id) {
        const message = forbiddenTaxAccountMessage([account]);
        if (message) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Pajak "${tax.name}" memakai akun penjualan ${account.accountNumber} - ${account.name} yang tidak boleh dipakai untuk pajak. Ubah akun penjualan pajak ini ke akun hutang PPN Keluaran di menu Pajak.`
          );
        }
        result.set(taxId, account._id);
      } else {
        const accountId = await getFallback();
        if (!accountId) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Akun pajak penjualan belum ditentukan${tax ? ` untuk pajak "${tax.name}"` : ''}. Atur akun penjualan pada pajak atau "sales_tax_payable" di pengaturan akun default`
          );
        }
        result.set(taxId, accountId);
      }
    }
  }

  await assertPostableAccounts([...result.values()]);
  return result;
};

/** Resolve each configured line tax to its own sales account; legacy lines keep the old mapping. */
const resolveSaleLineTaxAccounts = async (items, siteId) => {
  const details = items.flatMap((item) => item.taxBreakdown || []);
  const ids = [...new Set(details.filter((detail) => detail.amount > 0).map((detail) => String(idOf(detail.tax))))];
  if (ids.length === 0) return new Map();
  const taxes = await Tax.find({ _id: { $in: ids }, site: siteId })
    .setOptions({ autopopulate: false })
    .populate({
      path: 'salesAccount',
      select: 'name accountNumber category',
      options: { autopopulate: false },
      populate: { path: 'category', select: 'categoryID', options: { autopopulate: false } },
    });
  const byId = new Map(taxes.map((tax) => [String(tax._id), tax]));
  const result = new Map();
  for (const detail of details) {
    const key = String(idOf(detail.tax));
    if (detail.amount > 0 && !result.has(key)) {
      const tax = byId.get(key);
      if (!tax) throw new ApiError(httpStatus.BAD_REQUEST, `Pajak ${detail.name || key} tidak ditemukan`);
      const account = tax.salesAccount;
      if (account && forbiddenTaxAccountMessage([account])) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Akun penjualan pajak "${tax.name}" tidak boleh dipakai untuk pajak`);
      }
      const mappingKey = detail.effect === 'deduct' ? 'sales_withholding_receivable' : 'sales_tax_payable';
      const fallback = account ? null : await settingService.getAccountMappingByKey(siteId, mappingKey);
      const accountId = idOf(account || fallback?.account);
      if (!accountId) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Akun penjualan pajak "${tax.name}" belum diatur`);
      }
      result.set(key, accountId);
    }
  }
  await assertPostableAccounts([...result.values()]);
  return result;
};

const legacyWithholdingAmount = (sale) =>
  Math.max(
    0,
    (sale.withholdingAmount || 0) -
      sale.items.flatMap((item) => item.taxBreakdown || [])
        .filter((detail) => detail.effect === 'deduct')
        .reduce((total, detail) => total + detail.amount, 0)
  );

/**
 * Post the auto journals (AR / sales / tax) of a sale, one per item, and link them to the items.
 * With `isAtomic` a failing journal aborts the caller's transaction; otherwise it is logged and skipped.
 * @param {Sale} sale
 * @param {Object} options
 * @returns {Promise<void>}
 */
/** Refuse an invoice whose lines cannot all post a journal: it would be issued without one. */
const assertItemAccounts = async (items, siteId) => {
  const [arMapping, revenueMapping] = await Promise.all([
    settingService.getAccountMappingByKey(siteId, 'accounts_receivable'),
    settingService.getAccountMappingByKey(siteId, 'sales_revenue'),
  ]);
  const missing = itemsMissingAccounts(items, {
    receivable: arMapping && arMapping.account,
    revenue: revenueMapping && revenueMapping.account,
  });
  if (missing.length > 0) throw new ApiError(httpStatus.BAD_REQUEST, missingAccountsMessage(missing));
};

const postSaleJournals = async (sale, { productCache = {}, performedBy = null, session = null, isAtomic = false, skipAuditLog = false } = {}) => {
  const globalArMapping = await settingService.getAccountMappingByKey(sale.site, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(sale.site, 'sales_revenue');
  // Throws before any journal is posted when the sale has a discount / withholding / tax but no valid account for it
  const extraAccounts = await resolveDiscountWithholdingAccounts(
    { ...(typeof sale.toObject === 'function' ? sale.toObject() : sale), withholdingAmount: legacyWithholdingAmount(sale) }, sale.site
  );
  const taxAccounts = await resolveSaleTaxAccounts(
    sale.items.filter((item) => !(item.taxBreakdown || []).length), sale.site
  );
  const lineTaxes = await resolveSaleLineTaxAccounts(sale.items, sale.site);
  await assertItemAccounts(sale.items, sale.site);

  let isSaleUpdated = false;

  for (let i = 0; i < sale.items.length; i++) {
    const item = sale.items[i];
    const accountReceivableId = item.accountReceivable || globalArMapping?.account?._id || globalArMapping?.account;
    const salesAccountId = item.salesAccount || globalRevenueMapping?.account?._id || globalRevenueMapping?.account;

    if (accountReceivableId && salesAccountId) {
      const baseAmount = item.amount || 0;
      const taxAmount = item.taxAmount || 0;

      if (baseAmount + taxAmount > 0) {
        let productName = 'Unknown Product';
        if (item.product && item.product.name) {
          productName = item.product.name;
        } else {
          const productId = item.product?._id ? item.product._id.toString() : item.product?.toString();
          const product = productCache[productId];
          if (product) productName = product.name;
        }

        try {
          const taxId = idOf(item.tax) ? String(idOf(item.tax)) : '';
          const taxAccountId = taxAmount > 0 ? taxAccounts.get(taxId) : null;

          const journalDetails = buildSaleItemJournalLines({
            item,
            accounts: {
              receivable: accountReceivableId,
              revenue: salesAccountId,
              tax: taxAccountId,
              discount: extraAccounts.discount,
              withholding: extraAccounts.withholding,
              lineTaxes,
            },
            label: `Sale ${sale.transactionNumber} - ${productName}`,
          });

          const journal = await journalService.createJournalTransaction({
            site: sale.site,
            transactionDate: sale.transactionDate,
            description: `Jurnal faktur penjualan ${sale.transactionNumber} - ${productName}`,
            sourceType: SOURCE.SALE,
            sourceId: sale._id,
            transactionDetail: journalDetails,
          }, session, performedBy, { skipAuditLog });

          // eslint-disable-next-line no-param-reassign
          sale.items[i].journalTransaction = journal._id;
          isSaleUpdated = true;
          logger.info(`Auto journal created for Sale Item: ${sale.transactionNumber} - ${productName}`);
        } catch (error) {
          if (isAtomic) throw error;
          logger.error(`Failed to create auto journal for Sale Item ${sale.transactionNumber} - ${productName}:`, error);
        }
      }
    }
  }

  if (isSaleUpdated) {
    await sale.save({ session });
  }

};

/**
 * Create a sale
 * @param {Object} data
 * @param {string} performedBy
 * @returns {Promise<Sale>}
 */
const createSale = async (data, performedBy = null, importSession = null) => {
  if (data.lateFeeRecognitionMode === 'ON_PAYMENT' && (performedBy !== API_ACTOR || !data.externalId)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Kebijakan denda hanya dapat diatur integrasi Proapps');
  }
  // Create a copy to avoid mutating the input parameter
  const saleData = {
    ...data
  };
  if (saleData.lateFeeRecognitionMode === 'ON_PAYMENT') {
    saleData.lateFeeRecognitionActivatedAt = new Date();
  }

  // Validate customer
  let customerQuery;
  if (mongoose.Types.ObjectId.isValid(saleData.customer)) {
    customerQuery = {
      $or: [{
        _id: saleData.customer
      }, {
        external_id: saleData.customer
      }],
      site: saleData.site,
    };
  } else {
    customerQuery = {
      external_id: saleData.customer,
      site: saleData.site
    };
  }

  const customer = await Contact.findOne(customerQuery);
  if (!customer) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Customer not found');
  }

  // Reassign to ensure it is saved as ObjectId
  saleData.customer = customer._id;

  // Validate payment term and due date
  if (saleData.paymentTerm) {
    const paymentTerm = await PaymentTerm.findOne({
      _id: saleData.paymentTerm,
      site: saleData.site
    });
    if (!paymentTerm) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment term not found');
    }
    await assertActivePaymentTerm(paymentTerm._id, saleData.site);

    // If not Custom (days > 0), calculate due date from transaction date
    if (paymentTerm.name !== 'Custom') {
      const expectedDueDate = moment(saleData.transactionDate).add(paymentTerm.days, 'days').startOf('day');
      const providedDueDate = moment(saleData.dueDate).startOf('day');
      if (!providedDueDate.isSame(expectedDueDate)) {
        // Automatically correct the due date
        saleData.dueDate = expectedDueDate.toDate();
      }
    }
  }

  // Validate products
  const productCache = {};
  for (let i = 0; i < saleData.items.length; i++) {
    const item = saleData.items[i];
    const product = await Product.findOne({ _id: item.product, site: saleData.site });
    if (!product) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Product ${item.product} not found`);
    }
    productCache[item.product] = product;
    
    if (product.sellingInfo) {
      if (product.sellingInfo.salesAccount) {
        saleData.items[i].salesAccount = product.sellingInfo.salesAccount;
      }
      if (product.sellingInfo.accountReceivable) {
        saleData.items[i].accountReceivable = product.sellingInfo.accountReceivable;
      }
    }
  }

  // Sales pushed from external systems are idempotent by externalId: a retry returns the sale created earlier
  if (saleData.externalId) {
    const existing = await Sale.findOne({
      externalId: saleData.externalId,
      site: saleData.site
    });
    if (existing) {
      logger.info(`Sale with externalId ${saleData.externalId} already exists, returning existing sale`, {
        id: existing._id
      });
      return existing;
    }
  }

  // Backend calculation
  const calculated = await calculateSaleTotals(saleData, saleData.site);
  assertTotalNotNegative(calculated);
  await assertWithholdingAccount(saleData.withholdingAccount);
  // A sent sale posts its journals right away, so fail before saving when the discount / withholding account is missing
  if (saleData.status !== SALE_STATUS.DRAFT && !saleData.isLegacy) {
    await resolveDiscountWithholdingAccounts(
      { ...calculated, withholdingAmount: legacyWithholdingAmount(calculated), withholdingAccount: saleData.withholdingAccount },
      saleData.site
    );
    await resolveSaleTaxAccounts(calculated.items.filter((item) => !(item.taxBreakdown || []).length), saleData.site);
    await resolveSaleLineTaxAccounts(calculated.items, saleData.site);
    await assertItemAccounts(calculated.items, saleData.site);
  }

  // Invoice number: unique per site. Generated last, so a rejected sale does not use up a number of the sequence.
  if (saleData.transactionNumber) {
    await assertUniqueTransactionNumber(saleData.site, saleData.transactionNumber);
  } else {
    saleData.transactionNumber = await generateTransactionNumber(saleData.site);
  }

  // Upload attachments
  let attachments = [];
  if (saleData.attachments && saleData.attachments.length > 0) {
    attachments = await MediasModule.service.uploadFiles(saleData.attachments, saleData.site);
  }

  // known before saving so a sale order can point to this invoice
  const saleId = new mongoose.Types.ObjectId();
  const finalSaleData = {
    ...saleData,
    ...calculated,
    _id: saleId,
    saleOrder: saleData.saleOrder || null,
    adjustedAmount: typeof calculated.adjustedAmount === 'number' ? calculated.adjustedAmount : 0,
    paidAmount: saleData.isLegacy ? saleData.initialPaidAmount || 0 : 0,
    initialPaidAmount: saleData.isLegacy ? saleData.initialPaidAmount || 0 : 0,
    remainingAmount: saleData.isLegacy
      ? calculated.finalAmount - (saleData.initialPaidAmount || 0)
      : calculated.remainingAmount,
    isLegacy: Boolean(saleData.isLegacy),
    attachments: attachments.map((a) => a._id),
    status: saleData.status === SALE_STATUS.DRAFT ? SALE_STATUS.DRAFT : SALE_STATUS.SENT,
    createdByApi: performedBy === API_ACTOR,
  };

  // An invoice made from a sale order claims the order first (conditional, so one order gets one invoice) and gives it
  // back below when the invoice cannot be saved.
  if (saleData.saleOrder) {
    // loaded here: the order module reaches the sale models, so a top-level require would be circular
    // eslint-disable-next-line global-require
    const saleOrderService = require('../saleOrder/saleOrder.service');
    await saleOrderService.claimForInvoice(saleData.saleOrder, saleId, customer._id, saleData.site, saleData.items);
  }

  // Sales with an externalId come from an external system and must not exist without their journals,
  // so sale + journals are written in one transaction. Other sales keep the best-effort journal behaviour.
  const isAtomic = Boolean(saleData.externalId || importSession);

  let saleSaved = false;
  const persist = async (session = null) => {
    const [sale] = await Sale.create([finalSaleData], { session });
    // without a transaction the sale is saved now; inside one it is saved only when the transaction commits
    saleSaved = !session;
    // A draft is only saved: its journals are posted when it is sent
    if (sale.status !== SALE_STATUS.DRAFT && !sale.isLegacy) {
      await postSaleJournals(sale, { productCache, performedBy, session, isAtomic, skipAuditLog: Boolean(importSession) });
    }
    return sale;
  };

  let sale;
  try {
    if (importSession) {
      sale = await persist(importSession);
    } else if (!isAtomic) {
      sale = await persist();
    } else {
      // withTransaction retries the whole write on transient errors: concurrent sales $inc the same
      // accounts (AR, revenue, tax), which makes MongoDB abort one transaction with a WriteConflict.
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          sale = await persist(session);
        });
        saleSaved = true;
      } finally {
        await session.endSession();
      }
    }
  } catch (error) {
    // the invoice was not saved: the order it claimed can be invoiced again
    if (saleData.saleOrder && !saleSaved) {
      try {
        // eslint-disable-next-line global-require
        await require('../saleOrder/saleOrder.service').releaseFromInvoice(saleData.saleOrder, saleId, saleData.site);
      } catch (releaseError) {
        logger.error('Sale order could not be released after a failed invoice', {
          order: String(saleData.saleOrder),
          error: releaseError.message,
        });
      }
    }
    // A concurrent request with the same externalId won the race on the unique index
    if (saleData.externalId && isAtomic && error.code === 11000) {
      const existing = await Sale.findOne({ externalId: saleData.externalId, site: saleData.site });
      if (existing) return existing;
    }
    throw error;
  }

  logger.info(`Sale created: ${sale.transactionNumber}`, {
    id: sale._id
  });
  return sale;
};

/**
 * Filter shared by the list and the status counts: everything except the status itself.
 * `deleted: false` is explicit because countDocuments and aggregate skip the soft-delete hook of find.
 * @param {string} siteId
 * @param {Object} options
 * @returns {Object}
 */
const buildSaleListFilter = async (siteId, { search, externalId, customer, startDate, endDate, tags } = {}) => {
  const filter = {
    site: toObjectId(siteId, 'siteId'),
    deleted: false,
  };

  if (externalId) {
    filter.externalId = externalId;
  }

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    // The sale only stores the customer id, so the name is matched on Contact first
    const customerIds = await Contact.find({
        site: filter.site,
        displayName: { $regex: escapedSearch, $options: 'i' },
      })
      .setOptions({ autopopulate: false })
      .distinct('_id');
    filter.$or = [{
        customer: { $in: customerIds },
      },
      {
        transactionNumber: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
      {
        customerRefNumber: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
      {
        memo: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
    ];
  }

  if (customer) filter.customer = toObjectId(customer, 'customer');
  if (tags) {
    const tagsArray = Array.isArray(tags) ? tags : tags.split(',').filter(Boolean);
    if (tagsArray.length > 0) {
      filter.tags = {
        $in: tagsArray.map((tag) => toObjectId(tag.trim(), 'tagId'))
      };
    }
  }
  const dateRange = search ? null : buildTransactionDateFilter(startDate, endDate);
  if (dateRange) filter.transactionDate = dateRange;

  return filter;
};

const ALLOWED_SORT = [
  'createdAt',
  'transactionDate',
  'transactionNumber',
  'finalAmount',
  'paidAmount',
  'remainingAmount',
  'dueDate',
  'status',
];

const salesListQuery = async (
  siteId,
  {
    sortBy = 'transactionDate',
    sortOrder = 'desc',
    status,
    paymentStatus,
    excludeDraft,
    ...listOptions
  } = {}
) => {
  const filter = await buildSaleListFilter(siteId, {
    ...listOptions,
    customer: listOptions.customer || listOptions.customerId,
  });

  if (status) filter.status = status;
  // Draft / Belum Lunas / Lunas / Jatuh Tempo (derived from the remaining amount and due date)
  const paymentStatusFilter = buildPaymentStatusFilter(paymentStatus, excludeDraft);
  if (paymentStatusFilter) filter.$and = [...(filter.$and || []), paymentStatusFilter];

  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : 'transactionDate';
  const direction = sortOrder === 'asc' ? 1 : -1;
  // _id as tie-breaker keeps the page order stable when many rows share the sorted value (e.g. the same date)
  const sort = {
    [safeSortBy]: direction,
    _id: direction,
  };
  return { filter, sort };
};

/** One projection for the entire export, without per-page payment aggregation or item population. */
const getSalesForExport = async (siteId, options) => {
  const { filter, sort } = await salesListQuery(siteId, options);
  return Sale.find(filter)
    .setOptions({ autopopulate: false })
    .select(
      'transactionNumber transactionDate dueDate customer discountAmount finalAmount paidAmount returnedAmount remainingAmount status items.returnedQty'
    )
    .populate({ path: 'customer', select: 'displayName', options: { autopopulate: false } })
    .sort(sort)
    .lean();
};

/**
 * Get all sales with filter, search, pagination
 * @param {string} siteId
 * @param {Object} options
 * @param {string|string[]} [options.paymentStatus] - one or more display statuses ("UNPAID,PAID,OVERDUE")
 * @param {boolean} [options.excludeDraft] - leave drafts out
 * @returns {Promise<Object>}
 */
const getSales = async (siteId, options = {}) => {
  const { page = 1, limit = 10 } = options;
  const { filter, sort } = await salesListQuery(siteId, options);
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Sale.find(filter)
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName emails',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      select: 'url filename',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .sort(sort).skip(skip).limit(limit),
    Sale.countDocuments(filter),
  ]);

  // Read the actual payment date (including ProApps payments), never its creation/approval timestamp.
  // One query for this page also keeps old invoices and cancelled payments accurate without a backfill.
  const paymentDates = data.length
    ? await SalePayment.aggregate([
        { $match: { site: filter.site, sale: { $in: data.map((sale) => sale._id) }, deleted: false } },
        { $group: { _id: '$sale', paymentDate: { $max: '$paymentDate' } } },
      ])
    : [];
  const paymentDateBySale = new Map(paymentDates.map((payment) => [String(payment._id), payment.paymentDate]));

  return {
    data: data.map((sale) => ({
      ...sale.toJSON(),
      paymentDate: paymentDateBySale.get(String(sale._id)) || null,
    })),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    },
  };
};

/**
 * Number of sales per display status, for the tab and filter badges of the list.
 * Follows the same search / customer / date / tag filters as the list but not its status filter.
 * `sent` is every issued sale (unpaid + overdue + paid + void), i.e. the "Terkirim" tab that lists every non-draft sale.
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getStatusCounts = async (siteId, options = {}) => {
  const base = await buildSaleListFilter(siteId, options);
  // the filter-only codes (PARTIAL_PAID, RETURNED) overlap the display statuses: counted for their own badge, not in `sent`
  const codes = [...Object.values(SALE_DISPLAY_STATUS), ...Object.values(SALE_FILTER_ONLY_STATUS)];
  const counts = await Promise.all(
    codes.map((code) => Sale.countDocuments({ $and: [base, buildDisplayStatusFilter(code)] }))
  );

  const result = {};
  codes.forEach((code, index) => {
    result[code] = counts[index];
  });
  result.sent = result.UNPAID + result.OVERDUE + result.PAID + result.VOID;
  result.all = result.sent + result.DRAFT;
  return result;
};

/**
 * Get sale by id
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const getSaleById = async (saleId, siteId) => {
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

  const sale = await Sale.findOne(query)
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'withholdingAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.productCategory',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesTax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }
  return sale;
};

/**
 * Get sale by transaction number
 * @param {string} transactionNumber
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const getSaleByTransactionNumber = async (transactionNumber, siteId) => {
  const sale = await Sale.findOne({
      transactionNumber,
      site: toObjectId(siteId, 'siteId'),
    })
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'withholdingAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.productCategory',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesTax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }
  return sale;
};

/**
 * A sale created through the API token (proapps) may only be updated, deleted or voided through that same channel,
 * mirroring the rule on its journals.
 * @param {Sale} sale
 * @param {string|null} performedBy
 */
const assertManageableByActor = (sale, performedBy) => {
  if (sale.createdByApi && performedBy !== API_ACTOR) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Penjualan tidak dapat diubah, dihapus, atau dibatalkan secara manual karena dibuat lewat integrasi API. Lakukan melalui jalur API.'
    );
  }
};

/**
 * Update sale by id
 * @param {string} saleId
 * @param {Object} data
 * @param {string} siteId
 * @param {string|null} performedBy
 * @returns {Promise<Sale>}
 */
const updateSaleById = async (saleId, data, siteId, performedBy = null) => {
  const sale = await getSaleById(saleId, siteId);
  assertManageableByActor(sale, performedBy);

  // Create a copy to avoid mutating the input parameter
  const updateData = {
    ...data
  };

  if (sale.status === SALE_STATUS.PAID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot update a fully paid sale');
  }
  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot update a voided sale');
  }
  // A status change posts or reverses journals, so it only goes through the send and void endpoints
  if (updateData.status && updateData.status !== sale.status) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Status penjualan tidak dapat diubah lewat update. Gunakan endpoint kirim (send) atau void.'
    );
  }
  delete updateData.status;
  // a posted return cut this invoice: working it out again from its lines would undo the return
  if (hasPostedReturn(sale) && changesAmounts(updateData)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
  }

  // Recalculate if items changed
  if (updateData.items) {
    const calculated = await calculateSaleTotals(updateData, siteId);
    assertTotalNotNegative(calculated);
    Object.assign(updateData, calculated);
    updateData.remainingAmount = calculated.finalAmount - sale.paidAmount;
  }

  // Upload new attachments
  if (updateData.attachments && Array.isArray(updateData.attachments) && updateData.attachments.length > 0 && updateData.attachments[0].path) {
    const attachments = await MediasModule.service.uploadFiles(updateData.attachments, siteId);
    updateData.attachments = [...(sale.attachments || []).map((a) => a._id || a), ...attachments.map((a) => a._id)];
  }

  // only a newly chosen term must be active, so an invoice that holds a term turned off later can still be edited
  if (updateData.paymentTerm) await assertActivePaymentTerm(updateData.paymentTerm, siteId, sale.paymentTerm);

  // Validate due date with payment term
  if (updateData.paymentTerm || updateData.dueDate) {
    const ptId = updateData.paymentTerm || sale.paymentTerm;
    if (ptId) {
      const pt = await PaymentTerm.findById(ptId);
      if (pt && pt.name !== 'Custom') {
        const txDate = updateData.transactionDate || sale.transactionDate;
        updateData.dueDate = moment(txDate).add(pt.days, 'days').toDate();
      }
    }
  }

  const effectiveTransactionDate = updateData.transactionDate || sale.transactionDate;
  const effectiveDueDate = updateData.dueDate || sale.dueDate;
  if (
    effectiveTransactionDate &&
    effectiveDueDate &&
    moment.utc(effectiveDueDate).startOf('day').isBefore(moment.utc(effectiveTransactionDate).startOf('day'))
  ) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal jatuh tempo tidak boleh sebelum tanggal faktur');
  }

  // only a newly chosen account is checked, so an invoice saved before this rule can still be edited
  if (String(idOf(updateData.withholdingAccount) || '') !== String(idOf(sale.withholdingAccount) || '')) {
    await assertWithholdingAccount(updateData.withholdingAccount);
  }

  // Invoice number: emptied on a draft -> back to the next automatic number; an issued invoice keeps a number
  if (Object.prototype.hasOwnProperty.call(updateData, 'transactionNumber')) {
    if (!updateData.transactionNumber) {
      if (sale.status !== SALE_STATUS.DRAFT) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor faktur yang sudah diterbitkan tidak boleh dikosongkan');
      }
      updateData.transactionNumber = await generateTransactionNumber(sale.site);
    } else if (updateData.transactionNumber !== sale.transactionNumber) {
      await assertUniqueTransactionNumber(sale.site, updateData.transactionNumber, sale._id);
    }
  }

  Object.assign(sale, updateData);
  await sale.save();
  logger.info(`Sale updated: ${sale.transactionNumber}`, {
    id: sale._id
  });
  return sale;
};

/**
 * Delete a draft sale by id (soft delete). Issued sales must be voided instead.
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const deleteSaleById = async (saleId, siteId, performedBy = null) => {
  const sale = await getSaleById(saleId, siteId);
  assertManageableByActor(sale, performedBy);
  // Only drafts can be deleted: they have no journals. Issued sales must be voided so their journals are reversed.
  if (sale.status !== SALE_STATUS.DRAFT) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Hanya penjualan berstatus draft yang dapat dihapus. Gunakan void untuk penjualan yang sudah terkirim.'
    );
  }
  if (sale.paidAmount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot delete a sale that has payments');
  }
  await sale.delete();
  // a draft invoice made from a sale order gives the order back: it is CONFIRMED again and can be invoiced again
  if (sale.saleOrder) {
    // eslint-disable-next-line global-require
    await require('../saleOrder/saleOrder.service').releaseFromInvoice(sale.saleOrder, sale._id, sale.site);
  }
  logger.info(`Sale deleted: ${sale.transactionNumber}`, {
    id: sale._id
  });
  return sale;
};

/**
 * Void sale by id
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const voidSaleById = async (saleId, siteId, performedBy = null) => {
  const sale = await getSaleById(saleId, siteId);
  assertManageableByActor(sale, performedBy);

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Sale is already voided');
  }

  if (sale.paidAmount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot void a sale that has payments. Please delete payments first.');
  }

  // a return that was posted against this invoice reversed part of its journals: void the return first
  // eslint-disable-next-line global-require
  const { SaleReturn } = require('../saleReturn/saleReturn.model');
  if (await SaleReturn.exists({ site: siteId, sale: sale._id, status: 'POSTED' })) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur ini punya retur yang sudah terbit. Batalkan returnya terlebih dahulu.');
  }

  const previousStatus = sale.status;
  const previousRemaining = sale.remainingAmount;
  const previousVoidedAt = sale.voidedAt;

  // Account mappings are read before the transaction starts; a missing mapping only skips the late fee reversal
  let lateFeeAccounts = null;
  if (sale.lateFeeAmount > 0) {
    const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
    const lateFeeMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');
    if (lateFeeReceivableMapping?.account && lateFeeMapping?.account) {
      lateFeeAccounts = { receivable: lateFeeReceivableMapping.account, revenue: lateFeeMapping.account };
    } else {
      logger.warn(`Could not reverse late fee for sale ${sale.transactionNumber} because account mappings are missing.`);
    }
  }

  // Status, item journal voids and the late fee reversal succeed or fail together
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    // checked again inside the transaction: a return posted after the check above must not slip through
    // eslint-disable-next-line global-require
    const { SaleReturn: PostedReturns } = require('../saleReturn/saleReturn.model');
    if (await PostedReturns.exists({ site: siteId, sale: sale._id, status: 'POSTED' }).session(session)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur ini punya retur yang sudah terbit. Batalkan returnya terlebih dahulu.');
    }
    // Voiding original journals (reversals are generated by voidJournalTransaction)
    for (const item of sale.items) {
      if (item.journalTransaction) {
        const journalId = item.journalTransaction._id || item.journalTransaction;
        await journalService.voidJournalTransaction(journalId, performedBy, { session, bypassSourceBlock: true });
      }
    }

    if (lateFeeAccounts) {
      await journalService.createJournalTransaction(
        {
          site: sale.site,
          transactionDate: new Date(),
          description: `Auto journal reversal denda for Voided Sale ${sale.transactionNumber}`,
          sourceType: SOURCE.SALE,
          sourceId: sale._id,
          transactionDetail: [
            {
              account: lateFeeAccounts.revenue,
              debit: sale.lateFeeAmount,
              credit: 0,
              description: `Auto Journal Reversal Pendapatan Denda for Voided Sale ${sale.transactionNumber}`,
            },
            {
              account: lateFeeAccounts.receivable,
              debit: 0,
              credit: sale.lateFeeAmount,
              description: `Auto Journal Reversal Piutang Denda for Voided Sale ${sale.transactionNumber}`,
            },
          ],
        },
        session,
        performedBy
      );
    }

    sale.status = SALE_STATUS.VOID;
    sale.voidedAt = new Date();
    // nothing is owed on a void invoice (it has no payments, see above)
    sale.remainingAmount = 0;
    await sale.save({ session });
    // an invoice made from a sale order gives the order back: it is CONFIRMED again and can be invoiced again
    if (sale.saleOrder) {
      // eslint-disable-next-line global-require
      await require('../saleOrder/saleOrder.service').releaseFromInvoice(sale.saleOrder, sale._id, sale.site, { session });
    }
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    // the in-memory document must not keep a status that was rolled back
    sale.status = previousStatus;
    sale.remainingAmount = previousRemaining;
    sale.voidedAt = previousVoidedAt;
    throw error;
  } finally {
    session.endSession();
  }

  logger.info(`Sale voided: ${sale.transactionNumber}`, { id: sale._id, by: performedBy });
  return sale;
};

/**
 * Request to sync late fee (creates a pending change)
 * @param {string} externalId 
 * @param {number} amount 
 * @param {string} siteId 
 * @returns {Promise<PendingChange>}
 */
const syncLateFee = async (externalId, amount, siteId) => {
  const sale = await Sale.findOne({ externalId, site: toObjectId(siteId, 'siteId') });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
  }

  if (sale.lateFeeRecognitionMode === 'ON_PAYMENT') {
    return { noChange: true, message: 'Denda diakui hanya saat pembayaran' };
  }

  // Validate mapping accounts before allowing the sync request
  const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
  const lateFeeMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');

  if (!lateFeeReceivableMapping || !lateFeeReceivableMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Receivable (Piutang Denda) is not configured in mapping settings');
  }
  if (!lateFeeMapping || !lateFeeMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Revenue account is not configured in mapping settings');
  }

  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;
  const roundedAmount = round(amount, precision);

  const currentLateFee = sale.lateFeeAmount || 0;
  const difference = roundedAmount - currentLateFee;
  let notes = '';

  if (difference === 0) {
    return {
      noChange: true,
      message: 'Tidak ada perubahan nilai denda keterlambatan. Sinkronisasi diabaikan.',
    };
  }

  const customerName = sale.customer ? sale.customer.displayName : '-';
  const invoiceNumber = sale.transactionNumber || '-';
  const infoPrefix = `Pelanggan: ${customerName}, Invoice: ${invoiceNumber}.`;

  if (difference > 0) {
    notes = `${infoPrefix} Terdapat penambahan nilai denda keterlambatan sejumlah Rp${difference.toLocaleString('id-ID')}`;
  } else if (difference < 0) {
    notes = `${infoPrefix} Terdapat pengurangan nilai denda keterlambatan sejumlah Rp${Math.abs(difference).toLocaleString('id-ID')}`;
  }

  const existingPendingChange = await PendingChange.findOne({
    site: siteId,
    type: PENDING_CHANGE_TYPE.FINE,
    referenceModel: 'Sale',
    referenceId: sale._id,
    status: PENDING_CHANGE_STATUS.PENDING,
    'payload.newLateFeeAmount': roundedAmount,
  });

  if (existingPendingChange) {
    return {
      noChange: true,
      message: 'Sudah ada pengajuan perubahan denda keterlambatan dengan nominal yang sama. Sinkronisasi diabaikan.',
    };
  }

  const pendingChange = await pendingChangeService.createPendingChange({
    site: siteId,
    type: PENDING_CHANGE_TYPE.FINE,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes,
    payload: {
      newLateFeeAmount: roundedAmount,
      syncDate: new Date()
    }
  });

  logger.info(`Pending change created for late fee sync on Sale ${sale.transactionNumber}`);
  return pendingChange;
};

/**
 * Request to sync sale adjustment (creates a pending change)
 * @param {string} externalId
 * @param {Object} body
 * @param {string} siteId
 * @returns {Promise<PendingChange|Object>}
 */
const syncSaleAdjustment = async (externalId, body, siteId) => {
  const sale = await Sale.findOne({ externalId, site: toObjectId(siteId, 'siteId') })
    .populate({
      path: 'items.product',
      select: 'name external_code sellingInfo',
    })
    .populate({
      path: 'customer',
      select: 'displayName',
    });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
  }

  if (sale.lateFeeRecognitionMode === 'ON_PAYMENT'
      && body.items?.length && body.items.every((item) => item.productExternalCode === 'late_fine')) {
    if (!body.idempotencyKey || !(body.amount > 0)
      || Math.abs(body.items.reduce((total, item) => total + item.amount, 0) - body.amount) > 0.00001) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Penghapusan denda wajib memiliki key dan alokasi yang sesuai');
    }
    if (sale.status === SALE_STATUS.VOID) throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot adjust a voided sale');
    return pendingChangeService.createPendingChange({ site: siteId, type: PENDING_CHANGE_TYPE.SALE_ADJUSTMENT,
      referenceModel: 'Sale', referenceId: sale._id, notes: body.reason,
      payload: { ...body, fineRemoval: true, requestFingerprint: JSON.stringify({ sale: String(sale._id), ...body }) } });
  }

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot adjust a voided sale');
  }

  if (hasPostedReturn(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
  }

  const generalSetting = await settingService.getGeneralSetting(siteId);
  const precision = generalSetting.decimalPrecision ?? 2;
  const roundedAmount = round(body.amount, precision);

  if (roundedAmount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Adjustment amount must be greater than 0');
  }

  // Validate mappings beforehand
  const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');

  if (!globalArMapping || !globalArMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Usaha" (accounts_receivable) not configured');
  }
  if (!globalRevenueMapping || !globalRevenueMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Pendapatan Penjualan" (sales_revenue) not configured');
  }

  if (body.type === SALE_ADJUSTMENT_TYPE.DECREASE) {
    const newFinalAmount = round(sale.finalAmount - roundedAmount, precision);
    if (newFinalAmount < sale.paidAmount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Nilai invoice setelah pengurangan (Rp${newFinalAmount.toLocaleString('id-ID')}) tidak boleh lebih kecil dari total yang sudah dibayar (Rp${sale.paidAmount.toLocaleString('id-ID')})`
      );
    }

    const items = body.items || [];
    if (items.length === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Rincian alokasi produk harus disertakan untuk pengurangan nilai invoice');
    }

    const totalItemAmount = round(
      items.reduce((sum, it) => sum + Number(it.amount), 0),
      precision
    );
    if (Math.abs(totalItemAmount - roundedAmount) > 0.01) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Total alokasi produk harus sama dengan nominal penyesuaian');
    }

    for (const reqItem of items) {
      const saleItemIndex = sale.items.findIndex((si) => {
        const extCode = si.product && si.product.external_code ? si.product.external_code : null;
        return extCode === reqItem.productExternalCode;
      });

      if (saleItemIndex === -1) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Produk dengan kode ${reqItem.productExternalCode} tidak ditemukan di invoice ini`
        );
      }

      const saleItem = sale.items[saleItemIndex];
      const itemUnpaid = (saleItem.amount || 0) - (saleItem.paidAmount || 0);
      if (round(reqItem.amount, precision) > round(itemUnpaid, precision) + 0.01) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Pengurangan produk ${reqItem.productExternalCode} (Rp${reqItem.amount}) melebihi sisa tagihan produk tersebut (Rp${itemUnpaid})`
        );
      }
    }
  } else if (body.type === SALE_ADJUSTMENT_TYPE.INCREASE) {
    if (body.items && body.items.length > 0) {
      const totalItemAmount = round(
        body.items.reduce((sum, it) => sum + Number(it.amount), 0),
        precision
      );
      if (Math.abs(totalItemAmount - roundedAmount) > 0.01) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Total alokasi produk harus sama dengan nominal penyesuaian');
      }

      for (const reqItem of body.items) {
        const saleItemIndex = sale.items.findIndex((si) => {
          const extCode = si.product && si.product.external_code ? si.product.external_code : null;
          return extCode === reqItem.productExternalCode;
        });

        if (saleItemIndex === -1) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Produk dengan kode ${reqItem.productExternalCode} tidak ditemukan di invoice ini`
          );
        }
      }
    }
  }

  // Idempotency check
  const existingPendingChange = await PendingChange.findOne({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_ADJUSTMENT,
    referenceModel: 'Sale',
    referenceId: sale._id,
    status: PENDING_CHANGE_STATUS.PENDING,
    'payload.type': body.type,
    'payload.amount': roundedAmount,
  });

  if (existingPendingChange) {
    return {
      noChange: true,
      message: 'Sudah ada pengajuan penyesuaian nilai invoice dengan tipe dan nominal yang sama. Permintaan diabaikan.',
    };
  }

  const customerName = sale.customer ? sale.customer.displayName : '-';
  const invoiceNumber = sale.transactionNumber || '-';
  const typeLabel = body.type === SALE_ADJUSTMENT_TYPE.INCREASE ? 'penambahan' : 'pengurangan';
  const notes = `Pelanggan: ${customerName}, Invoice: ${invoiceNumber}. Terdapat ${typeLabel} nilai invoice sejumlah Rp${roundedAmount.toLocaleString('id-ID')}.${body.reason ? ` Alasan: ${body.reason}` : ''}`;

  const pendingChange = await pendingChangeService.createPendingChange({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_ADJUSTMENT,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes,
    payload: {
      type: body.type,
      amount: roundedAmount,
      reason: body.reason || '',
      items: body.items || [],
      syncDate: new Date(),
    },
  });

  logger.info(`Pending change created for sale adjustment on Sale ${sale.transactionNumber}`);
  return pendingChange;
};

/**
 * Print sale to PDF
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Buffer>}
 */
const printSaleToPdf = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);
  const customerId = sale.customer && sale.customer._id ? sale.customer._id : sale.customer;
  const [company, customer, precision] = await Promise.all([
    companyProfileService.getCompanyForDocuments(siteId),
    Contact.findById(customerId).setOptions({ autopopulate: false }),
    settingService.getDecimalPrecision(siteId),
  ]);
  const html = generateInvoiceHtml(sale, { company, customer, precision });

  try {
    return await htmlToPdf(html, salesPdfOptions(sale.transactionNumber));
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to generate PDF');
  }
};

/**
 * Generate invoice link
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const generateInvoiceLink = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);
  if (!sale.invoiceLink) {
    const token = crypto.randomBytes(32).toString('hex');
    sale.invoiceLink = token;
    await sale.save();
  }
  return sale;
};

/**
 * Get sale by invoice link
 * @param {string} linkToken
 * @returns {Promise<Sale>}
 */
const getSaleByInvoiceLink = async (linkToken) => {
  const sale = await Sale.findOne({
    invoiceLink: linkToken
  });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Invoice not found');
  }
  return sale;
};

/**
 * Get receivables grouped by customer
 * @param {ObjectId} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getReceivablesByCustomer = async (siteId, options = {}) => {
  const { page = 1, limit = 10, search = '' } = options;
  const parsedSiteId = new mongoose.Types.ObjectId(siteId);
  const skip = (page - 1) * limit;

  const pipeline = [
    {
      $match: {
        site: parsedSiteId,
        deleted: false,
        status: { $nin: [SALE_STATUS.VOID, SALE_STATUS.DRAFT] },
        remainingAmount: { $gt: 0 },
      },
    },
    {
      $group: {
        _id: '$customer',
        totalReceivable: { $sum: '$remainingAmount' },
        saleCount: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: 'contacts',
        localField: '_id',
        foreignField: '_id',
        as: 'customer',
      },
    },
    {
      $unwind: { path: '$customer', preserveNullAndEmptyArrays: true },
    },
    {
      $project: {
        _id: 1,
        customerId: '$_id',
        customerName: '$customer.displayName',
        companyName: '$customer.companyName',
        contactNumber: '$customer.contactNumber',
        totalReceivable: 1,
        saleCount: 1,
      },
    },
  ];

  if (search.trim()) {
    const searchRegex = new RegExp(search.trim(), 'i');
    pipeline.push({
      $match: {
        $or: [
          { customerName: searchRegex },
          { companyName: searchRegex },
          { contactNumber: searchRegex },
        ],
      },
    });
  }

  pipeline.push({ $sort: { customerName: 1 } });

  const countPipeline = [...pipeline, { $count: 'total' }];
  const dataPipeline = [...pipeline, { $skip: skip }, { $limit: limit }];

  const [countResult, data] = await Promise.all([
    Sale.aggregate(countPipeline),
    Sale.aggregate(dataPipeline),
  ]);

  const total = countResult.length > 0 ? countResult[0].total : 0;

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
};


/**
 * Export sales by customer
 * @param {ObjectId} siteId
 * @param {ObjectId} customerId
 * @returns {Promise<Buffer>}
 */
const exportSalesByCustomer = async (siteId, customerId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const parsedCustomerId = toObjectId(customerId, 'customerId');

  const sales = await Sale.find({ site: parsedSiteId, customer: parsedCustomerId, deleted: false })
    .populate('customer', 'displayName companyName')
    .sort({ transactionDate: -1 });

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sales');

  worksheet.columns = [
    { header: 'Transaction Number', key: 'transactionNumber', width: 25 },
    { header: 'Transaction Date', key: 'transactionDate', width: 20 },
    { header: 'Customer', key: 'customer', width: 30 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Total Amount', key: 'finalAmount', width: 20 },
    { header: 'Paid Amount', key: 'paidAmount', width: 20 },
    { header: 'Remaining Amount', key: 'remainingAmount', width: 20 },
    { header: 'Due Date', key: 'dueDate', width: 20 },
  ];

  sales.forEach((sale) => {
    worksheet.addRow({
      transactionNumber: sale.transactionNumber,
      transactionDate: moment(sale.transactionDate).format('YYYY-MM-DD'),
      customer: sale.customer ? (sale.customer.companyName || sale.customer.displayName) : '',
      status: sale.status,
      finalAmount: sale.finalAmount,
      paidAmount: sale.paidAmount,
      remainingAmount: sale.remainingAmount,
      dueDate: moment(sale.dueDate).format('YYYY-MM-DD'),
    });
  });

  return workbook.xlsx.writeBuffer();
};

/**
 * Request to sync add item to sale (creates a pending change)
 * @param {string} externalId
 * @param {Object} body
 * @param {string} siteId
 * @returns {Promise<PendingChange|Object>}
 */
const syncSaleAddItem = async (externalId, body, siteId) => {
  const sale = await Sale.findOne({
    $or: [{ externalId }, ...(mongoose.Types.ObjectId.isValid(externalId) ? [{ _id: externalId }] : [])],
    site: toObjectId(siteId, 'siteId'),
  });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
  }

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot add item to a voided sale');
  }

  if (sale.status === SALE_STATUS.PAID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot add item to a fully paid sale');
  }

  if (hasPostedReturn(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURN_BLOCKED_MESSAGE);
  }

  const productIdentifier = body.productExternalCode || body.product;
  let product = null;

  if (body.product && mongoose.Types.ObjectId.isValid(body.product)) {
    product = await Product.findOne({ _id: body.product, site: toObjectId(siteId, 'siteId') });
  }
  if (!product && productIdentifier) {
    product = await Product.findOne({ external_code: productIdentifier, site: toObjectId(siteId, 'siteId') });
  }
  if (!product && body.product) {
    product = await Product.findOne({ name: body.product, site: toObjectId(siteId, 'siteId') });
  }

  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, `Product "${productIdentifier}" not found`);
  }

  const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');

  if (!globalArMapping || !globalArMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Usaha" (accounts_receivable) not configured');
  }
  if (!globalRevenueMapping || !globalRevenueMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Pendapatan Penjualan" (sales_revenue) not configured');
  }

  let taxDoc = null;
  if (body.tax) {
    taxDoc = await Tax.findOne({ _id: body.tax, site: toObjectId(siteId, 'siteId') });
    if (!taxDoc) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Tax not found');
    }
  }

  const quantity = Number(body.quantity) || 1;
  const unitPrice = Number(body.unitPrice);

  if (unitPrice < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unit price must be greater than or equal to 0');
  }

  // Idempotency check
  const existingPendingChange = await PendingChange.findOne({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_ADD_ITEM,
    referenceModel: 'Sale',
    referenceId: sale._id,
    status: PENDING_CHANGE_STATUS.PENDING,
    'payload.product': product._id,
    'payload.quantity': quantity,
    'payload.unitPrice': unitPrice,
  });

  if (existingPendingChange) {
    return {
      noChange: true,
      message: 'Sudah ada pengajuan penambahan item yang sama untuk invoice ini. Permintaan diabaikan.',
      pendingChange: existingPendingChange,
    };
  }

  const payload = {
    product: product._id,
    productName: product.name,
    productExternalCode: product.external_code || null,
    description: body.description || product.name,
    quantity,
    unitPrice,
    tax: taxDoc ? taxDoc._id : null,
    salesAccount: product.sellingInfo?.salesAccount || null,
    accountReceivable: product.sellingInfo?.accountReceivable || null,
  };

  const pendingChange = await pendingChangeService.createPendingChange({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_ADD_ITEM,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes: `Tambah item "${product.name}" pada invoice ${sale.transactionNumber}`,
    payload,
  });

  return pendingChange;
};

/**
 * Request to sync remove item from sale (creates a pending change)
 * @param {string} externalId
 * @param {Object} body
 * @param {string} siteId
 * @returns {Promise<PendingChange|Object>}
 */
const syncSaleRemoveItem = async (externalId, body, siteId) => {
  const sale = await Sale.findOne({
    $or: [{ externalId }, ...(mongoose.Types.ObjectId.isValid(externalId) ? [{ _id: externalId }] : [])],
    site: toObjectId(siteId, 'siteId'),
  }).populate({
    path: 'items.product',
    select: 'name external_code',
  });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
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

  const identifier = String(
    body.productIdentifier || body.productExternalCode || body.product || body.itemId || ''
  ).trim();

  if (!identifier) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Identifier produk/item harus disertakan');
  }

  const itemIndex = sale.items.findIndex((si) => {
    const extCode = si.product && si.product.external_code ? si.product.external_code : null;
    let prodId = null;
    if (si.product) {
      prodId = si.product._id ? si.product._id.toString() : si.product.toString();
    }
    const itemId = si._id ? si._id.toString() : null;
    return extCode === identifier || prodId === identifier || itemId === identifier;
  });

  if (itemIndex === -1) {
    throw new ApiError(
      httpStatus.NOT_FOUND,
      `Item dengan identifier "${identifier}" tidak ditemukan di invoice ${sale.transactionNumber}`
    );
  }

  const itemToRemove = sale.items[itemIndex];
  const itemTotal =
    (itemToRemove.amount || 0) -
    (itemToRemove.discountAmount || 0) +
    (itemToRemove.taxAmount || 0) -
    (itemToRemove.withholdingAmount || 0);

  if (round(sale.finalAmount - itemTotal, 2) < round(sale.paidAmount, 2) - 0.01) {
    const formattedPaid = sale.paidAmount.toLocaleString('id-ID');
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Nilai invoice setelah penghapusan item tidak boleh lebih kecil dari total yang sudah dibayar (Rp${formattedPaid})`
    );
  }

  // Idempotency check
  const existingPendingChange = await PendingChange.findOne({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_REMOVE_ITEM,
    referenceModel: 'Sale',
    referenceId: sale._id,
    status: PENDING_CHANGE_STATUS.PENDING,
    'payload.saleItemId': itemToRemove._id,
  });

  if (existingPendingChange) {
    return {
      noChange: true,
      message: 'Sudah ada pengajuan penghapusan item yang sama untuk invoice ini. Permintaan diabaikan.',
      pendingChange: existingPendingChange,
    };
  }

  const productName = itemToRemove.product?.name || itemToRemove.description || 'Product';
  const payload = {
    saleItemId: itemToRemove._id,
    productId: itemToRemove.product?._id || itemToRemove.product,
    productExternalCode: itemToRemove.product?.external_code || null,
    productName,
    amount: itemToRemove.amount,
    taxAmount: itemToRemove.taxAmount || 0,
  };

  const pendingChange = await pendingChangeService.createPendingChange({
    site: siteId,
    type: PENDING_CHANGE_TYPE.SALE_REMOVE_ITEM,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes: `Hapus item "${productName}" dari invoice ${sale.transactionNumber}`,
    payload,
  });

  return pendingChange;
};

/**
 * Email the invoice (PDF attached) to the customer. Uses the emails saved on the sale, else the customer's emails.
 * @param {string} saleId
 * @param {string} siteId
 * @param {{reminder?: boolean, email?: string, message?: string}} [options]
 * @returns {Promise<{recipients: string[]}>}
 */
const sendInvoiceEmail = async (saleId, siteId, { reminder = false, email, message } = {}) => {
  const sale = await getSaleById(saleId, siteId);
  if (sale.status === SALE_STATUS.DRAFT || sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invoice draft atau void tidak dapat dikirim');
  }
  if (reminder && sale.remainingAmount <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur ini sudah lunas, pengingat tidak dikirim');
  }

  let recipients = (sale.emails || []).filter(Boolean);
  if (recipients.length === 0) {
    const customerId = sale.customer && sale.customer._id ? sale.customer._id : sale.customer;
    const contact = await Contact.findById(customerId).setOptions({ autopopulate: false }).select('emails');
    recipients = ((contact && contact.emails) || []).filter(Boolean);
  }
  if (reminder && email) recipients = [email];
  if (recipients.length === 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Tidak ada alamat email penerima. Isi email pada faktur atau pada data kontak pelanggan.'
    );
  }
  if (!(config.email && config.email.smtp && config.email.smtp.host)) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, 'Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.');
  }

  let pdfBuffer;
  try {
    pdfBuffer = await printSaleToPdf(saleId, siteId);
  } catch (error) {
    logger.error('Invoice PDF for email failed', { saleId, error: error.message });
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, `PDF faktur gagal dibuat, email tidak dikirim: ${error.message}`);
  }
  let invoiceUrl = null;
  if (config.appBaseUrl && (!reminder || !message)) {
    const withLink = await generateInvoiceLink(saleId, siteId);
    invoiceUrl = `${config.appBaseUrl}/invoice/${withLink.invoiceLink}`;
  }
  const customerName = sale.customer && sale.customer.displayName ? sale.customer.displayName : 'Pelanggan';
  const subject = reminder ? `Pengingat pembayaran faktur ${sale.transactionNumber}` : `Invoice ${sale.transactionNumber}`;
  const text = reminder
    ? message || `Yth. ${customerName},

Kami mengingatkan bahwa faktur ${sale.transactionNumber} masih memiliki sisa tagihan Rp ${sale.remainingAmount.toLocaleString(
        'id-ID'
      )}, dengan tanggal jatuh tempo ${moment(sale.dueDate).format('DD/MM/YYYY')}.
${invoiceUrl ? `\nLihat faktur online: ${invoiceUrl}\n` : ''}
Jika pembayaran sudah dilakukan, mohon abaikan pengingat ini. Terima kasih.`
    : `Yth. ${customerName},

Terlampir invoice ${sale.transactionNumber} sebesar Rp ${sale.finalAmount.toLocaleString('id-ID')}, jatuh tempo ${moment(
    sale.dueDate
  ).format('DD/MM/YYYY')}.
${sale.message ? `\n${sale.message}\n` : ''}${invoiceUrl ? `\nLihat invoice online: ${invoiceUrl}\n` : ''}
Terima kasih.`;

  // loaded on first use: it opens an SMTP connection check when imported
  // eslint-disable-next-line global-require
  const emailService = require('../../services/email.service');
  await emailService.sendEmail(recipients, subject, text, {
    attachments: [{ filename: `invoice-${sale.transactionNumber}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }],
  });
  try {
    await Sale.updateOne({ _id: sale._id, site: siteId, deleted: false }, { $set: { emailSentAt: new Date() } });
  } catch (error) {
    // SMTP has already accepted the message; do not report a delivery failure that could trigger a duplicate send.
    logger.error('Invoice email delivery status could not be saved', { saleId, error: error.message });
  }
  logger.info(`Invoice emailed: ${sale.transactionNumber}`, { id: sale._id, recipients: recipients.length });
  return { recipients };
};

/** Send a payment reminder for an open invoice without changing its accounting state. */
const sendInvoiceReminder = async (saleId, siteId, performedBy, options = {}) => {
  const sale = await getSaleById(saleId, siteId);
  assertManageableByActor(sale, performedBy);
  return sendInvoiceEmail(saleId, siteId, { reminder: true, ...options });
};

/**
 * Same as sendInvoiceEmail but never throws: the sale is already saved, so a mail problem is reported, not raised.
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<{emailSent: boolean, emailRecipients?: string[], emailError?: string}>}
 */
const trySendInvoiceEmail = async (saleId, siteId) => {
  try {
    const { recipients } = await sendInvoiceEmail(saleId, siteId);
    return { emailSent: true, emailRecipients: recipients };
  } catch (error) {
    logger.warn('Invoice email not sent', { saleId, error: error.message, code: error.code, response: error.response });
    return { emailSent: false, emailError: describeEmailError(error) };
  }
};

/**
 * Issue a draft sale: post its journals and mark it as sent. Already issued sales are left as they are.
 * @param {string} saleId
 * @param {string} siteId
 * @param {string|null} performedBy
 * @param {{emails?: string[]}} [options] recipients for the invoice email, saved on the sale
 * @returns {Promise<Sale>}
 */
const sendSale = async (saleId, siteId, performedBy = null, { emails } = {}) => {
  const sale = await getSaleById(saleId, siteId);
  assertManageableByActor(sale, performedBy);

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot send a voided sale');
  }
  // Recipients typed in the send dialog replace the ones saved on the sale
  const recipients = Array.isArray(emails) ? emails.filter(Boolean) : null;
  if (sale.status !== SALE_STATUS.DRAFT) {
    if (recipients && recipients.length > 0) {
      sale.emails = recipients;
      await sale.save();
    }
    return sale;
  }
  if (recipients && recipients.length > 0) sale.emails = recipients;
  // A draft saved before these rules existed may still have a total of 0 or a number used by another invoice
  assertTotalNotNegative(sale);
  await assertUniqueTransactionNumber(sale.site, sale.transactionNumber, sale._id);

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    sale.status = SALE_STATUS.SENT;
    await postSaleJournals(sale, { performedBy, session, isAtomic: true });
    await sale.save({ session });
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  logger.info(`Sale sent: ${sale.transactionNumber}`, { id: sale._id });
  return sale;
};

/**
 * Receivable figures of the site, optionally limited to a transaction date range.
 * - overdue / notDue / total: what is still owed, split on the due date using the shared dated snapshot (including negative balances);
 *   `overdue.oldestDueDate` is the earliest due date among the overdue sales.
 * - billed: total of all issued invoices (not draft, not void), paid or not, at the amount before returns
 *   (`finalAmount` plus `returnedAmount`, the part of returns that cut the invoice), so no return lowers it.
 * - received: total already received on those invoices.
 * @param {string} siteId
 * @param {Object} [options]
 * @param {Date|string} [options.startDate]
 * @param {Date|string} [options.endDate]
 * @returns {Promise<Object>}
 */
const getReceivableSummary = async (siteId, { startDate, endDate } = {}) => {
  const precision = await settingService.getDecimalPrecision(siteId);
  const match = { site: toObjectId(siteId, 'siteId'), deleted: false };
  const dateRange = buildTransactionDateFilter(startDate, endDate);
  if (dateRange) match.transactionDate = dateRange;
  // The cards state today's position, so they read the balance each invoice holds, like the list and its export.
  // Rebuilding it from journals misses older data: fines posted without a source and imported paid amounts.
  const today = dateBounds();
  const open = await Sale.find(
    { ...match, status: { $nin: [SALE_STATUS.VOID, SALE_STATUS.DRAFT] }, remainingAmount: { $gt: 0 } },
    'transactionDate dueDate remainingAmount'
  )
    .setOptions({ autopopulate: false })
    .lean();
  const invoices = open.map((sale) => ({
    ...sale,
    daysPastDue: daysPastDue(sale.dueDate, today.asOf),
    excludedFromAging: sale.transactionDate > today.end,
  }));

  const [row] = await Sale.aggregate([
    { $match: { ...match, status: { $nin: [SALE_STATUS.VOID, SALE_STATUS.DRAFT] } } },
    {
      $group: {
        _id: null,
        // gross: what was invoiced, before the returns that cut the invoice (those are shown on the returns page)
        billed: { $sum: { $add: ['$finalAmount', { $ifNull: ['$returnedAmount', 0] }] } },
        // cash only: credit of returns used on an invoice is not money received
        received: { $sum: { $subtract: ['$paidAmount', { $ifNull: ['$creditAppliedAmount', 0] }] } },
      },
    },
  ]);

  return {
    ...receivableSummaryView({ rawInvoices: invoices, isToday: false, precision }),
    billed: round(row ? row.billed : 0, precision),
    received: round(row ? row.received : 0, precision),
    // decimal places of the amounts above (Settings > General), so the page shows them the same way
    precision,
  };
};

module.exports = {
  resolveDiscountWithholdingAccounts,
  resolveSaleTaxAccounts,
  resolveSaleLineTaxAccounts,
  legacyWithholdingAmount,
  exportSalesByCustomer,
  getReceivableSummary,
  getStatusCounts,
  sendSale,
  sendInvoiceEmail,
  sendInvoiceReminder,
  trySendInvoiceEmail,
  getReceivablesByCustomer,
  calculateSaleTotals,
  createSale,
  getSales,
  getSalesForExport,
  getSaleById,
  getSaleByTransactionNumber,
  updateSaleById,
  deleteSaleById,
  voidSaleById,
  syncLateFee,
  syncSaleAdjustment,
  syncSaleAddItem,
  syncSaleRemoveItem,
  printSaleToPdf,
  generateInvoiceLink,
  getSaleByInvoiceLink,
  generateInvoiceHtml,
};
