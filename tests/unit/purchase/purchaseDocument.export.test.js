jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn(async () => Buffer.from('%PDF-test')) }));
const ExcelJS = require('exceljs');
const { promisify } = require('util');
const { parse } = require('csv');

const parseCsv = promisify(parse);
const { buildPurchaseDocument, paymentRequestRows } = require('../../../src/modules/purchase/purchase.document.calc');
const { toCsv, toHtml, toPdf, toXlsx, rowsOf } = require('../../../src/modules/purchase/purchase.document.export');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');
const { fixtures } = require('./purchaseDocument.fixtures');

const exportedAt = new Date('2026-12-21T03:00:00Z');
const contents = (sheet) => {
  const values = [];
  sheet.eachRow((row) =>
    row.eachCell((cell) => {
      if (cell.address === cell.master.address) values.push(cell.value);
    })
  );
  return values;
};

test.each(Object.keys(fixtures))(
  '%s keeps the full document and signature metadata across XLSX, CSV and PDF',
  async (kind) => {
    const model = buildPurchaseDocument(kind, fixtures[kind], exportedAt);
    const csv = await toCsv(model);
    expect(csv.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    const parsed = await parseCsv(csv, { bom: true, relax_column_count: true });
    expect(parsed).toEqual(rowsOf(model).map((row) => (row.length ? row : ['']).map((cell) => String(cell ?? ''))));
    expect(csv.toString()).toContain(model.number);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(model));
    const sheet = workbook.worksheets[0];
    const values = contents(sheet);
    expect(values).toContain(model.number);
    expect(values).toContain(model.title);
    expect(values).toContain(model.signatures[0].name || '');
    expect(values.some((cell) => cell?.hyperlink === 'https://example.test/verify/doc')).toBe(kind !== 'bills');
    expect(sheet.pageSetup.orientation).toBe(model.orientation || 'portrait');
    expect(sheet.model.merges.length).toBeGreaterThan(20);
    expect(toHtml(model)).toContain(model.number);
    expect(toHtml(model).includes('https://example.test/verify/doc')).toBe(kind !== 'bills');
    expect(await toPdf(model)).toEqual(Buffer.from('%PDF-test'));
    expect(htmlToPdf).toHaveBeenLastCalledWith(
      toHtml(model),
      expect.objectContaining({ landscape: model.orientation === 'landscape' })
    );
  }
);

test.each([0, 3, 4])('money uses precision %i, numeric Excel cells, and raw totals', async (precision) => {
  const model = buildPurchaseDocument('vouchers', { ...fixtures.vouchers, precision }, exportedAt);
  const total = Number((20000.2468 + 2500.1234).toFixed(precision));
  expect(rowsOf(model)).toContainEqual(['TOTAL KELUAR REKENING', total]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await toXlsx(model));
  let found;
  workbook.worksheets[0].eachRow((row) =>
    row.eachCell((cell) => {
      if (cell.value === total) found = cell;
    })
  );
  expect(found.numFmt).toContain(precision ? `.${'0'.repeat(precision)}` : '#,##0');
  expect(typeof found.value).toBe('number');
});

test('PR includes each vendor bank as text, invoice/order references and funding snapshot', async () => {
  const model = buildPurchaseDocument('payments', fixtures.payments, exportedAt);
  const csv = (await toCsv(model)).toString();
  ['0012345678', '0098765432', 'FKT/001', 'FKT/002', 'PO/001', 'SPK/002', 'TRF/001'].forEach((text) =>
    expect(csv).toContain(text)
  );
  expect(rowsOf(model)).toContainEqual(['Saldo saat pengajuan', 100000.679]);
  expect(rowsOf(model)).toContainEqual(['Proyeksi saldo setelah pembayaran', 80000.432]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await toXlsx(model));
  expect(contents(wb.worksheets[0])).toContain('0012345678\nBCA');
  expect(contents(wb.worksheets[0])).toContain('0098765432\nBNI');
});

