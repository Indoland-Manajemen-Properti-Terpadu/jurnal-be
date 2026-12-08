const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES } = require('./purchaseBill.constant');
const { AGING_BUCKETS, APP_TIMEZONE, bucketOf, daysUntilDue } = require('./purchaseBill.aging');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { RETURN_STATUS } = require('../purchaseReturn/purchaseReturn.constant');
const settingService = require('../setting/setting.service');
const { roundMoney, excelMoneyFormat } = require('../../utils/money');

const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
// `credit`: paid down payments not used yet and return credit; `netPayable`: what is owed after that credit
const MONEY_KEYS = ['totalRemaining', ...AGING_BUCKETS.map(({ key }) => key), 'credit', 'netPayable'];
// amounts are added up raw and rounded to the precision of the site at the end
const roundRow = (row, precision) => ({
  ...row,
  ...Object.fromEntries(MONEY_KEYS.map((key) => [key, roundMoney(row[key], precision)])),
});

const getOpenPayableBills = (site, vendor) =>
  PurchaseBill.find({
    site,
    ...(vendor ? { vendor } : {}),
    status: { $in: BILL_PAYABLE_STATUSES },
    remainingAmount: { $gt: 0 },
  })
    .setOptions({ autopopulate: false })
    .select('vendor remainingAmount dueDate transactionNumber vendorInvoiceNumber status')
    .lean();

