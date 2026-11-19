const { itemsMissingAccounts, missingAccountsMessage } = require('../../../src/modules/sale/sale.accounts');

const line = (over = {}) => ({ amount: 100, taxAmount: 0, accountReceivable: 'ar', salesAccount: 'rev', ...over });

describe('itemsMissingAccounts', () => {
  test('lines with both accounts are fine', () => {
    expect(itemsMissingAccounts([line(), line()], {})).toEqual([]);
  });

  test('the default mapping fills what the line lacks', () => {
    expect(
      itemsMissingAccounts([line({ accountReceivable: null, salesAccount: undefined })], { receivable: 'a', revenue: 'b' })
    ).toEqual([]);
  });

  test('reports which account is missing on which line', () => {
    expect(itemsMissingAccounts([line(), line({ accountReceivable: null })], { revenue: 'b' })).toEqual([
      { index: 1, receivable: true, revenue: false },
    ]);
    expect(itemsMissingAccounts([line({ salesAccount: null })], { receivable: 'a' })).toEqual([
      { index: 0, receivable: false, revenue: true },
    ]);
  });

  test('a line worth nothing makes no journal, so it needs no accounts', () => {
    expect(itemsMissingAccounts([line({ amount: 0, taxAmount: 0, accountReceivable: null })], {})).toEqual([]);
  });
});

describe('missingAccountsMessage', () => {
  test('names the mappings to set', () => {
    const text = missingAccountsMessage([
      { index: 0, receivable: true, revenue: false },
      { index: 2, receivable: false, revenue: true },
    ]);
    expect(text).toContain('Piutang Usaha');
    expect(text).toContain('Pendapatan Penjualan');
    expect(text).toContain('baris 1');
    expect(text).toContain('baris 3');
  });
});
