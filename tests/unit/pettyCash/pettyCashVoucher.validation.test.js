const { createVoucher } = require('../../../src/modules/pettyCash/pettyCash.validations');

const body = {
  fundId: '507f1f77bcf86cd799439011',
  date: '2026-12-17',
  beneficiary: 'QA',
  lines: [{ expenseAccountId: '507f1f77bcf86cd799439012', amount: 5000 }],
};

test('draft permits a pending PPh declaration; submission is still checked by the service', () => {
  expect(createVoucher.body.validate(body).error).toBeUndefined();
  expect(createVoucher.body.validate({ ...body, pphDeclaration: null }).error).toBeUndefined();
});

test('negative voucher amounts are rejected instead of converted into positive spending', () => {
  expect(createVoucher.body.validate({ ...body, lines: [{ ...body.lines[0], amount: -5000 }] }).error).toBeDefined();
});
