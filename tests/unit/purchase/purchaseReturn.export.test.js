const { buildReturnDetail } = require('../../../src/modules/purchaseReturn/purchaseReturn.export.calc');
const { buildPurchaseList } = require('../../../src/modules/purchase/purchase.list.calc');

jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const { toHtml, toCsv } = require('../../../src/modules/purchase/purchase.list.export');

const sample = {
  transactionNumber: 'RB/2026/12/0001',
  transactionDate: '2026-12-28T00:00:00.000Z',
  vendor: { displayName: 'Vendor Uji' },
  billRef: { transactionNumber: 'FKT/1' },
  reason: 'Barang rusak',
  status: 'POSTED',
  settlement: 'DEDUCT',
  amount: 10.1234,
  discountAmount: 1.1111,
  taxAmount: 0.3456,
  finalAmount: 9.3579,
  items: [{ description: 'Barang A', quantity: 2, amount: 10.1234, discountAmount: 1.1111, taxAmount: 0.3456 }],
};

describe('purchase return exports', () => {
  test('detail totals use site precision in both PDF model and CSV', async () => {
    const report = buildReturnDetail(sample, { precision: 3, exportedAt: '2026-12-29T00:00:00Z' });
    expect(report.precision).toBe(3);
    expect(report.foot.at(-1)[3]).toBe(9.358);
    expect(toHtml(report)).toContain('9,358');
    expect((await toCsv(report)).toString()).toContain('9.358');
  });

  test('list keeps voided amount visible but excludes it from total', () => {
    const report = buildPurchaseList('returns', [sample, { ...sample, status: 'VOID', finalAmount: 100 }], {
      precision: 3,
    });
    const amountColumn = report.columns.findIndex((column) => column.label === 'NILAI RETUR');
    expect(report.rows[1][amountColumn]).toBe(100);
    expect(report.foot[0][amountColumn]).toBe(9.358);
    expect(toHtml(report)).toContain('28 Des 2026');
  });
});
