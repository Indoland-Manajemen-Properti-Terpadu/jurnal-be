const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES } = require('./purchaseBill.constant');
const { AGING_BUCKETS, bucketOf } = require('./purchaseBill.aging');

const DAY_MS = 24 * 60 * 60 * 1000;

const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Accounts payable per vendor with aging: the verified bills that still owe money, by days past their due
 * date as of `asOf`. The amounts are what is owed now; `asOf` only moves the aging buckets.
 * @param {string} site
 * @param {Object} [options]
 * @param {Date|string} [options.asOf=now]
 * @param {string} [options.vendor] - only this vendor
 * @returns {Promise<{asOf: Date, rows: Array, totals: Object}>}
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

  const bills = await PurchaseBill.aggregate([
    { $match: match },
    { $project: { vendor: 1, remainingAmount: 1, dueDate: 1 } },
  ]);

  const byVendor = new Map();
  bills.forEach((bill) => {
    const key = String(bill.vendor);
    const row = byVendor.get(key) || { vendor: bill.vendor, billCount: 0, totalRemaining: 0, ...emptyBuckets() };
    const daysOverdue = Math.floor((asOfDate - bill.dueDate) / DAY_MS);
    row.billCount += 1;
    row.totalRemaining = round2(row.totalRemaining + bill.remainingAmount);
    const bucket = bucketOf(daysOverdue);
    row[bucket] = round2(row[bucket] + bill.remainingAmount);
    byVendor.set(key, row);
  });

  // vendors are read without autopopulate: only the name is needed
  const { Contact } = mongoose.models;
  const contacts = await Contact.find({ _id: { $in: [...byVendor.keys()] } }, { displayName: 1, companyName: 1 })
    .setOptions({ autopopulate: false })
    .lean();
  const nameOf = new Map(contacts.map((c) => [String(c._id), c.companyName || c.displayName]));

  const rows = [...byVendor.values()]
    .map((row) => ({ ...row, vendor: { id: row.vendor, name: nameOf.get(String(row.vendor)) || '' } }))
    .sort((a, b) => b.totalRemaining - a.totalRemaining);

  const totals = rows.reduce(
    (sum, row) => ({
      billCount: sum.billCount + row.billCount,
      totalRemaining: round2(sum.totalRemaining + row.totalRemaining),
      ...Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, round2(sum[key] + row[key])])),
    }),
    { billCount: 0, totalRemaining: 0, ...emptyBuckets() }
  );

  return { asOf: asOfDate, rows, totals };
};

/**
 * The payables report as an Excel file.
 * @returns {Promise<Buffer>}
 */
const exportPayablesBySupplier = async (site, options) => {
  const { asOf, rows, totals } = await getPayablesBySupplier(site, options);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Hutang per Vendor');

  sheet.addRow([`Hutang per Vendor per ${moment(asOf).format('YYYY-MM-DD')}`]).font = { bold: true };
  sheet.addRow([]);
  sheet.columns = [
    { key: 'vendor', width: 35 },
    { key: 'billCount', width: 12 },
    { key: 'totalRemaining', width: 20 },
    ...AGING_BUCKETS.map(({ key }) => ({ key, width: 20 })),
  ];
  const header = sheet.addRow(['Vendor', 'Jumlah Tagihan', 'Total Hutang', ...AGING_BUCKETS.map(({ label }) => label)]);
  header.font = { bold: true };

  rows.forEach((row) => {
    sheet.addRow([row.vendor.name, row.billCount, row.totalRemaining, ...AGING_BUCKETS.map(({ key }) => row[key])]);
  });
  sheet.addRow(['Total', totals.billCount, totals.totalRemaining, ...AGING_BUCKETS.map(({ key }) => totals[key])]).font = {
    bold: true,
  };

  return workbook.xlsx.writeBuffer();
};

module.exports = { AGING_BUCKETS, bucketOf, getPayablesBySupplier, exportPayablesBySupplier };
