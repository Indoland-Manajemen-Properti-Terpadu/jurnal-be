const { resolveAdminFeeAccount } = require('../../../src/modules/purchasePayment/purchasePayment.fee');

describe('Payment Voucher admin fee account', () => {
  test('does not resolve an expense account when there is no fee', async () => {
    const getMappedAccount = jest.fn();

    await expect(resolveAdminFeeAccount(0, null, getMappedAccount)).resolves.toBeNull();
    expect(getMappedAccount).not.toHaveBeenCalled();
  });

  test('uses the account configured on the selected payment method', async () => {
    const getMappedAccount = jest.fn();

    await expect(resolveAdminFeeAccount(1940, 'method-fee-account', getMappedAccount)).resolves.toBe('method-fee-account');
    expect(getMappedAccount).not.toHaveBeenCalled();
  });

  test('falls back to the site mapping when the payment method has no fee account', async () => {
    const getMappedAccount = jest.fn().mockResolvedValue('site-fee-account');

    await expect(resolveAdminFeeAccount(1940, null, getMappedAccount)).resolves.toBe('site-fee-account');
    expect(getMappedAccount).toHaveBeenCalledTimes(1);
  });
});
