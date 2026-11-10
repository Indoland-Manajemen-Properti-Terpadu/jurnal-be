const { buildTrialBalance, COLUMNS } = require('../../../src/modules/trialBalance/trialBalance.calc');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const map = (obj) => new Map(Object.entries(obj));

const accounts = [
  acc('cashHead', '1-10000', cat('KB', true), { subAccount: ['cash', 'bank'] }),
  acc('cash', '1-10001', cat('KB', true)),
  acc('bank', '1-10002', cat('KB', true)),
  acc('equity', '3-10001', cat('EKU', false)),
  acc('rev', '4-10001', cat('PDP', false)),
  acc('opex', '6-10001', cat('BOP', true)),
];
const openingById = map({
  cash: { debit: 1000, credit: 0 },
  bank: { debit: 500, credit: 0 },
  equity: { debit: 0, credit: 1500 },
});
const periodById = map({
  cash: { debit: 650, credit: 100 },
  bank: { debit: 0, credit: 50 },
  rev: { debit: 0, credit: 900 },
  opex: { debit: 400, credit: 0 },
});

describe('trialBalance.calc', () => {
  const result = buildTrialBalance({ accounts, openingById, periodById });
  const entry = (id) => result.entries.find((e) => e.account.id === id);

  test('lists accounts by number with the five column groups, debit and credit split by sign', () => {
    expect(result.entries.map((e) => e.account.accountNumber)).toEqual([
      '1-10000',
      '1-10001',
      '1-10002',
      '3-10001',
      '4-10001',
      '6-10001',
    ]);
    expect(entry('cash').opening).toEqual({ debit: 1000, credit: null });
    expect(entry('cash').movement).toEqual({ debit: 550, credit: null }); // 650 - 100 net
    expect(entry('cash').closing).toEqual({ debit: 1550, credit: null });
    expect(entry('equity').opening).toEqual({ debit: null, credit: 1500 });
  });

  test('a head account shows the roll up of its sub accounts', () => {
    expect(entry('cashHead').account.isHead).toBe(true);
    expect(entry('cashHead').opening).toEqual({ debit: 1500, credit: null });
    expect(entry('cashHead').closing).toEqual({ debit: 2000, credit: null }); // 1550 + 450
  });

  test('closing balance goes to profit & loss for p&l categories, balance sheet for the others', () => {
    expect(entry('rev').profitLoss).toEqual({ debit: null, credit: 900 });
    expect(entry('rev').balanceSheet).toBeNull();
    expect(entry('cash').balanceSheet).toEqual({ debit: 1550, credit: null });
    expect(entry('cash').profitLoss).toBeNull();
  });

  test('totals count every posting once (heads are not added) and the balancing row carries the profit', () => {
    expect(result.totals.opening).toEqual({ debit: 1500, credit: 1500 });
    expect(result.totals.closing).toEqual({ debit: 2000 + 400, credit: 1500 + 900 });
    expect(result.totals.profitLoss).toEqual({ debit: 400, credit: 900 });
    expect(result.profit).toBe(500);
    expect(result.balancing.profitLoss).toEqual({ debit: 500, credit: 0 });
    expect(result.balancing.balanceSheet).toEqual({ debit: 0, credit: 500 });
    // with the balancing amounts both column groups balance
    const lrDebit = result.totals.profitLoss.debit + result.balancing.profitLoss.debit;
    const lrCredit = result.totals.profitLoss.credit + result.balancing.profitLoss.credit;
    expect(lrDebit).toBe(lrCredit);
    const nrDebit = result.totals.balanceSheet.debit + result.balancing.balanceSheet.debit;
    const nrCredit = result.totals.balanceSheet.credit + result.balancing.balanceSheet.credit;
    expect(nrDebit).toBe(nrCredit);
  });

  test('accountIds keeps the account and, for a head, its sub accounts; totals follow the selection', () => {
    const filtered = buildTrialBalance({ accounts, openingById, periodById, accountIds: ['cashHead'] });
    expect(filtered.entries.map((e) => e.account.id)).toEqual(['cashHead', 'cash', 'bank']);
    expect(filtered.totals.opening).toEqual({ debit: 1500, credit: 0 });
  });

  test('every column group is present', () => {
    expect(Object.keys(entry('cash'))).toEqual(expect.arrayContaining(COLUMNS));
  });

  test('rows show only the side with an amount; zero shows on the normal side, movement stays empty', () => {
    expect(entry('equity').movement).toEqual({ debit: null, credit: null });
    expect(entry('equity').closing).toEqual({ debit: null, credit: 1500 });
    expect(entry('opex').opening).toEqual({ debit: 0, credit: null }); // expense without opening balance
    expect(entry('rev').opening).toEqual({ debit: null, credit: 0 }); // revenue without opening balance
  });
});
