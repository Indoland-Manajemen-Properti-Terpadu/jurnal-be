const { getAccountsToCheck, findCategoryViolations } = require('../../../src/modules/product/product.accounts');

const acc = (id, categoryID) => ({ _id: id, accountNumber: id, name: `Akun ${id}`, category: { categoryID } });

describe('product account category rules', () => {
  test('sales receivable accepts AR and rejects revenue and other asset categories', () => {
    const checks = getAccountsToCheck({ sellingInfo: { accountReceivable: 'ar1' } });
    expect(findCategoryViolations(checks, [acc('ar1', 'AR')])).toEqual([]);
    ['PDP', 'KB', 'AL'].forEach((categoryID) => {
      expect(findCategoryViolations(checks, [acc('ar1', categoryID)])).toEqual([expect.stringMatching(/Akun piutang/)]);
    });
  });

  test('accepts revenue as sales account and cost/expense as purchase account', () => {
    const payload = { sellingInfo: { salesAccount: 'a1' }, buyingInfo: { purchaseAccount: 'a2' } };
    const errors = findCategoryViolations(getAccountsToCheck(payload), [acc('a1', 'PDP'), acc('a2', 'HPP')]);
    expect(errors).toEqual([]);
  });

  test('rejects wrong categories', () => {
    const payload = { sellingInfo: { salesAccount: 'a1' }, buyingInfo: { purchaseAccount: 'a2' } };
    const errors = findCategoryViolations(getAccountsToCheck(payload), [acc('a1', 'KLL'), acc('a2', 'PDP')]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/Akun penjualan/);
    expect(errors[1]).toMatch(/Akun pembelian/);
  });

  test('skips empty fields and unchanged accounts', () => {
    expect(getAccountsToCheck({ sellingInfo: { salesAccount: '' } })).toEqual([]);
    const existing = { sellingInfo: { salesAccount: 'a1' } };
    expect(getAccountsToCheck({ sellingInfo: { salesAccount: 'a1' } }, existing)).toEqual([]);
    expect(getAccountsToCheck({ sellingInfo: { salesAccount: 'a9' } }, existing)).toHaveLength(1);
  });

  test('reports unknown account', () => {
    const errors = findCategoryViolations(getAccountsToCheck({ sellingInfo: { salesAccount: 'zz' } }), []);
    expect(errors[0]).toMatch(/tidak ditemukan/);
  });

  test('inventory account must be an inventory (PSD) account, e.g. not a bank or an expense account', () => {
    const payload = { inventoryInfo: { isTracked: true, inventoryAccount: 'a1' } };
    expect(findCategoryViolations(getAccountsToCheck(payload), [acc('a1', 'PSD')])).toEqual([]);
    const bank = findCategoryViolations(getAccountsToCheck(payload), [acc('a1', 'KB')]);
    expect(bank).toHaveLength(1);
    expect(bank[0]).toMatch(/Akun persediaan/);
    expect(findCategoryViolations(getAccountsToCheck(payload), [acc('a1', 'BOP')])).toHaveLength(1);
  });

  test('an inventory account saved before the rule does not block editing the product', () => {
    const existing = { inventoryInfo: { inventoryAccount: 'old-bank' } };
    expect(getAccountsToCheck({ inventoryInfo: { inventoryAccount: 'old-bank' } }, existing)).toEqual([]);
    expect(getAccountsToCheck({ inventoryInfo: { inventoryAccount: 'new' } }, existing)).toHaveLength(1);
  });
});
