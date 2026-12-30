const { roundMoney } = require('../../utils/money');
const { reportBounds } = require('./agingReport.calc');
const { AGING_BUCKETS, daysBetween } = require('../purchaseBill/purchaseBill.aging');

const workbenchInvoices = (snapshot) => [
  ...snapshot.rawInvoices,
  ...(snapshot.isToday ?? snapshot.asOf === reportBounds().asOf ? snapshot.rawFutureInvoices || [] : []),
];
const pageInfo = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const matchesAging = (invoice, aging, asOf) => {
  if (!aging) return true;
  if (invoice.excludedFromAging) return false;
  if (aging === 'overdue') return invoice.daysPastDue > 0;
  if (aging === 'dueNext7') {
    if (!invoice.dueDate) return false;
    const days = daysBetween(asOf, invoice.dueDate);
    return days >= 0 && days <= 7;
  }
  return invoice.agingBucket === aging;
};
const agingOf = (invoices, precision) =>
  Object.fromEntries(
    AGING_BUCKETS.map(({ key }) => {
      const rows = invoices.filter((invoice) => invoice.agingBucket === key);
      return [
        key,
        {
          amount: roundMoney(
            rows.reduce((sum, row) => sum + row.remainingAmount, 0),
            precision
          ),
          count: rows.length,
        },
      ];
    })
  );
