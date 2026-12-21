const ExcelJS = require('exceljs');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const L = require('../purchase/purchase.pdfLayout');
const { excelMoneyFormat, roundMoney } = require('../../utils/money');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { getCompanyForDocuments } = require('../companyProfile/companyProfile.service');
const { getDecimalPrecision } = require('../setting/setting.service');

const dateText = (value) =>
  value
    ? new Date(value).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      })
    : '—';
const amount = (value, precision) => roundMoney(Number(value) || 0, precision);
const filenameOf = (expense, type) =>
  `biaya-${String(expense.transactionNumber || expense.id).replace(/[^a-zA-Z0-9_-]/g, '-')}.${type}`;

const rowsOf = (expense, precision) => [
  ...(expense.items || []).map((item, index) => ({
    no: index + 1,
    category: item.expenseCategoryName || item.expenseCategory || '',
    description: item.description || '',
    account: item.account ? `${item.account.accountNumber || ''} ${item.account.name || ''}`.trim() : '',
    gross: amount(item.amount, precision),
    tax: amount(item.taxAmount, precision),
    withholding: amount(item.expenseWithholdingAmount, precision),
  })),
];

const summaryOf = (expense, precision) => [
  ['Subtotal', amount(expense.subtotal, precision)],
  ['PPN', amount(expense.taxAmount, precision)],
  ['PPh dipotong', -amount(expense.withholdingAmount, precision)],
  ['Total biaya', amount(expense.finalAmount ?? expense.total, precision)],
  ['Sudah dibayar', amount(expense.paidAmount, precision)],
  ['Sisa bayar', amount(expense.remainingAmount, precision)],
];

const pdf = async (expense, company, precision) => {
  const rows = rowsOf(expense, precision);
  const money = L.moneyOf(precision);
  const total = amount(expense.finalAmount ?? expense.total, precision);
  const status = expense.statusLabel || expense.expenseStage || expense.status || '';
  const detailRows = rows
    .map(
      (row) => `<tr><td class="no">${row.no}</td>
      <td><div class="name">${L.escapeHtml(row.category)}</div><div>${L.escapeHtml(row.description)}</div>
        ${row.account ? `<div class="spec">Akun ${L.escapeHtml(row.account)}</div>` : ''}</td>
      <td class="r">${L.escapeHtml(money(row.gross))}</td>
      <td class="r">${L.escapeHtml(money(row.tax))}</td>
      <td class="r">${L.escapeHtml(money(row.withholding))}</td></tr>`
    )
    .join('');
  const html = L.page(
    `
    <style>
      .brand-info { max-width: 225mm; }
      .expense-lines th:nth-child(2) { width: 43%; }
      .expense-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; margin-top: 8mm; break-inside: avoid; }
      .expense-total { padding: 6mm; color: white; background: #123c86; border-radius: 3mm; font-size: 16px; font-weight: bold; align-self: start; }
      .expense-total small { display: block; font-size: 10px; font-weight: normal; margin-bottom: 3mm; }
      .expense-breakdown { border: 1px solid #d9e2ec; border-radius: 3mm; padding: 5mm; }
    </style>
    ${L.watermark(L.inactiveWatermark(expense.status))}
    ${L.head({ company, title: 'BIAYA', number: expense.transactionNumber })}
    ${L.metaBox([
      { label: 'Tanggal biaya', value: L.longDate(expense.transactionDate) },
      { label: 'Penerima', value: expense.vendor?.name },
      { label: 'No. faktur vendor', value: expense.vendorInvoiceNumber },
      { label: 'Status', value: status },
    ])}
    <table class="expense-lines"><thead><tr><th class="no">No</th><th>Biaya / Keperluan</th>
      <th class="r">DPP</th><th class="r">PPN</th><th class="r">PPh</th></tr></thead>
      <tbody>${detailRows || '<tr><td colspan="5">Belum ada rincian.</td></tr>'}</tbody></table>
    ${expense.memo ? L.note(expense.memo) : ''}
    <div class="expense-summary">
      <div class="expense-total"><small>TOTAL BIAYA</small>${L.escapeHtml(money(total))}</div>
      <div class="expense-breakdown"><div class="cap">RINGKASAN BIAYA DAN PEMBAYARAN</div>
        ${L.sumRows(
          summaryOf(expense, precision)
            .filter(([label]) => label !== 'Total biaya')
            .map(([label, value]) => [label, money(value)])
        )}
      </div>
    </div>
  `,
    `Biaya ${expense.transactionNumber || ''}`
  );
  return htmlToPdf(html, {
    landscape: true,
    margin: L.PAGE_MARGIN,
    footerTemplate: L.pageFooter(expense.transactionNumber),
  });
};

