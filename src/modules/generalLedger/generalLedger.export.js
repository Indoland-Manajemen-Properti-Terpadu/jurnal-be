const ExcelJS = require('exceljs');
const moment = require('moment');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { formatDateId } = require('../../utils/formatDateId');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { formatSignedMoney, excelSignedMoneyFormat, roundMoney } = require('../../utils/money');
const { PDF_COLOR } = require('../../constant/pdf');

const TITLE = 'Buku Besar';
const CSV_HEADER = [
  'Kategori',
  'Kode akun',
  'Nama akun',
  'Tanggal',
  'No. jurnal',
  'Keterangan',
  'Catatan',
  'Debit',
  'Kredit',
  'Saldo',
];

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const categoryName = (entry) => entry.account.category?.name || '';
const accountLabel = (entry) => `${entry.account.accountNumber} ${entry.account.name}`.trim();
const periodLabel = (startDate, endDate) => `${formatDateId(startDate)} s.d. ${formatDateId(endDate)}`;
const openingLabel = (startDate) => `Saldo awal per ${formatDateId(moment(startDate).subtract(1, 'day').toDate())}`;
const numberLabel = (value) => {
  const number = String(value || '-');
  return number.startsWith('#') ? number : `#${number}`;
};
const transactionLabel = (transaction) => {
  const description = transaction.description || '';
  const notes = transaction.notes || '';
  if (description && notes) return `${description} - ${notes}`;
  return description || notes || '-';
};
const amountText = (value, report) =>
  roundMoney(value, report.precision) === 0 ? '-' : formatSignedMoney(value, report.precision, report.negativeFormat);

const journalCount = (data) =>
  new Set(data.accounts.flatMap((entry) => entry.transactions.map((row) => row.journalId || row.transactionNumber))).size;

const footerNote = (data, startDate, endDate) => {
  const negativeText =
    data.negativeFormat === 'minus'
      ? 'angka bertanda minus berarti berlawanan dengan saldo normalnya.'
      : 'angka dalam kurung berarti berlawanan dengan saldo normalnya.';
  return `Dihitung dari ${journalCount(data)} jurnal antara ${periodLabel(
    startDate,
    endDate
  )}. Saldo mengikuti saldo normal akun; ${negativeText} Diekspor ${formatDateId(new Date())}.`;
};

const fileName = (startDate, endDate, ext) => `buku-besar-${startDate}_${endDate}.${ext}`;
const { withReportTags } = require('../../utils/reportTagText');

const taggedPeriod = (data, startDate, endDate) => withReportTags(periodLabel(startDate, endDate), data);

