const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const { excelMoneyFormat } = require('../../utils/money');

const MONEY_KEYS = ['totalRemaining', ...AGING_BUCKETS.map(({ key }) => key)];
const agingReportService = require('../agingReport/agingReport.service');

/**
 * Accounts receivable per customer with aging: the issued invoices that still owe money, by days past their due
 * date as of `asOf`, using the same historical snapshot as the main aging report.
 * @param {string} site
 * @param {Object} [options]
 * @param {Date|string} [options.asOf=now]
 * @param {string} [options.customer] - only this customer
 * @returns {Promise<{asOf: Date, precision: number, rows: Array, totals: Object}>}
 */
const getReceivablesAging = async (site, { asOf, customer } = {}) => {
  const report = await agingReportService.getReport(site, 'receivable', {
    asOf: asOf ? moment.tz(asOf, 'Asia/Jakarta').format('YYYY-MM-DD') : undefined,
    partyId: customer && String(customer),
  });
  return {
    asOf: moment.tz(report.asOf, 'Asia/Jakarta').endOf('day').toDate(),
    precision: report.precision,
    rows: report.rows.map((row) => ({
      customer: row.party,
      invoiceCount: row.invoiceCount,
      totalRemaining: row.total,
      ...Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, row[key]])),
    })),
    totals: {
      invoiceCount: report.summary.invoiceCount,
      totalRemaining: report.totals.total,
      ...Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, report.totals[key]])),
    },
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
  const report = await agingReportService.getReport(site, 'receivable', {
    asOf: asOf ? moment.tz(asOf, 'Asia/Jakarta').format('YYYY-MM-DD') : undefined,
    partyId: String(customer),
  });
  return {
    asOf: moment.tz(report.asOf, 'Asia/Jakarta').endOf('day').toDate(),
    precision: report.precision,
    rows: report.invoices.map((invoice) => ({
      id: invoice.id,
      transactionNumber: invoice.transactionNumber,
      transactionDate: invoice.transactionDate,
      dueDate: invoice.dueDate,
      finalAmount: invoice.originalAmount,
      paidAmount: invoice.paidAmount,
      remainingAmount: invoice.remainingAmount,
      daysOverdue: invoice.daysPastDue,
      bucket: invoice.agingBucket,
    })),
    totals: { invoiceCount: report.summary.invoiceCount, totalRemaining: report.totals.total },
  };
};

module.exports = { getReceivablesAging, exportReceivablesAging, getReceivableInvoices };
