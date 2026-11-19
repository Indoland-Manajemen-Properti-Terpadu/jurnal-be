const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { Sale } = require('./sale.model');
const { SALE_STATUS } = require('./sale.constant');
const { AGING_BUCKETS, bucketOf } = require('../purchaseBill/purchaseBill.aging');
const settingService = require('../setting/setting.service');
const { roundMoney, excelMoneyFormat } = require('../../utils/money');

const DAY_MS = 24 * 60 * 60 * 1000;

const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
const MONEY_KEYS = ['totalRemaining', ...AGING_BUCKETS.map(({ key }) => key)];
// amounts are added up raw and rounded to the precision of the site at the end
const roundRow = (row, precision) => ({
  ...row,
  ...Object.fromEntries(MONEY_KEYS.map((key) => [key, roundMoney(row[key], precision)])),
});

/**
 * Accounts receivable per customer with aging: the issued invoices that still owe money, by days past their due
 * date as of `asOf`. The amounts are what is owed now; `asOf` only moves the aging buckets.
 * @param {string} site
 * @param {Object} [options]
 * @param {Date|string} [options.asOf=now]
 * @param {string} [options.customer] - only this customer
 * @returns {Promise<{asOf: Date, precision: number, rows: Array, totals: Object}>}
 */
const getReceivablesAging = async (site, { asOf, customer } = {}) => {
  const asOfDate = asOf ? moment(asOf).endOf('day').toDate() : new Date();
  const match = {
    site: new mongoose.Types.ObjectId(String(site)),
    deleted: false,
    status: { $nin: [SALE_STATUS.VOID, SALE_STATUS.DRAFT] },
    remainingAmount: { $gt: 0 },
  };
  if (customer) match.customer = new mongoose.Types.ObjectId(String(customer));

  const [sales, precision] = await Promise.all([
    Sale.aggregate([{ $match: match }, { $project: { customer: 1, remainingAmount: 1, dueDate: 1 } }]),
    settingService.getDecimalPrecision(site),
  ]);

  const byCustomer = new Map();
  sales.forEach((sale) => {
    const key = String(sale.customer);
    const row = byCustomer.get(key) || { customer: sale.customer, invoiceCount: 0, totalRemaining: 0, ...emptyBuckets() };
    // an invoice without a due date is treated as not due yet
    const daysOverdue = sale.dueDate ? Math.floor((asOfDate - sale.dueDate) / DAY_MS) : 0;
    row.invoiceCount += 1;
    row.totalRemaining += sale.remainingAmount;
    row[bucketOf(daysOverdue)] += sale.remainingAmount;
    byCustomer.set(key, row);
  });

  // customers are read without autopopulate: only the name is needed
  const { Contact } = mongoose.models;
  const contacts = await Contact.find({ _id: { $in: [...byCustomer.keys()] } }, { displayName: 1, companyName: 1 })
    .setOptions({ autopopulate: false })
    .lean();
  const nameOf = new Map(contacts.map((c) => [String(c._id), c.companyName || c.displayName]));

  const rawRows = [...byCustomer.values()]
    .map((row) => ({ ...row, customer: { id: row.customer, name: nameOf.get(String(row.customer)) || '' } }))
    .sort((a, b) => b.totalRemaining - a.totalRemaining);

  const totals = rawRows.reduce(
    (sum, row) => ({
      invoiceCount: sum.invoiceCount + row.invoiceCount,
      ...Object.fromEntries(MONEY_KEYS.map((key) => [key, sum[key] + row[key]])),
    }),
    { invoiceCount: 0, totalRemaining: 0, ...emptyBuckets() }
  );

  return {
    asOf: asOfDate,
    precision,
    rows: rawRows.map((row) => roundRow(row, precision)),
    totals: roundRow(totals, precision),
  };
};

/**
 * The receivables report as an Excel file.
 * @returns {Promise<Buffer>}
 */
const exportReceivablesAging = async (site, options) => {
  const { asOf, precision, rows, totals } = await getReceivablesAging(site, options);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Piutang per Customer');

  sheet.addRow([`Piutang per Customer per ${moment(asOf).format('YYYY-MM-DD')}`]).font = { bold: true };
  sheet.addRow([]);
  sheet.columns = [
    { key: 'customer', width: 35 },
    { key: 'invoiceCount', width: 12 },
    ...MONEY_KEYS.map((key) => ({ key, width: 20, style: { numFmt: excelMoneyFormat(precision) } })),
  ];
  const header = sheet.addRow(['Customer', 'Jumlah Faktur', 'Total Piutang', ...AGING_BUCKETS.map(({ label }) => label)]);
  header.font = { bold: true };

  rows.forEach((row) => {
    sheet.addRow([row.customer.name, row.invoiceCount, row.totalRemaining, ...AGING_BUCKETS.map(({ key }) => row[key])]);
  });
  sheet.addRow(['Total', totals.invoiceCount, totals.totalRemaining, ...AGING_BUCKETS.map(({ key }) => totals[key])]).font =
    {
      bold: true,
    };

  return workbook.xlsx.writeBuffer();
};

/**
 * The open invoices of one customer with their days past due as of `asOf` (the detail of a row of the aging report).
 * @param {string} site
 * @param {Object} options
 * @param {string} options.customer
 * @param {Date|string} [options.asOf=now]
 * @returns {Promise<{asOf: Date, precision: number, rows: Array, totals: Object}>}
 */
const getReceivableInvoices = async (site, { customer, asOf }) => {
  const asOfDate = asOf ? moment(asOf).endOf('day').toDate() : new Date();
  const [sales, precision] = await Promise.all([
    Sale.find(
      {
        site: new mongoose.Types.ObjectId(String(site)),
        customer: new mongoose.Types.ObjectId(String(customer)),
        deleted: false,
        status: { $nin: [SALE_STATUS.VOID, SALE_STATUS.DRAFT] },
        remainingAmount: { $gt: 0 },
      },
      { transactionNumber: 1, transactionDate: 1, dueDate: 1, finalAmount: 1, paidAmount: 1, remainingAmount: 1 }
    )
      .setOptions({ autopopulate: false })
      .sort({ dueDate: 1 })
      .lean(),
    settingService.getDecimalPrecision(site),
  ]);

  const rows = sales.map((sale) => {
    const daysOverdue = sale.dueDate ? Math.floor((asOfDate - sale.dueDate) / DAY_MS) : 0;
    return {
      id: sale._id,
      transactionNumber: sale.transactionNumber,
      transactionDate: sale.transactionDate,
      dueDate: sale.dueDate,
      finalAmount: roundMoney(sale.finalAmount, precision),
      paidAmount: roundMoney(sale.paidAmount, precision),
      remainingAmount: roundMoney(sale.remainingAmount, precision),
      daysOverdue: Math.max(daysOverdue, 0),
      bucket: bucketOf(daysOverdue),
    };
  });
  const totalRemaining = roundMoney(
    sales.reduce((sum, sale) => sum + sale.remainingAmount, 0),
    precision
  );
  return { asOf: asOfDate, precision, rows, totals: { invoiceCount: rows.length, totalRemaining } };
};

module.exports = { getReceivablesAging, exportReceivablesAging, getReceivableInvoices };
