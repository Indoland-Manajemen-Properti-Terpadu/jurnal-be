const moment = require('moment');
const { computeRunningBalances, balanceAfterJournal } = require('../journal/journal.balance');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

/**
 * Load the paginated account history used by GET /journal/account/:account.
 * Read the minimal postings once for cumulative balances; hydrate full details only after journal pagination.
 * Models are injected so large histories and date/page boundaries can be tested without a database.
 * @param {Object} params
 * @param {Object} params.JournalTransaction
 * @param {Object} params.JournalTransactionDetail
 * @param {Object} params.account account with its category and contra flag
 * @param {Object} params.filter site and transactionDetail.account
 * @param {Object} [params.options] journal pagination, sort and optional transactionDate
 * @param {number} [params.precision] display precision; balances and totals use raw amounts first
 * @returns {Promise<Object>} journal page with account-specific details, totals and cumulative balances
 */
const getAccountLedgerPage = async ({
  JournalTransaction,
  JournalTransactionDetail,
  account,
  filter,
  options = {},
  precision = DEFAULT_PRECISION,
}) => {
  const { transactionDetail, ...transactionFilterBase } = filter;
  const detailFilter = { ...transactionDetail, site: filter.site, deleted: false };
  const transactionDateRange = options.transactionDate
    ? {
        $gte: moment(options.transactionDate).startOf('day').toDate(),
        $lte: moment(options.transactionDate).endOf('day').toDate(),
      }
    : null;

  // All dates are needed even when displaying a single day or a later page. Descriptions, flags, stored balance
  // snapshots and mongoose documents are not needed for this scan (and can dominate memory on busy accounts).
  const postings = await JournalTransactionDetail.find(
    detailFilter,
    { debit: 1, credit: 1, transactionDate: 1, createdAt: 1 },
    { autopopulate: false }
  ).lean();
  const runningById = computeRunningBalances(postings, account);
  const matchingIds = postings
    .filter(
      (row) =>
        !transactionDateRange ||
        (row.transactionDate >= transactionDateRange.$gte && row.transactionDate <= transactionDateRange.$lte)
    )
    .map((row) => row._id);

  const page = await JournalTransaction.paginate(
    {
      ...transactionFilterBase,
      transactionDetail: { $in: matchingIds },
      deleted: false,
      ...(transactionDateRange ? { transactionDate: transactionDateRange } : {}),
    },
    {
      ...options,
      sortBy: options.sortBy || 'transactionDate:desc,_id:desc',
      autopopulate: false,
    }
  );
  const journals = (page.results || []).map((doc) => doc.toJSON());
  const pageDetailIds = [...new Set(journals.flatMap((journal) => journal.transactionDetail || []).map(String))];
  const detailDocs = pageDetailIds.length
    ? await JournalTransactionDetail.find(
        {
          ...detailFilter,
          _id: { $in: pageDetailIds },
          ...(transactionDateRange ? { transactionDate: transactionDateRange } : {}),
        },
        {},
        { autopopulate: false }
      )
    : [];
  const detailById = new Map(
    detailDocs.map((doc) => {
      const detail = doc.toJSON();
      return [detail.id, detail];
    })
  );
  const round = (value) => roundMoney(value, precision);

  return {
    ...page,
    precision,
    results: journals.map((journal) => {
      const details = (journal.transactionDetail || []).map((id) => detailById.get(String(id))).filter(Boolean);
      return {
        ...journal,
        transactionDetail: details.map((detail) => ({
          ...detail,
          debit: round(detail.debit || 0),
          credit: round(detail.credit || 0),
          balance: round(balanceAfterJournal([detail.id], runningById)),
        })),
        debit: round(details.reduce((total, detail) => total + (detail.debit || 0), 0)),
        credit: round(details.reduce((total, detail) => total + (detail.credit || 0), 0)),
        balance: round(
          balanceAfterJournal(
            details.map((detail) => detail.id),
            runningById
          )
        ),
      };
    }),
  };
};

module.exports = { getAccountLedgerPage };
