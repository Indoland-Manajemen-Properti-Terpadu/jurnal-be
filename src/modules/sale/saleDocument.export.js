const ExcelJS = require('exceljs');
const moment = require('moment-timezone');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { excelSignedMoneyFormat } = require('../../utils/money');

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

/** Both formats consume these rows, so every amount and section is identical. */
const rowsOf = (kind, doc, company = {}) => {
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
    ['Status', kind === 'payment' ? 'Tercatat' : doc.displayStatus || doc.status || ''],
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
    return rows;
  }
  if (kind === 'return') {
    rows.push(
      ['Faktur asal', doc.saleNumber || ''],
      ['Alasan retur', doc.reason || ''],
      ['Penyelesaian', doc.settlement || '']
    );
  }
  rows.push([], ['No', 'Produk / jasa', 'Qty', 'Harga satuan', 'Jumlah', 'Diskon', 'Pajak', 'PPh', 'Total']);
  (doc.items || []).forEach((item, index) => {
    const amount = number(item.amount);
    const discount = number(item.discountAmount);
    const tax = number(item.taxAmount);
    const withholding = number(item.withholdingAmount);
    rows.push([
      index + 1,
      nameOf(item.product) || item.description || '',
      number(item.quantity),
      kind === 'return'
        ? number(item.unitPrice || (number(item.quantity) && amount / number(item.quantity)))
        : number(item.unitPrice),
      amount,
      discount,
      tax,
      withholding,
      amount - discount + tax - withholding,
    ]);
  });
  rows.push(
    [],
    ['Subtotal', number(doc.subtotal ?? doc.amount)],
    ['Diskon', number(doc.discountAmount)],
    ['Pajak', number(doc.taxAmount)],
    ['PPh', number(doc.withholdingAmount)],
    ['Total', number(doc.finalAmount ?? doc.total)]
  );
  if (kind === 'return') {
    rows.push(
      ['Potong tagihan', number(doc.appliedToInvoice)],
      ['Kredit pelanggan', number(doc.finalAmount) - number(doc.appliedToInvoice)]
    );
  }
  return rows;
};

const toXlsx = async (kind, doc, company, precision = 2) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(LABELS[kind]);
  sheet.getColumn(1).width = 33;
  sheet.getColumn(2).width = 34;
  for (let index = 3; index <= 9; index += 1) sheet.getColumn(index).width = 18;
  rowsOf(kind, doc, company).forEach((values) => {
    const row = sheet.addRow(values);
    if (values[0] === 'Tanggal' && values[1]) {
      row.getCell(2).value = new Date(`${values[1]}T00:00:00.000Z`);
      row.getCell(2).numFmt = 'dd mmm yyyy';
    }
    if (['Nomor dokumen', 'Faktur asal'].includes(values[0])) row.getCell(2).numFmt = '@';
    values.forEach((value, index) => {
      if (typeof value === 'number' && index > 0 && !(values[0] === 'No' || (index === 2 && values.length === 9))) {
        row.getCell(index + 1).numFmt = excelSignedMoneyFormat(precision, 'parentheses');
      }
    });
    if (values[0] === 'Total' || values[0] === 'No') row.font = { bold: true };
  });
  return workbook.xlsx.writeBuffer();
};

const toCsv = (kind, doc, company) => {
  const cell = (value) => {
    const safe = typeof value === 'number' ? value : safeCsvCell(value ?? '');
    const text = typeof safe === 'string' && /^0\d+$/.test(safe) ? `'${safe}` : safe;
    return `"${String(text).replace(/"/g, '""')}"`;
  };
  return Buffer.from(
    `\uFEFF${rowsOf(kind, doc, company)
      .map((row) => row.map(cell).join(','))
      .join('\r\n')}`,
    'utf8'
  );
};

module.exports = { rowsOf, toXlsx, toCsv, filename };
