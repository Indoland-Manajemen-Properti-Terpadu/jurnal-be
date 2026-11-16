const {
  computeRunningBalances,
  balanceAfterJournal,
  applyLinesToAmount,
} = require('../../../src/modules/journal/journal.balance');
const { createJournal } = require('../../../src/modules/journal/journal.validations');

const bank = { category: { isDebit: true }, isContra: false };
const liability = { category: { isDebit: false }, isContra: false };

let seq = 0;
const posting = (transactionDate, debit, credit, createdAt) => {
  seq += 1;
  return {
    _id: `d${String(seq).padStart(3, '0')}`,
    transactionDate: new Date(transactionDate),
    createdAt: new Date(createdAt || `2026-11-16T00:00:${String(seq).padStart(2, '0')}Z`),
    debit,
    credit,
  };
};

describe('computeRunningBalances (Saldo Berjalan, tester notes)', () => {
  test('orders by transaction date, not insert order: a far-future posting comes last', () => {
    const p1 = posting('2026-11-01', 10000, 0);
    const future = posting('2099-01-01', 5000, 0); // saved before p2
    const p2 = posting('2026-11-10', 0, 2000);
    const running = computeRunningBalances([p1, future, p2], bank);
    expect(running.get(p1._id).balance).toBe(10000);
    expect(running.get(p2._id).balance).toBe(8000);
    expect(running.get(future._id).balance).toBe(13000);
  });

  test('a journal posting debit and credit to the same account leaves the balance unchanged', () => {
    const opening = posting('2026-11-01', 36000.3, 0);
    const dr = posting('2026-11-05', 1000, 0, '2026-11-16T01:00:00Z');
    const cr = posting('2026-11-05', 0, 1000, '2026-11-16T01:00:00Z');
    const running = computeRunningBalances([opening, dr, cr], bank);
    expect(balanceAfterJournal([dr._id, cr._id], running)).toBeCloseTo(36000.3);
  });

  test('a void and its reversal cancel out instead of moving the balance three times', () => {
    const opening = posting('2026-11-01', 35000.3, 0);
    const original = posting('2026-11-05', 1000, 0);
    const reversal = posting('2026-11-05', 0, 1000);
    const running = computeRunningBalances([opening, original, reversal], bank);
    expect(balanceAfterJournal([original._id], running)).toBeCloseTo(36000.3);
    expect(balanceAfterJournal([reversal._id], running)).toBeCloseTo(35000.3);
  });

  test('follows the normal balance side of the account', () => {
    const p = posting('2026-11-01', 0, 500);
    expect(computeRunningBalances([p], liability).get(p._id).balance).toBe(500);
  });

  test('a journal without postings on the account shows 0', () => {
    expect(balanceAfterJournal(['missing'], new Map())).toBe(0);
  });
});

describe('applyLinesToAmount (stored account amount)', () => {
  test('applies every line on the same account instead of keeping only the last one', () => {
    const { total, balances } = applyLinesToAmount(
      [
        { debit: 1000, credit: 0 },
        { debit: 0, credit: 1000 },
      ],
      bank,
      35000
    );
    expect(total).toBe(0);
    expect(balances).toEqual([36000, 35000]);
  });

  test('sums several lines on one account (e.g. a sale with two items to one income account)', () => {
    const { total, balances } = applyLinesToAmount(
      [
        { debit: 0, credit: 300 },
        { debit: 0, credit: 200 },
      ],
      liability,
      0
    );
    expect(total).toBe(500);
    expect(balances).toEqual([300, 500]);
  });
});

describe('createJournal transactionType', () => {
  const body = (transactionType) => ({
    transactionDate: new Date().toISOString().slice(0, 10),
    transactionType,
    transactionDetail: [
      { account: '5f0000000000000000000001', debit: 1000, credit: 0 },
      { account: '5f0000000000000000000002', debit: 0, credit: 1000 },
    ],
  });

  test.each(['DEFAULT', 'TRANSFER_MONEY', 'RECEIVE_MONEY', 'SEND_MONEY'])('accepts %s', (type) => {
    expect(createJournal.body.validate(body(type)).error).toBeUndefined();
  });

  test('is optional', () => {
    expect(createJournal.body.validate(body(undefined)).error).toBeUndefined();
  });

  test.each(['OPENING_BALANCE', 'CLOSING', 'EXPENSE'])('rejects the system type %s', (type) => {
    expect(createJournal.body.validate(body(type)).error).toBeDefined();
  });
});
