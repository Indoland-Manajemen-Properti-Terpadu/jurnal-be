const ExcelJS = require('exceljs');

jest.mock('../../../src/utils/htmlToPdf', () => ({
  htmlToPdf: jest.fn(async (html, options) => Buffer.from(JSON.stringify({ html, options }))),
}));
jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({
  getCompanyForDocuments: jest.fn(async () => ({
    name: 'Demo Site',
    address: 'Jakarta',
    logo: 'data:image/png;base64,AA==',
  })),
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn(async () => 2) }));

const { build } = require('../../../src/modules/purchaseBill/purchaseBill.expense.export');

const expense = {
  id: 'expense-id',
  transactionNumber: 'EXP/2026/12/0001',
  transactionDate: '2026-12-21T00:00:00.000Z',
  vendor: { name: '=Vendor' },
  statusLabel: 'Menunggu pembayaran',
  items: [
    {
      expenseCategoryName: 'Listrik',
      description: '<uji>',
      account: { accountNumber: '5-10001', name: 'Listrik' },
      amount: 100000,
      taxAmount: 11000,
      expenseWithholdingAmount: 2000,
    },
  ],
  subtotal: 100000,
  taxAmount: 11000,
  withholdingAmount: 2000,
  finalAmount: 109000,
  paidAmount: 25000,
  remainingAmount: 84000,
};

describe('single expense exports', () => {
  test('PDF uses the Payment Request document layout and escapes saved text', async () => {
    const result = await build(expense, 'site-id', 'pdf');
    const { html, options } = JSON.parse(result.buffer.toString());
    expect(options.landscape).toBe(true);
    expect(options.footerTemplate).toContain('EXP/2026/12/0001');
    expect(html).toContain('data:image/png;base64,AA==');
    expect(html).toContain('Demo Site');
    expect(html).toContain('&lt;uji&gt;');
    expect(html).toContain('109.000,00');
    expect(html).toContain('class="expense-summary"');
    expect(html).toContain('PPh dipotong');
    expect(result.filename).toBe('biaya-EXP-2026-12-0001.pdf');
  });

  test('Excel contains numeric saved totals', async () => {
    const result = await build(expense, 'site-id', 'xlsx');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(result.buffer);
    const sheet = workbook.getWorksheet('Biaya');
    expect(sheet.getRow(9).getCell(5).value).toBe(100000);
    expect(sheet.getRow(13).getCell(7).value).toBe(109000);
  });

  test('CSV protects text cells and matches saved totals', async () => {
    const result = await build(expense, 'site-id', 'csv');
    const csv = result.buffer.toString('utf8');
    expect(csv).toContain("'=Vendor");
    expect(csv).toContain('Total biaya,,,,,109000');
    expect(csv).toContain('Sisa bayar,,,,,84000');
  });
});
