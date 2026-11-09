const { getAccountsToCheck, findCategoryViolations } = require('../../../src/modules/product/product.accounts');

const acc = (id, categoryID) => ({ _id: id, accountNumber: id, name: `Akun ${id}`, category: { categoryID } });

describe('product account category rules', () => {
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
});
