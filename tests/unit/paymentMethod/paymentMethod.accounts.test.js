const {
  normalizePaymentAccounts,
  paymentAccountErrors,
} = require('../../../src/modules/paymentMethod/paymentMethod.accounts');

const acc = (categoryID, extra = {}) => ({ _id: 'a', site: 'demo', category: { categoryID }, ...extra });
const errors = (field, account) => paymentAccountErrors({ [field]: 'a' }, [account], 'demo');

test('accepts bank/cash default and expense fee; rejects reversed categories', () => {
  expect(errors('defaultAccount', acc('KB'))).toEqual([]);
  expect(errors('feeAccount', acc('BOP'))).toEqual([]);
  expect(errors('feeAccount', acc('BLN'))).toEqual([]);
  expect(errors('defaultAccount', acc('PDP'))[0]).toMatch(/KB/);
  expect(errors('feeAccount', acc('KB'))[0]).toMatch(/BOP/);
});

test.each([{ isArchived: true }, { subAccount: ['child'] }, { level: 'header' }, { site: 'other' }, { deleted: true }])(
  'rejects unavailable account %j',
  (extra) => {
    expect(errors('defaultAccount', acc('KB', extra))).toHaveLength(1);
  }
);

test('null releases account and unknown ids are rejected', () => {
  expect(paymentAccountErrors({ defaultAccount: null }, [], 'demo')).toEqual([]);
  expect(paymentAccountErrors({ defaultAccount: 'missing' }, [], 'demo')[0]).toMatch(/tidak ditemukan/);
});

test('seeded Deposit Unit settles liability while ordinary methods cannot use it', () => {
  expect(paymentAccountErrors({ defaultAccount: 'a', external_id: 'proapps-deposit' }, [acc('KLL')], 'demo')).toEqual([]);
  expect(paymentAccountErrors({ defaultAccount: 'a', name: 'Deposit Unit' }, [acc('KLL')], 'demo')).toHaveLength(1);
  expect(paymentAccountErrors({ defaultAccount: 'a', external_id: 'proapps-deposit' }, [acc('PDP')], 'demo')).toHaveLength(
    1
  );
});

test('zero fee clears its account, partial update preserves nonzero fee', () => {
  expect(normalizePaymentAccounts({ adminFee: 0 }, { adminFee: 100, feeAccount: 'a' })).toEqual({
    adminFee: 0,
    feeAccount: null,
  });
  expect(normalizePaymentAccounts({ name: 'Bank' }, { adminFee: 100 })).toEqual({ name: 'Bank' });
  expect(normalizePaymentAccounts({ adminFee: 50, feeAccount: 'a' })).toEqual({ adminFee: 50, feeAccount: 'a' });
});