const getOutstandingVendorCredits = async (site, vendor) => {
  const match = { site: new mongoose.Types.ObjectId(String(site)), deleted: false };
  if (vendor) match.vendor = new mongoose.Types.ObjectId(String(vendor));
  const [advances, returns] = await Promise.all([
    PurchasePaymentRequest.aggregate([
      { $match: { ...match, kind: PAYMENT_REQUEST_KIND.DP, status: PAYMENT_REQUEST_STATUS.PAID } },
      { $project: { vendor: 1, amount: { $subtract: ['$amount', { $ifNull: ['$advanceAppliedAmount', 0] }] } } },
      { $match: { amount: { $gt: 0 } } },
      { $group: { _id: '$vendor', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    PurchaseReturn.aggregate([
      { $match: { ...match, status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } } },
      {
        $group: {
          _id: { vendor: '$vendor', settlement: '$settlement' },
          amount: { $sum: '$creditRemaining' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);
  return { advances, returns };
};

/**
 * Accounts payable per vendor with aging and invoice detail. asOf moves the aging buckets for current balances.
 */
const getPayablesBySupplier = async (site, { asOf, vendor } = {}) => {
  const asOfDate = asOf ? moment.tz(asOf, APP_TIMEZONE).endOf('day').toDate() : new Date();
  const [bills, precision, { advances, returns }] = await Promise.all([
    getOpenPayableBills(site, vendor),
    settingService.getDecimalPrecision(site),
    getOutstandingVendorCredits(site, vendor),
  ]);

  const byVendor = new Map();
  const rowOf = (vendorId) =>
    byVendor.get(String(vendorId)) || {
      vendor: vendorId,
      billCount: 0,
      totalRemaining: 0,
      ...emptyBuckets(),
      credit: 0,
      netPayable: 0,
    };
  const invoices = bills.map((bill) => {
    const key = String(bill.vendor);
    const row = rowOf(bill.vendor);
    const daysOverdue = Math.max(0, -(daysUntilDue(bill.dueDate, asOfDate) ?? 0));
    row.billCount += 1;
    row.totalRemaining += bill.remainingAmount;
    const bucket = bucketOf(daysOverdue);
    row[bucket] += bill.remainingAmount;
    byVendor.set(key, row);
    return {
      id: String(bill._id),
      vendor: bill.vendor,
      transactionNumber: bill.transactionNumber,
      vendorInvoiceNumber: bill.vendorInvoiceNumber || '',
      dueDate: bill.dueDate || null,
      status: bill.status,
      daysOverdue,
      agingBucket: bucket,
      remainingAmount: roundMoney(bill.remainingAmount, precision),
    };
  });
  [...advances, ...returns.map((row) => ({ ...row, _id: row._id.vendor }))].forEach(({ _id: vendorId, amount }) => {
    if (!(amount > 0)) return;
    const row = rowOf(vendorId);
    row.credit += amount;
    byVendor.set(String(vendorId), row);
  });
  byVendor.forEach((row) => {
    // eslint-disable-next-line no-param-reassign
    row.netPayable = row.totalRemaining - row.credit;
  });

  // vendors are read without autopopulate: only the name is needed
  const { Contact } = mongoose.models;
  const contacts = await Contact.find(
    { site, _id: { $in: [...byVendor.keys()].filter((id) => mongoose.isValidObjectId(id)) } },
    { displayName: 1, companyName: 1 }
  )
    .setOptions({ autopopulate: false })
    .lean();
  const nameOf = new Map(contacts.map((c) => [String(c._id), c.companyName || c.displayName]));

  const vendorOf = (id) => ({ id, name: nameOf.get(String(id)) || '' });
  const rawRows = [...byVendor.values()]
    .map((row) => ({ ...row, vendor: vendorOf(row.vendor) }))
    .sort((a, b) => b.totalRemaining - a.totalRemaining);

  const totals = rawRows.reduce(
    (sum, row) => ({
      billCount: sum.billCount + row.billCount,
      ...Object.fromEntries(MONEY_KEYS.map((key) => [key, sum[key] + row[key]])),
    }),
    { billCount: 0, totalRemaining: 0, ...emptyBuckets(), credit: 0, netPayable: 0 }
  );

  return {
    asOf: asOfDate,
    precision,
    rows: rawRows.map((row) => roundRow(row, precision)),
    totals: roundRow(totals, precision),
    invoices: invoices
      .sort((a, b) => {
        const dueA = a.dueDate?.getTime() ?? Infinity;
        const dueB = b.dueDate?.getTime() ?? Infinity;
        return dueA === dueB ? a.transactionNumber.localeCompare(b.transactionNumber) : dueA - dueB;
      })
      .map((invoice) => ({ ...invoice, vendor: vendorOf(invoice.vendor) })),
  };
};

/**
 * The payables report as an Excel file.
 * @returns {Promise<Buffer>}
 */
const exportPayablesBySupplier = async (site, options) => {
  const { asOf, precision, rows, totals } = await getPayablesBySupplier(site, options);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Hutang per Vendor');

  sheet.addRow([`Hutang per Vendor per ${moment.tz(asOf, APP_TIMEZONE).format('YYYY-MM-DD')}`]).font = { bold: true };
  sheet.addRow([]);
  sheet.columns = [
    { key: 'vendor', width: 35 },
    { key: 'billCount', width: 12 },
    ...MONEY_KEYS.map((key) => ({ key, width: 20, style: { numFmt: excelMoneyFormat(precision) } })),
  ];
  const header = sheet.addRow([
    'Vendor',
    'Jumlah Faktur',
    'Total Hutang',
    ...AGING_BUCKETS.map(({ label }) => label),
    'Kredit Vendor',
    'Hutang Bersih',
  ]);
  header.font = { bold: true };

  rows.forEach((row) => {
    sheet.addRow([
      row.vendor.name,
      row.billCount,
      row.totalRemaining,
      ...AGING_BUCKETS.map(({ key }) => row[key]),
      row.credit,
      row.netPayable,
    ]);
  });
  sheet.addRow([
    'Total',
    totals.billCount,
    totals.totalRemaining,
    ...AGING_BUCKETS.map(({ key }) => totals[key]),
    totals.credit,
    totals.netPayable,
  ]).font = { bold: true };

  return workbook.xlsx.writeBuffer();
};

module.exports = {
  AGING_BUCKETS,
  bucketOf,
  getOpenPayableBills,
  getOutstandingVendorCredits,
  getPayablesBySupplier,
  exportPayablesBySupplier,
};
