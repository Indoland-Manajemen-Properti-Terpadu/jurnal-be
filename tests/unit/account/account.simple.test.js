const { getSimpleAccounts } = require('../../../src/modules/account/account.validations');
const { pettyCashAccountFilter, isClearingAccount } = require('../../../src/modules/account/account.simple');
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

  test('excludes default petty cash accounts even before funds are configured', () => {
    expect(pettyCashAccountFilter()).toEqual({
      accountNumber: { $nin: ['1-10001', '1-10002', '110001', '110002'] },
    });
  });

  test('also excludes accounts assigned to an active petty cash fund', () => {
    expect(pettyCashAccountFilter({ fundAccountIds: ['fund-account'] })).toEqual({
      accountNumber: { $nin: ['1-10001', '1-10002', '110001', '110002'] },
      _id: { $nin: ['fund-account'] },
    });
  });

  test('includes petty cash accounts only when explicitly requested', () => {
    expect(pettyCashAccountFilter({ includePettyCashAccount: true, fundAccountIds: ['fund-account'] })).toEqual({});
  });

  test.each(['1-10099', '110099'])('always excludes default clearing account %s', (accountNumber) => {
    expect(isClearingAccount({ accountNumber }, 'regular')).toBe(true);
  });

  test.each(['clearing', 'transit'])('excludes custom account with cash-flow role %s', (role) => {
    expect(isClearingAccount({ accountNumber: '1-10600' }, role)).toBe(true);
  });

  test('keeps an ordinary cash account eligible', () => {
    expect(isClearingAccount({ accountNumber: '1-10003' }, 'cash')).toBe(false);
  });
});
