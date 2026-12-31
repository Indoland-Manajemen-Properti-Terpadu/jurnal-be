const mongoose = require('mongoose');
const moment = require('moment-timezone');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { Sale } = require('./sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { SaleQuote } = require('../saleQuote/saleQuote.model');
const { SaleOrder } = require('../saleOrder/saleOrder.model');
const settingService = require('../setting/setting.service');
const { buildSaleOverview } = require('./saleOverview.calc');

/** Read one site's documents and build the sales overview at its configured money precision. */
const getSaleOverview = async (site, { startDate, endDate, period } = {}, asOf = new Date()) => {
  const parseDate = (value) => moment.tz(value, 'YYYY-MM-DD', true, 'Asia/Jakarta');
  if ((startDate && !parseDate(startDate).isValid()) || (endDate && !parseDate(endDate).isValid())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal periode tidak valid');
  }
  if (startDate && endDate && parseDate(startDate).isAfter(parseDate(endDate))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal awal tidak boleh setelah tanggal akhir');
  }
  if (period && period !== 'all') throw new ApiError(httpStatus.BAD_REQUEST, 'Periode tidak valid');
  const filter = { site: new mongoose.Types.ObjectId(String(site)), deleted: false };
  // One date alone leaves the other side open, like the lists; without dates it is the running month.
  const range = period === 'all' ? undefined : {};
  if (range && startDate) range.$gte = parseDate(startDate).startOf('day').toDate();
  if (range && endDate) range.$lt = parseDate(endDate).add(1, 'day').startOf('day').toDate();
  if (range && !startDate && !endDate) {
    range.$gte = moment(asOf).tz('Asia/Jakarta').startOf('month').toDate();
    range.$lt = moment(asOf).tz('Asia/Jakarta').endOf('month').add(1, 'millisecond').toDate();
  }
  const dateFilter = range ? { transactionDate: range } : {};
  const previousMonthStart = moment(asOf).tz('Asia/Jakarta').subtract(1, 'month').startOf('month').toDate();
  const currentMonthStart = moment(asOf).tz('Asia/Jakarta').startOf('month').toDate();
  const [sales, payments, returns, quotes, orders, precision, outside, comparisonSales] = await Promise.all([
    Sale.find(
      { ...filter, ...dateFilter },
      'customer transactionNumber transactionDate dueDate status remainingAmount subtotal discountAmount createdAt emailSentAt'
    )
      .setOptions({ autopopulate: false })
      .lean(),
    SalePayment.find({ ...filter, ...(range ? { paymentDate: range } : {}) }, 'paymentDate amount')
      .setOptions({ autopopulate: false })
      .lean(),
    SaleReturn.find({ ...filter, ...dateFilter, status: 'POSTED', creditRemaining: { $gt: 0 } }, 'status creditRemaining')
      .setOptions({ autopopulate: false })
      .lean(),
    SaleQuote.find(
      { ...filter, ...dateFilter },
      'customer transactionNumber status validUntil total order acceptedAt createdAt'
    )
      .setOptions({ autopopulate: false })
      .lean(),
    SaleOrder.find(
      { ...filter, ...dateFilter, status: { $in: ['DRAFT', 'CONFIRMED', 'PARTIALLY_INVOICED'] } },
      'customer transactionNumber status confirmedAt createdAt'
    )
      .setOptions({ autopopulate: false })
      .lean(),
    settingService.getDecimalPrecision(site),
    range
      ? Sale.aggregate([
          {
            $match: {
              ...filter,
              status: { $nin: ['DRAFT', 'VOID'] },
              remainingAmount: { $gt: 0 },
              $or: [
                ...(range.$gte ? [{ transactionDate: { $lt: range.$gte } }] : []),
                ...(range.$lt ? [{ transactionDate: { $gte: range.$lt } }] : []),
              ],
            },
          },
          { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$remainingAmount' } } },
        ])
      : [],
    Sale.find(
      { ...filter, transactionDate: { $gte: previousMonthStart, $lt: currentMonthStart } },
      'status transactionDate subtotal discountAmount'
    )
      .setOptions({ autopopulate: false })
      .lean(),
  ]);
  const customerIds = [
    ...new Set([...sales, ...quotes, ...orders].map((doc) => (doc.customer ? String(doc.customer) : null)).filter(Boolean)),
  ];
  const contactsPromise = mongoose
    .model('Contact')
    .find({ _id: { $in: customerIds } }, 'displayName companyName')
    .setOptions({ autopopulate: false })
    .lean();
  const contacts = await contactsPromise;
  const customerNames = Object.fromEntries(
    contacts.map((contact) => [String(contact._id), contact.companyName || contact.displayName])
  );
  const result = buildSaleOverview({
    sales,
    payments,
    returns,
    quotes,
    orders,
    comparisonSales,
    selectedPeriod: true,
    customerNames,
    asOf,
    precision,
  });
  return {
    ...result,
    outsidePeriod: {
      count: outside[0]?.count || 0,
      amount: roundMoney(outside[0]?.amount || 0, precision),
    },
  };
};

module.exports = { getSaleOverview };