const toHtml = (data, startDate, endDate, companyName) => {
  const rows = [];
  let previousCategory = null;
  data.accounts.forEach((entry) => {
    const category = categoryName(entry);
    if (category && category !== previousCategory) {
      rows.push(`<tr class="category"><td colspan="6">${escapeHtml(category.toUpperCase())}</td></tr>`);
      previousCategory = category;
    }
    rows.push(`<tr class="account"><td colspan="6">${escapeHtml(accountLabel(entry))}</td></tr>`);
    rows.push(
      `<tr class="opening"><td colspan="5"><em>${escapeHtml(
        openingLabel(startDate)
      )}</em></td><td class="right">${amountText(entry.openingBalance, data)}</td></tr>`
    );
    entry.transactions.forEach((transaction) => {
      rows.push(
        `<tr><td class="nowrap">${escapeHtml(formatDateId(transaction.transactionDate))}</td><td class="nowrap">${escapeHtml(
          numberLabel(transaction.transactionNumber)
        )}</td><td>${escapeHtml(transactionLabel(transaction))}</td><td class="right">${escapeHtml(
          amountText(transaction.debit, data)
        )}</td><td class="right">${escapeHtml(amountText(transaction.credit, data))}</td><td class="right">${escapeHtml(
          amountText(transaction.balance, data)
        )}</td></tr>`
      );
    });
    rows.push(
      `<tr class="closing"><td colspan="3">Saldo akhir ${escapeHtml(entry.account.name)}</td><td class="right">${escapeHtml(
        amountText(entry.periodDebit, data)
      )}</td><td class="right">${escapeHtml(amountText(entry.periodCredit, data))}</td><td class="right">${escapeHtml(
        amountText(entry.closingBalance, data)
      )}</td></tr>`
    );
  });

  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #111; margin: 0; }
  ${REPORT_PDF_HEADER_STYLES}
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; } th { background: #244496; color: #fff; padding: 6px 7px; text-align: left; }
  th:nth-child(n+4), td.right { text-align: right; } td { padding: 4px 7px; border-bottom: 1px solid #e6e9f0; vertical-align: top; }
  tr { page-break-inside: avoid; } .nowrap { white-space: nowrap; }
  tr.category td { background: #dbe5f8; font-weight: bold; border-bottom: 2px solid #244496; }
  tr.account td { background: #f1f5fd; font-weight: bold; border-top: 1px solid #244496; }
  tr.opening td { color: #7b8798; font-size: 9px; }
  tr.closing td { background: #f1f5fd; font-weight: bold; color: ${PDF_COLOR}; }
  .note { margin-top: 10px; color: #5b6473; font-size: 8px; font-style: italic; }
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(companyName || '', TITLE, taggedPeriod(data, startDate, endDate))}
<div class="content"><table><colgroup><col style="width:12%"><col style="width:10%"><col style="width:36%"><col style="width:14%"><col style="width:14%"><col style="width:14%"></colgroup><thead><tr><th>Tanggal</th><th>No. Jurnal</th><th>Keterangan</th><th>Debit</th><th>Kredit</th><th>Saldo</th></tr></thead>
<tbody>${rows.join('')}</tbody></table><p class="note">${escapeHtml(footerNote(data, startDate, endDate))}</p></div>
</body></html>`;
};

const toPdf = (data, startDate, endDate, companyName) =>
  htmlToPdf(
    toHtml(data, startDate, endDate, companyName),
    reportPdfOptions(companyName, TITLE, taggedPeriod(data, startDate, endDate))
  );

const toXlsx = async (data, startDate, endDate, companyName) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(TITLE, { views: [{ showGridLines: false, state: 'frozen', ySplit: 5 }] });
  sheet.columns = [{ width: 16 }, { width: 14 }, { width: 66 }, { width: 18 }, { width: 18 }, { width: 18 }];
  const brand = 'FF14327A';
  const header = 'FF244496';
  const section = 'FFDBE5F8';
  const group = 'FFF1F5FD';
  const white = 'FFFFFFFF';
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const band = (value, font, color, height) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, 6);
    row.height = height;
    row.getCell(1).font = font;
    for (let column = 1; column <= 6; column += 1) row.getCell(column).fill = fill(color);
  };

  band(companyName || '', { bold: true, size: 18, color: { argb: white } }, brand, 30);
  band(TITLE, { size: 13, color: { argb: white } }, brand, 22);
  band(taggedPeriod(data, startDate, endDate), { italic: true, color: { argb: brand } }, section, 20);
  sheet.addRow([]);
  const heading = sheet.addRow(['Tanggal', 'No. Jurnal', 'Keterangan', 'Debit', 'Kredit', 'Saldo']);
  heading.height = 22;
  heading.eachCell((cell, index) => {
    Object.assign(cell, {
      fill: fill(header),
      font: { bold: true, color: { argb: white } },
      alignment: { horizontal: index >= 4 ? 'right' : 'left', vertical: 'middle' },
    });
  });

  const amountFormat = excelSignedMoneyFormat(data.precision, data.negativeFormat);
  let previousCategory = null;
  data.accounts.forEach((entry) => {
    const category = categoryName(entry);
    if (category && category !== previousCategory) {
      const row = sheet.addRow([category.toUpperCase()]);
      sheet.mergeCells(row.number, 1, row.number, 6);
      for (let column = 1; column <= 6; column += 1) {
        row.getCell(column).fill = fill(section);
        row.getCell(column).font = { bold: true, color: { argb: brand } };
      }
      previousCategory = category;
    }
    const accountRow = sheet.addRow([accountLabel(entry)]);
    sheet.mergeCells(accountRow.number, 1, accountRow.number, 6);
    for (let column = 1; column <= 6; column += 1) {
      accountRow.getCell(column).fill = fill(group);
      accountRow.getCell(column).font = { bold: true, color: { argb: brand } };
    }
    const opening = sheet.addRow([
      openingLabel(startDate),
      '',
      '',
      '',
      '',
      roundMoney(entry.openingBalance, data.precision),
    ]);
    opening.getCell(1).font = { italic: true, color: { argb: 'FF7B8798' } };
    entry.transactions.forEach((transaction) => {
      sheet.addRow([
        formatDateId(transaction.transactionDate),
        numberLabel(transaction.transactionNumber),
        transactionLabel(transaction),
        roundMoney(transaction.debit, data.precision),
        roundMoney(transaction.credit, data.precision),
        roundMoney(transaction.balance, data.precision),
      ]);
    });
    const closing = sheet.addRow([
      `Saldo akhir ${entry.account.name}`,
      '',
      '',
      roundMoney(entry.periodDebit, data.precision),
      roundMoney(entry.periodCredit, data.precision),
      roundMoney(entry.closingBalance, data.precision),
    ]);
    for (let column = 1; column <= 6; column += 1) {
      closing.getCell(column).fill = fill(group);
      closing.getCell(column).font = { bold: true, color: { argb: brand } };
    }
    sheet.addRow([]);
  });

  const note = sheet.addRow([footerNote(data, startDate, endDate)]);
  sheet.mergeCells(note.number, 1, note.number, 6);
  note.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF5B6473' } };
  sheet.eachRow((row) =>
    [4, 5, 6].forEach((column) => {
      const cell = row.getCell(column);
      if (typeof cell.value === 'number') {
        cell.numFmt = amountFormat;
        cell.alignment = { horizontal: 'right' };
      }
    })
  );
  return workbook.xlsx.writeBuffer();
};

const toCsv = (data, startDate, endDate, companyName) =>
  new Promise((resolve, reject) => {
    const rows = [[safeCsvCell(companyName || '')], [TITLE], [taggedPeriod(data, startDate, endDate)], [], CSV_HEADER];
    data.accounts.forEach((entry) => {
      const category = safeCsvCell(categoryName(entry));
      const accountNumber = safeCsvCell(entry.account.accountNumber);
      const accountName = safeCsvCell(entry.account.name);
      const identity = [category, accountNumber, accountName];
      rows.push([...identity, '', '', 'Saldo awal', '', '', roundMoney(entry.openingBalance, data.precision)]);
      entry.transactions.forEach((transaction) =>
        rows.push([
          ...identity,
          moment(transaction.transactionDate).format('YYYY-MM-DD'),
          safeCsvCell(String(transaction.transactionNumber || '').replace(/^#/, '')),
          safeCsvCell(transaction.description || ''),
          safeCsvCell(transaction.notes || ''),
          roundMoney(transaction.debit, data.precision),
          roundMoney(transaction.credit, data.precision),
          roundMoney(transaction.balance, data.precision),
        ])
      );
      rows.push([
        ...identity,
        '',
        '',
        'Saldo akhir',
        '',
        roundMoney(entry.periodDebit, data.precision),
        roundMoney(entry.periodCredit, data.precision),
        roundMoney(entry.closingBalance, data.precision),
      ]);
    });
    rows.push([], [footerNote(data, startDate, endDate)]);
    stringify(rows, { delimiter: ',' }, (error, output) =>
      error ? reject(error) : resolve(String.fromCharCode(0xfeff) + output)
    );
  });

module.exports = { TITLE, CSV_HEADER, toHtml, toPdf, toXlsx, toCsv, fileName };
