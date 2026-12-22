jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn(async () => Buffer.from('%PDF-test')) }));
const ExcelJS = require('exceljs');
const { expenseAmounts } = require('../../../src/modules/purchaseBill/purchaseBill.expense.presentation');
const { buildPurchaseDocument } = require('../../../src/modules/purchase/purchase.document.calc');
const { buildPurchaseList } = require('../../../src/modules/purchase/purchase.list.calc');
const detail = require('../../../src/modules/purchase/purchase.document.export');
const list = require('../../../src/modules/purchase/purchase.list.export');
const { expense, company } = require('./purchaseBill.expenseExport.fixtures');

const valuesOf = (sheet) => {
  const values = [];
  sheet.eachRow((row) =>
    row.eachCell((cell) => {
      if (cell.address === cell.master.address) values.push(cell.value);
    })
  );
  return values;
};

test('unposted expense preserves the submitted gross and PPh without creating a payable', () => {
  const values = expenseAmounts(expense);
  expect(values).toMatchObject({
    dpp: 11000000,
    add: 1210000,
    gross: 12210000,
    deduct: 220000,
    net: 11990000,
    remaining: 0,
  });
});

test.each([0, 3, 4])('detail exports agree with the prototype and precision %i in all formats', async (precision) => {
  const model = buildPurchaseDocument('expenses', {
    expense,
    company,
    precision,
    signatures: [{ caption: 'Diajukan oleh', name: 'Andi', title: 'Accounting', at: expense.expenseLog[0].at }],
  });
  const rows = detail.rowsOf(model);
  expect(rows).toContainEqual(['Jumlah tagihan', 12210000]);
  expect(rows).toContainEqual(['PPh 23', -220000]);
  expect(rows).toContainEqual(['Total pembayaran', 11990000]);
  const csv = (await detail.toCsv(model)).toString();
  ['EXP/2026/11/0001', 'Beban Kebersihan', '12210000', '11990000', 'faktur-pajak.pdf', 'Andi'].forEach((text) =>
    expect(csv).toContain(text)
  );
  const html = detail.toHtml(model);
  expect(html).toContain('Pembersihan gedung &lt;lantai 1&gt;');
  expect(html).toContain('Menunggu verifikasi');
  expect(html).toContain('12.210.000');
  expect(html).toContain('11.990.000');
  expect(await detail.toPdf(model)).toEqual(Buffer.from('%PDF-test'));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await detail.toXlsx(model));
  expect(valuesOf(workbook.worksheets[0])).toContain(11990000);
  let numFmt;
  workbook.worksheets[0].eachRow((row) =>
    row.eachCell((cell) => {
      if (cell.value === 11990000) numFmt = cell.numFmt;
    })
  );
  expect(numFmt).toContain(precision ? `.${'0'.repeat(precision)}` : '#,##0');
});

test('list exports include all 15 unique filtered documents, tag names and raw totals', async () => {
  const docs = Array.from({ length: 15 }, (_, i) => {
    const doc = {
      ...expense,
      transactionNumber: `EXP/${i + 1}`,
      status: 'VERIFIED',
      expenseStage: 'POSTED',
      statusLabel: 'Belum dibayar',
      total: 10.004,
      finalAmount: 9.004,
      paidAmount: 1,
    };
    return { ...doc, amounts: expenseAmounts(doc), expenseNames: 'Kebersihan', exportTags: 'Operasional' };
  });
  const report = buildPurchaseList('expenses', docs, { precision: 2 });
  expect(report.rows).toHaveLength(15);
  expect(new Set(report.rows.map((row) => row[0])).size).toBe(15);
  expect(report.foot[0][5]).toBe(150.06);
  expect(report.foot[0][6]).toBe(120.06);
  expect(report.rows[0][4]).toBe('Operasional');
  const csv = (await list.toCsv(report, company)).toString();
  expect(csv).toContain('EXP/15');
  expect(list.toHtml(report, company)).toContain('EXP/15');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await list.toXlsx(report, company));
  expect(valuesOf(wb.worksheets[0])).toContain(150.06);
});

test('paid-direct, partial, cancelled and legacy submissions keep their own balances', () => {
  const posted = {
    ...expense,
    expenseStage: 'POSTED',
    status: 'PARTIAL_PAID',
    subtotal: 11000000,
    taxAmount: 1210000,
    total: 12210000,
    finalAmount: 11990000,
    paidAmount: 990000,
  };
  expect(expenseAmounts(posted).remaining).toBe(11000000);
  expect(expenseAmounts({ ...posted, paidDirect: { date: '2026-11-01' } }).remaining).toBe(0);
  expect(expenseAmounts({ ...posted, status: 'VOID' }).remaining).toBe(0);
  expect(expenseAmounts({ ...expense, items: [{ expenseGross: 12345.6789, amount: 0 }], withholdingAmount: 0 }).gross).toBe(
    12345.6789
  );
});

test('export query validates formats, IDs and existing list filters', () => {
  // eslint-disable-next-line global-require
  const Joi = require('joi');
  // eslint-disable-next-line global-require
  const validation = require('../../../src/modules/purchaseBill/purchaseBill.validations');
  const listSchema = Joi.object(validation.exportExpenseList);
  expect(
    listSchema.validate({
      query: { status: ['pending_verification', 'unpaid'], tag: expense.id, page: 2, limit: 10, format: 'pdf' },
    }).error
  ).toBeUndefined();
  expect(listSchema.validate({ query: { format: 'html' } }).error).toBeDefined();
  expect(
    Joi.object(validation.exportExpenseDocument).validate({ params: { expenseId: '../foreign' }, query: { format: 'pdf' } })
      .error
  ).toBeDefined();
});
