const { resolveExpensePayableAccountId } = require('../../../src/modules/purchaseBill/purchaseBill.expense');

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
