/* The same saved cells are checked according to their declared data type. */
/* eslint-disable jest/no-conditional-expect */
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn(async () => Buffer.from('pdf')) }));

const ExcelJS = require('exceljs');
const { parse } = require('csv');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');
const { buildPurchaseList, voucherAmountOf, paymentAmounts } = require('../../../src/modules/purchase/purchase.list.calc');
const { toXlsx, toCsv, toHtml, toPdf } = require('../../../src/modules/purchase/purchase.list.export');
const { receiptQuantityFields } = require('../../../src/modules/goodsReceipt/goodsReceipt.quantities');
const { buildReceiptHtml } = require('../../../src/modules/goodsReceipt/goodsReceipt.pdf');

const company = { name: 'Demo Site', address: 'Alamat perusahaan, Kota, Kode Pos' };
const exportedAt = new Date('2026-12-20T18:00:00Z');
const vendorA = { id: 'vendor-a', displayName: 'Vendor A' };
const vendorB = { id: 'vendor-b', displayName: 'Vendor B' };
const base = {
  id: 'request-a',
  transactionNumber: 'DOC/2026/11/0001',
  transactionDate: '2026-11-03',
  vendor: vendorA,
  statusLabel: 'Selesai',
};
const fixtures = {
  requests: {
    ...base,
    requesterInfo: { name: 'Budi' },
    purpose: '=Kebutuhan <kantor>',
    requiredDate: '2026-11-10',
    procurement: { route: 'BIDDING' },
    status: 'COMPLETED',
  },
  orders: {
    ...base,
    expectedDate: '2026-11-09',
    termSnapshot: { name: 'Net 30' },
    total: 1234.5678,
    payableAmount: 400.1234,
  },
  receipts: {
    ...base,
    deliveryNote: 'SJ-001',
    purchaseOrderRef: { transactionNumber: 'PO/2026/11/0001' },
    items: [
      { unit: { name: 'pcs' }, receivedQty: 100, rejectedQty: 2 },
      { unit: { name: 'rim' }, receivedQty: 10, rejectedQty: 1 },
    ],
  },
  bills: {
    ...base,
    vendorInvoiceNumber: 'INV-VENDOR-REFERENSI-SANGAT-PANJANG-2026-123456789',
    dueDate: '2026-12-03',
    finalAmount: 1234.5678,
    paidAmount: 500.1234,
    remainingAmount: 734.4444,
    displayStatusLabel: 'Belum dibayar',
  },
  payments: {
    ...base,
    status: 'PROCESSED',
    kind: 'SETTLEMENT',
    vendors: [vendorA, vendorB],
    amount: 1000.1234,
    paymentSchedule: '2026-11-10',
  },
};
const csvRows = (buffer) =>
  new Promise((resolve, reject) =>
    parse(buffer, { bom: true, relax_column_count: true }, (error, rows) => (error ? reject(error) : resolve(rows)))
  );

describe('purchase list export parity', () => {
  test.each(Object.keys(fixtures))(
    '%s: XLSX, CSV and PDF share columns, dates, values, and totals at precision 3',
    async (kind) => {
      const report = buildPurchaseList(kind, [fixtures[kind]], { precision: 3, prices: true, exportedAt });
      const csv = await csvRows(await toCsv(report, company));
      const headAt = csv.findIndex((row) => row[0] === 'NOMOR');
      expect(csv[headAt]).toEqual(report.columns.map((c) => c.label));
      const expectedCsv = [...report.rows, ...report.foot].map((row) =>
        row.map((value) => (typeof value === 'string' && /^[\s]*[=+\-@]/.test(value) ? `'${value}` : String(value)))
      );
      expect(csv.slice(headAt + 1, headAt + 1 + expectedCsv.length)).toEqual(expectedCsv);

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await toXlsx(report, company));
      const sheet = workbook.worksheets[0];
      expect(sheet.getRow(12).values.slice(2)).toEqual(report.columns.map((c) => c.label));
      [...report.rows, ...report.foot].forEach((row, i) =>
        row.forEach((value, j) => {
          const cell = sheet.getCell(i + 13, j + 2);
          if (report.columns[j].type === 'date' && value) expect(cell.value.toISOString().slice(0, 10)).toBe(value);
          else expect(cell.value ?? '').toEqual(value);
          if (report.columns[j].type === 'money') expect(cell.numFmt).toBe('"Rp "#,##0.000;-"Rp "#,##0.000');
        })
      );
      expect(sheet.pageSetup.printTitlesRow).toBe('12:12');
      expect(report.exportedAt).toBe('2026-12-21');
      expect(report.filename.endsWith('-2026-12-21')).toBe(true);

      const html = toHtml(report, company);
      expect(html).toContain(report.title);
      expect(html).toContain('thead { display:table-header-group; }');
      expect(html).toContain('overflow-wrap:anywhere');
      await toPdf(report, company);
      expect(htmlToPdf).toHaveBeenLastCalledWith(
        html,
        expect.objectContaining({
          landscape: true,
          headerTemplate: expect.stringContaining('Pembelian'),
          footerTemplate: expect.stringContaining('21 Des 2026'),
        })
      );
    }
  );

  test('sums unrounded amounts before rounding the displayed total', () => {
    const docs = [1, 2, 3].map((n) => ({ ...fixtures.orders, transactionNumber: `PO-${n}`, total: 0.0006 }));
    const report = buildPurchaseList('orders', docs, { precision: 3, prices: true, exportedAt });
    expect(report.rows.map((row) => row[6])).toEqual([0.001, 0.001, 0.001]);
    expect(report.foot[0][6]).toBe(0.002);
  });

  test('warehouse export omits monetary columns, values, and monetary headline in every format', async () => {
    const report = buildPurchaseList('orders', [fixtures.orders], { precision: 0, prices: false, exportedAt });
    expect(report.columns).toHaveLength(6);
    expect(report.foot).toEqual([]);
    expect(report.meta.some(([label]) => label === 'TOTAL NILAI PESANAN')).toBe(false);
    expect((await toCsv(report, company)).toString()).not.toContain('1234');
    expect(toHtml(report, company)).not.toContain('1.234');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toXlsx(report, company));
    expect(workbook.worksheets[0].getRow(12).values.slice(2)).toEqual(report.columns.map((c) => c.label));
  });

  test('escapes HTML data and preserves long invoice numbers without truncation', async () => {
    expect(toHtml(buildPurchaseList('requests', [fixtures.requests], { exportedAt }), company)).toContain(
      '=Kebutuhan &lt;kantor&gt;'
    );
    expect((await toCsv(buildPurchaseList('requests', [fixtures.requests], { exportedAt }), company)).toString()).toContain(
      "'=Kebutuhan <kantor>"
    );
    expect(toHtml(buildPurchaseList('bills', [fixtures.bills], { exportedAt }), company)).toContain(
      fixtures.bills.vendorInvoiceNumber
    );
  });
});

