const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { roundMoney } = require('../../utils/money');
const { SaleReturn } = require('./saleReturn.model');
const { RETURN_STATUS, RETURN_ACTION } = require('./saleReturn.constant');
const { buildActivities } = require('./saleReturn.activity');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const companyProfileService = require('../companyProfile/companyProfile.service');
const { salesPdfModel, renderSalesPdf, salesPdfOptions } = require('../sale/sale.documentPdf');
const {
  canUseCustomerCredit,
  calculateReturn,
  splitSettlement,
  getDisplayStatus,
  assertTransition,
  tabFilter,
  summarize,
  invoiceAfterReturn,
  remainingWithoutLateFee,
  linesWithoutJournal,
} = require('./saleReturn.logic');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS } = require('../sale/sale.constant');
const { buildSaleItemJournalLines } = require('../sale/sale.calc');
const saleService = require('../sale/sale.service');
const { idOf, runInTransaction, assertNotBefore } = require('../sale/saleDocument.common');
const { Contact } = require('../contact/contact.model');
const { Account } = require('../account/account.model');
const {
  assertCanApply,
  allocateCreditToItems,
  invoiceAfterCredit,
  splitCreditByAccount,
  receivableCredits,
} = require('./saleReturn.credit');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { JOURNAL_SOURCE: SOURCE } = require('../journal/journal.source');
const journalService = require('../journal/journal.service');
const settingService = require('../setting/setting.service');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const approvalService = require('../approval/approval.service');
const engine = require('../approval/approval.engine');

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

/**
 * Rules of the invoice and date that hold from the draft on: the return cannot be dated before the invoice, and each
 * returned line must have the journal the return reverses.
 */
const assertReturnableLines = (sale, lines, transactionDate) => {
  assertNotBefore(sale.transactionDate, transactionDate, 'Tanggal retur tidak boleh sebelum tanggal faktur');
  if (linesWithoutJournal(sale, lines).length > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Faktur ini tidak punya jurnal untuk baris yang diretur (diterbitkan saat pemetaan akun belum diatur), jadi tidak ada yang bisa dibalik'
    );
  }
};

/** Unpaid invoices must reduce the source invoice before any customer credit is kept. */
const assertSettlement = (sale, settlement) => {
  if ((settlement || 'REDUCE_INVOICE') === 'REDUCE_INVOICE' && !(sale.remainingAmount > 0)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Faktur sudah tidak punya sisa tagihan, jadi returnya menjadi kredit pelanggan'
    );
  }
  if (settlement === 'CUSTOMER_CREDIT' && !canUseCustomerCredit(sale)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur belum dibayar sama sekali, jadi returnya memotong tagihan dulu');
  }
};

