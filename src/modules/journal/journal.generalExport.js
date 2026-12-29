/**
 * Exports of the general journal (PDF, Excel, CSV): the journals of `journal.general.js` in the layout of the screen,
 * one block per journal (date, number, description and module, the lines, the total of the journal) and the total of
 * every journal at the end. Amounts use the precision of the site (`report.precision`).
 */
const ExcelJS = require('exceljs');
const moment = require('moment');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney, excelMoneyFormat } = require('../../utils/money');
const { formatDateId } = require('../../utils/formatDateId');
const { safeCell } = require('./journal.export');
const { withReportTags } = require('../../utils/reportTagText');

const ROW = { JOURNAL: 'journal', LINE: 'line', TOTAL: 'total', GRAND: 'grand' };
const HEADER = ['Tanggal', 'No. Jurnal', 'Akun', 'Keterangan', 'Debit', 'Kredit'];
const CSV_HEADER = [
  'Tanggal',
  'No. Jurnal',
  'Modul',
  'Keterangan Jurnal',
  'Dokumen',
  'No. Akun',
  'Nama Akun',
  'Keterangan',
  'Debit',
  'Kredit',
];

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const numberLabel = (journal) => `#${journal.transactionNumber}`;
const periodLabel = (report) =>
  withReportTags(`${formatDateId(report.startDate)} s.d. ${formatDateId(report.endDate)}`, report);
const fileName = (report, ext) => `jurnal-umum-${report.startDate}_${report.endDate}.${ext}`;

/**
 * Rows in the order of the screen.
 * @param {Object} report result of `getGeneralJournalForExport`
 * @returns {Array<{type: string, date?: string, number?: string, label: string, sub?: string, debit?: number, credit?: number}>}
 */
const buildRows = (report) => {
  const rows = [];
  report.results.forEach((journal) => {
    rows.push({
      type: ROW.JOURNAL,
      date: formatDateId(journal.transactionDate),
      number: numberLabel(journal),
      label: journal.description || '',
      sub: journal.moduleLabel,
      status: journal.status,
    });
    journal.lines.forEach((line) =>
      rows.push({
        type: ROW.LINE,
        code: line.account ? line.account.accountNumber : '',
        label: line.account ? line.account.name : '-',
        sub: line.description || '',
        debit: line.debit,
        credit: line.credit,
      })
    );
    rows.push({
      type: ROW.TOTAL,
      label: `Total jurnal ${numberLabel(journal)}`,
      debit: journal.totalDebit,
      credit: journal.totalCredit,
    });
  });
  rows.push({
    type: ROW.GRAND,
    label: `Total ${report.summary.journalCount} jurnal`,
    debit: report.summary.totalDebit,
    credit: report.summary.totalCredit,
  });
  return rows;
};

const footerNote = (report) =>
  `${report.summary.journalCount} jurnal antara ${formatDateId(report.startDate)} dan ${formatDateId(
    report.endDate
  )}. Diekspor ${formatDateId(new Date())}.`;

const amount = (value, precision) => (value ? formatMoney(value, precision) : '–');