const invoiceView = (invoice, precision, metadata = {}) => ({
  id: invoice.id,
  transactionNumber: invoice.transactionNumber,
  customer: invoice.party,
  customerRefNumber: invoice.referenceNumber,
  transactionDate: invoice.transactionDate,
  dueDate: invoice.dueDate,
  daysPastDue: invoice.daysPastDue,
  aging: invoice.agingBucket || 'current',
  excludedFromAging: Boolean(invoice.excludedFromAging),
  // Sale consumers add the returned amount to finalAmount to display the original bill.
  finalAmount: roundMoney(invoice.originalAmount - (invoice.returnedAmount ?? 0), precision),
  paidAmount: roundMoney(invoice.paidAmount, precision),
  remainingAmount: roundMoney(invoice.remainingAmount, precision),
  returnedAmount: roundMoney(invoice.returnedAmount, precision),
  creditAppliedAmount: roundMoney(invoice.creditAppliedAmount, precision),
  outstandingLateFee: roundMoney(invoice.metadata?.outstandingLateFee || 0, precision),
  lastInvoiceEmailAt: invoice.metadata?.emailSentAt,
  canEmailInvoice: Boolean(invoice.metadata?.emails?.length || metadata.emails?.length),
  saleOrderId: invoice.metadata?.saleOrderId,
  status: invoice.metadata?.status,
});
const customersView = (
  snapshot,
  { page = 1, limit = 20, aging, sortBy = 'total', sortOrder = 'desc' } = {},
  credits = new Map()
) => {
  const groups = new Map();
  workbenchInvoices(snapshot).forEach((invoice) => {
    const group = groups.get(invoice.party.id) || { customer: invoice.party, invoices: [] };
    group.invoices.push(invoice);
    groups.set(invoice.party.id, group);
  });
  const rows = [...groups.values()]
    .filter((group) => group.invoices.some((invoice) => matchesAging(invoice, aging, snapshot.asOf)))
    .map(({ customer, invoices }) => ({
      customer,
      invoiceCount: invoices.length,
      total: roundMoney(
        invoices.reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
        snapshot.precision
      ),
      credit: roundMoney(credits.get(customer.id) || 0, snapshot.precision),
      overdueCount: invoices.filter((invoice) => invoice.daysPastDue > 0).length,
      maxDaysOverdue: Math.max(0, ...invoices.map((invoice) => invoice.daysPastDue)),
      aging: agingOf(invoices, snapshot.precision),
      agingTotal: roundMoney(
        invoices.filter((invoice) => !invoice.excludedFromAging).reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
        snapshot.precision
      ),
      futureInvoices: {
        count: invoices.filter((invoice) => invoice.excludedFromAging).length,
        amount: roundMoney(
          invoices.filter((invoice) => invoice.excludedFromAging).reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
          snapshot.precision
        ),
      },
    }));
  const field = sortBy === 'credit' ? 'credit' : 'total';
  rows.sort(
    (a, b) => (a[field] - b[field]) * (sortOrder === 'asc' ? 1 : -1) || a.customer.name.localeCompare(b.customer.name)
  );
  return {
    data: rows.slice((page - 1) * limit, page * limit),
    precision: snapshot.precision,
    pagination: pageInfo(page, limit, rows.length),
  };
};
const invoicesView = (snapshot, { page = 1, limit = 20, aging, sortBy = 'dueDate', sortOrder = 'asc' } = {}) => {
  const fields = ['dueDate', 'remainingAmount', 'transactionDate', 'finalAmount', 'paidAmount'];
  const field = fields.includes(sortBy) ? sortBy : 'dueDate';
  const value = (row) => {
    if (['dueDate', 'transactionDate'].includes(field)) return row[field] ? new Date(row[field]).getTime() : Infinity;
    return row[field];
  };
  const rows = workbenchInvoices(snapshot)
    .filter((row) => matchesAging(row, aging, snapshot.asOf))
    .map((row) => ({ ...row, finalAmount: row.originalAmount }));
  rows.sort(
    (a, b) =>
      (value(a) - value(b)) * (sortOrder === 'desc' ? -1 : 1) || a.transactionNumber.localeCompare(b.transactionNumber)
  );
  return {
    data: rows.slice((page - 1) * limit, page * limit).map((row) => invoiceView(row, snapshot.precision)),
    precision: snapshot.precision,
    pagination: pageInfo(page, limit, rows.length),
  };
};
const overviewView = (snapshot, credits) => {
  const all = workbenchInvoices(snapshot);
  const workbenchTotal = roundMoney(
    all.reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
    snapshot.precision
  );
  const future = all.filter((invoice) => invoice.excludedFromAging);
  const futureAmount = roundMoney(
    future.reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
    snapshot.precision
  );
  const due = snapshot.rawInvoices.filter((invoice) => matchesAging(invoice, 'dueNext7', snapshot.asOf));
  return {
    asOf: snapshot.asOf,
    precision: snapshot.precision,
    summary: {
      total: {
        amount: workbenchTotal,
        count: all.length,
      },
      customerCount: new Set(all.map((invoice) => invoice.party.id)).size,
      agingTotal: { amount: snapshot.summary.total, count: snapshot.summary.invoiceCount },
      overdue: {
        ...snapshot.summary.overdue,
        oldestDays: Math.max(0, ...snapshot.rawInvoices.map((invoice) => invoice.daysPastDue)),
      },
      dueInSevenDays: {
        amount: roundMoney(
          due.reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
          snapshot.precision
        ),
        count: due.length,
      },
      customerCredit: {
        amount: roundMoney(
          [...credits.values()].reduce((sum, amount) => sum + amount, 0),
          snapshot.precision
        ),
        customerCount: credits.size,
      },
    },
    aging: agingOf(snapshot.rawInvoices, snapshot.precision),
    agingAsOf: snapshot.asOf,
    futureInvoices: { ...snapshot.futureInvoices, count: future.length, amount: futureAmount },
    // Only the ledger rebuild of a past date has something to reconcile; see the aging report for today.
    ...(snapshot.reconciliation && {
      reconciliation: {
        ...snapshot.reconciliation,
        forward: {
          adjustment: roundMoney(snapshot.summary.total - workbenchTotal, snapshot.precision),
          invoiceCount: future.length,
          roundingAdjustment: roundMoney(snapshot.summary.total - workbenchTotal + futureAmount, snapshot.precision),
        },
      },
    }),
  };
};
/** Legacy sales cards share the aging snapshot, with an optional invoice-date filter. */
const receivableSummaryView = (snapshot, dateRange) => {
  const invoices = workbenchInvoices(snapshot).filter(
    (invoice) =>
      !dateRange ||
      ((!dateRange.$gte || new Date(invoice.transactionDate) >= dateRange.$gte) &&
        (!dateRange.$lte || new Date(invoice.transactionDate) <= dateRange.$lte))
  );
  const overdue = invoices.filter((invoice) => invoice.daysPastDue > 0);
  const notDue = invoices.filter((invoice) => invoice.daysPastDue === 0);
  const amountOf = (rows) =>
    roundMoney(
      rows.reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
      snapshot.precision
    );
  return {
    overdue: {
      amount: amountOf(overdue),
      count: overdue.length,
      oldestDueDate: overdue.map((row) => row.dueDate).sort((a, b) => new Date(a) - new Date(b))[0] || null,
    },
    notDue: { amount: amountOf(notDue), count: notDue.length },
    total: { amount: amountOf(invoices), count: invoices.length },
    futureInvoices: {
      count: invoices.filter((invoice) => invoice.excludedFromAging).length,
      amount: amountOf(invoices.filter((invoice) => invoice.excludedFromAging)),
    },
    agingTotal: {
      amount: amountOf(invoices.filter((invoice) => !invoice.excludedFromAging)),
      count: invoices.filter((invoice) => !invoice.excludedFromAging).length,
    },
  };
};
module.exports = {
  workbenchInvoices,
  receivableSummaryView,
  pageInfo,
  matchesAging,
  agingOf,
  invoiceView,
  customersView,
  invoicesView,
  overviewView,
};
