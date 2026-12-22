const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { roundMoney } = require('../../utils/money');
const { Sale } = require('./sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { SaleQuote } = require('../saleQuote/saleQuote.model');
const { SaleOrder } = require('../saleOrder/saleOrder.model');
const settingService = require('../setting/setting.service');
const agingReportService = require('../agingReport/agingReport.service');
const { overviewView, customersView, workbenchInvoices } = require('../agingReport/agingReport.workbench');
const { buildSaleOverview } = require('./saleOverview.calc');

const agingSnapshotProjections = {
  documents: {
    _id: 1,
    status: 1,
    kind: 1,
    transactionNumber: 1,
    transactionDate: 1,
    dueDate: 1,
    customer: 1,
    journalTransaction: 1,
    'items.journalTransaction': 1,
    'items.accountReceivable': 1,
    finalAmount: 1,
    returnedAmount: 1,
    remainingAmount: 1,
    customerRefNumber: 1,
    referenceNumber: 1,
    emails: 1,
    emailSentAt: 1,
    saleOrder: 1,
    lateFeeAmount: 1,
    lateFeePaidAmount: 1,
    deleted: 1,
    deletedAt: 1,
    voided: 1,
    voidedAt: 1,
  },
  payments: {
    _id: 1,
    journalTransaction: 1,
    paymentDate: 1,
    amount: 1,
    overpaymentAmount: 1,
    sale: 1,
    deleted: 1,
    deletedAt: 1,
    voided: 1,
    voidedAt: 1,
  },
  returns: {
    _id: 1,
    journalTransaction: 1,
    refundJournal: 1,
    'applications.journalTransaction': 1,
    'applications.sale': 1,
    'applications.appliedAt': 1,
    'applications.amount': 1,
    'applications.voided': 1,
    'applications.voidedAt': 1,
    status: 1,
    postedAt: 1,
    transactionDate: 1,
    sale: 1,
    appliedToInvoice: 1,
    finalAmount: 1,
    refundDate: 1,
    refundAmount: 1,
    deleted: 1,
    deletedAt: 1,
    voided: 1,
    voidedAt: 1,
  },
};

/** Read one site's documents and build the sales overview at its configured money precision. */
const getSaleOverview = async (site, asOf = new Date()) => {
  const filter = { site: new mongoose.Types.ObjectId(String(site)), deleted: false };
  const monthStart = moment(asOf).tz('Asia/Jakarta').startOf('month').toDate();
  const previousMonthStart = moment(monthStart).tz('Asia/Jakarta').subtract(1, 'month').startOf('month').toDate();
  const salesFilter = {
    ...filter,
    $or: [{ remainingAmount: { $gt: 0 } }, { status: 'DRAFT' }, { transactionDate: { $gte: previousMonthStart } }],
  };
  const [sales, payments, returns, quotes, orders, precision] = await Promise.all([
    Sale.find(
      salesFilter,
      'customer transactionNumber transactionDate dueDate status remainingAmount subtotal discountAmount createdAt emailSentAt'
    )
      .setOptions({ autopopulate: false })
      .lean(),
    SalePayment.find({ ...filter, paymentDate: { $gte: monthStart } }, 'paymentDate amount')
      .setOptions({ autopopulate: false })
      .lean(),
    SaleReturn.find({ ...filter, status: 'POSTED', creditRemaining: { $gt: 0 } }, 'status creditRemaining')
      .setOptions({ autopopulate: false })
      .lean(),
    SaleQuote.find(filter, 'customer transactionNumber status validUntil total order acceptedAt createdAt')
      .setOptions({ autopopulate: false })
      .lean(),
    SaleOrder.find(
      { ...filter, status: { $in: ['DRAFT', 'CONFIRMED', 'PARTIALLY_INVOICED'] } },
      'customer transactionNumber status confirmedAt createdAt'
    )
      .setOptions({ autopopulate: false })
      .lean(),
    settingService.getDecimalPrecision(site),
  ]);
  const customerIds = [
    ...new Set([...sales, ...quotes, ...orders].map((doc) => (doc.customer ? String(doc.customer) : null)).filter(Boolean)),
  ];
  const contactsPromise = mongoose
    .model('Contact')
    .find({ _id: { $in: customerIds } }, 'displayName companyName')
    .setOptions({ autopopulate: false })
    .lean();
  const [contacts, report] = await Promise.all([
    contactsPromise,
    agingReportService.getSnapshot(site, 'receivable', {
      precision,
      asOf: moment(asOf).tz('Asia/Jakarta').format('YYYY-MM-DD'),
      projections: agingSnapshotProjections,
      profile: true,
      invoiceJournalsOnly: true,
    }),
  ]);
  const customerNames = Object.fromEntries(
    contacts.map((contact) => [String(contact._id), contact.companyName || contact.displayName])
  );
  const cards = overviewView(report, new Map()).summary;
  const result = buildSaleOverview({ sales, payments, returns, quotes, orders, customerNames, asOf, precision });
  return {
    ...result,
    receivables: {
      amount: cards.total.amount,
      count: cards.total.count,
      futureCount: report.futureInvoices.count,
      overdueCount: cards.overdue.count,
      overdue: cards.overdue.amount,
      next7Days: cards.dueInSevenDays.amount,
      later: roundMoney(
        workbenchInvoices(report)
          .filter(
            (invoice) =>
              invoice.excludedFromAging ||
              (invoice.daysPastDue === 0 &&
                (!invoice.dueDate ||
                  moment(invoice.dueDate)
                    .tz('Asia/Jakarta')
                    .startOf('day')
                    .diff(moment(asOf).tz('Asia/Jakarta').startOf('day'), 'days') > 7))
          )
          .reduce((sum, invoice) => sum + invoice.remainingAmount, 0),
        precision
      ),
    },
    customers: customersView(report, { limit: 5 }).data.map((row) => ({
      id: row.customer.id,
      name: row.customer.name,
      amount: row.total,
      count: row.invoiceCount,
      overdueCount: row.overdueCount,
      share: report.summary.total ? Math.round((row.total / report.summary.total) * 100) : 0,
    })),
    aging: Object.fromEntries(report.buckets.map(({ key }) => [key, report.totals[key]])),
    agingAsOf: report.asOf,
    futureInvoices: report.futureInvoices,
  };
};

module.exports = { getSaleOverview };
