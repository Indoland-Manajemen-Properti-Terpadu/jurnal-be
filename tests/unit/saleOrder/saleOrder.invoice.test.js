const { ORDER_STATUS: S, ORDER_ACTION: A } = require('../../../src/modules/saleOrder/saleOrder.constant');
const { assertTransition, summarize } = require('../../../src/modules/saleOrder/saleOrder.logic');

const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code || e.message;
  }
  return null;
};

describe('invoicing an order', () => {
  test('only a CONFIRMED order can be invoiced', () => {
    const allowed = Object.values(S).filter((status) => codeOf(() => assertTransition({ status }, A.INVOICE)) === null);
    expect(allowed).toEqual([S.CONFIRMED]);
  });

  test('a refused invoice has code INVALID_STATUS', () => {
    expect(codeOf(() => assertTransition({ status: S.COMPLETED }, A.INVOICE))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.WAITING_CONFIRMATION }, A.INVOICE))).toBe('INVALID_STATUS');
  });

  test('a COMPLETED (invoiced) order can no longer be changed, cancelled or deleted', () => {
    [A.UPDATE, A.SEND, A.CONFIRM, A.CANCEL, A.DELETE].forEach((action) => {
      expect(codeOf(() => assertTransition({ status: S.COMPLETED }, action))).toBe('INVALID_STATUS');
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
});
