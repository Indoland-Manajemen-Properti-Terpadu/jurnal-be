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
const { idOf, number, before, reportBounds, reconstructInvoices, buildMatrix } = require('./agingReport.calc');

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

/** Include a selected account's descendants, at any depth, without counting head subtotals a second time. */
const expandAccountIds = (accounts, initial) => {
  const ids = new Set(initial.filter(Boolean).map(idOf));
  let previousSize;
  do {
    previousSize = ids.size;
    accounts.forEach((account) => {
      if (ids.has(idOf(account.headAccount))) ids.add(idOf(account));
      if (ids.has(idOf(account))) (account.subAccount || []).forEach((child) => ids.add(idOf(child)));
    });
  } while (ids.size > previousSize);
  return ids;
};

/** Choose the real site's mappings/document accounts and supported legacy account families. */
const selectAccounts = (kind, accounts, mappings, documents, contacts) => {
  const mappingKeys = kind === 'receivable' ? ['accounts_receivable', 'late_fee_receivable'] : ['accounts_payable'];
  const configured = mappings.filter((mapping) => mappingKeys.includes(mapping.key)).map((mapping) => mapping.account);
  const documentAccounts =
    kind === 'receivable'
      ? documents.flatMap((doc) => (doc.items || []).map((item) => item.accountReceivable))
      : documents.map((doc) => doc.payableAccount);
  const contactAccounts = contacts.map((contact) =>
    kind === 'receivable' ? contact.mappingAccount?.arAccount : contact.mappingAccount?.apAccount
  );
  const legacy = accounts
    .filter((account) =>
      kind === 'receivable'
        ? /^1-101\d{2}(?:[-.]|$)/.test(account.accountNumber) && account.category?.categoryID === 'AR'
        : /^2-100\d{2}(?:[-.]|$)/.test(account.accountNumber) || account.accountNumber === '2-10200'
    )
    .map((account) => account._id);
  const informational = ['2-10160', '2-10150'].map((code) => ({
    code,
    ids: expandAccountIds(
      accounts,
      accounts.filter((account) => account.accountNumber === code).map((account) => account._id)
    ),
  }));
  const selected = expandAccountIds(accounts, [...configured, ...documentAccounts, ...contactAccounts, ...legacy]);
  if (kind === 'payable') informational.forEach(({ ids }) => ids.forEach((id) => selected.delete(id)));
  return { selected, informational };
};

/**
 * Load a historical AR/AP aging report. Read-only, site-scoped, with one precision lookup per request.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {Object} options report date, grouping and search; precision can be passed by another request builder
 * @returns {Promise<Object>} report with full-site reconciliation independent from row filters
 */
