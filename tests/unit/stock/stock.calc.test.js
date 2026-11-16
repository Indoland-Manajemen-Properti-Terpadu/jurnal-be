const calc = require('../../../src/modules/stock/stock.calc');
const { STOCK_ERROR } = require('../../../src/modules/stock/stock.constant');

const empty = { quantity: 0, value: 0 };

describe('receive', () => {
  test('first receipt sets quantity, value and average cost', () => {
    const { balance, movement } = calc.receive(empty, { quantity: 10, value: 1000 });
    expect(balance).toEqual({ quantity: 10, value: 1000, avgCost: 100 });
    expect(movement).toEqual({ quantity: 10, unitCost: 100, value: 1000 });
  });

  test('a later receipt at another price moves the average', () => {
    const first = calc.receive(empty, { quantity: 10, value: 1000 }).balance;
    const { balance } = calc.receive(first, { quantity: 10, value: 1400 });
    expect(balance).toEqual({ quantity: 20, value: 2400, avgCost: 120 });
  });

  test('refuses a zero or negative quantity and a negative value', () => {
    expect(() => calc.receive(empty, { quantity: 0, value: 10 })).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.INVALID_QUANTITY })
    );
    expect(() => calc.receive(empty, { quantity: 1, value: -1 })).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.NEGATIVE_VALUE })
    );
  });

  test('a free receipt (value 0) is allowed', () => {
    const { balance } = calc.receive({ quantity: 10, value: 1000 }, { quantity: 10, value: 0 });
    expect(balance).toEqual({ quantity: 20, value: 1000, avgCost: 50 });
  });
});

describe('issue', () => {
  test('takes out at the average cost, signed negative', () => {
    const { balance, movement } = calc.issue({ quantity: 20, value: 2400 }, 5);
    expect(movement).toEqual({ quantity: -5, unitCost: 120, value: -600 });
    expect(balance).toEqual({ quantity: 15, value: 1800, avgCost: 120 });
  });

  test('taking out everything takes exactly the whole value, with no rounding residue', () => {
    // 3 units for 100: 1 unit is 33.33, so three issues of 1 must still empty the value to 0
    let balance = { quantity: 3, value: 100 };
    const taken = [];
    for (let i = 0; i < 3; i += 1) {
      const result = calc.issue(balance, 1);
      taken.push(result.movement.value);
      balance = result.balance;
    }
    expect(balance).toEqual({ quantity: 0, value: 0, avgCost: 0 });
    expect(Math.round(taken.reduce((a, b) => a + b, 0) * 100) / 100).toBe(-100);
  });

  test('refuses more than is on hand: stock cannot go negative', () => {
    expect(() => calc.issue({ quantity: 5, value: 500 }, 5.0001)).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.INSUFFICIENT_STOCK })
    );
    expect(() => calc.issue(empty, 1)).toThrow(expect.objectContaining({ code: STOCK_ERROR.INSUFFICIENT_STOCK }));
  });

  test('refuses a zero or negative quantity', () => {
    expect(() => calc.issue({ quantity: 5, value: 500 }, 0)).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.INVALID_QUANTITY })
    );
    expect(() => calc.issue({ quantity: 5, value: 500 }, -1)).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.INVALID_QUANTITY })
    );
  });

  test('works with decimal quantities', () => {
    const { balance, movement } = calc.issue({ quantity: 2.5, value: 250 }, 0.5);
    expect(movement).toEqual({ quantity: -0.5, unitCost: 100, value: -50 });
    expect(balance).toEqual({ quantity: 2, value: 200, avgCost: 100 });
  });
});

describe('reverse', () => {
  test('undoing a sale gives back the original cost, not the current average', () => {
    const sold = calc.issue({ quantity: 10, value: 1000 }, 4); // cost 400
    // meanwhile a dearer receipt moved the average
    const later = calc.receive(sold.balance, { quantity: 10, value: 2000 }).balance;
    const { balance, movement } = calc.reverse(later, sold.movement);
    expect(movement).toEqual({ quantity: 4, value: 400, unitCost: 100 });
    expect(balance).toEqual({ quantity: 20, value: 3000, avgCost: 150 });
  });

  test('undoing a receipt takes out the same quantity and value', () => {
    const received = calc.receive({ quantity: 5, value: 500 }, { quantity: 5, value: 600 });
    const { balance } = calc.reverse(received.balance, received.movement);
    expect(balance).toEqual({ quantity: 5, value: 500, avgCost: 100 });
  });

  test('undoing a receipt whose stock was used is refused', () => {
    const received = calc.receive(empty, { quantity: 10, value: 1000 });
    const used = calc.issue(received.balance, 6).balance;
    expect(() => calc.reverse(used, received.movement)).toThrow(
      expect.objectContaining({ code: STOCK_ERROR.INSUFFICIENT_STOCK })
    );
  });
});

describe('isBackdated', () => {
  test('refuses an earlier day, allows the same day and later, and needs no last date', () => {
    expect(calc.isBackdated('2026-11-01', '2026-11-02')).toBe(true);
    expect(calc.isBackdated('2026-11-02T00:00:00Z', '2026-11-02T15:30:00Z')).toBe(false);
    expect(calc.isBackdated('2026-11-03', '2026-11-02')).toBe(false);
    expect(calc.isBackdated('2026-11-01', null)).toBe(false);
  });
});

describe('invariant', () => {
  test('after any sequence, quantity and value never go below zero and value follows the movements', () => {
    let balance = empty;
    let valueSum = 0;
    const steps = [
      ['in', 7, 700.33],
      ['out', 2],
      ['in', 3.5, 400],
      ['out', 4.25],
      ['out', 4.25],
    ];
    steps.forEach(([kind, qty, value]) => {
      const result = kind === 'in' ? calc.receive(balance, { quantity: qty, value }) : calc.issue(balance, qty);
      balance = result.balance;
      valueSum = Math.round((valueSum + result.movement.value) * 100) / 100;
      expect(balance.quantity).toBeGreaterThanOrEqual(0);
      expect(balance.value).toBeGreaterThanOrEqual(0);
      expect(balance.value).toBe(valueSum);
    });
    expect(balance.quantity).toBe(0);
    expect(balance.value).toBe(0);
  });
});
