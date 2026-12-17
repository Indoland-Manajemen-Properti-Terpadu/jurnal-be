const { getSimpleAccounts } = require('../../../src/modules/account/account.validations');
const { PRODUCT_ACCOUNT_RULES } = require('../../../src/modules/product/product.accounts');

describe('simple account lookup validation', () => {
  test('accepts receivable for the product sales receivable field and defaults to postable accounts', () => {
    const { error, value } = getSimpleAccounts.query.validate({ type: 'receivable' });
    expect(error).toBeUndefined();
    expect(value).toEqual({
      type: 'receivable',
      excludeClearingAccounts: false,
      includeHeadAccount: false,
      includePettyCashAccount: false,
    });
    expect(PRODUCT_ACCOUNT_RULES.receivable).toMatchObject({
      field: 'sellingInfo.accountReceivable',
      categories: ['AR'],
    });
  });

  test.each([
    'sales',
    'purchase',
    'inventory',
    'debit',
    'credit',
    'tax_sales',
    'tax_purchase',
    'fixed_asset',
    'accumulated_depreciation',
    'depreciation_expense',
    '',
  ])('continues to accept type=%s', (type) => {
    expect(getSimpleAccounts.query.validate({ type }).error).toBeUndefined();
  });

  test('allows an unfiltered lookup and rejects unknown account types', () => {
    expect(getSimpleAccounts.query.validate({}).error).toBeUndefined();
    expect(getSimpleAccounts.query.validate({ type: 'unknown' }).error).toBeDefined();
  });

  test('accepts filtering clearing accounts for customer receipt forms', () => {
    const { error, value } = getSimpleAccounts.query.validate({ isBankAndCash: true, excludeClearingAccounts: true });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({ isBankAndCash: true, excludeClearingAccounts: true });
  });
});