/** Make a return as a draft against an issued invoice. */
const createSaleReturn = async (data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  try {
    const doc = await runInTransaction(async (session) => {
      const sale = await getReturnableSale(data.sale, site, session);
      assertSettlement(sale, data.settlement);
      assertReturnableLines(sale, data.items, data.transactionDate);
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
  if (!query.search && (query.startDate || query.endDate)) {
    base.transactionDate = {};
    if (query.startDate) base.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) {
      const until = new Date(query.endDate);
      until.setUTCDate(until.getUTCDate() + 1);
      base.transactionDate.$lt = until;
    }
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
const getSaleReturns = async (site, query = {}, actor) => {
  const base = await buildBaseFilter(site, query);
  const narrowing = [];
  if (query.tab) narrowing.push(tabFilter(query.tab));
  if (query.status) narrowing.push({ status: query.status });
  if (query.actionable)
    narrowing.push({
      $or: [
        { status: { $in: [RETURN_STATUS.DRAFT, RETURN_STATUS.PENDING_APPROVAL, RETURN_STATUS.REJECTED] } },
        { creditRemaining: { $gt: 0 } },
        { refundHeld: { $gt: 0 } },
      ],
    });
  const filter = narrowing.length > 0 ? { $and: [base, ...narrowing] } : base;

  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const [page, allMatching, precision] = await Promise.all([
    SaleReturn.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true }),
    SaleReturn.find(base, 'status finalAmount creditRemaining refundHeld transactionDate').lean(),
    settingService.getDecimalPrecision(site),
  ]);
  const summary = summarize(allMatching, new Date(), Boolean(query.startDate || query.endDate || query.period === 'all'));
  const options = { segregation: await common.getSegregationOfDuties(site) };
  return {
    ...page,
    results: page.results.map((doc) => ({ ...present(doc, precision), ...engine.approvalView(doc, actor, options) })),
    summary: {
      ...summary,
      thisMonth: { ...summary.thisMonth, amount: roundMoney(summary.thisMonth.amount, precision) },
      credit: { ...summary.credit, amount: roundMoney(summary.credit.amount, precision) },
      waiting: { ...summary.waiting, amount: roundMoney(summary.waiting.amount, precision) },
    },
    precision,
  };
};

const getSaleReturnDetail = async (returnId, site, actor) => {
  const [doc, precision] = await Promise.all([getSaleReturnById(returnId, site), settingService.getDecimalPrecision(site)]);
  const noAutopopulate = { autopopulate: false };
  await doc.populate([
    { path: 'decisionHistory.by', select: 'name', options: noAutopopulate },
    { path: 'postedBy', select: 'name', options: noAutopopulate },
    { path: 'createdBy', select: 'name', options: noAutopopulate },
    { path: 'voidedBy', select: 'name', options: noAutopopulate },
    { path: 'refundedBy', select: 'name', options: noAutopopulate },
    { path: 'applications.appliedBy', select: 'name', options: noAutopopulate },
    { path: 'applications.voidedBy', select: 'name', options: noAutopopulate },
    { path: 'refundRequests.requestedBy', select: 'name', options: noAutopopulate },
    { path: 'refundRequests.paidBy', select: 'name', options: noAutopopulate },
  ]);
  const presented = present(doc, precision);
  // who did what and when, for the activity history of the page
  return {
    ...presented,
    ...engine.approvalView(doc, actor, { segregation: await common.getSegregationOfDuties(site) }),
    activities: buildActivities(doc.toObject()),
  };
};

/** @returns {Promise<{buffer: Buffer, filename: string}>} */
const printSaleReturn = async (returnId, site) => {
  const [doc, precision, company] = await Promise.all([
    getSaleReturnById(returnId, site),
    settingService.getDecimalPrecision(site),
    companyProfileService.getCompanyForDocuments(site),
  ]);
  const html = renderSalesPdf(salesPdfModel('return', doc, precision, { status: getDisplayStatus(doc) }), company);
  // numbers hold `/` (PRO/RTR/202611/00001), which does not belong in a file name
  const filename = `retur-${doc.transactionNumber.replace(/[^\w.-]+/g, '-')}.pdf`;
  return { buffer: await htmlToPdf(html, salesPdfOptions(doc.transactionNumber)), filename };
};

/** Update a draft return; its amounts are worked out again from the invoice. */
const updateSaleReturn = async (returnId, data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.UPDATE);
    const sale = await getReturnableSale(current.sale, site, session);
    assertSettlement(sale, data.settlement ?? current.settlement);
    const lines = data.items || current.items.map((i) => ({ saleItem: i.saleItem, quantity: i.quantity }));
    assertReturnableLines(sale, lines, data.transactionDate ?? current.transactionDate);
    Object.assign(current, {
      status: RETURN_STATUS.DRAFT,
      transactionNumber: data.transactionNumber ?? current.transactionNumber,
      transactionDate: data.transactionDate ?? current.transactionDate,
      reason: data.reason ?? current.reason,
      settlement: data.settlement ?? current.settlement,
      memo: data.memo ?? current.memo,
      ...returnFields(sale, lines, precision),
      updatedBy: userId,
    });
    current.decisionHistory.push({ type: 'UPDATED', at: new Date(), by: userId });
    await current.save({ session });
    return current;
  }).catch((error) => {
    if (error.code === DUPLICATE_KEY) throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor retur sudah dipakai');
    throw error;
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
const buildReturnJournal = async ({ doc, sale, fields, credit, site, precision }) => {
  const [arMapping, revenueMapping] = await Promise.all([
    settingService.getAccountMappingByKey(site, 'accounts_receivable'),
    settingService.getAccountMappingByKey(site, 'sales_revenue'),
  ]);
  const defaultReceivable = idOf(arMapping && arMapping.account);
  const defaultRevenue = idOf(revenueMapping && revenueMapping.account);

  const extra = await saleService.resolveDiscountWithholdingAccounts(
    {
      discountAmount: fields.discountAmount,
      withholdingAmount: saleService.legacyWithholdingAmount(fields),
      withholdingAccount: sale.withholdingAccount,
    },
    site
  );
  const taxAccounts = await saleService.resolveSaleTaxAccounts(
    fields.items
      .filter((line) => !(line.taxBreakdown || []).length)
      .map((line) => ({ tax: sale.items.id(line.saleItem).tax, taxAmount: line.taxAmount })),
    site
  );
  const lineTaxes = await saleService.resolveSaleLineTaxAccounts(fields.items, site);

  const description = `Retur penjualan ${doc.transactionNumber} (faktur ${sale.transactionNumber})`;
  const lines = [];
  const creditWeights = [];
  fields.items.forEach((line) => {
    const saleItem = sale.items.id(line.saleItem);
    const receivable = idOf(saleItem.accountReceivable) || defaultReceivable;
    const revenue = idOf(saleItem.salesAccount) || defaultRevenue;
    if (!receivable)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun pemetaan "Piutang Usaha" (accounts_receivable) belum diatur');
    if (!revenue)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun pemetaan "Pendapatan Penjualan" (sales_revenue) belum diatur');
    creditWeights.push({
      account: receivable,
      weight: line.amount - line.discountAmount + line.taxAmount - line.withholdingAmount,
    });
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
          lineTaxes,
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
    // the credit goes back to the receivable accounts the lines used, in proportion to the lines
    splitCreditByAccount(creditWeights, credit, precision).forEach((part) =>
      lines.push({
        account: part.account,
        debit: part.amount,
        credit: 0,
        description: `Saldo kredit pelanggan ${description}`,
      })
    );
    lines.push({ account: creditAccount, debit: 0, credit, description: `Saldo kredit pelanggan ${description}` });
  }
  return { description, lines };
};

/**
 * Post a return: the amounts are worked out again from the invoice as it is now, the journal is made, and the invoice
 * owes less as far as it still owes anything. What the invoice cannot take off (already paid, or the customer-credit
 * settlement) stays as credit with the customer.
 */
/** Final approval posts the return and invoice changes inside the approval transaction. */
const finalizeSaleReturn = async (current, site, userId, session, precision) => {
  await common.assertPeriodOpen(current.transactionDate, site);

  const sale = await getReturnableSale(current.sale, site, session);
  assertSettlement(sale, current.settlement);
  assertReturnableLines(
    sale,
    current.items.map((i) => ({ saleItem: i.saleItem })),
    current.transactionDate
  );
  const fields = returnFields(
    sale,
    current.items.map((i) => ({ saleItem: i.saleItem, quantity: i.quantity })),
    precision
  );
  const { applied, credit } = splitSettlement(
    {
      finalAmount: fields.finalAmount,
      remaining: remainingWithoutLateFee(sale, precision),
      settlement: current.settlement,
    },
    precision
  );

  const { description, lines } = await buildReturnJournal({ doc: current, sale, fields, credit, site, precision });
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
};

/** Submit a draft or rejected return using a snapshot of the configured approval rule. */
const postSaleReturn = async (returnId, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const snapshot = await getSaleReturnById(returnId, site);
  const plan = await approvalService.getPlanFor(site, 'SALES_RETURN', snapshot.finalAmount);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    if (current.status === RETURN_STATUS.PENDING_APPROVAL) return current;
    if (current.status !== RETURN_STATUS.DRAFT)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Perbaiki dan simpan retur sebagai draf sebelum mengajukan kembali');
    guardTransition(current, RETURN_ACTION.UPDATE);
    if (current.finalAmount !== snapshot.finalAmount)
      throw new ApiError(httpStatus.CONFLICT, 'Nilai retur berubah. Muat ulang dan ajukan kembali.');
    const sale = await getReturnableSale(current.sale, site, session);
    assertSettlement(sale, current.settlement);
    engine.submitForApproval(current, plan);
    current.status = RETURN_STATUS.PENDING_APPROVAL;
    current.submittedBy = userId;
    current.updatedBy = userId;
    current.decisionHistory.push({ type: 'SUBMITTED', at: new Date(), by: userId });
    await current.save({ session });
    return current;
  });
  logger.info('Retur diajukan', { id: doc.id, by: userId });
  return present(doc, precision);
};

/** Approve the current level; final approval and posting are atomic, including on retries. */
const approveSaleReturn = async (returnId, note, site, actor, expectedStage) => {
  const precision = await settingService.getDecimalPrecision(site);
  const options = { segregation: await common.getSegregationOfDuties(site) };
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    const replay = (current.approvals || []).some(
      (entry) => entry.level === expectedStage && engine.sameUser(entry.by, actor)
    );
    if (replay) return current;
    if (current.approvalStage !== expectedStage)
      throw new ApiError(httpStatus.CONFLICT, 'Tingkat persetujuan berubah. Muat ulang retur.');
    guardTransition(current, RETURN_ACTION.POST);
    const complete = engine.recordApproval(current, actor, note, options);
    current.decisionHistory.push({ type: 'APPROVED', at: new Date(), by: actor.id, note });
    if (complete) await finalizeSaleReturn(current, site, actor.id, session, precision);
    else await current.save({ session });
    return current;
  });
  logger.info('Retur disetujui', { id: doc.id, status: doc.status, journal: doc.journalTransaction, by: actor.id });
  return present(doc, precision);
};

