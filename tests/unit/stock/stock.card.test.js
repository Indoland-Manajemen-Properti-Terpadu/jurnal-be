const { buildCard } = require('../../../src/modules/stock/stock.card');

const m = (day, type, quantity, value, runningQty, runningValue) => ({
  movementDate: new Date(`2026-${day}T05:00:00Z`),
  type,
  quantity,
  value,
  runningQty,
  runningValue,
});

describe('buildCard', () => {
  const movements = [
    m('01-05', 'OPENING', 40, 2240000, 40, 2240000),
    m('07-08', 'RECEIPT', 40, 2240000, 80, 4480000),
    m('11-02', 'TRANSFER_OUT', -10, -560000, 70, 3920000),
    m('11-02', 'TRANSFER_IN', 10, 560000, 10, 560000),
  ];

  it('all warehouses: running sums, opening before the period, transfers not counted in the totals', () => {
    const card = buildCard(movements, { from: new Date('2026-07-01T00:00:00Z') });
    expect(card.opening).toEqual({ quantity: 40, value: 2240000 });
    expect(card.totalIn).toBe(40);
    expect(card.totalOut).toBe(0);
    expect(card.rows.map((r) => r.balanceQty)).toEqual([80, 70, 80]);
    expect(card.closing.quantity).toBe(80);
  });

  it('one warehouse: its own running balance, transfers counted', () => {
    const card = buildCard(movements, { warehouse: 'w2' });
    expect(card.rows[3].balanceQty).toBe(10);
    expect(card.totalIn).toBe(90);
    expect(card.totalOut).toBe(10);
  });

  it('keeps the closing balance of the opening when nothing moved in the period', () => {
    const card = buildCard(movements, { from: new Date('2026-12-01T00:00:00Z') });
    expect(card.rows).toHaveLength(0);
    expect(card.closing.quantity).toBe(80);
  });
});
