const ExcelJS = require('exceljs');
const moment = require('moment-timezone');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { excelSignedMoneyFormat, roundMoney } = require('../../utils/money');

const { statusLabel, documentItems, documentTotal, invoiceAmounts, settlementLabel } = require('./saleDocument.values');

const day = (value) => (value ? moment.tz(value, 'Asia/Jakarta').format('YYYY-MM-DD') : '');
const nameOf = (value) => value?.companyName || value?.displayName || value?.name || '';
const number = (value) => Number(value) || 0;
const filename = (transactionNumber, format) =>
  `${String(transactionNumber || 'dokumen').replace(/[^a-zA-Z0-9_.-]+/g, '-')}.${format}`;
const LABELS = {
  invoice: 'Faktur Penjualan',
  quote: 'Penawaran',
  order: 'Pesanan Penjualan',
  return: 'Retur Penjualan',
  payment: 'Pembayaran Masuk',
};

const isMoney = (row, index) => typeof row[index] === 'number' && index > 0 && !(index === 2 && typeof row[0] === 'number');
const roundRows = (rows, precision) =>
  rows.map((row) => row.map((value, index) => (isMoney(row, index) ? roundMoney(value, precision) : value)));

/** Both formats consume these rows, so every amount and section is identical. */
const rowsOf = (kind, doc, company = {}, precision = doc.precision) => {
  const sale = kind === 'payment' ? doc.sale || {} : {};
  const source = kind === 'payment' ? sale : doc;
  const date = kind === 'payment' ? doc.paymentDate : doc.transactionDate;
  const rows = [
    ['Perusahaan', company.name || ''],
    ['Alamat', company.address || ''],
    ['Mata uang', 'IDR'],
    ['Jenis dokumen', LABELS[kind]],
    ['Nomor dokumen', doc.transactionNumber || ''],
    ['Tanggal', day(date)],
    ['Pelanggan', nameOf(source.customer)],
    ['Status', statusLabel(kind, doc)],
  ];
  if (kind === 'payment') {
    rows.push(
      ['Faktur asal', sale.transactionNumber || ''],
      ['Cara pembayaran', nameOf(doc.paymentMethod)],
      ['Akun kas masuk', nameOf(doc.depositAccount)],
      ['Nilai cicilan', number(doc.amount)],
      ['Kas masuk', number(doc.amount)],
      ['PPh faktur (bukan alokasi cicilan)', number(sale.withholdingAmount)]
    );
    return roundRows(rows, precision);
  }
  if (kind === 'return') {
    rows.push(
      ['Faktur asal', doc.saleNumber || ''],
      ['Alasan retur', doc.reason || ''],
      ['Penyelesaian', settlementLabel(doc)]
    );
  }
  rows.push(
    [],
    ['No', 'Produk / jasa', 'Qty', 'Harga satuan', 'Jumlah harga', 'Diskon', 'Pajak', 'PPh', 'Total neto', 'Jenis pajak']
  );
  documentItems(kind, doc, precision).forEach((item, index) => {
    rows.push([
      index + 1,
      item.name,
      item.quantity,
      item.unitPrice,
      item.total,
      item.discount,
      item.taxAmount,
      item.withholding,
      item.net,
      item.tax,
    ]);
  });
  const invoice = kind === 'invoice' ? invoiceAmounts(doc, precision) : null;
  rows.push(
    [],
    ['Subtotal', number(doc.subtotal ?? doc.amount)],
    ['Diskon', number(doc.discountAmount)],
    ['Pajak', number(doc.taxAmount)],
    ['PPh', number(doc.withholdingAmount)],
    ['Total', invoice ? invoice.billed : documentTotal(doc)]
  );
  if (invoice) rows.push(...invoice.deductions, ['Sisa tagihan', invoice.remaining]);
  if (kind === 'return') {
    rows.push(
      ['Potong tagihan', number(doc.appliedToInvoice)],
      ['Kredit pelanggan', number(doc.finalAmount) - number(doc.appliedToInvoice)]
    );
  }
  return roundRows(rows, precision);
};

const toXlsx = async (kind, doc, company, precision = doc.precision) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(LABELS[kind]);
  sheet.getColumn(1).width = 33;
  sheet.getColumn(2).width = 34;
  for (let index = 3; index <= 10; index += 1) sheet.getColumn(index).width = 18;
  rowsOf(kind, doc, company, precision).forEach((values) => {
    const row = sheet.addRow(values);
    if (values[0] === 'Tanggal' && values[1]) {
      row.getCell(2).value = new Date(`${values[1]}T00:00:00.000Z`);
      row.getCell(2).numFmt = 'dd mmm yyyy';
    }
    if (['Nomor dokumen', 'Faktur asal'].includes(values[0])) row.getCell(2).numFmt = '@';
    values.forEach((value, index) => {
      if (isMoney(values, index)) {
        row.getCell(index + 1).numFmt = excelSignedMoneyFormat(precision, 'parentheses');
      }
    });
    if (values[0] === 'Total' || values[0] === 'No') row.font = { bold: true };
  });
  return workbook.xlsx.writeBuffer();
};

const toCsv = (kind, doc, company, precision = doc.precision) => {
  const cell = (value) => {
    const safe = typeof value === 'number' ? value : safeCsvCell(value ?? '');
    const text = typeof safe === 'string' && /^0\d+$/.test(safe) ? `'${safe}` : safe;
    return `"${String(text).replace(/"/g, '""')}"`;
  };
  return Buffer.from(
    `\uFEFF${rowsOf(kind, doc, company, precision)
      .map((row) => row.map(cell).join(','))
      .join('\r\n')}`,
    'utf8'
  );
};

module.exports = { rowsOf, toXlsx, toCsv, filename };