const xlsx = async (expense, company, precision) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Biaya');
  sheet.columns = [
    { header: 'No.', key: 'no', width: 7 },
    { header: 'Kategori', key: 'category', width: 28 },
    { header: 'Keterangan', key: 'description', width: 42 },
    { header: 'Akun', key: 'account', width: 30 },
    { header: 'DPP', key: 'gross', width: 20 },
    { header: 'PPN', key: 'tax', width: 18 },
    { header: 'PPh', key: 'withholding', width: 18 },
  ];
  sheet.insertRows(1, [
    [company.name || '', 'BIAYA'],
    ['Nomor', expense.transactionNumber || ''],
    ['Tanggal', dateText(expense.transactionDate)],
    ['Penerima', expense.vendor?.name || ''],
    ['No. faktur vendor', expense.vendorInvoiceNumber || ''],
    ['Status', expense.statusLabel || expense.expenseStage || expense.status || ''],
    [],
  ]);
  sheet.getRow(8).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002080' } };
  rowsOf(expense, precision).forEach((row) => sheet.addRow(row));
  summaryOf(expense, precision).forEach(([label, value]) => sheet.addRow({ category: label, withholding: value }));
  if (expense.memo) sheet.addRow({ category: 'Catatan', description: expense.memo });
  sheet.eachRow((unusedRow, index) => {
    if (index >= 9)
      [5, 6, 7].forEach((col) => {
        sheet.getCell(index, col).numFmt = excelMoneyFormat(precision);
      });
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const csv = async (expense, company, precision) => {
  const records = [
    [company.name || '', 'BIAYA'],
    ['Nomor', expense.transactionNumber || ''],
    ['Tanggal', dateText(expense.transactionDate)],
    ['Penerima', expense.vendor?.name || ''],
    ['No. faktur vendor', expense.vendorInvoiceNumber || ''],
    ['Status', expense.statusLabel || expense.expenseStage || expense.status || ''],
    [],
    ['No.', 'Kategori', 'Keterangan', 'Akun', 'DPP', 'PPN', 'PPh'],
    ...rowsOf(expense, precision).map((row) => [
      row.no,
      row.category,
      row.description,
      row.account,
      row.gross,
      row.tax,
      row.withholding,
    ]),
    ...summaryOf(expense, precision).map(([label, value]) => ['', label, '', '', '', '', value]),
  ];
  if (expense.memo) records.push(['', 'Catatan', expense.memo]);
  const output = await new Promise((resolve, reject) =>
    stringify(
      records.map((row) => row.map(safeCsvCell)),
      { bom: true },
      (error, value) => (error ? reject(error) : resolve(value))
    )
  );
  return Buffer.from(output, 'utf8');
};

const build = async (expense, site, type) => {
  const [company, precision] = await Promise.all([getCompanyForDocuments(site), getDecimalPrecision(site)]);
  const buffer = await { pdf, xlsx, csv }[type](expense, company, precision);
  const contentType = {
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv; charset=utf-8',
  }[type];
  return { buffer, contentType, filename: filenameOf(expense, type) };
};

module.exports = { build };
