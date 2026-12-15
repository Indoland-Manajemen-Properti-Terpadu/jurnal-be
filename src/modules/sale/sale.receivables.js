const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Sale } = require('./sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { RETURN_STATUS } = require('../saleReturn/saleReturn.constant');
const { SaleOrder } = require('../saleOrder/saleOrder.model');
const { ORDER_STATUS } = require('../saleOrder/saleOrder.constant');
const { buildInvoiceList } = require('../saleOrder/saleOrder.logic');
const { Contact } = require('../contact/contact.model');
const agingReportService = require('../agingReport/agingReport.service');
const {
  agingOf,
  invoiceView,
  customersView,
  invoicesView,
  overviewView,
  workbenchInvoices,
} = require('../agingReport/agingReport.workbench');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { RECEIVABLE_BUCKETS, toCsv } = require('./sale.receivables.calc');

const EXPORT_LIMIT = 50000;
const asObjectId = (value) => new mongoose.Types.ObjectId(String(value));
const siteMatch = (site) => ({ site: asObjectId(site), deleted: false });
const idText = (value) => String(value && value._id ? value._id : value);
const aggregateTotal = (rows) => rows[0] || {};
const customerCredits = async (site) => {
  const rows = await SaleReturn.aggregate([
    { $match: { ...siteMatch(site), status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } } },
    { $group: { _id: '$customer', amount: { $sum: '$creditRemaining' } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.amount]));
};

/** Meja kerja uses the same dated invoices, including negatives, as the aging report. */
const getCustomers = async (site, options = {}) => {
  const [snapshot, credits] = await Promise.all([
    agingReportService.getSnapshot(site, 'receivable', options),
    customerCredits(site),
  ]);
  return customersView(snapshot, options, credits);
};

/** Preserve invoice action metadata while sourcing monetary values from the shared snapshot. */
const getInvoices = async (site, options = {}) => {
  const snapshot = await agingReportService.getSnapshot(site, 'receivable', { ...options, partyId: options.customer });
  const result = invoicesView(snapshot, options);
  // Contact email availability controls the existing send-invoice action.
  const customers = await Contact.find({ site, _id: { $in: result.data.map((row) => row.customer.id) } })
    .setOptions({ autopopulate: false })
    .select('emails')
    .lean();
  const byId = new Map(customers.map((customer) => [String(customer._id), customer]));
  result.data = result.data.map((row) => ({
    ...row,
    canEmailInvoice: row.canEmailInvoice || Boolean(byId.get(row.customer.id)?.emails?.length),
  }));
  return result;
};

/** Cards, aging buckets, and reconciliation share one snapshot and one precision lookup. */
const getOverview = async (site, options = {}) => {
  const [snapshot, credits] = await Promise.all([
    agingReportService.getSnapshot(site, 'receivable', options),
    customerCredits(site),
  ]);
  return overviewView(snapshot, credits);
};

/** Customer drawer data: open invoices, available credit, recent cash receipts, and orders not fully invoiced. */
const getCustomerDetail = async (site, customerId) => {
  const siteId = asObjectId(site);
  const id = asObjectId(customerId);
  const customer = await Contact.findOne({ _id: id, site: siteId, deleted: false })
    .setOptions({ autopopulate: false })
    .select('displayName companyName contactNumber emails phoneNumber address')
    .lean();
  if (!customer) throw new ApiError(httpStatus.NOT_FOUND, 'Pelanggan tidak ditemukan');

  const orderFilter = {
    site: siteId,
    customer: id,
    deleted: false,
    status: { $in: [ORDER_STATUS.CONFIRMED, ORDER_STATUS.PARTIALLY_INVOICED] },
  };
  const [snapshot, creditRows, orders, orderCount] = await Promise.all([
    agingReportService.getSnapshot(site, 'receivable', { partyId: String(customerId) }),
    SaleReturn.aggregate([
      { $match: { ...siteMatch(site), customer: id, status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$creditRemaining' }, count: { $sum: 1 } } },
    ]),
    SaleOrder.find(orderFilter)
      .setOptions({ autopopulate: false })
      .select('transactionNumber transactionDate targetDate total invoices items status')
      .sort({ targetDate: 1, transactionDate: 1 })
      .limit(10)
      .lean(),
    SaleOrder.countDocuments(orderFilter),
  ]);

  const { precision } = snapshot;
  const invoices = workbenchInvoices(snapshot);
  const invoiceCount = invoices.length;
  const relatedSaleIds = orders.flatMap((order) => (order.invoices || []).map((entry) => entry.sale));
  const [payments, relatedSales] = await Promise.all([
    SalePayment.aggregate([
      { $match: { ...siteMatch(site) } },
      {
        $lookup: {
          from: Sale.collection.name,
          let: { saleId: '$sale' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$saleId'] },
                    { $eq: ['$site', siteId] },
                    { $eq: ['$customer', id] },
                    { $eq: ['$deleted', false] },
                  ],
                },
              },
            },
            { $project: { transactionNumber: 1 } },
          ],
          as: 'saleRow',
        },
      },
      { $unwind: '$saleRow' },
      { $sort: { paymentDate: -1, createdAt: -1 } },
      { $limit: 10 },
      {
        $project: {
          sale: 1,
          saleNumber: '$saleRow.transactionNumber',
          transactionNumber: 1,
          paymentDate: 1,
          amount: 1,
          memo: 1,
        },
      },
    ]),
    relatedSaleIds.length
      ? Sale.find({ _id: { $in: relatedSaleIds }, site: siteId })
          .setOptions({ autopopulate: false })
          .select('transactionNumber transactionDate status finalAmount returnedAmount')
          .lean()
      : [],
  ]);
  const saleById = new Map(relatedSales.map((sale) => [idText(sale._id), sale]));
  const credit = aggregateTotal(creditRows);
  const round = (value) => roundMoney(Number(value) || 0, precision);
  const displayName = customer.companyName || customer.displayName || '';
  const aging = agingOf(invoices, precision);

  return {
    precision,
    customer: {
      id: customer._id,
      name: displayName,
      displayName: customer.displayName || displayName,
      contactNumber: customer.contactNumber || '',
      phoneNumber: customer.phoneNumber || '',
      emails: customer.emails || [],
      address: customer.address || '',
    },
    totalReceivable: round(invoices.reduce((sum, invoice) => sum + invoice.remainingAmount, 0)),
    agingTotal: snapshot.summary.total,
    futureInvoices: {
      count: invoices.filter((invoice) => invoice.excludedFromAging).length,
      amount: round(
        invoices.filter((invoice) => invoice.excludedFromAging).reduce((sum, invoice) => sum + invoice.remainingAmount, 0)
      ),
    },
    creditAvailable: round(credit.amount),
    aging,
    invoices: {
      data: invoices.slice(0, 100).map((invoice) => invoiceView(invoice, precision, customer)),
      pagination: { total: invoiceCount, limit: 100, hasMore: invoiceCount > 100 },
    },
    payments: payments.map((payment) => ({
      id: payment._id,
      invoiceId: payment.sale,
      invoiceNumber: payment.saleNumber || '',
      transactionNumber: payment.transactionNumber,
      paymentDate: payment.paymentDate,
      amount: round(payment.amount),
      memo: payment.memo || '',
    })),
    upcomingOrders: {
      data: orders.map((order) => ({
        id: order._id,
        transactionNumber: order.transactionNumber,
        transactionDate: order.transactionDate,
        targetDate: order.targetDate,
        status: order.status,
        total: round(order.total),
        ...buildInvoiceList({ ...order, precision }, [...saleById.values()]),
      })),
      total: orderCount,
    },
  };
};