/** Reject without posting; its maker may correct and submit a fresh plan. */
const rejectSaleReturn = async (returnId, reason, site, actor) => {
  const precision = await settingService.getDecimalPrecision(site);
  const options = { segregation: await common.getSegregationOfDuties(site) };
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.POST);
    engine.recordRejection(current, actor, reason, options);
    current.status = RETURN_STATUS.REJECTED;
    current.updatedBy = actor.id;
    current.decisionHistory.push({ type: 'REJECTED', at: new Date(), by: actor.id, note: reason });
    await current.save({ session });
    return current;
  });
  logger.info('Retur ditolak', { id: doc.id, by: actor.id });
  return present(doc, precision);
};

/**
 * Void a posted return: its journal is reversed and its quantities and amounts go back to the invoice (not possible
 * once its credit has been paid back).
 */
const voidSaleReturn = async (returnId, reason, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.VOID);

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

    current.status = RETURN_STATUS.VOID;
    current.voidReason = reason;
    current.voidedAt = new Date();
    current.voidedBy = userId;
    current.creditRemaining = 0;
    current.updatedBy = userId;
    await current.save({ session });
    return current;
  });
  logger.info('Retur penjualan dibatalkan', { id: doc.id, by: userId });
  return present(doc, precision);
};

/**
 * Pay the credit left on a posted return back to the customer in cash: Dr customer credit (sales_overpayment) /
 * Cr the cash or bank account. The return is then Selesai. Undone by `unrefundSaleReturn`.
 */
