const { ORDER_STATUS: S, ORDER_ACTION: A } = require('../../../src/modules/saleOrder/saleOrder.constant');
const {
  assertTransition,
  summarize,
  statusFromProgress,
  planInvoice,
  withProgress,
  remainingQty,
  buildInvoiceList,
} = require('../../../src/modules/saleOrder/saleOrder.logic');

const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code || e.message;
  }
  return null;
};

describe('invoicing an order', () => {
  test('only a CONFIRMED or PARTIALLY_INVOICED order can be invoiced', () => {
    const allowed = Object.values(S).filter((status) => codeOf(() => assertTransition({ status }, A.INVOICE)) === null);
    expect(allowed).toEqual([S.CONFIRMED, S.PARTIALLY_INVOICED]);
  });

  test('a refused invoice has code INVALID_STATUS', () => {
    expect(codeOf(() => assertTransition({ status: S.COMPLETED }, A.INVOICE))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.WAITING_CONFIRMATION }, A.INVOICE))).toBe('INVALID_STATUS');
  });

  test('a COMPLETED or PARTIALLY_INVOICED order can no longer be changed, cancelled or deleted', () => {
    [S.COMPLETED, S.PARTIALLY_INVOICED].forEach((status) => {
      [A.UPDATE, A.SEND, A.CONFIRM, A.CANCEL, A.DELETE].forEach((action) => {
        expect(codeOf(() => assertTransition({ status }, action))).toBe('INVALID_STATUS');
      });
    });
  });

  test('an invoiced order counts under "Sudah difakturkan" and the Selesai tab', () => {
    const s = summarize([
      { status: S.COMPLETED, total: 250 },
      { status: S.CONFIRMED, total: 100 },
    ]);
    expect(s.invoiced).toEqual({ amount: 250, count: 1 });
    expect(s.ready).toEqual({ amount: 100, count: 1 });
    expect(s.counts).toEqual({ running: 1, finished: 1, cancelled: 0 });
  });

  test('a partly invoiced order is still running and has its own total', () => {
    const s = summarize([{ status: S.PARTIALLY_INVOICED, total: 80 }]);
    expect(s.partial).toEqual({ amount: 80, count: 1 });
    expect(s.counts).toEqual({ running: 1, finished: 0, cancelled: 0 });
  });
});

describe('invoicing an order in parts', () => {
  const items = [
    { id: 'a', description: 'Servis AC', quantity: 4, invoicedQty: 0 },
    { id: 'b', description: 'Freon', quantity: 2, invoicedQty: 0 },
  ];

  test('status follows what is invoiced', () => {
    expect(statusFromProgress(items)).toBe(S.CONFIRMED);
    expect(statusFromProgress([{ ...items[0], invoicedQty: 1 }, items[1]])).toBe(S.PARTIALLY_INVOICED);
    expect(statusFromProgress([{ ...items[0], invoicedQty: 4 }, items[1]])).toBe(S.PARTIALLY_INVOICED);
    expect(
      statusFromProgress([
        { ...items[0], invoicedQty: 4 },
        { ...items[1], invoicedQty: 2 },
      ])
    ).toBe(S.COMPLETED);
  });

  test('decimal quantities do not leave a ghost remainder', () => {
    const line = { quantity: 0.3, invoicedQty: 0.1 + 0.2 };
    expect(remainingQty(line)).toBe(0);
    expect(statusFromProgress([line])).toBe(S.COMPLETED);
  });

  test('lines show invoicedQty and remainingQty', () => {
    expect(withProgress([{ quantity: 4, invoicedQty: 1 }, { quantity: 2 }])).toEqual([
      { quantity: 4, invoicedQty: 1, remainingQty: 3 },
      { quantity: 2, invoicedQty: 0, remainingQty: 2 },
    ]);
  });

  test('an invoice line takes its quantity from the order line it bills', () => {
    expect(
      planInvoice(items, [
        { saleOrderItem: 'a', quantity: 1 },
        { saleOrderItem: 'a', quantity: 2 },
      ])
    ).toEqual([{ item: 'a', quantity: 3 }]);
  });

  test('more than what is left is refused with the remainder in the message', () => {
    const partly = [{ ...items[0], invoicedQty: 3 }, items[1]];
    expect(() => planInvoice(partly, [{ saleOrderItem: 'a', quantity: 2 }])).toThrow(/sisa 1/);
    expect(codeOf(() => planInvoice(partly, [{ saleOrderItem: 'a', quantity: 2 }]))).toBe('OVER_REMAINING');
  });

  test('a line from another order is refused', () => {
    expect(codeOf(() => planInvoice(items, [{ saleOrderItem: 'zzz', quantity: 1 }]))).toBe('UNKNOWN_ITEM');
  });

  test('an invoice without order lines bills everything that is left; nothing left is refused', () => {
    const partly = [
      { ...items[0], invoicedQty: 3 },
      { ...items[1], invoicedQty: 2 },
    ];
    expect(planInvoice(partly, [{ quantity: 9 }])).toEqual([{ item: 'a', quantity: 1 }]);
    const done = [
      { ...items[0], invoicedQty: 4 },
      { ...items[1], invoicedQty: 2 },
    ];
    expect(codeOf(() => planInvoice(done, [{ quantity: 1 }]))).toBe('NOTHING_LEFT');
  });
});

describe('invoices of an order', () => {
  const rows = [
    { _id: 'i1', transactionNumber: 'INV-1', transactionDate: '2026-11-20', status: 'SENT', finalAmount: 1500 },
    {
      _id: 'i2',
      transactionNumber: 'INV-2',
      transactionDate: '2026-11-21',
      status: 'PAID',
      finalAmount: 3000,
      returnedAmount: 500,
    },
  ];
  const order = {
    total: 5000,
    precision: 2,
    invoices: [
      { sale: 'i1', items: [{ item: 'a', quantity: 1 }] },
      { sale: 'i2', items: [{ item: 'a', quantity: 3 }] },
    ],
  };

  test('lists each invoice with its amount and sums what is invoiced and left', () => {
    const result = buildInvoiceList(order, rows);
    expect(result.invoices.map((i) => [i.sale.transactionNumber, i.amount])).toEqual([
      ['INV-1', 1500],
      ['INV-2', 3500],
    ]);
    expect(result.invoicedAmount).toBe(5000);
    expect(result.remainingAmount).toBe(0);
  });

  test('the left value is what the invoices have not billed, never negative', () => {
    expect(buildInvoiceList({ ...order, invoices: [order.invoices[0]] }, rows).remainingAmount).toBe(3500);
    expect(buildInvoiceList({ ...order, total: 4000 }, rows).remainingAmount).toBe(0);
  });

  test('uses the net order amount when line tax is deducted', () => {
    expect(buildInvoiceList({ ...order, finalAmount: 4750, invoices: [order.invoices[0]] }, rows).remainingAmount).toBe(
      3250
    );
  });

  test('an order without invoices has all of its value left', () => {
    expect(buildInvoiceList({ total: 5000, precision: 2 }, [])).toEqual({
      invoices: [],
      invoicedAmount: 0,
      remainingAmount: 5000,
    });
  });

  test('a missing invoice keeps its id and no amount', () => {
    const result = buildInvoiceList(order, [rows[0]]);
    expect(result.invoices[1]).toMatchObject({ sale: { id: 'i2', transactionNumber: null }, amount: null });
    expect(result.invoicedAmount).toBe(1500);
  });
});
