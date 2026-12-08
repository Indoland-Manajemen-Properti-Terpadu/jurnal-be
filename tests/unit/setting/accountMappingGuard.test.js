const { isUnbilledPayableAccountChange } = require('../../../src/modules/setting/setting.accountMappingGuard');

describe('unbilled payable mapping protection', () => {
  const current = '507f191e810c19729de860ea';
  const next = '507f191e810c19729de860eb';

  test('detects a change even when the current account is populated', () => {
    expect(isUnbilledPayableAccountChange({ key: 'purchase_unbilled_payable', account: { _id: current } }, next)).toBe(true);
  });

  test('allows the same account and the initial assignment', () => {
    expect(isUnbilledPayableAccountChange({ key: 'purchase_unbilled_payable', account: current }, current)).toBe(false);
    expect(isUnbilledPayableAccountChange({ key: 'purchase_unbilled_payable', account: null }, next)).toBe(false);
  });

  test('does not restrict unrelated mapping keys', () => {
    expect(isUnbilledPayableAccountChange({ key: 'purchase_tax', account: current }, next)).toBe(false);
  });
});
