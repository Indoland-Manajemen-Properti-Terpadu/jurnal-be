const ExcelJS = require('exceljs');
const { invoicesView } = require('../../../src/modules/agingReport/agingReport.workbench');
const { buildReturns, buildReceivables } = require('../../../src/modules/sale/saleFollowup.export');
const { toCsv, toXlsx, toPdf } = require('../../../src/modules/sale/saleList.export');

jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn(async (html) => Buffer.from(html)) }));

const company = { name: 'Demo Site', address: 'Alamat perusahaan, Kota, Kode Pos' };
const exportedAt = new Date('2026-12-26T12:00:00+07:00');

test('return total excludes drafts while all matching rows remain in each format', async () => {
  const docs = [
    {
      transactionNumber: 'RTR-1',
      saleNumber: '0123',
      customer: { displayName: 'A' },
      transactionDate: '2026-11-04',
      reason: 'Rusak',
      settlement: 'REDUCE_INVOICE',
      finalAmount: 123.456,
      displayStatus: 'COMPLETED',
    },
    {
      transactionNumber: 'RTR-2',
      saleNumber: 'INV-2',
      customer: { displayName: 'B' },
      transactionDate: '2026-11-04',
      reason: 'Lainnya',
      settlement: 'CUSTOMER_CREDIT',
      finalAmount: 50,
      displayStatus: 'DRAFT',
    },
  ];
  const report = buildReturns(docs, company, exportedAt, 3);
  expect(report.detail).toHaveLength(2);
  expect(report.total).toBe(123.456);
  expect(report.rows[7]).toEqual(['2 dokumen', 'Semua tanggal', 'Rp 123,456', '26 Des 2026']);
  expect(toCsv(report).toString()).toContain('"Total terbit dan selesai","","","","","","123.456"');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await toXlsx(report));
  const sheet = workbook.worksheets[0];
  expect(sheet.getCell('H15').value).toBe(123.456);
  expect(sheet.getCell('B6').value).toBe('2 dokumen sesuai filter');
  expect((await toPdf(report, company)).toString()).toContain('123,456');
});

test('receivable customer and invoice exports follow the reference columns and totals', async () => {
  const aging = {
    current: { amount: 100 },
    days1to30: { amount: 25 },
    days31to60: { amount: 0 },
    days61to90: { amount: 0 },
    over90: { amount: 0 },
  };
  const customers = buildReceivables(
    'customers',
    { precision: 2, data: [{ customer: { name: 'A' }, invoiceCount: 2, total: 125, credit: 5, aging }] },
    company,
    '2026-11-04',
    exportedAt
  );
  expect(customers.headers).toEqual([
    'PELANGGAN',
    'FAKTUR',
    'BELUM JATUH TEMPO',
    '1–30 HARI',
    '31–60 HARI',
    '61–90 HARI',
    '> 90 HARI',
    'TOTAL',
    'KREDIT',
  ]);
  expect(customers.total).toBe(125);
  const customerSheet = new ExcelJS.Workbook();
  await customerSheet.xlsx.load(await toXlsx(customers));
  expect(customerSheet.worksheets[0].getCell('I14').value).toBe(125);
  expect(customerSheet.worksheets[0].getCell('C13').numFmt).toBe('#,##0');
  expect(customerSheet.worksheets[0].getCell('D13').numFmt).toBe('"Rp "#,##0;-"Rp "#,##0');
  expect(customerSheet.worksheets[0].getCell('B9').value).toBe('JUMLAH PELANGGAN');
  const customerPdf = (await toPdf(customers, company)).toString();
  expect(customerPdf).toContain('>2</td>');
  expect(customerPdf).not.toContain('>2,00</td>');

  const invoices = buildReceivables(
    'invoices',
    {
      precision: 2,
      data: [
        {
          transactionNumber: '0123',
          customer: { name: 'A' },
          transactionDate: '2026-11-01',
          dueDate: '2026-11-04',
          daysPastDue: 0,
          aging: 'current',
          finalAmount: 150,
          returnedAmount: 0,
          paidAmount: 25,
          remainingAmount: 125,
          lastInvoiceEmailAt: null,
        },
      ],
    },
    company,
    '2026-11-04',
    exportedAt
  );
  expect(invoices.total).toBe(125);
  expect(invoices.headers).toHaveLength(10);
  expect(invoices.detail[0][9]).toBe('Belum pernah');
  expect(toCsv(invoices).toString()).toContain('"=""0123"""');
  const invoiceSheet = new ExcelJS.Workbook();
  await invoiceSheet.xlsx.load(await toXlsx(invoices));
  expect(invoiceSheet.worksheets[0].getCell('J14').value).toBe(125);
  expect((await toPdf(invoices, company)).toString()).toContain('>0</td>');
});

test('the receivables table and export restore a posted return exactly once', () => {
  const page = invoicesView({
    precision: 2,
    isToday: true,
    rawInvoices: [
      {
        transactionNumber: 'FQ/011232130',
        originalAmount: 77389,
        returnedAmount: 9104.59,
        paidAmount: 0,
        remainingAmount: 68284.41,
      },
    ],
  });
  expect(page.data[0]).toMatchObject({ finalAmount: 68284.41, returnedAmount: 9104.59 });
  const report = buildReceivables('invoices', page, company, '2026-12-30', exportedAt);
  expect(report.detail[0].slice(6, 9)).toEqual([77389, 0, 68284.41]);
  expect(report.total).toBe(68284.41);
});