const refundSaleReturn = async (returnId, data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.REFUND);
    await common.assertPeriodOpen(data.refundDate, site);

    const account = await Account.findOne({ _id: data.depositAccount, site })
      .setOptions({ autopopulate: false })
      .session(session);
    if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Akun kas/bank pengembalian dana tidak ditemukan');
    await assertPostableAccounts([account._id], { session });

    const creditMapping = await settingService.getAccountMappingByKey(site, 'sales_overpayment');
    const creditAccount = idOf(creditMapping && creditMapping.account);
    if (!creditAccount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun pemetaan "Kelebihan Pembayaran Pelanggan" (sales_overpayment) belum diatur'
      );
    }

    const amount = current.creditRemaining;
    const description = `Pengembalian dana retur ${current.transactionNumber} (faktur ${current.saleNumber})`;
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: data.refundDate,
        notes: data.memo || description,
        transactionDetail: [
          { account: creditAccount, debit: amount, credit: 0, description },
          { account: account._id, debit: 0, credit: amount, description },
        ],
        sourceType: SOURCE.SALE_RETURN,
        sourceId: current._id,
      },
      session,
      userId
    );

    Object.assign(current, {
      creditUsed: round(current.creditUsed + amount, precision),
      creditRemaining: 0,
      refundAmount: amount,
      refundJournal: journal._id,
      refundAccount: account._id,
      refundDate: data.refundDate,
      refundMemo: data.memo || undefined,
      refundedAt: new Date(),
      refundedBy: userId,
      updatedBy: userId,
    });
    await current.save({ session });
    return current;
  });
  logger.info('Dana retur penjualan dikembalikan', { id: doc.id, amount: doc.creditUsed, by: userId });
  return present(doc, precision);
};

