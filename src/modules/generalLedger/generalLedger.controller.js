/* eslint-disable prettier/prettier */
const httpStatus = require('http-status');
const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const catchAsync = require('../../utils/catchAsync');
const generalLedgerService = require('./generalLedger.service');
const ApiResponse = require('../../utils/ApiResponse');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatSignedMoney, formatSheetMoney } = require('../../utils/money');

/**
 * Build HTML template for PDF export
 * @param {Object} data - getGeneralLedger result
 * @param {string} startDate
 * @param {string} endDate
 */
const buildPdfHtml = (data, startDate, endDate) => {
  const formatDate = (d) => (d ? moment(d).format('DD/MM/YYYY') : '-');
  const formatNumber = (n) => formatSignedMoney(n, data.precision, data.negativeFormat);

  let rows = '';
  data.accounts.forEach((acc) => {
    rows += `
      <tr class="account-header">
        <td colspan="7">${acc.account.accountNumber} - ${acc.account.name}</td>
      </tr>
      <tr class="opening-row">
        <td colspan="5"><em>Saldo Awal</em></td>
        <td></td>
        <td class="balance">${formatNumber(acc.openingBalance)}</td>
      </tr>`;
    acc.transactions.forEach((t) => {
      rows += `
      <tr>
        <td>${formatDate(t.transactionDate)}</td>
        <td>${t.transactionNumber || '-'}</td>
        <td>${t.description || '-'}</td>
        <td class="number">${t.debit > 0 ? formatNumber(t.debit) : '-'}</td>
        <td class="number">${t.credit > 0 ? formatNumber(t.credit) : '-'}</td>
        <td></td>
        <td class="balance number">${formatNumber(t.balance)}</td>
      </tr>`;
    });
    rows += `
      <tr class="closing-row">
        <td colspan="3"><strong>Saldo Akhir</strong></td>
        <td class="number"><strong>${formatNumber(acc.periodDebit)}</strong></td>
        <td class="number"><strong>${formatNumber(acc.periodCredit)}</strong></td>
        <td></td>
        <td class="balance number"><strong>${formatNumber(acc.closingBalance)}</strong></td>
      </tr>
      <tr><td colspan="7" style="height:8px"></td></tr>`;
  });

  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/>
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; margin: 20px; }
  h2 { text-align: center; margin-bottom: 4px; }
  .period { text-align: center; color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: white; padding: 6px 8px; text-align: left; font-size: 11px; }
  td { padding: 4px 8px; border-bottom: 1px solid #eee; }
  .account-header td { background: #f0f4fc; font-weight: bold; }
  .opening-row td, .closing-row td { background: #fafbff; }
  .balance { text-align: right; }
  .number { text-align: right; }
</style>
</head><body>
<h2>Buku Besar (General Ledger)</h2>
<div class="period">Periode: ${formatDate(startDate)} s.d. ${formatDate(endDate)}</div>
<table>
  <thead>
    <tr>
      <th>Tanggal</th><th>No. Transaksi</th><th>Keterangan</th>
      <th>Debit</th><th>Kredit</th><th></th><th>Saldo</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`;
};

module.exports.getGeneralLedger = catchAsync(async (req, res) => {
  const { startDate, endDate, page, limit } = req.query;
  const accountIds = req.query.accountIds ? [].concat(req.query.accountIds) : undefined;

  const data = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate,
    endDate,
    accountIds,
    page,
    limit,
  });

  return ApiResponse.success(res, httpStatus.OK, 'Get general ledger success', data);
});

module.exports.exportGeneralLedgerPdf = catchAsync(async (req, res) => {
  const { startDate, endDate } = req.query;
  const accountIds = req.query.accountIds ? [].concat(req.query.accountIds) : undefined;

  const data = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate,
    endDate,
    accountIds,
  });

  const html = buildPdfHtml(data, startDate, endDate);
  let buffer;
  try {
    buffer = await htmlToPdf(html, { format: 'A4', landscape: true, margin: '10mm' });
  } catch (error) {
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({ message: 'Gagal generate PDF' });
  }
  const filename = `general-ledger-${moment(startDate).format('YYYYMMDD')}-${moment(endDate).format('YYYYMMDD')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(buffer);
});

module.exports.exportGeneralLedgerXlsx = catchAsync(async (req, res) => {
  const { startDate, endDate } = req.query;
  const accountIds = req.query.accountIds ? [].concat(req.query.accountIds) : undefined;

  const data = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate,
    endDate,
    accountIds,
  });

  const formatDate = (d) => (d ? moment(d).format('DD/MM/YYYY') : '-');
  const sheetData = [];

  sheetData.push(['Buku Besar (General Ledger)']);
  sheetData.push([`Periode: ${formatDate(startDate)} s.d. ${formatDate(endDate)}`]);
  sheetData.push([]);
  sheetData.push(['Tanggal', 'No. Transaksi', 'Keterangan', 'Debit', 'Kredit', '', 'Saldo']);

  data.accounts.forEach((acc) => {
    sheetData.push([`${acc.account.accountNumber} - ${acc.account.name}`]);
    sheetData.push(['', '', 'Saldo Awal', '', '', '', acc.openingBalance]);
    acc.transactions.forEach((t) => {
      sheetData.push([
        formatDate(t.transactionDate),
        t.transactionNumber || '-',
        t.description || '-',
        t.debit || 0,
        t.credit || 0,
        '',
        t.balance,
      ]);
    });
    sheetData.push(['', '', 'Saldo Akhir', acc.periodDebit, acc.periodCredit, '', acc.closingBalance]);
    sheetData.push([]);
  });

  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheetData), data.precision, data.negativeFormat);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Buku Besar');

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const filename = `general-ledger-${moment(startDate).format('YYYYMMDD')}-${moment(endDate).format('YYYYMMDD')}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
});

module.exports.exportGeneralLedgerCsv = catchAsync(async (req, res) => {
  const { startDate, endDate } = req.query;
  const accountIds = req.query.accountIds ? [].concat(req.query.accountIds) : undefined;

  const data = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate,
    endDate,
    accountIds,
  });

  const formatDate = (d) => (d ? moment(d).format('DD/MM/YYYY') : '-');
  const rows = [];

  rows.push(['Tanggal', 'No. Transaksi', 'Akun', 'Keterangan', 'Debit', 'Kredit', 'Saldo']);

  data.accounts.forEach((acc) => {
    rows.push(['-', '-', `${acc.account.accountNumber} - ${acc.account.name}`, 'Saldo Awal', '', '', acc.openingBalance]);
    acc.transactions.forEach((t) => {
      rows.push([
        formatDate(t.transactionDate),
        t.transactionNumber || '-',
        `${acc.account.accountNumber} - ${acc.account.name}`,
        t.description || '-',
        t.debit || 0,
        t.credit || 0,
        t.balance,
      ]);
    });
    rows.push(['-', '-', `${acc.account.accountNumber} - ${acc.account.name}`, 'Saldo Akhir', acc.periodDebit, acc.periodCredit, acc.closingBalance]);
  });

  const filename = `general-ledger-${moment(startDate).format('YYYYMMDD')}-${moment(endDate).format('YYYYMMDD')}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  stringify(rows, { delimiter: ',' }, (err, output) => {
    if (err) return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({ message: 'Gagal generate CSV' });
    return res.send(output);
  });
});
