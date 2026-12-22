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
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { accountFlags, computeBalance } = require('../account/account.hierarchy');
const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const settingService = require('../setting/setting.service');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { buildReconciliation } = require('./agingReport.reconciliation');
const logger = require('../../config/logger');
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

const { overviewJournalPlan, compactJournalRows } = require('./agingReport.overviewJournals');

const MAX_RECORDS = 100000;

// Raw reads deliberately include archived documents: current soft-delete middleware must not erase past positions.
const read = async (model, filter, projection) => {
  const rows = await model.collection
    .find(filter, { projection })
    .limit(MAX_RECORDS + 1)
    .toArray();
  if (rows.length > MAX_RECORDS)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data laporan melebihi batas aman. Hubungi administrator untuk ekspor arsip.'
    );
  return rows;
};

const { selectAccounts, expandAccountIds } = require('./agingReport.accounts');

/**
 * Load a historical AR/AP aging report. Read-only, site-scoped, with one precision lookup per request.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {Object} options report date, grouping and search; precision can be passed by another request builder
 * @returns {Promise<Object>} report with full-site reconciliation independent from row filters
 */
const getSnapshot = async (site, kind, options = {}) => {
  const profile = options.profile ? { startedAt: Date.now() } : null;
  let bounds;
  try {
    bounds = reportBounds(options.asOf);
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }
  const siteId = new mongoose.Types.ObjectId(String(site));
  const filter = { site: siteId };
  const isAr = kind === 'receivable';
  const projections = options.projections || {};
  let stageStartedAt = Date.now();
  const [documents, payments, returns, expenses, expensePayments, accountsRaw, categories, contacts, mappings, precision] =
    await Promise.all([
      read(
        isAr ? Sale : PurchaseBill,
        {
          ...filter,
          status: { $ne: 'DRAFT' },
          ...(!isAr ? { kind: { $ne: 'RETENTION_RELEASE' } } : {}),
        },
        projections.documents
      ),
      read(isAr ? SalePayment : PurchasePayment, filter, projections.payments),
      read(isAr ? SaleReturn : PurchaseReturn, { ...filter, status: { $ne: 'DRAFT' } }, projections.returns),
      isAr ? [] : read(Expense, { ...filter, payLater: true, journalTransaction: { $ne: null } }),
      isAr ? [] : read(ExpensePayment, filter),
      read(Account, filter, {
        accountNumber: 1,
        name: 1,
        category: 1,
        isContra: 1,
        headAccount: 1,
        subAccount: 1,
        level: 1,
        deleted: 1,
      }),
      read(CategoryAccount, {}, { isDebit: 1, categoryID: 1 }),
      read(Contact, filter, { displayName: 1, companyName: 1, contactNumber: 1, contactType: 1, mappingAccount: 1 }),
      read(AccountMapping, { ...filter, deleted: { $ne: true } }, { key: 1, account: 1 }),
      options.precision === undefined ? settingService.getDecimalPrecision(site) : options.precision,
    ]);
  if (profile) {
    profile.baseReadsMs = Date.now() - stageStartedAt;
    profile.baseRows = {
      documents: documents.length,
      payments: payments.length,
      returns: returns.length,
      accounts: accountsRaw.length,
      contacts: contacts.length,
      mappings: mappings.length,
    };
  }
  const allDocuments = [
    ...documents,
    ...expenses.map((expense) => ({
      ...expense,
      vendor: expense.contact,
      finalAmount: expense.netAmount,
      documentType: 'expense',
    })),
  ];
  const allPayments = [
    ...payments,
    ...expensePayments.map((payment) => ({ ...payment, items: [{ bill: payment.expense, amount: payment.amount }] })),
  ];
  const categoryById = new Map(categories.map((category) => [idOf(category), category]));
  const accounts = accountsRaw.map((account) => ({ ...account, category: categoryById.get(idOf(account.category)) }));
  const { selected, informational, rejectedAccounts } = selectAccounts(kind, accounts, mappings, allDocuments, contacts);
  const ledgerIds = new Set([...selected, ...(!isAr ? informational.flatMap(({ ids }) => [...ids]) : [])]);
  stageStartedAt = Date.now();
  const superseded = await loadSupersededOpeningBalance(JournalTransaction, siteId);
  if (profile) profile.openingBalanceMs = Date.now() - stageStartedAt;
  stageStartedAt = Date.now();
  let postings =
    ledgerIds.size && !options.invoiceJournalsOnly
      ? await read(JournalTransactionDetail, {
          ...filter,
          deleted: { $ne: true },
          ...postingFilter(superseded.detailIds),
          account: { $in: [...ledgerIds].map((id) => new mongoose.Types.ObjectId(id)) },
          transactionDate: { $lte: bounds.end },
        })
      : [];
  if (profile) {
    profile.controlPostingsMs = Date.now() - stageStartedAt;
    profile.controlPostings = postings.length;
  }
  const refs = new Set(
    [
      ...allDocuments.flatMap((doc) => [
        doc.journalTransaction,
        ...(doc.items || []).map((item) => item.journalTransaction),
        ...(doc.creditApplications || []).map((app) => app.journalTransaction),
      ]),
      ...allPayments.map((payment) => payment.journalTransaction),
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
  stageStartedAt = Date.now();
  const compactPlan =
    options.invoiceJournalsOnly && isAr
      ? overviewJournalPlan({
          site: siteId,
          documents: allDocuments,
          payments: allPayments,
          returns,
          accountIds: [...selected].map((id) => new mongoose.Types.ObjectId(id)),
          end: bounds.end,
          excludedDetailIds: superseded.detailIds,
          detailCollection: JournalTransactionDetail.collection.collectionName,
          objectId: (id) => new mongoose.Types.ObjectId(id),
        })
      : null;
  const measured = async (key, task) => {
    const started = Date.now();
    const result = await task();
    if (profile) profile[key] = Date.now() - started;
    return result;
  };
  const [journals, compactGroups] = await Promise.all([
    measured('journalReadMs', () =>
      read(
        JournalTransaction,
        {
          ...filter,
          ...(compactPlan ? { $nor: [compactPlan.compactMatch] } : {}),
          $or: [
            { _id: { $in: [...refs].map((id) => new mongoose.Types.ObjectId(id)) } },
            { sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: allDocuments.map((doc) => doc._id) } },
            ...(!options.invoiceJournalsOnly
              ? [{ transactionDetail: { $in: postings.map((posting) => posting._id) } }]
              : []),
          ],
        },
        {
          transactionDate: 1,
          ...(!options.invoiceJournalsOnly ? { transactionNumber: 1, referenceNumber: 1 } : {}),
          transactionDetail: 1,
          sourceType: 1,
          sourceId: 1,
          reversedBy: 1,
          reverses: 1,
          status: 1,
          deleted: 1,
        }
      )
    ),
    measured('compactionMs', () =>
      compactPlan ? JournalTransaction.collection.aggregate(compactPlan.pipeline, { maxTimeMS: 30000 }).toArray() : []
    ),
  ]);
  const loadedJournalIds = new Set(journals.map(idOf));
  const missingReversals = journals
    .map((journal) => journal.reversedBy)
    .filter((id) => id && !loadedJournalIds.has(idOf(id)));
  if (missingReversals.length)
    journals.push(...(await read(JournalTransaction, { ...filter, _id: { $in: missingReversals } })));
  if (profile) {
    profile.journalsMs = Date.now() - stageStartedAt;
    profile.journals = journals.length;
  }
  // The sales workbench needs invoice positions, not unrelated manual control-account entries.
  // Resolve all document journals and their reversals first, then read only their control postings.
  if (options.invoiceJournalsOnly) {
    stageStartedAt = Date.now();
    const detailIds = journals.flatMap((journal) => journal.transactionDetail || []);
    postings =
      ledgerIds.size && detailIds.length
        ? await read(
            JournalTransactionDetail,
            {
              ...filter,
              $and: [{ _id: { $in: detailIds } }, postingFilter(superseded.detailIds)],
              deleted: { $ne: true },
              account: { $in: [...ledgerIds].map((id) => new mongoose.Types.ObjectId(id)) },
              transactionDate: { $lte: bounds.end },
            },
            { account: 1, debit: 1, credit: 1, transactionDate: 1 }
          )
        : [];
  }
  if (profile && options.invoiceJournalsOnly) {
    profile.controlPostingsMs = Date.now() - stageStartedAt;
    profile.controlPostings = postings.length;
  }
  if (
    compactGroups.reduce((sum, group) => sum + group.journalCount, journals.length) > MAX_RECORDS ||
    compactGroups.reduce((sum, group) => sum + group.postingCount, 0) > MAX_RECORDS
  )
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data laporan melebihi batas aman. Hubungi administrator untuk ekspor arsip.'
    );
  if (profile) {
    profile.compactedJournals = compactGroups.reduce((sum, group) => sum + group.journalCount, 0);
    profile.compactGroups = compactGroups.length;
  }
  const compactRows = compactJournalRows(compactGroups, [...selected][0], bounds.end);
  journals.push(...compactRows.journals);
  postings.push(...compactRows.postings);
  const ownerByDetail = new Map(
    journals.flatMap((journal) => (journal.transactionDetail || []).map((id) => [idOf(id), journal]))
  );
  const ledgerRows = postings.map((posting) => ({ ...posting, journalId: ownerByDetail.get(idOf(posting))?._id }));
  stageStartedAt = Date.now();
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
  if (profile) {
    profile.reconstructionMs = Date.now() - stageStartedAt;
    profile.invoices = invoices.length;
  }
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
  const accountViews = accounts
    .filter((account) => selected.has(idOf(account)))
    .map((account) => ({
      id: idOf(account),
      accountNumber: account.accountNumber,
      name: account.name,
      ...accountFlags(account),
    }));
  const diagnostics = options.invoiceJournalsOnly
    ? {}
    : buildReconciliation({
        contributions,
        tradeRows,
        journals,
        accounts,
        precision,
        isAr,
        invoiceBalance,
        ledgerBalance,
      });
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
  const rawFutureInvoices = isAr ? futureInvoiceRows(allDocuments, contacts, bounds) : [];
  const futureDocuments = isAr
    ? rawFutureInvoices
    : allDocuments.filter(
        (doc) =>
          !['DRAFT', 'VOID'].includes(doc.status) &&
          !doc.deleted &&
          doc.transactionDate &&
          !before(doc.transactionDate, bounds.end)
      );
  const futureInvoices = {
    count: futureDocuments.length,
    amount: round(futureDocuments.reduce((sum, doc) => sum + number(doc.remainingAmount), 0)),
    message: isAr
      ? 'Faktur setelah tanggal laporan belum masuk umur; total meja kerja AR hari ini tetap mencakupnya sebagai komponen terpisah.'
      : 'Faktur setelah tanggal laporan belum masuk umur hutang.',
  };
  stageStartedAt = Date.now();
  const matrix = buildMatrix(invoices, { ...options, precision });
  if (profile) {
    profile.matrixMs = Date.now() - stageStartedAt;
    profile.totalMs = Date.now() - profile.startedAt;
    if (profile.totalMs >= 5000) {
      const { startedAt, ...measurements } = profile;
      logger.warn(`[sales-overview-profile] ${JSON.stringify(measurements)}`);
    }
  }
  return {
    rawInvoices: filterInvoices(invoices, options),
    rawFutureInvoices: filterInvoices(rawFutureInvoices, options),
    isToday: bounds.asOf === reportBounds().asOf,
    kind,
    asOf: bounds.asOf,
    precision,
    groupBy: options.groupBy || 'party',
    buckets: AGING_BUCKETS,
    ...matrix,
    reconciliation: {
      scope: 'site',
      invoiceBalance: round(invoiceBalance),
      ledgerBalance: round(ledgerBalance),
      difference,
      status: difference === 0 ? 'MATCHED' : 'DIFFERENCE',
      accounts: accountViews,
      ...diagnostics,
      ledgerUrl: `/v1/general-ledger?startDate=${bounds.asOf}&endDate=${bounds.asOf}&${accountViews
        .map((account) => `accountIds=${account.id}`)
        .join('&')}`,
    },
    outsideAging,
    futureInvoices,
    warnings,
  };
};

/** Public report omits raw monetary values; internal workbench adapters round only after aggregating. */
const getReport = async (site, kind, options = {}) => {
  const { rawInvoices, rawFutureInvoices, isToday, ...report } = await getSnapshot(site, kind, options);
  return report;
};
module.exports = { getReport, getSnapshot, selectAccounts, expandAccountIds };
