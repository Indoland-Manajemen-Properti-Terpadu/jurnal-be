const ExcelJS = require('exceljs');
const { excelMoneyFormat } = require('../../utils/money');

/** Render the prototype workbook specification without reconstructing its layout or copy. */
const createWorkbook = (spec, precision) => {
  const workbook = new ExcelJS.Workbook();
  [spec, ...(spec.extraSheets || [])].forEach((page) => {
    const sheet = workbook.addWorksheet(page.sheet, {
      properties: page.tabColor ? { tabColor: { argb: `FF${page.tabColor}` } } : {},
    });
    sheet.columns = page.columns;
    (page.rows || []).forEach((row, index) => {
      const target = sheet.getRow(index + 1);
      if (row.height) target.height = row.height;
      (row.cells || []).forEach(({ v, s = {} }, col) => {
        const cell = target.getCell(col + 1);
        cell.value = v ?? null;
        cell.font = {
          name: 'Calibri',
          size: s.size || 10,
          bold: Boolean(s.bold),
          italic: Boolean(s.italic),
          color: { argb: `FF${s.color || '0F172A'}` },
        };
        cell.alignment = { vertical: 'middle', horizontal: s.align || 'left', wrapText: Boolean(s.wrap) };
        if (s.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${s.fill}` } };
        if (s.border)
          cell.border = Object.fromEntries(
            Object.entries(s.border).map(([side, style]) => [
              side,
              { style, color: { argb: `FF${s.borderColor || 'E2E8F0'}` } },
            ])
          );
        if (s.numFmt) cell.numFmt = s.numFmt === '#,##0.00' ? excelMoneyFormat(precision) : s.numFmt;
      });
    });
    (page.merges || []).forEach((range) => sheet.mergeCells(range));
    sheet.views = [
      {
        state: page.freezeRows || page.freezeCols ? 'frozen' : 'normal',
        xSplit: page.freezeCols || 0,
        ySplit: page.freezeRows || 0,
        showGridLines: page.gridLines !== false,
      },
    ];
    if (page.autoFilter) sheet.autoFilter = page.autoFilter;
    sheet.pageSetup = {
      orientation: page.landscape ? 'landscape' : 'portrait',
      fitToPage: Boolean(page.fit),
      fitToWidth: 1,
      fitToHeight: 0,
    };
    (page.validations || []).forEach((validation, index) => {
      let formula = validation.source;
      if (!formula.startsWith('"')) {
        const name = `SettingImportOptions${index + 1}`;
        workbook.definedNames.add(formula, name);
        formula = name;
      }
      sheet.dataValidations.add(validation.range, {
        type: 'list',
        allowBlank: !validation.required,
        formulae: [formula],
        showErrorMessage: true,
        errorStyle: 'stop',
        errorTitle: 'Pilihan tidak valid',
        error: validation.error,
      });
    });
  });
  return workbook;
};

module.exports = { createWorkbook };
