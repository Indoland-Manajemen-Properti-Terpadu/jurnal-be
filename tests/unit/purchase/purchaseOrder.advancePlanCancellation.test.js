const {
  withoutAdvanceLines,
  withoutAdvanceTerm,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.advancePlanCancellation');
const { SCHEDULE_KIND } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');

const line = (id, requestItem, kind, quantity, unitPrice, percent) => ({
  _id: id,
  requestItem,
  description: kind === SCHEDULE_KIND.ADVANCE ? 'Barang — Uang muka 30%' : 'Barang',
  quantity,
  unitPrice,
  schedule: { kind, percent, seq: kind === SCHEDULE_KIND.ADVANCE ? 0 : 1, of: 1 },
  taxRate: 11,
});

describe('cancelling an unbilled DP plan', () => {
  test('moves a 30% DP to the physical line without changing the PO total', () => {
    const before = [
      line('dp', 'item-1', SCHEDULE_KIND.ADVANCE, 1, 600000, 30),
      line('goods', 'item-1', SCHEDULE_KIND.FULL, 1, 1400000, 70),
    ];
    const original = calculatePurchaseTotals({ items: before }, 2);
    const after = withoutAdvanceLines(before, 2);
    const priced = calculatePurchaseTotals({ items: after }, 2);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ _id: 'goods', unitPrice: 2000000, schedule: { kind: 'FULL', percent: 100 } });
    expect(priced.total).toBe(original.total);
    expect(before[1].unitPrice).toBe(1400000);
  });

  test('redistributes DP to two instalments while keeping their ratio', () => {
    const before = [
      line('dp', 'item-1', SCHEDULE_KIND.ADVANCE, 1, 200000, 20),
      { ...line('t1', 'item-1', SCHEDULE_KIND.TERM, 1, 240000, 24), description: 'Jasa — Termin 1 dari 2 · 24%' },
      { ...line('t2', 'item-1', SCHEDULE_KIND.TERM, 1, 560000, 56), description: 'Jasa — Termin 2 dari 2 · 56%' },
    ];
    const after = withoutAdvanceLines(before);
    expect(after.map((item) => item.unitPrice)).toEqual([300000, 700000]);
    expect(after.map((item) => item.schedule.percent)).toEqual([30, 70]);
    expect(after.map((item) => item.description)).toEqual(['Jasa — Termin 1 dari 2 · 30%', 'Jasa — Termin 2 dari 2 · 70%']);
  });

  test('restores a 100% CBD line when its physical remainder was zero', () => {
    const after = withoutAdvanceLines([
      line('dp', 'item-1', SCHEDULE_KIND.ADVANCE, 1, 1000000, 100),
      line('goods', 'item-1', SCHEDULE_KIND.FULL, 2, 0, 0),
    ]);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ _id: 'goods', quantity: 2, unitPrice: 500000, schedule: { percent: 100 } });
  });

  test('uses the site precision when moving the DP share', () => {
    const after = withoutAdvanceLines(
      [
        line('dp', 'item-1', SCHEDULE_KIND.ADVANCE, 1, 0.3333, 33.33),
        line('goods', 'item-1', SCHEDULE_KIND.FULL, 1, 0.6667, 66.67),
      ],
      4
    );
    expect(after[0].unitPrice).toBe(1);
  });

  test('removes advance metadata while retaining later due dates and retention', () => {
    const term = {
      name: 'DP + pelunasan',
      advanceType: 'partial',
      advancePercent: 30,
      billingSplit: 'single',
      dueDays: 14,
      hasRetention: true,
    };
    expect(withoutAdvanceTerm(term)).toMatchObject({
      name: 'Pembayaran di akhir',
      advanceType: 'none',
      advancePercent: 0,
      dueDays: 14,
      hasRetention: true,
    });
    expect(term.advancePercent).toBe(30);
  });
});