const getReport = async (site, kind, options = {}) => {
  let bounds;
  try {
    bounds = reportBounds(options.asOf);
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }
  const siteId = new mongoose.Types.ObjectId(String(site));
  const filter = { site: siteId };
  const isAr = kind === 'receivable';
  const [documents, payments, returns, expenses, expensePayments, accountsRaw, categories, contacts, mappings, precision] =
    await Promise.all([
      read(isAr ? Sale : PurchaseBill, { ...filter, status: { $ne: 'DRAFT' } }),
      read(isAr ? SalePayment : PurchasePayment, filter),
      read(isAr ? SaleReturn : PurchaseReturn, { ...filter, status: { $ne: 'DRAFT' } }),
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
  const { selected, informational } = selectAccounts(kind, accounts, mappings, allDocuments, contacts);
  const ledgerIds = new Set([...selected, ...(!isAr ? informational.flatMap(({ ids }) => [...ids]) : [])]);
  const superseded = await loadSupersededOpeningBalance(JournalTransaction, siteId);
  const postings = ledgerIds.size
    ? await read(JournalTransactionDetail, {
        ...filter,
        deleted: { $ne: true },
        ...postingFilter(superseded.detailIds),
        account: { $in: [...ledgerIds].map((id) => new mongoose.Types.ObjectId(id)) },
        transactionDate: { $lte: bounds.end },
      })
    : [];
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
  const journals = await read(
    JournalTransaction,
    {
      ...filter,
      $or: [
        { _id: { $in: [...refs].map((id) => new mongoose.Types.ObjectId(id)) } },
        { sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: allDocuments.map((doc) => doc._id) } },
        { transactionDetail: { $in: postings.map((posting) => posting._id) } },
      ],
    },
    {
      transactionDate: 1,
      transactionNumber: 1,
      referenceNumber: 1,
      transactionDetail: 1,
      sourceType: 1,
      sourceId: 1,
      reversedBy: 1,
      reverses: 1,
      status: 1,
      deleted: 1,
    }
  );
  const missingReversals = journals
    .map((journal) => journal.reversedBy)
    .filter((id) => id && !journals.some((journal) => idOf(journal) === idOf(id)));
  if (missingReversals.length)
    journals.push(...(await read(JournalTransaction, { ...filter, _id: { $in: missingReversals } })));
  const ownerByDetail = new Map(
    journals.flatMap((journal) => (journal.transactionDetail || []).map((id) => [idOf(id), journal]))
  );
  const ledgerRows = postings.map((posting) => ({ ...posting, journalId: ownerByDetail.get(idOf(posting))?._id }));
  const { invoices, warnings, knownJournalIds } = reconstructInvoices({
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
  const nonInvoiceJournals = new Map();
  tradeRows
    .filter((row) => !knownJournalIds.has(idOf(row.journalId)))
    .forEach((row) => {
      const journal = ownerByDetail.get(idOf(row));
      const key = idOf(journal) || idOf(row);
      const entry = nonInvoiceJournals.get(key) || {
        journalId: idOf(journal) || null,
        transactionNumber: journal?.transactionNumber || null,
        referenceNumber: journal?.referenceNumber || null,
        transactionDate: row.transactionDate,
        sourceType: journal?.sourceType || null,
        amount: 0,
        reason: journal
          ? 'Jurnal di luar faktur/pembayaran/retur yang teridentifikasi'
          : 'Baris buku besar tanpa jurnal induk',
        url: journal ? `/v1/journal/detail/${idOf(journal)}` : null,
      };
      entry.amount += signedBalance(row);
      nonInvoiceJournals.set(key, entry);
    });
  const outsideAging = isAr
    ? []
    : informational.map(({ code, ids }) => ({
        accountNumber: code,
        label:
          code === '2-10160'
            ? 'Hutang retensi (tidak termasuk umur)'
            : 'Barang diterima belum ditagih (tidak termasuk umur)',
        amount: round(
          ledgerRows.filter((row) => ids.has(idOf(row.account))).reduce((sum, row) => sum + signedBalance(row), 0)
        ),
      }));
  const futureDocuments = allDocuments.filter(
    (doc) =>
      !['DRAFT', 'VOID'].includes(doc.status) &&
      !doc.deleted &&
      doc.transactionDate &&
      !before(doc.transactionDate, bounds.end)
  );
  const futureInvoices = {
    count: futureDocuments.length,
    amount: round(futureDocuments.reduce((sum, doc) => sum + number(doc.remainingAmount), 0)),
    message: 'Faktur setelah tanggal laporan belum masuk umur; tetap dapat muncul dalam total meja kerja.',
  };
  const historicalHeads = tradeRows.filter(
    (row) => accountViews.find((account) => account.id === idOf(row.account))?.isHead
  );
  if (historicalHeads.length)
    warnings.push({
      code: 'HISTORICAL_HEAD_POSTINGS',
      message: 'Posting lama pada akun induk dihitung langsung sekali, tanpa subtotal turunan, agar saldo tidak hilang.',
    });
  return {
    kind,
    asOf: bounds.asOf,
    precision,
    groupBy: options.groupBy || 'party',
    buckets: AGING_BUCKETS,
    ...buildMatrix(invoices, { ...options, precision }),
    reconciliation: {
      scope: 'site',
      invoiceBalance: round(invoiceBalance),
      ledgerBalance: round(ledgerBalance),
      difference,
      status: difference === 0 ? 'MATCHED' : 'DIFFERENCE',
      accounts: accountViews,
      journals: [...nonInvoiceJournals.values()]
        .filter((row) => round(row.amount) !== 0)
        .map((row) => ({ ...row, amount: round(row.amount) })),
      ledgerUrl: `/v1/general-ledger?startDate=${bounds.asOf}&endDate=${bounds.asOf}&${accountViews
        .map((account) => `accountIds=${account.id}`)
        .join('&')}`,
    },
    outsideAging,
    futureInvoices,
    warnings,
  };
};

module.exports = { getReport, selectAccounts, expandAccountIds };
