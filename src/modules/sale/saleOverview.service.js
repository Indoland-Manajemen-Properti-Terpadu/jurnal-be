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

const agingSnapshotProjections = require('./sale.agingProjections');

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