const exportCsv = async (site, options = {}) => {
  const { view = 'invoices', limit = EXPORT_LIMIT + 1 } = options;
  const query = { ...options, page: 1, limit };
  const result = view === 'customers' ? await getCustomers(site, query) : await getInvoices(site, query);
  if (result.pagination.total > EXPORT_LIMIT) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Terlalu banyak baris untuk diekspor. Tambahkan filter lalu coba lagi.');
  }
  if (view === 'customers') {
    const headers = [
      'Pelanggan',
      'Jumlah Faktur',
      'Belum Jatuh Tempo',
      '1-30 Hari',
      '31-60 Hari',
      '61-90 Hari',
      '> 90 Hari',
      'Total Piutang',
      'Kredit Tersedia',
      'Faktur Terlambat',
      'Terlambat Terlama (Hari)',
    ];
    const rows = result.data.map((row) => [
      row.customer.name,
      row.invoiceCount,
      ...RECEIVABLE_BUCKETS.map(({ key }) => row.aging[key].amount),
      row.total,
      row.credit,
      row.overdueCount,
      row.maxDaysOverdue,
    ]);
    return toCsv(headers, rows);
  }
  const headers = [
    'No. Faktur',
    'Pelanggan',
    'Tanggal',
    'Jatuh Tempo',
    'Hari Terlambat',
    'Total Faktur (Sebelum Retur)',
    'Dibayar',
    'Retur',
    'Kredit Digunakan',
    'Sisa Tagihan',
    'Email Faktur Terakhir',
  ];
  const rows = result.data.map((row) => [
    row.transactionNumber,
    row.customer?.name || '',
    row.transactionDate ? new Date(row.transactionDate).toISOString().slice(0, 10) : '',
    row.dueDate ? new Date(row.dueDate).toISOString().slice(0, 10) : '',
    row.daysPastDue,
    row.finalAmount + row.returnedAmount,
    row.paidAmount,
    row.returnedAmount,
    row.creditAppliedAmount,
    row.remainingAmount,
    row.lastInvoiceEmailAt ? new Date(row.lastInvoiceEmailAt).toISOString() : '',
  ]);
  return toCsv(headers, rows);
};

module.exports = { getOverview, getCustomers, getInvoices, getCustomerDetail, exportCsv };
