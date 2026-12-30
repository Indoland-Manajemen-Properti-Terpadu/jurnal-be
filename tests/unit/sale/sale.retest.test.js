const ExcelJS = require('exceljs');
const { rowsOf, toCsv, toXlsx } = require('../../../src/modules/sale/saleDocument.export');
const { salesPdfModel, renderSalesPdf } = require('../../../src/modules/sale/sale.documentPdf');
const { build } = require('../../../src/modules/sale/saleList.export');
const validation = require('../../../src/modules/saleReturn/saleReturn.validations');

const invoice = {
  status: 'SENT',
  displayStatus: { code: 'UNPAID', label: 'Belum Lunas' },
  transactionNumber: 'FQ/011232130',
  subtotal: 255000,
  discountAmount: 5100,
  taxAmount: 27489,
  withholdingAmount: 200000,
  finalAmount: 68284.41,
  returnedAmount: 9104.59,
  remainingAmount: 68284.41,
  items: [
    {
      quantity: 5,
      unitPrice: 45000,
      amount: 225000,
      discountAmount: 4500,
      taxAmount: 24255,
      withholdingAmount: 176470.59,
      tax: { name: 'PPN', rate: 11 },
    },
    { quantity: 1, unitPrice: 30000, amount: 30000, discountAmount: 600, taxAmount: 3234, withholdingAmount: 23529.41 },
  ],
};

test('the original invoice, returns and remaining balance agree across all formats', async () => {
  const model = salesPdfModel('invoice', invoice, 2);
  expect(model.items.map((item) => item.total)).toEqual([225000, 30000]);
  expect(model.items.map((item) => item.tax)).toEqual(['PPN 11%', 'PPN, PPh']);
  expect(model.totals).toContainEqual(['Total tagihan', 77389]);
  expect(model.totals).toContainEqual(['Potongan retur', -9104.59]);
  expect(renderSalesPdf(model, {})).not.toContain('Tanpa pajak');
  const csv = toCsv('invoice', invoice).toString();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await toXlsx('invoice', invoice));
  const rows = workbook.worksheets[0]
    .getSheetValues()
    .filter(Boolean)
    .map((row) => row.slice(1));
  [
    ['Status', 'Belum Lunas'],
    ['Total', 77389],
    ['Potongan retur', -9104.59],
    ['Sisa tagihan', 68284.41],
  ].forEach(([label, value]) => {
    expect(rows).toContainEqual([label, value]);
    expect(csv).toContain(`"${label}","${value}"`);
  });
  expect(csv).toContain('PPN 11%');
  expect(csv).not.toContain('[object Object]');
});
test('partly paid and void invoices show payments and the collectible balance', () => {
  const paid = { ...invoice, paidAmount: 20000, remainingAmount: 48284.41 };
  const rows = rowsOf('invoice', paid);
  expect(rows).toContainEqual(['Status', 'Dibayar Sebagian']);
  expect(rows).toContainEqual(['Sudah dibayar', -20000]);
  expect(rows).toContainEqual(['Sisa tagihan', 48284.41]);
  expect(salesPdfModel('invoice', paid, 2, { status: 'UNPAID' }).status).toBe('Dibayar Sebagian');
  const cancelled = rowsOf('invoice', { ...invoice, status: 'VOID' });
  expect(cancelled).toContainEqual(['Status', 'Dibatalkan']);
  expect(cancelled).toContainEqual(['Sisa tagihan', 0]);
});
test('stored tax-exclusive amounts, tax snapshots and zero totals take precedence', () => {
  const doc = {
    isPriceIncludeTax: true,
    items: [
      {
        quantity: 1,
        unitPrice: 111,
        amount: 100,
        taxAmount: 11,
        taxBreakdown: [{ name: 'PPN 11%', rate: 0.11, effect: 'add' }],
      },
    ],
    finalAmount: 0,
    total: 111,
  };
  const model = salesPdfModel('quote', doc, 2);
  expect(model.items[0]).toMatchObject({ total: 100, tax: 'PPN 11%' });
  expect(build('quotes', [doc], {}).total).toBe(0);
  expect(rowsOf('quote', doc)).toContainEqual(['Total', 0]);
});
test.each([
  ['quote', 'ACCEPTED', 'Diterima'],
  ['order', 'PARTIALLY_INVOICED', 'Sebagian difakturkan'],
])('localizes %s and includes legacy totals', (kind, status, label) => {
  const doc = { status, total: 500000, transactionDate: '2026-12-02' };
  const report = build(
    `${kind}s`,
    [doc, { finalAmount: 333000 }, { finalAmount: 444000 }],
    {},
    { startDate: '2026-12-01', endDate: '2026-12-31' }
  );
  expect(report.period).toBe('1 Des 2026 - 31 Des 2026');
  expect(report.total).toBe(1277000);
  expect(report.detail[0].slice(-2)).toEqual([500000, label.toUpperCase()]);
  expect(salesPdfModel(kind, doc, 2).status).toBe(label);
  expect(rowsOf(kind, doc)).toContainEqual(['Status', label]);
  expect(rowsOf(kind, doc)).toContainEqual(['Total', 500000]);
});
test('return export accepts only a valid document id and a spreadsheet format', () => {
  const { params } = validation.exportSaleReturn;
  const returnId = '0123456789abcdef01234567';
  ['xlsx', 'csv'].forEach((format) => expect(params.validate({ returnId, format }).error).toBeUndefined());
  expect(params.validate({ returnId, format: 'pdf' }).error).toBeDefined();
  expect(params.validate({ returnId: 'invalid', format: 'csv' }).error).toBeDefined();
});

test('uses site precision without rounding quantity and keeps document withholding alongside VAT', () => {
  const doc = {
    ...invoice,
    precision: 3,
    taxBreakdown: [{ name: 'PPN', effect: 'add', amount: 11 }],
    items: [
      { quantity: 1.2345, unitPrice: 1.12345, amount: 1.3869, taxBreakdown: [{ name: 'PPN', rate: 0.11, effect: 'add' }] },
    ],
  };
  expect(
    rowsOf('invoice', doc)
      .find((row) => row[0] === 1)
      .slice(2, 5)
  ).toEqual([1.2345, 1.123, 1.387]);
  const model = salesPdfModel('invoice', doc, 3);
  expect(model.items[0].tax).toBe('PPN 11%');
  expect(model.totals).toContainEqual(['Potongan (PPh)', -200000]);
});
