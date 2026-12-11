const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { Sale } = require('./sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { SaleQuote } = require('../saleQuote/saleQuote.model');
const { SaleOrder } = require('../saleOrder/saleOrder.model');
const settingService = require('../setting/setting.service');
const agingReportService = require('../agingReport/agingReport.service');
const { buildSaleOverview } = require('./saleOverview.calc');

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
  const contacts = await mongoose
    .model('Contact')
    .find({ _id: { $in: customerIds } }, 'displayName companyName')
    .setOptions({ autopopulate: false })
    .lean();
  const customerNames = Object.fromEntries(
    contacts.map((contact) => [String(contact._id), contact.companyName || contact.displayName])
  );
  const report = await agingReportService.getReport(site, 'receivable', { precision });
  const result = buildSaleOverview({ sales, payments, returns, quotes, orders, customerNames, asOf, precision });
  return {
    ...result,
    aging: Object.fromEntries(report.buckets.map(({ key }) => [key, report.totals[key]])),
    agingAsOf: report.asOf,
    futureInvoices: report.futureInvoices,
  };
};

module.exports = { getSaleOverview };
