const { toUnits, buildRows } = require('../../../src/modules/budget/budget.calc');
const { roundMoney } = require('../../../src/utils/money');

describe('budget calculations', () => {
  test('accepts site precision and rejects fractional cents or unsafe amounts', () => {
    expect(toUnits(123.45, 2)).toBe(1234500);
    expect(toUnits(123.4567, 4)).toBe(1234567);
    expect(toUnits(123.456, 2)).toBeNull();
    expect(toUnits('1e20', 4)).toBeNull();
  });

  test('compares revenue and expense in their correct directions', () => {
    const accounts = new Map([
      ['income', { name: 'Jasa', accountNumber: '4-1', category: { categoryID: 'PDP', isDebit: false } }],
      ['expense', { name: 'Iklan', accountNumber: '6-1', category: { categoryID: 'BOP', isDebit: true } }],
    ]);
    const totals = new Map([
      ['income:1', { debit: 0, credit: 90 }],
      ['expense:1', { debit: 85, credit: 0 }],
    ]);
    const rows = buildRows(
      [
        { account: 'income', month: 1, amountUnits: 1000000 },
        { account: 'expense', month: 1, amountUnits: 1000000 },
      ],
      accounts,
      totals,
      2,
      roundMoney
    );
    expect(rows[0]).toMatchObject({ actual: 90, variance: -10, warning: false });
    expect(rows[1]).toMatchObject({ actual: 85, variance: 15, warning: false });
  });

  test('treats a contra revenue account as a cost limit', () => {
    const accounts = new Map([
      ['returns', { name: 'Retur', accountNumber: '4-2', isContra: true, category: { categoryID: 'PDP', isDebit: false } }],
    ]);
    const totals = new Map([['returns:1', { debit: 120, credit: 0 }]]);
    const [row] = buildRows([{ account: 'returns', month: 1, amountUnits: 1000000 }], accounts, totals, 2, roundMoney);
    expect(row).toMatchObject({ actual: 120, variance: -20, warning: true });
  });
});
