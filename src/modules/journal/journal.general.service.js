const moment = require('moment');
const { JournalTransaction } = require('./journal.model');
const journalService = require('./journal.service');
const settingService = require('../setting/setting.service');
const { getModuleFilter } = require('./journal.source');
const { toReportJournal, buildModuleCounts, buildSummary, generalJournalSort } = require('./journal.general');
const { resolvePeriod } = require('../../utils/reportFilter');
const { normalize, labels } = require('../../utils/reportTags');

/** The filter of a query the way mongoose casts it (ids, dates), so it can be used in an aggregation. */
const castFilter = (filter) => JournalTransaction.find(filter).cast(JournalTransaction);

/** Journal count and the debit and credit of all their lines. */
const loadTotals = async (filter) => {
  const [row] = await JournalTransaction.aggregate([
    { $match: castFilter(filter) },
    { $lookup: { from: 'journaltransactiondetails', localField: 'transactionDetail', foreignField: '_id', as: 'lines' } },
    { $addFields: { lines: { $filter: { input: '$lines', cond: { $ne: ['$$this.deleted', true] } } } } },
    {
      $group: {
        _id: null,
        journalCount: { $sum: 1 },
        debit: { $sum: { $sum: '$lines.debit' } },
        credit: { $sum: { $sum: '$lines.credit' } },
      },
    },
  ]);
  return { journalCount: row ? row.journalCount : 0, debit: row ? row.debit : 0, credit: row ? row.credit : 0 };
};

const loadModuleCounts = (filter) =>
  JournalTransaction.aggregate([
    { $match: castFilter(filter) },
    {
      $group: {
        _id: { $cond: [{ $eq: ['$transactionType', 'OPENING_BALANCE'] }, 'OPENING_BALANCE', '$sourceType'] },
        count: { $sum: 1 },
      },
    },
  ]).then((rows) => buildModuleCounts(rows));

/** The period of the report: a preset (this month, ...) or the given dates. */
const periodOf = ({ period, startDate, endDate }) => resolvePeriod(period || 'custom', { startDate, endDate });

/**
 * General journal: the journals of a period in chronological order, each with its debit lines first, then its credit
 * lines and a total. `summary` and `modules` cover every journal that matches the filters, not only the page.
 * @param {Object} params
 * @param {string} params.site
 * @param {Object} params.filters period, startDate, endDate, search, modules, status, accounts, transactionType
 * @param {string} [params.order] asc (default, chronological) or desc
 * @param {number} [params.page]
 * @param {number} [params.limit]
 * @returns {Promise<Object>}
 */
module.exports.getGeneralJournal = async ({ site, filters = {}, order = 'asc', page = 1, limit = 50 }) => {
  const { period, startDate, endDate, ...rest } = filters;
  const selection = normalize(rest.tagIds, rest.untagged);
  delete rest.tagIds;
  delete rest.untagged;
  if (selection.ids.length) rest.tags = selection.ids;
  if (selection.untagged) rest.untagged = true;
  const range = periodOf({ period, startDate, endDate });
  const precision = await settingService.getDecimalPrecision(site);

  // the module filter is left out of the counts, so the filter can show how many journals each module has
  const base = await journalService.resolveJournalFilter(site, {
    ...rest,
    modules: undefined,
    startDate: range.startDate,
    endDate: range.endDate,
    searchAccounts: true,
  });
  const moduleConditions = []
    .concat(rest.modules || [])
    .map(getModuleFilter)
    .filter(Boolean);
  const filter = moduleConditions.length ? { ...base, $and: [...(base.$and || []), { $or: moduleConditions }] } : base;

  const [paginated, totals, modules] = await Promise.all([
    JournalTransaction.paginate(filter, { sortBy: generalJournalSort(order), page, limit, autopopulate: false }),
    loadTotals(filter),
    loadModuleCounts(base),
  ]);
  const journals = await journalService.attachJournalDetails((paginated.results || []).map((doc) => doc.toJSON()));

  return {
    startDate: moment(range.startDate).format('YYYY-MM-DD'),
    endDate: moment(range.endDate).format('YYYY-MM-DD'),
    precision,
    tagLabels: await labels(site, selection),
    summary: buildSummary(totals, precision),
    modules,
    results: journals.map((journal) => toReportJournal(journal, precision)),
    page: paginated.page,
    limit: paginated.limit,
    totalPages: paginated.totalPages,
    totalResults: paginated.totalResults,
  };
};

/**
 * Every journal of the report for an export (no paging), with the summary.
 * @param {Object} params same filters as `getGeneralJournal`
 * @param {number} [params.maxJournals]
 * @param {string} [params.format] named in the message when the cap is exceeded
 */
module.exports.getGeneralJournalForExport = async ({ site, filters = {}, order = 'asc', maxJournals, format }) => {
  const { period, startDate, endDate, ...rest } = filters;
  const selection = normalize(rest.tagIds, rest.untagged);
  delete rest.tagIds;
  delete rest.untagged;
  if (selection.ids.length) rest.tags = selection.ids;
  if (selection.untagged) rest.untagged = true;
  const range = periodOf({ period, startDate, endDate });
  const exportFilters = { ...rest, startDate: range.startDate, endDate: range.endDate, searchAccounts: true };
  const [journals, precision, totals] = await Promise.all([
    journalService.getAllJournalTransactions({
      site,
      filters: exportFilters,
      sortBy: generalJournalSort(order),
      maxJournals,
      format,
    }),
    settingService.getDecimalPrecision(site),
    journalService.resolveJournalFilter(site, exportFilters).then((filter) => loadTotals(filter)),
  ]);
  return {
    startDate: moment(range.startDate).format('YYYY-MM-DD'),
    endDate: moment(range.endDate).format('YYYY-MM-DD'),
    precision,
    tagLabels: await labels(site, selection),
    summary: buildSummary(totals, precision),
    results: journals.map((journal) => toReportJournal(journal, precision)),
  };
};
