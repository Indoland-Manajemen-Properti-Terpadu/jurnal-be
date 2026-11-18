const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { roundMoney } = require('../../utils/money');
const { SaleReturn } = require('./saleReturn.model');
const { RETURN_STATUS, RETURN_ACTION } = require('./saleReturn.constant');
const {
  calculateReturn,
  splitSettlement,
  getDisplayStatus,
  assertTransition,
  tabFilter,
  summarize,
  invoiceAfterReturn,
  remainingWithoutLateFee,
} = require('./saleReturn.logic');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS } = require('../sale/sale.constant');
const { buildSaleItemJournalLines } = require('../sale/sale.calc');
const saleService = require('../sale/sale.service');
const { idOf, runInTransaction } = require('../sale/saleDocument.common');
const { Contact } = require('../contact/contact.model');
const { JOURNAL_SOURCE: SOURCE } = require('../journal/journal.source');
const journalService = require('../journal/journal.service');
const settingService = require('../setting/setting.service');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'];
const DUPLICATE_KEY = 11000;
const RETURNABLE_MESSAGE = 'Retur hanya bisa dibuat untuk faktur yang sudah terbit dan belum dibatalkan';

const getSaleReturnById = async (returnId, site, { session } = {}) => {
  const doc = await SaleReturn.findOne({ _id: returnId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Retur penjualan tidak ditemukan');
  return doc;
};

/** Return as the API returns it: the document plus the status shown to users and the decimal places of amounts. */
const present = (doc, precision) => ({ ...doc.toJSON(), displayStatus: getDisplayStatus(doc), precision });

/** Turn a logic error (`INVALID_STATUS`, `CREDIT_USED`) into a 400. */
const guardTransition = (doc, action) => {
  try {
    assertTransition(doc, action);
  } catch (error) {
    if (error.code) throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/** `calculateReturn` with its coded errors answered as 400. */
const compute = (sale, lines, precision) => {
  try {
    return calculateReturn(sale, lines, precision);
  } catch (error) {
    if (error.code) throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/** The fields a return stores: its lines (with the invoice line's product and description) and the totals. */
const returnFields = (sale, lines, precision) => {
  const result = compute(sale, lines, precision);
  const items = result.items.map((line) => {
    const saleItem = sale.items.id(line.saleItem);
    return { ...line, product: idOf(saleItem.product), description: saleItem.description };
  });
  const { items: ignored, ...totals } = result;
  return { items, ...totals };
};

const getReturnableSale = async (saleId, site, session) => {
  const sale = await Sale.findOne({ _id: saleId, site }).session(session || null);
  if (!sale) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur tidak ditemukan');
  if ([SALE_STATUS.DRAFT, SALE_STATUS.VOID].includes(sale.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, RETURNABLE_MESSAGE);
  }
  return sale;
};

/** Make a return as a draft against an issued invoice. */
const createSaleReturn = async (data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  try {
    const doc = await runInTransaction(async (session) => {
      const sale = await getReturnableSale(data.sale, site, session);
      const fields = returnFields(sale, data.items, precision);
      const transactionNumber = data.transactionNumber || (await generatePurchaseNumber(site, 'saleReturn', { session }));
      const [created] = await SaleReturn.create(
        [
          {
            site,
            transactionNumber,
            transactionDate: data.transactionDate,
            customer: idOf(sale.customer),
            sale: sale._id,
            saleNumber: sale.transactionNumber,
            reason: data.reason,
            settlement: data.settlement,
            memo: data.memo,
            ...fields,
            status: RETURN_STATUS.DRAFT,
            createdBy: userId,
            updatedBy: userId,
          },
        ],
        { session }
      );
      return created;
    });
    logger.info('Retur penjualan dibuat', { id: doc.id, transactionNumber: doc.transactionNumber, sale: doc.saleNumber });
    return present(doc, precision);
  } catch (error) {
    if (error.code === DUPLICATE_KEY) throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor retur sudah dipakai');
    throw error;
  }
};

/** Filters of the list (all but the tab and the status), so the figures do not change when the tab does. */
const buildBaseFilter = async (site, query) => {
  const base = { site };
  if (query.customer) base.customer = query.customer;
  if (query.sale) base.sale = query.sale;
  if (query.startDate || query.endDate) {
    base.transactionDate = {};
    if (query.startDate) base.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) base.transactionDate.$lte = new Date(query.endDate);
  }
  if (query.search) {
    // the return number, the invoice number it corrects, or the customer's name
    const text = common.numberSearch(query.search, 'x').x;
    const customers = await Contact.find({
      site,
      $or: [{ displayName: text }, { companyName: text }],
    })
      .setOptions({ autopopulate: false })
      .select('_id');
    base.$or = [
      { transactionNumber: text },
      { saleNumber: text },
      ...(customers.length > 0 ? [{ customer: { $in: customers.map((c) => c._id) } }] : []),
    ];
  }
  return base;
};

/**
 * List with filters and pagination. `summary` covers every return that matches the filters except tab and status.
 */
const getSaleReturns = async (site, query = {}) => {
  const base = await buildBaseFilter(site, query);
  const narrowing = [];
  if (query.tab) narrowing.push(tabFilter(query.tab));
  if (query.status) narrowing.push({ status: query.status });
  const filter = narrowing.length > 0 ? { $and: [base, ...narrowing] } : base;

  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const [page, allMatching, precision] = await Promise.all([
    SaleReturn.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true }),
    SaleReturn.find(base, 'status finalAmount creditRemaining transactionDate').lean(),
    settingService.getDecimalPrecision(site),
  ]);
  const summary = summarize(allMatching);
  return {
    ...page,
    results: page.results.map((doc) => present(doc, precision)),
    summary: {
      ...summary,
      thisMonth: { ...summary.thisMonth, amount: roundMoney(summary.thisMonth.amount, precision) },
      credit: { ...summary.credit, amount: roundMoney(summary.credit.amount, precision) },
      waiting: { ...summary.waiting, amount: roundMoney(summary.waiting.amount, precision) },
    },
    precision,
  };
};

const getSaleReturnDetail = async (returnId, site) => {
  const [doc, precision] = await Promise.all([getSaleReturnById(returnId, site), settingService.getDecimalPrecision(site)]);
  return present(doc, precision);
};

/** Update a draft return; its amounts are worked out again from the invoice. */
const updateSaleReturn = async (returnId, data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.UPDATE);
    const sale = await getReturnableSale(current.sale, site, session);
    const lines = data.items || current.items.map((i) => ({ saleItem: i.saleItem, quantity: i.quantity }));
    Object.assign(current, {
      transactionDate: data.transactionDate ?? current.transactionDate,
      reason: data.reason ?? current.reason,
      settlement: data.settlement ?? current.settlement,
      memo: data.memo ?? current.memo,
      ...returnFields(sale, lines, precision),
      updatedBy: userId,
    });
    await current.save({ session });
    return current;
  });
  return present(doc, precision);
};

