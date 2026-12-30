const ExcelJS = require('exceljs');
const { rowsOf, toCsv, toXlsx, filename } = require('../../../src/modules/sale/saleDocument.export');

const company = { name: 'Demo Site', address: 'Jakarta' };
const invoice = {
  transactionNumber: '0000123',
  transactionDate: '2026-12-20T00:00:00.000Z',
  customer: { displayName: 'Pelanggan A' },
  status: 'ISSUED',
  items: [
    {
      product: { name: 'Produk A' },
      quantity: 2,
      unitPrice: 50000,
      amount: 100000,
      discountAmount: 5000,
      taxAmount: 10450,
      withholdingAmount: 0,
    },
  ],
  subtotal: 100000,
  discountAmount: 5000,
  taxAmount: 10450,
  withholdingAmount: 0,
  finalAmount: 105450,
};

describe('sale document export', () => {
  test('invoice rows agree across CSV and XLSX; dates and money remain typed', async () => {
    const rows = rowsOf('invoice', invoice, company);
    const csv = toCsv('invoice', invoice, company).toString('utf8');
    expect(csv).toContain('"\'0000123"');
    expect(csv).toContain('"105450"');
    expect(rows.find((row) => row[0] === 'Total')[1]).toBe(105450);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx('invoice', invoice, company));
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('B5').value).toBe('0000123');
    expect(sheet.getCell('B6').value).toBeInstanceOf(Date);
    expect(sheet.getRow(sheet.rowCount - 1).getCell(1).value).toBe('Total');
    expect(sheet.getRow(sheet.rowCount - 1).getCell(2).value).toBe(105450);
    expect(sheet.getRow(sheet.rowCount).getCell(1).value).toBe('Sisa tagihan');
    expect(filename('PRO/INV/0001', 'xlsx')).toBe('PRO-INV-0001.xlsx');
  });

  test('payment exports only the selected installment and return tracks its invoice', () => {
    const payment = { transactionNumber: 'PAY/00002', paymentDate: invoice.transactionDate, amount: 25000, sale: invoice };
    const paymentRows = rowsOf('payment', payment, company);
    expect(paymentRows.find((row) => row[0] === 'Kas masuk')[1]).toBe(25000);
    expect(paymentRows.find((row) => row[0] === 'Faktur asal')[1]).toBe('0000123');
    expect(paymentRows.some((row) => row.includes(105450))).toBe(false);
    const ret = {
      ...invoice,
      transactionNumber: 'RET/00001',
      saleNumber: '0000123',
      reason: 'Rusak',
      settlement: 'REDUCE_INVOICE',
      amount: 100000,
      appliedToInvoice: 105450,
    };
    const returnRows = rowsOf('return', ret, company);
    expect(returnRows.find((row) => row[0] === 'Faktur asal')[1]).toBe('0000123');
    expect(returnRows.find((row) => row[0] === 'Potong tagihan')[1]).toBe(105450);
  });
});
