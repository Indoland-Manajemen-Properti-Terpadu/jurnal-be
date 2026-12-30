/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const moment = require('moment-timezone');
const { importTemplate } = require('./purchaseRequest.import.layout');
const definition = require('./purchaseRequest.import.layout.json');
const { labelOf } = require('./purchaseRequest.import.rules');

const idOf = (value) => String(value?._id || value || '');
const productLabel = (item, context) =>
  context.products.filter((product) => product.name === item.name).length > 1 ? labelOf('products', item) : item.name;

/** Build every worksheet from the prototype layout, using current authenticated-site references. */
const createTemplateWorkbook = (context, now = new Date()) => {
  const date = (offset = 0) => moment.tz(now, 'Asia/Jakarta').add(offset, 'days').format('DD/MM/YYYY');
  const unitOf = (product) =>
    context.units.find((unit) => idOf(unit) === idOf(product.buyingInfo?.unit || product.unit))?.name || '';
  const fields = definition.fields.map((field) => {
    const next = { ...field, ref: field.ref ? { ...field.ref } : undefined };
    if (field.key === 'product') {
      next.options = context.products.map((product) => productLabel(product, context));
      next.ref.extra = [
        {
          label: 'Jenis',
          values: context.products.map((product) => (product.productType === 'service' ? 'Jasa' : 'Barang')),
        },
        { label: 'Satuan Bawaan', values: context.products.map(unitOf) },
      ];
      [next.example] = next.options;
    }
    if (field.key === 'warehouse') {
      next.options = context.warehouses.map((item) => labelOf('warehouses', item));
      [next.example] = next.options;
    }
    if (field.key === 'unit') {
      next.options = context.units.map((unit) => unit.name);
      next.example = context.products[0] ? unitOf(context.products[0]) : '';
    }
    if (field.key === 'date') next.example = date();
    if (field.key === 'neededBy') next.example = date(14);
    if (field.key === 'iomDate') next.example = date(-2);
    return next;
  });
  const dates = `${date()} | ${date(14)}`;
  const spec = importTemplate({
    ...definition,
    fields,
    examples: [
      [`Pengadaan ATK bulanan | ${context.products[0]?.name || 'Barang A'}`, `${dates} | Qty 10`, 'Barang pertama'],
      [
        `Pengadaan ATK bulanan | ${context.products[1]?.name || 'Barang B'}`,
        `${dates} | Qty 5`,
        'Keperluan dan tanggalnya sama, jadi masuk permintaan yang sama',
      ],
      [
        `Perlengkapan rapat | ${context.products[4]?.name || 'Barang C'}`,
        `${dates} | Qty 4`,
        'Keperluannya beda, jadi permintaan baru',
      ],
    ],
  });
  const workbook = new ExcelJS.Workbook();
  [spec, ...spec.extraSheets].forEach((layout) => {
    const sheet = workbook.addWorksheet(layout.sheet, {
      properties: layout.tabColor ? { tabColor: { argb: `FF${layout.tabColor}` } } : {},
      views: [
        { state: 'frozen', ySplit: layout.freezeRows || 0, xSplit: layout.freezeCols || 0, showGridLines: layout.gridLines },
      ],
      pageSetup: {
        orientation: layout.landscape ? 'landscape' : 'portrait',
        fitToPage: !!layout.fit,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    sheet.columns = layout.columns;
    (layout.rows || []).forEach((row, index) => {
      const target = sheet.getRow(index + 1);
      if (row.height) target.height = row.height;
      (row.cells || []).forEach(({ v, s = {} }, col) => {
        const cell = target.getCell(col + 1);
        cell.value = v ?? '';
        cell.font = {
          name: 'Calibri',
          size: s.size || 10,
          bold: !!s.bold,
          italic: !!s.italic,
          color: { argb: `FF${s.color || '000000'}` },
        };
        cell.alignment = { horizontal: s.align || 'left', vertical: 'middle', wrapText: !!s.wrap };
        if (s.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${s.fill}` } };
        if (s.border)
          cell.border = Object.fromEntries(
            Object.entries(s.border).map(([side, style]) => [side, { style, color: { argb: `FF${s.borderColor}` } }])
          );
        if (s.numFmt) cell.numFmt = s.numFmt;
      });
    });
    (layout.merges || []).forEach((range) => sheet.mergeCells(range));
    if (layout.autoFilter) sheet.autoFilter = layout.autoFilter;
    (layout.validations || []).forEach((validation, index) => {
      const name = `RequestImportOptions${index + 1}`;
      workbook.definedNames.add(validation.source, name);
      sheet.dataValidations.add(validation.range, {
        type: 'list',
        allowBlank: !validation.required,
        formulae: [name],
        showErrorMessage: true,
        errorStyle: 'stop',
        error: validation.error,
      });
    });
  });
  return workbook;
};
module.exports = { createTemplateWorkbook };
