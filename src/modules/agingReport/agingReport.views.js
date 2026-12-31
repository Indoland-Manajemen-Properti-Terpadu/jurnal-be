const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const { roundAll, roundMoney } = require('../../utils/money');
const {
  buildMatrix,
  byDueDate,
  filterInvoices,
  groupInvoices,
  groupOf,
  percentagesOf,
  roundGroup,
  roundInvoice,
  summaryOf,
} = require('./agingReport.calc');

/** What the page shows first: the totals, the aging buckets and the ledger check, all of the whole report date. */
const overviewView = ({ invoices, signatures, ...position }) => {
  const grouped = groupInvoices(invoices);
  return {
    ...position,
    buckets: AGING_BUCKETS,
    summary: summaryOf(invoices, grouped, position.precision),
    aging: Object.fromEntries(
      AGING_BUCKETS.map(({ key }) => [
        key,
        { amount: roundMoney(grouped.totals[key], position.precision), count: grouped.counts[key] },
      ])
    ),
  };
};

/**
 * One page of the table. The totals are those of every row the filter leaves, not of the page.
 * A row carries its invoice only when the table lists invoices; otherwise `invoicesView` reads them.
 */
const rowsView = (position, { groupBy = 'party', search, bucket, page = 1, limit = 50 } = {}) => {
  const { kind, asOf, precision } = position;
  const { groups, totals } = groupInvoices(filterInvoices(position.invoices, { search, bucket }), groupBy);
  return {
    kind,
    asOf,
    precision,
    groupBy,
    rows: groups.slice((page - 1) * limit, page * limit).map(({ invoices, ...row }) => ({
      ...roundGroup(row, precision),
      ...(groupBy === 'invoice' ? { invoice: roundInvoice(invoices[0], precision) } : {}),
    })),
    totals: roundAll(totals, precision),
    percentages: percentagesOf(totals, precision),
    pagination: { page, limit, total: groups.length, totalPages: Math.ceil(groups.length / limit) },
  };
};

/** The invoices behind one table row, under the same search and bucket. */
const invoicesView = ({ invoices, precision }, { groupBy = 'party', groupId, search, bucket } = {}) =>
  filterInvoices(invoices, { search, bucket })
    .filter((invoice) => groupOf(invoice, groupBy).id === groupId)
    .sort(byDueDate)
    .map((invoice) => roundInvoice(invoice, precision));

/** The complete report as the file builders read it, from the same position as the page. */
const exportView = ({ invoices, signatures, ...position }) => ({
  ...position,
  groupBy: 'party',
  buckets: AGING_BUCKETS,
  ...buildMatrix(invoices, { precision: position.precision }),
});

module.exports = { overviewView, rowsView, invoicesView, exportView };