const toHtml = (report, companyName) => {
  const body = buildRows(report)
    .map((row) => {
      if (row.type === ROW.JOURNAL) {
        return `<tr class="journal"><td class="nowrap">${escapeHtml(row.date)}</td><td class="nowrap"><b>${escapeHtml(
          row.number
        )}</b></td><td colspan="4">${escapeHtml(row.label)} <span class="tag">${escapeHtml(row.sub)}</span>${
          row.status && row.status !== 'ACTIVE' ? ` <span class="tag void">${escapeHtml(row.status)}</span>` : ''
        }</td></tr>`;
      }
      if (row.type === ROW.LINE) {
        return `<tr class="line"><td></td><td></td><td><span class="code">${escapeHtml(row.code)}</span> ${escapeHtml(
          row.label
        )}</td><td class="muted">${escapeHtml(row.sub)}</td><td class="right">${amount(
          row.debit,
          report.precision
        )}</td><td class="right">${amount(row.credit, report.precision)}</td></tr>`;
      }
      return `<tr class="${row.type}"><td colspan="4" class="right-label">${escapeHtml(
        row.label
      )}</td><td class="right">${formatMoney(row.debit, report.precision)}</td><td class="right">${formatMoney(
        row.credit,
        report.precision
      )}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #111; margin: 0; }
  ${REPORT_PDF_HEADER_STYLES}
  table { width: 100%; border-collapse: collapse; }
  th { background: #1e4096; color: #fff; padding: 7px 8px; text-align: left; }
  th.right, td.right { text-align: right; white-space: nowrap; }
  td { padding: 4px 8px; border-bottom: 1px solid #eceff5; vertical-align: top; }
  td.nowrap { white-space: nowrap; }
  td.muted { color: #5b6473; }
  .code { color: #5b6473; margin-right: 4px; }
  tr.journal td { background: #f1f5fd; padding-top: 7px; }
  tr.total td { font-weight: bold; border-top: 1px solid #1e4096; background: #fafbff; }
  tr.total td.right-label, tr.grand td.right-label { text-align: right; }
  tr.grand td { background: ${PDF_COLOR}; color: #fff; font-weight: bold; font-size: 12px; }
  .tag { display: inline-block; border: 1px solid #b6c4e4; border-radius: 3px; padding: 0 5px; font-size: 9px; color: ${PDF_COLOR}; }
  .tag.void { border-color: #e4b6b6; color: #b42318; }
  .note { color: #5b6473; font-style: italic; font-size: 9.5px; margin-top: 10px; }
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(companyName || '', 'Jurnal Umum', periodLabel(report))}
<div class="content">
<table><thead><tr><th>${HEADER[0]}</th><th>${HEADER[1]}</th><th>${HEADER[2]}</th><th>${HEADER[3]}</th><th class="right">${
    HEADER[4]
  }</th><th class="right">${HEADER[5]}</th></tr></thead><tbody>${body}</tbody></table>
<div class="note">${escapeHtml(footerNote(report))}</div>
</div></body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), reportPdfOptions(companyName, 'Jurnal Umum', periodLabel(report)));

const ARGB = {
  brand: 'FF14327A',
  header: 'FF244496',
  section: 'FFDBE5F8',
  group: 'FFF1F5FD',
  white: 'FFFFFFFF',
  text: 'FF14327A',
  note: 'FF5B6473',
};
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** @returns {Promise<Buffer>} */
const toXlsx = async (report, companyName) => {
  const money = `${excelMoneyFormat(report.precision)};-${excelMoneyFormat(report.precision)};"–"`;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Jurnal Umum', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }] });
  sheet.columns = [{ width: 13 }, { width: 12 }, { width: 44 }, { width: 38 }, { width: 18 }, { width: 18 }];

  const band = (rowNumber, value, font, argb, height) => {
    sheet.mergeCells(rowNumber, 1, rowNumber, 6);
    sheet.getCell(rowNumber, 1).value = value;
    sheet.getCell(rowNumber, 1).font = font;
    for (let c = 1; c <= 6; c += 1) sheet.getCell(rowNumber, c).fill = fill(argb);
    sheet.getRow(rowNumber).height = height;
  };
  band(1, companyName || '', { bold: true, size: 18, color: { argb: ARGB.white } }, ARGB.brand, 30);
  band(2, 'Jurnal Umum', { size: 13, color: { argb: ARGB.white } }, ARGB.brand, 22);
  band(3, periodLabel(report), { italic: true, color: { argb: ARGB.text } }, ARGB.section, 20);

  const header = sheet.getRow(5);
  header.values = HEADER;
  header.height = 22;
  header.eachCell((cell, colNumber) => {
    Object.assign(cell, {
      fill: fill(ARGB.header),
      font: { bold: true, color: { argb: ARGB.white } },
      alignment: { horizontal: colNumber > 4 ? 'right' : 'left', vertical: 'middle' },
    });
  });

  buildRows(report).forEach((row) => {
    let values;
    if (row.type === ROW.JOURNAL) values = [row.date, row.number, safeCell(`${row.label} · ${row.sub}`)];
    else if (row.type === ROW.LINE)
      values = ['', '', safeCell(`${row.code} ${row.label}`.trim()), safeCell(row.sub), row.debit, row.credit];
    else values = ['', '', '', row.label, row.debit, row.credit];
    const excelRow = sheet.addRow(values);
    if (row.type === ROW.JOURNAL) sheet.mergeCells(excelRow.number, 3, excelRow.number, 6);
    [5, 6].forEach((c) => {
      excelRow.getCell(c).numFmt = money;
      excelRow.getCell(c).alignment = { horizontal: 'right' };
    });
    if (row.type === ROW.TOTAL || row.type === ROW.GRAND) excelRow.getCell(4).alignment = { horizontal: 'right' };
    for (let c = 1; c <= 6; c += 1) {
      const cell = excelRow.getCell(c);
      if (row.type === ROW.JOURNAL) cell.fill = fill(ARGB.group);
      if (row.type === ROW.TOTAL) cell.border = { top: { style: 'thin', color: { argb: ARGB.header } } };
      if (row.type === ROW.GRAND) cell.fill = fill(ARGB.brand);
      cell.font = {
        bold: row.type !== ROW.LINE,
        ...(row.type === ROW.GRAND ? { color: { argb: ARGB.white } } : {}),
      };
    }
  });

  sheet.addRow([]);
  const noteRow = sheet.addRow([footerNote(report)]);
  sheet.mergeCells(noteRow.number, 1, noteRow.number, 6);
  noteRow.getCell(1).font = { italic: true, size: 9, color: { argb: ARGB.note } };
  return workbook.xlsx.writeBuffer();
};

/** One row per line, so the file can be read by other tools; amounts are plain numbers. */
const buildCsvRows = (report, companyName) => {
  const rows = [[safeCell(companyName || '')], ['Jurnal Umum'], [periodLabel(report)], [], CSV_HEADER];
  report.results.forEach((journal) => {
    journal.lines.forEach((line) =>
      rows.push([
        moment(journal.transactionDate).format('YYYY-MM-DD'),
        safeCell(String(journal.transactionNumber || '').replace(/^#/, '')),
        safeCell(journal.moduleLabel || ''),
        safeCell(journal.description || ''),
        safeCell(journal.referenceNumber || ''),
        line.account ? safeCell(line.account.accountNumber) : '',
        line.account ? safeCell(line.account.name) : '',
        safeCell(line.description || ''),
        line.debit,
        line.credit,
      ])
    );
  });
  rows.push([
    '',
    '',
    '',
    `Total ${report.summary.journalCount} jurnal`,
    '',
    '',
    '',
    '',
    report.summary.totalDebit,
    report.summary.totalCredit,
  ]);
  rows.push([], [footerNote(report)]);
  return rows;
};

module.exports = { ROW, HEADER, CSV_HEADER, buildRows, buildCsvRows, footerNote, toHtml, toPdf, toXlsx, fileName };
