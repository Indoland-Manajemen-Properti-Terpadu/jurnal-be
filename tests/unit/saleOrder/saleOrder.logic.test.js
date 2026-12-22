const { ORDER_STATUS: S, ORDER_ACTION: A } = require('../../../src/modules/saleOrder/saleOrder.constant');
const {
  assertTransition,
  tabFilter,
  summarize,
  summarizeGroups,
} = require('../../../src/modules/saleOrder/saleOrder.logic');

const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code || e.message;
  }
  return null;
};
const allowed = (action) => Object.values(S).filter((status) => codeOf(() => assertTransition({ status }, action)) === null);

describe('saleOrder.logic', () => {
  describe('assertTransition', () => {
    test('update allowed in DRAFT WAITING_CONFIRMATION CONFIRMED only', () => {
      expect(allowed(A.UPDATE)).toEqual([S.DRAFT, S.WAITING_CONFIRMATION, S.CONFIRMED]);
    });

    test('send only from DRAFT', () => {
      expect(allowed(A.SEND)).toEqual([S.DRAFT]);
    });

    test('confirm only from WAITING_CONFIRMATION', () => {
      expect(allowed(A.CONFIRM)).toEqual([S.WAITING_CONFIRMATION]);
    });

    test('cancel from WAITING_CONFIRMATION and CONFIRMED but not DRAFT or COMPLETED', () => {
      expect(allowed(A.CANCEL)).toEqual([S.WAITING_CONFIRMATION, S.CONFIRMED]);
    });

    test('delete only from DRAFT', () => {
      expect(allowed(A.DELETE)).toEqual([S.DRAFT]);
    });

    test('a refused transition has code INVALID_STATUS', () => {
      expect(codeOf(() => assertTransition({ status: S.COMPLETED }, A.UPDATE))).toBe('INVALID_STATUS');
    });
  });

  describe('tabFilter', () => {
    test('running contains the open statuses and the partly invoiced one', () => {
      expect(tabFilter('running')).toEqual({
        status: { $in: [S.DRAFT, S.WAITING_CONFIRMATION, S.CONFIRMED, S.PARTIALLY_INVOICED] },
      });
    });

    test('finished is COMPLETED and cancelled is CANCELLED', () => {
      expect(tabFilter('finished')).toEqual({ status: S.COMPLETED });
      expect(tabFilter('cancelled')).toEqual({ status: S.CANCELLED });
    });

    test('unknown tab throws', () => {
      expect(() => tabFilter('nope')).toThrow();
    });
  });

  describe('summarize', () => {
    const row = (status, total) => ({ status, total });

    test('splits amounts and counts by status', () => {
      const s = summarize([
        row(S.DRAFT, 1),
        row(S.WAITING_CONFIRMATION, 10),
        row(S.WAITING_CONFIRMATION, 20),
        row(S.CONFIRMED, 100),
        row(S.COMPLETED, 1000),
        row(S.CANCELLED, 5),
      ]);
      expect(s.awaiting).toEqual({ amount: 30, count: 2 });
      expect(s.ready).toEqual({ amount: 100, count: 1 });
      expect(s.invoiced).toEqual({ amount: 1000, count: 1 });
      expect(s.counts).toEqual({ running: 4, finished: 1, cancelled: 1 });
    });

    test('is all zero for no orders', () => {
      expect(summarize([])).toEqual({
        awaiting: { amount: 0, count: 0 },
        ready: { amount: 0, count: 0 },
        partial: { amount: 0, count: 0 },
        invoiced: { amount: 0, count: 0 },
        counts: { running: 0, finished: 0, cancelled: 0 },
      });
    });

    test('grouped database totals preserve the same KPI values', () => {
      const rows = [
        { status: S.DRAFT, total: 1 },
        { status: S.WAITING_CONFIRMATION, total: 10 },
        { status: S.WAITING_CONFIRMATION, finalAmount: 20, total: 200 },
        { status: S.CONFIRMED, total: 100 },
        { status: S.PARTIALLY_INVOICED, total: 80 },
        { status: S.COMPLETED, total: 1000 },
        { status: S.CANCELLED, total: 5 },
      ];
      const groups = [
        ...rows
          .reduce((result, entry) => {
            const group = result.get(entry.status) || { _id: entry.status, count: 0, amount: 0 };
            group.count += 1;
            group.amount += entry.finalAmount ?? entry.total;
            result.set(entry.status, group);
            return result;
          }, new Map())
          .values(),
      ];

      expect(summarizeGroups(groups)).toEqual(summarize(rows));
    });
  });
});
