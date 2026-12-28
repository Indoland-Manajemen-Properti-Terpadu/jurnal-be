const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_PAYABLE_STATUSES } = require('./purchaseBill.constant');
const { AGING_BUCKETS, APP_TIMEZONE, bucketOf } = require('./purchaseBill.aging');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { RETURN_STATUS } = require('../purchaseReturn/purchaseReturn.constant');
const agingReportService = require('../agingReport/agingReport.service');
const { roundMoney, excelMoneyFormat } = require('../../utils/money');

const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
// `credit`: paid down payments not used yet and return credit; `netPayable`: what is owed after that credit
const MONEY_KEYS = ['totalRemaining', ...AGING_BUCKETS.map(({ key }) => key), 'credit', 'netPayable'];
// amounts are added up raw and rounded to the precision of the site at the end
const roundRow = (row, precision) => ({
  ...row,
  ...Object.fromEntries(MONEY_KEYS.map((key) => [key, roundMoney(row[key], precision)])),
});

const getOpenPayableBills = (site, vendor, dateFilter = {}) =>
  PurchaseBill.find({
    site,
    ...(vendor ? { vendor } : {}),
    ...dateFilter,
    status: { $in: BILL_PAYABLE_STATUSES },
    remainingAmount: { $gt: 0 },
  })
    .setOptions({ autopopulate: false })
    .select('vendor remainingAmount dueDate transactionNumber vendorInvoiceNumber status transactionDate')
    .lean();

const getOutstandingVendorCredits = async (site, vendor, dateFilter = {}) => {
  const match = { site: new mongoose.Types.ObjectId(String(site)), deleted: false, ...dateFilter };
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

/** Accounts payable uses the same dated snapshot as aging, including overpaid invoices and expenses. */
const getPayablesBySupplier = async (site, { asOf, vendor } = {}) => {
  const [snapshot, { advances }] = await Promise.all([
    agingReportService.getSnapshot(site, 'payable', {
      asOf: asOf ? moment.tz(asOf, APP_TIMEZONE).format('YYYY-MM-DD') : undefined,
      partyId: vendor && String(vendor),
    }),
    getOutstandingVendorCredits(site, vendor),
  ]);
  const { precision } = snapshot;
  const byVendor = new Map();
  const rowOf = (party) => {
    if (!byVendor.has(party.id))
      byVendor.set(party.id, {
        vendor: party,
        billCount: 0,
        totalRemaining: 0,
        ...emptyBuckets(),
        credit: 0,
        netPayable: 0,
      });
    return byVendor.get(party.id);
  };
  snapshot.rawInvoices.forEach((invoice) => {
    const row = rowOf(invoice.party);
    row.billCount += 1;
    row.totalRemaining += invoice.remainingAmount;
    row[invoice.agingBucket] += invoice.remainingAmount;
  });
  // Return credits are already negative balances on source invoices. Only unapplied advances are deducted here.
  const { Contact } = mongoose.models;
  const missingIds = advances.map((row) => String(row._id)).filter((id) => !byVendor.has(id));
  const contacts = missingIds.length
    ? await Contact.find({ site, _id: { $in: missingIds } }, { displayName: 1, companyName: 1 })
        .setOptions({ autopopulate: false })
        .lean()
    : [];
  const names = new Map(contacts.map((contact) => [String(contact._id), contact.companyName || contact.displayName]));
  advances.forEach((advance) => {
    const id = String(advance._id);
    if (advance.amount > 0) rowOf({ id, name: names.get(id) || '' }).credit += advance.amount;
  });
  const rawRows = [...byVendor.values()]
    .map((row) => ({ ...row, netPayable: row.totalRemaining - row.credit }))
    .sort((a, b) => b.totalRemaining - a.totalRemaining);
  const totals = rawRows.reduce(
    (sum, row) => ({
      billCount: sum.billCount + row.billCount,
      ...Object.fromEntries(MONEY_KEYS.map((key) => [key, sum[key] + row[key]])),
    }),
    { billCount: 0, totalRemaining: 0, ...emptyBuckets(), credit: 0, netPayable: 0 }
  );
  return {
    asOf: moment.tz(snapshot.asOf, APP_TIMEZONE).endOf('day').toDate(),
    precision,
    rows: rawRows.map((row) => roundRow(row, precision)),
    totals: roundRow(totals, precision),
    invoices: [...snapshot.invoices]
      .sort(
        (a, b) =>
          new Date(a.dueDate || '9999-12-31') - new Date(b.dueDate || '9999-12-31') ||
          a.transactionNumber.localeCompare(b.transactionNumber)
      )
      .map((invoice) => ({
        id: invoice.id,
        vendor: invoice.party,
        transactionNumber: invoice.transactionNumber,
        vendorInvoiceNumber: invoice.referenceNumber,
        dueDate: invoice.dueDate,
        status: invoice.status,
        documentType: invoice.documentType,
        daysOverdue: invoice.daysPastDue,
        agingBucket: invoice.agingBucket,
        remainingAmount: invoice.remainingAmount,
      })),
    reconciliation: snapshot.reconciliation,
    futureInvoices: snapshot.futureInvoices,
    creditBasis: 'Unapplied advances only; return credits already included in invoice balances',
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
