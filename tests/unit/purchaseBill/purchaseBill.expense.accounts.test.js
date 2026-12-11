const {
  isExpenseAccountSelectable,
  resolveExpensePayableAccountId,
} = require('../../../src/modules/purchaseBill/purchaseBill.expense');

describe('isExpenseAccountSelectable', () => {
  const account = (overrides = {}) => ({
    name: 'Biaya operasional',
    accountNumber: '6-10001',
    isArchived: false,
    isHead: false,
    ...overrides,
  });

  test('allows postable detail accounts in groups 5 and 6', () => {
    expect(isExpenseAccountSelectable(account({ accountNumber: '5-10001' }))).toBe(true);
    expect(isExpenseAccountSelectable(account({ accountNumber: '6-10001' }))).toBe(true);
  });

  test('rejects parent, archived, and non-expense accounts', () => {
    expect(isExpenseAccountSelectable(account({ isHead: true }))).toBe(false);
    expect(isExpenseAccountSelectable(account({ isArchived: true }))).toBe(false);
    expect(isExpenseAccountSelectable(account({ accountNumber: '4-10001' }))).toBe(false);
  });

  test('rejects depreciation, amortization, purchase discounts, and purchase returns', () => {
    [
      'Beban Penyusutan',
      'Beban Amortisasi',
      'Purchase Depreciation',
      'Diskon Pembelian',
      'Retur Pembelian',
      'Purchase Discount',
      'Purchase Return',
    ].forEach((name) => expect(isExpenseAccountSelectable(account({ name }))).toBe(false));
  });
});

describe('resolveExpensePayableAccountId', () => {
  test('uses the vendor account before the site mapping', async () => {
    const getMappedAccount = jest.fn();
    await expect(resolveExpensePayableAccountId(false, 'vendor-ap', getMappedAccount)).resolves.toBe('vendor-ap');
    expect(getMappedAccount).not.toHaveBeenCalled();
  });

  test('uses the site mapping when the vendor has no payable account', async () => {
    const getMappedAccount = jest.fn().mockResolvedValue('site-ap');
    await expect(resolveExpensePayableAccountId(false, null, getMappedAccount)).resolves.toBe('site-ap');
    expect(getMappedAccount).toHaveBeenCalledTimes(1);
  });

  test('does not resolve a payable account for a direct payment', async () => {
    const getMappedAccount = jest.fn();
    await expect(resolveExpensePayableAccountId(true, 'vendor-ap', getMappedAccount)).resolves.toBeNull();
    expect(getMappedAccount).not.toHaveBeenCalled();
  });
});