/**
 * The journal of a return: the invoice journal of the returned part, turned round. Per returned line
 *   Dr sales revenue, sales tax payable; Cr sales discount, withholding receivable, accounts receivable
 * and, for the part that becomes credit with the customer instead of cutting the invoice,
 *   Dr accounts receivable; Cr customer credit (`sales_overpayment`).
 * The accounts are the ones the invoice used: the invoice line's own, else the default mappings.
 */
const buildReturnJournal = async ({ doc, sale, fields, credit, site }) => {
  const [arMapping, revenueMapping] = await Promise.all([
    settingService.getAccountMappingByKey(site, 'accounts_receivable'),
    settingService.getAccountMappingByKey(site, 'sales_revenue'),
  ]);
  const defaultReceivable = idOf(arMapping && arMapping.account);
  const defaultRevenue = idOf(revenueMapping && revenueMapping.account);

  const extra = await saleService.resolveDiscountWithholdingAccounts(
    {
      discountAmount: fields.discountAmount,
      withholdingAmount: fields.withholdingAmount,
      withholdingAccount: sale.withholdingAccount,
    },
    site
  );
  const taxAccounts = await saleService.resolveSaleTaxAccounts(
    fields.items.map((line) => ({ tax: sale.items.id(line.saleItem).tax, taxAmount: line.taxAmount })),
    site
  );

  const description = `Retur penjualan ${doc.transactionNumber} (faktur ${sale.transactionNumber})`;
  const lines = [];
  let firstReceivable = null;
  fields.items.forEach((line) => {
    const saleItem = sale.items.id(line.saleItem);
    const receivable = idOf(saleItem.accountReceivable) || defaultReceivable;
    const revenue = idOf(saleItem.salesAccount) || defaultRevenue;
    if (!receivable)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun pemetaan "Piutang Usaha" (accounts_receivable) belum diatur');
    if (!revenue)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun pemetaan "Pendapatan Penjualan" (sales_revenue) belum diatur');
    firstReceivable = firstReceivable || receivable;
    const taxId = idOf(saleItem.tax) ? String(idOf(saleItem.tax)) : '';
    let itemLines;
    try {
      itemLines = buildSaleItemJournalLines({
        item: line,
        accounts: {
          receivable,
          revenue,
          tax: line.taxAmount > 0 ? taxAccounts.get(taxId) : null,
          discount: extra.discount,
          withholding: extra.withholding,
        },
        label: `Retur ${doc.transactionNumber}`,
      });
    } catch (error) {
      throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    }
    // the invoice journal, the other way round
    itemLines.forEach((entry) => lines.push({ ...entry, debit: entry.credit, credit: entry.debit }));
  });

  if (credit > 0) {
    const creditMapping = await settingService.getAccountMappingByKey(site, 'sales_overpayment');
    const creditAccount = idOf(creditMapping && creditMapping.account);
    if (!creditAccount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun pemetaan "Kelebihan Pembayaran Pelanggan" (sales_overpayment) belum diatur; akun ini dipakai untuk saldo kredit pelanggan'
      );
    }
    lines.push({ account: firstReceivable, debit: credit, credit: 0, description: `Saldo kredit pelanggan ${description}` });
    lines.push({ account: creditAccount, debit: 0, credit, description: `Saldo kredit pelanggan ${description}` });
  }
  return { description, lines };
};

