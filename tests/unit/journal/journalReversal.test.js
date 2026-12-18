const { buildReversalDetails, reversalTypeFixes } = require('../../../src/modules/journal/journal.reversal');

const REVENUE = '5f0000000000000000000001';
const RETAINED = '5f0000000000000000000002';

describe('journal.reversal', () => {
  test('a reversal line swaps debit and credit and keeps the line type of a closing journal', () => {
    const closing = [
      { account: { _id: REVENUE }, description: 'Jurnal Penutup', debit: 1000, credit: 0, transactionType: 'CLOSING' },
      { account: RETAINED, description: 'Laba Ditahan', debit: 0, credit: 1000, transactionType: 'CLOSING' },
    ];
    expect(buildReversalDetails(closing, 14587)).toEqual([
      {
        account: REVENUE,
        transactionType: 'CLOSING',
        description: 'Pembalik jurnal #14587 - Jurnal Penutup',
        debit: 0,
        credit: 1000,
      },
      {
        account: RETAINED,
        transactionType: 'CLOSING',
        description: 'Pembalik jurnal #14587 - Laba Ditahan',
        debit: 1000,
        credit: 0,
      },
    ]);
  });

  test('a line without a type is reversed as DEFAULT', () => {
    expect(buildReversalDetails([{ account: REVENUE, description: 'x', debit: 5 }], 1)[0].transactionType).toBe('DEFAULT');
  });

  test('reversalTypeFixes pairs each stored reversal line with its original line', () => {
    const original = [
      { account: REVENUE, debit: 1000, credit: 0, transactionType: 'CLOSING' },
      { account: RETAINED, debit: 0, credit: 1000, transactionType: 'CLOSING' },
    ];
    const reversal = [
      { _id: 'r2', account: RETAINED, debit: 1000, credit: 0, transactionType: 'DEFAULT' },
      { _id: 'r1', account: REVENUE, debit: 0, credit: 1000 },
    ];
    expect(reversalTypeFixes(original, reversal)).toEqual([
      { id: 'r2', from: 'DEFAULT', to: 'CLOSING' },
      { id: 'r1', from: 'DEFAULT', to: 'CLOSING' },
    ]);
  });

  test('reversalTypeFixes leaves lines that already match or have no original', () => {
    const original = [{ account: REVENUE, debit: 1000, credit: 0, transactionType: 'DEFAULT' }];
    const reversal = [
      { _id: 'r1', account: REVENUE, debit: 0, credit: 1000, transactionType: 'DEFAULT' },
      { _id: 'r2', account: RETAINED, debit: 1000, credit: 0, transactionType: 'DEFAULT' },
    ];
    expect(reversalTypeFixes(original, reversal)).toEqual([]);
  });
});

test('preserves explicit equity classification when reversing debit and credit', () => {
  const [line] = buildReversalDetails(
    [{ account: 'capital', description: 'Setoran', credit: 55, equityMovement: 'capital_contribution' }],
    1
  );
  expect(line).toMatchObject({ equityMovement: 'capital_contribution', debit: 55, credit: 0 });
});
test('a reversal retains the fund restriction of each individual posting', () => {
  const reversed = buildReversalDetails(
    [
      { account: 'income', credit: 4, isRestricted: true },
      { account: 'cash', debit: 4 },
    ],
    7
  );
  expect(reversed[0]).toMatchObject({ debit: 4, isRestricted: true });
  expect(reversed[1].isRestricted).toBeFalsy();
});