/** Undo a refund: its journal is reversed and the credit is back on the return (Terbit again). */
const unrefundSaleReturn = async (returnId, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    guardTransition(current, RETURN_ACTION.UNREFUND);
    await common.assertPeriodOpen(current.refundDate, site);
    await journalService.voidJournalTransaction(current.refundJournal, userId, { session, bypassSourceBlock: true });

    current.creditRemaining = round(current.creditRemaining + current.refundAmount, precision);
    current.creditUsed = Math.max(0, round(current.creditUsed - current.refundAmount, precision));
    current.refundAmount = 0;
    ['refundJournal', 'refundAccount', 'refundDate', 'refundMemo', 'refundedAt', 'refundedBy'].forEach((key) => {
      current[key] = undefined;
    });
    current.updatedBy = userId;
    await current.save({ session });
    return current;
  });
  logger.info('Pengembalian dana retur penjualan dibatalkan', { id: doc.id, by: userId });
  return present(doc, precision);
};

/** Delete a draft return (it never made a journal or touched the invoice). */
const deleteSaleReturn = async (returnId, site, userId) => {
  const current = await getSaleReturnById(returnId, site);
  guardTransition(current, RETURN_ACTION.DELETE);
  await current.delete();
  logger.info('Draf retur penjualan dihapus', { id: current.id, by: userId });
};

/**
 * Use credit of a posted return on another open invoice of the same customer: Dr customer credit
 * (`sales_overpayment`) / Cr accounts receivable of the invoice. The invoice counts it as paid.
 */
const applyReturnCredit = async (returnId, data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    // the products come with it: their codes decide which line a payment (and so credit) fills first
    const sale = await Sale.findOne({ _id: data.sale, site })
      .populate({ path: 'items.product', select: 'external_code' })
      .session(session);
    if (!sale) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur tidak ditemukan');
    const amount = round(data.amount, precision);
    try {
      assertCanApply(current, sale, amount);
    } catch (error) {
      if (error.code) throw new ApiError(httpStatus.BAD_REQUEST, error.message);
      throw error;
    }
    if (data.appliedAt < sale.transactionDate || data.appliedAt < current.transactionDate) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal pemakaian tidak boleh sebelum tanggal faktur atau retur');
    }
    await common.assertPeriodOpen(data.appliedAt, site);

    const [creditMapping, arMapping] = await Promise.all([
      settingService.getAccountMappingByKey(site, 'sales_overpayment'),
      settingService.getAccountMappingByKey(site, 'accounts_receivable'),
    ]);
    const creditAccount = idOf(creditMapping && creditMapping.account);
    const defaultReceivable = idOf(arMapping && arMapping.account);
    // the credit lands on the lines like a payment, and is booked on the receivable account of each of them
    const lines = allocateCreditToItems(sale.items, amount, precision);
    const credits = receivableCredits(sale.items, lines, defaultReceivable, precision);
    if (!creditAccount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun pemetaan "Kelebihan Pembayaran Pelanggan" (sales_overpayment) belum diatur'
      );
    }
    if (credits.some((c) => !c.account)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun pemetaan "Piutang Usaha" (accounts_receivable) belum diatur');
    }

    const description = `Pemakaian kredit retur ${current.transactionNumber} pada faktur ${sale.transactionNumber}`;
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: data.appliedAt,
        notes: data.memo ? `${description} — ${data.memo}` : description,
        transactionDetail: [
          { account: creditAccount, debit: amount, credit: 0, description },
          ...credits.map((c) => ({ account: c.account, debit: 0, credit: c.amount, description })),
        ],
        sourceType: SOURCE.SALE_RETURN,
        sourceId: current._id,
      },
      session,
      userId
    );

    lines.forEach((line) => {
      const item = sale.items.id(line.saleItem);
      item.paidAmount = round((item.paidAmount || 0) + line.amount, precision);
    });
    Object.assign(sale, invoiceAfterCredit(sale, amount, 'apply', { precision }));
    await sale.save({ session });

    current.applications.push({
      sale: sale._id,
      saleNumber: sale.transactionNumber,
      amount,
      appliedAt: data.appliedAt,
      memo: data.memo || '',
      appliedBy: userId,
      journalTransaction: journal._id,
      items: lines,
    });
    current.creditUsed = round(current.creditUsed + amount, precision);
    current.creditRemaining = round(current.creditRemaining - amount, precision);
    current.updatedBy = userId;
    await current.save({ session });
    return current;
  });
  logger.info('Kredit retur penjualan dipakai pada faktur', { id: doc.id, sale: String(data.sale), amount: data.amount });
  return present(doc, precision);
};

