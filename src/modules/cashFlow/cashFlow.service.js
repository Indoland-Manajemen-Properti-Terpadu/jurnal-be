const moment = require('moment');
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { JournalTransaction } = require('../journal/journal.model');
const { Account } = require('../account/account.model');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { resolveCashPeriods } = require('./cashFlow.period');
const { roundMoney } = require('../../utils/money');
const { buildTable, detailRows } = require('./cashFlow.table');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const config = require('../../config/config');
const settingService = require('../setting/setting.service');
const { CashFlowConfig } = require('./cashFlow.model');
const { buildJournalCashFlow, buildPeriodColumns, RAW } = require('./cashFlow.statement');
const { LINES, GROUPS, resolveMappings, mappingAccount, idOf } = require('./cashFlow.mapping');
const { attachSources } = require('./cashFlow.sources');
const reportTags = require('../../utils/reportTags');

const taxNumbers = () => (config.incomeTaxAccountNumbers?.length ? config.incomeTaxAccountNumbers : undefined);
const accountsOf = (site) =>
  Account.find({ site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
    .lean();

/** Read the effective per-site cash scope and receipt/payment mappings; this never creates configuration. */
const getMappings = async (site) => {
  const [accounts, saved] = await Promise.all([accountsOf(site), CashFlowConfig.findOne({ site }).lean()]);
  const mappings = resolveMappings(accounts, saved?.entries, taxNumbers());
  return {
    lines: LINES,
    groups: GROUPS,
    entries: (saved?.entries || []).map((entry) => ({ ...entry, account: idOf(entry.account) })),
    overrideAccountIds: (saved?.entries || []).map((entry) => idOf(entry.account)),
    accounts: accounts
      .filter((account) => !isHeadAccount(account))
      .map((account) => mappingAccount(account, mappings.get(idOf(account)))),
  };
};

/** Replace site overrides atomically. Empty entries restore defaults; only leaf accounts of this site are accepted. */
const updateMappings = async (site, entries) => {
  const ids = entries.map((entry) => entry.account);
  const accounts = await Account.find({ _id: { $in: ids }, site, deleted: false, isArchived: { $ne: true } })
    .setOptions({ autopopulate: false })
    .select('_id')
    .lean();
  if (accounts.length !== ids.length || new Set(ids).size !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pemetaan harus memakai akun aktif yang unik dan berasal dari site ini');
  }
  await assertPostableAccounts(ids, { force: true });
  await CashFlowConfig.findOneAndUpdate({ site }, { $set: { entries } }, { upsert: true, new: true, runValidators: true });
  logger.info('Pemetaan arus kas diperbarui', { site: String(site), accounts: entries.length });
  return getMappings(site);
};

const loadPeriod = async (siteId, { startDate: start, endDate: end }, options) => {
  const { comparison, tagFilter } = options;
  const [openingRows, ledgerRows, journalDocs] = await Promise.all([
    JournalTransactionDetail.aggregate([
      { $match: { site: siteId, deleted: false, transactionDate: { $lt: start }, ...tagFilter.match } },
      {
        $group: {
          _id: '$account',
          debit: { $sum: { $ifNull: ['$debit', 0] } },
          credit: { $sum: { $ifNull: ['$credit', 0] } },
        },
      },
    ]),
    JournalTransactionDetail.aggregate([
      { $match: { site: siteId, deleted: false, transactionDate: { $gte: start, $lte: end }, ...tagFilter.match } },
      {
        $group: {
          _id: {
            account: '$account',
            month: {
              $dateToString: {
                format: comparison === 'yearly' ? '%Y' : '%Y-%m',
                date: '$transactionDate',
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              },
            },
          },
          debit: { $sum: { $ifNull: ['$debit', 0] } },
          credit: { $sum: { $ifNull: ['$credit', 0] } },
        },
      },
    ]),
    JournalTransaction.find({
      site: siteId,
      deleted: false,
      transactionDate: { $gte: start, $lte: end },
      ...(tagFilter.selected ? { transactionDetail: { $in: tagFilter.detailIds } } : {}),
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'transactionDetail', match: { site: siteId, deleted: false }, options: { autopopulate: false } })
      .populate({
        path: 'reverses',
        match: { site: siteId },
        select: 'transactionDate sourceType sourceId',
        options: { autopopulate: false },
      })
      .populate({ path: 'reversedBy', match: { site: siteId }, select: 'transactionDate', options: { autopopulate: false } })
      .sort({ transactionDate: 1, transactionNumber: 1 })
      .lean(),
  ]);
  const journals = await attachSources(
    journalDocs.map((journal) => ({
      ...journal,
      cancelledPair: !!(
        (journal.reverses && moment(journal.reverses.transactionDate).isSame(journal.transactionDate, 'day')) ||
        (journal.reversedBy && moment(journal.reversedBy.transactionDate).isSame(journal.transactionDate, 'day'))
      ),
      sourceType: journal.sourceType || journal.reverses?.sourceType,
      sourceId: journal.sourceId || journal.reverses?.sourceId,
    })),
    siteId
  );
  const ledgerPeriodById = new Map();
  const ledgerColumns = new Map();
  ledgerRows.forEach((row) => {
    const id = String(row._id.account);
    if (!ledgerColumns.has(row._id.month)) ledgerColumns.set(row._id.month, new Map());
    ledgerColumns.get(row._id.month).set(id, { debit: row.debit, credit: row.credit });
    const current = ledgerPeriodById.get(id) || { debit: 0, credit: 0 };
    ledgerPeriodById.set(id, { debit: current.debit + row.debit, credit: current.credit + row.credit });
  });
  const params = {
    ...options,
    journals,
    ledgerPeriodById,
    ledgerColumns,
    openingById: new Map(openingRows.map((row) => [String(row._id), { debit: row.debit, credit: row.credit }])),
  };
  const report = buildJournalCashFlow(params);
  return {
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    ...report,
    summary: { ...report.summary, openingAsOf: moment(start).subtract(1, 'day').format('YYYY-MM-DD') },
    ...(comparison === 'monthly' ? { months: buildPeriodColumns(params, start, end) } : {}),
    ...(comparison === 'yearly' ? { years: buildPeriodColumns(params, start, end, 'year') } : {}),
  };
};

/**
 * Load shared site settings once. A comparison range has its own opening balance and ledger.
 * @param {Object} query validated cash flow filters and authenticated site
 * @returns {Promise<Object>} cash flow, period columns and aligned statement rows
 */
const getCashFlow = async (query) => {
  const {
    site,
    comparison = 'none',
    method = 'direct',
    detail = 'summary',
    showZero = false,
    includeTransactions = false,
    includeAccounts = true,
    includeReconciliation = true,
    includeNonCash = false,
  } = query;
  const siteId = new mongoose.Types.ObjectId(site);
  const tagFilter = await reportTags.resolve(site, query.tagIds, query.untagged);
  const { period, current, compare } = resolveCashPeriods(query);
  const [accounts, saved, format] = await Promise.all([
    accountsOf(siteId),
    CashFlowConfig.findOne({ site: siteId }).lean(),
    settingService.getReportNumberFormat(site),
  ]);
  const options = {
    accounts,
    mappings: saved?.entries,
    method,
    comparison,
    detail,
    showZero,
    includeTransactions,
    precision: format.precision,
    tagFilter,
    incomeTaxAccountNumbers: taxNumbers(),
  };
  const [main, comparisonReport] = await Promise.all([
    loadPeriod(siteId, current, options),
    compare ? loadPeriod(siteId, compare, options) : null,
  ]);
  const report = {
    ...main,
    period,
    comparison,
    ...format,
    tagLabels: tagFilter.labels,
    includeAccounts,
    includeReconciliation,
    includeNonCash,
    ...(comparisonReport ? { compare: comparisonReport } : {}),
  };
  return { ...report, ...buildTable(report) };
};

/** Load the journals for a single report cell, using its exact date range and optional account. */
const getTransactions = async (query) => {
  const report = await getCashFlow({ ...query, detail: 'summary', includeTransactions: true });
  const transactions = detailRows(report, query);
  const { startDate, endDate, precision, negativeFormat } = report;
  return {
    startDate,
    endDate,
    precision,
    negativeFormat,
    lineKey: query.lineKey,
    transactions,
    journalCount: new Set(transactions.map((entry) => entry.journalId)).size,
    total: roundMoney(
      transactions.reduce((sum, entry) => sum + (entry[RAW] ?? entry.amount), 0),
      precision
    ),
  };
};

module.exports = { getCashFlow, getMappings, updateMappings, getTransactions };
