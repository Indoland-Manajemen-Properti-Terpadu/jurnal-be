const mongoose = require('mongoose');
const httpStatus = require('http-status');
const { Sale } = require('../sale/sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { Expense } = require('../expense/expense.model');
const { ExpensePayment } = require('../expense/expensePayment.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { Contact } = require('../contact/contact.model');
const { AccountMapping } = require('../setting/setting.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const reportTags = require('../../utils/reportTags');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { accountFlags, computeBalance } = require('../account/account.hierarchy');
const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const settingService = require('../setting/setting.service');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { buildReconciliation } = require('./agingReport.reconciliation');
const { signatureOf } = require('./agingReport.signature');
const reportPool = require('../../workers/report.pool');
const { isObjectId } = require('../../workers/transfer');
const {
  idOf,
  number,
  before,
  reportBounds,
  reconstructInvoices,
  filterInvoices,
  futureInvoiceRows,
  buildMatrix,
} = require('./agingReport.calc');

const MAX_RECORDS = 100000;

// A large batch keeps a report of tens of thousands of rows to a few round trips instead of one per 1,000 rows.
const BATCH_SIZE = 20000;

const include = (...fields) => Object.fromEntries(fields.map((field) => [field, 1]));
const EVENT_FIELDS = ['status', 'journalTransaction', 'deleted', 'deletedAt', 'voided', 'voidedAt'];
const SALE_FIELDS = include(
  ...EVENT_FIELDS,
  'transactionNumber',
  'customerRefNumber',
  'customer',
  'transactionDate',
  'dueDate',
  'items.journalTransaction',
  'items.accountReceivable',
  'finalAmount',
  'initialPaidAmount',
  'paidAmount',
  'returnedAmount',
  'creditAppliedAmount',
  'remainingAmount',
  'lateFeeAmount',
  'lateFeePaidAmount',
  'emails',
  'emailSentAt',
  'saleOrder',
  'tags'
);
const SALE_PAYMENT_FIELDS = include(
  ...EVENT_FIELDS,
  'sale',
  'amount',
  'overpaymentAmount',
  'paymentDate',
  'lateFeeRecognitionJournal'
);
const BILL_FIELDS = include(
  ...EVENT_FIELDS,
  'kind',
  'transactionNumber',
  'vendorInvoiceNumber',
  'referenceNumber',
  'vendor',
  'transactionDate',
  'dueDate',
  'items.journalTransaction',
  'payableAccount',
  'creditApplications',
  'finalAmount',
  'remainingAmount',
  'returnedAmount',
  'tags'
);
const PURCHASE_PAYMENT_FIELDS = include(...EVENT_FIELDS, 'items.bill', 'items.amount', 'paymentDate');
const POSTING_FIELDS = include('account', 'debit', 'credit', 'transactionDate', 'description');
const JOURNAL_FIELDS = include(
  'transactionDate',
  'transactionNumber',
  'referenceNumber',
  'transactionDetail',
  'sourceType',
  'sourceId',
  'reversedBy',
  'reverses',
  'status',
  'deleted'
);

// Raw reads deliberately include archived documents: current soft-delete middleware must not erase past positions.
const read = async (model, filter, projection) => {
  const rows = await model.collection
    .find(filter, { projection, batchSize: BATCH_SIZE })
    .limit(MAX_RECORDS + 1)
    .toArray();
  if (rows.length > MAX_RECORDS)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data laporan melebihi batas aman. Hubungi administrator untuk ekspor arsip.'
    );
  return rows;
};

const { ACCOUNT_FIELDS, selectAccounts, expandAccountIds } = require('./agingReport.accounts');

const FUTURE_RECEIVABLES_MESSAGE =
  'Faktur setelah tanggal laporan belum masuk umur; total meja kerja AR hari ini tetap mencakupnya sebagai komponen terpisah.';

const accountReads = (filter) => [
  read(Account, filter, include(...ACCOUNT_FIELDS)),
  read(CategoryAccount, {}, { isDebit: 1, categoryID: 1 }),
  read(AccountMapping, { ...filter, deleted: { $ne: true } }, { key: 1, account: 1 }),
];
const withCategories = (accounts, categories) => {
  const categoryById = new Map(categories.map((category) => [idOf(category), category]));
  return accounts.map((account) => ({ ...account, category: categoryById.get(idOf(account.category)) }));
};
const controlAccountViews = (accounts, selected) =>
  accounts
    .filter((account) => selected.has(idOf(account)))
    .map((account) => ({
      id: idOf(account),
      accountNumber: account.accountNumber,
      name: account.name,
      ...accountFlags(account),
    }));
const ledgerUrl = (asOf, accounts) =>
  `/v1/general-ledger?startDate=${asOf}&endDate=${asOf}&${accounts.map(({ id }) => `accountIds=${id}`).join('&')}`;
const postingMatch = (site, accountIds, superseded, bounds) => ({
  site,
  deleted: { $ne: true },
  ...postingFilter(superseded.detailIds),
  account: { $in: [...accountIds].map((id) => new mongoose.Types.ObjectId(id)) },
  transactionDate: { $lte: bounds.end },
});

/**
 * The control accounts of the receivable report and their ledger balance, summed by the database.
 * @param {string} site
 * @param {{ end: Date }} bounds
 * @returns {Promise<{ balance: number, accounts: Object[] }>}
 */
const getReceivableLedger = async (site, bounds) => {
  const siteId = new mongoose.Types.ObjectId(String(site));
  const filter = { site: siteId };
  const [accountsRaw, categories, mappings, itemAccounts, contactAccounts, superseded] = await Promise.all([
    ...accountReads(filter),
    Sale.collection.distinct('items.accountReceivable', { ...filter, status: { $ne: 'DRAFT' } }),
    Contact.collection.distinct('mappingAccount.arAccount', filter),
    loadSupersededOpeningBalance(JournalTransaction, siteId),
  ]);
  const accounts = withCategories(accountsRaw, categories);
  const { selected } = selectAccounts(
    'receivable',
    accounts,
    mappings,
    [{ items: itemAccounts.map((accountReceivable) => ({ accountReceivable })) }],
    contactAccounts.map((arAccount) => ({ mappingAccount: { arAccount } }))
  );
  const [totals] = await JournalTransactionDetail.collection
    .aggregate([
      { $match: postingMatch(siteId, selected, superseded, bounds) },
      { $group: { _id: null, debit: { $sum: '$debit' }, credit: { $sum: '$credit' } } },
    ])
    .toArray();
  return {
    balance: computeBalance(number(totals?.debit), number(totals?.credit), { category: { isDebit: true } }),
    accounts: controlAccountViews(accounts, selected),
  };
};

/**
 * Rebuild the open invoices of a report date from the journals, with the site-wide ledger balance beside them.
 * Read-only, site-scoped, with one precision lookup per request.
 * @returns {Promise<Object>} raw invoices plus what `diagnose` needs to explain a difference
 */
const loadPosition = async (site, kind, options = {}) => {
  let bounds;
  try {
    bounds = reportBounds(options.asOf);
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }
  const siteId = new mongoose.Types.ObjectId(String(site));
  const filter = { site: siteId };
  const isAr = kind === 'receivable';
  const [
    documents,
    payments,
    returns,
    expenses,
    expensePayments,
    accountsRaw,
    categories,
    mappings,
    contacts,
    precision,
    superseded,
  ] = await Promise.all([
    read(
      isAr ? Sale : PurchaseBill,
      {
        ...filter,
        status: { $ne: 'DRAFT' },
        ...(!isAr ? { kind: { $ne: 'RETENTION_RELEASE' } } : {}),
      },
      isAr ? SALE_FIELDS : BILL_FIELDS
    ),
    read(isAr ? SalePayment : PurchasePayment, filter, isAr ? SALE_PAYMENT_FIELDS : PURCHASE_PAYMENT_FIELDS),
    read(isAr ? SaleReturn : PurchaseReturn, { ...filter, status: { $ne: 'DRAFT' } }),
    isAr ? [] : read(Expense, { ...filter, payLater: true, journalTransaction: { $ne: null } }),
    isAr ? [] : read(ExpensePayment, filter),
    ...accountReads(filter),
    read(Contact, filter, { displayName: 1, companyName: 1, contactNumber: 1, contactType: 1, mappingAccount: 1 }),
    options.precision === undefined ? settingService.getDecimalPrecision(site) : options.precision,
    loadSupersededOpeningBalance(JournalTransaction, siteId),
  ]);
  const allDocuments = [
    ...documents,
    ...expenses.map((expense) => ({
      ...expense,
      vendor: expense.contact,
      finalAmount: expense.netAmount,
      documentType: 'expense',
    })),
  ];
  const tagSelection = reportTags.normalize(options.tagIds, options.untagged);
  const tagSelected = tagSelection.ids.length > 0 || tagSelection.untagged;
  const documentHasTag = (doc) => {
    const ids = (doc.tags || []).map(idOf);
    return ids.some((id) => tagSelection.ids.includes(id)) || (tagSelection.untagged && ids.length === 0);
  };
  const selectedDocumentIds = new Set(allDocuments.filter(documentHasTag).map(idOf));
  const tagLabels = tagSelected ? await reportTags.labels(siteId, tagSelection) : [];
  const allPayments = [
    ...payments,
    ...expensePayments.map((payment) => ({ ...payment, items: [{ bill: payment.expense, amount: payment.amount }] })),
  ];
  const accounts = withCategories(accountsRaw, categories);
  const { selected, informational, rejectedAccounts } = selectAccounts(kind, accounts, mappings, allDocuments, contacts);
  const ledgerIds = new Set([...selected, ...(!isAr ? informational.flatMap(({ ids }) => [...ids]) : [])]);
  const refs = new Set(
    [
      ...allDocuments.flatMap((doc) => [
        doc.journalTransaction,
        ...(doc.items || []).map((item) => item.journalTransaction),
        ...(doc.creditApplications || []).map((app) => app.journalTransaction),
      ]),
      ...allPayments.flatMap((payment) => [payment.journalTransaction, payment.lateFeeRecognitionJournal]),
      ...returns.flatMap((ret) => [
        ret.journalTransaction,
        ret.refundJournal,
        ...(ret.applications || []).map((app) => app.journalTransaction),
      ]),
    ]
      .filter(Boolean)
      .map(idOf)
  );
  // Fetch posting owners as well as future reversals; a reversal's createdAt is not its accounting date.
  const [postings, journals] = await Promise.all([
    ledgerIds.size
      ? read(JournalTransactionDetail, postingMatch(siteId, ledgerIds, superseded, bounds), POSTING_FIELDS)
      : [],
    read(
      JournalTransaction,
      {
        ...filter,
        $or: [
          { _id: { $in: [...refs].map((id) => new mongoose.Types.ObjectId(id)) } },
          { sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: allDocuments.map((doc) => doc._id) } },
        ],
      },
      JOURNAL_FIELDS
    ),
  ]);
  const ownedDetailIds = new Set(journals.flatMap((journal) => (journal.transactionDetail || []).map(idOf)));
  const unowned = postings.filter((posting) => !ownedDetailIds.has(idOf(posting))).map((posting) => posting._id);
  if (unowned.length)
    journals.push(...(await read(JournalTransaction, { ...filter, transactionDetail: { $in: unowned } }, JOURNAL_FIELDS)));
  const loadedJournalIds = new Set(journals.map(idOf));
  const missingReversals = journals
    .map((journal) => journal.reversedBy)
    .filter((id) => id && !loadedJournalIds.has(idOf(id)));
  if (missingReversals.length)
    journals.push(...(await read(JournalTransaction, { ...filter, _id: { $in: missingReversals } }, JOURNAL_FIELDS)));
  const ownerByDetail = new Map(
    journals.flatMap((journal) => (journal.transactionDetail || []).map((id) => [idOf(id), journal]))
  );
  const ledgerRows = postings.map((posting) => ({ ...posting, journalId: ownerByDetail.get(idOf(posting))?._id }));
  const { invoices, warnings, contributions } = reconstructInvoices({
    kind,
    documents: allDocuments,
    payments: allPayments,
    returns,
    journals,
    postings: ledgerRows,
    accountIds: selected,
    contacts,
    bounds,
  });
  if (rejectedAccounts.length)
    warnings.push({
      code: 'EXCLUDED_NON_TRADE_ACCOUNTS',
      message:
        'Akun induk atau akun di luar kontrol piutang/hutang dikecualikan dari rekonsiliasi. Periksa mapping jika dokumen tidak memiliki posting kontrol.',
      accounts: rejectedAccounts.map((account) => ({
        id: idOf(account),
        accountNumber: account.accountNumber,
        name: account.name,
      })),
    });
  const round = (value) => roundMoney(value, precision);
  const signedBalance = (row) => computeBalance(number(row.debit), number(row.credit), { category: { isDebit: isAr } });
  const tradeRows = ledgerRows.filter((row) => selected.has(idOf(row.account)));
  const ledgerBalance = tradeRows.reduce((sum, row) => sum + signedBalance(row), 0);
  const invoiceBalance = invoices.reduce((sum, invoice) => sum + invoice.remainingAmount, 0);
  const difference = round(invoiceBalance - ledgerBalance);
  const accountViews = controlAccountViews(accounts, selected);
  const outsideAging = isAr
    ? []
    : informational.map(({ code, ids, label, key }) => ({
        key,
        accounts: accounts
          .filter((account) => ids.has(idOf(account)))
          .map((account) => ({ id: idOf(account), accountNumber: account.accountNumber, name: account.name })),
        accountNumber: code,
        label,
        amount: round(
          ledgerRows.filter((row) => ids.has(idOf(row.account))).reduce((sum, row) => sum + signedBalance(row), 0)
        ),
      }));
  const selectedInvoices = tagSelected ? invoices.filter((invoice) => selectedDocumentIds.has(invoice.id)) : invoices;
  const rawFutureInvoices = isAr
    ? futureInvoiceRows(tagSelected ? allDocuments.filter(documentHasTag) : allDocuments, contacts, bounds)
    : [];
  const futureDocuments = isAr
    ? rawFutureInvoices
    : (tagSelected ? allDocuments.filter(documentHasTag) : allDocuments).filter(
        (doc) =>
          !['DRAFT', 'VOID'].includes(doc.status) &&
          !doc.deleted &&
          doc.transactionDate &&
          !before(doc.transactionDate, bounds.end)
      );
  const futureInvoices = {
    count: futureDocuments.length,
    amount: round(futureDocuments.reduce((sum, doc) => sum + number(doc.remainingAmount), 0)),
    message: isAr ? FUTURE_RECEIVABLES_MESSAGE : 'Faktur setelah tanggal laporan belum masuk umur hutang.',
  };
  return {
    asOf: bounds.asOf,
    precision,
    tagLabels,
    documents: [...documents, ...expenses],
    invoices: selectedInvoices,
    rawFutureInvoices,
    reconciliation: {
      scope: 'site',
      invoiceBalance: round(invoiceBalance),
      ledgerBalance: round(ledgerBalance),
      difference,
      status: difference === 0 ? 'MATCHED' : 'DIFFERENCE',
      accounts: accountViews,
      ledgerUrl: ledgerUrl(bounds.asOf, accountViews),
    },
    outsideAging,
    futureInvoices,
    warnings,
    diagnose: () =>
      buildReconciliation({
        contributions,
        tradeRows,
        journals,
        accounts,
        precision,
        isAr,
        invoiceBalance,
        ledgerBalance,
      }),
  };
};

/**
 * Load a historical AR/AP aging report.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {Object} options report date, grouping and search; precision can be passed by another request builder
 * @returns {Promise<Object>} report with full-site reconciliation independent from row filters
 */
const buildSnapshot = async (site, kind, options = {}) => {
  const { documents, invoices, rawFutureInvoices, reconciliation, diagnose, ...position } = await loadPosition(
    site,
    kind,
    options
  );
  const { precision } = position;
  return {
    rawInvoices: filterInvoices(invoices, options),
    rawFutureInvoices: filterInvoices(rawFutureInvoices, options),
    isToday: position.asOf === reportBounds().asOf,
    kind,
    ...position,
    groupBy: options.groupBy || 'party',
    buckets: AGING_BUCKETS,
    ...buildMatrix(invoices, { ...options, precision }),
    reconciliation: { ...reconciliation, ...diagnose() },
  };
};

/**
 * The open invoices of a report date without what the page reads later: the journals behind a difference and the
 * data warnings. Every view of the page is made from this one position. A past position also carries the
 * `signatures` of its documents, which tell whether a later edit changes it, and leaves out the invoices dated after
 * it: they only explain today's workbench total.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {{ asOf?: string, tagIds?: string|string[], untagged?: boolean }} options
 * @returns {Promise<Object>}
 */
const buildPosition = async (site, kind, options = {}) => {
  const { documents, rawFutureInvoices, warnings, diagnose, invoices, futureInvoices, ...position } = await loadPosition(
    site,
    kind,
    options
  );
  const isPast = position.asOf < reportBounds().asOf;
  return {
    kind,
    ...position,
    invoices: invoices.map(({ metadata, ...invoice }) => invoice),
    ...(isPast ? { signatures: new Map(documents.map((doc) => [idOf(doc), signatureOf(doc)])) } : { futureInvoices }),
  };
};

/** Public report omits raw monetary values; internal workbench adapters round only after aggregating. */
const buildReport = async (site, kind, options) => {
  const { rawInvoices, rawFutureInvoices, isToday, ...report } = await buildSnapshot(site, kind, options);
  return report;
};

/**
 * Run a build in a report worker thread when enabled, so its work does not block other requests.
 * @param {string} task task name known by report.worker.js
 * @param {Function} build
 * @returns {(site: string, kind: 'receivable'|'payable', options?: Object) => Promise<Object>}
 */
const inPool =
  (task, build) =>
  (site, kind, options = {}) => {
    const inline = () => build(site, kind, options);
    // a site document is not plain data: only ids are sent to the worker
    if (typeof site !== 'string' && !isObjectId(site)) return inline();
    return reportPool.run(task, { site, kind, options }, inline);
  };
const getSnapshot = inPool('agingSnapshot', buildSnapshot);
const getReport = inPool('agingReport', buildReport);
const getPosition = inPool('agingPosition', buildPosition);

module.exports = {
  FUTURE_RECEIVABLES_MESSAGE,
  getReport,
  getPosition,
  getReceivableLedger,
  getSnapshot,
  buildReport,
  buildPosition,
  buildSnapshot,
  ledgerUrl,
  selectAccounts,
  expandAccountIds,
};