/** Undo a use of credit: its journal is reversed, the invoice owes again and the credit is back on the return. */
const unapplyReturnCredit = async (returnId, applicationId, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const doc = await runInTransaction(async (session) => {
    const current = await getSaleReturnById(returnId, site, { session });
    const application = current.applications.id(applicationId);
    if (!application || application.voided) throw new ApiError(httpStatus.NOT_FOUND, 'Pemakaian kredit tidak ditemukan');
    await common.assertPeriodOpen(application.appliedAt, site);
    await journalService.voidJournalTransaction(application.journalTransaction, userId, {
      session,
      bypassSourceBlock: true,
    });

    const sale = await Sale.findOne({ _id: application.sale, site }).session(session);
    if (sale) {
      application.items.forEach((line) => {
        const item = sale.items.id(line.saleItem);
        if (item) item.paidAmount = Math.max(0, round((item.paidAmount || 0) - line.amount, precision));
      });
      Object.assign(sale, invoiceAfterCredit(sale, application.amount, 'undo', { precision }));
      await sale.save({ session });
    }

    application.voided = true;
    application.voidedAt = new Date();
    application.voidedBy = userId;
    current.creditUsed = Math.max(0, round(current.creditUsed - application.amount, precision));
    current.creditRemaining = round(current.creditRemaining + application.amount, precision);
    current.updatedBy = userId;
    await current.save({ session });
    return current;
  });
  logger.info('Pemakaian kredit retur penjualan dibatalkan', { id: doc.id, application: String(applicationId), by: userId });
  return present(doc, precision);
};

/** Active credit applications shown in the target invoice's payment history. */
const getCreditApplicationsForSale = async (saleId, site) => {
  const returns = await SaleReturn.find({ site, status: RETURN_STATUS.POSTED, 'applications.sale': saleId })
    .setOptions({ autopopulate: false })
    .select(
      'transactionNumber applications.sale applications.amount applications.appliedAt applications.memo applications.journalTransaction applications.voided'
    )
    .lean();
  return returns.flatMap((ret) =>
    (ret.applications || [])
      .filter((application) => !application.voided && String(idOf(application.sale)) === String(saleId))
      .map((application) => ({
        id: String(application._id),
        saleReturn: String(ret._id),
        returnNumber: ret.transactionNumber,
        amount: application.amount,
        appliedAt: application.appliedAt,
        memo: application.memo || '',
        journalTransaction: application.journalTransaction ? String(idOf(application.journalTransaction)) : null,
      }))
  );
};

module.exports = {
  getCreditApplicationsForSale,
  applyReturnCredit,
  unapplyReturnCredit,
  deleteSaleReturn,
  refundSaleReturn,
  unrefundSaleReturn,
  getSaleReturnById,
  createSaleReturn,
  getSaleReturns,
  getSaleReturnDetail,
  printSaleReturn,
  updateSaleReturn,
  postSaleReturn,
  approveSaleReturn,
  rejectSaleReturn,
  voidSaleReturn,
};
