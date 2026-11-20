const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES } = require('./purchaseBill.constant');
const { AGING_BUCKETS, bucketOf } = require('./purchaseBill.aging');
const settingService = require('../setting/setting.service');
const { roundMoney, excelMoneyFormat } = require('../../utils/money');

const DAY_MS = 24 * 60 * 60 * 1000;

const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
// `credit`: paid down payments not used yet and return credit; `netPayable`: what is owed after that credit
const MONEY_KEYS = ['totalRemaining', ...AGING_BUCKETS.map(({ key }) => key), 'credit', 'netPayable'];
// amounts are added up raw and rounded to the precision of the site at the end
const roundRow = (row, precision) => ({
  ...row,
  ...Object.fromEntries(MONEY_KEYS.map((key) => [key, roundMoney(row[key], precision)])),
});

/**
 * Accounts payable per vendor with aging: the verified bills that still owe money, by days past their due
 * date as of `asOf`. The amounts are what is owed now; `asOf` only moves the aging buckets.
 * @param {string} site
 * @param {Object} [options]
 * @param {Date|string} [options.asOf=now]
 * @param {string} [options.vendor] - only this vendor
 * @returns {Promise<{asOf: Date, precision: number, rows: Array, totals: Object}>}
 */
const getPayablesBySupplier = async (site, { asOf, vendor } = {}) => {
  const asOfDate = asOf ? moment(asOf).endOf('day').toDate() : new Date();
  const match = {
    site: new mongoose.Types.ObjectId(String(site)),
    deleted: false,
    status: { $in: BILL_PAYABLE_STATUSES },
    remainingAmount: { $gt: 0 },
  };
  if (vendor) match.vendor = new mongoose.Types.ObjectId(String(vendor));

  const creditMatch = { site: match.site, deleted: false, ...(match.vendor ? { vendor: match.vendor } : {}) };
  const { PurchasePaymentRequest, PurchaseReturn } = mongoose.models;
  const [bills, precision, advances, returns] = await Promise.all([
    PurchaseBill.aggregate([{ $match: match }, { $project: { vendor: 1, remainingAmount: 1, dueDate: 1 } }]),
    settingService.getDecimalPrecision(site),
    PurchasePaymentRequest
      ? PurchasePaymentRequest.aggregate([
          { $match: { ...creditMatch, kind: 'DP', status: 'PAID' } },
          { $group: { _id: '$vendor', amount: { $sum: { $subtract: ['$amount', '$advanceAppliedAmount'] } } } },
        ])
      : [],
    PurchaseReturn
      ? PurchaseReturn.aggregate([
          { $match: { ...creditMatch, status: 'POSTED', creditRemaining: { $gt: 0 } } },
          { $group: { _id: '$vendor', amount: { $sum: '$creditRemaining' } } },
        ])
      : [],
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
  bills.forEach((bill) => {
    const key = String(bill.vendor);
    const row = rowOf(bill.vendor);
    const daysOverdue = Math.floor((asOfDate - bill.dueDate) / DAY_MS);
    row.billCount += 1;
    row.totalRemaining += bill.remainingAmount;
    const bucket = bucketOf(daysOverdue);
    row[bucket] += bill.remainingAmount;
    byVendor.set(key, row);
  });
  [...advances, ...returns].forEach(({ _id: vendorId, amount }) => {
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
  const contacts = await Contact.find({ _id: { $in: [...byVendor.keys()] } }, { displayName: 1, companyName: 1 })
    .setOptions({ autopopulate: false })
    .lean();
  const nameOf = new Map(contacts.map((c) => [String(c._id), c.companyName || c.displayName]));

  const rawRows = [...byVendor.values()]
    .map((row) => ({ ...row, vendor: { id: row.vendor, name: nameOf.get(String(row.vendor)) || '' } }))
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

  sheet.addRow([`Hutang per Vendor per ${moment(asOf).format('YYYY-MM-DD')}`]).font = { bold: true };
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

module.exports = { AGING_BUCKETS, bucketOf, getPayablesBySupplier, exportPayablesBySupplier };