/**
 * Post a return: the amounts are worked out again from the invoice as it is now, the journal is made, and the invoice
 * owes less as far as it still owes anything. What the invoice cannot take off (already paid, or the customer-credit
 * settlement) stays as credit with the customer.
 */
const postSaleReturn = async (returnId, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.POST);
    await common.assertPeriodOpen(current.transactionDate, site);

    const sale = await getReturnableSale(current.sale, site, session);
    const fields = returnFields(
      sale,
      current.items.map((i) => ({ saleItem: i.saleItem, quantity: i.quantity })),
      precision
    );
    const { applied, credit } = splitSettlement(
      { finalAmount: fields.finalAmount, remaining: remainingWithoutLateFee(sale, precision), settlement: current.settlement },
      precision
    );

    const { description, lines } = await buildReturnJournal({ doc: current, sale, fields, credit, site });
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: current.transactionDate,
        notes: description,
        transactionDetail: lines,
        sourceType: SOURCE.SALE_RETURN,
        sourceId: current._id,
      },
      session,
      userId
    );

    // the invoice: the returned quantities, and what it still owes
    fields.items.forEach((line) => {
      const saleItem = sale.items.id(line.saleItem);
      saleItem.returnedQty = round((saleItem.returnedQty || 0) + line.quantity, 4);
    });
    if (applied > 0) Object.assign(sale, invoiceAfterReturn(sale, applied, 'post', precision));
    await sale.save({ session });

    Object.assign(current, fields, {
      appliedToInvoice: applied,
      creditRemaining: credit,
      journalTransaction: journal._id,
      status: RETURN_STATUS.POSTED,
      postedAt: new Date(),
      postedBy: userId,
      updatedBy: userId,
    });
    await current.save({ session });
    return current;
  });
  logger.info('Retur penjualan diterbitkan dan dijurnal', {
    id: doc.id,
    transactionNumber: doc.transactionNumber,
    finalAmount: doc.finalAmount,
    appliedToInvoice: doc.appliedToInvoice,
    credit: doc.creditRemaining,
  });
  return present(doc, precision);
};

/**
 * Void a return. A draft just becomes void; a posted one reverses its journal and gives its quantities and amounts
 * back to the invoice (not possible once its credit has been used).
 */
const voidSaleReturn = async (returnId, reason, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.VOID);

    if (current.status === RETURN_STATUS.POSTED) {
      await common.assertPeriodOpen(current.transactionDate, site);
      await journalService.voidJournalTransaction(current.journalTransaction, userId, { session, bypassSourceBlock: true });

      const sale = await Sale.findOne({ _id: current.sale, site }).session(session);
      if (sale) {
        current.items.forEach((line) => {
          const saleItem = sale.items.id(line.saleItem);
          if (saleItem) saleItem.returnedQty = Math.max(0, round((saleItem.returnedQty || 0) - line.quantity, 4));
        });
        if (current.appliedToInvoice > 0) {
          Object.assign(sale, invoiceAfterReturn(sale, current.appliedToInvoice, 'void', precision));
        }
        await sale.save({ session });
      }
    }

    current.status = RETURN_STATUS.VOID;
    current.voidReason = reason;
    current.creditRemaining = 0;
    current.updatedBy = userId;
    await current.save({ session });
    return current;
  });
  logger.info('Retur penjualan dibatalkan', { id: doc.id, by: userId });
  return present(doc, precision);
};

module.exports = {
  getSaleReturnById,
  createSaleReturn,
  getSaleReturns,
  getSaleReturnDetail,
  updateSaleReturn,
  postSaleReturn,
  voidSaleReturn,
};
