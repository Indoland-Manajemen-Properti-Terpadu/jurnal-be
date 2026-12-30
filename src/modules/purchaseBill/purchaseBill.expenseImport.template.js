const ExcelJS = require('exceljs');
const { excelMoneyFormat } = require('../../utils/money');
const { templateSpec } = require('./purchaseBill.expenseImport.prototype');

/** Render every prototype sheet with the same text, dimensions, styles and reference layout. */
const createTemplateWorkbook = (context, precision) => {
  const spec = templateSpec(context);
  const workbook = new ExcelJS.Workbook();
  [spec, ...spec.extraSheets].forEach((source) => {
    const sheet = workbook.addWorksheet(source.sheet, {
      properties: { defaultRowHeight: 18, ...(source.tabColor ? { tabColor: { argb: `FF${source.tabColor}` } } : {}) },
    });
    sheet.columns = source.columns;
    source.rows.forEach((row, index) => {
      if (row.height) sheet.getRow(index + 1).height = row.height;
      (row.cells || []).forEach(({ v, s = {} }, col) => {
        const cell = sheet.getCell(index + 1, col + 1);
        cell.value = v ?? null;
        cell.font = {
          name: 'Calibri',
          size: s.size || 10,
          bold: !!s.bold,
          italic: !!s.italic,
          ...(s.color ? { color: { argb: `FF${s.color}` } } : {}),
        };
        cell.alignment = { vertical: 'middle', ...(s.align ? { horizontal: s.align } : {}), wrapText: !!s.wrap };
        if (s.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${s.fill}` } };
        if (s.border)
          cell.border = Object.fromEntries(
            Object.entries(s.border).map(([side, style]) => [side, { style, color: { argb: `FF${s.borderColor}` } }])
          );
        cell.numFmt = s.numFmt === '#,##0.00' ? excelMoneyFormat(precision) : s.numFmt || 'General';
      });
    });
    source.merges?.forEach((range) => sheet.mergeCells(range));
    sheet.views = [
      {
        showGridLines: source.gridLines,
        ...(source.freezeRows || source.freezeCols
          ? { state: 'frozen', xSplit: source.freezeCols || 0, ySplit: source.freezeRows || 0 }
          : {}),
      },
    ];
    if (source.autoFilter) sheet.autoFilter = source.autoFilter;
    sheet.pageSetup = {
      paperSize: 9,
      orientation: source.landscape ? 'landscape' : 'portrait',
      fitToPage: !!source.fit,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: !!source.fit,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    };
    (source.validations || []).forEach((validation) =>
      sheet.dataValidations.add(validation.range, {
        type: 'list',
        allowBlank: !validation.required,
        formulae: [validation.source],
        showErrorMessage: true,
        errorStyle: validation.range.startsWith('J6:') ? 'warning' : 'stop',
        errorTitle: 'Pilihan tidak valid',
        error: validation.error,
      })
    );
  });
  return workbook;
};
module.exports = { createTemplateWorkbook };
