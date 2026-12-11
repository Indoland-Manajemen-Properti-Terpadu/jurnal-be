const { paymentStagesForLines, paymentStagesForOrder } = require('../../../src/modules/purchase/paymentStage');
const { planAdvanceApplications } = require('../../../src/modules/purchaseBill/purchaseBill.advanceApplication');
const { SCHEDULE_KIND } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

describe('purchase payment stages', () => {
  test('groups several order lines from the same term into one displayed stage', () => {
    const order = {
      _id: 'po-1',
      transactionNumber: 'SPK/2026/12/0001',
      termSnapshot: { periodUnit: 'quarterly' },
      items: [
        { _id: 'item-1', schedule: { kind: SCHEDULE_KIND.TERM, seq: 1, of: 2, percent: 40 } },
        { _id: 'item-2', schedule: { kind: SCHEDULE_KIND.TERM, seq: 1, of: 2, percent: 40 } },
        { _id: 'item-3', schedule: { kind: SCHEDULE_KIND.TERM, seq: 2, of: 2, percent: 60 } },
      ],
    };
    const orders = new Map([[order._id, order]]);

    const stages = paymentStagesForLines(
      [
        { purchaseOrder: order._id, purchaseOrderItem: 'item-1' },
        { purchaseOrder: order._id, purchaseOrderItem: 'item-2' },
      ],
      orders
    );

    expect(stages).toHaveLength(1);
    expect(stages[0]).toMatchObject({
      purchaseOrderNumber: 'SPK/2026/12/0001',
      kind: SCHEDULE_KIND.TERM,
      sequence: 1,
      sequenceCount: 2,
      label: 'Termin 1 dari 2',
      purchaseOrderItems: ['item-1', 'item-2'],
    });
  });

  test('labels recurring periods and exposes every stage on an order', () => {
    const order = {
      _id: 'spk-1',
      transactionNumber: 'SPK/2026/12/0002',
      termSnapshot: { periodUnit: 'quarterly' },
      items: [
        { _id: 'period-1', schedule: { kind: SCHEDULE_KIND.PERIOD, seq: 1, of: 2, periodFrom: '2026-01-01' } },
        { _id: 'period-2', schedule: { kind: SCHEDULE_KIND.PERIOD, seq: 2, of: 2, periodFrom: '2026-04-01' } },
      ],
    };

    expect(paymentStagesForOrder(order).map((stage) => stage.label)).toEqual([
      'Triwulanan ke-1 dari 2',
      'Triwulanan ke-2 dari 2',
    ]);
  });

  test('labels the balance row as Pelunasan when it follows a separate DP', () => {
    const order = {
      _id: 'po-2',
      transactionNumber: 'PO/2026/12/0003',
      items: [
        { _id: 'advance', schedule: { kind: SCHEDULE_KIND.ADVANCE, percent: 20 } },
        { _id: 'balance', schedule: { kind: SCHEDULE_KIND.FULL, percent: 80 } },
      ],
    };

    expect(paymentStagesForOrder(order).map((stage) => stage.label)).toEqual(['Uang muka', 'Pelunasan']);
  });
});

describe('preview and verification down-payment allocation plan', () => {
  const order = {
    _id: 'po-1',
    total: 1000,
    termSnapshot: { advanceOutsideInstallments: true },
    items: [{ _id: 'dp-line', schedule: { kind: SCHEDULE_KIND.ADVANCE } }],
  };

  test('allocates paid DPs in request order, capped by the invoice balance', () => {
    const bill = {
      items: [
        {
          purchaseOrder: 'po-1',
          purchaseOrderItem: 'dp-line',
          amount: 300,
          discountAmount: 0,
          taxAmount: 33,
        },
      ],
    };
    const requests = [
      { _id: 'dp-1', transactionNumber: 'PR/0001', amount: 200, advanceAppliedAmount: 0 },
      { _id: 'dp-2', transactionNumber: 'PR/0002', amount: 200, advanceAppliedAmount: 0 },
    ];

    const planned = planAdvanceApplications({ bill, order, requests, remainingAmount: 250, precision: 2 });

    expect(planned).toEqual([
      { request: requests[0], amount: 200 },
      { request: requests[1], amount: 50 },
    ]);
  });

  test('does not deduct paid DPs from later bills when the term keeps DP outside instalments', () => {
    const bill = {
      items: [
        {
          purchaseOrder: 'po-1',
          purchaseOrderItem: 'term-line',
          amount: 300,
          discountAmount: 0,
          taxAmount: 33,
        },
      ],
    };
    const requests = [{ _id: 'dp-1', amount: 200, advanceAppliedAmount: 0 }];
    const laterOrder = { ...order, items: [{ _id: 'term-line', schedule: { kind: SCHEDULE_KIND.TERM } }] };

    expect(planAdvanceApplications({ bill, order: laterOrder, requests, remainingAmount: 333, precision: 2 })).toEqual([]);
  });

  test('uses the configured money precision for DP allocation', () => {
    const precisionBill = {
      items: [
        {
          purchaseOrder: 'po-1',
          purchaseOrderItem: 'dp-line',
          amount: 1.234,
          discountAmount: 0,
          taxAmount: 0,
        },
      ],
    };
    const request = { _id: 'dp-3', amount: 1.234, advanceAppliedAmount: 0 };

    expect(
      planAdvanceApplications({ bill: precisionBill, order, requests: [request], remainingAmount: 1.234, precision: 3 })
    ).toEqual([{ request, amount: 1.234 }]);
  });
});