describe('payment requests and actual voucher allocations', () => {
  const request = { ...fixtures.payments, amount: 1000 };
  const vouchers = [
    {
      id: 'pv-a',
      transactionNumber: 'PV-A',
      vendor: vendorA,
      status: 'PAID',
      totalAmount: 1400,
      paymentRequests: ['request-a', 'request-b'],
      items: [
        { paymentRequest: 'request-a', amount: 400 },
        { paymentRequest: 'request-b', amount: 1000 },
      ],
    },
    {
      id: 'pv-b',
      transactionNumber: 'PV-B',
      vendor: vendorB,
      status: 'ISSUED',
      totalAmount: 600,
      items: [{ paymentRequest: 'request-a', amount: 600 }],
    },
  ];

  test('one PR row includes each vendor PV and counts only its paid allocation', () => {
    const report = buildPurchaseList(
      'payments',
      [request, { ...request, id: 'rejected', status: 'REJECTED', amount: 200 }],
      { precision: 0, exportedAt, vouchersByRequest: new Map([['request-a', vouchers]]) }
    );
    expect(report.rows).toHaveLength(2);
    expect(report.rows[0][6]).toBe('PV-A · Vendor A · Dibayar · Rp 400\nPV-B · Vendor B · Diterbitkan · Rp 600');
    expect(report.summary).toEqual({ requested: 1200, paid: 400, unpaid: 600, rejected: 200, cancelled: 0 });
    expect(report.foot.map((row) => [row[0], row[7]])).toEqual([
      ['Total pengajuan', 1200],
      ['Sudah dibayar', 400],
      ['Belum dibayar', 600],
      ['Pengajuan ditolak', 200],
    ]);
    expect(voucherAmountOf(request, vouchers[0])).toBe(400);
  });

  test('rejected and void PVs never count as paid; legacy paid PR without PV is supported', () => {
    expect(
      paymentAmounts(
        request,
        vouchers.map((v) => ({ ...v, status: 'VOID' }))
      ).paid
    ).toBe(0);
    expect(paymentAmounts({ ...request, status: 'PAID' }, []).paid).toBe(1000);
    expect(paymentAmounts({ ...request, status: 'PAID', paymentVoucher: 'missing' }, []).paid).toBe(0);
    expect(paymentAmounts({ ...request, status: 'PAID', items: [{ voucher: 'missing' }] }, []).paid).toBe(0);
    expect(paymentAmounts({ ...request, status: 'CANCELLED' }, []).unpaid).toBe(0);
  });

  test('all recipients are named when the stored vendors are unpopulated IDs', () => {
    const report = buildPurchaseList(
      'payments',
      [
        {
          ...request,
          vendors: ['vendor-a', 'vendor-b'],
          vendorTotals: [{ vendorName: 'Vendor A' }, { vendorName: 'Vendor B' }],
        },
      ],
      { exportedAt }
    );
    expect(report.rows[0][2]).toBe('Vendor A, Vendor B');
  });

  test('a stale voucher link cannot count allocations of another request', () => {
    expect(voucherAmountOf(request, { totalAmount: 900, items: [{ paymentRequest: 'another-request', amount: 900 }] })).toBe(
      0
    );
  });
});

describe('receipt quantities in list, detail and print', () => {
  test('groups 100 pcs / 10 rim and keeps rejected amounts separate', () => {
    const items = fixtures.receipts.items.map((item, i) => ({ ...item, purchaseOrderItem: `line-${i}` }));
    const orderLines = { 'line-0': { quantity: 102 }, 'line-1': { quantity: 11 } };
    const fields = receiptQuantityFields(items, orderLines);
    expect(fields.receivedQuantityLabel).toBe('100 pcs / 10 rim');
    expect(fields.rejectedQuantityLabel).toBe('2 pcs / 1 rim');
    expect(fields.orderedQuantityLabel).toBe('102 pcs / 11 rim');
    const html = buildReceiptHtml({ receipt: { ...base, kind: 'GOODS', items }, orderLines, precision: 3 });
    expect(html).toContain('Total (pcs)');
    expect(html).toContain('Total (rim)');
    expect(html).not.toContain('110');
  });
});