test('DP and customer refund retain their source and correct beneficiary bank', () => {
  const data = fixtures.payments;
  const request = { ...data.request, kind: 'DP' };
  expect(paymentRequestRows({ ...data, request, purchaseOrderRef: { transactionNumber: 'PO/DP' } })[0]).toEqual([
    1,
    'PT Alfa',
    { value: '0012345678', sub: 'BCA' },
    'Uang muka',
    'PO/DP',
    request.amount,
  ]);
  expect(
    paymentRequestRows({
      ...data,
      request: {
        ...request,
        kind: 'SALE_RETURN_REFUND',
        recipientBank: { bankName: 'BCA', accountNumber: '00001' },
        saleReturnRef: { transactionNumber: 'RET/1' },
      },
    })[0][4]
  ).toBe('RET/1');
});

test('warehouse order export removes money and amount in words in every format', async () => {
  const model = buildPurchaseDocument('orders', { ...fixtures.orders, prices: false }, exportedAt);
  expect(JSON.stringify(model.blocks)).not.toContain('10000.1234');
  expect(toHtml(model)).not.toContain('Rp ');
  expect((await toCsv(model)).toString()).not.toMatch(/HARGA|TERBILANG|22200/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await toXlsx(model));
  expect(contents(wb.worksheets[0])).not.toContain('HARGA SATUAN');
});

test('FPB totals remain separate for each unit and BAPP keeps its service value', () => {
  const model = buildPurchaseDocument('receipts', fixtures.receipts, exportedAt);
  expect(rowsOf(model)).toContainEqual(['', 'Total', 'rim', 3, 2, 1]);
  expect(rowsOf(model)).toContainEqual(['', 'Total', 'pcs', 4, 4, 0]);
  const service = buildPurchaseDocument('receipts', {
    ...fixtures.receipts,
    receipt: { ...fixtures.receipts.receipt, kind: 'SERVICE', amount: 40000.1234 },
  });
  expect(rowsOf(service)).toContainEqual(['Nilai pekerjaan diterima', 40000.123]);
});

test('text is escaped in PDF, and spreadsheet formula-like user input stays literal', async () => {
  const data = { ...fixtures.requests, request: { ...fixtures.requests.request, purpose: '=HYPERLINK("malicious")' } };
  const model = buildPurchaseDocument('requests', data, exportedAt);
  expect(toHtml(model)).toContain('Kertas A4 &lt;premium&gt;');
  expect((await toCsv(model)).toString()).toContain("'=HYPERLINK");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await toXlsx(model));
  expect(contents(wb.worksheets[0])).toContain('=HYPERLINK("malicious")');
});

test('named expense tax totals preserve signed taxes without deducting withholding twice', () => {
  const source = fixtures.bills;
  const bill = {
    ...source.bill,
    type: 'biaya',
    subtotal: 10000,
    taxAmount: 1100,
    withholdingAmount: 200,
    finalAmount: 10900,
    items: [
      {
        description: 'Jasa',
        quantity: 1,
        unitPrice: 10000,
        taxAmount: 1100,
        tax: { name: 'PPN 11%' },
        expenseWithholdingTax: { name: 'PPh 23' },
        expenseWithholdingAmount: 200,
      },
    ],
  };
  const rows = rowsOf(buildPurchaseDocument('bills', { ...source, bill }));
  expect(rows).toContainEqual(['PPN 11%', 1100]);
  expect(rows).toContainEqual(['PPh 23', -200]);
  expect(rows.map((row) => row[0])).not.toContain('PPh dipotong');
});

test('custom tax basis retains DPP fraction and rounds the aggregate tax once', () => {
  const source = fixtures.orders;
  const line = {
    ...source.order.items[0],
    taxDetails: [
      { tax: 't1', name: 'PPN', rate: 12, dppNumerator: 11, dppDenominator: 12, dppAmount: 1000.1234, amount: 120.1234 },
    ],
  };
  const model = buildPurchaseDocument('orders', {
    ...source,
    precision: 3,
    order: { ...source.order, items: [line, line] },
  });
  expect(rowsOf(model)).toContainEqual(['PPN (DPP 11/12: 2.000,247)', 240.247]);
  expect(rowsOf(model).map((row) => row[0])).toContain('Nilai setelah diskon');
});

test('bill shows retention withheld from the amount due', () => {
  const data = fixtures.bills;
  expect(
    rowsOf(buildPurchaseDocument('bills', { ...data, bill: { ...data.bill, retentionAmount: 500.1234 } }))
  ).toContainEqual(['Retensi ditahan', -500.123]);
});
