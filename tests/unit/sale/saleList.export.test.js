const ExcelJS = require('exceljs');
const { build, toCsv, toXlsx, toPdf } = require('../../../src/modules/sale/saleList.export');
const { allPages } = require('../../../src/modules/sale/saleList.export.controller');

jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn(async (html) => Buffer.from(html)) }));
jest.mock('../../../src/utils/reportCompany', () => ({ getReportCompany: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));

const company = { name: 'Demo Site', address: 'Jakarta' };
const invoice = (index, status = 'SENT') => ({
  transactionNumber: String(index).padStart(5, '0'),
  transactionDate: '2026-12-20T00:00:00.000Z',
  dueDate: '2027-01-20T00:00:00.000Z',
  customer: { displayName: 'Pelanggan A' },
  status,
  discountAmount: 100,
  finalAmount: 900,
  paidAmount: 250,
  creditAppliedAmount: 0,
  returnedAmount: 100,
  remainingAmount: 650,
});

describe('sale list export', () => {
  test.each([
    ['invoices', 'Faktur Penjualan', 'NO. TRANSAKSI', 10, 8],
    ['quotes', 'Penawaran', 'NO. PENAWARAN', 6, 4],
    ['orders', 'Pesanan Penjualan', 'NO. PESANAN', 6, 4],
    ['payments', 'Pembayaran Masuk', 'FAKTUR', 9, 7],
  ])('matches reference columns and metadata for %s', async (kind, title, firstColumn, columnCount, totalIndex) => {
    const doc =
      kind === 'payments'
        ? { amount: 250, paymentDate: '2026-11-03', sale: { transactionNumber: 'INV-1', customer: { displayName: 'A' } } }
        : { ...invoice(1), finalAmount: 900, transactionDate: '2026-11-03', status: 'SENT' };
    const report = build(kind, [doc], company, {}, new Date('2026-12-21'));
    expect(report.headers).toHaveLength(columnCount);
    expect(report.headers[0]).toBe(firstColumn);
    expect(report.rows[3]).toEqual([`DAFTAR ${title.toUpperCase()}`]);
    expect(report.rows[7][1]).toBe('3 Nov 2026 - 3 Nov 2026');
    expect(report.rows[9]).toBe(report.headers);
    expect(report.rows[10][totalIndex]).toBe(report.total);
    const csv = toCsv(report).toString('utf8');
    expect(csv).toContain('JUMLAH DOKUMEN');
    expect(csv).toContain('Diekspor 21 Des 2026 dari Jurnal Accounting');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(report));
    expect(workbook.worksheets[0].name).toBe(title);
    expect(workbook.worksheets[0].getCell('B12').value).toBe(firstColumn);
    const pdf = (await toPdf(report, company)).toString();
    expect(pdf).toContain(report.heading);
    expect(pdf).toContain(report.period);
    expect(pdf).toContain('Dalam rupiah');
  });
  test('collects all pages with the selected filters and original order', async () => {
    const docs = Array.from({ length: 15 }, (_, i) => invoice(i + 1));
    const load = jest.fn(async ({ page, limit }) => ({
      data: docs.slice((page - 1) * limit, page * limit),
      pagination: { total: docs.length },
    }));
    const result = await allPages(load, { status: 'SENT', search: 'Pelanggan', sortOrder: 'asc', page: 2, limit: 10 });
    expect(result).toHaveLength(15);
    expect(result.map((doc) => doc.transactionNumber)).toEqual(docs.map((doc) => doc.transactionNumber));
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'SENT', search: 'Pelanggan', sortOrder: 'asc', page: 1, limit: 100 })
    );
    const many = Array.from({ length: 115 }, (_, i) => invoice(i + 1));
    const paged = jest.fn(async ({ page, limit }) => ({
      data: many.slice((page - 1) * limit, page * limit),
      pagination: { total: many.length },
    }));
    expect(await allPages(paged, { limit: 10 })).toHaveLength(115);
    expect(paged).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 100 }));
  });

  test('keeps void rows while excluding them from total, with matching PDF CSV and numeric XLSX', async () => {
    const report = build('invoices', [invoice(1), invoice(2, 'VOID')], company, {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(report.detail).toHaveLength(2);
    expect(report.total).toBe(650);
    const csv = toCsv(report).toString('utf8');
    expect(csv).toContain('=""00001""');
    expect(csv).toContain('DIBATALKAN');
    expect(csv).toContain('DAFTAR FAKTUR PENJUALAN');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(report));
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('B13').value).toBe('00001');
    expect(sheet.getCell('G13').value).toBe(1000);
    expect(sheet.getCell('D13').value).toBeInstanceOf(Date);
    const pdf = await toPdf(report, { ...company, logo: 'data:image/png;base64,abc' });
    expect(pdf.toString()).toContain('00001');
    expect(pdf.toString()).toContain('1.000,00');
    expect(pdf.toString()).toContain('data:image/png;base64,abc');
  });

  test('each installment has only its cash amount and empty lists have zero total', () => {
    const report = build(
      'payments',
      [
        {
          transactionNumber: 'PAY-1',
          amount: 400,
          paymentDate: '2026-12-20',
          sale: { ...invoice(1), withholdingAmount: 50 },
        },
        {
          transactionNumber: 'PAY-2',
          amount: 600,
          paymentDate: '2026-12-21',
          sale: { ...invoice(1), withholdingAmount: 50 },
        },
      ],
      company
    );
    expect(report.detail.map((row) => row[7])).toEqual([400, 600]);
    expect(report.detail.map((row) => row[6])).toEqual([0, 0]);
    expect(report.total).toBe(1000);
    expect(build('quotes', [], company).total).toBe(0);
  });

  test('customer credit is an invoice payment with zero cash in every export', async () => {
    const report = build(
      'payments',
      [
        {
          transactionNumber: 'RET-1',
          kind: 'credit',
          amount: 300000,
          cashAmount: 0,
          paymentDate: '2026-12-21',
          paymentMethod: { name: 'Kredit pelanggan' },
          sale: { transactionNumber: 'INV-1', customer: { displayName: 'Pelanggan A' } },
        },
      ],
      company
    );
    expect(report.detail[0][5]).toBe(300000);
    expect(report.detail[0][7]).toBe(0);
    expect(report.total).toBe(0);
    expect(toCsv(report).toString('utf8')).toContain('KREDIT PELANGGAN');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(report));
    expect(workbook.worksheets[0].getCell('I13').value).toBe(0);
    expect((await toPdf(report, company)).toString()).toContain('KREDIT PELANGGAN');
  });

  test('uses the site precision for totals and spreadsheet money cells', async () => {
    const report = build(
      'quotes',
      [
        { transactionNumber: 'Q1', customer: { displayName: 'A' }, finalAmount: 1.005, status: 'SENT' },
        { transactionNumber: 'Q2', customer: { displayName: 'B' }, finalAmount: 2.005, status: 'SENT' },
      ],
      company,
      {},
      new Date('2026-12-21'),
      2
    );
    expect(report.total).toBe(3.01);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(report));
    expect(workbook.worksheets[0].getCell('F13').numFmt).toContain('0.00');
  });

  test('quote and order report exclude cancelled value without hiding its row', () => {
    const docs = [
      { transactionNumber: 'Q-1', finalAmount: 500, status: 'SENT' },
      { transactionNumber: 'Q-2', finalAmount: 300, status: 'VOID' },
    ];
    const quotes = build('quotes', docs, company);
    expect(quotes.detail.map((row) => row[0])).toEqual(['Q-1', 'Q-2']);
    expect(quotes.total).toBe(500);
    const orders = build(
      'orders',
      [
        { ...docs[0], status: 'CONFIRMED' },
        { ...docs[1], status: 'CANCELLED' },
      ],
      company
    );
    expect(orders.detail).toHaveLength(2);
    expect(orders.total).toBe(500);
  });
});
